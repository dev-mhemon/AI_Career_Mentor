import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { LoginForm } from "@/components/auth/login-form";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import { I18nProvider } from "@/lib/i18n";
import { bn } from "@/lib/i18n/messages/bn";
import { en } from "@/lib/i18n/messages/en";
import {
  saveVerificationDraft,
  loadVerificationDraft,
} from "@/lib/auth/verification-draft";
import {
  clearOAuthLoginHint,
  LAST_LOGIN_CHANNEL_STORAGE_KEY,
  OAUTH_HINT_CLEARED_STORAGE_KEY,
  OAUTH_HINT_COOKIE,
  OAUTH_HINT_STORAGE_KEY,
} from "@/lib/auth/remember-login";
import { loginAction } from "@/lib/auth/actions";

// Mock next/navigation
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

// Mock the auth actions module
vi.mock("@/lib/auth/actions", () => ({
  loginAction: vi.fn(),
}));

// Mock the OAuthButtons component to isolate LoginForm testing
const mockOAuthButtons = vi.fn();
vi.mock("@/components/auth/oauth-buttons", () => ({
  OAuthButtons: ({ oauthHint }: { oauthHint?: unknown }) => {
    mockOAuthButtons({ oauthHint });
    return (
      <div
        data-testid="oauth-buttons"
        data-oauth-hint={oauthHint ? JSON.stringify(oauthHint) : ""}
      >
        OAuth Buttons
      </div>
    );
  },
}));

const mockClearVerificationDraft = vi.fn();
vi.mock("@/lib/auth/verification-draft", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/auth/verification-draft")
  >("@/lib/auth/verification-draft");
  return {
    ...actual,
    clearVerificationDraft: () => mockClearVerificationDraft(),
  };
});

describe("LoginForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("renders Email/Phone tabs, default Email field, and Password field", () => {
    render(<LoginForm />);

    expect(screen.getByRole("tab", { name: /^email$/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^phone$/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^email$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
  });

  it("renders the forgot password link pointing to /forgot-password", () => {
    render(<LoginForm />);

    const forgotLink = screen.getByRole("link", {
      name: /^forgot password\?$/i,
    });
    expect(forgotLink).toBeInTheDocument();
    expect(forgotLink).toHaveAttribute("href", "/forgot-password");
  });

  it("renders the sign in button", () => {
    render(<LoginForm />);

    expect(
      screen.getByRole("button", { name: /sign in/i }),
    ).toBeInTheDocument();
  });

  it("renders OAuth buttons", () => {
    render(<LoginForm />);

    expect(screen.getByTestId("oauth-buttons")).toBeInTheDocument();
  });

  it("renders a link to the registration page", () => {
    render(<LoginForm />);

    const link = screen.getByRole("link", { name: /sign up/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/register");
  });

  it("renders initial error alert when initialError is passed", () => {
    render(<LoginForm initialError="Authentication failed. Please try again." />);

    const alert = screen.getByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveTextContent("Authentication failed. Please try again.");
  });

  it("renders success Toast and clears verification draft when successMessage is passed", () => {
    saveVerificationDraft({
      channel: "email",
      identifier: "user@example.com",
      context: "password_recovery",
    });

    render(
      <LoginForm successMessage="Password reset successfully. Please sign in with your new password." />,
    );

    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent("Password updated.");
    expect(toast.closest(".fixed")).toBeInTheDocument();
    expect(
      toast.closest('[data-testid="toast-viewport"]'),
    ).toHaveAttribute("data-toast-position", "top-center");
    expect(mockClearVerificationDraft).toHaveBeenCalled();
  });

  it("does not clear draft on successMessage if draft context is registration", () => {
    saveVerificationDraft({
      channel: "email",
      identifier: "user@example.com",
      context: "registration",
    });

    render(
      <LoginForm successMessage="Password reset successfully. Please sign in with your new password." />,
    );

    expect(screen.getByText("Password updated.")).toBeInTheDocument();
    expect(mockClearVerificationDraft).not.toHaveBeenCalled();
  });

  it("supports Phone tab with +88 prefix, local 017... display, and canonical +8801... FormData payload", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({});

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    expect(emailInput).toBeRequired();
    expect(emailInput).toHaveAttribute("name", "email");
    expect(emailInput).toHaveAttribute("type", "email");
    expect(emailInput).toHaveAttribute("autoComplete", "email");
    expect(passwordInput).toBeRequired();
    expect(passwordInput).toHaveAttribute("placeholder", "Password");

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));

    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    expect(phoneInput).toBeRequired();
    expect(phoneInput).toHaveAttribute("type", "tel");
    expect(phoneInput).toHaveAttribute("autoComplete", "tel");
    expect(screen.getByText("+88")).toBeInTheDocument();
    expect(screen.queryByText("+880")).not.toBeInTheDocument();
    expect(phoneInput).toHaveAttribute("placeholder", "01XXXXXXXXX");

    fireEvent.change(phoneInput, { target: { value: "01712345678" } });
    fireEvent.change(passwordInput, { target: { value: "secret123" } });

    const form = phoneInput.closest("form")!;
    const formDataBeforeSubmit = new FormData(form);
    expect(formDataBeforeSubmit.get("phone")).toBe("+8801712345678");
    expect(phoneInput.value).toBe("01712345678");

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const submittedFormData = vi.mocked(loginAction).mock.calls[0]?.[1];
    expect(submittedFormData?.get("phone")).toBe("+8801712345678");
    expect(phoneInput.value).toBe("01712345678");
  });

  it("captures normalized phone in onSubmit and saves unverified_login draft on redirect", async () => {
    vi.mocked(loginAction).mockImplementation(async () => ({
      error: "Please verify your contact before logging in.",
      redirectTo: "/verify?channel=phone",
    }));

    render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const form = phoneInput.closest("form")!;

    fireEvent.change(phoneInput, { target: { value: "01712345678" } });
    fireEvent.change(passwordInput, { target: { value: "secret123" } });

    await act(async () => {
      fireEvent.submit(form);
    });

    const { draft } = loadVerificationDraft("phone", Date.now(), ["unverified_login"]);
    expect(draft).not.toBeNull();
    expect(draft?.normalized_identifier).toBe("+8801712345678");
    expect(draft?.context).toBe("unverified_login");
    expect(mockPush).toHaveBeenCalledWith("/verify?channel=phone");
  });

  it("preserves typed email/phone and clears ONLY password when sign-in fails", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({
      error: "Invalid credentials. Please try again.",
      status: 401,
      code: "AUTH_INVALID_CREDENTIALS",
    });

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
    const rememberCheckbox = screen.getByRole("checkbox", {
      name: /^Keep Signed In$/,
    }) as HTMLInputElement;
    expect(rememberCheckbox.checked).toBe(false);

    const form = emailInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass123" } });

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(emailInput.value).toBe("user@example.com");
    expect(passwordInput.value).toBe("");
    expect(
      screen.getByText(
        "Please verify your credentials. The password entered is incorrect.",
      ),
    ).toBeInTheDocument();
  });

  it("does not validate while typing or blurring before submit, validates email/phone/password on submit, and clears field errors on change", () => {
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    expect(emailInput).toHaveAttribute("placeholder", "Enter your email");
    const passwordInput = screen.getByLabelText(/^password$/i);
    const form = emailInput.closest("form")!;

    // Typing and blurring partial values before submit does not show errors
    fireEvent.change(emailInput, { target: { value: "ss" } });
    fireEvent.blur(emailInput);
    expect(
      screen.queryByText(/enter a valid email address/i),
    ).not.toBeInTheDocument();

    // Submit runs full validation
    fireEvent.submit(form);
    expect(
      screen.getByText(/enter a valid email address/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/enter your password/i)).toBeInTheDocument();
    expect(loginAction).not.toHaveBeenCalled();

    // Editing errored fields clears each field's error immediately
    fireEvent.change(emailInput, { target: { value: "u" } });
    expect(
      screen.queryByText(/enter a valid email address/i),
    ).not.toBeInTheDocument();

    fireEvent.change(passwordInput, { target: { value: "1" } });
    expect(
      screen.queryByText(/enter your password/i),
    ).not.toBeInTheDocument();

    // Same pattern on Phone tab
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i);

    fireEvent.change(phoneInput, { target: { value: "012" } });
    fireEvent.blur(phoneInput);
    expect(
      screen.queryByText(/enter a valid bangladesh mobile number/i),
    ).not.toBeInTheDocument();

    fireEvent.submit(phoneInput.closest("form")!);
    expect(
      screen.getByText(/enter a valid bangladesh mobile number/i),
    ).toBeInTheDocument();

    fireEvent.change(phoneInput, { target: { value: "017" } });
    expect(
      screen.queryByText(/enter a valid bangladesh mobile number/i),
    ).not.toBeInTheDocument();
  });

  it("auto-dismisses AuthAlert on input focus or change and re-displays on subsequent error", async () => {
    vi.mocked(loginAction)
      .mockResolvedValueOnce({
        error: "No account found with this email address.",
        status: 404,
        code: "AUTH_USER_NOT_FOUND",
      })
      .mockResolvedValueOnce({
        error: "Invalid credentials. Please try again.",
        status: 401,
        code: "AUTH_INVALID_CREDENTIALS",
      });

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const form = emailInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "missing@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "123" } });

    await act(async () => {
      fireEvent.submit(form);
    });
    expect(
      screen.getByText(/no account found with this email address\./i),
    ).toBeInTheDocument();

    fireEvent.focus(emailInput);
    expect(
      screen.queryByText(/no account found with this email address\./i),
    ).not.toBeInTheDocument();

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "wrongpass" } });
    await act(async () => {
      fireEvent.submit(form);
    });
    expect(
      screen.getByText(
        "Please verify your credentials. The password entered is incorrect.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(passwordInput, { target: { value: "1234" } });
    expect(
      screen.queryByText(
        "Please verify your credentials. The password entered is incorrect.",
      ),
    ).not.toBeInTheDocument();
  });

  it("includes rememberMe='on' in submitted FormData and stays checked while pending or after reset", async () => {
    let resolveLogin!: (val: Record<string, unknown>) => void;
    let submittedFormData: FormData | null = null;
    vi.mocked(loginAction).mockImplementationOnce(
      (_prev, formData) =>
        new Promise((resolve) => {
          submittedFormData = formData;
          resolveLogin = resolve;
        }),
    );

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const rememberCheckbox = screen.getByRole("checkbox", {
      name: /^Keep Signed In$/,
    }) as HTMLInputElement;
    const form = emailInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "validpass123" } });
    fireEvent.click(rememberCheckbox);
    expect(rememberCheckbox).toBeChecked();

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(submittedFormData).not.toBeNull();
    expect(submittedFormData!.get("rememberMe")).toBe("on");
    expect(rememberCheckbox).toBeChecked();
    expect(rememberCheckbox).not.toBeDisabled();

    await act(async () => {
      resolveLogin({});
    });

    expect(rememberCheckbox).toBeChecked();
    expect(emailInput).toHaveValue("user@example.com");
  });

  it("preserves both typed and remembered email and phone values and Keep Signed In across tab switches", () => {
    const { unmount } = render(
      <LoginForm
        initialRememberedLogin={{
          channel: "email",
          identifier: "saved@example.com",
          rememberMe: true,
        }}
      />,
    );

    expect(screen.getByLabelText(/^email$/i)).toHaveValue("saved@example.com");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).toBeChecked();

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i);
    fireEvent.change(phoneInput, { target: { value: "01712345678" } });

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("saved@example.com");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).toBeChecked();

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01712345678");

    unmount();

    window.localStorage.clear();
    render(<LoginForm />);
    const freshEmail = screen.getByLabelText(/^email$/i);
    fireEvent.change(freshEmail, { target: { value: "typed@example.com" } });
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("typed@example.com");
  });

  it("restores saved Phone channel, identifier, and Keep Signed In checked across remount without storing password", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({});

    const { unmount } = render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    expect(phoneInput).toHaveAttribute("autoComplete", "tel");
    const passwordInput = screen.getByLabelText(/^password$/i);
    const rememberCheckbox = screen.getByRole("checkbox", {
      name: /^Keep Signed In$/,
    }) as HTMLInputElement;

    fireEvent.change(phoneInput, { target: { value: "01629795421" } });
    fireEvent.change(passwordInput, { target: { value: "supersecret99" } });
    fireEvent.click(rememberCheckbox);

    await act(async () => {
      fireEvent.submit(phoneInput.closest("form")!);
    });

    expect(window.localStorage.getItem("mentor_remembered_login")).not.toContain(
      "supersecret99",
    );

    unmount();
    render(<LoginForm />);

    const restoredPhoneInput = screen.getByLabelText(
      /^phone number$/i,
    ) as HTMLInputElement;
    const restoredRemember = screen.getByRole("checkbox", {
      name: /^Keep Signed In$/,
    }) as HTMLInputElement;
    expect(restoredPhoneInput.value).toBe("01629795421");
    expect(restoredRemember).toBeChecked();

    fireEvent.click(restoredRemember);
    expect(restoredRemember).not.toBeChecked();
    expect(window.localStorage.getItem("mentor_remembered_login")).toBeNull();
  });

  it("clears remembered login state when clearSavedLogin is true", () => {
    window.localStorage.setItem(
      "mentor_remembered_login",
      JSON.stringify({
        channel: "phone",
        identifier: "01629795421",
        rememberMe: true,
      }),
    );

    render(<LoginForm clearSavedLogin />);

    expect(window.localStorage.getItem("mentor_remembered_login")).toBeNull();
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();
  });

  it("clears localStorage remembered hint, resets email/phone inputs, and unchecks Keep Signed In when landing on /login after account deletion (clearSavedLogin or initialRememberedLogin=null)", () => {
    window.localStorage.setItem(
      "mentor_remembered_login",
      JSON.stringify({
        channel: "phone",
        identifier: "01629795421",
        rememberMe: true,
      }),
    );
    document.cookie = "mentor_login_hint=stale; path=/";

    render(<LoginForm initialRememberedLogin={null} clearSavedLogin={false} />);

    expect(window.localStorage.getItem("mentor_remembered_login")).toBeNull();
    expect(document.cookie).not.toContain("mentor_login_hint=");
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("");
  });

  it("triggers empty-password validation only on submit, preserves state on blur/toggle, and clears error onChange", () => {
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const showPasswordBtn = screen.getByRole("button", { name: /show password/i });
    const form = passwordInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "abc" } });
    fireEvent.change(passwordInput, { target: { value: "" } });
    expect(screen.queryByText(/enter your password\./i)).not.toBeInTheDocument();

    fireEvent.blur(passwordInput);
    expect(screen.queryByText(/enter your password\./i)).not.toBeInTheDocument();

    fireEvent.submit(form);
    expect(screen.getByText(/enter your password\./i)).toBeInTheDocument();
    expect(passwordInput).toHaveAttribute("aria-invalid", "true");

    // Moving focus to the visibility toggle or outside does not trigger or hide submit errors
    fireEvent.blur(passwordInput, { relatedTarget: showPasswordBtn });
    fireEvent.blur(showPasswordBtn);
    expect(screen.getByText(/enter your password\./i)).toBeInTheDocument();

    // Typing clears the password error immediately
    fireEvent.change(passwordInput, { target: { value: "a" } });
    expect(screen.queryByText(/enter your password\./i)).not.toBeInTheDocument();
    expect(passwordInput).not.toHaveAttribute("aria-invalid", "true");
  });

  it("prefers newer client localStorage hint over initialRememberedLogin cookie and does not overwrite it", () => {
    const storedHint = {
      channel: "email",
      identifier: "stored@example.com",
      rememberMe: true,
    };
    window.localStorage.setItem(
      "mentor_remembered_login",
      JSON.stringify(storedHint),
    );

    render(
      <LoginForm
        initialRememberedLogin={{
          channel: "email",
          identifier: "cookie@example.com",
          rememberMe: true,
        }}
      />,
    );

    expect(screen.getByLabelText(/^email$/i)).toHaveValue("stored@example.com");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).toBeChecked();
    expect(
      JSON.parse(window.localStorage.getItem("mentor_remembered_login") ?? "{}"),
    ).toEqual(storedHint);
  });

  it("clears remembered state and expires hint cookie on storage-clear event without falling back to initialRememberedLogin", () => {
    document.cookie = "mentor_login_hint=stale; path=/";
    render(
      <LoginForm
        initialRememberedLogin={{
          channel: "email",
          identifier: "cookie@example.com",
          rememberMe: true,
        }}
      />,
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("cookie@example.com");

    act(() => {
      window.localStorage.removeItem("mentor_remembered_login");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mentor_remembered_login",
          newValue: null,
        }),
      );
    });

    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();
    expect(document.cookie).not.toContain("mentor_login_hint=");
  });

  it("unchecks Keep Signed In override and expires cookie on external removal after failed submit while preserving typed email", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({
      error: "Invalid credentials.",
      status: 401,
    });
    document.cookie = "mentor_login_hint=stale; path=/";

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const checkbox = screen.getByRole("checkbox", { name: /^Keep Signed In$/ });

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "WrongPass1!" } });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    await act(async () => {
      fireEvent.submit(emailInput.closest("form")!);
    });
    expect(checkbox).toBeChecked();

    act(() => {
      window.localStorage.removeItem("mentor_remembered_login");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mentor_remembered_login",
          newValue: null,
        }),
      );
    });

    expect(checkbox).not.toBeChecked();
    expect(emailInput).toHaveValue("user@example.com");
    expect(document.cookie).not.toContain("mentor_login_hint=");
  });

  it("keeps previously dismissed server fieldErrors.email dismissed when switching to Phone tab and back", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({
      error: "Validation failed.",
      fieldErrors: { email: "This email address cannot be used." },
      status: 400,
    });

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const form = emailInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "validpass123" } });

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(
      screen.getByText(/this email address cannot be used\./i),
    ).toBeInTheDocument();

    // Editing email dismisses server fieldErrors.email
    fireEvent.change(emailInput, { target: { value: "other@example.com" } });
    expect(
      screen.queryByText(/this email address cannot be used\./i),
    ).not.toBeInTheDocument();

    // Switching to Phone tab must NOT re-expose the obsolete server email error
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(
      screen.queryByText(/this email address cannot be used\./i),
    ).not.toBeInTheDocument();

    // Switching back to Email tab keeps it dismissed as well
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(
      screen.queryByText(/this email address cannot be used\./i),
    ).not.toBeInTheDocument();
  });

  it("shows channel-specific not-found messages for deleted/missing phone or email instead of overwriting 401 with generic credentials copy", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({
      error: "No account found with this phone number.",
      status: 401,
      code: "AUTH_REQUIRED",
    });

    render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    fireEvent.change(phoneInput, { target: { value: "01629795421" } });
    fireEvent.change(passwordInput, { target: { value: "ValidPass1!" } });

    await act(async () => {
      fireEvent.submit(phoneInput.closest("form")!);
    });

    expect(
      screen.getByText("No account found with this phone number."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Please verify your credentials. The password entered is incorrect.",
      ),
    ).not.toBeInTheDocument();

    vi.mocked(loginAction).mockResolvedValueOnce({
      error: "No account found with this email address.",
      status: 404,
      code: "ACCOUNT_DELETED",
    });

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    const emailInput = screen.getByLabelText(/^email$/i);
    fireEvent.change(emailInput, { target: { value: "deleted@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "ValidPass1!" } });

    await act(async () => {
      fireEvent.submit(emailInput.closest("form")!);
    });

    expect(
      screen.getByText("No account found with this email address."),
    ).toBeInTheDocument();
  });

  it("renders floating auto-dismissing account deletion Toast instead of inline banner and cleans URL query params", () => {
    vi.useFakeTimers();
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");
    window.history.replaceState({}, "", "/login?deleted=1");

    render(
      <LoginForm
        toastMessage="Your account has been permanently deleted."
        clearSavedLogin
        initialRememberedLogin={null}
      />,
    );

    const toast = screen.getByRole("status");
    expect(toast).toHaveAttribute("aria-live", "polite");
    expect(toast).toHaveTextContent("Your account has been permanently deleted.");
    expect(toast.closest(".fixed")).toBeInTheDocument();
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();
    expect(replaceStateSpy).toHaveBeenCalledWith(
      window.history.state,
      "",
      "/login",
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(
      screen.getByText("Your account has been permanently deleted."),
    ).toBeInTheDocument();

    // Typing while Toast is visible must not reset the 4500ms auto-dismiss timer
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "typing@example.com" },
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(
      screen.queryByText("Your account has been permanently deleted."),
    ).not.toBeInTheDocument();

    window.history.replaceState({}, "", "/");
    replaceStateSpy.mockRestore();
    vi.useRealTimers();
  });

  it("renders deletion Toast from notice=account_deleted URL query param and allows closing manually", () => {
    window.history.replaceState({}, "", "/login?notice=account_deleted");

    render(<LoginForm clearSavedLogin initialRememberedLogin={null} />);

    const toast = screen.getByRole("status");
    expect(toast).toHaveTextContent("Your account has been permanently deleted.");
    expect(window.location.search).toBe("");

    fireEvent.click(
      screen.getByRole("button", { name: /dismiss notification/i }),
    );
    expect(
      screen.queryByText("Your account has been permanently deleted."),
    ).not.toBeInTheDocument();
    window.history.replaceState({}, "", "/");
  });

  it("reads live localStorage snapshot instead of stale StorageEvent.newValue on external storage events", () => {
    const validHint = JSON.stringify({
      channel: "email",
      identifier: "live@example.com",
      rememberMe: true,
    });
    window.localStorage.setItem("mentor_remembered_login", validHint);
    document.cookie = "mentor_login_hint=active; path=/";

    render(<LoginForm />);
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("live@example.com");
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).toBeChecked();

    // Stale StorageEvent claims newValue=null even though current localStorage holds validHint
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mentor_remembered_login",
          newValue: null,
        }),
      );
    });
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).toBeChecked();
    expect(document.cookie).toContain("mentor_login_hint=active");

    // Genuine removal in localStorage clears even if StorageEvent carries stale non-null newValue
    act(() => {
      window.localStorage.removeItem("mentor_remembered_login");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "mentor_remembered_login",
          newValue: validHint,
        }),
      );
    });
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();
    expect(document.cookie).not.toContain("mentor_login_hint=");
  });

  it("forwards returning OAuth login hint to OAuthButtons and clears it on account deletion", () => {
    const oauthHint = {
      provider: "google" as const,
      displayName: "Mehedi",
      email: "mehediemon7@gmail.com",
      avatarUrl: "https://lh3.googleusercontent.com/avatar.png",
    };

    const { unmount } = render(<LoginForm initialOAuthHint={oauthHint} />);
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      JSON.stringify(oauthHint),
    );
    expect(window.localStorage.getItem("mentor_oauth_hint")).toBe(
      JSON.stringify(oauthHint),
    );
    unmount();

    // Clears localStorage and cookie on account deletion (/login?deleted=1 or clearSavedLogin)
    document.cookie = "mentor_oauth_hint=stale; path=/";
    render(
      <LoginForm
        clearSavedLogin
        initialRememberedLogin={null}
        initialOAuthHint={null}
      />,
    );
    expect(window.localStorage.getItem("mentor_oauth_hint")).toBeNull();
    expect(document.cookie).not.toContain("mentor_oauth_hint=");
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      "",
    );
  });

  it("does not restore or seed stale initialOAuthHint when clearOAuthLoginHint ran prior to mount or in same tab", () => {
    const staleOAuthHint = {
      provider: "google" as const,
      displayName: "Mehedi",
      email: "mehediemon7@gmail.com",
      avatarUrl: "https://lh3.googleusercontent.com/avatar.png",
    };

    // Same-tab pre-mount clear sets cleared tombstone and suppresses stale SSR initialOAuthHint
    clearOAuthLoginHint();
    expect(window.localStorage.getItem(OAUTH_HINT_CLEARED_STORAGE_KEY)).toBe("1");

    const { unmount } = render(<LoginForm initialOAuthHint={staleOAuthHint} />);
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      "",
    );
    expect(window.localStorage.getItem(OAUTH_HINT_STORAGE_KEY)).toBeNull();
    unmount();

    // Same-tab clearOAuthLoginHint notifies mounted subscribers directly
    window.localStorage.clear();
    render(<LoginForm initialOAuthHint={staleOAuthHint} />);
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      JSON.stringify(staleOAuthHint),
    );
    act(() => {
      clearOAuthLoginHint();
    });
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      "",
    );
    expect(window.localStorage.getItem(OAUTH_HINT_STORAGE_KEY)).toBeNull();
  });

  it("clears mounted LoginForm OAuth hint and expires cookie via cross-tab StorageEvent without invoking local clearOAuthLoginHint subscribers", () => {
    const staleOAuthHint = {
      provider: "google" as const,
      displayName: "Mehedi",
      email: "mehediemon7@gmail.com",
      avatarUrl: "https://lh3.googleusercontent.com/avatar.png",
    };
    const serializedHint = JSON.stringify(staleOAuthHint);

    window.localStorage.clear();
    document.cookie = `${OAUTH_HINT_COOKIE}=${encodeURIComponent(serializedHint)}; path=/`;

    render(<LoginForm initialOAuthHint={staleOAuthHint} />);
    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      serializedHint,
    );
    const oldValue = window.localStorage.getItem(OAUTH_HINT_STORAGE_KEY);
    expect(oldValue).toBeTruthy();
    expect(document.cookie).toContain(`${OAUTH_HINT_COOKIE}=`);

    // Mutate backing storage directly to isolate cross-tab StorageEvent delivery from same-tab notifyOAuthHintListeners()
    act(() => {
      window.localStorage.removeItem(OAUTH_HINT_STORAGE_KEY);
      window.localStorage.setItem(OAUTH_HINT_CLEARED_STORAGE_KEY, "1");
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: OAUTH_HINT_STORAGE_KEY,
          oldValue,
          newValue: null,
          storageArea: window.localStorage,
        }),
      );
    });

    expect(screen.getByTestId("oauth-buttons")).toHaveAttribute(
      "data-oauth-hint",
      "",
    );
    expect(window.localStorage.getItem(OAUTH_HINT_STORAGE_KEY)).toBeNull();
    expect(document.cookie).not.toContain(`${OAUTH_HINT_COOKIE}=`);
  });

  it("selects Phone tab, pre-fills normalized phone, and leaves Email empty on phone password reset redirect (including refresh and over stale remembered email)", () => {
    window.localStorage.setItem(
      "mentor_remembered_login",
      JSON.stringify({
        channel: "email",
        identifier: "previous@example.com",
        rememberMe: true,
      }),
    );
    saveVerificationDraft({
      channel: "phone",
      identifier: "+8801712345678",
      context: "password_recovery",
    });

    const { unmount } = render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="phone"
        initialResetLogin={{ channel: "phone", identifier: "+8801712345678" }}
      />,
    );

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("01712345678");
    expect(screen.queryByLabelText(/^email$/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: /^Keep Signed In$/ }),
    ).not.toBeChecked();
    expect(mockClearVerificationDraft).toHaveBeenCalled();

    // Switching to Email tab confirms the Email field is completely empty (no phone number or stale email)
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    expect(emailInput.value).toBe("");
    expect(emailInput).toHaveAttribute("autoComplete", "email");

    unmount();

    // Refreshing /login?reset=success&channel=phone without server prop still restores Phone tab and phone from sessionStorage
    window.sessionStorage.removeItem("mentor_verification_draft");
    render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="phone"
      />,
    );
    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01712345678");
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
  });

  it("selects Email tab, pre-fills email, and leaves Phone empty on email password reset redirect (and ignores mismatched cross-channel hints)", () => {
    window.localStorage.setItem(
      "mentor_remembered_login",
      JSON.stringify({
        channel: "phone",
        identifier: "01712345678",
        rememberMe: true,
      }),
    );

    const { unmount } = render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="email"
        initialResetLogin={{ channel: "email", identifier: "ResetUser@Example.com" }}
      />,
    );

    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("resetuser@example.com");
    expect(screen.queryByLabelText(/^phone number$/i)).not.toBeInTheDocument();

    // Switching to Phone tab confirms the Phone field is completely empty
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("");

    unmount();

    // Mismatched phone number passed under email channel must never appear in Email input
    window.localStorage.clear();
    window.sessionStorage.clear();
    render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="email"
        initialResetLogin={{ channel: "email", identifier: "+8801712345678" }}
      />,
    );
    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
  });

  it("persists validatedInitialResetLogin ahead of a differing stored recovery draft so remount without server hint restores the same address", () => {
    saveVerificationDraft({
      channel: "phone",
      identifier: "+8801711111111",
      context: "password_recovery",
    });

    const { unmount } = render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="phone"
        initialResetLogin={{ channel: "phone", identifier: "+8801822222222" }}
      />,
    );

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01822222222");
    expect(mockClearVerificationDraft).toHaveBeenCalled();

    unmount();

    // Simulate page refresh / remount after recovery draft was cleared and without server prop
    window.sessionStorage.removeItem("mentor_verification_draft");
    render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialChannel="phone"
      />,
    );

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01822222222");
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
  });

  it("routes browser-autofilled BD phone number from Email input to Phone tab, clears Email, and preserves mounted Password", () => {
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

    // Simulate password manager autofilling Password and Phone number into the default Email field
    fireEvent.change(passwordInput, { target: { value: "SavedPass123!" } });
    const originalMatches = emailInput.matches.bind(emailInput);
    vi.spyOn(emailInput, "matches").mockImplementation((selector: string) =>
      selector === ":-webkit-autofill" ? true : originalMatches(selector),
    );
    fireEvent.change(emailInput, { target: { value: "+8801629795421" } });

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("01629795421");
    expect(screen.queryByLabelText(/^email$/i)).not.toBeInTheDocument();

    // Password input stays mounted (same DOM node) with autofilled value untouched
    const passwordInputAfterSwitch = screen.getByLabelText(
      /^password$/i,
    ) as HTMLInputElement;
    expect(passwordInputAfterSwitch).toBe(passwordInput);
    expect(passwordInputAfterSwitch.value).toBe("SavedPass123!");

    // Switching back to Email tab confirms Email was cleared
    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
    expect(screen.getByLabelText(/^password$/i)).toHaveValue("SavedPass123!");
  });

  it("routes browser-autofilled BD phone via CSS autofill-start animation and preserves DOM-autofilled Password", () => {
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

    // Simulate browser writing DOM values directly before dispatching animationstart
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(passwordInput, "AutofillSecret!9");
    valueSetter?.call(emailInput, "01712345678");

    // React binds `webkitAnimationStart` when `AnimationEvent` is absent in jsdom, and `animationstart` in real browsers
    const eventName =
      "AnimationEvent" in window ? "animationstart" : "webkitAnimationStart";
    const autofillEvent = new Event(eventName, { bubbles: true });
    Object.defineProperty(autofillEvent, "animationName", {
      value: "autofill-start",
    });
    fireEvent(emailInput, autofillEvent);

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01712345678");
    expect(screen.getByLabelText(/^password$/i)).toBe(passwordInput);
    expect(screen.getByLabelText(/^password$/i)).toHaveValue("AutofillSecret!9");

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("");
  });

  it("routes browser-autofilled email address from Phone input to Email tab, clears Phone, and preserves mounted Password", () => {
    render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

    fireEvent.change(passwordInput, { target: { value: "EmailPass!99" } });
    const originalMatches = phoneInput.matches.bind(phoneInput);
    vi.spyOn(phoneInput, "matches").mockImplementation((selector: string) =>
      selector === ":-webkit-autofill" ? true : originalMatches(selector),
    );
    fireEvent.change(phoneInput, {
      target: { value: "Saved.User@Example.com" },
    });

    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue(
      "saved.user@example.com",
    );
    expect(screen.queryByLabelText(/^phone number$/i)).not.toBeInTheDocument();

    const passwordInputAfterSwitch = screen.getByLabelText(
      /^password$/i,
    ) as HTMLInputElement;
    expect(passwordInputAfterSwitch).toBe(passwordInput);
    expect(passwordInputAfterSwitch.value).toBe("EmailPass!99");

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("");
  });

  it("does not switch tabs prematurely when manually typing a phone-like prefix such as 01629795421@gmail.com into the Email input", () => {
    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;

    // Type digits character-by-character up to an 11-digit BD number, then continue with @gmail.com
    const targetEmail = "01629795421@gmail.com";
    let typed = "";
    for (const ch of targetEmail) {
      typed += ch;
      fireEvent.keyDown(emailInput, { key: ch });
      fireEvent.change(emailInput, { target: { value: typed } });
      expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    }

    expect(screen.getByLabelText(/^email$/i)).toHaveValue(targetEmail);
    expect(screen.queryByLabelText(/^phone number$/i)).not.toBeInTheDocument();
  });

  it("syncs same-channel autofilled email on autofill-start without a change event and allows immediate submission", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({});

    render(<LoginForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
    const form = emailInput.closest("form")!;

    // Trigger empty validation errors first to confirm autofill-start clears them too
    fireEvent.submit(form);
    expect(screen.getByText(/enter your email address/i)).toBeInTheDocument();
    expect(screen.getByText(/enter your password/i)).toBeInTheDocument();

    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(emailInput, "saved.user@example.com");
    valueSetter?.call(passwordInput, "SavedPass123!");

    const eventName =
      "AnimationEvent" in window ? "animationstart" : "webkitAnimationStart";
    const autofillEvent = new Event(eventName, { bubbles: true });
    Object.defineProperty(autofillEvent, "animationName", {
      value: "autofill-start",
    });
    fireEvent(emailInput, autofillEvent);

    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(emailInput.value).toBe("saved.user@example.com");
    expect(passwordInput.value).toBe("SavedPass123!");
    expect(
      screen.queryByText(/enter your email address/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/enter your password/i)).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const submittedFormData = vi.mocked(loginAction).mock.calls[0]?.[1];
    expect(submittedFormData?.get("email")).toBe("saved.user@example.com");
    expect(submittedFormData?.get("password")).toBe("SavedPass123!");
  });

  it("syncs same-channel autofilled BD phone on autofill-start without a change event and allows immediate submission", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({});

    render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
    const form = phoneInput.closest("form")!;

    fireEvent.submit(form);
    expect(screen.getByText(/enter your phone number/i)).toBeInTheDocument();

    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(phoneInput, "+8801712345678");
    valueSetter?.call(passwordInput, "PhonePass!88");

    const eventName =
      "AnimationEvent" in window ? "animationstart" : "webkitAnimationStart";
    const autofillEvent = new Event(eventName, { bubbles: true });
    Object.defineProperty(autofillEvent, "animationName", {
      value: "autofill-start",
    });
    fireEvent(phoneInput, autofillEvent);

    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(phoneInput.value).toBe("01712345678");
    expect(passwordInput.value).toBe("PhonePass!88");
    expect(
      screen.queryByText(/enter your phone number/i),
    ).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const submittedFormData = vi.mocked(loginAction).mock.calls[0]?.[1];
    expect(submittedFormData?.get("phone")).toBe("+8801712345678");
    expect(submittedFormData?.get("password")).toBe("PhonePass!88");
  });

  it("preserves autofilled email in phone_bd when autofill-start precedes change even if :-webkit-autofill/:autofill no longer matches", () => {
    render(<LoginForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

    fireEvent.change(passwordInput, { target: { value: "CrossChannel!42" } });

    // Ensure neither :autofill nor :-webkit-autofill matches during the subsequent change event
    const originalMatches = phoneInput.matches.bind(phoneInput);
    vi.spyOn(phoneInput, "matches").mockImplementation((selector: string) =>
      selector === ":-webkit-autofill" || selector === ":autofill"
        ? false
        : originalMatches(selector),
    );

    const eventName =
      "AnimationEvent" in window ? "animationstart" : "webkitAnimationStart";
    const autofillEvent = new Event(eventName, { bubbles: true });
    Object.defineProperty(autofillEvent, "animationName", {
      value: "autofill-start",
    });
    fireEvent(phoneInput, autofillEvent);

    // Follow with change event carrying the autofilled email
    fireEvent.change(phoneInput, {
      target: { value: "Saved.User@Example.com" },
    });

    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue(
      "saved.user@example.com",
    );
    expect(screen.getByLabelText(/^password$/i)).toBe(passwordInput);
    expect(screen.getByLabelText(/^password$/i)).toHaveValue("CrossChannel!42");

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("");
  });

  it("remembers the last used Phone channel across /login refresh without Keep Signed In, while still letting reset prefill override to Email", () => {
    const { unmount } = render(<LoginForm />);

    // User switches to Phone tab and refreshes /login (remount)
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(window.localStorage.getItem(LAST_LOGIN_CHANNEL_STORAGE_KEY)).toBe(
      "phone",
    );
    unmount();

    const { unmount: unmountRefreshed } = render(<LoginForm />);
    expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^phone number$/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^email$/i)).not.toBeInTheDocument();
    unmountRefreshed();

    // Reset password prefill explicitly targeting Email must take precedence over remembered 'phone' channel
    render(
      <LoginForm
        successMessage="Password reset successfully. Please sign in with your new password."
        initialResetLogin={{ channel: "email", identifier: "reset@example.com" }}
      />,
    );
    expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText(/^email$/i)).toHaveValue("reset@example.com");
  });

  it("catches delayed post-hydration browser autofill (150ms/450ms) on refresh and routes phone -> Phone tab without interfering with manual typing", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<LoginForm />);
      const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
      const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;

      // Simulate Chrome populating DOM values asynchronously 150ms after hydration without firing animationstart/change
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      act(() => {
        vi.advanceTimersByTime(100);
      });
      valueSetter?.call(emailInput, "01712345678");
      valueSetter?.call(passwordInput, "DelayedAutofill!1");

      act(() => {
        vi.advanceTimersByTime(100);
      });

      expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01712345678");
      expect(screen.getByLabelText(/^password$/i)).toHaveValue("DelayedAutofill!1");
      expect(window.localStorage.getItem(LAST_LOGIN_CHANNEL_STORAGE_KEY)).toBe(
        "phone",
      );
      unmount();

      // Verify delayed timers are cancelled on manual typing so 01629795421@gmail.com stays on Email tab
      window.localStorage.clear();
      render(<LoginForm />);
      const freshEmail = screen.getByLabelText(/^email$/i) as HTMLInputElement;
      fireEvent.keyDown(freshEmail, { key: "0" });
      fireEvent.change(freshEmail, { target: { value: "01629795421" } });
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      fireEvent.change(freshEmail, {
        target: { value: "01629795421@gmail.com" },
      });
      expect(screen.getByLabelText(/^email$/i)).toHaveValue(
        "01629795421@gmail.com",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("syncs and routes Chrome gesture-gated autofill on first pointerdown/focus without interfering with manual input", () => {
    vi.useFakeTimers();
    try {
      render(<LoginForm />);
      const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
      const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
      const form = emailInput.closest("form")!;

      // Mount timers finish while Chrome keeps .value hidden behind its privacy gate
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      // Chrome exposes autofilled DOM values upon the very first user gesture (pointerdown / focus)
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      valueSetter?.call(emailInput, "+8801629795421");
      valueSetter?.call(passwordInput, "GestureSecret!9");

      fireEvent.pointerDown(form);

      expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01629795421");
      expect(screen.getByLabelText(/^password$/i)).toHaveValue("GestureSecret!9");
      expect(window.localStorage.getItem(LAST_LOGIN_CHANNEL_STORAGE_KEY)).toBe(
        "phone",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("syncs and routes Chrome gesture-gated autofill on initial focus for a pristine form", () => {
    vi.useFakeTimers();
    try {
      render(<LoginForm />);
      const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
      const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement;
      const form = emailInput.closest("form")!;

      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );

      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      valueSetter?.call(emailInput, "01712345678");
      valueSetter?.call(passwordInput, "FocusGesture!7");

      fireEvent.focus(form);

      expect(screen.getByRole("tab", { name: /^phone$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.getByLabelText(/^phone number$/i)).toHaveValue("01712345678");
      expect(screen.getByLabelText(/^password$/i)).toHaveValue("FocusGesture!7");
      expect(window.localStorage.getItem(LAST_LOGIN_CHANNEL_STORAGE_KEY)).toBe(
        "phone",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps Email tab selected when manual non-Tab keyDown precedes a phone-like DOM value plus pointerDown and focus gestures", () => {
    vi.useFakeTimers();
    try {
      render(<LoginForm />);
      const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
      const form = emailInput.closest("form")!;

      // User begins manual input on the Email field (sets userManualInputRef = true)
      fireEvent.keyDown(emailInput, { key: "0" });

      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      valueSetter?.call(emailInput, "01629795421");

      fireEvent.pointerDown(form);
      fireEvent.focus(form);
      act(() => {
        vi.advanceTimersByTime(600);
      });

      expect(screen.getByRole("tab", { name: /^email$/i })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(screen.queryByLabelText(/^phone number$/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("focuses the first invalid field when submit-time validation blocks sign-in (R32 Slice 03A)", () => {
    render(<LoginForm />);
    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const submitBtn = screen.getByRole("button", { name: /^sign in$/i });

    fireEvent.click(submitBtn);
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(document.activeElement).toBe(emailInput);

    fireEvent.change(emailInput, { target: { value: "learner@example.com" } });
    fireEvent.click(submitBtn);
    expect(passwordInput).toHaveAttribute("aria-invalid", "true");
    expect(document.activeElement).toBe(passwordInput);
  });

  it("re-localizes visible server/network error alert immediately on bn -> en -> bn locale switches without dismissal or resubmission (R40)", async () => {
    vi.mocked(loginAction).mockResolvedValueOnce({
      error: bn.auth.actions.unableToReachServerLater,
      errorKey: "auth.actions.unableToReachServerLater",
    });

    render(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        <LanguageSwitcher />
        <LoginForm />
      </I18nProvider>,
    );

    const emailInput = screen.getByLabelText(bn.auth.common.emailLabel);
    const passwordInput = screen.getByLabelText(bn.auth.common.passwordLabel);
    fireEvent.change(emailInput, { target: { value: "learner@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "Password123!" } });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: bn.auth.login.submitButton }),
      );
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const alertsInBn = screen.getAllByRole("alert");
    expect(alertsInBn).toHaveLength(1);
    expect(alertsInBn[0]).toHaveTextContent(
      "সার্ভারের সাথে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
    );

    // Switch Bengali -> English without dismissing or resubmitting
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "EN" }));
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const alertsInEn = screen.getAllByRole("alert");
    expect(alertsInEn).toHaveLength(1);
    expect(alertsInEn[0]).toHaveTextContent(
      "Unable to reach the server. Please try again later.",
    );
    expect(screen.getByLabelText(en.auth.common.emailLabel)).toHaveValue(
      "learner@example.com",
    );
    expect(
      screen.getByRole("button", { name: en.auth.login.submitButton }),
    ).toBeEnabled();

    // Switch English -> Bengali without dismissing or resubmitting
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));
    });

    expect(loginAction).toHaveBeenCalledTimes(1);
    const alertsBackInBn = screen.getAllByRole("alert");
    expect(alertsBackInBn).toHaveLength(1);
    expect(alertsBackInBn[0]).toHaveTextContent(
      "সার্ভারের সাথে সংযোগ স্থাপন করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।",
    );
  });

  it("re-localizes SSR initialErrorKey (oauth_failed / sync_failed) live across bn <-> en locale switches (R40)", async () => {
    render(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        <LanguageSwitcher />
        <LoginForm
          initialError={bn.auth.login.syncFailedError}
          initialErrorKey="auth.login.syncFailedError"
        />
      </I18nProvider>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      bn.auth.login.syncFailedError,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "EN" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      en.auth.login.syncFailedError,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      bn.auth.login.syncFailedError,
    );
  });
});
