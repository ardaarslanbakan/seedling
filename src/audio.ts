import { mediaUrl, type Course, type Item } from './db';

let current: HTMLAudioElement | null = null;

export function ttsAvailable(course: Course) {
  return !!course.wordLang && typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function canPlay(course: Course, item: Item) {
  return !!item.audio || ttsAvailable(course);
}

async function resolve(course: Course, file?: string) {
  if (!file) return undefined;
  if (/^(https?:|data:|blob:)/.test(file)) return file;
  return mediaUrl(course.id, file);
}

export async function playItem(course: Course, item: Item): Promise<void> {
  stopAudio();
  const url = await resolve(course, item.audio);
  if (url) {
    current = new Audio(url);
    try {
      await current.play();
      return;
    } catch {
      /* fall through to TTS */
    }
  }
  if (ttsAvailable(course)) speak(item.word, course);
}

/** Speak text with the course's chosen voice (or the best available one for its language). */
export function speak(text: string, course: Pick<Course, 'wordLang' | 'voice'>) {
  if (!course.wordLang || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = course.wordLang;
  const voice = pickVoice(speechSynthesis.getVoices(), course.wordLang, course.voice);
  if (voice) u.voice = voice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// macOS's character voices: fun, but not what you want to learn pronunciation from.
const NOVELTY = new Set([
  'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Good News', 'Jester', 'Organ', 'Superstar', 'Trinoids',
  'Whisper', 'Wobble', 'Zarvox', 'Fred', 'Junior', 'Kathy', 'Ralph', 'Eddy', 'Flo', 'Grandma', 'Grandpa', 'Reed', 'Rocko', 'Sandy', 'Shelley',
]);
const baseName = (v: SpeechSynthesisVoice) => v.name.replace(/\s*\(.*\)\s*$/, '').trim();

function voiceRank(v: SpeechSynthesisVoice) {
  if (/premium/i.test(v.name)) return 0;
  if (/enhanced/i.test(v.name)) return 1;
  if (!NOVELTY.has(baseName(v))) return v.localService ? 2 : 3;
  return 4;
}

/** Voices for a language, best first. */
export function voicesFor(all: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice[] {
  const l = lang.toLowerCase();
  const exact = all.filter((v) => v.lang.toLowerCase().replace('_', '-') === l);
  const same = exact.length ? exact : all.filter((v) => v.lang.toLowerCase().startsWith(l.slice(0, 2)));
  return same.slice().sort((a, b) => voiceRank(a) - voiceRank(b) || a.name.localeCompare(b.name));
}

export function pickVoice(all: SpeechSynthesisVoice[], lang: string, wanted?: string) {
  const list = voicesFor(all, lang);
  return (wanted && list.find((v) => v.name === wanted)) || list[0];
}

/** getVoices() is empty until the browser has loaded them. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((res) => {
    const done = () => res(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  });
}

export function stopAudio() {
  if (current) {
    current.pause();
    current = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.cancel();
}

export { resolve as resolveMedia };

export const LANGS: [string, string][] = [
  ['', 'No speech'],
  ['ar-SA', 'Arabic'],
  ['zh-CN', 'Chinese (Mandarin)'],
  ['zh-HK', 'Chinese (Cantonese)'],
  ['cs-CZ', 'Czech'],
  ['da-DK', 'Danish'],
  ['nl-NL', 'Dutch'],
  ['en-GB', 'English (UK)'],
  ['en-US', 'English (US)'],
  ['fi-FI', 'Finnish'],
  ['fr-FR', 'French'],
  ['de-DE', 'German'],
  ['el-GR', 'Greek'],
  ['he-IL', 'Hebrew'],
  ['hi-IN', 'Hindi'],
  ['hu-HU', 'Hungarian'],
  ['id-ID', 'Indonesian'],
  ['it-IT', 'Italian'],
  ['ja-JP', 'Japanese'],
  ['ko-KR', 'Korean'],
  ['nb-NO', 'Norwegian'],
  ['pl-PL', 'Polish'],
  ['pt-BR', 'Portuguese (Brazil)'],
  ['pt-PT', 'Portuguese (Portugal)'],
  ['ro-RO', 'Romanian'],
  ['ru-RU', 'Russian'],
  ['es-ES', 'Spanish (Spain)'],
  ['es-MX', 'Spanish (Mexico)'],
  ['sv-SE', 'Swedish'],
  ['th-TH', 'Thai'],
  ['tr-TR', 'Turkish'],
  ['uk-UA', 'Ukrainian'],
  ['vi-VN', 'Vietnamese'],
];
