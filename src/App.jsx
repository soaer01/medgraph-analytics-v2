import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { loadGraph } from './lib/graph.js';
import { health } from './lib/api.js';
import Dashboard from './pages/Dashboard.jsx';
import Explorer from './pages/Explorer.jsx';
import Predictions from './pages/Predictions.jsx';
import Ask from './pages/Ask.jsx';
import Methods from './pages/Methods.jsx';
import Guide from './pages/Guide.jsx';
import Sources from './pages/Sources.jsx';
import Backdrop from './components/Backdrop.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import CommandPalette, { PaletteButton } from './components/CommandPalette.jsx';
import ShortlistDrawer from './components/Shortlist.jsx';
import { Flask, Guide as GuideMark, Intake, Lattice, Query, Rank, Readout, Sun, Moon } from './components/symbols.jsx';
import { onTheme, setTheme, theme } from './lib/theme.js';

const NAV = [
  { to: '/', end: true, label: 'Overview', Mark: Readout },
  { to: '/predictions', label: 'Repurposing', Mark: Rank },
  { to: '/explorer', label: 'Graph explorer', Mark: Lattice },
  { to: '/sources', label: 'Add to the graph', Mark: Intake },
  { to: '/ask', label: 'Ask and documents', Mark: Query },
  { to: '/guide', label: 'Guide', Mark: GuideMark },
  { to: '/methods', label: 'Methods', Mark: Flask },
];

export default function App() {
  const location = useLocation();
  const [state, setState] = useState({ phase: 'loading', progress: 0, file: '' });
  const [server, setServer] = useState(null);
  const [palette, setPalette] = useState(false);
  const navigation = useNavigationType();

  // A new page opens at its top. Going back is left to the browser, which
  // returns the reader to where they were.
  useEffect(() => {
    if (navigation !== 'POP') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname, navigation]);

  useEffect(() => {
    loadGraph((progress, file) => setState((s) => ({ ...s, progress, file })))
      .then((g) => setState({ phase: 'ready', graph: g }))
      .catch((error) => setState({ phase: 'error', error }));
    health().then(setServer);
  }, []);

  // One shortcut opens everything: a slash, or Ctrl+K for people who expect that.
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setPalette(true);
      } else if (e.key === 'Escape') {
        setPalette(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (state.phase === 'loading') {
    return (
      <div className="boot">
        <div style={{ width: 210 }}>
          <div className="bar" style={{ height: 3 }}><i style={{ width: `${state.progress * 100}%`, background: 'var(--primary)' }} /></div>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: 14 }}>Loading the knowledge graph…</p>
      </div>
    );
  }
  if (state.phase === 'error') {
    return (
      <div className="boot">
        <div style={{ maxWidth: 440 }}>
          <h1>The graph could not be loaded</h1>
          <p style={{ color: 'var(--muted)' }}>{String(state.error.message)}</p>
          <p className="note">Run <code>npm run data</code> to build the data files, then reload.</p>
        </div>
      </div>
    );
  }

  return (
    <>
    <Backdrop route={location.pathname} />
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="26" height="26" />
          <span>
            <b>MedGraph</b>
            <span>Analytics v2</span>
          </span>
        </div>
        <div style={{ padding: '0 10px 12px' }}><PaletteButton onOpen={() => setPalette(true)} /></div>
        <nav>
          {NAV.map(({ to, end, label, Mark }) => (
            <NavLink key={to} to={to} end={end}>
              <Mark size={16} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="rail-foot">
          <ThemeSwitch />
          <p style={{ margin: '10px 0 0' }}>Research tool. Not medical advice.</p>
          <p style={{ margin: '6px 0 0' }}>
            <a href="https://github.com/soaer01" target="_blank" rel="noreferrer">Source</a> · Graph ready in {state.graph.loadMs} ms
          </p>
        </div>
      </aside>

      <main className="main">
        <ErrorBoundary key={location.pathname}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/predictions" element={<Predictions />} />
            <Route path="/explorer" element={<Explorer />} />
            <Route path="/explorer/:id" element={<Explorer />} />
            {/* Documents now live beside the conversation; old links still land there. */}
            <Route path="/documents" element={<Navigate to="/ask" replace />} />
            <Route path="/ask" element={<Ask server={server} />} />
            <Route path="/sources" element={<Sources />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="/methods" element={<Methods server={server} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortlistDrawer />
    </div>
    </>
  );
}

/**
 * Light or dark, as two buttons rather than one.
 *
 * A single icon that swaps never says which state you are in or which one a
 * click brings; a pair shows the current one pressed and the other as the
 * offer. Set once here, read everywhere from one attribute on the document.
 */
function ThemeSwitch() {
  const [mode, setMode] = useState(theme);
  useEffect(() => onTheme(setMode), []);
  const pick = (next) => { setTheme(next); setMode(next); };
  return (
    <div className="theme-switch" role="group" aria-label="Page theme">
      <button aria-pressed={mode === 'light'} aria-label="Light theme" title="Light" onClick={() => pick('light')}>
        <Sun />
      </button>
      <button aria-pressed={mode === 'dark'} aria-label="Dark theme" title="Dark" onClick={() => pick('dark')}>
        <Moon />
      </button>
    </div>
  );
}
