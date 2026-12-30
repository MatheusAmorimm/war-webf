import {
  ACHIEVEMENT_CATALOG,
  type AchievementRarity,
} from '@/application/account/achievements';
import type { AccountPort, AccountState } from '@/application/ports/account-port';
import { MAX_PLAYER_NAME_LENGTH } from '@/application/protocol/messages';
import { ARMY_COLORS, type ArmyColor } from '@/domain/model/rules';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { clearChildren, copyToClipboard, el } from '@/presentation/ui/dom';

export type AccountModalTab = 'account' | 'history' | 'achievements' | 'friends';

export interface AccountModalCallbacks {
  onToast(message: string, kind: 'info' | 'success' | 'warn' | 'error'): void;
  onJoinInvite(roomCode: string, inviteId?: string): void;
  getActiveRoomCode(): string | null;
}

const RARITY_STYLES: Readonly<Record<AchievementRarity, { label: string; className: string; cardClassName: string }>> = {
  common: {
    label: 'Comum',
    className: 'border-slate-500/70 text-slate-200 bg-slate-800/85',
    cardClassName: 'bg-[#0b1928]/88 border-slate-600/60',
  },
  rare: {
    label: 'Rara',
    className: 'border-sky-400/75 text-sky-200 bg-sky-950/80',
    cardClassName: 'bg-[#081b2e]/90 border-sky-400/60 shadow-[0_0_20px_rgba(56,189,248,0.18)]',
  },
  epic: {
    label: 'Épica',
    className: 'border-purple-400/80 text-purple-200 bg-purple-950/80',
    cardClassName: 'bg-[#1a1030]/90 border-purple-400/65 shadow-[0_0_22px_rgba(192,132,252,0.22)]',
  },
  legendary: {
    label: 'Lendária',
    className: 'border-amber-300/90 text-amber-100 bg-amber-900/75',
    cardClassName: 'bg-[#221707]/92 border-amber-400/80 shadow-[0_0_26px_rgba(251,191,36,0.28)]',
  },
};

const TAB_HEADERS: Readonly<
  Record<AccountModalTab, { kicker: string; title: string; borderClass: string; activeClass: string; kickerClass: string }>
> = {
  account: {
    kicker: 'Identidade Militar',
    title: 'CONTA DO COMANDANTE',
    borderClass: 'border-[#edd26f]/55',
    kickerClass: 'text-[#edd26f]',
    activeClass:
      'border-[#edd26f] bg-gradient-to-r from-[#2c210e]/95 to-[#1a150b]/90 text-[#edd26f] shadow-[0_0_18px_rgba(237,210,111,0.28)]',
  },
  history: {
    kicker: 'Arquivo de Campanhas',
    title: 'PERFIL & HISTÓRICO',
    borderClass: 'border-sky-400/55',
    kickerClass: 'text-sky-300',
    activeClass:
      'border-sky-400 bg-gradient-to-r from-sky-950/95 to-[#0b1f33]/90 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.28)]',
  },
  achievements: {
    kicker: 'Salão de Honrarias',
    title: 'CONQUISTAS & MEDALHAS',
    borderClass: 'border-amber-400/55',
    kickerClass: 'text-amber-300',
    activeClass:
      'border-amber-400 bg-gradient-to-r from-amber-950/95 to-[#231707]/90 text-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.28)]',
  },
  friends: {
    kicker: 'Rede de Coalizão',
    title: 'AMIGOS & CONVITES',
    borderClass: 'border-emerald-400/55',
    kickerClass: 'text-emerald-300',
    activeClass:
      'border-emerald-400 bg-gradient-to-r from-emerald-950/95 to-[#072118]/90 text-emerald-200 shadow-[0_0_18px_rgba(52,211,153,0.28)]',
  },
};

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export class AccountModal {
  private readonly backdrop: HTMLElement;
  private readonly headerKickerEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabsBar: HTMLElement;
  private readonly account: AccountPort;
  private readonly callbacks: AccountModalCallbacks;

  private activeTab: AccountModalTab = 'account';
  private authMode: 'login' | 'signup' = 'login';
  private busy = false;
  private feedback: { text: string; kind: 'error' | 'success' } | null = null;
  private state: AccountState;

  constructor(root: HTMLElement, account: AccountPort, callbacks: AccountModalCallbacks) {
    this.account = account;
    this.callbacks = callbacks;
    this.state = account.getState();

    this.headerKickerEl = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.26em] text-[#edd26f]',
      text: TAB_HEADERS.account.kicker,
    });
    this.headerTitleEl = el('h2', {
      className: 'text-xl sm:text-2xl font-black tracking-[0.12em] text-white drop-shadow',
      text: TAB_HEADERS.account.title,
    });

    this.tabsBar = el('div', { className: 'flex flex-wrap gap-2' });
    this.bodyEl = el('div', {
      className:
        'rounded-2xl border border-[#edd26f]/55 bg-[#07131f]/86 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.8)] p-5 sm:p-7 space-y-5',
    });

    const closeBtn = el('button', {
      type: 'button',
      className:
        'px-3.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-slate-500/55 hover:border-[#edd26f]/70 text-slate-100 text-xs font-bold cursor-pointer transition backdrop-blur-md',
      text: '← Fechar',
      on: { click: () => this.close() },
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
        el('div', {
          className:
            'w-11 h-11 rounded-xl bg-gradient-to-br from-[#edd26f] via-[#c4a259] to-[#6f501c] flex items-center justify-center text-[#140e07] font-black text-2xl shadow-[0_0_24px_rgba(196,162,89,0.5)] border border-[#f8e7a0]/70',
          text: 'W',
        }),
        el('div', undefined, this.headerKickerEl, this.headerTitleEl)
      ),
      closeBtn
    );

    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3 mt-auto',
      },
      el('span', { text: 'Progresso sincronizado com Supabase + fallback local seguro' }),
      el('span', { className: 'text-[#edd26f] font-bold', text: 'WAR Tático — Dossiê do Comandante' })
    );

    const pageShell = el(
      'div',
      {
        className:
          'relative z-20 flex-1 w-full max-w-5xl mx-auto px-5 sm:px-8 pb-8 pt-2 flex flex-col gap-5',
      },
      this.tabsBar,
      this.bodyEl,
      footerBar
    );

    const bgOverlay = el('div', {
      className:
        'pointer-events-none fixed inset-0 z-10 bg-gradient-to-r from-[#040a12]/90 via-[#05101c]/66 to-[#040a12]/80',
    });
    const bgBottomFade = el('div', {
      className:
        'pointer-events-none fixed inset-0 z-10 bg-gradient-to-t from-[#040a12]/94 via-transparent to-[#040a12]/58',
    });

    this.backdrop = el(
      'div',
      {
        className:
          'hidden fixed inset-0 z-50 overflow-y-auto flex flex-col bg-[#040a12] bg-cover bg-center bg-no-repeat',
        style: {
          backgroundImage: "url('/images/dossier-bg.jpg')",
        },
      },
      bgOverlay,
      bgBottomFade,
      topBar,
      pageShell
    );

    root.appendChild(this.backdrop);
    account.subscribe((next) => {
      this.state = next;
      if (!this.backdrop.classList.contains('hidden')) {
        this.render();
      }
    });
  }

  open(tab: AccountModalTab = 'account'): void {
    this.activeTab = tab;
    this.feedback = null;
    this.backdrop.classList.remove('hidden');
    if (this.state.profile && tab === 'friends') {
      void this.account.refreshSocial();
    }
    this.render();
  }

  close(): void {
    this.backdrop.classList.add('hidden');
  }

  isOpen(): boolean {
    return !this.backdrop.classList.contains('hidden');
  }

  private render(): void {
    const meta = TAB_HEADERS[this.activeTab];
    this.headerKickerEl.textContent = meta.kicker;
    this.headerKickerEl.className = `text-[10px] font-black uppercase tracking-[0.26em] ${meta.kickerClass}`;
    this.headerTitleEl.textContent = meta.title;
    this.bodyEl.className = `rounded-2xl border ${meta.borderClass} bg-[#07131f]/86 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.8)] p-5 sm:p-7 space-y-5`;

    this.renderTabs();
    clearChildren(this.bodyEl);

    if (this.feedback) {
      this.bodyEl.append(
        el('div', {
          className:
            this.feedback.kind === 'error'
              ? 'rounded-lg bg-red-950/70 border border-red-500/60 px-3.5 py-2 text-xs text-red-200 font-semibold'
              : 'rounded-lg bg-emerald-950/70 border border-emerald-500/60 px-3.5 py-2 text-xs text-emerald-200 font-semibold',
          text: this.feedback.text,
        })
      );
    }

    if (this.activeTab === 'account') this.renderAccountTab();
    else if (this.activeTab === 'history') this.renderHistoryTab();
    else if (this.activeTab === 'achievements') this.renderAchievementsTab();
    else this.renderFriendsTab();
  }

  private renderTabs(): void {
    clearChildren(this.tabsBar);
    const pendingFriends = this.state.friends.filter(
      (f) => f.status === 'pending' && f.direction === 'incoming'
    ).length;
    const pendingCount = pendingFriends + this.state.invites.length;

    const tabs: Array<{ id: AccountModalTab; label: string }> = [
      { id: 'account', label: '👤 Conta' },
      { id: 'history', label: `📜 Histórico (${this.state.history.length})` },
      {
        id: 'achievements',
        label: `🏆 Conquistas (${this.state.achievements.length}/${ACHIEVEMENT_CATALOG.length})`,
      },
      { id: 'friends', label: pendingCount > 0 ? `👥 Amigos (${pendingCount})` : '👥 Amigos' },
    ];

    for (const tab of tabs) {
      const active = this.activeTab === tab.id;
      const meta = TAB_HEADERS[tab.id];
      this.tabsBar.append(
        el('button', {
          type: 'button',
          className: active
            ? `px-4 py-2.5 rounded-xl border text-xs font-black tracking-wide uppercase backdrop-blur-md cursor-pointer transition ${meta.activeClass}`
            : 'px-4 py-2.5 rounded-xl border border-slate-700/70 bg-[#08131f]/75 hover:bg-[#0f2236]/90 text-slate-300 hover:text-white text-xs font-bold tracking-wide uppercase backdrop-blur-md cursor-pointer transition',
          text: tab.label,
          on: {
            click: () => {
              this.activeTab = tab.id;
              this.feedback = null;
              if (tab.id === 'friends' && this.state.profile) {
                void this.account.refreshSocial();
              }
              this.render();
            },
          },
        })
      );
    }
  }

  private renderAccountTab(): void {
    const profile = this.state.profile;
    const inputStyle =
      'w-full px-3 py-2 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-xs text-white';

    if (!this.state.supabaseConfigured) {
      this.bodyEl.append(
        el(
          'div',
          { className: 'rounded-xl bg-amber-950/40 border border-amber-500/45 p-4 space-y-2 text-xs text-amber-100' },
          el('div', { className: 'font-extrabold text-amber-200', text: '⚠️ Supabase ainda não conectado' }),
          el('p', {
            className: 'leading-relaxed text-amber-100/90',
            text: 'Seu histórico e suas conquistas já estão funcionando localmente neste navegador! Para ativar criação de contas na nuvem e lista de amigos, configure SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY — veja docs/11-deploy-dev-prod-vercel.md.',
          })
        )
      );
      return;
    }

    if (profile) {
      const displayInput = el('input', {
        type: 'text',
        maxLength: MAX_PLAYER_NAME_LENGTH,
        value: profile.displayName,
        className: inputStyle,
      });
      const empireSelect = el(
        'select',
        {
          className: inputStyle,
          value: profile.favoriteEmpire,
        },
        ...ARMY_COLORS.map((c) =>
          el('option', {
            value: c,
            text: `${ARMY_PALETTE[c].emperor} — ${ARMY_PALETTE[c].empire} (${ARMY_PALETTE[c].label})`,
          })
        )
      );

      this.bodyEl.append(
        el(
          'div',
          { className: 'rounded-xl bg-[#08121c] border border-[#c4a259]/40 p-4 flex flex-wrap items-center justify-between gap-3' },
          el(
            'div',
            undefined,
            el('div', { className: 'text-lg font-extrabold text-white', text: profile.displayName }),
            el('div', { className: 'text-xs text-slate-400', text: `@${profile.username}${profile.email ? ` • ${profile.email}` : ''}` })
          ),
          el(
            'button',
            {
              type: 'button',
              className: 'px-3 py-1.5 rounded-lg bg-[#c4a259]/20 hover:bg-[#c4a259]/35 border border-[#c4a259]/50 text-[#edd26f] font-mono text-xs font-bold',
              text: `Código: ${profile.friendCode} (copiar)`,
              on: {
                click: () => {
                  void copyToClipboard(profile.friendCode).then((ok) => {
                    this.callbacks.onToast(
                      ok ? `Código ${profile.friendCode} copiado!` : profile.friendCode,
                      'success'
                    );
                  });
                },
              },
            }
          )
        ),
        el(
          'form',
          {
            className: 'space-y-3 rounded-xl bg-[#08121c] border border-slate-800 p-4',
            on: {
              submit: (e) => {
                e.preventDefault();
                this.busy = true;
                this.feedback = null;
                void this.account
                  .updateProfile({
                    displayName: displayInput.value,
                    favoriteEmpire: empireSelect.value as ArmyColor,
                  })
                  .then((res) => {
                    this.busy = false;
                    this.feedback = res.ok
                      ? { text: 'Perfil atualizado!', kind: 'success' }
                      : { text: res.error ?? 'Erro ao salvar perfil.', kind: 'error' };
                    this.render();
                  });
              },
            },
          },
          el(
            'label',
            { className: 'block space-y-1' },
            el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Nome de Comandante (máx. 16)' }),
            displayInput
          ),
          el(
            'label',
            { className: 'block space-y-1' },
            el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Império Favorito' }),
            empireSelect
          ),
          el(
            'div',
            { className: 'flex items-center justify-between pt-2' },
            el('button', {
              type: 'button',
              className: 'px-4 py-2 rounded-lg bg-red-950/70 hover:bg-red-900/80 border border-red-500/40 text-red-200 text-xs font-bold',
              text: 'Sair da Conta',
              on: {
                click: () => {
                  void this.account.signOut().then(() => {
                    this.callbacks.onToast('Você saiu da sua conta.', 'info');
                    this.render();
                  });
                },
              },
            }),
            el('button', {
              type: 'submit',
              disabled: this.busy,
              className: 'px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs',
              text: this.busy ? 'Salvando...' : 'Salvar Perfil',
            })
          )
        )
      );
      return;
    }

    // Logged-out Auth Form (Login / Sign Up)
    const toggle = el(
      'div',
      { className: 'flex gap-2' },
      el('button', {
        type: 'button',
        className:
          this.authMode === 'login'
            ? 'flex-1 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold'
            : 'flex-1 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold',
        text: 'Entrar',
        on: {
          click: () => {
            this.authMode = 'login';
            this.feedback = null;
            this.render();
          },
        },
      }),
      el('button', {
        type: 'button',
        className:
          this.authMode === 'signup'
            ? 'flex-1 py-2 rounded-lg bg-[#c4a259] text-slate-950 text-xs font-extrabold'
            : 'flex-1 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold',
        text: 'Criar Conta',
        on: {
          click: () => {
            this.authMode = 'signup';
            this.feedback = null;
            this.render();
          },
        },
      })
    );

    const emailInput = el('input', { type: 'email', attrs: { required: '' }, placeholder: 'voce@exemplo.com', className: inputStyle });
    const passInput = el('input', { type: 'password', attrs: { required: '' }, placeholder: 'Mínimo 6 caracteres', className: inputStyle });
    const userInput = el('input', { type: 'text', maxLength: 16, attrs: { required: '' }, placeholder: 'ex: general_ana', className: inputStyle });
    const nameInput = el('input', { type: 'text', maxLength: MAX_PLAYER_NAME_LENGTH, attrs: { required: '' }, placeholder: 'Ex: General Ana', className: inputStyle });

    this.bodyEl.append(
      toggle,
      el(
        'form',
        {
          className: 'space-y-3 rounded-xl bg-[#08121c] border border-slate-800 p-4',
          on: {
            submit: (e) => {
              e.preventDefault();
              this.busy = true;
              this.feedback = null;
              const promise =
                this.authMode === 'login'
                  ? this.account.signIn({ email: emailInput.value, password: passInput.value })
                  : this.account.signUp({
                      email: emailInput.value,
                      password: passInput.value,
                      username: userInput.value,
                      displayName: nameInput.value,
                    });
              void promise.then((res) => {
                this.busy = false;
                if (res.ok) {
                  this.feedback = {
                    text:
                      this.authMode === 'signup'
                        ? 'Conta criada! Se o Supabase exigir confirmação de e-mail, confira sua caixa de entrada.'
                        : 'Login realizado com sucesso!',
                    kind: 'success',
                  };
                } else {
                  this.feedback = { text: res.error ?? 'Erro de autenticação.', kind: 'error' };
                }
                this.render();
              });
            },
          },
        },
        this.authMode === 'signup'
          ? el(
              'div',
              { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' },
              el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Usuário único (@)' }), userInput),
              el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Nome de Comandante' }), nameInput)
            )
          : '',
        el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'E-mail' }), emailInput),
        el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Senha' }), passInput),
        el(
          'div',
          { className: 'flex justify-end pt-1' },
          el('button', {
            type: 'submit',
            disabled: this.busy,
            className: 'px-6 py-2.5 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs',
            text: this.busy ? 'Aguarde...' : this.authMode === 'login' ? 'Entrar' : 'Criar Conta Grátis',
          })
        )
      ),
      el('p', {
        className: 'text-[11px] text-slate-400 text-center',
        text: 'Você também pode jogar como convidado sem criar conta.',
      })
    );
  }

  private renderHistoryTab(): void {
    const history = this.state.history;
    const total = history.length;
    const wins = history.filter((h) => h.selfWon).length;
    const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
    const totalConquests = history.reduce((sum, h) => sum + h.conquests, 0);

    const statCard = (label: string, value: string, cardStyle: string, valueStyle: string) =>
      el(
        'div',
        { className: `rounded-xl border p-3.5 text-center shadow-lg ${cardStyle}` },
        el('div', { className: `text-2xl font-black font-mono ${valueStyle}`, text: value }),
        el('div', { className: 'text-[10px] uppercase tracking-wider text-slate-300 font-bold mt-0.5', text: label })
      );

    this.bodyEl.append(
      el(
        'div',
        { className: 'grid grid-cols-2 sm:grid-cols-4 gap-3' },
        statCard('Partidas', String(total), 'bg-sky-950/45 border-sky-400/45', 'text-sky-300'),
        statCard('Vitórias', String(wins), 'bg-emerald-950/45 border-emerald-400/45', 'text-emerald-300'),
        statCard('Taxa Vitória', `${winRate}%`, 'bg-[#211a08]/70 border-[#edd26f]/50', 'text-[#edd26f]'),
        statCard('Conquistas', String(totalConquests), 'bg-amber-950/45 border-amber-400/45', 'text-amber-300')
      )
    );

    if (history.length === 0) {
      this.bodyEl.append(
        el('div', {
          className: 'rounded-xl bg-[#06101a]/90 border border-slate-700/80 p-8 text-center text-xs text-slate-300',
          text: 'Nenhuma partida registrada ainda. Conclua uma guerra para preencher seu histórico!',
        })
      );
      return;
    }

    const list = el('div', { className: 'space-y-2.5' });
    for (const item of history) {
      const pal = ARMY_PALETTE[item.selfEmpireColor];
      list.append(
        el(
          'div',
          {
            className: `rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 transition ${
              item.selfWon
                ? 'border-emerald-500/55 bg-emerald-950/25'
                : 'border-rose-500/40 bg-rose-950/20'
            }`,
          },
          el(
            'div',
            { className: 'min-w-0 space-y-0.5' },
            el(
              'div',
              { className: 'flex items-center gap-2 text-xs font-extrabold' },
              el('span', {
                className: item.selfWon ? 'text-emerald-300' : 'text-rose-300',
                text: item.selfWon ? '🏆 VITÓRIA' : '⚔️ DERROTA',
              }),
              el('span', { style: { color: pal.emblem }, text: `• ${pal.empire}` }),
              el('span', {
                className: 'text-[10px] px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-200 font-semibold uppercase',
                text: item.mode === 'online' ? 'Online' : 'Local',
              })
            ),
            el('div', {
              className: 'text-[11px] text-slate-300/85',
              text: `Vencedor: ${item.winnerName} • ${item.rounds} rodadas • ${formatDuration(item.durationSec)} • ${formatDate(item.endedAt)}`,
            })
          ),
          el(
            'div',
            { className: 'flex items-center gap-2.5 text-[11px] font-mono text-slate-200 shrink-0' },
            el('span', { title: 'Batalhas', text: `⚔${item.battles}` }),
            el('span', { title: 'Conquistas', text: `🚩${item.conquests}` }),
            el('span', { title: 'Eliminações', text: `💀${item.eliminations}` }),
            el('span', { title: 'Trocas', text: `🃏${item.cardsTraded}` })
          )
        )
      );
    }
    this.bodyEl.append(list);
  }

  private renderAchievementsTab(): void {
    const unlockedMap = new Map(this.state.achievements.map((a) => [a.id, a.unlockedAt]));
    const pct = Math.round((unlockedMap.size / ACHIEVEMENT_CATALOG.length) * 100);

    this.bodyEl.append(
      el(
        'div',
        { className: 'space-y-1.5' },
        el(
          'div',
          { className: 'flex items-center justify-between text-xs font-bold' },
          el('span', { className: 'text-[#edd26f]', text: `${unlockedMap.size} de ${ACHIEVEMENT_CATALOG.length} desbloqueadas` }),
          el('span', { className: 'text-slate-400 font-mono', text: `${pct}%` })
        ),
        el(
          'div',
          { className: 'h-2.5 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-700' },
          el('div', {
            className: 'h-full bg-gradient-to-r from-[#c4a259] to-[#edd26f] transition-all',
            style: { width: `${pct}%` },
          })
        )
      )
    );

    const grid = el('div', { className: 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' });
    for (const def of ACHIEVEMENT_CATALOG) {
      const unlockedAt = unlockedMap.get(def.id);
      const rarity = RARITY_STYLES[def.rarity];
      grid.append(
        el(
          'div',
          {
            className: `rounded-xl border p-3.5 flex items-start gap-3 transition ${
              unlockedAt
                ? rarity.cardClassName
                : 'bg-[#060f19]/80 border-slate-800/80 opacity-55'
            }`,
          },
          el('div', {
            className: 'w-10 h-10 rounded-lg bg-[#08121c] border border-slate-700 flex items-center justify-center text-xl shrink-0',
            text: unlockedAt ? def.icon : '🔒',
          }),
          el(
            'div',
            { className: 'min-w-0 flex-1 space-y-0.5' },
            el(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              el('span', { className: 'text-xs font-extrabold text-white truncate', text: def.title }),
              el('span', {
                className: `text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${rarity.className}`,
                text: rarity.label,
              })
            ),
            el('div', { className: 'text-[11px] text-slate-300 leading-snug', text: def.description }),
            unlockedAt
              ? el('div', {
                  className: 'text-[10px] text-emerald-300 font-semibold',
                  text: `Desbloqueada em ${formatDate(unlockedAt)}`,
                })
              : null
          )
        )
      );
    }
    this.bodyEl.append(grid);
  }

  private renderFriendsTab(): void {
    if (!this.state.supabaseConfigured || !this.state.profile) {
      this.bodyEl.append(
        el('div', {
          className: 'rounded-xl bg-[#08121c] border border-slate-800 p-6 text-center text-xs text-slate-300 space-y-2',
          text: this.state.supabaseConfigured
            ? 'Entre na sua conta para adicionar amigos e enviar convites de sala.'
            : 'Configure o Supabase (docs/10-supabase-contas.md) para ativar a lista de amigos e convites online.',
        })
      );
      return;
    }

    const activeRoom = this.callbacks.getActiveRoomCode();
    const addInput = el('input', {
      type: 'text',
      maxLength: 20,
      placeholder: '@usuario ou WAR-XXXX',
      className: 'flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-xs text-white',
    });

    this.bodyEl.append(
      el(
        'form',
        {
          className: 'flex gap-2',
          on: {
            submit: (e) => {
              e.preventDefault();
              this.busy = true;
              void this.account.sendFriendRequest(addInput.value).then((res) => {
                this.busy = false;
                if (res.ok) {
                  addInput.value = '';
                  this.feedback = { text: 'Solicitação de amizade enviada!', kind: 'success' };
                } else {
                  this.feedback = { text: res.error ?? 'Erro ao adicionar amigo.', kind: 'error' };
                }
                this.render();
              });
            },
          },
        },
        addInput,
        el('button', {
          type: 'submit',
          disabled: this.busy,
          className:
            'px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-xs shrink-0 cursor-pointer transition shadow',
          text: '+ Adicionar',
        })
      )
    );

    // Incoming Room Invites
    if (this.state.invites.length > 0) {
      const box = el('div', { className: 'space-y-2' });
      box.append(el('h3', { className: 'text-[11px] font-black uppercase tracking-wider text-sky-300', text: 'Convites de Sala' }));
      for (const inv of this.state.invites) {
        box.append(
          el(
            'div',
            { className: 'rounded-xl bg-sky-950/40 border border-sky-500/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2' },
            el('div', {
              className: 'text-xs text-sky-100',
              text: `${inv.fromDisplayName} convidou você para a sala ${inv.roomCode}`,
            }),
            el(
              'div',
              { className: 'flex items-center gap-2' },
              el('button', {
                type: 'button',
                className: 'px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs',
                text: 'Entrar',
                on: {
                  click: () => {
                    this.close();
                    this.callbacks.onJoinInvite(inv.roomCode, inv.id);
                  },
                },
              }),
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs',
                text: 'Ignorar',
                on: {
                  click: () => void this.account.dismissRoomInvite(inv.id),
                },
              })
            )
          )
        );
      }
      this.bodyEl.append(box);
    }

    // Incoming Friend Requests
    const incoming = this.state.friends.filter(
      (f) => f.status === 'pending' && f.direction === 'incoming'
    );
    if (incoming.length > 0) {
      const box = el('div', { className: 'space-y-2' });
      box.append(el('h3', { className: 'text-[11px] font-black uppercase tracking-wider text-amber-300', text: 'Solicitações Recebidas' }));
      for (const req of incoming) {
        box.append(
          el(
            'div',
            { className: 'rounded-xl bg-[#08121c] border border-amber-500/45 px-3.5 py-2.5 flex items-center justify-between gap-2' },
            el('div', { className: 'text-xs text-white font-semibold truncate', text: `${req.displayName} (@${req.username})` }),
            el(
              'div',
              { className: 'flex items-center gap-1.5 shrink-0' },
              el('button', {
                type: 'button',
                className: 'px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs',
                text: 'Aceitar',
                on: { click: () => void this.account.respondFriendRequest(req.friendshipId, true) },
              }),
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs',
                text: 'Recusar',
                on: { click: () => void this.account.respondFriendRequest(req.friendshipId, false) },
              })
            )
          )
        );
      }
      this.bodyEl.append(box);
    }

    // Accepted Friends
    const accepted = this.state.friends.filter((f) => f.status === 'accepted');
    const friendsBox = el('div', { className: 'space-y-2' });
    friendsBox.append(el('h3', { className: 'text-[11px] font-black uppercase tracking-wider text-slate-400', text: `Seus Amigos (${accepted.length})` }));
    if (accepted.length === 0) {
      friendsBox.append(
        el('div', {
          className: 'rounded-xl bg-[#08121c] border border-slate-800 p-4 text-center text-xs text-slate-400',
          text: `Compartilhe seu código ${this.state.profile.friendCode} ou adicione amigos pelo @usuario.`,
        })
      );
    } else {
      for (const friend of accepted) {
        const pal = ARMY_PALETTE[friend.favoriteEmpire];
        friendsBox.append(
          el(
            'div',
            { className: 'rounded-xl bg-[#08121c] border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2' },
            el(
              'div',
              { className: 'flex items-center gap-2.5 min-w-0' },
              el('span', { className: 'w-3.5 h-3.5 rounded-full shrink-0', style: { backgroundColor: pal.fill } }),
              el(
                'div',
                { className: 'min-w-0' },
                el('div', { className: 'text-xs font-bold text-white truncate', text: friend.displayName }),
                el('div', { className: 'text-[10px] text-slate-400 truncate', text: `@${friend.username} • ${friend.friendCode}` })
              )
            ),
            el(
              'div',
              { className: 'flex items-center gap-1.5 shrink-0' },
              activeRoom
                ? el('button', {
                    type: 'button',
                    className: 'px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs',
                    text: `Convidar (${activeRoom})`,
                    on: {
                      click: () => {
                        void this.account.sendRoomInvite(friend.profileId, activeRoom).then((res) => {
                          this.callbacks.onToast(
                            res.ok
                              ? `Convite enviado para ${friend.displayName}!`
                              : res.error ?? 'Erro ao convidar.',
                            res.ok ? 'success' : 'error'
                          );
                        });
                      },
                    },
                  })
                : null,
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 text-xs',
                text: 'Remover',
                on: { click: () => void this.account.removeFriend(friend.friendshipId) },
              })
            )
          )
        );
      }
    }
    this.bodyEl.append(friendsBox);
  }
}
