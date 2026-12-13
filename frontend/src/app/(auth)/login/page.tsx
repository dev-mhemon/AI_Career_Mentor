import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthenticatedHomeDestination } from "@/lib/auth/user";
import { sanitizeLoginNextPath } from "@/lib/auth/next-path";
import {
  LOGIN_HINT_COOKIE,
  OAUTH_HINT_COOKIE,
  POST_RESET_LOGIN_HINT_COOKIE,
  parseOAuthLoginCookieHint,
  parsePostResetLoginCookieHint,
  parseRememberedLoginCookieHint,
  type LoginChannel,
  type OAuthLoginHint,
  type PostResetLoginHint,
  type RememberedLoginHint,
} from "@/lib/auth/remember-login";
import { LoginForm } from "@/components/auth/login-form";
import type { MessageKey } from "@/lib/i18n";
import { getServerTranslations } from "@/lib/i18n/server";

/**
 * Screen 02: Login page — Server Component enforcing route access.
 * Authenticated users redirect immediately to /dashboard unless displaying an auth error or account deletion notice; unauthenticated or recovery-needed users display the login shell.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const awaitedSearchParams = await searchParams;
  const errorCode = awaitedSearchParams?.error;
  const hasErrorParam =
    typeof errorCode === "string"
      ? errorCode.trim().length > 0
      : Array.isArray(errorCode) &&
        errorCode.some((value) => value.trim().length > 0);
  const resetSuccess = awaitedSearchParams?.reset === "success";
  const rawChannel = awaitedSearchParams?.channel;
  const channelParam: LoginChannel | undefined =
    rawChannel === "email" || rawChannel === "phone" ? rawChannel : undefined;
  const isVerified = awaitedSearchParams?.verified === "true";
  const rawNext = awaitedSearchParams?.next;
  const safeNextPath = sanitizeLoginNextPath(
    Array.isArray(rawNext) ? rawNext[0] : rawNext,
  );

  let hasAccountDeletedCookie = false;
  let initialRememberedLogin: RememberedLoginHint | null | undefined = undefined;
  let initialOAuthHint: OAuthLoginHint | null | undefined = undefined;
  let initialResetLogin: PostResetLoginHint | undefined = undefined;
  try {
    const cookieStore = await cookies();
    hasAccountDeletedCookie =
      cookieStore.get("account_deleted")?.value === "true";
    initialRememberedLogin = parseRememberedLoginCookieHint(
      cookieStore.get(LOGIN_HINT_COOKIE)?.value,
    );
    initialOAuthHint = parseOAuthLoginCookieHint(
      cookieStore.get(OAUTH_HINT_COOKIE)?.value,
    );
    if (resetSuccess) {
      const parsedReset = parsePostResetLoginCookieHint(
        cookieStore.get(POST_RESET_LOGIN_HINT_COOKIE)?.value,
      );
      if (parsedReset && (!channelParam || parsedReset.channel === channelParam)) {
        initialResetLogin = parsedReset;
      }
    }
  } catch {
    initialRememberedLogin = undefined;
    initialOAuthHint = undefined;
    initialResetLogin = undefined;
  }

  const hasDeletedParam =
    awaitedSearchParams?.deleted === "true" ||
    awaitedSearchParams?.deleted === "1" ||
    awaitedSearchParams?.notice === "account_deleted";
  const isDeleted = hasDeletedParam || hasAccountDeletedCookie;
  if (isDeleted) {
    initialRememberedLogin = null;
    initialOAuthHint = null;
    initialResetLogin = undefined;
  }

  const initialChannel: LoginChannel | undefined =
    !isDeleted && resetSuccess
      ? (initialResetLogin?.channel ?? channelParam)
      : undefined;

  if (!hasErrorParam && !isDeleted) {
    const homeDestination = await getAuthenticatedHomeDestination();
    if (homeDestination) {
      redirect(
        homeDestination === "/dashboard" && safeNextPath
          ? safeNextPath
          : homeDestination,
      );
    }
  }
  const { t } = await getServerTranslations();
  let initialError: string | undefined;
  let initialErrorKey: MessageKey | undefined;

  if (errorCode === "oauth_failed") {
    initialErrorKey = "auth.login.oauthFailedError";
    initialError = t(initialErrorKey);
  } else if (errorCode === "sync_failed") {
    initialErrorKey = "auth.login.syncFailedError";
    initialError = t(initialErrorKey);
  }

  const successMessage = resetSuccess
    ? t("auth.login.resetSuccessMessage")
    : isVerified
    ? t("auth.login.emailVerifiedMessage")
    : undefined;
  const toastMessage = hasDeletedParam
    ? t("auth.common.accountDeletedToast")
    : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-heading-lg text-text-primary">
          {t("auth.login.heading")}
        </h1>
        <p className="text-body-sm text-text-secondary">
          {t("auth.login.subheading")}
        </p>
      </div>
      <LoginForm
        initialError={initialError}
        initialErrorKey={initialErrorKey}
        successMessage={successMessage}
        toastMessage={toastMessage}
        initialRememberedLogin={initialRememberedLogin}
        initialOAuthHint={initialOAuthHint}
        initialResetLogin={initialResetLogin}
        initialChannel={initialChannel}
        clearSavedLogin={isDeleted}
        nextPath={safeNextPath ?? undefined}
      />
    </div>
  );
}
