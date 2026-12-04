import {
  buildTypeOrmPostgresOptions,
  validateConfiguration,
} from './config.js';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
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
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60000, limit: 10 }],
    }),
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
  providers: [AppService],
})
export class AppModule {}
