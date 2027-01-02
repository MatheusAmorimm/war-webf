import type { GraphicsQuality } from '@/application/ports/map-renderer-port';
import {
  MAX_CHAT_MESSAGE_LENGTH,
  type ChatMessage,
  type PlayerPublicView,
  type PlayerView,
  type PresenceEntry,
  type VisibleEvent,
} from '@/application/protocol/messages';
import { CLASSIC_BOARD, CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { Card, GamePhase } from '@/domain/model/entities';
import type { ArmyColor } from '@/domain/model/rules';
import {
  MANDATORY_TRADE_HAND_SIZE,
  isValidCardSet,
} from '@/domain/rules/cards';
import {
  getTotalContinentReinforcements,
  getTotalReinforcements,
} from '@/domain/rules/reinforcement';
import { getLocale } from '@/presentation/i18n/locale';
import { FORTIFY_MODE_LABELS, PHASE_TITLES } from '@/presentation/i18n/pt-BR';
import { getBrandMonogram, tr } from '@/presentation/i18n/translations';
import { ARMY_PALETTE, CONTINENT_BORDER_COLORS } from '@/presentation/map/palette';
import {
  buildObjectivesCatalogGroups,
  type ObjectiveDestroyStatus,
} from '@/presentation/store/objectives-catalog-view';
import { clearChildren, el } from '@/presentation/ui/dom';
import {
  createAttackIcon,
  createCardsDeckIcon,
  createFortifyIcon,
  createHelmetIcon,
  createReinforceIcon,
} from '@/presentation/ui/tactical-icons';

export interface GameViewActions {
  onNextPhase(): void;
  onUndoReinforce(): void;
  onOpenObjective(): void;
  onOpenOperatorConsole?(): void;
  onOpenCards(): void;
  onOpenRules(): void;
  onToggleMapMode(): void;
  onChangeGraphicsQuality(quality: GraphicsQuality): void;
  onToggleColorblind(): void;
  onResetCamera(): void;
  onToggleMute(): void;
  onChangeMusicVolume(volume: number): void;
  onChangeSfxVolume(volume: number): void;
  onPreviewSfx(): void;
  onToggleContinentFocus(continentId: ContinentId): void;
  onSurrender(): void;
  onExitGame(): void;
  onCopyRoomCode(): void;
  onSendChat(text: string): void;
}

type ActivePhaseKey = Exclude<GamePhase, 'gameOver'>;

interface PhaseTileRefs {
  readonly box: HTMLElement;
  readonly iconWrap: HTMLElement;
  readonly badge: HTMLElement;
  readonly bar: HTMLElement;
}

function hasTradeableCardSet(hand: readonly Card[] | null | undefined): boolean {
  if (!hand || hand.length < 3) return false;
  for (let i = 0; i < hand.length - 2; i++) {
    for (let j = i + 1; j < hand.length - 1; j++) {
      for (let k = j + 1; k < hand.length; k++) {
        const a = hand[i];
        const b = hand[j];
        const c = hand[k];
        if (a && b && c && isValidCardSet([a, b, c])) {
          return true;
        }
      }
    }
  }
  return false;
}

export class GameView {
  readonly element: HTMLElement;
  readonly mapContainer: HTMLElement;

  private readonly roomBadge: HTMLElement;
  private readonly spectatorBadge: HTMLElement;
  private readonly timerBadge: HTMLElement;
  private readonly combatActiveBadge: HTMLElement;
  private readonly roundEl: HTMLElement;
  private readonly activeDot: HTMLElement;
  private readonly activeName: HTMLElement;
  private readonly objectiveBtn: HTMLButtonElement;
  private readonly opsConsoleBtn: HTMLButtonElement;
  private readonly surrenderBtn: HTMLButtonElement;
  private readonly colorblindBtn: HTMLButtonElement;
  private readonly modeBtn: HTMLButtonElement;
  private readonly qualityPerfBtn: HTMLButtonElement;
  private readonly qualityHighBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly audioPanelBtn: HTMLButtonElement;
  private readonly audioPopover: HTMLElement;
  private readonly musicSlider: HTMLInputElement;
  private readonly musicValEl: HTMLElement;
  private readonly sfxSlider: HTMLInputElement;
  private readonly sfxValEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly liveCombatEl: HTMLElement;
  private readonly continentBonusCard: HTMLElement;
  private readonly legendEl: HTMLElement;
  private readonly hoverCard: HTMLElement;
  private readonly hoverName: HTMLElement;
  private readonly hoverCont: HTMLElement;
  private readonly hoverOwner: HTMLElement;
  private readonly hoverAdj: HTMLElement;

  private readonly headerEl: HTMLElement;
  private readonly phaseOverlayEl: HTMLElement;

  // Tactical bottom horizontal dock elements.
  private readonly helmetTile: HTMLElement;
  private readonly helmetIconWrap: HTMLElement;
  private readonly phaseTiles: Record<ActivePhaseKey, PhaseTileRefs>;
  private readonly cardsBtn: HTMLButtonElement;
  private readonly cardsIconWrap: HTMLElement;
  private readonly cardsCountEl: HTMLElement;
  private readonly cardsReadyBadge: HTMLElement;
  private readonly poolsBox: HTMLElement;
  private readonly deployRow: HTMLElement;
  private readonly deployButtons: Record<number, HTMLButtonElement> = {};
  private readonly undoBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly dockPlayerName: HTMLElement;
  private readonly dockTimerText: HTMLElement;
  private readonly dockStatusText: HTMLElement;
  private readonly dockEdgeBar: HTMLElement;
  private readonly dockTimerFill: HTMLElement;

  private readonly playersList: HTMLElement;
  private readonly sidebarEl: HTMLElement;
  private readonly sidebarBackdropEl: HTMLElement;
  private readonly drawerToggleBtn: HTMLButtonElement;
  private readonly drawerUnreadDot: HTMLElement;
  private readonly tabLogBtn: HTMLButtonElement;
  private readonly tabChatBtn: HTMLButtonElement;
  private readonly tabObjectivesBtn: HTMLButtonElement;
  private readonly chatUnreadDot: HTMLElement;
  private readonly logList: HTMLElement;
  private readonly chatPane: HTMLElement;
  private readonly objectivesPane: HTMLElement;
  private readonly chatMessages: HTMLElement;
  private readonly chatInput: HTMLInputElement;
  private readonly chatCountEl: HTMLElement;

  private readonly actions: GameViewActions;
  private activeTab: 'log' | 'chat' | 'objectives' = 'log';
  private mobileDrawerOpen = false;
  private deployAmount = 1;
  private seenChatCount = 0;
  private liveCombatTimer: number | null = null;
  private phaseOverlayTimer: number | null = null;
  private lastView: PlayerView | null = null;
  private isSpectator = false;
  private colorblindMode = false;
  private currentDockColor = '#22d3ee';
  private lastLegendKey = '';
  private lastPlayersKey = '';
  private lastPoolsKey = '';
  private lastBonusCardKey = '';
  private lastObjectivesKey = '';

  constructor(actions: GameViewActions) {
    this.actions = actions;
    this.roomBadge = el('button', {
      type: 'button',
      className:
        'hidden px-2 py-0.5 rounded bg-[#c4a259]/20 border border-[#c4a259]/45 text-[#edd26f] font-mono text-[11px] font-bold',
      title: 'Clique para copiar código',
      on: { click: () => actions.onCopyRoomCode() },
    });
    this.spectatorBadge = el('span', {
      className:
        'hidden px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/45 text-sky-200 text-[11px] font-bold',
      text: '👁 Espectador',
    });
    this.timerBadge = el('span', {
      className:
        'hidden px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-100 font-mono text-[11px] font-bold',
      text: '⏱ 01:00',
    });
    this.combatActiveBadge = el('span', {
      className:
        'hidden px-2 py-0.5 rounded-full bg-red-600/25 border border-red-400/70 text-red-200 text-[10px] font-extrabold tracking-wide uppercase animate-pulse',
      text: '⚔ Em combate',
    });
    this.roundEl = el('strong', { className: 'text-white', text: '1' });
    this.activeDot = el('span', { className: 'w-2.5 h-2.5 rounded-full border border-white/60 shrink-0' });
    this.activeName = el('strong', { className: 'text-white truncate max-w-[140px] sm:max-w-[180px]' });

    this.objectiveBtn = el(
      'button',
      {
        type: 'button',
        className:
          'px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#c4a259]/15 hover:bg-[#c4a259]/25 border border-[#c4a259]/45 text-[#edd26f] font-semibold transition shrink-0 whitespace-nowrap cursor-pointer',
        title: 'Abrir Objetivo Secreto (O)',
        attrs: { 'aria-label': 'Objetivo' },
        on: { click: () => actions.onOpenObjective() },
      },
      el('span', { text: '🎯' }),
      el('span', { className: 'hidden sm:inline ml-1', text: 'Objetivo' })
    );
    this.opsConsoleBtn = el(
      'button',
      {
        type: 'button',
        className:
          'hidden px-2 sm:px-2.5 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900/90 border border-emerald-400/60 text-emerald-200 font-bold transition shrink-0 whitespace-nowrap cursor-pointer',
        title: 'Console de Moderação ADM (F9)',
        attrs: { 'aria-label': 'Console ADM' },
        on: { click: () => actions.onOpenOperatorConsole?.() },
      },
      el('span', { text: '🛡️' }),
      el('span', { className: 'hidden sm:inline ml-1', text: 'ADM' })
    );
    this.surrenderBtn = el(
      'button',
      {
        type: 'button',
        className:
          'px-2 sm:px-2.5 py-1.5 rounded-lg bg-amber-950/75 hover:bg-amber-900/85 border border-amber-500/55 text-amber-200 font-semibold transition cursor-pointer shrink-0 whitespace-nowrap',
        title: 'Render-se da partida atual',
        attrs: { 'aria-label': 'Render-se' },
        on: { click: () => actions.onSurrender() },
      },
      el('span', { text: '🏳️' }),
      el('span', { className: 'hidden md:inline ml-1', text: 'Render-se' })
    );
    this.colorblindBtn = el('button', {
      type: 'button',
      className:
        'px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold transition shrink-0',
      title: 'Modo daltônico (símbolos nos exércitos)',
      text: '◆',
      on: { click: () => actions.onToggleColorblind() },
    });
    this.modeBtn = el('button', {
      type: 'button',
      className:
        'px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-semibold transition shrink-0',
      text: '3D',
      on: { click: () => actions.onToggleMapMode() },
    });
    this.qualityPerfBtn = el(
      'button',
      {
        type: 'button',
        className:
          'px-1.5 sm:px-2 py-1 rounded-l-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap',
        title: 'Gráficos: Desempenho (mais leve e fluido)',
        attrs: { 'aria-label': 'Desempenho' },
        on: { click: () => actions.onChangeGraphicsQuality('performance') },
      },
      el('span', { text: '⚡' }),
      el('span', { className: 'hidden xl:inline ml-1', text: 'Desempenho' })
    );
    this.qualityHighBtn = el(
      'button',
      {
        type: 'button',
        className:
          'px-1.5 sm:px-2 py-1 rounded-r-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap',
        title: 'Gráficos: Qualidade (sombras, partículas e animações completas)',
        attrs: { 'aria-label': 'Qualidade' },
        on: { click: () => actions.onChangeGraphicsQuality('quality') },
      },
      el('span', { text: '✨' }),
      el('span', { className: 'hidden xl:inline ml-1', text: 'Qualidade' })
    );
    const qualityGroup = el(
      'div',
      {
        className:
          'inline-flex items-center rounded-lg border border-slate-600 bg-slate-900/90 p-0.5 shrink-0',
        attrs: { role: 'group', 'aria-label': 'Qualidade gráfica' },
      },
      this.qualityPerfBtn,
      this.qualityHighBtn
    );
    this.muteBtn = el('button', {
      type: 'button',
      className:
        'px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs transition',
      title: 'Som ligado/desligado (M)',
      text: '🔊',
      on: { click: () => actions.onToggleMute() },
    });

    this.musicValEl = el('span', { className: 'font-mono text-[11px] font-bold text-[#edd26f]', text: '70%' });
    this.musicSlider = el('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: '70',
      className: 'w-full accent-[#c4a259] cursor-pointer',
      attrs: { 'aria-label': 'Volume da música' },
      on: {
        input: (e) => {
          const pct = Number((e.target as HTMLInputElement).value);
          this.musicValEl.textContent = `${pct}%`;
          actions.onChangeMusicVolume(pct / 100);
        },
      },
    });

    this.sfxValEl = el('span', { className: 'font-mono text-[11px] font-bold text-amber-300', text: '85%' });
    this.sfxSlider = el('input', {
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: '85',
      className: 'w-full accent-amber-400 cursor-pointer',
      attrs: { 'aria-label': 'Volume dos efeitos sonoros' },
      on: {
        input: (e) => {
          const pct = Number((e.target as HTMLInputElement).value);
          this.sfxValEl.textContent = `${pct}%`;
          actions.onChangeSfxVolume(pct / 100);
        },
        change: () => actions.onPreviewSfx(),
      },
    });

    this.audioPopover = el(
      'div',
      {
        className:
          'tex-gunmetal hidden fixed z-[60] w-60 max-w-[calc(100vw-16px)] rounded-xl border border-[#c4a259]/55 p-3.5 shadow-2xl space-y-3',
      },
      el('div', {
        className: 'text-[10px] font-black uppercase tracking-[0.18em] text-[#edd26f] border-b border-slate-700/80 pb-1.5',
        text: 'Volume de Áudio',
      }),
      el(
        'div',
        { className: 'space-y-1' },
        el(
          'div',
          { className: 'flex items-center justify-between text-xs text-slate-200 font-semibold' },
          el('span', { text: '🎵 Música' }),
          this.musicValEl
        ),
        this.musicSlider
      ),
      el(
        'div',
        { className: 'space-y-1' },
        el(
          'div',
          { className: 'flex items-center justify-between text-xs text-slate-200 font-semibold' },
          el('span', { text: '💥 Efeitos' }),
          this.sfxValEl
        ),
        this.sfxSlider
      )
    );

    this.audioPanelBtn = el('button', {
      type: 'button',
      className:
        'px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs transition cursor-pointer',
      title: 'Volume de música e efeitos',
      attrs: { 'aria-label': 'Volume de música e efeitos', 'aria-expanded': 'false' },
      text: '🎚️',
      on: {
        click: (e) => {
          e.stopPropagation();
          const opening = this.audioPopover.classList.contains('hidden');
          if (opening) {
            this.audioPopover.classList.remove('hidden');
            this.positionAudioPopover();
            this.audioPanelBtn.setAttribute('aria-expanded', 'true');
          } else {
            this.closePopovers();
          }
        },
      },
    });

    const audioWrapper = el(
      'div',
      { className: 'relative flex items-center gap-1' },
      this.audioPanelBtn,
      this.muteBtn
    );

    document.addEventListener('pointerdown', (e) => {
      if (this.audioPopover.classList.contains('hidden')) return;
      if (
        e.target instanceof Node &&
        (this.audioPopover.contains(e.target) || this.audioPanelBtn.contains(e.target))
      ) {
        return;
      }
      this.closePopovers();
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => {
        if (!this.audioPopover.classList.contains('hidden')) {
          this.positionAudioPopover();
        }
      });
    }

    this.drawerUnreadDot = el('span', {
      className:
        'hidden absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950',
    });
    this.drawerToggleBtn = el(
      'button',
      {
        type: 'button',
        className:
          'lg:hidden relative px-2 py-1.5 rounded-lg bg-sky-950/80 hover:bg-sky-900 border border-sky-400/50 text-sky-200 text-xs font-bold shrink-0 cursor-pointer transition',
        title: 'Abrir jogadores, log e chat',
        attrs: { 'aria-label': 'Jogadores e Chat', 'aria-expanded': 'false' },
        on: { click: () => this.toggleMobileDrawer() },
      },
      el('span', { text: '👥' }),
      this.drawerUnreadDot
    );

    this.headerEl = el(
      'header',
      {
        className:
          'tex-wood-bar war-game-header war-safe-x war-no-scrollbar shrink-0 z-20 flex flex-nowrap lg:flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 border-b border-[#c4a259]/45 overflow-x-auto transition-colors duration-300',
      },
      el(
        'div',
        { className: 'flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0' },
        el('span', {
          className: 'font-extrabold tracking-wider text-[#edd26f] text-sm sm:text-lg',
          text: getBrandMonogram(),
        }),
        this.roomBadge,
        this.spectatorBadge,
        this.timerBadge,
        this.combatActiveBadge,
        el(
          'div',
          { className: 'hidden sm:flex items-center gap-1.5 text-xs text-slate-300' },
          el('span', { className: 'text-slate-400' }, 'Rodada ', this.roundEl),
          el('span', { className: 'text-slate-600', text: '•' }),
          this.activeDot,
          this.activeName
        )
      ),
      el(
        'div',
        { className: 'flex items-center gap-1 sm:gap-1.5 text-xs shrink-0' },
        this.objectiveBtn,
        this.opsConsoleBtn,
        this.colorblindBtn,
        this.modeBtn,
        qualityGroup,
        el('button', {
          type: 'button',
          className:
            'hidden sm:inline-flex px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-semibold transition shrink-0',
          title: 'Resetar câmera (R)',
          text: '⌖',
          on: { click: () => actions.onResetCamera() },
        }),
        audioWrapper,
        this.drawerToggleBtn,
        el('button', {
          type: 'button',
          className:
            'px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold transition shrink-0',
          title: 'Regras e Atalhos (H / ?)',
          text: '?',
          on: { click: () => actions.onOpenRules() },
        }),
        this.surrenderBtn,
        el('button', {
          type: 'button',
          className:
            'px-2 sm:px-2.5 py-1.5 rounded-lg bg-red-950/70 hover:bg-red-900/80 border border-red-800/60 text-red-200 font-semibold transition shrink-0',
          text: 'Sair',
          on: { click: () => actions.onExitGame() },
        })
      )
    );

    // Map sits strictly in the lowest stacking context (z-0 isolate) so CSS2D labels stay underneath overlays.
    this.mapContainer = el('div', {
      id: 'map-container',
      className: 'h-full w-full relative z-0 isolate',
    });

    this.bannerEl = el('div', {
      className:
        'war-top-banner pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full bg-[#0b1520]/92 border border-[#c4a259]/40 px-3 sm:px-4 py-1 text-center text-[11px] sm:text-xs font-medium text-slate-100 shadow-lg backdrop-blur-sm transition-colors duration-300',
      text: 'Preparando tabuleiro...',
    });

    this.liveCombatEl = el('div', {
      className:
        'war-live-combat hidden pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-30 rounded-xl bg-[#130d0c]/95 border border-red-500/60 px-4 py-1.5 text-xs text-slate-100 shadow-2xl backdrop-blur-sm war-toast-motion-in',
    });

    this.continentBonusCard = el('div', {
      className:
        'war-bonus-popup hidden pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-30 max-w-[92%] w-[460px] rounded-2xl border-2 border-[#edd26f] bg-[#141008]/95 px-5 py-3.5 shadow-[0_16px_48px_rgba(0,0,0,0.88)] backdrop-blur-md text-center space-y-2',
    });

    // Interactive continent spotlight buttons anchored in the bottom-left corner (click to blur the rest of the world).
    this.legendEl = el('div', {
      className:
        'tex-gunmetal war-continent-legend hidden lg:flex pointer-events-auto absolute bottom-3 left-3 z-30 max-w-[205px] w-full flex-col gap-1 rounded-xl border border-[#c4a259]/45 px-2.5 py-2 text-[10px] text-slate-100 backdrop-blur-sm shadow-xl',
    });

    this.hoverName = el('div', { className: 'text-sm font-bold text-[#edd26f]' });
    this.hoverCont = el('div', { className: 'text-[11px] text-slate-300' });
    this.hoverOwner = el('div', { className: 'mt-1 text-xs font-semibold' });
    this.hoverAdj = el('div', { className: 'mt-1 text-[10px] text-slate-400 leading-snug' });
    this.hoverCard = el(
      'div',
      {
        className:
          'tex-gunmetal hidden pointer-events-none absolute top-2.5 right-2.5 z-30 w-56 rounded-xl border border-[#c4a259]/50 p-3 shadow-xl backdrop-blur-sm',
      },
      this.hoverName,
      this.hoverCont,
      this.hoverOwner,
      this.hoverAdj
    );

    // -----------------------------------------------------------------------
    // Tactical Horizontal Bottom Action Dock (compact, full-bleed)
    // -----------------------------------------------------------------------
    this.helmetIconWrap = el(
      'div',
      { className: 'flex items-center justify-center' },
      createHelmetIcon('w-9 h-9 sm:w-11 sm:h-11')
    );
    this.helmetTile = el(
      'div',
      {
        className:
          'war-dock-helmet w-14 h-14 sm:w-[68px] sm:h-[68px] shrink-0 bg-[#1a2028] border-2 flex items-center justify-center transition-all duration-300 shadow-inner',
      },
      this.helmetIconWrap
    );

    const makePhaseTile = (icon: SVGSVGElement, title: string): PhaseTileRefs => {
      const iconWrap = el(
        'div',
        { className: 'flex items-center justify-center transition-colors duration-300' },
        icon
      );
      const badge = el('span', {
        className:
          'hidden absolute -top-1.5 -right-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none shadow-md border border-black/40',
      });
      const box = el(
        'div',
        {
          className:
            'war-dock-phase-box relative w-14 h-11 sm:w-[68px] sm:h-[56px] bg-[#2a2f36] border border-white/5 flex items-center justify-center transition-all duration-300',
          title,
        },
        iconWrap,
        badge
      );
      const bar = el('div', {
        className: 'war-dock-phase-bar h-2 w-full skew-tactical bg-slate-600/80 transition-all duration-300',
      });
      return { box, iconWrap, badge, bar };
    };

    this.phaseTiles = {
      reinforce: makePhaseTile(createReinforceIcon('w-8 h-8 sm:w-10 sm:h-10'), 'Fase 1: Reforço'),
      attack: makePhaseTile(createAttackIcon('w-9 h-8 sm:w-11 sm:h-10'), 'Fase 2: Ataque'),
      fortify: makePhaseTile(createFortifyIcon('w-8 h-8 sm:w-10 sm:h-10'), 'Fase 3: Remanejamento'),
    };

    const makePhaseSlot = (refs: PhaseTileRefs) =>
      el('div', { className: 'flex flex-col gap-1 shrink-0' }, refs.box, refs.bar);

    this.cardsIconWrap = el(
      'div',
      { className: 'flex items-center justify-center text-slate-200 transition-transform duration-200 group-hover:scale-105' },
      createCardsDeckIcon('w-8 h-8 sm:w-9 sm:h-9')
    );
    this.cardsCountEl = el('span', {
      className: 'text-base sm:text-xl font-black leading-none tracking-tight text-white',
      text: '0',
    });
    this.cardsReadyBadge = el('span', {
      className:
        'hidden absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black tracking-wider uppercase shadow-md whitespace-nowrap',
      text: 'TROCAR!',
    });

    this.cardsBtn = el(
      'button',
      {
        type: 'button',
        className:
          'war-dock-cards group relative shrink-0 w-[68px] h-14 sm:w-[84px] sm:h-[68px] rounded-md bg-gradient-to-b from-[#232b36] to-[#12171e] hover:from-[#2d3745] hover:to-[#181f28] border-2 border-slate-400/75 hover:border-[#edd26f] flex flex-col items-center justify-center gap-0.5 shadow-[0_2px_0_#334155,0_6px_14px_rgba(0,0,0,0.55)] transition-all duration-200 cursor-pointer',
        title: 'Abrir suas cartas de território (C)',
        attrs: { 'aria-label': 'Cartas' },
        on: { click: () => actions.onOpenCards() },
      },
      this.cardsReadyBadge,
      this.cardsIconWrap,
      el(
        'div',
        { className: 'flex items-baseline gap-1 leading-none' },
        this.cardsCountEl,
        el('span', {
          className: 'war-dock-cards-label text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider text-slate-300',
          text: 'CARTAS',
        })
      )
    );

    const makeDeployBtn = (amt: number, label: string) => {
      const btn = el('button', {
        type: 'button',
        className: 'war-dock-deploy-btn flex-1 px-2.5 py-1 rounded text-[11px] sm:text-xs font-bold transition',
        text: label,
        on: { click: () => this.setDeployAmount(amt) },
      });
      this.deployButtons[amt] = btn;
      return btn;
    };

    this.undoBtn = el('button', {
      type: 'button',
      className:
        'war-dock-deploy-btn flex-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 text-[11px] sm:text-xs font-bold transition',
      title: 'Desfazer último reforço (Z)',
      text: '↩',
      on: { click: () => actions.onUndoReinforce() },
    });

    this.deployRow = el(
      'div',
      { className: 'hidden flex items-center gap-1' },
      makeDeployBtn(1, '+1'),
      makeDeployBtn(5, '+5'),
      makeDeployBtn(99, 'Tudo'),
      this.undoBtn
    );

    this.poolsBox = el('div', { className: 'flex flex-wrap items-center gap-1 text-[10px]' });

    this.nextBtn = el('button', {
      type: 'button',
      className:
        'war-dock-next-btn btn-tactical-sheen flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-40 text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg whitespace-nowrap transition-all',
      title: 'Avançar fase / encerrar turno (Espaço)',
      text: 'Avançar →',
      on: { click: () => actions.onNextPhase() },
    });

    const controlsCluster = el(
      'div',
      {
        className:
          'flex-1 flex items-stretch gap-1.5 sm:gap-2 pl-2 border-l border-slate-700/70 min-w-0',
      },
      el(
        'div',
        { className: 'flex flex-col justify-between gap-1 shrink-0' },
        this.poolsBox,
        this.deployRow
      ),
      this.nextBtn
    );

    this.dockPlayerName = el('span', {
      className: 'text-[11px] sm:text-xs font-extrabold uppercase tracking-wider truncate max-w-[180px] sm:max-w-[260px]',
      text: '—',
    });
    this.dockTimerText = el('span', {
      className:
        'hidden shrink-0 font-mono text-[10px] sm:text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-100',
      text: '⏱ 01:00',
    });
    this.dockStatusText = el('span', {
      className: 'text-[11px] sm:text-xs font-bold uppercase tracking-wide text-slate-100 truncate',
      text: 'AGUARDE SUA VEZ',
    });
    this.dockTimerFill = el('div', {
      className: 'h-full w-full bg-cyan-400 transition-[width,background-color] duration-150 ease-linear',
    });
    this.dockEdgeBar = el(
      'div',
      { className: 'war-dock-edge-bar relative h-2 w-full bg-slate-900/95 overflow-hidden' },
      this.dockTimerFill
    );

    const bottomDock = el(
      'div',
      {
        className:
          'tex-gunmetal war-bottom-dock war-safe-bottom absolute bottom-2 left-1/2 -translate-x-1/2 z-30 max-w-[98%] w-fit border border-slate-600/85 shadow-[0_14px_40px_rgba(0,0,0,0.88)] backdrop-blur-md overflow-visible rounded-t-lg',
      },
      el(
        'div',
        { className: 'war-dock-row flex flex-nowrap items-stretch gap-1.5 sm:gap-2 p-2' },
        this.helmetTile,
        el(
          'div',
          { className: 'flex items-start gap-1 sm:gap-1.5 shrink-0' },
          makePhaseSlot(this.phaseTiles.reinforce),
          makePhaseSlot(this.phaseTiles.attack),
          makePhaseSlot(this.phaseTiles.fortify)
        ),
        this.cardsBtn,
        controlsCluster
      ),
      el(
        'div',
        {
          className:
            'war-dock-status-bar w-0 min-w-full flex items-center justify-between gap-2.5 px-2.5 py-1 bg-[#0b0e12]/90 border-t border-white/5',
        },
        this.dockPlayerName,
        this.dockTimerText,
        this.dockStatusText
      ),
      this.dockEdgeBar
    );

    const main = el(
      'main',
      { className: 'relative flex-1 min-h-0 overflow-hidden bg-[#082942]' },
      this.mapContainer,
      this.bannerEl,
      this.liveCombatEl,
      this.continentBonusCard,
      this.legendEl,
      this.hoverCard,
      bottomDock
    );

    // Cleaner sidebar: dedicated to players overview and Log / Chat (phase controls live in the bottom dock).
    this.playersList = el('div', {
      className: 'space-y-1.5 max-h-44 lg:max-h-64 overflow-y-auto pr-1',
    });

    this.chatUnreadDot = el('span', {
      className: 'hidden inline-block w-2 h-2 rounded-full bg-amber-400 ml-1',
    });
    this.tabLogBtn = el('button', {
      type: 'button',
      className:
        'flex-1 px-1.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer',
      text: '📜 Log',
      on: { click: () => this.switchTab('log') },
    });
    this.tabChatBtn = el(
      'button',
      {
        type: 'button',
        className:
          'flex-1 px-1.5 py-1.5 rounded-lg bg-[#08121c] text-slate-400 hover:text-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer',
        on: { click: () => this.switchTab('chat') },
      },
      '💬 Chat',
      this.chatUnreadDot
    );
    this.tabObjectivesBtn = el('button', {
      type: 'button',
      className:
        'flex-1 px-1.5 py-1.5 rounded-lg bg-[#08121c] text-slate-400 hover:text-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer',
      text: '🎯 Objetivos',
      on: { click: () => this.switchTab('objectives') },
    });

    this.logList = el('div', {
      className: 'flex-1 min-w-0 overflow-y-auto overflow-x-hidden space-y-1 text-[11px] pr-1',
    });
    this.objectivesPane = el('div', {
      className: 'hidden flex-1 min-w-0 overflow-y-auto overflow-x-hidden space-y-2.5 text-[11px] pr-1',
    });
    this.chatMessages = el('div', {
      className: 'flex-1 min-w-0 overflow-y-auto overflow-x-hidden space-y-1 text-[11px] pr-1 mb-2',
    });
    this.chatCountEl = el('span', {
      className: 'text-[10px] font-mono text-slate-500 text-right leading-none',
      text: `0/${MAX_CHAT_MESSAGE_LENGTH}`,
    });
    this.chatInput = el('input', {
      type: 'text',
      maxLength: MAX_CHAT_MESSAGE_LENGTH,
      placeholder: 'Mensagem...',
      className:
        'flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#08121c] border border-slate-700 text-xs text-white focus:outline-none focus:border-[#c4a259]',
      on: {
        input: () => {
          const clean = this.chatInput.value.slice(0, MAX_CHAT_MESSAGE_LENGTH);
          if (this.chatInput.value !== clean) this.chatInput.value = clean;
          const len = clean.length;
          this.chatCountEl.textContent = `${len}/${MAX_CHAT_MESSAGE_LENGTH}`;
          this.chatCountEl.className =
            len >= MAX_CHAT_MESSAGE_LENGTH
              ? 'text-[10px] font-mono text-red-400 font-bold text-right leading-none'
              : len >= 100
                ? 'text-[10px] font-mono text-amber-300 text-right leading-none'
                : 'text-[10px] font-mono text-slate-500 text-right leading-none';
        },
      },
    });

    const chatForm = el(
      'form',
      {
        className: 'flex flex-col gap-1 shrink-0 min-w-0',
        on: {
          submit: (e) => {
            e.preventDefault();
            const text = this.chatInput.value
              .replace(/\s+/g, ' ')
              // eslint-disable-next-line no-control-regex
              .replace(/[\u0000-\u001F\u007F]/g, '')
              .trim()
              .slice(0, MAX_CHAT_MESSAGE_LENGTH);
            if (!text) return;
            this.chatInput.value = '';
            this.chatCountEl.textContent = `0/${MAX_CHAT_MESSAGE_LENGTH}`;
            this.chatCountEl.className = 'text-[10px] font-mono text-slate-500 text-right leading-none';
            actions.onSendChat(text);
          },
        },
      },
      el(
        'div',
        { className: 'flex gap-1.5 min-w-0' },
        this.chatInput,
        el('button', {
          type: 'submit',
          className:
            'shrink-0 px-3 py-1.5 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-bold text-xs',
          text: 'Enviar',
        })
      ),
      this.chatCountEl
    );

    this.chatPane = el(
      'div',
      { className: 'hidden flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden' },
      this.chatMessages,
      chatForm
    );

    this.sidebarBackdropEl = el('div', {
      className: 'hidden lg:hidden fixed inset-0 z-[35] bg-black/55 backdrop-blur-[1px]',
      on: { click: () => this.setMobileDrawerOpen(false) },
    });

    this.sidebarEl = el(
      'aside',
      {
        className:
          'tex-gunmetal fixed inset-y-0 right-0 z-40 w-72 max-w-[85vw] translate-x-full transition-transform duration-200 lg:static lg:translate-x-0 lg:w-72 shrink-0 border-l border-[#c4a259]/35 flex flex-col overflow-hidden lg:z-10 shadow-2xl lg:shadow-none',
      },
      el(
        'div',
        { className: 'p-3 border-b border-slate-800 shrink-0' },
        el(
          'div',
          { className: 'flex items-center justify-between gap-2 mb-2' },
          el('h3', {
            className: 'text-[10px] uppercase tracking-wider font-bold text-slate-400',
            text: 'Exércitos em Campo',
          }),
          el('button', {
            type: 'button',
            className:
              'lg:hidden px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm leading-none font-bold cursor-pointer',
            text: '×',
            attrs: { 'aria-label': 'Fechar painel' },
            on: { click: () => this.setMobileDrawerOpen(false) },
          })
        ),
        this.playersList
      ),
      el(
        'div',
        { className: 'flex-1 flex flex-col min-h-0 p-3' },
        el(
          'div',
          { className: 'flex gap-1 mb-2 shrink-0' },
          this.tabLogBtn,
          this.tabChatBtn,
          this.tabObjectivesBtn
        ),
        this.logList,
        this.chatPane,
        this.objectivesPane
      )
    );

    // Full-screen phase transition overlay (blurs the entire world; sits at z-[45] above map/labels/dock and below modals z-50).
    this.phaseOverlayEl = el('div', {
      className:
        'hidden pointer-events-none fixed inset-0 z-[45] flex items-center justify-center bg-[#040a12]/65 backdrop-blur-md p-4',
    });

    this.headerEl.addEventListener('scroll', () => {
      if (!this.audioPopover.classList.contains('hidden')) {
        this.positionAudioPopover();
      }
    });

    this.element = el(
      'div',
      { className: 'h-full w-full flex flex-col overflow-hidden bg-[#060f18]' },
      this.headerEl,
      el(
        'div',
        { className: 'relative flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden' },
        main,
        this.sidebarBackdropEl,
        this.sidebarEl
      ),
      this.audioPopover,
      this.phaseOverlayEl
    );

    this.setDeployAmount(1);
  }

  getDeployAmount(): number {
    return this.deployAmount;
  }

  setDeployAmountShortcut(amount: 1 | 5 | 99): void {
    this.setDeployAmount(amount);
  }

  focusChatInput(): void {
    this.setMobileDrawerOpen(true);
    this.switchTab('chat');
    this.chatInput.focus();
  }

  openObjectivesTab(): void {
    this.setMobileDrawerOpen(true);
    if (this.lastView) {
      this.renderObjectivesCatalog(this.lastView);
    }
    this.switchTab('objectives');
  }

  private toggleMobileDrawer(): void {
    this.setMobileDrawerOpen(!this.mobileDrawerOpen);
  }

  private setMobileDrawerOpen(open: boolean): void {
    this.mobileDrawerOpen = open;
    this.sidebarEl.classList.toggle('translate-x-full', !open);
    this.sidebarEl.classList.toggle('translate-x-0', open);
    this.sidebarBackdropEl.classList.toggle('hidden', !open);
    this.drawerToggleBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      this.drawerUnreadDot.classList.add('hidden');
    }
  }

  setRoomCode(code: string | null): void {
    if (code) {
      this.roomBadge.textContent = `SALA: ${code}`;
      this.roomBadge.classList.remove('hidden');
    } else {
      this.roomBadge.classList.add('hidden');
    }
  }

  setMapModeLabel(mode: '3d' | '2d'): void {
    this.modeBtn.textContent = mode.toUpperCase();
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    const isPerf = quality === 'performance';
    this.qualityPerfBtn.setAttribute('aria-pressed', String(isPerf));
    this.qualityHighBtn.setAttribute('aria-pressed', String(!isPerf));
    this.qualityPerfBtn.className = isPerf
      ? 'px-1.5 sm:px-2 py-1 rounded-l-md text-[11px] font-extrabold transition cursor-pointer whitespace-nowrap bg-emerald-500 text-slate-950 shadow'
      : 'px-1.5 sm:px-2 py-1 rounded-l-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap text-slate-300 hover:text-white hover:bg-slate-800';
    this.qualityHighBtn.className = !isPerf
      ? 'px-1.5 sm:px-2 py-1 rounded-r-md text-[11px] font-extrabold transition cursor-pointer whitespace-nowrap bg-[#c4a259] text-slate-950 shadow'
      : 'px-1.5 sm:px-2 py-1 rounded-r-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap text-slate-300 hover:text-white hover:bg-slate-800';
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  setAudioVolumes(music: number, sfx: number): void {
    const musicPct = Math.round(Math.max(0, Math.min(1, music)) * 100);
    const sfxPct = Math.round(Math.max(0, Math.min(1, sfx)) * 100);
    this.musicSlider.value = String(musicPct);
    this.musicValEl.textContent = `${musicPct}%`;
    this.sfxSlider.value = String(sfxPct);
    this.sfxValEl.textContent = `${sfxPct}%`;
  }

  private positionAudioPopover(): void {
    const rect = this.audioPanelBtn.getBoundingClientRect();
    const top = Math.round(rect.bottom + 8);
    const right = Math.max(8, Math.round(window.innerWidth - rect.right));
    this.audioPopover.style.top = `${top}px`;
    this.audioPopover.style.right = `${right}px`;
  }

  closePopovers(): void {
    this.audioPopover.classList.add('hidden');
    this.audioPanelBtn.setAttribute('aria-expanded', 'false');
  }

  setColorblindMode(enabled: boolean): void {
    this.colorblindMode = enabled;
    this.colorblindBtn.className = enabled
      ? 'px-2 py-1.5 rounded-lg bg-[#c4a259] border border-[#edd26f] text-slate-950 text-xs font-extrabold transition'
      : 'px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold transition';
  }

  setOperatorMode(isOperator: boolean): void {
    this.opsConsoleBtn.classList.toggle('hidden', !isOperator);
  }

  setSpectatorMode(isSpectator: boolean): void {
    this.isSpectator = isSpectator;
    this.spectatorBadge.classList.toggle('hidden', !isSpectator);
    this.objectiveBtn.classList.toggle('hidden', isSpectator);
    this.cardsBtn.classList.toggle('hidden', isSpectator);
    if (isSpectator) {
      this.surrenderBtn.classList.add('hidden');
    }
  }

  updateTurnTimer(remainingSec: number | null, totalSec: number | null = null): void {
    if (remainingSec === null) {
      this.timerBadge.classList.add('hidden');
      this.dockTimerText.classList.add('hidden');
      this.dockTimerFill.style.width = '100%';
      this.dockTimerFill.style.backgroundColor = this.currentDockColor;
      this.dockTimerFill.style.boxShadow = `0 0 10px ${this.currentDockColor}88`;
      this.dockTimerFill.classList.remove('animate-pulse');
      return;
    }
    const clamped = Math.max(0, Math.ceil(remainingSec));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    const label = `⏱ ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const pct =
      totalSec !== null && totalSec > 0
        ? Math.max(0, Math.min(100, (remainingSec / totalSec) * 100))
        : 100;

    this.timerBadge.textContent = label;
    this.dockTimerText.textContent = label;
    this.dockTimerFill.style.width = `${pct.toFixed(1)}%`;

    if (clamped <= 10) {
      this.timerBadge.className =
        'px-2 py-0.5 rounded bg-red-950 border border-red-500 text-red-200 font-mono text-[11px] font-bold animate-pulse';
      this.dockTimerText.className =
        'shrink-0 font-mono text-[10px] sm:text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-red-950 border border-red-500 text-red-200 animate-pulse';
      this.dockTimerFill.style.backgroundColor = '#ef4444';
      this.dockTimerFill.style.boxShadow = '0 0 12px rgba(239,68,68,0.85)';
      this.dockTimerFill.classList.add('animate-pulse');
    } else if (clamped <= 20) {
      this.timerBadge.className =
        'px-2 py-0.5 rounded bg-amber-950 border border-amber-500 text-amber-200 font-mono text-[11px] font-bold';
      this.dockTimerText.className =
        'shrink-0 font-mono text-[10px] sm:text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-amber-950 border border-amber-500 text-amber-200';
      this.dockTimerFill.style.backgroundColor = '#f59e0b';
      this.dockTimerFill.style.boxShadow = '0 0 10px rgba(245,158,11,0.75)';
      this.dockTimerFill.classList.remove('animate-pulse');
    } else {
      this.timerBadge.className =
        'px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-100 font-mono text-[11px] font-bold';
      this.dockTimerText.className =
        'shrink-0 font-mono text-[10px] sm:text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-100';
      this.dockTimerFill.style.backgroundColor = this.currentDockColor;
      this.dockTimerFill.style.boxShadow = `0 0 10px ${this.currentDockColor}88`;
      this.dockTimerFill.classList.remove('animate-pulse');
    }
  }

  resetLogsAndChat(): void {
    clearChildren(this.logList);
    clearChildren(this.chatMessages);
    this.chatInput.value = '';
    this.chatCountEl.textContent = `0/${MAX_CHAT_MESSAGE_LENGTH}`;
    this.chatCountEl.className = 'text-[10px] font-mono text-slate-500 text-right leading-none';
    this.seenChatCount = 0;
    this.lastObjectivesKey = '';
    this.switchTab('log');
    this.chatUnreadDot.classList.add('hidden');
    if (this.phaseOverlayTimer !== null) {
      window.clearTimeout(this.phaseOverlayTimer);
      this.phaseOverlayTimer = null;
    }
    this.phaseOverlayEl.classList.add('hidden');
    clearChildren(this.phaseOverlayEl);
  }

  // Full-screen blurred world overlay shown ONLY to the player whose turn is active.
  showPhaseOverlay(phase: GamePhase, playerName: string, playerColor: ArmyColor): void {
    if (phase === 'gameOver') {
      this.phaseOverlayEl.classList.add('hidden');
      return;
    }

    const pal = ARMY_PALETTE[playerColor];
    const phaseMeta: Record<
      ActivePhaseKey,
      { step: string; title: string; subtitle: string; accent: string; border: string; bar: string; icon: SVGSVGElement }
    > = {
      reinforce: {
        step: 'FASE 1 / 3',
        title: 'REFORÇO',
        subtitle: 'Distribua seus novos exércitos pelos seus territórios.',
        accent: 'text-[#edd26f]',
        border: 'border-[#c4a259]',
        bar: '#edd26f',
        icon: createReinforceIcon('w-20 h-20 sm:w-24 sm:h-24'),
      },
      attack: {
        step: 'FASE 2 / 3',
        title: 'ATAQUE',
        subtitle: 'Selecione um território com 2+ tropas e avance sobre o inimigo!',
        accent: 'text-red-400',
        border: 'border-red-500',
        bar: '#ef4444',
        icon: createAttackIcon('w-24 h-20 sm:w-28 sm:h-24'),
      },
      fortify: {
        step: 'FASE 3 / 3',
        title: 'REMANEJAMENTO',
        subtitle: 'Reposicione suas tropas ou encerre o turno.',
        accent: 'text-cyan-300',
        border: 'border-cyan-400',
        bar: '#22d3ee',
        icon: createFortifyIcon('w-20 h-20 sm:w-24 sm:h-24'),
      },
    };

    const meta = phaseMeta[phase];
    const phaseOrder: readonly ActivePhaseKey[] = ['reinforce', 'attack', 'fortify'];
    const currentIdx = phaseOrder.indexOf(phase);

    const card = el(
      'div',
      {
        className: `tex-gunmetal war-phase-overlay-card phase-card-motion-blur relative w-full max-w-lg rounded-2xl border-2 ${meta.border} shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden`,
      },
      el(
        'div',
        { className: 'px-8 py-6 sm:px-10 sm:py-8 flex flex-col items-center text-center gap-3.5' },
        el(
          'div',
          { className: 'flex flex-wrap items-center justify-center gap-2 text-[11px] sm:text-xs font-black uppercase tracking-[0.2em]' },
          el('span', { style: { color: pal.emblem }, text: `● ${playerName} • Império ${pal.empire} (${pal.emperor})` }),
          el('span', { className: 'text-slate-600', text: '•' }),
          el('span', { className: meta.accent, text: meta.step })
        ),
        el(
          'div',
          {
            className: `p-4 sm:p-5 rounded-2xl bg-[#18202a] border ${meta.border}/50 shadow-inner ${meta.accent}`,
          },
          meta.icon
        ),
        el('div', {
          className: `war-phase-overlay-title text-3xl sm:text-4xl font-black tracking-[0.14em] ${meta.accent} drop-shadow`,
          text: meta.title,
        }),
        el('p', {
          className: 'text-xs sm:text-sm font-medium text-slate-200 max-w-sm leading-relaxed',
          text: meta.subtitle,
        }),
        el(
          'div',
          { className: 'flex items-center gap-2 pt-1 w-56 sm:w-64' },
          ...phaseOrder.map((_, idx) =>
            el('div', {
              className: 'h-2.5 flex-1 skew-tactical transition-colors',
              style: {
                backgroundColor:
                  idx === currentIdx ? meta.bar : idx < currentIdx ? '#10b981' : '#334155',
              },
            })
          )
        )
      ),
      el(
        'div',
        { className: 'h-1.5 w-full bg-slate-900 overflow-hidden' },
        el('div', {
          className: 'h-full w-full phase-bar-sweep',
          style: { backgroundColor: meta.bar },
        })
      )
    );

    clearChildren(this.phaseOverlayEl);
    this.phaseOverlayEl.appendChild(card);
    this.phaseOverlayEl.className =
      'pointer-events-none fixed inset-0 z-[45] flex items-center justify-center bg-[#040a12]/65 backdrop-blur-md p-4 phase-backdrop-anim';

    // Force reflow to replay animation cleanly on rapid consecutive phase changes.
    void this.phaseOverlayEl.offsetWidth;

    if (this.phaseOverlayTimer !== null) window.clearTimeout(this.phaseOverlayTimer);
    this.phaseOverlayTimer = window.setTimeout(() => {
      this.phaseOverlayEl.classList.add('hidden');
      this.phaseOverlayEl.classList.remove('phase-backdrop-anim');
      clearChildren(this.phaseOverlayEl);
      this.phaseOverlayTimer = null;
    }, 1780);
  }

  // BUG-09: Incremental log append (never destroys previous entries).
  appendLogLine(text: string): void {
    const item = el('div', {
      className:
        'rounded-lg bg-[#08121c] border border-slate-800/80 px-2.5 py-1.5 text-slate-300 leading-snug break-words [overflow-wrap:anywhere]',
      text,
    });
    this.logList.prepend(item);
    while (this.logList.childNodes.length > 60) {
      this.logList.lastChild?.remove();
    }
  }

  // BUG-08 & SEC-02: Incremental chat append with safe textContent + word wrapping + unread dot.
  syncChat(messages: readonly ChatMessage[]): void {
    if (messages.length <= this.seenChatCount) return;
    const newOnes = messages.slice(this.seenChatCount);
    this.seenChatCount = messages.length;

    for (const msg of newOnes) {
      const pal = ARMY_PALETTE[msg.color];
      const row = el(
        'div',
        {
          className:
            'rounded-lg bg-[#08121c] border border-slate-800/80 px-2.5 py-1.5 break-words [overflow-wrap:anywhere] whitespace-pre-wrap leading-snug',
        },
        el('strong', { style: { color: pal.emblem }, text: `${msg.fromName}: ` }),
        el('span', { className: 'text-slate-200 break-words [overflow-wrap:anywhere]', text: msg.text })
      );
      this.chatMessages.appendChild(row);
    }
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;

    if (this.activeTab !== 'chat') {
      this.chatUnreadDot.classList.remove('hidden');
      if (!this.mobileDrawerOpen) {
        this.drawerUnreadDot.classList.remove('hidden');
      }
    }
  }

  // BUG-05: Live combat dice feed visible to defender and observers too.
  showLiveCombatBanner(
    event: Extract<VisibleEvent, { readonly type: 'AttackResolved' }>,
    view: PlayerView
  ): void {
    const fromName = CLASSIC_BOARD_INDEX.territoriesById[event.from].name;
    const toName = CLASSIC_BOARD_INDEX.territoriesById[event.to].name;
    const attackerName = view.players.find((p) => p.id === event.playerId)?.name ?? 'Atacante';

    clearChildren(this.liveCombatEl);
    this.liveCombatEl.append(
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2 font-semibold' },
        el('span', { className: 'text-red-400', text: `⚔️ ${attackerName}: ${fromName} → ${toName}` }),
        el('span', {
          className: 'px-1.5 py-0.5 rounded bg-red-700/80 text-white font-mono',
          text: event.attackerRolls.join(' '),
        }),
        el('span', { className: 'text-slate-400', text: 'vs' }),
        el('span', {
          className: 'px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono',
          text: event.defenderRolls.join(' '),
        }),
        el('span', {
          className: 'text-slate-300',
          text: `(Atq −${event.attackerLosses}, Def −${event.defenderLosses})`,
        })
      )
    );
    this.liveCombatEl.classList.remove('hidden');

    if (this.liveCombatTimer !== null) window.clearTimeout(this.liveCombatTimer);
    this.liveCombatTimer = window.setTimeout(() => {
      this.liveCombatEl.classList.add('hidden');
    }, 3500);
  }

  updateHoverTerritory(territoryId: TerritoryId | null): void {
    const view = this.lastView;
    if (!view || !territoryId) {
      this.hoverCard.classList.add('hidden');
      return;
    }
    const def = CLASSIC_BOARD_INDEX.territoriesById[territoryId];
    const cont = CLASSIC_BOARD_INDEX.continentsById[def.continent];
    const tState = view.territories[territoryId];
    const owner = view.players.find((p) => p.id === tState.ownerId);
    const pal = ARMY_PALETTE[owner?.color ?? 'blue'];

    this.hoverName.textContent = def.name;
    this.hoverCont.textContent = `${cont.name} (+${cont.bonus})`;
    this.hoverOwner.textContent = `${this.colorblindMode ? pal.symbol : '●'} ${owner?.name ?? '—'} (${pal.empire}) • ${tState.armies} tropa(s)${owner?.surrendered ? ' • 🏳️ Guarnição passiva' : ''}`;
    this.hoverOwner.style.color = pal.emblem;
    this.hoverAdj.textContent = `Fronteiras: ${def.neighbors
      .map((n) => CLASSIC_BOARD_INDEX.territoriesById[n].name)
      .join(', ')}`;
    this.hoverCard.classList.remove('hidden');
  }

  renderState(
    view: PlayerView,
    viewer: PlayerPublicView | null,
    presence: readonly PresenceEntry[],
    isMyTurn: boolean,
    selectedId: TerritoryId | null,
    focusedContinentId: ContinentId | null = null
  ): void {
    this.lastView = view;
    const objectivesKey = `${getLocale()}|${view.rules.victoryMode}|${view.players
      .map((p) => `${p.color}:${p.alive ? 1 : 0}:${p.surrendered ? 1 : 0}`)
      .join(',')}`;
    if (objectivesKey !== this.lastObjectivesKey) {
      this.lastObjectivesKey = objectivesKey;
      this.renderObjectivesCatalog(view);
    }
    const active = view.players[view.currentPlayerIndex];
    const activePal = ARMY_PALETTE[active?.color ?? 'blue'];
    const isAttackPhase = view.phase === 'attack';

    this.roundEl.textContent = String(view.round);
    this.activeDot.style.backgroundColor = activePal.fill;
    this.activeName.textContent = active
      ? `${active.name}${active.kind === 'bot' ? ' (IA)' : ''}`
      : '—';

    // Top header phase tint & surrender button visibility (RN-57).
    this.surrenderBtn.classList.toggle(
      'hidden',
      this.isSpectator || !viewer?.alive || view.phase === 'gameOver'
    );
    this.combatActiveBadge.classList.toggle('hidden', !isAttackPhase);
    this.headerEl.className = isAttackPhase
      ? 'tex-wood-bar war-game-header war-safe-x war-no-scrollbar shrink-0 z-20 flex flex-nowrap lg:flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 border-b border-red-500/70 overflow-x-auto transition-colors duration-300 shadow-[0_2px_14px_rgba(220,38,38,0.28)]'
      : view.phase === 'fortify'
        ? 'tex-wood-bar war-game-header war-safe-x war-no-scrollbar shrink-0 z-20 flex flex-nowrap lg:flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 border-b border-cyan-500/60 overflow-x-auto transition-colors duration-300'
        : 'tex-wood-bar war-game-header war-safe-x war-no-scrollbar shrink-0 z-20 flex flex-nowrap lg:flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 border-b border-[#c4a259]/45 overflow-x-auto transition-colors duration-300';

    // Helmet Tile & Bottom Edge Strip tinted with active player's color
    this.currentDockColor = activePal.emblem;
    this.helmetTile.style.borderColor = activePal.emblem;
    this.helmetTile.style.boxShadow = `0 0 14px ${activePal.fill}44, inset 0 0 12px ${activePal.fill}28`;
    this.helmetIconWrap.style.color = activePal.emblem;
    if (view.turnDeadlineAt === null) {
      this.dockTimerFill.style.backgroundColor = activePal.emblem;
      this.dockTimerFill.style.boxShadow = `0 0 12px ${activePal.emblem}99`;
    }
    this.dockPlayerName.style.color = activePal.emblem;
    this.dockPlayerName.textContent = active
      ? `${active.name} • ${activePal.empire.toUpperCase()}${isMyTurn ? ' (VOCÊ)' : ''}`
      : '—';

    // Tactical Phase Tiles + Slanted Progress Bars
    const phaseOrder: readonly ActivePhaseKey[] = ['reinforce', 'attack', 'fortify'];
    const currentPhaseIdx = phaseOrder.indexOf(view.phase === 'gameOver' ? 'fortify' : view.phase);
    const totalContinentBonus = getTotalContinentReinforcements(view.reinforcements);
    const totalReinf = getTotalReinforcements(view.reinforcements);

    phaseOrder.forEach((ph, idx) => {
      const refs = this.phaseTiles[ph];
      const isActive = view.phase === ph;
      const isDone = view.phase !== 'gameOver' && idx < currentPhaseIdx;

      if (isActive) {
        refs.box.style.borderColor = activePal.emblem;
        refs.box.style.backgroundColor = '#1d242d';
        refs.box.style.boxShadow = `0 0 12px ${activePal.fill}40`;
        refs.iconWrap.style.color = activePal.emblem;
        refs.bar.style.backgroundColor = activePal.emblem;
        refs.bar.style.boxShadow = `0 0 8px ${activePal.emblem}88`;
      } else if (isDone) {
        refs.box.style.borderColor = 'rgba(16, 185, 129, 0.55)';
        refs.box.style.backgroundColor = '#172322';
        refs.box.style.boxShadow = 'none';
        refs.iconWrap.style.color = '#34d399';
        refs.bar.style.backgroundColor = '#10b981';
        refs.bar.style.boxShadow = 'none';
      } else {
        refs.box.style.borderColor = 'rgba(255, 255, 255, 0.06)';
        refs.box.style.backgroundColor = '#2a2f36';
        refs.box.style.boxShadow = 'none';
        refs.iconWrap.style.color = '#8a929e';
        refs.bar.style.backgroundColor = '#7b8087';
        refs.bar.style.boxShadow = 'none';
      }

      if (ph === 'reinforce' && isActive && totalReinf > 0) {
        refs.badge.textContent = `+${totalReinf}`;
        refs.badge.className =
          'absolute -top-1.5 -right-1.5 px-1.5 py-0.5 rounded-full bg-[#edd26f] text-slate-950 text-[10px] font-black leading-none shadow-md border border-black/40';
      } else if (isDone) {
        refs.badge.textContent = '✓';
        refs.badge.className =
          'absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-black flex items-center justify-center shadow-md';
      } else {
        refs.badge.className = 'hidden';
      }
    });

    // Prominent Cards Button with trade-ready highlight
    const cardCount = viewer?.hand?.length ?? viewer?.handCount ?? 0;
    this.cardsCountEl.textContent = String(cardCount);
    this.cardsBtn.setAttribute('aria-label', `Cartas (${cardCount})`);
    const canTradeNow =
      isMyTurn &&
      view.phase === 'reinforce' &&
      (cardCount >= MANDATORY_TRADE_HAND_SIZE || hasTradeableCardSet(viewer?.hand));
    this.cardsReadyBadge.classList.toggle('hidden', !canTradeNow);
    this.cardsBtn.className = canTradeNow
      ? 'war-dock-cards group relative shrink-0 w-[68px] h-14 sm:w-[84px] sm:h-[68px] rounded-md bg-gradient-to-b from-[#3c2d12] to-[#1a140a] border-2 border-[#edd26f] flex flex-col items-center justify-center gap-0.5 shadow-[0_2px_0_#7f5e24,0_8px_18px_rgba(0,0,0,0.65)] transition-all duration-200 cursor-pointer cards-ready-glow'
      : cardCount > 0
        ? 'war-dock-cards group relative shrink-0 w-[68px] h-14 sm:w-[84px] sm:h-[68px] rounded-md bg-gradient-to-b from-[#253142] to-[#141a23] hover:from-[#304056] hover:to-[#19222e] border-2 border-[#c4a259]/85 hover:border-[#edd26f] flex flex-col items-center justify-center gap-0.5 shadow-[0_2px_0_#5b451f,0_6px_14px_rgba(0,0,0,0.6)] transition-all duration-200 cursor-pointer'
        : 'war-dock-cards group relative shrink-0 w-[68px] h-14 sm:w-[84px] sm:h-[68px] rounded-md bg-gradient-to-b from-[#232b36] to-[#12171e] hover:from-[#2d3745] hover:to-[#181f28] border-2 border-slate-400/75 hover:border-[#edd26f] flex flex-col items-center justify-center gap-0.5 shadow-[0_2px_0_#334155,0_6px_14px_rgba(0,0,0,0.55)] transition-all duration-200 cursor-pointer';

    // Large high-visibility Continent Bonus popup card (must be placed FIRST before free troops unlock).
    const bonusEntries = (
      Object.entries(view.reinforcements.byContinent) as [ContinentId, number | undefined][]
    ).filter(([, amt]) => (amt ?? 0) > 0);
    const showBonusCard =
      isMyTurn && view.phase === 'reinforce' && totalContinentBonus > 0 && bonusEntries.length > 0;
    const bonusCardKey = showBonusCard
      ? `${view.reinforcements.free}|${bonusEntries.map(([c, a]) => `${c}:${a}`).join(',')}`
      : 'hidden';
    if (bonusCardKey !== this.lastBonusCardKey) {
      this.lastBonusCardKey = bonusCardKey;
      if (!showBonusCard) {
        this.continentBonusCard.classList.add('hidden');
        clearChildren(this.continentBonusCard);
      } else {
        clearChildren(this.continentBonusCard);
        this.continentBonusCard.append(
          el('div', {
            className:
              'text-xs sm:text-sm font-black uppercase tracking-[0.14em] text-[#edd26f]',
            text: `★ Bônus de Continente (+${totalContinentBonus}) — Posicione Primeiro`,
          }),
          el(
            'div',
            { className: 'flex flex-wrap items-center justify-center gap-2' },
            ...bonusEntries.map(([cid, amt]) =>
              el('span', {
                className:
                  'px-3 py-1 rounded-full bg-slate-900 border-2 text-xs sm:text-sm font-extrabold text-white shadow',
                style: { borderColor: CONTINENT_BORDER_COLORS[cid] },
                text: `${CLASSIC_BOARD_INDEX.continentsById[cid].name}: +${amt}`,
              })
            )
          ),
          el('div', {
            className: 'text-[11px] text-amber-100/90 font-medium',
            text:
              view.reinforcements.free > 0
                ? `Suas +${view.reinforcements.free} tropa(s) livre(s) serão liberadas logo após alocar os bônus.`
                : 'Aloque nos territórios destacados no mapa.',
          })
        );
        this.continentBonusCard.classList.remove('hidden');
      }
    }

    // Reinforcement pools & fortify mode badge inside the horizontal dock (memoized).
    const poolsKey = `${view.phase}|${view.reinforcements.free}|${bonusEntries.map(([c, a]) => `${c}:${a}`).join(',')}|${view.rules.fortifyMode}`;
    if (poolsKey !== this.lastPoolsKey) {
      this.lastPoolsKey = poolsKey;
      clearChildren(this.poolsBox);
      if (view.phase === 'reinforce') {
        const freeLocked = totalContinentBonus > 0;
        this.poolsBox.append(
          el('span', {
            className: freeLocked
              ? 'px-2 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300 font-semibold'
              : 'px-2 py-0.5 rounded-full bg-[#c4a259] text-slate-950 font-extrabold',
            text: freeLocked
              ? `🔒 Livre: +${view.reinforcements.free} (aguardando bônus)`
              : `Livre: +${view.reinforcements.free}`,
          })
        );
        for (const [cid, amt] of bonusEntries) {
          this.poolsBox.append(
            el('span', {
              className: 'px-2 py-0.5 rounded-full bg-slate-800 border-2 font-extrabold text-white',
              style: { borderColor: CONTINENT_BORDER_COLORS[cid] },
              text: `${CLASSIC_BOARD_INDEX.continentsById[cid].name}: +${amt}`,
            })
          );
        }
      } else if (view.phase === 'fortify') {
        this.poolsBox.append(
          el('span', {
            className:
              'px-2 py-0.5 rounded-full bg-cyan-950 border border-cyan-500/40 text-cyan-200 font-semibold',
            text: FORTIFY_MODE_LABELS[view.rules.fortifyMode],
          })
        );
      }
    }

    this.deployRow.classList.toggle('hidden', !(view.phase === 'reinforce' && isMyTurn));
    this.undoBtn.disabled = !view.rules.allowReinforceUndo || view.reinforceHistory.length === 0;

    const isGameOver = view.phase === 'gameOver' || view.winner !== null;
    const winnerName = view.winner
      ? (view.players.find((p) => p.id === view.winner?.playerId)?.name ?? 'Vencedor')
      : null;

    // Horizontal Action CTA Button (never show "Troque 3 cartas!" to other players).
    if (isGameOver) {
      this.nextBtn.textContent = '🏆 Ver Resultado';
      this.nextBtn.className =
        'war-dock-next-btn btn-tactical-sheen flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-gradient-to-r from-[#edd26f] via-amber-400 to-emerald-400 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm shadow-lg whitespace-nowrap transition-all cursor-pointer';
      this.nextBtn.disabled = false;
    } else if (view.phase === 'reinforce') {
      const mustTrade =
        isMyTurn && (active?.hand?.length ?? active?.handCount ?? 0) >= MANDATORY_TRADE_HAND_SIZE;
      this.nextBtn.textContent = !isMyTurn
        ? 'Aguarde sua vez'
        : mustTrade
          ? 'Troque 3 cartas!'
          : totalContinentBonus > 0
            ? `Aloque Bônus +${totalContinentBonus}`
            : totalReinf > 0
              ? `Aloque +${totalReinf}`
              : view.round === 1 && view.rules.firstRoundNoAttack
                ? 'Encerrar Turno ✓'
                : 'Ataque ⚔️ →';
      this.nextBtn.className =
        'war-dock-next-btn btn-tactical-sheen flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-35 text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg whitespace-nowrap transition-all';
      this.nextBtn.disabled = !isMyTurn || mustTrade || totalReinf > 0;
    } else if (view.phase === 'attack') {
      this.nextBtn.textContent =
        view.round === 1 && view.rules.firstRoundNoFortify
          ? 'Encerrar Turno ✓'
          : 'Remanejar 🔄 →';
      this.nextBtn.className =
        'war-dock-next-btn btn-tactical-sheen flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-gradient-to-r from-red-600 to-amber-600 hover:from-red-500 hover:to-amber-500 disabled:opacity-35 text-white font-extrabold text-xs sm:text-sm shadow-lg whitespace-nowrap transition-all';
      this.nextBtn.disabled = !isMyTurn || view.pendingOccupation !== null;
    } else if (view.phase === 'fortify') {
      this.nextBtn.textContent = 'Encerrar Turno ✓';
      this.nextBtn.className =
        'war-dock-next-btn btn-tactical-sheen flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-35 text-slate-950 font-extrabold text-xs sm:text-sm shadow-lg whitespace-nowrap transition-all';
      this.nextBtn.disabled = !isMyTurn;
    } else {
      this.nextBtn.textContent = PHASE_TITLES.gameOver;
      this.nextBtn.className =
        'war-dock-next-btn flex-1 self-stretch px-4 sm:px-5 py-2 rounded-lg bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm opacity-60 whitespace-nowrap';
      this.nextBtn.disabled = true;
    }

    // Bottom status bar (active player & turn state)
    if (isGameOver) {
      this.dockStatusText.textContent = `🏆 ${winnerName ?? 'PARTIDA'} — FIM DE JOGO`;
    } else if (!isMyTurn && viewer && !viewer.alive) {
      this.dockStatusText.textContent = viewer.surrendered
        ? 'VOCÊ SE RENDEU (OBSERVANDO)'
        : 'ELIMINADO (OBSERVANDO)';
    } else if (!isMyTurn) {
      this.dockStatusText.textContent = 'AGUARDE SUA VEZ';
    } else if (view.pendingOccupation) {
      this.dockStatusText.textContent = 'CONFIRME A OCUPAÇÃO';
    } else if (view.phase === 'reinforce') {
      this.dockStatusText.textContent =
        totalReinf > 0 ? `POSICIONE +${totalReinf} TROPA(S)` : 'AVANCE PARA A PRÓXIMA FASE';
    } else if (view.phase === 'attack') {
      this.dockStatusText.textContent = selectedId
        ? 'ESCOLHA UM ALVO INIMIGO'
        : 'SELECIONE TERRITÓRIO (2+)';
    } else if (view.phase === 'fortify') {
      this.dockStatusText.textContent = selectedId
        ? 'ESCOLHA O DESTINO'
        : 'REMANEJE OU ENCERRE';
    } else {
      this.dockStatusText.textContent = 'FIM DE JOGO';
    }

    // Top map floating banner
    this.bannerEl.className = isGameOver
      ? 'war-top-banner pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full bg-emerald-950/92 border border-[#edd26f]/85 px-3 sm:px-4 py-1 text-center text-[11px] sm:text-xs font-extrabold text-[#edd26f] shadow-lg backdrop-blur-sm transition-colors duration-300'
      : isAttackPhase
        ? 'war-top-banner pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full bg-[#240e0e]/92 border border-red-500/70 px-3 sm:px-4 py-1 text-center text-[11px] sm:text-xs font-semibold text-red-100 shadow-lg backdrop-blur-sm transition-colors duration-300'
        : view.phase === 'fortify'
          ? 'war-top-banner pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full bg-[#09202a]/92 border border-cyan-400/65 px-3 sm:px-4 py-1 text-center text-[11px] sm:text-xs font-semibold text-cyan-100 shadow-lg backdrop-blur-sm transition-colors duration-300'
          : 'war-top-banner pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 max-w-[92%] rounded-full bg-[#14120c]/92 border border-[#c4a259]/55 px-3 sm:px-4 py-1 text-center text-[11px] sm:text-xs font-semibold text-amber-100 shadow-lg backdrop-blur-sm transition-colors duration-300';

    if (isGameOver) {
      this.bannerEl.textContent = `🏆 ${winnerName ?? 'Vencedor'} venceu a partida!`;
    } else if (!isMyTurn && viewer && !viewer.alive) {
      this.bannerEl.textContent = viewer.surrendered
        ? '🏳️ Você se rendeu — observando o restante da partida.'
        : '💀 Você foi eliminado — observando o restante da partida.';
    } else if (!isMyTurn) {
      this.bannerEl.textContent =
        active?.kind === 'bot'
          ? `🤖 ${active.name} está jogando...`
          : `⏳ Aguardando jogada de ${active?.name ?? '—'}...`;
    } else if (view.pendingOccupation) {
      this.bannerEl.textContent = 'Confirme a ocupação do território conquistado!';
    } else if (view.phase === 'reinforce') {
      this.bannerEl.textContent =
        totalReinf > 0
          ? `Clique nos seus territórios para posicionar +${totalReinf} tropa(s) (Shift=+5).`
          : 'Reforços concluídos! Avance de fase.';
    } else if (view.phase === 'attack') {
      this.bannerEl.textContent = selectedId
        ? `Atacando de ${CLASSIC_BOARD_INDEX.territoriesById[selectedId].name}: clique em um inimigo destacado.`
        : 'Selecione um território seu (2+ tropas) para atacar.';
    } else if (view.phase === 'fortify') {
      this.bannerEl.textContent = selectedId
        ? `Remanejando de ${CLASSIC_BOARD_INDEX.territoriesById[selectedId].name}: clique em um destino destacado.`
        : 'Selecione um território seu para remanejar tropas, ou encerre o turno.';
    }

    // Interactive continent buffs spotlight buttons (memoized to prevent unnecessary DOM churn).
    const contOwnedCounts = CLASSIC_BOARD.continents.map((cont) => {
      const members = CLASSIC_BOARD_INDEX.territoriesByContinent[cont.id];
      const owned = viewer
        ? members.filter((id) => view.territories[id].ownerId === viewer.id).length
        : 0;
      return `${cont.id}:${owned}`;
    });
    const legendKey = `${viewer?.id ?? 'none'}|${focusedContinentId ?? 'none'}|${contOwnedCounts.join(',')}`;
    if (legendKey !== this.lastLegendKey) {
      this.lastLegendKey = legendKey;
      clearChildren(this.legendEl);
      this.legendEl.append(
        el('div', {
          className:
            'text-[9px] font-black uppercase tracking-[0.14em] text-[#edd26f] pb-0.5 border-b border-slate-700/70',
          text: focusedContinentId ? 'Continentes (clique p/ sair)' : 'Continentes • focar',
        })
      );
      for (const cont of CLASSIC_BOARD.continents) {
        const members = CLASSIC_BOARD_INDEX.territoriesByContinent[cont.id];
        const owned = viewer
          ? members.filter((id) => view.territories[id].ownerId === viewer.id).length
          : 0;
        const complete = owned === members.length;
        const isFocused = focusedContinentId === cont.id;
        const btn = el(
          'button',
          {
            type: 'button',
            className: `w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg border text-left transition cursor-pointer ${
              isFocused
                ? 'bg-[#1f3448] border-[#edd26f] ring-1 ring-[#edd26f]/80 text-white shadow'
                : 'bg-[#081523]/70 hover:bg-[#11263b] border-slate-700/70 hover:border-slate-500 text-slate-200'
            } ${complete ? 'font-bold text-white' : ''}`,
            on: { click: () => this.actions.onToggleContinentFocus(cont.id) },
          },
          el(
            'span',
            { className: 'inline-flex items-center gap-1.5 min-w-0' },
            el('span', {
              className: 'w-2.5 h-2.5 rounded-full shrink-0 border border-black/45',
              style: { backgroundColor: CONTINENT_BORDER_COLORS[cont.id] },
            }),
            el('span', { className: 'truncate', text: cont.name })
          ),
          el('span', {
            className: 'shrink-0 font-mono text-[10px] text-amber-200 font-bold',
            text: `${viewer ? `${owned}/${members.length} ` : ''}+${cont.bonus}${isFocused ? ' ✕' : ''}`,
          })
        );
        this.legendEl.appendChild(btn);
      }
    }

    // Players list (memoized so hover/selection ticks never flicker the sidebar).
    const playersRows = view.players.map((p) => {
      const owned = Object.values(view.territories).filter((t) => t.ownerId === p.id);
      const totalArmies = owned.reduce((s, t) => s + t.armies, 0);
      const pres = presence.find((x) => x.seatId === p.id);
      const isOnline = p.kind === 'bot' || (pres?.connected ?? true);
      return { p, ownedCount: owned.length, totalArmies, isOnline };
    });
    const playersKey = `${view.currentPlayerIndex}|${this.colorblindMode}|${playersRows
      .map((r) => `${r.p.id}:${r.p.name}:${r.p.alive}:${r.p.surrendered}:${r.p.handCount}:${r.ownedCount}:${r.totalArmies}:${r.isOnline}`)
      .join(',')}`;
    if (playersKey !== this.lastPlayersKey) {
      this.lastPlayersKey = playersKey;
      clearChildren(this.playersList);
      playersRows.forEach(({ p, ownedCount, totalArmies, isOnline }, idx) => {
        const pal = ARMY_PALETTE[p.color];
        const isCur = idx === view.currentPlayerIndex;

        this.playersList.appendChild(
          el(
            'div',
            {
              className: `flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                isCur ? 'bg-[#1a2b3d] border-[#c4a259]/70' : 'bg-[#08121c] border-slate-800'
              } ${p.alive ? '' : p.surrendered ? 'opacity-60' : 'opacity-40 line-through'}`,
            },
            el(
              'div',
              { className: 'flex items-center gap-2 min-w-0' },
              el('span', {
                className:
                  'w-4 h-4 rounded-full border border-white/40 shrink-0 flex items-center justify-center text-[9px] font-bold',
                style: { backgroundColor: pal.fill, color: pal.text },
                text: this.colorblindMode ? pal.symbol : '',
              }),
              el(
                'div',
                { className: 'min-w-0' },
                el(
                  'div',
                  { className: 'flex items-center gap-1 min-w-0' },
                  el('span', {
                    className: `font-semibold text-white truncate leading-tight ${p.surrendered ? 'line-through' : ''}`,
                    text: p.name,
                  }),
                  p.surrendered
                    ? el('span', {
                        className:
                          'shrink-0 px-1 py-0.5 rounded bg-amber-950/90 border border-amber-500/45 text-[8px] font-bold text-amber-200 leading-none',
                        text: '🏳️ Rendeu-se',
                      })
                    : null
                ),
                el('div', {
                  className: 'text-[9px] font-medium truncate leading-tight',
                  style: { color: pal.emblem },
                  text: `Império ${pal.empire} • ${pal.emperor}`,
                })
              ),
              !isOnline
                ? el('span', { className: 'text-[10px] text-amber-400', title: 'Desconectado', text: '○' })
                : null
            ),
            el(
              'div',
              { className: 'flex items-center gap-2 text-[11px] text-slate-300 shrink-0' },
              el('span', { title: 'Territórios', text: `🗺${ownedCount}` }),
              el('span', { title: 'Tropas', text: `⚔${totalArmies}` }),
              el('span', { title: 'Cartas', text: `🃏${p.handCount}` })
            )
          )
        );
      });
    }
  }

  private setDeployAmount(amt: number): void {
    this.deployAmount = amt;
    for (const [key, btn] of Object.entries(this.deployButtons)) {
      const active = Number(key) === amt;
      btn.className = active
        ? 'war-dock-deploy-btn flex-1 px-2.5 py-1 rounded font-extrabold text-[11px] sm:text-xs bg-[#c4a259] text-slate-950 transition'
        : 'war-dock-deploy-btn flex-1 px-2.5 py-1 rounded font-bold text-[11px] sm:text-xs bg-slate-800 text-slate-300 hover:bg-slate-700 transition';
    }
  }

  private renderObjectivesCatalog(view: PlayerView): void {
    clearChildren(this.objectivesPane);
    const groups = buildObjectivesCatalogGroups(view);
    const totalCount = groups.reduce((sum, g) => sum + g.items.length, 0);
    const isDomination = view.rules.victoryMode === 'domination';

    const statusBadgeMeta: Readonly<
      Record<ObjectiveDestroyStatus, { readonly label: string; readonly className: string }>
    > = {
      active: {
        label: tr('Em campo', 'In play'),
        className: 'bg-emerald-950/90 border border-emerald-500/45 text-emerald-300',
      },
      eliminated: {
        label: tr('Eliminado', 'Eliminated'),
        className: 'bg-red-950/85 border border-red-500/40 text-red-300',
      },
      surrendered: {
        label: tr('Rendeu-se', 'Surrendered'),
        className: 'bg-amber-950/85 border border-amber-500/40 text-amber-200',
      },
      absent: {
        label: tr('Fora da sala', 'Not in match'),
        className: 'bg-slate-900 border border-slate-700 text-slate-400',
      },
    };

    this.objectivesPane.append(
      el(
        'div',
        {
          className:
            'rounded-lg bg-[#0a1826] border border-[#c4a259]/45 px-2.5 py-2 space-y-1',
        },
        el(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          el('span', {
            className: 'text-[10px] font-black uppercase tracking-wider text-[#edd26f]',
            text: tr('Todos os Objetivos', 'All Objectives'),
          }),
          el('span', {
            className:
              'px-1.5 py-0.5 rounded-full bg-[#c4a259]/20 border border-[#c4a259]/45 text-[9px] font-bold text-[#edd26f]',
            text: String(totalCount),
          })
        ),
        el('div', {
          className: 'text-[10px] text-slate-300 leading-snug',
          text: isDomination
            ? tr(
                'Modo ativo: Dominação Total. Os objetivos secretos abaixo ficam listados como referência.',
                'Active mode: Total Domination. Secret objectives below are listed for reference.'
              )
            : tr(
                'Modo ativo: Objetivo Secreto. As missões individuais permanecem confidenciais.',
                'Active mode: Secret Objective. Individual missions remain confidential.'
              ),
        })
      )
    );

    for (const group of groups) {
      const groupEl = el(
        'div',
        { className: 'space-y-1' },
        el(
          'div',
          { className: 'flex items-baseline justify-between gap-2 pt-1' },
          el('span', {
            className: 'text-[10px] font-black uppercase tracking-wider text-[#edd26f]',
            text: group.title,
          }),
          el('span', {
            className: 'text-[9px] font-mono text-slate-400 shrink-0',
            text: String(group.items.length),
          })
        ),
        el('div', {
          className: 'text-[9px] text-slate-400 leading-tight',
          text: group.subtitle,
        })
      );

      for (const item of group.items) {
        const pal = item.targetColor ? ARMY_PALETTE[item.targetColor] : null;
        const badge = item.destroyStatus ? statusBadgeMeta[item.destroyStatus] : null;
        const isDimmed = item.destroyStatus === 'absent';

        groupEl.append(
          el(
            'div',
            {
              className: `rounded-lg bg-[#08121c] border border-slate-800/85 px-2.5 py-1.5 space-y-1 ${
                isDimmed ? 'opacity-55' : ''
              }`,
            },
            pal || badge
              ? el(
                  'div',
                  { className: 'flex items-center justify-between gap-1.5' },
                  pal
                    ? el(
                        'div',
                        { className: 'flex items-center gap-1.5 min-w-0' },
                        el('span', {
                          className: 'w-2.5 h-2.5 rounded-full border border-white/50 shrink-0',
                          style: { backgroundColor: pal.fill },
                        }),
                        el('span', {
                          className: 'text-[10px] font-bold truncate',
                          style: { color: pal.emblem },
                          text: `${pal.empire} (${pal.emperor})`,
                        })
                      )
                    : el('span'),
                  badge
                    ? el('span', {
                        className: `shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold leading-none ${badge.className}`,
                        text: badge.label,
                      })
                    : null
                )
              : null,
            el('div', {
              className: 'text-[10.5px] text-slate-200 leading-snug break-words',
              text: item.text,
            })
          )
        );
      }

      this.objectivesPane.append(groupEl);
    }
  }

  private switchTab(tab: 'log' | 'chat' | 'objectives'): void {
    this.activeTab = tab;
    this.logList.classList.toggle('hidden', tab !== 'log');
    this.chatPane.classList.toggle('hidden', tab !== 'chat');
    this.objectivesPane.classList.toggle('hidden', tab !== 'objectives');
    this.tabLogBtn.className =
      tab === 'log'
        ? 'flex-1 px-1.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer'
        : 'flex-1 px-1.5 py-1.5 rounded-lg bg-[#08121c] text-slate-400 hover:text-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer';
    this.tabChatBtn.className =
      tab === 'chat'
        ? 'flex-1 px-1.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer'
        : 'flex-1 px-1.5 py-1.5 rounded-lg bg-[#08121c] text-slate-400 hover:text-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer';
    this.tabObjectivesBtn.className =
      tab === 'objectives'
        ? 'flex-1 px-1.5 py-1.5 rounded-lg bg-[#c4a259]/25 border border-[#c4a259]/55 text-[#edd26f] text-[11px] font-bold whitespace-nowrap cursor-pointer'
        : 'flex-1 px-1.5 py-1.5 rounded-lg bg-[#08121c] text-slate-400 hover:text-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer';
    if (tab === 'chat') {
      this.chatUnreadDot.classList.add('hidden');
      this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    }
  }
}
