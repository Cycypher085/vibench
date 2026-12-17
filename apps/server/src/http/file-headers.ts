import type { StoredFile } from '../domain/files.ts';

/** Security applies both to saved bytes and to files read from a device, including new tabs. */
export function fileHeaders(file: Pick<StoredFile, 'mime' | 'name'>, cacheControl: string): Headers {
  const scripted = file.mime === 'text/html' || file.mime === 'image/svg+xml';
  const headers = new Headers({
    'Content-Type': file.mime.startsWith('text/') ? `${file.mime}; charset=utf-8` : file.mime,
    'Content-Disposition': disposition(file.name, file.mime === 'application/octet-stream' ? 'attachment' : 'inline'),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': scripted ? "sandbox allow-scripts; frame-ancestors 'self'" : 'sandbox',
    'Cache-Control': cacheControl,
  });
  if (scripted) headers.set('X-Frame-Options', 'SAMEORIGIN');
  return headers;
}

function disposition(name: string, kind: 'inline' | 'attachment'): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  if (ascii === name) return `${kind}; filename="${name}"`;
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
