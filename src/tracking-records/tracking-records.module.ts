import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from 'src/auth/auth.module';
import { TrackingRecord } from './entities/tracking-record.entity';
import { TrackingRecordsController } from './tracking-records.controller';
import { TrackingRecordsService } from './tracking-records.service';

@Module({
  imports: [TypeOrmModule.forFeature([TrackingRecord]), AuthModule],
  controllers: [TrackingRecordsController],
  providers: [TrackingRecordsService],
})
export class TrackingRecordsModule {}
