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
  listAdminUsers,
  type AdminUserDetailDTO,
  type AdminUserStatus,
  type AdminUserSummaryDTO,
} from '@/lib/api/client';
import {
  rawApiError,
  resolveApiError,
  type ApiErrorSource,
} from '@/lib/api/error-mapper';
import { formatNumber, useI18n } from '@/lib/i18n';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  CheckCircleIcon,
  EyeIcon,
  LockIcon,
  RefreshCwIcon,
  SearchIcon,
} from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { Toast } from '@/components/ui/toast';
import {
  AdminDataTable,
  type AdminDataTableColumn,
} from './admin-data-table';
import {
  formatAdminUserContact,
  formatAdminUtcTimestamp,
} from './admin-feature-labels';
import {
  AdminUserDetailDrawer,
  UserStatusBadge,
} from './admin-user-detail-drawer';
import { UserStatusModal } from './user-status-modal';

export type AdminUsersViewProps = {
  accessToken: string;
};

type UserFilterState = {
  q: string;
  status: 'all' | AdminUserStatus;
};

const DEFAULT_FILTERS: UserFilterState = {
  q: '',
  status: 'all',
};

const inputBaseClass =
  'h-11 min-h-11 w-full rounded-md border border-border-default bg-surface-default px-3 text-body text-text-primary placeholder:font-light placeholder:text-slate-500 transition-colors hover:border-border-strong focus:border-border-focus focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus dark:placeholder:text-slate-400';

/**
 * Screen 24 (`/admin/users`): Admin User Management (`C09` §3.5, `R16`, `PRD §7, §51`).
 * Supports search/status filtering, cursor pagination, aggregate-only user inspection,
 * and mandatory-reason suspend/reactivate workflows.
 */
export function AdminUsersView({ accessToken }: AdminUsersViewProps) {
  const { locale, t, messages } = useI18n();
  const [filtersDraft, setFiltersDraft] =
    useState<UserFilterState>(DEFAULT_FILTERS);
  const [activeFilters, setActiveFilters] =
    useState<UserFilterState>(DEFAULT_FILTERS);

  const [users, setUsers] = useState<AdminUserSummaryDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<Array<string | undefined>>([]);
  const [currentCursor, setCurrentCursor] = useState<string | undefined>(
    undefined,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorSource, setErrorSource] = useState<ApiErrorSource | null>(null);
  const error =
    resolveApiError(errorSource, { locale, messages })?.message ?? null;

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [updatedDetail, setUpdatedDetail] = useState<AdminUserDetailDTO | null>(
    null,
  );
  const [statusModalUser, setStatusModalUser] =
    useState<AdminUserDetailDTO | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const drawerOpenerRef = useRef<HTMLElement | null>(null);
  const activeQueryRef = useRef<{
    filters: UserFilterState;
    cursor: string | undefined;
  }>({
    filters: DEFAULT_FILTERS,
    cursor: undefined,
  });

  const fetchUsers = useCallback(
    async (
      filters: UserFilterState,
      cursor: string | undefined,
      isRefresh: boolean,
    ) => {
      activeQueryRef.current = { filters, cursor };
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorSource(null);

      try {
        const res = await listAdminUsers(
          accessToken,
          {
            ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
            ...(filters.status !== 'all' ? { status: filters.status } : {}),
            limit: 20,
            ...(cursor ? { cursor } : {}),
          },
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) {
          setUsers(res.items);
          setNextCursor(res.meta.next_cursor);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorSource(rawApiError(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [accessToken],
  );

  // Initial mount / token refresh fetch — preserves active filters & pagination cursor.
  useEffect(() => {
    let active = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { filters, cursor } = activeQueryRef.current;

    void listAdminUsers(
      accessToken,
      {
        ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
        ...(filters.status !== 'all' ? { status: filters.status } : {}),
        limit: 20,
        ...(cursor ? { cursor } : {}),
      },
      { signal: controller.signal },
    )
      .then((res) => {
        if (active && !controller.signal.aborted) {
          setUsers(res.items);
          setNextCursor(res.meta.next_cursor);
          setLoading(false);
          setRefreshing(false);
        }
      })
      .catch((err: unknown) => {
        if (active && !controller.signal.aborted) {
          setErrorSource(rawApiError(err));
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
      abortRef.current?.abort();
    };
  }, [accessToken]);

  const handleApplyFilters = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const next: UserFilterState = {
        q: filtersDraft.q.trim(),
        status: filtersDraft.status,
      };
      setActiveFilters(next);
      setCursorStack([]);
      setCurrentCursor(undefined);
      void fetchUsers(next, undefined, users.length > 0);
    },
    [fetchUsers, filtersDraft, users.length],
  );

  const handleStatusFilterChange = useCallback(
    (nextStatus: 'all' | AdminUserStatus) => {
      const next: UserFilterState = {
        q: filtersDraft.q.trim(),
        status: nextStatus,
      };
      setFiltersDraft((prev) => ({ ...prev, status: nextStatus }));
      setActiveFilters(next);
      setCursorStack([]);
      setCurrentCursor(undefined);
      void fetchUsers(next, undefined, users.length > 0);
    },
    [fetchUsers, filtersDraft.q, users.length],
  );

  const handleClearFilters = useCallback(() => {
    setFiltersDraft(DEFAULT_FILTERS);
    setActiveFilters(DEFAULT_FILTERS);
    setCursorStack([]);
    setCurrentCursor(undefined);
    void fetchUsers(DEFAULT_FILTERS, undefined, users.length > 0);
  }, [fetchUsers, users.length]);

  const handleNextPage = useCallback(() => {
    if (!nextCursor) return;
    setCursorStack((prev) => [...prev, currentCursor]);
    setCurrentCursor(nextCursor);
    void fetchUsers(activeFilters, nextCursor, true);
  }, [activeFilters, currentCursor, fetchUsers, nextCursor]);

  const handlePreviousPage = useCallback(() => {
    if (cursorStack.length === 0) return;
    const prevCursor = cursorStack[cursorStack.length - 1];
    setCursorStack((prev) => prev.slice(0, -1));
    setCurrentCursor(prevCursor);
    void fetchUsers(activeFilters, prevCursor, true);
  }, [activeFilters, cursorStack, fetchUsers]);

  const handleStatusUpdated = useCallback(
    (updated: AdminUserDetailDTO) => {
      setStatusModalUser(null);
      setUpdatedDetail(updated);
      const contactLabel = formatAdminUserContact(updated);
      setToastMessage(
        updated.status === 'suspended'
          ? t('admin.users.toast.suspended', { contact: contactLabel })
          : t('admin.users.toast.reactivated', { contact: contactLabel }),
      );
      void fetchUsers(activeFilters, currentCursor, true);
    },
    [activeFilters, currentCursor, fetchUsers, t],
  );

  const isAtDefaultFilters =
    filtersDraft.q.trim() === '' &&
    filtersDraft.status === 'all' &&
    activeFilters.q === '' &&
    activeFilters.status === 'all';

  const statusFilterOptions = useMemo(
    () => [
      { value: 'all', label: t('admin.users.filters.statusAll') },
      { value: 'active', label: t('admin.status.active') },
      { value: 'suspended', label: t('admin.status.suspended') },
    ],
    [t],
  );

  const columns = useMemo<readonly AdminDataTableColumn<AdminUserSummaryDTO>[]>(
    () => [
      {
        key: 'contact',
        header: t('admin.users.table.colContact'),
        align: 'left',
        render: (row) => {
          const email = row.email?.trim() || null;
          const phone = row.phone?.trim() || null;
          const primaryContact = email ?? phone ?? row.contact_masked;
          return (
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-text-primary">
                {primaryContact}
              </span>
              {email && phone && (
                <span className="text-caption text-text-secondary">
                  {phone}
                </span>
              )}
              <span className="font-mono text-[11px] text-text-tertiary">
                {row.id.slice(0, 8)}…
              </span>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: t('admin.users.table.colStatus'),
        align: 'center',
        render: (row) => <UserStatusBadge status={row.status} />,
      },
      {
        key: 'roadmap_count',
        header: t('admin.users.table.colRoadmaps'),
        align: 'center',
        render: (row) => formatNumber(row.roadmap_count, locale),
      },
      {
        key: 'technology_update_enabled',
        header: t('admin.users.table.colTechUpdates'),
        align: 'center',
        render: (row) =>
          row.technology_update_enabled ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-feedback-success-border bg-feedback-success-background px-2.5 py-0.5 text-caption font-medium text-feedback-success-text">
              <CheckCircleIcon className="h-3.5 w-3.5" />
              <span>{t('admin.common.enabled')}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-subtle px-2.5 py-0.5 text-caption font-medium text-text-secondary">
              <LockIcon className="h-3.5 w-3.5" />
              <span>{t('admin.common.disabled')}</span>
            </span>
          ),
      },
      {
        key: 'created_at',
        header: t('admin.users.table.colCreatedUtc'),
        align: 'center',
        render: (row) => (
          <span className="whitespace-nowrap font-mono text-caption text-text-secondary">
            {formatAdminUtcTimestamp(row.created_at, locale)}
          </span>
        ),
      },
      {
        key: 'last_active_at',
        header: t('admin.users.table.colLastActiveUtc'),
        align: 'center',
        render: (row) => (
          <span className="whitespace-nowrap font-mono text-caption text-text-secondary">
            {formatAdminUtcTimestamp(row.last_active_at, locale)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: t('admin.users.table.colActions'),
        align: 'right',
        render: (row) => (
          <div className="flex justify-end">
            <button
              type="button"
              aria-label={t('admin.users.table.inspectAria', {
                contact: formatAdminUserContact(row),
              })}
              title={t('admin.users.table.inspectTitle')}
              onClick={(e) => {
                drawerOpenerRef.current = e.currentTarget;
                setUpdatedDetail(null);
                setSelectedUserId(row.id);
              }}
              className="inline-flex h-11 w-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-border-default bg-surface-raised text-text-secondary transition-colors hover:border-border-strong hover:bg-surface-subtle hover:text-text-primary focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
            >
              <EyeIcon className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        ),
      },
    ],
    [locale, t],
  );

  return (
    <main
      aria-labelledby="admin-users-heading"
      className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8"
    >
      {toastMessage && (
        <Toast variant="success" onDismiss={() => setToastMessage(null)}>
          {toastMessage}
        </Toast>
      )}

      <header className="flex flex-col gap-1.5 border-b border-border-default pb-6">
        <h1
          id="admin-users-heading"
          className="text-heading-lg font-semibold text-text-primary"
        >
          {t('admin.users.title')}
        </h1>
        <p className="max-w-2xl text-body-sm text-text-secondary">
          {t('admin.users.subtitle')}
        </p>
      </header>

      {/* Search & Status Filter Bar */}
      <form
        onSubmit={handleApplyFilters}
        noValidate
        className="grid grid-cols-1 items-end gap-3 rounded-xl border border-border-default bg-surface-raised p-4 sm:grid-cols-12"
      >
        <div className="flex flex-col gap-1.5 sm:col-span-5">
          <label
            htmlFor="admin-users-search"
            className="text-label-lg text-text-primary"
          >
            {t('admin.users.filters.searchLabel')}
          </label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <input
              id="admin-users-search"
              type="search"
              value={filtersDraft.q}
              onChange={(e) =>
                setFiltersDraft((prev) => ({ ...prev, q: e.target.value }))
              }
              placeholder={t('admin.users.filters.searchPlaceholder')}
              className={`${inputBaseClass} pl-9`}
            />
          </div>
        </div>

        <div className="sm:col-span-3">
          <Select
            id="admin-users-status-filter"
            label={t('admin.users.filters.statusLabel')}
            value={filtersDraft.status}
            options={statusFilterOptions}
            onChange={(e) =>
              handleStatusFilterChange(
                e.target.value as 'all' | AdminUserStatus,
              )
            }
          />
        </div>

        <div className="flex items-end gap-2 sm:col-span-4 sm:justify-end">
          <Button
            type="submit"
            variant="primary"
            size="md"
            className="h-11 shrink-0 whitespace-nowrap"
            loading={refreshing}
          >
            {t('admin.users.filters.searchButton')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="h-11 shrink-0 whitespace-nowrap"
            disabled={isAtDefaultFilters}
            onClick={handleClearFilters}
          >
            {t('admin.table.clearFilters')}
          </Button>
        </div>
      </form>

      {error && (
        <Alert variant="error_retryable" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() =>
                void fetchUsers(activeFilters, currentCursor, users.length > 0)
              }
            >
              <RefreshCwIcon className="h-4 w-4" />
              <span>{t('admin.common.retry')}</span>
            </Button>
          </div>
        </Alert>
      )}

      <AdminDataTable
        regionLabel={t('admin.users.table.regionLabel')}
        columns={columns}
        rows={users}
        rowKey={(row) => row.id}
        loading={loading}
        refreshing={refreshing}
        emptyTitle={t('admin.users.table.emptyTitle')}
        emptyDescription={t('admin.users.table.emptyDescription')}
        onClearFilters={!isAtDefaultFilters ? handleClearFilters : undefined}
        pagination={{
          hasPrevious: cursorStack.length > 0,
          hasNext: Boolean(nextCursor),
          onPrevious: handlePreviousPage,
          onNext: handleNextPage,
          loading: refreshing,
          pageLabel: t('admin.table.pageLabel', {
            page: formatNumber(cursorStack.length + 1, locale),
          }),
        }}
      />

      <AdminUserDetailDrawer
        userId={selectedUserId}
        accessToken={accessToken}
        externalDetail={updatedDetail}
        disableEscape={Boolean(statusModalUser)}
        returnFocusTo={drawerOpenerRef}
        onClose={() => setSelectedUserId(null)}
        onRequestStatusChange={(detail) => setStatusModalUser(detail)}
      />

      <UserStatusModal
        open={Boolean(statusModalUser)}
        accessToken={accessToken}
        user={statusModalUser}
        onClose={() => setStatusModalUser(null)}
        onSuccess={handleStatusUpdated}
      />
    </main>
  );
}
