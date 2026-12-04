import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SkipLink } from './skip-link';
import { renderWithLocale } from '@/lib/i18n/test-utils';
import { bn } from '@/lib/i18n/messages/bn';
import { en } from '@/lib/i18n/messages/en';

describe('SkipLink (C09 §2.1 Component 01, WCAG 2.1 AA 2.4.1)', () => {
  it('renders an accessible sr-only focus-visible link targeting #main-content in English', () => {
    render(<SkipLink />);

    const link = screen.getByRole('link', { name: en.common.skipToMainContent });
    expect(link).toHaveAttribute('href', '#main-content');
    expect(link).toHaveAttribute('tabindex', '0');
    expect(link.className).toContain('sr-only');
    expect(link.className).toContain('focus:not-sr-only');
  });

  it('renders the localized Bangla skip link label under bn locale', () => {
    renderWithLocale(<SkipLink />, { locale: 'bn' });

    const link = screen.getByRole('link', { name: bn.common.skipToMainContent });
    expect(link).toHaveAttribute('href', '#main-content');
  });
});
