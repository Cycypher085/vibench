"""Build only the public files."""

import json
import shutil
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
site = here.parent / 'site'
survey = here.parent / 'survey'
src = survey / 'src'
sys.path.insert(0, str(site))
from build import fonts_css, strip_css

home = (site / 'index.html').read_text()
if 'href="/survey"' not in home or 'id="install"' not in home:
    sys.exit('Rebuild site/index.html with /survey and #install')
form = json.loads((survey / 'form.json').read_text())
html = (src / 'index.html').read_text()
css = fonts_css() + strip_css((site / 'src/kit.css').read_text() + '\n' + (src / 'page.css').read_text())
js = 'const form = ' + json.dumps(form, ensure_ascii=False) + ';\n' + (src / 'page.js').read_text()
dist = here / 'dist'
if dist.exists():
    shutil.rmtree(dist)
dist.mkdir()
(dist / 'index.html').write_text(home)
(dist / 'survey.html').write_text(html.replace('NOSCRIPT', form['copy']['noscript']['text']))
(dist / 'survey.css').write_text(css)
(dist / 'survey.js').write_text(js)
(dist / '404.html').write_text('<title>404</title>404')
for name in ['_headers', '_redirects']:
    shutil.copyfile(here / name, dist / name)
