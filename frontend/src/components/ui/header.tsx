'use client';

import Link from 'next/link';
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { logoutAction } from '@/lib/auth/actions';
import {
  resolveShellUserDisplay,
  type ShellUserInfo,
} from '@/lib/auth/user-display';
import { useI18n, type Messages, type TranslateFn } from '@/lib/i18n';
import { useSafePathname } from '@/lib/navigation/use-safe-pathname';
import { rotateTelemetrySessionId } from '@/lib/telemetry/telemetry';
import { cn } from './cn';
import {
  BellIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CloseIcon,
  InfoIcon,
  LogOutIcon,
  MenuIcon,
  SearchIcon,
  SettingsIcon,
  UserIcon,
} from './icons';
import { LanguageSwitcher } from './language-switcher';
import { ThemeToggle } from './theme-toggle';

export type HeaderVariant = 'public' | 'authenticated' | 'admin';

export interface HeaderNavItem {
  href: string;
  label: string;
}

export interface HeaderProps {
  variant?: HeaderVariant;
  nav?: HeaderNavItem[];
  /** Optional authenticated user summary for avatar, full name, and current role. */
  user?: ShellUserInfo | null;
  /** Whether the visitor has an active session in `variant="public"` (defaults to `Boolean(user)`). */
  authenticated?: boolean;
  /** Server Action invoked by the Sign Out menu item. */
  signOutAction?: () => Promise<void> | void;
  /** Whether the user account is suspended. */
  isSuspended?: boolean;
  /** Right-side slot (kept for public variant compatibility). */
  actions?: React.ReactNode;
  /** Force offline_banner state; defaults to browser connectivity. */
  offline?: boolean;
  /** Mobile sidebar drawer trigger callback. */
  onOpenMobileMenu?: () => void;
  /** Mobile sidebar drawer open state for ARIA synchronization. */
  isMobileMenuOpen?: boolean;
  /** Target sidebar id for aria-controls. */
  sidebarId?: string;
  /** Ref forwarded to the mobile drawer trigger button for focus restoration. */
  mobileTriggerRef?: RefObject<HTMLButtonElement | null>;
}

function buildPublicNav(messages: Messages, isAuthenticated: boolean): HeaderNavItem[] {
  const targetHref = isAuthenticated ? '/dashboard' : undefined;
  return [
    { href: '/', label: messages.nav.home },
    { href: targetHref ?? '/login', label: messages.nav.signIn },
    { href: targetHref ?? '/register', label: messages.nav.createAccount },
  ];
}

interface QuickSearchRoute {
  href: string;
  label: string;
  keywords: string;
  restrictedWhenSuspended: boolean;
  labelLower: string;
  hrefLower: string;
}

function buildQuickSearchRoutes(
  variant: HeaderVariant,
  messages: Messages,
): readonly QuickSearchRoute[] {
  if (variant === 'admin') {
    const items = [
      {
        href: '/admin',
        label: messages.nav.admin.adminDashboard,
        keywords:
          'admin dashboard usage telemetry cost audit logs অ্যাডমিন ড্যাশবোর্ড',
        restrictedWhenSuspended: true,
      },
      {
        href: '/admin/users',
        label: messages.nav.admin.adminUsers,
        keywords:
          'admin users suspend reactivate search accounts অ্যাডমিন ব্যবহারকারী',
        restrictedWhenSuspended: true,
      },
      {
        href: '/admin/features',
        label: messages.nav.admin.adminFeatureControls,
        keywords:
          'admin features flags overrides technology update অ্যাডমিন ফিচার নিয়ন্ত্রণ',
        restrictedWhenSuspended: true,
      },
      {
        href: '/admin/audit-logs',
        label: messages.nav.admin.adminAuditLogs,
        keywords:
          'admin audit logs history actions trail অ্যাডমিন অডিট লগ',
        restrictedWhenSuspended: true,
      },
    ];
    return items.map((item) => ({
      ...item,
      labelLower: item.label.toLowerCase(),
      hrefLower: item.href.toLowerCase(),
    }));
  }

  const items = [
    {
      href: '/dashboard',
      label: messages.nav.dashboard,
      keywords: 'dashboard overview workspace ড্যাশবোর্ড',
      restrictedWhenSuspended: true,
    },
    {
      href: '/today',
      label: messages.nav.today,
      keywords: 'today learning study lesson topic আজকের পড়াশোনা',
      restrictedWhenSuspended: true,
    },
    {
      href: '/daily-plan',
      label: messages.nav.dailyPlan,
      keywords: 'daily plan schedule sequence days rebuild দৈনিক পরিকল্পনা',
      restrictedWhenSuspended: true,
    },
    {
      href: '/profile',
      label: messages.nav.profile,
      keywords: 'profile name role experience education প্রোফাইল',
      restrictedWhenSuspended: true,
    },
    {
      href: '/career-profile',
      label: messages.nav.careerGoals,
      keywords: 'career goals skills preferences roadmap track ক্যারিয়ার লক্ষ্য',
      restrictedWhenSuspended: true,
    },
    {
      href: '/settings',
      label: messages.nav.accountSettings,
      keywords:
        'settings timezone hours contact delete account সেটিংস অ্যাকাউন্ট সেটিংস',
      restrictedWhenSuspended: false,
    },
  ];
  return items.map((item) => ({
    ...item,
    labelLower: item.label.toLowerCase(),
    hrefLower: item.href.toLowerCase(),
  }));
}

type ConnectivityBannerState = 'online' | 'offline' | 'reconnected';

const RECONNECTED_BANNER_DURATION_MS = 4000;

let connectivityState: ConnectivityBannerState = 'online';
let reconnectClearTimer: ReturnType<typeof setTimeout> | null = null;
const connectivityListeners = new Set<() => void>();
let windowConnectivityBound = false;

function notifyConnectivityListeners(): void {
  for (const listener of connectivityListeners) {
    listener();
  }
}

function clearReconnectTimer(): void {
  if (reconnectClearTimer !== null) {
    clearTimeout(reconnectClearTimer);
    reconnectClearTimer = null;
  }
}

function handleWindowOffline(): void {
  clearReconnectTimer();
  if (connectivityState !== 'offline') {
    connectivityState = 'offline';
    notifyConnectivityListeners();
  }
}

function handleWindowOnline(): void {
  clearReconnectTimer();
  if (connectivityState === 'offline') {
    connectivityState = 'reconnected';
    notifyConnectivityListeners();
    reconnectClearTimer = setTimeout(() => {
      reconnectClearTimer = null;
      if (connectivityState === 'reconnected') {
        connectivityState = 'online';
        notifyConnectivityListeners();
      }
    }, RECONNECTED_BANNER_DURATION_MS);
  } else if (connectivityState !== 'online') {
    connectivityState = 'online';
    notifyConnectivityListeners();
  }
}

function subscribeConnectivity(cb: () => void): () => void {
  if (typeof window !== 'undefined' && !windowConnectivityBound) {
    connectivityState = navigator.onLine ? 'online' : 'offline';
    window.addEventListener('online', handleWindowOnline);
    window.addEventListener('offline', handleWindowOffline);
    windowConnectivityBound = true;
  }
  connectivityListeners.add(cb);
  return () => {
    connectivityListeners.delete(cb);
    if (
      connectivityListeners.size === 0 &&
      typeof window !== 'undefined' &&
      windowConnectivityBound
    ) {
      window.removeEventListener('online', handleWindowOnline);
      window.removeEventListener('offline', handleWindowOffline);
      clearReconnectTimer();
      windowConnectivityBound = false;
      connectivityState = 'online';
    }
  };
}

const getConnectivitySnapshot = (): ConnectivityBannerState => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'offline';
  }
  return connectivityState;
};

const getServerConnectivity = (): ConnectivityBannerState => 'online';

const OfflineBanner = memo(function OfflineBanner({
  message,
}: {
  message: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 border-b border-feedback-info-border bg-feedback-info-background px-4 py-2 text-body-sm text-feedback-info-text"
    >
      <InfoIcon className="shrink-0 text-feedback-info-icon" />
      <span>{message}</span>
    </div>
  );
});

const ReconnectedBanner = memo(function ReconnectedBanner({
  message,
}: {
  message: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 border-b border-feedback-success-border bg-feedback-success-background px-4 py-2 text-body-sm text-feedback-success-text"
    >
      <CheckCircleIcon className="shrink-0 text-feedback-success-icon" />
      <span>{message}</span>
    </div>
  );
});

function PublicBrandMark() {
  return (
    <svg
      width={19}
      height={19}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable={false}
    >
      <path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9L12 2.5Z" />
      <path d="M12 7v10" />
      <path d="m7.5 10.5 4.5-3.5 4.5 3.5" />
      <circle cx="12" cy="14.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

export interface PublicHeaderProps {
  /** Center navigation links (e.g. landing page section anchors or public nav links). */
  nav?: HeaderNavItem[];
  /** Accessible label for the primary center `<nav>` landmark. */
  navAriaLabel?: string;
  /** Whether the visitor has an active authenticated session (used for default public nav hrefs). */
  authenticated?: boolean;
  /** Optional explicit Sign In link rendered in the right utility cluster (landing header mode). */
  signInHref?: string;
  signInLabel?: string;
  /** Optional explicit primary CTA button rendered in the right utility cluster (landing header mode). */
  primaryCtaHref?: string;
  primaryCtaLabel?: string;
  /** Optional extra right-side slot. */
  actions?: React.ReactNode;
  /** Force offline banner state; defaults to browser connectivity. */
  offline?: boolean;
}

export const PublicHeader = memo(function PublicHeader({
  nav,
  navAriaLabel,
  authenticated = false,
  signInHref,
  signInLabel,
  primaryCtaHref,
  primaryCtaLabel,
  actions,
  offline,
}: PublicHeaderProps) {
  const pathname = useSafePathname();
  const { messages } = useI18n();
  const mobileMenuId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileMenuPanelRef = useRef<HTMLDivElement>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(pathname);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (isMobileMenuOpen) {
      setIsMobileMenuOpen(false);
    }
  }

  const browserConnectivity = useSyncExternalStore(
    subscribeConnectivity,
    getConnectivitySnapshot,
    getServerConnectivity,
  );
  const bannerState: ConnectivityBannerState =
    offline === true
      ? 'offline'
      : offline === false
        ? 'online'
        : browserConnectivity;
  const showOffline = bannerState === 'offline';
  const showReconnected = bannerState === 'reconnected';

  const hasExplicitAuthCtas = Boolean(signInHref || primaryCtaHref);
  const items = useMemo(
    () => nav ?? buildPublicNav(messages, authenticated),
    [nav, messages, authenticated],
  );
  const resolvedNavAriaLabel = navAriaLabel ?? messages.nav.sidebar.primaryNavAria;
  const showResponsiveMenu = hasExplicitAuthCtas && items.length > 0;

  // Reset mobile menu disclosure when widening to desktop breakpoint (xl: >= 1280px)
  useEffect(() => {
    if (!showResponsiveMenu) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mql = window.matchMedia('(min-width: 1280px)');
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsMobileMenuOpen(false);
      }
    };

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleViewportChange);
      return () => mql.removeEventListener('change', handleViewportChange);
    }
    mql.addListener?.(handleViewportChange);
    return () => {
      mql.removeListener?.(handleViewportChange);
    };
  }, [showResponsiveMenu]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    function isNodeInDisclosure(node: Node | null): boolean {
      if (!node) return false;
      return Boolean(
        mobileMenuTriggerRef.current?.contains(node) ||
          mobileMenuPanelRef.current?.contains(node),
      );
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && headerRef.current && !headerRef.current.contains(target)) {
        setIsMobileMenuOpen(false);
      }
    }

    function handleFocusIn(event: FocusEvent) {
      const target = event.target as Node | null;
      if (target && headerRef.current && !headerRef.current.contains(target)) {
        setIsMobileMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const activeEl = document.activeElement;
      const focusInDisclosure = isNodeInDisclosure(activeEl);
      const targetNode = event.target as Node | null;
      const focusOnDocument =
        !activeEl ||
        activeEl === document.body ||
        activeEl === document.documentElement;
      const targetOnDocumentOrDisclosure =
        !targetNode ||
        targetNode === document ||
        targetNode === document.body ||
        targetNode === document.documentElement ||
        isNodeInDisclosure(targetNode);
      const focusInHeader = Boolean(
        activeEl && headerRef.current?.contains(activeEl),
      );
      if (
        !focusInDisclosure &&
        !focusInHeader &&
        !(focusOnDocument && targetOnDocumentOrDisclosure)
      ) {
        return;
      }
      event.preventDefault();
      setIsMobileMenuOpen(false);
      if (focusInDisclosure) {
        mobileMenuTriggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileMenuOpen]);

  const renderNavLink = (
    item: HeaderNavItem,
    className: string,
    onClick?: () => void,
  ) => {
    if (item.href.startsWith('#')) {
      return (
        <a
          key={`${item.href}:${item.label}`}
          href={item.href}
          onClick={onClick}
          className={className}
        >
          {item.label}
        </a>
      );
    }
    return (
      <Link
        key={`${item.href}:${item.label}`}
        href={item.href}
        onClick={onClick}
        className={className}
      >
        {item.label}
      </Link>
    );
  };

  return (
    <>
      <header
        ref={headerRef}
        className="sticky top-0 z-(--z-header) border-b border-slate-200/80 bg-white/85 text-slate-900 backdrop-blur-md transition-colors dark:border-slate-800/80 dark:bg-slate-950/85 dark:text-slate-100"
      >
        <div className="mx-auto flex h-[68px] w-full max-w-7xl items-center justify-between gap-1.5 px-2 sm:gap-4 sm:px-6 lg:px-8 xl:grid xl:grid-cols-[1fr_auto_1fr] xl:items-center xl:gap-6">
          {/* Left: Brand logo */}
          <Link
            href="/"
            className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg px-0.5 text-sm font-semibold tracking-tight text-slate-900 transition-colors hover:text-teal-700 dark:text-slate-50 dark:hover:text-teal-300 sm:shrink-0 sm:gap-2.5 sm:px-1 sm:text-heading-sm xl:col-start-1 xl:justify-self-start"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary-600 to-accent-600 text-static-white shadow-xs sm:h-9 sm:w-9"
            >
              <PublicBrandMark />
            </span>
            <span className="truncate sm:whitespace-nowrap">{messages.common.brandName}</span>
          </Link>

          {/* Middle: Centered navigation menus */}
          {items.length > 0 && (
            <nav
              aria-label={resolvedNavAriaLabel}
              className={cn(
                'items-center gap-6 xl:col-start-2 xl:justify-self-center',
                showResponsiveMenu ? 'hidden xl:flex' : 'flex flex-wrap gap-x-5 gap-y-1',
              )}
            >
              {items.map((item) =>
                renderNavLink(
                  item,
                  'inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-md px-1 text-sm font-medium text-slate-600 transition-colors hover:text-slate-950 dark:text-slate-300 dark:hover:text-white',
                ),
              )}
            </nav>
          )}

          {/* Right: Utility & auth actions */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2.5 xl:col-start-3 xl:justify-self-end">
            <ThemeToggle />
            <LanguageSwitcher />

            {hasExplicitAuthCtas && (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800',
                    showResponsiveMenu ? 'hidden sm:block' : 'block',
                  )}
                />
                {signInHref && (
                  <Link
                    href={signInHref}
                    className={cn(
                      'min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100/90 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white',
                      showResponsiveMenu ? 'hidden sm:inline-flex' : 'inline-flex',
                    )}
                  >
                    {signInLabel ?? messages.nav.signIn}
                  </Link>
                )}
                {primaryCtaHref && (
                  <Link
                    href={primaryCtaHref}
                    className={cn(
                      'min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-action-primary-background px-3.5 text-sm font-semibold text-action-primary-foreground shadow-[0_0_20px_-4px_color-mix(in_oklab,var(--color-primary-500)_45%,transparent)] transition-all hover:bg-action-primary-background-hover active:bg-action-primary-background-active',
                      showResponsiveMenu ? 'hidden sm:inline-flex' : 'inline-flex',
                    )}
                  >
                    {primaryCtaLabel ?? messages.nav.createAccount}
                  </Link>
                )}
              </>
            )}

            {actions}

            {showResponsiveMenu && (
              <button
                ref={mobileMenuTriggerRef}
                type="button"
                aria-label={
                  isMobileMenuOpen
                    ? messages.header.publicMenu.closeMenu
                    : messages.header.publicMenu.openMenu
                }
                aria-expanded={isMobileMenuOpen}
                aria-controls={mobileMenuId}
                onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200/90 bg-slate-100/80 text-slate-700 transition-colors hover:bg-slate-200/70 hover:text-slate-950 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/80 dark:hover:text-white xl:hidden"
              >
                {isMobileMenuOpen ? (
                  <CloseIcon className="h-4 w-4" />
                ) : (
                  <MenuIcon className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Responsive mobile/tablet section navigation dropdown (< xl) */}
        {showResponsiveMenu && isMobileMenuOpen && (
          <div
            ref={mobileMenuPanelRef}
            id={mobileMenuId}
            className="border-t border-slate-200/80 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/95 sm:px-6 xl:hidden"
          >
            <nav
              aria-label={messages.header.publicMenu.mobileNavAria}
              className="mx-auto flex max-w-7xl flex-col gap-1"
            >
              {items.map((item) =>
                renderNavLink(
                  item,
                  'flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800/80 dark:hover:text-white',
                  () => setIsMobileMenuOpen(false),
                ),
              )}

              {(signInHref || primaryCtaHref) && (
                <div className="mt-2 flex flex-col gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800/80 sm:hidden">
                  {signInHref && (
                    <Link
                      href={signInHref}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="flex min-h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {signInLabel ?? messages.nav.signIn}
                    </Link>
                  )}
                  {primaryCtaHref && (
                    <Link
                      href={primaryCtaHref}
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="flex min-h-11 items-center justify-center rounded-lg bg-action-primary-background px-4 text-sm font-semibold text-action-primary-foreground transition-colors hover:bg-action-primary-background-hover"
                    >
                      {primaryCtaLabel ?? messages.nav.createAccount}
                    </Link>
                  )}
                </div>
              )}
            </nav>
          </div>
        )}
      </header>
      {showOffline && (
        <OfflineBanner message={messages.header.connectivity.offline} />
      )}
      {showReconnected && (
        <ReconnectedBanner message={messages.header.connectivity.reconnected} />
      )}
    </>
  );
});

const HeaderQuickSearch = memo(function HeaderQuickSearch({
  containerRef,
  inputRef,
  mobileTriggerRef,
  searchListboxId,
  searchQuery,
  isSearchOpen,
  isMobileSearchOpen,
  filteredRoutes,
  messages,
  onToggleMobileSearch,
  onFocus,
  onChange,
  onResultClick,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  mobileTriggerRef: RefObject<HTMLButtonElement | null>;
  searchListboxId: string;
  searchQuery: string;
  isSearchOpen: boolean;
  isMobileSearchOpen: boolean;
  filteredRoutes: readonly QuickSearchRoute[];
  messages: Messages;
  onToggleMobileSearch: () => void;
  onFocus: () => void;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onResultClick: () => void;
}) {
  return (
    <div
      ref={containerRef}
      className="min-w-0 sm:relative sm:w-full sm:max-w-44 md:max-w-48 lg:max-w-72"
    >
      <button
        ref={mobileTriggerRef}
        type="button"
        aria-label={messages.header.quickSearch.ariaLabel}
        aria-expanded={isMobileSearchOpen}
        onClick={onToggleMobileSearch}
        className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:hidden"
      >
        <SearchIcon className="h-4 w-4" />
      </button>

      <div
        className={cn(
          isMobileSearchOpen
            ? 'absolute inset-x-0 top-full z-40 border-b border-slate-200/80 bg-white/95 px-3 py-2.5 shadow-md backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95 sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none'
            : 'hidden sm:block',
        )}
      >
        <div className="flex min-w-0 w-full items-center gap-2 rounded-full border border-slate-200/80 bg-slate-100/80 px-3.5 py-1.5 text-sm transition-colors focus-within:border-teal-500 focus-within:bg-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus-ring focus-within:ring-2 focus-within:ring-teal-500/20 dark:border-slate-700/70 dark:bg-slate-800/80 dark:focus-within:bg-slate-900">
          <SearchIcon className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="search"
            aria-label={messages.header.quickSearch.ariaLabel}
            aria-controls={isSearchOpen ? searchListboxId : undefined}
            placeholder={messages.header.quickSearch.placeholder}
            value={searchQuery}
            onFocus={onFocus}
            onChange={onChange}
            className="min-w-0 w-full bg-transparent text-sm text-slate-800 placeholder:font-light placeholder:text-slate-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
          />
        </div>

        {isSearchOpen && (
          <div
            id={searchListboxId}
            role="region"
            aria-label={messages.header.quickSearch.resultsAriaLabel}
            className="mt-2 w-full rounded-xl border border-slate-200/80 bg-white py-2 shadow-lg ring-1 ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900 dark:ring-white/10 sm:absolute sm:left-0 sm:top-full sm:z-50 sm:w-72"
          >
            {filteredRoutes.length > 0 ? (
              <ul className="flex flex-col">
                {filteredRoutes.map((route) => (
                  <li key={route.href}>
                    <Link
                      href={route.href}
                      onClick={onResultClick}
                      className="flex items-center justify-between px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-teal-50 hover:text-teal-700 dark:text-slate-200 dark:hover:bg-teal-500/10 dark:hover:text-teal-300 cursor-pointer"
                    >
                      <span className="font-medium">{route.label}</span>
                      <span className="text-xs text-slate-600 dark:text-slate-400">{route.href}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-2 text-xs text-slate-500 dark:text-slate-400">
                {messages.header.quickSearch.noMatches}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

const HeaderNotifications = memo(function HeaderNotifications({
  containerRef,
  triggerRef,
  notificationsId,
  isOpen,
  messages,
  onToggle,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  notificationsId: string;
  isOpen: boolean;
  messages: Messages;
  onToggle: () => void;
}) {
  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={messages.header.notifications.ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={notificationsId}
        onClick={onToggle}
        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
      >
        <BellIcon className="h-4 w-4" />
      </button>

      {isOpen && (
        <div
          id={notificationsId}
          role="dialog"
          aria-label={messages.header.notifications.ariaLabel}
          className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200/80 bg-white p-4 shadow-lg ring-1 ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900 dark:ring-white/10"
        >
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {messages.header.notifications.title}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {messages.header.notifications.empty}
          </p>
        </div>
      )}
    </div>
  );
});

const HeaderUserMenu = memo(function HeaderUserMenu({
  containerRef,
  triggerRef,
  cardRef,
  userMenuId,
  isOpen,
  isAdmin,
  displayName,
  initials,
  roleLabel,
  isSuspended,
  signOutAction,
  messages,
  t,
  onToggle,
  onTriggerKeyDown,
  onMenuKeyDown,
  onClose,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  userMenuId: string;
  isOpen: boolean;
  isAdmin: boolean;
  displayName: string;
  initials: string;
  roleLabel: string;
  isSuspended: boolean;
  signOutAction: () => Promise<void> | void;
  messages: Messages;
  t: TranslateFn;
  onToggle: () => void;
  onTriggerKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onMenuKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onClose: () => void;
}) {
  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={t('header.userMenu.triggerAriaLabel', {
          name: displayName,
        })}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-controls={userMenuId}
        onClick={onToggle}
        onKeyDown={onTriggerKeyDown}
        className="flex h-11 min-w-11 items-center justify-center rounded-full transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/80 lg:w-auto lg:gap-2.5 lg:pl-1 lg:pr-2 cursor-pointer"
      >
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-teal-600/20 bg-teal-600/10 text-xs font-semibold text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/15 dark:text-teal-300"
        >
          {initials}
        </span>
        <span className="hidden lg:flex lg:flex-col lg:items-start lg:text-left">
          <span className="max-w-[150px] truncate text-sm font-semibold leading-tight text-slate-800 dark:text-slate-100">
            {displayName}
          </span>
          {!isAdmin && (
            <span className="max-w-[150px] truncate text-xs leading-tight text-slate-500 dark:text-slate-400">
              {roleLabel}
            </span>
          )}
        </span>
        <ChevronDownIcon
          className={cn(
            'hidden h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 sm:block',
            isOpen && 'rotate-180',
          )}
        />
      </button>

      {isOpen && (
        <div
          ref={cardRef}
          id={userMenuId}
          role="menu"
          aria-label={messages.header.userMenu.menuAriaLabel}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-slate-200/80 bg-white py-2 shadow-lg ring-1 ring-slate-900/5 dark:border-slate-800 dark:bg-slate-900 dark:ring-white/10"
        >
          <div className="border-b border-slate-100 px-4 py-2 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
            {isAdmin
              ? messages.common.userFallback.admin
              : messages.header.userMenu.welcomeBack}
          </div>

          {!isAdmin && !isSuspended && (
            <Link
              href="/profile"
              role="menuitem"
              onClick={onClose}
              className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/80 dark:hover:text-white cursor-pointer"
            >
              <UserIcon className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{messages.nav.profile}</span>
            </Link>
          )}

          {!isAdmin && (
            <Link
              href="/settings"
              role="menuitem"
              onClick={onClose}
              className="flex items-center gap-2.5 px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/80 dark:hover:text-white cursor-pointer"
            >
              <SettingsIcon className="h-4 w-4 shrink-0 text-slate-400" />
              <span>{messages.nav.accountSettings}</span>
            </Link>
          )}

          {!isAdmin && (
            <div
              role="separator"
              className="my-1.5 border-t border-slate-100 dark:border-slate-800"
            />
          )}

          <form action={signOutAction} className="px-1">
            <button
              type="submit"
              role="menuitem"
              onClick={() => rotateTelemetrySessionId()}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10 cursor-pointer"
            >
              <LogOutIcon className="h-4 w-4 shrink-0" />
              <span>{messages.nav.signOut}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
});

export const Header = memo(function Header({
  variant = 'authenticated',
  nav,
  user,
  authenticated,
  signOutAction = logoutAction,
  isSuspended = false,
  actions,
  offline,
  onOpenMobileMenu,
  isMobileMenuOpen = false,
  sidebarId = 'app-sidebar',
  mobileTriggerRef,
}: HeaderProps) {
  const pathname = useSafePathname();
  const { locale, messages, t } = useI18n();
  const browserConnectivity = useSyncExternalStore(
    subscribeConnectivity,
    getConnectivitySnapshot,
    getServerConnectivity,
  );
  const bannerState: ConnectivityBannerState =
    offline === true
      ? 'offline'
      : offline === false
        ? 'online'
        : browserConnectivity;
  const showOffline = bannerState === 'offline';
  const showReconnected = bannerState === 'reconnected';

  const userMenuId = useId();
  const notificationsId = useId();
  const searchListboxId = useId();

  const [prevPathname, setPrevPathname] = useState(pathname);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (isUserMenuOpen) {
      setIsUserMenuOpen(false);
    }
    if (isNotificationsOpen) {
      setIsNotificationsOpen(false);
    }
    if (isSearchActive) {
      setIsSearchActive(false);
    }
    if (isMobileSearchOpen) {
      setIsMobileSearchOpen(false);
    }
  }

  const isSearchOpen = isSearchActive && searchQuery.trim().length > 0;

  const userMenuContainerRef = useRef<HTMLDivElement>(null);
  const userTriggerRef = useRef<HTMLButtonElement>(null);
  const userMenuCardRef = useRef<HTMLDivElement>(null);
  const notificationsContainerRef = useRef<HTMLDivElement>(null);
  const notificationsTriggerRef = useRef<HTMLButtonElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchTriggerRef = useRef<HTMLButtonElement>(null);
  const suppressSearchFocusOpenRef = useRef(false);

  const hasUser = Boolean(user);
  const userFullName =
    typeof user?.fullName === 'string' ? user.fullName : null;
  const userCurrentRole =
    typeof user?.currentRole === 'string' ? user.currentRole : null;
  const userEmail = typeof user?.email === 'string' ? user.email : null;
  const userPhone = typeof user?.phone === 'string' ? user.phone : null;

  const { displayName, initials, roleLabel } = useMemo(
    () =>
      resolveShellUserDisplay(
        hasUser
          ? {
              fullName: userFullName,
              currentRole: userCurrentRole,
              email: userEmail,
              phone: userPhone,
            }
          : null,
        locale,
        messages,
      ),
    [
      hasUser,
      userFullName,
      userCurrentRole,
      userEmail,
      userPhone,
      locale,
      messages,
    ],
  );

  const isAdminVariant = variant === 'admin';
  const effectiveDisplayName = isAdminVariant
    ? messages.common.userFallback.admin
    : displayName;
  const effectiveInitials = isAdminVariant ? 'AD' : initials;
  const effectiveRoleLabel = isAdminVariant ? '' : roleLabel;

  const quickSearchRoutes = useMemo(
    () => buildQuickSearchRoutes(variant, messages),
    [variant, messages],
  );

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return quickSearchRoutes.filter((item) => {
      if (isSuspended && item.restrictedWhenSuspended) return false;
      return (
        item.labelLower.includes(q) ||
        item.hrefLower.includes(q) ||
        item.keywords.includes(q)
      );
    });
  }, [searchQuery, isSuspended, quickSearchRoutes]);

  useEffect(() => {
    if (
      !isUserMenuOpen &&
      !isNotificationsOpen &&
      !isSearchOpen &&
      !isMobileSearchOpen
    ) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;

      if (
        isUserMenuOpen &&
        userMenuContainerRef.current &&
        !userMenuContainerRef.current.contains(target)
      ) {
        setIsUserMenuOpen(false);
      }
      if (
        isNotificationsOpen &&
        notificationsContainerRef.current &&
        !notificationsContainerRef.current.contains(target)
      ) {
        setIsNotificationsOpen(false);
      }
      if (
        (isSearchOpen || isMobileSearchOpen) &&
        searchContainerRef.current &&
        !searchContainerRef.current.contains(target)
      ) {
        setIsSearchActive(false);
        setIsMobileSearchOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;

      if (isUserMenuOpen) {
        event.preventDefault();
        setIsUserMenuOpen(false);
        userTriggerRef.current?.focus();
        return;
      }
      if (isNotificationsOpen) {
        event.preventDefault();
        setIsNotificationsOpen(false);
        notificationsTriggerRef.current?.focus();
        return;
      }
      if (isSearchOpen) {
        event.preventDefault();
        setIsSearchActive(false);
        suppressSearchFocusOpenRef.current = true;
        try {
          searchInputRef.current?.focus();
        } finally {
          suppressSearchFocusOpenRef.current = false;
        }
        return;
      }
      if (isMobileSearchOpen) {
        event.preventDefault();
        setIsMobileSearchOpen(false);
        mobileSearchTriggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUserMenuOpen, isNotificationsOpen, isSearchOpen, isMobileSearchOpen]);

  useEffect(() => {
    if (!isMobileSearchOpen) return;
    searchInputRef.current?.focus();
  }, [isMobileSearchOpen]);

  useEffect(() => {
    if (!isUserMenuOpen) return;
    const firstItem =
      userMenuCardRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    firstItem?.focus();
  }, [isUserMenuOpen]);

  const handleMenuKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(
        userMenuCardRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]',
        ) ?? [],
      );
      if (items.length === 0) return;

      event.preventDefault();
      const activeIdx = items.indexOf(document.activeElement as HTMLElement);
      const nextIdx =
        event.key === 'ArrowDown'
          ? activeIdx === -1
            ? 0
            : (activeIdx + 1) % items.length
          : activeIdx <= 0
            ? items.length - 1
            : activeIdx - 1;
      items[nextIdx]?.focus();
    },
    [],
  );

  const handleSearchFocus = useCallback(() => {
    if (suppressSearchFocusOpenRef.current) return;
    setIsSearchActive(true);
  }, []);

  const handleSearchChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setIsSearchActive(true);
  }, []);

  const handleSearchResultClick = useCallback(() => {
    setIsSearchActive(false);
    setIsMobileSearchOpen(false);
    setSearchQuery('');
  }, []);

  const handleToggleMobileSearch = useCallback(() => {
    setIsUserMenuOpen(false);
    setIsNotificationsOpen(false);
    setIsMobileSearchOpen((prev) => !prev);
  }, []);

  const handleToggleNotifications = useCallback(() => {
    setIsUserMenuOpen(false);
    setIsNotificationsOpen((prev) => !prev);
  }, []);

  const handleToggleUserMenu = useCallback(() => {
    setIsNotificationsOpen(false);
    setIsUserMenuOpen((prev) => !prev);
  }, []);

  const handleCloseUserMenu = useCallback(() => {
    setIsUserMenuOpen(false);
  }, []);

  const handleUserTriggerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setIsNotificationsOpen(false);
        if (isUserMenuOpen) {
          userMenuCardRef.current
            ?.querySelector<HTMLElement>('[role="menuitem"]')
            ?.focus();
        } else {
          setIsUserMenuOpen(true);
        }
      }
    },
    [isUserMenuOpen],
  );

  if (variant === 'public') {
    const isAuthenticated = authenticated ?? hasUser;
    return (
      <PublicHeader
        nav={nav}
        authenticated={isAuthenticated}
        actions={actions}
        offline={offline}
      />
    );
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-0.5 border-b border-slate-200/80 bg-white/90 px-1 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85 sm:gap-3 sm:px-4 lg:px-8">
        {/* Left Area: Mobile drawer trigger + Quick Search */}
        <div className="flex min-w-0 flex-1 items-center gap-0 sm:gap-3">
          {onOpenMobileMenu && (
            <button
              ref={mobileTriggerRef}
              type="button"
              aria-label={messages.nav.sidebar.openSidebar}
              aria-expanded={isMobileMenuOpen}
              aria-controls={sidebarId}
              onClick={onOpenMobileMenu}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:hidden cursor-pointer"
            >
              <MenuIcon className="h-5 w-5" />
            </button>
          )}

          <HeaderQuickSearch
            containerRef={searchContainerRef}
            inputRef={searchInputRef}
            mobileTriggerRef={mobileSearchTriggerRef}
            searchListboxId={searchListboxId}
            searchQuery={searchQuery}
            isSearchOpen={isSearchOpen}
            isMobileSearchOpen={isMobileSearchOpen}
            filteredRoutes={filteredRoutes}
            messages={messages}
            onToggleMobileSearch={handleToggleMobileSearch}
            onFocus={handleSearchFocus}
            onChange={handleSearchChange}
            onResultClick={handleSearchResultClick}
          />
        </div>

        {/* Right Utility & User Profile Area */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2.5">
          <ThemeToggle />

          {!isAdminVariant && (
            <>
              <LanguageSwitcher />

              <HeaderNotifications
                containerRef={notificationsContainerRef}
                triggerRef={notificationsTriggerRef}
                notificationsId={notificationsId}
                isOpen={isNotificationsOpen}
                messages={messages}
                onToggle={handleToggleNotifications}
              />
            </>
          )}

          <span
            aria-hidden="true"
            className="hidden h-6 w-px bg-slate-200 dark:bg-slate-800 sm:block"
          />

          {/* User Profile Trigger & Dropdown Menu */}
          <HeaderUserMenu
            containerRef={userMenuContainerRef}
            triggerRef={userTriggerRef}
            cardRef={userMenuCardRef}
            userMenuId={userMenuId}
            isOpen={isUserMenuOpen}
            isAdmin={isAdminVariant}
            displayName={effectiveDisplayName}
            initials={effectiveInitials}
            roleLabel={effectiveRoleLabel}
            isSuspended={isSuspended}
            signOutAction={signOutAction}
            messages={messages}
            t={t}
            onToggle={handleToggleUserMenu}
            onTriggerKeyDown={handleUserTriggerKeyDown}
            onMenuKeyDown={handleMenuKeyDown}
            onClose={handleCloseUserMenu}
          />
        </div>
      </header>

      {showOffline && (
        <OfflineBanner message={messages.header.connectivity.offline} />
      )}
      {showReconnected && (
        <ReconnectedBanner message={messages.header.connectivity.reconnected} />
      )}
    </>
  );
});
