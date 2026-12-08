import {
  buildTypeOrmPostgresOptions,
  validateConfiguration,
} from './config.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppThrottlerGuard } from './common/app-throttler.guard.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ObservabilityModule } from './observability/observability.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AccountModule } from './account/account.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AiModule } from './ai/ai.module.js';
import { CareerModule } from './career/career.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { LearningModule } from './learning/learning.module.js';
import { MentorModule } from './mentor/mentor.module.js';
import { PracticeReviewModule } from './practice-review/practice-review.module.js';
import { ProgressModule } from './progress/progress.module.js';
import { QuizModule } from './quiz/quiz.module.js';
import { RoadmapModule } from './roadmap/roadmap.module.js';
import { TechnologyUpdateModule } from './technology-update/technology-update.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateConfiguration,
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) =>
        buildTypeOrmPostgresOptions(configService),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const rawTtl = Number(configService.get<string>('API_THROTTLE_TTL_MS'));
        const rawLimit = Number(
          configService.get<string>('API_THROTTLE_LIMIT'),
        );
        const ttl =
          Number.isFinite(rawTtl) && rawTtl >= 1_000
            ? Math.trunc(rawTtl)
            : 60_000;
        const limit =
          Number.isFinite(rawLimit) && rawLimit >= 1
            ? Math.trunc(rawLimit)
            : 120;
        return {
          throttlers: [{ name: 'default', ttl, limit }],
          storage: new RedisThrottlerStorage(configService),
        };
      },
    }),
    ObservabilityModule,
    AuthModule,
    AccountModule,
    AiModule,
    CareerModule,
    JobsModule,
    RoadmapModule,
    LearningModule,
    ProgressModule,
    QuizModule,
    PracticeReviewModule,
    MentorModule,
    TechnologyUpdateModule,
    FeedbackModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    AppThrottlerGuard,
    {
      provide: ThrottlerGuard,
      useExisting: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useExisting: AppThrottlerGuard,
    },
  ],
})
export class AppModule {}
