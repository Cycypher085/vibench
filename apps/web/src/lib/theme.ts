// The theme the user picked in the menu, kept in this browser only: a phone and a computer each
// keep their own. The storage may be missing or refuse to be read (a private window, blocked site
// data): the choice is then auto, a pick holds until the page is reloaded, and nothing is thrown.
// index.html repeats the reading in a few lines of its own, so that the first frame is already
// in the picked theme: change the key or the values there too.

export type ThemeChoice = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'vibench.theme.v1';

/** The colour of the browser's chrome (the address bar, the phone's status bar) in each theme: the panel's enamel. */
export const THEME_COLOR: Record<Theme, string> = { light: '#dce8e3', dark: '#121a1e' };
/** Every page of the Coordinator interface (coordinator.css --bg). */
export const WORK_THEME_COLOR: Record<Theme, string> = { light: '#ffffff', dark: '#1b1b1b' };

/**
 * The palette a page is drawn in: Signal Box (/v1) keeps the enamel, every other page is in the
 * Coordinator's neutral greys (`<html data-palette>`, index.css). The layouts set it once the page is
 * known; index.html works it out from the address for the first frame (the same pattern: change
 * both), counting the old bookmarks that lead into /v1 (app/legacy-routes.ts) as Signal Box.
 */
export type Palette = 'coordinator' | 'signal-box';
const SIGNAL_BOX_PATH =
  /^\/(v1|home|herdr|prompts|agents|appearance|issues|workbench)(\/|$)|^\/projects\/[^/]+\/(board|issues)(\/|$)/i;

export function paletteAt(pathname: string): Palette {
  return SIGNAL_BOX_PATH.test(pathname) ? 'signal-box' : 'coordinator';
}

/** The browser's chrome over a page of this palette. */
export function chromeColor(palette: Palette, theme: Theme): string {
  return (palette === 'coordinator' ? WORK_THEME_COLOR : THEME_COLOR)[theme];
}

export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

const CHOICES: readonly string[] = ['auto', 'light', 'dark'] satisfies ThemeChoice[];

export function readThemeChoice(storage: () => ThemeStorage | undefined = browserStorage): ThemeChoice {
  let held: string | null | undefined;
  try {
    held = storage()?.getItem(THEME_KEY);
  } catch {
    return 'auto';
  }
  return held && CHOICES.includes(held) ? (held as ThemeChoice) : 'auto';
}

export function saveThemeChoice(choice: ThemeChoice, storage: () => ThemeStorage | undefined = browserStorage): void {
  try {
    storage()?.setItem(THEME_KEY, choice);
  } catch {
    // Not kept this time; the page keeps the theme until it is reloaded.
  }
}

/** Auto follows the system; light and dark hold whatever the system says. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  if (choice === 'auto') return systemDark ? 'dark' : 'light';
  return choice;
}

/** The browser's localStorage, when the browser lets the page have it. */
function browserStorage(): ThemeStorage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}
