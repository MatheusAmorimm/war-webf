import type { ClientCommandIntent, PlayerPublicView, PlayerView, VisibleEvent } from '@/application/protocol/messages';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { TerritoryId } from '@/domain/board/types';
import type { CardId, PlayerId } from '@/domain/model/ids';
import { getNextTradeBonus, getUpcomingTradeBonuses, isValidCardSet } from '@/domain/rules/cards';
import { getMovableArmies } from '@/domain/rules/fortify';
import {
  CARD_SHAPE_ICONS,
  FORTIFY_MODE_LABELS,
  OCCUPATION_MAX_LABELS,
  VICTORY_MODE_LABELS,
  describeObjective,
} from '@/presentation/i18n/pt-BR';
import { getBrandMonogram, getBrandName, tr } from '@/presentation/i18n/translations';
import { ARMY_PALETTE, CONTINENT_BORDER_COLORS } from '@/presentation/map/palette';
import { getCachedBoardGeo } from '@/presentation/map/geo-loader';
import type { MatchStatsMap } from '@/presentation/store/match-stats';
import { clearChildren, el } from '@/presentation/ui/dom';
import { createTerritorySilhouetteSvg, createWildcardCrestSvg } from '@/presentation/ui/tactical-icons';
import { createDie3D } from './dice-3d';

export interface CombatContext {
  readonly from: TerritoryId;
  readonly to: TerritoryId;
}

type AttackResolvedEvent = Extract<VisibleEvent, { readonly type: 'AttackResolved' }>;

export interface ModalActions {
  sendCommand(command: ClientCommandIntent): boolean;
  onCloseCombat(): void;
  onExitToLobby(): void;
  onCloseInitialObjective?(): void;
  onOpenAllObjectives?(): void;
  onFortifySubmitted?(): void;
}

const AWAITING_COMMAND_TIMEOUT_MS = 4_500;

export function isCombatCloseBlocked(params: {
  readonly activeModal: string;
  readonly isMyTurn: boolean;
  readonly isConnected: boolean;
  readonly view: PlayerView | null;
}): boolean {
  return (
    params.activeModal === 'combat' &&
    params.isMyTurn &&
    params.isConnected &&
    params.view?.phase === 'attack' &&
    Boolean(params.view.pendingOccupation)
  );
}

export function shouldAutoCloseCombat(params: {
  readonly ctx: CombatContext | null;
  readonly view: PlayerView;
  readonly viewerId: PlayerId | null;
  readonly isMyTurn: boolean;
  readonly isRollingDice: boolean;
}): boolean {
  const { ctx, view, viewerId, isMyTurn, isRollingDice } = params;
  if (!ctx || isRollingDice) return false;
  if (!isMyTurn || view.phase !== 'attack') return true;
  if (!view.pendingOccupation) {
    if (view.territories[ctx.from].ownerId !== viewerId) return true;
    if (view.territories[ctx.to].ownerId === viewerId) return true;
  }
  return false;
}

export class ModalManager {
  private readonly root: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly modalOverlay: HTMLElement;
  private readonly actions: ModalActions;

  private toastTimer: number | null = null;
  private activeModal: 'none' | 'combat' | 'fortify' | 'cards' | 'objective' | 'rules' | 'confirm' | 'victory' | 'pwa-guide' = 'none';
  private combatCtx: CombatContext | null = null;
  private combatHistory: AttackResolvedEvent[] = [];
  private fortifyCtx: CombatContext | null = null;
  private selectedCardIds = new Set<CardId>();
  private objectiveRevealed = false;
  private objectiveIsGameStart = false;
  private modalNeedsEntrance = false;
  private combatRevealTimer: number | null = null;
  private isRollingDice = false;
  private justRevealedRoll = false;
  private preRollArmies: { atk: number; def: number } | null = null;
  private lastCombatRollCount = 0;
  private lastView: PlayerView | null = null;
  private lastViewer: PlayerPublicView | null = null;
  private lastIsMyTurn = false;
  private lastConnected = true;
  private awaitingCommand: 'attack' | 'occupy' | null = null;
  private awaitingCommandTimer: number | null = null;
  private lastCombatVersion = -1;
  private lastStats: MatchStatsMap = new Map();
  private lastModalSyncKey = '';

  constructor(host: HTMLElement, actions: ModalActions) {
    this.actions = actions;
    this.root = el('div', { className: 'pointer-events-none fixed inset-0 z-50' });
    this.modalOverlay = el('div', {
      className: 'hidden pointer-events-auto fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4',
    });
    this.toastEl = el('div', {
      className:
        'war-toast hidden pointer-events-auto fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-2xl',
    });
    this.root.append(this.modalOverlay, this.toastEl);
    host.appendChild(this.root);
  }

  showToast(message: string, kind: 'info' | 'success' | 'warn' | 'error' = 'info'): void {
    const styles: Record<typeof kind, string> = {
      info: 'bg-[#101c2a] border-[#c4a259]/50 text-slate-100',
      success: 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100',
      warn: 'bg-amber-950/95 border-amber-500/60 text-amber-100',
      error: 'bg-red-950/95 border-red-500/60 text-red-100',
    };
    this.toastEl.className = `war-toast pointer-events-auto fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-2xl war-toast-motion-in ${styles[kind]}`;
    this.toastEl.textContent = message;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 3400);
  }

  close(force = false): void {
    if (!force && this.activeModal === 'victory') return;
    if (
      !force &&
      isCombatCloseBlocked({
        activeModal: this.activeModal,
        isMyTurn: this.lastIsMyTurn,
        isConnected: this.lastConnected,
        view: this.lastView,
      })
    ) {
      this.showToast('Confirme quantas tropas mover para o território conquistado!', 'warn');
      return;
    }
    const wasCombat = this.activeModal === 'combat';
    const wasGameStartObjective = this.activeModal === 'objective' && this.objectiveIsGameStart;
    if (wasCombat) {
      this.clearCombatReveal();
      this.clearAwaitingCommand();
      this.combatCtx = null;
      this.combatHistory = [];
      this.lastCombatVersion = -1;
    }
    if (wasGameStartObjective) {
      this.objectiveIsGameStart = false;
    }
    // Reset modal state & clear overlay BEFORE firing callbacks so callbacks that open
    // another modal (e.g. openVictory() on gameOver) are never wiped out right afterward.
    this.activeModal = 'none';
    this.lastModalSyncKey = '';
    this.modalOverlay.classList.add('hidden');
    clearChildren(this.modalOverlay);
    if (wasCombat) {
      this.actions.onCloseCombat();
    }
    if (wasGameStartObjective) {
      this.actions.onCloseInitialObjective?.();
    }
  }

  isCombatOpen(): boolean {
    return this.activeModal === 'combat';
  }

  isBlockingModalOpen(): boolean {
    return this.activeModal !== 'none';
  }

  openConfirm(message: string, confirmLabel: string, onConfirm: () => void): void {
    this.activeModal = 'confirm';
    this.modalNeedsEntrance = true;
    const card = el(
      'div',
      {
        className: 'tex-gunmetal w-full max-w-sm rounded-2xl border border-[#c4a259]/50 p-6 space-y-5 text-center shadow-2xl',
      },
      el('p', { className: 'text-sm text-slate-200 leading-relaxed', text: message }),
      el(
        'div',
        { className: 'flex gap-2.5' },
        el('button', {
          type: 'button',
          className: 'flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold',
          text: 'Cancelar',
          on: { click: () => this.close() },
        }),
        el('button', {
          type: 'button',
          className: 'flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold',
          text: confirmLabel,
          on: {
            click: () => {
              this.activeModal = 'none';
              this.modalOverlay.classList.add('hidden');
              clearChildren(this.modalOverlay);
              onConfirm();
            },
          },
        })
      )
    );
    this.showCard(card);
  }

  private clearCombatReveal(): void {
    if (this.combatRevealTimer !== null) {
      window.clearTimeout(this.combatRevealTimer);
      this.combatRevealTimer = null;
    }
    this.isRollingDice = false;
    this.justRevealedRoll = false;
    this.preRollArmies = null;
  }

  private clearAwaitingCommand(): void {
    if (this.awaitingCommandTimer !== null) {
      window.clearTimeout(this.awaitingCommandTimer);
      this.awaitingCommandTimer = null;
    }
    this.awaitingCommand = null;
  }

  private startAwaitingCommand(kind: 'attack' | 'occupy'): void {
    this.clearAwaitingCommand();
    this.awaitingCommand = kind;
    this.awaitingCommandTimer = window.setTimeout(() => {
      this.awaitingCommandTimer = null;
      if (this.awaitingCommand === null) return;
      this.awaitingCommand = null;
      this.showToast('Sem resposta do anfitrião. Verifique sua conexão ou tente novamente.', 'warn');
      if (this.activeModal === 'combat') {
        this.renderCombat();
      }
    }, AWAITING_COMMAND_TIMEOUT_MS);
    if (this.activeModal === 'combat') {
      this.renderCombat();
    }
  }

  notifyCommandRejected(): void {
    if (this.awaitingCommand === null) return;
    this.clearAwaitingCommand();
    if (this.activeModal === 'combat') {
      this.renderCombat();
    }
  }

  openCombat(from: TerritoryId, to: TerritoryId, view: PlayerView, isMyTurn: boolean): void {
    this.clearCombatReveal();
    this.clearAwaitingCommand();
    this.lastView = view;
    this.lastIsMyTurn = isMyTurn;
    this.combatCtx = { from, to };
    this.combatHistory = [];
    this.lastCombatRollCount = 0;
    this.lastCombatVersion = view.version;
    this.lastModalSyncKey = '';
    this.activeModal = 'combat';
    this.modalNeedsEntrance = true;
    this.renderCombat();
  }

  appendCombatEvents(events: readonly VisibleEvent[]): void {
    const hasGameWon = events.some((e) => e.type === 'GameWon');
    let lastAdded: AttackResolvedEvent | null = null;
    for (const event of events) {
      if (
        event.type === 'AttackResolved' &&
        this.combatCtx &&
        event.from === this.combatCtx.from &&
        event.to === this.combatCtx.to
      ) {
        this.combatHistory.push(event);
        lastAdded = event;
      }
    }
    if (lastAdded && this.activeModal === 'combat') {
      this.clearAwaitingCommand();
      const ctx = this.combatCtx;
      if (ctx && this.lastView) {
        // Hold troop counters at pre-impact values during the 3D dice roll suspense
        // (lastView has not yet been overwritten by syncState for this tick).
        this.preRollArmies = {
          atk: this.lastView.territories[ctx.from].armies,
          def: this.lastView.territories[ctx.to].armies,
        };
      }
      this.isRollingDice = true;
      this.justRevealedRoll = false;
      this.renderCombat();

      if (this.combatRevealTimer !== null) window.clearTimeout(this.combatRevealTimer);
      const reducedMotion =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      const revealDelayMs = hasGameWon ? (reducedMotion ? 80 : 650) : reducedMotion ? 120 : 1020;
      this.combatRevealTimer = window.setTimeout(() => {
        try {
          this.combatRevealTimer = null;
          this.isRollingDice = false;
          this.preRollArmies = null;
          this.justRevealedRoll = true;
          if (this.lastView?.winner && this.activeModal !== 'victory') {
            this.openVictory(this.lastView, this.lastStats);
            return;
          }
          if (this.activeModal === 'combat') {
            this.renderCombat();
          }
        } catch {
          this.isRollingDice = false;
          this.preRollArmies = null;
        }
      }, revealDelayMs);
    }
  }

  openFortify(from: TerritoryId, to: TerritoryId, view: PlayerView): void {
    this.lastView = view;
    this.fortifyCtx = { from, to };
    this.activeModal = 'fortify';
    this.modalNeedsEntrance = true;
    this.renderFortify();
  }

  openCards(view: PlayerView, viewer: PlayerPublicView, isMyTurn: boolean): void {
    this.lastView = view;
    this.lastViewer = viewer;
    this.lastIsMyTurn = isMyTurn;
    this.selectedCardIds.clear();
    this.activeModal = 'cards';
    this.modalNeedsEntrance = true;
    this.renderCards();
  }

  openObjective(
    viewer: PlayerPublicView,
    options?: { readonly autoReveal?: boolean; readonly isGameStart?: boolean }
  ): void {
    this.lastViewer = viewer;
    this.objectiveRevealed = options?.autoReveal ?? false;
    this.objectiveIsGameStart = options?.isGameStart ?? false;
    this.activeModal = 'objective';
    this.modalNeedsEntrance = true;
    this.renderObjective();
  }

  openRules(view: PlayerView): void {
    this.lastView = view;
    this.activeModal = 'rules';
    this.modalNeedsEntrance = true;
    const r = view.rules;
    const card = el(
      'div',
      {
        className: 'tex-gunmetal w-full max-w-lg rounded-2xl border border-[#c4a259]/50 overflow-hidden shadow-2xl max-h-[85vh] flex flex-col',
      },
      this.buildHeader('REGRAS ATIVAS DA SALA'),
      el(
        'div',
        { className: 'p-5 space-y-3 overflow-y-auto text-xs sm:text-sm text-slate-300' },
        this.ruleRow('Vitória', VICTORY_MODE_LABELS[r.victoryMode]),
        this.ruleRow('Remanejamento', FORTIFY_MODE_LABELS[r.fortifyMode]),
        this.ruleRow('1ª rodada sem ataque', r.firstRoundNoAttack ? 'Sim (oficial)' : 'Não'),
        this.ruleRow('1ª rodada sem remanejar', r.firstRoundNoFortify ? 'Sim' : 'Não'),
        this.ruleRow('Ocupação máxima', OCCUPATION_MAX_LABELS[r.occupationMax]),
        this.ruleRow('Bônus de continente restrito', r.continentBonusRestricted ? 'Sim (oficial)' : 'Não (livre)'),
        this.ruleRow('Herda cartas do eliminado', r.conquerorTakesCards ? 'Sim (1 carta)' : 'Não (descarte)'),
        this.ruleRow('Tropas ocupadas remanejam', r.occupiedArmiesCanFortify ? 'Sim' : 'Não'),
        el(
          'div',
          { className: 'mt-3 rounded-xl bg-[#08121c] border border-slate-700/70 p-3 text-xs space-y-1' },
          el('p', { className: 'font-bold text-[#edd26f]', text: 'Resumo rápido:' }),
          el('p', { text: '• Reforços: bônus de continentes (obrigatório primeiro) + max(3, metade dos territórios).' }),
          el('p', { text: '• Cartas: troca válida = 3 iguais ou 3 diferentes (★ coringa). Obrigatória com 5+.' }),
          el('p', { text: '• Combate: defesa rola até a mesma qtd. de dados do ataque (1×1, 2×2, 3×3); empate favorece a defesa.' })
        ),
        el(
          'div',
          { className: 'mt-2 rounded-xl bg-[#08121c] border border-slate-700/70 p-3 text-xs space-y-2' },
          el('p', { className: 'font-bold text-[#edd26f]', text: '⌨️ Atalhos de Teclado:' }),
          el(
            'div',
            { className: 'grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]' },
            ...([
              ['Espaço / Enter', 'Avançar fase / encerrar'],
              ['1 / 2 / 3', 'Reforço: +1 / +5 / Tudo'],
              ['Z', 'Desfazer último reforço'],
              ['C', 'Abrir / fechar Cartas'],
              ['O', 'Abrir / fechar Objetivo'],
              ['M', 'Ligar / desligar som'],
              ['V', 'Alternar mapa 3D / 2D'],
              ['R', 'Resetar câmera'],
              ['T', 'Abrir e focar Chat'],
              ['H / ?', 'Regras e Atalhos'],
              ['Esc', 'Fechar modal / limpar seleção'],
            ] as const).map(([key, desc]) =>
              el(
                'div',
                { className: 'flex items-center justify-between gap-2 rounded bg-slate-900/80 px-2 py-1 border border-slate-800' },
                el('kbd', { className: 'font-mono font-bold text-amber-200 shrink-0', text: key }),
                el('span', { className: 'text-slate-300 truncate', text: desc })
              )
            )
          )
        )
      ),
      el(
        'div',
        { className: 'p-4 border-t border-slate-800 flex justify-end' },
        el('button', {
          type: 'button',
          className: 'px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white',
          text: 'Fechar',
          on: { click: () => this.close() },
        })
      )
    );
    this.showCard(card);
  }

  openVictory(view: PlayerView, stats: MatchStatsMap): void {
    this.clearCombatReveal();
    this.lastView = view;
    this.lastStats = stats;
    this.activeModal = 'victory';
    this.modalNeedsEntrance = true;
    this.renderVictory();
  }

  getActiveModalKind(): 'none' | 'combat' | 'fortify' | 'cards' | 'objective' | 'rules' | 'confirm' | 'victory' | 'pwa-guide' {
    return this.activeModal;
  }

  openPwaGuide(kind: 'ios-guide' | 'manual-guide'): void {
    this.activeModal = 'pwa-guide';
    this.modalNeedsEntrance = true;
    const isIos = kind === 'ios-guide';
    const steps = isIos
      ? [
          '1. Toque no botão Compartilhar (⬆️) na barra do Safari.',
          '2. Role a lista e toque em "Adicionar à Tela de Início" (➕).',
          '3. Toque em "Adicionar" no canto superior direito para instalar.',
        ]
      : [
          tr(
            '1. Abra o menu do navegador (⋮) no canto superior direito.',
            '1. Open your browser menu (⋮) in the top right corner.'
          ),
          tr(
            '2. Toque em "Instalar aplicativo" ou "Adicionar à tela inicial".',
            '2. Tap "Install app" or "Add to Home screen".'
          ),
          tr(
            `3. Confirme para abrir o ${getBrandName()} em tela cheia como app.`,
            `3. Confirm to launch ${getBrandName()} fullscreen as an app.`
          ),
        ];

    const card = el(
      'div',
      {
        className:
          'w-full max-w-md rounded-2xl border-2 border-[#edd26f]/65 bg-[#07131f]/95 overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.88)] backdrop-blur-md',
      },
      this.buildHeader(
        isIos
          ? tr('INSTALAR NO IPHONE / IPAD', 'INSTALL ON IPHONE / IPAD')
          : tr('INSTALAR APLICATIVO (PWA)', 'INSTALL APP (PWA)')
      ),
      el(
        'div',
        { className: 'p-5 space-y-4 text-xs sm:text-sm text-slate-200' },
        el('p', {
          className: 'text-slate-300 leading-relaxed',
          text: isIos
            ? tr(
                `No Safari, adicione o ${getBrandName()} à tela inicial para jogar em tela cheia e na horizontal:`,
                `In Safari, add ${getBrandName()} to your Home Screen to play fullscreen in landscape:`
              )
            : tr(
                `Instale o ${getBrandName()} no seu celular para abrir direto em tela cheia, com carregamento mais rápido:`,
                `Install ${getBrandName()} on your phone for fullscreen launch and faster loads:`
              ),
        }),
        el(
          'div',
          { className: 'space-y-2' },
          ...steps.map((step) =>
            el('div', {
              className:
                'rounded-xl bg-[#0a1b2d]/90 border border-[#c4a259]/35 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-white',
              text: step,
            })
          )
        ),
        el('button', {
          type: 'button',
          className:
            'w-full py-2.5 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm cursor-pointer transition',
          text: 'Entendi',
          on: { click: () => this.close() },
        })
      )
    );
    this.showCard(card);
  }

  closeIfOpen(force = false): boolean {
    if (this.activeModal === 'none') return false;
    this.close(force);
    return true;
  }

  syncState(
    view: PlayerView,
    viewer: PlayerPublicView | null,
    isMyTurn: boolean,
    stats: MatchStatsMap,
    isConnected = true
  ): void {
    this.lastView = view;
    this.lastViewer = viewer;
    this.lastIsMyTurn = isMyTurn;
    this.lastConnected = isConnected;
    this.lastStats = stats;

    if (this.activeModal === 'combat' && view.version !== this.lastCombatVersion) {
      this.lastCombatVersion = view.version;
      this.clearAwaitingCommand();
    }

    // Wait for dramatic 3D dice roll to finish before swapping to victory or occupation.
    if (this.activeModal === 'combat' && this.isRollingDice) {
      return;
    }

    if (view.winner && this.activeModal !== 'victory') {
      this.openVictory(view, stats);
      return;
    }

    if (
      this.activeModal === 'combat' &&
      shouldAutoCloseCombat({
        ctx: this.combatCtx,
        view,
        viewerId: viewer?.id ?? null,
        isMyTurn,
        isRollingDice: this.isRollingDice,
      })
    ) {
      this.close(true);
      return;
    }

    if (isMyTurn && view.phase === 'attack' && view.pendingOccupation && this.activeModal !== 'combat') {
      this.combatCtx = { from: view.pendingOccupation.from, to: view.pendingOccupation.to };
      this.activeModal = 'combat';
      this.lastCombatVersion = view.version;
      this.lastModalSyncKey = '';
    }

    const syncKey = `${view.version}|${isMyTurn}|${isConnected}|${view.tradeCount}|${viewer?.hand?.map((c) => c.id).join(',') ?? ''}|${view.pendingOccupation ? `${view.pendingOccupation.from}:${view.pendingOccupation.to}` : 'none'}`;
    if (syncKey === this.lastModalSyncKey) return;
    this.lastModalSyncKey = syncKey;

    if (this.activeModal === 'combat') this.renderCombat();
    else if (this.activeModal === 'cards') this.renderCards();
  }

  private showCard(card: HTMLElement, fullScreen = false): void {
    this.modalOverlay.className = fullScreen
      ? 'pointer-events-auto fixed inset-0 bg-black/85 flex items-center justify-center p-0 overflow-hidden'
      : 'pointer-events-auto fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4';
    if (this.modalNeedsEntrance) {
      card.classList.add('modal-motion-in');
      this.modalNeedsEntrance = false;
    }
    clearChildren(this.modalOverlay);
    this.modalOverlay.appendChild(card);
    this.modalOverlay.classList.remove('hidden');
  }

  private buildHeader(title: string, allowClose = true): HTMLElement {
    return el(
      'div',
      {
        className: 'tex-wood-bar px-5 py-3.5 border-b border-[#c4a259]/45 flex items-center justify-between',
      },
      el('h3', { className: 'text-base sm:text-lg font-bold tracking-wider text-[#edd26f]', text: title }),
      allowClose
        ? el('button', {
            type: 'button',
            className: 'text-slate-400 hover:text-white text-xl leading-none px-1',
            text: '×',
            on: { click: () => this.close() },
          })
        : null
    );
  }

  private ruleRow(label: string, value: string): HTMLElement {
    return el(
      'div',
      { className: 'flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1.5' },
      el('span', { className: 'text-slate-400', text: label }),
      el('span', { className: 'font-semibold text-white text-right', text: value })
    );
  }

  private renderDice3DRow(
    label: string,
    values: readonly number[],
    side: 'attacker' | 'defender',
    oppositeValues: readonly number[],
    animate: boolean,
    rollSeed: number,
    showOutcomes: boolean
  ): HTMLElement {
    return el(
      'div',
      { className: 'flex items-center justify-between gap-2' },
      el('span', {
        className: `text-[10px] font-black uppercase tracking-wider w-14 ${
          side === 'attacker' ? 'text-red-300' : 'text-amber-200'
        }`,
        text: label,
      }),
      el(
        'div',
        { className: 'flex gap-2.5 flex-1 justify-center flex-wrap' },
        ...values.map((v, idx) => {
          let outcome: 'win' | 'lose' | 'none' = 'none';
          if (showOutcomes && idx < oppositeValues.length) {
            const opp = oppositeValues[idx] ?? 0;
            // Tie favors defense (RN-33).
            const won = side === 'attacker' ? v > opp : v >= opp;
            outcome = won ? 'win' : 'lose';
          }
          return createDie3D({
            value: v,
            side,
            animate,
            staggerIndex: side === 'attacker' ? idx : idx + 1,
            rollSeed,
            outcome,
          });
        })
      )
    );
  }

  private renderCombat(): void {
    const view = this.lastView;
    const ctx = this.combatCtx;
    if (!view || !ctx) return;

    const fromDef = CLASSIC_BOARD_INDEX.territoriesById[ctx.from];
    const toDef = CLASSIC_BOARD_INDEX.territoriesById[ctx.to];
    const atkState = view.territories[ctx.from];
    const defState = view.territories[ctx.to];
    const displayAtkArmies = this.isRollingDice && this.preRollArmies ? this.preRollArmies.atk : atkState.armies;
    const displayDefArmies = this.isRollingDice && this.preRollArmies ? this.preRollArmies.def : defState.armies;
    const pending =
      !this.isRollingDice &&
      view.pendingOccupation &&
      view.pendingOccupation.from === ctx.from &&
      view.pendingOccupation.to === ctx.to
        ? view.pendingOccupation
        : null;

    const lastRoll = this.combatHistory[this.combatHistory.length - 1];
    const hasFreshRoll = this.combatHistory.length > this.lastCombatRollCount;
    this.lastCombatRollCount = this.combatHistory.length;
    const animateDice = this.isRollingDice && Boolean(lastRoll);
    const showImpactShake = this.justRevealedRoll && !this.isRollingDice;
    const totalAtkLoss = this.combatHistory.reduce((s, r) => s + r.attackerLosses, 0);
    const totalDefLoss = this.combatHistory.reduce((s, r) => s + r.defenderLosses, 0);
    const maxDice = Math.min(3, Math.max(0, atkState.armies - 1));

    const revealedRollSeed = this.combatHistory.length;
    if (showImpactShake) {
      this.justRevealedRoll = false;
    }

    let sliderValue = pending?.min ?? 1;
    const sliderValEl = el('span', {
      className: 'w-11 text-center font-extrabold text-lg text-white bg-slate-800 rounded-lg py-1',
      text: String(sliderValue),
    });

    const isBusyCommand = this.awaitingCommand !== null;
    const controlsSection = pending
      ? el(
          'div',
          { className: 'space-y-3' },
          el('div', {
            className: 'rounded-lg bg-emerald-950/60 border border-emerald-500/50 p-2.5 text-center text-xs font-bold text-emerald-300',
            text: `Território conquistado! Mova entre ${pending.min} e ${pending.max} exército(s).`,
          }),
          el(
            'div',
            { className: 'flex items-center gap-3' },
            el('input', {
              type: 'range',
              min: String(pending.min),
              max: String(pending.max),
              value: String(pending.min),
              className: 'flex-1 accent-emerald-500',
              on: {
                input: (e) => {
                  sliderValue = Number((e.target as HTMLInputElement).value);
                  sliderValEl.textContent = String(sliderValue);
                },
              },
            }),
            sliderValEl
          ),
          el('button', {
            type: 'button',
            disabled: !this.lastConnected || !this.lastIsMyTurn || isBusyCommand,
            className: 'btn-tactical-sheen w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-sm',
            text: this.awaitingCommand === 'occupy' ? 'Confirmando…' : 'Confirmar Ocupação',
            on: {
              click: () => {
                if (this.awaitingCommand !== null) return;
                this.clearCombatReveal();
                const prevVersion = view.version;
                const sent = this.actions.sendCommand({ type: 'Occupy', amount: sliderValue });
                if (sent === false) return;
                // Local loopback resolves synchronously and clears pendingOccupation before returning.
                if (this.activeModal !== 'combat' || !this.lastView?.pendingOccupation) {
                  if (this.activeModal === 'combat') {
                    this.close(true);
                  }
                  return;
                }
                if (this.lastView.version === prevVersion) {
                  this.startAwaitingCommand('occupy');
                }
              },
            },
          }),
          !this.lastConnected
            ? el('button', {
                type: 'button',
                className: 'w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition',
                text: 'Fechar painel',
                on: { click: () => this.close() },
              })
            : null
        )
      : el(
          'div',
          { className: 'space-y-2' },
          el(
            'div',
            { className: 'grid grid-cols-3 gap-2.5' },
            ...[1, 2, 3].map((dice) => {
              const defDice = Math.min(3, defState.armies, dice);
              return el('button', {
                type: 'button',
                disabled:
                  !this.lastIsMyTurn ||
                  !this.lastConnected ||
                  dice > maxDice ||
                  this.isRollingDice ||
                  isBusyCommand,
                className:
                  'btn-tactical-sheen py-2.5 rounded-xl bg-gradient-to-b from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 disabled:opacity-35 border border-red-400/40 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-red-950/60 transition',
                text: this.awaitingCommand === 'attack' ? 'Rolando…' : `🎲 ${dice}×${defDice}`,
                title: `Ataque ${dice} dado(s) vs Defesa ${defDice} dado(s)`,
                on: {
                  click: () => {
                    if (this.awaitingCommand !== null || this.isRollingDice) return;
                    const prevVersion = view.version;
                    const sent = this.actions.sendCommand({
                      type: 'Attack',
                      from: ctx.from,
                      to: ctx.to,
                      diceCount: dice,
                    });
                    if (sent === false) return;
                    if (
                      this.activeModal === 'combat' &&
                      !this.isRollingDice &&
                      this.lastView?.version === prevVersion
                    ) {
                      this.startAwaitingCommand('attack');
                    }
                  },
                },
              });
            })
          ),
          el('button', {
            type: 'button',
            disabled: this.isRollingDice,
            className: 'w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 text-xs font-semibold transition',
            text: 'Encerrar Ataque',
            on: { click: () => this.close() },
          })
        );

    const historyBox =
      !this.isRollingDice && this.combatHistory.length > 0
        ? el(
            'div',
            { className: 'max-h-20 overflow-y-auto space-y-1 text-[11px] border-t border-emerald-900/60 pt-2' },
            ...this.combatHistory.slice(-5).reverse().map((r, i) =>
              el('div', {
                className: 'flex justify-between text-slate-300',
                text: `Rolagem #${this.combatHistory.length - i}: [${r.attackerRolls.join(',')}] vs [${r.defenderRolls.join(',')}] (−${r.attackerLosses} / −${r.defenderLosses})`,
              })
            )
          )
        : null;

    const allowHeaderClose =
      !this.isRollingDice && (!pending || !this.lastConnected || !this.lastIsMyTurn);
    const disconnectBanner = !this.lastConnected
      ? el('div', {
          className:
            'rounded-lg bg-amber-950/75 border border-amber-400/65 px-3 py-2 text-center text-[11px] font-bold text-amber-200',
          text: '📡 Conexão perdida com o anfitrião — aguarde a reconexão ou feche este painel.',
        })
      : null;

    const card = el(
      'div',
      {
        className:
          'tex-gunmetal w-full max-w-md max-h-[92dvh] flex flex-col rounded-2xl border border-[#c4a259]/50 overflow-hidden shadow-2xl',
      },
      this.buildHeader('COMBATE TÁTICO', allowHeaderClose),
      el(
        'div',
        { className: 'p-5 space-y-4 overflow-y-auto' },
        disconnectBanner,
        el(
          'div',
          { className: 'grid grid-cols-2 gap-3 text-center' },
          el(
            'div',
            {
              className: `p-3 rounded-xl bg-red-950/35 border border-red-500/40 ${showImpactShake ? 'combat-card-shake' : ''}`,
            },
            el('div', { className: 'text-[10px] uppercase tracking-wider text-red-400 font-bold', text: 'Ataque' }),
            el('div', { className: 'text-sm font-bold text-white truncate', text: fromDef.name }),
            el(
              'div',
              { className: 'flex items-center justify-center gap-1.5 mt-0.5' },
              el('span', { className: 'text-2xl font-extrabold text-white', text: String(displayAtkArmies) }),
              showImpactShake && lastRoll && lastRoll.attackerLosses > 0
                ? el('span', {
                    className: 'px-1.5 py-0.5 rounded bg-red-600/90 text-white text-[10px] font-black dice-impact',
                    text: `−${lastRoll.attackerLosses}`,
                  })
                : null
            )
          ),
          el(
            'div',
            {
              className: `p-3 rounded-xl bg-amber-950/35 border border-amber-500/40 ${showImpactShake ? 'combat-card-shake' : ''}`,
            },
            el('div', { className: 'text-[10px] uppercase tracking-wider text-amber-400 font-bold', text: 'Defesa' }),
            el('div', { className: 'text-sm font-bold text-white truncate', text: toDef.name }),
            el(
              'div',
              { className: 'flex items-center justify-center gap-1.5 mt-0.5' },
              el('span', { className: 'text-2xl font-extrabold text-white', text: String(displayDefArmies) }),
              showImpactShake && lastRoll && lastRoll.defenderLosses > 0
                ? el('span', {
                    className: 'px-1.5 py-0.5 rounded bg-red-600/90 text-white text-[10px] font-black dice-impact',
                    text: `−${lastRoll.defenderLosses}`,
                  })
                : null
            )
          )
        ),
        el(
          'div',
          { className: 'war-dice-tray p-3.5 space-y-3' },
          lastRoll
            ? el(
                'div',
                { className: 'space-y-3' },
                el('div', {
                  className: `rounded-lg border px-3 py-1.5 text-center text-xs font-extrabold ${
                    this.isRollingDice
                      ? 'bg-amber-950/75 border-amber-400/70 text-amber-200 animate-pulse'
                      : pending
                        ? 'bg-emerald-950/80 border-emerald-400/80 text-emerald-200'
                        : lastRoll.defenderLosses > lastRoll.attackerLosses
                          ? 'bg-amber-950/75 border-amber-400/75 text-amber-200'
                          : 'bg-red-950/75 border-red-500/70 text-red-200'
                  } ${showImpactShake || hasFreshRoll ? 'dice-impact' : ''}`,
                  text: this.isRollingDice
                    ? '🎲 Rolando os dados de combate...'
                    : pending
                      ? '🏆 Território conquistado!'
                      : lastRoll.defenderLosses > lastRoll.attackerLosses
                        ? '💥 Ataque venceu a rolagem!'
                        : '🛡️ Defesa segurou o ataque!',
                }),
                this.renderDice3DRow(
                  'Ataque',
                  lastRoll.attackerRolls,
                  'attacker',
                  lastRoll.defenderRolls,
                  animateDice,
                  revealedRollSeed,
                  !this.isRollingDice
                ),
                this.renderDice3DRow(
                  'Defesa',
                  lastRoll.defenderRolls,
                  'defender',
                  lastRoll.attackerRolls,
                  animateDice,
                  revealedRollSeed + 7,
                  !this.isRollingDice
                ),
                !this.isRollingDice
                  ? el('div', {
                      className: 'text-center text-[11px] font-semibold text-emerald-100/80',
                      text: `Perdas acumuladas: Ataque −${totalAtkLoss} • Defesa −${totalDefLoss}`,
                    })
                  : null
              )
            : el('p', {
                className: 'text-center text-xs text-emerald-100/75 py-5',
                text: 'Escolha quantos dados lançar na bandeja (empate favorece a defesa).',
              }),
          historyBox
        ),
        controlsSection
      )
    );
    this.showCard(card);
  }

  private renderFortify(): void {
    const view = this.lastView;
    const ctx = this.fortifyCtx;
    if (!view || !ctx) return;

    const fromDef = CLASSIC_BOARD_INDEX.territoriesById[ctx.from];
    const toDef = CLASSIC_BOARD_INDEX.territoriesById[ctx.to];
    const fromState = view.territories[ctx.from];
    const maxMove = getMovableArmies(fromState);
    let amount = Math.min(1, maxMove);
    const valEl = el('span', {
      className: 'w-11 text-center font-extrabold text-lg text-white bg-slate-800 rounded-lg py-1',
      text: String(amount),
    });
    const rangeEl = el('input', {
      type: 'range',
      min: '1',
      max: String(Math.max(1, maxMove)),
      value: String(Math.max(1, amount)),
      className: 'flex-1 accent-cyan-400',
      on: {
        input: (e) => {
          amount = Number((e.target as HTMLInputElement).value);
          valEl.textContent = String(amount);
        },
      },
    });

    const card = el(
      'div',
      { className: 'tex-gunmetal w-full max-w-sm rounded-2xl border border-cyan-500/50 overflow-hidden shadow-2xl' },
      this.buildHeader('REMANEJAR TROPAS'),
      el(
        'div',
        { className: 'p-5 space-y-4' },
        el('p', {
          className: 'text-xs text-slate-300',
          text: `Mover de ${fromDef.name} para ${toDef.name} (${FORTIFY_MODE_LABELS[view.rules.fortifyMode]}):`,
        }),
        fromState.fortifiedIn > 0
          ? el('div', {
              className:
                'rounded-lg bg-amber-950/55 border border-amber-500/45 px-3 py-1.5 text-[11px] text-amber-200',
              text: `🔒 ${fromState.fortifiedIn} tropa(s) já remanejada(s) neste turno não podem sair de novo (RN-41). Disponível agora: ${maxMove}.`,
            })
          : null,
        el(
          'div',
          { className: 'flex items-center gap-2.5' },
          rangeEl,
          el('button', {
            type: 'button',
            disabled: maxMove < 1,
            className:
              'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-bold cursor-pointer',
            text: 'Tudo',
            on: {
              click: () => {
                amount = Math.max(1, maxMove);
                rangeEl.value = String(amount);
                valEl.textContent = String(amount);
              },
            },
          }),
          valEl
        ),
        el(
          'div',
          { className: 'flex gap-2' },
          el('button', {
            type: 'button',
            className: 'flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold',
            text: 'Cancelar',
            on: { click: () => this.close() },
          }),
          el('button', {
            type: 'button',
            disabled: maxMove < 1,
            className: 'flex-1 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-bold text-xs',
            text: 'Mover Tropas',
            on: {
              click: () => {
                this.actions.sendCommand({
                  type: 'Fortify',
                  from: ctx.from,
                  to: ctx.to,
                  amount,
                });
                this.close();
                this.actions.onFortifySubmitted?.();
              },
            },
          })
        )
      )
    );
    this.showCard(card);
  }

  private renderCards(): void {
    const view = this.lastView;
    const viewer = this.lastViewer;
    if (!view || !viewer) return;

    const hand = viewer.hand ?? [];
    const selectedCards = hand.filter((c) => this.selectedCardIds.has(c.id));
    const canTrade =
      this.lastIsMyTurn &&
      view.phase === 'reinforce' &&
      selectedCards.length === 3 &&
      isValidCardSet(selectedCards);

    const geo = getCachedBoardGeo();
    const shapeInk: Readonly<Record<'triangle' | 'square' | 'circle' | 'wild', string>> = {
      triangle: 'text-red-700',
      square: 'text-blue-800',
      circle: 'text-amber-700',
      wild: 'text-[#edd26f]',
    };

    const toggleCard = (id: CardId) => {
      if (this.selectedCardIds.has(id)) {
        this.selectedCardIds.delete(id);
      } else if (this.selectedCardIds.size < 3) {
        this.selectedCardIds.add(id);
      }
      this.renderCards();
    };

    const grid =
      hand.length === 0
        ? el('p', {
            className: 'col-span-full text-center text-xs text-slate-400 py-10',
            text: 'Nenhuma carta ainda. Conquiste ao menos 1 território no turno para receber uma.',
          })
        : el(
            'div',
            { className: 'grid grid-cols-2 sm:grid-cols-3 gap-4 place-items-center py-2' },
            ...hand.map((card) => {
              const selected = this.selectedCardIds.has(card.id);

              if (card.kind === 'wild') {
                return el(
                  'button',
                  {
                    type: 'button',
                    className: `war-playing-card-wild w-full max-w-[224px] min-h-[285px] aspect-[5/7] p-3 flex flex-col justify-between text-center cursor-pointer ${
                      selected ? 'war-playing-card-selected' : ''
                    }`,
                    on: { click: () => toggleCard(card.id) },
                  },
                  el(
                    'div',
                    { className: 'w-full flex items-center justify-between text-[#edd26f] leading-none z-10' },
                    el('span', { className: 'text-2xl sm:text-3xl font-black', text: '★' }),
                    el('span', {
                      className: 'text-[10px] font-black tracking-[0.2em] uppercase text-amber-200/90',
                      text: 'CORINGA',
                    }),
                    el('span', { className: 'text-2xl sm:text-3xl font-black', text: '★' })
                  ),
                  el(
                    'div',
                    {
                      className:
                        'flex-1 flex flex-col items-center justify-center rounded-lg border border-[#edd26f]/35 bg-black/25 my-2 px-2 z-10',
                    },
                    createWildcardCrestSvg('w-28 h-28'),
                    el('span', {
                      className: 'mt-1.5 text-[10px] font-semibold tracking-wider text-amber-200/85 uppercase',
                      text: 'Substitui qualquer figura',
                    })
                  ),
                  el(
                    'div',
                    { className: 'z-10 flex items-center justify-between text-[#edd26f] leading-none' },
                    el('span', { className: 'text-2xl sm:text-3xl font-black rotate-180', text: '★' }),
                    selected
                      ? el('span', {
                          className: 'px-2.5 py-0.5 rounded-full bg-[#edd26f] text-slate-950 text-[9px] font-black tracking-wider',
                          text: '✓ SELECIONADA',
                        })
                      : el('span', {
                          className: 'text-[10px] font-extrabold tracking-[0.18em] text-[#edd26f]',
                          text: getBrandMonogram(),
                        }),
                    el('span', { className: 'text-2xl sm:text-3xl font-black rotate-180', text: '★' })
                  )
                );
              }

              const terrDef = CLASSIC_BOARD_INDEX.territoriesById[card.territoryId];
              const contDef = CLASSIC_BOARD_INDEX.continentsById[terrDef.continent];
              const contColor = CONTINENT_BORDER_COLORS[terrDef.continent];
              const isOwned = view.territories[card.territoryId].ownerId === viewer.id;
              const shape = card.shape;
              const shapeColor =
                shape === 'triangle' ? '#b91c1c' : shape === 'square' ? '#1e40af' : '#b45309';

              return el(
                'button',
                {
                  type: 'button',
                  className: `war-playing-card w-full max-w-[224px] min-h-[285px] aspect-[5/7] p-2.5 flex flex-col justify-between text-center cursor-pointer ${
                    selected ? 'war-playing-card-selected' : ''
                  }`,
                  on: { click: () => toggleCard(card.id) },
                },
                // Inner brass printed card frame
                el(
                  'div',
                  {
                    className:
                      'relative w-full h-full rounded-[0.55rem] border border-[#8a6c39]/70 flex flex-col overflow-hidden bg-[#f9f2e1]/35',
                  },
                  // Continent color top header band with large figure badge
                  el(
                    'div',
                    {
                      className: 'px-2 py-1.5 flex items-center justify-between gap-1.5 text-white shadow-sm',
                      style: { backgroundColor: contColor },
                    },
                    el('span', {
                      className: 'text-2xl sm:text-3xl font-black bg-[#f7efdc] rounded px-2 py-0.5 leading-none shadow-sm',
                      style: { color: shapeColor },
                      text: CARD_SHAPE_ICONS[shape],
                    }),
                    el('span', {
                      className: 'text-[10px] font-black uppercase tracking-wider truncate drop-shadow',
                      text: contDef.name,
                    })
                  ),
                  // Real cartographic territory silhouette window + embossed figure seal
                  el(
                    'div',
                    {
                      className:
                        'relative flex-1 m-2 rounded-md border border-[#8a6c39]/45 bg-[#ebe0c5]/80 flex items-center justify-center p-2 overflow-hidden shadow-inner',
                    },
                    createTerritorySilhouetteSvg(card.territoryId, geo, contColor, 'w-full h-full'),
                    el('span', {
                      className:
                        'absolute bottom-1.5 left-1.5 text-4xl font-black leading-none drop-shadow-[0_1px_1px_rgba(255,255,255,0.85)] opacity-90',
                      style: { color: shapeColor },
                      text: CARD_SHAPE_ICONS[shape],
                    }),
                    isOwned
                      ? el('span', {
                          className:
                            'absolute top-1.5 right-1 -rotate-12 px-1.5 py-0.5 rounded border-2 border-emerald-800 bg-emerald-100/90 text-emerald-900 text-[9px] font-black uppercase tracking-wider shadow-sm',
                          text: '+2 TROPAS',
                        })
                      : null
                  ),
                  // Territory title & large corner index footer
                  el(
                    'div',
                    { className: 'px-2.5 pb-2 pt-1 flex flex-col items-center gap-0.5 border-t border-[#8a6c39]/35 bg-[#efe2c4]/85' },
                    el('div', {
                      className: 'text-xs sm:text-sm font-black uppercase tracking-wide text-[#1f1912] truncate w-full',
                      text: terrDef.name,
                    }),
                    el(
                      'div',
                      { className: 'w-full flex items-center justify-between leading-none' },
                      selected
                        ? el('span', {
                            className: 'mx-auto px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black tracking-wider shadow',
                            text: '✓ SELECIONADA',
                          })
                        : el('span', {
                            className: 'text-[9px] font-bold tracking-[0.18em] text-[#6d5634]',
                            text: 'TERRITÓRIO',
                          }),
                      el('span', {
                        className: `text-2xl sm:text-3xl font-black rotate-180 leading-none ${shapeInk[shape]}`,
                        text: CARD_SHAPE_ICONS[shape],
                      })
                    )
                  )
                )
              );
            })
          );

    const upcomingTrades = getUpcomingTradeBonuses(view.tradeCount, 5);
    const tradeProgressionBar = el(
      'div',
      {
        className:
          'rounded-xl bg-[#08121c] border border-slate-700/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2',
      },
      el('span', {
        className: 'text-[11px] font-bold uppercase tracking-wider text-slate-300',
        text: 'Próximas 5 trocas (global):',
      }),
      el(
        'div',
        { className: 'flex items-center gap-1.5 flex-wrap' },
        ...upcomingTrades.map((val, idx) =>
          el('span', {
            className:
              idx === 0
                ? 'px-2.5 py-0.5 rounded-full bg-[#c4a259] text-slate-950 text-xs font-black font-mono shadow'
                : 'px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-slate-300 text-xs font-mono font-semibold',
            text: idx === 0 ? `Agora: +${val}` : `+${val}`,
          })
        )
      )
    );

    const card = el(
      'div',
      {
        className:
          'tex-gunmetal w-full max-w-3xl rounded-2xl border border-[#c4a259]/50 overflow-hidden shadow-2xl max-h-[90vh] flex flex-col',
      },
      this.buildHeader(`CARTAS (${hand.length}) — Próxima troca: +${getNextTradeBonus(view.tradeCount)}`),
      el(
        'div',
        { className: 'p-5 space-y-4 overflow-y-auto' },
        tradeProgressionBar,
        grid,
        el('p', {
          className: 'text-[11px] text-slate-300 text-center',
          text: 'Selecione 3 cartas com figuras iguais (▲ ■ ●) ou 3 diferentes. Coringa (★) substitui qualquer figura.',
        }),
        el(
          'div',
          { className: 'flex justify-end gap-2' },
          el('button', {
            type: 'button',
            className: 'px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition',
            text: 'Fechar',
            on: { click: () => this.close() },
          }),
          el('button', {
            type: 'button',
            disabled: !canTrade,
            className:
              'btn-tactical-sheen px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-35 text-slate-950 font-extrabold text-xs shadow transition',
            text: 'Trocar Selecionadas',
            on: {
              click: () => {
                this.actions.sendCommand({
                  type: 'TradeCards',
                  cardIds: [...this.selectedCardIds],
                });
                this.selectedCardIds.clear();
                this.close();
              },
            },
          })
        )
      )
    );
    this.showCard(card);
  }

  private renderObjective(): void {
    const viewer = this.lastViewer;
    if (!viewer) return;

    const title = this.objectiveIsGameStart ? 'SUA MISSÃO DE GUERRA' : 'OBJETIVO SECRETO';
    const closeLabel = this.objectiveIsGameStart ? 'Começar Guerra!' : 'Fechar';
    const closeClass = this.objectiveIsGameStart
      ? 'w-full py-3 rounded-xl bg-gradient-to-r from-[#c4a259] to-[#d97706] hover:from-[#d8b76e] hover:to-[#f59e0b] text-slate-950 font-extrabold text-sm shadow-lg'
      : 'w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold';

    const card = el(
      'div',
      { className: 'tex-gunmetal w-full max-w-md rounded-2xl border-2 border-[#c4a259]/70 overflow-hidden shadow-2xl text-center' },
      this.buildHeader(title),
      el(
        'div',
        { className: 'p-6 space-y-4' },
        this.objectiveIsGameStart
          ? el('p', {
              className: 'text-xs font-semibold uppercase tracking-wider text-amber-300',
              text: `🎯 A partida começou! Confira seu objetivo, ${viewer.name}`,
            })
          : el('p', { className: 'text-xs text-slate-300', text: `Jogador: ${viewer.name}` }),
        this.objectiveRevealed
          ? el(
              'div',
              { className: 'war-mission-card p-5 space-y-3 dice-impact' },
              el(
                'div',
                { className: 'border border-[#8a6c39]/60 rounded-lg p-4 space-y-3 bg-[#faf3e2]/45' },
                el('div', {
                  className:
                    'inline-block -rotate-2 px-2.5 py-0.5 rounded border-2 border-red-800/80 bg-red-100/80 text-red-900 text-[9px] font-black tracking-[0.2em] uppercase',
                  text: 'CONFIDENCIAL • ORDEM DE COMBATE',
                }),
                el('p', {
                  className: 'text-base font-extrabold text-[#1f1912] leading-relaxed',
                  text: describeObjective(viewer.objective),
                }),
                el('button', {
                  type: 'button',
                  className: 'text-xs font-bold text-[#7c5820] hover:text-[#4e3410] underline',
                  text: 'Ocultar novamente',
                  on: {
                    click: () => {
                      this.objectiveRevealed = false;
                      this.renderObjective();
                    },
                  },
                })
              )
            )
          : el(
              'div',
              { className: 'war-card-back p-6 space-y-4 flex flex-col items-center justify-center' },
              el(
                'div',
                {
                  className:
                    'w-20 h-20 rounded-full border-2 border-[#edd26f]/75 bg-[#0a1421]/80 flex items-center justify-center shadow-inner',
                },
                el('span', {
                  className: 'text-2xl font-black tracking-widest text-[#edd26f]',
                  text: getBrandMonogram(),
                })
              ),
              el('p', {
                className: 'text-xs text-slate-200 max-w-xs leading-relaxed',
                text: this.objectiveIsGameStart
                  ? 'Clique abaixo quando estiver sozinho na tela para revelar seu objetivo secreto.'
                  : 'Clique abaixo para espiar seu objetivo secreto.',
              }),
              el('button', {
                type: 'button',
                className:
                  'btn-tactical-sheen px-5 py-2.5 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-extrabold text-xs shadow-lg',
                text: 'Revelar Objetivo',
                on: {
                  click: () => {
                    this.objectiveRevealed = true;
                    this.renderObjective();
                  },
                },
              })
            ),
        !this.objectiveIsGameStart && this.actions.onOpenAllObjectives
          ? el('button', {
              type: 'button',
              className:
                'w-full py-2 rounded-xl bg-[#c4a259]/15 hover:bg-[#c4a259]/25 border border-[#c4a259]/45 text-[#edd26f] text-xs font-semibold cursor-pointer transition',
              text: tr('📋 Ver todos os objetivos do jogo', '📋 View all game objectives'),
              on: {
                click: () => {
                  this.close();
                  this.actions.onOpenAllObjectives?.();
                },
              },
            })
          : null,
        el('button', {
          type: 'button',
          className: closeClass,
          text: closeLabel,
          on: { click: () => this.close() },
        })
      )
    );
    this.showCard(card);
  }

  private renderVictory(): void {
    const view = this.lastView;
    if (!view || !view.winner) return;

    const winnerId = view.winner.playerId;
    const winnerPlayer = view.players.find((p) => p.id === winnerId) ?? null;
    const winnerPalette = winnerPlayer ? ARMY_PALETTE[winnerPlayer.color] : ARMY_PALETTE.blue;
    const viewer = this.lastViewer;
    const outcome: 'victory' | 'defeat' | 'spectator' =
      viewer === null ? 'spectator' : viewer.id === winnerId ? 'victory' : 'defeat';
    const viewerSurrendered = outcome === 'defeat' && Boolean(viewer?.surrendered);

    const reasonText =
      view.winner.reason === 'lastStanding'
        ? 'Último exército sobrevivente!'
        : view.winner.reason === 'domination'
          ? 'Dominação Total: conquistou todos os 42 territórios!'
          : describeObjective(winnerPlayer?.objective ?? null);

    const themeMap = {
      victory: {
        bgUrl: "url('/images/victory-bg.jpg')",
        overlayClass: 'bg-gradient-to-b from-emerald-950/65 via-[#181204]/55 to-[#061210]/85',
        cardClass:
          'border-2 border-[#edd26f]/85 bg-[#07151b]/84 shadow-[0_0_80px_rgba(237,210,111,0.34)]',
        auraClass:
          'endgame-sunburst bg-[conic-gradient(from_0deg,rgba(237,210,111,0.45),transparent_30deg,rgba(52,211,153,0.4),transparent_90deg,rgba(251,191,36,0.45),transparent_150deg,rgba(16,185,129,0.38),transparent_210deg,rgba(237,210,111,0.45),transparent_270deg,rgba(52,211,153,0.4),transparent_330deg)]',
        crestBg:
          'bg-gradient-to-br from-[#fff2a8] via-[#edd26f] to-emerald-400 border-[#fff8c9] shadow-[0_0_45px_rgba(237,210,111,0.7)]',
        icon: '🏆',
        pillClass: 'bg-emerald-500/25 border-emerald-400/80 text-emerald-200',
        pillText: '★ CAMPANHA CONQUISTADA ★',
        headlineClass: 'bg-gradient-to-r from-amber-200 via-[#fff2a8] to-emerald-300',
        headlineText: 'VITÓRIA GLORIOSA!',
        ctaClass:
          'bg-gradient-to-r from-[#edd26f] via-amber-400 to-emerald-400 hover:brightness-110 text-slate-950 shadow-[0_10px_32px_rgba(237,210,111,0.35)]',
        sparkColors: [
          'bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.95)]',
          'bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,0.95)]',
        ],
        sparkCount: 14,
        kpiAccent: [
          'bg-[#1e1908]/80 border-[#edd26f]/45 text-[#edd26f]',
          'bg-emerald-950/60 border-emerald-400/45 text-emerald-300',
          'bg-amber-950/60 border-amber-400/45 text-amber-300',
          'bg-teal-950/60 border-teal-400/45 text-teal-300',
        ],
      },
      defeat: {
        bgUrl: "url('/images/defeat-bg.jpg')",
        overlayClass: 'bg-gradient-to-b from-red-950/75 via-[#1b0509]/65 to-[#120408]/90',
        cardClass:
          'border-2 border-red-500/80 bg-[#15070c]/86 shadow-[0_0_80px_rgba(239,68,68,0.38)]',
        auraClass:
          'endgame-crimson-pulse bg-[radial-gradient(circle,rgba(239,68,68,0.55)_0%,rgba(249,115,22,0.28)_45%,transparent_72%)]',
        crestBg:
          'bg-gradient-to-br from-rose-500 via-red-600 to-orange-500 border-rose-200/85 shadow-[0_0_45px_rgba(239,68,68,0.75)]',
        icon: viewerSurrendered ? '🏳️' : '⚔️',
        pillClass: 'bg-red-500/25 border-rose-400/80 text-rose-200',
        pillText: viewerSurrendered
          ? '🏳️ CAMPANHA ENCERRADA POR RENDIÇÃO'
          : '🔥 SEU IMPÉRIO CAIU EM COMBATE',
        headlineClass: 'bg-gradient-to-r from-rose-300 via-red-400 to-orange-300',
        headlineText: viewerSurrendered ? 'RENDIÇÃO' : 'DERROTA',
        ctaClass:
          'bg-gradient-to-r from-rose-600 via-red-600 to-orange-600 hover:brightness-110 text-white shadow-[0_10px_32px_rgba(239,68,68,0.4)]',
        sparkColors: [
          'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.95)]',
          'bg-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.95)]',
        ],
        sparkCount: 14,
        kpiAccent: [
          'bg-[#220a10]/80 border-rose-500/45 text-rose-300',
          'bg-red-950/60 border-red-400/45 text-red-300',
          'bg-orange-950/60 border-orange-400/45 text-orange-300',
          'bg-[#260b14]/80 border-amber-500/45 text-amber-300',
        ],
      },
      spectator: {
        bgUrl: "url('/images/victory-bg.jpg')",
        overlayClass: 'bg-gradient-to-b from-indigo-950/78 via-[#071024]/70 to-[#040915]/90',
        cardClass:
          'border-2 border-sky-400/80 bg-[#061124]/86 shadow-[0_0_80px_rgba(56,189,248,0.3)]',
        auraClass:
          'endgame-sunburst bg-[conic-gradient(from_0deg,rgba(56,189,248,0.4),transparent_40deg,rgba(237,210,111,0.35),transparent_120deg,rgba(129,140,248,0.4),transparent_200deg,rgba(56,189,248,0.4),transparent_280deg)]',
        crestBg:
          'bg-gradient-to-br from-sky-300 via-indigo-400 to-[#edd26f] border-sky-100/85 shadow-[0_0_40px_rgba(56,189,248,0.65)]',
        icon: '🎖️',
        pillClass: 'bg-sky-500/25 border-sky-400/80 text-sky-200',
        pillText: '👁️ MODO ESPECTADOR • PARTIDA ENCERRADA',
        headlineClass: 'bg-gradient-to-r from-sky-300 via-indigo-200 to-[#edd26f]',
        headlineText: 'CAMPEÃO COROADO!',
        ctaClass:
          'bg-gradient-to-r from-sky-500 via-indigo-500 to-sky-400 hover:brightness-110 text-white shadow-[0_10px_32px_rgba(56,189,248,0.35)]',
        sparkColors: [
          'bg-sky-300 shadow-[0_0_12px_rgba(125,211,252,0.95)]',
          'bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.9)]',
        ],
        sparkCount: 12,
        kpiAccent: [
          'bg-indigo-950/60 border-indigo-400/45 text-indigo-200',
          'bg-sky-950/60 border-sky-400/45 text-sky-300',
          'bg-[#1e1908]/80 border-[#edd26f]/45 text-[#edd26f]',
          'bg-cyan-950/60 border-cyan-400/45 text-cyan-300',
        ],
      },
    } as const;

    const theme = themeMap[outcome];
    const sparksLayer = el('div', {
      className: 'pointer-events-none absolute inset-0 overflow-hidden z-10',
    });
    for (let i = 0; i < theme.sparkCount; i++) {
      const leftPct = 6 + ((i * 7.3) % 88);
      const bottomPct = 4 + ((i * 11.7) % 36);
      const sizePx = 4 + (i % 3) * 2;
      const durSec = 3.6 + (i % 5) * 0.65;
      const delaySec = (i * 0.37) % 3.2;
      const driftPx = (i % 2 === 0 ? 1 : -1) * (10 + (i % 4) * 8);
      const sparkColor = theme.sparkColors[i % theme.sparkColors.length];
      sparksLayer.append(
        el('span', {
          className: `endgame-spark absolute rounded-full ${sparkColor}`,
          style: {
            left: `${leftPct}%`,
            bottom: `${bottomPct}%`,
            width: `${sizePx}px`,
            height: `${sizePx}px`,
            '--dur': `${durSec}s`,
            '--delay': `${delaySec}s`,
            '--drift': `${driftPx}px`,
          } as Record<string, string>,
        })
      );
    }

    const focusPlayer = viewer ?? winnerPlayer;
    const focusStats = focusPlayer ? this.lastStats.get(focusPlayer.id) : undefined;
    const sortedPlayers = [...view.players].sort((a, b) => {
      if (a.id === winnerId) return -1;
      if (b.id === winnerId) return 1;
      return 0;
    });

    const kpiTile = (label: string, value: string, styleClass: string) =>
      el(
        'div',
        { className: `rounded-xl border p-2.5 text-center backdrop-blur-sm ${styleClass}` },
        el('div', { className: 'text-xl sm:text-2xl font-black font-mono', text: value }),
        el('div', {
          className: 'text-[10px] uppercase tracking-wider text-slate-200/85 font-bold',
          text: label,
        })
      );

    const card = el(
      'div',
      {
        className: `relative z-20 w-full max-w-2xl rounded-3xl ${theme.cardClass} p-5 sm:p-7 space-y-5 text-center backdrop-blur-md max-h-[92vh] overflow-y-auto`,
      },
      // Crest with rotating sunburst / pulsing crimson aura
      el(
        'div',
        { className: 'relative flex flex-col items-center pt-1' },
        el(
          'div',
          { className: 'war-endgame-crest relative w-28 h-28 flex items-center justify-center' },
          el('div', {
            className: `pointer-events-none absolute -inset-4 rounded-full blur-xl opacity-80 ${theme.auraClass}`,
          }),
          el(
            'div',
            {
              className: `endgame-crest-pop relative w-24 h-24 rounded-full border-2 flex items-center justify-center text-5xl ${theme.crestBg}`,
            },
            theme.icon
          )
        ),
        el('div', {
          className: `mt-2 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full border text-[10px] font-black uppercase tracking-[0.22em] ${theme.pillClass}`,
          text: theme.pillText,
        }),
        el('h2', {
          className: `mt-2 text-4xl sm:text-5xl font-black tracking-wider bg-clip-text text-transparent drop-shadow ${theme.headlineClass}`,
          text: theme.headlineText,
        })
      ),
      // Winner Empire Spotlight Banner
      el(
        'div',
        {
          className:
            'rounded-2xl bg-[#040b14]/78 border px-4 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-left shadow-inner',
          style: { borderColor: `${winnerPalette.fill}aa` },
        },
        el(
          'div',
          { className: 'flex items-center gap-3 min-w-0' },
          el('div', {
            className:
              'w-12 h-12 rounded-xl border-2 border-white/60 flex items-center justify-center text-xl font-black shadow-lg shrink-0',
            style: { backgroundColor: winnerPalette.fill, color: winnerPalette.text },
            text: winnerPalette.symbol,
          }),
          el(
            'div',
            { className: 'min-w-0' },
            el('div', {
              className: 'text-base sm:text-lg font-black text-white truncate',
              text: `${winnerPlayer?.name ?? 'Vencedor'} venceu a partida!`,
            }),
            el('div', {
              className: 'text-xs font-bold truncate',
              style: { color: winnerPalette.emblem },
              text: `Império ${winnerPalette.empire} • ${winnerPalette.emperor}`,
            })
          )
        ),
        el('div', {
          className: 'text-xs text-slate-200 bg-black/35 border border-white/15 rounded-xl px-3 py-2 sm:max-w-[240px] text-center sm:text-right',
          text: reasonText,
        })
      ),
      // 4 Stat KPI Tiles
      el(
        'div',
        { className: 'grid grid-cols-2 sm:grid-cols-4 gap-2.5' },
        kpiTile('Rodadas', String(view.round), theme.kpiAccent[0]),
        kpiTile('Batalhas', String(focusStats?.battles ?? 0), theme.kpiAccent[1]),
        kpiTile('Conquistas', String(focusStats?.conquests ?? 0), theme.kpiAccent[2]),
        kpiTile('Eliminações', String(focusStats?.eliminations ?? 0), theme.kpiAccent[3])
      ),
      // Revealed Objectives & Empire Leaderboard
      el(
        'div',
        { className: 'text-left space-y-2' },
        el('h4', {
          className: 'text-[10px] uppercase tracking-[0.2em] font-black text-slate-300',
          text: 'Objetivos revelados & estatísticas',
        }),
        ...sortedPlayers.map((p) => {
          const st = this.lastStats.get(p.id);
          const palette = ARMY_PALETTE[p.color];
          const isWinner = p.id === winnerId;
          const isSelf = viewer !== null && p.id === viewer.id;
          return el(
            'div',
            {
              className: `rounded-xl border p-3 text-xs space-y-1 backdrop-blur-sm ${
                isWinner
                  ? 'bg-[#1c1709]/82 border-[#edd26f]/70 shadow-[0_0_20px_rgba(237,210,111,0.16)]'
                  : isSelf && outcome === 'defeat'
                    ? 'bg-rose-950/45 border-rose-500/55'
                    : 'bg-[#040c16]/78 border-slate-700/75'
              }`,
            },
            el(
              'div',
              { className: 'flex flex-wrap items-center justify-between gap-2' },
              el(
                'div',
                { className: 'flex items-center gap-1.5 min-w-0 flex-wrap' },
                el('span', {
                  className: 'w-2.5 h-2.5 rounded-full border border-white/50 shrink-0',
                  style: { backgroundColor: palette.fill },
                }),
                el('span', {
                  className: 'font-extrabold truncate',
                  style: { color: palette.emblem },
                  text: p.name,
                }),
                isWinner
                  ? el('span', {
                      className:
                        'px-1.5 py-0.5 rounded bg-[#edd26f]/25 border border-[#edd26f]/70 text-[#edd26f] text-[9px] font-black uppercase tracking-wider',
                      text: '👑 VENCEDOR',
                    })
                  : null,
                isSelf
                  ? el('span', {
                      className:
                        'px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/60 text-sky-200 text-[9px] font-black uppercase tracking-wider',
                      text: 'VOCÊ',
                    })
                  : null,
                p.surrendered
                  ? el('span', {
                      className: 'text-[10px] font-bold text-rose-300',
                      text: '(🏳️ Rendeu-se)',
                    })
                  : null
              ),
              el('span', {
                className: 'text-[11px] font-mono text-slate-300 shrink-0',
                text: `⚔${st?.battles ?? 0} • 🚩${st?.conquests ?? 0} • 💀${st?.eliminations ?? 0} • 🃏${st?.cardsTraded ?? 0}`,
              })
            ),
            el('div', { className: 'text-slate-200/90 leading-snug', text: describeObjective(p.objective) })
          );
        })
      ),
      el('button', {
        type: 'button',
        className: `btn-tactical-sheen w-full py-3.5 rounded-xl font-black text-sm tracking-wide uppercase cursor-pointer transition ${theme.ctaClass}`,
        text: 'Voltar ao Lobby',
        on: {
          click: () => {
            this.activeModal = 'none';
            this.modalOverlay.classList.add('hidden');
            clearChildren(this.modalOverlay);
            this.actions.onExitToLobby();
          },
        },
      })
    );

    const screen = el(
      'div',
      {
        className:
          'relative w-full h-full overflow-y-auto flex flex-col items-center justify-center p-4 sm:p-8 bg-[#040a12] bg-cover bg-center bg-no-repeat',
        style: {
          backgroundImage: theme.bgUrl,
        },
      },
      el('div', { className: `pointer-events-none absolute inset-0 z-0 ${theme.overlayClass}` }),
      sparksLayer,
      card
    );

    this.showCard(screen, true);
  }
}

