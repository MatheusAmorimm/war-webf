import type { AccountPort } from '@/application/ports/account-port';
import { MAX_PLAYER_NAME_LENGTH } from '@/application/protocol/messages';
import { isBlockedName } from '@/application/security/content-moderation';
import { validatePassword } from '@/application/security/password-policy';
import { toggleLocale } from '@/presentation/i18n/locale';
import {
  getBrandMonogram,
  getBrandName,
  getBrandUpper,
  getLanguageButtonLabel,
  tr,
} from '@/presentation/i18n/translations';
import { createHoneypotField, createSubmitGuard } from '@/presentation/ui/anti-bot';
import { clearChildren, el } from '@/presentation/ui/dom';
import { createPasswordChecklist } from '@/presentation/ui/password-checklist';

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
  private readonly monogramEl: HTMLElement;
  private readonly headerKickerEl: HTMLElement;
  private readonly headerSubEl: HTMLElement;
  private readonly heroBadgeEl: HTMLElement;
  private readonly heroTitleEl: HTMLElement;
  private readonly heroDescEl: HTMLElement;
  private readonly heroPillsEl: HTMLElement;
  private readonly footerLeftEl: HTMLElement;
  private readonly footerRightEl: HTMLElement;
  private readonly mapPillEl: HTMLElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  private readonly account: AccountPort;
  private readonly actions: AuthViewActions;

  private mode: 'login' | 'signup' | 'forgot' | 'reset' = 'login';
  private lastEmail = '';
  private busy = false;
  private feedback: { text: string; kind: 'error' | 'success' } | null = null;

  constructor(account: AccountPort, actions: AuthViewActions) {
    this.account = account;
    this.actions = actions;

    this.langBtn = el('button', {
      type: 'button',
      className:
        'px-2.5 py-1.5 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-xs font-bold text-slate-100 cursor-pointer transition backdrop-blur-md whitespace-nowrap',
      text: getLanguageButtonLabel(),
      on: { click: () => toggleLocale() },
    });

    this.installBtn = el('button', {
      type: 'button',
      className:
        'px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#edd26f] to-emerald-400 hover:brightness-110 text-slate-950 text-xs font-black cursor-pointer transition shadow-lg whitespace-nowrap',
      text: tr('📲 Baixar App', '📲 Get App'),
      on: { click: () => actions.onInstallPwa?.() },
    });

    this.monogramEl = el('div', {
      className:
        'w-11 h-11 rounded-xl bg-gradient-to-br from-[#edd26f] via-[#c4a259] to-[#6f501c] flex items-center justify-center text-[#140e07] font-black text-xl shadow-[0_0_24px_rgba(196,162,89,0.5)] border border-[#f8e7a0]/70',
      text: getBrandMonogram(),
    });
    this.headerKickerEl = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.26em] text-[#edd26f]',
    });
    this.headerSubEl = el('div', {
      className: 'text-xs sm:text-sm font-black tracking-[0.14em] text-white/95 drop-shadow',
    });
    this.mapPillEl = el('div', {
      className:
        'hidden sm:block px-3.5 py-1.5 rounded-full bg-[#091522]/85 border border-[#c4a259]/45 text-[11px] font-bold text-[#edd26f] backdrop-blur-md shadow',
    });

    this.cardHeaderKicker = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.22em] text-[#edd26f]',
    });
    this.cardHeaderTitle = el('h2', {
      className: 'text-lg sm:text-xl font-black tracking-wide text-white',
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
        this.monogramEl,
        el('div', undefined, this.headerKickerEl, this.headerSubEl)
      ),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        this.langBtn,
        this.installBtn,
        this.mapPillEl
      )
    );

    this.heroBadgeEl = el('div', {
      className:
        'inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#091522]/85 border border-[#c4a259]/45 text-[10px] font-black uppercase tracking-[0.22em] text-[#edd26f]',
    });
    this.heroTitleEl = el('h1', {
      className:
        'war-hero-title text-4xl sm:text-6xl font-black tracking-wider text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.9)]',
    });
    this.heroDescEl = el('p', {
      className:
        'text-sm sm:text-base text-slate-200/90 max-w-lg mx-auto lg:mx-0 leading-relaxed drop-shadow',
    });
    this.heroPillsEl = el('div', {
      className: 'flex flex-wrap items-center justify-center lg:justify-start gap-2.5 pt-1',
    });

    const heroColumn = el(
      'div',
      { className: 'w-full lg:w-[50%] space-y-4 text-center lg:text-left' },
      this.heroBadgeEl,
      this.heroTitleEl,
      this.heroDescEl,
      this.heroPillsEl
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

    this.footerLeftEl = el('span', undefined);
    this.footerRightEl = el('span', { className: 'text-[#edd26f] font-bold' });
    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3',
      },
      this.footerLeftEl,
      this.footerRightEl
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

    account.subscribe((next) => {
      if (next.passwordRecoveryPending) {
        this.mode = 'reset';
      } else if (this.mode === 'reset') {
        this.mode = 'login';
      }
      this.render();
    });
  }

  showRecoveryError(message: string): void {
    this.mode = 'forgot';
    this.feedback = { text: message, kind: 'error' };
    this.render();
  }

  refreshLocale(): void {
    this.render();
  }

  setPwaInstalled(installed: boolean): void {
    this.installBtn.classList.toggle('hidden', installed);
  }

  private renderStaticChrome(): void {
    this.langBtn.textContent = getLanguageButtonLabel();
    this.installBtn.textContent = tr('📲 Baixar App', '📲 Get App');
    this.monogramEl.textContent = getBrandMonogram();
    this.headerKickerEl.textContent = tr('Acesso ao Quartel-General', 'Headquarters Access');
    this.headerSubEl.textContent = `${getBrandUpper()} • ${tr('EDIÇÃO ONLINE', 'ONLINE EDITION')}`;
    this.mapPillEl.textContent = tr('🌍 Mapa 3D Natural Earth', '🌍 Natural Earth 3D Map');
    this.heroBadgeEl.textContent = tr('● Estratégia Global 3D', '● Global 3D Strategy');
    this.heroTitleEl.textContent = getBrandUpper();
    this.heroDescEl.textContent = tr(
      'Conquiste continentes, forme alianças e comande impérios históricos em partidas online ou contra bots inteligentes.',
      'Conquer continents, rally allies, and command historic empires online or against smart AI opponents.'
    );
    this.footerLeftEl.textContent = tr(
      '8 Impérios históricos • Tabuleiro 3D Natural Earth 50m • Regras Clássicas',
      '8 Historic empires • Natural Earth 50m 3D Board • Classic Rules'
    );
    this.footerRightEl.textContent = `${getBrandName()} — ${tr('Edição Online', 'Online Edition')}`;

    clearChildren(this.heroPillsEl);
    const pill = (text: string, borderClass: string) =>
      el('span', {
        className: `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#08131f]/82 border ${borderClass} text-xs font-bold text-slate-100 backdrop-blur-md shadow-lg`,
        text,
      });
    this.heroPillsEl.append(
      pill(tr('🌍 Tabuleiro 3D Real', '🌍 Real 3D Board'), 'border-sky-500/45'),
      pill(tr('⚔️ 8 Impérios Históricos', '⚔️ 8 Historic Empires'), 'border-[#c4a259]/50'),
      pill(tr('🏆 Conquistas & Amigos', '🏆 Achievements & Friends'), 'border-emerald-500/45')
    );
  }

  private render(): void {
    this.renderStaticChrome();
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
      this.cardHeaderKicker.textContent = tr('Acesso Rápido', 'Quick Access');
      this.cardHeaderTitle.textContent = tr('Modo Convidado', 'Guest Mode');
      this.formContainer.append(
        el(
          'div',
          {
            className:
              'rounded-xl bg-amber-950/45 border border-amber-500/50 p-4 text-xs text-amber-100 space-y-1.5',
          },
          el('div', {
            className: 'font-extrabold text-amber-200',
            text: tr('Modo Convidado Ativo', 'Guest Mode Active'),
          }),
          el('p', {
            className: 'leading-relaxed',
            text: tr(
              'As credenciais de login em nuvem ainda não estão configuradas neste ambiente. Seu histórico e conquistas serão salvos localmente.',
              'Cloud login credentials are not configured in this environment yet. Your history and achievements will be saved locally.'
            ),
          })
        ),
        el('button', {
          type: 'button',
          className:
            'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
          text: tr('Entrar no Hub como Convidado →', 'Enter Hub as Guest →'),
          on: { click: () => this.actions.onContinueAsGuest() },
        })
      );
      return;
    }

    if (this.mode === 'forgot') {
      this.cardHeaderKicker.textContent = tr('Recuperação de Acesso', 'Access Recovery');
      this.cardHeaderTitle.textContent = tr('Esqueci Minha Senha', 'Forgot Password');

      const honeypot = createHoneypotField();
      const submitGuard = createSubmitGuard(500, 1200);
      const emailInput = el('input', {
        type: 'email',
        value: this.lastEmail,
        attrs: { required: '', autocomplete: 'email' },
        placeholder: tr('voce@exemplo.com', 'you@example.com'),
        className: inputStyle,
        on: {
          input: () => {
            this.lastEmail = emailInput.value;
          },
        },
      });
      const submitBtn = el('button', {
        type: 'submit',
        disabled: this.busy,
        className:
          'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
        text: this.busy
          ? tr('Enviando...', 'Sending...')
          : tr('Enviar Link de Recuperação →', 'Send Recovery Link →'),
      });
      const form = el(
        'form',
        {
          className: 'space-y-3.5',
          on: {
            submit: (e) => {
              e.preventDefault();
              if (this.busy) return;
              if (honeypot.isTripped()) {
                this.account.reportSecurityTrap('ui_honeypot');
                this.feedback = {
                  text: tr('Submissão bloqueada por segurança.', 'Submission blocked for security.'),
                  kind: 'error',
                };
                this.render();
                return;
              }
              if (!submitGuard.canSubmit()) {
                this.account.reportSecurityTrap('bot_submit_burst');
                this.feedback = {
                  text: tr(
                    'Aguarde um instante antes de tentar novamente.',
                    'Please wait a moment before trying again.'
                  ),
                  kind: 'error',
                };
                this.render();
                return;
              }
              submitGuard.markSubmitted();
              this.lastEmail = emailInput.value;
              this.busy = true;
              this.feedback = null;
              void this.account
                .requestPasswordReset({ email: emailInput.value })
                .then((res) => {
                  this.busy = false;
                  this.feedback = res.ok
                    ? {
                        text: tr(
                          'Se o e-mail estiver cadastrado, enviaremos um link para redefinir sua senha. Confira também a caixa de spam.',
                          'If this email is registered, we will send a password reset link shortly. Check your spam folder too.'
                        ),
                        kind: 'success',
                      }
                    : {
                        text:
                          res.error ??
                          tr(
                            'Não foi possível enviar o link agora.',
                            'Could not send recovery link right now.'
                          ),
                        kind: 'error',
                      };
                  this.render();
                });
              this.render();
            },
          },
        },
        honeypot.element,
        el('p', {
          className: 'text-xs text-slate-300 leading-relaxed',
          text: tr(
            'Informe o e-mail da sua conta. Se estiver cadastrado, enviaremos um link seguro para você criar uma nova senha.',
            'Enter your account email. If registered, we will send a secure link to create a new password.'
          ),
        }),
        el(
          'label',
          { className: 'block space-y-1' },
          el('span', {
            className: 'text-[11px] font-semibold text-slate-300',
            text: tr('E-mail', 'Email'),
          }),
          emailInput
        ),
        submitBtn
      );
      const backBtn = el('button', {
        type: 'button',
        className:
          'w-full py-2.5 rounded-xl bg-[#091522]/90 hover:bg-[#12263b] border border-slate-600/80 hover:border-[#edd26f]/60 text-slate-100 font-bold text-xs cursor-pointer transition',
        text: tr('← Voltar para o Login', '← Back to Sign In'),
        on: {
          click: () => {
            this.mode = 'login';
            this.feedback = null;
            this.render();
          },
        },
      });
      this.formContainer.append(form, backBtn);
      return;
    }

    if (this.mode === 'reset') {
      this.cardHeaderKicker.textContent = tr('Segurança da Conta', 'Account Security');
      this.cardHeaderTitle.textContent = tr('Definir Nova Senha', 'Set New Password');

      const newPassInput = el('input', {
        type: 'password',
        attrs: { required: '', autocomplete: 'new-password' },
        placeholder: tr('8+ chars, A-Z, a-z, 0-9 e símbolo', '8+ chars, A-Z, a-z, 0-9 & symbol'),
        className: inputStyle,
      });
      const confirmPassInput = el('input', {
        type: 'password',
        attrs: { required: '', autocomplete: 'new-password' },
        placeholder: tr('Repita a nova senha', 'Repeat new password'),
        className: inputStyle,
      });
      const passwordChecklist = createPasswordChecklist();
      newPassInput.addEventListener('input', () => {
        passwordChecklist.update(newPassInput.value);
      });
      passwordChecklist.update('');

      const submitBtn = el('button', {
        type: 'submit',
        disabled: this.busy,
        className:
          'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
        text: this.busy
          ? tr('Salvando...', 'Saving...')
          : tr('Salvar Nova Senha →', 'Save New Password →'),
      });

      const form = el(
        'form',
        {
          className: 'space-y-3.5',
          on: {
            submit: (e) => {
              e.preventDefault();
              if (this.busy) return;
              if (!validatePassword(newPassInput.value).valid) {
                this.feedback = {
                  text: tr(
                    'A senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
                    'Password requires 8+ chars, uppercase, lowercase, a digit, and a symbol.'
                  ),
                  kind: 'error',
                };
                this.render();
                return;
              }
              if (newPassInput.value !== confirmPassInput.value) {
                this.feedback = {
                  text: tr('As senhas não coincidem.', 'Passwords do not match.'),
                  kind: 'error',
                };
                this.render();
                return;
              }
              this.busy = true;
              this.feedback = null;
              void this.account
                .completePasswordRecovery({ newPassword: newPassInput.value })
                .then((res) => {
                  this.busy = false;
                  if (res.ok) {
                    this.mode = 'login';
                    this.feedback = {
                      text: tr(
                        'Senha redefinida com sucesso! Faça login com sua nova senha.',
                        'Password reset successfully! Sign in with your new password.'
                      ),
                      kind: 'success',
                    };
                  } else {
                    this.feedback = {
                      text:
                        res.error ??
                        tr(
                          'Não foi possível redefinir a senha. Tente novamente.',
                          'Could not reset password. Try again.'
                        ),
                      kind: 'error',
                    };
                  }
                  this.render();
                });
              this.render();
            },
          },
        },
        el(
          'label',
          { className: 'block space-y-1' },
          el('span', {
            className: 'text-[11px] font-semibold text-slate-300',
            text: tr('Nova Senha', 'New Password'),
          }),
          newPassInput,
          passwordChecklist.element
        ),
        el(
          'label',
          { className: 'block space-y-1' },
          el('span', {
            className: 'text-[11px] font-semibold text-slate-300',
            text: tr('Confirmar Nova Senha', 'Confirm New Password'),
          }),
          confirmPassInput
        ),
        submitBtn
      );

      const cancelBtn = el('button', {
        type: 'button',
        className:
          'w-full py-2.5 rounded-xl bg-[#091522]/90 hover:bg-[#12263b] border border-slate-600/80 hover:border-slate-400 text-slate-200 font-bold text-xs cursor-pointer transition',
        text: tr('Cancelar e voltar ao login', 'Cancel and return to login'),
        on: {
          click: () => {
            void this.account.cancelPasswordRecovery().then(() => {
              this.mode = 'login';
              this.feedback = null;
              this.render();
            });
          },
        },
      });
      this.formContainer.append(form, cancelBtn);
      return;
    }

    this.cardHeaderKicker.textContent =
      this.mode === 'login'
        ? tr('Acesso Restrito', 'Restricted Access')
        : tr('Novo Alistamento', 'New Enlistment');
    this.cardHeaderTitle.textContent =
      this.mode === 'login'
        ? tr('Entrar no Comando', 'Command Sign In')
        : tr('Criar Conta Grátis', 'Create Free Account');

    const tabBar = el(
      'div',
      { className: 'grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#050d17]/90 border border-slate-700/70' },
      el('button', {
        type: 'button',
        className:
          this.mode === 'login'
            ? 'py-2 rounded-lg bg-gradient-to-r from-sky-600 to-cyan-500 text-white text-xs font-extrabold cursor-pointer shadow transition'
            : 'py-2 rounded-lg text-slate-300 hover:text-white text-xs font-bold cursor-pointer transition',
        text: tr('Entrar na Conta', 'Sign In'),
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
        text: tr('Criar Conta Grátis', 'Create Account'),
        on: {
          click: () => {
            this.mode = 'signup';
            this.feedback = null;
            this.render();
          },
        },
      })
    );

    const honeypot = createHoneypotField();
    const submitGuard = createSubmitGuard(500, 1200);

    const emailInput = el('input', {
      type: 'email',
      value: this.lastEmail,
      attrs: { required: '', autocomplete: 'email' },
      placeholder: tr('voce@exemplo.com', 'you@example.com'),
      className: inputStyle,
      on: {
        input: () => {
          this.lastEmail = emailInput.value;
        },
      },
    });
    const passInput = el('input', {
      type: 'password',
      attrs: {
        required: '',
        autocomplete: this.mode === 'login' ? 'current-password' : 'new-password',
      },
      placeholder:
        this.mode === 'login'
          ? tr('Sua senha', 'Your password')
          : tr('8+ chars, A-Z, a-z, 0-9 e símbolo', '8+ chars, A-Z, a-z, 0-9 & symbol'),
      className: inputStyle,
    });
    const userInput = el('input', {
      type: 'text',
      maxLength: 16,
      attrs: { required: '' },
      placeholder: tr('ex: general_ana', 'e.g. general_alex'),
      className: inputStyle,
    });
    const nameInput = el('input', {
      type: 'text',
      maxLength: MAX_PLAYER_NAME_LENGTH,
      attrs: { required: '' },
      placeholder: tr('Ex: General Ana', 'e.g. General Alex'),
      className: inputStyle,
    });

    const passwordChecklist = createPasswordChecklist();

    const submitBtn = el('button', {
      type: 'submit',
      disabled: this.busy,
      className:
        this.mode === 'login'
          ? 'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition'
          : 'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] to-[#c4a259] hover:brightness-110 disabled:opacity-50 text-slate-950 font-black text-sm shadow-lg cursor-pointer transition',
      text: this.busy
        ? tr('Conectando...', 'Connecting...')
        : this.mode === 'login'
          ? tr('Entrar →', 'Sign In →')
          : tr('Criar Conta →', 'Create Account →'),
    });

    const updateChecklist = () => {
      if (this.mode !== 'signup') return;
      passwordChecklist.update(passInput.value);
    };
    passInput.addEventListener('input', updateChecklist);
    updateChecklist();

    const form = el(
      'form',
      {
        className: 'space-y-3.5',
        on: {
          submit: (e) => {
            e.preventDefault();
            if (this.busy) return;
            if (honeypot.isTripped()) {
              this.account.reportSecurityTrap('ui_honeypot');
              this.feedback = {
                text: tr('Submissão bloqueada por segurança.', 'Submission blocked for security.'),
                kind: 'error',
              };
              this.render();
              return;
            }
            if (!submitGuard.canSubmit()) {
              this.account.reportSecurityTrap('bot_submit_burst');
              this.feedback = {
                text: tr('Aguarde um instante antes de tentar novamente.', 'Please wait a moment before trying again.'),
                kind: 'error',
              };
              this.render();
              return;
            }
            if (this.mode === 'signup') {
              if (isBlockedName(userInput.value) || isBlockedName(nameInput.value)) {
                this.feedback = {
                  text: tr(
                    'Este nome ou usuário não é permitido pelas regras de comunidade.',
                    'This username or display name violates community guidelines.'
                  ),
                  kind: 'error',
                };
                this.render();
                return;
              }
              if (!validatePassword(passInput.value).valid) {
                this.feedback = {
                  text: tr(
                    'A senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
                    'Password requires 8+ chars, uppercase, lowercase, a digit, and a symbol.'
                  ),
                  kind: 'error',
                };
                this.render();
                return;
              }
            }

            submitGuard.markSubmitted();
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
                  text: tr(
                    'Conta criada! Confira seu e-mail para confirmar ou faça login.',
                    'Account created! Check your email to confirm or sign in.'
                  ),
                  kind: 'success',
                };
              } else {
                this.feedback = {
                  text: res.error ?? tr('Erro ao autenticar. Tente novamente.', 'Authentication failed. Try again.'),
                  kind: 'error',
                };
              }
              this.render();
            });
            this.render();
          },
        },
      },
      honeypot.element,
      this.mode === 'signup'
        ? el(
            'div',
            { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' },
            el(
              'label',
              { className: 'block space-y-1' },
              el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Usuário (@)', 'Username (@)') }),
              userInput
            ),
            el(
              'label',
              { className: 'block space-y-1' },
              el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Nome no Jogo', 'Display Name') }),
              nameInput
            )
          )
        : '',
      el(
        'label',
        { className: 'block space-y-1' },
        el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('E-mail', 'Email') }),
        emailInput
      ),
      el(
        'label',
        { className: 'block space-y-1' },
        el(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Senha', 'Password') }),
          this.mode === 'login'
            ? el('button', {
                type: 'button',
                className:
                  'text-[11px] font-semibold text-[#edd26f] hover:text-[#f8e7a0] underline-offset-2 hover:underline cursor-pointer transition',
                text: tr('Esqueci minha senha', 'Forgot password?'),
                on: {
                  click: () => {
                    this.lastEmail = emailInput.value;
                    this.mode = 'forgot';
                    this.feedback = null;
                    this.render();
                  },
                },
              })
            : ''
        ),
        passInput,
        this.mode === 'signup' ? passwordChecklist.element : ''
      ),
      submitBtn,
      this.mode === 'signup'
        ? el('p', {
            className: 'text-[10px] text-slate-400 text-center leading-relaxed',
            text: tr(
              '🔒 Seus dados são criptografados no banco em conformidade com a LGPD. Você pode exportar ou excluir sua conta a qualquer momento.',
              '🔒 Your data is encrypted at rest under privacy standards. Export or delete your account anytime.'
            ),
          })
        : ''
    );

    const divider = el(
      'div',
      { className: 'flex items-center gap-3 text-[11px] text-slate-400 uppercase tracking-widest' },
      el('div', { className: 'flex-1 h-px bg-slate-700/80' }),
      el('span', { text: tr('ou', 'or') }),
      el('div', { className: 'flex-1 h-px bg-slate-700/80' })
    );

    const guestBtn = el('button', {
      type: 'button',
      className:
        'w-full py-2.5 rounded-xl bg-[#091522]/90 hover:bg-[#12263b] border border-slate-600/80 hover:border-[#edd26f]/60 text-slate-100 font-bold text-xs cursor-pointer transition',
      text: tr('Jogar como Convidado (sem login)', 'Play as Guest (no login)'),
      on: { click: () => this.actions.onContinueAsGuest() },
    });

    this.formContainer.append(tabBar, form, divider, guestBtn);
  }
}
