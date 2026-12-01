'use client';

import type { KeyboardEvent } from 'react';
import { cn } from './cn';
import { CloseIcon } from './icons';
import type { ProfileSkillDTO } from '@/lib/api/client';
import { useI18n } from '@/lib/i18n';

export const PROFICIENCY_LEVELS = [
  'beginner',
  'intermediate',
  'advanced',
  'expert',
] as const;
export type Proficiency = (typeof PROFICIENCY_LEVELS)[number];

const LEARNING_STATE_KEY = {
  not_started: 'ui.skillCard.learningStateNotStarted',
  learning: 'ui.skillCard.learningStateLearning',
  practicing: 'ui.skillCard.learningStatePracticing',
  proficient: 'ui.skillCard.learningStateProficient',
} as const satisfies Record<ProfileSkillDTO['learning_state'], string>;

const PROFICIENCY_KEY = {
  beginner: 'ui.skillCard.proficiencyBeginner',
  intermediate: 'ui.skillCard.proficiencyIntermediate',
  advanced: 'ui.skillCard.proficiencyAdvanced',
  expert: 'ui.skillCard.proficiencyExpert',
} as const satisfies Record<Proficiency, string>;

export type SkillCardVariant = 'card' | 'pill';

interface SkillCardBaseProps {
  name: string;
  /** Raw text the user typed when it differs from the canonical `name` (alias badge). */
  aliasInput?: string | null;
  /** `false` flags an unresolved alias that needs clarification. */
  aliasResolved?: boolean;
  learningState?: ProfileSkillDTO['learning_state'];
  onRemove?: () => void;
  disabled?: boolean;
  className?: string;
}

export type SkillCardProps =
  | (SkillCardBaseProps & {
      /** Layout variant: `'card'` (default, full row). */
      variant?: 'card';
      /** Optional proficiency; selector renders only when `onProficiencyChange` is provided. */
      proficiency?: Proficiency;
      onProficiencyChange?: (next: Proficiency) => void;
    })
  | (SkillCardBaseProps & {
      /** Layout variant: `'pill'` (compact wrapping chip, display-and-remove only). */
      variant: 'pill';
      proficiency?: never;
      onProficiencyChange?: never;
    });

/**
 * Component #14 `SkillCard` (`profile_skill` variant).
 * The backend `EP-P02` contract stores skill names only, so `proficiency` is a purely presentational
 * opt-in and screens must not offer it as persisted data until a contract field exists.
 */
export function SkillCard({
  name,
  variant = 'card',
  aliasInput,
  aliasResolved = true,
  learningState,
  proficiency,
  onProficiencyChange,
  onRemove,
  disabled = false,
  className,
}: SkillCardProps) {
  const { t } = useI18n();
  const showAlias =
    typeof aliasInput === 'string' &&
    aliasInput.trim() !== '' &&
    aliasInput.trim().toLowerCase() !== name.trim().toLowerCase();

  const onRemoveKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === 'Backspace' || e.key === 'Delete') && onRemove && !disabled) {
      e.preventDefault();
      onRemove();
    }
  };

  if (variant === 'pill') {
    return (
      <li
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border border-teal-500 bg-teal-500/15 py-1.5 pl-3.5 text-label font-medium text-text-brand shadow-xs',
          'transition-colors duration-(--duration-fast) ease-standard motion-reduce:transition-none hover:bg-teal-500/20',
          onRemove ? 'pr-1.5' : 'pr-3.5',
          !aliasResolved &&
            'border-feedback-warning-border bg-feedback-warning-background text-feedback-warning-text',
          className,
        )}
      >
        <span dir="auto" className="leading-snug">
          {name}
        </span>
        {showAlias && (
          <span className="text-caption font-normal text-text-secondary">
            ({aliasInput})
          </span>
        )}
        {!aliasResolved && (
          <span className="text-caption font-normal text-feedback-warning-text">
            · {t('ui.skillCard.needsClarification')}
          </span>
        )}
        {onRemove && (
          <button
            type="button"
            aria-label={t('ui.skillCard.removePillAria', { name })}
            disabled={disabled}
            onClick={onRemove}
            onKeyDown={onRemoveKey}
            className="relative inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-text-brand transition-colors duration-(--duration-fast) ease-standard motion-reduce:transition-none hover:bg-teal-500/20 hover:text-text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:text-text-disabled after:absolute after:left-1/2 after:top-1/2 after:h-11 after:w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']"
          >
            <CloseIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </li>
    );
  }

  return (
    <li
      className={cn(
        'flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-border-default bg-surface-default px-3 py-2 shadow-xs',
        className,
      )}
    >
      <span dir="auto" className="text-label-lg text-text-primary">
        {name}
      </span>
      {showAlias && (
        <span className="inline-flex items-center rounded-full border border-border-default bg-surface-sunken px-2 py-1 text-caption leading-none text-text-secondary">
          {t('ui.skillCard.aliasPrefix', { alias: aliasInput ?? '' })}
        </span>
      )}
      {!aliasResolved && (
        <span className="inline-flex items-center rounded-full border border-feedback-warning-border bg-feedback-warning-background px-2 py-1 text-caption leading-none text-feedback-warning-text">
          {t('ui.skillCard.needsClarification')}
        </span>
      )}
      {learningState && (
        <span className="inline-flex items-center rounded-full border border-border-default px-2 py-1 text-caption leading-none text-text-secondary">
          {t(LEARNING_STATE_KEY[learningState])}
        </span>
      )}

      <div className="ml-auto flex items-center gap-2">
        {onProficiencyChange && (
          <select
            aria-label={t('ui.skillCard.proficiencyAria', { name })}
            value={proficiency ?? ''}
            disabled={disabled}
            onChange={(e) => onProficiencyChange(e.target.value as Proficiency)}
            className="min-h-11 rounded-md border border-border-default bg-surface-default px-2 text-body-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-focus-ring disabled:cursor-not-allowed disabled:bg-surface-disabled"
          >
            <option value="" disabled>
              {t('ui.skillCard.selectProficiency')}
            </option>
            {PROFICIENCY_LEVELS.map((level) => (
              <option key={level} value={level}>
                {t(PROFICIENCY_KEY[level])}
              </option>
            ))}
          </select>
        )}
        {onRemove && (
          <button
            type="button"
            aria-label={t('ui.skillCard.removeSkillAria', { name })}
            disabled={disabled}
            onClick={onRemove}
            onKeyDown={onRemoveKey}
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-text-secondary hover:text-text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:text-text-disabled"
          >
            <CloseIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}
