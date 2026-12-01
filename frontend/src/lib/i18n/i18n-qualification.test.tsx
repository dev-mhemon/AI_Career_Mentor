import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfileResponse, TechnologyUpdateDTO } from '@/lib/api/client';
import type { M05Invoke } from '@/lib/api/error-mapper';
import { AdminDataTable } from '@/components/admin/admin-data-table';
import { getFeatureLabel } from '@/components/admin/admin-feature-labels';
import { UserStatusBadge } from '@/components/admin/admin-user-detail-drawer';
import { CareerPreferencesCard } from '@/components/career/career-preferences-card';
import { AIExplanationCard } from '@/components/learning/ai-explanation-card';
import { DailyTaskCard } from '@/components/learning/daily-task-card';
import { LearningResourceCard } from '@/components/learning/learning-resource-card';
import { AIChatMessage } from '@/components/mentor/ai-chat-message';
import { LoginForm } from '@/components/auth/login-form';
import { ProfileSetupForm } from '@/components/onboarding/profile-setup-form';
import { SkillsSetupForm } from '@/components/onboarding/skills-setup-form';
import { SkillProgressBadge } from '@/components/progress/skill-progress-badge';
import { ConfirmUnansweredModal } from '@/components/quiz/confirm-unanswered-modal';
import { MilestoneCard } from '@/components/roadmap/milestone-card';
import { RoadmapPhaseCard } from '@/components/roadmap/roadmap-phase-card';
import { LearningSettingsForm } from '@/components/settings/learning-settings-form';
import { DashboardTechUpdatesPreview } from '@/components/tech-updates/dashboard-tech-updates-preview';
import { TechUpdateCard } from '@/components/tech-updates/tech-update-card';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import {
  formatDate,
  parseLocaleFromCookieHeader,
} from '@/lib/i18n';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { renderWithLocale } from '@/lib/i18n/test-utils';

const mockRefresh = vi.fn();
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRefresh,
    push: mockPush,
    replace: vi.fn(),
  }),
  usePathname: () => '/settings',
}));

vi.mock('@/lib/profile/actions', () => ({
  saveProfileSetupAction: vi.fn(async () => ({ success: true })),
  updateLearningSettingsAction: vi.fn(async () => ({ success: true })),
}));

vi.mock('@/lib/api/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/client')>(
    '@/lib/api/client',
  );
  return {
    ...actual,
    listTechnologyUpdates: vi.fn(async () => ({
      items: [],
      next_cursor: null,
      today_status: 'no_important_changes',
      unread_count: 0,
    })),
  };
});

const BANGLA_SCRIPT_RE = /[\u0980-\u09ff]/;
const PROHIBITED_GUARANTEE_RE =
  /job[\s-]?ready|চাকরির\s*জন্য\s*প্রস্তুত|চাকরির\s*গ্যারান্টি|নিশ্চিত\s*চাকরি/i;
const BANGLISH_RE =
  /\b(?:apnar|tomar|korte|korun|hobe|ache|dorkar|shekhar|shuru|notun|parben|ekhon|amar|tumi|apni|bhalo|kivabe)\b/i;

/**
 * Strict allowlist of en.ts leaves that intentionally display Bengali script
 * (the language-switcher "বাংলা" label and landing-page bilingual showcase examples).
 */
const ALLOWED_BN_IN_EN_KEYS = new Set<string>([
  'common.languageSwitcher.bnLabel',
  'landing.preview.mentorLangBadge',
  'landing.preview.mentorNoteBody',
  'landing.features.card4DescPrefix',
  'landing.pipeline.stage2Desc',
  'landing.footer.languageNote',
]);

/**
 * Strict allowlist of bn.ts leaves that intentionally hold language-neutral brand/code literals.
 */
const ALLOWED_NEUTRAL_BN_KEYS = new Set<string>([
  'common.brandName',
  'common.languageSwitcher.enLabel',
  'auth.common.phonePlaceholder',
  'onboarding.profile.phonePlaceholder',
]);

function collectLeafEntries(
  obj: Record<string, unknown>,
  prefix = '',
): Array<{ key: string; value: string }> {
  const entries: Array<{ key: string; value: string }> = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      entries.push({ key: path, value: v });
    } else if (v !== null && typeof v === 'object') {
      entries.push(
        ...collectLeafEntries(v as Record<string, unknown>, path),
      );
    }
  }
  return entries;
}

function extractPlaceholders(template: string): string[] {
  const matches = Array.from(template.matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map(
    (m) => m[1],
  );
  return [...new Set(matches)].sort();
}

function makeProfile(overrides: Partial<ProfileResponse> = {}): ProfileResponse {
  return {
    id: 'profile-q1',
    user_id: 'user-q1',
    current_role: 'Backend Developer',
    education: 'BSc in CSE',
    education_level: 'BSc in CSE',
    experience_level: 'mid',
    existing_skills: [],
    existing_skills_none: false,
    learning_preference: 'hands_on',
    timezone: 'Asia/Dhaka',
    preferred_daily_hours: 2,
    profile_completion_percentage: 100,
    updated_at: '2026-03-15T00:00:00.000Z',
    ...overrides,
  };
}

function makeTechUpdate(): TechnologyUpdateDTO {
  return {
    id: 'upd-1',
    local_date: '2026-03-15',
    title: 'Node.js 24 LTS Release',
    summary: 'Performance and V8 upgrades for production backends.',
    why_it_matters: 'Improves runtime latency and TypeScript ergonomics.',
    recommended_action: 'Review migration notes before upgrading.',
    release_status: 'released',
    relevance_level: 'high',
    action_timing: 'now',
    source_name: 'Node.js Blog',
    source_url: 'https://nodejs.org/en/blog',
    published_at: '2026-03-15T10:00:00.000Z',
    related_skill_names: ['Node.js'],
    viewed: false,
    viewed_at: null,
  };
}

describe('Phase 4 Bilingual Qualification Suite (bn primary/default, en secondary)', () => {
  beforeEach(() => {
    mockRefresh.mockReset();
    mockPush.mockReset();
  });

  describe('1. Full Catalog Integrity, Bangla Script Quality & R11/R35 Non-Guarantee Invariants', () => {
    it('verifies 1-to-1 deep key parity and matching {param} placeholders across every namespace in en.ts and bn.ts', () => {
      const requiredNamespaces = [
        'common',
        'nav',
        'validation',
        'errors',
        'landing',
        'privacy',
        'auth',
        'onboarding',
        'ui',
        'dashboard',
        'today',
        'dailyPlan',
        'roadmap',
        'quiz',
        'progress',
        'mentor',
        'techUpdates',
        'ai',
        'profile',
        'careerGoals',
        'settings',
        'admin',
      ];
      for (const ns of requiredNamespaces) {
        expect(ns in en, `Missing namespace "${ns}" in en.ts`).toBe(true);
        expect(ns in bn, `Missing namespace "${ns}" in bn.ts`).toBe(true);
      }

      const enLeaves = collectLeafEntries(en as unknown as Record<string, unknown>);
      const bnLeaves = collectLeafEntries(bn as unknown as Record<string, unknown>);

      expect(enLeaves.length).toBeGreaterThan(1000);
      expect(bnLeaves.map((e) => e.key)).toEqual(enLeaves.map((e) => e.key));

      const bnByKey = new Map(bnLeaves.map((e) => [e.key, e.value]));
      for (const { key, value: enText } of enLeaves) {
        const bnText = bnByKey.get(key);
        expect(bnText, `Missing bn value for ${key}`).toBeDefined();
        expect(bnText!.trim().length, `Empty bn value for ${key}`).toBeGreaterThan(0);
        expect(
          extractPlaceholders(bnText!),
          `Placeholder mismatch on ${key}`,
        ).toEqual(extractPlaceholders(enText));
      }
    });

    it('enforces standard Bengali Unicode script, zero Banglish, and zero prohibited guarantee copy across en.ts and bn.ts', () => {
      const enLeaves = collectLeafEntries(en as unknown as Record<string, unknown>);
      const bnLeaves = collectLeafEntries(bn as unknown as Record<string, unknown>);

      for (const { key, value } of enLeaves) {
        expect(
          PROHIBITED_GUARANTEE_RE.test(value),
          `Prohibited guarantee wording in en.${key}: "${value}"`,
        ).toBe(false);
        if (!ALLOWED_BN_IN_EN_KEYS.has(key)) {
          expect(
            BANGLA_SCRIPT_RE.test(value),
            `Unexpected Bengali Unicode characters leaked into en.${key}: "${value}"`,
          ).toBe(false);
        }
      }

      for (const { key, value } of bnLeaves) {
        expect(
          PROHIBITED_GUARANTEE_RE.test(value),
          `Prohibited guarantee wording in bn.${key}: "${value}"`,
        ).toBe(false);
        expect(
          BANGLISH_RE.test(value),
          `Possible Banglish wording detected in bn.${key}: "${value}"`,
        ).toBe(false);

        if (!ALLOWED_NEUTRAL_BN_KEYS.has(key)) {
          expect(
            BANGLA_SCRIPT_RE.test(value),
            `Missing Bengali Unicode script in bn.${key}: "${value}"`,
          ).toBe(true);
        }
      }
    });
  });

  describe('2. Cross-Screen Bilingual Component Qualification (bn & en)', () => {
    it('renders Dashboard, Roadmaps, Today, and Daily Plan components in Bangla and English', () => {
      const { unmount } = renderWithLocale(
        <div>
          <DashboardTechUpdatesPreview
            accessToken="tok"
            enabled={true}
          />
          <RoadmapPhaseCard
            phaseNo={1}
            title="API Foundations"
            status="in_progress"
            topicCount={4}
            estimatedHours={8}
          />
          <MilestoneCard
            title="REST Contracts"
            completedTopics={2}
            totalTopics={4}
            status="in_progress"
          />
          <AIExplanationCard
            title="HTTP Caching"
            explanationMarkdown="Cache-Control controls freshness."
            importantQuestions={[]}
            requiredDepth="foundational"
          />
          <LearningResourceCard
            title="MDN HTTP Guide"
            url="https://developer.mozilla.org"
            publisher="MDN"
            resourceType="official_docs"
          />
          <DailyTaskCard
            dayNo={1}
            status="in_progress"
            isActiveDay={true}
            isFocusRoadmap={true}
            topics={[
              {
                plan_item_id: 'pi-1',
                topic_id: 't1',
                title: 'HTTP Status Codes',
              },
            ]}
          />
        </div>,
        { locale: 'bn' },
      );

      expect(screen.getByText(bn.dashboard.techUpdates.heading)).toBeInTheDocument();
      expect(
        screen.getAllByText(bn.roadmap.phaseStatuses.in_progress).length,
      ).toBeGreaterThan(0);
      expect(screen.getByText(bn.today.explanation.subtitle)).toBeInTheDocument();
      expect(
        screen.getByText(bn.today.resources.types.official_docs),
      ).toBeInTheDocument();
      expect(screen.getByText(bn.dailyPlan.taskCard.todayBadge)).toBeInTheDocument();
      unmount();

      renderWithLocale(
        <DailyTaskCard
          dayNo={1}
          status="in_progress"
          isActiveDay={true}
          isFocusRoadmap={true}
          topics={[
            {
              plan_item_id: 'pi-1',
              topic_id: 't1',
              title: 'HTTP Status Codes',
            },
          ]}
        />,
        { locale: 'en' },
      );
      expect(screen.getByText(en.dailyPlan.taskCard.todayBadge)).toBeInTheDocument();
    });

    it('renders Quiz, Progress, Mentor, and Tech Updates components in Bangla and English', () => {
      const { unmount } = renderWithLocale(
        <div>
          <ConfirmUnansweredModal
            open={true}
            unansweredCount={3}
            totalCount={20}
            onClose={vi.fn()}
            onConfirmSubmit={vi.fn()}
          />
          <SkillProgressBadge state="proficient" />
          <AIChatMessage
            message={{
              id: 'm1',
              role: 'assistant',
              content: 'আপনার অগ্রগতি ভালো।',
              language: 'bn',
              created_at: '2026-03-15T10:00:00.000Z',
              deliveryState: 'sent',
            }}
          />
          <TechUpdateCard update={makeTechUpdate()} />
        </div>,
        { locale: 'bn' },
      );

      expect(screen.getByText(bn.quiz.confirmModal.title)).toBeInTheDocument();
      expect(screen.getByText(bn.progress.states.proficient)).toBeInTheDocument();
      expect(
        screen.getByLabelText(bn.mentor.message.assistantMessageAria),
      ).toBeInTheDocument();
      expect(
        screen.getByText(bn.techUpdates.releaseStatus.released),
      ).toBeInTheDocument();
      unmount();

      renderWithLocale(<SkillProgressBadge state="proficient" />, {
        locale: 'en',
      });
      expect(screen.getByText(en.progress.states.proficient)).toBeInTheDocument();
    });

    it('renders Profile, Career Goals, Settings (with interactive in-page language switch), and Admin views in Bangla and English', () => {
      const noopInvoke = vi.fn() as unknown as M05Invoke;
      const { unmount } = renderWithLocale(
        <div>
          <ProfileSetupForm
            mode="standalone"
            initialProfile={makeProfile()}
            initialFullName="মেহেদী হাসান"
            initialContact={{
              email: 'mehedi@example.com',
              emailVerified: true,
              phone: '',
              phoneVerified: false,
            }}
          />
          <CareerPreferencesCard profile={makeProfile()} invoke={noopInvoke} />
          <LearningSettingsForm
            initialProfile={makeProfile()}
            isSuspended={false}
          />
          <AdminDataTable
            regionLabel="ব্যবহারকারী তালিকা"
            columns={[{ key: 'name', header: 'নাম', render: (r: { name: string }) => r.name }]}
            rows={[]}
            rowKey={(r) => r.name}
          />
          <UserStatusBadge status="active" />
        </div>,
        { locale: 'bn' },
      );

      expect(
        screen.getByLabelText(bn.onboarding.profile.fullNameLabel),
      ).toHaveValue('মেহেদী হাসান');
      expect(
        screen.getByText(bn.careerGoals.preferences.heading),
      ).toBeInTheDocument();
      expect(
        screen.getByText(bn.settings.learning.heading),
      ).toBeInTheDocument();
      expect(screen.getByText(bn.admin.table.emptyTitle)).toBeInTheDocument();
      expect(screen.getByText(bn.admin.status.active)).toBeInTheDocument();
      expect(getFeatureLabel('ai_mentor', 'bn')).toBe(
        bn.admin.featureLabels.ai_mentor.label,
      );
      expect(getFeatureLabel('ai_mentor', 'en')).toBe(
        en.admin.featureLabels.ai_mentor.label,
      );

      // Verify in-page UI Language selector in Settings switches locale live without mutating EP-P04 form fields
      const langSelector = screen.getByTestId('settings-language-selector');
      expect(langSelector.closest('form')).toBeNull();
      const enOptionBtn = within(langSelector).getByRole('button', {
        name: bn.settings.learning.language.enLabel,
      });
      fireEvent.click(enOptionBtn);

      expect(document.documentElement.lang).toBe('en');
      expect(parseLocaleFromCookieHeader(document.cookie)).toBe('en');
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(en.settings.learning.heading),
      ).toBeInTheDocument();
      unmount();
    });

    it('returns malformed timestamps unchanged from formatDate and re-translates visible clientErrors & skill removal notices on locale switch', () => {
      expect(formatDate('invalid', 'bn')).toBe('invalid');
      expect(formatDate('invalid', 'en')).toBe('invalid');

      const noopInvoke = vi.fn() as unknown as M05Invoke;
      const { unmount } = renderWithLocale(
        <div>
          <LanguageSwitcher />
          <LoginForm />
          <SkillsSetupForm
            initialProfile={makeProfile({
              existing_skills: [
                {
                  skill_id: 'skill-ts',
                  name: 'TypeScript',
                  learning_state: 'learning',
                },
              ],
            })}
            invoke={noopInvoke}
          />
        </div>,
        { locale: 'bn' },
      );

      // Trigger LoginForm client validation error in Bangla
      fireEvent.click(
        screen.getByRole('button', { name: bn.auth.login.submitButton }),
      );
      expect(screen.getByText(bn.validation.emailRequired)).toBeInTheDocument();

      // Trigger SkillsSetupForm removal notice in Bangla
      fireEvent.click(
        screen.getByRole('button', { name: 'TypeScript সরান' }),
      );
      expect(screen.getByText('TypeScript সরানো হয়েছে।')).toBeInTheDocument();

      // Toggle locale to English live via LanguageSwitcher
      const switcher = screen.getByRole('group', {
        name: bn.common.languageSwitcher.groupLabel,
      });
      fireEvent.click(within(switcher).getByRole('button', { name: 'EN' }));

      // Both visible clientErrors and skill removal notice must re-translate immediately
      expect(screen.getByText(en.validation.emailRequired)).toBeInTheDocument();
      expect(screen.getByText('Removed TypeScript.')).toBeInTheDocument();
      unmount();
    });
  });
});
