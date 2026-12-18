const menu = document.querySelector('aside button');
menu.hidden = false;
menu.addEventListener('click', () => {
  menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
});

for (const code of document.querySelectorAll('pre > code')) {
  const button = document.createElement('button');
  button.textContent = '复制';
  button.setAttribute('aria-live', 'polite');
  code.parentElement.classList.add('cmd');
  code.after(button);
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.replace(/\n$/, ''));
      button.textContent = '已复制';
    } catch {
      button.textContent = '选中再复制';
      window.getSelection().selectAllChildren(code);
    }
    setTimeout(() => {
      button.textContent = '复制';
    }, 2000);
  });
}
