import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from 'src/auth/auth.module';
import { MobilityExerciseFile } from './entities/mobility-exercise-file.entity';
import { MobilityExercisesController } from './mobility-exercises.controller';
import { MobilityExercisesService } from './mobility-exercises.service';

@Module({
  imports: [TypeOrmModule.forFeature([MobilityExerciseFile]), AuthModule],
  controllers: [MobilityExercisesController],
  providers: [MobilityExercisesService],
})
export class MobilityExercisesModule {}
