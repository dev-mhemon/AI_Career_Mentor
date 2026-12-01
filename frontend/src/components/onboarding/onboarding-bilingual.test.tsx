import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerGoalResponse, ProfileResponse } from '@/lib/api/client';
import type { M05Invoke } from '@/lib/api/error-mapper';
import { GoalClarifyForm } from '@/components/onboarding/goal-clarify-form';
import { GoalSetupForm } from '@/components/onboarding/goal-setup-form';
import { PreferencesSetupForm } from '@/components/onboarding/preferences-setup-form';
import { ProfileSetupForm } from '@/components/onboarding/profile-setup-form';
import { SkillsSetupForm } from '@/components/onboarding/skills-setup-form';
import {
  saveProfileSetupAction,
  updateLearningSettingsAction,
} from '@/lib/profile/actions';
import { createTranslator, LOCALE_COOKIE_NAME } from '@/lib/i18n';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { renderWithLocale } from '@/lib/i18n/test-utils';

let mockLocaleCookie: string | undefined = undefined;

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === LOCALE_COOKIE_NAME && mockLocaleCookie !== undefined
        ? { name, value: mockLocaleCookie }
        : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

function makeProfile(overrides: Partial<ProfileResponse> = {}): ProfileResponse {
  return {
    id: 'profile-1',
    user_id: 'user-1',
    current_role: 'Student',
    education: 'BSc in CSE',
    education_level: 'BSc in CSE',
    experience_level: 'beginner',
    existing_skills: [],
    existing_skills_none: false,
    learning_preference: null,
    timezone: 'Asia/Dhaka',
    preferred_daily_hours: 2,
    profile_completion_percentage: 40,
    updated_at: '2026-03-15T00:00:00.000Z',
    ...overrides,
  };
}

function makeGoal(
  overrides: Partial<CareerGoalResponse> = {},
): CareerGoalResponse {
  return {
    id: 'goal-1',
    goal_text: 'Backend developer',
    status: 'clarifying',
    clarification_round: 1,
    clarification_question: 'Which backend ecosystem do you prefer?',
    proposed_role: null,
    alternative_roles: [],
    suggested_level: 'junior',
    target_level: null,
    confirmed_at: null,
    created_at: '2026-03-15T00:00:00.000Z',
    updated_at: '2026-03-15T00:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 2C Bilingual Onboarding Wizard & Profile Actions (bn & en)', () => {
  beforeEach(() => {
    mockLocaleCookie = undefined;
    sessionStorage.clear();
  });

  it('localizes ProfileSetupForm labels in Bangla while keeping canonical experience_level enum values unchanged', () => {
    const { unmount } = renderWithLocale(
      <ProfileSetupForm
        initialProfile={makeProfile()}
        initialFullName="মেহেদী হাসান"
        initialContact={{
          email: 'mehedi@example.com',
          emailVerified: true,
          phone: '',
          phoneVerified: false,
        }}
      />,
      { locale: 'bn' },
    );

    expect(
      screen.getByLabelText(bn.onboarding.profile.fullNameLabel),
    ).toHaveValue('মেহেদী হাসান');
    const select = screen.getByLabelText(
      bn.onboarding.profile.experienceLevelLabel,
    ) as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual(['', 'beginner', 'junior', 'mid', 'senior']);
    expect(select.options[1].textContent).toBe(
      bn.onboarding.profile.experienceBeginner,
    );
    unmount();

    renderWithLocale(
      <ProfileSetupForm
        initialProfile={makeProfile()}
        initialFullName="Mehedi Hasan"
        initialContact={{
          email: 'mehedi@example.com',
          emailVerified: true,
          phone: '',
          phoneVerified: false,
        }}
      />,
      { locale: 'en' },
    );
    expect(
      screen.getByLabelText(en.onboarding.profile.fullNameLabel),
    ).toHaveValue('Mehedi Hasan');
  });

  it('localizes SkillsSetupForm in Bangla while preserving the explicit beginner None contract', async () => {
    const updated = makeProfile({ existing_skills_none: true, existing_skills: [] });
    const invoke = vi.fn<M05Invoke>(async (op) => {
      if (op === 'updateSkills') {
        return { ok: true, data: updated };
      }
      throw new Error(`Unexpected op: ${op}`);
    }) as unknown as M05Invoke;

    renderWithLocale(
      <SkillsSetupForm
        initialProfile={makeProfile({ existing_skills_none: false })}
        invoke={invoke}
        onSuccess={vi.fn()}
      />,
      { locale: 'bn' },
    );

    expect(
      screen.getByRole('heading', { name: bn.onboarding.skills.heading }),
    ).toBeInTheDocument();

    const noneSwitch = screen.getByRole('switch', {
      name: bn.onboarding.skills.noneToggleLabel,
    });
    fireEvent.click(noneSwitch);
    fireEvent.click(
      screen.getByRole('button', { name: bn.onboarding.common.saveAndNext }),
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('updateSkills', { none: true });
    });
  });

  it('localizes PreferencesSetupForm and GoalSetupForm in Bangla while submitting canonical backend enum values', async () => {
    const invoke = vi.fn<M05Invoke>(async (op) => {
      if (op === 'updatePreferences') {
        return {
          ok: true,
          data: makeProfile({ learning_preference: 'hands_on' }),
        };
      }
      throw new Error(`Unexpected op: ${op}`);
    }) as unknown as M05Invoke;

    const { unmount } = renderWithLocale(
      <PreferencesSetupForm
        initialProfile={makeProfile()}
        invoke={invoke}
        onSuccess={vi.fn()}
      />,
      { locale: 'bn' },
    );

    expect(
      screen.getByRole('heading', { name: bn.onboarding.preferences.heading }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('radio', {
        name: (accessibleName) =>
          accessibleName.includes(bn.onboarding.preferences.handsOnTitle),
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: bn.onboarding.common.saveAndNext }),
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('updatePreferences', {
        learning_preference: 'hands_on',
      });
    });
    unmount();

    renderWithLocale(
      <GoalSetupForm
        initialDailyHours={2}
        invoke={invoke}
      />,
      { locale: 'bn' },
    );
    expect(
      screen.getByRole('heading', { name: bn.onboarding.goal.heading }),
    ).toBeInTheDocument();
    const levelSelect = screen.getByLabelText(
      bn.onboarding.goal.targetLevelLabel,
    ) as HTMLSelectElement;
    expect(Array.from(levelSelect.options).map((o) => o.value)).toEqual([
      '',
      'junior',
      'mid',
      'senior',
    ]);
    expect(levelSelect.options[1].textContent).toBe(bn.onboarding.goal.levelJunior);
  });

  it('localizes GoalClarifyForm in Bangla and English across clarifying and confirmation states while preserving rationale=null and enum confirmation payloads', async () => {
    const invoke = vi.fn<M05Invoke>(async (op) => {
      if (op === 'confirmCareerGoal') {
        return {
          ok: true,
          data: makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            proposed_role: {
              canonical_role_id: 'role-backend',
              name: 'Backend Development',
              rationale: null,
            },
          }),
        };
      }
      throw new Error(`Unexpected op: ${op}`);
    }) as unknown as M05Invoke;

    const { unmount } = renderWithLocale(
      <GoalClarifyForm goal={makeGoal({ status: 'clarifying' })} invoke={invoke} />,
      { locale: 'bn' },
    );

    expect(
      screen.getByRole('heading', { name: bn.onboarding.clarify.clarifyingHeading }),
    ).toBeInTheDocument();
    const tBn = createTranslator('bn');
    expect(
      screen.getByText(
        tBn('onboarding.clarify.roundBadge', { round: 1, max: 2 }),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: bn.onboarding.clarify.submitAnswer }),
    ).toBeInTheDocument();
    unmount();

    const onSuccess = vi.fn();
    const { unmount: unmountConfirm } = renderWithLocale(
      <GoalClarifyForm
        goal={makeGoal({
          status: 'awaiting_confirmation',
          proposed_role: {
            canonical_role_id: 'role-backend',
            name: 'Backend Development',
            rationale: null,
          },
          alternative_roles: [
            {
              canonical_role_id: 'role-fullstack',
              name: 'Full-Stack Engineering',
              rationale: null,
            },
          ],
        })}
        initialTargetLevel="mid"
        invoke={invoke}
        onSuccess={onSuccess}
      />,
      { locale: 'bn' },
    );

    expect(
      screen.getByRole('heading', { name: bn.onboarding.clarify.confirmHeading }),
    ).toBeInTheDocument();
    expect(screen.getByText(bn.onboarding.clarify.yourChoiceBadge)).toBeInTheDocument();
    expect(screen.getByText(bn.ui.careerCard.alternative)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: bn.onboarding.clarify.confirmRoleButton }),
    );

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'goal-1',
        body: { canonical_role_id: 'role-backend', target_level: 'mid' },
      });
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    unmountConfirm();

    renderWithLocale(
      <GoalClarifyForm goal={makeGoal({ status: 'clarifying' })} invoke={invoke} />,
      { locale: 'en' },
    );
    expect(
      screen.getByRole('heading', { name: en.onboarding.clarify.clarifyingHeading }),
    ).toBeInTheDocument();
  });

  it('returns localized Bangla and English validation errors from profile server actions based on acm_locale cookie', async () => {
    const emptyForm = new FormData();

    mockLocaleCookie = 'bn';
    const profileResBn = await saveProfileSetupAction({}, emptyForm);
    expect(profileResBn.fieldErrors?.full_name).toBe(bn.validation.fullNameRequired);
    expect(profileResBn.fieldErrors?.email).toBe(
      bn.onboarding.actions.enterValidEmailOrPhone,
    );

    const learningResBn = await updateLearningSettingsAction({}, emptyForm);
    expect(learningResBn.fieldErrors?.timezone).toBe(
      bn.onboarding.actions.timezoneRequired,
    );
    expect(learningResBn.fieldErrors?.preferred_daily_hours).toBe(
      bn.onboarding.actions.dailyHoursRangeError,
    );

    mockLocaleCookie = 'en';
    const profileResEn = await saveProfileSetupAction({}, emptyForm);
    expect(profileResEn.fieldErrors?.full_name).toBe(en.validation.fullNameRequired);
    expect(profileResEn.fieldErrors?.email).toBe(
      en.onboarding.actions.enterValidEmailOrPhone,
    );

    const learningResEn = await updateLearningSettingsAction({}, emptyForm);
    expect(learningResEn.fieldErrors?.timezone).toBe(
      en.onboarding.actions.timezoneRequired,
    );
    expect(learningResEn.fieldErrors?.preferred_daily_hours).toBe(
      en.onboarding.actions.dailyHoursRangeError,
    );
  });
});
