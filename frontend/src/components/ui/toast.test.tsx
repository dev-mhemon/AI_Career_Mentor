import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toast } from './toast';

describe('Toast (#11) with countdown progress bar', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders a tone-matched countdown bar synced to autoDismissMs and auto-dismisses on timeout', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    render(
      <Toast variant="success" autoDismissMs={4000} onDismiss={onDismiss}>
        Profile updated successfully.
      </Toast>,
    );

    const container = screen.getByTestId('toast-container');
    expect(container).toHaveClass('w-max', 'max-w-[min(92vw,28rem)]');
    expect(container).not.toHaveClass('w-[calc(100%-2rem)]', 'w-full', 'w-fit');
    const bar = screen.getByTestId('toast-countdown-bar');
    expect(bar).toHaveClass('agy-toast-bar', 'origin-left', 'bg-emerald-500', 'motion-reduce:[animation:none]');
    expect(bar.style.getPropertyValue('--toast-duration')).toBe('4000ms');
    expect(bar.style.animationName).toBe('');
    expect(bar.style.animationDuration).toBe('');
    expect(bar).toHaveStyle({
      animationPlayState: 'running',
    });

    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('pauses both countdown bar animation and auto-dismiss timer on hover, resuming for remaining time on leave', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    render(
      <Toast variant="warning" autoDismissMs={4000} onDismiss={onDismiss}>
        Check your input.
      </Toast>,
    );

    const container = screen.getByTestId('toast-container');
    expect(container).toHaveClass('w-max', 'max-w-[min(92vw,28rem)]');
    expect(container).not.toHaveClass('w-[calc(100%-2rem)]', 'w-full', 'w-fit');
    const bar = screen.getByTestId('toast-countdown-bar');
    expect(bar).toHaveClass('bg-amber-500');

    // Run 1500ms -> 2500ms remaining
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Hover pauses timer and CSS animation
    fireEvent.mouseEnter(container);
    expect(bar).toHaveStyle({ animationPlayState: 'paused' });

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Mouse leave resumes with remaining 2500ms
    fireEvent.mouseLeave(container);
    expect(bar).toHaveStyle({ animationPlayState: 'running' });

    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps error_retryable toasts sticky without auto-dismiss or countdown bar', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    render(
      <Toast variant="error_retryable" autoDismissMs={4000} onDismiss={onDismiss}>
        Save failed.
      </Toast>,
    );

    expect(screen.queryByTestId('toast-countdown-bar')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('restarts countdown bar animation and timer cleanly when autoDismissMs changes while preserving hover pause/resume', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <Toast variant="success" autoDismissMs={4000} onDismiss={onDismiss}>
        Saved.
      </Toast>,
    );

    const firstBar = screen.getByTestId('toast-countdown-bar');
    expect(firstBar.style.getPropertyValue('--toast-duration')).toBe('4000ms');

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    rerender(
      <Toast variant="success" autoDismissMs={6000} onDismiss={onDismiss}>
        Saved.
      </Toast>,
    );

    const restartedBar = screen.getByTestId('toast-countdown-bar');
    expect(restartedBar).not.toBe(firstBar);
    expect(restartedBar.style.getPropertyValue('--toast-duration')).toBe('6000ms');
    expect(restartedBar).toHaveStyle({ animationPlayState: 'running' });

    // Hover pause & leave still work after duration change
    const container = screen.getByTestId('toast-container');
    fireEvent.mouseEnter(container);
    expect(restartedBar).toHaveStyle({ animationPlayState: 'paused' });
    fireEvent.mouseLeave(container);
    expect(restartedBar).toHaveStyle({ animationPlayState: 'running' });

    act(() => {
      vi.advanceTimersByTime(5999);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('clears isPaused on mouseLeave even while switched to sticky error_retryable so returning to timed resumes countdown', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <Toast variant="success" autoDismissMs={4000} onDismiss={onDismiss}>
        Saved.
      </Toast>,
    );

    const container = screen.getByTestId('toast-container');
    // Hover pauses timed toast
    fireEvent.mouseEnter(container);
    expect(screen.getByTestId('toast-countdown-bar')).toHaveStyle({
      animationPlayState: 'paused',
    });

    // Switch to sticky error_retryable while pointer is still over toast
    rerender(
      <Toast variant="error_retryable" autoDismissMs={4000} onDismiss={onDismiss}>
        Retryable error.
      </Toast>,
    );
    expect(screen.queryByTestId('toast-countdown-bar')).not.toBeInTheDocument();

    // Pointer leaves while sticky -> MUST clear isPaused
    fireEvent.mouseLeave(container);

    // Switch back to timed toast -> countdown MUST run with full reset autoDismissMs (4000ms)
    rerender(
      <Toast variant="success" autoDismissMs={4000} onDismiss={onDismiss}>
        Saved again.
      </Toast>,
    );
    expect(screen.getByTestId('toast-countdown-bar')).toHaveStyle({
      animationPlayState: 'running',
    });

    act(() => {
      vi.advanceTimersByTime(3999);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('positions close button at top-right with aligned icon/title row and tight title-to-subtitle spacing', () => {
    const onDismiss = vi.fn();

    render(
      <Toast
        variant="success"
        title="Rating saved"
        autoDismissMs={5000}
        onDismiss={onDismiss}
      >
        Your rating (5/5) has been recorded.
      </Toast>,
    );

    const dismissBtn = screen.getByRole('button', {
      name: 'Dismiss notification',
    });
    expect(dismissBtn).toHaveClass(
      'absolute',
      'top-2',
      'right-2',
      'h-8',
      'w-8',
      'min-h-8',
      'min-w-8',
    );
    expect(dismissBtn).not.toHaveClass('h-11');
    expect(dismissBtn).not.toHaveClass('w-11');
    expect(dismissBtn).not.toHaveClass('min-h-11');
    expect(dismissBtn).not.toHaveClass('min-w-11');
    expect(dismissBtn).not.toHaveClass('top-1/2');
    expect(dismissBtn).not.toHaveClass('-translate-y-1/2');

    const titleEl = screen.getByText('Rating saved');
    expect(titleEl).toHaveClass('leading-5');
    expect(titleEl.parentElement).toHaveClass('gap-0.5');

    const alertBox = titleEl.closest('.rounded-lg.border') as HTMLElement;
    expect(alertBox).toHaveClass('items-start', 'pr-10');
    const iconWrapper = alertBox.firstElementChild as HTMLElement;
    expect(iconWrapper).toHaveClass('h-5', 'items-center', 'justify-center');
  });

  it('enforces global top-center responsive positioning even when legacy position props are passed', () => {
    const { rerender } = render(
      <Toast variant="info" position="top-right" onDismiss={vi.fn()}>
        Legacy top-right toast
      </Toast>,
    );

    const viewport = screen.getByTestId('toast-viewport');
    expect(viewport).toHaveAttribute('data-toast-position', 'top-center');
    expect(viewport).toHaveClass(
      'fixed',
      'top-4',
      'left-1/2',
      '-translate-x-1/2',
      'z-(--z-toast)',
      'max-w-[min(92vw,28rem)]',
      'flex-col',
      'items-center',
      'gap-2',
    );
    expect(viewport).not.toHaveClass('right-4', 'bottom-4');

    const container = screen.getByTestId('toast-container');
    expect(container).toHaveAttribute('data-toast-position', 'top-center');
    expect(container.parentElement).toBe(viewport);

    rerender(
      <Toast variant="info" position="bottom-right" onDismiss={vi.fn()}>
        Legacy bottom-right toast
      </Toast>,
    );

    expect(screen.getAllByTestId('toast-viewport')).toHaveLength(1);
    expect(screen.getByTestId('toast-viewport')).toHaveAttribute(
      'data-toast-position',
      'top-center',
    );
    expect(screen.getByTestId('toast-viewport')).not.toHaveClass(
      'right-4',
      'bottom-4',
    );
  });

  it('stacks multiple toasts inside a single shared top-center viewport without duplicate containers and cleans up on unmount', () => {
    const dismissFirst = vi.fn();
    const dismissSecond = vi.fn();

    const { unmount } = render(
      <>
        <Toast variant="success" role="status" onDismiss={dismissFirst}>
          First notification
        </Toast>
        <Toast variant="error_retryable" role="alert" onDismiss={dismissSecond}>
          Second notification
        </Toast>
      </>,
    );

    const viewports = screen.getAllByTestId('toast-viewport');
    expect(viewports).toHaveLength(1);
    const viewport = viewports[0];
    expect(viewport).toHaveClass('flex', 'flex-col', 'items-center', 'gap-2');

    const items = screen.getAllByTestId('toast-container');
    expect(items).toHaveLength(2);
    expect(items[0].parentElement).toBe(viewport);
    expect(items[1].parentElement).toBe(viewport);

    // Accessibility attributes preserved for both stacked toasts
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');

    // Individual dismiss controls remain functional
    const dismissButtons = screen.getAllByRole('button', {
      name: 'Dismiss notification',
    });
    expect(dismissButtons).toHaveLength(2);
    fireEvent.click(dismissButtons[0]);
    expect(dismissFirst).toHaveBeenCalledTimes(1);
    expect(dismissSecond).not.toHaveBeenCalled();

    unmount();
    expect(screen.queryByTestId('toast-viewport')).not.toBeInTheDocument();
  });

  it('handles React StrictMode double-effects and unmount/remount cleanly without leaking empty viewports', () => {
    const firstRender = render(
      <StrictMode>
        <Toast variant="success" onDismiss={vi.fn()}>
          Strict toast 1
        </Toast>
        <Toast variant="info" onDismiss={vi.fn()}>
          Strict toast 2
        </Toast>
      </StrictMode>,
    );

    expect(screen.getAllByTestId('toast-viewport')).toHaveLength(1);
    expect(screen.getAllByTestId('toast-container')).toHaveLength(2);
    expect(screen.getByTestId('toast-viewport')).toHaveAttribute(
      'data-toast-position',
      'top-center',
    );

    firstRender.unmount();
    expect(document.getElementById('agy-toast-viewport')).toBeNull();

    // Remounting recreates a single shared viewport cleanly
    const secondRender = render(
      <StrictMode>
        <Toast variant="warning" onDismiss={vi.fn()}>
          Remounted toast
        </Toast>
      </StrictMode>,
    );

    expect(screen.getAllByTestId('toast-viewport')).toHaveLength(1);
    expect(screen.getByText('Remounted toast')).toBeInTheDocument();

    secondRender.unmount();
    expect(document.getElementById('agy-toast-viewport')).toBeNull();
  });
});
