import { createContext, useContext } from 'react';
import type { ConnectionSignal } from '@/lib/connection-signal.ts';
import type { MenuLine } from '@/lib/tunnel/connection-notice.ts';

// What ConnectionSignals hands to the top bar and the menu. Apart from it, so that they do not
// import what it draws; outside it (a story of a part) there is nothing to say.

export const ConnectionLevelContext = createContext<ConnectionSignal['level']>('none');
export const ConnectionMenuContext = createContext<MenuLine | undefined>(undefined);

/** The colour of the top bar's edge and of the menu button's dot. */
export function useConnectionLevel(): ConnectionSignal['level'] {
  return useContext(ConnectionLevelContext);
}

/** The connection entry in the Coordinator and Signal Box menus. */
export function useConnectionMenuLine(): MenuLine | undefined {
  return useContext(ConnectionMenuContext);
}
