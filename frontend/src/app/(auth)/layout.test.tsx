import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '@/lib/i18n';
import { LoginForm } from '@/components/auth/login-form';
import { RegisterForm } from '@/components/auth/register-form';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/auth/actions', () => ({
  loginAction: vi.fn(),
  registerAction: vi.fn(),
}));

import AuthLayout from './layout';

describe('AuthLayout horizontal header redesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders a horizontal top header with brand on the left and ThemeToggle + LanguageSwitcher on the right', async () => {
    const tree = await AuthLayout({
      children: <div data-testid="auth-child">Auth Form Content</div>,
    });
    render(<I18nProvider initialLocale="en">{tree}</I18nProvider>);

    const banner = screen.getByRole('banner');
    expect(banner).toHaveClass('border-b');

    const brandLink = within(banner).getByRole('link', {
      name: /AI Career Mentor/i,
    });
    expect(brandLink).toHaveAttribute('href', '/');

    const themeButton = within(banner).getByRole('button', {
      name: /switch to (dark|light) mode/i,
    });
    const languageGroup = within(banner).getByRole('group', {
      name: /language selection/i,
    });
    expect(themeButton).toBeInTheDocument();
    expect(within(languageGroup).getByRole('button', { name: 'বাংলা' })).toBeInTheDocument();
    expect(within(languageGroup).getByRole('button', { name: 'EN' })).toBeInTheDocument();

    // Brand link appears before right-side utility controls in DOM order inside horizontal flex row
    expect(
      brandLink.compareDocumentPosition(themeButton) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Preserves centered form card and Privacy Policy footer
    const main = screen.getByRole('main');
    expect(main).toHaveClass('rounded-xl', 'border', 'bg-surface-raised');
    expect(within(main).getByTestId('auth-child')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /privacy policy/i }),
    ).toHaveAttribute('href', '/privacy-policy');
  });

  it('preserves LoginForm completely unchanged inside the AuthLayout card', async () => {
    const tree = await AuthLayout({
      children: <LoginForm />,
    });
    render(<I18nProvider initialLocale="en">{tree}</I18nProvider>);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('tab', { name: 'Email' })).toBeInTheDocument();
    expect(within(main).getByRole('tab', { name: 'Phone' })).toBeInTheDocument();
    expect(
      within(main).getByLabelText(/^email$/i, { selector: 'input' }),
    ).toBeInTheDocument();
    expect(
      within(main).getByLabelText(/^password$/i, { selector: 'input' }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole('button', { name: /^sign in$/i }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole('button', { name: /continue with google/i }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole('button', { name: /continue with facebook/i }),
    ).toBeInTheDocument();
  });

  it('preserves RegisterForm completely unchanged inside the AuthLayout card', async () => {
    const tree = await AuthLayout({
      children: <RegisterForm />,
    });
    render(<I18nProvider initialLocale="en">{tree}</I18nProvider>);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('tab', { name: 'Email' })).toBeInTheDocument();
    expect(within(main).getByRole('tab', { name: 'Phone' })).toBeInTheDocument();
    expect(
      within(main).getByLabelText(/^email$/i, { selector: 'input' }),
    ).toBeInTheDocument();
    expect(
      within(main).getByLabelText(/^password$/i, { selector: 'input' }),
    ).toBeInTheDocument();
    expect(
      within(main).getByLabelText(/confirm password/i, { selector: 'input' }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole('checkbox', { name: /privacy policy/i }),
    ).toBeInTheDocument();
    expect(
      within(main).getByRole('button', { name: /create account/i }),
    ).toBeInTheDocument();
  });
});
