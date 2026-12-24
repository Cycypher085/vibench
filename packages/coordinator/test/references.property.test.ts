import { expect, it } from '@vibench/test-kit';
import { localReferences } from '../src/files/references.ts';
import { fc } from './support/property.ts';

it('keeps first occurrence order across markup, CSS and Markdown', () => {
  expect(
    localReferences(
      'report.md',
      `
    ![a](a%20b.png?v#x "title") <video poster='p.png' src=v.mp4>
    <style>@import "s.css"; x{background:url(a%20b.png)}</style>
    [details](<d e.md>) <img srcset="data:image/png;base64,AAAA 1x, big.png 2x">
    [more]: more.md
  `,
    ),
  ).toEqual(['a b.png', 'p.png', 'v.mp4', 's.css', 'd e.md', 'big.png', 'more.md']);
  expect(localReferences('a.css', '@import url("a.css"); @import "b.css"; url(./c%25+1)')).toEqual([
    'a.css',
    'b.css',
    './c%+1',
  ]);
  expect(localReferences('a.html', '<!-- <img src="x"> --><a data-href="y" href="#top">')).toEqual([]);
  expect(localReferences('a.md', '`![example](x.png)`\n```html\n<img src="y">\n```\n[real](z.md)')).toEqual(['z.md']);
});

it('finds only relative targets in each supported position', () => {
  const paths = fc.array(fc.tuple(fc.constantFrom('../', './', '图/', ''), fc.nat()), { minLength: 1 });
  fc.assert(
    fc.property(paths, (items) => {
      const expected = [...new Set(items.map(([base, n]) => base + n + '.png'))];
      const urls = expected.flatMap((p) => [
        encodeURI(p) + '?v=2#id',
        'https://x/' + p,
        '//' + p,
        'data:image/png;base64,AAAA',
        '/' + p,
        '%2F' + p,
        'file:///' + p,
      ]);
      for (const pattern of [
        '<img src="$">',
        '<a href=$>',
        '<img srcset="$ 2x">',
        '<video poster="$">',
        '<i style="background:url($)">',
        '<style>x{background:url($)}</style>',
        '[doc]($)',
        '![image]($)',
      ]) {
        const body = urls.map((url) => pattern.replace('$', url)).join('\n');
        expect(localReferences('a.md', body)).toEqual(expected);
        if (pattern.startsWith('<')) expect(localReferences('a.HTML', body)).toEqual(expected);
      }
    }),
  );
});
