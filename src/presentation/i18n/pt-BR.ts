import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { PlayerView, VisibleEvent } from '@/application/protocol/messages';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId } from '@/domain/board/types';
import type { GamePhase, Objective } from '@/domain/model/entities';
import type { RuleViolationCode } from '@/domain/model/errors';
import type { ArmyColor, FortifyMode, OccupationMaxMode, VictoryMode } from '@/domain/model/rules';
import { ARMY_PALETTE } from '@/presentation/map/palette';

export const PHASE_LABELS: Readonly<Record<GamePhase, string>> = Object.freeze({
  reinforce: '1. Reforço',
  attack: '2. Ataque',
  fortify: '3. Remanejar',
  gameOver: 'Fim de Jogo',
});

export const PHASE_TITLES: Readonly<Record<GamePhase, string>> = Object.freeze({
  reinforce: 'FASE DE REFORÇO',
  attack: 'FASE DE ATAQUE',
  fortify: 'FASE DE REMANEJAMENTO',
  gameOver: 'PARTIDA ENCERRADA',
});

export const FORTIFY_MODE_LABELS: Readonly<Record<FortifyMode, string>> = Object.freeze({
  adjacentOnce: 'Apenas adjacentes (Grow)',
});

export const OCCUPATION_MAX_LABELS: Readonly<Record<OccupationMaxMode, string>> = Object.freeze({
  diceUsed: 'Dados usados (≤ 3, oficial)',
  allButOne: 'Todos menos 1',
});

export const VICTORY_MODE_LABELS: Readonly<Record<VictoryMode, string>> = Object.freeze({
  objective: 'Objetivo Secreto (Clássico)',
  domination: 'Dominação Total (42 Territórios)',
});

export const BOT_DIFFICULTY_LABELS: Readonly<Record<BotDifficulty, string>> = Object.freeze({
  easy: 'Fácil',
  normal: 'Normal',
  hard: 'Difícil',
  caretaker: 'Guardião',
});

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

export function formatTransportError(codeOrMessage: string): string {
  const key = codeOrMessage.trim().toLowerCase();
  return TRANSPORT_ERROR_LABELS[key] ?? codeOrMessage;
}

export function getContinentName(id: ContinentId): string {
  return CLASSIC_BOARD_INDEX.continentsById[id].name;
}

export function describeObjective(objective: Objective | null): string {
  if (!objective) return 'Objetivo Secreto';

  switch (objective.type) {
    case 'domination':
      return 'Dominação Total: conquistar todos os 42 territórios do mapa.';

    case 'continents': {
      const names = objective.continents.map(getContinentName).join(' e ');
      return `Conquistar na totalidade ${names}.`;
    }

    case 'continentsPlusOne': {
      const names = objective.continents.map(getContinentName).join(' e ');
      return `Conquistar na totalidade ${names} e mais um terceiro continente à sua escolha.`;
    }

    case 'territories':
      return objective.minArmiesPerTerritory > 1
        ? `Conquistar ${objective.count} territórios e ocupar cada um com pelo menos ${objective.minArmiesPerTerritory} exércitos.`
        : `Conquistar ${objective.count} territórios à sua escolha.`;

    case 'destroy': {
      const entry = ARMY_PALETTE[objective.targetColor];
      if (objective.convertedTo24) {
        return `Objetivo convertido (Império ${entry.empire} — ${entry.emperor} indisponível): conquistar 24 territórios à sua escolha.`;
      }
      return `Destruir totalmente o Império ${entry.empire} (${entry.emperor} — ${entry.label}) (se for eliminado por outro ou se render, você recebe um novo objetivo exclusivo).`;
    }
  }
}

export function getColorLabel(color: ArmyColor): string {
  return ARMY_PALETTE[color].label;
}

export function formatEventLog(event: VisibleEvent, view: PlayerView): string | null {
  const playerName = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'Jogador';
  const terrName = (id: keyof typeof CLASSIC_BOARD_INDEX.territoriesById) =>
    CLASSIC_BOARD_INDEX.territoriesById[id].name;

  switch (event.type) {
    case 'GameStarted':
      return `Guerra iniciada! Rodada ${event.round}.`;
    case 'TurnStarted':
      return `Rodada ${event.round} — Vez de ${playerName(event.playerId)} (+${event.freeReinforcements} livres).`;
    case 'ArmiesPlaced':
      return `${playerName(event.playerId)} reforçou ${terrName(event.territoryId)} (+${event.amount}).`;
    case 'ArmiesPlacementUndone':
      return `${playerName(event.playerId)} desfez reforço em ${terrName(event.territoryId)} (-${event.amount}).`;
    case 'CardsTraded':
      return `${playerName(event.playerId)} trocou 3 cartas por +${event.bonusArmies} exércitos.`;
    case 'AttackResolved':
      return `${playerName(event.playerId)}: ${terrName(event.from)} → ${terrName(event.to)} (Atq -${event.attackerLosses}, Def -${event.defenderLosses}).`;
    case 'TerritoryConquered':
      return `${playerName(event.playerId)} conquistou ${terrName(event.to)}!`;
    case 'OccupationCompleted':
      return `${playerName(event.playerId)} ocupou ${terrName(event.to)} com ${event.amount} tropa(s).`;
    case 'PlayerEliminated':
      return `${playerName(event.byPlayerId)} eliminou ${playerName(event.eliminatedPlayerId)}!`;
    case 'PlayerSurrendered':
      return `🏳️ ${playerName(event.playerId)} se rendeu! Seus territórios agora defendem como guarnição passiva.`;
    case 'ObjectiveConverted':
      return event.newObjectiveId
        ? '🎯 Seu alvo saiu da disputa! Você recebeu um novo objetivo secreto exclusivo — confira em 🎯 Objetivo.'
        : 'Seu objetivo secreto foi convertido para: conquistar 24 territórios.';
    case 'ArmiesFortified':
      return `${playerName(event.playerId)} remanejou ${event.amount} tropa(s): ${terrName(event.from)} → ${terrName(event.to)}.`;
    case 'CardDrawn':
      return `Você recebeu a carta: ${event.card.kind === 'wild' ? 'Coringa ★' : terrName(event.card.territoryId)}.`;
    case 'CardDrawnHidden':
      return `${playerName(event.playerId)} recebeu 1 carta de território.`;
    case 'DeckReshuffled':
      return `Baralho reembaralhado (${event.cardCount} cartas do descarte).`;
    case 'GameWon':
      return `${playerName(event.winner.playerId)} venceu a guerra!`;
    case 'PhaseChanged':
      return null;
  }
}

