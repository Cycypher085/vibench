import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import form from '../../survey/form.json' with { type: 'json' };
import { validate } from '../worker/validate.ts';

const { chromium }: typeof import('playwright') = createRequire(
  new URL('../../../apps/e2e/package.json', import.meta.url),
)('playwright');
const { notices: _notices, mail: _mail, ...withoutNotices } = form as any;
const source = (name: string) => readFileSync(new URL('../../survey/src/' + name, import.meta.url), 'utf8');

test('the published survey entry loads the application and resend form', () => {
  const html = source('index.html');
  assert.ok(html.includes('src="./survey.js?v=VERSION"'));
  assert.ok(html.includes('action="/survey/submit"'));
  assert.ok(html.includes('id="resend"'));
  assert.ok(html.includes('href="/#install"'));
});

test('survey requires consent, preserves corrections and never reports delivery or membership', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(2000);
  const requests: { path: string; body: any }[] = [];
  const replies = [400, 429, 204, 429, 503, 204, 503];
  await page.route('**/*', (route) => {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    if (pathname === '/survey') return route.fulfill({ contentType: 'text/html', body: source('index.html') });
    if (pathname === '/survey.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: 'const form = ' + JSON.stringify(withoutNotices) + ';\n' + source('page.js') + '\n' + source('status.js'),
      });
    if (request.method() !== 'POST') return route.abort();
    if (pathname === '/survey/capacity') return route.fulfill({ json: { state: 'open' } });
    requests.push({ path: pathname + search, body: request.postDataJSON() });
    const status = replies.shift();
    return route.fulfill({ status, ...(status === 400 ? { json: { fields: ['form'] } } : {}) });
  });
  page.on('pageerror', (error) => console.error('PAGE ERROR', error.message));
  await page.goto('https://survey.invalid/survey');
  const consent = page.locator('[name=consent]');
  assert.equal(await consent.count(), 1);
  assert.equal(await consent.isChecked(), false);
  const privacy = await page.innerText('form');
  for (const word of ['Cloudflare', 'Resend', '收件地址', '验证码、准入码', '排队', '删除', '成员编号', form.copy.contact.text])
    assert.ok(privacy.includes(word), word);
  for (const name of ['os', 'permission', 'sandbox'])
    await page
      .locator('input[name=' + name + ']')
      .first()
      .check();
  assert.match(privacy, /重要的服务通知/);
  assert.doesNotMatch(privacy, /Gemini CLI|Cursor|Claude Squad|Vibe Kanban|cmux|自己写的脚本|Intel/);
  await page.locator('[name=linux][value="1"]').check();
  assert.equal(await page.isVisible('#warning'), true);
  await page.locator('[name=mac][value="1"]').check();
  assert.equal(await page.isVisible('#warning'), false);
  const email = page.locator('[type=email]');
  assert.equal(await email.getAttribute('placeholder'), '用于接收邀请码');
  await email.fill('first@example.org');
  const submit = page.locator('button[type=submit]');
  await submit.click();
  assert.equal(await page.locator(':focus').getAttribute('name'), 'personal_agents');
  const choice = (name: string, value: string) => page.locator('input[name=' + name + '][value="' + value + '"]');
  await choice('personal_agents', 'other').check();
  await page.locator('[name=personal_agents_other]').fill('test');
  await choice('personal_agents', 'none').check();
  assert.equal(await page.locator('[name=personal_agents_other]').isVisible(), false);
  await choice('personal_agents', 'openclaw').check();
  assert.equal(await choice('personal_agents', 'none').isChecked(), false);
  await submit.click();
  assert.equal(await page.locator(':focus').getAttribute('name'), 'personal_agent_intent');
  await choice('personal_agent_intent', 'no').check();
  await submit.click();
  assert.equal(requests.length, 0);
  assert.equal(await consent.getAttribute('aria-invalid'), 'true');
  assert.match(
    await consent.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby')!)?.textContent ?? ''),
    /勾选/,
  );
  await consent.check();
  const click = async (button: typeof submit, pattern: RegExp) => {
    await button.click();
    await page.getByText(pattern).first().waitFor();
  };
  await click(submit, /刷新/);
  assert.deepEqual(validate(requests[0].body), []);
  assert.equal(requests[0].path, '/survey/submit');
  assert.equal(requests[0].body.version, form.version);
  assert.equal(requests[0].body.consent, true);
  const answers = requests[0].body.answers;
  assert.deepEqual(answers.tools, []);
  assert.deepEqual(answers.orchestration, []);
  assert.deepEqual(answers.personal_agents, ['openclaw']);
  assert.ok(!('personal_agents_other' in answers));
  await choice('orchestration', 'alma').check();
  await choice('orchestration', 'herdr').check();
  await click(submit, /太频繁/);
  assert.deepEqual(validate(requests[1].body), []);
  assert.deepEqual(requests[1].body.answers.orchestration, ['herdr', 'alma']);
  await choice('orchestration', 'alma').uncheck();
  await choice('orchestration', 'herdr').uncheck();
  await choice('tools', 'dsh').check();
  await choice('tools', 'ampcode').check();
  await click(submit, /已收到申请/);
  assert.match(await page.innerText('main'), /vb_.*升级到最新版/);
  assert.match(await page.innerText('main'), /first@example.org/);
  assert.deepEqual(validate(requests[2].body), []);
  assert.deepEqual(requests[2].body.answers.orchestration, []);
  assert.deepEqual(requests[2].body.answers.tools, ['dsh', 'ampcode']);
  const resend = page.locator('#resend');
  await click(resend, /太频繁/);
  await click(resend, /暂停/);
  await click(resend, /已收到重发请求/);
  assert.match(form.copy.requested.text, /vb_.*升级到最新版/);
  for (const request of requests.slice(3))
    assert.deepEqual(request, { path: '/survey/resend', body: { email: 'first@example.org' } });
  assert.doesNotMatch(await page.innerText('main'), /已发送|已投递|已登记|已兑换|已停用/);
  await page.locator('#retry').click();
  assert.equal(await consent.isChecked(), false);
  await email.fill('second@example.org');
  await consent.check();
  await click(submit, /答卷已记录/);
  assert.match(await page.innerText('main'), /暂停/);
  assert.equal(await resend.isVisible(), false);
  assert.equal(requests.at(-1)?.body.email, 'second@example.org');
  assert.deepEqual(replies, []);
  // An older cached HTML shell can pick up the new script before the user refreshes.
  await page.route('**/survey', (route) =>
    route.fulfill({ contentType: 'text/html', body: source('index.html').replace('id="consent"', 'id="old"') }),
  );
  await page.reload();
  assert.match(await page.innerText('main'), /刷新/);
});
