import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import {
  TRACKING_FILE_TYPES,
  TrackingFileType,
} from '../entities/tracking-record.entity';
import { CreateTrackingRecordDto } from './create-tracking-record.dto';

// en multipart las listas llegan como texto separado por comas: "diet,routine"
const SplitByComma = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : value,
  );

export class UpdateTrackingRecordDto extends PartialType(
  CreateTrackingRecordDto,
) {
  @IsOptional()
  @SplitByComma()
  @IsIn(TRACKING_FILE_TYPES, { each: true })
  removeFiles?: TrackingFileType[];

  // ids de las fotos; los que el registro no tiene se ignoran
  @IsOptional()
  @SplitByComma()
  @IsUUID(undefined, { each: true })
  removePhotos?: string[];
}
