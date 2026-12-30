import { el } from '@/presentation/ui/dom';

export interface OrientationOverlayActions {
  onRequestInstall(): void;
}

// Guides mobile users in portrait mode to rotate their device to landscape for the best 3D board proportions.
// Automatically hides in landscape mode and on desktop viewports.
export class OrientationOverlay {
  private readonly overlayEl: HTMLElement;
  private readonly cornerPillEl: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  private dismissed = false;
  private pwaInstalled = false;

  constructor(host: HTMLElement, actions: OrientationOverlayActions) {
    this.installBtn = el('button', {
      type: 'button',
      className:
        'btn-tactical-sheen w-full py-3 rounded-xl bg-gradient-to-r from-[#edd26f] via-amber-400 to-emerald-400 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm shadow-lg cursor-pointer transition',
      text: '📲 Baixar App (Tela Cheia)',
      on: { click: () => actions.onRequestInstall() },
    });

    const phoneIcon = el(
      'div',
      {
        className:
          'war-rotate-phone-anim w-12 h-20 rounded-xl border-2 border-[#edd26f] bg-[#0a1b2d]/90 shadow-[0_0_24px_rgba(237,210,111,0.35)] flex flex-col items-center justify-between py-2',
      },
      el('span', { className: 'w-5 h-0.5 rounded-full bg-[#edd26f]/70' }),
      el('span', { className: 'text-lg font-black text-[#edd26f]', text: 'W' }),
      el('span', { className: 'w-2 h-2 rounded-full bg-[#edd26f]/80' })
    );

    const card = el(
      'div',
      {
        className:
          'w-full max-w-sm rounded-3xl border-2 border-[#c4a259]/65 bg-[#07131f]/95 p-6 text-center space-y-4 shadow-[0_24px_70px_rgba(0,0,0,0.9)] backdrop-blur-md',
      },
      el(
        'div',
        { className: 'flex justify-center py-2' },
        el(
          'div',
          {
            className:
              'w-24 h-24 rounded-full border border-[#edd26f]/35 bg-[#0d2238]/70 flex items-center justify-center shadow-inner',
          },
          phoneIcon
        )
      ),
      el('div', {
        className:
          'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#c4a259]/20 border border-[#edd26f]/55 text-[10px] font-black uppercase tracking-[0.2em] text-[#edd26f]',
        text: 'MODO PAISAGEM RECOMENDADO',
      }),
      el('h2', {
        className: 'text-xl sm:text-2xl font-black tracking-wide text-white leading-tight',
        text: 'Gire o celular para a horizontal',
      }),
      el('p', {
        className: 'text-xs text-slate-300 leading-relaxed',
        text: 'O mapa 3D e os controles de batalha do WAR Tático foram desenhados para tela deitada, oferecendo a melhor proporção dos continentes e botões.',
      }),
      el(
        'div',
        { className: 'space-y-2.5 pt-1' },
        this.installBtn,
        el('button', {
          type: 'button',
          className:
            'w-full py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-600/80 text-slate-100 text-xs font-bold cursor-pointer transition',
          text: 'Continuar na vertical',
          on: {
            click: () => {
              this.dismissed = true;
              this.evaluate();
            },
          },
        })
      )
    );

    this.overlayEl = el(
      'div',
      {
        className:
          'hidden fixed inset-0 z-[90] flex items-center justify-center bg-[#040a12]/94 backdrop-blur-md p-6',
        attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Girar celular para horizontal' },
      },
      card
    );

    this.cornerPillEl = el('button', {
      type: 'button',
      className:
        'hidden fixed bottom-3 right-3 z-[85] px-3 py-1.5 rounded-full bg-[#091522]/92 border border-[#edd26f]/65 text-[11px] font-bold text-[#edd26f] shadow-xl backdrop-blur-md cursor-pointer transition hover:bg-[#12263b]',
      text: '🔄 Girar p/ horizontal',
      on: {
        click: () => {
          this.dismissed = false;
          this.evaluate();
        },
      },
    });

    host.append(this.overlayEl, this.cornerPillEl);

    const onChange = () => this.evaluate();
    window.addEventListener('resize', onChange);
    window.addEventListener('orientationchange', onChange);
    this.evaluate();
  }

  setPwaInstalled(installed: boolean): void {
    this.pwaInstalled = installed;
    this.installBtn.classList.toggle('hidden', installed);
  }

  notifyEnteredGame(): void {
    if (this.shouldPromptPortrait()) {
      this.dismissed = false;
      this.evaluate();
    }
  }

  private shouldPromptPortrait(): boolean {
    if (typeof window === 'undefined') return false;
    const isNarrowPortrait = window.innerWidth < window.innerHeight && window.innerWidth < 900;
    const isTouchLike =
      window.matchMedia?.('(pointer: coarse)').matches ||
      Math.min(window.innerWidth, window.innerHeight) <= 540;
    return isNarrowPortrait && isTouchLike;
  }

  private evaluate(): void {
    const prompt = this.shouldPromptPortrait();
    if (!prompt) {
      this.overlayEl.classList.add('hidden');
      this.cornerPillEl.classList.add('hidden');
      return;
    }
    this.installBtn.classList.toggle('hidden', this.pwaInstalled);
    this.overlayEl.classList.toggle('hidden', this.dismissed);
    this.cornerPillEl.classList.toggle('hidden', !this.dismissed);
  }
}

