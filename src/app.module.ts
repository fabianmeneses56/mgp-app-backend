import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { EventEmitterModule } from '@nestjs/event-emitter';

import { AuthModule } from './auth/auth.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CategoriesModule } from './categories/categories.module';
import { ExercisesModule } from './exercises/exercises.module';
import { MobilityExercisesModule } from './mobility-exercises/mobility-exercises.module';
import { TrackingRecordsModule } from './tracking-records/tracking-records.module';
import { WeightHistoryModule } from './weight-history/weight-history.module';
import { CloudflareR2Module } from './cloudflare-r2/cloudflare-r2.module';
import { ActivityModule } from './activity/activity.module';
import { buildDatabaseConfig } from './config/database.factory';

@Module({
  imports: [
    ConfigModule.forRoot(),

    EventEmitterModule.forRoot(),

    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 100,
      },
    ]),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        return buildDatabaseConfig(configService);
      },
    }),

    AuthModule,

    CloudflareR2Module,

    CategoriesModule,

    ExercisesModule,

    MobilityExercisesModule,

    TrackingRecordsModule,

    WeightHistoryModule,

    ActivityModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
