const menu = document.querySelector('aside.site-nav button');
if (menu) {
  menu.hidden = false;
  menu.addEventListener('click', () => {
    menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
  });
}

const toc = document.querySelector('aside.toc');
if (toc) {
  const toggle = toc.querySelector('.toc-toggle');
  const current = toc.querySelector('.toc-current');
  const links = [...toc.querySelectorAll('.toc-nav a')];
  const narrow = window.matchMedia('(max-width: 1120px)');
  const headings = links
    .map((link) => {
      const id = decodeURIComponent(link.getAttribute('href').slice(1));
      const target = document.getElementById(id);
      return target ? { link, target } : null;
    })
    .filter(Boolean);

  const setOpen = (open) => toggle.setAttribute('aria-expanded', String(open));

  toggle.addEventListener('click', () => {
    if (!narrow.matches) return;
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });

  for (const link of links) {
    link.addEventListener('click', () => {
      if (narrow.matches) setOpen(false);
    });
  }

  document.addEventListener('click', (event) => {
    if (narrow.matches && toggle.getAttribute('aria-expanded') === 'true' && !toc.contains(event.target)) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && narrow.matches && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });

  let activeLink = null;
  const updateActive = () => {
    if (!headings.length) return;
    const offset = window.innerWidth <= 800 ? 128 : 110;
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    let chosen = headings[0];
    if (atBottom) {
      chosen = headings[headings.length - 1];
    } else {
      for (const item of headings) {
        if (item.target.getBoundingClientRect().top <= offset) chosen = item;
        else break;
      }
    }
    if (chosen.link === activeLink) return;
    if (activeLink) activeLink.classList.remove('is-active');
    activeLink = chosen.link;
    activeLink.classList.add('is-active');
    if (current) current.textContent = activeLink.textContent;
    if (!narrow.matches) activeLink.scrollIntoView({ block: 'nearest' });
  };

  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateActive();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  updateActive();
}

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
