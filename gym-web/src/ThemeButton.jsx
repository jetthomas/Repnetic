import { Moon, Sun } from './icons';
import { setTheme, useTheme } from './theme';

// Signed out, light or dark is this button in the corner; signed in, it's a switch in Account
export default function ThemeButton() {
  const dark = useTheme() === 'dark';
  return (
    <footer>
      <button
        type="button"
        className="theme-btn"
        aria-label="Dark mode"
        aria-pressed={dark}
        onClick={() => setTheme(dark ? 'light' : 'dark')}
      >
        {dark ? <Moon /> : <Sun />}
      </button>
    </footer>
  );
}
