import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AppThrottlerGuard } from '../../common/app-throttler.guard.js';
import { configureHttp } from '../../common/http.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from '../services/auth.service.js';
import { EmailRegistrationService } from '../services/email-registration.service.js';

describe('C05 OAuth session response', () => {
  it.each([
    [false, false, 'add_verified_contact'],
    [false, true, 'add_verified_contact'],
    [true, false, 'profile_setup'],
    [true, true, 'app_home'],
  ] as const)(
    'verified contact %s, complete profile %s returns %s',
    async (verifiedContact, profileComplete, nextStep) => {
      const user = {
        id: 'application-user',
        verified_contact: verifiedContact,
      };
      const bootstrap = vi.fn().mockResolvedValue({
        user,
        profile_complete: profileComplete,
      });
      const controller = new AuthController(
        {
          bootstrap,
        } as unknown as AuthService,
        {} as never,
      );
      const request = {
        user: { sub: 'verified-subject' },
        headers: { authorization: 'Bearer synthetic-test-session' },
      };

      expect(await controller.oauth(request, { provider: 'google' })).toEqual({
        user,
        profile_complete: profileComplete,
        verified_contact_required: !verifiedContact,
        next_step: nextStep,
      });
      expect(bootstrap).toHaveBeenCalledExactlyOnceWith(
        request.user,
        request.headers.authorization,
        'google',
      );
    },
  );

  it('delegates verifyEmail to authService.verifyEmail', async () => {
    const mockSession = {
      access_token: 'token',
      refresh_token: 'refresh',
      token_type: 'Bearer',
      expires_in: 3600,
      expires_at: 1234567890,
      next_step: 'profile_setup',
      user: { id: 'user-1', email: 'test@example.com', verified_contact: true },
    };
    const verifyEmail = vi.fn().mockResolvedValue(mockSession);
    const controller = new AuthController(
      { verifyEmail } as unknown as AuthService,
      {} as never,
    );
    const req = {} as any;
    const body = { email: 'test@example.com', code: '123456' };

    const result = await controller.verifyEmail(req, body);
    expect(result).toEqual(mockSession);
    expect(verifyEmail).toHaveBeenCalledWith(body, req);
  });

  it('delegates verifyPhone to authService.verifyPhone with public policy', async () => {
    const mockSession = {
      access_token: 'token',
      refresh_token: 'refresh',
      token_type: 'Bearer',
      expires_in: 3600,
      next_step: 'profile_setup',
      profile_complete: false,
      user: { id: 'user-1', phone: '+8801712345678', verified_contact: true },
    };
    const verifyPhone = vi.fn().mockResolvedValue(mockSession);
    const controller = new AuthController(
      { verifyPhone } as unknown as AuthService,
      {} as never,
    );
    const req = {} as any;
    const body = { phone: '+8801712345678', code: '123456' };

    const result = await controller.verifyPhone(req, body);
    expect(result).toEqual(mockSession);
    expect(verifyPhone).toHaveBeenCalledWith(body, req);
    expect(
      Reflect.getMetadata(
        'access-policy',
        AuthController.prototype.verifyPhone,
      ),
    ).toEqual({ public: true });
  });

  it('delegates logout to authService.logout with user identity and authorization header', async () => {
    const logout = vi.fn().mockResolvedValue({ logged_out: true });
    const controller = new AuthController(
      { logout } as unknown as AuthService,
      {} as never,
    );
    const req = {
      user: { sub: 'user-uuid', sessionId: 'session-uuid' },
      headers: { authorization: 'Bearer test-token' },
    } as any;

    const result = await controller.logout(req);
    expect(result).toEqual({ logged_out: true });
    expect(logout).toHaveBeenCalledWith(req.user, 'Bearer test-token');
    expect(
      Reflect.getMetadata('access-policy', AuthController.prototype.logout),
    ).toEqual({ allowSuspended: true, allowRevokedSession: true });
  });

  it('delegates refresh to authService.refresh', async () => {
    const mockSession = {
      access_token: 'new-token',
      refresh_token: 'new-refresh',
      expires_in: 3600,
      token_type: 'Bearer',
      user: { id: 'user-1' },
      profile_complete: true,
      next_step: 'app_home',
    };
    const refresh = vi.fn().mockResolvedValue(mockSession);
    const controller = new AuthController(
      { refresh } as unknown as AuthService,
      {} as never,
    );
    const body = { refresh_token: 'valid-refresh-token' };
    const req = { ip: '198.51.100.1' };

    const result = await controller.refresh(req, body);
    expect(result).toEqual(mockSession);
    expect(refresh).toHaveBeenCalledWith(body, req);
  });

  it('delegates forgotPassword to authService.forgotPassword', async () => {
    const mockResponse = {
      message: 'If the account exists, a code was sent.',
    };
    const forgotPassword = vi.fn().mockResolvedValue(mockResponse);
    const controller = new AuthController(
      { forgotPassword } as unknown as AuthService,
      {} as never,
    );
    const req = { ip: '127.0.0.1' } as any;
    const body = { identifier: 'user@example.com' };

    const result = await controller.forgotPassword(req, body);
    expect(result).toEqual(mockResponse);
    expect(forgotPassword).toHaveBeenCalledWith(body, req);
  });

  it('delegates resetPassword to authService.resetPassword', async () => {
    const mockResponse = {
      password_reset: true,
    };
    const resetPassword = vi.fn().mockResolvedValue(mockResponse);
    const controller = new AuthController(
      { resetPassword } as unknown as AuthService,
      {} as never,
    );
    const req = {} as any;
    const body = {
      identifier: 'user@example.com',
      code: '123456',
      new_password: 'N3w!Password',
      confirm_new_password: 'N3w!Password',
    };

    const result = await controller.resetPassword(req, body);
    expect(result).toEqual(mockResponse);
    expect(resetPassword).toHaveBeenCalledWith(body, req);
  });

  it('delegates linkIdentity to authService.linkIdentity with allowUnverifiedContact policy', async () => {
    const mockResponse = {
      linked_providers: ['email', 'google'],
    };
    const linkIdentity = vi.fn().mockResolvedValue(mockResponse);
    const controller = new AuthController(
      { linkIdentity } as unknown as AuthService,
      {} as never,
    );
    const req = {
      user: { sub: 'user-uuid', sessionId: 'session-uuid' },
      headers: { authorization: 'Bearer test-token' },
    } as any;
    const body = { provider: 'google' };

    const result = await controller.linkIdentity(req, body);
    expect(result).toEqual(mockResponse);
    expect(linkIdentity).toHaveBeenCalledWith(
      req.user,
      'Bearer test-token',
      body,
    );
    expect(
      Reflect.getMetadata(
        'access-policy',
        AuthController.prototype.linkIdentity,
      ),
    ).toEqual({ allowUnverifiedContact: true });
  });

  it('delegates addContact to authService.addContact with allowUnverifiedContact policy', async () => {
    const mockResponse = {
      verification_channel: 'email',
      contact_masked: 'c****@example.com',
      expires_in_seconds: 600,
      resend_available_at: '2026-01-01T00:01:00.000Z',
    };
    const addContact = vi.fn().mockResolvedValue(mockResponse);
    const controller = new AuthController(
      { addContact } as unknown as AuthService,
      {} as never,
    );
    const req = {
      user: { sub: 'user-uuid', sessionId: 'session-uuid' },
      headers: { authorization: 'Bearer test-token' },
    } as any;
    const body = { channel: 'email', contact: 'candidate@example.com' };

    const result = await controller.addContact(req, body);
    expect(result).toEqual(mockResponse);
    expect(addContact).toHaveBeenCalledWith(
      req.user,
      'Bearer test-token',
      body,
      req,
    );
    expect(
      Reflect.getMetadata('access-policy', AuthController.prototype.addContact),
    ).toEqual({ allowUnverifiedContact: true });
  });

  it('delegates verifyOtp to authService.verifyOtp with public policy', async () => {
    const mockSession = {
      access_token: 'otp-token',
      refresh_token: 'refresh',
      user: { id: 'u1', verified_contact: true },
    };
    const verifyOtp = vi.fn().mockResolvedValue(mockSession);
    const controller = new AuthController(
      { verifyOtp } as unknown as AuthService,
      {} as never,
    );
    const req = {} as any;
    const body = { channel: 'phone', phone: '+8801712345678', code: '123456' };

    const result = await controller.verifyOtp(req, body);
    expect(result).toEqual(mockSession);
    expect(verifyOtp).toHaveBeenCalledWith(body, req);
    expect(
      Reflect.getMetadata('access-policy', AuthController.prototype.verifyOtp),
    ).toEqual({ public: true });
  });

  it('delegates resendOtp to registration.resend with public policy', async () => {
    const mockPending = {
      verification_channel: 'phone',
      contact_masked: '+8801****5678',
      expires_in_seconds: 600,
      resend_available_at: '2026-11-10T00:01:00.000Z',
    };
    const resend = vi.fn().mockResolvedValue(mockPending);
    const controller = new AuthController({} as never, { resend } as any);
    const req = {} as any;
    const body = { channel: 'phone', contact: '+8801712345678' };

    const result = await controller.resendOtp(req, body);
    expect(result).toEqual(mockPending);
    expect(resend).toHaveBeenCalledWith(body, req);
    expect(
      Reflect.getMetadata('access-policy', AuthController.prototype.resendOtp),
    ).toEqual({ public: true });
  });

  it('relies on global AppThrottlerGuard (zero duplicate method @UseGuards) to rate-limit POST /auth/register once per request (POST-REM-001)', async () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      AuthController.prototype.register,
    ) as unknown[] | undefined;
    expect(guards).toBeUndefined();

    const register = vi.fn().mockResolvedValue({
      verification_channel: 'email',
      contact_masked: 'p****@example.invalid',
      expires_in_seconds: 600,
      resend_available_at: '2026-11-10T00:01:00.000Z',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 2 }])],
      controllers: [AuthController],
      providers: [
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
        { provide: AuthService, useValue: {} },
        { provide: EmailRegistrationService, useValue: { register } },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureHttp(app);
    await app.init();

    try {
      const payload = {
        email: 'person@example.invalid',
        password: 'Synthetic!Pass123',
        confirm_password: 'Synthetic!Pass123',
        privacy_consent: true,
      };
      const first = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(payload);
      const second = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(payload);
      const third = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send(payload);

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(third.status).toBe(429);
      expect(third.body.error?.code).toBe('RATE_LIMITED');
      expect(register).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
