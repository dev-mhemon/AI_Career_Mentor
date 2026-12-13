"use client";

import {
  memo,
  type ChangeEvent,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { forgotPasswordAction, type AuthActionResult } from "@/lib/auth/actions";
import { resolveFieldError } from "@/lib/api/error-mapper";
import {
  AuthAlert,
  focusFirstInvalidControl,
  isCooldownWaitResult,
  useDismissedActionState,
} from "@/components/auth/auth-alert";
import { formatCountdown } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import {
  saveVerificationDraft,
  loadVerificationDraft,
  clearVerificationDraft,
  setPersistedCooldown,
  MAX_COOLDOWN_DURATION_SECONDS,
  type VerificationChannel,
  type VerificationDraft,
} from "@/lib/auth/verification-draft";
import { useResendCooldown } from "@/lib/auth/use-resend-cooldown";
import {
  validateBdPhone,
  validateEmail,
} from "@/lib/validation/auth-schemas";
import { useI18n } from "@/lib/i18n";

const MemoizedTabs = memo(Tabs);
const MemoizedInput = memo(Input);

/**
 * Screen 05: Password Recovery Form component.
 * Dispatches password recovery challenge (EP-A08) and persists R18 recovery draft.
 */
export function ForgotPasswordForm() {
  const { locale, messages, t } = useI18n();
  const [state, formAction, isPending] = useActionState<
    AuthActionResult,
    FormData
  >(forgotPasswordAction, {});

  const forgotTabItems = useMemo(
    () => [
      { id: "email", label: t("auth.common.emailTab"), panel: null },
      { id: "phone", label: t("auth.common.phoneTab"), panel: null },
    ],
    [t],
  );

  const [channel, setChannel] = useState<VerificationChannel>("email");
  const [identifier, setIdentifier] = useState("");
  const [clientError, setClientError] = useState<string | undefined>();
  const {
    visibleState: visibleAlertState,
    isDismissed,
    dismiss: dismissAlert,
    onFormActivity,
  } = useDismissedActionState(state);
  const normalizedCandidate = useMemo(() => {
    if (!identifier.trim()) return null;
    const check =
      channel === "email"
        ? validateEmail(identifier)
        : validateBdPhone(identifier);
    return check.ok ? check.value : null;
  }, [channel, identifier]);

  const {
    cooldown,
    isCooldownHydrated,
    startCooldown,
    clearCooldown,
  } = useResendCooldown({
    channel,
    identifier: normalizedCandidate,
  });
  const cooldownActionsRef = useRef({ startCooldown, clearCooldown });
  useEffect(() => {
    cooldownActionsRef.current = { startCooldown, clearCooldown };
  }, [startCooldown, clearCooldown]);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const previousDraftRef = useRef<VerificationDraft | null>(null);
  const submittedCooldownTargetRef = useRef<{
    channel: VerificationChannel;
    identifier: string;
  } | null>(null);

  useEffect(() => {
    if (state?.error) {
      const target = submittedCooldownTargetRef.current;
      const isCooldown = isCooldownWaitResult(state);
      if (isCooldown) {
        const secs = Math.min(
          typeof state.retryAfterSeconds === "number" &&
            state.retryAfterSeconds > 0
            ? state.retryAfterSeconds
            : 60,
          MAX_COOLDOWN_DURATION_SECONDS,
        );
        cooldownActionsRef.current.startCooldown(
          secs,
          undefined,
          target?.identifier,
        );
      } else if (target) {
        cooldownActionsRef.current.clearCooldown(target.identifier);
      }
      submittedCooldownTargetRef.current = null;
      if (previousDraftRef.current) {
        const originalExpiresAtMs = new Date(
          previousDraftRef.current.expires_at,
        ).getTime();
        if (!Number.isFinite(originalExpiresAtMs) || originalExpiresAtMs <= Date.now()) {
          clearVerificationDraft();
          previousDraftRef.current = null;
          return;
        }
        const remainingSeconds = Math.max(
          1,
          Math.floor((originalExpiresAtMs - Date.now()) / 1000),
        );
        saveVerificationDraft({
          channel: previousDraftRef.current.channel,
          identifier: previousDraftRef.current.normalized_identifier,
          contactMasked: previousDraftRef.current.contact_masked,
          expiresInSeconds: remainingSeconds,
          context: previousDraftRef.current.context,
        });
        previousDraftRef.current = null;
      } else {
        const { draft: loaded } = loadVerificationDraft(
          null,
          Date.now(),
          "password_recovery",
        );
        if (loaded?.context === "password_recovery") {
          clearVerificationDraft();
        }
      }
    }
  }, [state]);

  const handleTabChange = useCallback(
    (id: string) => {
      setChannel(id as VerificationChannel);
      setIdentifier("");
      setClientError(undefined);
      dismissAlert();
    },
    [dismissAlert],
  );

  const handleIdentifierChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setIdentifier(e.target.value);
      if (stateRef.current?.fieldErrors?.identifier) dismissAlert();
      setClientError(undefined);
    },
    [dismissAlert],
  );

  return (
    <div className="flex flex-col gap-6">
      <MemoizedTabs
        aria-label={t("auth.forgotPassword.methodAria")}
        variant="segmented_pill"
        idPrefix="forgot"
        hidePanels
        disabled={isPending}
        value={channel}
        onValueChange={handleTabChange}
        items={forgotTabItems}
      />

      <div
        role="tabpanel"
        id="forgot-panel"
        aria-label={
          channel === "email"
            ? t("auth.forgotPassword.panelEmailAria")
            : t("auth.forgotPassword.panelPhoneAria")
        }
      >
        <form
          action={formAction}
          noValidate
          onFocusCapture={onFormActivity}
          onChangeCapture={onFormActivity}
          onSubmit={(e) => {
            if (cooldown > 0) {
              e.preventDefault();
              return;
            }
            const form = e.currentTarget;
            const check =
              channel === "email"
                ? validateEmail(identifier, locale)
                : validateBdPhone(identifier, locale);
            if (!check.ok) {
              e.preventDefault();
              setClientError(check.error);
              focusFirstInvalidControl(form);
              return;
            }
            const normalized = check.value;
            setClientError(undefined);
            if (channel === "email") {
              const el = form.elements.namedItem("identifier") as HTMLInputElement | null;
              if (el) el.value = normalized;
            }
            const { draft: existing } = loadVerificationDraft(null, Date.now());
            if (existing) {
              previousDraftRef.current = existing;
            }
            const savedDraft = saveVerificationDraft({
              channel,
              identifier: normalized,
              context: "password_recovery",
            });
            if (!savedDraft) {
              e.preventDefault();
              setClientError(t("auth.forgotPassword.storageUnavailableError"));
              return;
            }
            submittedCooldownTargetRef.current = { channel, identifier: normalized };
            const nowMs = Date.now();
            setPersistedCooldown(channel, nowMs + 60 * 1000, 60, nowMs, normalized);
          }}
          className="flex flex-col gap-4"
        >
          {channel === "email" ? (
            <MemoizedInput
              key="email"
              id="identifier"
              name="identifier"
              variant="email"
              label={t("auth.common.emailLabel")}
              required
              readOnly={isPending}
              value={identifier}
              error={
                clientError ??
                (isDismissed
                  ? undefined
                  : resolveFieldError(
                      state?.fieldErrors?.identifier,
                      state?.fieldErrorKeys?.identifier,
                      locale,
                      messages,
                    ))
              }
              onChange={handleIdentifierChange}
              placeholder={t("auth.common.emailPlaceholder")}
            />
          ) : (
            <MemoizedInput
              key="phone"
              id="identifier"
              name="identifier"
              variant="phone_bd"
              label={t("auth.common.phoneLabel")}
              required
              readOnly={isPending}
              value={identifier}
              error={
                clientError ??
                (isDismissed
                  ? undefined
                  : resolveFieldError(
                      state?.fieldErrors?.identifier,
                      state?.fieldErrorKeys?.identifier,
                      locale,
                      messages,
                    ))
              }
              onChange={handleIdentifierChange}
              placeholder={t("auth.common.phonePlaceholder")}
            />
          )}

          <AuthAlert
            result={
              isCooldownWaitResult(visibleAlertState) ? null : visibleAlertState
            }
          />

          <Button
            type="submit"
            size="lg"
            fullWidth
            isLoading={isPending}
            loadingText={t("auth.forgotPassword.submittingButton")}
            disabled={cooldown > 0 || isPending}
          >
            {t("auth.forgotPassword.submitButton")}
          </Button>
          {cooldown > 0 && (
            <p
              className="text-center text-body-sm text-text-secondary tabular-nums"
              aria-live="off"
              data-testid="forgot-password-cooldown"
            >
              {t("auth.forgotPassword.resendAvailableInPrefix")}{" "}
              <span className="font-mono font-medium">
                {formatCountdown(cooldown)}
              </span>
            </p>
          )}
          <div
            role="region"
            aria-live="polite"
            aria-label={t("auth.forgotPassword.cooldownAria")}
            className="sr-only"
          >
            {isCooldownHydrated && cooldown > 0
              ? t("auth.forgotPassword.cooldownStartedSr")
              : isCooldownHydrated && cooldown === 0
                ? t("auth.forgotPassword.cooldownReadySr")
                : ""}
          </div>
        </form>
      </div>

      <p className="text-center text-body-sm text-text-secondary">
        {t("auth.forgotPassword.rememberPasswordPrompt")}{" "}
        <Link
          href="/login"
          className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
        >
          {t("auth.forgotPassword.signInLink")}
        </Link>
      </p>
    </div>
  );
}
