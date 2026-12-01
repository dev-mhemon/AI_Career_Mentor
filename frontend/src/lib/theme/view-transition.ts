'use client';

import { flushSync } from 'react-dom';
import type { Theme } from './config';

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
  skipTransition?: () => void;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

let activeTransition: ViewTransitionLike | null = null;
let transitionToken = 0;

/**
 * Switches between Light and Dark mode with a flicker-free Circular Reveal View Transition
 * emanating from (or shrinking back into) `originEl`.
 *
 * - Freezes element CSS transitions via `data-theme-transition` BEFORE `startViewTransition`
 *   so `::view-transition-new(root)` captures 100% settled target colors immediately.
 * - Uses `fill: 'forwards'` on `document.documentElement.animate(...)` so the shrunken
 *   `circle(0px)` dark snapshot never flashes back to full-screen before teardown.
 * - Skips any in-flight transition cleanly on rapid clicks and guards cleanup with a
 *   monotonic token so stale promises never clear an active transition's attribute.
 * - Graceful instant fallback when `document.startViewTransition` is unsupported or
 *   `prefers-reduced-motion: reduce` is enabled.
 */
export function runThemeCircularTransition(
  nextTheme: Theme,
  applyTheme: (theme: Theme) => void,
  originEl?: HTMLElement | null,
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    applyTheme(nextTheme);
    return;
  }

  const doc = document as DocumentWithViewTransition;
  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (typeof doc.startViewTransition !== 'function' || prefersReducedMotion) {
    applyTheme(nextTheme);
    return;
  }

  if (activeTransition) {
    try {
      activeTransition.skipTransition?.();
    } catch {
      // Ignore skipTransition errors on already-settling transitions
    }
    activeTransition = null;
  }

  const rect = originEl?.getBoundingClientRect();
  const hasRect = Boolean(rect && (rect.width > 0 || rect.height > 0));
  const x = hasRect && rect ? rect.left + rect.width / 2 : window.innerWidth - 24;
  const y = hasRect && rect ? rect.top + rect.height / 2 : 24;
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;
  const direction = nextTheme === 'dark' ? 'to-dark' : 'to-light';
  const currentToken = ++transitionToken;

  // Set data-theme-transition BEFORE startViewTransition so globals.css freezes
  // all element transitions prior to capturing the settled new-theme snapshot.
  root.dataset.themeTransition = direction;

  let transition: ViewTransitionLike;
  try {
    transition = doc.startViewTransition(() => {
      flushSync(() => {
        applyTheme(nextTheme);
      });
    });
  } catch {
    if (currentToken === transitionToken) {
      delete root.dataset.themeTransition;
    }
    applyTheme(nextTheme);
    return;
  }

  activeTransition = transition;

  transition.ready
    .then(() => {
      if (currentToken !== transitionToken) return;
      if (typeof root.animate !== 'function') return;

      const clipPath =
        direction === 'to-dark'
          ? [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ]
          : [
              `circle(${endRadius}px at ${x}px ${y}px)`,
              `circle(0px at ${x}px ${y}px)`,
            ];

      root.animate(
        { clipPath },
        {
          duration: direction === 'to-dark' ? 500 : 480,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
          pseudoElement:
            direction === 'to-dark'
              ? '::view-transition-new(root)'
              : '::view-transition-old(root)',
        },
      );
    })
    .catch(() => {
      // Ignore interrupted/skipped transition ready errors
    });

  transition.finished
    .catch(() => {
      // Ignore interrupted/skipped transition finished errors
    })
    .finally(() => {
      if (currentToken === transitionToken) {
        if (activeTransition === transition) {
          activeTransition = null;
        }
        delete root.dataset.themeTransition;
      }
    });
}
