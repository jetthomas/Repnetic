import { IconSwap, Moon, Sun } from './icons';
import { setTheme, useTheme } from './theme';

// Light or dark: in the top bar when signed in (NavBar), in the corner of the other pages
export function ThemeToggle({ className }) {
  const dark = useTheme() === 'dark';
  return (
    <button
      type="button"
      className={className}
      aria-label="Dark mode"
      aria-pressed={dark}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <IconSwap on={dark} onIcon={<Moon />} offIcon={<Sun />} />
    </button>
  );
}

export default function ThemeButton() {
  return (
    <footer>
      <ThemeToggle className="theme-btn" />
    </footer>
  );
}
