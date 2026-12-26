import { useRoute } from './hooks';
import Home from './components/Home';
import CourseView from './components/CourseView';
import LevelView from './components/LevelView';
import Editor from './components/Editor';
import ImportView from './components/ImportView';
import NewCourse from './components/NewCourse';
import SessionView from './components/SessionView';
import type { Mode } from './session';
import { ConnectView } from './components/SyncPanel';

export default function App() {
  const r = useRoute();
  const [a, b, c, d] = r;

  if (a === 's' && b && c) return <SessionView key={r.join('/')} mode={b as Mode} courseId={c} levelId={d} />;
  if (a === 'import') return <ImportView />;
  if (a === 'connect') return <ConnectView />;
  if (a === 'new') return <NewCourse />;
  if (a === 'c' && b) {
    if (c === 'l' && d) return <LevelView courseId={b} levelId={d} />;
    if (c === 'edit') return <Editor courseId={b} />;
    return <CourseView courseId={b} tab={c === 'settings' ? 'settings' : 'levels'} />;
  }
  return <Home />;
}
