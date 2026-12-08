import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Policy } from './auth/policy.js';
import {
  AppService,
  type HealthResponseDTO,
  type ReadinessResponseDTO,
} from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Policy({ public: true })
  @SkipThrottle()
  @Get('health')
  getHealth(): Promise<HealthResponseDTO> {
    return this.appService.getHealth();
  }

  /**
   * Operational readiness probe (`R38-OBS-002`): validates PostgreSQL, durable job queue,
   * fail-closed Redis connectivity, and non-secret operational flags (`200` ready / `503` not ready).
   */
  @Policy({ public: true })
  @SkipThrottle()
  @Get('ready')
  getReadiness(): Promise<ReadinessResponseDTO> {
    return this.appService.getReadiness();
  }
}
