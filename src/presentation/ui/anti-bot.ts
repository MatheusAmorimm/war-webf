import { el } from './dom';

export interface HoneypotField {
  readonly element: HTMLInputElement;
  isTripped(): boolean;
}

// Visually hidden trap field that real users never fill; automated bots often populate it.
export function createHoneypotField(): HoneypotField {
  const input = el('input', {
    type: 'text',
    className:
      'pointer-events-none fixed -left-[9999px] top-0 w-px h-px opacity-0 overflow-hidden',
    attrs: {
      name: 'company_website',
      tabindex: '-1',
      'aria-hidden': 'true',
      autocomplete: 'off',
    },
  });
  return {
    element: input,
    isTripped: () => input.value.trim().length > 0,
  };
}

export interface SubmitGuard {
  canSubmit(): boolean;
  markSubmitted(): void;
}

// Blocks instant automated form submissions (< minElapsedMs after render) and rapid spam clicks.
export function createSubmitGuard(minElapsedMs = 800, cooldownMs = 1500): SubmitGuard {
  const mountedAt = Date.now();
  let lastSubmittedAt = 0;
  return {
    canSubmit(): boolean {
      const now = Date.now();
      if (now - mountedAt < minElapsedMs) return false;
      if (lastSubmittedAt > 0 && now - lastSubmittedAt < cooldownMs) return false;
      return true;
    },
    markSubmitted(): void {
      lastSubmittedAt = Date.now();
    },
  };
}

