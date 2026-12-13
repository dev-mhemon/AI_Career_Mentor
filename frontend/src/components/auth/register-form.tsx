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
import { registerAction, type AuthActionResult } from "@/lib/auth/actions";
import {
  resolveFieldError as resolveActionFieldError,
  type FieldErrorKeySpec,
} from "@/lib/api/error-mapper";
import { trackEvent } from "@/lib/telemetry/telemetry";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import {
  AuthAlert,
  focusFirstInvalidControl,
  useDismissedActionState,
} from "@/components/auth/auth-alert";
import { PasswordStrengthHint } from "@/components/auth/password-strength-hint";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import {
  saveVerificationDraft,
  clearVerificationDraft,
} from "@/lib/auth/verification-draft";
import {
  PASSWORD_MAX,
  validateBdPhone,
  validateEmail,
  validatePassword,
  validatePasswordMatch,
} from "@/lib/validation/auth-schemas";
import {
  useI18n,
  type Locale,
  type Messages,
  type TranslateFn,
} from "@/lib/i18n";

type LocalizedFieldError =
  | string
  | ((locale: Locale, t: TranslateFn, messages?: Messages) => string);

function validationErrorText<T>(
  result: { ok: true; value: T } | { ok: false; error: string },
): string {
  return result.ok ? "" : result.error;
}

function resolveFieldError(
  error: LocalizedFieldError | undefined,
  locale: Locale,
  t: TranslateFn,
  messages?: Messages,
): string | undefined {
  if (!error) return undefined;
  return typeof error === "function" ? error(locale, t, messages) : error;
}

type Channel = "email" | "phone";

const MemoizedTabs = memo(Tabs);
const MemoizedInput = memo(Input);
const MemoizedCheckbox = memo(Checkbox);

/**
 * Registration form component for email and phone account creation.
 * Saves sanitized R18 verification draft in sessionStorage before navigation.
 */
export function RegisterForm() {
  const { locale, messages, t } = useI18n();
  const formRef = useRef<HTMLFormElement>(null);
  const [activeTab, setActiveTab] = useState<Channel>("email");
  const [submittedChannel, setSubmittedChannel] = useState<Channel | null>(
    null,
  );
  const [emailValue, setEmailValue] = useState("");
  const [phoneValue, setPhoneValue] = useState("");
  const identifier = activeTab === "email" ? emailValue : phoneValue;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [acceptedPrivacyPolicy, setAcceptedPrivacyPolicy] = useState(false);
  const [emailError, setEmailError] = useState<
    LocalizedFieldError | undefined
  >();
  const [phoneError, setPhoneError] = useState<
    LocalizedFieldError | undefined
  >();
  const [clientErrors, setClientErrors] = useState<
    Record<string, LocalizedFieldError>
  >({});
  const [dismissedServer, setDismissedServer] = useState<{
    ref: AuthActionResult;
    fields: Set<string>;
  } | null>(null);

  const registerTabItems = useMemo(
    () => [
      { id: "email", label: t("auth.common.emailTab"), panel: null },
      { id: "phone", label: t("auth.common.phoneTab"), panel: null },
    ],
    [t],
  );
  const signInInsteadAction = useMemo(
    () => ({ label: t("auth.register.signInInstead"), href: "/login" }),
    [t],
  );
  const privacyConsentSuffix = t("auth.register.privacyConsentSuffix");
  const privacyConsentLabel = useMemo(
    () => (
      <>
        {t("auth.register.privacyConsentPrefix")}{" "}
        <Link
          href="/privacy-policy"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
          onClick={(event) => event.stopPropagation()}
        >
          {t("auth.register.privacyConsentLink")}
        </Link>
        {privacyConsentSuffix ? ` ${privacyConsentSuffix}` : null}
      </>
    ),
    [privacyConsentSuffix, t],
  );

  const [state, formAction, isPending] = useActionState<
    AuthActionResult,
    FormData
  >(async (prevState, formData) => {
    const channel: Channel =
      formData.get("type") === "phone" ? "phone" : "email";
    trackEvent({
      event_name: "auth_signup_submitted",
      feature_key: "auth",
      screen_name: "register",
      metadata: { channel },
    });
    const result = await registerAction(prevState, formData);
    const toContactServerError = (
      rawError: string | undefined,
      keySpec: FieldErrorKeySpec | undefined,
    ): LocalizedFieldError | undefined => {
      if (keySpec !== undefined) {
        return (l, _tr, m) =>
          resolveActionFieldError(rawError, keySpec, l, m) ?? rawError ?? "";
      }
      return rawError;
    };
    const emailFromResult =
      toContactServerError(
        result?.fieldErrors?.email,
        result?.fieldErrorKeys?.email,
      ) ??
      (channel === "email"
        ? (toContactServerError(
            result?.fieldErrors?.identifier,
            result?.fieldErrorKeys?.identifier,
          ) ??
          (result?.code === "CONTACT_ALREADY_REGISTERED"
            ? ((_l, tr) => tr("errors.emailAlreadyRegistered"))
            : undefined))
        : undefined);
    const phoneFromResult =
      toContactServerError(
        result?.fieldErrors?.phone,
        result?.fieldErrorKeys?.phone,
      ) ??
      (channel === "phone"
        ? (toContactServerError(
            result?.fieldErrors?.identifier,
            result?.fieldErrorKeys?.identifier,
          ) ??
          (result?.code === "CONTACT_ALREADY_REGISTERED"
            ? ((_l, tr) => tr("errors.phoneAlreadyRegistered"))
            : undefined))
        : undefined);

    if (channel === "email") {
      setEmailError(() => emailFromResult);
      if (phoneFromResult !== undefined) {
        setPhoneError(() => phoneFromResult);
      }
    } else {
      setPhoneError(() => phoneFromResult);
      if (emailFromResult !== undefined) {
        setEmailError(() => emailFromResult);
      }
    }
    return result;
  }, {});

  useEffect(() => {
    if (state?.error || state?.fieldErrors) {
      clearVerificationDraft();
    }
    const form = formRef.current;
    if (!form) return;
    const hasContactFieldError = Boolean(
      state?.fieldErrors?.identifier ||
        state?.fieldErrors?.email ||
        state?.fieldErrors?.phone ||
        state?.code === "CONTACT_ALREADY_REGISTERED",
    );
    const hasAnyServerFieldError =
      hasContactFieldError ||
      Boolean(state?.fieldErrors && Object.keys(state.fieldErrors).length > 0);
    if (!hasAnyServerFieldError) return;
    const target = hasContactFieldError
      ? form.querySelector<HTMLElement>("#identifier")
      : form.querySelector<HTMLElement>(
          'input[aria-invalid="true"], textarea[aria-invalid="true"], select[aria-invalid="true"], [data-invalid="true"]',
        );
    if (!target) return;
    target.scrollIntoView?.({ behavior: "smooth", block: "center" });
    target.focus();
  }, [state]);

  const stateRef = useRef(state);
  const confirmRef = useRef(confirm);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    confirmRef.current = confirm;
  }, [confirm]);

  // Preserve values typed or autofilled into SSR inputs before React hydration completes
  // (e.g. WebKit / slow networks, matching LoginForm pre-hydration sync).
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const idEl = form.elements.namedItem(
      "identifier",
    ) as HTMLInputElement | null;
    const pwEl = form.elements.namedItem(
      "password",
    ) as HTMLInputElement | null;
    const confirmEl = form.elements.namedItem(
      "confirmPassword",
    ) as HTMLInputElement | null;
    const consentEl = form.elements.namedItem(
      "privacy_consent",
    ) as HTMLInputElement | null;

    const initialEmail = idEl?.value ?? "";
    const initialPw = pwEl?.value ?? "";
    const initialConfirm = confirmEl?.value ?? "";
    const initialConsent = Boolean(consentEl?.checked);

    if (!initialEmail && !initialPw && !initialConfirm && !initialConsent) {
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (initialEmail) {
        setEmailValue((prev) => prev || initialEmail);
      }
      if (initialPw) {
        setPassword((prev) => prev || initialPw);
      }
      if (initialConfirm) {
        setConfirm((prev) => prev || initialConfirm);
      }
      if (initialConsent) {
        setAcceptedPrivacyPolicy((prev) => prev || true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setFieldError = useCallback(
    (field: string, error?: LocalizedFieldError) =>
      setClientErrors((prev) => {
        if (!error) {
          if (!prev[field]) return prev;
          const next = { ...prev };
          delete next[field];
          return next;
        }
        if (prev[field] === error) return prev;
        return { ...prev, [field]: error };
      }),
    [],
  );

  const dismissServerField = useCallback(
    (field: string) =>
      setDismissedServer((prev) => {
        const currentState = stateRef.current;
        if (!currentState?.fieldErrors?.[field]) return prev;
        if (prev?.ref === currentState && prev.fields.has(field)) return prev;
        const fields = new Set(
          prev?.ref === currentState ? prev.fields : [],
        );
        fields.add(field);
        return { ref: currentState, fields };
      }),
    [],
  );

  const serverFieldError = (field: string) =>
    dismissedServer?.ref === state && dismissedServer.fields.has(field)
      ? undefined
      : resolveActionFieldError(
          state?.fieldErrors?.[field],
          state?.fieldErrorKeys?.[field],
          locale,
          messages,
        );

  const handleEmailContactChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setEmailValue(e.target.value);
      setEmailError(undefined);
    },
    [],
  );

  const handlePhoneContactChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setPhoneValue(e.target.value);
      setPhoneError(undefined);
    },
    [],
  );

  const handlePasswordChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value;
      setPassword(v);
      dismissServerField("password");
      setFieldError("password", undefined);
      const currentConfirm = confirmRef.current;
      if (currentConfirm && validatePasswordMatch(v, currentConfirm).ok) {
        setFieldError("confirmPassword", undefined);
      }
    },
    [dismissServerField, setFieldError],
  );

  const handleConfirmChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setConfirm(e.target.value);
      dismissServerField("confirmPassword");
      setFieldError("confirmPassword", undefined);
    },
    [dismissServerField, setFieldError],
  );

  const handleConsentChange = useCallback(
    (checked: boolean) => {
      setAcceptedPrivacyPolicy(checked);
      setFieldError("consent", undefined);
    },
    [setFieldError],
  );

  const identifierError = resolveFieldError(
    activeTab === "phone" ? phoneError : emailError,
    locale,
    t,
    messages,
  );
  const passwordError =
    resolveFieldError(clientErrors.password, locale, t, messages) ??
    serverFieldError("password");
  const confirmError =
    resolveFieldError(clientErrors.confirmPassword, locale, t, messages) ??
    serverFieldError("confirmPassword");
  const {
    visibleState: visibleAlertState,
    dismiss: dismissAlert,
    onFormActivity,
  } = useDismissedActionState(state);

  const handleTabChange = useCallback(
    (id: string) => {
      setActiveTab(id as Channel);
      dismissAlert();
    },
    [dismissAlert],
  );

  const conflict = visibleAlertState?.status === 409;
  const isDuplicateContactConflict =
    state?.code === "CONTACT_ALREADY_REGISTERED";
  const stateMatchesActiveChannel =
    (submittedChannel ?? activeTab) === activeTab;
  const suppressBottomAlert =
    isDuplicateContactConflict ||
    Boolean(
      stateMatchesActiveChannel &&
        (state?.fieldErrors?.identifier || state?.fieldErrors?.[activeTab]),
    );

  return (
    <div className="flex flex-col gap-6">
      <MemoizedTabs
        aria-label={t("auth.register.methodAria")}
        variant="segmented_pill"
        idPrefix="register"
        hidePanels
        disabled={isPending}
        value={activeTab}
        onValueChange={handleTabChange}
        items={registerTabItems}
      />

      <div
        role="tabpanel"
        id="register-panel"
        aria-label={
          activeTab === "email"
            ? t("auth.register.panelEmailAria")
            : t("auth.register.panelPhoneAria")
        }
      >
        <form
          ref={formRef}
          action={formAction}
          noValidate
          onFocusCapture={onFormActivity}
          onChangeCapture={onFormActivity}
          onSubmit={(e) => {
            const form = e.currentTarget;
            const consentEl = form.elements.namedItem("privacy_consent") as HTMLInputElement;
            const errors: Record<string, LocalizedFieldError> = {};

            const idSnapshot = identifier;
            const tabSnapshot = activeTab;
            const id =
              tabSnapshot === "email"
                ? validateEmail(idSnapshot, locale)
                : validateBdPhone(idSnapshot, locale);
            const pwSnapshot = password;
            const pw = validatePassword(pwSnapshot, locale);
            if (!pw.ok) {
              errors.password = (l) =>
                validationErrorText(validatePassword(pwSnapshot, l));
            }
            const confirmSnapshot = confirm;
            const match = validatePasswordMatch(
              pwSnapshot,
              confirmSnapshot,
              locale,
            );
            if (!match.ok) {
              errors.confirmPassword = (l) =>
                validationErrorText(
                  validatePasswordMatch(pwSnapshot, confirmSnapshot, l),
                );
            }
            if (!acceptedPrivacyPolicy && !consentEl?.checked) {
              errors.consent = (_l, tr) =>
                tr("auth.register.privacyConsentRequired");
            }

            if (!id.ok || Object.keys(errors).length) {
              e.preventDefault();
              if (tabSnapshot === "email") {
                setEmailError(
                  id.ok
                    ? undefined
                    : () => (l: Locale) =>
                        validationErrorText(validateEmail(idSnapshot, l)),
                );
              } else {
                setPhoneError(
                  id.ok
                    ? undefined
                    : () => (l: Locale) =>
                        validationErrorText(validateBdPhone(idSnapshot, l)),
                );
              }
              setClientErrors(errors);
              if (!id.ok) {
                form.querySelector<HTMLElement>("#identifier")?.focus();
              } else {
                focusFirstInvalidControl(form);
              }
              return;
            }
            if (activeTab === "email") {
              setEmailError(undefined);
            } else {
              setPhoneError(undefined);
            }
            setClientErrors({});
            setSubmittedChannel(activeTab);
            if (id.ok) {
              if (activeTab === "email") {
                const emailEl = form.elements.namedItem("identifier") as HTMLInputElement | null;
                if (emailEl) emailEl.value = id.value;
              }
              saveVerificationDraft({
                channel: activeTab,
                identifier: id.value,
                context: "registration",
              });
            }
          }}
          className="flex flex-col gap-4"
        >
          <input type="hidden" name="type" value={activeTab} />

          {activeTab === "email" ? (
            <MemoizedInput
              key="email"
              id="identifier"
              name="identifier"
              variant="email"
              label={t("auth.common.emailLabel")}
              required
              readOnly={isPending}
              value={identifier}
              error={identifierError}
              onChange={handleEmailContactChange}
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
              error={identifierError}
              onChange={handlePhoneContactChange}
              hint={t("auth.common.phoneHint")}
              placeholder={t("auth.common.phonePlaceholder")}
            />
          )}

          <div className="flex flex-col gap-2">
            <MemoizedInput
              id="password"
              name="password"
              variant="password"
              label={t("auth.common.passwordLabel")}
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={PASSWORD_MAX}
              readOnly={isPending}
              value={password}
              error={passwordError}
              onChange={handlePasswordChange}
              placeholder={t("auth.common.passwordPlaceholder")}
            />
            <PasswordStrengthHint password={password} />
          </div>

          <MemoizedInput
            id="confirmPassword"
            name="confirmPassword"
            variant="password"
            label={t("auth.register.confirmPasswordLabel")}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={PASSWORD_MAX}
            readOnly={isPending}
            value={confirm}
            error={confirmError}
            onChange={handleConfirmChange}
            placeholder={t("auth.register.confirmPasswordPlaceholder")}
          />

          <MemoizedCheckbox
            id="privacy_consent"
            name="privacy_consent"
            label={privacyConsentLabel}
            required
            checked={acceptedPrivacyPolicy}
            readOnly={isPending}
            error={resolveFieldError(clientErrors.consent, locale, t)}
            onChange={handleConsentChange}
          />

          <AuthAlert
            result={suppressBottomAlert ? null : visibleAlertState}
            action={
              conflict && !suppressBottomAlert
                ? signInInsteadAction
                : undefined
            }
          />

          <Button
            type="submit"
            size="lg"
            fullWidth
            isLoading={isPending}
            loadingText={t("auth.register.submittingButton")}
          >
            {t("auth.register.submitButton")}
          </Button>
        </form>
      </div>

      <div className="relative flex items-center">
        <div className="flex-1 border-t border-border-default" />
        <span className="px-3 text-body-sm text-text-muted">
          {t("auth.common.orDivider")}
        </span>
        <div className="flex-1 border-t border-border-default" />
      </div>

      <OAuthButtons />

      <p className="text-center text-body-sm text-text-secondary">
        {t("auth.register.haveAccountPrompt")}{" "}
        <Link
          href="/login"
          className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
        >
          {t("auth.register.signInLink")}
        </Link>
      </p>
    </div>
  );
}
