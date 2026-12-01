'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  ProfileResponse,
  ProfileSkillDTO,
  UnresolvedSkillCandidateDTO,
  UnresolvedSkillDTO,
} from '@/lib/api/client';
import {
  mappedApiErrorSource,
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
  type M05Invoke,
} from '@/lib/api/error-mapper';
import {
  APPROVED_SKILL_CATALOG_OPTIONS,
  findCatalogSkillOption,
} from '@/lib/skills/catalog-options';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  AlertCircleIcon,
  CheckIcon,
  WarningIcon,
} from '@/components/ui/icons';
import {
  MultiSelectCombobox,
  type MultiSelectOption,
  type MultiSelectSelectedItem,
} from '@/components/ui/multi-select-combobox';
import { toneToAlertVariant } from '@/components/ui/multi-step-form-wrapper';
import { Toast } from '@/components/ui/toast';
import { ToggleSwitch } from '@/components/ui/toggle-switch';
import {
  createTranslator,
  readClientLocale,
  useI18n,
  type Locale,
  type TranslateFn,
} from '@/lib/i18n';
import { StepFrame } from './step-shell';

export const MAX_SKILLS = 100;
export const MAX_SKILL_NAME_CODE_POINTS = 80;

interface SkillEntry {
  key: string;
  label: string;
}

interface QueuedUnresolvedSkill extends UnresolvedSkillDTO {
  /**
   * `'server'` items come from EP-P01/EP-P02 and carry real skill UUIDs confirmed via EP-P05.
   * `'local_catalog'` items come from client-side catalog lookup before save and never invoke EP-P05.
   */
  source: 'server' | 'local_catalog';
  /** True only for an inline custom entry typed by the user; cleared when the user edits/replaces it. */
  clearOnQueryEdit?: boolean;
}

function normalizeUnresolvedQueue(
  items: readonly UnresolvedSkillDTO[] | undefined,
): QueuedUnresolvedSkill[] {
  if (!items || items.length === 0) return [];
  const seen = new Set<string>();
  const ambiguous: QueuedUnresolvedSkill[] = [];
  const unrecognized: QueuedUnresolvedSkill[] = [];
  for (const item of items) {
    const trimmed = item.input.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    const validCandidates = Array.isArray(item.candidates)
      ? item.candidates.filter(
          (c) =>
            c &&
            typeof c.skill_id === 'string' &&
            typeof c.name === 'string' &&
            c.name.trim().length > 0,
        )
      : [];
    if (validCandidates.length > 0) {
      ambiguous.push({
        input: trimmed,
        candidates: validCandidates,
        source: 'server',
      });
    } else {
      unrecognized.push({ input: trimmed, candidates: [], source: 'server' });
    }
  }
  return [...ambiguous, ...unrecognized];
}

export interface SkillsSetupFormProps {
  initialProfile: ProfileResponse | null;
  loadError?: string | null;
  /** Optional catalog options override; defaults to the seeded approved skill catalog. */
  catalogOptions?: readonly MultiSelectOption[];
  /**
   * Optional profession-derived quick-add suggestions; renders nothing extra when empty.
   */
  suggestedSkills?: string[];
  invoke: M05Invoke;
  /** Rendering mode: `'wizard'` (onboarding step) or `'standalone'` (editing on `/career-profile`). */
  mode?: 'wizard' | 'standalone';
  /** Notifies an outer wizard or modal container whenever submission enters or exits pending state. */
  onPendingChange?: (pending: boolean) => void;
  /** Fired whenever EP-P02 commits skills on the server even if unresolved aliases keep the user on this step. */
  onProfileCommitted?: (profile: ProfileResponse) => void;
  /** Optional callback invoked on successful save/continue instead of router navigation. */
  onSuccess?: (profile: ProfileResponse) => void;
  /** Optional callback for the Back action when embedded in a wizard or inline view. */
  onBack?: () => void;
  /** Optional Cancel handler when used in `mode="standalone"`. */
  onCancel?: () => void;
  /** When true, omits the standalone stepper header so an outer shell owns stepper chrome. */
  embedded?: boolean;
  /** When true, right-aligns modal footer actions and omits outer header chrome. */
  inModal?: boolean;
}

/** Returns an inline validation message for a candidate skill name, or `null` when it can be added. */
export function validateNewSkill(
  raw: string,
  existing: string[],
  locale: Locale = readClientLocale(),
  t: TranslateFn = createTranslator(locale),
): string | null {
  const name = raw.trim();
  if (!name) return t('onboarding.skills.enterSkillNameError');
  if (Array.from(name).length > MAX_SKILL_NAME_CODE_POINTS) {
    return t('onboarding.skills.skillNameMaxError', {
      max: MAX_SKILL_NAME_CODE_POINTS,
    });
  }
  if (existing.length >= MAX_SKILLS) {
    return t('onboarding.skills.maxSkillsError', { max: MAX_SKILLS });
  }
  if (existing.some((s) => s.trim().toLowerCase() === name.toLowerCase())) {
    return t('onboarding.skills.duplicateSkillError');
  }
  return null;
}

function hydrateValidEntries(existing: ProfileSkillDTO[]): SkillEntry[] {
  const seen = new Set<string>();
  const entries: SkillEntry[] = [];
  for (const skill of existing) {
    const label = skill.name.trim();
    const key = label.toLowerCase();
    if (label && !seen.has(key)) {
      seen.add(key);
      entries.push({ key, label });
    }
  }
  return entries;
}

function findCatalogSubstringCandidates(
  rawInput: string,
  options: readonly MultiSelectOption[],
): UnresolvedSkillCandidateDTO[] {
  const q = rawInput.trim().toLowerCase();
  if (q.length < 2) return [];
  const matches: UnresolvedSkillCandidateDTO[] = [];
  for (const opt of options) {
    const label = opt.label.trim();
    const labelLower = label.toLowerCase();
    const keywordMatch =
      opt.keywords?.some((kw) => kw.trim().toLowerCase().includes(q)) ?? false;
    if (labelLower.includes(q) || keywordMatch) {
      matches.push({ skill_id: opt.id, name: label });
    }
  }
  return matches.slice(0, 5);
}

const CANDIDATE_PILL_CLASS =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 shadow-2xs transition-colors hover:border-teal-300 hover:bg-teal-100 hover:text-teal-900 active:bg-teal-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring dark:border-teal-500/35 dark:bg-teal-500/15 dark:text-teal-200 dark:hover:border-teal-400/50 dark:hover:bg-teal-500/25 dark:hover:text-teal-100 dark:active:bg-teal-500/30 disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

/**
 * Screen 08 (`/onboarding`, Step 2 of 5) and standalone/modal skills editor (`/career-profile`).
 * Uses `MultiSelectCombobox` over the approved skill catalog with immediate local catalog
 * matching for custom entries. Unrecognized entries are never added to the chip list and
 * instead display a concise inline message; EP-P05 (`interpretSkillAlias`) is invoked
 * strictly when confirming a server-returned candidate with its real skill UUID.
 */
export function SkillsSetupForm({
  initialProfile,
  loadError,
  catalogOptions = APPROVED_SKILL_CATALOG_OPTIONS,
  suggestedSkills = [],
  invoke,
  mode = 'wizard',
  onPendingChange,
  onProfileCommitted,
  onSuccess,
  onBack,
  onCancel,
  embedded = false,
  inModal = false,
}: SkillsSetupFormProps) {
  const { locale, messages, t } = useI18n();
  const isStandalone = mode === 'standalone';
  const isEmbedded = embedded || isStandalone || inModal;
  const router = useRouter();
  const fieldId = useId();
  const inputId = `${fieldId}-skill-input`;
  const errorId = `${fieldId}-skill-error`;

  const [entries, setEntries] = useState<SkillEntry[]>(() =>
    hydrateValidEntries(initialProfile?.existing_skills ?? []),
  );
  const [none, setNone] = useState<boolean>(
    () =>
      Boolean(initialProfile?.existing_skills_none) &&
      (initialProfile?.existing_skills.length ?? 0) === 0,
  );
  const [unresolvedQueue, setUnresolvedQueue] = useState<
    QueuedUnresolvedSkill[]
  >(() => normalizeUnresolvedQueue(initialProfile?.unresolved_skills));
  const currentUnresolved = unresolvedQueue[0] ?? null;
  const ambiguousPrompt =
    currentUnresolved && currentUnresolved.candidates.length > 0
      ? currentUnresolved
      : null;
  const unrecognizedSkill =
    currentUnresolved && currentUnresolved.candidates.length === 0
      ? currentUnresolved.input
      : null;
  const [draftError, setDraftError] = useState<string | null>(null);
  const [notice, setNotice] = useState<
    | { type: 'removed'; label: string }
    | { type: 'added'; label: string }
    | { type: 'saved_alias'; input: string }
    | null
  >(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [apiErrorSource, setApiErrorSource] = useState<ApiErrorSource | null>(
    null,
  );
  const apiError = resolveApiError(apiErrorSource, { locale, messages });

  useEffect(() => {
    onPendingChange?.(pending);
    return () => {
      onPendingChange?.(false);
    };
  }, [pending, onPendingChange]);

  const entriesRef = useRef<SkillEntry[]>(entries);
  const noneRef = useRef<boolean>(none);
  const saveRequestTokenRef = useRef(0);

  function commitEntries(next: SkillEntry[]) {
    entriesRef.current = next;
    setEntries(next);
  }

  function appendValidSkill(canonicalLabel: string): boolean {
    const trimmed = canonicalLabel.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed) return false;
    if (entriesRef.current.some((e) => e.key === key)) return true;
    if (entriesRef.current.length >= MAX_SKILLS) {
      setDraftError(
        t('onboarding.skills.maxSkillsError', { max: MAX_SKILLS }),
      );
      return false;
    }
    commitEntries([...entriesRef.current, { key, label: trimmed }]);
    return true;
  }

  function enqueueUnresolvedHead(item: QueuedUnresolvedSkill) {
    const trimmed = item.input.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    setUnresolvedQueue((prev) => [
      {
        input: trimmed,
        candidates: item.candidates,
        source: item.source,
        clearOnQueryEdit: item.clearOnQueryEdit,
      },
      ...prev.filter((existing) => existing.input.trim().toLowerCase() !== key),
    ]);
  }

  function shiftUnresolvedHead() {
    setUnresolvedQueue((prev) => prev.slice(1));
  }

  function clearInlineUnrecognizedWarning() {
    setUnresolvedQueue((prev) =>
      prev.filter(
        (item) => !(item.candidates.length === 0 && item.clearOnQueryEdit),
      ),
    );
  }

  const canSubmit = !pending && !loadError && (none || entries.length > 0);

  const selectedItems = useMemo<MultiSelectSelectedItem[]>(
    () =>
      entries.map((entry) => ({
        id: entry.key,
        label: entry.label,
        tone: 'default',
      })),
    [entries],
  );

  const availableSuggestions = suggestedSkills.filter(
    (s) =>
      s.trim().length > 0 &&
      !entries.some((e) => e.key === s.trim().toLowerCase()),
  );

  function addCatalogSkill(option: MultiSelectOption): boolean {
    const trimmedLabel = option.label.trim();
    const existingLabels = entriesRef.current.map((e) => e.label);
    const error = validateNewSkill(trimmedLabel, existingLabels, locale, t);
    if (error) {
      setDraftError(error);
      return false;
    }
    setDraftError(null);
    clearInlineUnrecognizedWarning();
    setNotice(null);
    setApiErrorSource(null);
    noneRef.current = false;
    setNone(false);
    commitEntries([
      ...entriesRef.current,
      {
        key: trimmedLabel.toLowerCase(),
        label: trimmedLabel,
      },
    ]);
    return true;
  }

  function handleCreateCustom(rawValue: string): boolean {
    const trimmed = rawValue.trim();
    const matchedCatalog = findCatalogSkillOption(trimmed, catalogOptions);
    if (matchedCatalog) {
      return addCatalogSkill(matchedCatalog);
    }

    const existingLabels = entriesRef.current.map((e) => e.label);
    const error = validateNewSkill(trimmed, existingLabels, locale, t);
    if (error) {
      setDraftError(error);
      return false;
    }

    setDraftError(null);
    clearInlineUnrecognizedWarning();
    setNotice(null);
    setApiErrorSource(null);
    noneRef.current = false;
    setNone(false);

    // Resolve non-exact custom entries locally against the approved catalog without
    // calling EP-P05 with an empty UUID or mutating saved profile state prematurely.
    const localCandidates = findCatalogSubstringCandidates(
      trimmed,
      catalogOptions,
    );
    enqueueUnresolvedHead({
      input: trimmed,
      candidates: localCandidates,
      source: 'local_catalog',
      clearOnQueryEdit: localCandidates.length === 0,
    });
    return true;
  }

  function removeEntry(key: string) {
    const target = key.trim().toLowerCase();
    const removed = entriesRef.current.find((e) => e.key === target);
    commitEntries(entriesRef.current.filter((e) => e.key !== target));
    setDraftError(null);
    setApiErrorSource(null);
    setNotice(removed ? { type: 'removed', label: removed.label } : null);
  }

  function changeNone(next: boolean) {
    saveRequestTokenRef.current += 1;
    noneRef.current = next;
    setNone(next);
    setDraftError(null);
    setUnresolvedQueue([]);
    setNotice(null);
    setApiErrorSource(null);
    if (next) {
      commitEntries([]); // None clears pills and creates no artificial skills (R07)
    }
  }

  async function resolveAlias(
    inputLabel: string,
    skillId: string,
    candidateName: string,
    source: 'server' | 'local_catalog',
  ) {
    const candidateKey = candidateName.trim().toLowerCase();
    if (
      !entriesRef.current.some((e) => e.key === candidateKey) &&
      entriesRef.current.length >= MAX_SKILLS
    ) {
      setDraftError(
        t('onboarding.skills.maxSkillsError', { max: MAX_SKILLS }),
      );
      return;
    }

    setApiErrorSource(null);
    setDraftError(null);

    if (source === 'local_catalog') {
      if (!appendValidSkill(candidateName)) {
        return;
      }
      const resolvedKey = inputLabel.trim().toLowerCase();
      setUnresolvedQueue((prev) =>
        prev.filter((item) => item.input.trim().toLowerCase() !== resolvedKey),
      );
      setNotice({ type: 'added', label: candidateName });
      return;
    }

    setPending(true);
    let result: Awaited<ReturnType<typeof invoke<'interpretSkillAlias'>>>;
    try {
      result = await invoke('interpretSkillAlias', {
        input: inputLabel,
        skill_id: skillId,
      });
    } catch (err) {
      setPending(false);
      setApiErrorSource(rawApiError(err));
      return;
    }
    setPending(false);
    if (!result.ok) {
      setApiErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    if (!appendValidSkill(candidateName)) {
      return;
    }
    const resolvedKey = inputLabel.trim().toLowerCase();
    setUnresolvedQueue((prev) =>
      prev.filter((item) => item.input.trim().toLowerCase() !== resolvedKey),
    );
    setNotice({ type: 'saved_alias', input: inputLabel });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    setPending(true);
    setApiErrorSource(null);
    const requestToken = ++saveRequestTokenRef.current;
    const namesToSave = entries.map((e) => e.label);
    let result: Awaited<ReturnType<typeof invoke<'updateSkills'>>>;
    try {
      result = await invoke(
        'updateSkills',
        none ? { none: true } : { names: namesToSave },
      );
    } catch (err) {
      if (saveRequestTokenRef.current !== requestToken) return;
      setPending(false);
      setApiErrorSource(rawApiError(err));
      return;
    }
    if (saveRequestTokenRef.current !== requestToken) return;
    if (!result.ok) {
      setPending(false);
      setApiErrorSource(mappedApiErrorSource(result.error));
      return;
    }
    const pendingAliases = normalizeUnresolvedQueue(
      result.data.unresolved_skills,
    );
    if (pendingAliases.length > 0) {
      commitEntries(hydrateValidEntries(result.data.existing_skills));
      setUnresolvedQueue(pendingAliases);
      noneRef.current = false;
      setNone(false);
      onProfileCommitted?.(result.data);
      setPending(false);
      return;
    }
    if (onSuccess) {
      setPending(false);
      onSuccess(result.data);
      return;
    }
    if (isStandalone) {
      commitEntries(hydrateValidEntries(result.data.existing_skills));
      const nextNone =
        Boolean(result.data.existing_skills_none) &&
        result.data.existing_skills.length === 0;
      noneRef.current = nextNone;
      setNone(nextNone);
      setPending(false);
      setSuccessToast(t('onboarding.skills.skillsUpdatedToast'));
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
        currentStep={2}
        embedded={isEmbedded}
        inModal={isStandalone || inModal}
        heading={isStandalone || inModal ? undefined : t('onboarding.skills.heading')}
        description={
          isStandalone || inModal
            ? undefined
            : t('onboarding.skills.description')
        }
        status="editing"
        errorMessage={loadError ?? null}
        actions={
          <>
            {backControl}
            <Button
              type="submit"
              size={isStandalone ? 'md' : 'lg'}
              disabled={!canSubmit}
              isLoading={pending}
              loadingText={t('onboarding.skills.savingSkills')}
              className={isStandalone ? 'min-w-[140px]' : 'min-w-[176px]'}
            >
              {isStandalone
                ? t('onboarding.skills.saveSkills')
                : t('onboarding.common.saveAndNext')}
            </Button>
          </>
        }
      >
        <ToggleSwitch
          checked={none}
          onCheckedChange={changeNone}
          label={t('onboarding.skills.noneToggleLabel')}
          description={t('onboarding.skills.noneToggleDescription')}
          disabled={pending}
        />

        {!none && (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <div className="flex items-baseline">
                  <label htmlFor={inputId} className="text-label-lg text-text-primary">
                    {t('onboarding.skills.addSkillLabel')}
                  </label>
                  <span aria-hidden="true" className="ml-0.5 font-medium text-text-danger">
                    *
                  </span>
                </div>
                <span className="text-caption text-text-secondary">
                  {t('onboarding.skills.addAtLeastOneHint')}
                </span>
              </div>

              <MultiSelectCombobox
                id={inputId}
                options={catalogOptions}
                selected={selectedItems}
                onSelectOption={addCatalogSkill}
                onCreateCustom={handleCreateCustom}
                onRemove={removeEntry}
                onQueryChange={(q) => {
                  setDraftError(null);
                  if (q.trim().length > 0) {
                    clearInlineUnrecognizedWarning();
                  }
                }}
                placeholder={t('onboarding.skills.comboboxPlaceholder')}
                secondaryPlaceholder={t('onboarding.skills.comboboxSecondaryPlaceholder')}
                disabled={pending}
                selectedListAriaLabel={t('onboarding.skills.selectedListAria')}
                listboxAriaLabel={t('onboarding.skills.listboxAria')}
                emptyMessage={t('onboarding.skills.emptyMessage')}
                openOnFocus={false}
                ariaDescribedBy={draftError ? errorId : undefined}
                ariaInvalid={Boolean(draftError)}
                allowCustom
              />

              {draftError && (
                <p
                  id={errorId}
                  role="alert"
                  className="flex items-center gap-1.5 text-caption leading-snug text-text-danger"
                >
                  <AlertCircleIcon className="h-3.5 w-3.5 shrink-0" />
                  <span dir="auto">{draftError}</span>
                </p>
              )}

              {unrecognizedSkill && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-2 rounded-lg border border-feedback-warning-border bg-feedback-warning-background px-3 py-2 text-caption font-medium leading-snug text-feedback-warning-text"
                >
                  <span className="flex items-center gap-2">
                    <WarningIcon className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span dir="auto">
                      {t('onboarding.skills.unrecognizedSkill', {
                        skill: unrecognizedSkill,
                      })}
                    </span>
                  </span>
                  {unresolvedQueue.length > 1 && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={shiftUnresolvedHead}
                      className="cursor-pointer rounded-md px-2 py-0.5 text-caption font-medium text-text-secondary transition-colors hover:bg-black/5 hover:text-text-primary"
                    >
                      {t('onboarding.skills.dismiss')}
                    </button>
                  )}
                </div>
              )}

              {ambiguousPrompt && (
                <section
                  aria-label={t('onboarding.skills.clarificationAria')}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-feedback-warning-border bg-feedback-warning-background px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-caption font-medium text-feedback-warning-text">
                      {t('onboarding.skills.forInputPrefix', {
                        input: ambiguousPrompt.input,
                      })}
                    </span>
                    {ambiguousPrompt.candidates.map((candidate) => (
                      <button
                        key={candidate.skill_id}
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          resolveAlias(
                            ambiguousPrompt.input,
                            candidate.skill_id,
                            candidate.name,
                            ambiguousPrompt.source,
                          )
                        }
                        className={CANDIDATE_PILL_CLASS}
                      >
                        <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{candidate.name}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={shiftUnresolvedHead}
                    className="cursor-pointer rounded-md px-2 py-1 text-caption font-medium text-text-secondary transition-colors hover:bg-black/5 hover:text-text-primary"
                  >
                    {t('onboarding.skills.dismiss')}
                  </button>
                </section>
              )}
            </div>

            {availableSuggestions.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-caption text-text-muted">
                  {t('onboarding.skills.suggestedSkillsHeading')}
                </p>
                <ul
                  aria-label={t('onboarding.skills.suggestedSkillsHeading')}
                  className="flex flex-wrap gap-2"
                >
                  {availableSuggestions.map((suggestion) => (
                    <li key={suggestion}>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleCreateCustom(suggestion)}
                        className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-border-default bg-surface-subtle px-3 text-caption font-medium text-text-secondary transition-colors duration-(--duration-fast) ease-standard motion-reduce:transition-none hover:border-border-focus hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:text-text-disabled"
                      >
                        + {suggestion}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        <p role="status" aria-live="polite" className="text-caption text-text-secondary empty:hidden">
          {notice
            ? notice.type === 'removed'
              ? t('onboarding.skills.removedNotice', { label: notice.label })
              : notice.type === 'added'
                ? t('onboarding.skills.addedNotice', { label: notice.label })
                : t('onboarding.skills.savedAliasNotice', { input: notice.input })
            : null}
        </p>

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
