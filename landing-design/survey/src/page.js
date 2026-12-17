const start = performance.now();
const $ = (selector) => document.querySelector(selector);
const text = (id) => form.copy[id].text;
const page = $('form');
const button = $('button');
const alertBox = $('[role=alert]');
function add(parent, tag, content = '') {
  const el = document.createElement(tag);
  el.textContent = content;
  parent.append(el);
  return el;
}
function option(parent, name, value, title, type) {
  const label = add(parent, 'label');
  const input = add(label, 'input');
  Object.assign(input, { type, name, value, checked: value === '0' });
  label.append(title);
  return input;
}
function counts(group, q) {
  for (const [id, title] of Object.entries(q.options)) {
    const row = add(group, 'div');
    row.className = 'row';
    add(row, 'span', title);
    for (const n of form.counts) option(row, id, n, n, 'radio').setAttribute('aria-label', title + ' ' + n);
  }
  const hint = add(group, 'p', text('warning'));
  hint.id = 'warning';
  hint.hidden = true;
  group.onchange = () => {
    hint.hidden = page.elements['mac-arm'].value !== '0';
  };
}
function choices(group, id, q) {
  const grid = add(group, 'div');
  grid.className = 'grid';
  const multi = q.type === 'multi';
  for (const [value, label] of Object.entries(q.options)) option(grid, id, value, label, multi ? 'checkbox' : 'radio');
  if (!multi) return;
  const extra = add(group, 'input');
  Object.assign(extra, {
    type: 'text',
    name: id + '_other',
    hidden: true,
    placeholder: text('other'),
    maxLength: form.otherMax,
  });
  extra.setAttribute('aria-label', q.title + text('other'));
  grid.onchange = ({ target }) => {
    if (target.checked)
      for (const input of grid.querySelectorAll('input')) {
        if ((target.value === 'none') !== (input.value === 'none')) input.checked = false;
      }
    extra.hidden = !grid.querySelector('[value=other]').checked;
  };
}
function question(id, title, info) {
  const group = add($('#questions'), 'fieldset');
  group.id = id;
  const legend = add(group, 'legend', title);
  if (info) add(legend, 'small', text(info));
  add(group, 'p').className = 'error';
  group.oninput = () => (group.querySelector('.error').textContent = '');
  return group;
}
function render() {
  document.title = text('title') + ' · Vibench';
  $('h1').textContent = text('title');
  $('#intro').textContent = text('intro');
  for (const [id, q] of Object.entries(form.questions)) {
    const group = question(id, q.title, q.type === 'single' ? null : q.type);
    if (q.type === 'counts') counts(group, q);
    else choices(group, id, q);
  }
  const note = add(question('message', text('message'), 'optional'), 'textarea');
  Object.assign(note, { name: 'message', maxLength: form.messageMax, rows: 3 });
  note.setAttribute('aria-label', text('message'));
  const email = add(question('email', text('email')), 'input');
  Object.assign(email, { name: 'email', type: 'email', required: true, autocomplete: 'email', maxLength: 254 });
  email.setAttribute('aria-label', text('email'));
  email.setAttribute('aria-describedby', 'consent');
  $('#consent').textContent = text('consent');
  $('#privacy').textContent = text('privacy') + ' ';
  add($('#privacy'), 'a', text('contact')).href = 'mailto:' + text('contact');
  button.textContent = text('submit');
  page.hidden = false;
}
function read() {
  const data = new FormData(page);
  const answers = { message: data.get('message') };
  const missing = [];
  for (const [id, q] of Object.entries(form.questions)) {
    if (q.type === 'counts') {
      const rows = Object.keys(q.options).map((k) => [k, data.get(k)]);
      answers[id] = Object.fromEntries(rows);
      if (!rows.some(([, n]) => n !== '0')) missing.push(id);
    } else {
      const values = data.getAll(id);
      if (!values.length && q.required) missing.push(id);
      answers[id] = q.type === 'multi' ? values : values[0];
      if (q.type === 'multi' && values.includes('other')) answers[id + '_other'] = data.get(id + '_other');
    }
  }
  const email = data.get('email').trim();
  if (!$('input[type=email]').validity.valid || !/@[^@]+\./.test(email)) missing.push('email');
  return {
    missing,
    body: {
      version: form.version,
      email,
      answers,
      website: data.get('website'),
      elapsed_ms: Math.floor(performance.now() - start),
    },
  };
}
function errors(fields) {
  let first;
  for (const group of page.querySelectorAll('fieldset')) {
    const invalid = fields.includes(group.id);
    group.querySelector('.error').textContent = invalid
      ? text(group.id === 'email' ? 'badEmail' : group.id === 'machines' ? 'counts' : 'missing')
      : '';
    if (invalid) first ??= group;
  }
  if (!first) {
    alertBox.textContent = text('failed');
    return;
  }
  first.querySelector('input,textarea').focus({ preventScroll: true });
  first.scrollIntoView({ block: 'start' });
}
function success(email) {
  page.hidden = true;
  $('h1').textContent = text('success');
  $('#intro').textContent = text('sent').replace('{email}', () => email);
  $('section').hidden = false;
  $('#retry').textContent = text('retry');
  $('#back').textContent = text('back');
  $('h1').focus();
  window.scrollTo(0, 0);
}
page.onsubmit = async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  alertBox.textContent = '';
  const { missing, body } = read();
  if (missing.length) return errors(missing);
  button.disabled = true;
  button.textContent = text('pending');
  try {
    const response = await fetch('/survey/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) success(body.email);
    else if (response.status === 400) errors((await response.json()).fields);
    else alertBox.textContent = text(response.status === 429 ? 'limited' : 'failed');
  } catch {
    alertBox.textContent = text('failed');
  } finally {
    button.disabled = false;
    button.textContent = text('submit');
  }
};
render();
