import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  ApiError,
  type JobAcceptedDTO,
  type JobStatusDTO,
} from '@/lib/api/client';
import { AILoadingState } from './ai-loading-state';

const JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ROADMAP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const INITIAL_JOB: JobAcceptedDTO = {
  job_id: JOB_ID,
  kind: 'roadmap_generate',
  status: 'queued',
  poll_url: `/api/v1/jobs/${JOB_ID}`,
  retry_after_seconds: 2,
};

describe('AILoadingState (Component 28)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls EP-J01 every retry_after_seconds through queued -> preparing -> succeeded and notifies onJobSucceeded', async () => {
    vi.useFakeTimers();
    const onJobSucceeded = vi.fn();
    const responses: JobStatusDTO[] = [
      {
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'preparing',
        result_ref: null,
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: null,
      },
      {
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: ROADMAP_ID },
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: '2026-11-19T09:00:04.000Z',
      },
    ];
    const pollJobStatus = vi.fn(async () => responses.shift()!);

    render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        variant="full_section_skeleton"
        skeletonCount={3}
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );

    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('aria-busy', 'true');
    expect(container).toHaveAttribute('data-variant', 'full_section_skeleton');
    expect(container).toHaveAttribute('data-state', 'queued');

    // Reduced-motion safe skeleton blocks rendered
    const skeletons = container.querySelectorAll('.motion-reduce\\:animate-none');
    expect(skeletons.length).toBeGreaterThanOrEqual(3);

    // 1st poll after 2s -> preparing
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(1);
    expect(container).toHaveAttribute('aria-busy', 'true');
    expect(container).toHaveAttribute('data-state', 'preparing');

    // 2nd poll after another 2s -> succeeded
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(2);
    expect(container).toHaveAttribute('aria-busy', 'false');
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(onJobSucceeded).toHaveBeenCalledWith(
      { type: 'roadmap', id: ROADMAP_ID },
      expect.objectContaining({ status: 'succeeded' }),
    );
  });

  it('cleans up polling timers and aborts in-flight poll on unmount without cancelling the server job', async () => {
    vi.useFakeTimers();
    const capturedSignals: AbortSignal[] = [];
    const pollJobStatus = vi.fn(
      (_id: string, signal: AbortSignal) =>
        new Promise<JobStatusDTO>((_resolve, reject) => {
          capturedSignals.push(signal);
          signal.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        }),
    );

    const { unmount } = render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Generating topic explanation"
        variant="inline_banner"
        pollJobStatus={pollJobStatus}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(1);
    expect(capturedSignals[0]?.aborted).toBe(false);

    // Unmount aborts client fetch signal & clears timers without calling any cancel endpoint
    unmount();
    expect(capturedSignals[0]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(1);
  });

  it('renders preserved-data reassurance ("Your information has been saved.") and Retry button on failed_retryable', () => {
    const onRetryJob = vi.fn();
    const failedJob: JobStatusDTO = {
      job_id: JOB_ID,
      kind: 'roadmap_generate',
      status: 'failed',
      result_ref: null,
      error: {
        code: 'AI_TIMEOUT',
        message: 'Provider internal timeout',
        retryable: true,
      },
      retryable: true,
      created_at: '2026-11-19T09:00:00.000Z',
      finished_at: '2026-11-19T09:01:00.000Z',
    };

    render(
      <AILoadingState
        job={failedJob}
        title="Preparing your career roadmap"
        onRetryJob={onRetryJob}
      />,
    );

    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('aria-busy', 'false');
    expect(container).toHaveAttribute('data-state', 'failed_retryable');
    expect(
      screen.getByText(/Your information has been saved\./i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetryJob).toHaveBeenCalledTimes(1);
  });

  it('recovers from transient poll NetworkError via Retry (without onRetryJob) and via accessToken refresh for the same job', async () => {
    vi.useFakeTimers();
    const onJobSucceeded = vi.fn();
    let callCount = 0;
    const pollJobStatus = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        throw new Error('Transient network drop');
      }
      return {
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: ROADMAP_ID },
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: '2026-11-19T09:00:04.000Z',
      } satisfies JobStatusDTO;
    });

    render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );

    // 1st poll fails -> shows Retry button even without onRetryJob
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('data-state', 'failed_retryable');
    const retryBtn = screen.getByRole('button', { name: /Retry/i });

    // Clicking Retry clears poll failure and resumes polling the same job_id -> succeeded
    fireEvent.click(retryBtn);
    expect(container).toHaveAttribute('data-state', 'queued');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(onJobSucceeded).toHaveBeenCalledTimes(1);
  });

  it('reconciles same-ID prop updates: preserves polled preparing on unchanged initial prop, adopts newer succeeded prop', async () => {
    vi.useFakeTimers();
    const pollJobStatus = vi.fn(
      async (): Promise<JobStatusDTO> => ({
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'preparing',
        result_ref: null,
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: null,
      }),
    );

    const { rerender } = render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('data-state', 'preparing');

    // Rerendering with unchanged initial queued job preserves polled preparing state
    rerender(
      <AILoadingState
        job={{ ...INITIAL_JOB }}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
      />,
    );
    expect(container).toHaveAttribute('data-state', 'preparing');

    // Supplying newer completed JobStatusDTO for the same job_id overrides stale polled preparing state
    const completedProp: JobStatusDTO = {
      job_id: JOB_ID,
      kind: 'roadmap_generate',
      status: 'succeeded',
      result_ref: { type: 'roadmap', id: ROADMAP_ID },
      error: null,
      retryable: false,
      created_at: '2026-11-19T09:00:00.000Z',
      finished_at: '2026-11-19T09:00:05.000Z',
    };
    rerender(
      <AILoadingState
        job={completedProp}
        title="Preparing your career roadmap"
      />,
    );
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(container).toHaveAttribute('aria-busy', 'false');
  });

  it('automatically clears poll failure and resumes polling when accessToken refreshes for the same job without clicking Retry', async () => {
    vi.useFakeTimers();
    const prevApiUrl = process.env.NEXT_PUBLIC_API_URL;
    process.env.NEXT_PUBLIC_API_URL = 'http://localhost:3000/api/v1';

    const onJobSucceeded = vi.fn();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({
          success: true,
          data: {
            job_id: JOB_ID,
            kind: 'roadmap_generate',
            status: 'succeeded',
            result_ref: { type: 'roadmap', id: ROADMAP_ID },
            error: null,
            retryable: false,
            created_at: '2026-11-19T09:00:00.000Z',
            finished_at: '2026-11-19T09:00:04.000Z',
          } satisfies JobStatusDTO,
        }),
      } as unknown as Response);

    try {
      const { rerender } = render(
        <AILoadingState
          job={INITIAL_JOB}
          title="Preparing your career roadmap"
          accessToken="token-a"
          onJobSucceeded={onJobSucceeded}
        />,
      );

      // 1st poll under token-a fails with NetworkError -> failed_retryable
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      const container = screen.getByRole('status');
      expect(container).toHaveAttribute('data-state', 'failed_retryable');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenLastCalledWith(
        `http://localhost:3000/api/v1/jobs/${JOB_ID}`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer token-a',
          }),
        }),
      );

      // Rerender same job with refreshed accessToken="token-b" WITHOUT clicking Retry
      rerender(
        <AILoadingState
          job={INITIAL_JOB}
          title="Preparing your career roadmap"
          accessToken="token-b"
          onJobSucceeded={onJobSucceeded}
        />,
      );
      expect(container).toHaveAttribute('data-state', 'queued');
      expect(container).toHaveAttribute('aria-busy', 'true');

      // Polling resumes automatically with token-b and completes
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenLastCalledWith(
        `http://localhost:3000/api/v1/jobs/${JOB_ID}`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer token-b',
          }),
        }),
      );
      expect(container).toHaveAttribute('data-state', 'succeeded');
      expect(onJobSucceeded).toHaveBeenCalledTimes(1);
    } finally {
      process.env.NEXT_PUBLIC_API_URL = prevApiUrl;
    }
  });

  it('replaces a polled failed snapshot when a newer same-ID queued prop arrives and resumes polling', async () => {
    vi.useFakeTimers();
    const onJobSucceeded = vi.fn();
    let pollStep = 0;
    const pollJobStatus = vi.fn(async (): Promise<JobStatusDTO> => {
      pollStep += 1;
      if (pollStep === 1) {
        return {
          job_id: JOB_ID,
          kind: 'roadmap_generate',
          status: 'failed',
          result_ref: null,
          error: {
            code: 'WORKER_LEASE_EXPIRED',
            message: 'Lease expired',
            retryable: true,
          },
          retryable: true,
          created_at: '2026-11-19T09:00:00.000Z',
          finished_at: '2026-11-19T09:01:00.000Z',
        };
      }
      return {
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: ROADMAP_ID },
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: '2026-11-19T09:02:00.000Z',
      };
    });

    const { rerender } = render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );

    // 1st poll returns failed -> polling stops
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('data-state', 'failed_retryable');
    expect(container).toHaveAttribute('aria-busy', 'false');

    // Reaper transitions failed -> queued and parent supplies a newer same-ID queued prop
    const requeuedJob: JobStatusDTO = {
      job_id: JOB_ID,
      kind: 'roadmap_generate',
      status: 'queued',
      result_ref: null,
      error: null,
      retryable: false,
      created_at: '2026-11-19T09:00:00.000Z',
      finished_at: null,
    };
    rerender(
      <AILoadingState
        job={requeuedJob}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );
    expect(container).toHaveAttribute('data-state', 'queued');
    expect(container).toHaveAttribute('aria-busy', 'true');

    // Polling resumes and transitions to succeeded
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(2);
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(onJobSucceeded).toHaveBeenCalledTimes(1);
  });

  it('discards stale in-flight poll results for a superseded job_id even if the fetcher ignores AbortSignal', async () => {
    vi.useFakeTimers();
    const JOB_B_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const jobB: JobAcceptedDTO = {
      job_id: JOB_B_ID,
      kind: 'roadmap_generate',
      status: 'queued',
      poll_url: `/api/v1/jobs/${JOB_B_ID}`,
      retry_after_seconds: 2,
    };

    const onJobSucceeded = vi.fn();
    let resolveJobA!: (status: JobStatusDTO) => void;
    const pollJobStatus = vi.fn((id: string) => {
      if (id === JOB_ID) {
        return new Promise<JobStatusDTO>((resolve) => {
          resolveJobA = resolve;
        });
      }
      return Promise.resolve<JobStatusDTO>({
        job_id: JOB_B_ID,
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: ROADMAP_ID },
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:05:00.000Z',
        finished_at: '2026-11-19T09:05:04.000Z',
      });
    });

    const { rerender } = render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );

    // Start job A's poll (now in-flight)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledWith(JOB_ID, expect.any(AbortSignal));

    // Parent switches to replacement queued job B before job A's poll settles
    rerender(
      <AILoadingState
        job={jobB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onJobSucceeded={onJobSucceeded}
      />,
    );

    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('data-state', 'queued');
    expect(container).toHaveAttribute('aria-busy', 'true');

    // Job A's stale promise resolves as failed (ignoring abort signal) -> MUST be discarded
    await act(async () => {
      resolveJobA({
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'failed',
        result_ref: null,
        error: {
          code: 'AI_TIMEOUT',
          message: 'Job A timed out',
          retryable: true,
        },
        retryable: true,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: '2026-11-19T09:01:00.000Z',
      });
      await Promise.resolve();
    });

    expect(container).toHaveAttribute('data-state', 'queued');
    expect(container).toHaveAttribute('aria-busy', 'true');

    // Job B continues polling and succeeds cleanly
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledWith(
      JOB_B_ID,
      expect.any(AbortSignal),
    );
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(container).toHaveAttribute('aria-busy', 'false');
    expect(onJobSucceeded).toHaveBeenCalledTimes(1);
    expect(onJobSucceeded).toHaveBeenCalledWith(
      { type: 'roadmap', id: ROADMAP_ID },
      expect.objectContaining({ job_id: JOB_B_ID, status: 'succeeded' }),
    );
  });

  it('offers Sign in recovery on 401 AUTH_REQUIRED poll failure without invoking onRetryJob and resumes polling the existing job when accessToken refreshes', async () => {
    vi.useFakeTimers();
    const onRetryJob = vi.fn();
    const onJobSucceeded = vi.fn();
    let callCount = 0;
    const pollJobStatus = vi.fn(async (): Promise<JobStatusDTO> => {
      callCount += 1;
      if (callCount === 1) {
        throw new ApiError(401, 'Session expired', 'AUTH_REQUIRED');
      }
      return {
        job_id: JOB_ID,
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: ROADMAP_ID },
        error: null,
        retryable: false,
        created_at: '2026-11-19T09:00:00.000Z',
        finished_at: '2026-11-19T09:00:04.000Z',
      };
    });

    const signInHref = `/login?next=${encodeURIComponent('/onboarding/clarify?goalId=g1&jobId=' + JOB_ID)}`;
    const { rerender } = render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        accessToken="expired-token"
        pollJobStatus={pollJobStatus}
        onRetryJob={onRetryJob}
        onJobSucceeded={onJobSucceeded}
        signInHref={signInHref}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    const container = screen.getByRole('status');
    expect(container).toHaveAttribute('data-state', 'failed_retryable');
    expect(
      screen.getByText(/session has expired/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your information has been saved\./i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Retry$/i }),
    ).not.toBeInTheDocument();
    const signInLink = screen.getByRole('link', { name: 'Sign in' });
    expect(signInLink).toHaveAttribute('href', signInHref);
    expect(signInLink.className).toContain('min-h-11');
    expect(onRetryJob).not.toHaveBeenCalled();

    // Refreshed accessToken clears the 401 failure and resumes polling the same job without resubmitting generation
    rerender(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        accessToken="fresh-token"
        pollJobStatus={pollJobStatus}
        onRetryJob={onRetryJob}
        onJobSucceeded={onJobSucceeded}
        signInHref={signInHref}
      />,
    );
    expect(container).toHaveAttribute('data-state', 'queued');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(pollJobStatus).toHaveBeenCalledTimes(2);
    expect(container).toHaveAttribute('data-state', 'succeeded');
    expect(onJobSucceeded).toHaveBeenCalledTimes(1);
    expect(onRetryJob).not.toHaveBeenCalled();
  });

  it('invokes custom onSignInRecovery handler on 401 AUTH_REQUIRED without triggering onRetryJob', async () => {
    vi.useFakeTimers();
    const onRetryJob = vi.fn();
    const onSignInRecovery = vi.fn();
    const pollJobStatus = vi.fn(async () => {
      throw new ApiError(401, 'Session expired', 'AUTH_REQUIRED');
    });

    render(
      <AILoadingState
        job={INITIAL_JOB}
        title="Preparing your career roadmap"
        pollJobStatus={pollJobStatus}
        onRetryJob={onRetryJob}
        onSignInRecovery={onSignInRecovery}
      />,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(onSignInRecovery).toHaveBeenCalledTimes(1);
    expect(onRetryJob).not.toHaveBeenCalled();
  });
});
