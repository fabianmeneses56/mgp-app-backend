import {
  Controller,
  ParseFilePipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Auth } from 'src/auth/decorators/auth.decorator';
import { MobilityExercisesService } from './mobility-exercises.service';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

@Controller('mobility-exercises')
export class MobilityExercisesController {
  constructor(private readonly mobilityExercises: MobilityExercisesService) {}

  @Post('files')
  @Auth()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // Busboy rejects the file as soon as it reaches the configured limit.
      limits: { fileSize: MAX_FILE_BYTES + 1, files: 1, fields: 0 },
    }),
  )
  upload(@UploadedFile(new ParseFilePipe()) file: Express.Multer.File) {
    return this.mobilityExercises.upload(file);
  }
}
