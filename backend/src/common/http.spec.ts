import {
  ApiExceptionFilter,
  CORS_ALLOWED_HEADERS,
  CORS_EXPOSED_HEADERS,
  configureHttp,
  resolveCorsOrigin,
  validationDetails,
} from './http.js';
import { Controller, Get, HttpException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

@Controller('cors-probe')
class CorsProbeController {
  @Get()
  probe() {
    return { ok: true };
  }
}
describe('C05 FieldErrorDTO and unsafe errors', () => {
  it('keeps nested dot paths and field/code/message without raw values', () => {
    expect(
      validationDetails([
        {
          property: 'existing_skills',
          children: [
            {
              property: '0',
              children: [
                {
                  property: 'name',
                  constraints: { isNotEmpty: 'unsafe secret value' },
                },
              ],
            },
          ],
        },
      ]),
    ).toEqual([
      {
        field: 'existing_skills.0.name',
        code: 'VALIDATION_FAILED',
        message: 'Field has an invalid value',
      },
    ]);
  });
  it('hides raw exception data and keeps the request ID', () => {
    const response = {
      getHeader: vi.fn(() => 'request-id'),
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({ getResponse: () => response }),
    } as unknown as ArgumentsHost;
    new ApiExceptionFilter().catch(
      new HttpException(
        { code: 'INTERNAL_ERROR', message: 'postgres secret password' },
        500,
      ),
      host,
    );
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        requestId: 'request-id',
        details: [],
        retryable: false,
      },
    });
    const emitted = response.json.mock.calls[0]?.[0] as {
      error: Record<string, unknown>;
    };
    expect('retryAfterSeconds' in emitted.error).toBe(false);
  });
});

describe('CORS configuration (configureHttp / resolveCorsOrigin)', () => {
  it('falls back to reflecting origin when CORS_ALLOWED_ORIGINS is unset or blank', () => {
    const previousCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;
    delete process.env.CORS_ALLOWED_ORIGINS;
    try {
      expect(resolveCorsOrigin(undefined)).toBe(true);
      expect(resolveCorsOrigin('')).toBe(true);
      expect(resolveCorsOrigin('   ,  ')).toBe(true);
    } finally {
      if (previousCorsOrigins === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = previousCorsOrigins;
      }
    }
  });

  it('normalizes comma-separated origins and rejects invalid entries', () => {
    expect(
      resolveCorsOrigin(
        ' https://app.example.com/ , http://localhost:3001, https://app.example.com ',
      ),
    ).toEqual(['https://app.example.com', 'http://localhost:3001']);

    expect(() => resolveCorsOrigin('not-a-url')).toThrow(
      'Invalid CORS_ALLOWED_ORIGINS',
    );
    expect(() =>
      resolveCorsOrigin('https://app.example.com/with-path'),
    ).toThrow('Invalid CORS_ALLOWED_ORIGINS');
    expect(() => resolveCorsOrigin('ftp://app.example.com')).toThrow(
      'Invalid CORS_ALLOWED_ORIGINS',
    );
  });

  it('enforces explicit allowedHeaders, exposedHeaders (including Date), and env allowlist on preflight and actual requests', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CorsProbeController],
    }).compile();
    const app = moduleRef.createNestApplication();
    configureHttp(
      app,
      [],
      'https://ai-career-mentor.vercel.app,http://localhost:3001',
    );
    await app.init();

    try {
      const allowedOrigin = 'https://ai-career-mentor.vercel.app';
      const preflightRes = await request(app.getHttpServer())
        .options('/api/v1/cors-probe')
        .set('Origin', allowedOrigin)
        .set('Access-Control-Request-Method', 'POST')
        .set(
          'Access-Control-Request-Headers',
          'authorization,content-type,accept-language,idempotency-key,if-match,x-request-id',
        )
        .expect(204);

      expect(preflightRes.headers['access-control-allow-origin']).toBe(
        allowedOrigin,
      );
      expect(preflightRes.headers['access-control-allow-headers']).toBe(
        CORS_ALLOWED_HEADERS.join(','),
      );
      expect(preflightRes.headers['access-control-expose-headers']).toBe(
        CORS_EXPOSED_HEADERS.join(','),
      );

      const getRes = await request(app.getHttpServer())
        .get('/api/v1/cors-probe')
        .set('Origin', allowedOrigin)
        .expect(200);
      expect(getRes.headers['access-control-allow-origin']).toBe(allowedOrigin);
      expect(getRes.headers['access-control-expose-headers']).toBe(
        'X-Request-Id,Retry-After,Date',
      );

      const blockedRes = await request(app.getHttpServer())
        .options('/api/v1/cors-probe')
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'GET')
        .expect(204);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
