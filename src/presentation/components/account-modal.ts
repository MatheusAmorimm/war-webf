import {
  ACHIEVEMENT_CATALOG,
  type AchievementRarity,
} from '@/application/account/achievements';
import { computePlayerCareerStats } from '@/application/account/player-stats';
import type { AccountPort, AccountState } from '@/application/ports/account-port';
import { MAX_PLAYER_NAME_LENGTH } from '@/application/protocol/messages';
import { isBlockedName } from '@/application/security/content-moderation';
import { validatePassword } from '@/application/security/password-policy';
import { ARMY_COLORS, type ArmyColor } from '@/domain/model/rules';
import { toggleLocale } from '@/presentation/i18n/locale';
import {
  getBrandMonogram,
  getBrandName,
  getLanguageButtonLabel,
  getLocalizedAchievement,
  getLocalizedEmpire,
  tr,
} from '@/presentation/i18n/translations';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { createHoneypotField, createSubmitGuard } from '@/presentation/ui/anti-bot';
import {
  AVATAR_PRESETS,
  createAvatarElement,
  getAvatarLabel,
  processAvatarPhotoFile,
  type AvatarPresetId,
} from '@/presentation/ui/avatars';
import { clearChildren, copyToClipboard, el } from '@/presentation/ui/dom';
import { createPasswordChecklist } from '@/presentation/ui/password-checklist';

export type AccountModalTab = 'account' | 'history' | 'achievements' | 'friends';

export interface AccountModalCallbacks {
  onToast(message: string, kind: 'info' | 'success' | 'warn' | 'error'): void;
  onJoinInvite(roomCode: string, inviteId?: string): void;
  onSignedOut(): void;
  getActiveRoomCode(): string | null;
}

const RARITY_STYLES: Readonly<
  Record<AchievementRarity, { labelPt: string; labelEn: string; className: string; cardClassName: string }>
> = {
  common: {
    labelPt: 'Comum',
    labelEn: 'Common',
    className: 'border-slate-500/70 text-slate-200 bg-slate-800/85',
    cardClassName: 'bg-[#0b1928]/88 border-slate-600/60',
  },
  rare: {
    labelPt: 'Rara',
    labelEn: 'Rare',
    className: 'border-sky-400/75 text-sky-200 bg-sky-950/80',
    cardClassName: 'bg-[#081b2e]/90 border-sky-400/60 shadow-[0_0_20px_rgba(56,189,248,0.18)]',
  },
  epic: {
    labelPt: 'Épica',
    labelEn: 'Epic',
    className: 'border-purple-400/80 text-purple-200 bg-purple-950/80',
    cardClassName: 'bg-[#1a1030]/90 border-purple-400/65 shadow-[0_0_22px_rgba(192,132,252,0.22)]',
  },
  legendary: {
    labelPt: 'Lendária',
    labelEn: 'Legendary',
    className: 'border-amber-300/90 text-amber-100 bg-amber-900/75',
    cardClassName: 'bg-[#221707]/92 border-amber-400/80 shadow-[0_0_26px_rgba(251,191,36,0.28)]',
  },
};

function getTabHeaderMeta(tab: AccountModalTab) {
  const map: Record<
    AccountModalTab,
    { kicker: string; title: string; borderClass: string; activeClass: string; kickerClass: string }
  > = {
    account: {
      kicker: tr('Identidade Militar', 'Military Identity'),
      title: tr('CONTA & PERFIL', 'ACCOUNT & PROFILE'),
      borderClass: 'border-[#edd26f]/55',
      kickerClass: 'text-[#edd26f]',
      activeClass:
        'border-[#edd26f] bg-gradient-to-r from-[#2c210e]/95 to-[#1a150b]/90 text-[#edd26f] shadow-[0_0_18px_rgba(237,210,111,0.28)]',
    },
    history: {
      kicker: tr('Arquivo de Campanhas', 'Campaign Archive'),
      title: tr('PERFIL & HISTÓRICO', 'PROFILE & HISTORY'),
      borderClass: 'border-sky-400/55',
      kickerClass: 'text-sky-300',
      activeClass:
        'border-sky-400 bg-gradient-to-r from-sky-950/95 to-[#0b1f33]/90 text-sky-200 shadow-[0_0_18px_rgba(56,189,248,0.28)]',
    },
    achievements: {
      kicker: tr('Salão de Honrarias', 'Hall of Honors'),
      title: tr('CONQUISTAS & MEDALHAS', 'ACHIEVEMENTS & MEDALS'),
      borderClass: 'border-amber-400/55',
      kickerClass: 'text-amber-300',
      activeClass:
        'border-amber-400 bg-gradient-to-r from-amber-950/95 to-[#231707]/90 text-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.28)]',
    },
    friends: {
      kicker: tr('Rede de Coalizão', 'Coalition Network'),
      title: tr('AMIGOS & CONVITES', 'FRIENDS & INVITES'),
      borderClass: 'border-emerald-400/55',
      kickerClass: 'text-emerald-300',
      activeClass:
        'border-emerald-400 bg-gradient-to-r from-emerald-950/95 to-[#072118]/90 text-emerald-200 shadow-[0_0_18px_rgba(52,211,153,0.28)]',
    },
  };
  return map[tab];
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(tr('pt-BR', 'en-US'), {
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

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export class AccountModal {
  private readonly backdrop: HTMLElement;
  private readonly monogramEl: HTMLElement;
  private readonly headerKickerEl: HTMLElement;
  private readonly headerTitleEl: HTMLElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly footerLeftEl: HTMLElement;
  private readonly footerRightEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabsBar: HTMLElement;
  private readonly account: AccountPort;
  private readonly callbacks: AccountModalCallbacks;

  private activeTab: AccountModalTab = 'account';
  private authMode: 'login' | 'signup' | 'forgot' = 'login';
  private lastGuestEmail = '';
  private busy = false;
  private passwordBusy = false;
  private passwordFeedback: { text: string; kind: 'error' | 'success' } | null = null;
  private confirmDelete = false;
  private feedback: { text: string; kind: 'error' | 'success' } | null = null;
  private draftAvatarPreset: AvatarPresetId = 'marshal';
  private draftAvatarPhoto: string | null = null;
  private draftAvatarInitialized = false;
  private state: AccountState;

  constructor(root: HTMLElement, account: AccountPort, callbacks: AccountModalCallbacks) {
    this.account = account;
    this.callbacks = callbacks;
    this.state = account.getState();

    this.monogramEl = el('div', {
      className:
        'w-11 h-11 rounded-xl bg-gradient-to-br from-[#edd26f] via-[#c4a259] to-[#6f501c] flex items-center justify-center text-[#140e07] font-black text-xl shadow-[0_0_24px_rgba(196,162,89,0.5)] border border-[#f8e7a0]/70',
      text: getBrandMonogram(),
    });
    this.headerKickerEl = el('div', {
      className: 'text-[10px] font-black uppercase tracking-[0.26em] text-[#edd26f]',
    });
    this.headerTitleEl = el('h2', {
      className: 'text-xl sm:text-2xl font-black tracking-[0.12em] text-white drop-shadow',
    });

    this.langBtn = el('button', {
      type: 'button',
      className:
        'px-2.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-[#c4a259]/45 text-xs font-bold text-slate-100 cursor-pointer transition backdrop-blur-md whitespace-nowrap',
      text: getLanguageButtonLabel(),
      on: { click: () => toggleLocale() },
    });

    this.closeBtn = el('button', {
      type: 'button',
      className:
        'px-3.5 py-2 rounded-lg bg-[#091522]/85 hover:bg-[#12263b] border border-slate-500/55 hover:border-[#edd26f]/70 text-slate-100 text-xs font-bold cursor-pointer transition backdrop-blur-md',
      text: tr('← Fechar', '← Close'),
      on: { click: () => this.close() },
    });

    this.tabsBar = el('div', { className: 'flex flex-wrap gap-2' });
    this.bodyEl = el('div', {
      className:
        'rounded-2xl border border-[#edd26f]/55 bg-[#07131f]/86 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.8)] p-5 sm:p-7 space-y-5',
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
      el('div', { className: 'flex items-center gap-2' }, this.langBtn, this.closeBtn)
    );

    this.footerLeftEl = el('span', undefined);
    this.footerRightEl = el('span', { className: 'text-[#edd26f] font-bold' });
    const footerBar = el(
      'div',
      {
        className:
          'w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80 border-t border-white/10 pt-3 mt-auto',
      },
      this.footerLeftEl,
      this.footerRightEl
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

  refreshLocale(): void {
    if (!this.backdrop.classList.contains('hidden')) {
      this.render();
    } else {
      this.langBtn.textContent = getLanguageButtonLabel();
      this.monogramEl.textContent = getBrandMonogram();
      this.closeBtn.textContent = tr('← Fechar', '← Close');
    }
  }

  open(tab: AccountModalTab = 'account'): void {
    this.activeTab = tab;
    this.feedback = null;
    this.passwordFeedback = null;
    this.passwordBusy = false;
    this.confirmDelete = false;
    this.draftAvatarInitialized = false;
    this.backdrop.classList.remove('hidden');
    if (this.state.profile && tab === 'friends') {
      void this.account.refreshSocial();
    } else if (this.state.profile && (tab === 'history' || tab === 'achievements')) {
      void this.account.refreshHistory();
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
    const meta = getTabHeaderMeta(this.activeTab);
    this.monogramEl.textContent = getBrandMonogram();
    this.langBtn.textContent = getLanguageButtonLabel();
    this.closeBtn.textContent = tr('← Fechar', '← Close');
    this.headerKickerEl.textContent = meta.kicker;
    this.headerKickerEl.className = `text-[10px] font-black uppercase tracking-[0.26em] ${meta.kickerClass}`;
    this.headerTitleEl.textContent = meta.title;
    this.footerLeftEl.textContent = tr(
      'Dados criptografados com pgcrypto (AES-256) e proteção LGPD',
      'Data encrypted with pgcrypto (AES-256) & strict privacy controls'
    );
    this.footerRightEl.textContent = `${getBrandName()} — ${tr('Dossiê do Comandante', 'Commander Dossier')}`;
    this.bodyEl.className = `rounded-2xl border ${meta.borderClass} bg-[#07131f]/86 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.8)] p-5 sm:p-7 space-y-5`;

    this.renderTabs();
    clearChildren(this.bodyEl);

    if (this.feedback) {
      this.bodyEl.append(
        el('div', {
          className:
            this.feedback.kind === 'error'
              ? 'rounded-lg bg-red-950/75 border border-red-500/65 px-3.5 py-2 text-xs text-red-200 font-semibold'
              : 'rounded-lg bg-emerald-950/75 border border-emerald-500/65 px-3.5 py-2 text-xs text-emerald-200 font-semibold',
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
      { id: 'account', label: tr('👤 Conta', '👤 Account') },
      { id: 'history', label: `📜 ${tr('Histórico', 'History')} (${this.state.history.length})` },
      {
        id: 'achievements',
        label: `🏆 ${tr('Conquistas', 'Achievements')} (${this.state.achievements.length}/${ACHIEVEMENT_CATALOG.length})`,
      },
      {
        id: 'friends',
        label:
          pendingCount > 0
            ? `👥 ${tr('Amigos', 'Friends')} (${pendingCount})`
            : `👥 ${tr('Amigos', 'Friends')}`,
      },
    ];

    for (const tab of tabs) {
      const active = this.activeTab === tab.id;
      const meta = getTabHeaderMeta(tab.id);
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
              this.passwordFeedback = null;
              this.passwordBusy = false;
              this.confirmDelete = false;
              if (tab.id === 'friends' && this.state.profile) {
                void this.account.refreshSocial();
              } else if (
                (tab.id === 'history' || tab.id === 'achievements') &&
                this.state.profile
              ) {
                void this.account.refreshHistory();
              }
              this.render();
            },
          },
        })
      );
    }
  }

  private renderAvatarPicker(
    currentPreset: AvatarPresetId,
    currentPhoto: string | null,
    onChange: (preset: AvatarPresetId, photo: string | null) => void
  ): HTMLElement {
    const fileInput = el('input', {
      type: 'file',
      className: 'hidden',
      attrs: { accept: 'image/jpeg,image/png,image/webp' },
      on: {
        change: () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          fileInput.value = '';
          void processAvatarPhotoFile(file).then((res) => {
            if (!res.ok) {
              this.feedback = { text: res.error, kind: 'error' };
              this.render();
              return;
            }
            this.feedback = {
              text: tr('Foto carregada! Clique em Salvar para confirmar.', 'Photo ready! Click Save to apply.'),
              kind: 'success',
            };
            onChange(currentPreset, res.dataUrl);
          });
        },
      },
    });

    return el(
      'div',
      { className: 'rounded-xl bg-[#06101a]/90 border border-slate-700/80 p-4 space-y-3' },
      el(
        'div',
        { className: 'flex flex-wrap items-center justify-between gap-3' },
        el(
          'div',
          { className: 'flex items-center gap-3' },
          createAvatarElement(currentPreset, currentPhoto, 'w-14 h-14 text-2xl'),
          el(
            'div',
            undefined,
            el('div', {
              className: 'text-xs font-black uppercase tracking-wider text-[#edd26f]',
              text: tr('Avatar & Foto de Perfil', 'Avatar & Profile Photo'),
            }),
            el('div', {
              className: 'text-[11px] text-slate-400',
              text: tr(
                'Escolha um emblema militar ou envie uma foto (JPEG/PNG/WebP até 3 MB).',
                'Pick a commander emblem or upload a photo (JPEG/PNG/WebP up to 3 MB).'
              ),
            })
          )
        ),
        el(
          'div',
          { className: 'flex items-center gap-2' },
          fileInput,
          el('button', {
            type: 'button',
            className:
              'px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer transition',
            text: tr('📷 Enviar Foto', '📷 Upload Photo'),
            on: { click: () => fileInput.click() },
          }),
          currentPhoto
            ? el('button', {
                type: 'button',
                className:
                  'px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950 text-slate-300 hover:text-red-300 text-xs font-bold cursor-pointer transition',
                text: tr('Remover', 'Remove'),
                on: { click: () => onChange(currentPreset, null) },
              })
            : null
        )
      ),
      el(
        'div',
        { className: 'grid grid-cols-4 sm:grid-cols-8 gap-2' },
        ...AVATAR_PRESETS.map((preset) => {
          const selected = !currentPhoto && currentPreset === preset.id;
          return el(
            'button',
            {
              type: 'button',
              title: getAvatarLabel(preset.id),
              className: `flex flex-col items-center gap-1 p-1.5 rounded-xl border transition cursor-pointer ${
                selected
                  ? 'border-[#edd26f] bg-[#1a2838] ring-2 ring-[#edd26f]/60'
                  : 'border-slate-700/70 bg-[#08121c] hover:border-slate-500'
              }`,
              on: { click: () => onChange(preset.id, null) },
            },
            createAvatarElement(preset.id, null, 'w-8 h-8 text-sm'),
            el('span', {
              className: 'text-[9px] font-bold text-slate-300 truncate max-w-full',
              text: getAvatarLabel(preset.id),
            })
          );
        })
      )
    );
  }

  private renderChangePasswordPanel(): HTMLElement {
    const inputStyle =
      'w-full px-3 py-2 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-xs text-white';

    const currentPassInput = el('input', {
      type: 'password',
      attrs: { required: '', autocomplete: 'current-password' },
      placeholder: tr('Digite sua senha atual', 'Enter your current password'),
      className: inputStyle,
    });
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

    return el(
      'form',
      {
        className: 'rounded-xl bg-[#08121c] border border-slate-800 p-4 space-y-3',
        on: {
          submit: (e) => {
            e.preventDefault();
            if (this.passwordBusy) return;
            if (!currentPassInput.value) {
              this.passwordFeedback = {
                text: tr('Informe sua senha atual.', 'Enter your current password.'),
                kind: 'error',
              };
              this.render();
              return;
            }
            if (!validatePassword(newPassInput.value).valid) {
              this.passwordFeedback = {
                text: tr(
                  'A nova senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
                  'New password requires 8+ chars, uppercase, lowercase, a digit, and a symbol.'
                ),
                kind: 'error',
              };
              this.render();
              return;
            }
            if (newPassInput.value !== confirmPassInput.value) {
              this.passwordFeedback = {
                text: tr('As senhas não coincidem.', 'Passwords do not match.'),
                kind: 'error',
              };
              this.render();
              return;
            }
            if (newPassInput.value === currentPassInput.value) {
              this.passwordFeedback = {
                text: tr(
                  'A nova senha precisa ser diferente da senha atual.',
                  'New password must be different from your current password.'
                ),
                kind: 'error',
              };
              this.render();
              return;
            }

            this.passwordBusy = true;
            this.passwordFeedback = null;
            void this.account
              .changePassword({
                currentPassword: currentPassInput.value,
                newPassword: newPassInput.value,
              })
              .then((res) => {
                this.passwordBusy = false;
                if (res.ok) {
                  const msg = tr('Senha alterada com sucesso!', 'Password updated successfully!');
                  this.passwordFeedback = { text: msg, kind: 'success' };
                  this.callbacks.onToast(msg, 'success');
                } else {
                  this.passwordFeedback = {
                    text:
                      res.error ??
                      tr('Não foi possível alterar a senha.', 'Failed to update password.'),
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
        'div',
        { className: 'space-y-0.5' },
        el('div', {
          className: 'text-xs font-black uppercase tracking-wider text-[#edd26f]',
          text: tr('🔒 Alterar Senha', '🔒 Change Password'),
        }),
        el('p', {
          className: 'text-[11px] text-slate-400',
          text: tr(
            'Confirme sua senha atual para definir uma nova senha forte.',
            'Confirm your current password to set a new strong password.'
          ),
        })
      ),
      this.passwordFeedback
        ? el('div', {
            className:
              this.passwordFeedback.kind === 'error'
                ? 'rounded-lg bg-red-950/75 border border-red-500/65 px-3 py-2 text-xs text-red-200 font-semibold'
                : 'rounded-lg bg-emerald-950/75 border border-emerald-500/65 px-3 py-2 text-xs text-emerald-200 font-semibold',
            text: this.passwordFeedback.text,
          })
        : null,
      el(
        'label',
        { className: 'block space-y-1' },
        el('span', {
          className: 'text-[11px] font-semibold text-slate-300',
          text: tr('Senha atual', 'Current password'),
        }),
        currentPassInput
      ),
      el(
        'label',
        { className: 'block space-y-1.5' },
        el('span', {
          className: 'text-[11px] font-semibold text-slate-300',
          text: tr('Nova senha', 'New password'),
        }),
        newPassInput,
        passwordChecklist.element
      ),
      el(
        'label',
        { className: 'block space-y-1' },
        el('span', {
          className: 'text-[11px] font-semibold text-slate-300',
          text: tr('Confirmar nova senha', 'Confirm new password'),
        }),
        confirmPassInput
      ),
      el(
        'div',
        { className: 'flex justify-end pt-1' },
        el('button', {
          type: 'submit',
          disabled: this.passwordBusy,
          className:
            'px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer',
          text: this.passwordBusy
            ? tr('Atualizando...', 'Updating...')
            : tr('Atualizar Senha', 'Update Password'),
        })
      )
    );
  }

  private renderLgpdPanel(): HTMLElement {
    return el(
      'div',
      {
        className:
          'rounded-xl bg-[#06101a]/90 border border-slate-700/80 p-4 space-y-3',
      },
      el('div', {
        className: 'text-xs font-black uppercase tracking-wider text-sky-300',
        text: tr('Privacidade & Direitos LGPD', 'Privacy & Data Rights'),
      }),
      el('p', {
        className: 'text-[11px] text-slate-400 leading-relaxed',
        text: tr(
          'Seus dados pessoais são protegidos com criptografia AES-256 (pgcrypto) e RLS restrito. Você pode baixar uma cópia ou excluir permanentemente seus dados.',
          'Your personal data is encrypted at rest with AES-256 (pgcrypto) and strict RLS. You can export a copy or permanently erase your account anytime.'
        ),
      }),
      el(
        'div',
        { className: 'flex flex-wrap items-center gap-2' },
        el('button', {
          type: 'button',
          className:
            'px-3.5 py-2 rounded-lg bg-sky-950/80 hover:bg-sky-900 border border-sky-500/50 text-sky-200 text-xs font-bold cursor-pointer transition',
          text: tr('📥 Exportar meus dados (JSON)', '📥 Export my data (JSON)'),
          on: {
            click: () => {
              void this.account.exportMyData().then((res) => {
                if (!res.ok || !res.data) {
                  this.callbacks.onToast(res.error ?? tr('Erro ao exportar.', 'Export failed.'), 'error');
                  return;
                }
                triggerJsonDownload('fronteira-global-dados-lgpd.json', res.data);
                this.callbacks.onToast(
                  tr('Dados exportados com sucesso!', 'Data exported successfully!'),
                  'success'
                );
              });
            },
          },
        }),
        this.confirmDelete
          ? el(
              'div',
              { className: 'flex items-center gap-2' },
              el('button', {
                type: 'button',
                disabled: this.busy,
                className:
                  'px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-black cursor-pointer transition',
                text: tr('Confirmar Exclusão Definitiva', 'Confirm Permanent Deletion'),
                on: {
                  click: () => {
                    this.busy = true;
                    void this.account.deleteAccount().then((res) => {
                      this.busy = false;
                      this.confirmDelete = false;
                      if (!res.ok) {
                        this.feedback = {
                          text: res.error ?? tr('Erro ao excluir conta.', 'Failed to delete account.'),
                          kind: 'error',
                        };
                        this.render();
                        return;
                      }
                      this.callbacks.onToast(
                        tr('Conta e dados excluídos.', 'Account and data deleted.'),
                        'info'
                      );
                      this.close();
                      this.callbacks.onSignedOut();
                    });
                  },
                },
              }),
              el('button', {
                type: 'button',
                className:
                  'px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer',
                text: tr('Cancelar', 'Cancel'),
                on: {
                  click: () => {
                    this.confirmDelete = false;
                    this.render();
                  },
                },
              })
            )
          : el('button', {
              type: 'button',
              className:
                'px-3.5 py-2 rounded-lg bg-red-950/70 hover:bg-red-900/80 border border-red-500/45 text-red-200 text-xs font-bold cursor-pointer transition',
              text: tr('🗑️ Excluir meus dados / conta', '🗑️ Delete my account / data'),
              on: {
                click: () => {
                  this.confirmDelete = true;
                  this.render();
                },
              },
            })
      )
    );
  }

  private renderAccountTab(): void {
    const profile = this.state.profile;
    const inputStyle =
      'w-full px-3 py-2 rounded-lg bg-[#08121c] border border-slate-700 focus:border-[#c4a259] outline-none text-xs text-white';

    if (!this.state.supabaseConfigured) {
      if (!this.draftAvatarInitialized) {
        this.draftAvatarPreset = this.state.guestAvatarPreset;
        this.draftAvatarPhoto = this.state.guestAvatarPhoto;
        this.draftAvatarInitialized = true;
      }
      this.bodyEl.append(
        el(
          'div',
          {
            className:
              'rounded-xl bg-amber-950/40 border border-amber-500/45 p-4 space-y-2 text-xs text-amber-100',
          },
          el('div', {
            className: 'font-extrabold text-amber-200',
            text: tr('⚠️ Modo Convidado Local', '⚠️ Local Guest Mode'),
          }),
          el('p', {
            className: 'leading-relaxed text-amber-100/90',
            text: tr(
              'Seu avatar, foto, histórico e conquistas funcionam localmente neste navegador.',
              'Your avatar, photo, history, and achievements are stored locally in this browser.'
            ),
          })
        ),
        this.renderAvatarPicker(this.draftAvatarPreset, this.draftAvatarPhoto, (preset, photo) => {
          this.draftAvatarPreset = preset;
          this.draftAvatarPhoto = photo;
          this.account.updateGuestAvatar({ avatarPreset: preset, avatarPhoto: photo });
          this.callbacks.onToast(tr('Avatar salvo!', 'Avatar saved!'), 'success');
          this.render();
        }),
        this.renderLgpdPanel()
      );
      return;
    }

    if (profile) {
      if (!this.draftAvatarInitialized) {
        this.draftAvatarPreset = profile.avatarPreset;
        this.draftAvatarPhoto = profile.avatarPhoto;
        this.draftAvatarInitialized = true;
      }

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
        ...ARMY_COLORS.map((c) => {
          const entry = getLocalizedEmpire(c, ARMY_PALETTE[c]);
          return el('option', {
            value: c,
            text: `${entry.emperor} — ${entry.empire} (${entry.label})`,
          });
        })
      );

      this.bodyEl.append(
        el(
          'div',
          {
            className:
              'rounded-xl bg-[#08121c] border border-[#c4a259]/40 p-4 flex flex-wrap items-center justify-between gap-3',
          },
          el(
            'div',
            { className: 'flex items-center gap-3' },
            createAvatarElement(this.draftAvatarPreset, this.draftAvatarPhoto, 'w-12 h-12 text-xl'),
            el(
              'div',
              undefined,
              el('div', { className: 'text-lg font-extrabold text-white', text: profile.displayName }),
              el('div', {
                className: 'text-xs text-slate-400',
                text: `@${profile.username}${profile.email ? ` • ${profile.email}` : ''}`,
              })
            )
          ),
          el('button', {
            type: 'button',
            className:
              'px-3 py-1.5 rounded-lg bg-[#c4a259]/20 hover:bg-[#c4a259]/35 border border-[#c4a259]/50 text-[#edd26f] font-mono text-xs font-bold cursor-pointer',
            text: `${tr('Código', 'Code')}: ${profile.friendCode} (${tr('copiar', 'copy')})`,
            on: {
              click: () => {
                void copyToClipboard(profile.friendCode).then((ok) => {
                  this.callbacks.onToast(
                    ok ? tr(`Código ${profile.friendCode} copiado!`, `Code ${profile.friendCode} copied!`) : profile.friendCode,
                    'success'
                  );
                });
              },
            },
          })
        ),
        this.renderAvatarPicker(this.draftAvatarPreset, this.draftAvatarPhoto, (preset, photo) => {
          this.draftAvatarPreset = preset;
          this.draftAvatarPhoto = photo;
          this.render();
        }),
        el(
          'form',
          {
            className: 'space-y-3 rounded-xl bg-[#08121c] border border-slate-800 p-4',
            on: {
              submit: (e) => {
                e.preventDefault();
                if (isBlockedName(displayInput.value)) {
                  this.feedback = {
                    text: tr(
                      'Este nome não é permitido pelas regras de comunidade.',
                      'This display name violates community guidelines.'
                    ),
                    kind: 'error',
                  };
                  this.render();
                  return;
                }
                this.busy = true;
                this.feedback = null;
                void this.account
                  .updateProfile({
                    displayName: displayInput.value,
                    favoriteEmpire: empireSelect.value as ArmyColor,
                    avatarPreset: this.draftAvatarPreset,
                    avatarPhoto: this.draftAvatarPhoto,
                  })
                  .then((res) => {
                    this.busy = false;
                    this.feedback = res.ok
                      ? { text: tr('Perfil atualizado!', 'Profile updated!'), kind: 'success' }
                      : {
                          text: res.error ?? tr('Erro ao salvar perfil.', 'Failed to save profile.'),
                          kind: 'error',
                        };
                    this.render();
                  });
              },
            },
          },
          el(
            'label',
            { className: 'block space-y-1' },
            el('span', {
              className: 'text-[11px] font-semibold text-slate-300',
              text: tr('Nome de Comandante (máx. 16)', 'Commander Name (max 16)'),
            }),
            displayInput
          ),
          el(
            'label',
            { className: 'block space-y-1' },
            el('span', {
              className: 'text-[11px] font-semibold text-slate-300',
              text: tr('Império Favorito', 'Favorite Empire'),
            }),
            empireSelect
          ),
          el(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 pt-2' },
            el('button', {
              type: 'button',
              className:
                'px-4 py-2 rounded-lg bg-red-950/70 hover:bg-red-900/80 border border-red-500/40 text-red-200 text-xs font-bold cursor-pointer',
              text: tr('Sair da Conta', 'Sign Out'),
              on: {
                click: () => {
                  void this.account.signOut().then(() => {
                    this.callbacks.onToast(
                      tr('Você saiu da sua conta.', 'You signed out.'),
                      'info'
                    );
                    this.close();
                    this.callbacks.onSignedOut();
                  });
                },
              },
            }),
            el('button', {
              type: 'submit',
              disabled: this.busy,
              className:
                'px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer',
              text: this.busy ? tr('Salvando...', 'Saving...') : tr('Salvar Perfil', 'Save Profile'),
            })
          )
        ),
        this.renderChangePasswordPanel(),
        this.renderLgpdPanel()
      );
      return;
    }

    // Logged-out guest view (Supabase configured, user entered as guest)
    if (!this.draftAvatarInitialized) {
      this.draftAvatarPreset = this.state.guestAvatarPreset;
      this.draftAvatarPhoto = this.state.guestAvatarPhoto;
      this.draftAvatarInitialized = true;
    }

    const honeypot = createHoneypotField();
    const submitGuard = createSubmitGuard(500, 1200);

    const toggle = el(
      'div',
      { className: 'flex gap-2' },
      el('button', {
        type: 'button',
        className:
          this.authMode === 'login'
            ? 'flex-1 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold cursor-pointer'
            : 'flex-1 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer',
        text: tr('Entrar', 'Sign In'),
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
            ? 'flex-1 py-2 rounded-lg bg-[#c4a259] text-slate-950 text-xs font-extrabold cursor-pointer'
            : 'flex-1 py-2 rounded-lg bg-[#08121c] border border-slate-700 text-slate-300 text-xs font-bold cursor-pointer',
        text: tr('Criar Conta', 'Sign Up'),
        on: {
          click: () => {
            this.authMode = 'signup';
            this.feedback = null;
            this.render();
          },
        },
      })
    );

    const emailInput = el('input', {
      type: 'email',
      value: this.lastGuestEmail,
      attrs: { required: '', autocomplete: 'email' },
      placeholder: 'you@example.com',
      className: inputStyle,
      on: {
        input: () => {
          this.lastGuestEmail = emailInput.value;
        },
      },
    });
    const passInput = el('input', {
      type: 'password',
      attrs: {
        required: '',
        autocomplete: this.authMode === 'login' ? 'current-password' : 'new-password',
      },
      placeholder:
        this.authMode === 'login'
          ? tr('Sua senha', 'Your password')
          : tr('8+ chars, A-Z, a-z, 0-9 e símbolo', '8+ chars, A-Z, a-z, 0-9 & symbol'),
      className: inputStyle,
    });
    const userInput = el('input', { type: 'text', maxLength: 16, attrs: { required: '' }, placeholder: 'general_alex', className: inputStyle });
    const nameInput = el('input', { type: 'text', maxLength: MAX_PLAYER_NAME_LENGTH, attrs: { required: '' }, placeholder: 'General Alex', className: inputStyle });
    const passwordChecklist = createPasswordChecklist();
    const updateChecklist = () => {
      if (this.authMode !== 'signup') return;
      passwordChecklist.update(passInput.value);
    };
    passInput.addEventListener('input', updateChecklist);
    updateChecklist();

    if (this.authMode === 'forgot') {
      this.bodyEl.append(
        this.renderAvatarPicker(this.draftAvatarPreset, this.draftAvatarPhoto, (preset, photo) => {
          this.draftAvatarPreset = preset;
          this.draftAvatarPhoto = photo;
          this.account.updateGuestAvatar({ avatarPreset: preset, avatarPhoto: photo });
          this.callbacks.onToast(tr('Avatar salvo!', 'Avatar saved!'), 'success');
          this.render();
        }),
        el(
          'form',
          {
            className: 'space-y-3 rounded-xl bg-[#08121c] border border-slate-800 p-4',
            on: {
              submit: (e) => {
                e.preventDefault();
                if (honeypot.isTripped()) {
                  this.account.reportSecurityTrap('ui_honeypot');
                  return;
                }
                if (!submitGuard.canSubmit()) {
                  this.account.reportSecurityTrap('bot_submit_burst');
                  return;
                }
                submitGuard.markSubmitted();
                this.lastGuestEmail = emailInput.value;
                this.busy = true;
                this.feedback = null;
                void this.account.requestPasswordReset({ email: emailInput.value }).then((res) => {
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
                          tr('Não foi possível enviar o link agora.', 'Could not send link right now.'),
                        kind: 'error',
                      };
                  this.render();
                });
                this.render();
              },
            },
          },
          honeypot.element,
          el('div', {
            className: 'text-xs font-black uppercase tracking-wider text-[#edd26f]',
            text: tr('Recuperar Senha', 'Reset Password'),
          }),
          el('p', {
            className: 'text-[11px] text-slate-400',
            text: tr(
              'Informe seu e-mail. Se estiver cadastrado, enviaremos um link para redefinir sua senha.',
              'Enter your email. If registered, we will send a link to reset your password.'
            ),
          }),
          el(
            'label',
            { className: 'block space-y-1' },
            el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('E-mail', 'Email') }),
            emailInput
          ),
          el(
            'div',
            { className: 'flex flex-wrap items-center justify-between gap-2 pt-1' },
            el('button', {
              type: 'button',
              className:
                'px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer',
              text: tr('← Voltar ao login', '← Back to login'),
              on: {
                click: () => {
                  this.authMode = 'login';
                  this.feedback = null;
                  this.render();
                },
              },
            }),
            el('button', {
              type: 'submit',
              disabled: this.busy,
              className:
                'px-5 py-2 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer',
              text: this.busy
                ? tr('Enviando...', 'Sending...')
                : tr('Enviar Link', 'Send Link'),
            })
          )
        ),
        this.renderLgpdPanel()
      );
      return;
    }

    this.bodyEl.append(
      this.renderAvatarPicker(this.draftAvatarPreset, this.draftAvatarPhoto, (preset, photo) => {
        this.draftAvatarPreset = preset;
        this.draftAvatarPhoto = photo;
        this.account.updateGuestAvatar({ avatarPreset: preset, avatarPhoto: photo });
        this.callbacks.onToast(tr('Avatar salvo!', 'Avatar saved!'), 'success');
        this.render();
      }),
      toggle,
      el(
        'form',
        {
          className: 'space-y-3 rounded-xl bg-[#08121c] border border-slate-800 p-4',
          on: {
            submit: (e) => {
              e.preventDefault();
              if (honeypot.isTripped()) {
                this.account.reportSecurityTrap('ui_honeypot');
                return;
              }
              if (!submitGuard.canSubmit()) {
                this.account.reportSecurityTrap('bot_submit_burst');
                return;
              }
              if (this.authMode === 'signup') {
                if (isBlockedName(userInput.value) || isBlockedName(nameInput.value)) {
                  this.feedback = {
                    text: tr('Nome não permitido.', 'Name not allowed.'),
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
                this.draftAvatarInitialized = false;
                this.feedback = res.ok
                  ? {
                      text:
                        this.authMode === 'signup'
                          ? tr('Conta criada! Confira seu e-mail.', 'Account created! Check your email.')
                          : tr('Login realizado!', 'Signed in!'),
                      kind: 'success',
                    }
                  : { text: res.error ?? tr('Erro de autenticação.', 'Auth error.'), kind: 'error' };
                this.render();
              });
            },
          },
        },
        honeypot.element,
        this.authMode === 'signup'
          ? el(
              'div',
              { className: 'grid grid-cols-1 sm:grid-cols-2 gap-3' },
              el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Usuário único (@)', 'Username (@)') }), userInput),
              el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Nome de Comandante', 'Commander Name') }), nameInput)
            )
          : '',
        el('label', { className: 'block space-y-1' }, el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('E-mail', 'Email') }), emailInput),
        el(
          'label',
          { className: 'block space-y-1.5' },
          el(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            el('span', { className: 'text-[11px] font-semibold text-slate-300', text: tr('Senha', 'Password') }),
            this.authMode === 'login'
              ? el('button', {
                  type: 'button',
                  className:
                    'text-[11px] font-semibold text-[#edd26f] hover:text-[#f8e7a0] underline-offset-2 hover:underline cursor-pointer transition',
                  text: tr('Esqueci minha senha', 'Forgot password?'),
                  on: {
                    click: () => {
                      this.lastGuestEmail = emailInput.value;
                      this.authMode = 'forgot';
                      this.feedback = null;
                      this.render();
                    },
                  },
                })
              : ''
          ),
          passInput,
          this.authMode === 'signup' ? passwordChecklist.element : ''
        ),
        el(
          'div',
          { className: 'flex justify-end pt-1' },
          el('button', {
            type: 'submit',
            disabled: this.busy,
            className: 'px-6 py-2.5 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] disabled:opacity-50 text-slate-950 font-extrabold text-xs cursor-pointer',
            text: this.busy
              ? tr('Aguarde...', 'Wait...')
              : this.authMode === 'login'
                ? tr('Entrar', 'Sign In')
                : tr('Criar Conta Grátis', 'Create Account'),
          })
        )
      ),
      this.renderLgpdPanel()
    );
  }

  private renderHistoryTab(): void {
    const history = this.state.history;
    const stats = computePlayerCareerStats(history);
    const favPal = stats.favoriteEmpireColor ? ARMY_PALETTE[stats.favoriteEmpireColor] : null;
    const favEmp =
      stats.favoriteEmpireColor && favPal
        ? getLocalizedEmpire(stats.favoriteEmpireColor, favPal)
        : null;

    const statCard = (
      label: string,
      value: string,
      cardStyle: string,
      valueStyle: string,
      sublabel?: string
    ) =>
      el(
        'div',
        { className: `rounded-xl border p-3.5 text-center shadow-lg ${cardStyle}` },
        el('div', { className: `text-2xl font-black font-mono ${valueStyle}`, text: value }),
        el('div', {
          className: 'text-[10px] uppercase tracking-wider text-slate-300 font-bold mt-0.5',
          text: label,
        }),
        sublabel
          ? el('div', { className: 'text-[10px] text-slate-400 mt-0.5', text: sublabel })
          : null
      );

    const miniStat = (icon: string, label: string, value: string, valueStyle = 'text-white') =>
      el(
        'div',
        { className: 'rounded-lg bg-[#06101a]/90 border border-slate-700/75 px-3 py-2 text-center' },
        el('div', { className: `text-sm font-black font-mono ${valueStyle}`, text: `${icon} ${value}` }),
        el('div', {
          className: 'text-[9px] uppercase tracking-wider text-slate-400 font-bold truncate',
          text: label,
        })
      );

    this.bodyEl.append(
      el(
        'div',
        { className: 'grid grid-cols-2 sm:grid-cols-4 gap-3' },
        statCard(
          tr('Partidas', 'Matches'),
          String(stats.totalMatches),
          'bg-sky-950/45 border-sky-400/45',
          'text-sky-300'
        ),
        statCard(
          tr('Vitórias', 'Wins'),
          String(stats.wins),
          'bg-emerald-950/45 border-emerald-400/45',
          'text-emerald-300',
          `${stats.losses} ${tr('derrota(s)', 'loss(es)')}`
        ),
        statCard(
          tr('Taxa Vitória', 'Win Rate'),
          `${stats.winRate}%`,
          'bg-[#211a08]/70 border-[#edd26f]/50',
          'text-[#edd26f]'
        ),
        statCard(
          tr('Conquistas', 'Conquests'),
          String(stats.totalConquests),
          'bg-amber-950/45 border-amber-400/45',
          'text-amber-300'
        )
      ),
      el(
        'div',
        { className: 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2' },
        miniStat('⚔', tr('Batalhas', 'Battles'), String(stats.totalBattles), 'text-rose-200'),
        miniStat('💀', tr('Eliminações', 'Eliminations'), String(stats.totalEliminations), 'text-amber-200'),
        miniStat('🎯', tr('Tropas Elim.', 'Armies Def.'), String(stats.totalArmiesInflicted), 'text-emerald-200'),
        miniStat('🃏', tr('Cartas Troc.', 'Cards Traded'), String(stats.totalCardsTraded), 'text-sky-200'),
        miniStat('🕒', tr('Média Rod.', 'Avg Rounds'), String(stats.avgRounds), 'text-slate-100'),
        miniStat(
          '👑',
          tr('Império Fav.', 'Top Empire'),
          favEmp ? favEmp.empire : '—',
          'text-[#edd26f]'
        )
      ),
      el(
        'div',
        { className: 'flex items-center justify-between gap-2 pt-1' },
        el('h3', {
          className: 'text-[11px] font-black uppercase tracking-wider text-slate-300',
          text: tr('Histórico Recente', 'Recent Matches'),
        }),
        el('button', {
          type: 'button',
          className:
            'px-3 py-1 rounded-lg bg-[#091522]/90 hover:bg-[#12263b] border border-slate-600/70 hover:border-sky-400/70 text-[11px] font-bold text-slate-200 cursor-pointer transition',
          text: tr('↻ Atualizar', '↻ Refresh'),
          on: {
            click: () => {
              void this.account.refreshHistory();
            },
          },
        })
      )
    );

    if (history.length === 0) {
      this.bodyEl.append(
        el('div', {
          className: 'rounded-xl bg-[#06101a]/90 border border-slate-700/80 p-8 text-center text-xs text-slate-300',
          text: tr(
            'Nenhuma partida registrada ainda. Conclua uma batalha para preencher seu histórico!',
            'No matches recorded yet. Finish a battle to populate your history!'
          ),
        })
      );
      return;
    }

    const list = el('div', { className: 'space-y-2.5' });
    for (const item of history) {
      const pal = ARMY_PALETTE[item.selfEmpireColor];
      const emp = getLocalizedEmpire(item.selfEmpireColor, pal);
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
                text: item.selfWon ? tr('🏆 VITÓRIA', '🏆 VICTORY') : tr('⚔️ DERROTA', '⚔️ DEFEAT'),
              }),
              el('span', { style: { color: pal.emblem }, text: `• ${emp.empire}` }),
              el('span', {
                className: 'text-[10px] px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-slate-200 font-semibold uppercase',
                text: item.mode === 'online' ? 'Online' : 'Local',
              })
            ),
            el('div', {
              className: 'text-[11px] text-slate-300/85',
              text: `${tr('Vencedor', 'Winner')}: ${item.winnerName} • ${item.rounds} ${tr('rodadas', 'rounds')} • ${formatDuration(item.durationSec)} • ${formatDate(item.endedAt)}`,
            })
          ),
          el(
            'div',
            { className: 'flex items-center gap-2.5 text-[11px] font-mono text-slate-200 shrink-0' },
            el('span', { text: `⚔${item.battles}` }),
            el('span', { text: `🚩${item.conquests}` }),
            el('span', { text: `💀${item.eliminations}` }),
            el('span', { text: `🃏${item.cardsTraded}` })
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
          el('span', {
            className: 'text-[#edd26f]',
            text: `${unlockedMap.size} ${tr('de', 'of')} ${ACHIEVEMENT_CATALOG.length} ${tr('desbloqueadas', 'unlocked')}`,
          }),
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
      const text = getLocalizedAchievement(def.id, def.title, def.description);
      grid.append(
        el(
          'div',
          {
            className: `rounded-xl border p-3.5 flex items-start gap-3 transition ${
              unlockedAt ? rarity.cardClassName : 'bg-[#060f19]/80 border-slate-800/80 opacity-55'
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
              el('span', { className: 'text-xs font-extrabold text-white truncate', text: text.title }),
              el('span', {
                className: `text-[9px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${rarity.className}`,
                text: tr(rarity.labelPt, rarity.labelEn),
              })
            ),
            el('div', { className: 'text-[11px] text-slate-300 leading-snug', text: text.description }),
            unlockedAt
              ? el('div', {
                  className: 'text-[10px] text-emerald-300 font-semibold',
                  text: `${tr('Desbloqueada em', 'Unlocked on')} ${formatDate(unlockedAt)}`,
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
            ? tr(
                'Entre na sua conta para adicionar amigos e enviar convites de sala.',
                'Sign in to add friends and send room invites.'
              )
            : tr(
                'Configure o Supabase para ativar a lista de amigos e convites online.',
                'Configure Supabase to enable online friends and room invites.'
              ),
        })
      );
      return;
    }

    const activeRoom = this.callbacks.getActiveRoomCode();
    const addInput = el('input', {
      type: 'text',
      maxLength: 20,
      placeholder: tr('@usuario ou FRT-XXXX', '@username or FRT-XXXX'),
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
                  this.feedback = {
                    text: tr('Solicitação de amizade enviada!', 'Friend request sent!'),
                    kind: 'success',
                  };
                } else {
                  this.feedback = {
                    text: res.error ?? tr('Erro ao adicionar amigo.', 'Failed to add friend.'),
                    kind: 'error',
                  };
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
          text: tr('+ Adicionar', '+ Add'),
        })
      )
    );

    if (this.state.invites.length > 0) {
      const box = el('div', { className: 'space-y-2' });
      box.append(
        el('h3', {
          className: 'text-[11px] font-black uppercase tracking-wider text-sky-300',
          text: tr('Convites de Sala', 'Room Invites'),
        })
      );
      for (const inv of this.state.invites) {
        box.append(
          el(
            'div',
            { className: 'rounded-xl bg-sky-950/40 border border-sky-500/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2' },
            el('div', {
              className: 'text-xs text-sky-100',
              text: `${inv.fromDisplayName} ${tr('convidou você para a sala', 'invited you to room')} ${inv.roomCode}`,
            }),
            el(
              'div',
              { className: 'flex items-center gap-2' },
              el('button', {
                type: 'button',
                className: 'px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer',
                text: tr('Entrar', 'Join'),
                on: {
                  click: () => {
                    this.close();
                    this.callbacks.onJoinInvite(inv.roomCode, inv.id);
                  },
                },
              }),
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer',
                text: tr('Ignorar', 'Dismiss'),
                on: { click: () => void this.account.dismissRoomInvite(inv.id) },
              })
            )
          )
        );
      }
      this.bodyEl.append(box);
    }

    const incoming = this.state.friends.filter(
      (f) => f.status === 'pending' && f.direction === 'incoming'
    );
    if (incoming.length > 0) {
      const box = el('div', { className: 'space-y-2' });
      box.append(
        el('h3', {
          className: 'text-[11px] font-black uppercase tracking-wider text-amber-300',
          text: tr('Solicitações Recebidas', 'Incoming Requests'),
        })
      );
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
                className: 'px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer',
                text: tr('Aceitar', 'Accept'),
                on: { click: () => void this.account.respondFriendRequest(req.friendshipId, true) },
              }),
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer',
                text: tr('Recusar', 'Decline'),
                on: { click: () => void this.account.respondFriendRequest(req.friendshipId, false) },
              })
            )
          )
        );
      }
      this.bodyEl.append(box);
    }

    const accepted = this.state.friends.filter((f) => f.status === 'accepted');
    const friendsBox = el('div', { className: 'space-y-2' });
    friendsBox.append(
      el('h3', {
        className: 'text-[11px] font-black uppercase tracking-wider text-slate-400',
        text: `${tr('Seus Amigos', 'Your Friends')} (${accepted.length})`,
      })
    );
    if (accepted.length === 0) {
      friendsBox.append(
        el('div', {
          className: 'rounded-xl bg-[#08121c] border border-slate-800 p-4 text-center text-xs text-slate-400',
          text: tr(
            `Compartilhe seu código ${this.state.profile.friendCode} ou adicione amigos pelo @usuario.`,
            `Share your code ${this.state.profile.friendCode} or add friends by @username.`
          ),
        })
      );
    } else {
      for (const friend of accepted) {
        friendsBox.append(
          el(
            'div',
            { className: 'rounded-xl bg-[#08121c] border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2' },
            el(
              'div',
              { className: 'flex items-center gap-2.5 min-w-0' },
              createAvatarElement(friend.avatarPreset ?? 'marshal', null, 'w-8 h-8 text-sm'),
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
                    className: 'px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs cursor-pointer',
                    text: `${tr('Convidar', 'Invite')} (${activeRoom})`,
                    on: {
                      click: () => {
                        void this.account.sendRoomInvite(friend.profileId, activeRoom).then((res) => {
                          this.callbacks.onToast(
                            res.ok
                              ? tr(`Convite enviado para ${friend.displayName}!`, `Invite sent to ${friend.displayName}!`)
                              : res.error ?? tr('Erro ao convidar.', 'Invite failed.'),
                            res.ok ? 'success' : 'error'
                          );
                        });
                      },
                    },
                  })
                : null,
              el('button', {
                type: 'button',
                className: 'px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-red-950 text-slate-400 hover:text-red-300 text-xs cursor-pointer',
                text: tr('Remover', 'Remove'),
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
