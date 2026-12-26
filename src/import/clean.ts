const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export interface CleanField {
  text: string;
  sounds: string[];
  images: string[];
  /** Hidden alternative answers, e.g. <div class="alt" hidden>tytto</div> (Memrise-style Anki templates). */
  alts: string[];
}

const plain = (s: string) =>
  decodeEntities(s.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/** Turn an Anki field (HTML, [sound:], cloze) into plain text plus media references. */
export function cleanField(html: string): CleanField {
  const sounds: string[] = [];
  const images: string[] = [];
  const alts: string[] = [];
  let s = html.replace(/<(\w+)\b[^>]*?\b(?:class\s*=\s*["']?alt\b|part\s*=\s*["']?alt\b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, inner: string) => {
    for (const a of plain(inner).split('|')) if (a.trim()) alts.push(a.trim());
    return ' ';
  });
  s = s.replace(/\[sound:([^\]]+)\]/g, (_, f: string) => {
    sounds.push(f.trim());
    return ' ';
  });
  s = s.replace(/<img[^>]*?src\s*=\s*["']?([^"'\s>]+)["']?[^>]*>/gi, (_, f: string) => {
    images.push(decodeEntities(f));
    return ' ';
  });
  s = s.replace(/\{\{c\d+::(.*?)(::[^}]*)?\}\}/g, '$1');
  s = s.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s).replace(/\s+/g, ' ').trim();
  return { text: s, sounds, images, alts };
}
