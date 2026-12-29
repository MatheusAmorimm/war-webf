import type { AccountState } from '@/application/ports/account-port';
import type { SavedGuestRoom } from './hub-view';
import type { AccountModalTab } from '@/presentation/components/account-modal';
import type { BotDifficulty } from '@/application/bots/bot-strategy';
import {
  MAX_PLAYER_NAME_LENGTH,
  MAX_ROOM_CODE_LENGTH,
  type LobbyState,
} from '@/application/protocol/messages';
import type { PlayerId } from '@/domain/model/ids';
import {
  ARMY_COLORS,
  DEFAULT_GAME_RULES,
  type ArmyColor,
  type GameRules,
  type OccupationMaxMode,
  type VictoryMode,
} from '@/domain/model/rules';
import {
  BOT_DIFFICULTY_LABELS,
  FORTIFY_MODE_LABELS,
  OCCUPATION_MAX_LABELS,
  VICTORY_MODE_LABELS,
} from '@/presentation/i18n/pt-BR';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { clearChildren, el } from '@/presentation/ui/dom';

export interface LocalPlayerConfig {
  name: string;
  color: ArmyColor;
  kind: 'human' | 'bot';
  botDifficulty: BotDifficulty;
}

export interface LobbyViewActions {
  onCreateOnline(params: { name: string; color: ArmyColor; rules: Partial<GameRules> }): void;
  onJoinOnline(params: {
    roomCode: string;
    name: string;
    color: ArmyColor;
    spectate: boolean;
  }): void;
  onResumeSaved(roomCode: string): void;
  onReconnectGuest(room: SavedGuestRoom): void;
  onDismissGuestReconnect(): void;
  onStartLocal(params: { players: readonly LocalPlayerConfig[]; rules: Partial<GameRules> }): void;
  onCopyCode(code: string): void;
  onCopyInviteLink(code: string): void;
  onUpdateName(name: string): void;
  onSetReady(ready: boolean): void;
  onSelectColor(color: ArmyColor): void;
  onOpenEmpireSelect(): void;
  onBackToGathering(): void;
  onUpdateRules(rules: Partial<GameRules>): void;
  onAddBot(difficulty: BotDifficulty): void;
  onRemoveBot(botId: PlayerId): void;
  onStartOnline(): void;
  onLeaveOnline(): void;
  onOpenAccount(tab: AccountModalTab): void;
  onRespondFriendRequest(friendshipId: string, accept: boolean): void;
  onJoinInvite(roomCode: string): void;
  onDismissInvite(inviteId: string): void;
  onBackToHub(): void;
}

type LobbyPanel = 'menu' | 'create' | 'join' | 'waiting' | 'local';

function sanitizeInputName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, MAX_PLAYER_NAME_LENGTH);
}

function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_ROOM_CODE_LENGTH);
}

export class LobbyView {
  readonly element: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly actions: LobbyViewActions;
  private readonly friendsBtn: HTMLButtonElement;
  private readonly bellBtn: HTMLButtonElement;
  private readonly bellBadge: HTMLElement;
  private readonly bellPopover: HTMLElement;
  private readonly bellList: HTMLElement;
  private accountState: AccountState | null = null;

  private panel: LobbyPanel = 'menu';
  private savedRoomCode: string | null = null;
  private savedGuestRoom: SavedGuestRoom | null = null;
  private waitingLobby: LobbyState | null = null;
  private mySeatId: PlayerId | null = null;
  private isHost = false;
  private busy = false;

  // Draft form states
  private playerName = 'Comandante';
  private roomCodeInput = '';
  private selectedColor: ArmyColor = 'blue';
  private joinAsSpectator = false;
  private draftRules: GameRules = { ...DEFAULT_GAME_RULES };
  private localPlayers: LocalPlayerConfig[] = [
    { name: 'Jogador 1', color: 'blue', kind: 'human', botDifficulty: 'normal' },
    { name: 'Bot Qin ShiHuang', color: 'red', kind: 'bot', botDifficulty: 'normal' },
    { name: 'Bot Solimão', color: 'green', kind: 'bot', botDifficulty: 'hard' },
  ];
  private botAddDifficulty: BotDifficulty = 'normal';
  private waitingNameDraft = '';
  private waitingNameDirty = false;

  constructor(actions: LobbyViewActions) {
    this.actions = actions;
    this.contentEl = el('div', { className: 'p-5 sm:p-7 space-y-5' });

    this.friendsBtn = el('button', {
      type: 'button',
      className:
        'px-3 py-1.5 rounded-lg bg-[#0b1824] hover:bg-[#13283d] border border-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer',
      text: '👥 Amigos',
      on: { click: () => actions.onOpenAccount('friends') },
    });

    this.bellBadge = el('span', {
      className:
        'hidden absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 border border-white/70 text-[10px] font-black text-white flex items-center justify-center shadow',
      text: '0',
    });
    this.bellList = el('div', { className: 'space-y-2 max-h-64 overflow-y-auto' });
    this.bellPopover = el(
      'div',
      {
        className:
          'hidden absolute top-full right-0 mt-2 z-50 w-72 rounded-xl border border-[#c4a259]/60 bg-[#0b1824]/98 p-3 shadow-2xl backdrop-blur-md space-y-2',
      },
      el(
        'div',
        { className: 'flex items-center justify-between border-b border-slate-700/80 pb-1.5' },
        el('span', {
          className: 'text-[10px] font-black uppercase tracking-[0.16em] text-[#edd26f]',
          text: '🔔 Notificações',
        }),
        el('button', {
          type: 'button',
          className: 'text-[11px] font-semibold text-sky-300 hover:text-sky-200 cursor-pointer',
          text: 'Ver Amigos',
          on: {
            click: () => {
              this.bellPopover.classList.add('hidden');
              actions.onOpenAccount('friends');
            },
          },
        })
      ),
      this.bellList
    );
    this.bellBtn = el(
      'button',
      {
        type: 'button',
        className:
          'relative px-2.5 py-1.5 rounded-lg bg-[#0b1824] hover:bg-[#13283d] border border-slate-700 text-xs text-slate-100 transition cursor-pointer',
        title: 'Notificações de amizade e convites',
        attrs: { 'aria-label': 'Notificações' },
        on: {
          click: (e) => {
            e.stopPropagation();
            this.bellPopover.classList.toggle('hidden');
          },
        },
      },
      el('span', { text: '🔔' }),
      this.bellBadge
    );
    const bellWrapper = el('div', { className: 'relative' }, this.bellBtn, this.bellPopover);
    document.addEventListener('pointerdown', (e) => {
      if (this.bellPopover.classList.contains('hidden')) return;
      if (e.target instanceof Node && bellWrapper.contains(e.target)) return;
      this.bellPopover.classList.add('hidden');
    });

    const header = el(
      'div',
      {
        className: 'tex-wood-bar px-6 py-4 border-b border-[#c4a259]/45 flex flex-wrap items-center justify-between gap-3',
      },
      el(
        'div',
        { className: 'flex items-center gap-3.5' },
        el('div', {
          className: 'w-11 h-11 rounded-xl bg-gradient-to-br from-[#c4a259] to-[#7f5e24] flex items-center justify-center text-[#16110c] font-extrabold text-2xl shadow-lg',
          text: 'W',
        }),
        el(
          'div',
          undefined,
          el('h1', { className: 'text-xl sm:text-2xl font-extrabold tracking-wider text-[#edd26f]', text: 'SALAS DE GUERRA' }),
          el('p', {
            className: 'text-xs text-slate-400',
            text: 'Tabuleiro 3D Natural Earth 50m • Regras Grow • Online & Local',
          })
        )
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        bellWrapper,
        this.friendsBtn,
        el('button', {
          type: 'button',
          className:
            'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-bold transition cursor-pointer',
          text: '← Hub',
          on: { click: () => actions.onBackToHub() },
        })
      )
    );

    const card = el(
      'div',
      {
        className: 'tex-gunmetal w-full max-w-4xl rounded-2xl border border-[#c4a259]/45 shadow-2xl overflow-hidden backdrop-blur-md',
      },
      header,
      this.contentEl
    );

    this.element = el(
      'div',
      {
        className: 'tex-warroom-bg h-full w-full overflow-y-auto flex items-center justify-center p-4',
      },
      card
    );

    this.render();
  }

  setSavedRoomCode(code: string | null): void {
    this.savedRoomCode = code;
    if (this.panel === 'menu') this.render();
  }

  setSavedGuestRoom(room: SavedGuestRoom | null): void {
    this.savedGuestRoom = room;
    if (this.panel === 'menu') this.render();
  }

  setAccountState(state: AccountState, pendingCount: number): void {
    this.accountState = state;
    if (state.profile && this.playerName === 'Comandante') {
      this.playerName = state.profile.displayName;
      if (this.panel === 'create' || this.panel === 'join') this.render();
    }
    this.friendsBtn.textContent = pendingCount > 0 ? `👥 Amigos (${pendingCount})` : '👥 Amigos';
    this.renderNotifications();
  }

  private renderNotifications(): void {
    clearChildren(this.bellList);
    const state = this.accountState;
    const incomingFriends =
      state?.friends.filter((f) => f.status === 'pending' && f.direction === 'incoming') ?? [];
    const invites = state?.invites ?? [];
    const total = incomingFriends.length + invites.length;

    if (total > 0) {
      this.bellBadge.textContent = String(total);
      this.bellBadge.classList.remove('hidden');
      this.bellBtn.classList.add('border-amber-400');
    } else {
      this.bellBadge.classList.add('hidden');
      this.bellBtn.classList.remove('border-amber-400');
    }

    if (total === 0) {
      this.bellList.append(
        el('div', { className: 'py-4 text-center text-xs text-slate-400', text: 'Nenhuma notificação.' })
      );
      return;
    }

    for (const inv of invites) {
      this.bellList.append(
        el(
          'div',
          { className: 'rounded-lg bg-sky-950/60 border border-sky-400/50 p-2 space-y-1.5' },
          el('div', { className: 'text-[11px] font-bold text-sky-100', text: `🎮 ${inv.fromDisplayName} convidou (${inv.roomCode})` }),
          el(
            'div',
            { className: 'flex gap-1.5' },
            el('button', {
              type: 'button',
              className: 'flex-1 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-[10px] font-extrabold cursor-pointer',
              text: 'Entrar',
              on: {
                click: () => {
                  this.bellPopover.classList.add('hidden');
                  this.actions.onJoinInvite(inv.roomCode);
                },
              },
            }),
            el('button', {
              type: 'button',
              className: 'px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer',
              text: 'Recusar',
              on: { click: () => this.actions.onDismissInvite(inv.id) },
            })
          )
        )
      );
    }

    for (const req of incomingFriends) {
      this.bellList.append(
        el(
          'div',
          { className: 'rounded-lg bg-[#08121c] border border-amber-500/45 p-2 space-y-1.5' },
          el('div', { className: 'text-[11px] font-bold text-amber-100', text: `👤 ${req.displayName} (@${req.username})` }),
          el(
            'div',
            { className: 'flex gap-1.5' },
            el('button', {
              type: 'button',
              className: 'flex-1 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-extrabold cursor-pointer',
              text: 'Aceitar',
              on: { click: () => this.actions.onRespondFriendRequest(req.friendshipId, true) },
            }),
            el('button', {
              type: 'button',
              className: 'px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer',
              text: 'Recusar',
              on: { click: () => this.actions.onRespondFriendRequest(req.friendshipId, false) },
            })
          )
        )
      );
    }
  }

  prefillJoinRoom(code: string): void {
    this.roomCodeInput = code.toUpperCase();
    this.panel = 'join';
    this.render();
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
    this.render();
  }

  showMenu(): void {
    this.panel = 'menu';
    this.waitingLobby = null;
    this.waitingNameDirty = false;
    this.busy = false;
    this.render();
  }

  updateWaitingLobby(lobby: LobbyState, mySeatId: PlayerId | null): void {
    this.waitingLobby = lobby;
    this.mySeatId = mySeatId;
    this.isHost = lobby.seats.some((s) => s.id === mySeatId && s.isHost);
    const me = lobby.seats.find((s) => s.id === mySeatId);
    if (me && !this.waitingNameDirty) {
      this.waitingNameDraft = me.name;
    }
    this.panel = 'waiting';
    this.busy = false;
    this.render();
  }

  private render(): void {
    clearChildren(this.contentEl);
    if (this.panel === 'menu') this.renderMenu();
    else if (this.panel === 'create') this.renderCreate();
    else if (this.panel === 'join') this.renderJoin();
    else if (this.panel === 'waiting') this.renderWaiting();
    else this.renderLocal();
  }

  private renderMenu(): void {
    const resumeBanner = this.savedRoomCode
      ? el(
          'div',
          {
            className: 'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#19150e] border border-[#c4a259]/55 p-3.5',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-amber-200',
            text: `Partida salva encontrada (Sala ${this.savedRoomCode}).`,
          }),
          el('button', {
            type: 'button',
            className: 'px-4 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-bold text-xs',
            text: 'Retomar Partida',
            on: { click: () => this.savedRoomCode && this.actions.onResumeSaved(this.savedRoomCode) },
          })
        )
      : null;

    const menuButton = (
      title: string,
      subtitle: string,
      accent: string,
      onClick: () => void
    ) =>
      el(
        'button',
        {
          type: 'button',
          className: `text-left p-5 rounded-xl bg-[#112030] hover:bg-[#172b40] border border-slate-700/80 ${accent} transition shadow-lg space-y-1.5`,
          on: { click: onClick },
        },
        el('h2', { className: 'text-lg font-bold text-white', text: title }),
        el('p', { className: 'text-xs text-slate-400 leading-relaxed', text: subtitle })
      );

    const guestReconnectBanner =
      this.savedGuestRoom && this.savedGuestRoom.roomCode !== this.savedRoomCode
        ? (() => {
            const guestRoom = this.savedGuestRoom;
            return el(
              'div',
              {
                className:
                  'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-950/60 border border-sky-400/60 p-3.5',
              },
              el('div', {
                className: 'text-xs sm:text-sm text-sky-100',
                text: `🔄 Partida online recente (Sala ${guestRoom.roomCode} • ${guestRoom.playerName}).`,
              }),
              el(
                'div',
                { className: 'flex items-center gap-2' },
                el('button', {
                  type: 'button',
                  className:
                    'px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer',
                  text: 'Reconectar',
                  on: { click: () => this.actions.onReconnectGuest(guestRoom) },
                }),
                el('button', {
                  type: 'button',
                  className:
                    'px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer',
                  text: 'Descartar',
                  on: { click: () => this.actions.onDismissGuestReconnect() },
                })
              )
            );
          })()
        : null;

    this.contentEl.append(
      resumeBanner ?? '',
      guestReconnectBanner ?? '',
      el(
        'div',
        { className: 'grid grid-cols-1 md:grid-cols-3 gap-4' },
        menuButton(
          'Criar Sala Online',
          'Gere um link de convite e configure as regras para jogar com amigos.',
          'hover:border-[#c4a259]',
          () => {
            this.panel = 'create';
            this.render();
          }
        ),
        menuButton(
          'Entrar na Sala',
          'Digite o código de 6 caracteres ou abra o link enviado pelo anfitrião.',
          'hover:border-sky-400',
          () => {
            this.panel = 'join';
            this.render();
          }
        ),
        menuButton(
          'Modo Local / vs IA',
          'Jogue contra bots inteligentes ou revezando no mesmo computador.',
          'hover:border-emerald-400',
          () => {
            this.panel = 'local';
            this.render();
          }
        )
      ),
      el(
        'div',
        { className: 'rounded-xl bg-[#08121c] border border-slate-800 px-4 py-3 text-xs text-slate-400 flex flex-wrap justify-between gap-2' },
        el('span', { text: '★ 8 Impérios históricos • Figuras de cartas aleatórias a cada partida • Remanejamento configurável' }),
        el('span', { className: 'text-[#edd26f] font-semibold', text: 'Mapa 3D Natural Earth' })
      )
    );
  }

  private renderBackHeader(title: string): HTMLElement {
    return el(
      'div',
      { className: 'flex items-center justify-between' },
      el('h2', { className: 'text-xl font-bold text-[#edd26f]', text: title }),
      el('button', {
        type: 'button',
        className: 'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200',
        text: '← Voltar',
        on: {
          click: () => {
            this.panel = 'menu';
            this.render();
          },
        },
      })
    );
  }

  private renderEmpirePicker(
    selected: ArmyColor,
    onPick: (color: ArmyColor) => void,
    takenByOtherHuman?: ReadonlyMap<ArmyColor, string>,
    takenByBot?: ReadonlyMap<ArmyColor, string>
  ): HTMLElement {
    return el(
      'div',
      { className: 'grid grid-cols-2 sm:grid-cols-4 gap-2.5' },
      ...ARMY_COLORS.map((color) => {
        const pal = ARMY_PALETTE[color];
        const active = selected === color;
        const humanOwner = takenByOtherHuman?.get(color) ?? null;
        const botOwner = takenByBot?.get(color) ?? null;
        const blocked = humanOwner !== null;
        return el(
          'button',
          {
            type: 'button',
            disabled: blocked,
            className: `flex flex-col items-start gap-1 p-2.5 rounded-xl border text-left transition ${
              blocked
                ? 'border-slate-800 bg-[#050c14] opacity-45 cursor-not-allowed'
                : active
                  ? 'border-[#edd26f] bg-[#1a293a] ring-2 ring-[#edd26f]/70 shadow-lg cursor-pointer'
                  : 'border-slate-700 bg-[#08121c] hover:border-slate-500 hover:bg-[#0d1c2c] cursor-pointer'
            }`,
            on: { click: () => !blocked && onPick(color) },
          },
          el(
            'div',
            { className: 'w-full flex items-center justify-between gap-2' },
            el('span', {
              className: 'w-5 h-5 rounded-full border border-white/50 shadow shrink-0 flex items-center justify-center text-[10px] font-bold',
              style: { backgroundColor: pal.fill, color: pal.text },
              text: pal.symbol,
            }),
            el('span', {
              className: 'text-[10px] font-bold uppercase tracking-wider truncate',
              style: { color: pal.emblem },
              text: active ? 'SEU' : pal.label,
            })
          ),
          el('div', {
            className: 'text-xs font-extrabold text-white leading-tight truncate w-full',
            text: pal.emperor,
          }),
          el('div', {
            className: 'text-[10px] font-medium text-slate-400 leading-tight truncate w-full',
            text: `Império ${pal.empire}`,
          }),
          humanOwner
            ? el('div', {
                className: 'text-[9px] font-bold text-red-300 truncate w-full',
                text: `Em uso: ${humanOwner}`,
              })
            : botOwner
              ? el('div', {
                  className: 'text-[9px] font-medium text-indigo-300 truncate w-full',
                  text: `Bot (troca auto)`,
                })
              : null
        );
      })
    );
  }

  private renderRulesFields(): HTMLElement {
    const selectStyle =
      'w-full px-3 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-white text-xs focus:outline-none focus:border-[#c4a259]';

    return el(
      'div',
      { className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 rounded-xl bg-[#08121c]/70 border border-slate-800 p-3.5' },
      el(
        'label',
        { className: 'space-y-1' },
        el('span', { className: 'block text-[11px] font-semibold text-slate-300', text: 'Modo de Vitória' }),
        el(
          'select',
          {
            className: selectStyle,
            value: this.draftRules.victoryMode,
            on: {
              change: (e) => {
                this.draftRules = {
                  ...this.draftRules,
                  victoryMode: (e.target as HTMLSelectElement).value as VictoryMode,
                };
              },
            },
          },
          el('option', { value: 'objective', text: VICTORY_MODE_LABELS.objective }),
          el('option', { value: 'domination', text: VICTORY_MODE_LABELS.domination })
        )
      ),
      el(
        'div',
        { className: 'space-y-1' },
        el('span', { className: 'block text-[11px] font-semibold text-slate-300', text: 'Remanejamento (RN-40)' }),
        el('div', {
          className: 'w-full px-3 py-2 rounded-lg bg-[#0b1824] border border-cyan-500/35 text-cyan-200 text-xs font-semibold',
          text: FORTIFY_MODE_LABELS.adjacentOnce,
        })
      ),
      el(
        'label',
        { className: 'space-y-1' },
        el('span', { className: 'block text-[11px] font-semibold text-slate-300', text: 'Ocupação máxima (RN-34)' }),
        el(
          'select',
          {
            className: selectStyle,
            value: this.draftRules.occupationMax,
            on: {
              change: (e) => {
                this.draftRules = {
                  ...this.draftRules,
                  occupationMax: (e.target as HTMLSelectElement).value as OccupationMaxMode,
                };
              },
            },
          },
          el('option', { value: 'diceUsed', text: OCCUPATION_MAX_LABELS.diceUsed }),
          el('option', { value: 'allButOne', text: OCCUPATION_MAX_LABELS.allButOne })
        )
      ),
      el(
        'label',
        { className: 'space-y-1' },
        el('span', { className: 'block text-[11px] font-semibold text-slate-300', text: 'Tempo por turno (RN-71)' }),
        el(
          'select',
          {
            className: selectStyle,
            value: this.draftRules.turnTimeLimitSec === null ? 'none' : String(this.draftRules.turnTimeLimitSec),
            on: {
              change: (e) => {
                const raw = (e.target as HTMLSelectElement).value;
                this.draftRules = {
                  ...this.draftRules,
                  turnTimeLimitSec: raw === 'none' ? null : Number(raw),
                };
              },
            },
          },
          el('option', { value: 'none', text: 'Sem limite' }),
          el('option', { value: '60', text: '60 segundos' }),
          el('option', { value: '90', text: '90 segundos' }),
          el('option', { value: '120', text: '2 minutos' }),
          el('option', { value: '180', text: '3 minutos' })
        )
      ),
      el(
        'label',
        { className: 'flex items-center gap-2 text-xs text-slate-300 pt-1' },
        el('input', {
          type: 'checkbox',
          checked: this.draftRules.firstRoundNoAttack,
          className: 'accent-[#c4a259]',
          on: {
            change: (e) => {
              this.draftRules = {
                ...this.draftRules,
                firstRoundNoAttack: (e.target as HTMLInputElement).checked,
              };
            },
          },
        }),
        '1ª rodada sem ataque'
      ),
      el(
        'label',
        { className: 'flex items-center gap-2 text-xs text-slate-300 pt-1' },
        el('input', {
          type: 'checkbox',
          checked: this.draftRules.continentBonusRestricted,
          className: 'accent-[#c4a259]',
          on: {
            change: (e) => {
              this.draftRules = {
                ...this.draftRules,
                continentBonusRestricted: (e.target as HTMLInputElement).checked,
              };
            },
          },
        }),
        'Bônus continente restrito'
      ),
      el(
        'label',
        { className: 'flex items-center gap-2 text-xs text-slate-300 pt-1' },
        el('input', {
          type: 'checkbox',
          checked: this.draftRules.occupiedArmiesCanFortify,
          className: 'accent-[#c4a259]',
          on: {
            change: (e) => {
              this.draftRules = {
                ...this.draftRules,
                occupiedArmiesCanFortify: (e.target as HTMLInputElement).checked,
              };
            },
          },
        }),
        'Ocupadas podem remanejar'
      )
    );
  }

  private renderCreate(): void {
    const countEl = el('span', {
      className: 'text-[10px] font-mono text-slate-400',
      text: `${this.playerName.length}/${MAX_PLAYER_NAME_LENGTH}`,
    });
    this.contentEl.append(
      this.renderBackHeader('Criar Sala Online'),
      el(
        'div',
        { className: 'space-y-4' },
        el(
          'label',
          { className: 'block space-y-1.5' },
          el(
            'div',
            { className: 'flex items-center justify-between' },
            el('span', { className: 'text-xs font-semibold text-slate-300', text: 'Seu Nome de Comandante' }),
            countEl
          ),
          el('input', {
            type: 'text',
            maxLength: MAX_PLAYER_NAME_LENGTH,
            value: this.playerName,
            placeholder: 'Ex: General Silva',
            className: 'w-full px-3.5 py-2.5 rounded-lg bg-[#08121c] border border-slate-700 text-white text-sm focus:outline-none focus:border-[#c4a259]',
            on: {
              input: (e) => {
                const input = e.target as HTMLInputElement;
                const clean = sanitizeInputName(input.value);
                if (input.value !== clean) input.value = clean;
                this.playerName = clean;
                countEl.textContent = `${clean.length}/${MAX_PLAYER_NAME_LENGTH}`;
              },
            },
          })
        ),
        this.renderRulesFields(),
        el('div', {
          className: 'rounded-lg bg-[#0b1824] border border-slate-800 px-3.5 py-2 text-[11px] text-slate-400',
          text: 'Você e os outros jogadores escolherão os impérios na sala, assim que todos confirmarem presença.',
        }),
        el(
          'div',
          { className: 'flex justify-end' },
          el('button', {
            type: 'button',
            disabled: this.busy,
            className: 'px-6 py-3 rounded-xl bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-bold text-sm shadow-lg',
            text: this.busy ? 'Criando sala...' : 'Criar Sala e Gerar Código',
            on: {
              click: () =>
                this.actions.onCreateOnline({
                  name: this.playerName.trim() || 'Comandante',
                  color: this.selectedColor,
                  rules: this.draftRules,
                }),
            },
          })
        )
      )
    );
  }

  private renderJoin(): void {
    const countEl = el('span', {
      className: 'text-[10px] font-mono text-slate-400',
      text: `${this.playerName.length}/${MAX_PLAYER_NAME_LENGTH}`,
    });
    this.contentEl.append(
      this.renderBackHeader('Entrar em Sala Online'),
      el(
        'div',
        { className: 'space-y-4' },
        el(
          'div',
          { className: 'grid grid-cols-1 sm:grid-cols-2 gap-4' },
          el(
            'label',
            { className: 'block space-y-1.5' },
            el('span', { className: 'text-xs font-semibold text-slate-300', text: `Código da Sala (${MAX_ROOM_CODE_LENGTH} caracteres)` }),
            el('input', {
              type: 'text',
              maxLength: MAX_ROOM_CODE_LENGTH,
              value: this.roomCodeInput,
              placeholder: 'A7K9P2',
              className: 'w-full px-3.5 py-2.5 rounded-lg bg-[#08121c] border border-slate-700 text-white uppercase tracking-widest font-mono text-base focus:outline-none focus:border-sky-400',
              on: {
                input: (e) => {
                  const input = e.target as HTMLInputElement;
                  const clean = sanitizeRoomCode(input.value);
                  if (input.value !== clean) input.value = clean;
                  this.roomCodeInput = clean;
                },
              },
            })
          ),
          el(
            'label',
            { className: 'block space-y-1.5' },
            el(
              'div',
              { className: 'flex items-center justify-between' },
              el('span', { className: 'text-xs font-semibold text-slate-300', text: 'Seu Nome de Comandante' }),
              countEl
            ),
            el('input', {
              type: 'text',
              maxLength: MAX_PLAYER_NAME_LENGTH,
              value: this.playerName,
              placeholder: 'Ex: Marechal Ana',
              className: 'w-full px-3.5 py-2.5 rounded-lg bg-[#08121c] border border-slate-700 text-white text-sm focus:outline-none focus:border-sky-400',
              on: {
                input: (e) => {
                  const input = e.target as HTMLInputElement;
                  const clean = sanitizeInputName(input.value);
                  if (input.value !== clean) input.value = clean;
                  this.playerName = clean;
                  countEl.textContent = `${clean.length}/${MAX_PLAYER_NAME_LENGTH}`;
                },
              },
            })
          )
        ),
        el(
          'div',
          { className: 'rounded-lg bg-[#0b1824] border border-slate-800 px-3.5 py-2 text-[11px] text-slate-400' },
          'A escolha do império acontece na sala depois que todos confirmarem para jogar.'
        ),
        el(
          'label',
          { className: 'inline-flex items-center gap-2 text-xs text-slate-300' },
          el('input', {
            type: 'checkbox',
            checked: this.joinAsSpectator,
            className: 'accent-sky-400',
            on: {
              change: (e) => {
                this.joinAsSpectator = (e.target as HTMLInputElement).checked;
              },
            },
          }),
          'Entrar como espectador (somente assistir, sem ocupar assento)'
        ),
        el(
          'div',
          { className: 'flex justify-end' },
          el('button', {
            type: 'button',
            disabled: this.busy,
            className: 'px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold text-sm shadow-lg',
            text: this.busy ? 'Conectando...' : 'Conectar à Sala',
            on: {
              click: () =>
                this.actions.onJoinOnline({
                  roomCode: this.roomCodeInput.trim().toUpperCase(),
                  name: this.playerName.trim() || 'Estrategista',
                  color: this.selectedColor,
                  spectate: this.joinAsSpectator,
                }),
            },
          })
        )
      )
    );
  }

  private renderWaiting(): void {
    const lobby = this.waitingLobby;
    if (!lobby) return;

    const me = lobby.seats.find((s) => s.id === this.mySeatId) ?? null;
    const isEmpireSelect = lobby.stage === 'empireSelect';
    const humans = lobby.seats.filter((s) => s.kind === 'human');
    const pendingHumans = humans.filter((s) => !s.ready);
    const allHumansReady = humans.length > 0 && pendingHumans.length === 0;
    const hasMinPlayers = lobby.seats.length >= lobby.rules.minPlayers;

    const rulesSummary = el(
      'div',
      { className: 'flex flex-wrap gap-2 text-[11px] text-slate-300' },
      el('span', {
        className: 'px-2.5 py-1 rounded-md bg-[#08121c] border border-slate-700',
        text: VICTORY_MODE_LABELS[lobby.rules.victoryMode],
      }),
      el('span', {
        className: 'px-2.5 py-1 rounded-md bg-[#08121c] border border-cyan-500/35 text-cyan-200',
        text: `Remanejamento: ${FORTIFY_MODE_LABELS.adjacentOnce}`,
      }),
      el('span', {
        className: 'px-2.5 py-1 rounded-md bg-[#08121c] border border-slate-700',
        text: lobby.rules.firstRoundNoAttack ? '1ª rodada sem ataque' : 'Ataque na 1ª rodada',
      }),
      lobby.rules.turnTimeLimitSec !== null
        ? el('span', {
            className: 'px-2.5 py-1 rounded-md bg-[#08121c] border border-amber-500/35 text-amber-200',
            text: `Turno: ${lobby.rules.turnTimeLimitSec}s`,
          })
        : ''
    );

    const botControls =
      this.isHost && !isEmpireSelect && lobby.seats.length < 6
        ? el(
            'div',
            { className: 'flex items-center gap-2' },
            el(
              'select',
              {
                className: 'px-2 py-1.5 rounded-lg bg-[#08121c] border border-slate-700 text-xs text-white',
                value: this.botAddDifficulty,
                on: {
                  change: (e) => {
                    this.botAddDifficulty = (e.target as HTMLSelectElement).value as BotDifficulty;
                  },
                },
              },
              el('option', { value: 'easy', text: 'Bot Fácil' }),
              el('option', { value: 'normal', text: 'Bot Normal' }),
              el('option', { value: 'hard', text: 'Bot Difícil' })
            ),
            el('button', {
              type: 'button',
              className: 'px-3 py-1.5 rounded-lg bg-indigo-700/60 hover:bg-indigo-600/70 border border-indigo-400/40 text-indigo-100 text-xs font-semibold',
              text: '+ Adicionar Bot',
              on: { click: () => this.actions.onAddBot(this.botAddDifficulty) },
            })
          )
        : null;

    // Inline name editor inside the waiting room so changing name after joining always syncs cleanly.
    let nameEditor: HTMLElement | null = null;
    if (me) {
      const counter = el('span', {
        className: 'text-[10px] font-mono text-slate-400 shrink-0',
        text: `${this.waitingNameDraft.length}/${MAX_PLAYER_NAME_LENGTH}`,
      });
      const input = el('input', {
        type: 'text',
        maxLength: MAX_PLAYER_NAME_LENGTH,
        value: this.waitingNameDraft,
        placeholder: 'Seu nome',
        className:
          'flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-xs text-white',
        on: {
          input: (e) => {
            const target = e.target as HTMLInputElement;
            const clean = sanitizeInputName(target.value);
            if (target.value !== clean) target.value = clean;
            this.waitingNameDraft = clean;
            this.waitingNameDirty = true;
            counter.textContent = `${clean.length}/${MAX_PLAYER_NAME_LENGTH}`;
          },
        },
      });
      const saveName = () => {
        const clean = sanitizeInputName(this.waitingNameDraft).trim();
        if (!clean) return;
        this.waitingNameDraft = clean;
        this.waitingNameDirty = false;
        this.playerName = clean;
        this.actions.onUpdateName(clean);
      };
      nameEditor = el(
        'form',
        {
          className: 'flex flex-wrap items-center gap-2 rounded-xl bg-[#0b1824] border border-slate-700/80 px-3 py-2',
          on: {
            submit: (e) => {
              e.preventDefault();
              saveName();
            },
          },
        },
        el('span', { className: 'text-[11px] font-semibold text-slate-300 shrink-0', text: 'Seu nome:' }),
        input,
        counter,
        el('button', {
          type: 'submit',
          className: 'px-3 py-1.5 rounded-lg bg-[#c4a259]/20 hover:bg-[#c4a259]/35 border border-[#c4a259]/50 text-[#edd26f] text-xs font-bold shrink-0',
          text: 'Salvar Nome',
        })
      );
    }

    const stepBadge = el(
      'div',
      { className: 'flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider' },
      el('span', {
        className: `px-2.5 py-1 rounded-full border ${
          !isEmpireSelect
            ? 'bg-[#c4a259]/20 border-[#edd26f] text-[#edd26f]'
            : 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
        }`,
        text: isEmpireSelect ? '✓ 1. Confirmação' : '1. Confirmação',
      }),
      el('span', { className: 'text-slate-600', text: '→' }),
      el('span', {
        className: `px-2.5 py-1 rounded-full border ${
          isEmpireSelect
            ? 'bg-[#c4a259]/20 border-[#edd26f] text-[#edd26f]'
            : 'bg-slate-900 border-slate-700 text-slate-500'
        }`,
        text: '2. Escolha de Impérios',
      })
    );

    const takenByOtherHuman = new Map<ArmyColor, string>();
    const takenByBot = new Map<ArmyColor, string>();
    for (const s of lobby.seats) {
      if (s.id === this.mySeatId) continue;
      if (s.kind === 'human') takenByOtherHuman.set(s.color, s.name);
      else takenByBot.set(s.color, s.name);
    }

    this.contentEl.append(
      el(
        'div',
        { className: 'rounded-xl bg-[#08121c] border border-[#c4a259]/40 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3' },
        el(
          'div',
          undefined,
          el('div', { className: 'text-[11px] uppercase tracking-wider text-slate-400', text: 'Código da Sala' }),
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-2 mt-1' },
            el('span', { className: 'font-mono text-3xl font-extrabold tracking-widest text-[#edd26f]', text: lobby.roomCode }),
            el('button', {
              type: 'button',
              className: 'px-3 py-1.5 rounded-lg bg-[#c4a259]/20 hover:bg-[#c4a259]/30 border border-[#c4a259]/50 text-[#edd26f] text-xs font-semibold',
              text: 'Copiar Código',
              on: { click: () => this.actions.onCopyCode(lobby.roomCode) },
            }),
            el('button', {
              type: 'button',
              className: 'px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 text-xs font-semibold',
              text: 'Copiar Link de Convite',
              on: { click: () => this.actions.onCopyInviteLink(lobby.roomCode) },
            })
          )
        ),
        stepBadge
      ),
      rulesSummary,
      nameEditor ?? '',
      isEmpireSelect && me
        ? el(
            'div',
            { className: 'space-y-2 rounded-xl bg-[#0b1824] border border-[#c4a259]/45 p-3.5' },
            el('h3', {
              className: 'text-sm font-bold text-[#edd26f]',
              text: 'Escolha seu Império',
            }),
            this.renderEmpirePicker(
              me.color,
              (color) => this.actions.onSelectColor(color),
              takenByOtherHuman,
              takenByBot
            )
          )
        : '',
      el(
        'div',
        { className: 'space-y-2' },
        el(
          'div',
          { className: 'flex flex-wrap items-center justify-between gap-2' },
          el('h3', {
            className: 'text-sm font-bold text-slate-200',
            text: `Jogadores na Sala (${lobby.seats.length}/6)`,
          }),
          botControls ?? ''
        ),
        el(
          'div',
          { className: 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' },
          ...lobby.seats.map((seat) => {
            const pal = ARMY_PALETTE[seat.color];
            const isConfirmed = seat.kind === 'bot' || seat.ready;
            return el(
              'div',
              {
                className: `flex items-center justify-between gap-2 rounded-xl bg-[#08121c] border px-3.5 py-2.5 ${
                  isConfirmed ? 'border-emerald-500/45' : 'border-amber-500/40'
                }`,
              },
              el(
                'div',
                { className: 'flex items-center gap-2.5 min-w-0' },
                isEmpireSelect
                  ? el('span', {
                      className: 'w-4 h-4 rounded-full border border-white/40 shrink-0',
                      style: { backgroundColor: pal.fill },
                    })
                  : el('span', {
                      className: 'w-4 h-4 rounded-full border border-slate-500/60 bg-slate-700 shrink-0',
                    }),
                el(
                  'div',
                  { className: 'min-w-0' },
                  el('div', {
                    className: 'text-sm font-semibold text-white truncate',
                    text: seat.name + (seat.id === this.mySeatId ? ' (Você)' : ''),
                  }),
                  el('div', {
                    className: 'text-[10px] font-medium truncate',
                    style: { color: isEmpireSelect ? pal.emblem : '#94a3b8' },
                    text: isEmpireSelect
                      ? `Império ${pal.empire} • ${pal.emperor}`
                      : seat.kind === 'bot'
                        ? 'Bot pronto'
                        : isConfirmed
                          ? '✓ Confirmado para jogar'
                          : '⏳ Aguardando confirmação',
                  })
                )
              ),
              el(
                'div',
                { className: 'flex items-center gap-1.5 shrink-0' },
                el('span', {
                  className: `text-[10px] font-bold px-2 py-0.5 rounded ${
                    isConfirmed
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                      : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                  }`,
                  text: seat.kind === 'bot'
                    ? `BOT`
                    : isConfirmed
                      ? isEmpireSelect
                        ? '✓ IMPÉRIO'
                        : '✓ PRONTO'
                      : 'PENDENTE',
                }),
                el('span', {
                  className: 'text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300',
                  text: seat.isHost
                    ? 'HOST'
                    : seat.kind === 'bot'
                      ? BOT_DIFFICULTY_LABELS[seat.botDifficulty ?? 'normal']
                      : seat.connected
                        ? '● ON'
                        : '○ OFF',
                }),
                this.isHost && !isEmpireSelect && seat.kind === 'bot'
                  ? el('button', {
                      type: 'button',
                      className: 'text-slate-400 hover:text-red-400 font-bold text-base px-1',
                      text: '×',
                      on: { click: () => this.actions.onRemoveBot(seat.id) },
                    })
                  : null
              )
            );
          })
        )
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800' },
        el(
          'div',
          { className: 'flex items-center gap-2' },
          el('button', {
            type: 'button',
            className: 'px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold',
            text: 'Sair da Sala',
            on: { click: () => this.actions.onLeaveOnline() },
          }),
          this.isHost && isEmpireSelect
            ? el('button', {
                type: 'button',
                className: 'px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-semibold',
                text: '← Voltar',
                on: { click: () => this.actions.onBackToGathering() },
              })
            : null
        ),
        el(
          'div',
          { className: 'flex flex-wrap items-center gap-2' },
          me
            ? el('button', {
                type: 'button',
                className: me.ready
                  ? 'px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-emerald-500/60 text-emerald-300 font-bold text-xs'
                  : 'px-5 py-2.5 rounded-xl bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-extrabold text-xs shadow-lg',
                text: isEmpireSelect
                  ? me.ready
                    ? '✓ Império Confirmado'
                    : '✓ Confirmar Império'
                  : me.ready
                    ? '✓ Confirmado (cancelar)'
                    : '✓ Confirmar para Jogar',
                on: { click: () => this.actions.onSetReady(!me.ready) },
              })
            : null,
          this.isHost
            ? isEmpireSelect
              ? el('button', {
                  type: 'button',
                  disabled: !allHumansReady || !hasMinPlayers,
                  className: 'px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm shadow-lg',
                  text: allHumansReady
                    ? 'Iniciar Partida!'
                    : `Aguardando (${pendingHumans.length})`,
                  on: { click: () => this.actions.onStartOnline() },
                })
              : el('button', {
                  type: 'button',
                  disabled: !allHumansReady || !hasMinPlayers,
                  className: 'px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-sm shadow-lg',
                  text: !hasMinPlayers
                    ? `Mínimo ${lobby.rules.minPlayers} jogadores`
                    : allHumansReady
                      ? 'Escolher Impérios →'
                      : `Aguardando (${pendingHumans.length})`,
                  on: { click: () => this.actions.onOpenEmpireSelect() },
                })
            : el('span', {
                className: 'text-xs text-[#edd26f]',
                text: isEmpireSelect
                  ? allHumansReady
                    ? 'Aguardando o anfitrião iniciar...'
                    : 'Escolha e confirme seu império!'
                  : allHumansReady
                    ? 'Aguardando anfitrião abrir impérios...'
                    : 'Confirme sua presença para avançar.',
              })
        )
      )
    );
  }

  private renderLocal(): void {
    const usedColors = () => new Set(this.localPlayers.map((p) => p.color));
    const addPlayer = (kind: 'human' | 'bot') => {
      if (this.localPlayers.length >= 6) return;
      const used = usedColors();
      const color = ARMY_COLORS.find((c) => !used.has(c)) ?? 'blue';
      const pal = ARMY_PALETTE[color];
      this.localPlayers.push({
        name: kind === 'bot' ? `Bot ${pal.emperor}` : `Jogador ${this.localPlayers.length + 1}`,
        color,
        kind,
        botDifficulty: 'normal',
      });
      this.render();
    };

    this.contentEl.append(
      this.renderBackHeader('Modo Local / vs IA'),
      this.renderRulesFields(),
      el(
        'div',
        { className: 'flex gap-2' },
        el('button', {
          type: 'button',
          disabled: this.localPlayers.length >= 6,
          className: 'px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-white',
          text: '+ Humano',
          on: { click: () => addPlayer('human') },
        }),
        el('button', {
          type: 'button',
          disabled: this.localPlayers.length >= 6,
          className: 'px-4 py-2 rounded-lg bg-indigo-900/70 hover:bg-indigo-800/80 disabled:opacity-40 border border-indigo-400/35 text-xs font-semibold text-indigo-100',
          text: '+ Bot (IA)',
          on: { click: () => addPlayer('bot') },
        })
      ),
      el(
        'div',
        { className: 'space-y-2' },
        ...this.localPlayers.map((player, idx) =>
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-2 rounded-xl bg-[#08121c] border border-slate-800 p-2.5' },
            el('span', {
              className: 'w-4 h-4 rounded-full border border-white/40 shrink-0',
              style: { backgroundColor: ARMY_PALETTE[player.color].fill },
            }),
            el(
              'select',
              {
                className: 'px-2 py-1.5 rounded-lg bg-[#112030] border border-slate-700 text-xs text-white max-w-[230px]',
                value: player.color,
                on: {
                  change: (e) => {
                    const prevColor = player.color;
                    const nextColor = (e.target as HTMLSelectElement).value as ArmyColor;
                    player.color = nextColor;
                    if (
                      player.kind === 'bot' &&
                      player.name === `Bot ${ARMY_PALETTE[prevColor].emperor}`
                    ) {
                      player.name = `Bot ${ARMY_PALETTE[nextColor].emperor}`;
                    }
                    this.render();
                  },
                },
              },
              ...ARMY_COLORS.map((c) => {
                const entry = ARMY_PALETTE[c];
                return el('option', {
                  value: c,
                  text: `${entry.emperor} — ${entry.empire} (${entry.label})`,
                });
              })
            ),
            el('input', {
              type: 'text',
              maxLength: MAX_PLAYER_NAME_LENGTH,
              value: player.name,
              className: 'flex-1 min-w-[120px] bg-transparent border-b border-slate-700 focus:border-[#c4a259] outline-none text-sm text-white px-1 py-0.5',
              on: {
                input: (e) => {
                  const input = e.target as HTMLInputElement;
                  const clean = sanitizeInputName(input.value);
                  if (input.value !== clean) input.value = clean;
                  player.name = clean;
                },
              },
            }),
            player.kind === 'bot'
              ? el(
                  'select',
                  {
                    className: 'px-2 py-1 rounded-lg bg-indigo-950 border border-indigo-500/40 text-xs text-indigo-200',
                    value: player.botDifficulty,
                    on: {
                      change: (e) => {
                        player.botDifficulty = (e.target as HTMLSelectElement).value as BotDifficulty;
                      },
                    },
                  },
                  el('option', { value: 'easy', text: 'Fácil' }),
                  el('option', { value: 'normal', text: 'Normal' }),
                  el('option', { value: 'hard', text: 'Difícil' })
                )
              : el('span', {
                  className: 'px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold',
                  text: 'HUMANO',
                }),
            this.localPlayers.length > 2
              ? el('button', {
                  type: 'button',
                  className: 'text-slate-500 hover:text-red-400 font-bold text-base px-1',
                  text: '×',
                  on: {
                    click: () => {
                      this.localPlayers.splice(idx, 1);
                      this.render();
                    },
                  },
                })
              : null
          )
        )
      ),
      el(
        'div',
        { className: 'flex justify-end pt-2' },
        el('button', {
          type: 'button',
          className: 'px-7 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg',
          text: 'Iniciar Partida Local',
          on: {
            click: () =>
              this.actions.onStartLocal({
                players: this.localPlayers.map((p, i) => ({
                  ...p,
                  name: p.name.trim() || `Jogador ${i + 1}`,
                })),
                rules: this.draftRules,
              }),
          },
        })
      )
    );
  }
}

