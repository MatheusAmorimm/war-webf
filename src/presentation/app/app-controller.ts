import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { AudioPort, SoundEffect } from '@/application/ports/audio-port';
import type { MapRendererPort } from '@/application/ports/map-renderer-port';
import type { StoragePort } from '@/application/ports/storage-port';
import type { ClientCommandIntent, PlayerView, VisibleEvent } from '@/application/protocol/messages';
import type { ClientSession, ClientSessionSnapshot } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { GamePhase } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { ArmyColor, GameRules } from '@/domain/model/rules';
import { MANDATORY_TRADE_HAND_SIZE } from '@/domain/rules/cards';
import { canFortifyRoute, getMovableArmies } from '@/domain/rules/fortify';
import { getTotalReinforcements } from '@/domain/rules/reinforcement';
import { isAttackBlockedByRound, isFortifyBlockedByRound } from '@/domain/rules/turn-flow';
import { ModalManager } from '@/presentation/components/modals';
import { VIOLATION_LABELS, formatEventLog } from '@/presentation/i18n/pt-BR';
import { buildGameMapViewModel } from '@/presentation/store/map-view-builder';
import { accumulateMatchStats, createEmptyMatchStats } from '@/presentation/store/match-stats';
import { copyToClipboard, generateRoomCode } from '@/presentation/ui/dom';
import { GameView } from './game-view';
import { LobbyView, type LocalPlayerConfig } from './lobby-view';

export type MapMode = '3d' | '2d';

export interface ActiveRoomHandle {
  readonly mode: 'online-host' | 'online-guest' | 'online-spectator' | 'local';
  readonly roomCode: string | null;
  readonly primarySession: ClientSession;
  /** In local hot-seat mode, resolves the ClientSession belonging to a specific human seat. */
  getSessionForSeat(seatId: PlayerId): ClientSession;
  dispose(): void;
}

export interface AppRuntimeDeps {
  readonly audio: AudioPort;
  readonly storage: StoragePort;
  readonly detectWebGL2: () => boolean;
  readonly findSavedRoomCode: () => string | null;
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

const DEFAULT_TITLE = 'WAR Tático — Multiplayer Online';
const COLORBLIND_PREF_KEY = 'war:pref:colorblind';
const MUSIC_VOL_PREF_KEY = 'war:pref:musicVol';
const SFX_VOL_PREF_KEY = 'war:pref:sfxVol';

function readStoredVolume(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, parsed));
}

export class AppController {
  private readonly root: HTMLElement;
  private readonly deps: AppRuntimeDeps;
  private readonly lobbyView: LobbyView;
  private readonly gameView: GameView;
  private readonly modals: ModalManager;

  private room: ActiveRoomHandle | null = null;
  private unsubSession: (() => void) | null = null;
  private mapRenderer: MapRendererPort | null = null;
  private mapMode: MapMode;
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
  private lastErrorSeen: string | null = null;
  private titleAlertTimer: number | null = null;
  private turnTimerInterval: number | null = null;
  private readonly pendingAudioTimers = new Set<number>();
  private colorblindMode = false;

  constructor(root: HTMLElement, deps: AppRuntimeDeps) {
    this.root = root;
    this.deps = deps;
    this.mapMode = deps.detectWebGL2() ? '3d' : '2d';
    this.colorblindMode = deps.storage.getItem(COLORBLIND_PREF_KEY) === '1';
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
      onExitToLobby: () => this.exitToLobby(),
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

    this.lobbyView = new LobbyView({
      onCreateOnline: (p) => void this.handleCreateOnline(p),
      onJoinOnline: (p) => void this.handleJoinOnline(p),
      onResumeSaved: (code) => void this.handleResumeSaved(code),
      onStartLocal: (p) => this.handleStartLocal(p),
      onCopyCode: (code) => void this.handleCopyCode(code),
      onCopyInviteLink: (code) => void this.handleCopyInviteLink(code),
      onUpdateRules: (rules) => this.room?.primarySession.updateRules(rules),
      onAddBot: (difficulty: BotDifficulty) => this.room?.primarySession.addBot(difficulty),
      onRemoveBot: (botId) => this.room?.primarySession.removeBot(botId),
      onStartOnline: () => this.room?.primarySession.startGame(),
      onLeaveOnline: () => this.exitToLobby(),
    });

    this.gameView = new GameView({
      onNextPhase: () => {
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
        if (viewer) this.modals.openObjective(viewer);
      },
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
      onToggleColorblind: () => {
        this.colorblindMode = !this.colorblindMode;
        this.deps.storage.setItem(COLORBLIND_PREF_KEY, this.colorblindMode ? '1' : '0');
        this.gameView.setColorblindMode(this.colorblindMode);
        this.refreshGameUI();
      },
      onResetCamera: () => this.mapRenderer?.resetCamera(),
      onToggleMute: () => {
        const next = !this.deps.audio.isMuted();
        this.deps.audio.setMuted(next);
        this.gameView.setMuted(next);
      },
      onChangeMusicVolume: (volume) => {
        this.deps.audio.setMusicVolume(volume);
        this.deps.storage.setItem(MUSIC_VOL_PREF_KEY, String(volume));
      },
      onChangeSfxVolume: (volume) => {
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
    this.gameView.setAudioVolumes(initialMusicVol, initialSfxVol);
    this.gameView.element.classList.add('hidden');
    this.root.append(this.lobbyView.element, this.gameView.element);

    window.addEventListener('focus', () => this.clearTitleAlert());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.focusedContinentId !== null) {
        this.focusedContinentId = null;
        this.refreshGameUI();
      }
    });
  }

  start(): void {
    const saved = this.deps.findSavedRoomCode();
    this.lobbyView.setSavedRoomCode(saved);

    // BUG-11: Detect invite link (?room=XXXXXX).
    const roomParam = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase();
    if (roomParam && roomParam.length === 6) {
      this.lobbyView.prefillJoinRoom(roomParam);
      this.modals.showToast(`Sala ${roomParam} detectada pelo link de convite.`, 'info');
    }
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
    this.lobbyView.setBusy(true);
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
    this.lastErrorSeen = null;
    this.selectedTerritoryId = null;
    this.focusedContinentId = null;
    this.gameView.resetLogsAndChat();
    this.gameView.setRoomCode(handle.roomCode);
    this.gameView.setSpectatorMode(handle.mode === 'online-spectator');

    this.unsubSession = handle.primarySession.subscribe((snap) => this.handleSessionUpdate(snap));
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
  }

  private handleSessionUpdate(snap: ClientSessionSnapshot): void {
    if (snap.lastError) {
      const errKey = `${snap.lastError.code}:${snap.lastError.message}`;
      if (errKey !== this.lastErrorSeen) {
        this.lastErrorSeen = errKey;
        const friendly =
          VIOLATION_LABELS[snap.lastError.code as keyof typeof VIOLATION_LABELS] ??
          snap.lastError.message;
        this.modals.showToast(friendly, 'warn');
        this.deps.audio.play('error');
      }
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
    this.lobbyView.element.classList.add('hidden');
    this.gameView.element.classList.remove('hidden');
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
      this.mapMounted = true;
      this.refreshGameUI();
    } catch (error) {
      if (token !== this.mapMountToken || !this.inGameScreen) return;
      if (mode === '3d') {
        console.warn('Falha ao iniciar mapa 3D, usando fallback 2D SVG:', error);
        await this.mountMap('2d');
      } else {
        this.modals.showToast(`Erro ao carregar mapa: ${String(error)}`, 'error');
      }
    }
  }

  private async toggleMapMode(): Promise<void> {
    await this.mountMap(this.mapMode === '3d' ? '2d' : '3d');
  }

  private processGameSnapshot(snap: ClientSessionSnapshot): void {
    const view = snap.view;
    if (!view) return;

    const isNewVersion = view.version !== this.lastVersionSeen;
    if (isNewVersion) {
      this.lastVersionSeen = view.version;
      if (snap.lastEvents.length > 0) {
        this.handleIncomingEvents(snap.lastEvents, view);
      }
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

      if (phaseChanged) {
        if (view.phase === 'attack') {
          this.deps.audio.play('warDrums');
        } else if (view.phase === 'fortify') {
          this.deps.audio.play('phaseFortify');
        } else if (view.phase === 'reinforce' && this.isMyTurn(view)) {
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

  private handleIncomingEvents(events: readonly VisibleEvent[], view: PlayerView): void {
    accumulateMatchStats(this.stats, events);
    this.modals.appendCombatEvents(events);

    const hasConquest = events.some((e) => e.type === 'TerritoryConquered');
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
          this.scheduleAudio(attackWon ? 'attackWin' : 'attackLose', reducedMotion ? 100 : 940);
        } else {
          this.scheduleAudio(attackWon ? 'attackWin' : 'attackLose', reducedMotion ? 80 : 520);
        }
        this.mapRenderer?.playEffect({ type: 'attack', from: event.from, to: event.to });
        this.gameView.showLiveCombatBanner(event, view);
      } else if (event.type === 'TerritoryConquered') {
        const owner = view.players.find((p) => p.id === event.playerId);
        this.scheduleAudio('conquest', combatOpen ? (reducedMotion ? 260 : 1380) : reducedMotion ? 220 : 980);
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
      } else if (event.type === 'GameWon') {
        this.deps.audio.setMusicTrack('none');
        this.deps.audio.play('victory');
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
      return view.players.find((p) => p.kind === 'human') ?? view.players[0] ?? null;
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

  private sendActiveCommand(command: ClientCommandIntent): void {
    const room = this.room;
    const view = this.getCurrentView();
    if (!room || !view) return;
    const active = view.players[view.currentPlayerIndex];
    const session =
      room.mode === 'local' && active?.kind === 'human'
        ? room.getSessionForSeat(active.id)
        : room.primarySession;
    session.sendCommand(command);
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
      const available = view.reinforcements.free + (view.reinforcements.byContinent[contId] ?? 0);
      if (available <= 0) {
        this.modals.showToast('Bônus restante pertence a outro continente (RN-14).', 'warn');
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
      } else {
        this.modals.showToast('Sem caminho conectado até esse território.', 'warn');
      }
    }
  }

  private refreshGameUI(): void {
    const view = this.getCurrentView();
    const snap = this.room?.primarySession.getSnapshot();
    if (!view || !snap) return;

    const viewer = this.getViewerPlayer();
    const isMine = this.isMyTurn(view);

    this.gameView.renderState(
      view,
      viewer,
      snap.presence,
      isMine,
      this.selectedTerritoryId,
      this.focusedContinentId
    );
    this.syncTurnTimerDisplay(view.turnDeadlineAt);
    this.modals.syncState(view, viewer, isMine, this.stats);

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

  private syncTurnTimerDisplay(deadlineAt: number | null): void {
    if (this.turnTimerInterval !== null) {
      window.clearInterval(this.turnTimerInterval);
      this.turnTimerInterval = null;
    }
    if (deadlineAt === null) {
      this.gameView.updateTurnTimer(null);
      return;
    }
    const tick = () => {
      const remaining = (deadlineAt - Date.now()) / 1000;
      this.gameView.updateTurnTimer(remaining);
      if (remaining <= 0 && this.turnTimerInterval !== null) {
        window.clearInterval(this.turnTimerInterval);
        this.turnTimerInterval = null;
      }
    };
    tick();
    this.turnTimerInterval = window.setInterval(tick, 500);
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

  private confirmExit(): void {
    const msg =
      this.room?.mode === 'online-host'
        ? 'Você é o anfitrião. Sair encerrará a conexão para os outros jogadores (mas a partida ficará salva para retomar). Deseja sair?'
        : 'Deseja sair da partida atual e voltar ao lobby?';
    this.modals.openConfirm(msg, 'Sair', () => this.exitToLobby());
  }

  private exitToLobby(): void {
    this.mapMountToken++;
    this.clearTitleAlert();
    this.syncTurnTimerDisplay(null);
    this.deps.audio.setMusicTrack('none');
    this.gameView.closePopovers();
    this.hasShownInitialObjective = false;
    this.lastPhaseSeen = null;
    this.detachRoom();
    this.mapRenderer?.dispose();
    this.mapRenderer = null;
    this.mapMounted = false;
    this.gameView.mapContainer.replaceChildren();
    this.inGameScreen = false;
    this.selectedTerritoryId = null;
    this.focusedContinentId = null;
    this.gameView.element.classList.add('hidden');
    this.lobbyView.element.classList.remove('hidden');
    this.lobbyView.setSavedRoomCode(this.deps.findSavedRoomCode());
    this.lobbyView.showMenu();
  }

  private triggerTitleAlert(): void {
    if (!document.hidden || this.titleAlertTimer !== null) return;
    let flag = false;
    this.titleAlertTimer = window.setInterval(() => {
      flag = !flag;
      document.title = flag ? '⚔️ Sua vez! — WAR Tático' : DEFAULT_TITLE;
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

