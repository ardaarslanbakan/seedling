import type { ReactNode } from 'react';
import { useToday } from '../hooks';
import { Flame, Logo } from './icons';
import { SyncBadge } from './SyncPanel';

export function TopBar({ children }: { children?: ReactNode }) {
  const today = useToday();
  return (
    <header className="topbar">
      <a className="brand" href="#/">
        <Logo />
        <span className="hide-sm">Seedling</span>
      </a>
      {children}
      <div className="spacer" />
      <SyncBadge />
      {today && (
        <>
          <span className="pill" title="Day streak">
            <Flame style={{ color: today.streak ? 'var(--sun)' : 'var(--ink-3)' }} />
            {today.streak}
          </span>
          <span className="pill" title="Points today / daily goal">
            {today.points} / {today.goal}
          </span>
        </>
      )}
    </header>
  );
}

export function Page({ children, nav }: { children: ReactNode; nav?: ReactNode }) {
  return (
    <div className="shell">
      <TopBar>{nav}</TopBar>
      {children}
    </div>
  );
}
