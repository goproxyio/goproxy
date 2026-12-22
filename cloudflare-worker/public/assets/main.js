const root = document.documentElement;
const select = selector => document.querySelector(selector);
const messages = JSON.parse(select('#messages').textContent);

const preference = matchMedia('(prefers-color-scheme: dark)');
function useSystemTheme() {
  root.dataset.theme = preference.matches ? 'dark' : 'light';
}
if (!root.dataset.theme) {
  useSystemTheme();
  preference.addEventListener('change', useSystemTheme);
}
select('#theme').hidden = false;
select('#theme').onclick = () => {
  preference.removeEventListener('change', useSystemTheme);
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch {}
};

const menu = select('#menu');
function showMenu(open) {
  select('nav').dataset.open = open;
  menu.setAttribute('aria-expanded', open);
}
menu.hidden = false;
showMenu(false);
const locale = select('.locale');
const choices = locale.querySelectorAll('a[data-lang]');
menu.onclick = () => {
  locale.open = false;
  showMenu(menu.getAttribute('aria-expanded') === 'false');
};
locale.addEventListener('toggle', () => {
  if (locale.open) showMenu(false);
});
document.addEventListener('click', event => {
  if (!locale.contains(event.target)) locale.open = false;
});
for (const link of choices) {
  link.onclick = () => {
    // Only an explicit selection overrides browser preferences on future visits.
    document.cookie = 'goproxy_lang=' + link.dataset.lang + '; Path=/; Max-Age=31536000; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
    locale.open = false;
  };
}
select('nav').onclick = () => showMenu(false);
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  showMenu(false);
  if (locale.open) {
    locale.open = false;
    locale.querySelector('summary').focus();
  }
});

// Keep setup commands in sync with the current hostname.
if (['goproxy.io', 'www.goproxy.io', 'proxy.golang.com.cn'].includes(location.hostname)) {
  document.querySelectorAll('[data-host]').forEach(el => el.textContent = location.hostname);
}
function followHash() {
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('details')) target.open = true;
  if (target) target.scrollIntoView({ behavior: 'instant' });
  for (const link of choices) link.hash = location.hash;
}
window.addEventListener('hashchange', followHash);

let hideMessage;
for (const button of document.querySelectorAll('.copy-btn')) {
  button.hidden = false;
  button.onclick = async () => {
    const code = button.previousElementSibling;
    const message = select('output');
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.classList.add('success');
      setTimeout(() => button.classList.remove('success'), 1800);
      message.textContent = messages.copied;
    } catch {
      getSelection().selectAllChildren(code);
      message.textContent = messages.manual;
    }
    clearTimeout(hideMessage);
    hideMessage = setTimeout(() => message.textContent = '', 2000);
  };
}

for (const group of document.querySelectorAll('.group')) {
  const controls = document.createElement('div');
  controls.className = 'switches';
  const panels = [...group.querySelectorAll('article')];
  panels.forEach((panel, index) => {
    const button = document.createElement('button');
    const heading = panel.querySelector('h3');
    button.textContent = heading.textContent;
    heading.hidden = true;
    button.onclick = () => {
      panels.forEach((item, i) => {
        item.hidden = i !== index;
        controls.children[i].setAttribute('aria-pressed', i === index);
      });
    };
    controls.append(button);
  });
  group.prepend(controls);
  controls.firstChild.click();
}

const statusLink = select('.indicator');
const refresh = select('#refresh');
const metrics = [...document.querySelectorAll('.metric')];
select('#status').hidden = statusLink.hidden = false;
async function probe(metric) {
  const value = metric.querySelector('strong');
  const state = metric.querySelector('small');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  metric.dataset.state = '';
  value.textContent = '—';
  state.textContent = messages.checking;
  try {
    const start = performance.now();
    const response = await fetch(metric.dataset.path, {
      cache: 'no-store', signal: controller.signal, redirect: 'error',
    });
    if (!response.ok) throw new Error();
    const body = await response.text();
    const elapsed = Math.max(1, Math.round(performance.now() - start));
    const path = metric.dataset.path;
    if (path === '/github.com' ? body.trim() !== 'ok' :
        path.startsWith('/sumdb/') ? !body.startsWith('go.sum database tree\n') :
        !JSON.parse(body).Version) throw new Error();
    const unit = document.createElement('span');
    unit.textContent = ' ms';
    value.replaceChildren(String(elapsed), unit);
    metric.dataset.state = 'ok';
    state.textContent = messages.online;
  } catch {
    metric.dataset.state = 'error';
    state.textContent = messages.failed;
  } finally {
    clearTimeout(timeout);
  }
}

async function checkStatus() {
  if (refresh.disabled || document.hidden) return;
  refresh.disabled = true;
  statusLink.dataset.state = '';
  statusLink.lastElementChild.textContent = messages.probing;
  await Promise.all(metrics.map(probe));
  const ok = metrics.every(metric => metric.dataset.state === 'ok');
  statusLink.dataset.state = ok ? 'ok' : 'error';
  statusLink.lastElementChild.textContent = ok
    ? messages.reachable
    : messages.unavailable;
  const time = select('time');
  const now = new Date();
  time.dateTime = now.toISOString();
  time.textContent = messages.checked + ' ' + now.toLocaleTimeString(root.lang);
  refresh.disabled = false;
}
refresh.onclick = checkStatus;
checkStatus();
setInterval(checkStatus, 120000);
document.addEventListener('visibilitychange', () => {
  if (!select('time').dateTime || Date.now() - Date.parse(select('time').dateTime) > 120000) checkStatus();
});
followHash();
