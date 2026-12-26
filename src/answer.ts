export type Verdict = 'correct' | 'accent' | 'typo' | 'wrong';

const PUNCT = /[.,!?¿¡;:"“”„«»'’‘`´()\[\]{}…\-–—_*~]/g;

export function stripAccents(s: string) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
}

export function normalize(s: string, accents = true) {
  let t = s.normalize('NFC').toLowerCase().replace(/ /g, ' ');
  t = t.replace(PUNCT, ' ').replace(/\s+/g, ' ').trim();
  return accents ? t : stripAccents(t);
}

/**
 * All strings that count as a right answer: the full answer, each part when split on , ; /
 * and versions without parenthesised notes like "(informal)".
 */
export function acceptable(answer: string, alts: string[] = []): string[] {
  const out = new Set<string>();
  for (const raw of [answer, ...alts]) {
    if (!raw) continue;
    const noParens = raw.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    for (const v of [raw, noParens]) {
      out.add(v);
      for (const part of v.split(/[,;/|]/)) if (part.trim()) out.add(part);
    }
  }
  return [...out].map((s) => s.trim()).filter(Boolean);
}

/** Edit distance where swapping two neighbouring letters counts as one typo. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

function typoAllowance(len: number) {
  if (len >= 10) return 2;
  if (len >= 5) return 1;
  return 0;
}

export function checkAnswer(input: string, answer: string, alts: string[] = [], strictAccents = false): Verdict {
  const given = normalize(input);
  if (!given) return 'wrong';
  const options = acceptable(answer, alts);
  const exact = options.map((o) => normalize(o));
  if (exact.includes(given)) return 'correct';

  const givenBare = stripAccents(given);
  const bare = exact.map((o) => stripAccents(o));
  if (bare.includes(givenBare)) return strictAccents ? 'wrong' : 'accent';

  for (const o of bare) {
    const allow = typoAllowance(o.length);
    if (allow && levenshtein(givenBare, o) <= allow) return 'typo';
  }
  return 'wrong';
}

export function isCorrect(v: Verdict) {
  return v !== 'wrong';
}

/** Non-ASCII letters used in a set of strings: the on-screen special character keys. */
export function specialChars(strings: string[]): string[] {
  const set = new Set<string>();
  for (const s of strings) {
    for (const ch of s.normalize('NFC').toLowerCase()) {
      if (/\p{L}/u.test(ch) && !/[a-z]/.test(ch) && ch.charCodeAt(0) < 0x2000) set.add(ch);
    }
  }
  // A whole non-Latin alphabet means the learner uses their own keyboard layout.
  return set.size > 20 ? [] : [...set].sort();
}
