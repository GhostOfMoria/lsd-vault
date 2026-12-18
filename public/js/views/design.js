// App design: the fan app's fonts, colors, background and layout, with a live phone preview.
// Changes save as a draft automatically. Fans only see them after "Publish to fan app".
import { html, raw, icon, $, $$, toast, confirmDialog, debounce, timeAgo } from '../ui.js';
import { api } from '../store.js';

const PRESETS = [
  { name: 'Nebula', note: 'The prototype look', type: { display: 'Shrikhand', body: 'Inter', dates: 'Oxanium' }, color: { bg: '#0b0614', panel: '#160a2a', text: '#fff6ea', muted: '#cbbfdc', accent: '#d4ff4a', accent2: '#ff4fb4' }, background: { effect: 'liquid', palette: 'Nebula', speed: 1, dim: 0.2 } },
  { name: 'Acid', note: 'Loud and electric', type: { display: 'Righteous', body: 'Space Grotesk', dates: 'Orbitron' }, color: { bg: '#050a06', panel: '#0e1a10', text: '#f3ffe8', muted: '#b9d4ae', accent: '#f6ff3d', accent2: '#31f2c8' }, background: { effect: 'liquid', palette: 'Acid', speed: 1.3, dim: 0.25 } },
  { name: 'Sunset', note: 'Warm and hazy', type: { display: 'Fascinate', body: 'DM Sans', dates: 'Michroma' }, color: { bg: '#140608', panel: '#2a0d14', text: '#fff1e6', muted: '#e3c2b5', accent: '#ffb84a', accent2: '#ff5f7e' }, background: { effect: 'liquid', palette: 'Sunset', speed: 0.8, dim: 0.25 } },
  { name: 'Calm night', note: 'Easy on the eyes', type: { display: 'Syne', body: 'Manrope', dates: 'Jura' }, color: { bg: '#0a0d14', panel: '#121826', text: '#eef2fa', muted: '#aab4c8', accent: '#8ad8ff', accent2: '#c49bff' }, background: { effect: 'gradient', palette: 'Nebula', speed: 0.5, dim: 0.45 } }
];
const COLOR_FIELDS = [['bg', 'Background'], ['panel', 'Panels'], ['text', 'Text'], ['muted', 'Quiet text'], ['accent', 'Accent'], ['accent2', 'Second accent']];
const SCREENS = [['#/', 'Home'], ['#/jams', 'Jams'], ['#/jam/sample', 'Jam page'], ['#/discover', 'Discover'], ['#/band', 'Band'], ['#/join', 'Join']];

// WCAG contrast ratio between two hex colors.
function lum(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Panels sit on the background at some opacity; mix them to check contrast on what fans actually see.
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, '0')).join('');

const getPath = (o, k) => k.split('.').reduce((x, p) => x?.[p], o);
function setPath(o, k, v) { const ps = k.split('.'); const last = ps.pop(); ps.reduce((x, p) => x[p], o)[last] = v; }

export default function DesignView(root) {
  let state = null; // { draft, live, changed, publishedAt, publishedBy, options }
  let screen = '#/';

  root.innerHTML = html`
    <div class="design-bar">
      <div class="st" id="st"></div>
      <span class="spacer"></span>
      <button class="btn ghost sm" id="discard">Discard changes</button>
      <a class="btn sm" href="/fan/" target="_blank" rel="noopener">${icon('external', 14)} Open fan app</a>
      <button class="btn primary sm" id="publish">${icon('send', 14)} Publish to fan app</button>
    </div>
    <div class="page">
      <div class="page-head"><div><h1>App design</h1><p>Shape how the fan app looks and feels. Everything saves as a draft as you go. Fans see it only when you press Publish.</p></div></div>
      <div class="design-grid">
        <div id="controls"><div class="card"><span class="spinner"></span> Loading…</div></div>
        <div class="preview-col">
          <div class="preview-tabs"><div class="seg" role="group" aria-label="Preview screen" id="screens">${SCREENS.map(([h, l]) => html`<button data-h="${h}" aria-pressed="${h === screen}">${l}</button>`)}</div></div>
          <div id="phoneWrap"><div class="phone" id="phone"><iframe id="preview" title="Fan app preview" src="/fan/?preview=1#/"></iframe></div></div>
          <p class="faint small" style="text-align:center;margin-top:12px">Live preview of your draft, with the recordings you’ve put on the fan app.</p>
        </div>
      </div>
    </div>`.s;

  const frame = $('#preview', root);
  const send = msg => { try { frame.contentWindow?.postMessage(msg, location.origin); } catch { /* preview not ready */ } };
  frame.addEventListener('load', () => { if (state) send({ type: 'theme', theme: state.draft }); send({ type: 'nav', hash: screen }); });

  function fitPhone() {
    const wrap = $('#phoneWrap', root), phone = $('#phone', root);
    if (!wrap || !phone) return;
    const avail = window.innerHeight - 260;
    const s = Math.max(0.55, Math.min(1, avail / 800));
    phone.style.transform = `scale(${s})`;
    wrap.style.height = `${800 * s}px`;
  }
  fitPhone();
  window.addEventListener('resize', fitPhone);

  // Keep the local draft (the user may still be dragging a slider); take the rest from the server.
  async function putDraft() {
    const r = await api('PUT', '/api/theme/draft', { theme: state.draft });
    state = { ...r, draft: state.draft };
    renderStatus();
  }
  const saveDraft = debounce(() => putDraft().catch(e => toast(e.message, 'err')), 500);
  function changed() {
    send({ type: 'theme', theme: state.draft });
    state.changed = true;
    renderStatus();
    saveDraft();
  }

  function renderStatus() {
    $('#st', root).innerHTML = state.changed
      ? html`<span class="dot draft"></span><span><b style="color:var(--text)">Draft</b> · fans still see the last published design</span>`.s
      : html`<span class="dot"></span><span><b style="color:var(--text)">Published</b>${state.publishedAt ? ` · ${timeAgo(state.publishedAt)}${state.publishedBy ? ` by ${state.publishedBy}` : ''}` : ' · the starting design'}</span>`.s;
    $('#publish', root).disabled = !state.changed;
    $('#discard', root).disabled = !state.changed;
  }

  const range = (k, label, min, max, step, fmt) => html`<div class="field"><label for="r-${k}">${label}</label><div class="range-row"><input type="range" id="r-${k}" data-k="${k}" data-num min="${min}" max="${max}" step="${step}" value="${getPath(state.draft, k)}"><output data-out="${k}">${fmt(getPath(state.draft, k))}</output></div></div>`;
  const seg = (k, opts, label) => html`<div class="field"><span class="label">${label}</span><div class="seg" role="group" aria-label="${label}">${opts.map(([v, l]) => html`<button data-k="${k}" data-v="${v}" aria-pressed="${String(getPath(state.draft, k)) === String(v)}">${l}</button>`)}</div></div>`;
  const sw = (k, label, hint) => html`<label class="switch"><span><b class="small">${label}</b>${hint ? html`<br><span class="faint small">${hint}</span>` : ''}</span><input type="checkbox" data-k="${k}" ${getPath(state.draft, k) ? 'checked' : ''}></label>`;
  const fmts = { px: v => `${v}px`, x: v => `${Number(v).toFixed(2)}×`, em: v => `${Number(v).toFixed(2)}em`, pct: v => `${Math.round(v * 100)}%` };

  function contrastHTML() {
    const c = state.draft.color;
    const panel = mix(c.panel, c.bg, c.panelOpacity);
    const checks = [['Text on panels', ratio(c.text, panel), 4.5], ['Quiet text on panels', ratio(c.muted, panel), 4.5], ['Accent on background', ratio(c.accent, c.bg), 3]];
    return html`${checks.map(([l, r, min]) => html`<span class="contrast ${r >= min ? 'good' : 'bad'}">${icon(r >= min ? 'check' : 'info', 13)}${l}: ${r.toFixed(1)}:1${r >= min ? '' : ' (hard to read)'}</span>`)}`;
  }

  // ---------- font dropdowns ----------
  // Each font shows itself. Only the sample's letters are fetched (Google Fonts "text="), so a list of
  // 100 fonts stays light. Moving through the list tries the font on in the phone preview.
  const FONT_LABEL = { display: 'Headings', body: 'Body text', dates: 'Dates' };
  const SAMPLES = { body: 'Hear the whole jam, straight from the studio', dates: 'Saturday, Nov 21, 2026' };
  const fontSample = which => (which === 'display' ? state.draft.brand.name || 'Love Said Demeter' : SAMPLES[which]);
  const fontGroups = which => state.options[`${which}FontGroups`] || {};

  function loadSampleFonts(which) {
    const fams = Object.values(fontGroups(which)).flat().map(f => 'family=' + f.replace(/ /g, '+')).join('&');
    const text = [...new Set(fontSample(which))].join('');
    const href = `https://fonts.googleapis.com/css2?${fams}&text=${encodeURIComponent(text)}&display=swap`;
    if ([...document.querySelectorAll('link[data-sample-fonts]')].some(l => l.href === href)) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.dataset.sampleFonts = which;
    l.href = href;
    document.head.append(l);
  }
  // The heading sample is the band name, so a new name needs its letters fetched too.
  const refreshNameFonts = debounce(() => loadSampleFonts('display'), 700);

  const fontPicker = which => {
    const f = state.draft.type[which];
    return html`<div class="field"><span class="label" id="fpl-${which}">${FONT_LABEL[which]}</span>
      <div class="fpick" data-fpick="${which}">
        <button type="button" class="fpick-btn" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="fpl-${which} fpn-${which}">
          <span class="fpick-sample ${which}" style="font-family:'${f}', var(--font)">${fontSample(which)}</span>
          <span class="fpick-name" id="fpn-${which}">${f}</span>${icon('down', 16)}
        </button>
      </div></div>`;
  };

  let pick = null; // the open dropdown
  const tryOn = debounce((which, v) => send({ type: 'theme', theme: { ...state.draft, type: { ...state.draft.type, [which]: v } } }), 150);

  function openPicker(which) {
    closePicker();
    const wrap = root.querySelector(`[data-fpick="${which}"]`);
    if (!wrap) return;
    const btn = wrap.querySelector('.fpick-btn');
    const count = Object.values(fontGroups(which)).flat().length;
    const pop = document.createElement('div');
    pop.className = 'fpick-pop';
    pop.innerHTML = html`<div class="fpick-search">${icon('search', 15)}<input type="search" role="combobox" aria-expanded="true" aria-controls="fpo-list-${which}" aria-autocomplete="list" aria-label="Search ${FONT_LABEL[which].toLowerCase()} fonts" placeholder="Search ${count} fonts" autocomplete="off" spellcheck="false"></div>
      <div class="fpick-list" role="listbox" id="fpo-list-${which}" aria-label="${FONT_LABEL[which]} fonts"></div>`.s;
    wrap.append(pop);
    btn.setAttribute('aria-expanded', 'true');
    const input = pop.querySelector('input');
    pick = { which, wrap, btn, pop, input, list: pop.querySelector('.fpick-list'), names: [], active: -1 };
    renderPickList();
    input.addEventListener('input', () => renderPickList());
    input.addEventListener('keydown', pickKeys);
    pop.addEventListener('pointermove', e => { const o = e.target.closest('[data-fopt]'); if (o && Number(o.dataset.fopt) !== pick?.active) setActive(Number(o.dataset.fopt), false); });
    document.addEventListener('pointerdown', outside, true);
    input.focus();
  }

  function renderPickList() {
    const { which, input, list } = pick;
    const q = input.value.trim().toLowerCase();
    const current = state.draft.type[which];
    const sample = fontSample(which);
    pick.names = [];
    const groups = Object.entries(fontGroups(which)).map(([g, fonts], gi) => {
      const hit = !q || g.toLowerCase().includes(q) ? fonts : fonts.filter(f => f.toLowerCase().includes(q));
      if (!hit.length) return '';
      return html`<div role="group" aria-labelledby="fpg-${which}-${gi}"><div class="fpick-gl" id="fpg-${which}-${gi}">${g}</div>${hit.map(f => {
        const i = pick.names.push(f) - 1;
        return html`<div role="option" class="fpick-opt" id="fpo-${which}-${i}" data-fopt="${i}" aria-selected="${f === current}"><span class="fpick-sample ${which}" style="font-family:'${f}', var(--font)">${sample}</span><small>${f}</small>${f === current ? icon('check', 15) : ''}</div>`;
      })}</div>`;
    });
    list.innerHTML = pick.names.length ? html`${groups}`.s : html`<p class="fpick-none">No fonts match “${input.value.trim()}”.</p>`.s;
    const cur = pick.names.indexOf(current);
    setActive(cur >= 0 && !q ? cur : pick.names.length ? 0 : -1, false, 'center');
  }

  function setActive(i, preview = true, block = 'nearest') {
    if (!pick) return;
    pick.list.querySelector('.fpick-opt.active')?.classList.remove('active');
    pick.active = i;
    const el = i >= 0 ? pick.list.querySelector(`#fpo-${pick.which}-${i}`) : null;
    if (!el) { pick.input.removeAttribute('aria-activedescendant'); return; }
    el.classList.add('active');
    pick.input.setAttribute('aria-activedescendant', el.id);
    if (block) el.scrollIntoView({ block });
    if (preview) tryOn(pick.which, pick.names[i]);
  }

  function pickKeys(e) {
    const n = pick.names.length;
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step && n) { e.preventDefault(); setActive(Math.max(0, Math.min(n - 1, (pick.active < 0 ? -1 : pick.active) + step))); }
    else if (e.key === 'Enter') { e.preventDefault(); if (pick.active >= 0) choose(pick.active); }
    else if (e.key === 'Escape') { e.preventDefault(); closePicker(true); }
    else if (e.key === 'Tab') closePicker();
  }

  function choose(i) {
    const { which, names } = pick;
    state.draft.type[which] = names[i];
    closePicker(true, true);
    const wrap = root.querySelector(`[data-fpick="${which}"]`);
    wrap.querySelector('.fpick-sample').style.fontFamily = `'${names[i]}', var(--font)`;
    wrap.querySelector('.fpick-name').textContent = names[i];
    changed();
  }

  // Closing without choosing puts the preview back to the draft.
  function closePicker(refocus = false, chosen = false) {
    if (!pick) return;
    const { pop, btn } = pick;
    pick = null;
    tryOn.cancel();
    document.removeEventListener('pointerdown', outside, true);
    pop.remove();
    btn.setAttribute('aria-expanded', 'false');
    if (!chosen) send({ type: 'theme', theme: state.draft });
    if (refocus) btn.focus();
  }
  function outside(e) { if (pick && !pick.wrap.contains(e.target)) closePicker(); }

  function renderControls() {
    closePicker();
    const d = state.draft, o = state.options;
    loadSampleFonts('display');
    loadSampleFonts('body');
    loadSampleFonts('dates');
    $('#controls', root).innerHTML = html`
      <section class="card">
        <div class="card-head"><div><h2>Starting points</h2><p>Pick one, then fine-tune below. Sets fonts, colors and the background.</p></div></div>
        <div class="presets">${PRESETS.map((p, i) => html`<button class="preset" data-preset="${i}"><span class="sw" style="display:block;background:linear-gradient(120deg, ${p.color.bg} 0 30%, ${p.color.accent2} 30% 55%, ${p.color.accent} 55% 75%, ${p.color.panel} 75%)"></span><b>${p.name}<br><span class="faint small" style="font-weight:400">${p.note}</span></b></button>`)}</div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Band name and logo</h2><p>Shown at the top of every screen.</p></div></div>
        <div class="fields">
          <div class="logo-box">
            <div class="lg">${d.brand.logo ? html`<img src="/fan-media/logo/${d.brand.logo}" alt="Band logo">` : 'No logo'}</div>
            <div style="display:grid;gap:8px">
              <label class="btn sm">${icon('upload', 14)} ${d.brand.logo ? 'Replace logo' : 'Upload logo'}<input type="file" id="logo" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
              ${d.brand.logo ? html`<button class="btn ghost sm" id="noLogo">Remove</button>` : html`<span class="faint small">PNG with a transparent background works best.</span>`}
            </div>
          </div>
          <div class="field"><label for="bn">Name</label><input id="bn" type="text" data-k="brand.name" maxlength="60" value="${d.brand.name}"></div>
          <div class="field"><label for="tl">Tagline</label><input id="tl" type="text" data-k="brand.tagline" maxlength="120" value="${d.brand.tagline}"></div>
          ${sw('brand.showName', 'Show the name next to the logo', 'Turn off if the logo already spells out the name.')}
        </div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Fonts</h2><p>A display font for big headings, a body font for everything else, and a font for dates (jam dates, Jam of the Week, years).</p></div></div>
        <div class="fields">
          ${fontPicker('display')}
          ${fontPicker('body')}
          ${fontPicker('dates')}
          <div class="row-2">${range('type.baseSize', 'Text size', 14, 20, 1, fmts.px)}${range('type.headingScale', 'Heading size', 0.7, 1.5, 0.05, fmts.x)}</div>
          <div class="row-2">${range('type.headingTracking', 'Heading letter spacing', -0.05, 0.2, 0.01, fmts.em)}${seg('type.headingCase', [['none', 'Aa'], ['uppercase', 'AA']], 'Heading case')}</div>
          <div class="row-2">${seg('type.headingWeight', [[400, 'Regular'], [700, 'Bold']], 'Heading weight')}<p class="faint small" style="align-self:end">Some heading fonts only come in one weight. They look the same either way.</p></div>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Colors</h2><p>Keep text easy to read over the moving background.</p></div></div>
        <div class="colors">${COLOR_FIELDS.map(([k, l]) => html`<div class="field"><label for="c-${k}">${l}</label><div class="color-field"><input type="color" id="c-${k}" data-k="color.${k}" value="${d.color[k]}" aria-label="${l} color"><input type="text" data-k="color.${k}" data-hex value="${d.color[k]}" maxlength="7" aria-label="${l} hex code"></div></div>`)}</div>
        <div style="margin-top:14px">${range('color.panelOpacity', 'Panel opacity', 0.3, 1, 0.02, fmts.pct)}</div>
        <div id="contrast" style="display:flex;flex-direction:column;gap:4px;margin-top:12px">${contrastHTML()}</div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Background</h2><p>The liquid light show behind every screen. It pulses when music plays and calms down for fans who ask for less motion.</p></div></div>
        <div class="fields">
          ${seg('background.effect', [['liquid', 'Liquid light'], ['gradient', 'Soft gradient'], ['solid', 'Solid color']], 'Effect')}
          ${seg('background.palette', o.palettes.map(p => [p, p]), 'Colors')}
          <div class="row-2">${range('background.speed', 'Motion speed', 0.2, 2.5, 0.1, fmts.x)}${range('background.dim', 'Dim the background', 0, 0.85, 0.05, fmts.pct)}</div>
          ${sw('background.calmDefault', 'Start in calm mode', 'Slower, softer motion until a fan turns it off.')}
        </div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Home screen layout</h2><p>Choose which sections show and in what order.</p></div></div>
        <div class="fields">
          <div class="section-list">${d.layout.sections.map((s, i, all) => html`<div class="section-item ${s.on ? '' : 'off'}">
            <span class="nm">${o.sections[s.id]}${s.id === 'jotw' ? html` <span class="faint small">· pinned to the top</span>` : ''}</span>
            <button class="icon-btn" data-move="${i}" data-dir="-1" aria-label="Move ${o.sections[s.id]} up" ${s.id === 'jotw' ? raw('style="visibility:hidden"') : ''} ${i === 0 || s.id === 'jotw' || all[i - 1]?.id === 'jotw' ? 'disabled' : ''}>${icon('up', 16)}</button>
            <button class="icon-btn" data-move="${i}" data-dir="1" aria-label="Move ${o.sections[s.id]} down" ${s.id === 'jotw' ? raw('style="visibility:hidden"') : ''} ${i === all.length - 1 || s.id === 'jotw' ? 'disabled' : ''}>${icon('down', 16)}</button>
            <label class="switch"><span class="sr">Show ${o.sections[s.id]}</span><input type="checkbox" data-section="${i}" ${s.on ? 'checked' : ''}></label>
          </div>`)}</div>
          ${seg('layout.cardStyle', [['glass', 'Glass'], ['solid', 'Solid'], ['outline', 'Outline']], 'Card style')}
          ${range('layout.radius', 'Corner roundness', 0, 32, 1, fmts.px)}
          <div class="row-2">${seg('layout.archiveColumns', [[2, '2 across'], [3, '3 across']], 'Archive tiles')}${seg('layout.density', [['comfy', 'Roomy'], ['compact', 'Compact']], 'Spacing')}</div>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><div><h2>Navigation</h2><p>The tab bar at the bottom of the fan app. Home is always there.</p></div></div>
        <div class="fields">
          ${sw('nav.jams', 'Jams tab', 'The full Jam Archive.')}
          ${sw('nav.discover', 'Discover tab', 'Jam of the Week and the band’s top picks. Set them up under Discover.')}
          ${sw('nav.band', 'Band tab', 'Your story, members, gear and studio. Write them under Band pages.')}
          ${sw('nav.live', 'Live tab', 'Live shows and chat.')}
          ${sw('nav.join', 'Join tab', 'Memberships.')}
          ${sw('nav.labels', 'Show labels under the icons')}
        </div>
      </section>`.s;
  }

  // ---------- events ----------
  const NUMERIC = new Set(['layout.archiveColumns', 'type.headingWeight']);
  root.addEventListener('input', e => {
    const k = e.target.dataset.k;
    if (!k || !state) return;
    if (e.target.type === 'checkbox') return;
    let v = e.target.value;
    if (e.target.dataset.hex) { if (!/^#[0-9a-f]{6}$/i.test(v)) return; v = v.toLowerCase(); const twin = root.querySelector(`input[type="color"][data-k="${k}"]`); if (twin) twin.value = v; }
    else if (e.target.type === 'color') { const twin = root.querySelector(`input[data-hex][data-k="${k}"]`); if (twin) twin.value = v; }
    if ('num' in e.target.dataset) v = Number(v);
    setPath(state.draft, k, v);
    const out = root.querySelector(`[data-out="${k}"]`);
    if (out) out.textContent = { 'type.baseSize': fmts.px, 'type.headingScale': fmts.x, 'type.headingTracking': fmts.em, 'color.panelOpacity': fmts.pct, 'background.speed': fmts.x, 'background.dim': fmts.pct, 'layout.radius': fmts.px }[k]?.(v) ?? v;
    if (k.startsWith('color.')) $('#contrast', root).innerHTML = contrastHTML().s;
    if (k === 'brand.name') { const s = root.querySelector('.fpick-btn .fpick-sample.display'); if (s) s.textContent = fontSample('display'); refreshNameFonts(); }
    changed();
  });

  root.addEventListener('change', async e => {
    if (!state) return;
    if (e.target.type === 'checkbox' && e.target.dataset.k) { setPath(state.draft, e.target.dataset.k, e.target.checked); changed(); }
    if (e.target.dataset.section != null) {
      const s = state.draft.layout.sections[Number(e.target.dataset.section)];
      s.on = e.target.checked;
      e.target.closest('.section-item').classList.toggle('off', !s.on);
      changed();
    }
    if (e.target.id === 'logo' && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.size > 5e6) return toast('Keep the logo under 5 MB.', 'err');
      try {
        saveDraft.cancel();
        await putDraft();
        const res = await fetch('/api/brand/logo', { method: 'PUT', headers: { 'X-Vault': '1', 'Content-Type': file.type }, body: file });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        state = data;
        state.changed = true;
        renderControls(); renderStatus();
        send({ type: 'theme', theme: state.draft });
        toast('Logo added to the draft.');
      } catch (err) { toast(err.message || 'The logo didn’t upload.', 'err'); }
    }
  });

  root.addEventListener('click', async e => {
    if (!state) return;
    const scr = e.target.closest('#screens button');
    if (scr) { screen = scr.dataset.h; $$('#screens button', root).forEach(b => b.setAttribute('aria-pressed', String(b === scr))); send({ type: 'nav', hash: screen }); return; }
    const preset = e.target.closest('[data-preset]');
    if (preset) {
      const p = PRESETS[Number(preset.dataset.preset)];
      Object.assign(state.draft.type, p.type);
      Object.assign(state.draft.color, p.color);
      Object.assign(state.draft.background, p.background);
      renderControls(); changed();
      return;
    }
    const opt = e.target.closest('[data-fopt]');
    if (opt && pick) { choose(Number(opt.dataset.fopt)); return; }
    const fbtn = e.target.closest('.fpick-btn');
    if (fbtn) {
      const which = fbtn.parentElement.dataset.fpick;
      if (pick?.which === which) closePicker(true); else openPicker(which);
      return;
    }
    const segBtn = e.target.closest('.seg button[data-k]');
    if (segBtn) {
      const k = segBtn.dataset.k;
      setPath(state.draft, k, NUMERIC.has(k) ? Number(segBtn.dataset.v) : segBtn.dataset.v);
      segBtn.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === segBtn)));
      changed();
      return;
    }
    const mv = e.target.closest('[data-move]');
    if (mv) {
      const i = Number(mv.dataset.move), j = i + Number(mv.dataset.dir);
      const list = state.draft.layout.sections;
      [list[i], list[j]] = [list[j], list[i]];
      renderControls(); changed();
      root.querySelector(`[data-move="${j}"][data-dir="${mv.dataset.dir}"]`)?.focus();
      return;
    }
    if (e.target.closest('#noLogo')) { state.draft.brand.logo = ''; renderControls(); changed(); return; }
    if (e.target.closest('#publish')) {
      try {
        saveDraft.cancel();
        await putDraft();
        state = await api('POST', '/api/theme/publish');
        renderStatus();
        toast('Published. The fan app now uses this design.');
      } catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (e.target.closest('#discard')) {
      if (!(await confirmDialog({ title: 'Discard your changes?', body: 'The draft goes back to the design fans see now.', ok: 'Discard', danger: true }))) return;
      try { state = await api('POST', '/api/theme/discard'); renderControls(); renderStatus(); send({ type: 'theme', theme: state.draft }); }
      catch (err) { toast(err.message, 'err'); }
    }
  });

  api('GET', '/api/theme').then(t => {
    state = t;
    renderControls();
    renderStatus();
    send({ type: 'theme', theme: state.draft });
  }).catch(e => toast(e.message, 'err'));

  return {
    destroy() {
      closePicker();
      refreshNameFonts.cancel();
      if (state) saveDraft.flush();
      window.removeEventListener('resize', fitPhone);
    }
  };
}
