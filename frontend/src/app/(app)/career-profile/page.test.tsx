import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CareerGoalResponse, ProfileResponse } from '@/lib/api/client';
import type { CareerProfileViewProps } from '@/components/career/career-profile-view';
import { ApiError, NetworkError } from '@/lib/api/client';

const {
  mockRedirect,
  mockGetAppUserResult,
  mockGetSession,
  mockDispatchM05Operation,
  mockCareerProfileView,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((path: string): never => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  mockGetAppUserResult: vi.fn(),
  mockGetSession: vi.fn(),
  mockDispatchM05Operation: vi.fn(),
  mockCareerProfileView: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}));

vi.mock('@/lib/auth/user', () => ({
  getAppUserResult: mockGetAppUserResult,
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

vi.mock('@/components/ui/app-shell-context', () => ({
  AppShellSync: () => null,
}));

vi.mock('@/components/career/career-profile-view', () => ({
  CareerProfileView: (props: CareerProfileViewProps) => {
    mockCareerProfileView(props);
    return (
      <div data-testid="career-profile-view">
        Recovered:{props.initialClarifyingGoal?.id ?? 'none'}|Clean:
        {String(Boolean(props.shouldCleanGoalIdParam))}|RecoveryGoal:
        {props.initialRecoveryGoalId ?? 'none'}|HasRecoveryErr:
        {String(Boolean(props.initialRecoveryError))}
      </div>
    );
  },
}));

import CareerProfilePage from './page';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';
const SECOND_UUID = '22222222-2222-4222-8222-222222222222';

const PROFILE: ProfileResponse = {
  current_role: 'Student',
  education: null,
  experience_level: 'junior',
  existing_skills: [],
  existing_skills_none: true,
  learning_preference: 'hands_on',
  preferred_daily_hours: 2,
  timezone: 'Asia/Dhaka',
  timezone_detected: true,
  active_career_goal_ids: [VALID_UUID],
  profile_complete: false,
  missing_fields: [],
  updated_at: '2026-12-01T00:00:00.000Z',
};

function makeGoal(
  id: string,
  status: CareerGoalResponse['status'],
): CareerGoalResponse {
  return {
    id,
    goal_text: 'Backend developer',
    status,
    clarification_round: status === 'clarifying' ? 1 : 0,
    clarification_question: status === 'clarifying' ? 'Which stack?' : null,
    proposed_role:
      status === 'clarifying'
        ? null
        : { canonical_role_id: 'r-backend', name: 'Backend Development' },
    alternative_roles: [
      {
        canonical_role_id: 'r-fullstack',
        name: 'Full-Stack Development',
        rationale: null,
      },
    ],
    suggested_level: 'junior',
    target_level: status === 'confirmed' ? 'mid' : null,
    roadmap_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

describe('CareerProfilePage RSC (/career-profile?goalId= recovery)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAppUserResult.mockResolvedValue({
      status: 'authenticated',
      data: {
        id: 'user-1',
        email: 'learner@example.com',
        phone: null,
        role: 'USER',
        status: 'active',
        linked_providers: ['email'],
        verified_contact: true,
      },
    });
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-valid' } },
    });
  });

  it('loads goals and profile without calling EP-C03 when goalId query param is absent', async () => {
    const goal = makeGoal(VALID_UUID, 'awaiting_confirmation');
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return { items: [goal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      throw new Error(`Unexpected op ${op}`);
    });

    const tree = await CareerProfilePage({ searchParams: Promise.resolve({}) });
    render(tree);

    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      'Recovered:none|Clean:false',
    );
    expect(mockDispatchM05Operation).not.toHaveBeenCalledWith(
      expect.anything(),
      'getCareerGoal',
      expect.anything(),
    );
  });

  it('restores an awaiting_confirmation goal via authenticated read-only EP-C03 without any mutation calls', async () => {
    const goal = makeGoal(VALID_UUID, 'awaiting_confirmation');
    mockDispatchM05Operation.mockImplementation(async (_token, op, input) => {
      if (op === 'listCareerGoals') {
        return { items: [goal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        expect(input).toEqual({ id: VALID_UUID });
        return goal;
      }
      throw new Error(`Unexpected op ${op}`);
    });

    const tree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: VALID_UUID }),
    });
    render(tree);

    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      `Recovered:${VALID_UUID}|Clean:false`,
    );
    expect(mockDispatchM05Operation).toHaveBeenCalledWith(
      'tok-valid',
      'getCareerGoal',
      { id: VALID_UUID },
    );
    expect(mockDispatchM05Operation).not.toHaveBeenCalledWith(
      expect.anything(),
      'createCareerGoal',
      expect.anything(),
    );
    expect(mockDispatchM05Operation).not.toHaveBeenCalledWith(
      expect.anything(),
      'generateRoadmap',
      expect.anything(),
    );
  });

  it('restores a clarifying goal via EP-C03 across refresh', async () => {
    const clarifyingGoal = makeGoal(SECOND_UUID, 'clarifying');
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return {
          items: [clarifyingGoal],
          meta: { limit: 100, next_cursor: null },
        };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') return clarifyingGoal;
      throw new Error(`Unexpected op ${op}`);
    });

    const tree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: SECOND_UUID }),
    });
    render(tree);

    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      `Recovered:${SECOND_UUID}|Clean:false`,
    );
  });

  it('falls back cleanly and marks URL cleanup when goalId is invalid UUID, missing/foreign (404), or already confirmed', async () => {
    const confirmedGoal = makeGoal(VALID_UUID, 'confirmed');

    // 1. Invalid UUID -> skips EP-C03 entirely
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return {
          items: [confirmedGoal],
          meta: { limit: 100, next_cursor: null },
        };
      }
      if (op === 'getProfile') return PROFILE;
      throw new Error(`Should not call ${op}`);
    });
    const invalidTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: 'not-a-valid-uuid' }),
    });
    const r1 = render(invalidTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      'Recovered:none|Clean:true',
    );
    expect(
      (mockCareerProfileView.mock.lastCall?.[0] as CareerProfileViewProps)
        .cleanGoalIdParamValue,
    ).toBe('not-a-valid-uuid');
    r1.unmount();

    // 2. Foreign / missing goal (404 from EP-C03) -> falls back without exposing resource info
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return {
          items: [confirmedGoal],
          meta: { limit: 100, next_cursor: null },
        };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        throw new ApiError(404, 'Not found', 'RESOURCE_NOT_FOUND');
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const foreignTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: SECOND_UUID }),
    });
    const r2 = render(foreignTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      'Recovered:none|Clean:true',
    );
    r2.unmount();

    // 2b. Forbidden foreign goal (403 from EP-C03) -> cleans goalId without exposing resource info
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return {
          items: [confirmedGoal],
          meta: { limit: 100, next_cursor: null },
        };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        throw new ApiError(403, 'Forbidden', 'FORBIDDEN');
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const forbiddenTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: SECOND_UUID }),
    });
    const r2b = render(forbiddenTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      'Recovered:none|Clean:true|RecoveryGoal:none|HasRecoveryErr:false',
    );
    r2b.unmount();

    // 3. Already-confirmed goal -> falls back to normal list and cleans goalId
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return {
          items: [confirmedGoal],
          meta: { limit: 100, next_cursor: null },
        };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') return confirmedGoal;
      throw new Error(`Unexpected op ${op}`);
    });
    const confirmedTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: VALID_UUID }),
    });
    render(confirmedTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      'Recovered:none|Clean:true|RecoveryGoal:none|HasRecoveryErr:false',
    );
  });

  it('preserves goalId and passes a retryable recovery error on transient network failure and HTTP 500', async () => {
    const pendingGoal = makeGoal(VALID_UUID, 'awaiting_confirmation');

    // 1. Network failure during EP-C03 lookup -> MUST NOT clean goalId
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return { items: [pendingGoal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        throw new NetworkError();
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const networkTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: VALID_UUID }),
    });
    const rNet = render(networkTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      `Recovered:none|Clean:false|RecoveryGoal:${VALID_UUID}|HasRecoveryErr:true`,
    );
    const netProps = mockCareerProfileView.mock.lastCall?.[0] as CareerProfileViewProps;
    expect(netProps.shouldCleanGoalIdParam).toBe(false);
    expect(netProps.initialRecoveryGoalId).toBe(VALID_UUID);
    expect(netProps.initialRecoveryError?.kind).toBe('mapped');
    if (netProps.initialRecoveryError?.kind === 'mapped') {
      expect(netProps.initialRecoveryError.error.status).toBeNull();
      expect(netProps.initialRecoveryError.error.retryable).toBe(true);
    }
    rNet.unmount();

    // 2. HTTP 500 during EP-C03 lookup -> MUST NOT clean goalId
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return { items: [pendingGoal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        throw new ApiError(500, 'Internal server error', 'INTERNAL_ERROR', 'req-500');
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const serverErrTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: VALID_UUID }),
    });
    render(serverErrTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      `Recovered:none|Clean:false|RecoveryGoal:${VALID_UUID}|HasRecoveryErr:true`,
    );
    const errProps = mockCareerProfileView.mock.lastCall?.[0] as CareerProfileViewProps;
    expect(errProps.shouldCleanGoalIdParam).toBe(false);
    expect(errProps.cleanGoalIdParamValue).toBeNull();
    expect(errProps.initialRecoveryGoalId).toBe(VALID_UUID);
    expect(errProps.initialRecoveryError?.kind).toBe('mapped');
    if (errProps.initialRecoveryError?.kind === 'mapped') {
      expect(errProps.initialRecoveryError.error.status).toBe(500);
      expect(errProps.initialRecoveryError.error.retryable).toBe(true);
    }
  });

  it('T4a: normalizes uppercase/mixed-case valid UUID goalId to canonical lowercase for EP-C03 and recovery props', async () => {
    const UPPER_UUID = '11111111-1111-4111-8111-11111111111A';
    const LOWER_UUID = UPPER_UUID.toLowerCase();
    const pendingGoal = makeGoal(LOWER_UUID, 'awaiting_confirmation');

    // 1. Successful EP-C03 recovery with uppercase ?goalId= -> requests canonical lowercase UUID
    mockDispatchM05Operation.mockImplementation(async (_token, op, input) => {
      if (op === 'listCareerGoals') {
        return { items: [pendingGoal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        expect(input).toEqual({ id: LOWER_UUID });
        return pendingGoal;
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const okTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: UPPER_UUID }),
    });
    const rOk = render(okTree);
    expect(screen.getByTestId('career-profile-view')).toHaveTextContent(
      `Recovered:${LOWER_UUID}|Clean:false`,
    );
    rOk.unmount();

    // 2. Transient 500 failure with uppercase ?goalId= -> initialRecoveryGoalId is canonical lowercase
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return { items: [pendingGoal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      if (op === 'getCareerGoal') {
        throw new ApiError(500, 'Transient 500', 'INTERNAL_ERROR', 'req-upper-500');
      }
      throw new Error(`Unexpected op ${op}`);
    });
    const errTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: UPPER_UUID }),
    });
    const rErr = render(errTree);
    const errProps = mockCareerProfileView.mock.lastCall?.[0] as CareerProfileViewProps;
    expect(errProps.initialRecoveryGoalId).toBe(LOWER_UUID);
    expect(errProps.shouldCleanGoalIdParam).toBe(false);
    rErr.unmount();

    // 3. Invalid non-UUID param preserves exact raw value for cleanup (no case alteration)
    mockDispatchM05Operation.mockImplementation(async (_token, op) => {
      if (op === 'listCareerGoals') {
        return { items: [pendingGoal], meta: { limit: 100, next_cursor: null } };
      }
      if (op === 'getProfile') return PROFILE;
      throw new Error(`Should not call ${op}`);
    });
    const invalidTree = await CareerProfilePage({
      searchParams: Promise.resolve({ goalId: 'Not-A-UUID' }),
    });
    render(invalidTree);
    const invalidProps = mockCareerProfileView.mock.lastCall?.[0] as CareerProfileViewProps;
    expect(invalidProps.shouldCleanGoalIdParam).toBe(true);
    expect(invalidProps.cleanGoalIdParamValue).toBe('Not-A-UUID');
  });

  it('enforces unauthenticated and suspended guards', async () => {
    mockGetAppUserResult.mockResolvedValueOnce({ status: 'unauthenticated' });
    await expect(
      CareerProfilePage({ searchParams: Promise.resolve({ goalId: VALID_UUID }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/login');

    mockGetAppUserResult.mockResolvedValueOnce({
      status: 'authenticated',
      data: { id: 'user-s', status: 'suspended', role: 'USER' },
    });
    await expect(
      CareerProfilePage({ searchParams: Promise.resolve({ goalId: VALID_UUID }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/settings');
  });
});
