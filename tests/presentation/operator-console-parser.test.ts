import { describe, expect, it } from 'vitest';
import { parseOperatorConsoleInput } from '@/presentation/components/operator-console-parser';

describe('parseOperatorConsoleInput', () => {
  it('parses add/tropas commands with multi-word and accented territory names', () => {
    const brasil = parseOperatorConsoleInput('/add brasil 10');
    expect(brasil.kind).toBe('command');
    if (brasil.kind === 'command') {
      expect(brasil.command).toEqual({
        type: 'AddArmies',
        territoryId: 'brasil',
        amount: 10,
      });
    }

    const ny = parseOperatorConsoleInput('/tropas Nova York 15');
    expect(ny.kind).toBe('command');
    if (ny.kind === 'command') {
      expect(ny.command).toEqual({
        type: 'AddArmies',
        territoryId: 'novayork',
        amount: 15,
      });
    }

    const argelia = parseOperatorConsoleInput('add argélia 5');
    expect(argelia.kind).toBe('command');
    if (argelia.kind === 'command') {
      expect(argelia.command).toEqual({
        type: 'AddArmies',
        territoryId: 'argelia',
        amount: 5,
      });
    }
  });

  it('parses skip and builtin utility commands', () => {
    expect(parseOperatorConsoleInput('/skip').kind).toBe('command');
    expect(parseOperatorConsoleInput('/pular').kind).toBe('command');
    const skip = parseOperatorConsoleInput('/skipturn');
    if (skip.kind === 'command') {
      expect(skip.command).toEqual({ type: 'SkipTurn' });
    }

    expect(parseOperatorConsoleInput('/help')).toEqual({ kind: 'builtin', action: 'help' });
    expect(parseOperatorConsoleInput('/territorios')).toEqual({
      kind: 'builtin',
      action: 'list',
    });
    expect(parseOperatorConsoleInput('/clear')).toEqual({ kind: 'builtin', action: 'clear' });
  });

  it('rejects invalid amounts, unknown territories, and ambiguous prefixes', () => {
    expect(parseOperatorConsoleInput('/add brasil 0').kind).toBe('error');
    expect(parseOperatorConsoleInput('/add brasil 999').kind).toBe('error');
    expect(parseOperatorConsoleInput('/add brasil abc').kind).toBe('error');
    expect(parseOperatorConsoleInput('/add atlantis 5').kind).toBe('error');
    expect(parseOperatorConsoleInput('/add a 5').kind).toBe('error');
    expect(parseOperatorConsoleInput('/unknown').kind).toBe('error');
  });
});

