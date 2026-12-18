import { createRoot } from 'react-dom/client';
import type { PublicReport, InternalReport } from '@vibench/work-report/public.ts';
import { card } from '../draw.ts';
import { buildModel } from '../model.ts';
import { svgToPng } from './files.ts';
import { WorkReport } from '../WorkReport.tsx';
import './page.css';

// Standalone export. The CLI reads the finished canvas PNG from the serialized DOM.
async function draw(data: PublicReport | InternalReport, pub: boolean, tall: boolean) {
  const { svg, w, h } = card(buildModel({ ...data, pub }), tall);
  const png = await svgToPng(svg, w, h);
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.id = 'report-png';
    image.src = String(reader.result);
    root.append(image);
  };
  reader.onerror = failed;
  reader.readAsDataURL(png);
}

function failed() {
  root.dataset.card = 'error';
  root.textContent = '图片生成失败';
}

const data = JSON.parse(document.querySelector('script[type="application/json"]')?.textContent ?? 'null') as
  | PublicReport
  | InternalReport
  | null;
const root = document.getElementById('root')!;
if (data) {
  document.title = `${data.report.title} · 工作报告`;
  const pub = !('internal' in data && data.internal);
  const which = new URLSearchParams(location.hash.slice(1)).get('card');
  if (which === 'wide' || which === 'tall') void draw(data, pub, which === 'tall').catch(failed);
  else
    createRoot(root).render(
      <main className="wr-export">
        <WorkReport report={data.report} commits={data.commits} pub={pub} timeZone={data.timeZone} />
      </main>,
    );
} else root.textContent = '这个文件里没有报告的数据';
