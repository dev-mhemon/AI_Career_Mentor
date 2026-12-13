import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { RegisterForm } from "@/components/auth/register-form";
import { LanguageSwitcher } from "@/components/ui/language-switcher";
import { I18nProvider } from "@/lib/i18n";
import { bn } from "@/lib/i18n/messages/bn";
import { en } from "@/lib/i18n/messages/en";
import { registerAction } from "@/lib/auth/actions";

const mockClearVerificationDraft = vi.fn();
const mockSaveVerificationDraft = vi.fn();

vi.mock("@/lib/auth/actions", () => ({
  registerAction: vi.fn(),
}));

vi.mock("@/lib/auth/verification-draft", () => ({
  saveVerificationDraft: (...args: unknown[]) => mockSaveVerificationDraft(...args),
  clearVerificationDraft: () => mockClearVerificationDraft(),
}));

vi.mock("@/components/auth/oauth-buttons", () => ({
  OAuthButtons: () => <div data-testid="oauth-buttons">OAuth Buttons</div>,
}));

describe("RegisterForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(registerAction).mockResolvedValue({});
  });

  it("renders email, password, and confirm password fields", () => {
    render(<RegisterForm />);

    expect(screen.getByLabelText(/^email$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
  });

  it("renders privacy consent checkbox", () => {
    render(<RegisterForm />);

    expect(
      screen.getByLabelText(/agree to the privacy policy/i),
    ).toBeInTheDocument();
  });

  it("renders the create account button", () => {
    render(<RegisterForm />);

    expect(
      screen.getByRole("button", { name: /create account/i }),
    ).toBeInTheDocument();
  });

  it("renders OAuth buttons", () => {
    render(<RegisterForm />);

    expect(screen.getByTestId("oauth-buttons")).toBeInTheDocument();
  });

  it("renders a link to the login page", () => {
    render(<RegisterForm />);

    const link = screen.getByRole("link", { name: /sign in/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/login");
  });

  it("has minimum length on password fields", () => {
    render(<RegisterForm />);

    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);

    expect(passwordInput).toHaveAttribute("minLength", "8");
    expect(confirmInput).toHaveAttribute("minLength", "8");
  });

  it("clears verification draft on rejected submission with state error", async () => {
    vi.mocked(registerAction).mockResolvedValueOnce({
      error: "Registration failed. User already exists.",
    });

    render(<RegisterForm />);

    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "test@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByLabelText(/agree to the privacy policy/i));

    const button = screen.getByRole("button", { name: /create account/i });
    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() => {
      expect(mockClearVerificationDraft).toHaveBeenCalled();
      expect(screen.getByText(/registration failed/i)).toBeInTheDocument();
    });
  });

  it("switches to phone tab and saves phone verification draft on submit", async () => {
    render(<RegisterForm />);

    const phoneTab = screen.getByRole("tab", { name: /^phone$/i });
    fireEvent.click(phoneTab);

    expect(screen.getByLabelText(/^phone number$/i)).toBeInTheDocument();
    expect(screen.getByText("+88")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("01XXXXXXXXX")).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toHaveAttribute(
      "placeholder",
      "Password",
    );
    expect(screen.getByLabelText(/confirm password/i)).toHaveAttribute(
      "placeholder",
      "Confirm password",
    );

    fireEvent.change(screen.getByLabelText(/^phone number$/i), {
      target: { value: "+8801712345678" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByLabelText(/agree to the privacy policy/i));

    const form = screen.getByRole("button", { name: /create account/i }).closest("form");
    await act(async () => {
      fireEvent.submit(form!);
    });

    expect(mockSaveVerificationDraft).toHaveBeenCalledWith({
      channel: "phone",
      identifier: "+8801712345678",
      context: "registration",
    });
  });

  it("keeps 01712345678 visible after blur while submitting +8801712345678 in FormData", async () => {
    render(<RegisterForm />);

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));

    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    fireEvent.change(phoneInput, { target: { value: "01712345678" } });
    fireEvent.blur(phoneInput);

    expect(phoneInput.value).toBe("01712345678");

    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByLabelText(/agree to the privacy policy/i));

    const form = phoneInput.closest("form")!;
    const formDataBeforeSubmit = new FormData(form);
    expect(formDataBeforeSubmit.get("identifier")).toBe("+8801712345678");

    await act(async () => {
      fireEvent.submit(form);
    });

    expect(registerAction).toHaveBeenCalled();
    const submittedFormData = vi.mocked(registerAction).mock.calls[0]?.[1];
    expect(submittedFormData?.get("identifier")).toBe("+8801712345678");
    expect(phoneInput.value).toBe("01712345678");
  });

  it("does not validate while typing or blurring before submit, validates on submit, clears errors onChange, and shows updated helper & color-coded strength", () => {
    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    expect(emailInput).toHaveAttribute("placeholder", "Enter your email");
    expect(
      screen.getByText(
        /must be at least 8 characters\. mixed with uppercase, lowercase, numbers, and symbols is stronger\./i,
      ),
    ).toBeInTheDocument();

    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const form = emailInput.closest("form")!;

    // Typing partial/mismatched values before submit triggers zero errors
    fireEvent.change(emailInput, { target: { value: "bad-email" } });
    fireEvent.blur(emailInput);
    fireEvent.change(passwordInput, { target: { value: "short" } });
    fireEvent.blur(passwordInput);
    fireEvent.change(confirmInput, { target: { value: "different" } });
    fireEvent.blur(confirmInput);

    expect(screen.queryByText(/enter a valid email address/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/password must be at least 8 characters/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/passwords do not match/i)).not.toBeInTheDocument();

    // Submit displays all validation errors
    fireEvent.submit(form);
    expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(
      screen.getByText(/password must be at least 8 characters/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    expect(
      screen.getByText(/you must agree to the privacy policy to continue\./i),
    ).toBeInTheDocument();
    expect(registerAction).not.toHaveBeenCalled();

    // Editing fields clears their errors immediately and shows color-coded strength labels
    fireEvent.change(emailInput, { target: { value: "v" } });
    expect(screen.queryByText(/enter a valid email address/i)).not.toBeInTheDocument();

    fireEvent.change(passwordInput, { target: { value: "lowercase1" } });
    expect(
      screen.queryByText(/password must be at least 8 characters/i),
    ).not.toBeInTheDocument();
    const weakLabel = screen.getByText("Weak");
    expect(weakLabel).toHaveClass("font-semibold", "tracking-wide", "text-red-600");

    fireEvent.change(passwordInput, { target: { value: "Abcd1234" } });
    const fairLabel = screen.getByText("Fair");
    expect(fairLabel).toHaveClass("font-semibold", "tracking-wide", "text-amber-700");

    fireEvent.change(passwordInput, { target: { value: "Abcd1234!xyz" } });
    const strongLabel = screen.getByText("Strong");
    expect(strongLabel).toHaveClass(
      "font-semibold",
      "tracking-wide",
      "text-emerald-700",
    );

    fireEvent.change(confirmInput, { target: { value: "A" } });
    expect(screen.queryByText(/passwords do not match/i)).not.toBeInTheDocument();

    // Phone tab validates on submit and clears on change
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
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

  it("auto-dismisses AuthAlert on input focus or change and re-displays on new server error", async () => {
    vi.mocked(registerAction)
      .mockResolvedValueOnce({
        error: "Registration failed first time.",
        status: 400,
      })
      .mockResolvedValueOnce({
        error: "An account already exists with this contact.",
        status: 409,
      });

    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const consentCheckbox = screen.getByLabelText(/agree to the privacy policy/i);
    const form = emailInput.closest("form")!;

    fireEvent.change(emailInput, { target: { value: "test@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.change(confirmInput, { target: { value: "password123" } });
    fireEvent.click(consentCheckbox);

    await act(async () => {
      fireEvent.submit(form);
    });
    expect(screen.getByText(/registration failed first time\./i)).toBeInTheDocument();

    fireEvent.focus(passwordInput);
    expect(screen.queryByText(/registration failed first time\./i)).not.toBeInTheDocument();

    fireEvent.change(emailInput, { target: { value: "test@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "password123" } });
    fireEvent.change(confirmInput, { target: { value: "password123" } });
    if (!consentCheckbox.hasAttribute("checked") && !(consentCheckbox as HTMLInputElement).checked) {
      fireEvent.click(consentCheckbox);
    }

    await act(async () => {
      fireEvent.submit(form);
    });
    expect(
      screen.getByText(/an account already exists with this contact\./i),
    ).toBeInTheDocument();

    fireEvent.change(emailInput, { target: { value: "other@example.com" } });
    expect(
      screen.queryByText(/an account already exists with this contact\./i),
    ).not.toBeInTheDocument();
  });

  it("validates empty password on submit, preserves error across blur/toggle focus, and clears onChange", () => {
    render(<RegisterForm />);

    const passwordInput = screen.getByLabelText(/^password$/i);
    const showPasswordBtns = screen.getAllByRole("button", { name: /show password/i });
    const form = passwordInput.closest("form")!;

    fireEvent.blur(passwordInput);
    expect(
      screen.queryByText(/password must be at least 8 characters\./i),
    ).not.toBeInTheDocument();

    fireEvent.submit(form);
    expect(
      screen.getByText(/password must be at least 8 characters\./i),
    ).toBeInTheDocument();

    fireEvent.blur(passwordInput, { relatedTarget: showPasswordBtns[0] });
    fireEvent.blur(passwordInput);
    expect(
      screen.getByText(/password must be at least 8 characters\./i),
    ).toBeInTheDocument();

    fireEvent.change(passwordInput, { target: { value: "a" } });
    expect(
      screen.queryByText(/password must be at least 8 characters\./i),
    ).not.toBeInTheDocument();
  });

  it("keeps privacy policy checkbox checked across form submission, native reset, and server error responses", async () => {
    vi.mocked(registerAction).mockResolvedValueOnce({
      error: "Email delivery is temporarily rate-limited. Please try again later.",
      status: 429,
      code: "OTP_LIMIT_EXCEEDED",
      retryAfterSeconds: 60,
    });

    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const consentCheckbox = screen.getByLabelText(/agree to the privacy policy/i) as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: /create account/i });

    fireEvent.change(emailInput, { target: { value: "mehediemon7@gmail.com" } });
    fireEvent.change(passwordInput, { target: { value: "Password123!" } });
    fireEvent.change(confirmInput, { target: { value: "Password123!" } });
    fireEvent.click(consentCheckbox);
    expect(consentCheckbox).toBeChecked();

    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(vi.mocked(registerAction)).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/01:00/i)).toBeInTheDocument();
    });
    expect(consentCheckbox).toBeChecked();
    expect(consentCheckbox.checked).toBe(true);
  });

  it("preserves typed email and phone independently when switching between Email and Phone tabs", () => {
    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: "mehediemon7@gmail.com" } });

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i) as HTMLInputElement;
    expect(phoneInput.value).toBe("");
    fireEvent.change(phoneInput, { target: { value: "01629795421" } });

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect((screen.getByLabelText(/^email$/i) as HTMLInputElement).value).toBe(
      "mehediemon7@gmail.com",
    );

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect((screen.getByLabelText(/^phone number$/i) as HTMLInputElement).value).toBe(
      "01629795421",
    );
  });

  it("focuses the first invalid field when submit-time validation blocks registration", async () => {
    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const consentCheckbox = screen.getByLabelText(/agree to the privacy policy/i);
    const form = emailInput.closest("form")!;

    fireEvent.submit(form);
    await waitFor(() => {
      expect(emailInput).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(emailInput);
    });

    fireEvent.change(emailInput, { target: { value: "valid@example.com" } });
    fireEvent.change(passwordInput, { target: { value: "Password123!" } });
    fireEvent.change(confirmInput, { target: { value: "Password123!" } });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(consentCheckbox).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(consentCheckbox);
    });
  });

  it("shows 409 CONTACT_ALREADY_REGISTERED inline under Email/Phone input without Sign in instead link and scrolls/focuses the field", async () => {
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoViewMock = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      vi.mocked(registerAction)
        .mockResolvedValueOnce({
          status: 409,
          code: "CONTACT_ALREADY_REGISTERED",
          fieldErrors: { email: "This email is already registered." },
        })
        .mockResolvedValueOnce({
          status: 409,
          code: "CONTACT_ALREADY_REGISTERED",
          fieldErrors: { phone: "This phone number is already registered." },
        });

      render(<RegisterForm />);

      const emailInput = screen.getByLabelText(/^email$/i);
      fireEvent.change(emailInput, {
        target: { value: "dup@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { value: "Password123!" },
      });
      fireEvent.change(screen.getByLabelText(/confirm password/i), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByLabelText(/agree to the privacy policy/i));

      const form = emailInput.closest("form")!;
      await act(async () => {
        fireEvent.submit(form);
      });

      expect(
        screen.getByText("This email is already registered."),
      ).toBeInTheDocument();
      expect(emailInput).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(emailInput);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "center",
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: /sign in instead/i }),
      ).not.toBeInTheDocument();

      // Switch to Phone tab and trigger conflict
      scrollIntoViewMock.mockClear();
      fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
      const phoneInput = screen.getByLabelText(/^phone number$/i);
      fireEvent.change(phoneInput, {
        target: { value: "01712345678" },
      });
      await act(async () => {
        fireEvent.submit(phoneInput.closest("form")!);
      });

      expect(
        screen.getByText("This phone number is already registered."),
      ).toBeInTheDocument();
      expect(phoneInput).toHaveAttribute("aria-invalid", "true");
      expect(document.activeElement).toBe(phoneInput);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "center",
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: /sign in instead/i }),
      ).not.toBeInTheDocument();

      // Editing clears the inline conflict error
      fireEvent.change(phoneInput, {
        target: { value: "01812345678" },
      });
      expect(
        screen.queryByText("This phone number is already registered."),
      ).not.toBeInTheDocument();
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("isolates contact field errors and duplicate-conflict dismissal independently between Email and Phone tabs", async () => {
    vi.mocked(registerAction)
      .mockResolvedValueOnce({
        status: 409,
        code: "CONTACT_ALREADY_REGISTERED",
        fieldErrors: { email: "This email is already registered." },
      })
      .mockResolvedValueOnce({
        status: 409,
        code: "CONTACT_ALREADY_REGISTERED",
        fieldErrors: { phone: "This phone number is already registered." },
      });

    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(/^email$/i);
    fireEvent.change(emailInput, { target: { value: "dup@example.com" } });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "Password123!" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "Password123!" },
    });
    fireEvent.click(screen.getByLabelText(/agree to the privacy policy/i));

    await act(async () => {
      fireEvent.submit(emailInput.closest("form")!);
    });
    expect(
      screen.getByText("This email is already registered."),
    ).toBeInTheDocument();

    // Switch to Phone tab and edit Phone -> must NOT dismiss Email conflict
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    const phoneInput = screen.getByLabelText(/^phone number$/i);
    expect(
      screen.queryByText("This email is already registered."),
    ).not.toBeInTheDocument();
    fireEvent.change(phoneInput, { target: { value: "01712345678" } });

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(
      screen.getByText("This email is already registered."),
    ).toBeInTheDocument();

    // Submitting Phone overwrites useActionState result, yet Email conflict must persist until Email is edited/re-submitted
    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    await act(async () => {
      fireEvent.submit(screen.getByLabelText(/^phone number$/i).closest("form")!);
    });
    expect(
      screen.getByText("This phone number is already registered."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /^email$/i }));
    expect(
      screen.getByText("This email is already registered."),
    ).toBeInTheDocument();

    // Editing Email clears ONLY Email conflict; Phone conflict remains intact
    fireEvent.change(screen.getByLabelText(/^email$/i), {
      target: { value: "fresh@example.com" },
    });
    expect(
      screen.queryByText("This email is already registered."),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /^phone$/i }));
    expect(
      screen.getByText("This phone number is already registered."),
    ).toBeInTheDocument();

    // Re-validating invalid Phone on submit preserves valid Email state cleanly, and clears only on Phone edit
    fireEvent.change(screen.getByLabelText(/^phone number$/i), {
      target: { value: "012" },
    });
    expect(
      screen.queryByText("This phone number is already registered."),
    ).not.toBeInTheDocument();
    fireEvent.submit(screen.getByLabelText(/^phone number$/i).closest("form")!);
    expect(
      screen.getByText(/enter a valid bangladesh mobile number/i),
    ).toBeInTheDocument();
  });

  it("preserves pre-hydration DOM email input when React hydrates and subsequent fields are edited (WebKit R32-WK-03)", async () => {
    const { renderToString } = await import("react-dom/server");
    const { hydrateRoot } = await import("react-dom/client");

    const container = document.createElement("div");
    container.innerHTML = renderToString(<RegisterForm />);
    document.body.appendChild(container);

    try {
      // Simulate user typing into SSR email input before React hydration completes
      const preHydrationEmail = container.querySelector<HTMLInputElement>(
        'input[name="identifier"]',
      );
      expect(preHydrationEmail).not.toBeNull();
      preHydrationEmail!.value = "pre.hydration@example.com";

      let root: ReturnType<typeof hydrateRoot> | null = null;
      await act(async () => {
        root = hydrateRoot(container, <RegisterForm />);
      });

      // Editing subsequent fields must not wipe the pre-hydration email value
      const pwInput = container.querySelector<HTMLInputElement>(
        'input[name="password"]',
      )!;
      const confirmInput = container.querySelector<HTMLInputElement>(
        'input[name="confirmPassword"]',
      )!;
      const consentInput = container.querySelector<HTMLInputElement>(
        'input[name="privacy_consent"]',
      )!;

      await act(async () => {
        fireEvent.change(pwInput, { target: { value: "StrongPass123!" } });
        fireEvent.change(confirmInput, { target: { value: "StrongPass123!" } });
        fireEvent.click(consentInput);
      });

      expect(preHydrationEmail!.value).toBe("pre.hydration@example.com");

      await act(async () => {
        fireEvent.submit(preHydrationEmail!.closest("form")!);
      });

      await waitFor(() => {
        expect(registerAction).toHaveBeenCalledTimes(1);
      });
      expect(mockSaveVerificationDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: "email",
          identifier: "pre.hydration@example.com",
          context: "registration",
        }),
      );

      await act(async () => {
        root?.unmount();
      });
    } finally {
      container.remove();
    }
  });

  it("re-localizes server fieldErrorKeys (e.g. duplicate email) live across bn -> en -> bn without resubmitting (R40)", async () => {
    vi.mocked(registerAction).mockResolvedValueOnce({
      status: 409,
      code: "CONTACT_ALREADY_REGISTERED",
      fieldErrors: { email: bn.errors.emailAlreadyRegistered },
      fieldErrorKeys: { email: "errors.emailAlreadyRegistered" },
    });

    render(
      <I18nProvider initialLocale="bn" initialMessages={bn}>
        <LanguageSwitcher />
        <RegisterForm />
      </I18nProvider>,
    );

    fireEvent.change(screen.getByLabelText(bn.auth.common.emailLabel), {
      target: { value: "taken@example.com" },
    });
    fireEvent.change(screen.getByLabelText(bn.auth.common.passwordLabel), {
      target: { value: "StrongPass1!" },
    });
    fireEvent.change(
      screen.getByLabelText(bn.auth.register.confirmPasswordLabel),
      { target: { value: "StrongPass1!" } },
    );
    fireEvent.click(screen.getByRole("checkbox"));

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: bn.auth.register.submitButton }),
      );
    });

    expect(registerAction).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(bn.errors.emailAlreadyRegistered),
    ).toBeInTheDocument();

    // Switch Bengali -> English without resubmitting
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "EN" }));
    });
    expect(registerAction).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(en.errors.emailAlreadyRegistered),
    ).toBeInTheDocument();

    // Switch English -> Bengali without resubmitting
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "বাংলা" }));
    });
    expect(registerAction).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(bn.errors.emailAlreadyRegistered),
    ).toBeInTheDocument();
  });
});
