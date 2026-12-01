'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listAdminFeatures,
  updateGlobalFeature,
  type AdminFeatureKey,
  type FeatureControlDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { useI18n } from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InfoIcon, RefreshCwIcon } from '@/components/ui/icons';
import { Toast } from '@/components/ui/toast';
import { ToggleSwitch } from '@/components/ui/toggle-switch';
import {
  formatAdminUtcTimestamp,
  getFeatureDescription,
  getFeatureLabel,
} from './admin-feature-labels';
import { UserFeatureOverridePanel } from './user-feature-override-panel';

export type AdminFeaturesViewProps = {
  accessToken: string;
  initialUserId?: string | null;
};

/**
 * Screen 25 (`/admin/features`): Admin Feature Controls (`C09` §3.5, `R10`, `R16`, `PRD §7, §51`).
 * Implements pessimistic global feature toggles (`EP-AD04`, `EP-AD05`) and per-user
 * 3-state overrides (`EP-AD06`: Enabled / Disabled / Inherit).
 */
export function AdminFeaturesView({
  accessToken,
  initialUserId = null,
}: AdminFeaturesViewProps) {
  const { locale, t, messages } = useI18n();
  const [features, setFeatures] = useState<FeatureControlDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrorSource, setLoadErrorSource] =
    useState<ApiErrorSource | null>(null);
  const [mutationErrorSource, setMutationErrorSource] =
    useState<ApiErrorSource | null>(null);
  const loadError =
    resolveApiError(loadErrorSource, { locale, messages })?.message ?? null;
  const mutationError =
    resolveApiError(mutationErrorSource, { locale, messages })?.message ?? null;
  const [savingFeatureKey, setSavingFeatureKey] =
    useState<AdminFeatureKey | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [globalRefreshNonce, setGlobalRefreshNonce] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeTokenRef = useRef(accessToken);

  useEffect(() => {
    activeTokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load EP-AD04 global features on mount / retry without synchronous setState.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void listAdminFeatures(accessToken, { signal: controller.signal })
      .then((rows) => {
        if (active && !controller.signal.aborted) {
          setFeatures(rows);
          setLoadErrorSource(null);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active && !controller.signal.aborted) {
          setLoadErrorSource(rawApiError(err));
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, retryNonce]);

  const handleToggleGlobal = useCallback(
    async (featureKey: AdminFeatureKey, nextEnabled: boolean) => {
      if (savingFeatureKey !== null) return;
      setSavingFeatureKey(featureKey);
      setMutationErrorSource(null);

      const requestToken = activeTokenRef.current;
      try {
        const updated = await updateGlobalFeature(requestToken, {
          feature_key: featureKey,
          enabled: nextEnabled,
        });
        if (!mountedRef.current) {
          return;
        }
        if (activeTokenRef.current !== requestToken) {
          // Do not apply old-token payload directly; reconcile both global and selected-user views with the current token.
          setRetryNonce((n) => n + 1);
          setGlobalRefreshNonce((n) => n + 1);
          return;
        }
        setFeatures((prev) =>
          prev.map((row) =>
            row.feature_key === updated.feature_key ? updated : row,
          ),
        );
        setGlobalRefreshNonce((n) => n + 1);
        const label = getFeatureLabel(featureKey, locale);
        setToastMessage(
          updated.enabled
            ? t('admin.features.toastGlobalEnabled', { feature: label })
            : t('admin.features.toastGlobalDisabled', { feature: label }),
        );
      } catch (err) {
        if (!mountedRef.current || activeTokenRef.current !== requestToken) {
          return;
        }
        // Pessimistic: keep exact server state and surface curated inline error.
        setMutationErrorSource(rawApiError(err));
      } finally {
        if (mountedRef.current) {
          setSavingFeatureKey(null);
        }
      }
    },
    [locale, savingFeatureKey, t],
  );

  return (
    <main
      aria-labelledby="admin-features-heading"
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {toastMessage && (
        <Toast variant="success" onDismiss={() => setToastMessage(null)}>
          {toastMessage}
        </Toast>
      )}

      <header className="flex flex-col gap-1.5 border-b border-border-default pb-6">
        <h1
          id="admin-features-heading"
          className="text-heading-lg font-semibold text-text-primary"
        >
          {t('admin.features.title')}
        </h1>
        <p className="max-w-2xl text-body-sm text-text-secondary">
          {t('admin.features.subtitle')}
        </p>
      </header>

      {/* Effective Access Formula Visualizer (PRD §7, R10) */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-feedback-info-border bg-feedback-info-background p-4 text-body-sm text-feedback-info-text"
      >
        <InfoIcon className="mt-0.5 h-4 w-4 text-feedback-info-icon" />
        <div className="flex flex-col gap-1">
          <p className="font-mono text-caption font-semibold sm:text-body-sm">
            {t('admin.features.formula.expression')}
          </p>
          <p className="text-caption sm:text-body-sm">
            <strong>{t('admin.featureLabels.technology_update.label')}</strong>{' '}
            (<code>technology_update</code>){' '}
            {t('admin.features.formula.beforeOff')}{' '}
            <strong>{t('admin.common.off')}</strong>{' '}
            {t('admin.features.formula.afterOff')}
          </p>
        </div>
      </div>

      {/* Global Feature Matrix (EP-AD04 & EP-AD05) */}
      <section
        aria-labelledby="global-features-heading"
        className="flex flex-col gap-4 rounded-xl border border-border-default bg-surface-raised p-5"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="global-features-heading"
            className="text-heading-md font-semibold text-text-primary"
          >
            {t('admin.features.globalMatrix.heading')}
          </h2>
          <p className="text-body-sm text-text-secondary">
            {t('admin.features.globalMatrix.subtitle')}
          </p>
        </div>

        {mutationError && (
          <Alert variant="error_retryable" role="alert">
            {mutationError}
          </Alert>
        )}

        {loading && features.length === 0 ? (
          <div
            data-testid="global-features-skeleton"
            aria-busy="true"
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="h-20 animate-pulse rounded-lg bg-surface-subtle motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : loadError && features.length === 0 ? (
          <Alert variant="error_retryable" role="alert">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  setLoading(true);
                  setLoadErrorSource(null);
                  setRetryNonce((n) => n + 1);
                }}
              >
                <RefreshCwIcon className="h-4 w-4" />
                <span>{t('admin.features.globalMatrix.retryFeatures')}</span>
              </Button>
            </div>
          </Alert>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {features.map((row) => {
              const featureLabel = getFeatureLabel(row.feature_key, locale);
              const featureDescription = getFeatureDescription(
                row.feature_key,
                locale,
              );
              const isSaving = savingFeatureKey === row.feature_key;
              return (
                <div
                  key={row.feature_key}
                  className="flex flex-col gap-2 rounded-xl border border-border-default bg-surface-subtle/30 p-3"
                >
                  <ToggleSwitch
                    id={`global-feature-${row.feature_key}`}
                    checked={row.enabled}
                    saving={isSaving}
                    disabled={savingFeatureKey !== null && !isSaving}
                    label={featureLabel}
                    description={`${row.feature_key} · ${featureDescription}`}
                    onCheckedChange={(next) =>
                      void handleToggleGlobal(row.feature_key, next)
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-caption text-text-tertiary">
                    <span
                      className={
                        row.enabled
                          ? 'inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-caption font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-caption font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                      }
                    >
                      {row.enabled
                        ? t('admin.features.globalOn')
                        : t('admin.features.globalOff')}
                    </span>
                    <span className="font-mono">
                      {t('admin.features.globalMatrix.updatedAt', {
                        timestamp: formatAdminUtcTimestamp(
                          row.updated_at,
                          locale,
                        ),
                      })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Per-User Feature Overrides Panel (EP-AD01, EP-AD02, EP-AD06) */}
      <UserFeatureOverridePanel
        accessToken={accessToken}
        initialUserId={initialUserId}
        globalRefreshNonce={globalRefreshNonce}
        onOverrideSaved={(msg) => setToastMessage(msg)}
      />
    </main>
  );
}
