import type { AccountPort } from '@/application/ports/account-port';
import { MAX_PLAYER_NAME_LENGTH } from '@/application/protocol/messages';
import { clearChildren, el } from '@/presentation/ui/dom';

export interface AuthViewActions {
  onAuthenticated(): void;
  onContinueAsGuest(): void;
}

// Dedicated full-screen Login / Sign Up screen — strictly separated from the Hub and Game screens.
export class AuthView {
  readonly element: HTMLElement;
  private readonly formContainer: HTMLElement;
  private readonly account: AccountPort;
  private readonly actions: AuthViewActions;

  private mode: 'login' | 'signup' = 'login';
  private busy = false;
  private feedback: { text: string; kind: 'error' | 'success' } | null = null;

  constructor(account: AccountPort, actions: AuthViewActions) {
    this.account = account;
    this.actions = actions;

    this.formContainer = el('div', { className: 'p-6 sm:p-8 space-y-5' });

    const header = el(
      'div',
      {
        className: 'tex-wood-bar px-6 py-5 border-b border-[#c4a259]/45 flex flex-wrap items-center justify-between gap-3',
      },
      el(
        'div',
        { className: 'flex items-center gap-3.5' },
        el('div', {
          className:
            'w-12 h-12 rounded-xl bg-gradient-to-br from-[#c4a259] to-[#7f5e24] flex items-center justify-center text-[#16110c] font-extrabold text-2xl shadow-lg',
          text: 'W',
        }),
        el(
          'div',
          undefined,
          el('h1', {
            className: 'text-2xl sm:text-3xl font-extrabold tracking-wider text-[#edd26f]',
            text: 'WAR TÁTICO',
          }),
          el('p', {
            className: 'text-xs text-slate-300',
            text: 'Estratégia Global Online • Contas, Conquistas & Amigos',
          })
        )
      )
    );

    const card = el(
      'div',
      {
        className:
          'tex-gunmetal w-full max-w-lg rounded-2xl border border-[#c4a259]/45 shadow-2xl overflow-hidden backdrop-blur-md',
      },
      header,
      this.formContainer
    );

    this.element = el(
      'div',
      {
        className: 'tex-warroom-bg h-full w-full overflow-y-auto flex items-center justify-center p-4',
      },
      card
    );

    account.subscribe(() => this.render());
  }

  private render(): void {
    clearChildren(this.formContainer);
    const state = this.account.getState();

    const inputStyle =
      'w-full px-3.5 py-2.5 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-sm text-white';

    if (this.feedback) {
      this.formContainer.append(
        el('div', {
          className:
            this.feedback.kind === 'error'
              ? 'rounded-lg bg-red-950/75 border border-red-500/60 px-3.5 py-2 text-xs font-semibold text-red-200'
              : 'rounded-lg bg-emerald-950/75 border border-emerald-500/60 px-3.5 py-2 text-xs font-semibold text-emerald-200',
          text: this.feedback.text,
        })
      );
    }

    if (!state.supabaseConfigured) {
      this.formContainer.append(
        el(
          'div',
          { className: 'rounded-xl bg-amber-950/40 border border-amber-500/45 p-4 text-xs text-amber-100 space-y-1.5' },
          el('div', { className: 'font-extrabold text-amber-200', text: 'Modo Convidado Ativo' }),
          el('p', {
            className: 'leading-relaxed',
            text: 'As credenciais de login em nuvem ainda não estão configuradas neste ambiente. Seu histórico e conquistas serão salvos localmente.',
          })
        ),
        el('button', {
          type: 'button',
          className:
            'w-full py-3 rounded-xl bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer transition',
          text: 'Entrar no Hub como Convidado →',
          on: { click: () => this.actions.onContinueAsGuest() },
        })
      );
      return;
    }

    // Login / Sign Up Mode Tabs
    const tabBar = el(
      'div',
      { className: 'grid grid-cols-2 gap-2' },
      el('button', {
        type: 'button',
        className:
          this.mode === 'login'
            ? 'py-2 rounded-lg bg-sky-600 text-white text-xs font-extrabold cursor-pointer'
            : 'py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer',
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
            ? 'py-2 rounded-lg bg-[#c4a259] text-slate-950 text-xs font-extrabold cursor-pointer'
            : 'py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer',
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
          'w-full py-3 rounded-xl bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer transition',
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
        'w-full py-2.5 rounded-xl bg-[#0b1824] hover:bg-[#13283d] border border-slate-600/80 text-slate-100 font-bold text-xs cursor-pointer transition',
      text: 'Jogar como Convidado (sem login)',
      on: { click: () => this.actions.onContinueAsGuest() },
    });

    this.formContainer.append(tabBar, form, divider, guestBtn);
  }
}

