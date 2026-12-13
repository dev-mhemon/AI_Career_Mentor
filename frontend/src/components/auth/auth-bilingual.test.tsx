import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthAlert } from "@/components/auth/auth-alert";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { VerifyForm } from "@/components/auth/verify-form";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import {
  forgotPasswordAction,
  loginAction,
  registerAction,
  verifyOtpAction,
} from "@/lib/auth/actions";
import {
  clearVerificationDraft,
  saveVerificationDraft,
} from "@/lib/auth/verification-draft";
import { I18nProvider, LOCALE_COOKIE_NAME } from "@/lib/i18n";
import { bn } from "@/lib/i18n/messages/bn";
import { en } from "@/lib/i18n/messages/en";
import { renderWithLocale } from "@/lib/i18n/test-utils";

let mockLocaleCookie: string | undefined = undefined;
let mockSearchParams = new URLSearchParams("channel=email");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => mockSearchParams,
  redirect: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === LOCALE_COOKIE_NAME && mockLocaleCookie !== undefined
        ? { name, value: mockLocaleCookie }
        : undefined,
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

describe("Phase 2B Bilingual Auth Flows & Server Actions (bn & en)", () => {
  beforeEach(() => {
    mockLocaleCookie = undefined;
    mockSearchParams = new URLSearchParams("channel=email");
    sessionStorage.clear();
    localStorage.clear();
    clearVerificationDraft();
  });

  it("renders LoginForm in Bangla and English and preserves phone reset-prefill flow in Bangla", () => {
    const { unmount } = renderWithLocale(
      <LoginForm
        initialChannel="phone"
        initialResetLogin={{ channel: "phone", identifier: "01712345678" }}
        successMessage={bn.auth.login.resetSuccessMessage}
      />,
      { locale: "bn" },
    );

    const emailTab = screen.getByRole("tab", { name: bn.auth.common.emailTab });
    const phoneTab = screen.getByRole("tab", { name: bn.auth.common.phoneTab });
    expect(emailTab).toBeInTheDocument();
    expect(phoneTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByText(bn.auth.login.passwordUpdatedToast),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(bn.auth.common.phoneLabel)).toHaveValue(
      "01712345678",
    );
    fireEvent.click(emailTab);
    expect(screen.getByLabelText(bn.auth.common.emailLabel)).toHaveValue("");
    expect(
      screen.getByRole("button", { name: bn.auth.oauth.continueWithGoogle }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: bn.auth.oauth.continueWithFacebook }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: bn.auth.login.forgotPasswordLink }),
    ).toHaveAttribute("href", "/forgot-password");
    unmount();

    renderWithLocale(<LoginForm />, { locale: "en" });
    expect(
      screen.getByRole("button", { name: en.auth.login.submitButton }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: en.auth.oauth.continueWithGoogle }),
    ).toBeInTheDocument();
  });

  it("renders RegisterForm in Bangla and English and shows localized Bangla validation errors on submit", () => {
    const { unmount } = renderWithLocale(<RegisterForm />, { locale: "bn" });

    expect(
      screen.getByRole("tab", { name: bn.auth.common.emailTab }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(bn.auth.passwordStrength.helperText),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", {
      name: bn.auth.register.submitButton,
    });
    fireEvent.click(submitBtn);

    expect(
      screen.getByText(bn.validation.emailRequired),
    ).toBeInTheDocument();
    expect(
      screen.getByText(bn.auth.register.privacyConsentRequired),
    ).toBeInTheDocument();
    unmount();

    renderWithLocale(<RegisterForm />, { locale: "en" });
    expect(
      screen.getByRole("button", { name: en.auth.register.submitButton }),
    ).toBeInTheDocument();
  });

  it("renders VerifyForm in Bangla and English while preserving premature-OTP-error prevention before submit", () => {
    saveVerificationDraft({
      channel: "email",
      identifier: "user@example.com",
      contactMasked: "u***@example.com",
      context: "registration",
      expiresInSeconds: 300,
    });

    const { unmount } = renderWithLocale(<VerifyForm />, { locale: "bn" });

    expect(
      screen.getByRole("button", { name: bn.auth.verify.submitButton }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: bn.auth.common.resendCode }),
    ).toBeInTheDocument();

    const firstDigit = screen.getByLabelText("৬টির মধ্যে 1 নম্বর সংখ্যা");
    fireEvent.change(firstDigit, { target: { value: "1" } });
    fireEvent.blur(firstDigit);

    // Premature OTP validation error must not appear before the first submit attempt.
    expect(
      screen.queryByText(bn.validation.otpInvalid),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: bn.auth.verify.submitButton }),
    );
    expect(screen.getByText(bn.validation.otpInvalid)).toBeInTheDocument();
    unmount();

    renderWithLocale(<VerifyForm />, { locale: "en" });
    expect(
      screen.getByRole("button", { name: en.auth.verify.submitButton }),
    ).toBeInTheDocument();
  });

  it("renders ResetPasswordForm in Bangla and English for both expired and active recovery sessions", () => {
    const { unmount } = renderWithLocale(<ResetPasswordForm />, {
      locale: "bn",
    });

    expect(
      screen.getByRole("heading", { name: bn.auth.resetPassword.expiredHeading }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: bn.auth.resetPassword.requestNewCode }),
    ).toHaveAttribute("href", "/forgot-password");
    unmount();

    saveVerificationDraft({
      channel: "phone",
      identifier: "+8801712345678",
      contactMasked: "+880****5678",
      context: "password_recovery",
      expiresInSeconds: 300,
    });

    const { unmount: unmountActiveBn } = renderWithLocale(
      <ResetPasswordForm />,
      { locale: "bn" },
    );
    expect(
      screen.getByRole("heading", { name: bn.auth.resetPassword.heading }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: bn.auth.resetPassword.changeContactLink }),
    ).toHaveAttribute("href", "/forgot-password");
    expect(
      screen.getByRole("button", { name: bn.auth.resetPassword.submitButton }),
    ).toBeInTheDocument();
    unmountActiveBn();

    renderWithLocale(<ResetPasswordForm />, { locale: "en" });
    expect(
      screen.getByRole("heading", { name: en.auth.resetPassword.heading }),
    ).toBeInTheDocument();
  });

  it("returns localized Bangla and English validation errors with typed errorKey from auth server actions based on acm_locale cookie", async () => {
    mockLocaleCookie = "bn";
    await expect(loginAction({}, new FormData())).resolves.toEqual({
      error: bn.auth.actions.emailAndPasswordRequired,
      errorKey: "auth.actions.emailAndPasswordRequired",
    });
    await expect(registerAction({}, new FormData())).resolves.toEqual({
      error: bn.auth.actions.allFieldsRequired,
      errorKey: "auth.actions.allFieldsRequired",
    });
    await expect(verifyOtpAction({}, new FormData())).resolves.toEqual({
      error: bn.auth.actions.invalidVerificationRequest,
      errorKey: "auth.actions.invalidVerificationRequest",
    });
    await expect(forgotPasswordAction({}, new FormData())).resolves.toEqual({
      error: bn.auth.actions.emailOrPhoneRequired,
      errorKey: "auth.actions.emailOrPhoneRequired",
    });

    mockLocaleCookie = "en";
    await expect(loginAction({}, new FormData())).resolves.toEqual({
      error: en.auth.actions.emailAndPasswordRequired,
      errorKey: "auth.actions.emailAndPasswordRequired",
    });
    await expect(registerAction({}, new FormData())).resolves.toEqual({
      error: en.auth.actions.allFieldsRequired,
      errorKey: "auth.actions.allFieldsRequired",
    });
    await expect(verifyOtpAction({}, new FormData())).resolves.toEqual({
      error: en.auth.actions.invalidVerificationRequest,
      errorKey: "auth.actions.invalidVerificationRequest",
    });
    await expect(forgotPasswordAction({}, new FormData())).resolves.toEqual({
      error: en.auth.actions.emailOrPhoneRequired,
      errorKey: "auth.actions.emailOrPhoneRequired",
    });
  });

  it("re-localizes AuthAlert live across bn <-> en without dismissal for auth, onboarding, and settings catalog error keys", () => {
    const { unmount } = renderWithLocale(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        <LanguageSwitcher />
        <AuthAlert
          result={{
            error: bn.auth.actions.unableToReachServerLater,
            errorKey: "auth.actions.unableToReachServerLater",
          }}
        />
        <AuthAlert
          result={{
            error: bn.onboarding.actions.unableToReachServer,
            errorKey: "onboarding.actions.unableToReachServer",
          }}
        />
      </I18nProvider>,
      { locale: "bn" },
    );

    expect(
      screen.getByText(bn.auth.actions.unableToReachServerLater),
    ).toBeInTheDocument();
    expect(
      screen.getByText(bn.onboarding.actions.unableToReachServer),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "EN" }));

    expect(
      screen.getByText(en.auth.actions.unableToReachServerLater),
    ).toBeInTheDocument();
    expect(
      screen.getByText(en.onboarding.actions.unableToReachServer),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));

    expect(
      screen.getByText(bn.auth.actions.unableToReachServerLater),
    ).toBeInTheDocument();
    expect(
      screen.getByText(bn.onboarding.actions.unableToReachServer),
    ).toBeInTheDocument();
    unmount();
  });
});
