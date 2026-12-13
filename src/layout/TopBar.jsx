import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FileText, Lock, Moon, Sun } from 'lucide-react';
import { APP_NAME } from '../config/app';
import { getPref, getUsage, setPref } from '../services/storage/storageService';
import { formatBytes } from '../lib/format';
import ToolsMenu from './ToolsMenu';

function StorageBadge() {
  const [u, setU] = useState(null);
  const { pathname } = useLocation();
  useEffect(() => { getUsage().then(setU); }, [pathname]);
  return <Link to="/library" className="hidden rounded-ui border border-line bg-surface px-3 py-2 text-[13px] hover:bg-surface-2 sm:block">Library{u ? ` · ${formatBytes(u.usage)} used` : ''}</Link>;
}

function applyBgMode(v) {
  const mode = v === 'dark' ? 'dark' : 'paper';
  document.documentElement.dataset.bgmode = mode;
}

function BgModeToggle() {
  const [mode, setMode] = useState('paper');
  useEffect(() => {
    getPref('annot-bg-mode', 'paper').then((v) => {
      const m = v === 'dark' ? 'dark' : 'paper';
      setMode(m);
      applyBgMode(m);
    });
  }, []);
  const set = (v) => {
    const m = v === 'dark' ? 'dark' : 'paper';
    setMode(m);
    applyBgMode(m);
    setPref('annot-bg-mode', m);
    window.dispatchEvent(new CustomEvent('pane:bgmode', { detail: m }));
  };
  return (
    <div className="flex items-center gap-1 rounded-ui border border-line p-1" aria-label="Background mode">
      <button type="button" title="Paper background" aria-label="Paper background" aria-pressed={mode === 'paper'}
        className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs ${mode === 'paper' ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-surface-2'}`}
        onClick={() => set('paper')}><Sun size={13} /><span className="hidden sm:inline">Paper</span></button>
      <button type="button" title="Dark background" aria-label="Dark background" aria-pressed={mode === 'dark'}
        className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs ${mode === 'dark' ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-surface-2'}`}
        onClick={() => set('dark')}><Moon size={13} /><span className="hidden sm:inline">Dark</span></button>
    </div>
  );
}

export default function TopBar() {
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-surface px-4 py-3 md:px-10">
      <Link to="/" className="flex items-center gap-2"><FileText className="text-brand" size={26} /><span className="font-display text-[22px] font-bold">{APP_NAME}</span></Link>
      <span className="flex-1" />
      <span className="hidden items-center gap-2 rounded-full bg-brand/10 px-3 py-1.5 text-[13px] font-medium text-brand lg:flex"><Lock size={14} /> Files never leave this device</span>
      <BgModeToggle />
      <ToolsMenu />
      <StorageBadge />
    </header>
  );
}
