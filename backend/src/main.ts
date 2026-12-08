import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureHttp, configureHttpServerTimeouts } from './common/http.js';
import {
  formatSanitizedErrorForLog,
  sanitizeErrorNameForLog,
  sanitizeStackForLog,
} from './common/redact.js';
import { ConfigService } from '@nestjs/config';
import { trustedProxyCidrs } from './auth/client-ip.js';

const bootstrapLogger = new Logger('Bootstrap');

const app = await NestFactory.create(AppModule, { bodyParser: false });
const configService = app.get(ConfigService);
configureHttp(
  app,
  trustedProxyCidrs(configService.get<string>('AUTH_TRUSTED_PROXY_CIDRS')),
  configService.get<string>('CORS_ALLOWED_ORIGINS'),
  configService,
);
app.enableShutdownHooks();

let fatalShutdownStarted = false;
const handleFatalProcessError = (
  event: 'unhandledRejection' | 'uncaughtException',
  error: unknown,
): void => {
  const errorName = sanitizeErrorNameForLog(error, 'UnknownError');
  const safeStack =
    sanitizeStackForLog(error) ?? formatSanitizedErrorForLog(error);
  bootstrapLogger.error(
    JSON.stringify({
      event: `process_${event}`,
      errorName,
      stack: safeStack,
    }),
  );
  if (fatalShutdownStarted) {
    return;
  }
  fatalShutdownStarted = true;
  const forceExitTimer = setTimeout(() => {
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref?.();
  void app
    .close()
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(forceExitTimer);
      process.exit(1);
    });
};

process.on('unhandledRejection', (reason) => {
  handleFatalProcessError('unhandledRejection', reason);
});
process.on('uncaughtException', (error) => {
  handleFatalProcessError('uncaughtException', error);
});

configureHttpServerTimeouts(app, configService);
await app.listen(process.env.PORT ?? 3200);
configureHttpServerTimeouts(app, configService);
