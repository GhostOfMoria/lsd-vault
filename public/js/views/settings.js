// Settings: band members, passwords, storage, tools, how to connect, and recent activity.
import { html, icon, $, fmtBytes, timeAgo, toast, confirmDialog, promptDialog, initials } from '../ui.js';
import { store, api, refreshSystem } from '../store.js';

export default function SettingsView(root) {
  const infra = store.me.role === 'infra';
  let users = [];
  let activity = [];

  root.innerHTML = html`<div class="page">
    <div class="page-head"><div><h1>Settings</h1><p>${infra ? 'You’re an infrastructure member: you can add band members and change how the Vault runs.' : 'Everyone in the band can manage recordings. Two infrastructure members look after accounts and the studio PC.'}</p></div></div>
    <div class="settings-grid">
      <div>
        <section class="card" id="members"></section>
        <section class="card" id="account"></section>
        <section class="card" id="activity"></section>
      </div>
      <div>
        <section class="card" id="storage"></section>
        <section class="card" id="tools"></section>
        <section class="card" id="updates"></section>
        <section class="card" id="connect"></section>
        <section class="card" id="site"></section>
      </div>
    </div>
  </div>`.s;

  function renderMembers() {
    $('#members', root).innerHTML = html`
      <div class="card-head"><div><h2>Band members</h2><p>Everyone here can browse, listen, upload and publish.</p></div></div>
      <div class="member-list">${users.map(u => html`<div class="member">
        <span class="avatar" aria-hidden="true">${initials(u.name)}</span>
        <span class="who"><b>${u.name}${u.id === store.me.id ? ' (you)' : ''}</b><span>${u.email} · ${u.role === 'infra' ? 'Infrastructure' : 'Band member'}</span></span>
        ${infra && u.id !== store.me.id ? html`<button class="btn ghost sm" data-role="${u.id}">${u.role === 'infra' ? 'Make band member' : 'Make infrastructure'}</button><button class="btn ghost sm" data-reset="${u.id}">New password</button><button class="icon-btn" data-remove="${u.id}" aria-label="Remove ${u.name}">${icon('trash', 15)}</button>` : ''}
      </div>`)}</div>
      ${infra ? html`<form class="fields" id="addMember" style="margin-top:16px;padding-top:16px;border-top:1px solid var(--line)">
        <h3>Add a band member</h3>
        <div class="row-2"><div class="field"><label for="am-n">Name</label><input id="am-n" type="text" required></div><div class="field"><label for="am-e">Email</label><input id="am-e" type="email" required></div></div>
        <div class="field"><label for="am-p">Starting password</label><input id="am-p" type="text" minlength="10" required autocomplete="off"><span class="hint">Share it with them in person. They can change it in Settings.</span></div>
        <label class="switch"><span><b class="small">Infrastructure member</b><br><span class="faint small">Can add people and change how the Vault runs.</span></span><input type="checkbox" id="am-r"></label>
        <button class="btn primary" style="justify-self:start">${icon('plus', 15)} Add member</button>
      </form>` : ''}`.s;
  }

  function renderAccount() {
    $('#account', root).innerHTML = html`
      <div class="card-head"><div><h2>Your password</h2><p>Changing it signs you out everywhere else.</p></div></div>
      <form class="fields" id="pw">
        <div class="field"><label for="pw-c">Current password</label><input id="pw-c" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="pw-n">New password</label><input id="pw-n" type="password" autocomplete="new-password" minlength="10" required><span class="hint">At least 10 characters.</span></div>
        <button class="btn" style="justify-self:start">Change password</button>
      </form>`.s;
  }

  function renderSystem() {
    const s = store.system;
    if (!s) return;
    const st = s.storage;
    $('#storage', root).innerHTML = html`
      <div class="card-head"><div><h2>Storage</h2><p>Where everything lives on the studio PC.</p></div></div>
      ${st.total ? html`<div class="meter" style="margin-bottom:8px"><i style="width:${(((st.total - st.free) / st.total) * 100).toFixed(1)}%"></i></div><p class="small muted" style="margin-bottom:14px">${fmtBytes(st.free)} free of ${fmtBytes(st.total)}</p>` : ''}
      <dl class="kv">
        <dt>Library folder</dt><dd><span class="code">${st.path}</span></dd>
        <dt>Recordings</dt><dd>${st.count} (${fmtBytes(st.used)} of originals)</dd>
        <dt>Backups</dt><dd>Daily copy of the Vault’s records in <span class="code">.vault\\backups</span>. Back up the whole library folder to an external drive too.</dd>
      </dl>`.s;

    const ff = s.tools.ffmpeg;
    $('#tools', root).innerHTML = html`
      <div class="card-head"><div><h2>Processing</h2><p>Makes hi-fi and phone-friendly copies, waveforms, posters and video clips.</p></div>${infra ? html`<button class="btn ghost sm" id="recheck">${icon('refresh', 14)} Check again</button>` : ''}</div>
      ${ff ? html`<div class="notice">${icon('check', 16)}<span><b>ffmpeg is installed.</b> ${ff.version}</span></div>`
        : html`<div class="notice warn">${icon('info', 16)}<span><b>ffmpeg isn’t installed yet.</b> WAV files still get waveforms, clips and previews. For hi-fi FLAC copies, phone-friendly copies, video posters and video clips, open PowerShell on the studio PC and run:<pre class="code">winget install Gyan.FFmpeg</pre>Then restart the Vault.</span></div>`}
      <p class="faint small" style="margin-top:10px">${s.jobs.running ? `Working on 1 job${s.jobs.waiting ? `, ${s.jobs.waiting} waiting` : ''}.` : 'Nothing processing right now.'}</p>`.s;

    renderUpdates();

    const n = s.network;
    $('#connect', root).innerHTML = html`
      <div class="card-head"><div><h2>Connecting from other devices</h2><p>How band members reach the Vault.</p></div></div>
      ${n.addresses.length ? html`<dl class="kv">${n.addresses.map(a => html`<dt>${a.tailscale ? 'From anywhere (Tailscale)' : 'In the studio'}</dt><dd><span class="code">${a.url}</span></dd>`)}</dl>
        ${n.addresses.some(a => a.tailscale) ? '' : html`<p class="faint small" style="margin-top:10px">To listen from home, install Tailscale on the studio PC and on each member’s phone or laptop. It’s a private network only the band can join.</p>`}`
        : html`<div class="notice">${icon('info', 16)}<span>Right now the Vault only answers on this PC. To open it from phones and laptops in the studio, set <span class="code">"host": "0.0.0.0"</span> in <span class="code">config.json</span> and restart the Vault. Add Tailscale for access from home.</span></div>`}`.s;

    $('#site', root).innerHTML = html`
      <div class="card-head"><div><h2>Fan site address</h2><p>Used in post captions so fans can find the full jams.</p></div></div>
      <form class="fields" id="siteForm">
        <div class="field"><label for="fsu">Address</label><input id="fsu" type="url" placeholder="https://lovesaiddemeter.com" value="${s.settings.fanSiteUrl}" ${infra ? '' : 'disabled'}></div>
        ${infra ? html`<button class="btn" style="justify-self:start">Save address</button>` : html`<p class="faint small">An infrastructure member can change this.</p>`}
      </form>`.s;
  }

  let updating = false;
  const clockHour = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  // Sending updates from another PC (tools/send-update.mjs) needs a deploy key. Infrastructure members only.
  let dk = null, dkLoading = false;
  async function loadKey() {
    dkLoading = true;
    try { dk = await api('GET', '/api/system/deploy-key'); } catch { dk = null; }
    renderUpdates();
  }
  const sendSection = () => html`<div class="deploy">
      <h3>Send updates from another PC</h3>
      <p class="faint small">Whoever works on the Vault can send a new version straight here from their own PC, over Tailscale or the studio network, with <b>Send to studio</b>. The new version has to start before it’s installed. If it crashes right after, the old one comes back on its own.</p>
      ${!dk ? html`<p class="faint small"><span class="spinner"></span> Loading…</p>`
        : dk.on ? html`<p class="small">${icon('check', 14)} On. Key made ${new Date(dk.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} by ${dk.createdBy} · ${dk.lastUsed ? `last used ${timeAgo(dk.lastUsed)}` : 'not used yet'}.</p>
            <div class="deploy-acts"><button class="btn sm" id="dkNew">${icon('refresh', 14)} Make a new key</button><button class="btn sm danger" id="dkOff">Turn off</button></div>`
        : html`<div class="deploy-acts"><button class="btn sm" id="dkNew">${icon('plus', 14)} Make a deploy key</button></div>`}
    </div>`;
  function showKey(key) {
    const d = document.createElement('dialog');
    d.innerHTML = html`<form method="dialog">
      <h2>Your deploy key</h2>
      <p>Copy it now: the Vault won’t show it again. Paste it into <b>Send to studio</b> on the PC that sends updates when it asks. Anyone with this key can install code on the studio PC, so keep it to yourself.</p>
      <div class="fold-pick" style="margin-top:14px"><input type="text" readonly id="dkVal" value="${key}" aria-label="Deploy key" style="font-family:var(--mono);font-size:12.5px"><button type="button" class="btn" id="dkCopy">${icon('copy', 15)} Copy</button></div>
      <div class="acts"><button class="btn primary" value="ok">Done</button></div></form>`.s;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.querySelector('#dkCopy').addEventListener('click', async () => {
      const i = d.querySelector('#dkVal');
      i.select();
      // The Vault is opened over plain http on the band's network, where the newer clipboard API may be missing.
      try { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(key); else document.execCommand('copy'); toast('Copied.'); }
      catch { toast('Select the key and copy it by hand.', 'err'); }
    });
    d.showModal();
  }

  function renderUpdates() {
    const u = store.system?.update;
    if (!u) return;
    const c = u.current;
    const sending = infra && !u.isClone;
    if (sending && !dk && !dkLoading) loadKey();
    $('#updates', root).innerHTML = html`
      <div class="card-head"><div><h2>Updates</h2><p>New versions of the Vault and the fan app arrive from GitHub on their own.</p></div>${infra && u.isClone ? html`<button class="btn ghost sm" id="updateNow" ${updating ? 'disabled' : ''}>${updating ? html`<span class="spinner"></span> Updating…` : html`${icon('refresh', 14)} Check now`}</button>` : ''}</div>
      ${u.isClone
        ? html`<dl class="kv">
            <dt>Installed</dt><dd>${c ? html`<span class="code">${c.commit}</span> from ${new Date(c.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}<br><span class="faint small">${c.subject}</span>` : 'Unknown'}</dd>
            <dt>Automatic</dt><dd>${!u.enabled ? html`Off. Set <span class="code">"autoUpdate": true</span> in <span class="code">config.json</span> to turn it on.`
              : u.canRestart ? `Every night at ${clockHour(u.hour)}. The Vault restarts itself in a few seconds, once nobody is uploading.`
              : html`Checks every night at ${clockHour(u.hour)}, but can’t install on its own: the Vault wasn’t started with <span class="code">start-vault.cmd</span>.`}</dd>
            ${u.lastCheck ? html`<dt>Last checked</dt><dd>${timeAgo(u.lastCheck)}${u.behind && !u.lastError ? ` · ${u.behind} waiting to install` : ''}</dd>` : ''}
          </dl>
          ${u.lastError ? html`<div class="notice warn" style="margin-top:12px">${icon('info', 16)}<span>${u.lastError}</span></div>` : ''}`
        : u.source === 'download'
          ? html`<dl class="kv">
              <dt>Installed</dt><dd>${c ? html`<span class="code">${c.commit}</span> from ${new Date(c.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}<br><span class="faint small">${c.subject}</span>` : 'Unknown'}</dd>
              <dt>How to update</dt><dd>This Vault was installed from a download. To update it, download the newest Vault zip from the band’s Drive on the studio PC, extract it, and double-click <span class="code">install-vault.cmd</span> in it. Or send it from another PC (below). Recordings, accounts and settings stay as they are.</dd>
            </dl>
            ${sending ? sendSection() : ''}`
          : html`<div class="notice">${icon('info', 16)}<span>This copy of the Vault wasn’t installed with the installer, so it can’t tell which version it is or update itself. The README explains how to install it.</span></div>`}`.s;
  }

  // After an update the Vault restarts. Wait for it to come back on the new version, then reload this page.
  async function waitForNewVersion(oldCommit) {
    const until = Date.now() + 180_000;
    while (Date.now() < until) {
      await new Promise(r => setTimeout(r, 2500));
      try {
        const s = await api('GET', '/api/system');
        if (s.update?.current?.commit && s.update.current.commit !== oldCommit) { location.reload(); return; }
      } catch { /* restarting */ }
    }
    updating = false;
    await refreshSystem().catch(() => {});
    renderUpdates();
    toast('The update is waiting for uploads or processing to finish. It installs on its own.');
  }

  function renderActivity() {
    $('#activity', root).innerHTML = html`
      <div class="card-head"><div><h2>Recent activity</h2><p>What the band has been up to in the Vault.</p></div></div>
      <div class="activity">${activity.length ? activity.slice(0, 25).map(a => html`<div><span>${a.itemId && store.byId(a.itemId) ? html`<a href="#/item/${a.itemId}">${a.text}</a>` : a.text}</span><time>${timeAgo(a.at)}</time></div>`) : html`<p class="faint small">Nothing yet.</p>`}</div>`.s;
  }

  async function load() {
    try {
      const [u, a] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/activity'), refreshSystem()]);
      users = u.users; activity = a.activity;
      renderMembers(); renderAccount(); renderSystem(); renderActivity();
    } catch (e) { toast(e.message, 'err'); }
  }

  root.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      if (e.target.id === 'addMember') {
        await api('POST', '/api/users', { name: $('#am-n', root).value, email: $('#am-e', root).value, password: $('#am-p', root).value, role: $('#am-r', root).checked ? 'infra' : 'member' });
        toast('Added. Share the email and starting password with them.');
        await load();
      }
      if (e.target.id === 'pw') {
        await api('POST', '/api/me/password', { current: $('#pw-c', root).value, next: $('#pw-n', root).value });
        toast('Password changed.');
        renderAccount();
      }
      if (e.target.id === 'siteForm') {
        await api('PATCH', '/api/system', { fanSiteUrl: $('#fsu', root).value });
        toast('Saved.');
        await refreshSystem();
      }
    } catch (err) { toast(err.message, 'err'); }
  });

  root.addEventListener('click', async e => {
    const role = e.target.closest('[data-role]'), reset = e.target.closest('[data-reset]'), rm = e.target.closest('[data-remove]');
    try {
      if (e.target.closest('#recheck')) {
        await api('POST', '/api/system/tools');
        await refreshSystem();
        renderSystem();
        toast(store.system.tools.ffmpeg ? 'ffmpeg found.' : 'Still no ffmpeg. Restart the Vault after installing it.');
      }
      if (e.target.closest('#dkNew')) {
        if (dk?.on && !(await confirmDialog({ title: 'Make a new deploy key?', body: 'The old key stops working. The PC that sends updates needs the new one.', ok: 'Make a new key' }))) return;
        const r = await api('POST', '/api/system/deploy-key');
        dk = { on: true, createdAt: r.createdAt, createdBy: r.createdBy, lastUsed: r.lastUsed };
        renderUpdates();
        showKey(r.key);
      }
      if (e.target.closest('#dkOff')) {
        if (!(await confirmDialog({ title: 'Turn off sending updates?', body: 'The deploy key stops working. Updates can still come from the Drive zip.', ok: 'Turn off', danger: true }))) return;
        dk = await api('DELETE', '/api/system/deploy-key');
        renderUpdates();
        toast('Sending updates from other PCs is off.');
      }
      if (e.target.closest('#updateNow') && !updating) {
        const old = store.system.update.current?.commit;
        updating = true;
        renderUpdates();
        let r;
        try { r = await api('POST', '/api/system/update'); } catch (err) { updating = false; await refreshSystem().catch(() => {}); renderUpdates(); throw err; }
        if (!r.behind) {
          updating = false;
          store.system.update = r.update;
          renderUpdates();
          toast('Already up to date.');
          return;
        }
        const n = r.behind === 1 ? 'an update' : `${r.behind} updates`;
        if (!r.update.canRestart) {
          updating = false;
          store.system.update = r.update;
          renderUpdates();
          toast(`Found ${n}. Restart the Vault with start-vault.cmd to install it.`);
          return;
        }
        toast(`Installing ${n}. The Vault restarts in a few seconds and this page reloads.`);
        waitForNewVersion(old);
      }
      if (role) {
        const u = users.find(x => x.id === role.dataset.role);
        await api('PATCH', `/api/users/${u.id}`, { role: u.role === 'infra' ? 'member' : 'infra' });
        await load();
      }
      if (reset) {
        const u = users.find(x => x.id === reset.dataset.reset);
        const pw = await promptDialog({ title: `New password for ${u.name}`, body: 'They’ll be signed out everywhere. Share the new password with them in person.', label: 'New password (at least 10 characters)', ok: 'Set password' });
        if (pw === null) return;
        await api('PATCH', `/api/users/${u.id}`, { password: pw });
        toast('Password set.');
      }
      if (rm) {
        const u = users.find(x => x.id === rm.dataset.remove);
        if (!(await confirmDialog({ title: `Remove ${u.name}?`, body: 'They lose access to the Vault right away. Their recordings stay.', ok: 'Remove', danger: true }))) return;
        await api('DELETE', `/api/users/${u.id}`);
        await load();
      }
    } catch (err) { toast(err.message, 'err'); }
  });

  load();
  const unsub = store.subscribe(w => { if (w === 'system') renderSystem(); });
  return { destroy() { unsub(); } };
}
