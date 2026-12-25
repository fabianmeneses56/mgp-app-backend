import { plainToInstance, Transform } from 'class-transformer';
import {
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { InbodyValuesDto } from './inbody-values.dto';

// en multipart un objeto llega como texto JSON; vacío significa "sin valores"
const ParseInbodyValues = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === '') return null;
    try {
      const parsed: unknown =
        typeof value === 'string' ? JSON.parse(value) : value;
      return plainToInstance(InbodyValuesDto, parsed);
    } catch {
      return value; // lo rechaza IsObject
    }
  });

export class CreateTrackingRecordDto {
  // el regex exige solo fecha; strict descarta días inexistentes (2026-02-30)
  @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/, {
    message: 'date must be a valid date with format YYYY-MM-DD',
  })
  @IsISO8601({ strict: true })
  date!: string;

  @IsOptional()
  @IsString()
  comments?: string;

  @IsOptional()
  @ParseInbodyValues()
  @IsObject()
  @ValidateNested()
  inbodyValues?: InbodyValuesDto | null;
}
