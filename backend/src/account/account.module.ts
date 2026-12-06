import { Module } from '@nestjs/common';
import { AuthAbuseControlModule } from '../auth/abuse-control/abuse-control.module.js';
import { IdempotencyService } from '../jobs/services/idempotency.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { DatabaseService } from '../auth/services/database.service.js';
import { AccountController } from './controllers/account.controller.js';
import { DeletionReceiptGuard } from './guards/deletion-receipt.guard.js';
import { AccountDeletionService } from './services/account-deletion.service.js';
import { DeletionReceiptService } from './services/deletion-receipt.service.js';
import { MaintenanceSchedulerService } from './services/maintenance-scheduler.service.js';
import { PrivacyRetentionService } from './services/privacy-retention.service.js';
import { ProviderCleanupService } from './services/provider-cleanup.service.js';
import { ReauthVerificationService } from './services/reauth-verification.service.js';

/**
 * NestJS module encapsulating the Account Deletion wire contract (`EP-X01` / `EP-X02`),
 * `DeletionReceipt` HMAC-SHA256 authority (`R06`), `ReauthVerificationService` (`EP-X01`),
 * atomic cascade deletion, bounded `ProviderCleanupService` outbox (`R35`), and
 * `PrivacyRetentionService` physical purge worker (`R08`, `R09`, PRD §52).
 */
@Module({
  imports: [AuthAbuseControlModule],
  controllers: [AccountController],
  providers: [
    DatabaseService,
    SupabaseAuthGuard,
    IdempotencyService,
    DeletionReceiptService,
    ReauthVerificationService,
    ProviderCleanupService,
    PrivacyRetentionService,
    MaintenanceSchedulerService,
    AccountDeletionService,
    DeletionReceiptGuard,
  ],
  exports: [
    AccountDeletionService,
    DeletionReceiptService,
    ReauthVerificationService,
    ProviderCleanupService,
    PrivacyRetentionService,
    MaintenanceSchedulerService,
    DeletionReceiptGuard,
    SupabaseAuthGuard,
  ],
})
export class AccountModule {}
