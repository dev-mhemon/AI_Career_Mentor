'use client';

import type { FormEvent, ReactNode, SVGProps } from 'react';
import Link from 'next/link';
import type { CareerGoalResponse } from '@/lib/api/client';
import { formatDate, formatNumber, useI18n, type Locale } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { GoalStatusBadge } from '@/components/ui/career-card';
import { cn } from '@/components/ui/cn';
import { AlertCircleIcon, CompassIcon, LockIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import {
  GOAL_TEXT_MAX,
  codePointLength,
} from '@/components/onboarding/goal-setup-form';
import {
  RoadmapGenerateHandoff,
  type RoadmapGenerateHandoffProps,
} from '@/components/roadmap/roadmap-generate-handoff';

function ArrowRightIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon="arrow-right"
      className={cn('block shrink-0', className)}
      {...props}
    >
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

function BanIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon="ban"
      className={cn('block shrink-0', className)}
      {...props}
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m4.9 4.9 14.2 14.2" />
    </svg>
  );
}

const discontinueButtonClass =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-slate-600 shadow-2xs transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400';

function ShieldCheckIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('block shrink-0', className)}
      {...props}
    >
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SignalBarsIcon({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn('block shrink-0', className)}
      {...props}
    >
      <path d="M4 20v-4" />
      <path d="M10 20v-9" />
      <path d="M16 20v-14" />
      <path d="M22 20V4" />
    </svg>
  );
}

function formatArchivedDate(
  goal: CareerGoalResponse & { discontinued_at?: string | null },
  locale: Locale,
): string | null {
  const raw = goal.discontinued_at;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatDate(parsed, locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface CareerGoalItemProps {
  goal: CareerGoalResponse & { discontinued_at?: string | null };
  editing: boolean;
  editable: boolean;
  editText: string;
  editTouched: boolean;
  editError: string | null;
  pending: boolean;
  onEditTextChange: (value: string) => void;
  onEditBlur: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (event: FormEvent<HTMLFormElement>) => void;
  onReviewOrClarify: () => void;
  onDiscontinue: () => void;
  generateHandoffProps?: Omit<
    RoadmapGenerateHandoffProps,
    'renderLayout' | 'buttonSize'
  >;
  generateHandoff?: ReactNode;
}

/**
 * Presentational goal card for Screen 14 (`/career-profile`).
 * Clearly distinguishes the user's stated career goal from its mapped canonical roadmap & level:
 * - Action-needed (`awaiting_confirmation` / `clarifying`): warm amber accent + `Suggested roadmap:` + `Level:`
 * - Active (`confirmed`): teal accent + `Roadmap:` + `Level:`
 * - Archived (`discontinued`): compact muted slate archive card with preserved-evidence footer
 */
export function CareerGoalItem({
  goal,
  editing,
  editable,
  editText,
  editTouched,
  editError,
  pending,
  onEditTextChange,
  onEditBlur,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onReviewOrClarify,
  onDiscontinue,
  generateHandoffProps,
  generateHandoff,
}: CareerGoalItemProps) {
  const { locale, t } = useI18n();
  const isDiscontinued = goal.status === 'discontinued';
  const isConfirmed = goal.status === 'confirmed';
  const isActionNeeded =
    goal.status === 'awaiting_confirmation' || goal.status === 'clarifying';
  const levelText = goal.target_level ?? goal.suggested_level;
  const localizedLevel =
    levelText === 'junior'
      ? t('careerGoals.item.levels.junior')
      : levelText === 'mid'
        ? t('careerGoals.item.levels.mid')
        : levelText === 'senior'
          ? t('careerGoals.item.levels.senior')
          : null;
  const roadmapLabel = isActionNeeded
    ? t('careerGoals.item.suggestedRoadmap')
    : t('careerGoals.item.roadmap');
  const levelLabel = t('careerGoals.item.levelLabel');
  const archivedDate = isDiscontinued ? formatArchivedDate(goal, locale) : null;

  if (isDiscontinued) {
    return (
      <li className="group overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/70 transition-colors duration-150 hover:border-slate-300/80 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700">
        <div className="px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p
                dir="auto"
                className="text-[15.5px] font-semibold leading-snug tracking-[-0.01em] text-text-secondary [overflow-wrap:anywhere]"
              >
                {goal.goal_text}
              </p>
              <GoalStatusBadge status={goal.status} />
            </div>

            {archivedDate && (
              <span className="shrink-0 text-[12px] leading-none tabular-nums text-text-muted">
                {t('careerGoals.item.archivedOn', { date: archivedDate })}
              </span>
            )}
          </div>

          {(goal.proposed_role || localizedLevel) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="sr-only">
                {goal.proposed_role
                  ? `${roadmapLabel}: ${goal.proposed_role.name}`
                  : ''}
                {goal.proposed_role && localizedLevel ? ' · ' : ''}
                {localizedLevel ? `${levelLabel}: ${localizedLevel}` : ''}
              </span>
              {goal.proposed_role && (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200/90 bg-white/80 px-2.5 py-1 text-[12px] leading-none font-medium text-text-secondary dark:border-slate-700 dark:bg-slate-800/70"
                >
                  <CompassIcon className="block h-3.5 w-3.5 shrink-0 text-text-muted" />
                  <span className="font-normal text-text-muted">
                    {roadmapLabel}:
                  </span>
                  <span>{goal.proposed_role.name}</span>
                </span>
              )}
              {localizedLevel && (
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200/90 bg-white/80 px-2.5 py-1 text-[12px] leading-none font-medium text-text-secondary dark:border-slate-700 dark:bg-slate-800/70"
                >
                  <SignalBarsIcon className="block h-3.5 w-3.5 shrink-0 text-text-muted" />
                  <span className="font-normal text-text-muted">
                    {levelLabel}:
                  </span>
                  <span>{localizedLevel}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200/70 bg-slate-100/50 px-4 py-2.5 sm:px-5 dark:border-slate-800/80 dark:bg-slate-900/80">
          <p className="inline-flex items-center gap-2 text-[12px] leading-none text-text-secondary">
            <ShieldCheckIcon className="block h-3.5 w-3.5 shrink-0 text-teal-600/80 dark:text-teal-400/80" />
            <span>{t('careerGoals.item.preservedEvidence')}</span>
          </p>
        </div>
      </li>
    );
  }

  const cardClassName = isActionNeeded
    ? 'group overflow-hidden rounded-xl border border-amber-200/90 border-l-4 border-l-amber-400 bg-gradient-to-r from-amber-50/50 via-white to-white shadow-xs transition-all duration-150 hover:border-amber-300 hover:shadow-sm dark:border-amber-800/70 dark:from-amber-950/20 dark:via-slate-900 dark:to-slate-900'
    : 'group overflow-hidden rounded-xl border border-teal-200/80 border-l-4 border-l-teal-600 bg-white shadow-xs transition-all duration-150 hover:border-teal-300 hover:shadow-sm dark:border-teal-800/70 dark:bg-slate-900';

  return (
    <li className={cardClassName}>
      {/* Card Primary Content */}
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-text-muted">
              {t('careerGoals.item.careerGoalOverline')}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <p
                dir="auto"
                className="text-[18px] font-bold leading-snug tracking-[-0.015em] text-text-primary [overflow-wrap:anywhere]"
              >
                {goal.goal_text}
              </p>
              <GoalStatusBadge status={goal.status} />
            </div>

            {(goal.proposed_role || localizedLevel) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="sr-only">
                  {goal.proposed_role
                    ? `${roadmapLabel}: ${goal.proposed_role.name}`
                    : ''}
                  {goal.proposed_role && localizedLevel ? ' · ' : ''}
                  {localizedLevel ? `${levelLabel}: ${localizedLevel}` : ''}
                </span>
                {goal.proposed_role && (
                  <span
                    aria-hidden="true"
                    className={
                      isConfirmed
                        ? 'inline-flex items-center justify-center gap-1.5 rounded-md border border-teal-200/80 bg-teal-50/70 px-2.5 py-1 text-[12.5px] leading-none font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'inline-flex items-center justify-center gap-1.5 rounded-md border border-amber-200/90 bg-amber-50/80 px-2.5 py-1 text-[12.5px] leading-none font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                    }
                  >
                    <CompassIcon
                      className={
                        isConfirmed
                          ? 'block h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-300'
                          : 'block h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300'
                      }
                    />
                    <span className="font-normal opacity-80">
                      {roadmapLabel}:
                    </span>
                    <span>{goal.proposed_role.name}</span>
                  </span>
                )}
                {localizedLevel && (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border-default bg-surface-subtle px-2.5 py-1 text-[12.5px] leading-none font-semibold text-text-primary"
                  >
                    <SignalBarsIcon className="block h-3.5 w-3.5 shrink-0 text-text-muted" />
                    <span className="font-normal text-text-secondary">
                      {levelLabel}:
                    </span>
                    <span>{localizedLevel}</span>
                  </span>
                )}
              </div>
            )}

            {isActionNeeded && !editing && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 text-[12.5px] leading-none font-medium text-amber-800 dark:text-amber-300">
                <AlertCircleIcon className="block h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {goal.status === 'clarifying'
                    ? t('careerGoals.item.actionNeededClarifying')
                    : t('careerGoals.item.actionNeededConfirm')}
                </span>
              </p>
            )}
          </div>
        </div>

        {editing && editable && (
          <form
            onSubmit={onSaveEdit}
            noValidate
            className="mt-4 flex flex-col gap-2.5 rounded-lg border border-border-default bg-surface-subtle p-4"
          >
            <Input
              variant="textarea"
              label={t('careerGoals.item.editGoalLabel')}
              rows={3}
              value={editText}
              readOnly={pending}
              error={editTouched && editError ? editError : undefined}
              onChange={(e) => onEditTextChange(e.target.value)}
              onBlur={onEditBlur}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                aria-live="polite"
                className="font-mono text-caption tabular-nums text-text-secondary"
              >
                {t('careerGoals.item.characterCount', {
                  count: formatNumber(codePointLength(editText.trim()), locale),
                  max: formatNumber(GOAL_TEXT_MAX, locale),
                })}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  onClick={onCancelEdit}
                >
                  {t('careerGoals.item.cancel')}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  isLoading={pending}
                  loadingText={t('careerGoals.item.saving')}
                >
                  {t('careerGoals.item.saveGoal')}
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Card Footer Band: Immutability Notice / Status Guidance + Actions */}
      {!editing && isConfirmed && (() => {
        const renderConfirmedFooter = (
          primaryCta: ReactNode,
          statusSlot: ReactNode | null = null,
          disableDiscontinue = false,
        ) => (
          <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:px-6 dark:border-slate-800/80 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs leading-none text-slate-500 dark:text-slate-400">
                <LockIcon className="block h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                <p className="leading-none">
                  {t('careerGoals.item.confirmedImmutableNotice')}
                </p>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={pending || disableDiscontinue}
                  onClick={onDiscontinue}
                  aria-label={t('careerGoals.item.discontinueGoalAria', {
                    goal: goal.goal_text,
                  })}
                  className={discontinueButtonClass}
                >
                  <BanIcon className="block h-4 w-4 shrink-0" />
                  <span>{t('careerGoals.item.discontinue')}</span>
                </Button>
                {primaryCta}
              </div>
            </div>
            {statusSlot ? (
              <div
                data-testid="roadmap-handoff-status"
                className="mt-3 flex flex-col gap-3"
              >
                {statusSlot}
              </div>
            ) : null}
          </div>
        );

        if (goal.roadmap_id) {
          return renderConfirmedFooter(
            <Link
              href={`/roadmaps/${encodeURIComponent(goal.roadmap_id)}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-action-primary-background px-3.5 py-2 text-sm font-medium leading-none whitespace-nowrap text-action-primary-foreground transition-colors duration-(--duration-fast) ease-standard hover:bg-action-primary-background-hover active:bg-action-primary-background-active"
            >
              <span>{t('careerGoals.item.viewRoadmap')}</span>
              <ArrowRightIcon className="block h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>,
          );
        }

        if (generateHandoffProps) {
          return (
            <RoadmapGenerateHandoff
              {...generateHandoffProps}
              buttonSize="sm"
              renderLayout={({ trigger, status, isGenerating }) =>
                renderConfirmedFooter(trigger, status, isGenerating)
              }
            />
          );
        }

        return renderConfirmedFooter(null, generateHandoff ?? null);
      })()}

      {!editing && !isConfirmed && (
        <div
          className={
            isActionNeeded
              ? 'flex flex-col gap-3 border-t border-amber-200/70 bg-amber-50/40 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-amber-900/50 dark:bg-amber-950/15'
              : 'flex flex-col gap-3 border-t border-border-subtle bg-surface-subtle px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6'
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={pending}
                onClick={onReviewOrClarify}
              >
                {goal.status === 'clarifying'
                  ? t('careerGoals.item.resumeClarification')
                  : t('careerGoals.item.reviewAndConfirm')}
              </Button>
            )}
            {editable && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={onStartEdit}
              >
                {t('careerGoals.item.editGoalText')}
              </Button>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={onDiscontinue}
            aria-label={t('careerGoals.item.discontinueGoalAria', {
              goal: goal.goal_text,
            })}
            className={cn(discontinueButtonClass, 'self-start sm:self-auto')}
          >
            <BanIcon className="block h-4 w-4 shrink-0" />
            <span>{t('careerGoals.item.discontinue')}</span>
          </Button>
        </div>
      )}
    </li>
  );
}
