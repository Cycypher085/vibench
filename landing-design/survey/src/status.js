// "View my application": verify the mailbox, then show the person's own place and next step.
// Concatenated after page.js, which supplies $, post, heading, form and the receipt elements.
const S = form.status;
const statusBox = $('#status');
const kicker = $('#kicker');
let who = '';
let ticket = '';
const pad = (n) => String(n).padStart(2, '0');
const when = (ms) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
function zone() {
  const minutes = -new Date().getTimezoneOffset();
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  return 'UTC' + (minutes < 0 ? '-' : '+') + hours + (rest ? ':' + pad(rest) : '');
}
const contactLine = (lead = S.contactLead) =>
  `<p class="support">${lead}请用申请邮箱联系 <a class="contact" href="mailto:${text('contact')}">${text('contact')}</a>。请勿附上验证码或准入码。</p>`;
const note = (html) => `<p class="note">${html}</p>`;
const btn = (name, label, cls = '') => `<button type="button" class="${cls}" data-act="${name}">${label}</button>`;
const link = (action, label) => `<button type="button" class="link" data-act="${action}">${label}</button>`;
const flash = (message = '') => `<div id="flash" role="status">${message}</div>`;
const timeNote = () => `<div class="sign">${S.timeNote.replace('{zone}', zone())}</div>`;
const details = () =>
  `<details><summary>${S.orderTitle}</summary>${S.order.map((p) => `<p>${p}</p>`).join('')}</details>`;

function scene({ flag, lamp = '', title, intro = '', html = '' }) {
  document.title = title.replace(/<[^>]+>/g, '') + ' · Vibench';
  kicker.hidden = !flag;
  kicker.innerHTML = flag ? `<span class="lamp ${lamp}"></span>${flag}` : '';
  $('h1').innerHTML = title;
  $('#intro').textContent = intro;
  statusBox.innerHTML = html;
  statusBox.hidden = false;
  page.hidden = true;
  $('section').hidden = true;
  $('#queue').hidden = true;
  window.scrollTo(0, 0);
  $('h1').focus();
}

function lookup(message = '') {
  ticket = '';
  scene({
    title: S.lookupTitle,
    intro: S.lookupIntro,
    html: `<form id="lookup" autocomplete="off"><label class="fieldname" for="who">${S.lookupLabel}</label>
      <input type="email" id="who" placeholder="${S.lookupPlaceholder}" required autocomplete="off" maxlength="254">
      <button type="submit">${S.lookupSend}</button></form>${message ? `<p role="alert" class="error">${message}</p>` : ''}
      ${note(S.lookupNote)}<div class="between">${link('back', S.back)}</div>${contactLine()}`,
  });
  const input = $('#who');
  input.value = who;
  $('#lookup').onsubmit = async (event) => {
    event.preventDefault();
    who = input.value.trim();
    await send('');
  };
}

async function send(notice) {
  const submit = $('#lookup button') ?? $('#again-send');
  if (submit) submit.disabled = true;
  try {
    const response = await post('/survey/lookup', { email: who });
    if (response.status === 204) return verify(notice);
    if (response.status === 503) return lookup(text('resendPaused'));
    lookup(response.status === 429 ? text('limited') : text('failed'));
  } catch {
    lookup(text('failed'));
  }
}

function verify(notice = '') {
  scene({
    title: S.verifyTitle,
    intro: S.verifyIntro,
    html: `<form id="verify" autocomplete="off"><label class="fieldname" for="otp">${S.verifyLabel}</label>
      <input type="text" inputmode="numeric" id="otp" maxlength="6" autocomplete="off" placeholder="${S.verifyPlaceholder}" required>
      <p role="alert" id="otpError" class="error"></p><button type="submit">${S.verifySubmit}</button></form>
      <div class="between">${link('again', S.verifyResend)}${link('change', S.verifyChange)}</div>${flash(notice)}
      ${contactLine(S.verifySpam)}`,
  });
  $('#verify').onsubmit = async (event) => {
    event.preventDefault();
    const code = $('#otp').value.trim();
    if (!/^\d{6}$/.test(code)) return fail();
    try {
      const response = await post('/survey/status', { email: who, code });
      if (response.status !== 200) return fail();
      const body = await response.json();
      ticket = body.ticket;
      draw(body.view);
    } catch {
      $('#otpError').textContent = text('failed');
    }
  };
  const fail = () => {
    $('#otpError').textContent = S.verifyBad;
    $('#otp').select();
  };
}

function expiryNote(view) {
  return view.codeExpired ? S.codeExpired : S.codeUntil.replace('{date}', when(view.codeExpiresAt));
}

function queued(view) {
  const priority = view.lane === 'priority';
  let fact, body, replace;
  if (priority) {
    fact = S.priorityFact.replace('{date}', when(view.priorityUntil));
    body = S.priorityBody;
  } else if (view.demoted) {
    fact = S.lostFact;
    body = S.lostBody;
    replace = view.codeExpired;
  } else if (view.codeExpired) {
    fact = S.expiredFact;
    body = S.expiredBody;
    replace = true;
  } else {
    fact = expiryNote(view);
    body = S.ordinaryBody;
  }
  return {
    flag: priority ? S.priorityFlag : S.ordinaryFlag,
    title: `<span class="rank">${S.rankLine.replace('{rank}', '<b>' + Number(view.rank) + '</b>')}</span>`,
    intro: S.rankNote,
    html: `<div class="sheet"><strong>${fact}</strong>${note(body)}</div>${replace ? btn('replace', S.replace) : timeNote()}${flash()}${details()}`,
  };
}

function ready(view) {
  const gone = view.codeExpired;
  return {
    flag: S.readyFlag,
    lamp: 'green',
    title: S.readyTitle,
    html: `<div class="sheet"><div class="fine">${S.readyBefore}</div><strong class="date">${when(view.holdUntil)}</strong>${note(S.readyNote)}
      <div class="break"><strong>${gone ? S.codeExpired : expiryNote(view)}</strong>${note(gone ? S.readyExpired : S.readyValid)}</div></div>
      ${timeNote()}${gone ? btn('replace', S.replace) : ''}${flash()}
      <p class="info">${S.joinPath}</p>${gone ? '' : link('resend', S.resendMissing)}${note(S.upgrade)}`,
  };
}

function views(view) {
  switch (view.state) {
    case 'joined':
      return { title: S.joinedTitle, intro: S.joinedBody };
    case 'checking':
      return { title: S.checkingTitle, intro: S.checkingBody, html: btn('refresh', S.refresh, 'quiet') };
    case 'issued':
      return {
        flag: S.issuedFlag,
        lamp: 'green',
        title: S.issuedTitle,
        intro: S.joinPath,
        html: `<div class="sheet"><strong>${expiryNote(view)}</strong>${note(S.issuedNote)}</div>${timeNote()}${btn('resend', S.resendCode, 'quiet')}${flash()}${note(S.resendNote + S.upgrade)}`,
      };
    case 'queued':
      return queued(view);
    case 'ready':
      return ready(view);
    case 'timeout': {
      const where = view.priority ? S.wherePriority : S.whereTail;
      return {
        flag: S.timeoutFlag,
        lamp: 'gray',
        title: S.timeoutTitle,
        intro: S.timeoutBody.replace('{where}', where),
        html: `${btn('resume', S.resume)}${flash()}${note(view.priority ? S.timeoutPriorityNote : S.timeoutOrdinaryNote)}${details()}`,
      };
    }
    case 'blocked':
      return { flag: S.blockedFlag, lamp: 'gray', title: S.blockedTitle, intro: S.blockedBody };
    default:
      return {
        flag: S.expiredFlag,
        lamp: 'gray',
        title: S.expiredTitle,
        intro: S.expiredIntro,
        html: `${btn('replace', S.replace)}${flash()}${note(S.expiredNote)}`,
      };
  }
}

function draw(view, message = '') {
  const shown = views(view);
  const paused = view.paused ? note(S.paused) : '';
  scene({
    ...shown,
    html: (shown.html ?? '') + paused + `<div class="between">${link('end', S.end)}</div>` + contactLine(),
  });
  if (message) $('#flash').textContent = message;
  if (view.paused)
    for (const b of statusBox.querySelectorAll('[data-act]:not([data-act=end]):not([data-act=refresh])'))
      b.disabled = true;
}

async function again() {
  const response = await post('/survey/status', { ticket });
  if (response.status !== 200) return lookup(S.sessionOver);
  draw((await response.json()).view);
}

async function act(action) {
  if (action === 'refresh') return again();
  const response = await post('/survey/act', { ticket, action });
  if (response.status === 200) {
    const body = await response.json();
    return draw(body.view, S[body.result] ?? '');
  }
  if (response.status === 409) {
    const refreshed = await post('/survey/status', { ticket });
    if (refreshed.status === 200) return draw((await refreshed.json()).view, S.conflict);
  }
  if (response.status === 403) return lookup(S.sessionOver);
  $('#flash').textContent = S.actionFailed;
}

statusBox.onclick = async (event) => {
  const target = event.target.closest('[data-act]');
  if (!target || target.disabled) return;
  const action = target.dataset.act;
  if (action === 'back') return leave();
  if (action === 'end') return leave();
  if (action === 'change') {
    who = '';
    return lookup();
  }
  if (action === 'again') return send(S.verifyResent);
  target.disabled = true;
  try {
    await act(action);
  } catch {
    target.disabled = false;
    $('#flash').textContent = S.actionFailed;
  }
};

function leave() {
  ticket = '';
  statusBox.hidden = true;
  kicker.hidden = true;
  heading('title', text('intro'));
  $('#queue').hidden = false;
  page.hidden = false;
  if (location.hash === '#status') history.replaceState(null, '', location.pathname);
}

function openStatus(email = '') {
  who = email;
  lookup();
}

// Capacity is public; it only changes which sentence the page leads with.
async function queueNotice() {
  const box = $('#queue');
  let state = '';
  try {
    const response = await post('/survey/capacity', {});
    if (response.ok) state = (await response.json()).state;
  } catch {}
  box.innerHTML =
    (state === 'full' ? `<div class="notice"><strong>${S.fullTitle}</strong>${S.fullBody}</div>` : '') +
    note(state === 'open' ? S.openNote : S.limitNote) +
    details() +
    `<p class="info"><button type="button" class="link" id="open-status">${S.open}</button></p>`;
  $('#open-status').onclick = () => openStatus();
  box.hidden = page.hidden;
}

if ($('#consent input')) {
  void queueNotice();
  if (location.hash === '#status') openStatus();
}
