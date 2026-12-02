import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  ApiError,
  archiveRoadmap,
  focusRoadmap,
  generateRoadmap,
  getJobStatus,
  listCareerGoals,
  listRoadmaps,
  type CareerGoalResponse,
  type JobAcceptedDTO,
  type JobStatusDTO,
  type RoadmapSummaryDTO,
} from '@/lib/api/client';
import { RoadmapsHubView } from '@/components/roadmap/roadmaps-hub-view';
import { RoadmapGenerateHandoff } from '@/components/roadmap/roadmap-generate-handoff';

const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

vi.mock('@/lib/api/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/client')>(
    '@/lib/api/client',
  );
  return {
    ...actual,
    listRoadmaps: vi.fn(),
    listCareerGoals: vi.fn(),
    focusRoadmap: vi.fn(),
    archiveRoadmap: vi.fn(),
    generateRoadmap: vi.fn(),
    getJobStatus: vi.fn(),
  };
});

function makeSummary(
  overrides: Partial<RoadmapSummaryDTO> = {},
): RoadmapSummaryDTO {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    career_goal_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    canonical_role_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    role_name: 'Backend Developer',
    target_level: 'junior',
    status: 'locked',
    is_focus: true,
    current_version_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    current_version_no: 2,
    draft_version_no: null,
    has_open_draft: false,
    has_open_merge: false,
    has_daily_plan: true,
    stale: false,
    stale_draft: false,
    locked_at: '2026-11-19T10:00:00.000Z',
    archived_at: null,
    created_at: '2026-11-19T09:00:00.000Z',
    updated_at: '2026-11-19T10:00:00.000Z',
    ...overrides,
  };
}

describe('RoadmapsHubView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listCareerGoals).mockResolvedValue({
      items: [],
      meta: { limit: 100, next_cursor: null },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('loads roadmaps, displays focus/stale/open-merge badges, filters by status, and loads more via cursor', async () => {
    const focusedLocked = makeSummary({
      id: 'rm-1',
      role_name: 'Backend Developer',
      status: 'locked',
      is_focus: true,
      has_open_merge: true,
      current_version_no: 2,
    });
    const staleDraft = makeSummary({
      id: 'rm-2',
      role_name: 'QA Automation Engineer',
      status: 'draft',
      is_focus: false,
      current_version_id: null,
      current_version_no: null,
      draft_version_no: 1,
      has_open_draft: true,
      stale: true,
      stale_draft: true,
      has_daily_plan: false,
    });
    const pageTwoItem = makeSummary({
      id: 'rm-3',
      role_name: 'Cloud DevOps Engineer',
      status: 'archived',
      is_focus: false,
      current_version_no: 1,
      draft_version_no: 2,
      has_open_draft: true,
      has_open_merge: true,
      stale: true,
      stale_draft: true,
    });

    vi.mocked(listRoadmaps)
      .mockResolvedValueOnce({
        items: [focusedLocked, staleDraft],
        meta: { limit: 20, next_cursor: 'cursor-page-2' },
      })
      .mockResolvedValueOnce({
        items: [pageTwoItem],
        meta: { limit: 20, next_cursor: null },
      })
      .mockResolvedValueOnce({
        items: [staleDraft],
        meta: { limit: 20, next_cursor: null },
      });

    render(<RoadmapsHubView accessToken="token-1" />);

    expect(await screen.findByText('Backend Developer')).toBeInTheDocument();
    expect(screen.getByText('QA Automation Engineer')).toBeInTheDocument();
    expect(screen.getByText('Focused Roadmap')).toBeInTheDocument();
    expect(screen.getByText('Stale Draft')).toBeInTheDocument();
    const openMergeLink = screen.getByRole('link', {
      name: 'Open Merge Proposal',
    });
    expect(openMergeLink).toHaveAttribute('href', '/roadmaps/rm-1?tab=merges');

    // Single-line hidden-scrollbar mobile tablist with live filter tab counts
    const tablist = screen.getByRole('tablist', { name: 'Filter roadmaps by status' });
    expect(tablist).toHaveClass(
      'flex',
      'flex-nowrap',
      'overflow-x-auto',
      'overscroll-x-contain',
      '[scrollbar-width:none]',
      '[-ms-overflow-style:none]',
      '[&::-webkit-scrollbar]:hidden',
    );
    expect(tablist).not.toHaveClass('flex-wrap');
    const tabpanel = screen.getByRole('tabpanel');
    for (const tab of within(tablist).getAllByRole('tab')) {
      expect(tab).toHaveClass('shrink-0', 'whitespace-nowrap');
      expect(tab).toHaveAttribute('aria-controls', tabpanel.id);
    }
    expect(tabpanel).toHaveAttribute(
      'aria-labelledby',
      screen.getByRole('tab', { name: /^All/i }).id,
    );
    expect(screen.getByTestId('filter-tab-count-all')).toHaveTextContent('2');
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-draft')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-archived')).toHaveTextContent('0');

    const draftCard = screen.getByText('QA Automation Engineer').closest('li')!;
    const draftStatusBadge = draftCard.querySelector('span')!;
    expect(draftStatusBadge).toHaveTextContent('Draft');
    expect(draftStatusBadge).toHaveClass('bg-amber-50', 'text-amber-800', 'border-amber-200');
    expect(draftStatusBadge.querySelector('[data-icon="file-edit"]')).toBeInTheDocument();
    expect(draftCard).toHaveClass('border-l-4', 'border-l-amber-400', 'bg-white');
    expect(draftCard).toHaveTextContent('Pending review — revise with AI or lock when ready.');
    expect(draftCard).not.toHaveTextContent('Open Draft v1');

    const lockedCard = screen.getByText('Backend Developer').closest('li')!;
    const lockedStatusBadge = lockedCard.querySelector('span')!;
    expect(lockedStatusBadge).toHaveTextContent('Locked');
    expect(lockedStatusBadge).toHaveClass(
      'inline-flex',
      'items-center',
      'justify-center',
      'leading-none',
      'bg-feedback-success-background',
      'text-feedback-success-text',
    );
    expect(lockedCard).toHaveClass('border-l-4', 'border-l-teal-600', 'border-teal-500/80', 'bg-white');

    const lockedArchiveBtn = within(lockedCard).getByRole('button', { name: 'Archive' });
    expect(lockedArchiveBtn).toHaveClass(
      'rounded-xl',
      'border',
      'border-slate-200',
      'bg-white',
      'text-slate-600',
      'leading-none',
      'hover:border-rose-200',
      'hover:bg-rose-50',
      'hover:text-rose-700',
    );
    expect(lockedArchiveBtn.querySelector('[data-icon="archive"]')).toHaveClass('block', 'shrink-0');

    const manageLink = screen.getByRole('link', { name: /Manage Goals & Profile/i });
    expect(manageLink).toHaveAttribute('href', '/career-profile');
    expect(manageLink.querySelector('[data-icon="sliders-horizontal"]')).toBeInTheDocument();

    const reviewDraftLink = screen.getByRole('link', { name: /Review Draft/i });
    expect(reviewDraftLink).toHaveAttribute('href', '/roadmaps/rm-2/draft');
    expect(reviewDraftLink.querySelector('[data-icon="arrow-right"]')).toBeInTheDocument();

    const viewRoadmapLink = screen.getByRole('link', { name: /View Roadmap/i });
    expect(viewRoadmapLink).toHaveAttribute('href', '/roadmaps/rm-1');
    expect(viewRoadmapLink.querySelector('[data-icon="arrow-right"]')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Load more roadmaps' }));
    expect(await screen.findByText('Cloud DevOps Engineer')).toBeInTheDocument();
    expect(vi.mocked(listRoadmaps)).toHaveBeenCalledWith(
      'token-1',
      { cursor: 'cursor-page-2', limit: 20 },
      expect.any(Object),
    );

    // Filter tab counts update after loading page 2 with archived roadmap
    expect(screen.getByTestId('filter-tab-count-all')).toHaveTextContent('3');
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-draft')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-archived')).toHaveTextContent('1');

    // Archived card: muted read-only surface, NO Open Draft / Review Draft / Archive / Set as Focus
    const archivedCard = screen.getByText('Cloud DevOps Engineer').closest('li')!;
    expect(archivedCard).toHaveClass('bg-slate-50/75', 'border-l-4', 'border-l-slate-300');
    expect(within(archivedCard).getByRole('heading', { level: 2 })).toHaveClass('text-slate-600');
    expect(archivedCard).toHaveTextContent(
      'Archived · Read-only. Progress and skill evidence are preserved.',
    );
    expect(archivedCard).not.toHaveTextContent(/Open Draft/i);
    expect(within(archivedCard).queryByRole('link', { name: /Review Draft/i })).not.toBeInTheDocument();
    expect(within(archivedCard).queryByRole('button', { name: /Archive/i })).not.toBeInTheDocument();
    expect(within(archivedCard).queryByRole('button', { name: /Set as Focus/i })).not.toBeInTheDocument();
    expect(within(archivedCard).queryByText('Stale Draft')).not.toBeInTheDocument();
    expect(within(archivedCard).queryByText('Open Merge Proposal')).not.toBeInTheDocument();
    expect(archivedCard.querySelector('[data-icon="eye"]')).toBeInTheDocument();
    expect(archivedCard).toHaveTextContent('Read-only archive');

    const viewArchiveLink = within(archivedCard).getByRole('link', { name: /View Archive/i });
    expect(viewArchiveLink).toHaveAttribute('href', '/roadmaps/rm-3');
    expect(viewArchiveLink).toHaveClass('border-slate-200', 'bg-white', 'text-slate-700');
    expect(viewArchiveLink).not.toHaveClass('bg-action-primary-background');

    fireEvent.click(screen.getByRole('tab', { name: /^Draft/i }));
    await waitFor(() => {
      expect(vi.mocked(listRoadmaps)).toHaveBeenCalledWith(
        'token-1',
        { status: 'draft', limit: 20 },
        expect.any(Object),
      );
    });
    // Switching to Draft tab preserves counts for other tabs
    expect(screen.getByTestId('filter-tab-count-all')).toHaveTextContent('3');
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-draft')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-archived')).toHaveTextContent('1');
  });

  it('handles inline Focus Switch (EP-R14) and Archive confirmation modal (EP-R15)', async () => {
    const rmLocked = makeSummary({
      id: 'rm-locked-2',
      role_name: 'Frontend Developer',
      status: 'locked',
      is_focus: false,
      has_daily_plan: false,
    });
    const rmOther = makeSummary({
      id: 'rm-locked-1',
      role_name: 'Backend Developer',
      status: 'locked',
      is_focus: true,
    });

    vi.mocked(listRoadmaps).mockResolvedValueOnce({
      items: [rmOther, rmLocked],
      meta: { limit: 20, next_cursor: null },
    });
    vi.mocked(focusRoadmap).mockResolvedValueOnce({
      focus_roadmap_id: 'rm-locked-2',
      daily_plan: {
        state: 'missing',
        plan_id: null,
        requires_learning_hours: true,
      },
    });
    vi.mocked(archiveRoadmap).mockResolvedValueOnce({
      archived_roadmap_id: 'rm-locked-2',
      status: 'archived',
      new_focus_roadmap_id: 'rm-locked-1',
    });

    render(<RoadmapsHubView accessToken="token-1" />);

    expect(await screen.findByText('Frontend Developer')).toBeInTheDocument();

    const setFocusBtn = screen.getByRole('button', { name: 'Set as Focus' });
    expect(setFocusBtn).toHaveClass('inline-flex', 'items-center', 'justify-center', 'gap-1.5', 'leading-none');
    expect(setFocusBtn.querySelector('svg')).toHaveClass('block', 'shrink-0');
    fireEvent.click(setFocusBtn);
    expect(
      await screen.findByText(/daily learning hours needed/i),
    ).toBeInTheDocument();
    expect(vi.mocked(focusRoadmap)).toHaveBeenCalledWith(
      'token-1',
      'rm-locked-2',
    );
    // Dismiss the HoursPromptModal before continuing to Archive confirmation
    const hoursDialog = screen.getByRole('dialog');
    expect(hoursDialog).toBeInTheDocument();
    fireEvent.click(within(hoursDialog).getByRole('button', { name: 'Cancel' }));
    expect(
      screen.getByRole('button', { name: 'Create Daily Plan' }),
    ).toBeInTheDocument();

    const frontendCard = screen
      .getByText('Frontend Developer')
      .closest('li') as HTMLElement;
    fireEvent.click(within(frontendCard).getByRole('button', { name: 'Archive' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.textContent).toMatch(/discontinues its linked career goal/i);
    expect(dialog.textContent).toMatch(/preserves all learning progress/i);
    expect(dialog.textContent).toMatch(/focus will automatically reassign/i);

    fireEvent.click(screen.getByRole('button', { name: 'Archive Roadmap' }));
    const toast = await screen.findByTestId('toast-container');
    expect(toast).toHaveTextContent('Roadmap archived');
    expect(toast).toHaveTextContent(/focus automatically reassigned/i);
    const bar = within(toast).getByTestId('toast-countdown-bar');
    expect(bar).toHaveClass('agy-toast-bar');
    expect(bar.style.getPropertyValue('--toast-duration')).toBe('6000ms');
    expect(vi.mocked(archiveRoadmap)).toHaveBeenCalledWith(
      'token-1',
      'rm-locked-2',
    );
    // Archiving updates live tab counts immediately (Locked 2 -> 1, Archived 0 -> 1)
    expect(screen.getByTestId('filter-tab-count-all')).toHaveTextContent('2');
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('1');
    expect(screen.getByTestId('filter-tab-count-archived')).toHaveTextContent('1');

    fireEvent.click(
      within(toast).getByRole('button', { name: 'Dismiss notification' }),
    );
    expect(screen.queryByTestId('toast-container')).not.toBeInTheDocument();
  });

  it('auto-dismisses the Roadmap archived toast after 6000ms on the Hub', async () => {
    vi.useFakeTimers();
    const rmLocked = makeSummary({
      id: 'rm-locked-2',
      role_name: 'Frontend Developer',
      status: 'locked',
      is_focus: false,
    });
    vi.mocked(archiveRoadmap).mockResolvedValueOnce({
      archived_roadmap_id: 'rm-locked-2',
      status: 'archived',
      new_focus_roadmap_id: null,
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: [rmLocked],
          meta: { limit: 20, next_cursor: null },
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Archive Roadmap' }));
      await Promise.resolve();
    });

    const toast = screen.getByTestId('toast-container');
    expect(toast).toHaveTextContent('Roadmap archived');
    expect(within(toast).getByTestId('toast-countdown-bar')).toHaveClass(
      'agy-toast-bar',
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(screen.queryByTestId('toast-container')).not.toBeInTheDocument();
  });

  it('deterministically sorts roadmaps: Focused -> Draft -> Other Locked -> Archived with newest updated_at first per bucket', async () => {
    const archivedNew = makeSummary({
      id: 'rm-arch-new',
      role_name: 'Archived Newer',
      status: 'archived',
      is_focus: false,
      updated_at: '2026-11-24T12:00:00.000Z',
    });
    const archivedOld = makeSummary({
      id: 'rm-arch-old',
      role_name: 'Archived Older',
      status: 'archived',
      is_focus: false,
      updated_at: '2026-11-20T12:00:00.000Z',
    });
    const lockedOtherOld = makeSummary({
      id: 'rm-lock-old',
      role_name: 'Locked Older',
      status: 'locked',
      is_focus: false,
      updated_at: '2026-11-21T12:00:00.000Z',
    });
    const lockedOtherNew = makeSummary({
      id: 'rm-lock-new',
      role_name: 'Locked Newer',
      status: 'locked',
      is_focus: false,
      updated_at: '2026-11-23T12:00:00.000Z',
    });
    const draftOld = makeSummary({
      id: 'rm-draft-old',
      role_name: 'Draft Older',
      status: 'draft',
      is_focus: false,
      updated_at: '2026-11-18T12:00:00.000Z',
    });
    const draftNew = makeSummary({
      id: 'rm-draft-new',
      role_name: 'Draft Newer',
      status: 'draft',
      is_focus: false,
      updated_at: '2026-11-22T12:00:00.000Z',
    });
    const focused = makeSummary({
      id: 'rm-focused',
      role_name: 'Focused Primary',
      status: 'locked',
      is_focus: true,
      updated_at: '2026-11-15T12:00:00.000Z',
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: [
            archivedOld,
            lockedOtherOld,
            draftOld,
            archivedNew,
            lockedOtherNew,
            focused,
            draftNew,
          ],
          meta: { limit: 20, next_cursor: null },
        }}
      />,
    );

    const orderedHeadings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);

    expect(orderedHeadings).toEqual([
      'Focused Primary',
      'Draft Newer',
      'Draft Older',
      'Locked Newer',
      'Locked Older',
      'Archived Newer',
      'Archived Older',
    ]);
  });

  it('renders clean empty state on 200 empty list and links Manage Goals & Profile to /career-profile', async () => {
    vi.mocked(listRoadmaps).mockResolvedValueOnce({
      items: [],
      meta: { limit: 20, next_cursor: null },
    });

    render(<RoadmapsHubView accessToken="token-1" />);

    expect(await screen.findByText('No roadmaps yet')).toBeInTheDocument();
    const manageLinks = screen.getAllByRole('link', {
      name: /Manage Goals & Profile/i,
    });
    expect(manageLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of manageLinks) {
      expect(link).toHaveAttribute('href', '/career-profile');
    }
  });

  it('preserves a higher known tab count when a filtered tab returns a paginated partial page (next_cursor non-null)', async () => {
    const lockedItems = [
      makeSummary({ id: 'rm-l1', role_name: 'Locked Role 1', status: 'locked', is_focus: true }),
      makeSummary({ id: 'rm-l2', role_name: 'Locked Role 2', status: 'locked', is_focus: false }),
      makeSummary({ id: 'rm-l3', role_name: 'Locked Role 3', status: 'locked', is_focus: false }),
    ];

    vi.mocked(listRoadmaps)
      // Switching to Locked returns partial page (2 of 3) with next_cursor set
      .mockResolvedValueOnce({
        items: lockedItems.slice(0, 2),
        meta: { limit: 2, next_cursor: 'cursor-locked-2' },
      })
      // Switching to Draft returns complete empty page (next_cursor: null)
      .mockResolvedValueOnce({
        items: [],
        meta: { limit: 20, next_cursor: null },
      });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: lockedItems,
          meta: { limit: 20, next_cursor: null },
        }}
      />,
    );

    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('3');

    fireEvent.click(screen.getByRole('tab', { name: /^Locked/i }));
    await waitFor(() => {
      expect(vi.mocked(listRoadmaps)).toHaveBeenCalledWith(
        'token-1',
        { status: 'locked', limit: 20 },
        expect.any(Object),
      );
    });
    // Partial page (length 2, next_cursor non-null) MUST NOT overwrite higher known count 3
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('3');
    expect(screen.getByTestId('filter-tab-count-all')).toHaveTextContent('3');

    fireEvent.click(screen.getByRole('tab', { name: /^Draft/i }));
    await waitFor(() => {
      expect(screen.getByText('No draft roadmaps found')).toBeInTheDocument();
    });
    expect(screen.getByTestId('filter-tab-count-draft')).toHaveTextContent('0');
    expect(screen.getByTestId('filter-tab-count-locked')).toHaveTextContent('3');
  });

  it('ignores a late Load more response from a previous filter after switching tabs', async () => {
    const lockedItem = makeSummary({
      id: 'rm-all-1',
      role_name: 'Active Backend',
      status: 'locked',
      is_focus: true,
    });
    const stalePageTwoItem = makeSummary({
      id: 'rm-all-2',
      role_name: 'Stale All Page 2 Item',
      status: 'locked',
      is_focus: false,
    });
    const archivedItem = makeSummary({
      id: 'rm-arch-1',
      role_name: 'Archived Frontend',
      status: 'archived',
      is_focus: false,
    });

    let resolveLoadMore!: (val: {
      items: RoadmapSummaryDTO[];
      meta: { limit: number; next_cursor: string | null };
    }) => void;

    vi.mocked(listRoadmaps)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLoadMore = resolve;
          }),
      )
      .mockResolvedValueOnce({
        items: [archivedItem],
        meta: { limit: 20, next_cursor: null },
      });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: [lockedItem],
          meta: { limit: 20, next_cursor: 'cursor-all-2' },
        }}
      />,
    );

    // Start Load more on All, then switch to Archived before Load more resolves
    fireEvent.click(screen.getByRole('button', { name: 'Load more roadmaps' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Archived/i }));
    expect(await screen.findByText('Archived Frontend')).toBeInTheDocument();

    // Late All page-2 resolves -> MUST be ignored and NEVER overwrite Archived tab
    await act(async () => {
      resolveLoadMore({
        items: [stalePageTwoItem],
        meta: { limit: 20, next_cursor: null },
      });
      await Promise.resolve();
    });

    expect(screen.getByText('Archived Frontend')).toBeInTheDocument();
    expect(screen.queryByText('Stale All Page 2 Item')).not.toBeInTheDocument();
  });

  it('prevents overlapping Load more & card mutations and omits focus reassignment copy when archiving a non-focus roadmap', async () => {
    const rmFocused = makeSummary({
      id: 'rm-f1',
      role_name: 'Focused Backend',
      status: 'locked',
      is_focus: true,
    });
    const rmNonFocus = makeSummary({
      id: 'rm-f2',
      role_name: 'Secondary Data',
      status: 'locked',
      is_focus: false,
    });

    let resolveLoadMore!: (val: {
      items: RoadmapSummaryDTO[];
      meta: { limit: number; next_cursor: string | null };
    }) => void;
    vi.mocked(listRoadmaps).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLoadMore = resolve;
        }),
    );
    vi.mocked(archiveRoadmap).mockResolvedValueOnce({
      archived_roadmap_id: 'rm-f2',
      status: 'archived',
      new_focus_roadmap_id: 'rm-f1',
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: [rmFocused, rmNonFocus],
          meta: { limit: 20, next_cursor: 'cursor-2' },
        }}
      />,
    );

    // While Load more is in flight, card Archive and Set as Focus buttons MUST be disabled
    fireEvent.click(screen.getByRole('button', { name: 'Load more roadmaps' }));
    for (const btn of screen.getAllByRole('button', { name: 'Archive' })) {
      expect(btn).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Set as Focus' })).toBeDisabled();

    await act(async () => {
      resolveLoadMore({ items: [], meta: { limit: 20, next_cursor: null } });
      await Promise.resolve();
    });

    // Archive non-focus roadmap when backend still echoes existing focus ID -> toast MUST NOT claim focus reassigned
    fireEvent.click(screen.getAllByRole('button', { name: 'Archive' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Archive Roadmap' }));

    const toast = await screen.findByTestId('toast-container');
    expect(toast).toHaveTextContent('Roadmap archived');
    expect(toast).not.toHaveTextContent(/focus automatically reassigned/i);
  });

  it('refreshes the newly active tab instead of overwriting it when a user switches tabs while Set as Focus or Archive is in flight', async () => {
    const rmLocked = makeSummary({
      id: 'rm-locked-switch',
      role_name: 'Locked Backend',
      status: 'locked',
      is_focus: false,
    });
    const rmDraft = makeSummary({
      id: 'rm-draft-tab',
      role_name: 'Draft Frontend',
      status: 'draft',
      is_focus: false,
    });

    let resolveFocus!: (val: {
      focus_roadmap_id: string;
      daily_plan: {
        state: 'existing';
        plan_id: string;
        requires_learning_hours: false;
      };
    }) => void;
    vi.mocked(focusRoadmap).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFocus = resolve;
        }),
    );
    vi.mocked(listRoadmaps)
      .mockResolvedValueOnce({
        items: [rmDraft],
        meta: { limit: 20, next_cursor: null },
      })
      .mockResolvedValueOnce({
        items: [rmDraft],
        meta: { limit: 20, next_cursor: null },
      });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{
          items: [rmLocked],
          meta: { limit: 20, next_cursor: null },
        }}
      />,
    );

    // Start Set as Focus on All tab, then switch to Draft tab before POST resolves
    const setFocusBtn = screen.getByRole('button', { name: 'Set as Focus' });
    expect(setFocusBtn).toHaveClass('inline-flex', 'items-center', 'justify-center', 'gap-1.5', 'leading-none');
    expect(setFocusBtn.querySelector('svg')).toHaveClass('block', 'shrink-0');
    fireEvent.click(setFocusBtn);
    fireEvent.click(screen.getByRole('tab', { name: /^Draft/i }));
    expect(await screen.findByText('Draft Frontend')).toBeInTheDocument();

    await act(async () => {
      resolveFocus({
        focus_roadmap_id: 'rm-locked-switch',
        daily_plan: {
          state: 'existing',
          plan_id: 'plan-1',
          requires_learning_hours: false,
        },
      });
      await Promise.resolve();
    });

    // Must NOT overwrite Draft tab with stale Locked Backend; instead refreshes Draft tab cleanly
    expect(await screen.findByText('Draft Frontend')).toBeInTheDocument();
    expect(screen.queryByText('Locked Backend')).not.toBeInTheDocument();
    expect(vi.mocked(listRoadmaps)).toHaveBeenCalledTimes(2);
  });

  it('preserves goal-bound accepted jobs across goal selection changes and filter switches without issuing duplicate EP-R01 POSTs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const goalA: CareerGoalResponse = {
      id: 'goal-hub-a',
      goal_text: 'Backend engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-backend',
        name: 'Backend Development',
      },
      alternative_roles: [],
      suggested_level: 'mid',
      target_level: 'mid',
      roadmap_id: null,
      created_at: '2026-11-20T00:00:00.000Z',
    };
    const goalB: CareerGoalResponse = {
      id: 'goal-hub-b',
      goal_text: 'Data engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-data',
        name: 'Data Engineering',
      },
      alternative_roles: [],
      suggested_level: 'senior',
      target_level: 'senior',
      roadmap_id: null,
      created_at: '2026-11-20T00:05:00.000Z',
    };

    vi.mocked(listCareerGoals).mockResolvedValue({
      items: [goalA, goalB],
      meta: { limit: 100, next_cursor: null },
    });
    vi.mocked(listRoadmaps).mockResolvedValue({
      items: [],
      meta: { limit: 20, next_cursor: null },
    });
    vi.mocked(generateRoadmap).mockResolvedValueOnce({
      job_id: 'job-goal-a',
      kind: 'roadmap_generate',
      status: 'queued',
      poll_url: '/api/v1/jobs/job-goal-a',
      retry_after_seconds: 5,
    });
    vi.mocked(getJobStatus).mockResolvedValueOnce({
      job_id: 'job-goal-a',
      kind: 'roadmap_generate',
      status: 'succeeded',
      result_ref: { type: 'roadmap', id: 'roadmap-goal-a' },
      error: null,
      retryable: false,
      created_at: '2026-11-20T00:00:00.000Z',
      finished_at: '2026-11-20T00:00:05.000Z',
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{ items: [], meta: { limit: 20, next_cursor: null } }}
      />,
    );

    const group = await screen.findByRole('radiogroup', {
      name: /confirmed career goals ready for roadmap generation/i,
    });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(2);

    // Select Goal A and start generation -> 202 accepted
    fireEvent.click(radios[0]);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText('Generating your roadmap draft'),
    ).toBeInTheDocument();

    // Switch to Goal B while Goal A's job is queued -> Goal B MUST NOT inherit Goal A's job
    fireEvent.click(radios[1]);
    expect(
      screen.queryByText('Generating your roadmap draft'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeEnabled();

    // Switch back to Goal A -> resumes Goal A's accepted job WITHOUT another POST
    fireEvent.click(radios[0]);
    expect(
      screen.getByText('Generating your roadmap draft'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeDisabled();
    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

    // Switch filter away from All to Draft and back to All -> still resumes Goal A's job without another POST
    fireEvent.click(screen.getByRole('tab', { name: /^Draft/i }));
    expect(
      await screen.findByText('No draft roadmaps found'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /^All/i }));
    expect(
      await screen.findByText('Generating your roadmap draft'),
    ).toBeInTheDocument();
    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

    // Poll completes for Goal A's preserved job -> navigates to Goal A's draft
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await Promise.resolve();
    });
    expect(vi.mocked(getJobStatus)).toHaveBeenCalledWith(
      'token-1',
      'job-goal-a',
      expect.any(Object),
    );
    expect(mockReplace).toHaveBeenCalledWith('/roadmaps/roadmap-goal-a/draft');
    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
  });

  it('retains a mid-flight accepted job for Goal A when switching to Goal B before 202 resolves without attaching it to Goal B', async () => {
    const goalA: CareerGoalResponse = {
      id: 'goal-inflight-a',
      goal_text: 'Backend engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-backend',
        name: 'Backend Development',
      },
      alternative_roles: [],
      suggested_level: 'mid',
      target_level: 'mid',
      roadmap_id: null,
      created_at: '2026-11-20T00:00:00.000Z',
    };
    const goalB: CareerGoalResponse = {
      id: 'goal-inflight-b',
      goal_text: 'Data engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-data',
        name: 'Data Engineering',
      },
      alternative_roles: [],
      suggested_level: 'senior',
      target_level: 'senior',
      roadmap_id: null,
      created_at: '2026-11-20T00:05:00.000Z',
    };

    let resolveGenerate!: (job: JobAcceptedDTO) => void;
    vi.mocked(generateRoadmap).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    );
    vi.mocked(listCareerGoals).mockResolvedValue({
      items: [goalA, goalB],
      meta: { limit: 100, next_cursor: null },
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{ items: [], meta: { limit: 20, next_cursor: null } }}
      />,
    );

    const group = await screen.findByRole('radiogroup', {
      name: /confirmed career goals ready for roadmap generation/i,
    });
    const radios = within(group).getAllByRole('radio');

    // Start Goal A POST, then immediately select Goal B before 202 resolves
    fireEvent.click(radios[0]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    );
    fireEvent.click(radios[1]);

    await act(async () => {
      resolveGenerate({
        job_id: 'job-inflight-a',
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: '/api/v1/jobs/job-inflight-a',
        retry_after_seconds: 5,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    // Goal B stays clean and unaffected by Goal A's accepted job
    expect(
      screen.queryByText('Generating your roadmap draft'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeEnabled();

    // Returning to Goal A shows Goal A's accepted job without a second POST
    fireEvent.click(radios[0]);
    expect(
      screen.getByText('Generating your roadmap draft'),
    ).toBeInTheDocument();
    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);
  });

  it('clears stale confirmed goals while All reloads so discontinued goals are never offered mid-flight', async () => {
    const staleGoal: CareerGoalResponse = {
      id: 'goal-stale-1',
      goal_text: 'Backend engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-backend',
        name: 'Backend Development',
      },
      alternative_roles: [],
      suggested_level: 'mid',
      target_level: 'mid',
      roadmap_id: null,
      created_at: '2026-11-20T00:00:00.000Z',
    };

    let resolveReloadGoals!: (value: {
      items: CareerGoalResponse[];
      meta: { limit: number; next_cursor: string | null };
    }) => void;
    vi.mocked(listCareerGoals)
      .mockResolvedValueOnce({
        items: [staleGoal],
        meta: { limit: 100, next_cursor: null },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReloadGoals = resolve;
          }),
      );
    vi.mocked(listRoadmaps).mockResolvedValue({
      items: [],
      meta: { limit: 20, next_cursor: null },
    });

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{ items: [], meta: { limit: 20, next_cursor: null } }}
      />,
    );

    expect(await screen.findByText('Backend Development')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeInTheDocument();

    // Switch to Draft, then switch back to All while EP-C02 reload is pending
    fireEvent.click(screen.getByRole('tab', { name: /^Draft/i }));
    expect(
      await screen.findByText('No draft roadmaps found'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /^All/i }));

    // Stale confirmed goal MUST NOT be rendered while fresh confirmed goals are loading
    expect(screen.queryByText('Backend Development')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    // Resolve fresh EP-C02 with empty list (goal was discontinued in another session)
    await act(async () => {
      resolveReloadGoals({
        items: [],
        meta: { limit: 100, next_cursor: null },
      });
      await Promise.resolve();
    });

    expect(await screen.findByText('No roadmaps yet')).toBeInTheDocument();
    expect(screen.queryByText('Backend Development')).not.toBeInTheDocument();
  });

  it('keeps the generation conflict explanation and Review & Confirm Goal action visible while refreshing and after a discontinued goal is removed', async () => {
    const discontinuedGoal: CareerGoalResponse = {
      id: 'goal-discontinued-elsewhere',
      goal_text: 'Backend engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-backend',
        name: 'Backend Development',
      },
      alternative_roles: [],
      suggested_level: 'mid',
      target_level: 'mid',
      roadmap_id: null,
      created_at: '2026-11-20T00:00:00.000Z',
    };

    let resolveRefresh!: (value: {
      items: CareerGoalResponse[];
      meta: { limit: number; next_cursor: string | null };
    }) => void;
    vi.mocked(listCareerGoals)
      .mockResolvedValueOnce({
        items: [discontinuedGoal],
        meta: { limit: 100, next_cursor: null },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          }),
      );
    vi.mocked(generateRoadmap).mockRejectedValueOnce(
      new ApiError(409, 'Goal was discontinued', 'INVALID_STATE_TRANSITION'),
    );

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{ items: [], meta: { limit: 20, next_cursor: null } }}
      />,
    );

    expect(await screen.findByText('Backend Development')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // While background EP-C02 refresh is in flight: error explanation stays visible (no skeleton replacing it)
    // and the discontinued goal CTA is disabled so it cannot be resubmitted.
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not allowed in the roadmap’s current state|not allowed in the current state/i,
    );
    expect(
      screen.getByRole('link', { name: 'Review & Confirm Goal' }),
    ).toHaveAttribute('href', '/career-profile');
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeDisabled();

    // Refresh completes and removes the discontinued goal -> empty state appears WITHOUT losing the explanation or action
    await act(async () => {
      resolveRefresh({ items: [], meta: { limit: 100, next_cursor: null } });
      await Promise.resolve();
    });

    expect(await screen.findByText('No roadmaps yet')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not allowed in the roadmap’s current state|not allowed in the current state/i,
    );
    expect(
      screen.getByRole('link', { name: 'Review & Confirm Goal' }),
    ).toHaveAttribute('href', '/career-profile');
    expect(
      screen.queryByRole('button', { name: 'Generate My Roadmap Now' }),
    ).not.toBeInTheDocument();
  });

  it('preserves goal A conflict feedback across Goal A -> Goal B -> Goal A reselection while refresh is pending without leaking stale errors onto Goal B', async () => {
    const goalA: CareerGoalResponse = {
      id: 'goal-conflict-a',
      goal_text: 'Backend engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-backend',
        name: 'Backend Development',
      },
      alternative_roles: [],
      suggested_level: 'mid',
      target_level: 'mid',
      roadmap_id: null,
      created_at: '2026-11-20T00:00:00.000Z',
    };
    const goalB: CareerGoalResponse = {
      id: 'goal-healthy-b',
      goal_text: 'Data engineering',
      status: 'confirmed',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: {
        canonical_role_id: 'role-data',
        name: 'Data Engineering',
      },
      alternative_roles: [],
      suggested_level: 'senior',
      target_level: 'senior',
      roadmap_id: null,
      created_at: '2026-11-20T00:05:00.000Z',
    };

    let resolveRefresh!: (value: {
      items: CareerGoalResponse[];
      meta: { limit: number; next_cursor: string | null };
    }) => void;
    vi.mocked(listCareerGoals)
      .mockResolvedValueOnce({
        items: [goalA, goalB],
        meta: { limit: 100, next_cursor: null },
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          }),
      );
    vi.mocked(generateRoadmap).mockRejectedValueOnce(
      new ApiError(409, 'Goal was discontinued', 'INVALID_STATE_TRANSITION'),
    );

    render(
      <RoadmapsHubView
        accessToken="token-1"
        initialPage={{ items: [], meta: { limit: 20, next_cursor: null } }}
      />,
    );

    const group = await screen.findByRole('radiogroup', {
      name: /confirmed career goals ready for roadmap generation/i,
    });
    const radios = within(group).getAllByRole('radio');

    // Select Goal A and trigger 409 conflict while EP-C02 refresh remains pending
    fireEvent.click(radios[0]);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Inline conflict alert shown strictly once; Goal A CTA disabled
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not allowed in the roadmap’s current state|not allowed in the current state/i,
    );
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeDisabled();

    // Switch to unrelated Goal B while refresh is pending -> Goal B stays clean and enabled
    fireEvent.click(radios[1]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeEnabled();

    // Reselect rejected Goal A while refresh is STILL pending -> conflict explanation & Review & Confirm Goal MUST reappear, CTA remains disabled
    fireEvent.click(radios[0]);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not allowed in the roadmap’s current state|not allowed in the current state/i,
    );
    expect(
      screen.getByRole('link', { name: 'Review & Confirm Goal' }),
    ).toHaveAttribute('href', '/career-profile');
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeDisabled();

    // When refresh removes Goal A while Goal A is selected, notice stays visible explaining why Goal A disappeared
    await act(async () => {
      resolveRefresh({
        items: [goalB],
        meta: { limit: 100, next_cursor: null },
      });
      await Promise.resolve();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /not allowed in the roadmap’s current state|not allowed in the current state/i,
    );
    expect(
      screen.getByRole('link', { name: 'Review & Confirm Goal' }),
    ).toHaveAttribute('href', '/career-profile');
    expect(
      screen.getByRole('button', { name: 'Generate My Roadmap Now' }),
    ).toBeEnabled();
  });
});

describe('RoadmapGenerateHandoff', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listCareerGoals).mockResolvedValue({
      items: [],
      meta: { limit: 100, next_cursor: null },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('triggers EP-R01 with client UUID Idempotency-Key, polls EP-J01 via AILoadingState, and routes to draft', async () => {
    vi.useFakeTimers();
    vi.mocked(generateRoadmap).mockResolvedValueOnce({
      job_id: 'job-r01-1',
      kind: 'roadmap_generate',
      status: 'queued',
      poll_url: '/api/v1/jobs/job-r01-1',
      retry_after_seconds: 1,
    });

    const pollMock = vi.fn(
      async (): Promise<JobStatusDTO> => ({
        job_id: 'job-r01-1',
        kind: 'roadmap_generate',
        status: 'succeeded',
        result_ref: { type: 'roadmap', id: 'roadmap-new-1' },
        error: null,
        retryable: false,
        created_at: '2026-11-19T00:00:00.000Z',
        finished_at: '2026-11-19T00:00:02.000Z',
      }),
    );

    render(
      <RoadmapGenerateHandoff
        accessToken="token-1"
        careerGoalId="goal-uuid-1"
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
      await Promise.resolve();
    });

    expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(1);

    const call = vi.mocked(generateRoadmap).mock.calls[0];
    expect(call[1]).toEqual({
      career_goal_id: 'goal-uuid-1',
      target_level: 'mid',
      level_confirmed: true,
    });
    expect(call[2]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    expect(
      screen.getByText('Generating your roadmap draft'),
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.resolve();
    });

    expect(mockReplace).toHaveBeenCalledWith('/roadmaps/roadmap-new-1/draft');
  });

  it('reuses Idempotency-Key across retry of a failed HTTP POST and clears on 409 conflict', async () => {
    vi.mocked(generateRoadmap)
      .mockRejectedValueOnce(new ApiError(503, 'Service unavailable', 'AI_BUDGET_EXHAUSTED', undefined, [], true))
      .mockRejectedValueOnce(new ApiError(409, 'Conflict', 'ROADMAP_LIMIT_REACHED'));

    render(
      <RoadmapGenerateHandoff
        accessToken="token-1"
        careerGoalId="goal-uuid-1"
        targetLevel="mid"
        levelConfirmed={true}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
    );
    expect(
      await screen.findByText(/capacity is temporarily unavailable/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText(/maximum of 3 active roadmaps/i)).toBeInTheDocument();

    const firstKey = vi.mocked(generateRoadmap).mock.calls[0][2];
    const secondKey = vi.mocked(generateRoadmap).mock.calls[1][2];
    expect(secondKey).toBe(firstKey);
  });

  it('clears isGenerating when the polled generation job transitions to failed so sibling actions unlock', async () => {
    vi.useFakeTimers();
    vi.mocked(generateRoadmap).mockResolvedValueOnce({
      job_id: 'job-r01-fail',
      kind: 'roadmap_generate',
      status: 'queued',
      poll_url: '/api/v1/jobs/job-r01-fail',
      retry_after_seconds: 1,
    });

    const pollMock = vi.fn(
      async (): Promise<JobStatusDTO> => ({
        job_id: 'job-r01-fail',
        kind: 'roadmap_generate',
        status: 'failed',
        result_ref: null,
        error: {
          code: 'AI_GENERATION_FAILED',
          message: 'Model timeout',
          retryable: true,
        },
        retryable: true,
        created_at: '2026-11-19T00:00:00.000Z',
        finished_at: '2026-11-19T00:00:02.000Z',
      }),
    );

    render(
      <RoadmapGenerateHandoff
        accessToken="token-1"
        careerGoalId="goal-uuid-1"
        targetLevel="mid"
        levelConfirmed={true}
        pollJobStatus={pollMock}
        renderLayout={({ trigger, status, isGenerating }) => (
          <div>
            {trigger}
            <button type="button" disabled={isGenerating}>
              Discontinue
            </button>
            {status}
          </div>
        )}
      />,
    );

    const discontinueBtn = screen.getByRole('button', { name: 'Discontinue' });
    expect(discontinueBtn).toBeEnabled();

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(discontinueBtn).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(discontinueBtn).toBeEnabled();
  });

  it('clears Idempotency-Key on confirmed 429 RATE_LIMITED and ignores superseded poll results from an older job', async () => {
    vi.mocked(generateRoadmap)
      .mockRejectedValueOnce(
        new ApiError(429, 'Quota reached', 'RATE_LIMITED', 1, [], true),
      )
      .mockResolvedValueOnce({
        job_id: 'job-r01-old',
        kind: 'roadmap_generate',
        status: 'queued',
        poll_url: '/api/v1/jobs/job-r01-old',
        retry_after_seconds: 1,
      });

    render(
      <RoadmapGenerateHandoff
        accessToken="token-1"
        careerGoalId="goal-uuid-1"
        targetLevel="mid"
        levelConfirmed={true}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Generate Roadmap Draft' }),
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await waitFor(() => {
      expect(vi.mocked(generateRoadmap)).toHaveBeenCalledTimes(2);
    });
    const firstKey = vi.mocked(generateRoadmap).mock.calls[0][2];
    const secondKey = vi.mocked(generateRoadmap).mock.calls[1][2];
    expect(secondKey).not.toBe(firstKey);
  });
});
