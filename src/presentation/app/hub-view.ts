import { ACHIEVEMENT_CATALOG } from '@/application/account/achievements';
import type { AccountState } from '@/application/ports/account-port';
import type { ArmyColor } from '@/domain/model/rules';
import type { AccountModalTab } from '@/presentation/components/account-modal';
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
  onReconnectGuest(room: SavedGuestRoom): void;
  onDismissGuestReconnect(): void;
  onJoinInvite(roomCode: string): void;
  onDismissInvite(inviteId: string): void;
  onSwitchAccount(): void;
  onToast(message: string, kind: 'info' | 'success' | 'warn' | 'error'): void;
}

// Central Command Hub shown after login or guest entry — clearly separated from Auth and Gameplay.
export class HubView {
  readonly element: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly accountNameEl: HTMLElement;
  private readonly accountSubEl: HTMLElement;
  private readonly actions: HubViewActions;

  private accountState: AccountState | null = null;
  private savedRoomCode: string | null = null;
  private savedGuestRoom: SavedGuestRoom | null = null;

  constructor(actions: HubViewActions) {
    this.actions = actions;

    this.accountNameEl = el('div', {
      className: 'text-sm font-extrabold text-white truncate max-w-[180px]',
      text: 'Convidado',
    });
    this.accountSubEl = el('div', {
      className: 'text-[10px] text-slate-400 truncate max-w-[180px]',
      text: 'Progresso local',
    });

    const header = el(
      'div',
      {
        className:
          'tex-wood-bar px-6 py-4 border-b border-[#c4a259]/45 flex flex-wrap items-center justify-between gap-3',
      },
      el(
        'div',
        { className: 'flex items-center gap-3.5' },
        el('div', {
          className:
            'w-11 h-11 rounded-xl bg-gradient-to-br from-[#c4a259] to-[#7f5e24] flex items-center justify-center text-[#16110c] font-extrabold text-2xl shadow-lg',
          text: 'W',
        }),
        el(
          'div',
          undefined,
          el('h1', {
            className: 'text-xl sm:text-2xl font-extrabold tracking-wider text-[#edd26f]',
            text: 'HUB DE COMANDO',
          }),
          el('p', {
            className: 'text-[11px] text-slate-300',
            text: 'WAR Tático • Central do Jogador',
          })
        )
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2.5' },
        el(
          'div',
          { className: 'px-3 py-1 rounded-lg bg-[#08121c] border border-slate-700/80 text-right' },
          this.accountNameEl,
          this.accountSubEl
        ),
        el('button', {
          type: 'button',
          className:
            'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer',
          text: 'Conta',
          on: { click: () => actions.onSwitchAccount() },
        })
      )
    );

    this.contentEl = el('div', { className: 'p-5 sm:p-7 space-y-5' });

    const card = el(
      'div',
      {
        className:
          'tex-gunmetal w-full max-w-4xl rounded-2xl border border-[#c4a259]/45 shadow-2xl overflow-hidden backdrop-blur-md',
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

  setAccountState(state: AccountState): void {
    this.accountState = state;
    if (state.profile) {
      this.accountNameEl.textContent = state.profile.displayName;
      this.accountSubEl.textContent = `@${state.profile.username} • ${state.profile.friendCode}`;
    } else {
      this.accountNameEl.textContent = 'Convidado';
      this.accountSubEl.textContent = 'Progresso local';
    }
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

  private render(): void {
    clearChildren(this.contentEl);
    const state = this.accountState;
    const totalMatches = state?.history.length ?? 0;
    const totalWins = state?.history.filter((h) => h.selfWon).length ?? 0;
    const winRate = totalMatches > 0 ? Math.round((totalWins / totalMatches) * 100) : 0;
    const unlockedCount = state?.achievements.length ?? 0;
    const achTotal = ACHIEVEMENT_CATALOG.length;
    const achPct = Math.round((unlockedCount / achTotal) * 100);
    const acceptedFriends = state?.friends.filter((f) => f.status === 'accepted').length ?? 0;
    const pendingFriends =
      state?.friends.filter((f) => f.status === 'pending' && f.direction === 'incoming').length ?? 0;
    const invites = state?.invites ?? [];

    // Resume saved match banner
    if (this.savedRoomCode) {
      const code = this.savedRoomCode;
      this.contentEl.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#19150e] border border-[#c4a259]/55 p-3.5',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-amber-200 font-semibold',
            text: `Partida salva encontrada (Sala ${code}).`,
          }),
          el('button', {
            type: 'button',
            className:
              'px-4 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-bold text-xs cursor-pointer',
            text: 'Retomar Partida',
            on: { click: () => this.actions.onResumeSaved(code) },
          })
        )
      );
    }

    // Reconnect guest room banner (for players who dropped or closed the tab mid-game)
    if (this.savedGuestRoom && this.savedGuestRoom.roomCode !== this.savedRoomCode) {
      const guestRoom = this.savedGuestRoom;
      this.contentEl.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-950/60 border border-sky-400/60 p-3.5',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-sky-100 font-semibold',
            text: `🔄 Partida online recente encontrada (Sala ${guestRoom.roomCode} • ${guestRoom.playerName}).`,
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

    // Incoming friend room invites banner
    for (const inv of invites) {
      this.contentEl.append(
        el(
          'div',
          {
            className:
              'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-950/55 border border-sky-400/55 p-3.5',
          },
          el('div', {
            className: 'text-xs sm:text-sm text-sky-100 font-semibold',
            text: `📩 ${inv.fromDisplayName} convidou você para uma sala!`,
          }),
          el(
            'div',
            { className: 'flex items-center gap-2' },
            el('button', {
              type: 'button',
              className:
                'px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer',
              text: 'Entrar na Sala',
              on: { click: () => this.actions.onJoinInvite(inv.roomCode) },
            }),
            el('button', {
              type: 'button',
              className:
                'px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer',
              text: 'Dispensar',
              on: { click: () => this.actions.onDismissInvite(inv.id) },
            })
          )
        )
      );
    }

    const hubCard = (
      icon: string,
      title: string,
      subtitle: string,
      footer: HTMLElement | null,
      accentBorder: string,
      onClick: () => void
    ) =>
      el(
        'button',
        {
          type: 'button',
          className: `text-left p-5 rounded-2xl bg-[#0b1824]/90 hover:bg-[#132638] border ${accentBorder} transition shadow-xl flex flex-col justify-between gap-3 cursor-pointer`,
          on: { click: onClick },
        },
        el(
          'div',
          { className: 'space-y-1.5' },
          el('div', { className: 'text-3xl', text: icon }),
          el('h2', { className: 'text-lg sm:text-xl font-extrabold text-white', text: title }),
          el('p', { className: 'text-xs text-slate-300 leading-relaxed', text: subtitle })
        ),
        footer ?? ''
      );

    this.contentEl.append(
      el(
        'div',
        { className: 'grid grid-cols-1 md:grid-cols-2 gap-4' },
        hubCard(
          '⚔️',
          'Jogar',
          'Crie uma sala online, entre com código ou enfrente a IA no tabuleiro 3D.',
          el('span', {
            className: 'inline-flex items-center text-xs font-extrabold text-[#edd26f]',
            text: 'Abrir salas e modos →',
          }),
          'border-[#c4a259]/65 hover:border-[#edd26f]',
          () => this.actions.onPlay()
        ),
        hubCard(
          '👤',
          'Ver Perfil',
          'Acompanhe seu histórico de partidas, taxa de vitória e edite seu império favorito.',
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-2 text-[11px] font-mono text-sky-200' },
            el('span', { className: 'px-2 py-0.5 rounded bg-slate-900 border border-slate-700', text: `${totalMatches} partidas` }),
            el('span', { className: 'px-2 py-0.5 rounded bg-slate-900 border border-slate-700', text: `${totalWins} vitórias (${winRate}%)` })
          ),
          'border-sky-500/45 hover:border-sky-400',
          () => this.actions.onOpenAccountTab('history')
        ),
        hubCard(
          '🏆',
          'Ver Conquistas',
          'Desbloqueie medalhas raras, épicas e lendárias vencendo batalhas estratégicas.',
          el(
            'div',
            { className: 'w-full space-y-1' },
            el(
              'div',
              { className: 'flex justify-between text-[10px] font-bold text-amber-200' },
              el('span', { text: `${unlockedCount}/${achTotal} desbloqueadas` }),
              el('span', { text: `${achPct}%` })
            ),
            el(
              'div',
              { className: 'h-2 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-700' },
              el('div', {
                className: 'h-full bg-gradient-to-r from-[#c4a259] to-[#edd26f]',
                style: { width: `${achPct}%` },
              })
            )
          ),
          'border-amber-500/45 hover:border-amber-300',
          () => this.actions.onOpenAccountTab('achievements')
        ),
        hubCard(
          '👥',
          'Amigos',
          'Adicione amigos pelo @usuario ou código WAR-XXXX e envie convites de sala.',
          el(
            'div',
            { className: 'flex flex-wrap items-center gap-2 text-[11px] font-semibold' },
            el('span', {
              className: 'px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-200',
              text: `${acceptedFriends} amigo(s)`,
            }),
            pendingFriends + invites.length > 0
              ? el('span', {
                  className: 'px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-extrabold',
                  text: `${pendingFriends + invites.length} pendente(s)`,
                })
              : ''
          ),
          'border-emerald-500/45 hover:border-emerald-400',
          () => this.actions.onOpenAccountTab('friends')
        )
      )
    );

    if (state?.profile) {
      const code = state.profile.friendCode;
      this.contentEl.append(
        el(
          'div',
          {
            className:
              'rounded-xl bg-[#08121c]/80 border border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300',
          },
          el('span', { text: `Seu código de amizade: ${code}` }),
          el('button', {
            type: 'button',
            className: 'px-3 py-1 rounded-lg bg-[#c4a259]/20 hover:bg-[#c4a259]/35 border border-[#c4a259]/45 text-[#edd26f] font-bold cursor-pointer',
            text: 'Copiar Código',
            on: {
              click: () => {
                void copyToClipboard(code).then((ok) =>
                  this.actions.onToast(ok ? `Código ${code} copiado!` : code, 'success')
                );
              },
            },
          })
        )
      );
    }
  }
}

