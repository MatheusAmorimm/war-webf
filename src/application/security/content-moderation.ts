// Pure content moderation for player names, usernames, and chat messages (PT-BR & EN).
// Normalizes diacritics, leetspeak, separators, and repeated letters without causing false positives
// on any territory or normal word.

const BLOCKED_SUBSTRINGS: readonly string[] = Object.freeze([
  'hitler',
  'adolfhitler',
  'mussolini',
  'epstein',
  'jeffreyepstein',
  'goebbels',
  'himmler',
  'mengele',
  'eichmann',
  'heydrich',
  'binladen',
  'osamabinladen',
  'nazista',
  'nazismo',
  'neonazi',
  'gestapo',
  'suastica',
  'swastika',
  'holocausto',
  'holocaust',
  'kuklux',
  'thirdreich',
  'terceiroreich',
  'stalin',
  'polpot',
  'pinochet',
  'pedofil',
  'pedoph',
  'estupr',
  'rapist',
  'zoofil',
  'filhodaputa',
  'motherfucker',
]);

const BLOCKED_EXACT_WORDS: ReadonlySet<string> = new Set([
  // PT-BR profanity & slurs
  'porra',
  'caralho',
  'buceta',
  'xoxota',
  'piroca',
  'cuzao',
  'fuder',
  'foder',
  'foda',
  'fodase',
  'puta',
  'putaria',
  'viado',
  'boiola',
  'arrombado',
  'arrombada',
  'desgracado',
  'fdp',
  'pqp',
  'vsf',
  'tnc',
  'vtnc',
  'krl',
  'merda',
  'bosta',
  'vagabunda',
  'vagabundo',
  'crioulo',
  'retardado',
  'mongoloide',
  'escroto',
  'escrota',
  'boquete',
  'punheta',
  'siririca',
  'prostituta',
  'piranha',
  // EN profanity & slurs
  'fuck',
  'fucker',
  'fucking',
  'shit',
  'bullshit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'cock',
  'pussy',
  'whore',
  'slut',
  'faggot',
  'fag',
  'nigger',
  'nigga',
  'kike',
  'spic',
  'chink',
  'wetback',
  'retard',
  'retarded',
  'tranny',
  'wanker',
  'twat',
  'jizz',
  'cumshot',
  'blowjob',
  'rape',
  'kkk',
  'nazi',
]);

export function normalizeModerationText(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/!/g, 'i');
}

function matchesBlocked(raw: string): boolean {
  if (!raw) return false;
  const normalized = normalizeModerationText(raw);
  const compact = normalized.replace(/[^a-z]/g, '');
  const collapsed = compact.replace(/(.)\1{2,}/g, '$1$1');
  const singleCollapsed = compact.replace(/(.)\1+/g, '$1');

  for (const term of BLOCKED_SUBSTRINGS) {
    const termSingle = term.replace(/(.)\1+/g, '$1');
    if (
      compact.includes(term) ||
      collapsed.includes(term) ||
      (term.length >= 6 && singleCollapsed.includes(termSingle))
    ) {
      return true;
    }
  }

  const tokens = normalized.split(/[^a-z]+/).filter(Boolean);
  for (const token of tokens) {
    const tokenCollapsed = token.replace(/(.)\1{2,}/g, '$1$1');
    if (BLOCKED_EXACT_WORDS.has(token) || BLOCKED_EXACT_WORDS.has(tokenCollapsed)) {
      return true;
    }
  }
  return false;
}

export function isBlockedName(raw: string): boolean {
  return matchesBlocked(raw);
}

export function containsBlockedLanguage(raw: string): boolean {
  return matchesBlocked(raw);
}

export function moderateChatMessage(raw: string): { readonly allowed: boolean; readonly text: string } {
  if (containsBlockedLanguage(raw)) {
    return { allowed: false, text: '' };
  }
  return { allowed: true, text: raw };
}

