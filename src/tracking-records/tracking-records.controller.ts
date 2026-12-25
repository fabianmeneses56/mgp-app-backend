import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Auth } from 'src/auth/decorators/auth.decorator';
import { GetUser } from 'src/auth/decorators/get-user.decorator';
import { User } from 'src/auth/entities/user.entity';
import { CreateTrackingRecordDto } from './dto/create-tracking-record.dto';
import { UpdateTrackingRecordDto } from './dto/update-tracking-record.dto';
import { TRACKING_FILE_TYPES } from './entities/tracking-record.entity';
import {
  TrackingRecordsService,
  type TrackingUploads,
} from './tracking-records.service';

// por petición, no por registro: los archivos pasan por la memoria del servidor
const MAX_PHOTOS = 10;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
// el mismo tope que Express aplica por defecto a un cuerpo JSON
const MAX_FIELD_BYTES = 100 * 1024;

const TrackingFilesInterceptor = FileFieldsInterceptor(
  [
    ...TRACKING_FILE_TYPES.map((name) => ({ name, maxCount: 1 })),
    { name: 'photos', maxCount: MAX_PHOTOS },
  ],
  {
    storage: memoryStorage(),
    // Busboy rejects a file or field as soon as it reaches the configured limit.
    limits: {
      fileSize: MAX_FILE_BYTES + 1,
      files: TRACKING_FILE_TYPES.length + MAX_PHOTOS,
      fields: 5, // date, comments, inbodyValues, removeFiles, removePhotos
      fieldSize: MAX_FIELD_BYTES + 1,
    },
  },
);

@Controller('tracking-records')
export class TrackingRecordsController {
  constructor(private readonly trackingRecords: TrackingRecordsService) {}

  @Post()
  @Auth()
  @UseInterceptors(TrackingFilesInterceptor)
  create(
    @Body() dto: CreateTrackingRecordDto,
    @GetUser() user: User,
    @UploadedFiles() files?: TrackingUploads,
  ) {
    return this.trackingRecords.create(dto, user, files);
  }

  @Get()
  @Auth()
  findAll(@GetUser() user: User) {
    return this.trackingRecords.findAll(user);
  }

  @Get(':id')
  @Auth()
  findOne(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: User) {
    return this.trackingRecords.findOne(id, user);
  }

  @Patch(':id')
  @Auth()
  @UseInterceptors(TrackingFilesInterceptor)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTrackingRecordDto,
    @GetUser() user: User,
    @UploadedFiles() files?: TrackingUploads,
  ) {
    return this.trackingRecords.update(id, dto, user, files);
  }

  @Delete(':id')
  @Auth()
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @GetUser() user: User) {
    return this.trackingRecords.remove(id, user);
  }
}
