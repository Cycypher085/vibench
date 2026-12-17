"""把落地页的本地版跑起来给人核对，不发布。

    python3 landing-design/site/preview.py start [--at <CSS 选择器>] [--no-open]
    python3 landing-design/site/preview.py stop

start 在后台起一个只监听本机的服务，端口由系统分配，并在浏览器里打开手机宽度那一页。
--at 让手机一打开就停在改动的地方：选中的元素落在画面底部，例如 --at .recap-hint。
文件每次现读，重新生成之后刷新浏览器就是新的。
"""

import argparse
import json
import os
import signal
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

SITE = Path(__file__).resolve().parent
STATE = Path(tempfile.gettempdir()) / 'vibench-landing-preview.json'
# 调查页是发布目录里上一次生成的，没生成过就打不开
PAGES = {'/': SITE / 'index.html', '/survey': SITE.parent / 'publish/dist/survey.html'}

PHONE = """<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>手机宽度 · Vibench 落地页本地版</title>
<style>
  body { margin: 0; background: #e9eceb; color: #1d1d1d; font: 15px/1.7 -apple-system, "PingFang SC", sans-serif; }
  main { display: flex; justify-content: center; gap: 40px; padding: 24px; align-items: flex-start; }
  .phone { flex: none; width: 390px; height: min(844px, calc(100vh - 72px)); padding: 12px; border-radius: 50px; background: #1d2325; }
  iframe { display: block; width: 390px; height: 100%; border: 0; border-radius: 38px; background: #dbeae3; }
  aside { width: 260px; padding-top: 12px; }
  h1 { font-size: 20px; margin: 0 0 14px; }
  button, a { display: block; width: 100%; box-sizing: border-box; margin-bottom: 10px; padding: 10px 14px; border: 1px solid #b9c2bf; border-radius: 8px; background: #fff; font: inherit; color: inherit; text-align: left; text-decoration: none; cursor: pointer; }
  button:hover, a:hover { background: #f5f7f6; }
  [hidden] { display: none; }
</style>
<main>
  <div class="phone"><iframe title="落地页，390 像素宽"></iframe></div>
  <aside>
    <h1>手机宽度（390 像素）</h1>
    <button id="again">从改动的地方重新看</button>
    <button id="top">从页面开头看</button>
    <a href="/" target="_blank">在新标签页看桌面宽度</a>
  </aside>
</main>
<script>
  const at = new URLSearchParams(location.search).get('at');
  const f = document.querySelector('iframe'), again = document.getElementById('again');
  again.hidden = !at;
  let jump = !!at;
  f.onload = () => {
    if (!jump) return;
    const w = f.contentWindow, d = f.contentDocument, el = d.querySelector(at);
    if (!el) { again.textContent = '页面上找不到 ' + at; return; }
    w.scrollTo({ top: w.scrollY + el.getBoundingClientRect().bottom - w.innerHeight + 24, behavior: 'instant' });
  };
  const load = (j) => { jump = j; f.src = '/?' + Date.now(); };
  again.onclick = () => load(true);
  document.getElementById('top').onclick = () => load(false);
  load(jump);
</script>
</html>
"""


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split('?')[0]
        file = PAGES.get(path)
        found = path == '/phone' or (file is not None and file.is_file())
        body = PHONE.encode() if path == '/phone' else file.read_bytes() if found else '本地版没有这一页'.encode()
        self.send_response(200 if found else 404)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def running():
    """登记过、并且那个 pid 现在还是本脚本，才算在运行。"""
    if not STATE.is_file():
        return None
    state = json.loads(STATE.read_text())
    command = subprocess.run(['ps', '-o', 'command=', '-p', str(state['pid'])], capture_output=True, text=True).stdout
    return state if f'{Path(__file__).name} serve' in command else None


def start(at, show):
    state = running()
    if not state:
        # 单独一个进程组，起它的会话结束了也不受影响
        child = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), 'serve'],
            start_new_session=True,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        state = {'pid': child.pid, 'port': int(child.stdout.readline())}
        STATE.write_text(json.dumps(state))
    base = f'http://127.0.0.1:{state["port"]}'
    phone = f'{base}/phone' + (f'?at={quote(at)}' if at else '')
    print(f'手机宽度  {phone}\n桌面宽度  {base}/\n看完再关  python3 landing-design/site/preview.py stop')
    if show:
        subprocess.run(['open', '-g', phone], check=True)


def stop():
    state = running()
    if state:
        os.kill(state['pid'], signal.SIGTERM)
    STATE.unlink(missing_ok=True)
    print('已关掉' if state else '没有在运行')


def serve():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    print(server.server_port, flush=True)
    server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', choices=['start', 'stop', 'serve'])
    parser.add_argument('--at')
    parser.add_argument('--no-open', action='store_true')
    args = parser.parse_args()
    if args.action == 'start':
        start(args.at, not args.no_open)
    else:
        {'stop': stop, 'serve': serve}[args.action]()
