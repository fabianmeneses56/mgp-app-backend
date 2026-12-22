import { IsISO8601, IsOptional, IsString, Matches } from 'class-validator';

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
}
