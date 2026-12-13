"use client";

import {
  memo,
  type AnimationEvent,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loginAction, type AuthActionResult } from "@/lib/auth/actions";
import { resolveFieldError } from "@/lib/api/error-mapper";
import {
  rotateTelemetrySessionId,
  trackEvent,
} from "@/lib/telemetry/telemetry";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import {
  AuthAlert,
  useDismissedActionState,
} from "@/components/auth/auth-alert";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { Toast } from "@/components/ui/toast";
import {
  getRawVerificationDraft,
  loadVerificationDraft,
  MAX_VERIFICATION_DRAFT_TTL_SECONDS,
  saveVerificationDraft,
  clearVerificationDraft,
} from "@/lib/auth/verification-draft";
import {
  clearLastLoginChannel,
  clearOAuthLoginHint,
  clearOAuthLoginHintCookie,
  clearPostResetLoginHint,
  clearRememberedLogin,
  clearRememberedLoginCookie,
  createPostResetLoginHint,
  getLastLoginChannelServerSnapshot,
  getLastLoginChannelSnapshot,
  getOAuthLoginHintClearedSnapshot,
  getOAuthLoginHintServerSnapshot,
  getOAuthLoginHintSnapshot,
  getPostResetLoginHintServerSnapshot,
  getPostResetLoginHintSnapshot,
  getRememberedLoginServerSnapshot,
  getRememberedLoginSnapshot,
  isOAuthLoginHintCleared,
  loadOAuthLoginHint,
  loadRememberedLogin,
  parseLastLoginChannel,
  parseOAuthLoginHint,
  parsePostResetLoginHint,
  parseRememberedLoginHint,
  saveLastLoginChannel,
  saveOAuthLoginHint,
  savePostResetLoginHint,
  saveRememberedLogin,
  subscribeLastLoginChannel,
  subscribeOAuthLoginHint,
  subscribePostResetLoginHint,
  subscribeRememberedLogin,
  type OAuthLoginHint,
  type PostResetLoginHint,
  type RememberedLoginHint,
} from "@/lib/auth/remember-login";
import {
  sanitizeBdPhoneDisplay,
  validateBdPhone,
  validateEmail,
  validateLoginPassword,
} from "@/lib/validation/auth-schemas";
import {
  useI18n,
  type Locale,
  type MessageKey,
  type TranslateFn,
} from "@/lib/i18n";

type LocalizedFieldError = (locale: Locale, t: TranslateFn) => string;

function validationErrorText<T>(
  result: { ok: true; value: T } | { ok: false; error: string },
): string {
  return result.ok ? "" : result.error;
}

type Channel = "email" | "phone";

const MemoizedTabs = memo(Tabs);
const MemoizedInput = memo(Input);
const MemoizedCheckbox = memo(Checkbox);

const AUTOFILL_ANIMATION_NAME = "autofill-start";
const AUTOFILL_BD_PHONE_RE = /^(?:\+?88)?01[3-9]\d{8}$/;

function isInputAutofilled(
  el: HTMLInputElement | HTMLTextAreaElement | null,
): boolean {
  if (!el || typeof el.matches !== "function") return false;
  try {
    if (el.matches(":-webkit-autofill")) return true;
  } catch {
    // Unsupported selector in current engine
  }
  try {
    if (el.matches(":autofill")) return true;
  } catch {
    // Unsupported selector in current engine
  }
  return false;
}

function parseAutofilledBdPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("@")) return null;
  const compact = trimmed.replace(/[\s\-()]/g, "");
  if (!AUTOFILL_BD_PHONE_RE.test(compact)) return null;
  const display = sanitizeBdPhoneDisplay(compact);
  return display && validateBdPhone(display).ok ? display : null;
}

function parseAutofilledEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes("@")) return null;
  const check = validateEmail(trimmed);
  return check.ok ? check.value : null;
}

function readValidRecoveryDraftHintSnapshot(): string | null {
  const raw = getRawVerificationDraft();
  if (!raw || raw.context !== "password_recovery") return null;
  const expiresAtMs = Date.parse(raw.expires_at);
  const nowMs = Date.now();
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= nowMs ||
    expiresAtMs - nowMs > MAX_VERIFICATION_DRAFT_TTL_SECONDS * 1000
  ) {
    return null;
  }
  const hint = createPostResetLoginHint(raw.channel, raw.normalized_identifier);
  return hint ? JSON.stringify(hint) : null;
}

function getEffectivePostResetStorageSnapshot(): string | null {
  return readValidRecoveryDraftHintSnapshot() ?? getPostResetLoginHintSnapshot();
}

/**
 * Screen 02: Login form component using useActionState for pending and error states.
 * Supports Email and Bangladesh Phone (+880) tabs, preserves email/phone inputs across tab
 * switches and failed logins, clears only password on error, restores remembered identifier/
 * channel preference across logout when "Keep Signed In" was selected, and handles recovery.
 */
export function LoginForm({
  initialError,
  initialErrorKey,
  successMessage,
  toastMessage,
  initialRememberedLogin,
  initialOAuthHint,
  initialResetLogin,
  initialChannel,
  clearSavedLogin = false,
  nextPath,
}: {
  initialError?: string;
  initialErrorKey?: MessageKey;
  successMessage?: string;
  toastMessage?: string;
  initialRememberedLogin?: RememberedLoginHint | null;
  initialOAuthHint?: OAuthLoginHint | null;
  initialResetLogin?: PostResetLoginHint | null;
  initialChannel?: Channel;
  clearSavedLogin?: boolean;
  nextPath?: string;
}) {
  const router = useRouter();
  const { locale, messages, t } = useI18n();
  const loginTabItems = useMemo(
    () => [
      { id: "email", label: t("auth.common.emailTab"), panel: null },
      { id: "phone", label: t("auth.common.phoneTab"), panel: null },
    ],
    [t],
  );
  const [urlDeletionState] = useState<{
    hasDeletionParam: boolean;
  }>(() => {
    if (typeof window === "undefined") return { hasDeletionParam: false };
    try {
      const params = new URLSearchParams(window.location.search);
      const deletedParam = params.get("deleted");
      const hasDeletionParam =
        deletedParam === "true" ||
        deletedParam === "1" ||
        params.get("notice") === "account_deleted";
      return {
        hasDeletionParam,
      };
    } catch {
      // Ignore URL search parsing errors
      return { hasDeletionParam: false };
    }
  });
  const urlDeletionToast = urlDeletionState.hasDeletionParam
    ? t("auth.common.accountDeletedToast")
    : undefined;
  const isResetSuccessMessage = Boolean(
    successMessage &&
      (/password reset/i.test(successMessage) ||
        successMessage === t("auth.login.resetSuccessMessage")),
  );
  const normalizedSuccessToast = isResetSuccessMessage
    ? t("auth.login.passwordUpdatedToast")
    : successMessage;
  const effectiveToastSource =
    toastMessage ?? urlDeletionToast ?? normalizedSuccessToast;
  const [dismissedToastFor, setDismissedToastFor] = useState<
    string | undefined
  >(undefined);
  const visibleToastMessage =
    effectiveToastSource && dismissedToastFor !== effectiveToastSource
      ? effectiveToastSource
      : undefined;
  const dismissToast = useCallback(
    () => setDismissedToastFor(effectiveToastSource),
    [effectiveToastSource],
  );

  const [storageCleared, setStorageCleared] = useState(false);
  const [oauthStorageCleared, setOAuthStorageCleared] = useState(false);
  const storedHintRaw = useSyncExternalStore(
    subscribeRememberedLogin,
    getRememberedLoginSnapshot,
    getRememberedLoginServerSnapshot,
  );
  const storedOAuthHintRaw = useSyncExternalStore(
    subscribeOAuthLoginHint,
    getOAuthLoginHintSnapshot,
    getOAuthLoginHintServerSnapshot,
  );
  const storedOAuthClearedRaw = useSyncExternalStore(
    subscribeOAuthLoginHint,
    getOAuthLoginHintClearedSnapshot,
    getOAuthLoginHintServerSnapshot,
  );
  const storedPostResetRaw = useSyncExternalStore(
    subscribePostResetLoginHint,
    getEffectivePostResetStorageSnapshot,
    getPostResetLoginHintServerSnapshot,
  );
  const storedLastChannelRaw = useSyncExternalStore(
    subscribeLastLoginChannel,
    getLastLoginChannelSnapshot,
    getLastLoginChannelServerSnapshot,
  );
  const shouldClearSavedLogin =
    clearSavedLogin ||
    initialRememberedLogin === null ||
    initialOAuthHint === null ||
    urlDeletionState.hasDeletionParam;
  const validatedInitialChannel: Channel | undefined =
    initialChannel === "email" || initialChannel === "phone"
      ? initialChannel
      : undefined;
  const validatedInitialResetLogin = useMemo(() => {
    if (shouldClearSavedLogin || !initialResetLogin) return null;
    const normalized = createPostResetLoginHint(
      initialResetLogin.channel,
      initialResetLogin.identifier,
    );
    if (
      normalized &&
      validatedInitialChannel &&
      normalized.channel !== validatedInitialChannel
    ) {
      return null;
    }
    return normalized;
  }, [initialResetLogin, shouldClearSavedLogin, validatedInitialChannel]);
  const isPasswordResetFlow =
    Boolean(validatedInitialResetLogin) || isResetSuccessMessage;
  const effectiveResetPrefill = useMemo(() => {
    if (shouldClearSavedLogin || !isPasswordResetFlow) return null;
    if (validatedInitialResetLogin) return validatedInitialResetLogin;
    const parsedStored = parsePostResetLoginHint(storedPostResetRaw);
    if (
      parsedStored &&
      validatedInitialChannel &&
      parsedStored.channel !== validatedInitialChannel
    ) {
      return null;
    }
    return parsedStored;
  }, [
    isPasswordResetFlow,
    shouldClearSavedLogin,
    storedPostResetRaw,
    validatedInitialChannel,
    validatedInitialResetLogin,
  ]);
  const effectiveResetChannel: Channel | undefined = shouldClearSavedLogin
    ? undefined
    : (effectiveResetPrefill?.channel ??
      (isPasswordResetFlow ? validatedInitialChannel : undefined));
  const effectiveHint = useMemo(() => {
    if (shouldClearSavedLogin || storageCleared) return null;
    return parseRememberedLoginHint(storedHintRaw) ?? initialRememberedLogin;
  }, [initialRememberedLogin, shouldClearSavedLogin, storageCleared, storedHintRaw]);
  const effectiveOAuthHint = useMemo(() => {
    if (
      shouldClearSavedLogin ||
      oauthStorageCleared ||
      storedOAuthClearedRaw !== null
    ) {
      return null;
    }
    return parseOAuthLoginHint(storedOAuthHintRaw) ?? initialOAuthHint;
  }, [
    initialOAuthHint,
    oauthStorageCleared,
    shouldClearSavedLogin,
    storedOAuthClearedRaw,
    storedOAuthHintRaw,
  ]);

  const rememberedLastChannel = useMemo(
    () =>
      shouldClearSavedLogin
        ? null
        : parseLastLoginChannel(storedLastChannelRaw),
    [shouldClearSavedLogin, storedLastChannelRaw],
  );

  const [tabOverride, setTabOverride] = useState<Channel | null>(null);
  const [emailOverride, setEmailOverride] = useState<string | null>(null);
  const [phoneOverride, setPhoneOverride] = useState<string | null>(null);
  const [keepSignedInOverride, setKeepSignedInOverride] = useState<
    boolean | null
  >(null);
  const [password, setPassword] = useState("");

  const activeTab =
    tabOverride ??
    effectiveResetChannel ??
    effectiveHint?.channel ??
    validatedInitialChannel ??
    rememberedLastChannel ??
    "email";
  const defaultEmailValue = effectiveResetPrefill
    ? effectiveResetPrefill.channel === "email"
      ? effectiveResetPrefill.identifier
      : ""
    : effectiveResetChannel
      ? effectiveResetChannel === "email" && effectiveHint?.channel === "email"
        ? effectiveHint.identifier
        : ""
      : effectiveHint?.channel === "email" &&
          validateEmail(effectiveHint.identifier).ok
        ? effectiveHint.identifier
        : "";
  const defaultPhoneValue = effectiveResetPrefill
    ? effectiveResetPrefill.channel === "phone"
      ? effectiveResetPrefill.identifier
      : ""
    : effectiveResetChannel
      ? effectiveResetChannel === "phone" && effectiveHint?.channel === "phone"
        ? sanitizeBdPhoneDisplay(effectiveHint.identifier)
        : ""
      : effectiveHint?.channel === "phone" &&
          validateBdPhone(effectiveHint.identifier).ok
        ? sanitizeBdPhoneDisplay(effectiveHint.identifier)
        : "";
  const emailValue = emailOverride ?? defaultEmailValue;
  const phoneValue = phoneOverride ?? defaultPhoneValue;
  const identifier = activeTab === "email" ? emailValue : phoneValue;
  const matchingRememberedHint =
    effectiveResetPrefill &&
    effectiveHint &&
    (effectiveHint.channel !== effectiveResetPrefill.channel ||
      effectiveHint.identifier !== effectiveResetPrefill.identifier)
      ? null
      : effectiveResetChannel &&
          effectiveHint &&
          effectiveHint.channel !== effectiveResetChannel
        ? null
        : effectiveHint;
  const keepSignedIn =
    keepSignedInOverride ?? Boolean(matchingRememberedHint?.rememberMe);

  const identifierRef = useRef(identifier);
  useEffect(() => {
    identifierRef.current = identifier;
  }, [identifier]);
  const submittedIdentifier = useRef("");
  const [clientErrors, setClientErrors] = useState<
    Record<string, LocalizedFieldError>
  >({});
  const [dismissedServer, setDismissedServer] = useState<{
    ref: AuthActionResult;
    fields: Set<string>;
  } | null>(null);

  const [state, formAction, isPending] = useActionState<
    AuthActionResult,
    FormData
  >(
    async (prevState, formData) => {
      rotateTelemetrySessionId();
      trackEvent({
        event_name: "auth_login_submitted",
        feature_key: "auth",
        screen_name: "login",
      });
      const result = await loginAction(prevState, formData);
      if (result?.error && !result?.redirectTo) {
        setPassword("");
      }
      return result;
    },
    {
      error: initialError,
      ...(initialErrorKey ? { errorKey: initialErrorKey } : {}),
    },
  );

  const {
    visibleState: visibleAlertState,
    dismiss: dismissAlert,
    onFormActivity,
  } = useDismissedActionState(state);

  const didInitialSeedRef = useRef(false);
  useEffect(() => {
    const hasDeletionSignal =
      clearSavedLogin || Boolean(toastMessage) || Boolean(urlDeletionToast);
    if (hasDeletionSignal) {
      if (typeof document !== "undefined") {
        document.cookie =
          "account_deleted=; path=/; max-age=0; samesite=lax";
      }
      if (typeof window !== "undefined") {
        try {
          const url = new URL(window.location.href);
          if (
            url.searchParams.has("deleted") ||
            url.searchParams.get("notice") === "account_deleted"
          ) {
            url.searchParams.delete("deleted");
            if (url.searchParams.get("notice") === "account_deleted") {
              url.searchParams.delete("notice");
            }
            const cleaned = `${url.pathname}${url.search}${url.hash}`;
            window.history.replaceState(window.history.state, "", cleaned);
          }
        } catch {
          // Ignore URL cleanup errors
        }
      }
    }
    if (shouldClearSavedLogin) {
      clearRememberedLogin();
      clearOAuthLoginHint();
      clearLastLoginChannel();
      return;
    }
    if (!didInitialSeedRef.current) {
      didInitialSeedRef.current = true;
      if (initialRememberedLogin && !loadRememberedLogin()) {
        saveRememberedLogin(
          initialRememberedLogin.channel,
          initialRememberedLogin.identifier,
        );
      }
      if (isOAuthLoginHintCleared()) {
        clearOAuthLoginHintCookie();
      } else if (initialOAuthHint && !loadOAuthLoginHint()) {
        saveOAuthLoginHint(initialOAuthHint);
      }
    }
  }, [
    clearSavedLogin,
    initialOAuthHint,
    initialRememberedLogin,
    shouldClearSavedLogin,
    toastMessage,
    urlDeletionToast,
  ]);

  useEffect(() => {
    const syncClearState = () => {
      // Read live localStorage directly via getRememberedLoginSnapshot rather than trusting stale StorageEvent.newValue
      const cleared = !parseRememberedLoginHint(getRememberedLoginSnapshot());
      setStorageCleared(cleared);
      if (cleared) {
        setKeepSignedInOverride(false);
        clearRememberedLoginCookie();
      }
    };
    const unsubscribeRemember = subscribeRememberedLogin(syncClearState);
    const syncOAuthClearState = () => {
      const cleared =
        !parseOAuthLoginHint(getOAuthLoginHintSnapshot()) ||
        isOAuthLoginHintCleared();
      setOAuthStorageCleared(cleared);
      if (cleared) {
        clearOAuthLoginHintCookie();
      }
    };
    const unsubscribeOAuth = subscribeOAuthLoginHint(syncOAuthClearState);
    return () => {
      unsubscribeRemember();
      unsubscribeOAuth();
    };
  }, []);

  useEffect(() => {
    if (shouldClearSavedLogin) {
      clearPostResetLoginHint();
      return;
    }
    if (!isPasswordResetFlow) {
      clearPostResetLoginHint();
      if (successMessage) {
        const { draft: loaded } = loadVerificationDraft(
          null,
          Date.now(),
          "password_recovery",
        );
        if (loaded?.context === "password_recovery") {
          clearVerificationDraft();
        }
      }
      return;
    }

    const { draft: loaded } = loadVerificationDraft(
      null,
      Date.now(),
      "password_recovery",
    );
    if (validatedInitialResetLogin) {
      savePostResetLoginHint(validatedInitialResetLogin);
      if (loaded?.context === "password_recovery") {
        clearVerificationDraft();
      }
      return;
    }

    if (loaded?.context === "password_recovery") {
      const draftHint = createPostResetLoginHint(
        loaded.channel,
        loaded.normalized_identifier,
      );
      if (
        draftHint &&
        (!validatedInitialChannel ||
          draftHint.channel === validatedInitialChannel)
      ) {
        savePostResetLoginHint(draftHint);
      }
      clearVerificationDraft();
    }
  }, [
    isPasswordResetFlow,
    shouldClearSavedLogin,
    successMessage,
    validatedInitialChannel,
    validatedInitialResetLogin,
  ]);

  useEffect(() => {
    if (state?.redirectTo) {
      const channel = state.redirectTo.includes("channel=phone")
        ? "phone"
        : "email";
      let resolved = submittedIdentifier.current;
      const currentIdentifier = identifierRef.current;
      if (!resolved && currentIdentifier.trim()) {
        if (channel === "phone") {
          const check = validateBdPhone(currentIdentifier);
          resolved = check.ok ? check.value : currentIdentifier.trim();
        } else {
          const check = validateEmail(currentIdentifier);
          resolved = check.ok ? check.value : currentIdentifier.trim().toLowerCase();
        }
      }
      if (resolved) {
        saveVerificationDraft({
          channel,
          identifier: resolved,
          context: "unverified_login",
        });
      }
      router.push(state.redirectTo);
    }
  }, [state, router]);

  useEffect(() => {
    if (state?.error && !state?.redirectTo) {
      submittedIdentifier.current = "";
      const { draft: loaded } = loadVerificationDraft(
        null,
        Date.now(),
        ["unverified_login"],
      );
      if (loaded?.context === "unverified_login") {
        clearVerificationDraft();
      }
    }
  }, [state]);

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

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const activeTabRef = useRef(activeTab);
  const emailValueRef = useRef(emailValue);
  const phoneValueRef = useRef(phoneValue);
  const passwordRef = useRef(password);
  useEffect(() => {
    activeTabRef.current = activeTab;
    emailValueRef.current = emailValue;
    phoneValueRef.current = phoneValue;
    passwordRef.current = password;
  }, [activeTab, emailValue, phoneValue, password]);

  const emailInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(
    null,
  );
  const phoneInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(
    null,
  );
  const passwordInputRef = useRef<
    HTMLInputElement | HTMLTextAreaElement | null
  >(null);
  const emailAutofillActiveRef = useRef(false);
  const phoneAutofillActiveRef = useRef(false);
  const userManualInputRef = useRef(false);
  const mountAutofillTimersRef = useRef<{
    rafId: number | null;
    timeoutIds: number[];
  }>({ rafId: null, timeoutIds: [] });
  const gestureRecheckRef = useRef<{
    rafId: number | null;
    timeoutId: number | null;
  }>({ rafId: null, timeoutId: null });

  const cancelMountAutofillChecks = useCallback(() => {
    const timers = mountAutofillTimersRef.current;
    if (
      timers.rafId !== null &&
      typeof window !== "undefined" &&
      typeof window.cancelAnimationFrame === "function"
    ) {
      window.cancelAnimationFrame(timers.rafId);
    }
    timers.rafId = null;
    if (typeof window !== "undefined") {
      for (const id of timers.timeoutIds) {
        window.clearTimeout(id);
      }
    }
    timers.timeoutIds = [];

    const gesture = gestureRecheckRef.current;
    if (
      gesture.rafId !== null &&
      typeof window !== "undefined" &&
      typeof window.cancelAnimationFrame === "function"
    ) {
      window.cancelAnimationFrame(gesture.rafId);
    }
    gesture.rafId = null;
    if (gesture.timeoutId !== null && typeof window !== "undefined") {
      window.clearTimeout(gesture.timeoutId);
    }
    gesture.timeoutId = null;
  }, []);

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

  const syncAutofilledPassword = useCallback(() => {
    const domPassword = passwordInputRef.current?.value;
    if (domPassword) {
      if (domPassword !== passwordRef.current) {
        setPassword(domPassword);
      }
      dismissServerField("password");
      setFieldError("password", undefined);
    }
  }, [dismissServerField, setFieldError]);

  const syncSameChannelEmailAutofill = useCallback(
    (rawValue: string) => {
      if (!rawValue) return;
      saveLastLoginChannel("email");
      if (rawValue !== emailValueRef.current) {
        setEmailOverride(rawValue);
      }
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
    },
    [dismissServerField, setFieldError],
  );

  const syncSameChannelPhoneAutofill = useCallback(
    (rawValue: string) => {
      if (!rawValue) return;
      const display = sanitizeBdPhoneDisplay(rawValue);
      if (!display) return;
      saveLastLoginChannel("phone");
      if (display !== phoneValueRef.current) {
        setPhoneOverride(display);
      }
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
    },
    [dismissServerField, setFieldError],
  );

  const routeAutofilledEmailValue = useCallback(
    (rawValue: string): boolean => {
      const normalizedPhone = parseAutofilledBdPhone(rawValue);
      if (!normalizedPhone) return false;
      syncAutofilledPassword();
      emailAutofillActiveRef.current = false;
      phoneAutofillActiveRef.current = false;
      saveLastLoginChannel("phone");
      setTabOverride("phone");
      setPhoneOverride(normalizedPhone);
      setEmailOverride("");
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
      return true;
    },
    [dismissServerField, setFieldError, syncAutofilledPassword],
  );

  const routeAutofilledPhoneValue = useCallback(
    (rawValue: string): boolean => {
      const normalizedEmail = parseAutofilledEmail(rawValue);
      if (!normalizedEmail) return false;
      syncAutofilledPassword();
      emailAutofillActiveRef.current = false;
      phoneAutofillActiveRef.current = false;
      saveLastLoginChannel("email");
      setTabOverride("email");
      setEmailOverride(normalizedEmail);
      setPhoneOverride("");
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
      return true;
    },
    [dismissServerField, setFieldError, syncAutofilledPassword],
  );

  const inspectDomAutofill = useCallback(
    (allowUnmatchedDomValue: boolean): boolean => {
      let handled = false;
      const passwordEl = passwordInputRef.current;
      if (
        passwordEl &&
        (isInputAutofilled(passwordEl) ||
          (allowUnmatchedDomValue &&
            Boolean(passwordEl.value) &&
            passwordEl.value !== passwordRef.current))
      ) {
        syncAutofilledPassword();
        handled = true;
      }

      if (activeTabRef.current === "email") {
        const emailEl = emailInputRef.current;
        if (emailEl) {
          const rawValue = emailEl.value;
          const matchesAutofill =
            isInputAutofilled(emailEl) || emailAutofillActiveRef.current;
          const hasUnsyncedPreHydrationValue =
            allowUnmatchedDomValue &&
            !userManualInputRef.current &&
            Boolean(rawValue) &&
            rawValue !== emailValueRef.current;

          if (matchesAutofill || hasUnsyncedPreHydrationValue) {
            if (routeAutofilledEmailValue(rawValue)) {
              return true;
            }
            if (rawValue && rawValue !== emailValueRef.current) {
              syncSameChannelEmailAutofill(rawValue);
              return true;
            }
          }
        }
      } else {
        const phoneEl = phoneInputRef.current;
        if (phoneEl) {
          const rawValue = phoneEl.value;
          const matchesAutofill =
            isInputAutofilled(phoneEl) || phoneAutofillActiveRef.current;
          const hasUnsyncedPreHydrationValue =
            allowUnmatchedDomValue &&
            !userManualInputRef.current &&
            Boolean(rawValue) &&
            sanitizeBdPhoneDisplay(rawValue) !== phoneValueRef.current;

          if (matchesAutofill || hasUnsyncedPreHydrationValue) {
            if (routeAutofilledPhoneValue(rawValue)) {
              return true;
            }
            if (
              rawValue &&
              sanitizeBdPhoneDisplay(rawValue) !== phoneValueRef.current
            ) {
              syncSameChannelPhoneAutofill(rawValue);
              return true;
            }
          }
        }
      }

      return handled;
    },
    [
      routeAutofilledEmailValue,
      routeAutofilledPhoneValue,
      syncAutofilledPassword,
      syncSameChannelEmailAutofill,
      syncSameChannelPhoneAutofill,
    ],
  );

  // Layer 2: Post-hydration immediate + delayed autofill rechecks (0ms, rAF, 150ms, 450ms),
  // cancelled immediately on unmount, manual user keydown, or tab switch.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const runRecheck = () => {
      if (userManualInputRef.current) return;
      inspectDomAutofill(true);
    };

    const timers = mountAutofillTimersRef.current;
    timers.timeoutIds.push(window.setTimeout(runRecheck, 0));
    if (typeof window.requestAnimationFrame === "function") {
      timers.rafId = window.requestAnimationFrame(() => {
        timers.rafId = null;
        runRecheck();
      });
    }
    timers.timeoutIds.push(window.setTimeout(runRecheck, 150));
    timers.timeoutIds.push(window.setTimeout(runRecheck, 450));

    return () => {
      cancelMountAutofillChecks();
    };
  }, [cancelMountAutofillChecks, inspectDomAutofill]);

  // Layer 3: First user-gesture autofill sync for browsers that hide autofilled .value
  // behind a user-gesture privacy gate until initial pointerdown/focus.
  const triggerGestureAutofillSync = useCallback(() => {
    const allowUnmatched = !userManualInputRef.current;
    if (inspectDomAutofill(allowUnmatched) || !allowUnmatched) {
      return;
    }
    if (typeof window === "undefined") return;

    const gesture = gestureRecheckRef.current;
    if (
      gesture.rafId !== null &&
      typeof window.cancelAnimationFrame === "function"
    ) {
      window.cancelAnimationFrame(gesture.rafId);
      gesture.rafId = null;
    }
    if (gesture.timeoutId !== null) {
      window.clearTimeout(gesture.timeoutId);
      gesture.timeoutId = null;
    }

    const followUp = () => {
      if (!userManualInputRef.current) {
        inspectDomAutofill(true);
      }
    };

    if (typeof window.requestAnimationFrame === "function") {
      gesture.rafId = window.requestAnimationFrame(() => {
        gesture.rafId = null;
        followUp();
      });
    } else {
      gesture.timeoutId = window.setTimeout(() => {
        gesture.timeoutId = null;
        followUp();
      }, 0);
    }
  }, [inspectDomAutofill]);

  const handleFormPointerDownCapture = useCallback(() => {
    triggerGestureAutofillSync();
  }, [triggerGestureAutofillSync]);

  const handleFormFocusCapture = useCallback(
    (e: FocusEvent<HTMLFormElement>) => {
      onFormActivity(e);
      triggerGestureAutofillSync();
    },
    [onFormActivity, triggerGestureAutofillSync],
  );

  const handleTabChange = useCallback(
    (id: string) => {
      cancelMountAutofillChecks();
      syncAutofilledPassword();
      emailAutofillActiveRef.current = false;
      phoneAutofillActiveRef.current = false;
      const nextChannel = id as Channel;
      saveLastLoginChannel(nextChannel);
      setTabOverride(nextChannel);
      setClientErrors({});
      const currentState = stateRef.current;
      if (currentState?.fieldErrors) {
        setDismissedServer({
          ref: currentState,
          fields: new Set(Object.keys(currentState.fieldErrors)),
        });
      }
      dismissAlert();
    },
    [cancelMountAutofillChecks, dismissAlert, syncAutofilledPassword],
  );

  const handleFormReset = useCallback((e: SyntheticEvent<HTMLFormElement>) => {
    // Prevent React 19 form transitions from wiping controlled login state or unchecking Keep Signed In
    e.preventDefault();
  }, []);

  const handleFormKeyDownCapture = useCallback(
    (e: KeyboardEvent<HTMLFormElement>) => {
      if (e.target === emailInputRef.current) {
        emailAutofillActiveRef.current = false;
        if (e.key !== "Tab") {
          userManualInputRef.current = true;
          cancelMountAutofillChecks();
        }
      } else if (e.target === phoneInputRef.current) {
        phoneAutofillActiveRef.current = false;
        if (e.key !== "Tab") {
          userManualInputRef.current = true;
          cancelMountAutofillChecks();
        }
      }
    },
    [cancelMountAutofillChecks],
  );

  const handleEmailAnimationStart = useCallback(
    (e: AnimationEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.animationName !== AUTOFILL_ANIMATION_NAME) return;
      emailAutofillActiveRef.current = true;
      syncAutofilledPassword();
      const rawValue = e.currentTarget.value;
      if (!routeAutofilledEmailValue(rawValue) && rawValue) {
        syncSameChannelEmailAutofill(rawValue);
      }
    },
    [
      routeAutofilledEmailValue,
      syncAutofilledPassword,
      syncSameChannelEmailAutofill,
    ],
  );

  const handlePhoneAnimationStart = useCallback(
    (e: AnimationEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.animationName !== AUTOFILL_ANIMATION_NAME) return;
      phoneAutofillActiveRef.current = true;
      syncAutofilledPassword();
      const rawValue = e.currentTarget.value;
      if (!routeAutofilledPhoneValue(rawValue) && rawValue) {
        syncSameChannelPhoneAutofill(rawValue);
      }
    },
    [
      routeAutofilledPhoneValue,
      syncAutofilledPassword,
      syncSameChannelPhoneAutofill,
    ],
  );

  const handlePasswordAnimationStart = useCallback(
    (e: AnimationEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.animationName !== AUTOFILL_ANIMATION_NAME) return;
      syncAutofilledPassword();
    },
    [syncAutofilledPassword],
  );

  const handleEmailChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const isAutofill =
        isInputAutofilled(e.target) || emailAutofillActiveRef.current;
      if (isAutofill && routeAutofilledEmailValue(e.target.value)) {
        return;
      }
      if (!isAutofill) {
        userManualInputRef.current = true;
        cancelMountAutofillChecks();
      }
      setEmailOverride(e.target.value);
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
    },
    [
      cancelMountAutofillChecks,
      dismissServerField,
      routeAutofilledEmailValue,
      setFieldError,
    ],
  );

  const handlePhoneChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const isAutofill =
        isInputAutofilled(e.target) || phoneAutofillActiveRef.current;
      if (isAutofill && routeAutofilledPhoneValue(e.target.value)) {
        return;
      }
      if (!isAutofill) {
        userManualInputRef.current = true;
        cancelMountAutofillChecks();
      }
      setPhoneOverride(e.target.value);
      dismissServerField("email");
      dismissServerField("phone");
      dismissServerField("identifier");
      setFieldError("identifier", undefined);
    },
    [
      cancelMountAutofillChecks,
      dismissServerField,
      routeAutofilledPhoneValue,
      setFieldError,
    ],
  );

  const handlePasswordChange = useCallback(
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setPassword(e.target.value);
      dismissServerField("password");
      setFieldError("password", undefined);
    },
    [dismissServerField, setFieldError],
  );

  const handleKeepSignedInChange = useCallback((checked: boolean) => {
    setKeepSignedInOverride(checked);
    if (!checked) {
      setTabOverride(activeTabRef.current);
      setEmailOverride(emailValueRef.current);
      setPhoneOverride(phoneValueRef.current);
      clearRememberedLogin();
    }
  }, []);

  const serverFieldError = (field: string) =>
    dismissedServer?.ref === state && dismissedServer.fields.has(field)
      ? undefined
      : resolveFieldError(
          state?.fieldErrors?.[field],
          state?.fieldErrorKeys?.[field],
          locale,
          messages,
        );

  const identifierError =
    clientErrors.identifier?.(locale, t) ??
    serverFieldError("identifier") ??
    serverFieldError("email") ??
    serverFieldError("phone");
  const passwordError =
    clientErrors.password?.(locale, t) ?? serverFieldError("password");

  const isAccountNotFound401 =
    visibleAlertState?.status === 401 &&
    (visibleAlertState.code === "ACCOUNT_DELETED" ||
      visibleAlertState.code === "AUTH_USER_NOT_FOUND" ||
      visibleAlertState.code === "ACCOUNT_NOT_FOUND" ||
      visibleAlertState.code === "USER_NOT_FOUND" ||
      (visibleAlertState.code === "AUTH_REQUIRED" &&
        /account.*not found|user.*not found|deleted/i.test(
          visibleAlertState.error ?? "",
        )) ||
      /no account found|account not found|user not found|account.*deleted/i.test(
        visibleAlertState.error ?? "",
      ));

  return (
    <div className="flex flex-col gap-6">
      {visibleToastMessage && (
        <Toast
          variant="success"
          role="status"
          ariaLive="polite"
          autoDismissMs={4500}
          onDismiss={dismissToast}
        >
          {visibleToastMessage}
        </Toast>
      )}

      <MemoizedTabs
        aria-label={t("auth.login.methodAria")}
        variant="segmented_pill"
        idPrefix="login"
        hidePanels
        disabled={isPending}
        value={activeTab}
        onValueChange={handleTabChange}
        items={loginTabItems}
      />

      <div
        role="tabpanel"
        id="login-panel"
        aria-label={
          activeTab === "email"
            ? t("auth.login.panelEmailAria")
            : t("auth.login.panelPhoneAria")
        }
      >
        <form
          action={formAction}
          noValidate
          onPointerDownCapture={handleFormPointerDownCapture}
          onFocusCapture={handleFormFocusCapture}
          onChangeCapture={onFormActivity}
          onKeyDownCapture={handleFormKeyDownCapture}
          onReset={handleFormReset}
          onSubmit={(e) => {
            const form = e.currentTarget;
            const errors: Record<string, LocalizedFieldError> = {};
            const idSnapshot = identifier;
            const tabSnapshot = activeTab;
            const id =
              tabSnapshot === "email"
                ? validateEmail(idSnapshot, locale)
                : validateBdPhone(idSnapshot, locale);
            if (!id.ok) {
              errors.identifier = (l) =>
                validationErrorText(
                  tabSnapshot === "email"
                    ? validateEmail(idSnapshot, l)
                    : validateBdPhone(idSnapshot, l),
                );
            }
            const pwSnapshot = password;
            const pw = validateLoginPassword(pwSnapshot, locale);
            if (!pw.ok) {
              errors.password = (l) =>
                validationErrorText(validateLoginPassword(pwSnapshot, l));
            }
            if (Object.keys(errors).length) {
              e.preventDefault();
              setClientErrors(errors);
              const firstInvalidInput = errors.identifier
                ? tabSnapshot === "email"
                  ? emailInputRef.current
                  : phoneInputRef.current
                : passwordInputRef.current;
              firstInvalidInput?.focus();
              return;
            }
            setClientErrors({});
            setTabOverride(activeTab);
            setEmailOverride(emailValue);
            setPhoneOverride(phoneValue);
            setKeepSignedInOverride(keepSignedIn);
            if (id.ok) {
              saveLastLoginChannel(activeTab);
              if (activeTab === "email") {
                const emailEl = form.elements.namedItem(
                  "email",
                ) as HTMLInputElement | null;
                if (emailEl) emailEl.value = id.value;
              }
              submittedIdentifier.current = id.value;
              if (keepSignedIn) {
                saveRememberedLogin(
                  activeTab,
                  activeTab === "phone"
                    ? sanitizeBdPhoneDisplay(phoneValue)
                    : id.value,
                );
              } else {
                clearRememberedLogin();
              }
              clearPostResetLoginHint();
            }
          }}
          className="flex flex-col gap-4"
        >
          {nextPath ? <input type="hidden" name="next" value={nextPath} /> : null}
          {activeTab === "email" ? (
            <MemoizedInput
              key="email"
              id="email"
              name="email"
              variant="email"
              label={t("auth.common.emailLabel")}
              autoComplete="email"
              required
              readOnly={isPending}
              value={emailValue}
              error={identifierError}
              onChange={handleEmailChange}
              onAnimationStart={handleEmailAnimationStart}
              placeholder={t("auth.common.emailPlaceholder")}
              ref={emailInputRef}
            />
          ) : (
            <MemoizedInput
              key="phone"
              id="phone"
              name="phone"
              variant="phone_bd"
              label={t("auth.common.phoneLabel")}
              autoComplete="tel"
              required
              readOnly={isPending}
              value={phoneValue}
              error={identifierError}
              onChange={handlePhoneChange}
              onAnimationStart={handlePhoneAnimationStart}
              hint={t("auth.common.phoneHint")}
              placeholder={t("auth.common.phonePlaceholder")}
              ref={phoneInputRef}
            />
          )}

          <div className="flex flex-col gap-1.5">
            <MemoizedInput
              id="password"
              name="password"
              variant="password"
              label={t("auth.common.passwordLabel")}
              autoComplete="current-password"
              required
              readOnly={isPending}
              value={password}
              error={passwordError}
              onChange={handlePasswordChange}
              onAnimationStart={handlePasswordAnimationStart}
              placeholder={t("auth.common.passwordPlaceholder")}
              ref={passwordInputRef}
            />
            <div className="flex items-center justify-between gap-4">
              <MemoizedCheckbox
                name="rememberMe"
                label={t("auth.login.keepSignedIn")}
                checked={keepSignedIn}
                onChange={handleKeepSignedInChange}
                readOnly={isPending}
              />
              <Link
                href="/forgot-password"
                className="inline-flex min-h-11 items-center text-label text-text-link underline underline-offset-4 hover:text-text-link-hover"
              >
                {t("auth.login.forgotPasswordLink")}
              </Link>
            </div>
          </div>

          {state.redirectTo ? (
            <Alert variant="info">
              {t("auth.login.unverifiedRedirectAlert")}
            </Alert>
          ) : (
            <AuthAlert
              result={visibleAlertState}
              message={
                visibleAlertState?.status === 401 && !isAccountNotFound401
                  ? t("errors.invalidCredentials")
                  : undefined
              }
            />
          )}

          <Button
            type="submit"
            size="lg"
            fullWidth
            isLoading={isPending}
            loadingText={t("auth.login.submittingButton")}
          >
            {t("auth.login.submitButton")}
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

      <OAuthButtons oauthHint={effectiveOAuthHint} nextPath={nextPath} />

      <p className="text-center text-body-sm text-text-secondary">
        {t("auth.login.noAccountPrompt")}{" "}
        <Link
          href="/register"
          className="font-medium text-text-link underline underline-offset-4 hover:text-text-link-hover"
        >
          {t("auth.login.signUpLink")}
        </Link>
      </p>
    </div>
  );
}
