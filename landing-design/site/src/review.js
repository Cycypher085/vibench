
/* 校对页右下角的开关 */
document.body.classList.add('show-intent');
const rv = document.createElement('div');
rv.className = 'rv';
rv.innerHTML = '<button type="button" aria-pressed="true">编号和意图</button>';
rv.firstChild.onclick = (e) =>
  e.currentTarget.setAttribute('aria-pressed', String(document.body.classList.toggle('show-intent')));
document.body.append(rv);
