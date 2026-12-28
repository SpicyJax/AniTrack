// Pure logic: no network, no DOM. Tested by core.test.mjs.

export const KINDS = { anime: 'Anime', manga: 'Manga', tv: 'TV shows', movie: 'Movies', book: 'Books' };
export const STATUSES = { done: 'Finished', doing: 'In progress', want: 'Want to', no: 'Not interested' };
// Why a title was turned down. `series` also hides related titles;
// `genre` makes similar ones less likely.
export const REASONS = ['genre', 'series', 'title'];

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

const words = (title) =>
  baseTitle(title.replace(/\([^)]*\)/g, ''))
    .normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

// How much of its score a title keeps, given the genres turned down so far. One
// "no" to a genre leaves 70%, which moves it down the list but keeps strong matches; repeats count
// for more, up to three.
export function genrePenalty(library) {
  const noes = {};
  for (const e of library) {
    if (e.status === 'no' && e.reason === 'genre') for (const g of e.avoid) noes[g] = (noes[g] || 0) + 1;
  }
  return (item) => item.genres.reduce((keep, g) => keep * 0.7 ** Math.min(noes[g] || 0, 3), 1);
}

// A test for titles ruled out by an earlier "not interested" answer.
export function blocker(library) {
  const no = library.filter((e) => e.status === 'no');
  // "Show: Subtitle" and "Show Season 2" both count as the series "Show".
  const series = no
    .filter((e) => e.reason === 'series')
    .flatMap((e) => [e.title, e.alt])
    .map((t) => words((t || '').split(/:\s| [–-] /)[0]))
    .filter(Boolean);
  // Turning down an anime over its genre covers its manga and film as well.
  const sameName = new Set(no.filter((e) => e.reason === 'genre').flatMap((e) => [e.title, e.alt]).map((t) => words(t || '')).filter(Boolean));
  // A very short name such as "It" would match unrelated titles, so it must match in full.
  const inSeries = (name) => sameName.has(name) || series.some((s) => name === s || (s.length > 3 && name.startsWith(`${s} `)));
  return (item) => [item.title, item.alt].some((t) => t && inSeries(words(t)));
}

// results: [{ source: entry, items: [item, best first] }]
// Returns { anime: [...], manga: [...], movie: [...], book: [...] } with
// `because` (source titles) on each item. A finished movie says more about which
// movie to watch than a finished anime does, so matches across kinds count less.
// Anything already logged or ruled out is left out.
export function rank(library, results) {
  const known = new Set(library.flatMap(identity));
  const taste = genreTaste(library);
  const blocked = blocker(library);
  const found = new Map();
  const picks = [];

  for (const { source, items } of results) {
    const weight = source.rating == null ? 0.5 : (source.rating - 5) / 5;
    const position = {};
    for (const item of items) {
      const i = (position[item.kind] = (position[item.kind] ?? -1) + 1);
      const ids = identity(item);
      if (ids.some((id) => known.has(id)) || blocked(item)) continue;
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

  const keep = genrePenalty(library);
  for (const p of picks) if (p.points > 0) p.points *= keep(p);
  picks.sort((a, b) => b.points - a.points);
  return Object.fromEntries(Object.keys(KINDS).map((k) => [k, picks.filter((p) => p.kind === k).slice(0, 20)]));
}

// One random title. `from` is 'want', 'fresh' or '' for an even chance of each,
// so a long want list does not crowd out new suggestions.
export function surprise({ want, fresh }, { from = '', kind = '', last } = {}, random = Math.random) {
  const pools = [from !== 'fresh' && want, from !== 'want' && fresh]
    .map((pool) => (pool || []).filter((i) => !kind || i.kind === kind))
    .filter((pool) => pool.length);
  const other = pools.map((pool) => pool.filter((i) => i.id !== last)).filter((pool) => pool.length);
  const choices = other.length ? other : pools;
  if (!choices.length) return null;
  const pool = choices[Math.floor(random() * choices.length)];
  return pool[Math.floor(random() * pool.length)];
}

// What one step of progress is called; movies and books have none.
export const UNITS = { anime: 'Episode', tv: 'Episode', manga: 'Chapter' };

// Progress stays within what exists: the final count, or what is out so far.
export function clampProgress(entry, n) {
  const most = entry.total ?? entry.out ?? Infinity;
  return Math.max(0, Math.min(Math.floor(n) || 0, most));
}

// "Episode 5 of 24", "Episode 12 (season 2, episode 5) of 62", "Chapter 40, 120 out so far"
export function progressText(entry) {
  const unit = UNITS[entry.kind];
  if (!unit) return 'In progress';
  const n = entry.progress || 0;
  let left = n;
  const season = (entry.seasons || []).findIndex((count) => (left > count ? ((left -= count), false) : true));
  const where = n && season >= 0 && entry.seasons.length > 1 ? ` (season ${season + 1}, episode ${left})` : '';
  const start = n ? `${unit} ${n}${where}` : 'Not started';
  if (entry.total) return n ? `${start} of ${entry.total}` : `${start}, ${entry.total} ${unit.toLowerCase()}s`;
  return entry.out ? `${start}, ${entry.out} out so far` : start;
}

// The running time in a Wikipedia film infobox, in minutes. Editors write it as
// "169 minutes", "2 hours 49 minutes" or {{duration|h=2|m=49}}.
export function runtimeFrom(wikitext) {
  // Citations go first: they can be long, and hold numbers and line breaks of their own.
  const clean = wikitext.replace(/<!--[^]*?-->|<ref[^>]*\/>|<ref[^>]*>[^]*?<\/ref>/gi, '');
  const field = clean.match(/\|\s*runtime\s*=\s*([^]{0,300}?)(?=\n\s*\||\n\}\}|$)/i)?.[1];
  if (!field) return null;
  const hours = field.match(/(\d+)\s*(?:hours?|hrs?|h)\b|\bh\s*=\s*(\d+)/i);
  const minutes = field.match(/(\d+)(?:\.\d+)?(?:\s|&nbsp;)*min|\bm\s*=\s*(\d+)/i);
  return Number(hours?.[1] ?? hours?.[2] ?? 0) * 60 + Number(minutes?.[1] ?? minutes?.[2] ?? 0) || null;
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  return [h && `${h} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// Everything on the Stats page. Only finished titles count.
export function stats(library) {
  const done = library.filter((e) => e.status === 'done');
  const rated = (list) => list.map((e) => e.rating).filter((r) => r != null);
  const genres = [...new Set(done.flatMap((e) => e.genres))]
    .map((name) => {
      const list = done.filter((e) => e.genres.includes(name));
      return { name, count: list.length, average: mean(rated(list)) };
    })
    .sort((a, b) => b.count - a.count || (b.average ?? 0) - (a.average ?? 0) || a.name.localeCompare(b.name));
  return {
    finished: done.length,
    rated: rated(done).length,
    average: mean(rated(done)),
    genres,
    ratings: Array.from({ length: 10 }, (_, i) => rated(done).filter((r) => r === i + 1).length),
  };
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const count = (v) => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : null);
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
      progress: count(e.progress) ?? 0,
      total: count(e.total),
      minutes: count(e.minutes) ?? undefined, // undefined: looked up again when opened
      out: count(e.out),
      seasons: Array.isArray(e.seasons) ? e.seasons.filter((n) => count(n)).slice(0, 200) : [],
      ...(e.status === 'no' && {
        reason: REASONS.includes(e.reason) ? e.reason : 'title',
        avoid: Array.isArray(e.avoid) ? e.avoid.filter((g) => typeof g === 'string').slice(0, 30) : [],
      }),
    }));
}

export function writeBackup(entries) {
  return JSON.stringify({ app: 'next-up', version: 1, saved: new Date().toISOString(), entries });
}
