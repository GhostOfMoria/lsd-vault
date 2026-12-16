// Band pages: what fans read in the fan app's Band tab. The story, who plays what, the gear, the studio,
// and any section the band adds. Saves as a draft as you type; fans see it after "Publish".
import { html, icon, $, toast, confirmDialog, debounce, timeAgo, accessPill } from '../ui.js';
import { store, api } from '../store.js';
import { pickRecording, uploadImage } from '../pickers.js';

const CARD = {
  people: {
    add: 'Add a person', empty: 'No one here yet.',
    name: 'Name', namePh: 'Their name, or what fans call them',
    role: 'Plays', rolePh: 'Bass, synths',
    text: 'Bio', textPh: 'Where they’re from, how they joined, what they love to play…',
    details: 'Their gear', detailsPh: 'One per line:\nFender Jazz Bass\nMXR Bass Octave Deluxe'
  },
  gear: {
    add: 'Add gear', empty: 'No gear here yet.',
    name: 'What it is', namePh: 'Moog Subsequent 37',
    role: 'Who plays it', rolePh: 'Who plays it, or where it lives',
    text: 'About it', textPh: 'Why the band loves it and how it shapes the sound…',
    details: 'Details', detailsPh: 'One per line:\nMade in 1978\nNew pickups in 2024'
  }
};
const NEW_TITLE = { text: 'New section', people: 'People', gear: 'Gear' };
const newId = () => Math.random().toString(36).slice(2, 10);
const img = name => `/fan-media/img/${encodeURIComponent(name)}`;

export default function BandView(root) {
  let state = null; // { draft, live, changed, publishedAt, publishedBy, types }
  const open = new Set(); // cards whose editors are open

  root.innerHTML = html`
    <div class="design-bar">
      <div class="st" id="st"></div>
      <span class="spacer"></span>
      <button class="btn ghost sm" id="discard">Discard changes</button>
      <a class="btn sm" href="/fan/#/band" target="_blank" rel="noopener">${icon('external', 14)} Open fan app</a>
      <button class="btn primary sm" id="publish">${icon('send', 14)} Publish to fan app</button>
    </div>
    <div class="page band-page">
      <div class="page-head"><div><h1>Band pages</h1><p>What fans read in the Band tab: your story, who plays what, the gear and the studio. Everything saves as a draft as you type. Fans see it only when you press Publish.</p></div></div>
      <div class="design-grid">
        <div id="controls"><div class="card"><span class="spinner"></span> Loading…</div></div>
        <div class="preview-col">
          <div id="phoneWrap"><div class="phone" id="phone"><iframe id="preview" title="Fan app preview" src="/fan/?preview=1#/band"></iframe></div></div>
          <p class="faint small" style="text-align:center;margin-top:12px">Live preview of your draft. Empty sections stay hidden from fans.</p>
        </div>
      </div>
    </div>`.s;

  // ---------- preview ----------
  const frame = $('#preview', root);
  let theme = null;
  const send = msg => { try { frame.contentWindow?.postMessage(msg, location.origin); } catch { /* preview not ready */ } };
  const sendAll = () => { if (theme) send({ type: 'theme', theme }); if (state) send({ type: 'band', band: state.draft }); send({ type: 'nav', hash: '#/band' }); };
  frame.addEventListener('load', sendAll);
  api('GET', '/api/theme').then(t => { theme = t.draft; sendAll(); }).catch(() => {});

  function fitPhone() {
    const wrap = $('#phoneWrap', root), phone = $('#phone', root);
    if (!wrap || !phone) return;
    const s = Math.max(0.55, Math.min(1, (window.innerHeight - 260) / 800));
    phone.style.transform = `scale(${s})`;
    wrap.style.height = `${800 * s}px`;
  }
  fitPhone();
  window.addEventListener('resize', fitPhone);

  // ---------- saving ----------
  async function putDraft() {
    const r = await api('PUT', '/api/band/draft', { band: state.draft });
    state = { ...r, draft: state.draft }; // keep what's on screen; someone may still be typing
    renderStatus();
  }
  const saveDraft = debounce(() => putDraft().catch(e => toast(e.message, 'err')), 600);
  function changed() {
    send({ type: 'band', band: state.draft });
    state.changed = true;
    renderStatus();
    saveDraft();
  }

  function renderStatus() {
    $('#st', root).innerHTML = state.changed
      ? html`<span class="dot draft"></span><span><b style="color:var(--text)">Draft</b> · fans still see the last published version</span>`.s
      : html`<span class="dot"></span><span><b style="color:var(--text)">Published</b>${state.publishedAt ? ` · ${timeAgo(state.publishedAt)}${state.publishedBy ? ` by ${state.publishedBy}` : ''}` : ' · nothing yet'}</span>`.s;
    $('#publish', root).disabled = !state.changed;
    $('#discard', root).disabled = !state.changed;
  }

  // ---------- the editor ----------
  const secs = () => state.draft.sections;

  function recordingField(s) {
    const it = s.itemId && store.byId(s.itemId);
    if (!s.itemId) return html`<button class="btn sm" data-rec="pick">${icon('plus', 14)} Add a recording</button><span class="hint">A video or a jam fans can play right here, like a walk through the studio.</span>`;
    if (!it) return html`<div class="notice warn">${icon('info', 16)}<span>That recording isn’t in the Vault any more.</span></div><div><button class="btn ghost sm" data-rec="none">Remove</button></div>`;
    return html`<div class="brec">
        <span class="rp-ic">${icon(it.kind === 'video' ? 'film' : 'wave', 15)}</span>
        <a href="#/item/${it.id}" class="brec-t">${it.title}</a>${accessPill(it.fan.access)}
        <button class="btn ghost sm" data-rec="pick">Change</button><button class="btn ghost sm" data-rec="none">Remove</button>
      </div>
      ${it.fan.access === 'off' ? html`<div class="notice warn">${icon('info', 16)}<span><b>Band only.</b> Fans won’t see it until you put it on the fan app. Open it and choose who can hear it.</span></div>` : ''}`;
  }

  function cardEditor(s, c, j) {
    const L = CARD[s.type];
    return html`<details class="bcard" data-card="${j}" ${open.has(c.id) ? 'open' : ''}>
      <summary>
        <span class="bthumb ${s.type === 'people' ? 'round' : ''}">${c.photo ? html`<img src="${img(c.photo)}" alt="">` : icon(s.type === 'people' ? 'people' : 'image', 16)}</span>
        <span class="bc-tx"><b>${c.name || html`<span class="faint">No name yet</span>`}</b><span>${c.role}</span></span>
        <button class="icon-btn" data-cmove="-1" aria-label="Move up" ${j === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
        <button class="icon-btn" data-cmove="1" aria-label="Move down" ${j === s.cards.length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
        <button class="icon-btn" data-cdel aria-label="Remove">${icon('trash', 16)}</button>
      </summary>
      <div class="fields bc-body">
        <div class="row-2">
          <div class="field"><label>${L.name}</label><input type="text" data-cf="name" value="${c.name}" maxlength="80" placeholder="${L.namePh}"></div>
          <div class="field"><label>${L.role}</label><input type="text" data-cf="role" value="${c.role}" maxlength="80" placeholder="${L.rolePh}"></div>
        </div>
        <div class="field"><label>${L.text}</label><textarea data-cf="text" maxlength="4000" placeholder="${L.textPh}">${c.text}</textarea></div>
        <div class="field"><label>${L.details}</label><textarea data-cf="details" maxlength="3000" rows="4" placeholder="${L.detailsPh}">${c.details}</textarea></div>
        <div class="field"><span class="label">Photo</span>
          <div class="bphoto">
            <span class="bthumb lg ${s.type === 'people' ? 'round' : ''}">${c.photo ? html`<img src="${img(c.photo)}" alt="">` : icon('image', 20)}</span>
            <label class="btn sm">${icon('upload', 14)} ${c.photo ? 'Replace' : 'Add a photo'}<input type="file" accept="image/*" data-cphoto hidden></label>
            ${c.photo ? html`<button class="btn ghost sm" data-cphotodel>Remove</button>` : ''}
          </div>
        </div>
      </div>
    </details>`;
  }

  function sectionEditor(s, i) {
    return html`<section class="card bsec ${s.on ? '' : 'off'}" data-sec="${i}">
      <div class="bsec-head">
        <label class="sr" for="bt-${s.id}">Section title</label>
        <input class="bsec-title" id="bt-${s.id}" data-f="title" value="${s.title}" maxlength="80" placeholder="Section title">
        <span class="pill">${state.types[s.type]}</span>
        <button class="icon-btn" data-smove="-1" aria-label="Move section up" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
        <button class="icon-btn" data-smove="1" aria-label="Move section down" ${i === secs().length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
        <button class="icon-btn" data-sdel aria-label="Delete section">${icon('trash', 16)}</button>
        <label class="switch" title="Show on the fan app"><span class="sr">Show on the fan app</span><input type="checkbox" data-f="on" ${s.on ? 'checked' : ''}></label>
      </div>
      ${s.type === 'text' ? html`<div class="fields">
          <div class="field"><label for="bx-${s.id}">Text</label><textarea id="bx-${s.id}" data-f="text" rows="7" maxlength="10000" placeholder="Write it the way you’d tell it. Leave an empty line between paragraphs.">${s.text}</textarea></div>
          <div class="field"><span class="label">Photos</span>
            <div class="bphotos">
              ${s.photos.map((p, j) => html`<div class="bph"><img src="${img(p)}" alt="">
                <button class="bph-x" data-phdel="${j}" aria-label="Remove photo">${icon('x', 14)}</button>
                ${j ? html`<button class="bph-l" data-phleft="${j}" aria-label="Move photo left">${icon('up', 13)}</button>` : ''}</div>`)}
              ${s.photos.length < 12 ? html`<label class="bph add">${icon('plus', 18)}<span>Add photos</span><input type="file" accept="image/*" multiple data-addphotos hidden></label>` : ''}
            </div>
            <span class="hint">Up to 12. Big phone photos are shrunk before they’re sent.</span>
          </div>
          <div class="field"><span class="label">Recording</span>${recordingField(s)}</div>
        </div>`
      : html`<div class="bcards">${s.cards.length ? s.cards.map((c, j) => cardEditor(s, c, j)) : html`<p class="faint small">${CARD[s.type].empty}</p>`}</div>
        <button class="btn sm" data-addcard style="margin-top:10px">${icon('plus', 14)} ${CARD[s.type].add}</button>`}
    </section>`;
  }

  function renderControls() {
    $('#controls', root).innerHTML = html`
      ${secs().map(sectionEditor)}
      <div class="card badd">
        <div class="card-head"><div><h2>Add a section</h2><p>For anything else fans should know: the story behind a song, how you make a jam, the next tour.</p></div></div>
        <div class="chips">${Object.entries(state.types).map(([t, l]) => html`<button class="chip" data-addsec="${t}">${icon('plus', 14)} ${l}</button>`)}</div>
      </div>`.s;
  }

  // ---------- events ----------
  const where = el => {
    const sec = el.closest('[data-sec]');
    const s = sec && secs()[Number(sec.dataset.sec)];
    const cardEl = el.closest('[data-card]');
    return { s, c: cardEl && s?.cards?.[Number(cardEl.dataset.card)], cardEl };
  };

  root.addEventListener('input', e => {
    if (!state) return;
    const { s, c, cardEl } = where(e.target);
    if (!s) return;
    const f = e.target.dataset.f, cf = e.target.dataset.cf;
    if (cf && c) {
      c[cf] = e.target.value;
      if (cf === 'name' || cf === 'role') {
        const tx = cardEl.querySelector('.bc-tx');
        tx.querySelector('b').textContent = c.name || 'No name yet';
        tx.querySelector('span').textContent = c.role;
      }
      changed();
    } else if (f && f !== 'on') { s[f] = e.target.value; changed(); }
  });

  root.addEventListener('toggle', e => {
    const d = e.target;
    if (!d.matches?.('details.bcard')) return;
    const { c } = where(d);
    if (c) { if (d.open) open.add(c.id); else open.delete(c.id); }
  }, true);

  root.addEventListener('change', async e => {
    if (!state) return;
    const { s, c } = where(e.target);
    if (!s) return;
    if (e.target.dataset.f === 'on') {
      s.on = e.target.checked;
      e.target.closest('.bsec').classList.toggle('off', !s.on);
      changed();
    }
    const files = [...(e.target.files || [])];
    if (!files.length) return;
    e.target.value = '';
    if ('addphotos' in e.target.dataset) {
      const room = 12 - s.photos.length;
      if (files.length > room) toast(`Only ${room} more ${room === 1 ? 'photo fits' : 'photos fit'} in this section.`, 'err');
      for (const f of files.slice(0, room)) {
        try { s.photos.push(await uploadImage(f)); renderControls(); changed(); } catch (err) { toast(err.message, 'err'); }
      }
    } else if ('cphoto' in e.target.dataset && c) {
      try { c.photo = await uploadImage(files[0]); open.add(c.id); renderControls(); changed(); } catch (err) { toast(err.message, 'err'); }
    }
  });

  const swap = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return false; [list[i], list[j]] = [list[j], list[i]]; return true; };

  root.addEventListener('click', async e => {
    if (!state) return;
    if (e.target.closest('#publish')) {
      try {
        saveDraft.cancel();
        await putDraft();
        state = { ...(await api('POST', '/api/band/publish')) };
        renderStatus();
        toast('The Band pages are live on the fan app.');
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (e.target.closest('#discard')) {
      const ok = await confirmDialog({ title: 'Discard your changes?', body: 'The draft goes back to what fans see now.', ok: 'Discard', danger: true });
      if (!ok) return;
      try { saveDraft.cancel(); state = await api('POST', '/api/band/discard'); renderControls(); renderStatus(); send({ type: 'band', band: state.draft }); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }
    const add = e.target.closest('[data-addsec]');
    if (add) {
      const t = add.dataset.addsec;
      secs().push({ id: newId(), type: t, title: NEW_TITLE[t], on: true, ...(t === 'text' ? { text: '', photos: [], itemId: '' } : { cards: [] }) });
      renderControls(); changed();
      root.querySelector(`[data-sec="${secs().length - 1}"] .bsec-title`)?.select();
      return;
    }
    const { s, c } = where(e.target);
    if (!s) return;
    const i = secs().indexOf(s);
    const b = e.target.closest('button');
    if (!b) return;
    // Buttons inside a card's summary line shouldn't open or close it.
    if (b.closest('summary')) e.preventDefault();
    const ds = b.dataset;
    if (ds.smove) { if (swap(secs(), i, Number(ds.smove))) { renderControls(); changed(); } }
    else if ('sdel' in ds) {
      const ok = await confirmDialog({ title: `Delete the section “${s.title || 'Untitled'}”?`, body: 'It leaves the draft. Fans keep seeing the published pages until you publish again.', ok: 'Delete section', danger: true });
      if (ok) { secs().splice(i, 1); renderControls(); changed(); }
    } else if ('addcard' in ds) {
      const card = { id: newId(), name: '', role: '', text: '', details: '', photo: '' };
      s.cards.push(card);
      open.add(card.id);
      renderControls(); changed();
      root.querySelector(`[data-sec="${i}"] [data-card="${s.cards.length - 1}"] [data-cf="name"]`)?.focus();
    } else if (ds.cmove && c) { if (swap(s.cards, s.cards.indexOf(c), Number(ds.cmove))) { renderControls(); changed(); } }
    else if ('cdel' in ds && c) {
      const has = c.name || c.text || c.details || c.photo;
      if (has && !(await confirmDialog({ title: `Remove “${c.name || 'this card'}”?`, body: 'It leaves the draft.', ok: 'Remove', danger: true }))) return;
      s.cards.splice(s.cards.indexOf(c), 1); renderControls(); changed();
    } else if ('cphotodel' in ds && c) { c.photo = ''; renderControls(); changed(); }
    else if (ds.phdel) { s.photos.splice(Number(ds.phdel), 1); renderControls(); changed(); }
    else if (ds.phleft) { swap(s.photos, Number(ds.phleft), -1); renderControls(); changed(); }
    else if (ds.rec === 'none') { s.itemId = ''; renderControls(); changed(); }
    else if (ds.rec === 'pick') {
      const id = await pickRecording({ title: 'Add a recording', body: 'Fans can play it right in this section. Only recordings on the fan app show there.' });
      if (id) { s.itemId = id; renderControls(); changed(); }
    }
  });

  api('GET', '/api/band').then(r => { state = r; renderControls(); renderStatus(); sendAll(); })
    .catch(e => { $('#controls', root).innerHTML = html`<div class="card"><p>${e.message}</p></div>`.s; });

  return {
    destroy() {
      window.removeEventListener('resize', fitPhone);
      saveDraft.flush();
    }
  };
}
