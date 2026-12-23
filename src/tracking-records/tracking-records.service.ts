import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { User } from 'src/auth/entities/user.entity';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';
import { CreateTrackingRecordDto } from './dto/create-tracking-record.dto';
import { UpdateTrackingRecordDto } from './dto/update-tracking-record.dto';
import {
  TRACKING_FILE_TYPES,
  TrackingFile,
  TrackingFiles,
  TrackingFileType,
  TrackingRecord,
} from './entities/tracking-record.entity';

export type TrackingUploads = Partial<
  Record<TrackingFileType, Express.Multer.File[]>
>;

const PDF_MIME_TYPE = 'application/pdf';

@Injectable()
export class TrackingRecordsService {
  constructor(
    private readonly storage: CloudflareR2Service,

    @InjectRepository(TrackingRecord)
    private readonly records: Repository<TrackingRecord>,
  ) {}

  async create(
    { date, comments }: CreateTrackingRecordDto,
    user: User,
    uploads?: TrackingUploads,
  ) {
    const uploaded = await this.uploadFiles(uploads);

    const record = await this.saveOrDiscard(uploaded, () =>
      this.records.save(
        this.records.create({
          date,
          comments: comments || null,
          files: { diet: null, inbody: null, routine: null, ...uploaded },
          user: { id: user.id },
        }),
      ),
    );

    return this.toResponse(record);
  }

  async findAll(user: User) {
    const records = await this.records.find({
      where: { user: { id: user.id } },
      order: { date: 'DESC', createdAt: 'DESC' },
    });
    return records.map((record) => this.toResponse(record));
  }

  async findOne(id: string, user: User) {
    return this.toResponse(await this.getOwned(id, user));
  }

  async update(
    id: string,
    { date, comments, removeFiles }: UpdateTrackingRecordDto,
    user: User,
    uploads?: TrackingUploads,
  ) {
    // 404 antes de subir nada; la fila se relee con bloqueo tras la subida
    await this.getOwned(id, user);
    const uploaded = await this.uploadFiles(uploads);

    const changedTypes = TRACKING_FILE_TYPES.filter(
      (type) => uploaded[type] || removeFiles?.includes(type),
    );

    const { record, replaced } = await this.saveOrDiscard(uploaded, () =>
      this.withLockedRecord(id, user, async (record, records) => {
        const replaced = changedTypes.map((type) => record.files[type]);

        if (date) record.date = date;
        if (comments !== undefined) record.comments = comments || null;
        record.files = { ...record.files };
        for (const type of changedTypes) {
          record.files[type] = uploaded[type] ?? null;
        }

        await records.save(record);
        return { record, replaced };
      }),
    );
    await this.deleteFiles(replaced);

    return this.toResponse(record);
  }

  async remove(id: string, user: User) {
    const files = await this.withLockedRecord(
      id,
      user,
      async (record, records) => {
        await records.remove(record);
        return Object.values(record.files);
      },
    );
    await this.deleteFiles(files);
  }

  // Ediciones y borrados simultáneos del mismo registro van uno tras otro: cada
  // uno parte de los PDF vigentes. R2 se toca siempre fuera de la transacción.
  private withLockedRecord<T>(
    id: string,
    user: User,
    work: (
      record: TrackingRecord,
      records: Repository<TrackingRecord>,
    ) => Promise<T>,
  ) {
    return this.records.manager.transaction(async (manager) => {
      const records = manager.getRepository(TrackingRecord);
      const record = await records.findOne({
        where: { id, user: { id: user.id } },
        lock: { mode: 'pessimistic_write' },
      });
      return work(this.assertFound(record, id), records);
    });
  }

  private async getOwned(id: string, user: User) {
    const record = await this.records.findOneBy({ id, user: { id: user.id } });
    return this.assertFound(record, id);
  }

  private assertFound(record: TrackingRecord | null, id: string) {
    if (!record)
      throw new NotFoundException(`Tracking record with id ${id} not found`);
    return record;
  }

  private async uploadFiles(
    uploads: TrackingUploads = {},
  ): Promise<Partial<TrackingFiles>> {
    const pending = TRACKING_FILE_TYPES.flatMap((type) =>
      (uploads[type] ?? []).map((file) => ({ type, file })),
    );
    // se validan todos antes de subir el primero
    for (const { type, file } of pending) this.assertPdf(type, file);

    const uploaded: Partial<TrackingFiles> = {};
    // allSettled y no all: hay que esperar a todas para saber qué limpiar
    const results = await Promise.allSettled(
      pending.map(async ({ type, file }) => {
        const key = `tracking-records/${randomUUID()}.pdf`;
        const url = await this.storage.uploadFile(
          key,
          file.buffer,
          PDF_MIME_TYPE,
          'inline',
        );
        // multer decodifica el nombre como latin1 y rompe tildes y eñes
        const fileName = Buffer.from(file.originalname, 'latin1').toString(
          'utf8',
        );
        uploaded[type] = { key, url, fileName };
      }),
    );

    const failed = results.find((result) => result.status === 'rejected');
    if (failed) {
      await this.deleteFiles(Object.values(uploaded));
      throw failed.reason;
    }
    return uploaded;
  }

  private assertPdf(type: TrackingFileType, file: Express.Multer.File) {
    const isPdf =
      file.mimetype === PDF_MIME_TYPE &&
      file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'));
    if (!isPdf) throw new BadRequestException(`${type} must be a PDF file`);
  }

  // si la fila no se guarda, los PDF recién subidos quedarían huérfanos en R2
  private async saveOrDiscard<T>(
    uploaded: Partial<TrackingFiles>,
    save: () => Promise<T>,
  ) {
    try {
      return await save();
    } catch (error) {
      await this.deleteFiles(Object.values(uploaded));
      throw error;
    }
  }

  private async deleteFiles(files: (TrackingFile | null)[]) {
    await Promise.all(
      files
        .filter((file) => file !== null)
        .map(({ key }) => this.storage.deleteFile(key)),
    );
  }

  // lo que ve el cliente: sin la clave de R2 ni el usuario
  private toResponse({ id, date, comments, files }: TrackingRecord) {
    const toPublic = (file: TrackingFile | null) =>
      file && { url: file.url, fileName: file.fileName };

    return {
      id,
      date,
      comments,
      files: {
        diet: toPublic(files.diet),
        inbody: toPublic(files.inbody),
        routine: toPublic(files.routine),
      },
    };
  }
}
