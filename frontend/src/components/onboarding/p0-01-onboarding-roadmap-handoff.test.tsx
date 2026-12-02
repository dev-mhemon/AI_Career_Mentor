import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiError,
  NetworkError,
  generateRoadmap,
  getJobStatus,
  listCareerGoals,
  listRoadmaps,
  type CareerGoalResponse,
  type JobAcceptedDTO,
  type JobStatusDTO,
} from '@/lib/api/client';
import { mapApiError, type M05Invoke } from '@/lib/api/error-mapper';
import { renderWithLocale } from '@/lib/i18n/test-utils';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { GoalClarifyForm } from './goal-clarify-form';
import {
  RoadmapGenerateHandoff,
  buildOnboardingClarifyUrl,
  validateRoadmapJobResult,
} from '@/components/roadmap/roadmap-generate-handoff';
import { RoadmapsHubView } from '@/components/roadmap/roadmaps-hub-view';

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
    refresh: mockRefresh,
  }),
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

vi.mock('@/lib/api/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/client')>(
    '@/lib/api/client',
  );
  return {
    ...actual,
    generateRoadmap: vi.fn(),
    getJobStatus: vi.fn(),
    listRoadmaps: vi.fn(),
    listCareerGoals: vi.fn(),
  };
});

const GOAL_1 = '11111111-1111-4111-8111-111111111111';
const GOAL_2 = '22222222-2222-4222-8222-222222222222';
const JOB_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const JOB_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ROADMAP_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function makeGoal(
  overrides: Partial<CareerGoalResponse> = {},
): CareerGoalResponse {
  return {
    id: GOAL_1,
    goal_text: 'Backend developer with Node.js',
    status: 'awaiting_confirmation',
    clarification_round: 0,
    clarification_question: null,
    proposed_role: {
      canonical_role_id: 'role-backend',
      name: 'Backend Development',
    },
    alternative_roles: [
      {
        canonical_role_id: 'role-fullstack',
        name: 'Full-Stack Development',
        rationale: null,
      },
      {
        canonical_role_id: 'role-devops',
        name: 'DevOps Engineering',
        rationale: 'Infrastructure focus',
      },
    ],
    suggested_level: 'junior',
    target_level: null,
    roadmap_id: null,
    created_at: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

function makeInvoke(handler: (op: string, input: unknown) => unknown) {
  const fn = vi.fn(async (op: string, input: unknown) => handler(op, input));
  return fn as unknown as M05Invoke & typeof fn;
}

describe('P0-01 Unit & Integration: Target Level Confirmation, Handoff, R17 Recovery & Hub Empty State', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/onboarding');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  describe('Workstream A — Target Career Level Confirmation', () => {
    it('defaults selector to AI suggested_level, displays AI badge, and allows overriding Junior -> Mid and Mid -> Senior', async () => {
      const invoke = makeInvoke((op, input) => {
        if (op === 'confirmCareerGoal') {
          const body = (
            input as { body: { canonical_role_id: string; target_level: 'junior' | 'mid' | 'senior' } }
          ).body;
          return {
            ok: true,
            data: makeGoal({
              status: 'confirmed',
              target_level: body.target_level,
              proposed_role: {
                canonical_role_id: body.canonical_role_id,
                name: 'Backend Development',
              },
            }),
          };
        }
        return { ok: true, data: makeGoal() };
      });

      const { unmount } = render(
        <GoalClarifyForm
          goal={makeGoal({ suggested_level: 'junior' })}
          showGenerateHandoff
          invoke={invoke}
        />,
      );

      const levelSelect = screen.getByLabelText(/target career level/i);
      expect(levelSelect).toHaveValue('junior');
      expect(screen.getByTestId('ai-suggested-level-badge')).toHaveTextContent(
        'AI suggested: Junior',
      );

      // Change Junior -> Mid
      fireEvent.change(levelSelect, { target: { value: 'mid' } });
      expect(levelSelect).toHaveValue('mid');
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));

      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
          id: GOAL_1,
          body: { canonical_role_id: 'role-backend', target_level: 'mid' },
        }),
      );
      expect(
        await screen.findByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId('confirmed-target-level-badge'),
      ).toHaveTextContent('Mid');
      unmount();

      // Now test Mid -> Senior + selecting an alternative canonical role
      invoke.mockClear();
      render(
        <GoalClarifyForm
          goal={makeGoal({ suggested_level: 'mid' })}
          showGenerateHandoff
          invoke={invoke}
        />,
      );

      const levelSelect2 = screen.getByLabelText(/target career level/i);
      expect(levelSelect2).toHaveValue('mid');
      expect(screen.getByTestId('ai-suggested-level-badge')).toHaveTextContent(
        'AI suggested: Mid',
      );

      const group = screen.getByRole('radiogroup', {
        name: 'Career role options',
      });
      const radios = within(group).getAllByRole('radio');
      fireEvent.click(radios[1]); // Full-Stack Development (alternative)
      fireEvent.change(levelSelect2, { target: { value: 'senior' } });
      expect(levelSelect2).toHaveValue('senior');

      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
          id: GOAL_1,
          body: { canonical_role_id: 'role-fullstack', target_level: 'senior' },
        }),
      );
    });

    it('never invents a career level when API supplies suggested_level=null and requires explicit selection', () => {
      const invoke = makeInvoke(() => ({ ok: true, data: makeGoal() }));
      render(
        <GoalClarifyForm
          goal={makeGoal({ suggested_level: null, target_level: null })}
          showGenerateHandoff
          invoke={invoke}
        />,
      );

      const levelSelect = screen.getByLabelText(/target career level/i);
      expect(levelSelect).toHaveValue('');
      expect(
        screen.queryByTestId('ai-suggested-level-badge'),
      ).not.toBeInTheDocument();
      const confirmBtn = screen.getByRole('button', { name: /^confirm role$/i });
      expect(confirmBtn).toBeDisabled();

      fireEvent.blur(levelSelect);
      expect(
        screen.getByText(en.onboarding.clarify.targetLevelError),
      ).toBeInTheDocument();

      // Selecting Senior enables confirmation
      fireEvent.change(levelSelect, { target: { value: 'senior' } });
      expect(confirmBtn).toBeEnabled();
    });

    it('preserves selected role and overridden target_level across retryable network failures', async () => {
      let attempt = 0;
      const invoke = makeInvoke((op, input) => {
        if (op === 'confirmCareerGoal') {
          attempt += 1;
          if (attempt === 1) {
            return { ok: false, error: mapApiError(new NetworkError()) };
          }
          const body = (
            input as { body: { canonical_role_id: string; target_level: 'junior' | 'mid' | 'senior' } }
          ).body;
          return {
            ok: true,
            data: makeGoal({
              status: 'confirmed',
              target_level: body.target_level,
              proposed_role: {
                canonical_role_id: body.canonical_role_id,
                name: 'DevOps Engineering',
              },
            }),
          };
        }
        return { ok: true, data: makeGoal() };
      });

      render(
        <GoalClarifyForm
          goal={makeGoal({ suggested_level: 'junior' })}
          showGenerateHandoff
          invoke={invoke}
        />,
      );

      const radios = within(
        screen.getByRole('radiogroup', { name: 'Career role options' }),
      ).getAllByRole('radio');
      fireEvent.click(radios[2]); // DevOps Engineering
      fireEvent.change(screen.getByLabelText(/target career level/i), {
        target: { value: 'senior' },
      });

      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();

      // Selected alternative role and overridden target level are BOTH preserved
      expect(radios[2]).toHaveAttribute('aria-checked', 'true');
      expect(screen.getByLabelText(/target career level/i)).toHaveValue(
        'senior',
      );

      // Retry submits exact preserved values
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => expect(attempt).toBe(2));
      expect(invoke).toHaveBeenLastCalledWith('confirmCareerGoal', {
        id: GOAL_1,
        body: { canonical_role_id: 'role-devops', target_level: 'senior' },
      });
    });

    it('renders level confirmation and post-confirmation handoff in Bangla (bn)', async () => {
      const invoke = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return {
            ok: true,
            data: makeGoal({ status: 'confirmed', target_level: 'mid' }),
          };
        }
        return { ok: true, data: makeGoal() };
      });

      renderWithLocale(
        <GoalClarifyForm
          goal={makeGoal({ suggested_level: 'mid' })}
          showGenerateHandoff
          invoke={invoke}
        />,
        { locale: 'bn' },
      );

      const levelSelect = screen.getByLabelText(
        bn.onboarding.clarify.targetLevelLabel,
      );
      expect(levelSelect).toHaveValue('mid');
      expect(screen.getByTestId('ai-suggested-level-badge')).toHaveTextContent(
        bn.onboarding.goal.levelMid,
      );

      fireEvent.click(
        screen.getByRole('button', {
          name: bn.onboarding.clarify.confirmRoleButton,
        }),
      );

      expect(
        await screen.findByRole('button', {
          name: bn.roadmap.generate.primaryOnboardingCta,
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', {
          name: bn.onboarding.clarify.skipToDashboard,
        }),
      ).toHaveAttribute('href', '/dashboard');
    });
  });

  describe('Workstreams B & C — Idempotency, R17 URL/Reload Recovery, Validation & Errors', () => {
    it('prevents duplicate EP-R01 submissions on rapid double-click and syncs R17 URL with only goalId & jobId', async () => {
      let resolveGenerate!: (val: JobAcceptedDTO) => void;
      vi.mocked(generateRoadmap).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveGenerate = resolve;
          }),
      );

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          syncClarifyUrl={true}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      const btn = screen.getByRole('button', {
        name: 'Generate My Roadmap Now',
      });
      // Rapid synchronous double-click
      fireEvent.click(btn);
      fireEvent.click(btn);

      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
      expect(btn).toBeDisabled();

      await act(async () => {
        resolveGenerate({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 2,
        });
        await Promise.resolve();
      });

      expect(window.location.pathname).toBe('/onboarding/clarify');
      expect(window.location.search).toBe(`?goalId=${GOAL_1}&jobId=${JOB_1}`);
      expect(buildOnboardingClarifyUrl(GOAL_1, JOB_1)).toBe(
        `/onboarding/clarify?goalId=${GOAL_1}&jobId=${JOB_1}`,
      );
    });

    it('resumes an existing job on reload without issuing EP-R01, polls through preparing -> succeeded, and navigates with router.replace', async () => {
      vi.useFakeTimers();
      const pollSequence: JobStatusDTO[] = [
        {
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'preparing',
          result_ref: null,
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: null,
        },
        {
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:05.000Z',
        },
      ];
      vi.mocked(getJobStatus).mockImplementation(async () => pollSequence.shift()!);

      const initialResumedJob: JobStatusDTO = {
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'queued',
        result_ref: null,
        error: null,
        retryable: false,
        created_at: '2026-11-20T00:00:00.000Z',
        finished_at: null,
      };

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          syncClarifyUrl={true}
          initialJob={initialResumedJob}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      // Must NOT issue EP-R01 automatically on reload
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();

      // Poll 1 (3s default for JobStatusDTO) -> preparing
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
      });
      expect(vi.mocked(getJobStatus)).toHaveBeenCalledWith(
        'tok-1',
        JOB_1,
        expect.any(Object),
      );
      expect(mockReplace).not.toHaveBeenCalled();

      // Poll 2 -> succeeded -> router.replace
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
      });
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
      expect(mockPush).not.toHaveBeenCalled();
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
    });

    it('validates kind, result_ref.type, and result_ref.id — rejects invalid/mismatched results without navigating', async () => {
      expect(
        validateRoadmapJobResult({
          kind: 'quiz_generate',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: false, reason: 'invalid_kind' });
      expect(
        validateRoadmapJobResult({
          kind: '',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: false, reason: 'invalid_kind' });
      expect(
        validateRoadmapJobResult({
          kind: '   ',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: false, reason: 'invalid_kind' });
      expect(
        validateRoadmapJobResult({
          kind: undefined as unknown as string,
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: false, reason: 'invalid_kind' });
      expect(
        validateRoadmapJobResult({
          kind: 'roadmap_generate',
          result_ref: { type: 'quiz_attempt', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: false, reason: 'invalid_type' });
      expect(
        validateRoadmapJobResult({
          kind: 'roadmap_generate',
          result_ref: { type: 'roadmap', id: '../admin' },
        }),
      ).toEqual({ ok: false, reason: 'missing_id' });
      expect(
        validateRoadmapJobResult({
          kind: 'roadmap_generate',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
        }),
      ).toEqual({ ok: true, roadmapId: ROADMAP_1 });

      vi.useFakeTimers();
      vi.mocked(generateRoadmap).mockResolvedValueOnce({
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: `/api/v1/jobs/${JOB_1}`,
        retry_after_seconds: 1,
      });
      const pollMock = vi.fn(
        async (): Promise<JobStatusDTO> => ({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'quiz_attempt', id: 'wrong-type-id' },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        }),
      );

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          pollJobStatus={pollMock}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be verified/i,
      );
    });

    it('handles failed job recovery: offers Retry ONLY when retryable=true and uses a fresh Idempotency-Key + updates URL on retry', async () => {
      vi.useFakeTimers();
      vi.mocked(generateRoadmap)
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 1,
        })
        .mockResolvedValueOnce({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_2}`,
          retry_after_seconds: 1,
        });

      const pollMock = vi
        .fn()
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'failed',
          result_ref: null,
          error: {
            code: 'AI_VALIDATION_FAILED',
            message: 'Validation failed',
            retryable: true,
          },
          retryable: true,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        } satisfies JobStatusDTO)
        .mockResolvedValueOnce({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:02.000Z',
          finished_at: '2026-11-20T00:00:03.000Z',
        } satisfies JobStatusDTO);

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="junior"
          levelConfirmed={true}
          syncClarifyUrl={true}
          pollJobStatus={pollMock}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      expect(screen.getByText(/could not be verified/i)).toBeInTheDocument();
      expect(mockReplace).not.toHaveBeenCalled();

      // Retry after terminal failed job -> fresh UUID key + updated URL to JOB_2
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await Promise.resolve();
      });
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(2);
      const firstKey = vi.mocked(generateRoadmap).mock.calls[0][2];
      const secondKey = vi.mocked(generateRoadmap).mock.calls[1][2];
      expect(secondKey).not.toBe(firstKey);
      expect(window.location.search).toBe(`?goalId=${GOAL_1}&jobId=${JOB_2}`);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
    });

    it('hides Retry button and disables primary CTA submission when failed job has both retry flags false (reloaded and live-polled)', async () => {
      const nonRetryableFailedJob: JobStatusDTO = {
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'failed',
        result_ref: null,
        error: {
          code: 'AI_GENERATION_FAILED',
          message: 'Permanent error',
          retryable: false,
        },
        retryable: false,
        created_at: '2026-11-20T00:00:00.000Z',
        finished_at: '2026-11-20T00:00:01.000Z',
      };

      const reloaded = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={nonRetryableFailedJob}
        />,
      );

      expect(screen.getByText(/couldn't generate/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^retry$/i }),
      ).not.toBeInTheDocument();
      const reloadedCta = screen.getByRole('button', {
        name: 'Generate Roadmap Draft',
      });
      expect(reloadedCta).toBeDisabled();
      fireEvent.click(reloadedCta);
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      reloaded.unmount();

      // Live-polled transition queued -> failed with retryable=false and error.retryable=false
      vi.useFakeTimers();
      vi.mocked(generateRoadmap).mockResolvedValueOnce({
        job_id: JOB_2,
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: `/api/v1/jobs/${JOB_2}`,
        retry_after_seconds: 1,
      });
      const pollMock = vi.fn().mockResolvedValueOnce({
        ...nonRetryableFailedJob,
        job_id: JOB_2,
      });

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          pollJobStatus={pollMock}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        await Promise.resolve();
      });
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      expect(pollMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status')).toHaveAttribute(
        'data-state',
        'failed_retryable',
      );
      expect(screen.getByText(/couldn't generate/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^retry$/i }),
      ).not.toBeInTheDocument();
      const polledCta = screen.getByRole('button', {
        name: 'Generate Roadmap Draft',
      });
      expect(polledCta).toBeDisabled();
      fireEvent.click(polledCta);
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
    });

    it('reuses the pending Idempotency-Key across both panel Retry and alert Try Again when a replacement POST fails ambiguously', async () => {
      vi.useFakeTimers();
      vi.mocked(generateRoadmap)
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 1,
        })
        .mockRejectedValueOnce(new NetworkError())
        .mockResolvedValueOnce({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_2}`,
          retry_after_seconds: 1,
        });

      const pollMock = vi.fn().mockResolvedValueOnce({
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'failed',
        result_ref: null,
        error: {
          code: 'AI_TIMEOUT',
          message: 'Timed out',
          retryable: true,
        },
        retryable: true,
        created_at: '2026-11-20T00:00:00.000Z',
        finished_at: '2026-11-20T00:00:01.000Z',
      } satisfies JobStatusDTO);

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          pollJobStatus={pollMock}
        />,
      );

      // Initial job accepted with key K1 -> fails retryably
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      // 1st replacement attempt via panel Retry -> uses fresh key K2 !== K1, then hits ambiguous NetworkError
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await Promise.resolve();
      });
      expect(screen.getByRole('alert')).toHaveTextContent(/network/i);

      const firstKey = vi.mocked(generateRoadmap).mock.calls[0][2];
      const replacementKey1 = vi.mocked(generateRoadmap).mock.calls[1][2];
      expect(replacementKey1).not.toBe(firstKey);

      // Clicking panel Retry again MUST reuse the pending replacement key K2 (not invent K3)
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await Promise.resolve();
      });
      const replacementKey2 = vi.mocked(generateRoadmap).mock.calls[2][2];
      expect(replacementKey2).toBe(replacementKey1);
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(3);
    });

    it('reuses the pending Idempotency-Key when retrying a failed replacement POST via the Alert Try Again action', async () => {
      vi.useFakeTimers();
      vi.mocked(generateRoadmap)
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 1,
        })
        .mockRejectedValueOnce(new NetworkError())
        .mockResolvedValueOnce({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_2}`,
          retry_after_seconds: 1,
        });

      const pollMock = vi.fn().mockResolvedValueOnce({
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'failed',
        result_ref: null,
        error: {
          code: 'AI_TIMEOUT',
          message: 'Timed out',
          retryable: true,
        },
        retryable: true,
        created_at: '2026-11-20T00:00:00.000Z',
        finished_at: '2026-11-20T00:00:01.000Z',
      } satisfies JobStatusDTO);

      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          pollJobStatus={pollMock}
        />,
      );

      // Initial job accepted with key K1 -> fails retryably
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      // 1st replacement attempt via panel Retry -> uses fresh key K2 !== K1, then hits ambiguous NetworkError
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await Promise.resolve();
      });
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/network/i);

      const firstKey = vi.mocked(generateRoadmap).mock.calls[0][2];
      const replacementKey1 = vi.mocked(generateRoadmap).mock.calls[1][2];
      expect(replacementKey1).not.toBe(firstKey);

      // Retrying via the Alert's actual "Try Again" button MUST reuse pending key K2 without duplicate requests
      const tryAgainBtn = screen.getByRole('button', { name: 'Try Again' });
      await act(async () => {
        fireEvent.click(tryAgainBtn);
        await Promise.resolve();
      });

      const replacementKey2 = vi.mocked(generateRoadmap).mock.calls[2][2];
      expect(replacementKey2).toBe(replacementKey1);
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(3);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        screen.getByText('Generating your roadmap draft'),
      ).toBeInTheDocument();
    });

    it('preserves job identity and blocks duplicate EP-R01 POSTs after non-retryable initial job-read errors (409, 422, 429 without retry metadata)', async () => {
      const nonDefinitiveErrors = [
        new ApiError(409, 'Transient conflict', 'RESOURCE_CONFLICT'),
        new ApiError(422, 'Unexpected validation response', 'VALIDATION_FAILED'),
        new ApiError(429, 'Rate limited without retry metadata', undefined, undefined, [], false, null),
      ];

      for (const err of nonDefinitiveErrors) {
        const pollMock = vi.fn().mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:03.000Z',
        } satisfies JobStatusDTO);

        const view = render(
          <RoadmapGenerateHandoff
            accessToken="tok-1"
            careerGoalId={GOAL_1}
            targetLevel="mid"
            levelConfirmed={true}
            initialJob={null}
            initialJobId={JOB_1}
            initialJobError={{ kind: 'raw', error: err }}
            pollJobStatus={pollMock}
            buttonLabel="Generate My Roadmap Now"
          />,
        );

        // Must NOT drop jobId, must NOT classify as JOB_NOT_FOUND, and must keep primary CTA disabled
        expect(screen.getByRole('alert')).not.toHaveTextContent(
          /could not be found|no longer available/i,
        );
        const cta = screen.getByRole('button', {
          name: 'Generate My Roadmap Now',
        });
        expect(cta).toBeDisabled();
        fireEvent.click(cta);
        expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();

        // Clicking Try Again retries EP-J01 for the preserved jobId and routes to draft on success
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
          await Promise.resolve();
        });
        expect(pollMock).toHaveBeenCalledWith(JOB_1, expect.any(AbortSignal));
        expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
        expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);

        view.unmount();
        mockReplace.mockClear();
      }
    });

    it('keeps job recovery mounted in GoalClarifyForm when goal.roadmap_id is already linked during transient 503 or active preparing reload, while preserving Open Existing Roadmap on ordinary visits', async () => {
      vi.useFakeTimers();

      // Case 1: goal.roadmap_id already linked + transient 503 on initial EP-J01 read (exercising actual invoke bridge)
      const invoke503 = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_1,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: ROADMAP_1 },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:02.000Z',
            } satisfies JobStatusDTO,
          };
        }
        return {
          ok: true,
          data: makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          }),
        };
      });

      const view503 = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={null}
          initialJobId={JOB_1}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(503, 'Temporary outage', 'AI_SERVICE_ERROR', undefined, [], true),
          }}
          invoke={invoke503}
        />,
      );

      // Recovery UI stays mounted with Try Again for EP-J01 while blocking duplicate EP-R01 via invoke
      const cta503 = screen.getByRole('button', {
        name: 'Generate My Roadmap Now',
      });
      expect(cta503).toBeDisabled();
      fireEvent.click(cta503);
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
      });
      expect(invoke503).toHaveBeenCalledWith('getJobStatus', { jobId: JOB_1 });
      expect(invoke503).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
      view503.unmount();
      mockReplace.mockClear();

      // Case 2: goal.roadmap_id already linked + active preparing job snapshot observed on reload (exercising actual invoke bridge)
      const invokePreparing = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_2,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: ROADMAP_1 },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:03.000Z',
            } satisfies JobStatusDTO,
          };
        }
        return {
          ok: true,
          data: makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          }),
        };
      });

      const viewPreparing = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'preparing',
            result_ref: null,
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: null,
          }}
          initialJobId={JOB_2}
          invoke={invokePreparing}
        />,
      );

      expect(
        screen.getByText('Generating your roadmap draft'),
      ).toBeInTheDocument();
      const ctaPreparing = screen.getByRole('button', {
        name: 'Generate My Roadmap Now',
      });
      expect(ctaPreparing).toBeDisabled();
      fireEvent.click(ctaPreparing);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
      });
      expect(invokePreparing).toHaveBeenCalledWith('getJobStatus', {
        jobId: JOB_2,
      });
      expect(invokePreparing).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
      viewPreparing.unmount();
      mockReplace.mockClear();

      const invokeNoop = makeInvoke(() => ({
        ok: true,
        data: makeGoal({
          status: 'confirmed',
          target_level: 'mid',
          roadmap_id: ROADMAP_1,
        }),
      }));

      // Case 3: ordinary visit with goal.roadmap_id and no active/recoverable job keeps Open Existing Roadmap card
      const viewOrdinary = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          invoke={invokeNoop}
        />,
      );
      expect(
        screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      viewOrdinary.unmount();

      // Case 4: definitive 404 JOB_NOT_FOUND with goal.roadmap_id keeps Open Existing Roadmap card
      render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={null}
          initialJobId={JOB_1}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(404, 'Missing job', 'JOB_NOT_FOUND'),
          }}
          invoke={invokeNoop}
        />,
      );
      expect(
        screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
    });

    it('rejects cross-goal roadmap mismatch across all three success paths (hydrated, retried read, live poll) with D1 unavailable alert and existing-roadmap link', async () => {
      vi.useFakeTimers();
      const OTHER_ROADMAP = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

      // Path 1: Hydrated already-succeeded initialJob for OTHER_ROADMAP when goal already links ROADMAP_1
      const invokePath1 = makeInvoke(() => ({
        ok: true,
        data: makeGoal({
          status: 'confirmed',
          target_level: 'mid',
          roadmap_id: ROADMAP_1,
        }),
      }));
      const view1 = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'succeeded',
            result_ref: { type: 'roadmap', id: OTHER_ROADMAP },
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: '2026-11-20T00:00:02.000Z',
          }}
          initialJobId={JOB_2}
          invoke={invokePath1}
        />,
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();
      expect(invokePath1).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      view1.unmount();

      // Path 2: Manual retry of initial job read resolves to succeeded(OTHER_ROADMAP) while goal links ROADMAP_1
      const invokePath2 = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_2,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: OTHER_ROADMAP },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:02.000Z',
            } satisfies JobStatusDTO,
          };
        }
        return {
          ok: true,
          data: makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          }),
        };
      });
      const view2 = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={null}
          initialJobId={JOB_2}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(503, 'Temporary outage', 'AI_SERVICE_ERROR', undefined, [], true),
          }}
          invoke={invokePath2}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
      });
      expect(invokePath2).toHaveBeenCalledWith('getJobStatus', {
        jobId: JOB_2,
      });
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();
      expect(invokePath2).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      view2.unmount();

      // Path 3: Live polling of preparing job resolves to succeeded(OTHER_ROADMAP) while goal links ROADMAP_1
      const invokePath3 = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_2,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: OTHER_ROADMAP },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:03.000Z',
            } satisfies JobStatusDTO,
          };
        }
        return {
          ok: true,
          data: makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          }),
        };
      });
      const view3 = render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'preparing',
            result_ref: null,
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: null,
          }}
          initialJobId={JOB_2}
          invoke={invokePath3}
        />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
      });
      expect(invokePath3).toHaveBeenCalledWith('getJobStatus', {
        jobId: JOB_2,
      });
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();
      expect(invokePath3).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      view3.unmount();
    });

    it('verifies externally resumed jobs for an unlinked goal against fresh EP-C03 data (Decision D2): blocks wrong-goal navigation, surfaces D1 link if another roadmap is linked, and navigates only when verified', async () => {
      vi.useFakeTimers();
      const OTHER_ROADMAP = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

      // Case A: Unlinked goal + hydrated wrong-goal job -> EP-C03 returns roadmap_id: null -> blocks navigation, unlocks CTA
      const invokeUnlinked = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return {
            ok: true,
            data: makeGoal({
              id: GOAL_1,
              status: 'confirmed',
              target_level: 'mid',
              roadmap_id: null,
            }),
          };
        }
        return { ok: true, data: makeGoal() };
      });
      const viewA = render(
        <GoalClarifyForm
          goal={makeGoal({
            id: GOAL_1,
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: null,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'succeeded',
            result_ref: { type: 'roadmap', id: OTHER_ROADMAP },
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: '2026-11-20T00:00:02.000Z',
          }}
          initialJobId={JOB_2}
          invoke={invokeUnlinked}
        />,
      );
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(invokeUnlinked).toHaveBeenCalledWith('getCareerGoal', {
        id: GOAL_1,
      });
      expect(invokeUnlinked).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeEnabled();
      viewA.unmount();

      // Case B: Unlinked goal + live-polled wrong-goal job -> EP-C03 reveals goal actually links ROADMAP_1 !== OTHER_ROADMAP -> D1 alert with Open Existing Roadmap link, CTA disabled
      const invokeDifferent = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_2,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: OTHER_ROADMAP },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:03.000Z',
            } satisfies JobStatusDTO,
          };
        }
        if (op === 'getCareerGoal') {
          return {
            ok: true,
            data: makeGoal({
              id: GOAL_1,
              status: 'confirmed',
              target_level: 'mid',
              roadmap_id: ROADMAP_1,
            }),
          };
        }
        return { ok: true, data: makeGoal() };
      });
      const viewB = render(
        <GoalClarifyForm
          goal={makeGoal({
            id: GOAL_1,
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: null,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'preparing',
            result_ref: null,
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: null,
          }}
          initialJobId={JOB_2}
          invoke={invokeDifferent}
        />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(invokeDifferent).toHaveBeenCalledWith('getJobStatus', {
        jobId: JOB_2,
      });
      expect(invokeDifferent).toHaveBeenCalledWith('getCareerGoal', {
        id: GOAL_1,
      });
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();
      viewB.unmount();

      // Case C: Unlinked goal + retried read resolves to succeeded(ROADMAP_1), first EP-C03 fails transiently (503) -> preserves jobId & blocks EP-R01 -> Try Again succeeds once EP-C03 confirms ROADMAP_1
      let goalReads = 0;
      const invokeTransientThenMatch = makeInvoke((op) => {
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: JOB_1,
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: ROADMAP_1 },
              error: null,
              retryable: false,
              created_at: '2026-11-20T00:00:00.000Z',
              finished_at: '2026-11-20T00:00:03.000Z',
            } satisfies JobStatusDTO,
          };
        }
        if (op === 'getCareerGoal') {
          goalReads += 1;
          if (goalReads === 1) {
            return {
              ok: false,
              error: {
                message: 'Server temporarily unavailable',
                tone: 'error',
                status: 503,
                code: 'AI_SERVICE_ERROR',
                fieldErrors: {},
                retryAfterSeconds: null,
                retryable: true,
                requiresSignIn: false,
              },
            };
          }
          return {
            ok: true,
            data: makeGoal({
              id: GOAL_1,
              status: 'confirmed',
              target_level: 'mid',
              roadmap_id: ROADMAP_1,
            }),
          };
        }
        return { ok: true, data: makeGoal() };
      });
      render(
        <GoalClarifyForm
          goal={makeGoal({
            id: GOAL_1,
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: null,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={null}
          initialJobId={JOB_1}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(503, 'Temporary outage', 'AI_SERVICE_ERROR', undefined, [], true),
          }}
          invoke={invokeTransientThenMatch}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
        await Promise.resolve();
      });
      // Transient EP-C03 failure must NOT navigate and must keep Generate disabled
      expect(mockReplace).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();
      expect(invokeTransientThenMatch).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );

      // Second Try Again re-reads EP-J01 + EP-C03 -> verified match -> navigates cleanly
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
      expect(invokeTransientThenMatch).not.toHaveBeenCalledWith(
        'generateRoadmap',
        expect.anything(),
      );
    });

    it('preserves initialJobId and offers EP-J01 status retry on retryable reload read errors without allowing duplicate EP-R01 POSTs', async () => {
      vi.useFakeTimers();
      const pollMock = vi
        .fn()
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'preparing',
          result_ref: null,
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: null,
        } satisfies JobStatusDTO)
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:04.000Z',
        } satisfies JobStatusDTO);

      const first = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={null}
          initialJobId={JOB_1}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(503, 'Temporary outage', 'AI_SERVICE_ERROR', undefined, [], true),
          }}
          pollJobStatus={pollMock}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      // Must NOT show JOB_NOT_FOUND unavailable warning or enable duplicate EP-R01 generation
      expect(screen.getByRole('alert')).not.toHaveTextContent(
        /could not be found/i,
      );
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();

      // Clicking Try Again retries EP-J01 status read (NOT EP-R01), resumes polling, and routes to draft
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
      });
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      expect(pollMock).toHaveBeenCalledWith(JOB_1, expect.any(AbortSignal));
      expect(
        screen.getByText('Generating your roadmap draft'),
      ).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
        await Promise.resolve();
      });
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
      expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();
      first.unmount();

      // Definitive 404 on retried status read unlocks fresh generation with unavailable warning
      const notFoundPoll = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(404, 'Missing', 'JOB_NOT_FOUND'));
      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={null}
          initialJobId={JOB_2}
          initialJobError={{
            kind: 'raw',
            error: new ApiError(503, 'Temporary outage', 'AI_SERVICE_ERROR', undefined, [], true),
          }}
          pollJobStatus={notFoundPoll}
          buttonLabel="Generate My Roadmap Now"
        />,
      );
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await Promise.resolve();
      });
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be found|no longer available/i,
      );
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeEnabled();
    });

    it('notifies onJobStatusChange strictly once per terminal poll (failed and succeeded)', async () => {
      vi.useFakeTimers();
      const onStatusFailed = vi.fn();
      const failedPoll = vi.fn(
        async (): Promise<JobStatusDTO> => ({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'failed',
          result_ref: null,
          error: {
            code: 'AI_TIMEOUT',
            message: 'Timeout',
            retryable: true,
          },
          retryable: true,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        }),
      );
      const rFail = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={{
            job_id: JOB_1,
            kind: 'roadmap_generate',
            status: 'queued',
            poll_url: `/api/v1/jobs/${JOB_1}`,
            retry_after_seconds: 1,
          }}
          pollJobStatus={failedPoll}
          onJobStatusChange={onStatusFailed}
        />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });
      expect(onStatusFailed).toHaveBeenCalledTimes(1);
      expect(onStatusFailed).toHaveBeenCalledWith(
        expect.objectContaining({ job_id: JOB_1, status: 'failed' }),
      );
      rFail.unmount();

      const onStatusSucceeded = vi.fn();
      const succeededPoll = vi.fn(
        async (): Promise<JobStatusDTO> => ({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:02.000Z',
        }),
      );
      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={{
            job_id: JOB_2,
            kind: 'roadmap_generate',
            status: 'queued',
            poll_url: `/api/v1/jobs/${JOB_2}`,
            retry_after_seconds: 1,
          }}
          pollJobStatus={succeededPoll}
          onJobStatusChange={onStatusSucceeded}
        />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });
      expect(onStatusSucceeded).toHaveBeenCalledTimes(1);
      expect(onStatusSucceeded).toHaveBeenCalledWith(
        expect.objectContaining({ job_id: JOB_2, status: 'succeeded' }),
      );
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
    });

    it('ignores late 202 acceptance after unmount (never syncs clarify URL or invokes onJobAccepted)', async () => {
      let resolveGenerate!: (job: {
        job_id: string;
        kind: string;
        status: 'queued';
        poll_url: string;
        retry_after_seconds: number;
      }) => void;
      vi.mocked(generateRoadmap).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveGenerate = resolve;
          }),
      );
      const onJobAccepted = vi.fn();

      const view = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          syncClarifyUrl={true}
          onJobAccepted={onJobAccepted}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      fireEvent.click(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      );
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

      // Simulate learner navigating away before 202 resolves
      view.unmount();
      window.history.replaceState(null, '', '/dashboard');

      await act(async () => {
        resolveGenerate({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 2,
        });
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(window.location.pathname).toBe('/dashboard');
      expect(window.location.search).toBe('');
      expect(onJobAccepted).not.toHaveBeenCalled();
    });

    it('preserves queued JobAcceptedDTO omitting optional kind while rejecting completed polls with empty or whitespace kind', async () => {
      vi.useFakeTimers();
      // Queued acceptance response omitting optional `kind` is valid and starts polling
      vi.mocked(generateRoadmap).mockResolvedValueOnce({
        job_id: JOB_1,
        status: 'queued',
        poll_url: `/api/v1/jobs/${JOB_1}`,
        retry_after_seconds: 1,
      });
      const pollEmptyKind = vi.fn(
        async (): Promise<JobStatusDTO> => ({
          job_id: JOB_1,
          kind: '   ',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        }),
      );

      const first = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          pollJobStatus={pollEmptyKind}
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        await Promise.resolve();
      });
      expect(
        screen.getByText('Generating your roadmap draft'),
      ).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be verified/i,
      );
      first.unmount();

      // Queued initialJob omitting optional `kind` is still accepted and navigates once status confirms kind === 'roadmap_generate'
      const pollValidKind = vi.fn(
        async (): Promise<JobStatusDTO> => ({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        }),
      );
      render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          initialJob={{
            job_id: JOB_2,
            status: 'queued',
            poll_url: `/api/v1/jobs/${JOB_2}`,
            retry_after_seconds: 1,
          }}
          pollJobStatus={pollValidKind}
        />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
    });

    it('offers sign-in recovery returning to the active job on 401 AUTH_REQUIRED poll failure and resumes polling without another EP-R01 POST', async () => {
      vi.useFakeTimers();
      vi.mocked(generateRoadmap).mockResolvedValueOnce({
        job_id: JOB_1,
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: `/api/v1/jobs/${JOB_1}`,
        retry_after_seconds: 1,
      });
      vi.mocked(getJobStatus)
        .mockRejectedValueOnce(
          new ApiError(401, 'Session expired', 'AUTH_REQUIRED'),
        )
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:02.000Z',
        });

      const { rerender } = render(
        <RoadmapGenerateHandoff
          accessToken="tok-expired"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          syncClarifyUrl={true}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
        );
        await Promise.resolve();
      });
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

      // 1st poll fails with 401 AUTH_REQUIRED -> offers Sign in recovery link back to existing job, keeps CTA disabled
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      const expectedNext = encodeURIComponent(
        buildOnboardingClarifyUrl(GOAL_1, JOB_1),
      );
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        `/login?next=${expectedNext}`,
      );
      expect(
        screen.queryByRole('button', { name: /^retry$/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();

      // Re-authenticated token resumes polling the existing job WITHOUT another EP-R01 POST
      rerender(
        <RoadmapGenerateHandoff
          accessToken="tok-fresh"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
          syncClarifyUrl={true}
          buttonLabel="Generate My Roadmap Now"
        />,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
      });

      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(getJobStatus)).toHaveBeenLastCalledWith(
        'tok-fresh',
        JOB_1,
        expect.any(Object),
      );
      expect(mockReplace).toHaveBeenCalledWith(`/roadmaps/${ROADMAP_1}/draft`);
    });

    it('handles all documented API errors cleanly (PROFILE_INCOMPLETE, GOAL_NOT_CONFIRMED, LEVEL_NOT_CONFIRMED, ROADMAP_LIMIT_REACHED, ROADMAP_EXISTS_FOR_GOAL, IDEMPOTENCY_KEY_REUSED, NETWORK_ERROR)', async () => {
      // 1. PROFILE_INCOMPLETE -> lists missing fields + links to profile step
      vi.mocked(generateRoadmap).mockRejectedValueOnce(
        new ApiError(422, 'Incomplete profile', 'PROFILE_INCOMPLETE', 'req-1', [
          {
            field: 'learning_preference',
            code: 'PROFILE_INCOMPLETE',
            message: 'learning_preference is required',
          },
          {
            field: 'preferred_daily_hours',
            code: 'PROFILE_INCOMPLETE',
            message: 'preferred_daily_hours is required',
          },
        ]),
      );
      const r1 = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Learning preference, Daily study hours/i,
      );
      expect(
        screen.getByRole('link', { name: 'Complete Profile' }),
      ).toHaveAttribute('href', '/onboarding');
      r1.unmount();

      // 2. GOAL_NOT_CONFIRMED and live backend INVALID_STATE_TRANSITION -> invoke onRefreshGoal & guide to confirmation
      for (const [code, expectedCopy] of [
        ['GOAL_NOT_CONFIRMED', /confirm your career goal and target level/i],
        [
          'INVALID_STATE_TRANSITION',
          /not allowed in the roadmap’s current state|not allowed in the current state/i,
        ],
      ] as const) {
        const onRefreshGoal = vi.fn();
        vi.mocked(generateRoadmap).mockRejectedValueOnce(
          new ApiError(409, 'Goal state conflict', code),
        );
        const r2 = render(
          <RoadmapGenerateHandoff
            accessToken="tok-1"
            careerGoalId={GOAL_1}
            targetLevel="mid"
            levelConfirmed={true}
            onRefreshGoal={onRefreshGoal}
          />,
        );
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        expect(await screen.findByRole('alert')).toHaveTextContent(
          expectedCopy,
        );
        expect(
          screen.getByRole('link', { name: 'Review & Confirm Goal' }),
        ).toHaveAttribute('href', '/career-profile');
        expect(onRefreshGoal).toHaveBeenCalledTimes(1);
        r2.unmount();
      }

      // 3. LEVEL_NOT_CONFIRMED -> requires explicit level confirmation
      vi.mocked(generateRoadmap).mockRejectedValueOnce(
        new ApiError(422, 'Level not confirmed', 'LEVEL_NOT_CONFIRMED'),
      );
      const r3 = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /confirm your target career level/i,
      );
      r3.unmount();

      // 4. ROADMAP_LIMIT_REACHED -> explains limit + management link
      vi.mocked(generateRoadmap).mockRejectedValueOnce(
        new ApiError(409, 'Limit reached', 'ROADMAP_LIMIT_REACHED'),
      );
      const r4 = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /maximum of 3 active roadmaps/i,
      );
      expect(
        screen.getByRole('link', { name: 'Manage Roadmaps' }),
      ).toHaveAttribute('href', '/roadmaps');
      r4.unmount();

      // 5. ROADMAP_EXISTS_FOR_GOAL and live backend RESOURCE_CONFLICT -> reconcile existing roadmap and link to it instead of duplicating
      for (const code of [
        'ROADMAP_EXISTS_FOR_GOAL',
        'RESOURCE_CONFLICT',
      ] as const) {
        const onReconcile = vi.fn().mockResolvedValue(ROADMAP_1);
        vi.mocked(generateRoadmap).mockRejectedValueOnce(
          new ApiError(409, 'Already exists', code),
        );
        const r5 = render(
          <RoadmapGenerateHandoff
            accessToken="tok-1"
            careerGoalId={GOAL_1}
            targetLevel="mid"
            levelConfirmed={true}
            onReconcileExistingRoadmap={onReconcile}
          />,
        );
        fireEvent.click(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        );
        expect(await screen.findByRole('alert')).toHaveTextContent(
          /already exists for this career goal/i,
        );
        await waitFor(() =>
          expect(
            screen.getByRole('link', { name: 'Open Existing Roadmap' }),
          ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`),
        );
        expect(onReconcile).toHaveBeenCalledTimes(1);
        expect(
          screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
        ).toBeDisabled();
        r5.unmount();
      }

      // 6. IDEMPOTENCY_KEY_REUSED -> clears stale key, surfaces safe recovery + fresh key without changing body
      vi.mocked(generateRoadmap)
        .mockRejectedValueOnce(
          new ApiError(409, 'Key reused', 'IDEMPOTENCY_KEY_REUSED'),
        )
        .mockResolvedValueOnce({
          job_id: JOB_2,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_2}`,
          retry_after_seconds: 2,
        });
      const r6 = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="mid"
          levelConfirmed={true}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /already used for a different action/i,
      );
      const keyBefore = vi.mocked(generateRoadmap).mock.calls.at(-1)![2];
      const bodyBefore = vi.mocked(generateRoadmap).mock.calls.at(-1)![1];

      fireEvent.click(
        screen.getByRole('button', { name: 'Start Fresh Generation' }),
      );
      await waitFor(() =>
        expect(
          screen.getByText('Generating your roadmap draft'),
        ).toBeInTheDocument(),
      );
      const keyAfter = vi.mocked(generateRoadmap).mock.calls.at(-1)![2];
      const bodyAfter = vi.mocked(generateRoadmap).mock.calls.at(-1)![1];
      expect(keyAfter).not.toBe(keyBefore);
      expect(bodyAfter).toEqual(bodyBefore);
      r6.unmount();

      // 7. NETWORK_ERROR -> preserves state & retries with SAME UUID Idempotency-Key
      vi.mocked(generateRoadmap)
        .mockRejectedValueOnce(new NetworkError())
        .mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 2,
        });
      const r7 = render(
        <RoadmapGenerateHandoff
          accessToken="tok-1"
          careerGoalId={GOAL_1}
          targetLevel="senior"
          levelConfirmed={true}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(/reach the server|network/i);
      const netKey1 = vi.mocked(generateRoadmap).mock.calls.at(-1)![2];
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      await waitFor(() =>
        expect(
          screen.getByText('Generating your roadmap draft'),
        ).toBeInTheDocument(),
      );
      const netKey2 = vi.mocked(generateRoadmap).mock.calls.at(-1)![2];
      expect(netKey2).toBe(netKey1);
      r7.unmount();
    });

    it('renders existing roadmap CTA instead of duplicate generate button when confirmed goal already has roadmap_id', () => {
      const invoke = makeInvoke(() => ({ ok: true, data: makeGoal() }));
      render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          invoke={invoke}
        />,
      );

      expect(
        screen.getByRole('link', { name: 'Open Existing Roadmap' }),
      ).toHaveAttribute('href', `/roadmaps/${ROADMAP_1}`);
      expect(
        screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
      ).not.toBeInTheDocument();
    });

    it('routes resumed succeeded initialJob to /roadmaps/[id]/draft even when goal.roadmap_id is already linked to that draft', async () => {
      const invoke = makeInvoke(() => ({ ok: true, data: makeGoal() }));
      render(
        <GoalClarifyForm
          goal={makeGoal({
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          })}
          showGenerateHandoff
          syncUrlWithJob
          initialJob={{
            job_id: JOB_1,
            kind: 'roadmap_generate',
            status: 'succeeded',
            result_ref: { type: 'roadmap', id: ROADMAP_1 },
            error: null,
            retryable: false,
            created_at: '2026-11-20T00:00:00.000Z',
            finished_at: '2026-11-20T00:00:03.000Z',
          }}
          invoke={invoke}
        />,
      );

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(
          `/roadmaps/${ROADMAP_1}/draft`,
        );
      });
      expect(
        screen.queryByRole('link', { name: 'Open Existing Roadmap' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('Workstream D — Roadmaps Hub Empty State', () => {
    it('offers direct roadmap generation when user has 0 roadmaps and 1 unlinked confirmed goal (never auto-generates)', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        vi.mocked(listRoadmaps).mockResolvedValueOnce({
          items: [],
          meta: { limit: 20, next_cursor: null },
        });
        vi.mocked(listCareerGoals).mockResolvedValueOnce({
          items: [
            makeGoal({
              id: GOAL_1,
              status: 'confirmed',
              target_level: 'mid',
              roadmap_id: null,
            }),
          ],
          meta: { limit: 100, next_cursor: null },
        });
        vi.mocked(generateRoadmap).mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'queued',
          poll_url: `/api/v1/jobs/${JOB_1}`,
          retry_after_seconds: 1,
        });
        vi.mocked(getJobStatus).mockResolvedValueOnce({
          job_id: JOB_1,
          kind: 'roadmap_generate',
          status: 'succeeded',
          result_ref: { type: 'roadmap', id: ROADMAP_1 },
          error: null,
          retryable: false,
          created_at: '2026-11-20T00:00:00.000Z',
          finished_at: '2026-11-20T00:00:01.000Z',
        });

        render(<RoadmapsHubView accessToken="tok-1" />);

        expect(
          await screen.findByTestId('hub-confirmed-goals-empty-state'),
        ).toBeInTheDocument();
        expect(screen.getByText('Backend Development')).toBeInTheDocument();
        // Never generates automatically
        expect(vi.mocked(generateRoadmap)).not.toHaveBeenCalled();

        const genBtn = screen.getByRole('button', {
          name: 'Generate My Roadmap Now',
        });
        expect(genBtn).toBeEnabled();

        await act(async () => {
          fireEvent.click(genBtn);
          await Promise.resolve();
        });
        expect(vi.mocked(generateRoadmap)).toHaveBeenCalledWith(
          'tok-1',
          {
            career_goal_id: GOAL_1,
            target_level: 'mid',
            level_confirmed: true,
          },
          expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          ),
        );

        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000);
          await Promise.resolve();
        });
        expect(mockReplace).toHaveBeenCalledWith(
          `/roadmaps/${ROADMAP_1}/draft`,
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('requires explicit learner selection when multiple unlinked confirmed goals exist (never silently selects first goal)', async () => {
      vi.mocked(listRoadmaps).mockResolvedValueOnce({
        items: [],
        meta: { limit: 20, next_cursor: null },
      });
      vi.mocked(listCareerGoals).mockResolvedValueOnce({
        items: [
          makeGoal({
            id: GOAL_1,
            status: 'confirmed',
            target_level: 'junior',
            proposed_role: {
              canonical_role_id: 'role-backend',
              name: 'Backend Development',
            },
            roadmap_id: null,
          }),
          makeGoal({
            id: GOAL_2,
            goal_text: 'Data engineering track',
            status: 'confirmed',
            target_level: 'senior',
            proposed_role: {
              canonical_role_id: 'role-data',
              name: 'Data Engineering',
            },
            roadmap_id: null,
          }),
        ],
        meta: { limit: 100, next_cursor: null },
      });
      vi.mocked(generateRoadmap).mockResolvedValueOnce({
        job_id: JOB_2,
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: `/api/v1/jobs/${JOB_2}`,
        retry_after_seconds: 2,
      });

      render(<RoadmapsHubView accessToken="tok-1" />);

      const group = await screen.findByRole('radiogroup', {
        name: /confirmed career goals ready for roadmap generation/i,
      });
      const radios = within(group).getAllByRole('radio');
      expect(radios).toHaveLength(2);
      // Neither goal is silently preselected
      expect(radios[0]).toHaveAttribute('aria-checked', 'false');
      expect(radios[1]).toHaveAttribute('aria-checked', 'false');
      expect(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      ).toBeDisabled();

      // Explicitly select Goal 2 (Data Engineering, senior)
      fireEvent.click(radios[1]);
      expect(radios[1]).toHaveAttribute('aria-checked', 'true');
      const genBtn = screen.getByRole('button', {
        name: 'Generate My Roadmap Now',
      });
      expect(genBtn).toBeEnabled();

      fireEvent.click(genBtn);
      await waitFor(() =>
        expect(vi.mocked(generateRoadmap)).toHaveBeenCalledWith(
          'tok-1',
          {
            career_goal_id: GOAL_2,
            target_level: 'senior',
            level_confirmed: true,
          },
          expect.any(String),
        ),
      );
    });

    it('excludes confirmed goals that already have a linked roadmap_id and preserves standard empty state', async () => {
      vi.mocked(listRoadmaps).mockResolvedValueOnce({
        items: [],
        meta: { limit: 20, next_cursor: null },
      });
      vi.mocked(listCareerGoals).mockResolvedValueOnce({
        items: [
          makeGoal({
            id: GOAL_1,
            status: 'confirmed',
            target_level: 'mid',
            roadmap_id: ROADMAP_1,
          }),
        ],
        meta: { limit: 100, next_cursor: null },
      });

      render(<RoadmapsHubView accessToken="tok-1" />);

      expect(await screen.findByText('No roadmaps yet')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Set Up Career Goal' }),
      ).toHaveAttribute('href', '/onboarding');
    });

    it('handles EP-C02 fetch errors cleanly with retry recovery and Bangla localization', async () => {
      vi.mocked(listRoadmaps).mockResolvedValueOnce({
        items: [],
        meta: { limit: 20, next_cursor: null },
      });
      vi.mocked(listCareerGoals)
        .mockRejectedValueOnce(new NetworkError())
        .mockResolvedValueOnce({
          items: [
            makeGoal({
              id: GOAL_1,
              status: 'confirmed',
              target_level: 'junior',
              roadmap_id: null,
            }),
          ],
          meta: { limit: 100, next_cursor: null },
        });

      renderWithLocale(<RoadmapsHubView accessToken="tok-1" />, {
        locale: 'bn',
      });

      expect(
        await screen.findByText(bn.roadmap.hub.goalsLoadErrorTitle),
      ).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole('button', { name: bn.ui.alert.retry }),
      );

      expect(
        await screen.findByRole('button', {
          name: bn.roadmap.generate.primaryOnboardingCta,
        }),
      ).toBeInTheDocument();
    });
  });
});
