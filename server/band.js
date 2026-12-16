// The fan app's Band pages: the story, who plays what, the gear, the studio, and any section the band adds.
// The Vault edits a draft copy; "Publish" copies the draft to live, the same way as the app design.

export const SECTION_TYPES = {
  text: 'Text and photos',
  people: 'People',
  gear: 'Gear'
};

// Photos uploaded for the Band pages: img-<random>.<ext>, kept in <library>/.vault/brand.
const IMAGE_RE = /^img-[\w-]{6,40}\.(jpe?g|png|webp|gif)$/;
export const isImageName = v => typeof v === 'string' && IMAGE_RE.test(v);
const ID_RE = /^[\w-]{1,40}$/;

export const DEFAULT_BAND = {
  sections: [
    { id: 'bio', type: 'text', title: 'The band', on: true, text: '', photos: [], itemId: '' },
    { id: 'members', type: 'people', title: 'Who plays what', on: true, cards: [] },
    { id: 'gear', type: 'gear', title: 'Gear', on: true, cards: [] },
    { id: 'studio', type: 'text', title: 'Studio tour', on: true, text: '', photos: [], itemId: '' }
  ]
};

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const line = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max) : '');
// Longer text keeps its line breaks.
export const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max) : '');
const bool = (v, fb) => (typeof v === 'boolean' ? v : fb);
const shortId = () => Math.random().toString(36).slice(2, 10);

function uniqueId(v, seen) {
  let id = typeof v === 'string' && ID_RE.test(v) ? v : shortId();
  while (seen.has(id)) id = shortId();
  seen.add(id);
  return id;
}

export function sanitizeBand(input) {
  const src = isObj(input) && Array.isArray(input.sections) ? input.sections : DEFAULT_BAND.sections;
  const seen = new Set();
  const sections = [];
  for (const s of src) {
    if (sections.length >= 20) break;
    if (!isObj(s) || !SECTION_TYPES[s.type]) continue;
    const out = { id: uniqueId(s.id, seen), type: s.type, title: line(s.title, 80), on: bool(s.on, true) };
    if (s.type === 'text') {
      out.text = text(s.text, 10000);
      out.photos = [...new Set((Array.isArray(s.photos) ? s.photos : []).filter(isImageName))].slice(0, 12);
      out.itemId = typeof s.itemId === 'string' && ID_RE.test(s.itemId) ? s.itemId : '';
    } else {
      const cardIds = new Set();
      out.cards = (Array.isArray(s.cards) ? s.cards : []).filter(isObj).slice(0, 40).map(c => ({
        id: uniqueId(c.id, cardIds),
        name: line(c.name, 80),
        role: line(c.role, 80),
        text: text(c.text, 4000),
        details: text(c.details, 3000),
        photo: isImageName(c.photo) ? c.photo : ''
      }));
    }
    sections.push(out);
  }
  return { sections };
}

// Every photo a copy of the pages uses.
export function bandImages(band) {
  const out = new Set();
  for (const s of band?.sections || []) {
    for (const p of s.photos || []) out.add(p);
    for (const c of s.cards || []) if (c.photo) out.add(c.photo);
  }
  return out;
}

// What fans see: sections that are switched on and have something in them.
export function visibleSections(band, itemVisible) {
  const out = [];
  for (const s of band.sections) {
    if (!s.on) continue;
    if (s.type === 'text') {
      const itemId = s.itemId && itemVisible(s.itemId) ? s.itemId : '';
      if (!s.text.trim() && !s.photos.length && !itemId) continue;
      out.push({ ...s, itemId });
    } else {
      const cards = s.cards.filter(c => c.name.trim() || c.text.trim() || c.photo);
      if (cards.length) out.push({ ...s, cards });
    }
  }
  return out;
}
