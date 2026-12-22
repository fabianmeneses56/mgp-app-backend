import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import {
  TRACKING_FILE_TYPES,
  TrackingFileType,
} from '../entities/tracking-record.entity';
import { CreateTrackingRecordDto } from './create-tracking-record.dto';

export class UpdateTrackingRecordDto extends PartialType(
  CreateTrackingRecordDto,
) {
  // llega como texto separado por comas: "diet,routine"
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((type) => type.trim())
          .filter(Boolean)
      : value,
  )
  @IsIn(TRACKING_FILE_TYPES, { each: true })
  removeFiles?: TrackingFileType[];
}
