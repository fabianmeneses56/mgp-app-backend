import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseFilePipe,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Auth } from 'src/auth/decorators/auth.decorator';
import { GetUser } from 'src/auth/decorators/get-user.decorator';
import { User } from 'src/auth/entities/user.entity';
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
  upload(
    @UploadedFile(new ParseFilePipe()) file: Express.Multer.File,
    @GetUser() user: User,
  ) {
    return this.mobilityExercises.upload(file, user);
  }

  @Get('files')
  @Auth()
  findAll(@GetUser() user: User) {
    return this.mobilityExercises.findAll(user);
  }

  @Get('files/:id')
  @Auth()
  findOne(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: User) {
    return this.mobilityExercises.findOne(id, user);
  }

  @Delete('files/:id')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: User) {
    return this.mobilityExercises.remove(id, user);
  }
}
