import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { PlayerView, VisibleEvent } from '@/application/protocol/messages';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId } from '@/domain/board/types';
import type { GamePhase, Objective } from '@/domain/model/entities';
import type { RuleViolationCode } from '@/domain/model/errors';
import type { ArmyColor, FortifyMode, OccupationMaxMode, VictoryMode } from '@/domain/model/rules';
import { ARMY_PALETTE } from '@/presentation/map/palette';
import { getLocale } from './locale';
import {
  getLocalizedContinentName,
  getLocalizedEmpire,
  getLocalizedTerritoryName,
} from './translations';

export const PHASE_LABELS: Readonly<Record<GamePhase, string>> = Object.freeze({
  reinforce: '1. Reforço',
  attack: '2. Ataque',
  fortify: '3. Remanejar',
  gameOver: 'Fim de Jogo',
});

export function getPhaseLabel(phase: GamePhase): string {
  if (getLocale() === 'en-US') {
    const en: Record<GamePhase, string> = {
      reinforce: '1. Reinforce',
      attack: '2. Attack',
      fortify: '3. Fortify',
      gameOver: 'Game Over',
    };
    return en[phase];
  }
  return PHASE_LABELS[phase];
}

export const PHASE_TITLES: Readonly<Record<GamePhase, string>> = Object.freeze({
  reinforce: 'FASE DE REFORÇO',
  attack: 'FASE DE ATAQUE',
  fortify: 'FASE DE REMANEJAMENTO',
  gameOver: 'PARTIDA ENCERRADA',
});

export function getPhaseTitle(phase: GamePhase): string {
  if (getLocale() === 'en-US') {
    const en: Record<GamePhase, string> = {
      reinforce: 'REINFORCE PHASE',
      attack: 'ATTACK PHASE',
      fortify: 'FORTIFY PHASE',
      gameOver: 'MATCH OVER',
    };
    return en[phase];
  }
  return PHASE_TITLES[phase];
}

export const FORTIFY_MODE_LABELS: Readonly<Record<FortifyMode, string>> = Object.freeze({
  adjacentOnce: 'Apenas adjacentes (Clássico)',
});

export function getFortifyModeLabel(mode: FortifyMode): string {
  return getLocale() === 'en-US' ? 'Adjacent only (Classic)' : FORTIFY_MODE_LABELS[mode];
}

export const OCCUPATION_MAX_LABELS: Readonly<Record<OccupationMaxMode, string>> = Object.freeze({
  diceUsed: 'Dados usados (≤ 3, oficial)',
  allButOne: 'Todos menos 1',
});

export function getOccupationMaxLabel(mode: OccupationMaxMode): string {
  if (getLocale() === 'en-US') {
    return mode === 'diceUsed' ? 'Dice used (≤ 3, official)' : 'All but 1';
  }
  return OCCUPATION_MAX_LABELS[mode];
}

export const VICTORY_MODE_LABELS: Readonly<Record<VictoryMode, string>> = Object.freeze({
  objective: 'Objetivo Secreto (Clássico)',
  domination: 'Dominação Total (42 Territórios)',
});

export function getVictoryModeLabel(mode: VictoryMode): string {
  if (getLocale() === 'en-US') {
    return mode === 'objective'
      ? 'Secret Objective (Classic)'
      : 'Total Domination (42 Territories)';
  }
  return VICTORY_MODE_LABELS[mode];
}

export const BOT_DIFFICULTY_LABELS: Readonly<Record<BotDifficulty, string>> = Object.freeze({
  easy: 'Fácil',
  normal: 'Normal',
  hard: 'Difícil',
  caretaker: 'Guardião',
});

export function getBotDifficultyLabel(diff: BotDifficulty): string {
  if (getLocale() === 'en-US') {
    const en: Record<BotDifficulty, string> = {
      easy: 'Easy',
      normal: 'Normal',
      hard: 'Hard',
      caretaker: 'Caretaker',
    };
    return en[diff];
  }
  return BOT_DIFFICULTY_LABELS[diff];
}

export const CARD_SHAPE_ICONS: Readonly<Record<'triangle' | 'square' | 'circle' | 'wild', string>> =
  Object.freeze({
    triangle: '▲',
    square: '■',
    circle: '●',
    wild: '★',
  });

export const VIOLATION_LABELS: Readonly<Partial<Record<RuleViolationCode, string>>> = Object.freeze({
  NOT_YOUR_TURN: 'Aguarde sua vez.',
  WRONG_PHASE: 'Ação não permitida nesta fase.',
  OCCUPATION_PENDING: 'Confirme a ocupação do território conquistado primeiro.',
  FIRST_ROUND_RESTRICTED: 'Na primeira rodada não é permitido atacar nem remanejar.',
  MUST_TRADE_CARDS: 'Você tem 5+ cartas! Troque 3 cartas antes de continuar.',
  INVALID_CARD_SET: 'Selecione 3 cartas com figuras iguais ou 3 diferentes (★ é coringa).',
  NOT_ADJACENT: 'Territórios precisam ser adjacentes.',
  NO_CONNECTED_PATH: 'Não há caminho contínuo de territórios seus entre origem e destino.',
  NOT_ENOUGH_ARMIES: 'Tropas insuficientes para essa ação.',
  NOT_ENOUGH_REINFORCEMENTS: 'Reforços insuficientes para este território.',
  REINFORCEMENTS_REMAINING: 'Aloque todos os reforços (livres e de continente) antes de avançar.',
  INVALID_AMOUNT: 'Quantidade inválida.',
  INVALID_DICE_COUNT: 'Quantidade de dados inválida.',
  UNDO_DISABLED: 'Desfazer reforço está desabilitado nesta sala.',
  PLAYER_ALREADY_ELIMINATED: 'Você já foi eliminado ou se rendeu.',
});

const EN_VIOLATION_LABELS: Readonly<Partial<Record<RuleViolationCode, string>>> = Object.freeze({
  NOT_YOUR_TURN: 'Wait for your turn.',
  WRONG_PHASE: 'Action not allowed in this phase.',
  OCCUPATION_PENDING: 'Confirm the occupation of the conquered territory first.',
  FIRST_ROUND_RESTRICTED: 'Attacking and fortifying are restricted on round 1.',
  MUST_TRADE_CARDS: 'You have 5+ cards! Trade 3 cards before continuing.',
  INVALID_CARD_SET: 'Select 3 matching symbols or 3 different ones (★ is wildcard).',
  NOT_ADJACENT: 'Territories must be adjacent.',
  NO_CONNECTED_PATH: 'No continuous path between origin and destination.',
  NOT_ENOUGH_ARMIES: 'Not enough armies for this action.',
  NOT_ENOUGH_REINFORCEMENTS: 'Not enough reinforcements for this territory.',
  REINFORCEMENTS_REMAINING: 'Place all reinforcements before advancing.',
  INVALID_AMOUNT: 'Invalid amount.',
  INVALID_DICE_COUNT: 'Invalid dice count.',
  UNDO_DISABLED: 'Reinforcement undo is disabled in this room.',
  PLAYER_ALREADY_ELIMINATED: 'You have already been eliminated or surrendered.',
});

export function getViolationLabel(code: RuleViolationCode): string | undefined {
  return getLocale() === 'en-US' ? EN_VIOLATION_LABELS[code] : VIOLATION_LABELS[code];
}

export const TRANSPORT_ERROR_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'peer-unavailable':
    'Sala não encontrada ou o anfitrião perdeu sinal. Confira o código de 6 caracteres e peça ao anfitrião para manter a sala aberta.',
  'connection-timeout':
    'Tempo limite ao conectar com o anfitrião. Tente novamente ou peça para o anfitrião verificar a conexão.',
  network:
    'Falha de conexão com o servidor de sinalização. Verifique sua internet e tente novamente.',
  'server-error':
    'O servidor de conexão online está instável no momento. Tente novamente em instantes.',
  'socket-error':
    'Erro de comunicação com o servidor de sinalização. Tente novamente.',
  'socket-closed':
    'Conexão com o servidor de sinalização encerrada. Tentando reconectar…',
  'unavailable-id':
    'Este código de sala já está em uso. Tente criar uma nova sala.',
  webrtc:
    'Não foi possível estabelecer conexão direta (WebRTC) com o anfitrião. Tente outra rede ou peça para habilitar TURN.',
});

const EN_TRANSPORT_ERROR_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'peer-unavailable':
    'Room not found or host lost connection. Check the 6-character code and ask the host to keep the room open.',
  'connection-timeout':
    'Connection timeout with the host. Please try again or ask the host to check their connection.',
  network: 'Failed to connect to the signaling server. Check your internet and try again.',
  'server-error': 'The online signaling server is unstable right now. Try again shortly.',
  'socket-error': 'Communication error with the signaling server. Please try again.',
  'socket-closed': 'Connection to the signaling server closed. Reconnecting…',
  'unavailable-id': 'This room code is already in use. Try creating a new room.',
  webrtc: 'Could not establish a direct WebRTC connection with the host.',
});

export function formatTransportError(codeOrMessage: string): string {
  const key = codeOrMessage.trim().toLowerCase();
  if (getLocale() === 'en-US') {
    return EN_TRANSPORT_ERROR_LABELS[key] ?? codeOrMessage;
  }
  return TRANSPORT_ERROR_LABELS[key] ?? codeOrMessage;
}

export function getContinentName(id: ContinentId): string {
  return getLocalizedContinentName(id, CLASSIC_BOARD_INDEX.continentsById[id].name);
}

export function describeObjective(objective: Objective | null): string {
  const isEn = getLocale() === 'en-US';
  if (!objective) return isEn ? 'Secret Objective' : 'Objetivo Secreto';

  switch (objective.type) {
    case 'domination':
      return isEn
        ? 'Total Domination: conquer all 42 territories on the map.'
        : 'Dominação Total: conquistar todos os 42 territórios do mapa.';

    case 'continents': {
      const names = objective.continents.map(getContinentName).join(isEn ? ' and ' : ' e ');
      return isEn
        ? `Conquer all territories in ${names}.`
        : `Conquistar na totalidade ${names}.`;
    }

    case 'continentsPlusOne': {
      const names = objective.continents.map(getContinentName).join(isEn ? ' and ' : ' e ');
      return isEn
        ? `Conquer all of ${names} plus one third continent of your choice.`
        : `Conquistar na totalidade ${names} e mais um terceiro continente à sua escolha.`;
    }

    case 'territories':
      if (isEn) {
        return objective.minArmiesPerTerritory > 1
          ? `Conquer ${objective.count} territories and occupy each with at least ${objective.minArmiesPerTerritory} armies.`
          : `Conquer ${objective.count} territories of your choice.`;
      }
      return objective.minArmiesPerTerritory > 1
        ? `Conquistar ${objective.count} territórios e ocupar cada um com pelo menos ${objective.minArmiesPerTerritory} exércitos.`
        : `Conquistar ${objective.count} territórios à sua escolha.`;

    case 'destroy': {
      const entry = getLocalizedEmpire(objective.targetColor, ARMY_PALETTE[objective.targetColor]);
      if (objective.convertedTo24) {
        return isEn
          ? `Converted objective (${entry.empire} Empire — ${entry.emperor} unavailable): conquer 24 territories.`
          : `Objetivo convertido (Império ${entry.empire} — ${entry.emperor} indisponível): conquistar 24 territórios à sua escolha.`;
      }
      return isEn
        ? `Destroy the ${entry.empire} Empire (${entry.emperor} — ${entry.label}). If eliminated by another player or surrendered, you receive a new exclusive objective.`
        : `Destruir totalmente o Império ${entry.empire} (${entry.emperor} — ${entry.label}) (se for eliminado por outro ou se render, você recebe um novo objetivo exclusivo).`;
    }
  }
}

export function getColorLabel(color: ArmyColor): string {
  return getLocalizedEmpire(color, ARMY_PALETTE[color]).label;
}

export function formatEventLog(event: VisibleEvent, view: PlayerView): string | null {
  const isEn = getLocale() === 'en-US';
  const playerName = (id: string) =>
    view.players.find((p) => p.id === id)?.name ?? (isEn ? 'Player' : 'Jogador');
  const terrName = (id: keyof typeof CLASSIC_BOARD_INDEX.territoriesById) =>
    getLocalizedTerritoryName(id, CLASSIC_BOARD_INDEX.territoriesById[id].name);

  switch (event.type) {
    case 'GameStarted':
      return isEn ? `Campaign started! Round ${event.round}.` : `Batalha iniciada! Rodada ${event.round}.`;
    case 'TurnStarted':
      return isEn
        ? `Round ${event.round} — ${playerName(event.playerId)}'s turn (+${event.freeReinforcements} free).`
        : `Rodada ${event.round} — Vez de ${playerName(event.playerId)} (+${event.freeReinforcements} livres).`;
    case 'ArmiesPlaced':
      return isEn
        ? `${playerName(event.playerId)} reinforced ${terrName(event.territoryId)} (+${event.amount}).`
        : `${playerName(event.playerId)} reforçou ${terrName(event.territoryId)} (+${event.amount}).`;
    case 'ArmiesPlacementUndone':
      return isEn
        ? `${playerName(event.playerId)} undid reinforcement in ${terrName(event.territoryId)} (-${event.amount}).`
        : `${playerName(event.playerId)} desfez reforço em ${terrName(event.territoryId)} (-${event.amount}).`;
    case 'CardsTraded':
      return isEn
        ? `${playerName(event.playerId)} traded 3 cards for +${event.bonusArmies} armies.`
        : `${playerName(event.playerId)} trocou 3 cartas por +${event.bonusArmies} exércitos.`;
    case 'AttackResolved':
      return isEn
        ? `${playerName(event.playerId)}: ${terrName(event.from)} → ${terrName(event.to)} (Atk -${event.attackerLosses}, Def -${event.defenderLosses}).`
        : `${playerName(event.playerId)}: ${terrName(event.from)} → ${terrName(event.to)} (Atq -${event.attackerLosses}, Def -${event.defenderLosses}).`;
    case 'TerritoryConquered':
      return isEn
        ? `${playerName(event.playerId)} conquered ${terrName(event.to)}!`
        : `${playerName(event.playerId)} conquistou ${terrName(event.to)}!`;
    case 'OccupationCompleted':
      return isEn
        ? `${playerName(event.playerId)} occupied ${terrName(event.to)} with ${event.amount} arm(ies).`
        : `${playerName(event.playerId)} ocupou ${terrName(event.to)} com ${event.amount} tropa(s).`;
    case 'PlayerEliminated':
      return isEn
        ? `${playerName(event.byPlayerId)} eliminated ${playerName(event.eliminatedPlayerId)}!`
        : `${playerName(event.byPlayerId)} eliminou ${playerName(event.eliminatedPlayerId)}!`;
    case 'PlayerSurrendered':
      return isEn
        ? `🏳️ ${playerName(event.playerId)} surrendered! Their territories now defend passively.`
        : `🏳️ ${playerName(event.playerId)} se rendeu! Seus territórios agora defendem como guarnição passiva.`;
    case 'ObjectiveConverted':
      return event.newObjectiveId
        ? isEn
          ? '🎯 Your target left the match! You received a new exclusive secret objective.'
          : '🎯 Seu alvo saiu da disputa! Você recebeu um novo objetivo secreto exclusivo — confira em 🎯 Objetivo.'
        : isEn
          ? 'Your secret objective was converted to: conquer 24 territories.'
          : 'Seu objetivo secreto foi convertido para: conquistar 24 territórios.';
    case 'ArmiesFortified':
      return isEn
        ? `${playerName(event.playerId)} fortified ${event.amount} arm(ies): ${terrName(event.from)} → ${terrName(event.to)}.`
        : `${playerName(event.playerId)} remanejou ${event.amount} tropa(s): ${terrName(event.from)} → ${terrName(event.to)}.`;
    case 'CardDrawn':
      return isEn
        ? `You drew card: ${event.card.kind === 'wild' ? 'Wildcard ★' : terrName(event.card.territoryId)}.`
        : `Você recebeu a carta: ${event.card.kind === 'wild' ? 'Coringa ★' : terrName(event.card.territoryId)}.`;
    case 'CardDrawnHidden':
      return isEn
        ? `${playerName(event.playerId)} drew 1 territory card.`
        : `${playerName(event.playerId)} recebeu 1 carta de território.`;
    case 'DeckReshuffled':
      return isEn
        ? `Deck reshuffled (${event.cardCount} discarded cards).`
        : `Baralho reembaralhado (${event.cardCount} cartas do descarte).`;
    case 'OperatorArmiesAdded':
      return isEn
        ? `🛡️ Moderation added +${event.amount} arm(ies) to ${terrName(event.territoryId)}.`
        : `🛡️ Moderação adicionou +${event.amount} tropa(s) em ${terrName(event.territoryId)}.`;
    case 'OperatorTurnSkipped':
      return isEn
        ? `🛡️ Moderation skipped ${playerName(event.skippedPlayerId)}'s turn.`
        : `🛡️ Moderação pulou a vez de ${playerName(event.skippedPlayerId)}.`;
    case 'GameWon':
      return isEn
        ? `${playerName(event.winner.playerId)} won the match!`
        : `${playerName(event.winner.playerId)} venceu a partida!`;
    case 'PhaseChanged':
      return null;
  }
}

