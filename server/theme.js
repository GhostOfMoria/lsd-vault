// The fan app's look: defaults, the allowed choices, and validation.
// The Vault edits a draft copy; "Publish" copies the draft to live.

// Google Fonts, grouped by feel for the App design dropdowns. Every name was checked against
// fonts.googleapis.com. Color fonts (Nabla, Honk, Bungee Spice) are left out: they ignore the theme colors.
// Body fonts need weights 400, 600 and 700 (the browser fills in a missing 600). Heading fonts are loaded
// at 400 and 700; a font without a bold just shows regular (headings never fake a bold).
export const DISPLAY_FONT_GROUPS = {
  // The band's choice for headings (Dec 2026), after the logo's lettering.
  'Sci-fi': [
    'Oxanium', 'Michroma', 'Orbitron', 'Chakra Petch', 'Tektur', 'Audiowide', 'Quantico', 'Aldrich', 'Electrolize',
    'Jura', 'Exo 2', 'Turret Road', 'Bruno Ace', 'Zen Dots', 'Syncopate'
  ],
  'Psychedelic and groovy': [
    'Shrikhand', 'Monoton', 'Bungee Shade', 'Fascinate', 'Fascinate Inline', 'Rampart One', 'Rubik Glitch',
    'Rubik Beastly', 'Rubik Wet Paint', 'Rubik Puddles', 'Rubik Moonrocks', 'Rubik Vinyl', 'Rubik Doodle Shadow',
    'Kablammo', 'Tilt Prism', 'Codystar', 'Monofett', 'Megrim', 'Train One', 'Zen Tokyo Zoo', 'Spicy Rice',
    'Lily Script One', 'Cherry Bomb One', 'Bagel Fat One', 'Kumar One'
  ],
  'Retro poster': [
    'Righteous', 'Abril Fatface', 'Alfa Slab One', 'Bowlby One', 'Bungee', 'Bungee Inline', 'Bungee Outline',
    'Chango', 'Coiny', 'Gravitas One', 'Holtwood One SC', 'Limelight', 'Rye', 'Sancreek', 'Ultra', 'Vast Shadow',
    'Shojumaru', 'Lobster', 'Titan One', 'Luckiest Guy', 'Bangers', 'Knewave', 'Lilita One', 'Londrina Solid',
    'Londrina Shadow', 'Ewert', 'Diplomata', 'Faster One', 'Frijole', 'Plaster', 'Rammetto One'
  ],
  'Modern and bold': [
    'Climate Crisis', 'Syne', 'Unbounded', 'Dela Gothic One', 'Bricolage Grotesque', 'Big Shoulders Display',
    'Tilt Warp', 'Tilt Neon', 'Archivo Black', 'Anton', 'Bebas Neue', 'Six Caps', 'Fredoka'
  ],
  'Elegant': ['Poiret One', 'Gloock', 'Yeseva One', 'Federo', 'Playfair Display', 'Cinzel Decorative', 'DM Serif Display', 'Fraunces', 'Italiana', 'Marcellus'],
  'Hand-drawn': ['Permanent Marker', 'Rock Salt', 'Caveat Brush', 'Sedgwick Ave Display', 'Pacifico', 'Mr Dafoe', 'Gochi Hand', 'Grandstander', 'Darumadrop One', 'Mochiy Pop One'],
  'Pixel and machine': ['Press Start 2P', 'Silkscreen', 'Sixtyfour', 'Major Mono Display', 'Wallpoet', 'Bungee Hairline'],
  'Spooky': ['Creepster', 'Eater', 'Nosifer']
};
export const BODY_FONT_GROUPS = {
  'Clean': [
    'Inter', 'DM Sans', 'Work Sans', 'IBM Plex Sans', 'Manrope', 'Plus Jakarta Sans', 'Figtree', 'Instrument Sans',
    'Onest', 'Albert Sans', 'Be Vietnam Pro', 'Source Sans 3', 'Open Sans', 'Mulish', 'Karla', 'Barlow', 'Archivo',
    'Chivo', 'Nunito Sans', 'Epilogue'
  ],
  'With character': ['Space Grotesk', 'Outfit', 'Sora', 'Urbanist', 'Poppins', 'Rubik', 'Montserrat', 'Raleway', 'Josefin Sans', 'Red Hat Display', 'Bricolage Grotesque'],
  'Rounded and friendly': ['Nunito', 'Quicksand', 'Comfortaa', 'Baloo 2', 'Fredoka'],
  'Easiest to read': ['Atkinson Hyperlegible', 'Lexend'],
  'Serif': ['Lora', 'Merriweather', 'Crimson Pro', 'Fraunces', 'Playfair Display'],
  'Monospace': ['JetBrains Mono', 'IBM Plex Mono', 'Space Mono']
};
// Dates: session dates, Jam of the Week, year labels. Sci-fi first, after the band's logo.
// Loaded at weights 400 and 700 (a font with only one weight just uses that one).
export const DATE_FONT_GROUPS = {
  'Sci-fi': [
    'Oxanium', 'Michroma', 'Orbitron', 'Chakra Petch', 'Tektur', 'Audiowide', 'Quantico', 'Aldrich', 'Electrolize',
    'Jura', 'Exo 2', 'Turret Road', 'Bruno Ace', 'Zen Dots', 'Syncopate'
  ],
  'Machine': ['Share Tech Mono', 'Space Mono', 'JetBrains Mono'],
  'Plain': ['Inter', 'DM Sans', 'Space Grotesk', 'Saira']
};
export const DISPLAY_FONTS = Object.values(DISPLAY_FONT_GROUPS).flat();
export const DATE_FONTS = Object.values(DATE_FONT_GROUPS).flat();
export const BODY_FONTS = Object.values(BODY_FONT_GROUPS).flat();
export const PALETTES = ['Nebula', 'Acid', 'Sunset'];
// Home's sections, in their default order. The Jam of the Week is always pinned to the top.
export const SECTIONS = {
  jotw: 'Jam of the Week',
  news: 'News feed',
  live: 'Live show banner',
  featured: 'Featured jam',
  release: 'Newest release',
  archive: 'From the Jam Archive',
  join: 'Join banner'
};
const SECTION_IDS = Object.keys(SECTIONS);
const LOGO_RE = /^logo-[\w-]+\.(png|jpe?g|webp|gif)$/;

export const DEFAULT_THEME = {
  brand: { name: 'Love Said Demeter', tagline: 'Live improvised jams, straight from the studio', logo: '', showName: true },
  type: { display: 'Oxanium', body: 'Inter', dates: 'Oxanium', headingWeight: 700, baseSize: 16, headingScale: 1, headingCase: 'none', headingTracking: 0 },
  color: { bg: '#0b0614', panel: '#160a2a', panelOpacity: 0.84, text: '#fff6ea', muted: '#cbbfdc', accent: '#d4ff4a', accent2: '#ff4fb4' },
  background: { effect: 'liquid', palette: 'Nebula', speed: 1, dim: 0.2, calmDefault: false },
  layout: {
    sections: SECTION_IDS.map(id => ({ id, on: true })),
    cardStyle: 'glass', radius: 18, archiveColumns: 3, density: 'comfy'
  },
  nav: { jams: true, discover: true, band: true, live: true, join: true, labels: true }
};

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max, fb) => (typeof v === 'string' ? v.trim().slice(0, max) : fb);
const color = (v, fb) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fb);
const num = (v, min, max, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb);
const pick = (v, list, fb) => (list.includes(v) ? v : fb);
const bool = (v, fb) => (typeof v === 'boolean' ? v : fb);

export function sanitizeTheme(input) {
  const D = DEFAULT_THEME;
  const t = isObj(input) ? input : {};
  const g = k => (isObj(t[k]) ? t[k] : {});
  const brand = g('brand'), type = g('type'), c = g('color'), bg = g('background'), layout = g('layout'), nav = g('nav');

  const seen = new Set();
  const sections = [];
  for (const s of Array.isArray(layout.sections) ? layout.sections : D.layout.sections) {
    if (isObj(s) && SECTION_IDS.includes(s.id) && !seen.has(s.id)) {
      seen.add(s.id);
      sections.push({ id: s.id, on: bool(s.on, true) });
    }
  }
  // The Jam of the Week is pinned to the top of Home.
  const pinned = sections.findIndex(s => s.id === 'jotw');
  if (pinned > 0) sections.unshift(...sections.splice(pinned, 1));
  // A section added in a newer Vault goes where it sits in the defaults.
  D.layout.sections.forEach((s, i) => { if (!seen.has(s.id)) sections.splice(Math.min(i, sections.length), 0, { ...s }); });

  return {
    brand: {
      name: str(brand.name, 60, D.brand.name) || D.brand.name,
      tagline: str(brand.tagline, 120, D.brand.tagline),
      logo: typeof brand.logo === 'string' && LOGO_RE.test(brand.logo) ? brand.logo : '',
      showName: bool(brand.showName, D.brand.showName)
    },
    type: {
      display: pick(type.display, DISPLAY_FONTS, D.type.display),
      body: pick(type.body, BODY_FONTS, D.type.body),
      dates: pick(type.dates, DATE_FONTS, D.type.dates),
      headingWeight: pick(type.headingWeight, [400, 700], D.type.headingWeight),
      baseSize: num(type.baseSize, 14, 20, D.type.baseSize),
      headingScale: num(type.headingScale, 0.7, 1.5, D.type.headingScale),
      headingCase: pick(type.headingCase, ['none', 'uppercase'], D.type.headingCase),
      headingTracking: num(type.headingTracking, -0.05, 0.2, D.type.headingTracking)
    },
    color: {
      bg: color(c.bg, D.color.bg),
      panel: color(c.panel, D.color.panel),
      panelOpacity: num(c.panelOpacity, 0.3, 1, D.color.panelOpacity),
      text: color(c.text, D.color.text),
      muted: color(c.muted, D.color.muted),
      accent: color(c.accent, D.color.accent),
      accent2: color(c.accent2, D.color.accent2)
    },
    background: {
      effect: pick(bg.effect, ['liquid', 'gradient', 'solid'], D.background.effect),
      palette: pick(bg.palette, PALETTES, D.background.palette),
      speed: num(bg.speed, 0.2, 2.5, D.background.speed),
      dim: num(bg.dim, 0, 0.85, D.background.dim),
      calmDefault: bool(bg.calmDefault, D.background.calmDefault)
    },
    layout: {
      sections,
      cardStyle: pick(layout.cardStyle, ['glass', 'solid', 'outline'], D.layout.cardStyle),
      radius: num(layout.radius, 0, 32, D.layout.radius),
      archiveColumns: pick(layout.archiveColumns, [2, 3], D.layout.archiveColumns),
      density: pick(layout.density, ['comfy', 'compact'], D.layout.density)
    },
    nav: {
      jams: bool(nav.jams, D.nav.jams),
      discover: bool(nav.discover, D.nav.discover),
      band: bool(nav.band, D.nav.band),
      live: bool(nav.live, D.nav.live),
      join: bool(nav.join, D.nav.join),
      labels: bool(nav.labels, D.nav.labels)
    }
  };
}

export const themeOptions = () => ({
  displayFonts: DISPLAY_FONTS, bodyFonts: BODY_FONTS, dateFonts: DATE_FONTS,
  displayFontGroups: DISPLAY_FONT_GROUPS, bodyFontGroups: BODY_FONT_GROUPS, datesFontGroups: DATE_FONT_GROUPS,
  palettes: PALETTES, sections: SECTIONS
});
