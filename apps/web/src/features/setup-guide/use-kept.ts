import { useState } from 'react';

const key = (name: string) => `vibench.setup-guide.${name}`;

function read(name: string): string | null {
  try {
    return sessionStorage.getItem(key(name));
  } catch {
    return null;
  }
}

/** What the user wrote in a step, for this tab: going to another step or a reload does not lose it. */
export function useKept(name: string, initial: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => read(name));
  return [
    value ?? initial,
    (next) => {
      setValue(next);
      try {
        sessionStorage.setItem(key(name), next);
      } catch {
        // Storage is optional: the words then live as long as the page.
      }
    },
  ];
}
