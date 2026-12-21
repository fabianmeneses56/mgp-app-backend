import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { MobilityExercisesController } from './mobility-exercises.controller';
import { MobilityExercisesService } from './mobility-exercises.service';

@Module({
  imports: [AuthModule],
  controllers: [MobilityExercisesController],
  providers: [MobilityExercisesService],
})
export class MobilityExercisesModule {}
