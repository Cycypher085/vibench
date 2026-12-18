import type { PublicReport } from '@vibench/work-report/public.ts';
import { card } from '../draw.ts';
import { buildModel } from '../model.ts';
import { fillTemplate } from '@vibench/work-report/template.ts';
import { fileBase } from '@vibench/work-report/files.ts';

// The three exported files (kb/plans/2026-12-17-work-report「7. 准备公开」第 4 条,「8. 导出的是什么」), all from
// the public data and nothing else: the web page (the template with the data in it) and the chart, wide
// (1600 × 900) and tall (1080 × 1440), drawn from the same model so the two say the same.

export interface ExportFile {
  kind: 'page' | 'wide' | 'tall';
  name: string;
  blob: Blob;
  /** What the thumbnail shows: the chart's SVG. */
  svg: string;
}

/** The chart, wide and tall, as the export draws it: the public model, nothing else. */
export function exportCards(pub: PublicReport) {
  const model = buildModel({ report: pub.report, commits: pub.commits, pub: true, timeZone: pub.timeZone });
  return { model, wide: card(model, false), tall: card(model, true) };
}

/** An SVG drawn to a canvas of its own size, as PNG. The fonts are the system's, waited for first. */
export async function svgToPng(svg: string, width: number, height: number): Promise<Blob> {
  await document.fonts.ready;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器画不了图');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('浏览器没能生成图片'))), 'image/png'),
  );
}

/** The three files, made now from the public data and the page's template. */
export async function makeExportFiles(pub: PublicReport, template: string): Promise<ExportFile[]> {
  const page = fillTemplate(template, pub);
  const { wide, tall } = exportCards(pub);
  const base = fileBase(pub.report.title);
  const [widePng, tallPng] = [await svgToPng(wide.svg, wide.w, wide.h), await svgToPng(tall.svg, tall.w, tall.h)];
  return [
    { kind: 'page', name: `${base}.html`, blob: new Blob([page], { type: 'text/html' }), svg: wide.svg },
    { kind: 'wide', name: `${base} 横版.png`, blob: widePng, svg: wide.svg },
    { kind: 'tall', name: `${base} 竖版.png`, blob: tallPng, svg: tall.svg },
  ];
}
