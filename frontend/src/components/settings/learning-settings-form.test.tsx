import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { LearningSettingsForm } from '@/components/settings/learning-settings-form';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { I18nProvider } from '@/lib/i18n';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';
import { updateLearningSettingsAction } from '@/lib/profile/actions';
import type { ProfileResponse } from '@/lib/api/client';

const mockRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

vi.mock('@/lib/profile/actions', () => ({
  updateLearningSettingsAction: vi.fn(),
}));

const MOCK_PROFILE: ProfileResponse = {
  current_role: 'Backend Developer',
  education: 'BSc CSE',
  experience_level: 'junior',
  existing_skills: [],
  existing_skills_none: true,
  learning_preference: 'mixed',
  preferred_daily_hours: 2.5,
  timezone: 'Asia/Dhaka',
  timezone_detected: true,
  active_career_goal_ids: [],
  profile_complete: false,
  missing_fields: ['active_career_goal_ids'],
  updated_at: '2026-11-01T00:00:00.000Z',
};

describe('LearningSettingsForm Component (M02-04 Screen 22 EP-P04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders initial profile timezone dropdown and preferred_daily_hours values without helper hint', () => {
    render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

    const timezoneSelect = screen.getByLabelText(/^timezone$/i);
    const hoursInput = screen.getByLabelText(/preferred daily hours/i);

    expect(timezoneSelect.tagName).toBe('SELECT');
    expect(timezoneSelect).toHaveValue('Asia/Dhaka');
    expect(hoursInput).toHaveValue(2.5);
    expect(
      screen.queryByText(/0\.5 to 12 hours per day, in 0\.5 increments\./i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^save$/i }),
    ).toBeInTheDocument();
  });

  it('falls back to Asia/Dhaka and 2 hours when initialProfile is null', () => {
    render(<LearningSettingsForm initialProfile={null} />);

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Asia/Dhaka');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(2);
  });

  it('dynamically includes custom saved IANA timezone in dropdown options', () => {
    render(
      <LearningSettingsForm
        initialProfile={{ ...MOCK_PROFILE, timezone: 'America/Sao_Paulo' }}
      />,
    );

    const timezoneSelect = screen.getByLabelText(/^timezone$/i) as HTMLSelectElement;
    expect(timezoneSelect.value).toBe('America/Sao_Paulo');
    expect(
      screen.getByRole('option', { name: 'America/Sao_Paulo' }),
    ).toBeInTheDocument();
  });

  it('renders suspended notice and hides inputs when isSuspended is true', () => {
    render(<LearningSettingsForm initialProfile={MOCK_PROFILE} isSuspended={true} />);

    expect(
      screen.getByText(
        /learning settings cannot be modified while your account is suspended/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^save$/i }),
    ).not.toBeInTheDocument();
  });

  it('auto-detects browser timezone, updates dropdown value without changing button text', () => {
    const originalDateTimeFormat = Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
      const instance = new originalDateTimeFormat(...args);
      return {
        ...instance,
        resolvedOptions: () => ({ ...instance.resolvedOptions(), timeZone: 'Pacific/Honolulu' }),
      } as Intl.DateTimeFormat;
    });

    try {
      render(<LearningSettingsForm initialProfile={{ ...MOCK_PROFILE, timezone: 'UTC' }} />);

      const autoDetectBtn = screen.getByRole('button', {
        name: /^auto-detect$/i,
      });
      expect(autoDetectBtn).toHaveClass(
        'rounded-full',
        'border',
        'cursor-pointer',
        'bg-teal-500/10',
        'text-teal-700',
      );
      fireEvent.click(autoDetectBtn);

      const timezoneSelect = screen.getByLabelText(
        /^timezone$/i,
      ) as HTMLSelectElement;
      expect(timezoneSelect.value).toBe('Pacific/Honolulu');
      expect(screen.getByRole('button', { name: /^auto-detect$/i })).toBeInTheDocument();
      expect(screen.queryByText(/detected:/i)).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('includes all Intl supported timezones and falls back to common timezones when supportedValuesOf is unavailable', () => {
    const supportedSpy = vi
      .spyOn(Intl, 'supportedValuesOf')
      .mockReturnValue(['America/Sao_Paulo', 'Africa/Nairobi']);

    try {
      const { unmount } = render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);
      expect(screen.getByRole('option', { name: 'America/Sao_Paulo' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Africa/Nairobi' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Asia/Dhaka' })).toBeInTheDocument();
      unmount();

      supportedSpy.mockImplementation(() => {
        throw new Error('unsupported');
      });
      render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);
      expect(screen.getByRole('option', { name: 'Asia/Dhaka' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'UTC' })).toBeInTheDocument();
    } finally {
      supportedSpy.mockRestore();
    }
  });

  it('submits updated learning settings and renders clean English success status banner', async () => {
    vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
      success: true,
      message: 'Saved (Learning settings saved successfully).',
      values: {
        timezone: 'Europe/London',
        preferred_daily_hours: '3.5',
      },
    });

    render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

    const timezoneSelect = screen.getByLabelText(/^timezone$/i);
    const hoursInput = screen.getByLabelText(/preferred daily hours/i);

    fireEvent.change(timezoneSelect, { target: { value: 'Europe/London' } });
    fireEvent.change(hoursInput, { target: { value: '3.5' } });

    const submitBtn = screen.getByRole('button', {
      name: /^save$/i,
    });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      const toast = screen.getByRole('status');
      expect(toast).toHaveTextContent('Learning settings saved.');
      expect(toast.closest('.fixed')).toBeInTheDocument();
    });

    const passedFormData = vi.mocked(updateLearningSettingsAction).mock.calls[0][1];
    expect(passedFormData.get('timezone')).toBe('Europe/London');
    expect(passedFormData.get('preferred_daily_hours')).toBe('3.5');
  });

  it('prevents saving fallback defaults and disables form inputs when loadError is present', () => {
    render(
      <LearningSettingsForm
        initialProfile={null}
        loadError="Unable to reach the server to load learning settings. Please retry before saving."
      />,
    );

    const loadAlert = screen.getByRole('alert');
    expect(loadAlert).toHaveTextContent(/Unable to reach the server/i);
    expect(
      screen.getByRole('button', { name: /^save$/i }),
    ).toBeDisabled();
    expect(screen.getByLabelText(/^timezone$/i)).toBeDisabled();
    expect(screen.getByLabelText(/preferred daily hours/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /^auto-detect$/i })).toBeDisabled();
  });

  it('renders accessible retry button when loadError is present and triggers reload', () => {
    const mockOnRetry = vi.fn();
    const { rerender } = render(
      <LearningSettingsForm
        initialProfile={null}
        loadError="Unable to reach the server to load learning settings. Please retry before saving."
        onRetry={mockOnRetry}
      />,
    );

    const retryBtn = screen.getByRole('button', {
      name: /^retry$/i,
    });
    expect(retryBtn).toBeInTheDocument();
    fireEvent.click(retryBtn);
    expect(mockOnRetry).toHaveBeenCalledTimes(1);

    // Default fallback to router.refresh() when onRetry is omitted
    rerender(
      <LearningSettingsForm
        initialProfile={null}
        loadError="Unable to reach the server to load learning settings. Please retry before saving."
      />,
    );
    const retryBtnDefault = screen.getByRole('button', {
      name: /^retry$/i,
    });
    fireEvent.click(retryBtnDefault);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('synchronizes form values with newly loaded profile when retry succeeds and loadError clears', () => {
    const { rerender } = render(
      <LearningSettingsForm
        initialProfile={null}
        loadError="Unable to reach the server to load learning settings. Please retry before saving."
      />,
    );

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Asia/Dhaka');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(2);
    expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();

    const loadedProfile: ProfileResponse = {
      ...MOCK_PROFILE,
      timezone: 'Europe/Berlin',
      preferred_daily_hours: 4.5,
    };

    rerender(
      <LearningSettingsForm
        initialProfile={loadedProfile}
        loadError={undefined}
      />,
    );

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Europe/Berlin');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(4.5);
    expect(screen.getByRole('button', { name: /^save$/i })).not.toBeDisabled();
  });

  it('preserves unsaved user edits when component rerenders with a new initialProfile object reference', () => {
    const { rerender } = render(
      <LearningSettingsForm initialProfile={MOCK_PROFILE} />,
    );

    const timezoneSelect = screen.getByLabelText(/^timezone$/i);
    const hoursInput = screen.getByLabelText(/preferred daily hours/i);

    fireEvent.change(timezoneSelect, { target: { value: 'Asia/Tokyo' } });
    fireEvent.change(hoursInput, { target: { value: '5' } });

    expect(timezoneSelect).toHaveValue('Asia/Tokyo');
    expect(hoursInput).toHaveValue(5);

    const freshProfileRef: ProfileResponse = {
      ...MOCK_PROFILE,
    };

    rerender(<LearningSettingsForm initialProfile={freshProfileRef} />);

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Asia/Tokyo');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(5);
  });

  it('keeps saved values when component rerenders with the same initialProfile after a successful save', async () => {
    vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
      success: true,
      message: 'Learning settings saved successfully.',
      values: {
        timezone: 'Europe/London',
        preferred_daily_hours: '3.5',
      },
    });

    const { rerender } = render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);
    const timezoneSelect = screen.getByLabelText(/^timezone$/i);
    const hoursInput = screen.getByLabelText(/preferred daily hours/i);

    fireEvent.change(timezoneSelect, { target: { value: 'Europe/London' } });
    fireEvent.change(hoursInput, { target: { value: '3.5' } });

    const submitBtn = screen.getByRole('button', { name: /^save$/i });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(screen.getByText('Learning settings saved.')).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Europe/London');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(3.5);

    rerender(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Europe/London');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(3.5);
  });

  it('synchronizes form values when component rerenders with a genuinely changed initialProfile after save', async () => {
    vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
      success: true,
      message: 'Learning settings saved successfully.',
      values: {
        timezone: 'Europe/London',
        preferred_daily_hours: '3.5',
      },
    });

    const { rerender } = render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);
    const timezoneSelect = screen.getByLabelText(/^timezone$/i);
    const hoursInput = screen.getByLabelText(/preferred daily hours/i);

    fireEvent.change(timezoneSelect, { target: { value: 'Europe/London' } });
    fireEvent.change(hoursInput, { target: { value: '3.5' } });

    const submitBtn = screen.getByRole('button', { name: /^save$/i });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(screen.getByText('Learning settings saved.')).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Europe/London');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(3.5);

    // Rerender with genuinely changed initialProfile (e.g. external update or server revalidation)
    const updatedProfile: ProfileResponse = {
      ...MOCK_PROFILE,
      timezone: 'America/New_York',
      preferred_daily_hours: 4,
    };
    rerender(<LearningSettingsForm initialProfile={updatedProfile} />);

    expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('America/New_York');
    expect(screen.getByLabelText(/preferred daily hours/i)).toHaveValue(4);
  });

  it('renders field-level validation errors and clears timezone error when Auto-detect is clicked', async () => {
    const originalDateTimeFormat = Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
      const instance = new originalDateTimeFormat(...args);
      return {
        ...instance,
        resolvedOptions: () => ({ ...instance.resolvedOptions(), timeZone: 'Asia/Dhaka' }),
      } as Intl.DateTimeFormat;
    });

    try {
      vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
        error: 'Preferred daily hours must be between 0.5 and 12 in 0.5-hour increments.',
        code: 'VALIDATION_FAILED',
        fieldErrors: {
          timezone: 'Please enter a valid IANA timezone (e.g. Asia/Dhaka, UTC).',
          preferred_daily_hours:
            'Preferred daily hours must be between 0.5 and 12 in 0.5-hour increments.',
        },
        values: {
          timezone: 'Invalid/Zone',
          preferred_daily_hours: '1.3',
        },
      });

      render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

      const submitBtn = screen.getByRole('button', {
        name: /^save$/i,
      });
      await act(async () => {
        fireEvent.click(submitBtn);
      });

      await waitFor(() => {
        expect(
          screen.getByText(/Please enter a valid IANA timezone/i),
        ).toBeInTheDocument();
        expect(
          screen.getAllByText(
            /Preferred daily hours must be between 0\.5 and 12 in 0\.5-hour increments/i,
          ).length,
        ).toBeGreaterThanOrEqual(1);
      });

      fireEvent.click(screen.getByRole('button', { name: /^auto-detect$/i }));
      expect(
        screen.queryByText(/Please enter a valid IANA timezone/i),
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText(/^timezone$/i)).toHaveValue('Asia/Dhaka');
      expect(screen.getByRole('button', { name: /^auto-detect$/i })).toBeInTheDocument();

      const hoursInput = screen.getByLabelText(/preferred daily hours/i);
      fireEvent.change(hoursInput, { target: { value: '2.0' } });

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('clears the top-level timezone global alert on Auto-detect using real action error ordering while preserving hours error', async () => {
    const originalDateTimeFormat = Intl.DateTimeFormat;
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
      const instance = new originalDateTimeFormat(...args);
      return {
        ...instance,
        resolvedOptions: () => ({ ...instance.resolvedOptions(), timeZone: 'Asia/Dhaka' }),
      } as Intl.DateTimeFormat;
    });

    try {
      vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
        error: 'Please enter a valid IANA timezone (e.g. Asia/Dhaka, UTC).',
        code: 'VALIDATION_FAILED',
        fieldErrors: {
          timezone: 'Please enter a valid IANA timezone (e.g. Asia/Dhaka, UTC).',
          preferred_daily_hours:
            'Preferred daily hours must be between 0.5 and 12 in 0.5-hour increments.',
        },
        values: {
          timezone: 'Invalid/Zone',
          preferred_daily_hours: '1.3',
        },
      });

      render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
      });

      await waitFor(() => {
        expect(
          screen.getAllByText(/Please enter a valid IANA timezone/i),
        ).toHaveLength(2);
        expect(
          screen.getByText(
            /Preferred daily hours must be between 0\.5 and 12 in 0\.5-hour increments/i,
          ),
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /^auto-detect$/i }));

      expect(
        screen.queryByText(/Please enter a valid IANA timezone/i),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(
          /Preferred daily hours must be between 0\.5 and 12 in 0\.5-hour increments/i,
        ),
      ).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
        target: { value: '2.5' },
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('memoizes Intl.supportedValuesOf timezone catalog across preferred daily hours keystrokes', () => {
    const supportedSpy = vi
      .spyOn(Intl, 'supportedValuesOf')
      .mockReturnValue(['America/Sao_Paulo', 'Africa/Nairobi']);

    try {
      render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);
      expect(supportedSpy).toHaveBeenCalledTimes(1);

      const hoursInput = screen.getByLabelText(/preferred daily hours/i);
      fireEvent.change(hoursInput, { target: { value: '3' } });
      fireEvent.change(hoursInput, { target: { value: '3.' } });
      fireEvent.change(hoursInput, { target: { value: '3.5' } });

      expect(supportedSpy).toHaveBeenCalledTimes(1);
    } finally {
      supportedSpy.mockRestore();
    }
  });

  it('clears the saved status banner as soon as hours or timezone is edited after saving', async () => {
    vi.mocked(updateLearningSettingsAction)
      .mockResolvedValueOnce({
        success: true,
        message: 'Learning settings saved successfully.',
        values: {
          timezone: 'Europe/London',
          preferred_daily_hours: '3.5',
        },
      })
      .mockResolvedValueOnce({
        success: true,
        message: 'Learning settings saved successfully.',
        values: {
          timezone: 'Europe/London',
          preferred_daily_hours: '4',
        },
      });

    render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

    fireEvent.change(screen.getByLabelText(/^timezone$/i), {
      target: { value: 'Europe/London' },
    });
    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
      target: { value: '3.5' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    });

    await waitFor(() => {
      expect(
        screen.getByText('Learning settings saved.'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/preferred daily hours/i), {
      target: { value: '4' },
    });
    expect(
      screen.queryByText('Learning settings saved.'),
    ).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    });
    await waitFor(() => {
      expect(
        screen.getByText('Learning settings saved.'),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^timezone$/i), {
      target: { value: 'Asia/Dhaka' },
    });
    expect(
      screen.queryByText('Learning settings saved.'),
    ).not.toBeInTheDocument();
  });

  it('auto-dismisses the Learning settings saved toast after timeout', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(updateLearningSettingsAction).mockResolvedValueOnce({
        success: true,
        message: 'Learning settings saved successfully.',
        values: {
          timezone: 'Asia/Dhaka',
          preferred_daily_hours: '2.5',
        },
      });

      render(<LearningSettingsForm initialProfile={MOCK_PROFILE} />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
      });

      expect(screen.getByText('Learning settings saved.')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(4000);
      });

      expect(
        screen.queryByText('Learning settings saved.'),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-localizes profile loadError live across bn -> en -> bn without reloading when loadErrorKey is provided (R40)', async () => {
    render(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        <LanguageSwitcher />
        <LearningSettingsForm
          initialProfile={null}
          loadError={bn.onboarding.actions.unableToLoadLearningSettings}
          loadErrorKey="onboarding.actions.unableToLoadLearningSettings"
        />
      </I18nProvider>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      bn.onboarding.actions.unableToLoadLearningSettings,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      en.onboarding.actions.unableToLoadLearningSettings,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      bn.onboarding.actions.unableToLoadLearningSettings,
    );
  });
});
