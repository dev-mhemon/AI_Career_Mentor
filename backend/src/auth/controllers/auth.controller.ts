import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { AuthService } from '../services/auth.service.js';
import { Policy } from '../policy.js';
import { OAuthSession } from '../../profile/profile.dto.js';
import { EmailRegistrationService } from '../services/email-registration.service.js';
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly registration: EmailRegistrationService,
  ) {}
  @Post('register')
  @Policy({ public: true })
  register(@Req() req: any, @Body() body: unknown) {
    return this.registration.register(body, req);
  }
  @Post('resend-verification')
  @HttpCode(200)
  @Policy({ public: true })
  resendVerification(@Req() req: any, @Body() body: unknown) {
    return this.registration.resend(body, req);
  }
  /** EP-A04 alias: Resend email or phone OTP verification challenge. */
  @Post('resend-otp')
  @HttpCode(200)
  @Policy({ public: true })
  resendOtp(@Req() req: any, @Body() body: unknown) {
    return this.registration.resend(body, req);
  }
  @Post('verify-email')
  @HttpCode(200)
  @Policy({ public: true })
  verifyEmail(@Req() req: any, @Body() body: unknown) {
    return this.auth.verifyEmail(body, req);
  }
  /** EP-A03: Verifies Bangladesh mobile OTP and mints authenticated session. */
  @Post('verify-phone')
  @HttpCode(200)
  @Policy({ public: true })
  verifyPhone(@Req() req: any, @Body() body: unknown) {
    return this.auth.verifyPhone(body, req);
  }
  /** EP-A02: Verifies email or phone OTP challenge and mints authenticated session. */
  @Post('verify-otp')
  @HttpCode(200)
  @Policy({ public: true })
  verifyOtp(@Req() req: any, @Body() body: unknown) {
    return this.auth.verifyOtp(body, req);
  }
  @Post('login')
  @HttpCode(200)
  @Policy({ public: true })
  login(@Req() req: any, @Body() body: unknown) {
    return this.auth.login(body, req);
  }
  @Post('refresh')
  @HttpCode(200)
  @Policy({ public: true })
  refresh(@Req() req: any, @Body() body: unknown) {
    return this.auth.refresh(body, req);
  }
  @Post('forgot-password')
  @HttpCode(202)
  @Policy({ public: true })
  forgotPassword(@Req() req: any, @Body() body: unknown) {
    return this.auth.forgotPassword(body, req);
  }
  @Post('reset-password')
  @HttpCode(200)
  @Policy({ public: true })
  resetPassword(@Req() req: any, @Body() body: unknown) {
    return this.auth.resetPassword(body, req);
  }
  @Post('logout')
  @HttpCode(200)
  @Policy({ allowSuspended: true, allowRevokedSession: true })
  logout(@Req() req: any) {
    return this.auth.logout(req.user, req.headers?.authorization);
  }
  /** Transitional adapter used by the existing email/phone UI; not an additional C05 catalog claim. */
  @Post('sync')
  @HttpCode(200)
  @Policy({ bootstrap: true })
  sync(@Req() req: any) {
    return this.auth.bootstrap(req.user, req.headers.authorization);
  }
  @Post('oauth/session')
  @HttpCode(200)
  @Policy({ bootstrap: true })
  async oauth(@Req() req: any, @Body() input: OAuthSession) {
    const revocationToken = input.provider_revocation_token?.trim();
    const me = revocationToken
      ? await this.auth.bootstrap(
          req.user,
          req.headers.authorization,
          input.provider,
          revocationToken,
        )
      : await this.auth.bootstrap(
          req.user,
          req.headers.authorization,
          input.provider,
        );
    return {
      user: me.user,
      profile_complete: me.profile_complete,
      verified_contact_required: !me.user.verified_contact,
      next_step: !me.user.verified_contact
        ? 'add_verified_contact'
        : me.profile_complete
          ? 'app_home'
          : 'profile_setup',
    };
  }
  @Get('me')
  @Policy({ allowSuspended: true, accountInspection: true })
  me(@Req() req: any) {
    return this.auth.me(req.user.sub);
  }
  /** EP-A11: Links an authenticated social OAuth identity (Google or Facebook) to the user account. */
  @Post('identities/link')
  @HttpCode(200)
  @Policy({ allowUnverifiedContact: true })
  linkIdentity(@Req() req: any, @Body() body: unknown) {
    return this.auth.linkIdentity(req.user, req.headers?.authorization, body);
  }
  /** EP-A12: Adds and initiates verification for a supported email or phone contact. */
  @Post('contact')
  @HttpCode(202)
  @Policy({ allowUnverifiedContact: true })
  addContact(@Req() req: any, @Body() body: unknown) {
    return this.auth.addContact(
      req.user,
      req.headers?.authorization,
      body,
      req,
    );
  }
}
