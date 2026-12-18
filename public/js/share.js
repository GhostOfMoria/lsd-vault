// "Hey, check this out!": send a recording to one or more band members. It shows up in their
// Notifications on Home, with a play button. Only the sender and the people it went to see it.
import { html, icon, initials, idColor, fmtTime, fmtDate, toast, CATEGORIES } from './ui.js';
import { store, api } from './store.js';

const QUICK = ['Hey! Look what I found! Check this out!', 'Listen to this part!', 'We should play this one again.', 'Fan app material?'];
let members = null;

export async function shareDialog(item, { t = null } = {}) {
  if (!members) {
    try { members = (await api('GET', '/api/members')).users; } catch (e) { toast(e.message, 'err'); return false; }
  }
  const others = members.filter(u => u.id !== store.me.id).sort((a, z) => a.name.localeCompare(z.name));
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'share-dialog';
    const at = t != null && t >= 1 ? Math.floor(t) : null;
    d.innerHTML = html`<form method="dialog" novalidate>
      <h2>Share with the band</h2>
      <div class="share-what"><span class="share-art" data-c="${idColor(item.id)}">${icon(item.kind === 'video' ? 'film' : 'wave', 18)}</span>
        <span class="share-tx"><b>${item.title}</b><span>${fmtDate(item.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[item.category] || ''}</span></span></div>
      ${others.length ? html`
      <div class="fields">
        <div class="field"><div class="share-lbl"><label id="sh-wl">Send it to</label>${others.length > 1 ? html`<button type="button" class="linkish" data-all>Everyone</button>` : ''}</div>
          <div class="who" role="group" aria-labelledby="sh-wl">${others.map(u => html`<label class="whochip"><input type="checkbox" value="${u.id}" ${others.length === 1 ? 'checked' : ''}><span class="avatar xs" data-c="${idColor(u.id)}" aria-hidden="true">${initials(u.name)}</span><span>${u.name}</span></label>`)}</div></div>
        <div class="field"><label for="sh-m">Message <span class="faint">(if you like)</span></label>
          <textarea id="sh-m" maxlength="300" rows="2" placeholder="Write something, or tap one below"></textarea>
          <div class="quick">${QUICK.map(q => html`<button type="button" class="qchip" data-q="${q}">${q}</button>`)}</div></div>
        ${at != null ? html`<label class="share-at"><input type="checkbox" id="sh-at" checked> Start it at <b class="num">${fmtTime(at)}</b>, where you are now</label>` : ''}
      </div>
      <p class="err-text" role="alert"></p>
      <div class="acts"><button type="button" class="btn ghost" data-no>Cancel</button><button class="btn primary" data-yes>${icon('send', 15)} Send</button></div>`
      : html`<p>There’s nobody else in the Vault yet. An infrastructure member can add the band in <b>Settings</b>.</p>
      <div class="acts"><button type="button" class="btn primary" data-no>OK</button></div>`}
    </form>`.s;
    const q = s => d.querySelector(s);
    let sent = false, busy = false;
    d.addEventListener('click', e => {
      if (e.target.closest('[data-no]')) return d.close();
      if (e.target.closest('[data-all]')) {
        const boxes = [...d.querySelectorAll('.who input')];
        const on = !boxes.every(b => b.checked);
        for (const b of boxes) b.checked = on;
        return;
      }
      const chip = e.target.closest('[data-q]');
      if (chip) { const m = q('#sh-m'); m.value = chip.dataset.q; m.focus(); }
    });
    q('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy || !others.length) return;
      const to = [...d.querySelectorAll('.who input:checked')].map(x => x.value);
      const err = q('.err-text');
      if (!to.length) { err.textContent = 'Pick who to send it to.'; return; }
      busy = true;
      try {
        await api('POST', `/api/items/${item.id}/share`, { to, text: q('#sh-m').value, t: at != null && q('#sh-at')?.checked ? at : null });
        sent = true;
        d.close();
        const names = to.map(id => others.find(u => u.id === id)?.name.split(/\s+/)[0]);
        toast(`Sent to ${names.length > 2 ? `${names.length} band members` : names.join(' and ')}.`);
      } catch (x) { err.textContent = x.message; }
      busy = false;
    });
    d.addEventListener('close', () => { resolve(sent); d.remove(); });
    document.body.append(d);
    d.showModal();
  });
}
