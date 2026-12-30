import {
  validatePassword,
  type PasswordValidationResult,
} from '@/application/security/password-policy';
import { tr } from '@/presentation/i18n/translations';
import { el } from '@/presentation/ui/dom';

type RuleKey = 'minLength' | 'hasUpper' | 'hasLower' | 'hasDigit' | 'hasSpecial';

interface RuleEntry {
  readonly key: RuleKey;
  readonly card: HTMLElement;
  readonly badge: HTMLElement;
  readonly label: HTMLElement;
  readonly getText: () => string;
}

export interface PasswordChecklistController {
  readonly element: HTMLElement;
  update(password: string): PasswordValidationResult;
}

function replayAnimation(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

function getStrengthMeta(score: number): {
  width: string;
  barClass: string;
  badgeClass: string;
  label: string;
} {
  if (score <= 0) {
    return {
      width: '0%',
      barClass: 'bg-slate-600',
      badgeClass: 'text-slate-400',
      label: '0/5',
    };
  }
  if (score === 1) {
    return {
      width: '20%',
      barClass: 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.55)]',
      badgeClass: 'text-rose-300',
      label: `1/5 • ${tr('Fraca', 'Weak')}`,
    };
  }
  if (score === 2) {
    return {
      width: '40%',
      barClass: 'bg-orange-400 shadow-[0_0_10px_rgba(251,146,60,0.55)]',
      badgeClass: 'text-orange-300',
      label: `2/5 • ${tr('Razoável', 'Fair')}`,
    };
  }
  if (score === 3) {
    return {
      width: '60%',
      barClass: 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.55)]',
      badgeClass: 'text-amber-300',
      label: `3/5 • ${tr('Média', 'Medium')}`,
    };
  }
  if (score === 4) {
    return {
      width: '80%',
      barClass: 'bg-lime-400 shadow-[0_0_10px_rgba(163,230,53,0.55)]',
      badgeClass: 'text-lime-300',
      label: `4/5 • ${tr('Quase lá', 'Almost')}`,
    };
  }
  return {
    width: '100%',
    barClass: 'bg-gradient-to-r from-emerald-400 to-teal-300 shadow-[0_0_12px_rgba(52,211,153,0.7)]',
    badgeClass: 'text-emerald-300',
    label: `5/5 • ${tr('Forte ✓', 'Strong ✓')}`,
  };
}

// Reusable animated password policy checklist & strength meter (XSS-safe via el()/textContent).
export function createPasswordChecklist(): PasswordChecklistController {
  const titleEl = el('span', {
    className: 'text-[10px] font-bold uppercase tracking-wider text-slate-300',
    text: tr('Segurança da senha', 'Password strength'),
  });
  const strengthBadgeEl = el('span', {
    className: 'text-[10px] font-black transition-colors duration-200 text-slate-400',
    text: '0/5',
  });
  const headerEl = el(
    'div',
    { className: 'flex items-center justify-between gap-2' },
    titleEl,
    strengthBadgeEl
  );

  const barFillEl = el('div', {
    className: 'h-full rounded-full transition-all duration-300 ease-out bg-slate-600',
    style: { width: '0%' },
  });
  const barTrackEl = el(
    'div',
    { className: 'h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden' },
    barFillEl
  );

  const defs: ReadonlyArray<{ key: RuleKey; getText: () => string; spanTwo?: boolean }> = [
    { key: 'minLength', getText: () => tr('8+ caracteres', '8+ chars') },
    { key: 'hasUpper', getText: () => tr('Maiúscula (A-Z)', 'Uppercase (A-Z)') },
    { key: 'hasLower', getText: () => tr('Minúscula (a-z)', 'Lowercase (a-z)') },
    { key: 'hasDigit', getText: () => tr('Número (0-9)', 'Digit (0-9)') },
    {
      key: 'hasSpecial',
      getText: () => tr('Símbolo (!@#$%&*...)', 'Symbol (!@#$%&*...)'),
      spanTwo: true,
    },
  ];

  const entries: RuleEntry[] = defs.map((def) => {
    const badge = el('span', {
      className:
        'w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black shrink-0 border border-slate-600/80 bg-slate-800/80 text-slate-400 transition-colors duration-200',
      text: '○',
    });
    const label = el('span', {
      className: 'truncate transition-colors duration-200 text-slate-400',
      text: def.getText(),
    });
    const card = el(
      'div',
      {
        className: `flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-700/70 bg-[#07111d]/80 text-[10px] font-bold transition-all duration-300${def.spanTwo ? ' col-span-2' : ''}`,
      },
      badge,
      label
    );
    return { key: def.key, card, badge, label, getText: def.getText };
  });

  const gridEl = el(
    'div',
    { className: 'grid grid-cols-2 gap-1.5' },
    ...entries.map((entry) => entry.card)
  );

  const element = el(
    'div',
    {
      className:
        'rounded-xl border border-slate-700/75 bg-[#050d17]/75 p-2.5 space-y-2 transition-all duration-300',
    },
    headerEl,
    barTrackEl,
    gridEl
  );

  const previous: Record<RuleKey, boolean> = {
    minLength: false,
    hasUpper: false,
    hasLower: false,
    hasDigit: false,
    hasSpecial: false,
  };

  const update = (password: string): PasswordValidationResult => {
    const res = validatePassword(password);
    let score = 0;

    titleEl.textContent = tr('Segurança da senha', 'Password strength');

    for (const entry of entries) {
      const ok = res[entry.key];
      const justPassed = ok && !previous[entry.key];
      previous[entry.key] = ok;
      if (ok) score += 1;

      entry.label.textContent = entry.getText();
      entry.badge.textContent = ok ? '✓' : '○';

      if (ok) {
        entry.card.classList.remove('border-slate-700/70', 'bg-[#07111d]/80');
        entry.card.classList.add('border-emerald-400/50', 'bg-emerald-950/35');
        entry.badge.classList.remove(
          'border-slate-600/80',
          'bg-slate-800/80',
          'text-slate-400'
        );
        entry.badge.classList.add(
          'border-emerald-300/80',
          'bg-emerald-500/25',
          'text-emerald-200'
        );
        entry.label.classList.remove('text-slate-400');
        entry.label.classList.add('text-emerald-200');
        if (justPassed) {
          replayAnimation(entry.badge, 'pwd-rule-pop');
          replayAnimation(entry.card, 'pwd-card-flash');
        }
      } else {
        entry.card.classList.remove('border-emerald-400/50', 'bg-emerald-950/35', 'pwd-card-flash');
        entry.card.classList.add('border-slate-700/70', 'bg-[#07111d]/80');
        entry.badge.classList.remove(
          'border-emerald-300/80',
          'bg-emerald-500/25',
          'text-emerald-200',
          'pwd-rule-pop'
        );
        entry.badge.classList.add('border-slate-600/80', 'bg-slate-800/80', 'text-slate-400');
        entry.label.classList.remove('text-emerald-200');
        entry.label.classList.add('text-slate-400');
      }
    }

    const meta = getStrengthMeta(score);
    barFillEl.style.width = meta.width;
    barFillEl.className = `h-full rounded-full transition-all duration-300 ease-out ${meta.barClass}`;
    strengthBadgeEl.textContent = meta.label;
    strengthBadgeEl.className = `text-[10px] font-black transition-colors duration-200 ${meta.badgeClass}`;

    element.className = res.valid
      ? 'rounded-xl border border-emerald-400/60 bg-emerald-950/20 shadow-[0_0_16px_rgba(16,185,129,0.16)] p-2.5 space-y-2 transition-all duration-300'
      : 'rounded-xl border border-slate-700/75 bg-[#050d17]/75 p-2.5 space-y-2 transition-all duration-300';

    return res;
  };

  update('');
  return { element, update };
}

