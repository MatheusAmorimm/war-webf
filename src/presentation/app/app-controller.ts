import { ACHIEVEMENT_BY_ID } from '@/application/account/achievements';
import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { AccountPort, RoomInviteEntry } from '@/application/ports/account-port';
import type { AudioPort, SoundEffect } from '@/application/ports/audio-port';
import type { GraphicsQuality, MapRendererPort } from '@/application/ports/map-renderer-port';
import type { PwaPort } from '@/application/ports/pwa-port';
import type { StoragePort } from '@/application/ports/storage-port';
import type { TransportStatus } from '@/application/ports/transport-port';
import type { UpdateGuardPort } from '@/application/ports/update-guard-port';
import type { ClientCommandIntent, PlayerView, VisibleEvent } from '@/application/protocol/messages';
import { parseAuthCallbackFromUrl } from '@/application/security/auth-recovery';
import type { ClientSession, ClientSessionSnapshot } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { OperatorCommand } from '@/domain/commands/operator-actions';
import type { GamePhase } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { ArmyColor, GameRules } from '@/domain/model/rules';
import { MANDATORY_TRADE_HAND_SIZE } from '@/domain/rules/cards';
import { canFortifyRoute, getMovableArmies } from '@/domain/rules/fortify';
import {
  getAvailableForTerritory,
  getTotalContinentReinforcements,
  getTotalReinforcements,
} from '@/domain/rules/reinforcement';
import { isAttackBlockedByRound, isFortifyBlockedByRound } from '@/domain/rules/turn-flow';
import { AccountModal } from '@/presentation/components/account-modal';
import { ModalManager } from '@/presentation/components/modals';
import { OpsConsoleModal } from '@/presentation/components/ops-console-modal';
import { OpsDashboardModal } from '@/presentation/components/ops-dashboard-modal';
import { OrientationOverlay } from '@/presentation/components/orientation-overlay';
import { subscribeLocale } from '@/presentation/i18n/locale';
import { getBrandName, tr } from '@/presentation/i18n/translations';
import { VIOLATION_LABELS, formatEventLog, formatTransportError } from '@/presentation/i18n/pt-BR';
import { buildGameMapViewModel } from '@/presentation/store/map-view-builder';
import { accumulateMatchStats, createEmptyMatchStats } from '@/presentation/store/match-stats';
import { copyToClipboard, el, generateRoomCode } from '@/presentation/ui/dom';
import { AuthView } from './auth-view';
import { GameView } from './game-view';
import { HubView, type SavedGuestRoom } from './hub-view';
import { LobbyView, type LocalPlayerConfig } from './lobby-view';

export type MapMode = '3d' | '2d';
type AppScreen = 'auth' | 'hub' | 'lobby' | 'game';

export interface ActiveRoomHandle {
  readonly mode: 'online-host' | 'online-guest' | 'online-spectator' | 'local';
  readonly roomCode: string | null;
  readonly primarySession: ClientSession;
  readonly canExecuteOperatorCommand?: boolean;
  executeOperatorCommand?(
    command: OperatorCommand
  ): { readonly ok: boolean; readonly message?: string };
  /** In local hot-seat mode, resolves the ClientSession belonging to a specific human seat. */
  getSessionForSeat(seatId: PlayerId): ClientSession;
  dispose(): void;
}

export interface AppRuntimeDeps {
  readonly account: AccountPort;
  readonly audio: AudioPort;
  readonly storage: StoragePort;
  readonly sessionStorage?: StoragePort;
  readonly updateGuard?: UpdateGuardPort;
  readonly pwa?: PwaPort;
  readonly detectWebGL2: () => boolean;
  readonly findSavedRoomCode: () => string | null;
  readonly clearSavedRoomCode: (roomCode?: string) => void;
  readonly createMapRenderer: (mode: MapMode) => Promise<MapRendererPort>;
  readonly createOnlineHostRoom: (params: {
    roomCode: string;
    playerName: string;
    color: ArmyColor;
    rules: Partial<GameRules>;
  }) => Promise<ActiveRoomHandle>;
  readonly resumeOnlineHostRoom: (roomCode: string) => Promise<ActiveRoomHandle | null>;
  readonly joinOnlineRoom: (params: {
    roomCode: string;
    playerName: string;
    color: ArmyColor;
    spectate?: boolean;
  }) => Promise<ActiveRoomHandle>;
  readonly createLocalRoom: (params: {
    players: readonly LocalPlayerConfig[];
    rules: Partial<GameRules>;
  }) => ActiveRoomHandle;
}

const DEFAULT_TITLE = 'Fronteira Global — Estratégia Online 3D';
const COLORBLIND_PREF_KEY = 'war:pref:colorblind';
const GRAPHICS_QUALITY_PREF_KEY = 'war:pref:graphicsQuality';
const LEGACY_ECO_MODE_PREF_KEY = 'war:pref:ecoMode';
const MUSIC_VOL_PREF_KEY = 'war:pref:musicVol';
const SFX_VOL_PREF_KEY = 'war:pref:sfxVol';
const LAST_JOINED_ROOM_KEY = 'war:last-joined-room';
const SAVED_GUEST_ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const FATAL_JOIN_ERRORS = new Set([
  'GAME_ALREADY_STARTED',
  'ROOM_FULL',
  'WRONG_ROOM',
  'TRANSPORT_ERROR',
]);

interface StoredGuestRoom extends SavedGuestRoom {
  readonly savedAt: number;
}

function readStoredVolume(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, parsed));
}

export class AppController {
  private readonly root: HTMLElement;
  private readonly deps: AppRuntimeDeps;
  private readonly authView: AuthView;
  private readonly hubView: HubView;
  private readonly lobbyView: LobbyView;
  private readonly gameView: GameView;
  private readonly modals: ModalManager;
  private readonly accountModal: AccountModal;
  private readonly opsDashboardModal: OpsDashboardModal;
  private readonly opsConsoleModal: OpsConsoleModal;
  private readonly orientationOverlay: OrientationOverlay;

  private room: ActiveRoomHandle | null = null;
  private unsubSession: (() => void) | null = null;
  private mapRenderer: MapRendererPort | null = null;
  private mapMode: MapMode;
  private screen: AppScreen = 'auth';
  private pendingInviteRoomCode: string | null = null;
  private mapMounted = false;
  private mapMountToken = 0;
  private selectedTerritoryId: TerritoryId | null = null;
  private focusedContinentId: ContinentId | null = null;
  private stats = createEmptyMatchStats();
  private inGameScreen = false;
  private lastVersionSeen = -1;
  private lastActiveSeat: PlayerId | null = null;
  private lastPhaseSeen: GamePhase | null = null;
  private hasShownInitialObjective = false;
  private hasRecordedMatch = false;
  private matchStartedAt = 0;
  private lastErrorSeen: string | null = null;
  private titleAlertTimer: number | null = null;
  private turnTimerInterval: number | null = null;
  private lastTimerDeadlineAt: number | null = null;
  private lastTimerTotalSec: number | null = null;
  private readonly pendingAudioTimers = new Set<number>();
  private colorblindMode = false;
  private graphicsQuality: GraphicsQuality = 'quality';
  private updateBannerEl: HTMLElement | null = null;
  private reconnectBannerEl: HTMLElement | null = null;
  private reconnectBannerTextEl: HTMLElement | null = null;
  private reconnectBannerBtnEl: HTMLButtonElement | null = null;
  private invitePopupEl: HTMLElement | null = null;
  private activeInvitePopupId: string | null = null;
  private inviteIdsSeeded = false;
  private readonly knownInviteIds = new Set<string>();

  constructor(root: HTMLElement, deps: AppRuntimeDeps) {
    this.root = root;
    this.deps = deps;
    this.mapMode = deps.detectWebGL2() ? '3d' : '2d';
    this.colorblindMode = deps.storage.getItem(COLORBLIND_PREF_KEY) === '1';
    const storedQuality = deps.storage.getItem(GRAPHICS_QUALITY_PREF_KEY);
    if (storedQuality === 'performance' || storedQuality === 'quality') {
      this.graphicsQuality = storedQuality;
    } else if (deps.storage.getItem(LEGACY_ECO_MODE_PREF_KEY) === '1') {
      this.graphicsQuality = 'performance';
    }
    const initialMusicVol = readStoredVolume(deps.storage.getItem(MUSIC_VOL_PREF_KEY), 0.7);
    const initialSfxVol = readStoredVolume(deps.storage.getItem(SFX_VOL_PREF_KEY), 0.85);
    this.deps.audio.setMusicVolume(initialMusicVol);
    this.deps.audio.setSfxVolume(initialSfxVol);

    this.modals = new ModalManager(root, {
      sendCommand: (cmd) => this.sendActiveCommand(cmd),
      onCloseCombat: () => {
        this.selectedTerritoryId = null;
        this.refreshGameUI();
      },
      onFortifySubmitted: () => {
        this.selectedTerritoryId = null;
        this.refreshGameUI();
      },
      onExitToLobby: () => this.exitToLobby(),
      onOpenAllObjectives: () => this.gameView.openObjectivesTab(),
      onCloseInitialObjective: () => {
        const view = this.getCurrentView();
        const active = view?.players[view.currentPlayerIndex];
        if (
          this.inGameScreen &&
          view &&
          active &&
          view.phase !== 'gameOver' &&
          this.isMyTurn(view)
        ) {
          this.gameView.showPhaseOverlay(view.phase, active.name, active.color);
        }
      },
    });

    this.orientationOverlay = new OrientationOverlay(root, {
      onRequestInstall: () => void this.handleInstallPwa(),
    });

    this.authView = new AuthView(deps.account, {
      onAuthenticated: () => {
        this.setScreen('hub');
        this.consumePendingInvite();
      },
      onContinueAsGuest: () => {
        this.setScreen('hub');
        this.consumePendingInvite();
      },
      onInstallPwa: () => void this.handleInstallPwa(),
    });

    this.hubView = new HubView({
      onPlay: () => {
        this.syncSavedRoomBanners();
        this.lobbyView.showMenu();
        this.setScreen('lobby');
      },
      onOpenAccountTab: (tab) => this.accountModal.open(tab),
      onResumeSaved: (code) => {
        this.lobbyView.showMenu();
        this.setScreen('lobby');
        void this.handleResumeSaved(code);
      },
      onDismissSavedHost: () => {
        this.deps.clearSavedRoomCode();
        this.syncSavedRoomBanners();
        this.modals.showToast(tr('Partida salva descartada.', 'Saved match discarded.'), 'info');
      },
      onReconnectGuest: (room) => {
        this.lobbyView.showMenu();
        this.setScreen('lobby');
        void this.handleJoinOnline({
          roomCode: room.roomCode,
          name: room.playerName,
          color: room.color,
          spectate: false,
        });
      },
      onDismissGuestReconnect: () => {
        this.clearSavedGuestRoom();
        this.syncSavedRoomBanners();
      },
      onJoinInvite: (code, inviteId) => this.handleAcceptInvite(code, inviteId),
      onDismissInvite: (inviteId) => void this.deps.account.dismissRoomInvite(inviteId),
      onRespondFriendRequest: (friendshipId, accept) =>
        void this.handleRespondFriendRequest(friendshipId, accept),
      onToggleMute: () => this.toggleGlobalMute(),
      onSwitchAccount: () => this.accountModal.open('account'),
      onOpenOpsDashboard: () => this.opsDashboardModal.open(),
      onInstallPwa: () => void this.handleInstallPwa(),
      onToast: (msg, kind) => this.modals.showToast(msg, kind),
    });

    this.lobbyView = new LobbyView({
      onCreateOnline: (p) => void this.handleCreateOnline(p),
      onJoinOnline: (p) => void this.handleJoinOnline(p),
      onResumeSaved: (code) => void this.handleResumeSaved(code),
      onDismissSavedHost: () => {
        this.deps.clearSavedRoomCode();
        this.syncSavedRoomBanners();
        this.modals.showToast(tr('Partida salva descartada.', 'Saved match discarded.'), 'info');
      },
      onReconnectGuest: (room) =>
        void this.handleJoinOnline({
          roomCode: room.roomCode,
          name: room.playerName,
          color: room.color,
          spectate: false,
        }),
      onDismissGuestReconnect: () => {
        this.clearSavedGuestRoom();
        this.syncSavedRoomBanners();
      },
      onStartLocal: (p) => this.handleStartLocal(p),
      onCopyCode: (code) => void this.handleCopyCode(code),
      onCopyInviteLink: (code) => void this.handleCopyInviteLink(code),
      onUpdateName: (name) => this.room?.primarySession.updateName(name),
      onSetReady: (ready) => this.room?.primarySession.setReady(ready),
      onSelectColor: (color) => this.room?.primarySession.selectColor(color),
      onOpenEmpireSelect: () => this.room?.primarySession.openEmpireSelect(),
      onBackToGathering: () => this.room?.primarySession.backToGathering(),
      onUpdateRules: (rules) => this.room?.primarySession.updateRules(rules),
      onAddBot: (difficulty: BotDifficulty) => this.room?.primarySession.addBot(difficulty),
      onRemoveBot: (botId) => this.room?.primarySession.removeBot(botId),
      onStartOnline: () => this.room?.primarySession.startGame(),
      onLeaveOnline: () => this.exitToLobby(),
      onOpenAccount: (tab) => this.accountModal.open(tab),
      onRespondFriendRequest: (friendshipId, accept) =>
        void this.handleRespondFriendRequest(friendshipId, accept),
      onJoinInvite: (code, inviteId) => this.handleAcceptInvite(code, inviteId),
      onDismissInvite: (inviteId) => void this.deps.account.dismissRoomInvite(inviteId),
      onToggleMute: () => this.toggleGlobalMute(),
      onInstallPwa: () => void this.handleInstallPwa(),
      onBackToHub: () => {
        this.syncSavedRoomBanners();
        this.setScreen('hub');
      },
      onModerationWarn: (message) => this.modals.showToast(message, 'error'),
    });

    this.accountModal = new AccountModal(root, deps.account, {
      onToast: (msg, kind) => this.modals.showToast(msg, kind),
      onJoinInvite: (roomCode, inviteId) => this.handleAcceptInvite(roomCode, inviteId),
      onSignedOut: () => this.handleSignedOut(),
      getActiveRoomCode: () => this.room?.roomCode ?? null,
    });
    this.opsDashboardModal = new OpsDashboardModal(root, deps.account);
    this.opsConsoleModal = new OpsConsoleModal(root, deps.account, {
      executeCommand: (cmd) => {
        if (!this.room?.executeOperatorCommand) {
          return {
            ok: false,
            message: 'Apenas o anfitrião da sala (ou partida local) pode executar comandos ADM.',
          };
        }
        return this.room.executeOperatorCommand(cmd);
      },
      onToast: (msg, kind) => this.modals.showToast(msg, kind),
    });

    this.gameView = new GameView({
      onNextPhase: () => {
        const view = this.getCurrentView();
        if (view && (view.phase === 'gameOver' || view.winner !== null)) {
          this.modals.openVictory(view, this.stats);
          return;
        }
        this.selectedTerritoryId = null;
        this.deps.audio.play('click');
        this.sendActiveCommand({ type: 'EndPhase' });
      },
      onUndoReinforce: () => {
        this.deps.audio.play('click');
        this.sendActiveCommand({ type: 'UndoPlaceArmies' });
      },
      onOpenObjective: () => {
        const viewer = this.getViewerPlayer();
        if (viewer) this.modals.openObjective(viewer, { autoReveal: true });
      },
      onOpenOperatorConsole: () => this.openOperatorConsole(),
      onOpenCards: () => {
        const view = this.getCurrentView();
        const viewer = this.getViewerPlayer();
        if (view && viewer) this.modals.openCards(view, viewer, this.isMyTurn(view));
      },
      onOpenRules: () => {
        const view = this.getCurrentView();
        if (view) this.modals.openRules(view);
      },
      onToggleMapMode: () => void this.toggleMapMode(),
      onChangeGraphicsQuality: (quality) => {
        if (this.graphicsQuality === quality) return;
        this.graphicsQuality = quality;
        this.deps.storage.setItem(GRAPHICS_QUALITY_PREF_KEY, quality);
        this.gameView.setGraphicsQuality(quality);
        this.mapRenderer?.setGraphicsQuality?.(quality);
        this.modals.showToast(
          quality === 'performance'
            ? '⚡ Gráficos: Desempenho (mais leve e fluido).'
            : '✨ Gráficos: Qualidade (sombras, partículas e animações completas).',
          'info'
        );
      },
      onToggleColorblind: () => {
        this.colorblindMode = !this.colorblindMode;
        this.deps.storage.setItem(COLORBLIND_PREF_KEY, this.colorblindMode ? '1' : '0');
        this.gameView.setColorblindMode(this.colorblindMode);
        this.refreshGameUI();
      },
      onResetCamera: () => this.mapRenderer?.resetCamera(),
      onToggleMute: () => this.toggleGlobalMute(),
      onChangeMusicVolume: (volume) => {
        if (volume > 0 && this.deps.audio.isMuted()) {
          this.setGlobalMuted(false);
        }
        this.deps.audio.setMusicVolume(volume);
        this.deps.storage.setItem(MUSIC_VOL_PREF_KEY, String(volume));
      },
      onChangeSfxVolume: (volume) => {
        if (volume > 0 && this.deps.audio.isMuted()) {
          this.setGlobalMuted(false);
        }
        this.deps.audio.setSfxVolume(volume);
        this.deps.storage.setItem(SFX_VOL_PREF_KEY, String(volume));
      },
      onPreviewSfx: () => {
        this.deps.audio.play('click');
      },
      onToggleContinentFocus: (continentId) => {
        this.focusedContinentId = this.focusedContinentId === continentId ? null : continentId;
        this.deps.audio.play('click');
        this.refreshGameUI();
      },
      onSurrender: () => this.confirmSurrender(),
      onExitGame: () => this.confirmExit(),
      onCopyRoomCode: () => {
        if (this.room?.roomCode) void this.handleCopyCode(this.room.roomCode);
      },
      onSendChat: (text) => {
        const snap = this.room?.primarySession.getSnapshot();
        const active = snap?.view?.players[snap.view.currentPlayerIndex];
        const session =
          this.room?.mode === 'local' && active?.kind === 'human'
            ? this.room.getSessionForSeat(active.id)
            : this.room?.primarySession;
        session?.sendChat(text);
      },
    });

    this.gameView.setColorblindMode(this.colorblindMode);
    this.gameView.setGraphicsQuality(this.graphicsQuality);
    this.gameView.setAudioVolumes(initialMusicVol, initialSfxVol);
    if (deps.pwa) {
      let wasInstalled = deps.pwa.getState().installed;
      deps.pwa.subscribe((pwaState) => {
        this.authView.setPwaInstalled(pwaState.installed);
        this.hubView.setPwaInstalled(pwaState.installed);
        this.lobbyView.setPwaInstalled(pwaState.installed);
        this.orientationOverlay.setPwaInstalled(pwaState.installed);
        if (!wasInstalled && pwaState.installed) {
          this.modals.showToast(
            tr(
              `📲 ${getBrandName()} instalado com sucesso!`,
              `📲 ${getBrandName()} installed successfully!`
            ),
            'success'
          );
        }
        wasInstalled = pwaState.installed;
      });
    }
    this.root.append(
      this.authView.element,
      this.hubView.element,
      this.lobbyView.element,
      this.gameView.element
    );
    this.setScreen('auth');

    // Subscribe only after all views and modals (including gameView) are instantiated,
    // because AccountPort.subscribe invokes the listener synchronously.
    let wasSignedIn = Boolean(deps.account.getState().profile);
    deps.account.subscribe((acct) => {
      const pendingFriends = acct.friends.filter(
        (f) => f.status === 'pending' && f.direction === 'incoming'
      ).length;
      this.lobbyView.setAccountState(acct, pendingFriends + acct.invites.length);
      this.hubView.setAccountState(acct);
      this.gameView.setOperatorMode(acct.isOperator);
      if (!acct.isOperator) {
        this.opsConsoleModal.close();
      }

      // Ensure password recovery links always show the login/reset screen.
      if (acct.passwordRecoveryPending && this.screen !== 'auth') {
        this.setScreen('auth');
      }

      // Immediate redirect to Login if user signs out or session expires (no reload required).
      if (wasSignedIn && !acct.profile && acct.ready && this.screen !== 'auth') {
        wasSignedIn = false;
        this.handleSignedOut();
        return;
      }
      wasSignedIn = Boolean(acct.profile);

      if (
        this.activeInvitePopupId !== null &&
        !acct.invites.some((i) => i.id === this.activeInvitePopupId)
      ) {
        this.dismissInvitePopup();
      }

      // Show a dedicated notification popup whenever a new game invite arrives live.
      if (!acct.ready) return;
      if (!this.inviteIdsSeeded) {
        this.inviteIdsSeeded = true;
        for (const inv of acct.invites) this.knownInviteIds.add(inv.id);
        return;
      }
      for (const inv of acct.invites) {
        if (!this.knownInviteIds.has(inv.id)) {
          this.knownInviteIds.add(inv.id);
          this.showInviteNotification(inv);
          this.deps.audio.play('turn');
        }
      }
    });

    subscribeLocale(() => {
      this.authView.refreshLocale();
      this.hubView.refreshLocale();
      this.lobbyView.refreshLocale();
      this.accountModal.refreshLocale();
      this.opsDashboardModal.refreshLocale();
      this.orientationOverlay.refreshLocale();
      this.refreshGameUI();
    });

    window.addEventListener('focus', () => this.clearTitleAlert());
    window.addEventListener('keydown', (e) => this.handleKeydown(e));
  }

  private handleKeydown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const isTyping =
      target !== null &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (e.key === 'Escape') {
      if (isTyping) {
        target.blur();
        return;
      }
      if (this.opsConsoleModal.isOpen()) {
        this.opsConsoleModal.close();
        return;
      }
      if (this.accountModal.isOpen()) {
        this.accountModal.close();
        return;
      }
      if (this.modals.closeIfOpen()) {
        return;
      }
      if (this.focusedContinentId !== null) {
        this.focusedContinentId = null;
        this.refreshGameUI();
        return;
      }
      if (this.selectedTerritoryId !== null) {
        this.selectedTerritoryId = null;
        this.refreshGameUI();
      }
      return;
    }

    if (isTyping || !this.inGameScreen || e.altKey || e.metaKey) return;

    if (e.key === 'F9' && this.deps.account.getState().isOperator) {
      e.preventDefault();
      if (this.opsConsoleModal.isOpen()) {
        this.opsConsoleModal.close();
      } else {
        this.openOperatorConsole();
      }
      return;
    }

    if (this.opsConsoleModal.isOpen()) return;

    const modalKind = this.modals.getActiveModalKind();
    const key = e.key.toLowerCase();

    if (key === 'c' && !e.ctrlKey) {
      if (modalKind === 'cards') {
        this.modals.close();
        return;
      }
      if (modalKind !== 'none' || this.accountModal.isOpen()) return;
      const view = this.getCurrentView();
      const viewer = this.getViewerPlayer();
      if (view && viewer) this.modals.openCards(view, viewer, this.isMyTurn(view));
      return;
    }

    if (key === 'o' && !e.ctrlKey) {
      if (modalKind === 'objective') {
        this.modals.close();
        return;
      }
      if (modalKind !== 'none' || this.accountModal.isOpen()) return;
      const viewer = this.getViewerPlayer();
      if (viewer) this.modals.openObjective(viewer, { autoReveal: true });
      return;
    }

    if ((key === 'h' || e.key === '?') && !e.ctrlKey) {
      if (modalKind === 'rules') {
        this.modals.close();
        return;
      }
      if (modalKind !== 'none' || this.accountModal.isOpen()) return;
      const view = this.getCurrentView();
      if (view) this.modals.openRules(view);
      return;
    }

    if (modalKind !== 'none' || this.accountModal.isOpen()) return;

    if (key === 'z') {
      const view = this.getCurrentView();
      if (
        view &&
        this.isMyTurn(view) &&
        view.phase === 'reinforce' &&
        view.rules.allowReinforceUndo &&
        view.reinforceHistory.length > 0
      ) {
        e.preventDefault();
        this.deps.audio.play('click');
        this.sendActiveCommand({ type: 'UndoPlaceArmies' });
      }
      return;
    }

    if (e.ctrlKey) return;

    if (key === 'm') {
      this.toggleGlobalMute();
      return;
    }
    if (key === 'v') {
      void this.toggleMapMode();
      return;
    }
    if (key === 'r') {
      this.mapRenderer?.resetCamera();
      return;
    }
    if (key === 't') {
      e.preventDefault();
      this.gameView.focusChatInput();
      return;
    }

    const view = this.getCurrentView();
    if (!view || !this.isMyTurn(view)) return;

    if (view.phase === 'reinforce') {
      if (e.key === '1') {
        this.gameView.setDeployAmountShortcut(1);
        return;
      }
      if (e.key === '2') {
        this.gameView.setDeployAmountShortcut(5);
        return;
      }
      if (e.key === '3') {
        this.gameView.setDeployAmountShortcut(99);
        return;
      }
    }

    if (e.code === 'Space' || e.key === 'Enter') {
      const active = view.players[view.currentPlayerIndex];
      const mustTrade =
        view.phase === 'reinforce' &&
        (active?.hand?.length ?? active?.handCount ?? 0) >= MANDATORY_TRADE_HAND_SIZE;
      const totalReinf = getTotalReinforcements(view.reinforcements);
      const canAdvance =
        (view.phase === 'reinforce' && !mustTrade && totalReinf === 0) ||
        (view.phase === 'attack' && view.pendingOccupation === null) ||
        view.phase === 'fortify';
      if (canAdvance) {
        e.preventDefault();
        this.selectedTerritoryId = null;
        this.deps.audio.play('click');
        this.sendActiveCommand({ type: 'EndPhase' });
      }
    }
  }

  private setScreen(screen: AppScreen): void {
    this.screen = screen;
    this.authView.element.classList.toggle('hidden', screen !== 'auth');
    this.hubView.element.classList.toggle('hidden', screen !== 'hub');
    this.lobbyView.element.classList.toggle('hidden', screen !== 'lobby');
    this.gameView.element.classList.toggle('hidden', screen !== 'game');
    if (screen === 'hub' || screen === 'lobby') {
      this.deps.audio.setMusicTrack('ambient');
    } else if (screen === 'auth') {
      this.deps.audio.setMusicTrack('none');
    } else if (screen === 'game') {
      this.orientationOverlay.notifyEnteredGame();
      void this.deps.pwa?.requestLandscapeLock();
    }
    this.syncPresence();
  }

  private syncPresence(): void {
    const view = this.getCurrentView();
    if (this.inGameScreen && view && view.phase !== 'gameOver' && view.winner === null) {
      const mode = this.room?.mode === 'local' ? 'local' : 'online';
      const roomKey =
        mode === 'local'
          ? 'local'
          : this.room?.roomCode
            ? `online:${this.room.roomCode}`
            : null;
      this.deps.account.reportPresence({ status: 'playing', roomKey, matchMode: mode });
      return;
    }
    if (this.screen === 'lobby') {
      const roomKey =
        this.room && this.room.mode !== 'local' && this.room.roomCode
          ? `online:${this.room.roomCode}`
          : null;
      this.deps.account.reportPresence({
        status: 'lobby',
        roomKey,
        matchMode: roomKey ? 'online' : null,
      });
      return;
    }
    this.deps.account.reportPresence({
      status: this.screen === 'hub' ? 'hub' : 'auth',
      roomKey: null,
      matchMode: null,
    });
  }

  private async handleInstallPwa(): Promise<void> {
    if (!this.deps.pwa) {
      this.modals.openPwaGuide('manual-guide');
      return;
    }
    const outcome = await this.deps.pwa.promptInstall();
    if (outcome === 'accepted') {
      this.modals.showToast('📲 Instalação iniciada!', 'success');
    } else if (outcome === 'ios-guide' || outcome === 'manual-guide') {
      this.modals.openPwaGuide(outcome);
    }
  }

  private setGlobalMuted(muted: boolean): void {
    this.deps.audio.setMuted(muted);
    this.gameView.setMuted(muted);
    this.hubView.setMuted(muted);
    this.lobbyView.setMuted(muted);
  }

  private toggleGlobalMute(): void {
    this.setGlobalMuted(!this.deps.audio.isMuted());
  }

  private async handleRespondFriendRequest(friendshipId: string, accept: boolean): Promise<void> {
    const res = await this.deps.account.respondFriendRequest(friendshipId, accept);
    if (!res.ok) {
      this.modals.showToast(res.error ?? 'Erro ao responder solicitação.', 'error');
      return;
    }
    this.modals.showToast(accept ? 'Amizade aceita!' : 'Solicitação recusada.', 'success');
  }

  private showInviteNotification(invite: RoomInviteEntry): void {
    this.invitePopupEl?.remove();
    const popup = el(
      'div',
      {
        className:
          'war-invite-popup fixed top-5 right-5 z-[100] w-80 max-w-[calc(100vw-2rem)] rounded-2xl border-2 border-sky-400 bg-[#081626]/98 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.85)] backdrop-blur-md space-y-3 modal-motion-in',
      },
      el(
        'div',
        { className: 'flex items-start justify-between gap-2' },
        el(
          'div',
          { className: 'space-y-0.5 min-w-0' },
          el('div', {
            className: 'text-[10px] font-black uppercase tracking-[0.2em] text-sky-300',
            text: '🎮 Convite de Jogo',
          }),
          el('div', {
            className: 'text-sm font-extrabold text-white truncate',
            text: `${invite.fromDisplayName} chamou você!`,
          }),
          el('div', {
            className: 'text-xs font-mono text-amber-200',
            text: `Sala: ${invite.roomCode}`,
          })
        ),
        el('button', {
          type: 'button',
          className: 'text-slate-400 hover:text-white text-lg leading-none cursor-pointer',
          text: '×',
          on: { click: () => this.dismissInvitePopup() },
        })
      ),
      el(
        'div',
        { className: 'flex gap-2' },
        el('button', {
          type: 'button',
          className:
            'flex-1 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs cursor-pointer transition',
          text: 'Aceitar e Entrar',
          on: {
            click: () => this.handleAcceptInvite(invite.roomCode, invite.id),
          },
        }),
        el('button', {
          type: 'button',
          className:
            'px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer transition',
          text: 'Recusar',
          on: {
            click: () => {
              this.dismissInvitePopup();
              void this.deps.account.dismissRoomInvite(invite.id);
            },
          },
        })
      )
    );
    this.activeInvitePopupId = invite.id;
    this.invitePopupEl = popup;
    this.root.appendChild(popup);
  }

  private dismissInvitePopup(): void {
    this.invitePopupEl?.remove();
    this.invitePopupEl = null;
    this.activeInvitePopupId = null;
  }

  private dismissInvitesForRoom(roomCode: string, specificInviteId?: string): void {
    const normalized = roomCode.trim().toUpperCase();
    const idsToDismiss = new Set<string>();
    if (specificInviteId) idsToDismiss.add(specificInviteId);
    for (const inv of this.deps.account.getState().invites) {
      if (inv.roomCode.toUpperCase() === normalized || inv.id === specificInviteId) {
        idsToDismiss.add(inv.id);
      }
    }
    if (this.activeInvitePopupId && idsToDismiss.has(this.activeInvitePopupId)) {
      this.dismissInvitePopup();
    }
    for (const id of idsToDismiss) {
      void this.deps.account.dismissRoomInvite(id);
    }
  }

  private handleAcceptInvite(roomCode: string, inviteId?: string): void {
    this.dismissInvitesForRoom(roomCode, inviteId);
    this.accountModal.close();
    this.lobbyView.prefillJoinRoom(roomCode);
    this.setScreen('lobby');
  }

  private consumePendingInvite(): void {
    if (!this.pendingInviteRoomCode) return;
    const code = this.pendingInviteRoomCode;
    this.pendingInviteRoomCode = null;
    this.lobbyView.prefillJoinRoom(code);
    this.setScreen('lobby');
    this.modals.showToast(`Sala ${code} detectada pelo convite.`, 'info');
  }

  start(): void {
    this.syncSavedRoomBanners();
    this.syncPresence();
    window.addEventListener('pagehide', () => this.deps.account.clearPresence());

    // Security: capture ?room=XXXXXX / auth callbacks in memory and immediately strip URL query/hash.
    const callback = parseAuthCallbackFromUrl(window.location.search, window.location.hash);
    if (window.location.search || window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (callback.roomCode) {
      this.pendingInviteRoomCode = callback.roomCode;
    }
    if (callback.confirmedEmail) {
      this.modals.showToast(
        tr(
          '✅ E-mail confirmado! Faça login com sua senha para entrar.',
          '✅ Email confirmed! Sign in with your password to continue.'
        ),
        'success'
      );
    }

    // Security: always require explicit sign-in (or Guest click) on app boot; never auto-redirect to Hub.
    void this.deps.account.init().then(async () => {
      if (callback.recoveryToken) {
        const res = await this.deps.account.beginPasswordRecovery(callback.recoveryToken);
        if (!res.ok) {
          this.authView.showRecoveryError(
            res.error ??
              tr(
                'Link de recuperação inválido ou expirado. Solicite um novo e-mail.',
                'Invalid or expired recovery link. Request a new email.'
              )
          );
        }
      } else if (callback.recoveryErrorCode === 'expired_or_invalid') {
        this.authView.showRecoveryError(
          tr(
            'Link de recuperação inválido ou expirado. Solicite um novo e-mail.',
            'Invalid or expired recovery link. Request a new email.'
          )
        );
      }
    });

    this.deps.updateGuard?.start({
      isLocked: () => this.isUpdateLocked(),
      onUpdateDeferred: () => {
        this.modals.showToast(
          '🔒 Nova atualização detectada — travada até o fim da partida para não derrubar o jogo.',
          'info'
        );
      },
      onUpdateReady: () => this.showUpdateBanner(),
    });
  }

  private isUpdateLocked(): boolean {
    if (this.inGameScreen && this.getCurrentView()?.phase !== 'gameOver') {
      return true;
    }
    if (this.room !== null && this.room.mode !== 'local' && !this.inGameScreen) {
      return true;
    }
    return false;
  }

  private showUpdateBanner(): void {
    if (this.isUpdateLocked() || this.updateBannerEl) return;
    const banner = el(
      'div',
      {
        className:
          'fixed bottom-4 right-4 z-[90] max-w-sm rounded-xl border border-[#c4a259]/70 bg-[#0b1824]/95 px-4 py-3 shadow-2xl backdrop-blur-md flex items-center gap-3',
      },
      el(
        'div',
        { className: 'flex-1 min-w-0' },
        el('div', {
          className: 'text-xs font-extrabold text-[#edd26f]',
          text: tr(
            `🆕 Nova versão do ${getBrandName()} pronta`,
            `🆕 New version of ${getBrandName()} ready`
          ),
        }),
        el('div', {
          className: 'text-[11px] text-slate-300',
          text: 'Nenhuma partida em andamento — pode atualizar com segurança.',
        })
      ),
      el('button', {
        type: 'button',
        className:
          'px-3 py-1.5 rounded-lg bg-[#c4a259] hover:bg-[#d8b76e] text-slate-950 text-xs font-extrabold cursor-pointer shrink-0 transition',
        text: 'Atualizar agora',
        on: {
          click: () => {
            if (!this.deps.updateGuard?.applyUpdateNow()) {
              this.modals.showToast('Finalize ou saia da partida antes de atualizar.', 'warn');
            }
          },
        },
      }),
      el('button', {
        type: 'button',
        className:
          'px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer shrink-0 transition',
        text: 'Depois',
        on: { click: () => this.hideUpdateBanner() },
      })
    );
    this.updateBannerEl = banner;
    this.root.appendChild(banner);
  }

  private hideUpdateBanner(): void {
    this.updateBannerEl?.remove();
    this.updateBannerEl = null;
  }

  private showReconnectBanner(status: TransportStatus = 'connecting'): void {
    const isLost = status === 'error' || status === 'closed';
    const message = isLost
      ? '⚠️ Conexão perdida com o anfitrião.'
      : '📡 Reconectando à sala…';
    const buttonLabel = isLost ? 'Reconectar agora' : 'Forçar reconexão';

    if (this.reconnectBannerEl && this.reconnectBannerTextEl && this.reconnectBannerBtnEl) {
      this.reconnectBannerTextEl.textContent = message;
      this.reconnectBannerBtnEl.textContent = buttonLabel;
      return;
    }

    const textEl = el('div', {
      className: 'text-xs font-extrabold text-amber-200',
      text: message,
    });
    const btnEl = el('button', {
      type: 'button',
      className:
        'px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer shrink-0 transition',
      text: buttonLabel,
      on: {
        click: () => {
          this.room?.primarySession.requestReconnect();
          this.modals.showToast('🔄 Tentando reconectar à sala…', 'info');
        },
      },
    });
    const banner = el(
      'div',
      {
        className:
          'fixed top-16 left-1/2 -translate-x-1/2 z-[95] rounded-xl border border-amber-400/75 bg-[#0b1824]/95 px-4 py-2.5 shadow-2xl backdrop-blur-md flex items-center gap-3',
      },
      textEl,
      btnEl
    );
    this.reconnectBannerTextEl = textEl;
    this.reconnectBannerBtnEl = btnEl;
    this.reconnectBannerEl = banner;
    this.root.appendChild(banner);
  }

  private hideReconnectBanner(): boolean {
    if (!this.reconnectBannerEl) return false;
    this.reconnectBannerEl.remove();
    this.reconnectBannerEl = null;
    this.reconnectBannerTextEl = null;
    this.reconnectBannerBtnEl = null;
    return true;
  }

  private readSavedGuestRoom(): SavedGuestRoom | null {
    const store = this.deps.sessionStorage ?? this.deps.storage;
    const raw = store.getItem(LAST_JOINED_ROOM_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredGuestRoom>;
      if (
        typeof parsed.roomCode !== 'string' ||
        parsed.roomCode.length !== 6 ||
        typeof parsed.playerName !== 'string' ||
        !parsed.playerName.trim() ||
        typeof parsed.color !== 'string' ||
        typeof parsed.savedAt !== 'number' ||
        Date.now() - parsed.savedAt > SAVED_GUEST_ROOM_TTL_MS
      ) {
        this.clearSavedGuestRoom();
        return null;
      }
      return {
        roomCode: parsed.roomCode.toUpperCase(),
        playerName: parsed.playerName,
        color: parsed.color as ArmyColor,
      };
    } catch {
      this.clearSavedGuestRoom();
      return null;
    }
  }

  private persistSavedGuestRoom(room: SavedGuestRoom): void {
    const store = this.deps.sessionStorage ?? this.deps.storage;
    const payload: StoredGuestRoom = { ...room, savedAt: Date.now() };
    store.setItem(LAST_JOINED_ROOM_KEY, JSON.stringify(payload));
  }

  private clearSavedGuestRoom(): void {
    const store = this.deps.sessionStorage ?? this.deps.storage;
    store.removeItem(LAST_JOINED_ROOM_KEY);
  }

  private syncSavedRoomBanners(): void {
    const savedHost = this.deps.findSavedRoomCode();
    const savedGuest = this.readSavedGuestRoom();
    this.lobbyView.setSavedRoomCode(savedHost);
    this.hubView.setSavedRoomCode(savedHost);
    this.lobbyView.setSavedGuestRoom(savedGuest);
    this.hubView.setSavedGuestRoom(savedGuest);
  }

  private async handleCreateOnline(params: {
    name: string;
    color: ArmyColor;
    rules: Partial<GameRules>;
  }): Promise<void> {
    this.lobbyView.setBusy(true);
    try {
      const roomCode = generateRoomCode(6);
      const handle = await this.deps.createOnlineHostRoom({
        roomCode,
        playerName: params.name,
        color: params.color,
        rules: params.rules,
      });
      this.attachRoom(handle);
      this.modals.showToast(`Sala ${roomCode} criada! Compartilhe o link.`, 'success');
    } catch (error) {
      this.lobbyView.setBusy(false);
      this.modals.showToast(`Erro ao criar sala online: ${String(error)}`, 'error');
    }
  }

  private async handleJoinOnline(params: {
    roomCode: string;
    name: string;
    color: ArmyColor;
    spectate: boolean;
  }): Promise<void> {
    if (params.roomCode.length !== 6) {
      this.modals.showToast('Digite um código de 6 caracteres.', 'warn');
      return;
    }
    this.dismissInvitesForRoom(params.roomCode);
    this.lobbyView.setBusy(true);
    this.modals.showToast(`Conectando à sala ${params.roomCode}…`, 'info');
    try {
      const handle = await this.deps.joinOnlineRoom({
        roomCode: params.roomCode,
        playerName: params.name,
        color: params.color,
        spectate: params.spectate,
      });
      this.attachRoom(handle);
    } catch (error) {
      this.lobbyView.setBusy(false);
      this.modals.showToast(`Não foi possível entrar na sala: ${String(error)}`, 'error');
    }
  }

  private async handleResumeSaved(roomCode: string): Promise<void> {
    this.lobbyView.setBusy(true);
    try {
      const handle = await this.deps.resumeOnlineHostRoom(roomCode);
      if (!handle) {
        this.lobbyView.setBusy(false);
        this.syncSavedRoomBanners();
        this.modals.showToast('Nenhuma partida salva válida encontrada.', 'warn');
        return;
      }
      this.attachRoom(handle);
      this.modals.showToast(`Sala ${roomCode} retomada! Aguardando reconexão dos jogadores.`, 'success');
    } catch (error) {
      this.lobbyView.setBusy(false);
      this.modals.showToast(`Erro ao retomar sala: ${String(error)}`, 'error');
    }
  }

  private handleStartLocal(params: {
    players: readonly LocalPlayerConfig[];
    rules: Partial<GameRules>;
  }): void {
    const colors = params.players.map((p) => p.color);
    if (new Set(colors).size !== colors.length) {
      this.modals.showToast('Cada jogador deve escolher uma cor diferente.', 'warn');
      return;
    }
    const handle = this.deps.createLocalRoom(params);
    this.attachRoom(handle);
  }

  private attachRoom(handle: ActiveRoomHandle): void {
    this.detachRoom();
    this.room = handle;
    this.stats = createEmptyMatchStats();
    this.lastVersionSeen = -1;
    this.lastActiveSeat = null;
    this.lastPhaseSeen = null;
    this.hasShownInitialObjective = false;
    this.hasRecordedMatch = false;
    this.matchStartedAt = Date.now();
    this.lastErrorSeen = null;
    this.selectedTerritoryId = null;
    this.focusedContinentId = null;
    this.gameView.resetLogsAndChat();
    this.gameView.setRoomCode(handle.roomCode);
    this.gameView.setSpectatorMode(handle.mode === 'online-spectator');

    this.unsubSession = handle.primarySession.subscribe((snap) => this.handleSessionUpdate(snap));
    this.hideUpdateBanner();
    this.syncPresence();
    this.deps.updateGuard?.notifyLockStateChanged();
  }

  private scheduleAudio(effect: SoundEffect, delayMs: number): void {
    const id = window.setTimeout(() => {
      this.pendingAudioTimers.delete(id);
      this.deps.audio.play(effect);
    }, delayMs);
    this.pendingAudioTimers.add(id);
  }

  private clearPendingAudioTimers(): void {
    for (const id of this.pendingAudioTimers) {
      window.clearTimeout(id);
    }
    this.pendingAudioTimers.clear();
  }

  private detachRoom(): void {
    this.clearPendingAudioTimers();
    this.unsubSession?.();
    this.unsubSession = null;
    this.room?.dispose();
    this.room = null;
    this.syncPresence();
    this.deps.updateGuard?.notifyLockStateChanged();
  }

  private handleSessionUpdate(snap: ClientSessionSnapshot): void {
    if (this.inGameScreen && this.room && this.room.mode !== 'local') {
      if (snap.status !== 'open') {
        this.showReconnectBanner(snap.status);
      } else if (this.hideReconnectBanner()) {
        this.modals.showToast('✅ Reconectado à partida!', 'success');
      }
    }

    if (this.room?.mode === 'online-guest' && this.room.roomCode && snap.seatId) {
      const myPlayer = snap.view?.players.find((p) => p.id === snap.seatId);
      const isMatchEnded = snap.view?.phase === 'gameOver' || snap.view?.winner !== null && snap.view?.winner !== undefined;
      const isStillActive = !isMatchEnded && (!myPlayer || (myPlayer.alive && !myPlayer.surrendered));
      if (!isStillActive) {
        this.clearSavedGuestRoom();
      } else {
        const mySeat =
          snap.lobby?.seats.find((s) => s.id === snap.seatId) ??
          myPlayer;
        if (mySeat) {
          this.persistSavedGuestRoom({
            roomCode: this.room.roomCode,
            playerName: mySeat.name,
            color: mySeat.color,
          });
        }
      }
    }

    if (snap.lastError) {
      const errKey = `${snap.lastError.code}:${snap.lastError.message}`;
      if (errKey !== this.lastErrorSeen) {
        this.lastErrorSeen = errKey;
        this.modals.notifyCommandRejected();
        const friendly =
          snap.lastError.code === 'TRANSPORT_ERROR'
            ? formatTransportError(snap.lastError.message)
            : (VIOLATION_LABELS[snap.lastError.code as keyof typeof VIOLATION_LABELS] ??
              snap.lastError.message);
        this.modals.showToast(friendly, 'warn');
        this.deps.audio.play('error');
      }
    }

    const fatalJoinErr =
      snap.lastError !== null && FATAL_JOIN_ERRORS.has(snap.lastError.code);
    if (!this.inGameScreen && !snap.lobby && (snap.status === 'error' || fatalJoinErr)) {
      this.lobbyView.setBusy(false);
      this.detachRoom();
      return;
    }

    if (snap.view) {
      if (!this.inGameScreen) {
        void this.enterGameScreen();
      }
      this.processGameSnapshot(snap);
      return;
    }

    if (snap.lobby && !this.inGameScreen) {
      this.lobbyView.updateWaitingLobby(snap.lobby, snap.seatId);
    }
  }

  private async enterGameScreen(): Promise<void> {
    this.inGameScreen = true;
    this.lobbyView.setBusy(false);
    this.setScreen('game');
    this.hideUpdateBanner();
    this.deps.updateGuard?.notifyLockStateChanged();
    // Preload endgame wallpapers so Victory / Defeat renders instantly with zero network delay.
    if (typeof Image !== 'undefined') {
      new Image().src = '/images/victory-bg.jpg';
      new Image().src = '/images/defeat-bg.jpg';
    }
    await this.mountMap(this.mapMode);
    this.refreshGameUI();
  }

  private async mountMap(mode: MapMode): Promise<void> {
    const token = ++this.mapMountToken;
    this.mapRenderer?.dispose();
    this.mapRenderer = null;
    this.mapMounted = false;
    this.mapMode = mode;
    this.gameView.setMapModeLabel(mode);

    const slot = document.createElement('div');
    slot.className = 'h-full w-full relative';

    try {
      const renderer = await this.deps.createMapRenderer(mode);
      if (token !== this.mapMountToken || !this.inGameScreen) {
        renderer.dispose();
        return;
      }

      // Mount into an isolated slot so a canceled/slow mount can never overwrite a newer map.
      this.gameView.mapContainer.replaceChildren(slot);
      await renderer.mount(slot);
      if (token !== this.mapMountToken || !this.inGameScreen) {
        renderer.dispose();
        slot.remove();
        return;
      }

      renderer.onTerritoryPointer((event) => {
        if (event.kind === 'hover') {
          this.gameView.updateHoverTerritory(event.id);
        } else if (event.kind === 'leave') {
          this.gameView.updateHoverTerritory(this.selectedTerritoryId);
        } else if (event.kind === 'click') {
          this.handleTerritoryClick(event.id, event.shiftKey ?? false);
        }
      });
      this.mapRenderer = renderer;
      renderer.setGraphicsQuality?.(this.graphicsQuality);
      this.mapMounted = true;
      this.refreshGameUI();
    } catch (error) {
      if (token !== this.mapMountToken || !this.inGameScreen) return;
      const errText = String(error);
      const isStaleChunk =
        /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(
          errText
        );
      if (mode === '3d') {
        console.warn('Falha ao iniciar mapa 3D, usando fallback 2D SVG:', error);
        if (isStaleChunk) {
          this.modals.showToast(
            '⚠️ Nova versão publicada no servidor — usando mapa 2D para manter sua partida ativa.',
            'info'
          );
        }
        await this.mountMap('2d');
      } else {
        this.modals.showToast(
          isStaleChunk
            ? 'Nova versão publicada no servidor. Recarregue a página (Ctrl+F5) para carregar o mapa atualizado.'
            : `Erro ao carregar mapa: ${errText}`,
          'error'
        );
      }
    }
  }

  private async toggleMapMode(): Promise<void> {
    await this.mountMap(this.mapMode === '3d' ? '2d' : '3d');
  }

  private processGameSnapshot(snap: ClientSessionSnapshot): void {
    const view = snap.view;
    if (!view) return;

    if (view.version < this.lastVersionSeen) {
      this.lastVersionSeen = -1;
    }
    const isNewVersion = view.version !== this.lastVersionSeen;
    if (isNewVersion) {
      this.lastVersionSeen = view.version;
      if (snap.lastEvents.length > 0) {
        this.handleIncomingEvents(snap.lastEvents, view);
      }
    }

    // Safety net: ensure matches concluding via game.snapshot (resync/reconnect) are also recorded.
    if (view.winner && !this.hasRecordedMatch) {
      this.recordCompletedMatch(view);
    }

    this.gameView.syncChat(snap.chat);

    const active = view.players[view.currentPlayerIndex];
    const turnChanged = Boolean(active && active.id !== this.lastActiveSeat);
    const phaseChanged = view.phase !== this.lastPhaseSeen;

    if (turnChanged && active) {
      this.lastActiveSeat = active.id;
      this.selectedTerritoryId = null;
      if (this.isMyTurn(view)) {
        this.deps.audio.play('turn');
        this.triggerTitleAlert();
      }
    }

    // Sync soundtrack globally for everyone in the match (active player, guests, spectators, bots).
    this.deps.audio.setMusicTrack(
      view.winner === null && view.phase !== 'gameOver'
        ? view.phase === 'attack'
          ? 'attack'
          : 'ambient'
        : 'none'
    );

    if (phaseChanged || turnChanged) {
      this.lastPhaseSeen = view.phase;
      if (view.phase === 'gameOver' || view.winner !== null) {
        this.clearSavedGuestRoom();
        if (this.room?.mode === 'online-host') {
          this.deps.clearSavedRoomCode(this.room.roomCode ?? undefined);
        }
        this.syncSavedRoomBanners();
        this.syncPresence();
        this.deps.updateGuard?.notifyLockStateChanged();
      }

      if (phaseChanged) {
        if (view.phase === 'attack') {
          this.deps.audio.play('warDrums');
        } else if (view.phase === 'fortify') {
          this.deps.audio.play('phaseFortify');
        } else if (view.phase === 'reinforce' && this.isMyTurn(view) && !turnChanged) {
          this.deps.audio.play('phaseReinforce');
        }
      }

      // Only show the full-screen blurred phase overlay to the player whose turn is active.
      if (
        active &&
        view.phase !== 'gameOver' &&
        this.isMyTurn(view) &&
        this.inGameScreen &&
        this.hasShownInitialObjective &&
        !this.modals.isBlockingModalOpen()
      ) {
        this.gameView.showPhaseOverlay(view.phase, active.name, active.color);
      }
    }

    // Show secret objective immediately when a match starts (auto-reveal when solo/online).
    if (!this.hasShownInitialObjective && this.room && this.room.mode !== 'online-spectator') {
      const viewer = this.getViewerPlayer();
      if (viewer && view.winner === null) {
        this.hasShownInitialObjective = true;
        const humanCount = view.players.filter((p) => p.kind === 'human').length;
        const autoReveal = this.room.mode !== 'local' || humanCount <= 1;
        this.modals.openObjective(viewer, { autoReveal, isGameStart: true });
      }
    }

    this.refreshGameUI();
  }

  private recordCompletedMatch(view: PlayerView): void {
    if (this.hasRecordedMatch || !this.room || !view.winner || this.room.mode === 'online-spectator') {
      return;
    }
    this.hasRecordedMatch = true;
    const viewer = this.getViewerPlayer();
    const durationSec = Math.max(
      0,
      Math.round((Date.now() - (this.matchStartedAt || Date.now())) / 1000)
    );
    const winnerId = view.winner.playerId;

    void this.deps.account
      .recordMatch({
        roomCode: this.room.roomCode,
        mode: this.room.mode === 'local' ? 'local' : 'online',
        victoryMode: view.rules.victoryMode,
        winnerName: view.players.find((p) => p.id === winnerId)?.name ?? 'Vencedor',
        winnerColor: view.players.find((p) => p.id === winnerId)?.color ?? 'blue',
        rounds: view.round,
        durationSec,
        participants: view.players.map((p) => {
          const st = this.stats.get(p.id);
          return {
            seatName: p.name,
            empireColor: p.color,
            isBot: p.kind === 'bot',
            isWinner: p.id === winnerId,
            isSelf: p.id === viewer?.id,
            battles: st?.battles ?? 0,
            conquests: st?.conquests ?? 0,
            eliminations: st?.eliminations ?? 0,
            cardsTraded: st?.cardsTraded ?? 0,
            armiesLostAttacking: st?.armiesLostAttacking ?? 0,
            armiesInflicted: st?.armiesInflicted ?? 0,
          };
        }),
      })
      .then((res) => {
        if (!res.ok) {
          console.warn('Falha ao salvar histórico da partida:', res.error);
          this.modals.showToast(
            `⚠️ Não foi possível salvar o histórico na nuvem: ${res.error ?? 'erro desconhecido'}`,
            'warn'
          );
          return;
        }
        if (!res.data?.length) return;
        for (const achId of res.data) {
          const def = ACHIEVEMENT_BY_ID[achId];
          this.modals.showToast(`🏆 Conquista desbloqueada: ${def.icon} ${def.title}!`, 'success');
        }
      });
  }

  private handleIncomingEvents(events: readonly VisibleEvent[], view: PlayerView): void {
    accumulateMatchStats(this.stats, events);
    this.modals.appendCombatEvents(events);

    const hasConquest = events.some((e) => e.type === 'TerritoryConquered');
    const hasGameWon = events.some((e) => e.type === 'GameWon');
    const hasAttackResolved = events.some((e) => e.type === 'AttackResolved');
    const combatOpen = this.modals.isCombatOpen();
    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    for (const event of events) {
      const line = formatEventLog(event, view);
      if (line) this.gameView.appendLogLine(line);

      if (event.type === 'AttackResolved') {
        const attackWon = hasConquest || event.defenderLosses > event.attackerLosses;
        if (combatOpen) {
          this.deps.audio.play('dice');
          if (!hasGameWon) {
            this.scheduleAudio(attackWon ? 'attackWin' : 'attackLose', reducedMotion ? 100 : 940);
          }
        } else if (!hasGameWon) {
          this.scheduleAudio(attackWon ? 'attackWin' : 'attackLose', reducedMotion ? 80 : 520);
        }
        this.mapRenderer?.playEffect({ type: 'attack', from: event.from, to: event.to });
        this.gameView.showLiveCombatBanner(event, view);
      } else if (event.type === 'TerritoryConquered') {
        const owner = view.players.find((p) => p.id === event.playerId);
        if (!hasGameWon) {
          this.scheduleAudio('conquest', combatOpen ? (reducedMotion ? 260 : 1380) : reducedMotion ? 220 : 980);
        }
        this.mapRenderer?.playEffect({
          type: 'conquest',
          territoryId: event.to,
          color: owner?.color ?? 'blue',
        });
      } else if (event.type === 'ArmiesPlaced') {
        const owner = view.players.find((p) => p.id === event.playerId);
        this.mapRenderer?.playEffect({
          type: 'reinforce',
          territoryId: event.territoryId,
          color: owner?.color ?? 'blue',
        });
      } else if (event.type === 'PlayerSurrendered') {
        const name = view.players.find((p) => p.id === event.playerId)?.name ?? 'Jogador';
        this.modals.showToast(
          `🏳️ ${name} se rendeu! Seus territórios agora defendem como guarnição passiva.`,
          'warn'
        );
        this.deps.audio.play('phaseFortify');
        const viewer = this.getViewerPlayer();
        if (event.playerId === viewer?.id) {
          if (this.room?.mode === 'online-host') {
            this.deps.clearSavedRoomCode(this.room.roomCode ?? undefined);
          } else if (this.room?.mode === 'online-guest') {
            this.clearSavedGuestRoom();
          }
          this.syncSavedRoomBanners();
        }
        const modalKind = this.modals.getActiveModalKind();
        if (
          event.playerId === viewer?.id &&
          !events.some((e) => e.type === 'GameWon') &&
          (modalKind === 'combat' || modalKind === 'fortify' || modalKind === 'cards')
        ) {
          this.modals.syncState(view, viewer, false, this.stats);
          this.modals.close();
        }
      } else if (event.type === 'ObjectiveConverted') {
        const viewer = this.getViewerPlayer();
        if (event.playerId === viewer?.id) {
          this.modals.showToast(
            '🎯 Seu alvo saiu da disputa! Você recebeu um novo objetivo secreto exclusivo (pressione O).',
            'info'
          );
          this.deps.audio.play('turn');
        }
      } else if (event.type === 'OperatorArmiesAdded') {
        const owner = view.players.find((p) => p.id === event.targetPlayerId);
        this.mapRenderer?.playEffect({
          type: 'reinforce',
          territoryId: event.territoryId,
          color: owner?.color ?? 'blue',
        });
      } else if (event.type === 'OperatorTurnSkipped') {
        this.modals.showToast('🛡️ Moderação pulou a vez atual.', 'info');
      } else if (event.type === 'GameWon') {
        this.deps.audio.setMusicTrack('none');
        this.gameView.showPhaseOverlay('gameOver', '', 'blue');
        const viewer = this.getViewerPlayer();
        const viewerLost =
          viewer !== null && view.winner !== null && viewer.id !== view.winner.playerId;
        const endEffect = viewerLost ? 'defeat' : 'victory';
        if (combatOpen && hasAttackResolved) {
          this.scheduleAudio(endEffect, reducedMotion ? 80 : 650);
        } else {
          this.deps.audio.play(endEffect);
        }
        this.recordCompletedMatch(view);
      }
    }
  }

  private getCurrentView(): PlayerView | null {
    const snap = this.room?.primarySession.getSnapshot();
    if (!snap?.view) return null;
    if (this.room?.mode === 'local') {
      const active = snap.view.players[snap.view.currentPlayerIndex];
      if (active?.kind === 'human') {
        return this.room.getSessionForSeat(active.id).getSnapshot().view ?? snap.view;
      }
    }
    return snap.view;
  }

  private getViewerPlayer() {
    const view = this.getCurrentView();
    const room = this.room;
    if (!view || !room || room.mode === 'online-spectator') return null;
    if (room.mode === 'local') {
      const active = view.players[view.currentPlayerIndex];
      if (active?.kind === 'human') return active;
      return (
        view.players.find((p) => p.kind === 'human' && p.alive) ??
        view.players.find((p) => p.kind === 'human') ??
        view.players[0] ??
        null
      );
    }
    const mySeat = room.primarySession.getSnapshot().seatId;
    return view.players.find((p) => p.id === mySeat) ?? null;
  }

  private isMyTurn(view: PlayerView): boolean {
    if (view.phase === 'gameOver' || !this.room || this.room.mode === 'online-spectator') {
      return false;
    }
    const active = view.players[view.currentPlayerIndex];
    if (!active || active.kind === 'bot') return false;
    if (this.room.mode === 'local') return true;
    return active.id === this.room.primarySession.getSnapshot().seatId;
  }

  private sendActiveCommand(command: ClientCommandIntent): boolean {
    const room = this.room;
    const view = this.getCurrentView();
    if (!room || !view) return false;
    const active = view.players[view.currentPlayerIndex];
    const session =
      room.mode === 'local' && active?.kind === 'human'
        ? room.getSessionForSeat(active.id)
        : room.primarySession;
    if (room.mode !== 'local') {
      const status = session.getSnapshot().status;
      if (status !== 'open') {
        this.modals.showToast('Conexão perdida com o anfitrião — tentando reconectar…', 'warn');
        this.showReconnectBanner(status);
        return false;
      }
    }
    session.sendCommand(command);
    return true;
  }

  private handleTerritoryClick(territoryId: TerritoryId, shiftKey: boolean): void {
    if (this.focusedContinentId !== null) {
      this.focusedContinentId = null;
      this.refreshGameUI();
    }
    const view = this.getCurrentView();
    if (!view || !this.isMyTurn(view)) return;
    const active = view.players[view.currentPlayerIndex];
    if (!active) return;

    const tState = view.territories[territoryId];

    if (view.phase === 'reinforce') {
      const handCount = active.hand?.length ?? active.handCount;
      if (handCount >= MANDATORY_TRADE_HAND_SIZE) {
        this.modals.showToast('Você tem 5+ cartas! Troque 3 cartas primeiro.', 'warn');
        this.modals.openCards(view, active, true);
        return;
      }
      if (tState.ownerId !== active.id) {
        this.modals.showToast('Clique em um território seu para reforçar.', 'warn');
        return;
      }
      const total = getTotalReinforcements(view.reinforcements);
      if (total <= 0) {
        this.modals.showToast('Sem reforços restantes. Avance de fase!', 'info');
        return;
      }
      const contId = CLASSIC_BOARD_INDEX.territoriesById[territoryId].continent;
      const available = getAvailableForTerritory(view.reinforcements, contId);
      if (available <= 0) {
        this.modals.showToast(
          getTotalContinentReinforcements(view.reinforcements) > 0
            ? 'Posicione primeiro os bônus de continente antes das tropas livres (RN-14).'
            : 'Bônus restante pertence a outro continente (RN-14).',
          'warn'
        );
        return;
      }
      const desired = shiftKey ? 5 : this.gameView.getDeployAmount();
      const amount = Math.min(desired, available);
      this.deps.audio.play('click');
      this.sendActiveCommand({ type: 'PlaceArmies', territoryId, amount });
      return;
    }

    if (view.phase === 'attack') {
      if (isAttackBlockedByRound(view.round, view.rules)) {
        this.modals.showToast('Não é permitido atacar na 1ª rodada (RN-11).', 'warn');
        return;
      }
      if (tState.ownerId === active.id) {
        if (tState.armies < 2) {
          this.modals.showToast('São necessárias pelo menos 2 tropas para atacar.', 'warn');
          return;
        }
        this.selectedTerritoryId = this.selectedTerritoryId === territoryId ? null : territoryId;
        this.deps.audio.play('click');
        this.refreshGameUI();
        return;
      }
      if (
        this.selectedTerritoryId &&
        CLASSIC_BOARD_INDEX.isAdjacent(this.selectedTerritoryId, territoryId)
      ) {
        this.modals.openCombat(this.selectedTerritoryId, territoryId, view, true);
      } else {
        this.modals.showToast('Selecione primeiro um território seu adjacente (2+ tropas).', 'warn');
      }
      return;
    }

    if (view.phase === 'fortify') {
      if (isFortifyBlockedByRound(view.round, view.rules)) {
        this.modals.showToast('Não é permitido remanejar na 1ª rodada (RN-11).', 'warn');
        return;
      }
      if (tState.ownerId !== active.id) {
        this.modals.showToast('Só é possível remanejar entre seus territórios.', 'warn');
        return;
      }
      if (!this.selectedTerritoryId) {
        if (getMovableArmies(tState) < 1) {
          this.modals.showToast('Sem tropas disponíveis para mover deste território.', 'warn');
          return;
        }
        this.selectedTerritoryId = territoryId;
        this.deps.audio.play('click');
        this.refreshGameUI();
      } else if (this.selectedTerritoryId === territoryId) {
        this.selectedTerritoryId = null;
        this.refreshGameUI();
      } else if (
        getMovableArmies(view.territories[this.selectedTerritoryId]) >= 1 &&
        canFortifyRoute(
          this.selectedTerritoryId,
          territoryId,
          active.id,
          view.territories,
          view.rules,
          CLASSIC_BOARD_INDEX
        )
      ) {
        this.modals.openFortify(this.selectedTerritoryId, territoryId, view);
      } else if (getMovableArmies(tState) >= 1) {
        this.selectedTerritoryId = territoryId;
        this.refreshGameUI();
      } else if (tState.fortifiedIn > 0) {
        this.modals.showToast(
          `Essas ${tState.fortifiedIn} tropa(s) já foram remanejadas neste turno (RN-41).`,
          'warn'
        );
      } else {
        this.modals.showToast('Só é possível remanejar para territórios adjacentes.', 'warn');
      }
    }
  }

  private refreshGameUI(): void {
    const view = this.getCurrentView();
    const snap = this.room?.primarySession.getSnapshot();
    if (!view || !snap) return;

    const viewer = this.getViewerPlayer();
    const isMine = this.isMyTurn(view);
    const isConnected = this.room?.mode === 'local' || snap.status === 'open';

    this.gameView.renderState(
      view,
      viewer,
      snap.presence,
      isMine,
      this.selectedTerritoryId,
      this.focusedContinentId
    );
    this.syncTurnTimerDisplay(view.turnDeadlineAt, view.rules.turnTimeLimitSec);
    this.modals.syncState(view, viewer, isMine, this.stats, isConnected);
    if (this.opsConsoleModal.isOpen()) {
      this.opsConsoleModal.syncView(
        view,
        this.selectedTerritoryId,
        Boolean(this.room?.canExecuteOperatorCommand)
      );
    }

    if (this.mapMounted && this.mapRenderer) {
      this.mapRenderer.update(
        buildGameMapViewModel(
          view,
          this.selectedTerritoryId,
          viewer?.id ?? null,
          isMine,
          this.colorblindMode,
          this.focusedContinentId
        )
      );
    }
  }

  private syncTurnTimerDisplay(deadlineAt: number | null, totalSec: number | null): void {
    if (
      deadlineAt === this.lastTimerDeadlineAt &&
      totalSec === this.lastTimerTotalSec &&
      (deadlineAt === null || this.turnTimerInterval !== null)
    ) {
      return;
    }
    this.lastTimerDeadlineAt = deadlineAt;
    this.lastTimerTotalSec = totalSec;

    if (this.turnTimerInterval !== null) {
      window.clearInterval(this.turnTimerInterval);
      this.turnTimerInterval = null;
    }
    if (deadlineAt === null) {
      this.gameView.updateTurnTimer(null, null);
      return;
    }
    const tick = () => {
      const remaining = (deadlineAt - Date.now()) / 1000;
      this.gameView.updateTurnTimer(remaining, totalSec);
      if (remaining <= 0 && this.turnTimerInterval !== null) {
        window.clearInterval(this.turnTimerInterval);
        this.turnTimerInterval = null;
      }
    };
    tick();
    this.turnTimerInterval = window.setInterval(tick, 100);
  }

  private async handleCopyCode(code: string): Promise<void> {
    const ok = await copyToClipboard(code);
    this.modals.showToast(
      ok ? `Código ${code} copiado!` : `Código da sala: ${code}`,
      ok ? 'success' : 'info'
    );
  }

  private async handleCopyInviteLink(code: string): Promise<void> {
    const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
    const ok = await copyToClipboard(url);
    this.modals.showToast(
      ok ? 'Link de convite copiado!' : `Compartilhe o link: ${url}`,
      ok ? 'success' : 'info'
    );
  }

  private confirmSurrender(): void {
    const view = this.getCurrentView();
    const viewer = this.getViewerPlayer();
    const room = this.room;
    if (
      !view ||
      !viewer ||
      !viewer.alive ||
      !room ||
      room.mode === 'online-spectator' ||
      view.phase === 'gameOver'
    ) {
      return;
    }
    const msg =
      `Tem certeza que deseja se render (${viewer.name})? ` +
      'Você será eliminado imediatamente, suas cartas serão descartadas e seus territórios ficarão no mapa como guarnição passiva (apenas defendem).';
    this.modals.openConfirm(msg, '🏳️ Confirmar Rendição', () => {
      this.selectedTerritoryId = null;
      const session =
        room.mode === 'local' ? room.getSessionForSeat(viewer.id) : room.primarySession;
      session.sendCommand({ type: 'Surrender' });
    });
  }

  private confirmExit(): void {
    const view = this.getCurrentView();
    const viewer = this.getViewerPlayer();
    if (view?.phase === 'gameOver' || (view !== null && view.winner !== null)) {
      this.exitToLobby();
      return;
    }
    const hostInactive = Boolean(viewer && (!viewer.alive || viewer.surrendered));
    const msg =
      this.room?.mode === 'online-host'
        ? hostInactive
          ? 'Você já saiu da disputa. Deseja encerrar a sala e voltar ao menu?'
          : 'Você é o anfitrião. Sair encerrará a conexão para os outros jogadores (mas a partida ficará salva para retomar). Deseja sair?'
        : 'Deseja sair da partida atual e voltar ao lobby?';
    this.modals.openConfirm(msg, 'Sair', () => this.exitToLobby());
  }

  private exitToLobby(): void {
    const view = this.getCurrentView();
    const viewer = this.getViewerPlayer();
    if (this.room?.mode === 'online-host') {
      const shouldClearHostSave =
        !view ||
        view.phase === 'gameOver' ||
        view.winner !== null ||
        Boolean(viewer && (!viewer.alive || viewer.surrendered));
      if (shouldClearHostSave) {
        this.deps.clearSavedRoomCode(this.room.roomCode ?? undefined);
      }
    }
    this.mapMountToken++;
    this.clearTitleAlert();
    this.syncTurnTimerDisplay(null, null);
    this.deps.audio.setMusicTrack('none');
    this.gameView.closePopovers();
    this.opsConsoleModal.close();
    this.hasShownInitialObjective = false;
    this.lastPhaseSeen = null;
    this.detachRoom();
    this.hideReconnectBanner();
    this.clearSavedGuestRoom();
    this.mapRenderer?.dispose();
    this.mapRenderer = null;
    this.mapMounted = false;
    this.gameView.mapContainer.replaceChildren();
    this.inGameScreen = false;
    this.selectedTerritoryId = null;
    this.focusedContinentId = null;
    this.syncSavedRoomBanners();
    this.lobbyView.showMenu();
    this.setScreen('hub');
    this.deps.updateGuard?.notifyLockStateChanged();
  }

  private handleSignedOut(): void {
    this.accountModal.close();
    this.opsDashboardModal.close();
    this.opsConsoleModal.close();
    this.modals.closeIfOpen(true);
    this.dismissInvitePopup();
    this.gameView.closePopovers();
    this.detachRoom();
    this.hideReconnectBanner();
    this.mapRenderer?.dispose();
    this.mapRenderer = null;
    this.mapMounted = false;
    this.gameView.mapContainer.replaceChildren();
    this.inGameScreen = false;
    this.hasShownInitialObjective = false;
    this.lastPhaseSeen = null;
    this.selectedTerritoryId = null;
    this.focusedContinentId = null;
    this.setScreen('auth');
    this.deps.updateGuard?.notifyLockStateChanged();
  }

  private openOperatorConsole(): void {
    if (!this.inGameScreen || !this.deps.account.getState().isOperator) return;
    const view = this.getCurrentView();
    if (!view) return;
    this.opsConsoleModal.open(
      view,
      this.selectedTerritoryId,
      Boolean(this.room?.canExecuteOperatorCommand)
    );
  }

  private triggerTitleAlert(): void {
    if (!document.hidden || this.titleAlertTimer !== null) return;
    let flag = false;
    this.titleAlertTimer = window.setInterval(() => {
      flag = !flag;
      document.title = flag
        ? tr('⚔️ Sua vez! — Fronteira Global', '⚔️ Your turn! — Global Frontier')
        : DEFAULT_TITLE;
    }, 1100);
  }

  private clearTitleAlert(): void {
    if (this.titleAlertTimer !== null) {
      window.clearInterval(this.titleAlertTimer);
      this.titleAlertTimer = null;
    }
    document.title = DEFAULT_TITLE;
  }
}

