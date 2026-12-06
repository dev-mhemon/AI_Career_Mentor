import type { Page } from '@playwright/test';

export interface CapturedCspViolation {
  documentURI: string;
  violatedDirective: string;
  effectiveDirective: string;
  blockedURI: string;
  sourceFile: string;
  lineNumber: number;
}

export interface PersistentCspCollector {
  readonly violations: CapturedCspViolation[];
  reset(): void;
}

/**
 * Attaches a Playwright-side persistent CSP violation collector (`SEC-W4-004`).
 *
 * Uses `page.exposeFunction` BEFORE the first navigation plus `page.addInitScript`
 * so `securitypolicyviolation` events persist in the Node test runner across every
 * full document navigation, redirect, and reload, resetting ONLY when explicitly
 * requested between independent tests.
 */
export async function attachPersistentCspCollector(
  page: Page,
): Promise<PersistentCspCollector> {
  const violations: CapturedCspViolation[] = [];

  await page.exposeFunction(
    '__recordR37CspViolation',
    (entry: CapturedCspViolation) => {
      violations.push({
        documentURI: String(entry?.documentURI ?? ''),
        violatedDirective: String(entry?.violatedDirective ?? ''),
        effectiveDirective: String(entry?.effectiveDirective ?? ''),
        blockedURI: String(entry?.blockedURI ?? ''),
        sourceFile: String(entry?.sourceFile ?? ''),
        lineNumber: Number(entry?.lineNumber ?? 0),
      });
    },
  );

  await page.addInitScript(() => {
    const win = window as unknown as {
      __r37CspListenerAttached?: boolean;
      __recordR37CspViolation?: (entry: {
        documentURI: string;
        violatedDirective: string;
        effectiveDirective: string;
        blockedURI: string;
        sourceFile: string;
        lineNumber: number;
      }) => void;
    };
    if (win.__r37CspListenerAttached) {
      return;
    }
    win.__r37CspListenerAttached = true;

    const handler = (event: SecurityPolicyViolationEvent) => {
      win.__recordR37CspViolation?.({
        documentURI: event.documentURI || window.location.href,
        violatedDirective: event.violatedDirective || event.effectiveDirective || '',
        effectiveDirective: event.effectiveDirective || event.violatedDirective || '',
        blockedURI: event.blockedURI || '',
        sourceFile: event.sourceFile || '',
        lineNumber: event.lineNumber || 0,
      });
    };

    document.addEventListener('securitypolicyviolation', handler);
  });

  return {
    violations,
    reset() {
      violations.length = 0;
    },
  };
}
