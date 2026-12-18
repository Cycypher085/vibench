import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicReport } from '@vibench/work-report/public.ts';
import { type ExportFile, makeExportFiles } from './files.ts';
import './export.css';

// 导出公开版 (kb/plans/2026-12-17-work-report「7. 准备公开」第 4 条): one click makes the three files, listed
// together, each with its thumbnail and its own 下载; nothing downloads by itself (a browser may stop the
// second and third). Vibench uploads none of them. Data in, files out: the page says where the template is.

export type ExportState =
  | { state: 'idle' }
  | { state: 'making' }
  | { state: 'done'; files: ExportFile[]; pub: PublicReport }
  | { state: 'failed'; reason: string };

/** Makes the files from the public data; `loadTemplate` reads the web page's template. */
export function useExport(loadTemplate: () => Promise<string>) {
  const [state, setState] = useState<ExportState>({ state: 'idle' });
  const run = useRef(0);
  const start = useCallback(
    (pub: PublicReport) => {
      const id = ++run.current;
      setState({ state: 'making' });
      loadTemplate()
        .then((template) => makeExportFiles(pub, template))
        .then(
          (files) => id === run.current && setState({ state: 'done', files, pub }),
          (error: Error) => id === run.current && setState({ state: 'failed', reason: error.message || '出了错' }),
        );
    },
    [loadTemplate],
  );
  const reset = useCallback(() => {
    run.current++;
    setState({ state: 'idle' });
  }, []);
  return { state, start, reset };
}

const ABOUT: Record<ExportFile['kind'], string> = {
  page: '网页，断网也能打开。先是这张图，点进去是回放',
  wide: '横版图，1600 × 900，适合一般的社交媒体',
  tall: '竖版图，1080 × 1440，适合小红书这类竖图的平台',
};

/** When the exported content stops: the public data's end, already in the author's local time. */
function stopsAt(pub: PublicReport) {
  const at = new Date(pub.report.endedAt ?? pub.report.asOf);
  return `${at.getUTCMonth() + 1} 月 ${at.getUTCDate()} 日 ${at.toISOString().slice(11, 16)}`;
}

/** The three files made, each to download on its own. */
export function ExportFiles({ files, pub, onBack }: { files: ExportFile[]; pub: PublicReport; onBack: () => void }) {
  // Made and let go in the effect, so that StrictMode's second run gets live addresses.
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f.blob));
    setUrls(made);
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  return (
    <div className="wr-files">
      <h2>导出好了，三个文件都在这里</h2>
      <p>要哪个下载哪个。Vibench 没有上传它们，放到哪里由你决定</p>
      <ul>
        {files.map((file, i) => (
          <li key={file.kind}>
            {file.kind === 'page' ? (
              <span className="thumb" aria-hidden dangerouslySetInnerHTML={{ __html: file.svg }} />
            ) : (
              <img className="thumb" src={urls[i]} alt="" />
            )}
            <span className="about">
              <b>{file.name}</b>
              <small>{ABOUT[file.kind]}</small>
            </span>
            <a className="btn" href={urls[i]} download={file.name} aria-label={`下载 ${file.name}`}>
              下载
            </a>
          </li>
        ))}
      </ul>
      <p>内容停在 {stopsAt(pub)}。之后的工作不会加进去，要新的就再导出一次。</p>
      <div className="foot">
        <button type="button" className="btn" onClick={onBack}>
          回去改标题
        </button>
      </div>
    </div>
  );
}
