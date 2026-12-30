import { ACHIEVEMENT_CATALOG } from '@/application/account/achievements';
import { computePlayerCareerStats } from '@/application/account/player-stats';
import type { AccountState } from '@/application/ports/account-port';
import type { ArmyColor } from '@/domain/model/rules';
import type { AccountModalTab } from '@/presentation/components/account-modal';
import { toggleLocale } from '@/presentation/i18n/locale';
import {
  getBrandMonogram,
  getBrandName,
  getBrandUpper,
  getLanguageButtonLabel,
  tr,
} from '@/presentation/i18n/translations';
import { createAvatarElement } from '@/presentation/ui/avatars';
import { clearChildren, copyToClipboard, el } from '@/presentation/ui/dom';

export interface SavedGuestRoom {
  readonly roomCode: string;
  readonly playerName: string;
  readonly color: ArmyColor;
}

export interface HubViewActions {
  onPlay(): void;
  onOpenAccountTab(tab: AccountModalTab): void;
  onResumeSaved(roomCode: string): void;
  onDismissSavedHost(): void;
  onReconnectGuest(room: SavedGuestRoom): void;
  onDismissGuestReconnect(): void;
  onJoinInvite(roomCode: string, inviteId?: string): void;
  onDismissInvite(inviteId: string): void;
  onRespondFriendRequest(friendshipId: string, accept: boolean): void;
  onToggleMute(): void;
  onSwitchAccount(): void;
  onOpenOpsDashboard?(): void;
  onInstallPwa?(): void;
  onToast(message: string, kind: 'info' | 'success' | 'warn' | 'error'): void;
}

// PC strategy-game style Command Hub with full-bleed war-room wallpaper, soundtrack toggle,
// and a live notification bell for friend requests and game invites.
export class HubView {
  readonly element: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly accountNameEl: HTMLElement;
  private readonly accountSubEl: HTMLElement;
  private readonly accountAvatarSlot: HTMLElement;
  private readonly monogramEl: HTMLElement;
  private readonly headerKickerEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly opsBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly bellBtn: HTMLButtonElement;
  private readonly bellBadge: HTMLElement;
  private readonly bellPopover: HTMLElement;
  private readonly bellList: HTMLElement;
  private readonly actions: HubViewActions;

  private accountState: AccountState | null = null;
  private savedRoomCode: string | null = null;
  private savedGuestRoom: SavedGuestRoom | null = null;

  constructor(actions: HubViewActions) {
    this.actions = actions;

    this.accountNameEl = el('div', {
      className: 'text-xs sm:text-sm font-extrabold text-white truncate max-w-[140px]',
      text: tr('Convidado', 'Guest'),
    });
    this.accountSubEl = el('div', {
      className: 'text-[10px] text-amber-200/80 truncate max-w-[140px]',
      text: tr('Progresso local', 'Local progress'),
    });
    this.accountAvatarSlot = el(
      'div',
      { className: 'shrink-0' },
      createAvatarElement('marshal', null, 'w-8 h-8')
    );

    this.langBtn = el('button', {
      type: 'button',
      className:
        'px-2.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-xs font-bold text-slate-100 cursor-pointer transition backdrop-blur-md whitespace-nowrap',
      text: getLanguageButtonLabel(),
      on: { click: () => toggleLocale() },
    });

    this.installBtn = el('button', {
      type: 'button',
      className:
        'px-3 py-2 rounded-lg bg-gradient-to-r from-[#edd26f] to-emerald-400 hover:brightness-110 text-slate-950 text-xs font-black cursor-pointer transition shadow-lg whitespace-nowrap',
      text: tr('📲 Baixar App', '📲 Get App'),
      on: { click: () => actions.onInstallPwa?.() },
    });

    this.muteBtn = el('button', {
      type: 'button',
      className:
        'px-3 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-xs font-bold text-slate-100 cursor-pointer transition backdrop-blur-md',
      title: 'Ligar / desligar trilha sonora',
      text: '🔊 Som',
      on: { click: () => actions.onToggleMute() },
    });

    this.bellBadge = el('span', {
      className:
        'hidden absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 border border-white/70 text-[10px] font-black text-white flex items-center justify-center shadow',
      text: '0',
    });
    this.bellList = el('div', { className: 'space-y-2 max-h-72 overflow-y-auto' });
    this.bellPopover = el(
      'div',
      {
        className:
          'hidden absolute top-full right-0 mt-2 z-50 w-80 rounded-xl border border-[#c4a259]/60 bg-[#0b1824]/98 p-3.5 shadow-2xl backdrop-blur-md space-y-2.5',
      },
      el(
        'div',
        { className: 'flex items-center justify-between border-b border-slate-700/80 pb-2' },
        el('span', {
          className: 'text-[11px] font-black uppercase tracking-[0.16em] text-[#edd26f]',
          text: '🔔 Notificações',
        }),
        el('button', {
          type: 'button',
          className: 'text-[11px] font-semibold text-sky-300 hover:text-sky-200 cursor-pointer',
          text: 'Ver Amigos',
          on: {
            click: () => {
              this.bellPopover.classList.add('hidden');
              actions.onOpenAccountTab('friends');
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
          'relative px-3 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-sm text-slate-100 cursor-pointer transition backdrop-blur-md',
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

    const bellWrapper = el(
      'div',
      { className: 'relative' },
      this.bellBtn,
      this.bellPopover
    );

    document.addEventListener('pointerdown', (e) => {
      if (this.bellPopover.classList.contains('hidden')) return;
      if (e.target instanceof Node && bellWrapper.contains(e.target)) return;
      this.bellPopover.classList.add('hidden');
    });

    this.opsBtn = el('button', {
      type: 'button',
      className:
        'hidden px-3 py-2 rounded-lg bg-emerald-950/85 hover:bg-emerald-900 border border-emerald-400/55 text-emerald-200 text-xs font-black cursor-pointer transition backdrop-blur-md whitespace-nowrap',
      text: tr('📊 Painel', '📊 Ops'),
      on: { click: () => actions.onOpenOpsDashboard?.() },
    });

    this.monogramEl = el('div', {
      className:
        'w-11 h-11 rounded-xl bg-gradient-to-br from-[#edd26f] via-[#c4a259] to-[#6f501c] flex items-center justify-center text-[#140e07] font-black text-xl shadow-[0_0_24px_rgba(196,162,89,0.5)] border border-[#f8e7a0]/70',
      text: getBrandMonogram(),
    });
    this.headerKickerEl = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.26em] text-[#edd26f]',
      text: tr('Estratégia Global 3D', 'Global 3D Strategy'),
    });
    this.headerTitleEl = el('h1', {
      className: 'text-xl sm:text-2xl font-black tracking-[0.12em] text-white drop-shadow',
      text: tr('HUB DE COMANDO', 'COMMAND HUB'),
    });

    const topBar = el(
      'header',
      {
        className:
          'war-page-header relative z-30 w-full px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-b from-[#040a12]/90 via-[#040a12]/55 to-transparent',
      },
      el(
        'div',
        { className: 'flex items-center gap-3.5' },
        this.monogramEl,
        el('div', undefined, this.headerKickerEl, this.headerTitleEl)
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        this.langBtn,
        this.opsBtn,
        this.installBtn,
        this.muteBtn,
        bellWrapper,
        el(
          'button',
          {
            type: 'button',
            className:
              'flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-right cursor-pointer transition backdrop-blur-md',
            on: { click: () => actions.onSwitchAccount() },
          },
          el('div', undefined, this.accountNameEl, this.accountSubEl),
          this.accountAvatarSlot
        )
      )
    );

    this.contentEl = el('div', {
      className: 'relative z-20 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 pb-10 pt-2 flex flex-col justify-between gap-6',
    });

    // Cinematic dark vignette over the generated 3D war-room wallpaper.
    const bgOverlay = el('div', {
      className:
        'pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#040a12]/90 via-[#05101c]/68 to-[#040a12]/80',
    });
    const bgBottomFade = el('div', {
      className:
        'pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-[#040a12]/95 via-transparent to-[#040a12]/55',
    });

    this.element = el(
      'div',
      {
        className: 'relative h-full w-full overflow-y-auto flex flex-col bg-[#040a12] bg-cover bg-center bg-no-repeat',
        style: {
          backgroundImage: "url('/images/hub-bg.jpg')",
        },
      },
      bgOverlay,
      bgBottomFade,
      topBar,
      this.contentEl
    );

    this.render();
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? tr('🔇 Mudo', '🔇 Muted') : tr('🔊 Som', '🔊 Sound');
  }

  refreshLocale(): void {
    this.langBtn.textContent = getLanguageButtonLabel();
    this.opsBtn.textContent = tr('📊 Painel', '📊 Ops');
    this.installBtn.textContent = tr('📲 Baixar App', '📲 Get App');
    this.monogramEl.textContent = getBrandMonogram();
    this.headerKickerEl.textContent = tr('Estratégia Global 3D', 'Global 3D Strategy');
    this.headerTitleEl.textContent = tr('HUB DE COMANDO', 'COMMAND HUB');
    this.renderNotifications();
    this.render();
  }

  setPwaInstalled(installed: boolean): void {
    this.installBtn.classList.toggle('hidden', installed);
  }

  setAccountState(state: AccountState): void {
    this.accountState = state;
    this.opsBtn.classList.toggle('hidden', !state.isOperator);
    clearChildren(this.accountAvatarSlot);
    if (state.profile) {
      this.accountNameEl.textContent = state.profile.displayName;
      this.accountSubEl.textContent = `@${state.profile.username} • ${state.profile.friendCode}`;
      this.accountAvatarSlot.append(
        createAvatarElement(state.profile.avatarPreset, state.profile.avatarPhoto, 'w-8 h-8')
      );
    } else {
      this.accountNameEl.textContent = tr('Convidado', 'Guest');
      this.accountSubEl.textContent = tr('Progresso local', 'Local progress');
      this.accountAvatarSlot.append(
        createAvatarElement(state.guestAvatarPreset, state.guestAvatarPhoto, 'w-8 h-8')
      );
    }
    this.renderNotifications();
    this.render();
  }

  setSavedRoomCode(code: string | null): void {
    this.savedRoomCode = code;
    this.render();
  }

  setSavedGuestRoom(room: SavedGuestRoom | null): void {
    this.savedGuestRoom = room;
    this.render();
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
      this.bellBtn.classList.add('border-amber-400', 'shadow-[0_0_14px_rgba(245,158,11,0.45)]');
    } else {
      this.bellBadge.classList.add('hidden');
      this.bellBtn.classList.remove('border-amber-400', 'shadow-[0_0_14px_rgba(245,158,11,0.45)]');
    }

    if (total === 0) {
      this.bellList.append(
        el('div', {
          className: 'py-5 text-center text-xs text-slate-400',
          text: 'Nenhuma notificação pendente.',
        })
      );
      return;
    }

    for (const inv of invites) {
      this.bellList.append(
        el(
          'div',
          { className: 'rounded-lg bg-sky-950/60 border border-sky-400/50 p-2.5 space-y-2' },
          el('div', {
            className: 'text-xs font-bold text-sky-100',
            text: `🎮 ${inv.fromDisplayName} convidou você para jogar!`,
          }),
          el('div', {
            className: 'text-[10px] font-mono text-sky-300',
            text: `Sala: ${inv.roomCode}`,
          }),
          el(
            'div',
            { className: 'flex gap-1.5' },
            el('button', {
              type: 'button',
              className:
                'flex-1 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-extrabold cursor-pointer',
              text: 'Entrar',
              on: {
                click: () => {
                  this.bellPopover.classList.add('hidden');
                  this.actions.onJoinInvite(inv.roomCode, inv.id);
                },
              },
            }),
            el('button', {
              type: 'button',
              className:
                'px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer',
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
          { className: 'rounded-lg bg-[#08121c] border border-amber-500/45 p-2.5 space-y-2' },
          el('div', {
            className: 'text-xs font-bold text-amber-100',
            text: `👤 ${req.displayName} (@${req.username}) quer ser seu amigo.`,
          }),
          el(
            'div',
            { className: 'flex gap-1.5' },
            el('button', {
              type: 'button',
              className:
                'flex-1 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold cursor-pointer',
              text: 'Aceitar',
              on: { click: () => this.actions.onRespondFriendRequest(req.friendshipId, true) },
            }),
            el('button', {
              type: 'button',
              className:
                'px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer',
              text: 'Recusar',
              on: { click: () => this.actions.onRespondFriendRequest(req.friendshipId, false) },
            })
          )
        )
      );
    }
  }

  private render(): void {
    clearChildren(this.contentEl);
    const state = this.accountState;
    const career = computePlayerCareerStats(state?.history ?? []);
    const totalMatches = career.totalMatches;
    const totalWins = career.wins;
    const winRate = career.winRate;
    const totalConquests = career.totalConquests;
    const totalBattles = career.totalBattles;
    const unlockedCount = state?.achievements.length ?? 0;
    const achTotal = ACHIEVEMENT_CATALOG.length;
    const achPct = Math.round((unlockedCount / achTotal) * 100);
    const acceptedFriends = state?.friends.filter((f) => f.status === 'accepted').length ?? 0;
    const pendingFriends =
      state?.friends.filter((f) => f.status === 'pending' && f.direction === 'incoming').length ?? 0;
    const invites = state?.invites ?? [];

    const alertsStack = el('div', { className: 'space-y-2.5' });

    if (this.savedRoomCode) {
      const code = this.savedRoomCode;
      alertsStack.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#19150e]/92 border border-[#c4a259]/65 px-4 py-3 backdrop-blur-md shadow-xl',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-amber-200 font-semibold',
            text: `Partida salva encontrada (Sala ${code}).`,
          }),
          el(
            'div',
            { className: 'flex items-center gap-2' },
            el('button', {
              type: 'button',
              className:
                'px-4 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-extrabold text-xs cursor-pointer',
              text: 'Retomar Partida',
              on: { click: () => this.actions.onResumeSaved(code) },
            }),
            el('button', {
              type: 'button',
              className:
                'px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer',
              text: tr('Descartar', 'Dismiss'),
              on: { click: () => this.actions.onDismissSavedHost() },
            })
          )
        )
      );
    }

    if (this.savedGuestRoom && this.savedGuestRoom.roomCode !== this.savedRoomCode) {
      const guestRoom = this.savedGuestRoom;
      alertsStack.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-950/85 border border-sky-400/65 px-4 py-3 backdrop-blur-md shadow-xl',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-sky-100 font-semibold',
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
        )
      );
    }

    for (const inv of invites) {
      alertsStack.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-950/80 border border-sky-400/60 px-4 py-3 backdrop-blur-md shadow-xl',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-sky-100 font-semibold',
            text: `📩 ${inv.fromDisplayName} convidou você para uma sala (${inv.roomCode})!`,
          }),
          el(
            'div',
            { className: 'flex items-center gap-2' },
            el('button', {
              type: 'button',
              className:
                'px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer',
              text: 'Entrar',
              on: { click: () => this.actions.onJoinInvite(inv.roomCode, inv.id) },
            }),
            el('button', {
              type: 'button',
              className:
                'px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer',
              text: 'Dispensar',
              on: { click: () => this.actions.onDismissInvite(inv.id) },
            })
          )
        )
      );
    }

    const menuItem = (
      icon: string,
      title: string,
      subtitle: string,
      accentBorder: string,
      extra: HTMLElement | null,
      onClick: () => void,
      primary = false
    ) =>
      el(
        'button',
        {
          type: 'button',
          className: `war-menu-card group w-full text-left rounded-xl border ${accentBorder} ${
            primary
              ? 'bg-gradient-to-r from-[#2c210e]/95 via-[#1a150b]/92 to-[#0b1824]/88 px-6 py-5 shadow-[0_12px_40px_rgba(196,162,89,0.28)]'
              : 'bg-[#08131f]/82 hover:bg-[#0f2236]/92 px-5 py-4 shadow-xl'
          } backdrop-blur-md transition-all duration-200 hover:translate-x-1 cursor-pointer flex items-center justify-between gap-4`,
          on: { click: onClick },
        },
        el(
          'div',
          { className: 'flex items-center gap-4 min-w-0' },
          el('div', {
            className: `shrink-0 w-12 h-12 rounded-xl flex items-center justify-center text-2xl ${
              primary
                ? 'bg-gradient-to-br from-[#edd26f] to-[#a9843b] text-[#140e07] shadow-lg'
                : 'bg-[#0b1d30] border border-slate-700/80'
            }`,
            text: icon,
          }),
          el(
            'div',
            { className: 'min-w-0 space-y-0.5' },
            el('div', {
              className: `${
                primary ? 'text-xl sm:text-2xl text-[#edd26f]' : 'text-base sm:text-lg text-white'
              } font-black tracking-wide uppercase`,
              text: title,
            }),
            el('p', {
              className: 'text-xs text-slate-300 leading-snug',
              text: subtitle,
            }),
            extra ?? ''
          )
        ),
        el('span', {
          className:
            'text-lg font-black text-slate-400 group-hover:text-[#edd26f] transition shrink-0',
          text: '→',
        })
      );

    // PC Game Split Layout: bold vertical command menu on the left, live commander telemetry on the right.
    const menuColumn = el(
      'div',
      { className: 'w-full lg:w-[54%] space-y-3' },
      el(
        'div',
        { className: 'pb-2 space-y-1.5' },
        el('div', {
          className:
            'inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#091522]/85 border border-[#c4a259]/45 text-[10px] font-black uppercase tracking-[0.22em] text-[#edd26f]',
          text: tr('● Operações Ativas', '● Active Operations'),
        }),
        el('h2', {
          className:
            'war-hero-title text-3xl sm:text-5xl font-black tracking-wider text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)]',
          text: getBrandUpper(),
        }),
        el('p', {
          className: 'text-xs sm:text-sm text-slate-200/90 max-w-md leading-relaxed drop-shadow',
          text: tr(
            'Comande impérios históricos em um tabuleiro 3D com mapa real, partidas online e conquistas globais.',
            'Command historic empires on a real-world 3D board with online multiplayer and global achievements.'
          ),
        })
      ),
      menuItem(
        '⚔️',
        tr('Jogar', 'Play'),
        tr(
          'Crie sala online, entre com código ou enfrente a IA.',
          'Create an online room, join by code, or battle AI.'
        ),
        'border-[#edd26f]/85 hover:border-[#fff0a8]',
        null,
        () => this.actions.onPlay(),
        true
      ),
      menuItem(
        '👤',
        tr('Ver Perfil', 'View Profile'),
        tr(
          'Avatar, foto, histórico de partidas e taxa de vitória.',
          'Avatar, photo, match history, and win rate.'
        ),
        'border-sky-500/45 hover:border-sky-300',
        el(
          'div',
          { className: 'flex flex-wrap items-center gap-2 pt-1 text-[10px] font-mono text-sky-200' },
          el('span', { className: 'px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700', text: `${totalMatches} ${tr('partidas', 'matches')}` }),
          el('span', { className: 'px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700', text: `${totalWins} ${tr('vitórias', 'wins')} (${winRate}%)` })
        ),
        () => this.actions.onOpenAccountTab('history')
      ),
      menuItem(
        '🏆',
        tr('Ver Conquistas', 'Achievements'),
        tr(
          'Medalhas raras, épicas e lendárias em batalha.',
          'Rare, epic, and legendary campaign medals.'
        ),
        'border-amber-500/45 hover:border-amber-300',
        el(
          'div',
          { className: 'w-48 max-w-full space-y-1 pt-1' },
          el(
            'div',
            { className: 'flex justify-between text-[10px] font-bold text-amber-200' },
            el('span', { text: `${unlockedCount}/${achTotal} ${tr('medalhas', 'medals')}` }),
            el('span', { text: `${achPct}%` })
          ),
          el(
            'div',
            { className: 'h-1.5 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-700' },
            el('div', {
              className: 'h-full bg-gradient-to-r from-[#c4a259] to-[#edd26f]',
              style: { width: `${achPct}%` },
            })
          )
        ),
        () => this.actions.onOpenAccountTab('achievements')
      ),
      menuItem(
        '👥',
        tr('Amigos', 'Friends'),
        state?.profile
          ? tr(
              'Adicione amigos pelo código e envie convites de sala.',
              'Add friends by code and send room invites.'
            )
          : tr(
              'Entre em uma conta para adicionar amigos online.',
              'Sign in to add friends online.'
            ),
        'border-emerald-500/45 hover:border-emerald-300',
        el(
          'div',
          { className: 'flex flex-wrap items-center gap-2 pt-1 text-[10px] font-mono text-emerald-200' },
          el('span', { className: 'px-2 py-0.5 rounded bg-slate-900/90 border border-slate-700', text: `${acceptedFriends} ${tr('amigo(s)', 'friend(s)')}` }),
          pendingFriends > 0
            ? el('span', {
                className: 'px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-200 font-bold',
                text: `${pendingFriends} ${tr('pendente(s)', 'pending')}`,
              })
            : null
        ),
        () => this.actions.onOpenAccountTab('friends')
      )
    );

    const statusPanel = el(
      'div',
      { className: 'hidden lg:flex flex-col justify-end items-end w-[40%] gap-3' },
      el(
        'div',
        {
          className:
            'w-full max-w-xs rounded-2xl border border-[#c4a259]/45 bg-[#07131f]/82 p-5 backdrop-blur-md shadow-2xl space-y-3',
        },
        el('div', {
          className: 'text-[10px] font-black uppercase tracking-[0.2em] text-[#edd26f] border-b border-slate-700/80 pb-2',
          text: tr('Quadro de Serviço', 'Service Record'),
        }),
        el(
          'div',
          { className: 'grid grid-cols-2 gap-2.5 text-center' },
          el(
            'div',
            { className: 'rounded-lg bg-[#0a1b2d]/90 border border-slate-700/70 p-2.5' },
            el('div', { className: 'text-2xl font-black text-white font-mono', text: String(totalMatches) }),
            el('div', { className: 'text-[10px] uppercase tracking-wider text-slate-400', text: tr('Partidas', 'Matches') })
          ),
          el(
            'div',
            { className: 'rounded-lg bg-[#0a1b2d]/90 border border-slate-700/70 p-2.5' },
            el('div', { className: 'text-2xl font-black text-[#edd26f] font-mono', text: `${winRate}%` }),
            el('div', { className: 'text-[10px] uppercase tracking-wider text-slate-400', text: tr('Vitórias', 'Wins') })
          ),
          el(
            'div',
            { className: 'rounded-lg bg-[#0a1b2d]/90 border border-slate-700/70 p-2.5' },
            el('div', { className: 'text-xl font-black text-amber-300 font-mono', text: String(totalConquests) }),
            el('div', { className: 'text-[10px] uppercase tracking-wider text-slate-400', text: tr('Conquistas', 'Conquests') })
          ),
          el(
            'div',
            { className: 'rounded-lg bg-[#0a1b2d]/90 border border-slate-700/70 p-2.5' },
            el('div', { className: 'text-xl font-black text-rose-300 font-mono', text: String(totalBattles) }),
            el('div', { className: 'text-[10px] uppercase tracking-wider text-slate-400', text: tr('Batalhas', 'Battles') })
          )
        ),
        state?.profile
          ? el(
              'button',
              {
                type: 'button',
                className:
                  'w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#0a1b2d] hover:bg-[#122b45] border border-[#c4a259]/50 text-xs cursor-pointer transition',
                on: {
                  click: () => {
                    const code = state.profile?.friendCode;
                    if (!code) return;
                    void copyToClipboard(code).then((ok) =>
                      this.actions.onToast(
                        ok ? tr(`Código ${code} copiado!`, `Code ${code} copied!`) : code,
                        'success'
                      )
                    );
                  },
                },
              },
              el('span', { className: 'text-slate-300', text: tr('Seu código:', 'Your code:') }),
              el('span', { className: 'font-mono font-extrabold text-[#edd26f]', text: `${state.profile.friendCode} 📋` })
            )
          : el('div', {
              className: 'text-[11px] text-slate-300 text-center',
              text: tr(
                'Entre com sua conta para salvar histórico na nuvem.',
                'Sign in to sync your history to the cloud.'
              ),
            })
      )
    );

    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3',
      },
      el('span', {
        text: tr(
          '8 Impérios históricos • Tabuleiro 3D Natural Earth 50m • Regras Clássicas',
          '8 Historic empires • Natural Earth 50m 3D Board • Classic Rules'
        ),
      }),
      el('span', {
        className: 'text-[#edd26f] font-bold',
        text: `${getBrandName()} — ${tr('Edição Online', 'Online Edition')}`,
      })
    );

    this.contentEl.append(
      alertsStack,
      el('div', { className: 'flex-1 flex items-center justify-between gap-8' }, menuColumn, statusPanel),
      footerBar
    );
  }
}
