import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { connect, disconnect, getConfig, getSyncState, onSyncState, pairingLink, syncNow, type SyncState } from '../sync';
import { go, query } from '../hooks';
import { Page } from './Layout';

export function useSyncState(): SyncState {
  const [s, setS] = useState(getSyncState());
  useEffect(() => {
    const off = onSyncState(setS);
    return () => {
      off();
    };
  }, []);
  return s;
}

function ago(t?: number) {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return new Date(t).toLocaleDateString();
}

export function SyncBadge() {
  const s = useSyncState();
  if (s.status === 'off') return null;
  const label = s.status === 'syncing' ? 'Syncing…' : s.status === 'error' ? 'Not synced' : 'Synced';
  const color = s.status === 'error' ? 'var(--bad)' : s.status === 'syncing' ? 'var(--water)' : 'var(--leaf)';
  return (
    <a className="pill hide-sm" href="#/" title={s.status === 'error' ? s.message : s.status === 'syncing' ? s.detail ?? 'Syncing' : `Last synced ${ago(s.lastSync)}`} style={{ textDecoration: 'none' }}>
      <span style={{ width: 8, height: 8, borderRadius: 99, background: color, display: 'inline-block' }} />
      {label}
    </a>
  );
}

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [text]);
  return <div style={{ width: 180, height: 180, background: '#fff', borderRadius: 12, padding: 6 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function SyncPanel() {
  const s = useSyncState();
  const [key, setKey] = useState('');
  const [server, setServer] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [showPair, setShowPair] = useState(false);
  const [copied, setCopied] = useState(false);
  const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

  const doConnect = async () => {
    setBusy(true);
    setErr('');
    try {
      await connect(key, server.trim());
      setKey('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (s.status === 'off' || !getConfig()) {
    return (
      <div className="stack">
        <h3>Sync between devices</h3>
        <p className="faint" style={{ margin: 0 }}>
          Keep courses, audio and progress the same on your Mac and phone. On a device that's already connected, open this panel and scan the
          QR code, or paste the sync key here.
        </p>
        {local && (
          <label className="field">
            Sync server address
            <input className="input" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://seedling.example.workers.dev" />
          </label>
        )}
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Sync key" aria-label="Sync key" />
          <button className="btn primary" disabled={busy || !key.trim() || (local && !server.trim())} onClick={doConnect}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
        {err && <div className="error">{err}</div>}
      </div>
    );
  }

  const link = pairingLink();
  return (
    <div className="stack">
      <h3>Sync between devices</h3>
      <div className="row">
        <span className="faint" style={{ flex: 1, minWidth: 200 }}>
          {s.status === 'syncing'
            ? s.detail ?? 'Syncing…'
            : s.status === 'error'
              ? s.message
              : `Synced ${ago(s.lastSync)}. Changes upload automatically.`}
        </span>
        <button className="btn small" disabled={s.status === 'syncing'} onClick={() => syncNow()}>
          Sync now
        </button>
        <button className="btn small" onClick={() => setShowPair((v) => !v)}>
          {showPair ? 'Hide' : 'Connect another device'}
        </button>
      </div>
      {showPair && (
        <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
          <Qr text={link} />
          <div className="stack" style={{ flex: 1, minWidth: 220, gap: 10 }}>
            <div className="faint">
              Scan this with your phone's camera, or open the link on the other device. It holds your sync key, so only share it with
              yourself.
            </div>
            <div>
              <button
                className="btn small"
                onClick={() =>
                  navigator.clipboard?.writeText(link).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  })
                }
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <div className="faint">
              Then add it to the home screen: in Safari tap Share → <b>Add to Home Screen</b>; in Chrome tap ⋮ → <b>Install app</b>.
            </div>
          </div>
        </div>
      )}
      <div>
        <button
          className="btn small ghost danger"
          onClick={() => {
            if (confirm('Stop syncing on this device? Your courses stay here; they just stop updating from the other devices.')) disconnect();
          }}
        >
          Disconnect this device
        </button>
      </div>
    </div>
  );
}

/** #/connect?key=... — opened from the pairing QR code / link. */
export function ConnectView() {
  const [msg, setMsg] = useState('Connecting…');
  const [failed, setFailed] = useState(false);
  const [key] = useState(() => query('key'));
  useEffect(() => {
    // Drop the key from the address bar and history right away.
    history.replaceState(null, '', '#/connect');
    if (!key) {
      setMsg('This link has no sync key in it.');
      setFailed(true);
      return;
    }
    connect(key)
      .then(() => go(''))
      .catch((e: Error) => {
        setMsg(e.message);
        setFailed(true);
      });
    const off = onSyncState((s) => s.status === 'syncing' && s.detail && setMsg(s.detail));
    return () => {
      off();
    };
  }, [key]);
  return (
    <Page>
      <div className="card stack" style={{ maxWidth: 520, margin: '24px auto' }}>
        <h1>{failed ? "Couldn't connect" : 'Setting up sync'}</h1>
        <p className="muted">{msg}</p>
        {failed && (
          <a className="btn" href="#/">
            Go to the app
          </a>
        )}
      </div>
    </Page>
  );
}
