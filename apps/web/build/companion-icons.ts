import { lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Trusted public artwork only. Do not copy a directory, a source SVG or metadata from a private project.
const icons = [
  ['apple-touch-icon', 180],
  ['icon-192', 192],
  ['icon-512', 512],
  ['icon-maskable-512', 512],
] as const;

export function companionIcons(out: string, name: string, source: string | undefined) {
  if (!source) throw new Error('Set VIBENCH_COMPANION_ICONS for the branded companion build');
  for (const [stem, side] of icons) {
    const file = path.join(source, stem + '.png');
    if (!lstatSync(file).isFile()) throw new Error('Expected a PNG file');
    const b = readFileSync(file);
    if (
      b.length > 512 * 1024 ||
      b.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      b.readUInt32BE(16) !== side ||
      b.readUInt32BE(20) !== side
    )
      throw new Error('Invalid icon: ' + stem);
    const dest = path.join(out, 'icons', stem + '.png');
    if (stem === 'apple-touch-icon') {
      // The installer can fetch the icon separately from the open Safari page.
      // Serve real PNGs at the conventional roots too, never the SPA fallback HTML.
      for (const filename of [
        'apple-touch-icon.png',
        'apple-touch-icon-180x180.png',
        'apple-touch-icon-precomposed.png',
      ])
        writeFileSync(path.join(out, filename), b);
      writeFileSync(path.join(out, 'icons', 'companion-apple-touch-icon.png'), b);
    } else {
      writeFileSync(path.join(out, 'icons', 'companion-home-' + stem + '.png'), b);
    }
    unlinkSync(dest);
  }
  unlinkSync(path.join(out, 'icons/favicon.svg'));
  const page = path.join(out, 'index.html');
  const html = readFileSync(page, 'utf8')
    .replace(
      '</head>',
      '<style>html:has(.vb-boot),.vb-boot{background:#17142b!important;color:#ffda91!important}.vb-boot img{border-radius:14px;width:58px;height:58px}</style></head>',
    )
    .replace(
      '<div class="vb-boot" role="status">',
      '<div class="vb-boot" role="status"><img alt="" src="/icons/companion-apple-touch-icon.png"><strong>' +
        name +
        '</strong>',
    )
    .replace('<title>Vibench</title>', '<title>' + name + '</title>')
    .replace(
      'name="apple-mobile-web-app-title" content="Vibench"',
      'name="apple-mobile-web-app-title" content="' + name + '"',
    )
    .replace(
      'rel="apple-touch-icon" href="/icons/apple-touch-icon.png"',
      'rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-180x180.png"',
    )
    .replace('/icons/favicon.svg" type="image/svg+xml"', '/icons/companion-home-icon-192.png" type="image/png"')
    .replace('name="theme-color" content="#ffffff"', 'name="theme-color" content="#17142b"');
  if (
    !html.includes('<title>' + name + '</title>') ||
    html.includes('content="Vibench"') ||
    !html.includes('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon-180x180.png"') ||
    !html.includes('href="/icons/companion-home-icon-192.png"') ||
    html.includes('favicon.svg')
  )
    throw new Error('Companion shell markup mismatch');
  writeFileSync(page, html);
  for (const file of ['manifest.webmanifest', 'probe.webmanifest']) {
    const dest = path.join(out, file);
    const m = JSON.parse(readFileSync(dest, 'utf8'));
    m.name = m.short_name = file.startsWith('probe') ? name + ' 探测' : name;
    m.theme_color = m.background_color = '#17142b';
    for (const icon of m.icons) icon.src = icon.src.replace('/icons/', '/icons/companion-home-');
    writeFileSync(dest, JSON.stringify(m, null, 2) + '\n');
  }
}
