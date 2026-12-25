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
import { detectFileExtension } from 'src/common/detect-file-extension';
import { CreateTrackingRecordDto } from './dto/create-tracking-record.dto';
import { UpdateTrackingRecordDto } from './dto/update-tracking-record.dto';
import {
  TRACKING_FILE_TYPES,
  TrackingFile,
  TrackingFiles,
  TrackingFileType,
  TrackingPhoto,
  TrackingRecord,
} from './entities/tracking-record.entity';

export type TrackingUploads = Partial<
  Record<TrackingFileType | 'photos', Express.Multer.File[]>
>;

type StoredObject = Pick<TrackingFile, 'key'>;

interface Uploaded {
  files: Partial<TrackingFiles>;
  photos: TrackingPhoto[];
}

@Injectable()
export class TrackingRecordsService {
  constructor(
    private readonly storage: CloudflareR2Service,

    @InjectRepository(TrackingRecord)
    private readonly records: Repository<TrackingRecord>,
  ) {}

  async create(
    { date, comments, inbodyValues }: CreateTrackingRecordDto,
    user: User,
    uploads?: TrackingUploads,
  ) {
    const uploaded = await this.uploadFiles(uploads);

    const record = await this.saveOrDiscard(uploaded, () =>
      this.records.save(
        this.records.create({
          date,
          comments: comments || null,
          files: { diet: null, inbody: null, routine: null, ...uploaded.files },
          photos: uploaded.photos,
          inbodyValues: inbodyValues ?? null,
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
    {
      date,
      comments,
      inbodyValues,
      removeFiles,
      removePhotos,
    }: UpdateTrackingRecordDto,
    user: User,
    uploads?: TrackingUploads,
  ) {
    // 404 antes de subir nada; la fila se relee con bloqueo tras la subida
    await this.getOwned(id, user);
    const uploaded = await this.uploadFiles(uploads);

    const changedTypes = TRACKING_FILE_TYPES.filter(
      (type) => uploaded.files[type] || removeFiles?.includes(type),
    );

    const { record, discarded } = await this.saveOrDiscard(uploaded, () =>
      this.withLockedRecord(id, user, async (record, records) => {
        const isRemoved = ({ id }: TrackingPhoto) => removePhotos?.includes(id);
        const discarded = [
          ...changedTypes.map((type) => record.files[type]),
          ...record.photos.filter(isRemoved),
        ];

        if (date) record.date = date;
        if (comments !== undefined) record.comments = comments || null;
        if (inbodyValues !== undefined) record.inbodyValues = inbodyValues;
        record.files = { ...record.files };
        for (const type of changedTypes) {
          record.files[type] = uploaded.files[type] ?? null;
        }
        record.photos = [
          ...record.photos.filter((photo) => !isRemoved(photo)),
          ...uploaded.photos,
        ];

        await records.save(record);
        return { record, discarded };
      }),
    );
    await this.deleteFiles(discarded);

    return this.toResponse(record);
  }

  async remove(id: string, user: User) {
    const stored = await this.withLockedRecord(
      id,
      user,
      async (record, records) => {
        await records.remove(record);
        return [...Object.values(record.files), ...record.photos];
      },
    );
    await this.deleteFiles(stored);
  }

  // Ediciones y borrados simultáneos del mismo registro van uno tras otro: cada
  // uno parte de los archivos vigentes. R2 se toca siempre fuera de la transacción.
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

  private async uploadFiles({
    photos: photoUploads = [],
    ...pdfUploads
  }: TrackingUploads = {}): Promise<Uploaded> {
    // se validan todos antes de subir el primero
    const pendingPdfs = TRACKING_FILE_TYPES.flatMap((type) =>
      (pdfUploads[type] ?? []).map((file) => {
        this.assertPdf(type, file);
        return { type, file };
      }),
    );
    const pendingPhotos = photoUploads.map((file) => ({
      file,
      extension: this.photoExtension(file),
    }));

    const stored: StoredObject[] = [];
    const store = async (file: Express.Multer.File, extension: string) => {
      const id = randomUUID();
      const key = `tracking-records/${id}.${extension}`;
      const url = await this.storage.uploadFile(
        key,
        file.buffer,
        file.mimetype,
        'inline',
      );
      stored.push({ key });
      return { id, key, url };
    };

    const files: Partial<TrackingFiles> = {};
    const photos: TrackingPhoto[] = [];
    // allSettled y no all: hay que esperar a todas para saber qué limpiar
    const results = await Promise.allSettled([
      ...pendingPdfs.map(async ({ type, file }) => {
        const { key, url } = await store(file, 'pdf');
        // multer decodifica el nombre como latin1 y rompe tildes y eñes
        const fileName = Buffer.from(file.originalname, 'latin1').toString(
          'utf8',
        );
        files[type] = { key, url, fileName };
      }),
      // por índice y no con push: el orden es el de envío, no el de subida
      ...pendingPhotos.map(async ({ file, extension }, index) => {
        photos[index] = await store(file, extension);
      }),
    ]);

    const failed = results.find((result) => result.status === 'rejected');
    if (failed) {
      await this.deleteFiles(stored);
      throw failed.reason;
    }
    return { files, photos };
  }

  private assertPdf(type: TrackingFileType, file: Express.Multer.File) {
    if (detectFileExtension(file) !== 'pdf')
      throw new BadRequestException(`${type} must be a PDF file`);
  }

  private photoExtension(file: Express.Multer.File) {
    const extension = detectFileExtension(file);
    if (!extension || extension === 'pdf')
      throw new BadRequestException('photos must be JPEG, PNG or WebP images');
    return extension;
  }

  // si la fila no se guarda, los archivos recién subidos quedarían huérfanos en R2
  private async saveOrDiscard<T>(
    { files, photos }: Uploaded,
    save: () => Promise<T>,
  ) {
    try {
      return await save();
    } catch (error) {
      await this.deleteFiles([...Object.values(files), ...photos]);
      throw error;
    }
  }

  private async deleteFiles(files: (StoredObject | null)[]) {
    await Promise.all(
      files
        .filter((file) => file !== null)
        .map(({ key }) => this.storage.deleteFile(key)),
    );
  }

  // lo que ve el cliente: sin las claves de R2 ni el usuario
  private toResponse({
    id,
    date,
    comments,
    files,
    photos,
    inbodyValues,
  }: TrackingRecord) {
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
      photos: photos.map(({ id, url }) => ({ id, url })),
      inbodyValues,
    };
  }
}
