// Talks to the Vault server and keeps the shared state (items, posts, system info) in one place.

const listeners = new Set();
export const store = {
  me: null,
  items: [],
  folders: [],
  // Your own stars (newest first) and how often you've played each recording.
  mine: { stars: [], plays: {} },
  posts: [],
  system: null,
  byId(id) { return this.items.find(i => i.id === id); },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(what) { for (const fn of listeners) fn(what); }
};

export async function api(method, url, body) {
  const opts = { method, headers: { 'X-Vault': '1' }, credentials: 'same-origin' };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch {
    throw new Error('Can’t reach the studio PC. Is the Vault running?');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    if (res.status === 401 && store.me) location.reload();
    const err = new Error(data?.error || `Something went wrong (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function putItem(item) {
  const i = store.items.findIndex(x => x.id === item.id);
  if (i >= 0) store.items[i] = item; else store.items.push(item);
  store.emit('items');
}

export async function refreshItems() {
  const { items, folders, mine } = await api('GET', '/api/items');
  store.items = items;
  store.folders = folders || [];
  if (mine && !starsBusy) store.mine = mine;
  store.emit('items');
}
export async function refreshPosts() {
  const { posts } = await api('GET', '/api/posts');
  store.posts = posts;
  store.emit('posts');
}
export async function refreshSystem() {
  store.system = await api('GET', '/api/system');
  store.emit('system');
}

export async function patchItem(id, body) {
  const { item } = await api('PATCH', `/api/items/${id}`, body);
  putItem(item);
  return item;
}

// ---------- stars and plays (each band member has their own) ----------
let starsBusy = 0;
export const isStarred = id => store.mine.stars.includes(id);
export async function setStar(id, on) {
  const before = store.mine.stars;
  store.mine.stars = on ? [id, ...before.filter(x => x !== id)] : before.filter(x => x !== id);
  store.emit('mine');
  starsBusy++;
  try { store.mine.stars = (await api('PUT', `/api/me/stars/${id}`, { on })).stars; }
  catch (e) { store.mine.stars = before; throw e; }
  finally { starsBusy--; store.emit('mine'); }
}

// Counts a play once someone has listened for 30 seconds (or half of something shorter).
// Seeking doesn't count as listening. Listening to the end and starting again counts again.
export function playCounter() {
  let heard = 0, last = null, done = false, id = null;
  return {
    start(itemId) { if (itemId !== id) { id = itemId; heard = 0; done = false; } last = null; },
    again() { heard = 0; done = false; last = null; },
    counted() { done = true; },
    seeked() { last = null; },
    tick(t, length) {
      if (!id || done) return;
      if (last != null && t > last && t - last < 2) heard += t - last;
      last = t;
      if (heard >= Math.min(30, (length || 60) / 2)) {
        done = true;
        const itemId = id;
        api('POST', `/api/me/plays/${itemId}`).then(({ play }) => { store.mine.plays[itemId] = play; store.emit('mine'); }).catch(() => {});
      }
    }
  };
}

// Keep in step with other band members and with background processing.
let timer = null;
export function startSync() {
  const tick = async () => {
    const busy = store.items.some(i => i.status === 'queued' || i.status === 'processing');
    try {
      await refreshItems();
      if (!busy) await refreshPosts();
    } catch { /* offline for a moment */ }
    timer = setTimeout(tick, busy ? 2500 : 20000);
  };
  clearTimeout(timer);
  timer = setTimeout(tick, 2500);
}
export function syncSoon() { clearTimeout(timer); startSync(); }
