import type { AccountPort } from '@/application/ports/account-port';
import type { PlayerView } from '@/application/protocol/messages';
import { CLASSIC_BOARD, CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { TerritoryId } from '@/domain/board/types';
import {
  MAX_OPERATOR_ADD_ARMIES,
  type OperatorCommand,
} from '@/domain/commands/operator-actions';
import { PHASE_LABELS } from '@/presentation/i18n/pt-BR';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { clearChildren, el } from '@/presentation/ui/dom';
import { parseOperatorConsoleInput } from './operator-console-parser';

export interface OpsConsoleActions {
  executeCommand(command: OperatorCommand): { readonly ok: boolean; readonly message?: string };
  onToast(message: string, kind?: 'info' | 'success' | 'warn' | 'error'): void;
}

interface TerminalEntry {
  readonly kind: 'cmd' | 'ok' | 'err' | 'info';
  readonly text: string;
}

const HELP_LINES = [
  'Comandos disponíveis:',
  '  /add <territorio> <qtd>   Adiciona tropas (1–500). Ex.: /add brasil 10',
  '  /skip  (ou /pular)        Pula a vez do jogador atual',
  '  /territorios              Lista IDs e nomes dos 42 territórios',
  '  /clear                    Limpa o terminal',
  '  /help                     Exibe esta ajuda',
] as const;

// Owner-only in-game moderation console (gated by DB private.ops_operators allowlist).
export class OpsConsoleModal {
  private readonly account: AccountPort;
  private readonly actions: OpsConsoleActions;

  private readonly backdrop: HTMLElement;
  private readonly turnBadgeEl: HTMLElement;
  private readonly hostWarningEl: HTMLElement;
  private readonly skipSummaryEl: HTMLElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly territorySelect: HTMLSelectElement;
  private readonly amountInput: HTMLInputElement;
  private readonly presetBtns: HTMLButtonElement[] = [];
  private readonly addBtn: HTMLButtonElement;
  private readonly terminalLogEl: HTMLElement;
  private readonly commandInput: HTMLInputElement;
  private readonly runBtn: HTMLButtonElement;

  private opened = false;
  private canExecute = false;
  private lastView: PlayerView | null = null;
  private readonly logEntries: TerminalEntry[] = [];
  private readonly cmdHistory: string[] = [];
  private historyCursor = -1;

  constructor(root: HTMLElement, account: AccountPort, actions: OpsConsoleActions) {
    this.account = account;
    this.actions = actions;

    this.turnBadgeEl = el('div', {
      className: 'text-[11px] font-mono text-emerald-200/90',
      text: 'Rodada 1',
    });

    this.hostWarningEl = el('div', {
      className:
        'hidden rounded-xl border border-amber-500/60 bg-amber-950/60 px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed',
      text: '⚠️ Você está conectado como convidado/espectador. Comandos de moderação só podem ser executados quando você for o anfitrião da sala (ou em partida local).',
    });

    this.skipSummaryEl = el('div', {
      className: 'text-xs text-slate-300',
      text: 'Jogador atual: —',
    });

    this.skipBtn = el('button', {
      type: 'button',
      className:
        'px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold cursor-pointer transition shrink-0',
      text: '⏭️ Pular Vez Atual',
      on: { click: () => this.runCommand({ type: 'SkipTurn' }, 'Pular vez do jogador atual') },
    });

    this.territorySelect = el('select', {
      className:
        'flex-1 min-w-[180px] px-2.5 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-400',
      attrs: { 'aria-label': 'Território alvo' },
    });

    this.amountInput = el('input', {
      type: 'number',
      min: '1',
      max: String(MAX_OPERATOR_ADD_ARMIES),
      step: '1',
      value: '5',
      className:
        'w-20 px-2.5 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-xs font-mono text-white text-center focus:outline-none focus:border-emerald-400',
      attrs: { 'aria-label': 'Quantidade de tropas' },
    });

    for (const preset of [1, 5, 10, 25]) {
      const btn = el('button', {
        type: 'button',
        className:
          'px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-[11px] font-mono font-bold text-emerald-200 cursor-pointer transition',
        text: `+${preset}`,
        on: {
          click: () => {
            this.amountInput.value = String(preset);
          },
        },
      });
      this.presetBtns.push(btn);
    }

    this.addBtn = el('button', {
      type: 'button',
      className:
        'px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-extrabold cursor-pointer transition shrink-0',
      text: '⚔️ Adicionar Tropas',
      on: {
        click: () => {
          const terrId = this.territorySelect.value as TerritoryId;
          const amount = Math.floor(Number(this.amountInput.value));
          if (!terrId || !CLASSIC_BOARD_INDEX.territoriesById[terrId]) {
            this.appendLog('err', 'Selecione um território válido.');
            return;
          }
          if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_OPERATOR_ADD_ARMIES) {
            this.appendLog(
              'err',
              `Quantidade inválida (${this.amountInput.value}). Use 1 a ${MAX_OPERATOR_ADD_ARMIES}.`
            );
            return;
          }
          const tName = CLASSIC_BOARD_INDEX.territoriesById[terrId].name;
          this.runCommand(
            { type: 'AddArmies', territoryId: terrId, amount },
            `Adicionar +${amount} tropa(s) em ${tName}`
          );
        },
      },
    });

    this.terminalLogEl = el('div', {
      className:
        'h-40 overflow-y-auto rounded-lg bg-[#050b12] border border-slate-800 p-2.5 font-mono text-[11px] space-y-1',
    });

    this.commandInput = el('input', {
      type: 'text',
      placeholder: '/add brasil 10  |  /skip  |  /territorios  |  /help',
      className:
        'flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#050b12] border border-slate-700 text-xs font-mono text-emerald-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400',
      attrs: { autocomplete: 'off', spellcheck: 'false' },
      on: {
        keydown: (e) => {
          if (e.key === 'ArrowUp' && this.cmdHistory.length > 0) {
            e.preventDefault();
            const nextIdx =
              this.historyCursor < 0
                ? this.cmdHistory.length - 1
                : Math.max(0, this.historyCursor - 1);
            this.historyCursor = nextIdx;
            this.commandInput.value = this.cmdHistory[nextIdx] ?? '';
          } else if (e.key === 'ArrowDown' && this.cmdHistory.length > 0) {
            e.preventDefault();
            if (this.historyCursor < 0) return;
            const nextIdx = this.historyCursor + 1;
            if (nextIdx >= this.cmdHistory.length) {
              this.historyCursor = -1;
              this.commandInput.value = '';
            } else {
              this.historyCursor = nextIdx;
              this.commandInput.value = this.cmdHistory[nextIdx] ?? '';
            }
          }
        },
      },
    });

    this.runBtn = el('button', {
      type: 'submit',
      className:
        'px-4 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-40 text-slate-950 text-xs font-extrabold cursor-pointer transition shrink-0',
      text: 'Executar',
    });

    const terminalForm = el(
      'form',
      {
        className: 'flex gap-2',
        on: {
          submit: (e) => {
            e.preventDefault();
            this.handleTerminalSubmit();
          },
        },
      },
      this.commandInput,
      this.runBtn
    );

    const card = el(
      'div',
      {
        className:
          'tex-gunmetal w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-2xl border-2 border-emerald-500/60 overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.9)]',
      },
      el(
        'div',
        {
          className:
            'tex-wood-bar px-5 py-3.5 border-b border-emerald-500/45 flex items-center justify-between gap-3 shrink-0',
        },
        el(
          'div',
          { className: 'min-w-0' },
          el('h3', {
            className: 'text-sm sm:text-base font-black tracking-wider text-emerald-300',
            text: '🛡️ CONSOLE DE MODERAÇÃO (ADM)',
          }),
          this.turnBadgeEl
        ),
        el('button', {
          type: 'button',
          className: 'text-slate-300 hover:text-white text-xl leading-none px-1 cursor-pointer',
          text: '×',
          attrs: { 'aria-label': 'Fechar console' },
          on: { click: () => this.close() },
        })
      ),
      el(
        'div',
        { className: 'p-4 sm:p-5 space-y-4 overflow-y-auto' },
        this.hostWarningEl,
        el(
          'div',
          {
            className:
              'rounded-xl bg-[#0a1624]/90 border border-amber-500/40 p-3.5 flex flex-wrap items-center justify-between gap-3',
          },
          el(
            'div',
            { className: 'space-y-0.5 min-w-0' },
            el('div', {
              className: 'text-[10px] font-black uppercase tracking-wider text-amber-300',
              text: 'Controle de Turno',
            }),
            this.skipSummaryEl
          ),
          this.skipBtn
        ),
        el(
          'div',
          {
            className:
              'rounded-xl bg-[#0a1624]/90 border border-emerald-500/40 p-3.5 space-y-2.5',
          },
          el('div', {
            className: 'text-[10px] font-black uppercase tracking-wider text-emerald-300',
            text: 'Adicionar Tropas em Território',
          }),
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-2' },
            this.territorySelect,
            this.amountInput,
            this.addBtn
          ),
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-1.5' },
            el('span', { className: 'text-[10px] text-slate-400 mr-1', text: 'Atalhos:' }),
            ...this.presetBtns
          )
        ),
        el(
          'div',
          { className: 'space-y-2' },
          el('div', {
            className: 'text-[10px] font-black uppercase tracking-wider text-[#edd26f]',
            text: 'Terminal de Comandos',
          }),
          this.terminalLogEl,
          terminalForm
        )
      )
    );

    this.backdrop = el(
      'div',
      {
        className:
          'hidden fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4',
        on: {
          pointerdown: (e) => {
            if (e.target === this.backdrop) {
              this.close();
            }
          },
        },
      },
      card
    );

    root.appendChild(this.backdrop);
    this.appendLog('info', 'Console ADM pronto. Digite /help para ver os comandos.');
  }

  isOpen(): boolean {
    return this.opened;
  }

  open(view: PlayerView, selectedTerritoryId: TerritoryId | null, canExecute: boolean): void {
    if (!this.account.getState().isOperator) return;
    this.opened = true;
    this.syncView(view, selectedTerritoryId, canExecute);
    this.backdrop.classList.remove('hidden');
    window.setTimeout(() => this.commandInput.focus(), 20);
  }

  close(): void {
    this.opened = false;
    this.backdrop.classList.add('hidden');
  }

  syncView(view: PlayerView, selectedTerritoryId: TerritoryId | null, canExecute: boolean): void {
    this.lastView = view;
    this.canExecute = canExecute;

    const isGameOver = view.phase === 'gameOver' || view.winner !== null;
    const active = view.players[view.currentPlayerIndex];
    const activePal = active ? ARMY_PALETTE[active.color] : null;
    const phaseLabel = PHASE_LABELS[view.phase];

    this.turnBadgeEl.textContent = isGameOver
      ? `Partida encerrada • Rodada ${view.round}`
      : `Rodada ${view.round} • Vez de ${active?.name ?? '—'}${activePal ? ` (${activePal.empire})` : ''} • ${phaseLabel}`;

    this.skipSummaryEl.textContent = isGameOver
      ? 'A partida já foi encerrada.'
      : `Jogador atual: ${active?.name ?? '—'} — ${phaseLabel}${view.pendingOccupation ? ' (ocupação pendente)' : ''}`;

    this.hostWarningEl.classList.toggle('hidden', canExecute);

    const enabled = canExecute && !isGameOver;
    this.skipBtn.disabled = !enabled;
    this.addBtn.disabled = !enabled;
    this.territorySelect.disabled = !enabled;
    this.amountInput.disabled = !enabled;
    for (const btn of this.presetBtns) btn.disabled = !enabled;
    this.runBtn.disabled = false;

    const prevValue = selectedTerritoryId ?? (this.territorySelect.value as TerritoryId);
    const sorted = [...CLASSIC_BOARD.territories].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    clearChildren(this.territorySelect);
    for (const t of sorted) {
      const state = view.territories[t.id];
      const owner = view.players.find((p) => p.id === state.ownerId);
      const opt = el('option', {
        value: t.id,
        text: `${t.name} — ${owner?.name ?? '—'} (${state.armies})`,
      });
      this.territorySelect.append(opt);
    }
    if (prevValue && CLASSIC_BOARD_INDEX.territoriesById[prevValue]) {
      this.territorySelect.value = prevValue;
    }
  }

  private handleTerminalSubmit(): void {
    const raw = this.commandInput.value.trim();
    if (!raw) return;
    this.commandInput.value = '';
    this.cmdHistory.push(raw);
    this.historyCursor = -1;
    this.appendLog('cmd', `> ${raw}`);

    const parsed = parseOperatorConsoleInput(raw);
    if (parsed.kind === 'error') {
      this.appendLog('err', parsed.message);
      return;
    }
    if (parsed.kind === 'builtin') {
      if (parsed.action === 'clear') {
        this.logEntries.length = 0;
        clearChildren(this.terminalLogEl);
        this.appendLog('info', 'Terminal limpo.');
      } else if (parsed.action === 'help') {
        for (const line of HELP_LINES) this.appendLog('info', line);
      } else if (parsed.action === 'list') {
        const list = [...CLASSIC_BOARD.territories]
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
          .map((t) => `${t.id} (${t.name})`)
          .join(', ');
        this.appendLog('info', list);
      }
      return;
    }

    this.runCommand(parsed.command, parsed.summary);
  }

  private runCommand(command: OperatorCommand, summary: string): void {
    if (!this.account.getState().isOperator) {
      this.appendLog('err', 'Acesso negado.');
      return;
    }
    if (!this.canExecute) {
      this.appendLog(
        'err',
        'Apenas o anfitrião da sala (ou partida local) pode aplicar comandos de moderação.'
      );
      return;
    }
    if (!this.lastView || this.lastView.phase === 'gameOver') {
      this.appendLog('err', 'A partida já foi encerrada.');
      return;
    }

    const res = this.actions.executeCommand(command);
    if (!res.ok) {
      const msg = res.message ?? 'Não foi possível executar o comando.';
      this.appendLog('err', msg);
      this.actions.onToast(msg, 'error');
      return;
    }
    this.appendLog('ok', `✓ ${summary}`);
    this.actions.onToast(`🛡️ ${summary}`, 'success');
  }

  private appendLog(kind: TerminalEntry['kind'], text: string): void {
    this.logEntries.push({ kind, text });
    if (this.logEntries.length > 80) {
      this.logEntries.shift();
    }
    const colorMap: Readonly<Record<TerminalEntry['kind'], string>> = {
      cmd: 'text-amber-300 font-bold',
      ok: 'text-emerald-300',
      err: 'text-red-300',
      info: 'text-slate-300 whitespace-pre-wrap',
    };
    this.terminalLogEl.append(
      el('div', {
        className: `leading-snug break-words ${colorMap[kind]}`,
        text,
      })
    );
    while (this.terminalLogEl.childNodes.length > 80) {
      this.terminalLogEl.firstChild?.remove();
    }
    this.terminalLogEl.scrollTop = this.terminalLogEl.scrollHeight;
  }
}

