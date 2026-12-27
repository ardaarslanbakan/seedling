import { useCallback, useEffect, useMemo, useState, type ComponentType, type SVGProps } from 'react';
import { addDayStats, db, getSetting, setSetting, type Course, type Item, type Progress } from '../db';
import { countItems, go, useNow, type CourseData } from '../hooks';
import { canPlay, stopAudio } from '../audio';
import { shuffle } from '../session';
import {
  BUILDER_QUESTIONS, buildCrossword, builderQuestion, canCross, canSpell, findCompounds, GAME_IDS, gameMistake, hasLengthGame, LENGTH_QUESTIONS, lengthQuestions, lengthVariants,
  nextBoard, PAIRS_PER_BOARD, PAIRS_SECONDS, pickWords, SPELL_QUESTIONS, TRUTH_SECONDS, type GameId,
} from '../games';
import { NAMES, type Loaded, type PlayProps, type Result } from './games/parts';
import { PairUp } from './games/PairUp';
import { LongOrShort } from './games/LongOrShort';
import { TrueOrFalse } from './games/TrueOrFalse';
import { ListenAndSpell } from './games/ListenAndSpell';
import { FallingLeaves } from './games/FallingLeaves';
import { WordBuilder } from './games/WordBuilder';
import { CrosswordGame } from './games/CrosswordGame';
import { Balance, Blocks, Grid, Leaf, Letters, Pairs, Plant, Wave } from './icons';

interface GameInfo {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  about: string;
  /** Shown instead when there aren't enough words. */
  needs: string;
  play: ComponentType<PlayProps>;
  /** Whether this language can have the game at all. */
  offered?: (course: Course) => boolean;
  ready: (w: { course: Course; learned: Item[]; items: Item[] }) => boolean;
}

const lengthWord = (course: Course) => (i: Item) => canPlay(course, i) && lengthVariants(i.word).length >= 2;
const spellWord = (course: Course) => (i: Item) => canPlay(course, i) && canSpell(i.word);

const GAMES: Record<GameId, GameInfo> = {
  pairs: {
    icon: Pairs,
    about: `Match as many words and meanings as you can in ${PAIRS_SECONDS} seconds`,
    needs: 'Learn at least 5 different words first',
    play: PairUp,
    ready: ({ learned }) => nextBoard(learned).board.length === PAIRS_PER_BOARD,
  },
  truth: {
    icon: Balance,
    about: `Does the meaning fit the word? You have ${TRUTH_SECONDS} seconds`,
    needs: 'Learn at least 5 different words first',
    play: TrueOrFalse,
    ready: ({ learned }) => nextBoard(learned).board.length === PAIRS_PER_BOARD,
  },
  leaves: {
    icon: Leaf,
    about: 'Type the meaning of each word before its leaf lands',
    needs: 'Learn at least 8 words first',
    play: FallingLeaves,
    ready: ({ learned }) => learned.length >= 8,
  },
  length: {
    icon: Wave,
    about: 'Listen, then pick the spelling with the right long and short sounds',
    needs: 'Learn a few more words with long and short sounds first',
    play: LongOrShort,
    offered: (c) => hasLengthGame(c.wordLang),
    ready: ({ course, learned }) => learned.filter(lengthWord(course)).length >= 5,
  },
  spell: {
    icon: Letters,
    about: 'Listen, then put the letters in order',
    needs: 'Needs 5 learned words that can be played aloud',
    play: ListenAndSpell,
    ready: ({ course, learned }) => learned.filter(spellWord(course)).length >= 5,
  },
  builder: {
    icon: Blocks,
    about: 'Join two words to make a longer one, including some you haven\u2019t learned yet',
    needs: 'Needs a course with more words made of two others',
    play: WordBuilder,
    ready: ({ items }) => findCompounds(items).length >= 5,
  },
  crossword: {
    icon: Grid,
    about: 'A small crossword from words you know. No clock',
    needs: 'Learn at least 8 short words first',
    play: CrosswordGame,
    ready: ({ learned }) => learned.filter((i) => canCross(i.word)).length >= 8,
  },
};

/* ---------- The Games tab on a course page ---------- */

export function GamesTab({ course, data }: { course: Course; data: CourseData }) {
  const now = useNow();
  const counts = countItems(data.items, data.progress, now);
  const ready = useMemo(() => {
    const learned = data.items.filter((i) => data.progress.get(i.id)?.planted && !data.progress.get(i.id)?.ignored);
    return new Set(GAME_IDS.filter((id) => GAMES[id].ready({ course, learned, items: data.items })));
  }, [course, data]);
  return (
    <div className="stack">
      <button className="btn game-card garden-card" disabled={!counts.planted} onClick={() => go(`c/${course.id}/garden`)}>
        <Plant stage={5} />
        <span>
          <span className="label">Your garden</span>
          <span className="sub">
            {counts.planted ? `${counts.planted} plants growing${counts.due ? `, ${counts.due} thirsty` : ''}` : 'Every word you learn grows here'}
          </span>
        </span>
      </button>
      <p className="faint" style={{ margin: 0 }}>
        Games earn points and keep your streak going, but never change when a word is due for review.
      </p>
      <div className="games">
        {(Object.keys(GAMES) as GameId[])
          .filter((id) => GAMES[id].offered?.(course) ?? true)
          .map((id) => {
            const { icon: Icon, about, needs } = GAMES[id];
            return (
              <button key={id} className="btn game-card" disabled={!ready.has(id)} onClick={() => go(`g/${id}/${course.id}`)}>
                <Icon />
                <span>
                  <span className="label">{NAMES[id]}</span>
                  <span className="sub">{ready.has(id) ? about : needs}</span>
                </span>
              </button>
            );
          })}
      </div>
    </div>
  );
}

/* ---------- Playing ---------- */

async function load(game: GameId, courseId: string): Promise<Loaded | null> {
  const course = await db.courses.get(courseId);
  if (!course) return null;
  const [all, progressArr] = await Promise.all([db.items.where('courseId').equals(courseId).toArray(), db.progress.where('courseId').equals(courseId).toArray()]);
  const progress = new Map<string, Progress>(progressArr.map((p) => [p.itemId, p]));
  const items = all.filter((i) => !progress.get(i.id)?.ignored);
  const pool = items.filter((i) => progress.get(i.id)?.planted);
  const pick = (n: number, ok: (i: Item) => boolean = () => true) => pickWords(items.filter(ok), progress, n);
  const out: Loaded = { course, progress, words: [], pool, length: [], builder: [], crossword: null };
  if (!GAMES[game].ready({ course, learned: pool, items })) return out;
  switch (game) {
    case 'pairs':
    case 'leaves':
      out.words = pick(60);
      break;
    case 'truth':
      out.words = pick(80);
      break;
    case 'length':
      out.length = lengthQuestions(pick(LENGTH_QUESTIONS * 2, lengthWord(course)), items);
      break;
    case 'spell':
      out.words = pick(SPELL_QUESTIONS, spellWord(course));
      break;
    case 'builder': {
      const real = new Set(items.map((i) => i.word.toLowerCase().normalize('NFC')));
      const compounds = findCompounds(items);
      const parts = [...new Set(compounds.flatMap((c) => c.parts))];
      out.builder = shuffle(compounds)
        .slice(0, BUILDER_QUESTIONS)
        .map((c) => builderQuestion(c, parts, real));
      break;
    }
    case 'crossword':
      out.crossword = buildCrossword(pick(40, (i) => canCross(i.word)));
      break;
  }
  return out;
}

export default function GameView({ game, courseId }: { game: GameId; courseId: string }) {
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>();
  const [result, setResult] = useState<(Result & { best: number; isBest: boolean }) | null>(null);
  const exit = `c/${courseId}/games`;
  const Play = GAMES[game].play;
  useEffect(() => {
    let live = true;
    setLoaded(undefined);
    setResult(null);
    load(game, courseId).then((l) => live && setLoaded(l));
    return () => {
      live = false;
      stopAudio();
    };
  }, [game, courseId, round]);

  const mistake = useCallback(
    (item: Item) => {
      const p = loaded?.progress.get(item.id);
      if (!p) return;
      const next = gameMistake(p);
      loaded!.progress.set(item.id, next);
      // Only the mistake fields: a sync may have moved the schedule since this game loaded.
      db.progress.update(item.id, { wrong: next.wrong, recentWrong: next.recentWrong, difficult: next.difficult });
    },
    [loaded],
  );

  const finish = useCallback(
    async (r: Result) => {
      const key = `best:${game}:${courseId}`;
      const old = await getSetting(key, 0);
      const isBest = r.score > old;
      if (isBest) await setSetting(key, r.score);
      if (r.points) await addDayStats({ points: r.points });
      setResult({ ...r, best: Math.max(old, r.score), isBest });
    },
    [game, courseId],
  );

  if (loaded === undefined) return <div className="session" />;
  if (!loaded || !(loaded.words.length || loaded.length.length || loaded.builder.length || loaded.crossword))
    return (
      <div className="shell empty">
        <h2>{loaded ? 'Not enough words for this game yet' : 'Course not found'}</h2>
        <button className="btn" onClick={() => go(loaded ? exit : '')}>
          Go back
        </button>
      </div>
    );
  if (result) return <GameResult game={game} result={result} onAgain={() => setRound((r) => r + 1)} onExit={() => go(exit)} />;
  return <Play loaded={loaded} onMistake={mistake} onFinish={finish} onExit={() => go(exit)} />;
}

function GameResult({ game, result, onAgain, onExit }: { game: GameId; result: Result & { best: number; isBest: boolean }; onAgain: () => void; onExit: () => void }) {
  return (
    <div className="shell" style={{ paddingTop: 32 }}>
      <div className="card stack" style={{ maxWidth: 620, margin: '0 auto' }}>
        <div className="faint">{NAMES[game]}</div>
        <h1>
          {result.score} {result.detail}
        </h1>
        <div className="row">
          <span className="badge sun">+{result.points} points</span>
          <span className="badge leaf">{result.isBest ? 'New best!' : `Best: ${result.best}`}</span>
        </div>
        {result.missed.length > 0 && (
          <div>
            <h3>Worth another look</h3>
            <div className="summary-list">
              {result.missed.map((i) => (
                <div key={i.id}>
                  <span style={{ fontWeight: 800 }}>{i.word}</span>
                  <span className="muted" style={{ textAlign: 'right' }}>
                    {i.definition}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="row">
          <button className="btn primary big" onClick={onAgain}>
            Play again
          </button>
          <button className="btn big" onClick={onExit}>
            Back to games
          </button>
        </div>
      </div>
    </div>
  );
}
