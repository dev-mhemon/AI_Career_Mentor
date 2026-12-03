import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiError,
  NetworkError,
  type CareerGoalResponse,
  type GoalStatus,
  type ProfileResponse,
} from '@/lib/api/client';
import {
  mapApiError,
  mappedApiErrorSource,
  toActionFailure,
  type M05Invoke,
} from '@/lib/api/error-mapper';
import { I18nProvider } from '@/lib/i18n';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import {
  readPendingGoalRoles,
  readPendingGoalTargetLevels,
} from '@/components/onboarding/goal-setup-form';
import { CareerProfileView } from './career-profile-view';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function goal(id: string, status: GoalStatus, text: string, extra: Partial<CareerGoalResponse> = {}): CareerGoalResponse {
  return {
    id,
    goal_text: text,
    status,
    clarification_round: status === 'clarifying' ? 1 : 0,
    clarification_question: status === 'clarifying' ? 'Which area?' : null,
    proposed_role: status === 'clarifying' ? null : { canonical_role_id: 'r1', name: 'Backend Development' },
    alternative_roles: [],
    suggested_level: null,
    target_level: status === 'confirmed' ? 'mid' : null,
    roadmap_id: null,
    created_at: '2026-11-01T00:00:00.000Z',
    ...extra,
  };
}

const GOALS: CareerGoalResponse[] = [
  goal('g-discontinued', 'discontinued', 'Old mobile goal'),
  goal('g-clarifying', 'clarifying', 'Something with AI'),
  goal('g-confirmed', 'confirmed', 'Backend developer'),
  goal('g-awaiting', 'awaiting_confirmation', 'Data analyst'),
];

const PROFILE: ProfileResponse = {
  current_role: 'Student',
  education: null,
  experience_level: 'junior',
  existing_skills: [
    { skill_id: 's1', name: 'React', alias_resolved: false, learning_state: 'learning', source: 'self_reported' },
    { skill_id: 's2', name: 'Next.js', alias_resolved: false, learning_state: 'learning', source: 'self_reported' },
  ],
  existing_skills_none: false,
  learning_preference: 'hands_on',
  preferred_daily_hours: 2,
  timezone: 'Asia/Dhaka',
  timezone_detected: true,
  active_career_goal_ids: [],
  profile_complete: false,
  missing_fields: [],
  updated_at: '2026-11-01T00:00:00.000Z',
};

function makeInvoke(handler: (op: string, input: unknown) => unknown) {
  const fn = vi.fn(async (op: string, input: unknown) => handler(op, input));
  return fn as unknown as M05Invoke & typeof fn;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/career-profile');
});

describe('Screen 14 — CareerProfileView', () => {
  it('groups goals by status with text badges and resume links', () => {
    render(
      <CareerProfileView initialGoals={GOALS} profile={PROFILE} invoke={makeInvoke(() => ({ ok: true, data: {} }))} />,
    );
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Confirmed goals (1)',
      'Awaiting confirmation (1)',
      'Needs clarification (1)',
      'Discontinued goals (1)',
    ]);
    const confirmed = screen.getByText('Backend developer').closest('li')!;
    expect(within(confirmed).getByText('Confirmed')).toBeInTheDocument();
    expect(
      within(confirmed).getByText(/Roadmap: Backend Development · Level: Mid/),
    ).toBeInTheDocument();

    const clarifying = screen.getByText('Something with AI').closest('li')!;
    const resumeBtn = within(clarifying).getByRole('button', { name: 'Resume clarification' });
    expect(resumeBtn).toHaveClass('h-8');
    const awaiting = screen.getByText('Data analyst').closest('li')!;
    expect(within(awaiting).getByText(/Suggested roadmap: Backend Development/)).toBeInTheDocument();
    const reviewBtn = within(awaiting).getByRole('button', { name: 'Review & confirm' });
    expect(reviewBtn).toHaveClass('h-8');
    expect(within(awaiting).getByRole('button', { name: 'Edit goal text' })).toHaveClass('h-8');
    expect(within(awaiting).getByRole('button', { name: /discontinue/i })).toHaveClass(
      'h-9',
      'rounded-xl',
      'border-slate-200',
      'bg-white',
    );

    // Discontinued archive is collapsed by default and expands on click
    const archiveToggle = screen.getByRole('button', { name: /discontinued goals \(1\)/i });
    expect(archiveToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Old mobile goal')).not.toBeInTheDocument();
    fireEvent.click(archiveToggle);
    expect(archiveToggle).toHaveAttribute('aria-expanded', 'true');
    const discontinued = screen.getByText('Old mobile goal').closest('li')!;
    expect(within(discontinued).getByText('Discontinued')).toBeInTheDocument();
    expect(within(discontinued).getByText(/Roadmap: Backend Development/)).toBeInTheDocument();
    expect(
      within(discontinued).getByText('Progress & shared skill evidence preserved'),
    ).toBeInTheDocument();
    expect(within(discontinued).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows skills, preferences, links Edit profile to /profile, and supports inline editing for skills and preferences', async () => {
    const updatedSkillsProfile: ProfileResponse = {
      ...PROFILE,
      existing_skills: [
        ...PROFILE.existing_skills,
        { skill_id: 's3', name: 'SQL', alias_resolved: false, learning_state: 'learning', source: 'self_reported' },
      ],
    };
    const updatedPrefsProfile: ProfileResponse = {
      ...updatedSkillsProfile,
      learning_preference: 'visual',
    };
    const invoke = makeInvoke((op) => {
      if (op === 'updateSkills') return { ok: true, data: updatedSkillsProfile };
      if (op === 'updatePreferences') return { ok: true, data: updatedPrefsProfile };
      if (op === 'interpretSkillAlias') return { ok: true, data: { input: 'boss', candidates: [] } };
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[]} profile={PROFILE} invoke={invoke} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (2)' })).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();
    expect(screen.getByText('Next.js')).toBeInTheDocument();
    // Self-reported skills at learning_state='learning' show calm "Self-reported" badge + explanatory tooltip
    const selfReportedBadges = screen.getAllByText('Self-reported');
    expect(selfReportedBadges).toHaveLength(2);
    expect(selfReportedBadges[0].closest('span[title]')).toHaveAttribute(
      'title',
      'Self-reported skill — starts at Learning until verified by practice',
    );
    // Valid existing_skills with alias_resolved: false must NEVER render "Needs clarification"
    expect(screen.queryByText('Needs clarification')).not.toBeInTheDocument();
    expect(screen.getByText('Hands-on')).toBeInTheDocument();
    expect(screen.getByText('2 h')).toBeInTheDocument();
    expect(screen.getByText('Asia/Dhaka')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit profile' })).toHaveAttribute('href', '/profile');
    expect(screen.getByText(/no career goals yet/i)).toBeInTheDocument();

    // Edit skills opens inside Compound Modal (role="dialog", name="Edit skills") -> fires Toast & closes modal
    fireEvent.click(screen.getByRole('button', { name: 'Edit skills' }));
    const skillsDialog = screen.getByRole('dialog', { name: 'Edit skills' });
    const skillInput = within(skillsDialog).getByLabelText('Add a skill');

    // Adding an unrecognized custom skill ("Boss") resolves locally without calling EP-P05 with an empty UUID,
    // does NOT add "Boss" to the chip list, renders NO Remove button, and shows inline warning message
    fireEvent.change(skillInput, { target: { value: 'Boss' } });
    fireEvent.keyDown(skillInput, { key: 'Enter' });
    expect(await within(skillsDialog).findByText('“Boss” is not a recognized skill.')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith('interpretSkillAlias', expect.anything());
    const chipList = within(skillsDialog).getByRole('list', { name: 'Your skills' });
    expect(within(chipList).queryByText('Boss')).not.toBeInTheDocument();
    expect(within(skillsDialog).queryByRole('button', { name: /remove “?boss”?/i })).not.toBeInTheDocument();

    // Typing / selecting a valid skill ("SQL") automatically clears the unrecognized message
    fireEvent.change(skillInput, { target: { value: 'SQL' } });
    expect(within(skillsDialog).queryByText('“Boss” is not a recognized skill.')).not.toBeInTheDocument();
    fireEvent.keyDown(skillInput, { key: 'Enter' });
    fireEvent.click(within(skillsDialog).getByRole('button', { name: 'Save Skills' }));
    await waitFor(() => expect(screen.getByText('SQL')).toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Edit skills' })).not.toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('updateSkills', { names: ['React', 'Next.js', 'SQL'] });
    expect(screen.getByTestId('toast-container')).toHaveTextContent('Skills updated.');
    expect(screen.getByTestId('toast-countdown-bar')).toBeInTheDocument();

    // Edit preferences opens inside Compound Modal (role="dialog", name="Edit learning preferences") -> fires Toast & closes modal
    fireEvent.click(screen.getByRole('button', { name: 'Edit preferences' }));
    const prefsDialog = screen.getByRole('dialog', { name: 'Edit learning preferences' });
    fireEvent.click(within(prefsDialog).getByRole('radio', { name: /^Visual/ }));
    fireEvent.click(within(prefsDialog).getByRole('button', { name: 'Save Preferences' }));
    await waitFor(() => expect(screen.getByText('Visual')).toBeInTheDocument());
    expect(screen.queryByRole('dialog', { name: 'Edit learning preferences' })).not.toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('updatePreferences', { learning_preference: 'visual' });
    expect(screen.getByTestId('toast-container')).toHaveTextContent('Learning preferences updated.');
  });

  it('shows the explicit-None message when the profile declares no skills', () => {
    render(
      <CareerProfileView
        initialGoals={[]}
        profile={{ ...PROFILE, existing_skills: [], existing_skills_none: true }}
        invoke={makeInvoke(() => ({ ok: true, data: {} }))}
      />,
    );
    expect(screen.getByText(/no prior technical skills/i)).toBeInTheDocument();
  });

  it('blocks EP-C06 edit on confirmed goals (no edit control, explanatory note)', () => {
    render(
      <CareerProfileView
        initialGoals={[goal('g-confirmed', 'confirmed', 'Backend developer')]}
        profile={PROFILE}
        invoke={makeInvoke(() => ({ ok: true, data: {} }))}
      />,
    );
    expect(screen.queryByRole('button', { name: /edit goal text/i })).not.toBeInTheDocument();
    expect(screen.getByText(/confirmed goal text cannot be edited/i)).toBeInTheDocument();
  });

  it('edits an unconfirmed goal via EP-C06 with code-point validation and updates the row', async () => {
    const updated = goal('g-clarifying', 'awaiting_confirmation', 'Machine learning engineer');
    const invoke = makeInvoke(() => ({ ok: true, data: updated }));
    render(<CareerProfileView initialGoals={[goal('g-clarifying', 'clarifying', 'Something with AI')]} profile={PROFILE} invoke={invoke} />);

    fireEvent.click(screen.getByRole('button', { name: /edit goal text/i }));
    const field = screen.getByLabelText('Edit goal');
    expect(field).toHaveValue('Something with AI');
    fireEvent.change(field, { target: { value: '😀😀' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(screen.getByText(/at least 3 characters/i)).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: '  Machine learning engineer ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(screen.getByText('Machine learning engineer')).toBeInTheDocument());
    expect(invoke).toHaveBeenCalledWith('updateCareerGoal', {
      id: 'g-clarifying',
      body: { goal_text: 'Machine learning engineer' },
    });
    expect(screen.getByText('Goal updated.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit goal')).not.toBeInTheDocument();
  });

  it('maps GOAL_ALREADY_CONFIRMED on a stale edit to safe copy', async () => {
    const invoke = makeInvoke(() => ({
      ok: false,
      error: mapApiError(new ApiError(409, 'raw', 'GOAL_ALREADY_CONFIRMED')),
    }));
    render(<CareerProfileView initialGoals={[goal('g1', 'awaiting_confirmation', 'Data analyst')]} profile={PROFILE} invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: /edit goal text/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already confirmed/i);
  });

  it('requires confirmation before EP-C07 discontinue, then refreshes the list via EP-C02', async () => {
    const refreshed = [
      goal('g-awaiting', 'awaiting_confirmation', 'Data analyst'),
      goal('g-confirmed', 'discontinued', 'Backend developer'),
    ];
    const invoke = makeInvoke((op) => {
      if (op === 'deleteCareerGoal') {
        return { ok: true, data: { id: 'g-confirmed', status: 'discontinued', archived_roadmap_id: 'rm1', new_focus_roadmap_id: null } };
      }
      return { ok: true, data: { items: refreshed, meta: { limit: 100, next_cursor: null } } };
    });
    render(<CareerProfileView initialGoals={GOALS} profile={PROFILE} invoke={invoke} />);

    const row = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: /discontinue goal/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/roadmap will be archived/i);
    expect(dialog).toHaveTextContent(/focus will move/i);
    expect(dialog).toHaveTextContent(/progress and learning evidence are kept/i);
    expect(within(dialog).getByText('Career goal')).toBeInTheDocument();
    expect(within(dialog).getByText('Backend developer')).toBeInTheDocument();
    expect(within(dialog).getByText('Roadmap:')).toBeInTheDocument();
    expect(within(dialog).getByText('Backend Development')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled(); // nothing happens before explicit confirm

    fireEvent.click(within(dialog).getByRole('button', { name: 'Discontinue goal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(invoke).toHaveBeenNthCalledWith(1, 'deleteCareerGoal', { id: 'g-confirmed' });
    expect(invoke).toHaveBeenNthCalledWith(2, 'listCareerGoals', { limit: 100 });
    expect(screen.getByText(/goal discontinued/i)).toBeInTheDocument();
    expect(screen.queryByText('Something with AI')).not.toBeInTheDocument(); // list replaced by refresh
    expect(screen.getByRole('heading', { level: 3, name: 'Discontinued goals (1)' })).toBeInTheDocument();
  });

  it('cancelling the dialog never calls EP-C07', () => {
    const invoke = makeInvoke(() => ({ ok: true, data: {} }));
    render(<CareerProfileView initialGoals={[goal('g1', 'confirmed', 'Backend developer')]} profile={PROFILE} invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: /discontinue goal: backend developer/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('falls back to a local discontinued mark when the refresh read fails', async () => {
    const invoke = makeInvoke((op) =>
      op === 'deleteCareerGoal'
        ? { ok: true, data: { id: 'g1', status: 'discontinued', archived_roadmap_id: null, new_focus_roadmap_id: null } }
        : { ok: false, error: mapApiError(new ApiError(503, 'x')) },
    );
    render(<CareerProfileView initialGoals={[goal('g1', 'confirmed', 'Backend developer')]} profile={PROFILE} invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: /discontinue goal: backend developer/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Discontinued goals (1)' })).toBeInTheDocument();
  });

  it('disables adding a fourth active goal with Info icon + accessible tooltip (showing actual count) and opens inline 2-step Add a career goal flow when under cap', () => {
    const three = [goal('a', 'confirmed', 'A'), goal('b', 'confirmed', 'B'), goal('c', 'clarifying', 'C'), goal('d', 'discontinued', 'D')];
    const { unmount } = render(<CareerProfileView initialGoals={three} profile={PROFILE} invoke={makeInvoke(() => ({ ok: true, data: {} }))} />);
    const disabledAddBtn = screen.getByRole('button', { name: 'Add a career goal' });
    expect(disabledAddBtn).toHaveAttribute('aria-disabled', 'true');
    expect(disabledAddBtn).toHaveAttribute('aria-describedby', 'goal-limit-tooltip');
    expect(disabledAddBtn).toHaveClass('bg-slate-100', 'text-slate-400', 'cursor-not-allowed', 'select-none');
    const capacityPill = screen.getByText('3 / 3 active');
    expect(capacityPill).toBeInTheDocument();
    expect(capacityPill).toHaveClass('border-emerald-200', 'bg-emerald-50', 'text-emerald-700');
    expect(screen.getByRole('complementary', { name: 'Skills and learning preferences' })).toBeInTheDocument();
    const tooltip = screen.getByRole('tooltip', { hidden: true });
    expect(tooltip).toHaveAttribute('id', 'goal-limit-tooltip');
    expect(tooltip).toHaveTextContent(
      'You have 3 active goals (maximum 3). Discontinue one to add another.',
    );
    fireEvent.click(disabledAddBtn);
    expect(screen.queryByRole('region', { name: 'Add a career goal' })).not.toBeInTheDocument();
    unmount();
    render(<CareerProfileView initialGoals={three.slice(0, 2)} profile={PROFILE} invoke={makeInvoke(() => ({ ok: true, data: {} }))} />);
    expect(screen.getByText('2 / 3 active')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    expect(screen.queryByRole('dialog', { name: 'Add a career goal' })).not.toBeInTheDocument();
    const inlineRegion = screen.getByRole('region', { name: 'Add a career goal' });
    expect(inlineRegion).toBeInTheDocument();
    expect(
      within(inlineRegion).getByRole('progressbar', {
        name: /add career goal progress: step 1 of 2/i,
      }),
    ).toBeInTheDocument();
    expect(within(inlineRegion).getByText('1. Career Goal')).toBeInTheDocument();
    expect(within(inlineRegion).getByText('2. Confirm Role')).toBeInTheDocument();
    fireEvent.click(within(inlineRegion).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Add a career goal' })).not.toBeInTheDocument();
  });

  it('shows load errors without hiding the other section and loads more goals', async () => {
    const invoke = makeInvoke(() => ({
      ok: true,
      data: { items: [goal('g2', 'confirmed', 'Second page goal')], meta: { limit: 100, next_cursor: null } },
    }));
    render(
      <CareerProfileView
        initialGoals={[goal('g1', 'confirmed', 'First page goal')]}
        initialNextCursor="cur1"
        profile={null}
        profileError="We could not load your profile."
        invoke={invoke}
      />,
    );
    expect(screen.getByText('We could not load your profile.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show more goals' }));
    expect(await screen.findByText('Second page goal')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('listCareerGoals', { limit: 100, cursor: 'cur1' });
    expect(screen.queryByRole('button', { name: 'Show more goals' })).not.toBeInTheDocument();
  });

  it('restores the user-selected target level when reopening Review & confirm after closing the panel', async () => {
    const createdGoal = goal('g-new', 'awaiting_confirmation', 'Backend developer', {
      suggested_level: 'junior',
      target_level: null,
    });
    const invoke = makeInvoke((op) => {
      if (op === 'updateLearningSettings') return { ok: true, data: PROFILE };
      if (op === 'createCareerGoal') return { ok: true, data: createdGoal };
      if (op === 'confirmCareerGoal') {
        return { ok: true, data: { ...createdGoal, status: 'confirmed', target_level: 'senior' } };
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[]} profile={PROFILE} userId="u-1" invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), {
      target: { value: 'Backend developer' },
    });
    fireEvent.change(screen.getByLabelText(/target career level/i), {
      target: { value: 'senior' },
    });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));

    const confirmRegion = await screen.findByRole('region', { name: 'Review and confirm career goal' });
    expect(confirmRegion).toBeInTheDocument();
    expect(
      within(confirmRegion).getByRole('progressbar', {
        name: /add career goal progress: step 2 of 2/i,
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /back to goal/i }));
    expect(screen.queryByRole('region', { name: 'Review and confirm career goal' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm' }));
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'g-new',
        body: { canonical_role_id: 'r1', target_level: 'senior' },
      }),
    );
  });

  it('invalidates the open confirmation panel when its goal is edited or discontinued without affecting other goals', async () => {
    const goalA = goal('g-a', 'awaiting_confirmation', 'Data analyst');
    const goalB = goal('g-b', 'awaiting_confirmation', 'Frontend developer', {
      proposed_role: { canonical_role_id: 'r2', name: 'Frontend Development' },
    });
    const invoke = makeInvoke((op) => {
      if (op === 'updateCareerGoal') {
        return { ok: true, data: { ...goalA, goal_text: 'Data engineer' } };
      }
      if (op === 'deleteCareerGoal') {
        return { ok: true, data: { id: 'g-a', status: 'discontinued', archived_roadmap_id: null, new_focus_roadmap_id: null } };
      }
      if (op === 'listCareerGoals') {
        return { ok: true, data: { items: [{ ...goalA, status: 'discontinued' }, goalB], meta: { limit: 100, next_cursor: null } } };
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[goalA, goalB]} profile={PROFILE} invoke={invoke} />);

    // Open confirmation panel for goalA, then edit goalA -> panel closes
    const rowA = screen.getByText('Data analyst').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: 'Review & confirm' }));
    expect(screen.getByRole('region', { name: 'Review and confirm career goal' })).toBeInTheDocument();
    fireEvent.click(within(rowA).getByRole('button', { name: 'Edit goal text' }));
    fireEvent.change(screen.getByLabelText('Edit goal'), { target: { value: 'Data engineer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(screen.getByText('Data engineer')).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Review and confirm career goal' })).not.toBeInTheDocument();

    // Open confirmation panel for goalB, then discontinue goalA -> goalB's panel stays open
    const rowB = screen.getByText('Frontend developer').closest('li')!;
    fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));
    expect(screen.getByRole('region', { name: 'Review and confirm career goal' })).toBeInTheDocument();
    const updatedRowA = screen.getByText('Data engineer').closest('li')!;
    fireEvent.click(within(updatedRowA).getByRole('button', { name: /discontinue goal/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('region', { name: 'Review and confirm career goal' })).toBeInTheDocument();
  });

  it('keeps late clarification results from Goal A out of Goal B panel when switching goals mid-flight', async () => {
    let resolveA!: (value: unknown) => void;
    const goalA = goal('g-a', 'clarifying', 'Something with AI');
    const goalB = goal('g-b', 'awaiting_confirmation', 'Frontend developer', {
      proposed_role: { canonical_role_id: 'r2', name: 'Frontend Development' },
      suggested_level: 'mid',
    });
    const invoke = makeInvoke((op) => {
      if (op === 'submitGoalClarification') {
        return new Promise((resolve) => {
          resolveA = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[goalA, goalB]} profile={PROFILE} invoke={invoke} />);
    const rowA = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: 'Resume clarification' }));
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'LLM engineering' } });
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }));

    // Switch to Goal B while Goal A's clarification is still in flight
    const rowB = screen.getByText('Frontend developer').closest('li')!;
    fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));
    const panel = screen.getByRole('region', { name: 'Review and confirm career goal' });
    expect(within(panel).getByText('Frontend Development')).toBeInTheDocument();

    // Goal A resolves late -> Goal A row updates, Goal B panel stays intact
    await act(async () => {
      resolveA({
        ok: true,
        data: {
          ...goalA,
          status: 'awaiting_confirmation',
          proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
        },
      });
    });
    await waitFor(() => expect(screen.getByText(/Suggested roadmap: AI Engineering/)).toBeInTheDocument());
    expect(within(screen.getByRole('region', { name: 'Review and confirm career goal' })).getByText('Frontend Development')).toBeInTheDocument();
  });

  it('merges Skills and Preferences slices independently during concurrent inline saves', async () => {
    let resolveSkills!: (value: unknown) => void;
    let resolvePrefs!: (value: unknown) => void;
    const invoke = makeInvoke((op) => {
      if (op === 'updateSkills') {
        return new Promise((resolve) => {
          resolveSkills = resolve;
        });
      }
      if (op === 'updatePreferences') {
        return new Promise((resolve) => {
          resolvePrefs = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[]} profile={PROFILE} invoke={invoke} />);

    // Open both Skills and Preferences inline editors simultaneously
    fireEvent.click(screen.getByRole('button', { name: 'Edit skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit preferences' }));

    const skillInput = screen.getByLabelText('Add a skill');
    fireEvent.change(skillInput, { target: { value: 'SQL' } });
    fireEvent.keyDown(skillInput, { key: 'Enter' });
    fireEvent.click(screen.getByRole('radio', { name: /^Visual/ }));

    // Trigger both saves concurrently
    fireEvent.click(screen.getByRole('button', { name: 'Save Skills' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));

    // Preferences resolves first with old skills, then Skills resolves later with old preferences
    await act(async () => {
      resolvePrefs({
        ok: true,
        data: {
          ...PROFILE,
          learning_preference: 'visual',
          updated_at: '2026-11-02T00:00:00.000Z',
        },
      });
      resolveSkills({
        ok: true,
        data: {
          ...PROFILE,
          existing_skills: [
            ...PROFILE.existing_skills,
            { skill_id: 's3', name: 'SQL', alias_resolved: false, learning_state: 'learning', source: 'self_reported' },
          ],
          learning_preference: 'hands_on', // stale preference in skills response must NOT wipe 'visual'
          updated_at: '2026-11-01T23:59:59.000Z',
        },
      });
    });

    await waitFor(() => expect(screen.getByText('SQL')).toBeInTheDocument());
    expect(screen.getByText('Visual')).toBeInTheDocument();
  });

  it('ignores late clarification responses for a goal that was edited after clarification began', async () => {
    let resolveClarify!: (value: unknown) => void;
    const goalA = goal('g-a', 'clarifying', 'Something with AI');
    const invoke = makeInvoke((op) => {
      if (op === 'submitGoalClarification') {
        return new Promise((resolve) => {
          resolveClarify = resolve;
        });
      }
      if (op === 'updateCareerGoal') {
        return {
          ok: true,
          data: {
            ...goalA,
            goal_text: 'Edited Cloud Architect',
            status: 'awaiting_confirmation',
            proposed_role: { canonical_role_id: 'r-cloud', name: 'Cloud Engineering' },
          },
        };
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[goalA]} profile={PROFILE} invoke={invoke} />);
    const rowA = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: 'Resume clarification' }));
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'Old answer' } });
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }));

    // Edit goalA while clarification is in flight -> bumps goal revision & closes panel
    fireEvent.click(within(rowA).getByRole('button', { name: 'Edit goal text' }));
    fireEvent.change(screen.getByLabelText('Edit goal'), { target: { value: 'Edited Cloud Architect' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() => expect(screen.getByText('Edited Cloud Architect')).toBeInTheDocument());

    // Late clarification response arrives -> MUST be ignored so edited goal is not overwritten
    await act(async () => {
      resolveClarify({
        ok: true,
        data: {
          ...goalA,
          goal_text: 'Something with AI',
          status: 'awaiting_confirmation',
          proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
        },
      });
    });
    expect(screen.getByText('Edited Cloud Architect')).toBeInTheDocument();
    expect(screen.queryByText(/Suggested roadmap: AI Engineering/)).not.toBeInTheDocument();
  });

  it('does not hijack another goal review panel when inline Add Goal resolves late, and isolates inline drafts from onboarding drafts', async () => {
    window.sessionStorage.setItem(
      'mentor_onboarding_goal_draft:u-scope',
      JSON.stringify({ goal: 'Onboarding Draft Goal', dailyHours: '4', targetLevel: 'mid', goalId: 'g-onb' }),
    );
    let resolveCreate!: (value: unknown) => void;
    const existingGoal = goal('g-b', 'awaiting_confirmation', 'Frontend developer', {
      proposed_role: { canonical_role_id: 'r2', name: 'Frontend Development' },
    });
    const invoke = makeInvoke((op) => {
      if (op === 'updateLearningSettings') return { ok: true, data: { ...PROFILE, preferred_daily_hours: 3 } };
      if (op === 'createCareerGoal') {
        return new Promise((resolve) => {
          resolveCreate = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[existingGoal]} profile={PROFILE} userId="u-scope" invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));

    // Onboarding draft must NOT be cleared or loaded into inline form
    expect(screen.getByRole('combobox', { name: /career goal/i })).toHaveValue('');
    expect(window.sessionStorage.getItem('mentor_onboarding_goal_draft:u-scope')).toContain('Onboarding Draft Goal');

    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), { target: { value: 'AI engineer' } });
    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText(/target career level/i), { target: { value: 'senior' } });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));

    await waitFor(() => expect(typeof resolveCreate).toBe('function'));

    // While inline create is pending, user switches to Goal B's review panel
    const rowB = screen.getByText('Frontend developer').closest('li')!;
    fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));
    expect(within(screen.getByRole('region', { name: 'Review and confirm career goal' })).getByText('Frontend Development')).toBeInTheDocument();

    // Inline create resolves -> adds AI engineer to list, does NOT hijack Goal B's open panel
    await act(async () => {
      resolveCreate({
        ok: true,
        data: goal('g-new-ai', 'awaiting_confirmation', 'AI engineer', {
          proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
        }),
      });
    });

    expect(screen.getByText('AI engineer')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Review and confirm career goal' })).getByText('Frontend Development')).toBeInTheDocument();
    expect(window.sessionStorage.getItem('mentor_onboarding_goal_draft:u-scope')).toContain('Onboarding Draft Goal');
  });

  it('updates a reopened Goal A panel on late clarification, closes reopened Goal A panel on late confirm, and reconciles discontinue refresh against newer mutations', async () => {
    let resolveClarify!: (value: unknown) => void;
    let resolveConfirm!: (value: unknown) => void;
    let resolveRefresh!: (value: unknown) => void;
    const goalA = goal('g-a', 'clarifying', 'Something with AI');
    const goalB = goal('g-b', 'awaiting_confirmation', 'Frontend developer', {
      proposed_role: { canonical_role_id: 'r2', name: 'Frontend Development' },
      suggested_level: 'mid',
    });

    const invoke = makeInvoke((op) => {
      if (op === 'submitGoalClarification') {
        return new Promise((resolve) => {
          resolveClarify = resolve;
        });
      }
      if (op === 'confirmCareerGoal') {
        return new Promise((resolve) => {
          resolveConfirm = resolve;
        });
      }
      if (op === 'deleteCareerGoal') {
        return { ok: true, data: { id: 'g-a', status: 'discontinued', archived_roadmap_id: null, new_focus_roadmap_id: null } };
      }
      if (op === 'listCareerGoals') {
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[goalA, goalB]} profile={PROFILE} userId="u-race" invoke={invoke} />);

    // Submit clarification on Goal A, close & reopen Goal A panel while in flight
    const rowA = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: 'Resume clarification' }));
    fireEvent.change(screen.getByLabelText(/your answer/i), { target: { value: 'Deep learning' } });
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }));
    fireEvent.click(screen.getByRole('button', { name: /back to goal/i }));
    fireEvent.click(within(rowA).getByRole('button', { name: 'Resume clarification' }));

    // Late clarification arrives -> reopened Goal A panel transitions to Confirm your role
    await act(async () => {
      resolveClarify({
        ok: true,
        data: {
          ...goalA,
          status: 'awaiting_confirmation',
          proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
          suggested_level: 'junior',
        },
      });
    });
    expect(within(screen.getByRole('region', { name: 'Review and confirm career goal' })).getByText('AI Engineering')).toBeInTheDocument();

    // Start confirming Goal A, close & reopen Goal A panel while confirm is in flight
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
    fireEvent.click(screen.getByRole('button', { name: /back to goal/i }));
    fireEvent.click(within(screen.getByText('Something with AI').closest('li')!).getByRole('button', { name: 'Review & confirm' }));
    expect(screen.getByRole('region', { name: 'Review and confirm career goal' })).toBeInTheDocument();

    // Confirm resolves -> closes obsolete reopened Goal A panel
    await act(async () => {
      resolveConfirm({
        ok: true,
        data: {
          ...goalA,
          status: 'confirmed',
          proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
          target_level: 'junior',
        },
      });
    });
    expect(screen.queryByRole('region', { name: 'Review and confirm career goal' })).not.toBeInTheDocument();

    // Open Goal B panel, discontinue Goal A -> while discontinue list refresh is in flight, confirm Goal B
    const rowB = screen.getByText('Frontend developer').closest('li')!;
    fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));
    const confirmedRowA = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(confirmedRowA).getByRole('button', { name: /discontinue goal/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));
    await waitFor(() => expect(typeof resolveRefresh).toBe('function'));

    // Confirm Goal B while refresh is still pending (Goal A not yet marked discontinued in local list -> 2 confirmed)
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
    await act(async () => {
      resolveConfirm({
        ok: true,
        data: { ...goalB, status: 'confirmed', target_level: 'mid' },
      });
    });
    expect(screen.getByText('Confirmed goals (2)')).toBeInTheDocument();

    // Stale refresh returns Goal B still awaiting_confirmation -> MUST preserve locally confirmed Goal B
    await act(async () => {
      resolveRefresh({
        ok: true,
        data: {
          items: [{ ...goalA, status: 'discontinued' }, goalB],
          meta: { limit: 100, next_cursor: null },
        },
      });
    });
    expect(screen.getByText('Confirmed goals (1)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Discontinued goals (1)' })).toBeInTheDocument();
    expect(screen.queryByText('Awaiting confirmation (1)')).not.toBeInTheDocument();
  });

  it('reflects saved daily study hours in profile immediately even when goal creation fails, and persists pending targetLevel per goalId across remount', async () => {
    const goalA = goal('g-a', 'awaiting_confirmation', 'Backend developer', { suggested_level: 'junior' });
    const goalB = goal('g-b', 'awaiting_confirmation', 'Data analyst', { suggested_level: 'junior' });
    let createCount = 0;
    const invoke = makeInvoke((op) => {
      if (op === 'updateLearningSettings') {
        return { ok: true, data: { ...PROFILE, preferred_daily_hours: 4.5, updated_at: '2026-11-05T00:00:00.000Z' } };
      }
      if (op === 'createCareerGoal') {
        createCount += 1;
        if (createCount === 1) {
          return { ok: false, error: mapApiError(new ApiError(422, 'Out of scope', 'OUT_OF_SCOPE_GOAL')) };
        }
        return { ok: true, data: createCount === 2 ? goalA : goalB };
      }
      if (op === 'confirmCareerGoal') {
        return { ok: true, data: { ...goalA, status: 'confirmed', target_level: 'senior' } };
      }
      return { ok: true, data: {} };
    });

    const first = render(<CareerProfileView initialGoals={[]} profile={PROFILE} userId="u-persist" invoke={invoke} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), { target: { value: 'Pastry chef' } });
    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), { target: { value: '4.5' } });
    fireEvent.change(screen.getByLabelText(/target career level/i), { target: { value: 'senior' } });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));

    // Goal creation fails, but 4.5 h saved via EP-P04 is immediately reflected in profile summary
    expect(await screen.findByRole('alert')).toHaveTextContent(/technology careers only/i);
    expect(screen.getByText('4.5 h')).toBeInTheDocument();

    // Retry with valid Goal A (Senior), then add Goal B (Mid), then unmount & remount
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), { target: { value: 'Backend developer' } });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));
    expect(await screen.findByRole('region', { name: 'Review and confirm career goal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), { target: { value: 'Data analyst' } });
    fireEvent.change(screen.getByLabelText(/target career level/i), { target: { value: 'mid' } });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));
    await waitFor(() => expect(screen.getByText('Data analyst')).toBeInTheDocument());
    first.unmount();

    // Remount CareerProfileView -> Goal A still preserves 'senior' instead of falling back to 'junior'
    render(<CareerProfileView initialGoals={[goalA, goalB]} profile={PROFILE} userId="u-persist" invoke={invoke} />);
    const rowA = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: 'Review & confirm' }));
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'g-a',
        body: { canonical_role_id: 'r1', target_level: 'senior' },
      }),
    );
  });

  it('syncs open review panel when discontinue list refresh returns an updated snapshot (clarifying -> awaiting_confirmation)', async () => {
    const goalA = goal('g-a', 'confirmed', 'Backend developer');
    const goalB = goal('g-b', 'clarifying', 'Something with AI');
    const refreshedGoalB = goal('g-b', 'awaiting_confirmation', 'Something with AI', {
      proposed_role: { canonical_role_id: 'r-ai', name: 'AI Engineering' },
    });
    const invoke = makeInvoke((op) => {
      if (op === 'deleteCareerGoal') {
        return { ok: true, data: { id: 'g-a', status: 'discontinued', archived_roadmap_id: null, new_focus_roadmap_id: null } };
      }
      if (op === 'listCareerGoals') {
        return {
          ok: true,
          data: { items: [{ ...goalA, status: 'discontinued' }, refreshedGoalB], meta: { limit: 100, next_cursor: null } },
        };
      }
      return { ok: true, data: {} };
    });

    render(<CareerProfileView initialGoals={[goalA, goalB]} profile={PROFILE} invoke={invoke} />);
    const rowB = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(rowB).getByRole('button', { name: 'Resume clarification' }));
    expect(screen.getByRole('heading', { name: 'One quick question' })).toBeInTheDocument();

    const rowA = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));

    // Open panel for Goal B updates cleanly to the refreshed awaiting_confirmation snapshot
    expect(await screen.findByRole('heading', { name: 'Confirm your role' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Review and confirm career goal' })).getByText('AI Engineering')).toBeInTheDocument();
  });

  it('renders Generate Roadmap Draft handoff on confirmed goals without a roadmap and dispatches generateRoadmap + getJobStatus via invoke without 403 INVALID_OPERATION', async () => {
    vi.useFakeTimers();
    try {
      const confirmedGoal = goal('g-confirmed-1', 'confirmed', 'Backend developer', {
        target_level: 'mid',
        roadmap_id: null,
      });
      const invoke = makeInvoke((op) => {
        if (op === 'generateRoadmap') {
          return {
            ok: true,
            data: {
              job_id: 'job-cp-r01',
              kind: 'roadmap_generate',
              status: 'queued',
              poll_url: '/api/v1/jobs/job-cp-r01',
              retry_after_seconds: 1,
            },
          };
        }
        if (op === 'getJobStatus') {
          return {
            ok: true,
            data: {
              job_id: 'job-cp-r01',
              kind: 'roadmap_generate',
              status: 'succeeded',
              result_ref: { type: 'roadmap', id: 'roadmap-cp-99' },
              error: null,
              retryable: false,
              created_at: '2026-11-21T00:00:00.000Z',
              finished_at: '2026-11-21T00:00:01.000Z',
            },
          };
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[confirmedGoal]}
          profile={PROFILE}
          invoke={invoke}
        />,
      );

      const generateBtn = screen.getByRole('button', {
        name: 'Generate Roadmap Draft',
      });
      // Sparkles icon on Generate Roadmap Draft, idle card renders NO status slot below footer row
      expect(generateBtn.querySelector('[data-icon="sparkles"]')).toBeInTheDocument();
      expect(screen.queryByTestId('roadmap-handoff-status')).not.toBeInTheDocument();

      await act(async () => {
        fireEvent.click(generateBtn);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(invoke).toHaveBeenCalledWith(
        'generateRoadmap',
        expect.objectContaining({
          body: {
            career_goal_id: 'g-confirmed-1',
            target_level: 'mid',
            level_confirmed: true,
          },
          idempotencyKey: expect.stringMatching(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
          ),
        }),
      );
      expect(screen.getByTestId('roadmap-handoff-status')).toBeInTheDocument();
      expect(
        screen.getByText('Generating your roadmap draft'),
      ).toBeInTheDocument();
      // Prevent concurrent discontinue while roadmap generation/polling is active
      expect(
        screen.getByRole('button', { name: /discontinue goal: backend developer/i }),
      ).toBeDisabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(invoke).toHaveBeenCalledWith('getJobStatus', {
        jobId: 'job-cp-r01',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('unifies confirmed goal footer hierarchy with bordered Discontinue, solid far-right primary CTA, and distinct semantic icons', () => {
    const withRoadmap = goal('g-has-rm', 'confirmed', 'Backend engineer', {
      target_level: 'mid',
      roadmap_id: 'rm-123',
    });
    const withoutRoadmap = goal('g-no-rm', 'confirmed', 'Data engineer', {
      target_level: 'junior',
      roadmap_id: null,
    });

    render(
      <CareerProfileView
        initialGoals={[withRoadmap, withoutRoadmap]}
        profile={PROFILE}
        invoke={makeInvoke(() => ({ ok: true, data: {} }))}
      />,
    );

    const cardWithRm = screen.getByText('Backend engineer').closest('li')!;
    const cardWithoutRm = screen.getByText('Data engineer').closest('li')!;

    // Both cards have clear bordered secondary muted-destructive Discontinue button before primary CTA
    for (const card of [cardWithRm, cardWithoutRm]) {
      const discontinueBtn = within(card).getByRole('button', { name: /discontinue goal/i });
      expect(discontinueBtn).toHaveClass(
        'h-9',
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
      expect(discontinueBtn.querySelector('[data-icon="ban"]')).toHaveClass('block', 'shrink-0');
      expect(within(card).queryByTestId('roadmap-handoff-status')).not.toBeInTheDocument();
    }

    // With roadmap: primary teal View Roadmap link with trailing ArrowRight (matching h-9 rounded-xl leading-none)
    const viewLink = within(cardWithRm).getByRole('link', { name: 'View Roadmap' });
    expect(viewLink).toHaveAttribute('href', '/roadmaps/rm-123');
    expect(viewLink).toHaveClass(
      'h-9',
      'rounded-xl',
      'leading-none',
      'bg-action-primary-background',
      'text-action-primary-foreground',
    );
    expect(viewLink.querySelector('[data-icon="arrow-right"]')).toHaveClass('block', 'shrink-0');
    expect(viewLink.lastElementChild).toHaveAttribute('data-icon', 'arrow-right');

    // Without roadmap: primary teal Generate Roadmap Draft button with Sparkles icon in same right action cluster
    const generateBtn = within(cardWithoutRm).getByRole('button', {
      name: 'Generate Roadmap Draft',
    });
    expect(generateBtn).toHaveClass(
      'h-9',
      'rounded-xl',
      'leading-none',
      'bg-action-primary-background',
      'text-action-primary-foreground',
    );
    expect(generateBtn.querySelector('[data-icon="sparkles"]')).toHaveClass('block', 'shrink-0');
    const discontinueWithoutRm = within(cardWithoutRm).getByRole('button', {
      name: /discontinue goal/i,
    });
    expect(discontinueWithoutRm.parentElement).toBe(generateBtn.parentElement);
    expect(
      Boolean(
        discontinueWithoutRm.compareDocumentPosition(generateBtn) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it('reconciles updated RSC props on rerender without clobbering unsaved inline edit inputs', () => {
    const clarifyingGoal = goal('g-clarifying', 'clarifying', 'Something with AI');
    const confirmedGoal = goal('g-confirmed', 'confirmed', 'Backend developer');
    const invoke = makeInvoke(() => ({ ok: true, data: {} }));

    const { rerender } = render(
      <CareerProfileView
        initialGoals={[clarifyingGoal, confirmedGoal]}
        initialNextCursor={null}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    const clarifyingCard = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(clarifyingCard).getByRole('button', { name: 'Edit goal text' }));
    const editInput = within(clarifyingCard).getByRole('textbox');
    fireEvent.change(editInput, { target: { value: 'Unsaved draft ML goal' } });
    expect(editInput).toHaveValue('Unsaved draft ML goal');

    const addedGoal = goal('g-new', 'confirmed', 'Platform engineer', {
      proposed_role: { canonical_role_id: 'r2', name: 'DevOps Engineering' },
    });
    const updatedProfile: ProfileResponse = {
      ...PROFILE,
      learning_preference: 'reading',
      existing_skills: [
        ...PROFILE.existing_skills,
        {
          skill_id: 's3',
          name: 'PostgreSQL',
          alias_resolved: false,
          learning_state: 'learning',
          source: 'self_reported',
        },
      ],
      updated_at: '2026-11-02T00:00:00.000Z',
    };

    rerender(
      <CareerProfileView
        initialGoals={[clarifyingGoal, confirmedGoal, addedGoal]}
        initialNextCursor="cursor-page-2"
        profile={updatedProfile}
        invoke={invoke}
      />,
    );

    expect(screen.getByText('Platform engineer')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByText('Reading')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show more goals' }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue('Unsaved draft ML goal')).toBeInTheDocument();
  });

  it('preserves client-paginated goals across unchanged RSC refresh snapshots and re-localizes API errors on locale switch', async () => {
    const page1Goal = goal('g-1', 'confirmed', 'Backend developer');
    const page2Goal = goal('g-2', 'confirmed', 'Data engineer');
    let failNextLoadMore = true;
    const invoke = makeInvoke(() => {
      if (failNextLoadMore) {
        failNextLoadMore = false;
        return toActionFailure(
          new ApiError(504, 'Upstream AI timeout', 'AI_TIMEOUT'),
          'bn',
          bn,
        );
      }
      return {
        ok: true,
        data: {
          items: [page2Goal],
          meta: { limit: 100, next_cursor: null },
        },
      };
    });

    try {
      const { rerender } = render(
        <I18nProvider initialLocale="bn">
          <LanguageSwitcher />
          <CareerProfileView
            initialGoals={[page1Goal]}
            initialNextCursor="cursor-2"
            profile={PROFILE}
            invoke={invoke}
          />
        </I18nProvider>,
      );

      fireEvent.click(
        screen.getByRole('button', { name: bn.careerGoals.showMoreGoals }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        bn.errors.safeCodes.AI_TIMEOUT,
      );
      expect(invoke).toHaveBeenCalledTimes(1);

      // Switching locale re-localizes the visible error immediately without re-invoking the server action
      fireEvent.click(screen.getByRole('button', { name: 'EN' }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        en.errors.safeCodes.AI_TIMEOUT,
      );
      expect(invoke).toHaveBeenCalledTimes(1);

      // Load page 2 cleanly
      fireEvent.click(screen.getByRole('button', { name: 'Show more goals' }));
      expect(await screen.findByText('Data engineer')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Show more goals' }),
      ).not.toBeInTheDocument();

      // Re-render with fresh array/object references holding identical page-1 RSC snapshot
      rerender(
        <I18nProvider initialLocale="en">
          <LanguageSwitcher />
          <CareerProfileView
            initialGoals={[{ ...page1Goal }]}
            initialNextCursor="cursor-2"
            profile={{ ...PROFILE }}
            invoke={invoke}
          />
        </I18nProvider>,
      );
      expect(screen.getByText('Data engineer')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Show more goals' }),
      ).not.toBeInTheDocument();
    } finally {
      document.cookie = 'acm_locale=; Path=/; Max-Age=0';
      document.documentElement.lang = 'en';
    }
  });

  it('rejects a delayed saveEdit after RSC updates or removes that goal, while allowing a pending edit on an unchanged goal to succeed', async () => {
    let resolveEdit!: (value: unknown) => void;
    const invoke = makeInvoke(() => new Promise((resolve) => {
      resolveEdit = resolve;
    }));

    const g1 = goal('g-1', 'clarifying', 'Initial AI goal');
    const g2 = goal('g-2', 'awaiting_confirmation', 'Initial data goal');

    const { rerender } = render(
      <CareerProfileView
        initialGoals={[g1, g2]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    // 1. Start editing g1 and submit (in flight)
    const g1Card = screen.getByText('Initial AI goal').closest('li')!;
    fireEvent.click(within(g1Card).getByRole('button', { name: 'Edit goal text' }));
    fireEvent.change(within(g1Card).getByRole('textbox'), {
      target: { value: 'Delayed edited AI goal' },
    });
    fireEvent.click(within(g1Card).getByRole('button', { name: 'Save goal' }));
    expect(invoke).toHaveBeenCalledTimes(1);

    // RSC snapshot changes g1 before delayed saveEdit settles
    const g1ServerUpdated = goal('g-1', 'clarifying', 'Server refreshed AI goal');
    rerender(
      <CareerProfileView
        initialGoals={[g1ServerUpdated, g2]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    await act(async () => {
      resolveEdit({
        ok: true,
        data: { ...g1, goal_text: 'Delayed edited AI goal' },
      });
    });

    // Stale saveEdit response must be ignored; exit edit mode manually to inspect card text
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Server refreshed AI goal')).toBeInTheDocument();
    expect(screen.queryByText('Delayed edited AI goal')).not.toBeInTheDocument();
    expect(screen.queryByText('Goal updated.')).not.toBeInTheDocument();

    // 2. Start editing g2, then RSC removes g2 while edit is in flight
    const g2Card = screen.getByText('Initial data goal').closest('li')!;
    fireEvent.click(within(g2Card).getByRole('button', { name: 'Edit goal text' }));
    fireEvent.change(within(g2Card).getByRole('textbox'), {
      target: { value: 'Delayed edited data goal' },
    });
    fireEvent.click(within(g2Card).getByRole('button', { name: 'Save goal' }));
    expect(invoke).toHaveBeenCalledTimes(2);

    rerender(
      <CareerProfileView
        initialGoals={[g1ServerUpdated]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    await act(async () => {
      resolveEdit({
        ok: true,
        data: { ...g2, goal_text: 'Delayed edited data goal' },
      });
    });

    expect(screen.queryByText('Delayed edited data goal')).not.toBeInTheDocument();
    expect(screen.queryByText('Initial data goal')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Goal updated.')).not.toBeInTheDocument();

    // 3. Start editing g1, while RSC only modifies a DIFFERENT goal (g3 added) -> g1 edit MUST still succeed
    const g1CardAgain = screen.getByText('Server refreshed AI goal').closest('li')!;
    fireEvent.click(within(g1CardAgain).getByRole('button', { name: 'Edit goal text' }));
    fireEvent.change(within(g1CardAgain).getByRole('textbox'), {
      target: { value: 'Valid completed AI goal' },
    });
    fireEvent.click(within(g1CardAgain).getByRole('button', { name: 'Save goal' }));
    expect(invoke).toHaveBeenCalledTimes(3);

    const g3Added = goal('g-3', 'confirmed', 'Platform engineer');
    rerender(
      <CareerProfileView
        initialGoals={[{ ...g1ServerUpdated }, g3Added]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    await act(async () => {
      resolveEdit({
        ok: true,
        data: { ...g1ServerUpdated, goal_text: 'Valid completed AI goal' },
      });
    });

    expect(screen.getByText('Valid completed AI goal')).toBeInTheDocument();
    expect(screen.getByText('Platform engineer')).toBeInTheDocument();
    expect(screen.getByText('Goal updated.')).toBeInTheDocument();
  });

  it('discards a delayed loadMore response after an RSC refresh replaces page 1 and cursor', async () => {
    let resolveLoadMore!: (value: unknown) => void;
    const invoke = makeInvoke(() => new Promise((resolve) => {
      resolveLoadMore = resolve;
    }));

    const gOld1 = goal('g-old-1', 'confirmed', 'Old page 1 goal');
    const gFresh1 = goal('g-fresh-1', 'confirmed', 'Fresh page 1 goal');
    const gStalePage2 = goal('g-stale-2', 'confirmed', 'Stale page 2 goal');

    const { rerender } = render(
      <CareerProfileView
        initialGoals={[gOld1]}
        initialNextCursor="cursor-old"
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show more goals' }));
    expect(invoke).toHaveBeenCalledWith('listCareerGoals', {
      limit: 100,
      cursor: 'cursor-old',
    });

    // RSC refresh replaces page 1 and cursor while loadMore is still in flight
    rerender(
      <CareerProfileView
        initialGoals={[gFresh1]}
        initialNextCursor="cursor-fresh"
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    await act(async () => {
      resolveLoadMore({
        ok: true,
        data: {
          items: [gStalePage2],
          meta: { limit: 100, next_cursor: 'cursor-stale-next' },
        },
      });
    });

    expect(screen.getByText('Fresh page 1 goal')).toBeInTheDocument();
    expect(screen.queryByText('Stale page 2 goal')).not.toBeInTheDocument();

    // Loading state is cleanly reset and the refreshed cursor is preserved for subsequent pagination
    const showMoreBtn = screen.getByRole('button', { name: 'Show more goals' });
    expect(showMoreBtn).not.toBeDisabled();
    fireEvent.click(showMoreBtn);
    expect(invoke).toHaveBeenLastCalledWith('listCareerGoals', {
      limit: 100,
      cursor: 'cursor-fresh',
    });
  });

  it('reconciles the open clarifyingGoal panel on RSC refresh: preserves unchanged inputs, resets on editable change, and closes on confirm/discontinue/remove', () => {
    const invoke = makeInvoke(() => ({ ok: true, data: {} }));
    const gClarify = goal('g-clarify', 'clarifying', 'Something with AI', {
      clarification_round: 1,
      clarification_question: 'Which area of AI interests you?',
    });
    const gClarify2 = goal('g-clarify-2', 'clarifying', 'Something with cloud', {
      clarification_round: 1,
      clarification_question: 'AWS or Kubernetes?',
    });
    const gOther = goal('g-other', 'confirmed', 'Backend developer');

    const { rerender } = render(
      <CareerProfileView
        initialGoals={[gClarify, gClarify2, gOther]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );

    // Open clarification panel on gClarify and type unsaved input
    const gCard = screen.getByText('Something with AI').closest('li')!;
    fireEvent.click(within(gCard).getByRole('button', { name: 'Resume clarification' }));
    const panel = screen.getByRole('region', { name: /review and confirm/i });
    expect(within(panel).getByText('Which area of AI interests you?')).toBeInTheDocument();
    const answerBox = within(panel).getByRole('textbox');
    fireEvent.change(answerBox, { target: { value: 'Unsaved clarification answer' } });
    expect(answerBox).toHaveValue('Unsaved clarification answer');

    // 1. Unrelated goal changes in RSC while gClarify is unchanged -> preserve unsaved inputs
    rerender(
      <CareerProfileView
        initialGoals={[
          { ...gClarify },
          gClarify2,
          goal('g-other', 'confirmed', 'Senior backend developer'),
        ]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(
      within(screen.getByRole('region', { name: /review and confirm/i })).getByRole('textbox'),
    ).toHaveValue('Unsaved clarification answer');

    // 2. Editable snapshot of gClarify changes in RSC -> refresh panel and reset form cleanly
    const gClarifyRound2 = goal('g-clarify', 'clarifying', 'Something with AI', {
      clarification_round: 2,
      clarification_question: 'Do you prefer ML engineering or LLM apps?',
    });
    rerender(
      <CareerProfileView
        initialGoals={[
          gClarifyRound2,
          gClarify2,
          goal('g-other', 'confirmed', 'Senior backend developer'),
        ]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    const refreshedPanel = screen.getByRole('region', { name: /review and confirm/i });
    expect(
      within(refreshedPanel).getByText('Do you prefer ML engineering or LLM apps?'),
    ).toBeInTheDocument();
    expect(within(refreshedPanel).getByRole('textbox')).toHaveValue('');

    // 3a. Goal becomes confirmed in RSC -> panel closes
    rerender(
      <CareerProfileView
        initialGoals={[
          goal('g-clarify', 'confirmed', 'Something with AI'),
          gClarify2,
          goal('g-other', 'confirmed', 'Senior backend developer'),
        ]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(
      screen.queryByRole('region', { name: /review and confirm/i }),
    ).not.toBeInTheDocument();

    // 3b. Reopen on gClarify2, then discontinue it in RSC -> panel closes
    const g2Card = screen.getByText('Something with cloud').closest('li')!;
    fireEvent.click(within(g2Card).getByRole('button', { name: 'Resume clarification' }));
    expect(
      screen.getByRole('region', { name: /review and confirm/i }),
    ).toBeInTheDocument();
    rerender(
      <CareerProfileView
        initialGoals={[
          goal('g-clarify', 'confirmed', 'Something with AI'),
          goal('g-clarify-2', 'discontinued', 'Something with cloud'),
          goal('g-other', 'confirmed', 'Senior backend developer'),
        ]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(
      screen.queryByRole('region', { name: /review and confirm/i }),
    ).not.toBeInTheDocument();

    // 3c. Reopen on a clarifying goal, then remove it from RSC -> panel closes
    const gClarify3 = goal('g-clarify-3', 'clarifying', 'Something with security', {
      clarification_round: 1,
      clarification_question: 'AppSec or CloudSec?',
    });
    rerender(
      <CareerProfileView
        initialGoals={[gClarify3]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    const g3Card = screen.getByText('Something with security').closest('li')!;
    fireEvent.click(within(g3Card).getByRole('button', { name: 'Resume clarification' }));
    expect(
      screen.getByRole('region', { name: /review and confirm/i }),
    ).toBeInTheDocument();
    rerender(
      <CareerProfileView
        initialGoals={[]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(
      screen.queryByRole('region', { name: /review and confirm/i }),
    ).not.toBeInTheDocument();
  });

  it('re-localizes empty-message 409 action failures on locale toggle while preserving custom backend messages', async () => {
    let returnCustomMessage = false;
    const invoke = makeInvoke(() => {
      if (returnCustomMessage) {
        return toActionFailure(
          new ApiError(409, 'Custom backend conflict detail'),
          'en',
          en,
        );
      }
      return toActionFailure(new ApiError(409, ''), 'en', en);
    });

    try {
      render(
        <I18nProvider initialLocale="en">
          <LanguageSwitcher />
          <CareerProfileView
            initialGoals={[goal('g-1', 'confirmed', 'Backend developer')]}
            initialNextCursor="cursor-2"
            profile={PROFILE}
            invoke={invoke}
          />
        </I18nProvider>,
      );

      // 1. Empty-message 409 catalog fallback re-localizes en -> bn -> en
      fireEvent.click(screen.getByRole('button', { name: 'Show more goals' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        en.errors.conflict,
      );

      fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
      expect(screen.getByRole('alert')).toHaveTextContent(bn.errors.conflict);

      fireEvent.click(screen.getByRole('button', { name: 'EN' }));
      expect(screen.getByRole('alert')).toHaveTextContent(en.errors.conflict);

      // 2. Genuine custom backend message stays intact across locale toggle
      returnCustomMessage = true;
      fireEvent.click(screen.getByRole('button', { name: 'Show more goals' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Custom backend conflict detail',
      );

      fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Custom backend conflict detail',
      );
    } finally {
      document.cookie = 'acm_locale=; Path=/; Max-Age=0';
      document.documentElement.lang = 'en';
    }
  });

  it('retains an RSC-added goal when an older in-flight listCareerGoals refresh omits it', async () => {
    const g1 = goal('g-1', 'confirmed', 'Backend developer');
    const g2 = goal('g-2', 'confirmed', 'Data engineer');
    const gAdded = goal('g-added', 'confirmed', 'Cloud architect');

    let resolveRefresh!: (v: {
      ok: true;
      data: { items: CareerGoalResponse[]; meta: { limit: number; next_cursor: string | null } };
    }) => void;

    const invoke = makeInvoke((op) => {
      if (op === 'deleteCareerGoal') {
        return {
          ok: true,
          data: {
            id: 'g-1',
            status: 'discontinued',
            archived_roadmap_id: null,
            new_focus_roadmap_id: null,
          },
        };
      }
      if (op === 'listCareerGoals') {
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    const { rerender } = render(
      <CareerProfileView initialGoals={[g1, g2]} profile={PROFILE} invoke={invoke} />,
    );

    const g1Card = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(g1Card).getByRole('button', { name: /discontinue goal/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));
    await waitFor(() => expect(typeof resolveRefresh).toBe('function'));

    // RSC refresh arrives with newly added gAdded while listCareerGoals is still in flight
    rerender(
      <CareerProfileView
        initialGoals={[gAdded, { ...g1, status: 'discontinued' }, g2]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(screen.getByText('Cloud architect')).toBeInTheDocument();

    // Older listCareerGoals response omits gAdded -> MUST retain gAdded
    await act(async () => {
      resolveRefresh({
        ok: true,
        data: {
          items: [{ ...g1, status: 'discontinued' }, g2],
          meta: { limit: 100, next_cursor: null },
        },
      });
    });

    expect(screen.getByText('Cloud architect')).toBeInTheDocument();
    expect(screen.getByText('Data engineer')).toBeInTheDocument();
  });

  it('does not resurrect an RSC-removed goal when an older in-flight listCareerGoals refresh still includes it', async () => {
    const g1 = goal('g-1', 'confirmed', 'Backend developer');
    const gRemoved = goal('g-removed', 'confirmed', 'Legacy systems engineer');
    const g2 = goal('g-2', 'confirmed', 'Data engineer');

    let resolveRefresh!: (v: {
      ok: true;
      data: { items: CareerGoalResponse[]; meta: { limit: number; next_cursor: string | null } };
    }) => void;

    const invoke = makeInvoke((op) => {
      if (op === 'deleteCareerGoal') {
        return {
          ok: true,
          data: {
            id: 'g-1',
            status: 'discontinued',
            archived_roadmap_id: null,
            new_focus_roadmap_id: null,
          },
        };
      }
      if (op === 'listCareerGoals') {
        return new Promise((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return { ok: true, data: {} };
    });

    const { rerender } = render(
      <CareerProfileView initialGoals={[g1, gRemoved, g2]} profile={PROFILE} invoke={invoke} />,
    );

    const g1Card = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(g1Card).getByRole('button', { name: /discontinue goal/i }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discontinue goal' }));
    await waitFor(() => expect(typeof resolveRefresh).toBe('function'));

    // RSC refresh removes gRemoved while listCareerGoals is still in flight
    rerender(
      <CareerProfileView
        initialGoals={[{ ...g1, status: 'discontinued' }, g2]}
        profile={PROFILE}
        invoke={invoke}
      />,
    );
    expect(screen.queryByText('Legacy systems engineer')).not.toBeInTheDocument();

    // Older listCareerGoals response still contains gRemoved -> MUST NOT resurrect it
    await act(async () => {
      resolveRefresh({
        ok: true,
        data: {
          items: [{ ...g1, status: 'discontinued' }, gRemoved, g2],
          meta: { limit: 100, next_cursor: null },
        },
      });
    });

    expect(screen.queryByText('Legacy systems engineer')).not.toBeInTheDocument();
    expect(screen.getByText('Data engineer')).toBeInTheDocument();
  });

  it('uses refreshed server target_level on confirmation when no explicit local override was chosen, and preserves explicit local selection across RSC refresh', async () => {
    const inheritedGoal = goal('g-inherited', 'awaiting_confirmation', 'Backend developer', {
      proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
      target_level: 'junior',
    });
    const refreshedInheritedGoal = {
      ...inheritedGoal,
      target_level: 'senior' as const,
    };

    const createdGoal = goal('g-explicit', 'awaiting_confirmation', 'Frontend developer', {
      proposed_role: { canonical_role_id: 'r-fe', name: 'Frontend Development' },
      target_level: null,
      suggested_level: 'junior',
    });

    const invoke = makeInvoke((op, input) => {
      if (op === 'updateLearningSettings') {
        return { ok: true, data: PROFILE };
      }
      if (op === 'createCareerGoal') {
        return { ok: true, data: createdGoal };
      }
      if (op === 'confirmCareerGoal') {
        const payload = input as { id: string; body: { target_level: 'junior' | 'mid' | 'senior' } };
        const baseGoal = payload.id === 'g-inherited' ? refreshedInheritedGoal : createdGoal;
        return {
          ok: true,
          data: {
            ...baseGoal,
            status: 'confirmed',
            target_level: payload.body.target_level,
          },
        };
      }
      return { ok: true, data: {} };
    });

    const { rerender } = render(
      <CareerProfileView
        initialGoals={[inheritedGoal]}
        profile={PROFILE}
        userId="u-target-sync"
        invoke={invoke}
      />,
    );

    // 1. Open panel on existing goal with inherited server target_level='junior' (no local override)
    const inheritedCard = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(inheritedCard).getByRole('button', { name: 'Review & confirm' }));
    expect(screen.getByRole('region', { name: /review and confirm/i })).toBeInTheDocument();

    // RSC refresh updates server target_level -> 'senior'
    rerender(
      <CareerProfileView
        initialGoals={[refreshedInheritedGoal]}
        profile={PROFILE}
        userId="u-target-sync"
        invoke={invoke}
      />,
    );

    // Confirming MUST send the latest server target_level ('senior'), not the stale opening 'junior'
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'g-inherited',
        body: { canonical_role_id: 'r-be', target_level: 'senior' },
      }),
    );

    // 2. Create a new goal with an explicit local target_level='senior'
    const confirmedInherited = {
      ...refreshedInheritedGoal,
      status: 'confirmed' as const,
    };
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), {
      target: { value: 'Frontend developer' },
    });
    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText(/target career level/i), {
      target: { value: 'senior' },
    });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));

    expect(
      await screen.findByRole('region', { name: /review and confirm/i }),
    ).toBeInTheDocument();

    // RSC refresh updates server goal snapshot with target_level='mid'
    rerender(
      <CareerProfileView
        initialGoals={[
          { ...createdGoal, target_level: 'mid' },
          confirmedInherited,
        ]}
        profile={PROFILE}
        userId="u-target-sync"
        invoke={invoke}
      />,
    );

    // Confirming MUST preserve the user's explicit local choice ('senior')
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'g-explicit',
        body: { canonical_role_id: 'r-fe', target_level: 'senior' },
      }),
    );
  });

  it('restores a persisted explicit target_level across reload even when the server goal reports a different target_level', async () => {
    const createdGoal = goal('g-reload', 'awaiting_confirmation', 'Backend developer', {
      proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
      target_level: null,
      suggested_level: 'junior',
    });
    const serverGoalAfterReload = {
      ...createdGoal,
      target_level: 'mid' as const,
    };

    const invoke = makeInvoke((op, input) => {
      if (op === 'updateLearningSettings') {
        return { ok: true, data: PROFILE };
      }
      if (op === 'createCareerGoal') {
        return { ok: true, data: createdGoal };
      }
      if (op === 'confirmCareerGoal') {
        const payload = input as {
          id: string;
          body: { target_level: 'junior' | 'mid' | 'senior' };
        };
        return {
          ok: true,
          data: {
            ...serverGoalAfterReload,
            status: 'confirmed',
            target_level: payload.body.target_level,
          },
        };
      }
      return { ok: true, data: {} };
    });

    // 1. User explicitly chooses 'senior' when adding the goal
    const firstRender = render(
      <CareerProfileView
        initialGoals={[]}
        profile={PROFILE}
        userId="u-reload-explicit"
        invoke={invoke}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
    fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), {
      target: { value: 'Backend developer' },
    });
    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText(/target career level/i), {
      target: { value: 'senior' },
    });
    fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));
    expect(
      await screen.findByRole('region', { name: /review and confirm/i }),
    ).toBeInTheDocument();

    // 2. Simulate full page reload (in-memory selectedTargetLevels cleared) where server now supplies target_level='mid'
    firstRender.unmount();
    render(
      <CareerProfileView
        initialGoals={[serverGoalAfterReload]}
        profile={PROFILE}
        userId="u-reload-explicit"
        invoke={invoke}
      />,
    );

    const reloadedCard = screen.getByText('Backend developer').closest('li')!;
    fireEvent.click(within(reloadedCard).getByRole('button', { name: 'Review & confirm' }));
    fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));

    // Persisted explicit 'senior' MUST survive reload and override server 'mid'
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
        id: 'g-reload',
        body: { canonical_role_id: 'r-be', target_level: 'senior' },
      }),
    );
  });

  describe('URL-based confirmation state recovery across refresh and history navigation', () => {
    const UUID_AWAITING = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const UUID_CLARIFYING = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    it('synchronizes strictly goalId into URL when opening a pending goal, restores Step 2 + selected role + selected level on refresh, and clears URL + storage on confirmation', async () => {
      const pendingGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Sensitive personal goal text',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          alternative_roles: [
            {
              canonical_role_id: 'r-fs',
              name: 'Full-Stack Development',
              rationale: null,
            },
          ],
          suggested_level: 'junior',
        },
      );
      const confirmedGoal: CareerGoalResponse = {
        ...pendingGoal,
        status: 'confirmed',
        proposed_role: { canonical_role_id: 'r-fs', name: 'Full-Stack Development' },
        target_level: 'senior',
      };
      const invoke = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return { ok: true, data: confirmedGoal };
        }
        return { ok: true, data: {} };
      });

      const first = render(
        <CareerProfileView
          initialGoals={[pendingGoal]}
          profile={PROFILE}
          userId="u-url-recover"
          invoke={invoke}
        />,
      );

      // 1. Open confirmation panel -> syncs strictly ?goalId=<uuid> (never raw goal text)
      const row = screen.getByText('Sensitive personal goal text').closest('li')!;
      fireEvent.click(within(row).getByRole('button', { name: 'Review & confirm' }));
      expect(window.location.pathname).toBe('/career-profile');
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      expect(window.location.search).not.toContain('Sensitive');

      // 2. Choose alternative role + override target level to Senior
      const region = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(region).getByText('Step 2 of 2')).toBeInTheDocument();
      fireEvent.click(
        within(region).getByRole('radio', { name: /Full-Stack Development/i }),
      );
      fireEvent.change(within(region).getByLabelText(/target career level/i), {
        target: { value: 'senior' },
      });

      // 3. Simulate full page reload where server recovers goal via EP-C03 and passes initialClarifyingGoal
      first.unmount();
      render(
        <CareerProfileView
          initialGoals={[pendingGoal]}
          initialClarifyingGoal={pendingGoal}
          profile={PROFILE}
          userId="u-url-recover"
          invoke={invoke}
        />,
      );

      // Zero creation or AI mutations during reload recovery
      expect(invoke).not.toHaveBeenCalled();

      const reloadedRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(reloadedRegion).getByText('Step 2 of 2')).toBeInTheDocument();
      expect(
        within(reloadedRegion).getByRole('radio', {
          name: /Full-Stack Development/i,
        }),
      ).toHaveAttribute('aria-checked', 'true');
      expect(
        within(reloadedRegion).getByLabelText(/target career level/i),
      ).toHaveValue('senior');

      // 4. Confirm -> sends restored role & level, closes panel, strips ?goalId= from URL, clears persisted selections
      fireEvent.click(
        within(reloadedRegion).getByRole('button', { name: /^confirm role$/i }),
      );
      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith('confirmCareerGoal', {
          id: UUID_AWAITING,
          body: { canonical_role_id: 'r-fs', target_level: 'senior' },
        }),
      );
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(
        window.sessionStorage.getItem('mentor_pending_goal_roles:u-url-recover'),
      ).toBeNull();
      expect(
        window.sessionStorage.getItem('mentor_pending_goal_levels:u-url-recover'),
      ).toBeNull();
    });

    it('synchronizes newly created goal ID into URL and restores clarifying state + cleans URL on Back/Cancel', async () => {
      const createdClarifying = goal(
        UUID_CLARIFYING,
        'clarifying',
        'Something with data',
        {
          clarification_round: 1,
          clarification_question: 'Analytics or engineering?',
        },
      );
      const invoke = makeInvoke((op) => {
        if (op === 'updateLearningSettings') return { ok: true, data: PROFILE };
        if (op === 'createCareerGoal') return { ok: true, data: createdClarifying };
        return { ok: true, data: {} };
      });

      const first = render(
        <CareerProfileView
          initialGoals={[]}
          profile={PROFILE}
          userId="u-clarify-url"
          invoke={invoke}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
      fireEvent.change(screen.getByRole('combobox', { name: /career goal/i }), {
        target: { value: 'Something with data' },
      });
      fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
        target: { value: '2' },
      });
      fireEvent.change(screen.getByLabelText(/target career level/i), {
        target: { value: 'mid' },
      });
      fireEvent.click(screen.getByRole('button', { name: /analyze goal/i }));

      expect(
        await screen.findByRole('region', {
          name: 'Review and confirm career goal',
        }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_CLARIFYING}`);

      // Simulate reload while in clarifying status
      first.unmount();
      render(
        <CareerProfileView
          initialGoals={[createdClarifying]}
          initialClarifyingGoal={createdClarifying}
          profile={PROFILE}
          userId="u-clarify-url"
          invoke={invoke}
        />,
      );

      const reloadedRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(reloadedRegion).getByText('Step 2 of 2')).toBeInTheDocument();
      expect(
        within(reloadedRegion).getByText('Analytics or engineering?'),
      ).toBeInTheDocument();

      // Back / Cancel closes form and removes ?goalId=
      fireEvent.click(
        within(reloadedRegion).getByRole('button', { name: /back to goal/i }),
      );
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('cleans invalid/stale goalId param, validates stale persisted role against server options, and stays consistent on popstate back/forward', async () => {
      const pendingGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Backend developer',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          alternative_roles: [
            { canonical_role_id: 'r-fs', name: 'Full-Stack Development', rationale: null },
          ],
          suggested_level: 'mid',
        },
      );

      // Seed a stale role ID that is NOT in server role options
      window.sessionStorage.setItem(
        'mentor_pending_goal_roles:u-stale',
        JSON.stringify({ [UUID_AWAITING]: 'r-removed-stale' }),
      );
      window.history.replaceState(null, '', '/career-profile?goalId=invalid-id');

      const invoke = makeInvoke(() => ({ ok: true, data: {} }));
      render(
        <CareerProfileView
          initialGoals={[pendingGoal]}
          initialClarifyingGoal={null}
          shouldCleanGoalIdParam={true}
          profile={PROFILE}
          userId="u-stale"
          invoke={invoke}
        />,
      );

      // Invalid goalId cleaned safely without opening panel
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();

      // Open goal -> stale stored role ID rejected and cleared, defaults safely to proposed role
      const row = screen.getByText('Backend developer').closest('li')!;
      fireEvent.click(within(row).getByRole('button', { name: 'Review & confirm' }));
      const region = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(
        within(region).getByRole('radio', { name: /Backend Development/i }),
      ).toHaveAttribute('aria-checked', 'true');
      await waitFor(() =>
        expect(
          window.sessionStorage.getItem('mentor_pending_goal_roles:u-stale'),
        ).toBeNull(),
      );

      // Browser Back (popstate without goalId) closes panel
      window.history.replaceState(null, '', '/career-profile');
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();

      // Browser Forward (popstate with valid editable goalId) reopens panel
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_AWAITING}`,
      );
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(
        screen.getByRole('region', { name: 'Review and confirm career goal' }),
      ).toBeInTheDocument();
    });

    it('preserves goalId on transient HTTP 500 or network recovery failure and restores Step 2 with persisted selections on Retry', async () => {
      const recoveredGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Backend developer',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          alternative_roles: [
            {
              canonical_role_id: 'r-fs',
              name: 'Full-Stack Development',
              rationale: null,
            },
          ],
          suggested_level: 'junior',
        },
      );

      // Seed previously selected role & level before transient refresh failure
      window.sessionStorage.setItem(
        'mentor_pending_goal_roles:u-retry-recover',
        JSON.stringify({ [UUID_AWAITING]: 'r-fs' }),
      );
      window.sessionStorage.setItem(
        'mentor_pending_goal_levels:u-retry-recover',
        JSON.stringify({ [UUID_AWAITING]: 'senior' }),
      );
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_AWAITING}`,
      );

      let attempt = 0;
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_AWAITING });
          attempt += 1;
          if (attempt === 1) {
            return toActionFailure(new NetworkError(), 'en', en);
          }
          return { ok: true, data: recoveredGoal };
        }
        return { ok: true, data: {} };
      });

      const initialServerErr = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Server down', 'INTERNAL_ERROR'), {
          locale: 'en',
          messages: en,
        }),
      );

      render(
        <CareerProfileView
          initialGoals={[recoveredGoal]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={initialServerErr}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-retry-recover"
          invoke={invoke}
        />,
      );

      // Transient HTTP 500 preserves ?goalId= and renders retryable alert
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      expect(screen.getByRole('alert')).toHaveTextContent(en.errors.serverError);
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();

      // First retry hits transient NetworkError -> MUST still keep ?goalId= and update alert
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() =>
        expect(screen.getByRole('alert')).toHaveTextContent(en.errors.network),
      );
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);

      // Second retry succeeds -> opens Step 2 with persisted role & level, clears alert, keeps ?goalId=
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      const region = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(region).getByText('Step 2 of 2')).toBeInTheDocument();
      expect(
        within(region).getByRole('radio', { name: /Full-Stack Development/i }),
      ).toHaveAttribute('aria-checked', 'true');
      expect(
        within(region).getByLabelText(/target career level/i),
      ).toHaveValue('senior');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      expect(invoke).toHaveBeenCalledTimes(2);
    });

    it('cleans goalId if a recovery retry receives a definitive 404 or if the user cancels recovery', async () => {
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_AWAITING}`,
      );
      const invoke = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return toActionFailure(
            new ApiError(404, 'Not found', 'RESOURCE_NOT_FOUND'),
            'en',
            en,
          );
        }
        return { ok: true, data: {} };
      });
      const initialNetErr = mappedApiErrorSource(
        mapApiError(new NetworkError(), { locale: 'en', messages: en }),
      );

      const first = render(
        <CareerProfileView
          initialGoals={[]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={initialNetErr}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-retry-404"
          invoke={invoke}
        />,
      );

      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      first.unmount();

      // Cancel action on transient recovery error also dismisses alert and cleans ?goalId=
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_AWAITING}`,
      );
      render(
        <CareerProfileView
          initialGoals={[]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={initialNetErr}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-retry-cancel"
          invoke={invoke}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(window.location.search).toBe('');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('ignores a stale popstate history lookup that resolves after the user opens a different goal', async () => {
      const UUID_NONLOCAL = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const localGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Local Backend Goal',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          suggested_level: 'mid',
        },
      );
      const nonlocalGoal = goal(
        UUID_NONLOCAL,
        'awaiting_confirmation',
        'Stale History Cloud Goal',
        {
          proposed_role: { canonical_role_id: 'r-cloud', name: 'Cloud Engineering' },
          suggested_level: 'senior',
        },
      );

      let resolveStaleLookup!: (value: {
        ok: true;
        data: CareerGoalResponse;
      }) => void;
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_NONLOCAL });
          return new Promise((resolve) => {
            resolveStaleLookup = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[localGoal]}
          profile={PROFILE}
          userId="u-popstate-open"
          invoke={invoke}
        />,
      );

      // 1. Browser Back/Forward lands on a nonlocal goal -> starts async EP-C03 lookup
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_NONLOCAL}`,
      );
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolveStaleLookup).toBe('function'));

      // 2. Before history lookup returns, user explicitly opens localGoal
      const localRow = screen.getByText('Local Backend Goal').closest('li')!;
      fireEvent.click(
        within(localRow).getByRole('button', { name: 'Review & confirm' }),
      );
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      const openRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(
        within(openRegion).getByRole('radio', { name: /Backend Development/i }),
      ).toBeInTheDocument();

      // 3. Stale history lookup resolves -> MUST NOT replace the panel or desync the URL
      await act(async () => {
        resolveStaleLookup({ ok: true, data: nonlocalGoal });
      });

      const stillOpenRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(
        within(stillOpenRegion).getByRole('radio', { name: /Backend Development/i }),
      ).toBeInTheDocument();
      expect(
        within(stillOpenRegion).queryByRole('radio', { name: /Cloud Engineering/i }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
    });

    it('ignores a stale popstate history lookup that resolves after user-initiated cancellation paths (Add goal, browser Back, opening another goal, or Cancel)', async () => {
      const UUID_NONLOCAL = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const localGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Local Editable Goal',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          suggested_level: 'mid',
        },
      );
      const nonlocalGoal = goal(
        UUID_NONLOCAL,
        'awaiting_confirmation',
        'Stale History Security Goal',
        {
          proposed_role: { canonical_role_id: 'r-sec', name: 'Security Engineering' },
          suggested_level: 'senior',
        },
      );

      const pendingResolvers: Array<
        (value: { ok: true; data: CareerGoalResponse }) => void
      > = [];
      const invoke = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            pendingResolvers.push(resolve);
          });
        }
        return { ok: true, data: {} };
      });

      const triggerNonlocalPopstate = async () => {
        const beforeCount = pendingResolvers.length;
        window.history.replaceState(
          null,
          '',
          `/career-profile?goalId=${UUID_NONLOCAL}`,
        );
        act(() => {
          window.dispatchEvent(new PopStateEvent('popstate'));
        });
        await waitFor(() =>
          expect(pendingResolvers.length).toBe(beforeCount + 1),
        );
        return pendingResolvers[pendingResolvers.length - 1]!;
      };

      // Path A: popstate to nonlocal immediately closes prior panel, and browser Back cancels the pending fetch
      const rA = render(
        <CareerProfileView
          initialGoals={[localGoal]}
          profile={PROFILE}
          userId="u-close-back"
          invoke={invoke}
        />,
      );
      fireEvent.click(
        within(screen.getByText('Local Editable Goal').closest('li')!).getByRole(
          'button',
          { name: 'Review & confirm' },
        ),
      );
      const resolveAfterBack = await triggerNonlocalPopstate();
      // Prior panel is closed immediately while nonlocal goal loads
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      // Browser Back to /career-profile cancels pending nonlocal fetch
      window.history.replaceState(null, '', '/career-profile');
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await act(async () => {
        resolveAfterBack({ ok: true, data: nonlocalGoal });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      rA.unmount();

      // Path B: clicking "Add a career goal" invalidates pending history fetch and cleans its URL
      render(
        <CareerProfileView
          initialGoals={[localGoal]}
          profile={PROFILE}
          userId="u-close-add"
          invoke={invoke}
        />,
      );
      const resolveAfterAdd = await triggerNonlocalPopstate();
      fireEvent.click(screen.getByRole('button', { name: 'Add a career goal' }));
      expect(
        screen.getByRole('region', { name: /add a career goal/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe('');
      await act(async () => {
        resolveAfterAdd({ ok: true, data: nonlocalGoal });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('M1 & M9: unmounts recovery controls for A immediately on popstate to nonlocal B and drops stale Retry A', async () => {
      const UUID_B = '11111111-1111-4111-8111-11111111111b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Nonlocal Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      let resolveRetryA!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolvePopstateB!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          const id = (input as { id: string }).id;
          if (id === UUID_AWAITING) {
            return new Promise((resolve) => {
              resolveRetryA = resolve;
            });
          }
          if (id === UUID_B) {
            return new Promise((resolve) => {
              resolvePopstateB = resolve;
            });
          }
        }
        return { ok: true, data: {} };
      });

      const err500 = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Transient'), { locale: 'en', messages: en }),
      );
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m1-m9"
          invoke={invoke}
        />,
      );

      expect(screen.getByRole('alert')).toHaveTextContent(en.errors.serverError);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveRetryA).toBe('function'));

      // Browser Back/Forward to nonlocal B while Retry A is pending -> Alert A unmounts immediately!
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopstateB).toBe('function'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Stale Retry A resolves -> MUST be ignored
      await act(async () => {
        resolveRetryA({ ok: true, data: goalA });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Nonlocal B resolves -> opens Panel B cleanly with ?goalId=B
      await act(async () => {
        resolvePopstateB({ ok: true, data: goalB });
      });
      const region = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(region).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
    });

    it('M4 (Finding 1): preserves retry alert and ?goalId= when RSC refresh closes an open server-recovered panel due to transient failure', async () => {
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const err500 = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Backend hiccup'), {
          locale: 'en',
          messages: en,
        }),
      );
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_AWAITING });
          return { ok: true, data: goalA };
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const { rerender } = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m4"
          invoke={invoke}
        />,
      );

      expect(
        screen.getByRole('region', { name: 'Review and confirm career goal' }),
      ).toBeInTheDocument();

      // RSC refresh fails transiently for ?goalId=A -> closes panel, shows Retry alert, preserves ?goalId=A
      rerender(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m4"
          invoke={invoke}
        />,
      );

      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(en.errors.serverError);
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);

      // Clicking Retry recovers Panel A cleanly
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(
        await screen.findByRole('region', {
          name: 'Review and confirm career goal',
        }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);

      // Contrast: ineligible server refresh (no recovery error, shouldCleanGoalIdParam=true) closes panel & clears ?goalId=A
      rerender(
        <CareerProfileView
          initialGoals={[{ ...goalA, status: 'confirmed' }]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={null}
          initialRecoveryError={null}
          shouldCleanGoalIdParam={true}
          cleanGoalIdParamValue={UUID_AWAITING}
          profile={PROFILE}
          userId="u-m4"
          invoke={invoke}
        />,
      );
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      await waitFor(() => expect(window.location.search).toBe(''));
    });

    it('M2 & M3 (Finding 2 + Sibling S3): cancels pending Retry A when RSC refresh clears recovery target (A -> null) or switches target (A -> B)', async () => {
      const UUID_B = '22222222-2222-4222-8222-22222222222b';
      const editableA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Editable Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const confirmedA: CareerGoalResponse = {
        ...editableA,
        status: 'confirmed',
        target_level: 'mid',
      };
      const editableB = goal(UUID_B, 'awaiting_confirmation', 'Editable Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });
      const err500 = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Transient'), { locale: 'en', messages: en }),
      );

      let resolveRetryA1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke1 = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolveRetryA1 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      // Subcase M2: RSC refresh clears A -> null (confirmed) while Retry A is in flight
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r1 = render(
        <CareerProfileView
          initialGoals={[editableA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m2"
          invoke={invoke1}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveRetryA1).toBe('function'));

      r1.rerender(
        <CareerProfileView
          initialGoals={[confirmedA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={null}
          initialRecoveryError={null}
          shouldCleanGoalIdParam={true}
          cleanGoalIdParamValue={UUID_AWAITING}
          profile={PROFILE}
          userId="u-m2"
          invoke={invoke1}
        />,
      );
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      // Late Retry A resolves with stale editable A -> MUST NOT reopen panel or regress confirmed list row
      await act(async () => {
        resolveRetryA1({ ok: true, data: editableA });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(screen.getByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      r1.unmount();

      // Subcase M3: RSC refresh switches recovery target A -> B while Retry A is in flight
      let resolveRetryA2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolveRetryB!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke2 = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          const id = (input as { id: string }).id;
          if (id === UUID_AWAITING) {
            return new Promise((resolve) => {
              resolveRetryA2 = resolve;
            });
          }
          if (id === UUID_B) {
            return new Promise((resolve) => {
              resolveRetryB = resolve;
            });
          }
        }
        return { ok: true, data: {} };
      });
      const err500B = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Transient B'), { locale: 'en', messages: en }),
      );

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r2 = render(
        <CareerProfileView
          initialGoals={[editableA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m3"
          invoke={invoke2}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveRetryA2).toBe('function'));

      // Server navigates/refreshes to ?goalId=B with its own transient recovery error
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      r2.rerender(
        <CareerProfileView
          initialGoals={[editableA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_B}
          initialRecoveryError={err500B}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m3"
          invoke={invoke2}
        />,
      );

      // Retry B MUST NOT be wedged by old Retry A
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveRetryB).toBe('function'));

      // Stale Retry A resolves -> ignored
      await act(async () => {
        resolveRetryA2({ ok: true, data: editableA });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Retry B resolves -> opens Panel B cleanly
      await act(async () => {
        resolveRetryB({ ok: true, data: editableB });
      });
      const regionB = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
    });

    it('M5 & M6 (Finding 4 + Sibling S1): in-flight Edit A and Confirm A completions do not cancel later popstate navigation to nonlocal B', async () => {
      const UUID_B = '33333333-3333-4333-8333-33333333333b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Original Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Nonlocal Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      // Subcase M5: Edit A in flight -> popstate to nonlocal B -> Edit A resolves first -> B resolves
      let resolveEditA!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolvePopB1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invokeEdit = makeInvoke((op, input) => {
        if (op === 'updateCareerGoal') {
          return new Promise((resolve) => {
            resolveEditA = resolve;
          });
        }
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_B });
          return new Promise((resolve) => {
            resolvePopB1 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-m5"
          invoke={invokeEdit}
        />,
      );
      const rowA = screen.getByText('Original Goal A').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(within(rowA).getByRole('button', { name: 'Edit goal text' }));
      fireEvent.change(within(rowA).getByRole('textbox'), {
        target: { value: 'Edited Goal A' },
      });
      fireEvent.click(within(rowA).getByRole('button', { name: /save/i }));
      await waitFor(() => expect(typeof resolveEditA).toBe('function'));

      // Navigate via popstate to nonlocal B while Edit A is still in flight
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB1).toBe('function'));

      // Edit A completes first -> updates A in list, MUST preserve ?goalId=B and B's pending lookup
      await act(async () => {
        resolveEditA({ ok: true, data: { ...goalA, goal_text: 'Edited Goal A' } });
      });
      expect(screen.getByText('Edited Goal A')).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Nonlocal B resolves -> Panel B opens cleanly!
      await act(async () => {
        resolvePopB1({ ok: true, data: goalB });
      });
      const regionB1 = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB1).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      r1.unmount();

      // Subcase M6 (Sibling S1): Confirm A in flight -> popstate to nonlocal B -> Confirm A resolves first -> B resolves
      let resolveConfirmA!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolvePopB2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invokeConfirm = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return new Promise((resolve) => {
            resolveConfirmA = resolve;
          });
        }
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolvePopB2 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-m6"
          invoke={invokeConfirm}
        />,
      );
      fireEvent.click(
        within(screen.getByText('Original Goal A').closest('li')!).getByRole(
          'button',
          { name: 'Review & confirm' },
        ),
      );
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => expect(typeof resolveConfirmA).toBe('function'));

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB2).toBe('function'));

      await act(async () => {
        resolveConfirmA({
          ok: true,
          data: { ...goalA, status: 'confirmed', target_level: 'mid' },
        });
      });
      expect(screen.getByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      await act(async () => {
        resolvePopB2({ ok: true, data: goalB });
      });
      const regionB2 = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB2).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
    });

    it('M7 & M8 (Finding 5 + Sibling S2): closes deleted panel immediately at delete success and preserves history navigation started during delete or post-delete list refresh', async () => {
      const UUID_B = '44444444-4444-4444-8444-44444444444b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A To Delete', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Nonlocal Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      // Subcase M8 (list refresh succeeds after popstate B):
      let resolveListRefresh!: (v: {
        ok: true;
        data: { items: CareerGoalResponse[]; meta: { limit: number; next_cursor: string | null } };
      }) => void;
      let resolvePopB!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke1 = makeInvoke((op) => {
        if (op === 'deleteCareerGoal') {
          return {
            ok: true,
            data: {
              id: UUID_AWAITING,
              status: 'discontinued',
              archived_roadmap_id: null,
              new_focus_roadmap_id: null,
            },
          };
        }
        if (op === 'listCareerGoals') {
          return new Promise((resolve) => {
            resolveListRefresh = resolve;
          });
        }
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolvePopB = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-m8"
          invoke={invoke1}
        />,
      );
      const rowA = screen.getByText('Goal A To Delete').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: 'Review & confirm' }));
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);
      fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );

      // Immediately after deleteCareerGoal succeeds (BEFORE listCareerGoals resolves):
      // Panel A is ALREADY closed and ?goalId=A is ALREADY cleaned!
      await waitFor(() => expect(typeof resolveListRefresh).toBe('function'));
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');

      // User navigates via popstate to nonlocal B while listCareerGoals is still pending
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB).toBe('function'));

      // Post-delete list refresh completes -> MUST NOT cancel B or strip ?goalId=B
      await act(async () => {
        resolveListRefresh({
          ok: true,
          data: {
            items: [{ ...goalA, status: 'discontinued' }],
            meta: { limit: 100, next_cursor: null },
          },
        });
      });
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Nonlocal B resolves -> opens Panel B cleanly!
      await act(async () => {
        resolvePopB({ ok: true, data: goalB });
      });
      const regionB = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      r1.unmount();

      // Subcase M7 (Sibling S2 + failed list refresh fallback): popstate B happens during deleteCareerGoal(A) itself
      let resolveDeleteA!: (v: {
        ok: true;
        data: {
          id: string;
          status: 'discontinued';
          archived_roadmap_id: null;
          new_focus_roadmap_id: null;
        };
      }) => void;
      let resolvePopB2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke2 = makeInvoke((op) => {
        if (op === 'deleteCareerGoal') {
          return new Promise((resolve) => {
            resolveDeleteA = resolve;
          });
        }
        if (op === 'listCareerGoals') {
          return toActionFailure(new NetworkError(), 'en', en);
        }
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolvePopB2 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-m7"
          invoke={invoke2}
        />,
      );
      const rowA2 = screen.getByText('Goal A To Delete').closest('li')!;
      fireEvent.click(within(rowA2).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(within(rowA2).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );
      await waitFor(() => expect(typeof resolveDeleteA).toBe('function'));

      // popstate to nonlocal B while deleteCareerGoal(A) is in flight
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB2).toBe('function'));

      await act(async () => {
        resolveDeleteA({
          ok: true,
          data: {
            id: UUID_AWAITING,
            status: 'discontinued',
            archived_roadmap_id: null,
            new_focus_roadmap_id: null,
          },
        });
      });
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      await act(async () => {
        resolvePopB2({ ok: true, data: goalB });
      });
      const regionB2 = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB2).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
    });

    it('M10 (Finding 6): restarts Alert cooldown on consecutive 429 Retry-After: 30 responses while preserving countdown across unrelated renders', async () => {
      vi.useFakeTimers();
      try {
        const makeRateLimitError = () =>
          mapApiError(
            new ApiError(429, 'Too many requests', 'RATE_LIMIT_EXCEEDED', undefined, [], true, 30),
            { locale: 'en', messages: en },
          );
        const invoke = makeInvoke((op) => {
          if (op === 'getCareerGoal') {
            return { ok: false, error: makeRateLimitError() };
          }
          return { ok: true, data: {} };
        });

        const discontinuedGoal = goal('g-disc-1', 'discontinued', 'Old Goal');
        window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);

        render(
          <CareerProfileView
            initialGoals={[discontinuedGoal]}
            initialClarifyingGoal={null}
            initialRecoveryGoalId={UUID_AWAITING}
            initialRecoveryError={mappedApiErrorSource(makeRateLimitError())}
            shouldCleanGoalIdParam={false}
            profile={PROFILE}
            userId="u-m10"
            invoke={invoke}
          />,
        );

        // Initial 30s cooldown disables Retry
        expect(screen.getByTestId('retry-countdown')).toHaveTextContent('00:30');
        expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();

        // Advance 30s -> Retry becomes enabled
        act(() => {
          vi.advanceTimersByTime(30_100);
        });
        expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();

        // Click Retry -> receives a SECOND 429 with identical Retry-After: 30
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
          await Promise.resolve();
        });

        // Cooldown MUST restart at 00:30 and disable Retry again!
        expect(screen.getByTestId('retry-countdown')).toHaveTextContent('00:30');
        expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();

        // Advance 10s -> countdown at 00:20; unrelated state toggle must NOT reset countdown
        act(() => {
          vi.advanceTimersByTime(10_000);
        });
        expect(screen.getByTestId('retry-countdown')).toHaveTextContent('00:20');
        fireEvent.click(screen.getByRole('button', { name: /discontinued/i }));
        expect(screen.getByTestId('retry-countdown')).toHaveTextContent('00:20');
      } finally {
        vi.useRealTimers();
      }
    });

    it('M11 (Stale RSC Protection): ignores stale server snapshots targeting an earlier navigation after newer client navigation or close', async () => {
      const UUID_B = '55555555-5555-4555-8555-55555555555b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });
      const err500A = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Stale 500 for A'), { locale: 'en', messages: en }),
      );

      let resolvePopB!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_B });
          return new Promise((resolve) => {
            resolvePopB = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      // M11a & M11d: Start on ?goalId=A (panel A), user opens Goal B (?goalId=B), stale RSC responses for A or /career-profile arrive
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11"
          invoke={invoke}
        />,
      );

      // Client navigates to Goal B
      const rowB = screen.getByText('Goal B').closest('li')!;
      fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Role B/i }),
      ).toBeInTheDocument();

      // 1. Stale RSC response for A with transient error -> MUST NOT replace Panel B or alter ?goalId=B
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500A}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11"
          invoke={invoke}
        />,
      );
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // 2. Stale RSC response asking to clean A -> MUST NOT close Panel B or strip ?goalId=B
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={null}
          initialRecoveryError={null}
          shouldCleanGoalIdParam={true}
          cleanGoalIdParamValue={UUID_AWAITING}
          profile={PROFILE}
          userId="u-m11"
          invoke={invoke}
        />,
      );
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // 3. Stale RSC response for updated Goal A -> MUST NOT replace Panel B
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={{ ...goalA, goal_text: 'Goal A Updated' }}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11"
          invoke={invoke}
        />,
      );
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // 4. Stale RSC response for /career-profile (none) -> MUST NOT close Panel B
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={null}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11"
          invoke={invoke}
        />,
      );
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      r1.unmount();

      // M11b: User closes Panel A (onBack -> idle, /career-profile), then stale RSC for A arrives -> MUST stay idle
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r2 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11b"
          invoke={invoke}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: /back to goal/i }));
      expect(window.location.search).toBe('');
      r2.rerender(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={{ ...goalA, suggested_level: 'senior' }}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11b"
          invoke={invoke}
        />,
      );
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      r2.unmount();

      // M11c: User navigates via popstate to nonlocal B (loading B), then stale RSC for A arrives -> MUST NOT cancel B
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r3 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-m11c"
          invoke={invoke}
        />,
      );
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB).toBe('function'));

      r3.rerender(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={null}
          shouldCleanGoalIdParam={true}
          cleanGoalIdParamValue={UUID_AWAITING}
          profile={PROFILE}
          userId="u-m11c"
          invoke={invoke}
        />,
      );
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      await act(async () => {
        resolvePopB({ ok: true, data: goalB });
      });
      const regionB = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionB).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
    });

    it('per-goal mutation revision ownership: discards stale retry recovery response if goal A was edited locally while retry was in flight', async () => {
      const originalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Original Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const editedA: CareerGoalResponse = {
        ...originalA,
        goal_text: 'Freshly Edited Goal A',
      };
      const err500 = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Transient'), { locale: 'en', messages: en }),
      );

      let resolveStaleRetry!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolveStaleRetry = resolve;
          });
        }
        if (op === 'updateCareerGoal') {
          return { ok: true, data: editedA };
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      render(
        <CareerProfileView
          initialGoals={[originalA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-rev-guard"
          invoke={invoke}
        />,
      );

      // Start Retry A (deferred)
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveStaleRetry).toBe('function'));

      // User edits Goal A locally while Retry A is still in flight -> advances A's mutation revision, closes recovery, cleans ?goalId=A
      const rowA = screen.getByText('Original Goal A').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: 'Edit goal text' }));
      fireEvent.change(within(rowA).getByRole('textbox'), {
        target: { value: 'Freshly Edited Goal A' },
      });
      fireEvent.click(within(rowA).getByRole('button', { name: /save/i }));
      await waitFor(() =>
        expect(within(rowA).queryByRole('textbox')).not.toBeInTheDocument(),
      );
      expect(screen.getByText('Freshly Edited Goal A')).toBeInTheDocument();
      expect(window.location.search).toBe('');

      // Stale Retry A resolves with pre-edit Original Goal A -> MUST NOT overwrite Freshly Edited Goal A or reopen panel
      await act(async () => {
        resolveStaleRetry({ ok: true, data: originalA });
      });
      expect(screen.getByText('Freshly Edited Goal A')).toBeInTheDocument();
      expect(screen.queryByText('Original Goal A')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('still opens a nonlocal goal and handles back/forward normally on popstate when no intervening user action occurred', async () => {
      const UUID_NONLOCAL = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      const localGoal = goal(
        UUID_AWAITING,
        'awaiting_confirmation',
        'Local Goal',
        {
          proposed_role: { canonical_role_id: 'r-be', name: 'Backend Development' },
          suggested_level: 'mid',
        },
      );
      const nonlocalGoal = goal(
        UUID_NONLOCAL,
        'awaiting_confirmation',
        'Remote Paginated Goal',
        {
          proposed_role: { canonical_role_id: 'r-ml', name: 'ML Engineering' },
          suggested_level: 'senior',
        },
      );

      let resolveLookup!: (value: { ok: true; data: CareerGoalResponse }) => void;
      const invoke = makeInvoke((op, input) => {
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_NONLOCAL });
          return new Promise((resolve) => {
            resolveLookup = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[localGoal]}
          profile={PROFILE}
          userId="u-popstate-normal"
          invoke={invoke}
        />,
      );

      // Forward to nonlocal goal -> deferred fetch resolves -> opens panel cleanly
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_NONLOCAL}`,
      );
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolveLookup).toBe('function'));
      await act(async () => {
        resolveLookup({ ok: true, data: nonlocalGoal });
      });

      const region = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(
        within(region).getByRole('radio', { name: /ML Engineering/i }),
      ).toBeInTheDocument();

      // Back to /career-profile -> closes panel
      window.history.replaceState(null, '', '/career-profile');
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();

      // Forward to local goal -> reopens local goal synchronously
      window.history.replaceState(
        null,
        '',
        `/career-profile?goalId=${UUID_AWAITING}`,
      );
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      const localRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(
        within(localRegion).getByRole('radio', { name: /Backend Development/i }),
      ).toBeInTheDocument();
    });

    it('T1a (Group A — Finding 1): initializes RSC-opened panel with final committed server revision when goal is simultaneously added to initialGoals', async () => {
      const UUID_B = '12121212-1212-4121-8121-12121212121b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      // T1a: RSC rerender simultaneously opens Panel B and adds B to initialGoals for the first time
      const invokeA = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return {
            ok: true,
            data: { ...goalB, status: 'confirmed', target_level: 'senior' },
          };
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', '/career-profile');
      const rA = render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-t1a"
          invoke={invokeA}
        />,
      );

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      rA.rerender(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialClarifyingGoal={goalB}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t1a"
          invoke={invokeA}
        />,
      );

      const regionA = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionA).getByRole('radio', { name: /Role B/i })).toBeInTheDocument();

      fireEvent.click(within(regionA).getByRole('button', { name: /^confirm role$/i }));
      expect(await screen.findByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      rA.unmount();
    });

    it('T1b (Group A — Sibling 1b): initializes RSC-opened panel with prior local mutation revision so confirmation succeeds', async () => {
      const UUID_B = '12121212-1212-4121-8121-12121212121b';
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      // T1b (Sibling 1b): Goal B had a prior local mutation (localRev=1), then RSC reopens Panel B -> confirmation must still succeed
      const editedB: CareerGoalResponse = {
        ...goalB,
        goal_text: 'Edited Goal B',
      };
      const invokeB = makeInvoke((op) => {
        if (op === 'updateCareerGoal') {
          return { ok: true, data: editedB };
        }
        if (op === 'confirmCareerGoal') {
          return {
            ok: true,
            data: { ...editedB, status: 'confirmed', target_level: 'senior' },
          };
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', '/career-profile');
      const rB = render(
        <CareerProfileView
          initialGoals={[goalB]}
          profile={PROFILE}
          userId="u-t1b"
          invoke={invokeB}
        />,
      );
      const rowB = screen.getByText('Goal B').closest('li')!;
      fireEvent.click(within(rowB).getByRole('button', { name: 'Edit goal text' }));
      fireEvent.change(within(rowB).getByRole('textbox'), {
        target: { value: 'Edited Goal B' },
      });
      fireEvent.click(within(rowB).getByRole('button', { name: /save/i }));
      await waitFor(() =>
        expect(within(rowB).queryByRole('textbox')).not.toBeInTheDocument(),
      );

      // RSC opens Panel B after local edit bumped local revision to 1
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      rB.rerender(
        <CareerProfileView
          initialGoals={[goalB]}
          initialClarifyingGoal={editedB}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t1b"
          invoke={invokeB}
        />,
      );

      const regionB = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      fireEvent.click(within(regionB).getByRole('button', { name: /^confirm role$/i }));
      expect(await screen.findByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('T2 (Group E — Finding 2 + Sibling 2b): marks deleted goal non-editable immediately so Back during pending/failed list refresh cannot reopen it', async () => {
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A Deleted', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });

      let resolveListRefresh!: (
        v: ReturnType<typeof toActionFailure>,
      ) => void;
      const getCareerGoalSpy = vi.fn();
      const invoke = makeInvoke((op) => {
        if (op === 'deleteCareerGoal') {
          return {
            ok: true,
            data: {
              id: UUID_AWAITING,
              status: 'discontinued',
              archived_roadmap_id: null,
              new_focus_roadmap_id: null,
            },
          };
        }
        if (op === 'listCareerGoals') {
          return new Promise((resolve) => {
            resolveListRefresh = resolve;
          });
        }
        if (op === 'getCareerGoal') {
          getCareerGoalSpy();
          return { ok: true, data: goalA };
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-t2"
          invoke={invoke}
        />,
      );
      const rowA = screen.getByText('Goal A Deleted').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: 'Review & confirm' }));
      expect(window.location.search).toBe(`?goalId=${UUID_AWAITING}`);

      fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );
      await waitFor(() => expect(typeof resolveListRefresh).toBe('function'));
      expect(window.location.search).toBe('');

      // User presses Back to older history entry ?goalId=A while listCareerGoals is still pending
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });

      // Must reject immediately without reopening Panel A or calling getCareerGoal
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(getCareerGoalSpy).not.toHaveBeenCalled();

      // List refresh fails -> remains idle with clean URL and A discontinued
      await act(async () => {
        resolveListRefresh(toActionFailure(new NetworkError(), 'en', en));
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(screen.getByRole('button', { name: /discontinued/i })).toBeInTheDocument();
    });

    it('T3a (Group B — Finding 3): stale per-goal revision during nonlocal popstate never strands workspace in loading', async () => {
      const UUID_B = '34343434-3434-4343-8343-34343434343b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const oldGoalB = goal(UUID_B, 'awaiting_confirmation', 'Old Goal B', {
        proposed_role: { canonical_role_id: 'r-b-old', name: 'Old Role B' },
        suggested_level: 'junior',
      });
      const freshGoalB = goal(UUID_B, 'awaiting_confirmation', 'Fresh Goal B', {
        proposed_role: { canonical_role_id: 'r-b-fresh', name: 'Fresh Role B' },
        suggested_level: 'senior',
      });

      // T3a-1: popstate nonlocal B enters loading -> stale RSC for A adds editable freshGoalB -> lookup returns oldGoalB -> opens freshGoalB
      let resolvePopB1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke1 = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolvePopB1 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3a1"
          invoke={invoke1}
        />,
      );
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB1).toBe('function'));

      // Stale RSC for A (ignored by URL guard) adds freshGoalB to initialGoals -> bumps rscGoalRevisions[B]
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA, freshGoalB]}
          initialClarifyingGoal={{ ...goalA, goal_text: 'Goal A Refreshed' }}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3a1"
          invoke={invoke1}
        />,
      );

      await act(async () => {
        resolvePopB1({ ok: true, data: oldGoalB });
      });
      const regionFreshB = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionFreshB).getByRole('radio', { name: /Fresh Role B/i })).toBeInTheDocument();
      expect(within(regionFreshB).queryByRole('radio', { name: /Old Role B/i })).not.toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      r1.unmount();

      // T3a-2: same scenario except RSC adds confirmed (non-editable) B -> exits loading to idle and clears ?goalId=B
      let resolvePopB2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke2 = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolvePopB2 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r2 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3a2"
          invoke={invoke2}
        />,
      );
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolvePopB2).toBe('function'));

      r2.rerender(
        <CareerProfileView
          initialGoals={[goalA, { ...freshGoalB, status: 'confirmed', target_level: 'senior' }]}
          initialClarifyingGoal={{ ...goalA, goal_text: 'Goal A Refreshed 2' }}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3a2"
          invoke={invoke2}
        />,
      );

      await act(async () => {
        resolvePopB2({ ok: true, data: oldGoalB });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      r2.unmount();
    });

    it('T3b (Group B — Sibling 3b): stale per-goal revision during retryRecoverGoal never strands workspace in retrying/loading', async () => {
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });

      // T3b (Sibling 3b): retryRecoverGoal in flight -> RSC updates editable A in initialGoals -> retry settles -> exits loading cleanly with fresher A
      const err500 = mappedApiErrorSource(
        mapApiError(new ApiError(500, 'Transient'), { locale: 'en', messages: en }),
      );
      const freshGoalA: CareerGoalResponse = {
        ...goalA,
        goal_text: 'Goal A Fresh From RSC',
        proposed_role: { canonical_role_id: 'r-a-fresh', name: 'Fresh RSC Role A' },
      };
      let resolveRetryA!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke3 = makeInvoke((op) => {
        if (op === 'getCareerGoal') {
          return new Promise((resolve) => {
            resolveRetryA = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_AWAITING}`);
      const r3 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3b"
          invoke={invoke3}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(typeof resolveRetryA).toBe('function'));

      // RSC updates editable A in initialGoals without changing serverWorkspace
      r3.rerender(
        <CareerProfileView
          initialGoals={[freshGoalA]}
          initialClarifyingGoal={null}
          initialRecoveryGoalId={UUID_AWAITING}
          initialRecoveryError={err500}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t3b"
          invoke={invoke3}
        />,
      );

      await act(async () => {
        resolveRetryA({ ok: true, data: goalA });
      });

      const regionFreshA = await screen.findByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionFreshA).getByRole('radio', { name: /Fresh RSC Role A/i })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      const goalsSection = screen.getByRole('heading', { name: /^career goals$/i }).closest('section');
      expect(goalsSection).not.toHaveAttribute('aria-busy', 'true');
    });

    it('T4b (Group C — Finding 4 + 8 Siblings): handles uppercase UUID ?goalId= across RSC updates, popstate, and URL cleanup while keeping non-UUID comparisons exact', async () => {
      const LOWER_UUID = '11111111-1111-4111-8111-11111111111a';
      const UPPER_UUID = LOWER_UUID.toUpperCase();
      const goalA = goal(LOWER_UUID, 'awaiting_confirmation', 'Uppercase UUID Goal', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Initial Role A' },
        suggested_level: 'mid',
      });
      const updatedGoalA: CareerGoalResponse = {
        ...goalA,
        proposed_role: { canonical_role_id: 'r-a2', name: 'Updated Role A' },
      };

      const getCareerGoalSpy = vi.fn();
      const invoke = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return {
            ok: true,
            data: { ...updatedGoalA, status: 'confirmed', target_level: 'mid' },
          };
        }
        if (op === 'getCareerGoal') {
          getCareerGoalSpy();
          return { ok: true, data: goalA };
        }
        return { ok: true, data: {} };
      });

      // 1. Uppercase ?goalId= in URL -> RSC update with lowercase id must apply, and Confirm must clear uppercase ?goalId=
      window.history.replaceState(null, '', `/career-profile?goalId=${UPPER_UUID}`);
      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialClarifyingGoal={goalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t4b1"
          invoke={invoke}
        />,
      );

      r1.rerender(
        <CareerProfileView
          initialGoals={[updatedGoalA]}
          initialClarifyingGoal={updatedGoalA}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t4b1"
          invoke={invoke}
        />,
      );
      const region = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(region).getByRole('radio', { name: /Updated Role A/i })).toBeInTheDocument();

      fireEvent.click(within(region).getByRole('button', { name: /^confirm role$/i }));
      expect(await screen.findByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      expect(window.location.search).toBe('');
      r1.unmount();

      // 2. Uppercase popstate matches lowercase local row without unnecessary EP-C03 lookup, and Back clears uppercase ?goalId=
      window.history.replaceState(null, '', '/career-profile');
      const r2 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-t4b2"
          invoke={invoke}
        />,
      );
      window.history.replaceState(null, '', `/career-profile?goalId=${UPPER_UUID}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      const popRegion = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(popRegion).getByRole('radio', { name: /Initial Role A/i })).toBeInTheDocument();
      expect(getCareerGoalSpy).not.toHaveBeenCalled();

      fireEvent.click(within(popRegion).getByRole('button', { name: /back to goal/i }));
      expect(window.location.search).toBe('');
      r2.unmount();

      // 3. Non-UUID query param preserves case-sensitive matching (different case non-UUID is NOT stripped)
      window.history.replaceState(null, '', '/career-profile?goalId=Not-A-UUID');
      render(
        <CareerProfileView
          initialGoals={[goalA]}
          shouldCleanGoalIdParam={true}
          cleanGoalIdParamValue="not-a-uuid"
          profile={PROFILE}
          userId="u-t4b3"
          invoke={invoke}
        />,
      );
      expect(window.location.search).toBe('?goalId=Not-A-UUID');
    });

    it('T5a (Group D — Finding 5): preserves recovered page-2+ panel when post-delete list refresh is partial and closes when complete list omits it', async () => {
      const UUID_B = '56565656-5656-4565-8565-56565656565b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Page 1 Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const page2GoalB = goal(UUID_B, 'awaiting_confirmation', 'Page 2 Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Page 2 Role B' },
        suggested_level: 'senior',
      });

      // T5a: Partial post-delete list (next_cursor !== null) preserves nonlocal Panel B; complete list (next_cursor === null) closes it
      let listCallCount = 0;
      const invoke = makeInvoke((op) => {
        if (op === 'deleteCareerGoal') {
          return {
            ok: true,
            data: {
              id: UUID_AWAITING,
              status: 'discontinued',
              archived_roadmap_id: null,
              new_focus_roadmap_id: null,
            },
          };
        }
        if (op === 'listCareerGoals') {
          listCallCount += 1;
          return {
            ok: true,
            data: {
              items: [{ ...goalA, status: 'discontinued' }],
              meta: {
                limit: 100,
                next_cursor: listCallCount === 1 ? 'cursor-page-2' : null,
              },
            },
          };
        }
        return { ok: true, data: {} };
      });

      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialNextCursor="cursor-page-2"
          initialClarifyingGoal={page2GoalB}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t5a"
          invoke={invoke}
        />,
      );

      // Delete Page 1 Goal A -> post-delete list returns partial page 1 (next_cursor: 'cursor-page-2') without B
      const rowA = screen.getByText('Page 1 Goal A').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );
      await waitFor(() => expect(listCallCount).toBe(1));

      // Panel B and ?goalId=B MUST remain open!
      const regionStillOpen = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      expect(within(regionStillOpen).getByRole('radio', { name: /Page 2 Role B/i })).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);
      r1.unmount();
    });

    it('T5b (Group D — Sibling 5b): preserves recovered page-2+ panel on partial or failed RSC list refresh and closes when complete list omits it', async () => {
      const UUID_B = '56565656-5656-4565-8565-56565656565b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Page 1 Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const page2GoalB = goal(UUID_B, 'awaiting_confirmation', 'Page 2 Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Page 2 Role B' },
        suggested_level: 'senior',
      });
      const invoke = makeInvoke(() => ({ ok: true, data: {} }));

      // T5b (Sibling 5b): RSC page-1 update with initialNextCursor !== null (and failed list with goalsError) preserves nonlocal Panel B;
      // complete RSC list (next_cursor === null, no goalsError) omitting B closes Panel B.
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      const r2 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          initialNextCursor="cursor-page-2"
          initialClarifyingGoal={page2GoalB}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t5b"
          invoke={invoke}
        />,
      );

      // Partial RSC list update on page 1 -> Panel B MUST stay open
      r2.rerender(
        <CareerProfileView
          initialGoals={[{ ...goalA, goal_text: 'Page 1 Goal A Updated' }]}
          initialNextCursor="cursor-page-2"
          initialClarifyingGoal={page2GoalB}
          shouldCleanGoalIdParam={false}
          profile={PROFILE}
          userId="u-t5b"
          invoke={invoke}
        />,
      );
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Page 2 Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Failed RSC list (goalsError set, initialGoals=[], initialNextCursor=null) -> Panel B MUST stay open
      r2.rerender(
        <CareerProfileView
          initialGoals={[]}
          initialNextCursor={null}
          initialClarifyingGoal={page2GoalB}
          shouldCleanGoalIdParam={false}
          goalsError="Failed to load goals"
          profile={PROFILE}
          userId="u-t5b"
          invoke={invoke}
        />,
      );
      expect(
        within(
          screen.getByRole('region', { name: 'Review and confirm career goal' }),
        ).getByRole('radio', { name: /Page 2 Role B/i }),
      ).toBeInTheDocument();
      expect(window.location.search).toBe(`?goalId=${UUID_B}`);

      // Complete RSC list (no goalsError, initialNextCursor=null) omitting B -> closes Panel B and cleans ?goalId=B
      r2.rerender(
        <CareerProfileView
          initialGoals={[{ ...goalA, goal_text: 'Complete Single Page Goal A' }]}
          initialNextCursor={null}
          initialClarifyingGoal={page2GoalB}
          shouldCleanGoalIdParam={false}
          goalsError={null}
          profile={PROFILE}
          userId="u-t5b"
          invoke={invoke}
        />,
      );
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      await waitFor(() => expect(window.location.search).toBe(''));
    });

    it('T10 (Overlapping mutations on the same goal): winner advances per-goal revision and discards losing concurrent mutation cleanly', async () => {
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Concurrent Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });

      // Order 1: Confirm A resolves first -> stale Edit A is discarded
      let resolveEdit1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolveConfirm1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke1 = makeInvoke((op) => {
        if (op === 'updateCareerGoal') {
          return new Promise((resolve) => {
            resolveEdit1 = resolve;
          });
        }
        if (op === 'confirmCareerGoal') {
          return new Promise((resolve) => {
            resolveConfirm1 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-t10-1"
          invoke={invoke1}
        />,
      );
      const rowA1 = screen.getByText('Concurrent Goal A').closest('li')!;
      fireEvent.click(within(rowA1).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(within(rowA1).getByRole('button', { name: 'Edit goal text' }));
      fireEvent.change(within(rowA1).getByRole('textbox'), {
        target: { value: 'Stale Edited Goal A' },
      });
      fireEvent.click(within(rowA1).getByRole('button', { name: /save/i }));
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => {
        expect(typeof resolveEdit1).toBe('function');
        expect(typeof resolveConfirm1).toBe('function');
      });

      await act(async () => {
        resolveConfirm1({
          ok: true,
          data: { ...goalA, status: 'confirmed', target_level: 'mid' },
        });
      });
      expect(screen.getByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();

      await act(async () => {
        resolveEdit1({
          ok: true,
          data: { ...goalA, goal_text: 'Stale Edited Goal A' },
        });
      });
      expect(screen.getByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();
      expect(screen.queryByText('Stale Edited Goal A')).not.toBeInTheDocument();
      r1.unmount();

      // Order 2: Edit A resolves first -> stale Confirm A is discarded
      let resolveEdit2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      let resolveConfirm2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke2 = makeInvoke((op) => {
        if (op === 'updateCareerGoal') {
          return new Promise((resolve) => {
            resolveEdit2 = resolve;
          });
        }
        if (op === 'confirmCareerGoal') {
          return new Promise((resolve) => {
            resolveConfirm2 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-t10-2"
          invoke={invoke2}
        />,
      );
      const rowA2 = screen.getByText('Concurrent Goal A').closest('li')!;
      fireEvent.click(within(rowA2).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(within(rowA2).getByRole('button', { name: 'Edit goal text' }));
      fireEvent.change(within(rowA2).getByRole('textbox'), {
        target: { value: 'Winning Edited Goal A' },
      });
      fireEvent.click(within(rowA2).getByRole('button', { name: /save/i }));
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => {
        expect(typeof resolveEdit2).toBe('function');
        expect(typeof resolveConfirm2).toBe('function');
      });

      await act(async () => {
        resolveEdit2({
          ok: true,
          data: { ...goalA, goal_text: 'Winning Edited Goal A' },
        });
      });
      await waitFor(() =>
        expect(within(rowA2).queryByRole('textbox')).not.toBeInTheDocument(),
      );
      expect(screen.getByText('Winning Edited Goal A')).toBeInTheDocument();

      await act(async () => {
        resolveConfirm2({
          ok: true,
          data: { ...goalA, status: 'confirmed', target_level: 'mid' },
        });
      });
      expect(screen.getByText('Winning Edited Goal A')).toBeInTheDocument();
      expect(screen.queryByText(/Confirmed goals/i)).not.toBeInTheDocument();
    });

    it('R4-1 (CodeRabbit #4782701223): does not discard an in-flight confirmation when a partial or failed RSC list refresh omits the goal', async () => {
      const UUID_B = '71717171-7171-4717-8717-71717171717b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Page 1 Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const goalB = goal(UUID_B, 'awaiting_confirmation', 'Goal B Confirming', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });

      // Subcase 1: Partial RSC list (next_cursor !== null) omitting B lands while confirmCareerGoal(B) is pending
      let resolveConfirm1!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke1 = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return new Promise((resolve) => {
            resolveConfirm1 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      const r1 = render(
        <CareerProfileView
          initialGoals={[goalA, goalB]}
          initialNextCursor="cursor-page-2"
          profile={PROFILE}
          userId="u-r4-1a"
          invoke={invoke1}
        />,
      );
      const rowB1 = screen.getByText('Goal B Confirming').closest('li')!;
      fireEvent.click(within(rowB1).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => expect(typeof resolveConfirm1).toBe('function'));

      // Partial RSC list refresh omits B while confirmation is in flight
      r1.rerender(
        <CareerProfileView
          initialGoals={[goalA]}
          initialNextCursor="cursor-page-2"
          profile={PROFILE}
          userId="u-r4-1a"
          invoke={invoke1}
        />,
      );

      // Confirmation resolves -> MUST NOT be discarded as stale
      await act(async () => {
        resolveConfirm1({
          ok: true,
          data: { ...goalB, status: 'confirmed', target_level: 'senior' },
        });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      r1.unmount();

      // Subcase 2: Failed RSC list (goalsError set, initialGoals=[], initialNextCursor=null) lands while confirmCareerGoal(B) is pending
      let resolveConfirm2!: (v: { ok: true; data: CareerGoalResponse }) => void;
      const invoke2 = makeInvoke((op) => {
        if (op === 'confirmCareerGoal') {
          return new Promise((resolve) => {
            resolveConfirm2 = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      const r2 = render(
        <CareerProfileView
          initialGoals={[goalB]}
          initialNextCursor={null}
          profile={PROFILE}
          userId="u-r4-1b"
          invoke={invoke2}
        />,
      );
      const rowB2 = screen.getByText('Goal B Confirming').closest('li')!;
      fireEvent.click(within(rowB2).getByRole('button', { name: 'Review & confirm' }));
      fireEvent.click(screen.getByRole('button', { name: /^confirm role$/i }));
      await waitFor(() => expect(typeof resolveConfirm2).toBe('function'));

      // Failed RSC list refresh sends initialGoals=[] with goalsError while confirmation is in flight
      r2.rerender(
        <CareerProfileView
          initialGoals={[]}
          initialNextCursor={null}
          goalsError="Failed to load goals"
          profile={PROFILE}
          userId="u-r4-1b"
          invoke={invoke2}
        />,
      );

      await act(async () => {
        resolveConfirm2({
          ok: true,
          data: { ...goalB, status: 'confirmed', target_level: 'senior' },
        });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('R4-2 (CodeRabbit #4782701237): post-delete list refresh advances revisions for newly published changed rows so stale nonlocal lookup cannot open an editable panel beside a confirmed row', async () => {
      const UUID_B = '72727272-7272-4727-8727-72727272727b';
      const goalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Goal A To Discontinue', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const staleEditableB = goal(UUID_B, 'awaiting_confirmation', 'Nonlocal Goal B', {
        proposed_role: { canonical_role_id: 'r-b', name: 'Role B' },
        suggested_level: 'senior',
      });
      const confirmedB: CareerGoalResponse = {
        ...staleEditableB,
        status: 'confirmed',
        target_level: 'senior',
      };

      let resolveListRefresh!: (v: {
        ok: true;
        data: { items: CareerGoalResponse[]; meta: { limit: number; next_cursor: string | null } };
      }) => void;
      let resolveStaleLookupB!: (v: { ok: true; data: CareerGoalResponse }) => void;

      const invoke = makeInvoke((op, input) => {
        if (op === 'deleteCareerGoal') {
          return {
            ok: true,
            data: {
              id: UUID_AWAITING,
              status: 'discontinued',
              archived_roadmap_id: null,
              new_focus_roadmap_id: null,
            },
          };
        }
        if (op === 'listCareerGoals') {
          return new Promise((resolve) => {
            resolveListRefresh = resolve;
          });
        }
        if (op === 'getCareerGoal') {
          expect(input).toEqual({ id: UUID_B });
          return new Promise((resolve) => {
            resolveStaleLookupB = resolve;
          });
        }
        return { ok: true, data: {} };
      });

      render(
        <CareerProfileView
          initialGoals={[goalA]}
          profile={PROFILE}
          userId="u-r4-2"
          invoke={invoke}
        />,
      );
      const rowA = screen.getByText('Goal A To Discontinue').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );
      await waitFor(() => expect(typeof resolveListRefresh).toBe('function'));

      // Navigate via popstate to nonlocal B while post-delete listCareerGoals is pending
      window.history.replaceState(null, '', `/career-profile?goalId=${UUID_B}`);
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      await waitFor(() => expect(typeof resolveStaleLookupB).toBe('function'));

      // Post-delete refresh returns confirmed B and publishes it to goals/goalsRef
      await act(async () => {
        resolveListRefresh({
          ok: true,
          data: {
            items: [{ ...goalA, status: 'discontinued' }, confirmedB],
            meta: { limit: 100, next_cursor: null },
          },
        });
      });
      expect(screen.getByText(/Confirmed goals \(1\)/i)).toBeInTheDocument();

      // Older getCareerGoal(B) resolves with stale editable B -> MUST reconcile against confirmed B, NOT open editable panel
      await act(async () => {
        resolveStaleLookupB({ ok: true, data: staleEditableB });
      });
      expect(
        screen.queryByRole('region', { name: 'Review and confirm career goal' }),
      ).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
    });

    it('R4-3 (CodeRabbit outside-diff): preserves pending saved role and target level for a loaded page-2+ goal dropped by a partial refresh, and cleans up on complete list removal', async () => {
      const UUID_B = '73737373-7373-4737-8737-73737373737b';
      const userId = 'u-r4-3';
      const page1GoalA = goal(UUID_AWAITING, 'awaiting_confirmation', 'Page 1 Goal A', {
        proposed_role: { canonical_role_id: 'r-a', name: 'Role A' },
        suggested_level: 'mid',
      });
      const fillerPage1Goals: CareerGoalResponse[] = Array.from({ length: 99 }, (_, idx) =>
        goal(
          `80000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
          'discontinued',
          `Archived Filler Goal ${idx + 1}`,
        ),
      );
      const page1Goals: CareerGoalResponse[] = [page1GoalA, ...fillerPage1Goals];
      const page2GoalB = goal(UUID_B, 'awaiting_confirmation', 'Page 2 Goal B', {
        proposed_role: { canonical_role_id: 'r-b-primary', name: 'Primary Role B' },
        alternative_roles: [
          {
            canonical_role_id: 'r-b-alt',
            name: 'Alternative Role B',
            rationale: 'Strong fit',
          },
        ],
        suggested_level: 'mid',
      });

      const invoke = makeInvoke((op, input) => {
        if (op === 'listCareerGoals') {
          const query = input as { cursor?: string } | undefined;
          if (query?.cursor === 'cursor-page-2') {
            return {
              ok: true,
              data: {
                items: [page2GoalB],
                meta: { limit: 100, next_cursor: null },
              },
            };
          }
          // Post-delete partial page-1 refresh omits page2GoalB
          return {
            ok: true,
            data: {
              items: [{ ...page1GoalA, status: 'discontinued' }, ...fillerPage1Goals],
              meta: { limit: 100, next_cursor: 'cursor-page-2' },
            },
          };
        }
        if (op === 'deleteCareerGoal') {
          return {
            ok: true,
            data: {
              id: UUID_AWAITING,
              status: 'discontinued',
              archived_roadmap_id: null,
              new_focus_roadmap_id: null,
            },
          };
        }
        return { ok: true, data: {} };
      });

      const { rerender } = render(
        <CareerProfileView
          initialGoals={page1Goals}
          initialNextCursor="cursor-page-2"
          profile={PROFILE}
          userId={userId}
          invoke={invoke}
        />,
      );

      // Load page 2 (>100 goals total) and open Page 2 Goal B
      fireEvent.click(screen.getByRole('button', { name: /show more goals/i }));
      const rowB = (await screen.findByText('Page 2 Goal B')).closest('li')!;
      fireEvent.click(within(rowB).getByRole('button', { name: 'Review & confirm' }));

      // Select alternative role and senior level -> saved in sessionStorage
      const panel = screen.getByRole('region', {
        name: 'Review and confirm career goal',
      });
      fireEvent.click(within(panel).getByRole('radio', { name: /Alternative Role B/i }));
      fireEvent.change(within(panel).getByRole('combobox'), {
        target: { value: 'senior' },
      });
      expect(readPendingGoalRoles(userId)[UUID_B]).toBe('r-b-alt');
      expect(readPendingGoalTargetLevels(userId)[UUID_B]).toBe('senior');

      // Delete Page 1 Goal A -> partial page-1 refresh drops page2GoalB from goals array
      const rowA = screen.getByText('Page 1 Goal A').closest('li')!;
      fireEvent.click(within(rowA).getByRole('button', { name: /discontinue goal/i }));
      fireEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Discontinue goal',
        }),
      );
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
      );

      // Panel B remains open AND its saved role/level MUST remain in sessionStorage!
      expect(
        screen.getByRole('region', { name: 'Review and confirm career goal' }),
      ).toBeInTheDocument();
      expect(readPendingGoalRoles(userId)[UUID_B]).toBe('r-b-alt');
      expect(readPendingGoalTargetLevels(userId)[UUID_B]).toBe('senior');

      // Contrast: complete successful RSC list (next_cursor === null, no goalsError) omitting page2GoalB cleans storage
      rerender(
        <CareerProfileView
          initialGoals={[page2GoalB]}
          initialNextCursor={null}
          profile={PROFILE}
          userId={userId}
          invoke={invoke}
        />,
      );
      rerender(
        <CareerProfileView
          initialGoals={[{ ...page1GoalA, status: 'discontinued' }]}
          initialNextCursor={null}
          profile={PROFILE}
          userId={userId}
          invoke={invoke}
        />,
      );
      await waitFor(() => {
        expect(readPendingGoalRoles(userId)[UUID_B]).toBeUndefined();
        expect(readPendingGoalTargetLevels(userId)[UUID_B]).toBeUndefined();
      });
    });
  });
});
