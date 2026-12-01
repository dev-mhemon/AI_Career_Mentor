'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  getAdminUsage,
  type AdminUsageGroupBy,
  type UsageSeriesBucketDTO,
  type UsageSummaryDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import {
  createTranslator,
  formatNumber as formatI18nNumber,
  readClientLocale,
  useI18n,
  type Locale,
  type TranslateFn,
} from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { BarChartIcon, InfoIcon, RefreshCwIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import {
  AdminDataTable,
  type AdminDataTableColumn,
} from './admin-data-table';

const MS_PER_UTC_DAY = 86_400_000;
const DEFAULT_LOOKBACK_DAYS = 7;
const MAX_INCLUSIVE_UTC_DAYS = 366;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type UsageRangePreset =
  | '7d'
  | '14d'
  | '30d'
  | 'this_month'
  | '90d'
  | 'custom';

export type AdminUsageViewProps = {
  accessToken: string;
  initialTodayUtc?: string;
};

export function formatUtcDateString(utcMs: number): string {
  const date = new Date(utcMs);
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseStrictUtcDateMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!ISO_DATE_PATTERN.test(trimmed)) return null;
  const [yStr, mStr, dStr] = trimmed.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

function resolveTodayUtcMs(todayOverride?: string): number {
  const parsed = todayOverride ? parseStrictUtcDateMs(todayOverride) : null;
  if (parsed !== null) return parsed;
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

export function getPresetUtcDateRange(
  preset: Exclude<UsageRangePreset, 'custom'>,
  todayOverride?: string,
): { from: string; to: string } {
  const todayMs = resolveTodayUtcMs(todayOverride);
  const to = formatUtcDateString(todayMs);

  if (preset === 'this_month') {
    const todayDate = new Date(todayMs);
    const firstOfMonthMs = Date.UTC(
      todayDate.getUTCFullYear(),
      todayDate.getUTCMonth(),
      1,
    );
    return { from: formatUtcDateString(firstOfMonthMs), to };
  }

  const days =
    preset === '7d'
      ? 7
      : preset === '14d'
        ? 14
        : preset === '30d'
          ? 30
          : 90;
  const fromMs = todayMs - (days - 1) * MS_PER_UTC_DAY;
  return { from: formatUtcDateString(fromMs), to };
}

export function getDefaultUtcDateRange(todayOverride?: string): {
  from: string;
  to: string;
} {
  const todayMs = resolveTodayUtcMs(todayOverride);
  const fromMs = todayMs - (DEFAULT_LOOKBACK_DAYS - 1) * MS_PER_UTC_DAY;
  return {
    from: formatUtcDateString(fromMs),
    to: formatUtcDateString(todayMs),
  };
}

export function validateUtcDateRange(
  from: string,
  to: string,
  locale: Locale = readClientLocale(),
  t: TranslateFn = createTranslator(locale),
): string | null {
  const fromMs = parseStrictUtcDateMs(from);
  if (fromMs === null) {
    return t('admin.usage.validation.invalidStartDate');
  }
  const toMs = parseStrictUtcDateMs(to);
  if (toMs === null) {
    return t('admin.usage.validation.invalidEndDate');
  }
  if (fromMs > toMs) {
    return t('admin.usage.validation.startAfterEnd');
  }
  const inclusiveDays = Math.round((toMs - fromMs) / MS_PER_UTC_DAY) + 1;
  if (inclusiveDays > MAX_INCLUSIVE_UTC_DAYS) {
    return t('admin.usage.validation.rangeTooLong', {
      maxDays: formatI18nNumber(MAX_INCLUSIVE_UTC_DAYS, locale),
    });
  }
  return null;
}

/**
 * Screen 23 (`/admin`): Admin Dashboard & Usage Telemetry (`C09` §3.5, `R16`, `R30`, `PRD §50–§51`).
 * Defaults to Last 7 Days (inclusive UTC) with quick presets, aggregate counts/cost cards,
 * and `series.buckets` breakdown. Private learner content is strictly excluded.
 */
export function AdminUsageView({
  accessToken,
  initialTodayUtc,
}: AdminUsageViewProps) {
  const { locale, t, messages } = useI18n();

  const formatCount = useCallback(
    (value: number) => formatI18nNumber(value, locale),
    [locale],
  );
  const formatNullableCount = useCallback(
    (value: number | null) =>
      value === null ? '—' : formatI18nNumber(value, locale),
    [locale],
  );
  const formatUsd = useCallback(
    (value: number) =>
      formatI18nNumber(value, locale, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
      }),
    [locale],
  );

  const rangePresetOptions = useMemo(
    () =>
      [
        { value: '7d', label: t('admin.usage.presets.last7Days') },
        { value: '14d', label: t('admin.usage.presets.last14Days') },
        { value: '30d', label: t('admin.usage.presets.last30Days') },
        { value: 'this_month', label: t('admin.usage.presets.thisMonth') },
        { value: '90d', label: t('admin.usage.presets.last90Days') },
        { value: 'custom', label: t('admin.usage.presets.custom') },
      ] as const,
    [t],
  );

  const groupByOptions = useMemo(
    () =>
      [
        { value: 'day', label: t('admin.usage.groupByOptions.day') },
        { value: 'feature', label: t('admin.usage.groupByOptions.feature') },
        { value: 'provider', label: t('admin.usage.groupByOptions.provider') },
      ] as const,
    [t],
  );

  const defaultRange = useMemo(
    () => getDefaultUtcDateRange(initialTodayUtc),
    [initialTodayUtc],
  );

  const [preset, setPreset] = useState<UsageRangePreset>('7d');
  const [fromInput, setFromInput] = useState(defaultRange.from);
  const [toInput, setToInput] = useState(defaultRange.to);
  const [groupByInput, setGroupByInput] = useState<AdminUsageGroupBy>('day');
  const [rangeError, setRangeError] = useState<string | null>(null);

  const [usage, setUsage] = useState<UsageSummaryDTO | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageRefreshing, setUsageRefreshing] = useState(false);
  const [usageErrorSource, setUsageErrorSource] =
    useState<ApiErrorSource | null>(null);
  const usageError =
    resolveApiError(usageErrorSource, { locale, messages })?.message ?? null;

  const usageAbortRef = useRef<AbortController | null>(null);
  const activeQueryRef = useRef<{
    from: string;
    to: string;
    group_by: AdminUsageGroupBy;
  }>({
    from: defaultRange.from,
    to: defaultRange.to,
    group_by: 'day',
  });

  const fetchUsage = useCallback(
    async (
      params: { from: string; to: string; group_by: AdminUsageGroupBy },
      isRefresh: boolean,
    ) => {
      activeQueryRef.current = params;
      usageAbortRef.current?.abort();
      const controller = new AbortController();
      usageAbortRef.current = controller;

      if (isRefresh) {
        setUsageRefreshing(true);
      } else {
        setUsageLoading(true);
      }
      setUsageErrorSource(null);

      try {
        const result = await getAdminUsage(accessToken, params, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setUsage(result);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setUsageErrorSource(rawApiError(err));
      } finally {
        if (!controller.signal.aborted) {
          setUsageLoading(false);
          setUsageRefreshing(false);
        }
      }
    },
    [accessToken],
  );

  // Initial mount / token refresh fetch — preserves active custom range & group_by,
  // aborts any prior interaction request, and cleans up on unmount.
  useEffect(() => {
    let active = true;
    usageAbortRef.current?.abort();
    const controller = new AbortController();
    usageAbortRef.current = controller;
    const query = activeQueryRef.current;

    void getAdminUsage(accessToken, query, { signal: controller.signal })
      .then((res) => {
        if (active && !controller.signal.aborted) {
          setUsage(res);
          setUsageLoading(false);
          setUsageRefreshing(false);
        }
      })
      .catch((err: unknown) => {
        if (active && !controller.signal.aborted) {
          setUsageErrorSource(rawApiError(err));
          setUsageLoading(false);
          setUsageRefreshing(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
      usageAbortRef.current?.abort();
    };
  }, [accessToken]);

  const handleUsageSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const validationMsg = validateUtcDateRange(fromInput, toInput, locale, t);
      if (validationMsg) {
        setRangeError(validationMsg);
        return;
      }
      setRangeError(null);
      void fetchUsage(
        {
          from: fromInput.trim(),
          to: toInput.trim(),
          group_by: groupByInput,
        },
        Boolean(usage),
      );
    },
    [fetchUsage, fromInput, groupByInput, locale, t, toInput, usage],
  );

  const handlePresetChange = useCallback(
    (nextPreset: UsageRangePreset) => {
      setPreset(nextPreset);
      if (nextPreset === 'custom') return;
      const nextRange = getPresetUtcDateRange(nextPreset, initialTodayUtc);
      setFromInput(nextRange.from);
      setToInput(nextRange.to);
      setRangeError(null);
      void fetchUsage(
        {
          from: nextRange.from,
          to: nextRange.to,
          group_by: groupByInput,
        },
        Boolean(usage),
      );
    },
    [fetchUsage, groupByInput, initialTodayUtc, usage],
  );

  const handleGroupByChange = useCallback(
    (nextGroupBy: AdminUsageGroupBy) => {
      setGroupByInput(nextGroupBy);
      const validationMsg = validateUtcDateRange(fromInput, toInput, locale, t);
      if (validationMsg) {
        setRangeError(validationMsg);
        return;
      }
      setRangeError(null);
      void fetchUsage(
        {
          from: fromInput.trim(),
          to: toInput.trim(),
          group_by: nextGroupBy,
        },
        Boolean(usage),
      );
    },
    [fetchUsage, fromInput, locale, t, toInput, usage],
  );

  const maxBucketRequests = useMemo(() => {
    if (!usage) return 0;
    return usage.series.buckets.reduce(
      (max, bucket) => (bucket.requests > max ? bucket.requests : max),
      0,
    );
  }, [usage]);

  const bucketColumns = useMemo<
    readonly AdminDataTableColumn<UsageSeriesBucketDTO>[]
  >(
    () => [
      {
        key: 'key',
        header:
          usage?.series.group_by === 'feature'
            ? t('admin.usage.table.colFeature')
            : usage?.series.group_by === 'provider'
              ? t('admin.usage.table.colProvider')
              : t('admin.usage.table.colUtcDate'),
        align: 'left',
        render: (row) => (
          <span className="font-mono text-caption font-medium text-text-primary">
            {row.key}
          </span>
        ),
      },
      {
        key: 'requests',
        header: t('admin.usage.table.colRequests'),
        align: 'center',
        render: (row) => formatCount(row.requests),
      },
      {
        key: 'failures',
        header: t('admin.usage.table.colFailures'),
        align: 'center',
        render: (row) => formatNullableCount(row.failures),
      },
      {
        key: 'fallbacks_used',
        header: t('admin.usage.table.colFallbacks'),
        align: 'center',
        render: (row) => formatNullableCount(row.fallbacks_used),
      },
      {
        key: 'input_units',
        header: t('admin.usage.table.colInputUnits'),
        align: 'center',
        render: (row) => formatNullableCount(row.input_units),
      },
      {
        key: 'output_units',
        header: t('admin.usage.table.colOutputUnits'),
        align: 'center',
        render: (row) => formatNullableCount(row.output_units),
      },
      {
        key: 'estimated_cost_usd',
        header: t('admin.usage.table.colEstCostUsd'),
        align: 'right',
        render: (row) => formatUsd(row.estimated_cost_usd),
      },
    ],
    [formatCount, formatNullableCount, formatUsd, t, usage?.series.group_by],
  );

  return (
    <main
      aria-labelledby="admin-dashboard-heading"
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Clean Page Header */}
      <header className="flex flex-col gap-1.5 border-b border-border-default pb-6">
        <h1
          id="admin-dashboard-heading"
          className="text-heading-lg font-semibold text-text-primary"
        >
          {t('admin.usage.title')}
        </h1>
        <p className="max-w-xl text-body-sm text-text-secondary">
          {t('admin.usage.subtitle')}
        </p>
      </header>

      {/* Retained Window Notice (R30) */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-feedback-info-border bg-feedback-info-background px-4 py-3 text-body-sm text-feedback-info-text"
      >
        <InfoIcon className="mt-0.5 h-4 w-4 text-feedback-info-icon" />
        <p>
          <strong>{t('admin.usage.retentionNotice.lead')}</strong>{' '}
          {t('admin.usage.retentionNotice.beforeDays')}{' '}
          <strong>{t('admin.usage.retentionNotice.days')}</strong>
          {t('admin.usage.retentionNotice.afterDays')}
        </p>
      </div>

      {/* Aggregate Usage & Filter Bar */}
      <section
        aria-labelledby="usage-section-heading"
        className="flex flex-col gap-5"
      >
        <div className="flex flex-col gap-4">
          <div>
            <h2
              id="usage-section-heading"
              className="inline-flex items-center gap-1.5 text-heading-md font-semibold text-text-primary"
            >
              <BarChartIcon className="h-5 w-5 text-action-primary-background" />
              <span>{t('admin.usage.aggregateHeading')}</span>
            </h2>
            {usage && (
              <p className="mt-0.5 text-caption text-text-secondary">
                {t('admin.usage.inclusiveRange', {
                  from: usage.range.from,
                  to: usage.range.to,
                })}
              </p>
            )}
          </div>

          <form
            onSubmit={handleUsageSubmit}
            noValidate
            className="grid grid-cols-1 gap-3 rounded-xl border border-border-default bg-surface-raised p-4 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
          >
            <div className="lg:col-span-2">
              <Select
                id="usage-range-preset"
                name="range_preset"
                label={t('admin.usage.filters.range')}
                value={preset}
                options={rangePresetOptions}
                onChange={(e) =>
                  handlePresetChange(e.target.value as UsageRangePreset)
                }
              />
            </div>

            <DatePicker
              id="usage-from-date"
              label={t('admin.usage.filters.fromUtc')}
              value={fromInput}
              clearable={false}
              className="lg:col-span-3"
              onChange={(next) => {
                setFromInput(next);
                setPreset('custom');
                if (rangeError) setRangeError(null);
              }}
            />

            <DatePicker
              id="usage-to-date"
              label={t('admin.usage.filters.toUtc')}
              value={toInput}
              clearable={false}
              className="lg:col-span-3"
              onChange={(next) => {
                setToInput(next);
                setPreset('custom');
                if (rangeError) setRangeError(null);
              }}
            />

            <div className="lg:col-span-2">
              <Select
                id="usage-group-by"
                name="group_by"
                label={t('admin.usage.filters.groupBy')}
                value={groupByInput}
                options={groupByOptions}
                onChange={(e) =>
                  handleGroupByChange(e.target.value as AdminUsageGroupBy)
                }
              />
            </div>

            <div className="flex items-end lg:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="h-11 w-full shrink-0 whitespace-nowrap"
                loading={usageRefreshing}
              >
                {t('admin.usage.filters.applyRange')}
              </Button>
            </div>
          </form>
        </div>

        {rangeError && (
          <Alert variant="error_retryable" role="alert">
            {rangeError}
          </Alert>
        )}

        {usageError && (
          <Alert variant="error_retryable" role="alert">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{usageError}</span>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  const validationMsg = validateUtcDateRange(
                    fromInput,
                    toInput,
                    locale,
                    t,
                  );
                  if (validationMsg) {
                    setRangeError(validationMsg);
                    return;
                  }
                  void fetchUsage(
                    {
                      from: fromInput.trim(),
                      to: toInput.trim(),
                      group_by: groupByInput,
                    },
                    Boolean(usage),
                  );
                }}
              >
                <RefreshCwIcon className="h-4 w-4" />
                <span>{t('admin.usage.retryUsage')}</span>
              </Button>
            </div>
          </Alert>
        )}

        {/* Metric Cards */}
        {usageLoading && !usage ? (
          <div
            data-testid="usage-metrics-skeleton"
            aria-busy="true"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-28 animate-pulse rounded-xl border border-border-default bg-surface-raised p-4 motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : usage ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label={t('admin.usage.metrics.totalUsers.label')}
              value={formatCount(usage.users.total)}
              helper={t('admin.usage.metrics.totalUsers.helper', {
                count: formatCount(usage.users.active_last_7_days),
              })}
            />
            <MetricCard
              label={t('admin.usage.metrics.roadmapsLocked.label')}
              value={formatCount(usage.counts.roadmaps_locked)}
              helper={t('admin.usage.metrics.inSelectedRange')}
            />
            <MetricCard
              label={t('admin.usage.metrics.quizzesSubmitted.label')}
              value={formatCount(usage.counts.quizzes_submitted)}
              helper={t('admin.usage.metrics.inSelectedRange')}
            />
            <MetricCard
              label={t('admin.usage.metrics.mentorMessages.label')}
              value={formatCount(usage.counts.mentor_messages)}
              helper={t('admin.usage.metrics.mentorMessages.helper')}
            />
            <MetricCard
              label={t('admin.usage.metrics.techUpdatesGenerated.label')}
              value={formatCount(usage.counts.technology_updates_generated)}
              helper={t('admin.usage.metrics.inSelectedRange')}
            />
            <MetricCard
              label={t('admin.usage.metrics.aiRequests.label')}
              value={formatCount(usage.ai.requests)}
              helper={t('admin.usage.metrics.aiRequests.helper', {
                failures: formatCount(usage.ai.failures),
                fallbacks: formatCount(usage.ai.fallbacks_used),
              })}
            />
            <MetricCard
              label={t('admin.usage.metrics.aiUsageUnits.label')}
              value={formatCount(
                usage.ai.usage_units.input + usage.ai.usage_units.output,
              )}
              helper={t('admin.usage.metrics.aiUsageUnits.helper', {
                input: formatCount(usage.ai.usage_units.input),
                output: formatCount(usage.ai.usage_units.output),
              })}
            />
            <MetricCard
              label={t('admin.usage.metrics.estimatedAiCost.label')}
              value={formatUsd(usage.ai.estimated_cost_usd)}
              helper={t('admin.usage.metrics.estimatedAiCost.helper')}
            />
          </div>
        ) : null}

        {/* Visual Series Breakdown */}
        {usage && usage.series.buckets.length > 0 && (
          <div className="rounded-xl border border-border-default bg-surface-raised p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-heading-sm font-semibold text-text-primary">
                {t('admin.usage.series.heading', {
                  groupBy: t(
                    `admin.usage.series.groupByLabels.${usage.series.group_by}`,
                  ),
                })}
              </h3>
              <span className="text-caption text-text-secondary">
                {usage.series.buckets.length === 1
                  ? t('admin.usage.series.bucketSingular', {
                      count: formatCount(1),
                    })
                  : t('admin.usage.series.bucketPlural', {
                      count: formatCount(usage.series.buckets.length),
                    })}
              </span>
            </div>
            <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
              {usage.series.buckets.map((bucket) => {
                const widthPct =
                  maxBucketRequests > 0
                    ? Math.max(
                        bucket.requests > 0 ? 2 : 0,
                        Math.round((bucket.requests / maxBucketRequests) * 100),
                      )
                    : 0;
                return (
                  <div
                    key={bucket.key}
                    className="grid grid-cols-[minmax(90px,140px)_1fr_auto] items-center gap-3 text-caption"
                  >
                    <span className="truncate font-mono text-text-secondary">
                      {bucket.key}
                    </span>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full bg-action-primary-background transition-[width] duration-200"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="whitespace-nowrap font-mono tabular-nums text-text-primary">
                      {t('admin.usage.series.bucketMeta', {
                        requests: formatCount(bucket.requests),
                        cost: formatUsd(bucket.estimated_cost_usd),
                      })}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tabular Series Breakdown */}
        <AdminDataTable
          regionLabel={t('admin.usage.table.regionLabel')}
          columns={bucketColumns}
          rows={usage?.series.buckets ?? []}
          rowKey={(row) => row.key}
          loading={usageLoading}
          refreshing={usageRefreshing}
          emptyTitle={t('admin.usage.table.emptyTitle')}
          emptyDescription={t('admin.usage.table.emptyDescription')}
        />
      </section>
    </main>
  );
}

function MetricCard({
  label,
  value,
  helper,
}: {
  label: string;
  value: string;
  helper: string;
}) {
  return (
    <div className="flex flex-col justify-between gap-2 rounded-xl border border-border-default bg-surface-raised p-4 shadow-xs">
      <span className="text-caption font-medium text-text-secondary">
        {label}
      </span>
      <span className="text-heading-lg font-semibold tabular-nums text-text-primary">
        {value}
      </span>
      <span className="text-caption text-text-tertiary">{helper}</span>
    </div>
  );
}
