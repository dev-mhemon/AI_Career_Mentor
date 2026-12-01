'use client';

import type { ReactNode } from 'react';
import { formatNumber, useI18n } from '@/lib/i18n';
import { cn } from '@/components/ui/cn';
import { CheckCircleIcon, ClockIcon, TargetIcon } from '@/components/ui/icons';
import {
  SkillBadge,
  type SkillBadgeVariant,
} from '@/components/ui/skill-badge';

export type MilestoneStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'archived';

export type MilestoneSkillTag = {
  label: string;
  status?: SkillBadgeVariant;
};

export type MilestoneCardProps = {
  title: string;
  status: MilestoneStatus;
  completedTopics?: number;
  totalTopics: number;
  targetCriteria?: string;
  skills?: readonly MilestoneSkillTag[];
  action?: ReactNode;
  className?: string;
};

type MilestoneMeta = {
  labelKey: `roadmap.milestoneStatuses.${MilestoneStatus}`;
  badgeClass: string;
  renderIcon: () => ReactNode;
};

const MILESTONE_STATUS_META: Record<MilestoneStatus, MilestoneMeta> = {
  pending: {
    labelKey: 'roadmap.milestoneStatuses.pending',
    badgeClass:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    renderIcon: () => <TargetIcon className="h-3.5 w-3.5" />,
  },
  in_progress: {
    labelKey: 'roadmap.milestoneStatuses.in_progress',
    badgeClass:
      'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/80 dark:bg-teal-950/50 dark:text-teal-200',
    renderIcon: () => <ClockIcon className="h-3.5 w-3.5" />,
  },
  completed: {
    labelKey: 'roadmap.milestoneStatuses.completed',
    badgeClass:
      'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-200',
    renderIcon: () => <CheckCircleIcon className="h-3.5 w-3.5" />,
  },
  archived: {
    labelKey: 'roadmap.milestoneStatuses.archived',
    badgeClass:
      'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    renderIcon: () => <TargetIcon className="h-3.5 w-3.5" />,
  },
};

/**
 * Component 18 — `MilestoneCard` (`C09 §2.4`).
 * Displays phase milestone completion state, accessible `<progress>` bar when
 * completion data is known (omitting fabricated zero-progress on archived views),
 * skill tags (`SkillBadge`), target criteria, and encouraging learning copy
 * with zero employment-guarantee or gamified trophy imagery (`PRD §36`).
 */
export function MilestoneCard({
  title,
  status,
  completedTopics,
  totalTopics,
  targetCriteria,
  skills = [],
  action,
  className,
}: MilestoneCardProps) {
  const { locale, t } = useI18n();
  const safeTotal = Math.max(0, totalTopics);
  const showProgress =
    status !== 'archived' && typeof completedTopics === 'number';
  const safeCompleted = showProgress
    ? Math.min(safeTotal, Math.max(0, completedTopics))
    : 0;
  const percent =
    safeTotal === 0
      ? 0
      : Math.min(100, Math.round((safeCompleted / safeTotal) * 100));
  const meta = MILESTONE_STATUS_META[status];
  const formattedCompleted = formatNumber(safeCompleted, locale);
  const formattedTotal = formatNumber(safeTotal, locale);

  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
              meta.badgeClass,
            )}
          >
            {meta.renderIcon()}
            <span>{t(meta.labelKey)}</span>
          </span>
          <h4
            dir="auto"
            className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            {title}
          </h4>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>

      {targetCriteria && (
        <p
          dir="auto"
          className="text-xs leading-relaxed text-slate-600 dark:text-slate-300"
        >
          {targetCriteria}
        </p>
      )}

      {showProgress ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>
              {t('roadmap.milestoneCard.topicsFraction', {
                completed: formattedCompleted,
                total: formattedTotal,
              })}
            </span>
            <span className="font-mono">
              {formatNumber(percent, locale)}%
            </span>
          </div>
          <progress
            value={safeCompleted}
            max={Math.max(1, safeTotal)}
            aria-label={t('roadmap.milestoneCard.progressAria', {
              title,
              completed: formattedCompleted,
              total: formattedTotal,
            })}
            className="h-2 w-full overflow-hidden rounded-full bg-slate-100 accent-teal-600 dark:bg-slate-800"
          />
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {safeTotal === 1
            ? t('roadmap.milestoneCard.archivedSummarySingular', {
                count: formattedTotal,
              })
            : t('roadmap.milestoneCard.archivedSummaryPlural', {
                count: formattedTotal,
              })}
        </p>
      )}

      {skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {skills.map((skill) => (
            <SkillBadge
              key={`${skill.label}-${skill.status ?? 'target'}`}
              label={skill.label}
              status={skill.status ?? 'target'}
            />
          ))}
        </div>
      )}
    </article>
  );
}
