import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsObject,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import {
  INBODY_LEVELS,
  InbodyLevel,
  InbodySegment,
  InbodySegments,
  InbodyValues,
} from '../entities/tracking-record.entity';

// admite null (dato sin escribir) pero no que falte la propiedad
const IsNullable = () => ValidateIf((_, value) => value !== null);

// kg o porcentaje; los porcentajes del InBody pueden pasar de 100
const IsMeasurement = () =>
  applyDecorators(
    IsNullable(),
    IsNumber({ maxDecimalPlaces: 2 }),
    Min(0),
    Max(1000),
  );

const IsNested = (type: () => new () => object) =>
  applyDecorators(IsObject(), ValidateNested(), Type(type));

class InbodySegmentDto implements InbodySegment {
  @IsMeasurement()
  kg!: number | null;

  @IsMeasurement()
  percent!: number | null;

  @IsNullable()
  @IsIn(INBODY_LEVELS)
  level!: InbodyLevel | null;
}

class InbodySegmentsDto implements InbodySegments {
  @IsNested(() => InbodySegmentDto)
  leftArm!: InbodySegmentDto;

  @IsNested(() => InbodySegmentDto)
  rightArm!: InbodySegmentDto;

  @IsNested(() => InbodySegmentDto)
  trunk!: InbodySegmentDto;

  @IsNested(() => InbodySegmentDto)
  leftLeg!: InbodySegmentDto;

  @IsNested(() => InbodySegmentDto)
  rightLeg!: InbodySegmentDto;
}

export class InbodyValuesDto implements InbodyValues {
  @IsMeasurement()
  weight!: number | null;

  @IsMeasurement()
  muscleMass!: number | null;

  @IsMeasurement()
  bodyFatPercentage!: number | null;

  @IsNested(() => InbodySegmentsDto)
  lean!: InbodySegmentsDto;

  @IsNested(() => InbodySegmentsDto)
  fat!: InbodySegmentsDto;
}
