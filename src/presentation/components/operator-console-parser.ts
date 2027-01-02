import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import {
  MAX_OPERATOR_ADD_ARMIES,
  type OperatorCommand,
} from '@/domain/commands/operator-actions';

export type OperatorConsoleParseResult =
  | { readonly kind: 'command'; readonly command: OperatorCommand; readonly summary: string }
  | { readonly kind: 'builtin'; readonly action: 'help' | 'list' | 'clear' }
  | { readonly kind: 'error'; readonly message: string };

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveTerritoryId(
  rawQuery: string,
  boardIndex: BoardIndex
): { readonly ok: true; readonly id: TerritoryId; readonly name: string } | { readonly ok: false; readonly message: string } {
  const query = normalizeToken(rawQuery);
  if (!query) {
    return { ok: false, message: 'Informe o nome ou ID do território.' };
  }
  const compactQuery = query.replace(/\s+/g, '');

  const territories = boardIndex.board.territories;
  for (const t of territories) {
    const normName = normalizeToken(t.name);
    if (t.id === compactQuery || normName === query) {
      return { ok: true, id: t.id, name: t.name };
    }
  }

  const prefixMatches = territories.filter((t) => {
    const normName = normalizeToken(t.name);
    return t.id.startsWith(compactQuery) || normName.startsWith(query);
  });

  if (prefixMatches.length === 1 && prefixMatches[0]) {
    return { ok: true, id: prefixMatches[0].id, name: prefixMatches[0].name };
  }
  if (prefixMatches.length > 1) {
    const names = prefixMatches.slice(0, 5).map((t) => t.name).join(', ');
    return { ok: false, message: `Território ambíguo "${rawQuery}". Opções: ${names}.` };
  }

  return {
    ok: false,
    message: `Território não encontrado: "${rawQuery}". Use /territorios para listar.`,
  };
}

export function parseOperatorConsoleInput(
  raw: string,
  boardIndex: BoardIndex = CLASSIC_BOARD_INDEX
): OperatorConsoleParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'error', message: 'Digite um comando. Use /help para ver a lista.' };
  }

  const withoutSlash = trimmed.startsWith('/') ? trimmed.slice(1).trim() : trimmed;
  const parts = withoutSlash.split(/\s+/).filter(Boolean);
  const verb = (parts[0] ?? '').toLowerCase();

  if (verb === 'help' || verb === 'ajuda' || verb === '?') {
    return { kind: 'builtin', action: 'help' };
  }
  if (verb === 'clear' || verb === 'limpar' || verb === 'cls') {
    return { kind: 'builtin', action: 'clear' };
  }
  if (verb === 'list' || verb === 'territorios' || verb === 'territories') {
    return { kind: 'builtin', action: 'list' };
  }
  if (verb === 'skip' || verb === 'pular' || verb === 'skipturn' || verb === 'nextturn') {
    return {
      kind: 'command',
      command: { type: 'SkipTurn' },
      summary: 'Pular vez do jogador atual',
    };
  }
  if (verb === 'add' || verb === 'tropas' || verb === 'addarmies') {
    if (parts.length < 3) {
      return {
        kind: 'error',
        message: 'Uso correto: /add <territorio> <quantidade> (ex.: /add brasil 10).',
      };
    }
    const rawAmount = parts[parts.length - 1] ?? '';
    if (!/^-?\d+$/.test(rawAmount)) {
      return {
        kind: 'error',
        message: `Quantidade inválida: "${rawAmount}". Use um número inteiro entre 1 e ${MAX_OPERATOR_ADD_ARMIES}.`,
      };
    }
    const amount = Number(rawAmount);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_OPERATOR_ADD_ARMIES) {
      return {
        kind: 'error',
        message: `Quantidade fora do limite (${amount}). Permitido: 1 a ${MAX_OPERATOR_ADD_ARMIES}.`,
      };
    }

    const rawTerritory = parts.slice(1, -1).join(' ');
    const resolved = resolveTerritoryId(rawTerritory, boardIndex);
    if (!resolved.ok) {
      return { kind: 'error', message: resolved.message };
    }

    return {
      kind: 'command',
      command: { type: 'AddArmies', territoryId: resolved.id, amount },
      summary: `Adicionar +${amount} tropa(s) em ${resolved.name}`,
    };
  }

  return {
    kind: 'error',
    message: `Comando desconhecido: "${verb}". Use /help para ver os comandos disponíveis.`,
  };
}

