import type { AccountPort } from '@/application/ports/account-port';
import { MAX_PLAYER_NAME_LENGTH } from '@/application/protocol/messages';
import { clearChildren, el } from '@/presentation/ui/dom';

export interface AuthViewActions {
  onAuthenticated(): void;
  onContinueAsGuest(): void;
  onInstallPwa?(): void;
}

// Dedicated full-screen Login / Sign Up screen — strictly separated from the Hub and Game screens.
export class AuthView {
  readonly element: HTMLElement;
  private readonly formContainer: HTMLElement;
  private readonly cardHeaderKicker: HTMLElement;
  private readonly cardHeaderTitle: HTMLElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly account: AccountPort;
  private readonly actions: AuthViewActions;

  private mode: 'login' | 'signup' = 'login';
  private busy = false;
  private feedback: { text: string; kind: 'error' | 'success' } | null = null;

  constructor(account: AccountPort, actions: AuthViewActions) {
    this.account = account;
    this.actions = actions;

    this.installBtn = el('button', {
      type: 'button',
      className:
        'px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#edd26f] to-emerald-400 hover:brightness-110 text-slate-950 text-xs font-black cursor-pointer transition shadow-lg whitespace-nowrap',
      text: '📲 Baixar App',
      on: { click: () => actions.onInstallPwa?.() },
    });

    this.cardHeaderKicker = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.22em] text-[#edd26f]',
      text: 'Acesso Restrito',
    });
    this.cardHeaderTitle = el('h2', {
      className: 'text-lg sm:text-xl font-black tracking-wide text-white',
      text: 'Entrar no Comando',
    });
    this.formContainer = el('div', { className: 'p-6 space-y-4' });

    const bgOverlay = el('div', {
      className:
        'pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#040a12]/90 via-[#05101c]/66 to-[#040a12]/84',
    });
    const bgBottomFade = el('div', {
      className:
        'pointer-events-none absolute inset-0 z-10 bg-gradient-to-t from-[#040a12]/94 via-transparent to-[#040a12]/58',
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
        el(
          'div',
          undefined,
          el('div', {
            className: 'text-[10px] font-black uppercase tracking-[0.26em] text-[#edd26f]',
            text: 'Acesso ao Quartel-General',
          }),
          el('div', {
            className: 'text-xs sm:text-sm font-black tracking-[0.14em] text-white/95 drop-shadow',
            text: 'WAR TÁTICO • EDIÇÃO ONLINE',
          })
        )
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        this.installBtn,
        el('div', {
          className:
            'hidden sm:block px-3.5 py-1.5 rounded-full bg-[#091522]/85 border border-[#c4a259]/45 text-[11px] font-bold text-[#edd26f] backdrop-blur-md shadow',
          text: '🌍 Mapa 3D Natural Earth',
        })
      )
    );

    const highlightPill = (text: string, borderClass: string) =>
      el('span', {
        className: `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#08131f]/82 border ${borderClass} text-xs font-bold text-slate-100 backdrop-blur-md shadow-lg`,
        text,
      });

    const heroColumn = el(
      'div',
      { className: 'w-full lg:w-[50%] space-y-4 text-center lg:text-left' },
      el('div', {
        className:
          'inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#091522]/85 border border-[#c4a259]/45 text-[10px] font-black uppercase tracking-[0.22em] text-[#edd26f]',
        text: '● Estratégia Global 3D',
      }),
      el('h1', {
        className:
          'war-hero-title text-4xl sm:text-6xl font-black tracking-wider text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.9)]',
        text: 'WAR TÁTICO',
      }),
      el('p', {
        className:
          'text-sm sm:text-base text-slate-200/90 max-w-lg mx-auto lg:mx-0 leading-relaxed drop-shadow',
        text: 'Conquiste continentes, forme alianças e comande impérios históricos em partidas online ou contra bots inteligentes.',
      }),
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-center lg:justify-start gap-2.5 pt-1' },
        highlightPill('🌍 Tabuleiro 3D Real', 'border-sky-500/45'),
        highlightPill('⚔️ 8 Impérios Históricos', 'border-[#c4a259]/50'),
        highlightPill('🏆 Conquistas & Amigos', 'border-emerald-500/45')
      )
    );

    const card = el(
      'div',
      {
        className:
          'w-full max-w-md rounded-2xl border border-[#c4a259]/55 bg-[#07131f]/88 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden',
      },
      el(
        'div',
        {
          className:
            'px-6 py-4 bg-gradient-to-r from-[#241b0b]/90 via-[#0c1d30]/90 to-[#07131f]/90 border-b border-[#c4a259]/40',
        },
        this.cardHeaderKicker,
        this.cardHeaderTitle
      ),
      this.formContainer
    );

    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3',
      },
      el('span', { text: '8 Impérios históricos • Tabuleiro 3D Natural Earth 50m • Regras Grow' }),
      el('span', { className: 'text-[#edd26f] font-bold', text: 'WAR Tático — Edição Online' })
    );

    const mainContent = el(
      'div',
      {
        className:
          'relative z-20 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-4 flex flex-col justify-between gap-6',
      },
      el(
        'div',
        { className: 'flex-1 flex flex-col lg:flex-row items-center justify-between gap-8' },
        heroColumn,
        card
      ),
      footerBar
    );

    this.element = el(
      'div',
      {
        className:
          'relative h-full w-full overflow-y-auto flex flex-col bg-[#040a12] bg-cover bg-center bg-no-repeat',
        style: {
          backgroundImage: "url('/images/auth-bg.jpg')",
        },
      },
      bgOverlay,
      bgBottomFade,
      topBar,
      mainContent
    );

    account.subscribe(() => this.render());
  }

  setPwaInstalled(installed: boolean): void {
    this.installBtn.classList.toggle('hidden', installed);
  }

  private render(): void {
    clearChildren(this.formContainer);
    const state = this.account.getState();

    const inputStyle =
      'w-full px-3.5 py-2.5 rounded-lg bg-[#06101a]/90 border border-slate-600/80 focus:border-[#edd26f] outline-none text-sm text-white placeholder-slate-500 transition';

    if (this.feedback) {
      this.formContainer.append(
        el('div', {
          className:
            this.feedback.kind === 'error'
              ? 'rounded-lg bg-red-950/80 border border-red-500/65 px-3.5 py-2 text-xs font-semibold text-red-200'
              : 'rounded-lg bg-emerald-950/80 border border-emerald-500/65 px-3.5 py-2 text-xs font-semibold text-emerald-200',
          text: this.feedback.text,
        })
      );
    }

    if (!state.supabaseConfigured) {
      this.cardHeaderKicker.textContent = 'Acesso Rápido';
      this.cardHeaderTitle.textContent = 'Modo Convidado';
      this.formContainer.append(
        el(
          'div',
          {
            className:
              'rounded-xl bg-amber-950/45 border border-amber-500/50 p-4 text-xs text-amber-100 space-y-1.5',
          },
          el('div', { className: 'font-extrabold text-amber-200', text: 'Modo Convidado Ativo' }),
          el('p', {
            className: 'leading-relaxed',
            text: 'As credenciais de login em nuvem ainda não estão configuradas neste ambiente. Seu histórico e conquistas serão salvos localmente.',
          })
        ),
        el('button', {
          type: 'button',
          className:
            'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
          text: 'Entrar no Hub como Convidado →',
          on: { click: () => this.actions.onContinueAsGuest() },
        })
      );
      return;
    }

    this.cardHeaderKicker.textContent =
      this.mode === 'login' ? 'Acesso Restrito' : 'Novo Alistamento';
    this.cardHeaderTitle.textContent =
      this.mode === 'login' ? 'Entrar no Comando' : 'Criar Conta Grátis';

    // Login / Sign Up Mode Tabs
    const tabBar = el(
      'div',
      { className: 'grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#050d17]/90 border border-slate-700/70' },
      el('button', {
        type: 'button',
        className:
          this.mode === 'login'
            ? 'py-2 rounded-lg bg-gradient-to-r from-sky-600 to-cyan-500 text-white text-xs font-extrabold cursor-pointer shadow transition'
            : 'py-2 rounded-lg text-slate-300 hover:text-white text-xs font-bold cursor-pointer transition',
        text: 'Entrar na Conta',
        on: {
          click: () => {
            this.mode = 'login';
            this.feedback = null;
            this.render();
          },
        },
      }),
      el('button', {
        type: 'button',
        className:
          this.mode === 'signup'
            ? 'py-2 rounded-lg bg-gradient-to-r from-[#edd26f] to-[#c4a259] text-slate-950 text-xs font-extrabold cursor-pointer shadow transition'
            : 'py-2 rounded-lg text-slate-300 hover:text-white text-xs font-bold cursor-pointer transition',
        text: 'Criar Conta Grátis',
        on: {
          click: () => {
            this.mode = 'signup';
            this.feedback = null;
            this.render();
          },
        },
      })
    );

    const emailInput = el('input', {
      type: 'email',
      attrs: { required: '', autocomplete: 'email' },
      placeholder: 'voce@exemplo.com',
      className: inputStyle,
    });
    const passInput = el('input', {
      type: 'password',
      attrs: { required: '', autocomplete: this.mode === 'login' ? 'current-password' : 'new-password' },
      placeholder: 'Mínimo 6 caracteres',
      className: inputStyle,
    });
    const userInput = el('input', {
      type: 'text',
      maxLength: 16,
      attrs: { required: '' },
      placeholder: 'ex: general_ana',
      className: inputStyle,
    });
    const nameInput = el('input', {
      type: 'text',
      maxLength: MAX_PLAYER_NAME_LENGTH,
      attrs: { required: '' },
      placeholder: 'Ex: General Ana',
      className: inputStyle,
    });

    const form = el(
      'form',
      {
        className: 'space-y-3.5',
        on: {
          submit: (e) => {
            e.preventDefault();
            if (this.busy) return;
            this.busy = true;
            this.feedback = null;
            const promise =
              this.mode === 'login'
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
                if (this.account.getState().profile) {
                  this.actions.onAuthenticated();
                  return;
                }
                this.feedback = {
                  text: 'Conta criada! Confira seu e-mail para confirmar ou faça login.',
                  kind: 'success',
                };
              } else {
                this.feedback = {
                  text: res.error ?? 'Erro ao autenticar. Tente novamente.',
                  kind: 'error',
                };
              }
              this.render();
            });
            this.render();
          },
        },
      },
      this.mode === 'signup'
        ? el(
            'div',
            { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' },
            el(
              'label',
              { className: 'block space-y-1' },
              el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Usuário (@)' }),
              userInput
            ),
            el(
              'label',
              { className: 'block space-y-1' },
              el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Nome no Jogo' }),
              nameInput
            )
          )
        : '',
      el(
        'label',
        { className: 'block space-y-1' },
        el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'E-mail' }),
        emailInput
      ),
      el(
        'label',
        { className: 'block space-y-1' },
        el('span', { className: 'text-[11px] font-semibold text-slate-300', text: 'Senha' }),
        passInput
      ),
      el('button', {
        type: 'submit',
        disabled: this.busy,
        className:
          this.mode === 'login'
            ? 'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition'
            : 'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
        text: this.busy
          ? 'Conectando...'
          : this.mode === 'login'
            ? 'Entrar →'
            : 'Criar Conta →',
      })
    );

    const divider = el(
      'div',
      { className: 'flex items-center gap-3 text-[11px] text-slate-400 uppercase tracking-widest' },
      el('div', { className: 'flex-1 h-px bg-slate-700/80' }),
      el('span', { text: 'ou' }),
      el('div', { className: 'flex-1 h-px bg-slate-700/80' })
    );

    const guestBtn = el('button', {
      type: 'button',
      className:
        'w-full py-2.5 rounded-xl bg-[#091522]/90 hover:bg-[#12263b] border border-slate-600/80 hover:border-[#edd26f]/60 text-slate-100 font-bold text-xs cursor-pointer transition',
      text: 'Jogar como Convidado (sem login)',
      on: { click: () => this.actions.onContinueAsGuest() },
    });

    this.formContainer.append(tabBar, form, divider, guestBtn);
  }
}

