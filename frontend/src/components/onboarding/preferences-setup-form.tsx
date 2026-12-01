'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { LearningPreference, ProfileResponse } from '@/lib/api/client';
import {
  mappedApiErrorSource,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type M05Invoke,
} from '@/lib/api/error-mapper';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CareerCard, CareerCardGroup } from '@/components/ui/career-card';
import { toneToAlertVariant } from '@/components/ui/multi-step-form-wrapper';
import { Toast } from '@/components/ui/toast';
import { useI18n, type MessageKey } from '@/lib/i18n';
import { StepFrame } from './step-shell';

export const LEARNING_PREFERENCE_OPTIONS: ReadonlyArray<{
  value: LearningPreference;
  title: string;
  description: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
}> = [
  {
    value: 'reading',
    title: 'Reading',
    description: 'Learn from docs, articles and written explanations.',
    titleKey: 'onboarding.preferences.readingTitle',
    descriptionKey: 'onboarding.preferences.readingDesc',
  },
  {
    value: 'hands_on',
    title: 'Hands-on',
    description: 'Learn by building, experimenting and practicing.',
    titleKey: 'onboarding.preferences.handsOnTitle',
    descriptionKey: 'onboarding.preferences.handsOnDesc',
  },
  {
    value: 'visual',
    title: 'Visual',
    description: 'Learn from diagrams, walkthroughs and visual material.',
    titleKey: 'onboarding.preferences.visualTitle',
    descriptionKey: 'onboarding.preferences.visualDesc',
  },
  {
    value: 'mixed',
    title: 'Mixed',
    description: 'A balanced blend of reading, practice and visuals.',
    titleKey: 'onboarding.preferences.mixedTitle',
    descriptionKey: 'onboarding.preferences.mixedDesc',
  },
];

export interface PreferencesSetupFormProps {
  initialProfile: ProfileResponse | null;
  loadError?: string | null;
  invoke: M05Invoke;
  /** Rendering mode: `'wizard'` (onboarding step) or `'standalone'` (inline editing on `/career-profile`). */
  mode?: 'wizard' | 'standalone';
  /** Notifies an outer wizard container whenever submission enters or exits pending state. */
  onPendingChange?: (pending: boolean) => void;
  /** Optional callback invoked on successful save instead of router navigation. */
  onSuccess?: (profile: ProfileResponse) => void;
  /** Optional callback for the Back action when embedded in a wizard or inline view. */
  onBack?: () => void;
  /** Optional Cancel handler when used in `mode="standalone"`. */
  onCancel?: () => void;
  /** When true, omits the standalone stepper header so an outer shell owns stepper chrome. */
  embedded?: boolean;
  /** When true, omits redundant outer header chrome so a parent Modal.Header owns the title/description. */
  inModal?: boolean;
}

/**
 * Screen 09 (`/onboarding`, Step 3 of 5) or standalone/modal editor on `/career-profile`.
 * Saves the learning preference via EP-P03.
 */
export function PreferencesSetupForm({
  initialProfile,
  loadError,
  invoke,
  mode = 'wizard',
  onPendingChange,
  onSuccess,
  onBack,
  onCancel,
  embedded = false,
  inModal = false,
}: PreferencesSetupFormProps) {
  const { locale, messages, t } = useI18n();
  const isStandalone = mode === 'standalone';
  const isEmbedded = embedded || isStandalone || inModal;
  const router = useRouter();
  const [selected, setSelected] = useState<LearningPreference | null>(
    () => initialProfile?.learning_preference ?? null,
  );
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [apiErrorSource, setApiErrorSource] = useState<ApiErrorSource | null>(
    null,
  );
  const apiError = resolveApiError(apiErrorSource, { locale, messages });

  const preferenceOptions = useMemo(
    () =>
      LEARNING_PREFERENCE_OPTIONS.map((opt) => ({
        value: opt.value,
        title: t(opt.titleKey),
        description: t(opt.descriptionKey),
      })),
    [t],
  );

  useEffect(() => {
    onPendingChange?.(pending);
    return () => {
      onPendingChange?.(false);
    };
  }, [pending, onPendingChange]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || pending) return;
    setPending(true);
    setApiErrorSource(null);
    let result: Awaited<ReturnType<typeof invoke<'updatePreferences'>>>;
    try {
      result = await invoke('updatePreferences', {
        learning_preference: selected,
      });
    } catch (err) {
      setPending(false);
      setApiErrorSource(rawApiError(err));
      return;
    }
    if (!result.ok) {
      setPending(false);
      setApiErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    if (onSuccess) {
      setPending(false);
      onSuccess(result.data);
      return;
    }
    if (isStandalone) {
      setPending(false);
      setSuccessToast(t('onboarding.preferences.preferencesUpdatedToast'));
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.location.pathname === '/onboarding'
    ) {
      setPending(false);
    }
    router.push('/onboarding');
  }

  const backControl = isStandalone ? (
    onCancel ? (
      <Button
        type="button"
        variant="secondary"
        size="md"
        disabled={pending}
        onClick={onCancel}
      >
        {t('onboarding.common.cancel')}
      </Button>
    ) : (
      <span aria-hidden="true" className="hidden sm:block" />
    )
  ) : onBack ? (
    <button
      type="button"
      onClick={onBack}
      disabled={pending}
      className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)"
    >
      {t('onboarding.common.back')}
    </button>
  ) : (
    <Link
      href="/onboarding"
      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-default px-4 py-2.5 text-label-lg text-text-primary hover:bg-surface-subtle"
    >
      {t('onboarding.common.back')}
    </Link>
  );

  return (
    <form onSubmit={save} noValidate>
      <StepFrame
        currentStep={3}
        embedded={isEmbedded}
        inModal={isStandalone || inModal}
        heading={
          isStandalone || inModal ? undefined : t('onboarding.preferences.heading')
        }
        description={
          isStandalone || inModal
            ? undefined
            : t('onboarding.preferences.description')
        }
        status="editing"
        errorMessage={loadError ?? null}
        actions={
          <>
            {backControl}
            <Button
              type="submit"
              size={isStandalone ? 'md' : 'lg'}
              disabled={!selected || pending}
              isLoading={pending}
              loadingText={t('onboarding.preferences.saving')}
              className={isStandalone ? 'min-w-[160px]' : 'min-w-[160px]'}
            >
              {isStandalone
                ? t('onboarding.preferences.savePreferences')
                : t('onboarding.common.saveAndNext')}
            </Button>
          </>
        }
      >
        <CareerCardGroup
          label={t('onboarding.preferences.groupAria')}
          className="grid grid-cols-1 gap-3 lg:grid-cols-2"
        >
          {preferenceOptions.map((option) => (
            <CareerCard
              key={option.value}
              title={option.title}
              rationale={option.description}
              selected={selected === option.value}
              disabled={pending}
              onSelect={() => setSelected(option.value)}
            />
          ))}
        </CareerCardGroup>

        {!selected && (
          <p className="text-body-sm text-text-secondary">
            {t('onboarding.preferences.chooseOnePrompt')}
          </p>
        )}

        {apiError && (
          <Alert variant={toneToAlertVariant(apiError.tone)} role="alert">
            {apiError.message}
          </Alert>
        )}
      </StepFrame>
      {successToast && (
        <Toast
          variant="success"
          position="top-center"
          role="status"
          ariaLive="polite"
          autoDismissMs={4000}
          onDismiss={() => setSuccessToast(null)}
        >
          {successToast}
        </Toast>
      )}
    </form>
  );
}
