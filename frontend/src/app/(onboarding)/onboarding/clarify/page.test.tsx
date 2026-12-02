import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiError,
  type CareerGoalResponse,
  type JobStatusDTO,
} from '@/lib/api/client';
import type { GoalClarifyFormProps } from '@/components/onboarding/goal-clarify-form';

const {
  mockRedirect,
  mockGetAppSessionStateResult,
  mockGetSession,
  mockDispatchM05Operation,
  mockGoalClarifyForm,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((path: string): never => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  mockGetAppSessionStateResult: vi.fn(),
  mockGetSession: vi.fn(),
  mockDispatchM05Operation: vi.fn(),
  mockGoalClarifyForm: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/auth/user', () => ({
  getAppSessionStateResult: mockGetAppSessionStateResult,
}));

vi.mock('@/lib/auth/actions', () => ({
  withSingleSessionRefresh: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: vi.fn().mockResolvedValue({
    auth: { getSession: mockGetSession },
  }),
}));

vi.mock('@/lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/client')>();
  return {
    ...actual,
    dispatchM05Operation: mockDispatchM05Operation,
  };
});

vi.mock('@/components/onboarding/goal-clarify-form', () => ({
  GoalClarifyForm: (props: GoalClarifyFormProps) => {
    mockGoalClarifyForm(props);
    return (
      <div data-testid="goal-clarify-form">
        Goal:{props.goal?.id ?? 'none'}|Job:{props.initialJob?.job_id ?? 'none'}
        |JobErr:{props.initialJobError ? 'yes' : 'no'}
      </div>
    );
  },
}));

import OnboardingClarifyPage from './page';

const GOAL_ID = '11111111-1111-4111-8111-111111111111';
const JOB_ID = '22222222-2222-4222-8222-222222222222';

const CONFIRMED_GOAL: CareerGoalResponse = {
  id: GOAL_ID,
  goal_text: 'Backend developer',
  status: 'confirmed',
  clarification_round: 0,
  clarification_question: null,
  proposed_role: { canonical_role_id: 'role-1', name: 'Backend Development' },
  alternative_roles: [],
  suggested_level: 'mid',
  target_level: 'mid',
  roadmap_id: null,
  created_at: '2026-11-01T00:00:00.000Z',
};

const ACTIVE_JOB: JobStatusDTO = {
  job_id: JOB_ID,
  kind: 'roadmap_generate',
  status: 'preparing',
  result_ref: null,
  error: null,
  retryable: false,
  created_at: '2026-11-01T00:00:00.000Z',
  finished_at: null,
};

describe('OnboardingClarifyPage RSC (/onboarding/clarify — R17 reload & recovery)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-123' } },
    });
    mockGetAppSessionStateResult.mockResolvedValue({
      status: 'authenticated',
      data: {
        user: {
          id: 'user-1',
          email: 'mehedi@example.com',
          phone: null,
          role: 'USER',
          status: 'active',
          linked_providers: ['email'],
          verified_contact: true,
        },
        effective_access: {
          roadmap_generator: true,
        },
      },
    });
  });

  it('redirects bare /onboarding/clarify (no goalId) to /onboarding', async () => {
    await expect(
      OnboardingClarifyPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('NEXT_REDIRECT:/onboarding');
    expect(mockRedirect).toHaveBeenCalledWith('/onboarding');
    expect(mockDispatchM05Operation).not.toHaveBeenCalled();
  });

  it('enforces auth, suspension, and admin workspace isolation', async () => {
    mockGetAppSessionStateResult.mockResolvedValueOnce({
      status: 'unauthenticated',
      data: null,
    });
    const expectedClarifyLoginRedirect = `/login?next=${encodeURIComponent(
      `/onboarding/clarify?goalId=${GOAL_ID}`,
    )}`;
    await expect(
      OnboardingClarifyPage({
        searchParams: Promise.resolve({ goalId: GOAL_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedClarifyLoginRedirect}`);

    mockGetAppSessionStateResult.mockResolvedValueOnce({
      status: 'authenticated',
      data: {
        user: { id: 'u-s', role: 'USER', status: 'suspended' },
        effective_access: {},
      },
    });
    await expect(
      OnboardingClarifyPage({
        searchParams: Promise.resolve({ goalId: GOAL_ID }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/settings');

    mockGetAppSessionStateResult.mockResolvedValueOnce({
      status: 'authenticated',
      data: {
        user: { id: 'u-a', role: 'ADMIN', status: 'active' },
        effective_access: {},
      },
    });
    await expect(
      OnboardingClarifyPage({
        searchParams: Promise.resolve({ goalId: GOAL_ID }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/admin');
  });

  it('restores goalId and active jobId on page reload via EP-C03 + EP-J01 without ever calling EP-R01', async () => {
    mockDispatchM05Operation.mockImplementation(
      async (_token: string, op: string) => {
        if (op === 'getCareerGoal') return CONFIRMED_GOAL;
        if (op === 'getJobStatus') return ACTIVE_JOB;
        throw new Error(`Unexpected op: ${op}`);
      },
    );

    const tree = await OnboardingClarifyPage({
      searchParams: Promise.resolve({ goalId: GOAL_ID, jobId: JOB_ID }),
    });
    render(tree);

    expect(screen.getByTestId('goal-clarify-form')).toHaveTextContent(
      `Goal:${GOAL_ID}|Job:${JOB_ID}|JobErr:no`,
    );
    expect(mockDispatchM05Operation).toHaveBeenCalledWith(
      'tok-123',
      'getCareerGoal',
      { id: GOAL_ID },
    );
    expect(mockDispatchM05Operation).toHaveBeenCalledWith(
      'tok-123',
      'getJobStatus',
      { jobId: JOB_ID },
    );
    expect(mockDispatchM05Operation).not.toHaveBeenCalledWith(
      expect.anything(),
      'generateRoadmap',
      expect.anything(),
    );
    expect(mockGoalClarifyForm).toHaveBeenCalledWith(
      expect.objectContaining({
        goal: CONFIRMED_GOAL,
        showGenerateHandoff: true,
        syncUrlWithJob: true,
        initialJob: ACTIVE_JOB,
        initialJobId: JOB_ID,
        initialJobError: null,
        roadmapFeatureEnabled: true,
      }),
    );
  });

  it('preserves goalId and jobId in /login?next=... when EP-J01 returns 401 requiresSignIn on reload', async () => {
    mockDispatchM05Operation.mockImplementation(
      async (_token: string, op: string) => {
        if (op === 'getCareerGoal') return CONFIRMED_GOAL;
        if (op === 'getJobStatus') {
          throw new ApiError(401, 'Session expired', 'AUTH_REQUIRED');
        }
        throw new Error(`Unexpected op: ${op}`);
      },
    );

    const expectedNext = encodeURIComponent(
      `/onboarding/clarify?goalId=${GOAL_ID}&jobId=${JOB_ID}`,
    );
    await expect(
      OnboardingClarifyPage({
        searchParams: Promise.resolve({ goalId: GOAL_ID, jobId: JOB_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:/login?next=${expectedNext}`);
  });

  it('passes documented unavailable error when jobId returns 404 JOB_NOT_FOUND while preserving the confirmed goal', async () => {
    mockDispatchM05Operation.mockImplementation(
      async (_token: string, op: string) => {
        if (op === 'getCareerGoal') return CONFIRMED_GOAL;
        if (op === 'getJobStatus') {
          throw new ApiError(404, 'Job not found', 'JOB_NOT_FOUND');
        }
        throw new Error(`Unexpected op: ${op}`);
      },
    );

    const tree = await OnboardingClarifyPage({
      searchParams: Promise.resolve({ goalId: GOAL_ID, jobId: JOB_ID }),
    });
    render(tree);

    expect(screen.getByTestId('goal-clarify-form')).toHaveTextContent(
      `Goal:${GOAL_ID}|Job:none|JobErr:yes`,
    );
    expect(mockGoalClarifyForm).toHaveBeenCalledWith(
      expect.objectContaining({
        goal: CONFIRMED_GOAL,
        initialJob: null,
        initialJobError: expect.objectContaining({
          kind: 'mapped',
          error: expect.objectContaining({ code: 'JOB_NOT_FOUND' }),
        }),
      }),
    );
  });

  it('rejects a foreign/wrong-kind job (e.g. quiz_generate) as unavailable instead of resuming it', async () => {
    mockDispatchM05Operation.mockImplementation(
      async (_token: string, op: string) => {
        if (op === 'getCareerGoal') return CONFIRMED_GOAL;
        if (op === 'getJobStatus') {
          return {
            ...ACTIVE_JOB,
            kind: 'quiz_generate',
            status: 'succeeded',
            result_ref: { type: 'quiz_attempt', id: 'attempt-1' },
          };
        }
        throw new Error(`Unexpected op: ${op}`);
      },
    );

    const tree = await OnboardingClarifyPage({
      searchParams: Promise.resolve({ goalId: GOAL_ID, jobId: JOB_ID }),
    });
    render(tree);

    expect(screen.getByTestId('goal-clarify-form')).toHaveTextContent(
      `Goal:${GOAL_ID}|Job:none|JobErr:yes`,
    );
  });
});
