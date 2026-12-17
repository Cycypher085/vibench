import { createContext, useContext } from 'react';
import { paths, v1 } from './paths.ts';

export const Interface = createContext<'coordinator' | 'signal-box'>('coordinator');

export function useInterfacePaths() {
  return useContext(Interface) === 'signal-box' ? v1 : paths;
}
