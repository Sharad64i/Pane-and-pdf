import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import Button from '../ui/Button';
import {
  applyTheme,
  getTheme,
  nextTheme,
  setTheme,
  THEME_KEY,
  type ThemeMode,
} from '../services/theme';

const LABELS: Record<ThemeMode, string> = { bright: 'Bright', dark: 'Dark', system: 'System' };
const ICONS = { bright: Sun, dark: Moon, system: Monitor } as const;

export default function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>(getTheme);

  // Keep the document in sync if the stored choice changed in another tab.
  useEffect(() => {
    applyTheme(mode);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== THEME_KEY) return;
      setMode(getTheme());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [mode]);

  const Icon = ICONS[mode];
  const next = nextTheme(mode);
  return (
    <Button
      size="icon"
      variant="ghost"
      onClick={() => {
        setTheme(next);
        setMode(next);
      }}
      aria-label={`Theme: ${LABELS[mode]}. Switch to ${LABELS[next]}.`}
      title={`Theme: ${LABELS[mode]} — click for ${LABELS[next]}`}
    >
      <Icon size={16} />
    </Button>
  );
}
