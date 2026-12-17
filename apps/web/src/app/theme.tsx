import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';
import { useMediaQuery } from '@/components/use-media-query.ts';
import {
  readThemeChoice,
  resolveTheme,
  saveThemeChoice,
  THEME_COLOR,
  type ThemeChoice,
  WORK_THEME_COLOR,
} from '@/lib/theme.ts';

const SYSTEM_DARK = '(prefers-color-scheme: dark)';

const ThemeContext = createContext<{ choice: ThemeChoice; setChoice: (choice: ThemeChoice) => void } | null>(null);
const WorkPageContext = createContext<(active: boolean) => void>(() => {});

/**
 * The theme of the whole app, the login page's too. The CSS reads only `<html data-theme>`: auto is
 * worked out here into light or dark, and follows the system while it is picked. The first frame
 * already has it from the script in index.html; this keeps it up to date from then on.
 * `initial` stands in for what this browser kept (Storybook's theme global).
 */
export function ThemeProvider({ initial, children }: { initial?: ThemeChoice; children: ReactNode }) {
  const [choice, setShown] = useState(() => initial ?? readThemeChoice());
  const theme = resolveTheme(choice, useMediaQuery(SYSTEM_DARK));
  const [workPage, setWorkPage] = useState(false);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useLayoutEffect(() => showThemeColor((workPage ? WORK_THEME_COLOR : THEME_COLOR)[theme]), [theme, workPage]);
  const setChoice = (next: ThemeChoice) => {
    saveThemeChoice(next);
    setShown(next);
  };
  return (
    <ThemeContext value={{ choice, setChoice }}>
      <WorkPageContext value={setWorkPage}>{children}</WorkPageContext>
    </ThemeContext>
  );
}

/** The frame knows which palette is on screen even when the same URL changes layout on resize. */
export function useWorkPageColor() {
  const setWorkPage = useContext(WorkPageContext);
  useLayoutEffect(() => {
    setWorkPage(true);
    return () => setWorkPage(false);
  }, [setWorkPage]);
}

/** The theme picked in the menu, and picking another: it is kept in this browser and shown at once. */
export function useTheme() {
  const held = useContext(ThemeContext);
  if (!held) throw new Error('useTheme outside ThemeProvider');
  return held;
}

function showThemeColor(color: string) {
  let chrome = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!chrome) {
    chrome = document.createElement('meta');
    chrome.name = 'theme-color';
    document.head.append(chrome);
  }
  chrome.content = color;
}
