import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  HttpCode,
} from '@nestjs/common';
import { Policy } from '../auth/policy.js';
import { ProfileService } from './profile.service.js';
import {
  AliasInput,
  LearningPatch,
  PreferencesPatch,
  ProfilePatch,
} from './profile.dto.js';

/**
 * Relies on `AuthModule`'s global `APP_GUARD` pipeline (`SupabaseAuthGuard` -> `AccessGuard`)
 * without redundant controller-level `@UseGuards` (`R37-025`).
 */
@Controller()
@Policy({})
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}
  @Get('profile') read(@Req() req: any) {
    return this.profiles.read(req.user.sub);
  }
  @Patch('profile') patch(@Req() req: any, @Body() input: ProfilePatch) {
    return this.profiles.patch(req.user.sub, input);
  }
  @Patch('profile/preferences') preferences(
    @Req() req: any,
    @Body() input: PreferencesPatch,
  ) {
    return this.profiles.preferences(req.user.sub, input);
  }
  @Patch('profile/learning-settings') learning(
    @Req() req: any,
    @Body() input: LearningPatch,
  ) {
    return this.profiles.learning(req.user.sub, input);
  }
  @Post('profile/skill-alias-interpretations')
  @HttpCode(201)
  alias(@Req() req: any, @Body() input: AliasInput) {
    return this.profiles.alias(req.user.sub, input);
  }
}
