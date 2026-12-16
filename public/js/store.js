// Talks to the Vault server and keeps the shared state (items, posts, system info) in one place.

const listeners = new Set();
export const store = {
  me: null,
  items: [],
  folders: [],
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
  const { items, folders } = await api('GET', '/api/items');
  store.items = items;
  store.folders = folders || [];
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
