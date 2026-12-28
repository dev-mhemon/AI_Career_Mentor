import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import {
  readAiGatewayConfiguration,
  readAnthropicProviderConfiguration,
  readGoogleAiProviderConfiguration,
  readOpenAiCompatibleProviderConfiguration,
  readOpenAiProviderConfiguration,
} from '../config.js';
import { AiGatewayService } from './services/ai-gateway.service.js';
import { CircuitBreakerService } from './services/circuit-breaker.service.js';
import { ContextBuilderService } from './services/context-builder.service.js';
import { ModelRouterService } from './services/model-router.service.js';
import { OutputValidatorService } from './services/output-validator.service.js';
import { PromptManagerService } from './services/prompt-manager.service.js';
import {
  AI_PROVIDER_ADAPTER,
  ProviderInvocationError,
  SyntheticProviderAdapter,
  UnconfiguredRealUserProviderAdapter,
  UnconfiguredSyntheticLiveProviderAdapter,
  type ProviderAdapter,
} from './services/provider.adapter.js';
import { QuotaGuardService } from './services/quota-guard.service.js';
import { SyntheticLiveBoundaryService } from './services/synthetic-live-boundary.service.js';
import { VercelAiProviderAdapter } from './services/vercel-ai.adapter.js';

/**
 * Internal AI Gateway module (`ADR-008`, `C08` §1.3, §4–5, §18.1, `C05` §15.12).
 *
 * Intentionally declares zero HTTP controllers (`controllers: []`) so no external
 * client route can specify prompts, providers, or models directly.
 *
 * Binds `AI_PROVIDER_ADAPTER` to:
 * - `SyntheticProviderAdapter` when `AI_EXECUTION_MODE=synthetic` (rejects live requests).
 * - `VercelAiProviderAdapter` (`ai` + `@ai-sdk/google`, pinned to `allowedMode: 'real_user'`)
 *   when `AI_EXECUTION_MODE=real_user` and `GOOGLE_GENERATIVE_AI_API_KEY` (or deprecated
 *   `GEMINI_API_KEY`) is configured; fails closed via `UnconfiguredRealUserProviderAdapter` when missing.
 * - `VercelAiProviderAdapter` (pinned to `allowedMode: 'synthetic_live'`) when
 *   `AI_EXECUTION_MODE=synthetic_live` with explicit `AI_SYNTHETIC_LIVE_APPROVED=true` in
 *   non-production; fails closed via `UnconfiguredSyntheticLiveProviderAdapter` when credentials
 *   are missing and never silently switches to `real_user` or offline `synthetic` mode.
 */
@Module({
  imports: [AuthModule],
  controllers: [],
  providers: [
    SyntheticProviderAdapter,
    {
      provide: AI_PROVIDER_ADAPTER,
      inject: [
        SyntheticProviderAdapter,
        { token: ConfigService, optional: true },
      ],
      useFactory: (
        syntheticAdapter: SyntheticProviderAdapter,
        configService?: ConfigService,
      ): ProviderAdapter => {
        const source = configService ?? process.env;
        const cfg = readAiGatewayConfiguration(source);
        if (cfg.executionMode === 'synthetic_live') {
          const googleCfg = readGoogleAiProviderConfiguration(source);
          if (googleCfg.apiKey) {
            return new VercelAiProviderAdapter({
              apiKey: googleCfg.apiKey,
              defaultTimeoutMs: googleCfg.timeoutMs,
              allowedMode: 'synthetic_live',
            });
          }
          return new UnconfiguredSyntheticLiveProviderAdapter();
        }
        if (cfg.executionMode === 'real_user') {
          const googleCfg = readGoogleAiProviderConfiguration(source);
          const openaiCfg = readOpenAiProviderConfiguration(source);
          const anthropicCfg = readAnthropicProviderConfiguration(source);
          const openaiCompatCfg =
            readOpenAiCompatibleProviderConfiguration(source);
          const hasApprovedCompat =
            openaiCompatCfg.configured &&
            Boolean(openaiCompatCfg.approvedBinding);
          if (
            googleCfg.apiKey ||
            openaiCfg.apiKey ||
            anthropicCfg.apiKey ||
            hasApprovedCompat
          ) {
            return new VercelAiProviderAdapter({
              googleApiKey: googleCfg.apiKey,
              openaiApiKey: openaiCfg.apiKey,
              anthropicApiKey: anthropicCfg.apiKey,
              ...(hasApprovedCompat
                ? {
                    openaiCompatApiKey: openaiCompatCfg.apiKey,
                    openaiCompatBaseUrl: openaiCompatCfg.baseUrl,
                    openaiCompatModel: openaiCompatCfg.model,
                  }
                : {}),
              defaultTimeoutMs: googleCfg.timeoutMs,
              allowedMode: 'real_user',
            });
          }
          return new UnconfiguredRealUserProviderAdapter();
        }
        return {
          invoke: (request) => {
            if (
              request.mode === 'real_user' ||
              request.mode === 'synthetic_live'
            ) {
              return Promise.reject(
                new ProviderInvocationError(
                  'policy_rejected',
                  'Synthetic provider adapter cannot serve live AI requests',
                  503,
                ),
              );
            }
            return syntheticAdapter.invoke(request);
          },
        };
      },
    },
    CircuitBreakerService,
    ModelRouterService,
    PromptManagerService,
    ContextBuilderService,
    OutputValidatorService,
    QuotaGuardService,
    SyntheticLiveBoundaryService,
    AiGatewayService,
  ],
  exports: [
    AI_PROVIDER_ADAPTER,
    CircuitBreakerService,
    ModelRouterService,
    PromptManagerService,
    ContextBuilderService,
    OutputValidatorService,
    QuotaGuardService,
    SyntheticLiveBoundaryService,
    AiGatewayService,
  ],
})
export class AiModule {}
