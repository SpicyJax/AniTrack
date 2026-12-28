// Pure logic: no network, no DOM. Tested by core.test.mjs.

export const KINDS = { anime: 'Anime', manga: 'Manga', movie: 'Movies', book: 'Books' };
export const STATUSES = { done: 'Finished', doing: 'In progress', want: 'Want to' };

// One genre vocabulary shared by all four kinds, so taste carries across them.
const GENRE_PATTERNS = {
  Action: /\baction\b|martial arts|superhero/i,
  Adventure: /adventure/i,
  Comedy: /comed(y|ies)|humou?r|satir/i,
  Crime: /\bcrime|gangster|heist|detective/i,
  Drama: /\bdrama/i,
  Fantasy: /fantasy|\bmagic\b|wizard/i,
  Historical: /histor(y|ical)|period drama/i,
  Horror: /horror|vampire|zombie/i,
  Mystery: /myster(y|ies)|whodunit/i,
  Psychological: /psychological/i,
  Romance: /roman(ce|tic)|love stor/i,
  'Sci-Fi': /sci-fi|science[ -]fiction|space opera|cyberpunk|dystopia/i,
  Sports: /\bsports?\b/i,
  Supernatural: /supernatural|ghost/i,
  Thriller: /thriller|suspense/i,
  War: /\bwar\b/i,
};
export const GENRES = Object.keys(GENRE_PATTERNS);

export function genresFrom(text) {
  return GENRES.filter((g) => GENRE_PATTERNS[g].test(text));
}

export function norm(title) {
  return (title || '')
    .replace(/\([^)]*\)/g, '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

// "Show Season 2" and "Show Part 2" share one encyclopedia article: "Show".
export function baseTitle(title) {
  return title
    .replace(/[\s:–-]+(\d+(st|nd|rd|th) season|season \d+|(final|second|third) season|part \d+|cour \d+).*$/i, '')
    .trim();
}

// The same film can arrive as an AniList anime and as a movie; the same light
// novel as AniList manga and as a book. Compare by what the thing really is.
function medium(item) {
  if (item.kind === 'anime' && item.format === 'Movie') return 'movie';
  if (item.kind === 'manga' && item.format === 'Light novel') return 'book';
  return item.kind;
}

export function identity(item) {
  const m = medium(item);
  const names = [item.title, item.alt].map(norm).filter(Boolean);
  return [item.id, ...names.map((n) => `${m}:${n}`)];
}

// Which finished titles drive recommendations: the latest liked ones, so
// finishing something changes the page at once, plus the all-time favourites.
export function pickSources(library, limit = 8) {
  const liked = library.filter((e) => e.status === 'done' && (e.rating == null || e.rating >= 6));
  const recent = [...liked].sort((a, b) => b.updated - a.updated).slice(0, Math.ceil(limit / 2));
  const best = liked
    .filter((e) => !recent.includes(e))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.updated - a.updated);
  return [...recent, ...best].slice(0, limit);
}

// -1..1 per genre; pulled toward 0 while there are only a few ratings.
export function genreTaste(library) {
  const sums = {};
  for (const e of library) {
    if (e.rating == null) continue;
    for (const g of e.genres) {
      const s = (sums[g] ??= { total: 0, n: 0 });
      s.total += (e.rating - 5.5) / 4.5;
      s.n++;
    }
  }
  return Object.fromEntries(Object.entries(sums).map(([g, s]) => [g, s.total / (s.n + 2)]));
}

// results: [{ source: entry, items: [item, best first] }]
// Returns { anime: [...], manga: [...], movie: [...], book: [...] } with
// `because` (source titles) on each item. A finished movie says more about which
// movie to watch than a finished anime does, so matches across kinds count less. Anything already logged is left out.
export function rank(library, results) {
  const known = new Set(library.flatMap(identity));
  const taste = genreTaste(library);
  const found = new Map();
  const picks = [];

  for (const { source, items } of results) {
    const weight = source.rating == null ? 0.5 : (source.rating - 5) / 5;
    const position = {};
    for (const item of items) {
      const i = (position[item.kind] = (position[item.kind] ?? -1) + 1);
      const ids = identity(item);
      if (ids.some((id) => known.has(id))) continue;
      let pick = ids.map((id) => found.get(id)).find(Boolean);
      if (!pick) {
        const liked = item.genres.map((g) => taste[g] ?? 0);
        const fit = liked.length ? liked.reduce((a, b) => a + b, 0) / liked.length : 0;
        pick = { ...item, because: [], points: fit * 0.6 };
        picks.push(pick);
      }
      for (const id of ids) found.set(id, pick);
      if (item.fans && !(pick.fans?.votes >= item.fans.votes)) pick.fans = item.fans;
      if (pick.because.includes(source.title)) continue;
      pick.because.push(source.title);
      const alike = item.genres.some((g) => source.genres.includes(g));
      pick.points += (weight * (alike ? 1 : 0.55) * (item.kind === source.kind ? 1 : 0.6)) / (1 + i * 0.15);
    }
  }

  picks.sort((a, b) => b.points - a.points);
  return Object.fromEntries(Object.keys(KINDS).map((k) => [k, picks.filter((p) => p.kind === k).slice(0, 20)]));
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const link = (v) => (typeof v === 'string' && v.startsWith('https://') ? v : '');

// Backup files come from outside the app, so rebuild each entry field by field.
export function readBackup(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('That file is not a Next Up backup.');
  }
  if (data?.app !== 'next-up' || !Array.isArray(data.entries)) {
    throw new Error('That file is not a Next Up backup.');
  }
  return data.entries
    .filter((e) => e && typeof e.id === 'string' && text(e.title, 1) && Object.hasOwn(KINDS, e.kind) && Object.hasOwn(STATUSES, e.status))
    .map((e) => ({
      id: e.id.slice(0, 200),
      kind: e.kind,
      title: text(e.title, 500),
      alt: text(e.alt, 500),
      format: text(e.format, 50),
      year: Number.isInteger(e.year) ? e.year : null,
      cover: link(e.cover),
      url: link(e.url),
      wiki: text(e.wiki, 500),
      synopsis: text(e.synopsis, 10000),
      genres: Array.isArray(e.genres) ? e.genres.filter((g) => typeof g === 'string').slice(0, 30) : [],
      score: Number.isFinite(e.score) ? e.score : null,
      status: e.status,
      rating: Number.isInteger(e.rating) && e.rating >= 1 && e.rating <= 10 ? e.rating : null,
      updated: Number.isFinite(e.updated) ? e.updated : 0,
    }));
}

export function writeBackup(entries) {
  return JSON.stringify({ app: 'next-up', version: 1, saved: new Date().toISOString(), entries });
}
