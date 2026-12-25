import { expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probeManifest } from '../build/web-build.ts';
import { companionIcons } from '../build/companion-icons.ts';

it('serves the same opaque installer file at the declared and fallback paths, and publishes fresh manifest URLs', () => {
  const out = mkdtempSync(join(tmpdir(), 'home-icons-'));
  const source = join(import.meta.dirname, '../public');
  try {
    const probe = probeManifest(JSON.parse(readFileSync(join(source, 'manifest.webmanifest'), 'utf8')));
    writeFileSync(join(out, 'probe.webmanifest'), JSON.stringify(probe));
    for (const file of ['icons', 'manifest.webmanifest'])
      cpSync(join(source, file), join(out, file), { recursive: true });
    cpSync(join(import.meta.dirname, '../index.html'), join(out, 'index.html'));
    companionIcons(out, 'Companion', join(source, 'icons'));
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-180x180.png"');
    const expected = readFileSync(join(source, 'icons/apple-touch-icon.png'));
    for (const path of [
      'apple-touch-icon.png',
      'apple-touch-icon-180x180.png',
      'apple-touch-icon-precomposed.png',
      'icons/companion-apple-touch-icon.png',
    ])
      expect(readFileSync(join(out, path)).equals(expected)).toBe(true);
    for (const manifest of ['manifest.webmanifest', 'probe.webmanifest']) {
      const { icons } = JSON.parse(readFileSync(join(out, manifest), 'utf8'));
      expect(icons.length).toBe(3);
      for (const icon of icons) {
        expect(icon.src).toMatch(/^\/icons\/companion-home-/);
        const png = readFileSync(join(out, icon.src));
        expect(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20)).toBe(icon.sizes);
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
