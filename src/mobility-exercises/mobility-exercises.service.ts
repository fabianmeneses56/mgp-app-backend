import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { FindOptionsSelect, Repository } from 'typeorm';
import { User } from 'src/auth/entities/user.entity';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';
import { MobilityExerciseFile } from './entities/mobility-exercise-file.entity';

function fileExtension({ buffer, mimetype }: Express.Multer.File) {
  switch (mimetype) {
    case 'application/pdf':
      if (buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'pdf';
      break;
    case 'image/jpeg':
      if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
        return 'jpg';
      break;
    case 'image/png':
      if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
        return 'png';
      break;
    case 'image/webp':
      if (
        buffer.subarray(0, 4).equals(Buffer.from('RIFF')) &&
        buffer.subarray(8, 12).equals(Buffer.from('WEBP'))
      )
        return 'webp';
  }
  throw new BadRequestException(
    'Expected a PDF, JPEG, PNG or WebP file matching its content type',
  );
}

// lo que ve el cliente: sin la clave de R2 ni el usuario
const PUBLIC_FIELDS: FindOptionsSelect<MobilityExerciseFile> = {
  id: true,
  url: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
};

@Injectable()
export class MobilityExercisesService {
  constructor(
    private readonly storage: CloudflareR2Service,

    @InjectRepository(MobilityExerciseFile)
    private readonly files: Repository<MobilityExerciseFile>,
  ) {}

  async upload(file: Express.Multer.File, user: User) {
    const extension = fileExtension(file);
    const key = `mobility-exercises/${randomUUID()}.${extension}`;
    const url = await this.storage.uploadFile(key, file.buffer, file.mimetype);

    let saved: MobilityExerciseFile;
    try {
      saved = await this.files.save(
        this.files.create({
          key,
          url,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          user: { id: user.id },
        }),
      );
    } catch {
      // sin fila no hay forma de borrarlo después: no dejarlo huérfano en R2
      await this.storage.deleteFile(key);
      throw new InternalServerErrorException(
        'Unexpected error, check server logs',
      );
    }

    return { id: saved.id, url, mimeType: file.mimetype };
  }

  findAll(user: User) {
    return this.files.find({
      select: PUBLIC_FIELDS,
      where: { user: { id: user.id } },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string, user: User) {
    const file = await this.files.findOne({
      select: PUBLIC_FIELDS,
      where: { id, user: { id: user.id } },
    });
    if (!file) throw new NotFoundException(`File with id ${id} not found`);
    return file;
  }

  async remove(id: string, user: User) {
    const file = await this.files.findOneBy({ id, user: { id: user.id } });
    if (!file) throw new NotFoundException(`File with id ${id} not found`);

    await this.files.remove(file);
    await this.storage.deleteFile(file.key);
  }
}
