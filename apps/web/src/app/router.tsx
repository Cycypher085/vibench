import { createBrowserRouter } from 'react-router';
import { routes } from './routes.tsx';
import { routerRef } from './runtime.ts';

export const router = createBrowserRouter(routes);

routerRef.current = router;
