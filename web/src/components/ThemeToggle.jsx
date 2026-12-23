import { useSyncExternalStore } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Moon, Sun } from 'lucide-react';
import { getThemeMode, subscribeThemeMode, toggleThemeMode } from '../themeMode.js';

export default function ThemeToggle({ className }) {
  const mode = useSyncExternalStore(subscribeThemeMode, getThemeMode, getThemeMode);
  const label = mode === 'dark' ? 'Gunakan mode terang' : 'Gunakan mode gelap';

  return (
    <IconButton
      className={className}
      label={label}
      tooltip={label}
      icon={mode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      variant="ghost"
      size="sm"
      onClick={toggleThemeMode}
    />
  );
}
