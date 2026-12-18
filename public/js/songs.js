// The songs the band is working on, shared by the Songs screens, Tasks, Band notes and Home.
import { html, icon } from './ui.js';
import { store, api } from './store.js';

// In the order a song usually goes through them. `c` is one of the 8 colors ([data-c] in the CSS).
export const STAGES = [
  { id: 'idea', name: 'Idea', c: 5, hint: 'A riff, a line, a feeling' },
  { id: 'writing', name: 'Writing', c: 0, hint: 'Parts and words coming together' },
  { id: 'arranging', name: 'Arranging', c: 1, hint: 'Who plays what, and when' },
  { id: 'rehearsing', name: 'Rehearsing', c: 4, hint: 'Getting it tight' },
  { id: 'ready', name: 'Ready', c: 2, hint: 'Ready to play out or record' },
  { id: 'shelved', name: 'Shelved', c: 7, hint: 'Put aside for now' }
];
export const stageOf = id => STAGES.find(s => s.id === id) || STAGES[0];

export const songs = { list: [], at: -1 };
export const songById = id => songs.list.find(s => s.id === id) || null;

// Loads the list. With `ifChanged`, only when the server says something changed since the last load.
export async function loadSongs({ ifChanged = false } = {}) {
  if (ifChanged && songs.at >= 0 && (store.mine.songsAt ?? songs.at) === songs.at) return false;
  takeSongs(await api('GET', '/api/songs'));
  return true;
}
export function takeSongs(r) {
  songs.list = r.songs;
  songs.at = r.songsAt;
  store.mine.songsAt = r.songsAt;
  store.emit('songs');
}
export async function songCall(method, url, body) {
  const r = await api(method, url, body);
  takeSongs(r);
  return r;
}

// The facts line: "92 BPM · E minor · 7/8".
export const bpmText = n => (n == null ? '' : `${Number.isInteger(n) ? n : n.toFixed(1)} BPM`);
export const factsOf = s => [bpmText(s.bpm), s.key, s.meter].filter(Boolean);

// Open songs first by stage, newest change first within a stage.
const ORDER = Object.fromEntries(STAGES.map((s, i) => [s.id, i]));
export const sortSongs = list => [...list].sort((a, z) => ORDER[a.stage] - ORDER[z.stage] || z.updatedAt - a.updatedAt);

// A small link to a song, used on task rows.
export const songChip = s => html`<a class="tchip tsong" href="#/songs/${s.id}" data-c="${stageOf(s.stage).c}">${icon('song', 13)}<span>${s.title}</span></a>`;

// Choices for a song dropdown: the song already picked always shows, shelved ones otherwise don't.
export function songOptions(selected = null) {
  const list = sortSongs(songs.list.filter(s => s.stage !== 'shelved' || s.id === selected));
  return html`<option value="">No song</option>${list.map(s => html`<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${s.title}</option>`)}`;
}
