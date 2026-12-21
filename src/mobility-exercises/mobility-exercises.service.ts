import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CloudflareR2Service } from 'src/cloudflare-r2/cloudflare-r2.service';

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

@Injectable()
export class MobilityExercisesService {
  constructor(private readonly storage: CloudflareR2Service) {}

  async upload(file: Express.Multer.File) {
    const extension = fileExtension(file);
    const key = `mobility-exercises/${randomUUID()}.${extension}`;
    const url = await this.storage.uploadFile(key, file.buffer, file.mimetype);
    return { url, mimeType: file.mimetype };
  }
}
