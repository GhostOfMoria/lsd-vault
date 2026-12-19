// Vault app shell: sign-in, sidebar, routing, drag-and-drop anywhere, and the listening bar.
import { html, raw, icon, toast, $, $$, fmtBytes, initials, go } from './ui.js';
import { store, api, refreshItems, refreshPosts, refreshSystem, startSync, isStarred, setStar } from './store.js';
import { player, renderBar, bindBar, restorePlayer } from './player.js';
import { uploads, entriesFromDrop } from './uploads.js';
import HomeView from './views/home.js';
import LibraryView from './views/library.js';
import ItemView from './views/item.js';
import UploadView from './views/upload.js';
import PublishView from './views/publish.js';
import DesignView from './views/design.js';
import SettingsView from './views/settings.js';
import BandView from './views/band.js';
import DiscoverView from './views/discover.js';
import TasksView from './views/tasks.js';
import NotesView from './views/notes.js';
import NewsView from './views/news.js';
import SongsView from './views/songs.js';
import GalleryView from './views/gallery.js';
import { shareDialog } from './share.js';

const app = document.getElementById('app');
const VIEWS = { home: HomeView, library: LibraryView, item: ItemView, upload: UploadView, publish: PublishView, design: DesignView, band: BandView, discover: DiscoverView, tasks: TasksView, songs: SongsView, gallery: GalleryView, notes: NotesView, news: NewsView, settings: SettingsView };
const TITLES = { home: 'Home', library: 'Library', item: 'Library', upload: 'Upload', publish: 'Publishing', design: 'App design', band: 'Band pages', discover: 'Discover', tasks: 'Tasks', songs: 'Songs', gallery: 'Gallery', notes: 'Band notes', news: 'News feed', settings: 'Settings' };
let current = null;

document.addEventListener('vault:toast', e => toast(e.detail.msg, e.detail.kind));
// No pinch zoom: Safari on iPhones ignores the page's no-zoom setting, but not this.
document.addEventListener('gesturestart', e => e.preventDefault());
// Opened from a home-screen icon, a new tab would leave the app: open the fan app in place instead.
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

async function boot() {
  let me;
  try { me = await api('GET', '/api/me'); } catch (e) {
    app.innerHTML = html`<div class="auth"><div class="card"><h1>Can’t reach the Vault</h1><p>${e.message}</p></div></div>`.s;
    return;
  }
  if (me.needsSetup) return renderSetup(me.setupHere);
  if (!me.user) return renderLogin();
  store.me = me.user;
  await Promise.all([refreshItems(), refreshPosts(), refreshSystem()]);
  renderShell();
  restorePlayer();
  // Links inside the Vault switch screens in place (see go() in ui.js). Back and Forward still work.
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href^="#/"]');
    if (!a || a.target) return;
    e.preventDefault();
    go(a.getAttribute('href'));
  });
  bindStars();
  bindShare();
  window.addEventListener('vault:route', route);
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  route();
  startSync();
}

// ---------- sign in / first-time setup ----------
const brandBlock = html`<div class="brand"><span class="brand-mark" aria-hidden="true"></span><span><b>Vault</b><small>Love Said Demeter</small></span></div>`;

function renderLogin() {
  app.innerHTML = html`<div class="auth"><form class="card fields" id="login">
    ${brandBlock}
    <div><h1>Welcome back</h1><p>Sign in to the band’s private library.</p></div>
    <div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required></div>
    <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
    <p class="err-text" id="err" role="alert"></p>
    <button class="btn primary lg">Sign in</button>
    <p class="faint small">Forgot your password? Ask one of the band’s infrastructure members to set a new one in Settings.</p>
  </form></div>`.s;
  $('#em').focus();
  $('#login').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', '/api/login', { email: $('#em').value, password: $('#pw').value }); location.reload(); }
    catch (err) { $('#err').textContent = err.message; }
  });
}

function renderSetup(here) {
  app.innerHTML = html`<div class="auth"><form class="card fields" id="setup">
    ${brandBlock}
    <div><h1>Set up the Vault</h1><p>Create the first account. You’ll be an infrastructure member, so you can add the rest of the band in Settings.</p></div>
    ${here ? '' : html`<div class="notice warn">${icon('info', 16)}<span>Open the Vault on the studio PC itself (<b>http://localhost</b>) to do the first setup.</span></div>`}
    <div class="field"><label for="nm">Your name</label><input id="nm" type="text" autocomplete="name" required></div>
    <div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required></div>
    <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters. A short phrase is easiest to remember.</span></div>
    <p class="err-text" id="err" role="alert"></p>
    <button class="btn primary lg" ${here ? '' : 'disabled'}>Create account</button>
  </form></div>`.s;
  $('#nm').focus();
  $('#setup').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('POST', '/api/setup', { name: $('#nm').value, email: $('#em').value, password: $('#pw').value }); location.reload(); }
    catch (err) { $('#err').textContent = err.message; }
  });
}

// ---------- shell ----------
function renderShell() {
  app.innerHTML = html`<div class="shell">
    <aside class="side">
      <a class="brand" href="#/home"><span class="brand-mark" id="brandMark" aria-hidden="true"></span><span><b>Vault</b><small>Love Said Demeter</small></span></a>
      <nav class="nav" aria-label="Vault">
        <a href="#/home" data-nav="home">${icon('home')}<span>Home</span><span class="badge" id="navNew" hidden title="New notifications"></span></a>
        <a href="#/library" data-nav="library">${icon('library')}<span>Library</span><span class="count" id="navCount"></span></a>
        <a href="#/songs" data-nav="songs">${icon('song')}<span>Songs</span></a>
        <a href="#/tasks" data-nav="tasks">${icon('tasks')}<span>Tasks</span><span class="badge soft" id="navTasks" hidden title="Your open tasks"></span></a>
        <a href="#/notes" data-nav="notes">${icon('note')}<span>Band notes</span></a>
        <a href="#/gallery" data-nav="gallery">${icon('photos')}<span>Gallery</span></a>
        <a href="#/upload" data-nav="upload">${icon('upload')}<span>Upload</span><span class="badge" id="navUp" hidden></span></a>
        <a href="#/publish" data-nav="publish">${icon('send')}<span>Publishing</span><span class="count" id="navPosts"></span></a>
        <div class="nav-label">Fan app</div>
        <a href="#/news" data-nav="news">${icon('news')}<span>News feed</span></a>
        <a href="#/design" data-nav="design">${icon('palette')}<span>App design</span></a>
        <a href="#/band" data-nav="band">${icon('people')}<span>Band pages</span></a>
        <a href="#/discover" data-nav="discover">${icon('compass')}<span>Discover</span></a>
        <a href="/fan/" ${standalone ? '' : raw('target="_blank" rel="noopener"')}>${icon('external')}<span>Open fan app</span></a>
        <div class="nav-label">Vault</div>
        <a href="#/settings" data-nav="settings">${icon('settings')}<span>Settings</span></a>
      </nav>
      <div class="side-foot">
        <div id="storage"></div>
        <div class="me">
          <span class="avatar" aria-hidden="true">${initials(store.me.name)}</span>
          <span class="who"><b>${store.me.name}</b><span>${store.me.role === 'infra' ? 'Infrastructure' : 'Band member'}</span></span>
          <button class="icon-btn" id="logout" aria-label="Sign out" title="Sign out">${icon('logout', 17)}</button>
        </div>
      </div>
    </aside>
    <main id="view" tabindex="-1"></main>
    <footer id="player" class="player" hidden></footer>
  </div>
  <div class="drop-overlay" id="dropOverlay" hidden><div><b>Drop to add to the Vault</b><span class="muted">Files and folders. Everything stays private to the band.</span></div></div>`.s;
  bindBar();
  renderBar();
  $('#logout').addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); sessionStorage.removeItem('vault.nowPlaying'); location.reload(); });
  updateSide();
  store.subscribe(updateSide);
  uploads.on(updateSide);
  bindGlobalDrop();
  loadBrandLogo();
}

function updateSide() {
  const c = $('#navCount'); if (c) c.textContent = store.items.length || '';
  const p = $('#navPosts'); if (p) { const n = store.posts.filter(x => x.status !== 'posted').length; p.textContent = n ? `${n} to post` : ''; }
  const nn = $('#navNew'); if (nn) { const n = store.mine.unread || 0; nn.hidden = !n; nn.textContent = n > 99 ? '99+' : n; }
  const nt = $('#navTasks'); if (nt) { const n = store.mine.openTasks || 0; nt.hidden = !n; nt.textContent = n; }
  const u = $('#navUp'); if (u) { const n = uploads.active; u.hidden = !n; u.textContent = n; }
  const s = $('#storage');
  const sys = store.system;
  if (s && sys?.storage?.total) {
    const usedDisk = sys.storage.total - sys.storage.free;
    s.innerHTML = html`<div class="small muted" style="display:flex;justify-content:space-between;margin-bottom:6px"><span>Studio PC storage</span><span class="num">${fmtBytes(sys.storage.free)} free</span></div>
      <div class="meter" role="img" aria-label="${Math.round((usedDisk / sys.storage.total) * 100)}% of the drive used"><i style="width:${Math.min(100, (usedDisk / sys.storage.total) * 100).toFixed(1)}%"></i></div>`.s;
  }
}

// The fan app's logo in the sidebar, and its colors for the waveforms.
async function loadBrandLogo() {
  try {
    const t = await api('GET', '/api/fan/theme');
    const logo = t.theme?.brand?.logo;
    if (logo) $('#brandMark').innerHTML = html`<img src="/fan-media/logo/${logo}" alt="">`.s;
    const c = t.theme?.color;
    const hex = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
    if (hex(c?.accent2) && hex(c?.accent)) {
      document.documentElement.style.setProperty('--wave-1', c.accent2);
      document.documentElement.style.setProperty('--wave-2', c.accent);
      window.dispatchEvent(new Event('vault:colors'));
    }
  } catch { /* keep the default mark and colors */ }
}

function bindGlobalDrop() {
  const overlay = $('#dropOverlay');
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  // A part of a screen marked data-own-drop takes its own drops (the Gallery, a song's photos).
  const own = e => !!e.target.closest?.('[data-own-drop]');
  window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; overlay.hidden = own(e); });
  window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) overlay.hidden = true; });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    if (e.defaultPrevented && e.target.closest?.('.dropzone, .logo-drop, [data-own-drop]')) return;
    const entries = await entriesFromDrop(e.dataTransfer);
    // Dropped on a folder in the Library: the files go into that folder.
    if (!location.hash.startsWith('#/upload')) {
      const m = location.hash.match(/^#\/library\/([^?/]+)/);
      uploads.folderId = m ? decodeURIComponent(m[1]) : null;
    }
    uploads.add(entries);
    if (!location.hash.startsWith('#/upload')) go('#/upload');
  });
}

// ---------- stars ----------
// One handler for every star on every screen. Stars update in place, so nothing is redrawn under your finger.
function bindStars() {
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-star]');
    if (!b || e.defaultPrevented) return;
    e.preventDefault();
    const id = b.dataset.star, on = !isStarred(id);
    try {
      await setStar(id, on);
      if (on) toast('Starred. It’s on your Home now.');
    } catch (err) { toast(err.message, 'err'); }
  });
  store.subscribe(what => {
    if (what !== 'mine' && what !== 'items') return;
    for (const b of document.querySelectorAll('[data-star]')) {
      const on = isStarred(b.dataset.star);
      if (b.classList.contains('on') === on) continue;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? 'Starred: on your Home' : 'Star it: it shows on your Home';
    }
  });
}

// ---------- share with a band member ----------
// One handler for every Share button. If that recording is playing, it offers to start where you are.
function bindShare() {
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-share]');
    if (!b || e.defaultPrevented) return;
    e.preventDefault();
    const item = store.byId(b.dataset.share);
    if (item) shareDialog(item, { t: player.item?.id === item.id ? player.time : null });
  });
}

// ---------- routing ----------
function parseHash() {
  const [pathPart, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = pathPart.split('/');
  return { name: VIEWS[name] ? name : 'home', id: id ? decodeURIComponent(id) : null, query: new URLSearchParams(query) };
}

let routed = null;
function route() {
  // Back/Forward fires both popstate and hashchange: draw the screen once.
  if (current && location.hash === routed) return;
  routed = location.hash;
  const r = parseHash();
  if (current?.destroy) current.destroy();
  current = null;
  const view = $('#view');
  view.innerHTML = '';
  view.scrollTop = 0;
  $$('.nav a[data-nav]').forEach(a => a.toggleAttribute('aria-current', a.dataset.nav === (r.name === 'item' ? 'library' : r.name)));
  $$('.nav a[aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
  // Each screen gets a fresh element, so its event listeners go away with it.
  const host = document.createElement('div');
  view.append(host);
  current = VIEWS[r.name](host, r) || null;
  document.title = `${TITLES[r.name]} · Vault`;
  // The fan app's "Vault" button comes back here.
  try { localStorage.setItem('vault.lastScreen', location.hash || '#/home'); } catch { /* private mode */ }
  view.focus({ preventScroll: true });
}

export { player };
boot();
