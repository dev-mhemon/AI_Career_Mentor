import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureHttp } from './common/http.js';
import { ConfigService } from '@nestjs/config';
import { trustedProxyCidrs } from './auth/client-ip.js';
const app = await NestFactory.create(AppModule);
const configService = app.get(ConfigService);
configureHttp(
  app,
  trustedProxyCidrs(configService.get<string>('AUTH_TRUSTED_PROXY_CIDRS')),
  configService.get<string>('CORS_ALLOWED_ORIGINS'),
  configService,
);
app.enableShutdownHooks();
await app.listen(process.env.PORT ?? 3200);
