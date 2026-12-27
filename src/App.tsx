import { useRoute } from './hooks';
import Home from './components/Home';
import CourseView from './components/CourseView';
import LevelView from './components/LevelView';
import Editor from './components/Editor';
import ImportView from './components/ImportView';
import NewCourse from './components/NewCourse';
import SessionView from './components/SessionView';
import GameView from './components/GameView';
import Garden from './components/Garden';
import { GAME_IDS, type GameId } from './games';
import type { Mode } from './session';
import { ConnectView } from './components/SyncPanel';

export default function App() {
  const r = useRoute();
  const [a, b, c, d] = r;

  if (a === 's' && b && c) return <SessionView key={r.join('/')} mode={b as Mode} courseId={c} levelId={d} />;
  if (a === 'g' && GAME_IDS.includes(b as GameId) && c) return <GameView key={r.join('/')} game={b as GameId} courseId={c} />;
  if (a === 'import') return <ImportView />;
  if (a === 'connect') return <ConnectView />;
  if (a === 'new') return <NewCourse />;
  if (a === 'c' && b) {
    if (c === 'l' && d) return <LevelView courseId={b} levelId={d} />;
    if (c === 'garden') return <Garden courseId={b} />;
    if (c === 'edit') return <Editor courseId={b} />;
    return <CourseView courseId={b} tab={c === 'settings' || c === 'games' ? c : 'levels'} />;
  }
  return <Home />;
}
