// Pure logic: no network, no DOM. Tested by core.test.mjs.

export const KINDS = { anime: 'Anime', manga: 'Manga', tv: 'TV shows', movie: 'Movies', book: 'Books' };
export const STATUSES = { done: 'Finished', doing: 'In progress', want: 'Watch later', no: 'Not interested' };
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
  // AniList and TVmaze give every work its own id, and similar names there are
  // different works: "K-ON!" and "K-ON!!", or two shows called "Shameless".
  if (m !== 'movie' && m !== 'book') return [item.id];
  // Films come from two catalogs. Remakes share a name, so the year must be
  // within one: each film lists its own year and the next.
  const years = m === 'movie' ? (item.year ? [`:${item.year}`, `:${item.year + 1}`] : [':?']) : [''];
  return [item.id, ...names.flatMap((n) => years.map((y) => `${m}:${n}${y}`))];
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
// `followed` holds the parts of series already started; those are suggested in
// order under "Next in your sets" instead.
export function rank(library, results, followed = [], limit = 20) {
  const known = new Set([...library, ...followed].flatMap(identity));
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
  return Object.fromEntries(Object.keys(KINDS).map((k) => [k, picks.filter((p) => p.kind === k).slice(0, limit)]));
}

// One random title, not one of those just shown while there are others.
export function surprise(pool, seen = [], random = Math.random) {
  const other = pool.filter((i) => !seen.includes(i.id));
  const from = other.length ? other : pool;
  return from[Math.floor(random() * from.length)] || null;
}

// Splits ranked titles into rows by genre, biggest first: [[genre, items]]. Each
// title sits in one row only, or the same few would lead every row.
export function byGenre(items, rows = 8, size = 10) {
  let left = [...items];
  const groups = [];
  while (left.length && groups.length < rows) {
    const count = {};
    for (const i of left) for (const g of i.genres) if (!groups.some(([name]) => name === g)) count[g] = (count[g] || 0) + 1;
    const [genre] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || [];
    if (!genre) break;
    const row = left.filter((i) => i.genres.includes(genre)).slice(0, size);
    groups.push([genre, row]);
    left = left.filter((i) => !row.includes(i));
  }
  return groups;
}

// What one step of progress is called; movies and books have none.
export const UNITS = { anime: 'Episode', tv: 'Episode', manga: 'Chapter' };

// "Episode 5 of 24", "Episode 12 (season 2, episode 5) of 62", "Chapter 40, 120 out so far"
// The episodes or chapters behind someone. `seen` is only kept when they are out
// of order; otherwise `progress` says it all: the first so many.
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
export function watched(entry) {
  if (entry.status === 'done') return new Set(upTo(entry.total ?? entry.out ?? entry.progress ?? 0));
  return new Set(entry.seen || upTo(entry.progress || 0));
}
export function markParts(entry, numbers, on) {
  const set = watched(entry);
  for (const n of numbers) on ? set.add(n) : set.delete(n);
  const list = [...set].filter((n) => n >= 1 && n <= (entry.total ?? entry.out ?? Infinity)).sort((a, b) => a - b);
  return { progress: list.length, seen: list.every((n, i) => n === i + 1) ? undefined : list };
}
export function nextUnseen(entry) {
  const set = watched(entry);
  let n = 1;
  while (set.has(n)) n++;
  return n;
}

export function progressText(entry) {
  const unit = UNITS[entry.kind];
  if (!unit) return 'In progress';
  const n = entry.progress || 0;
  if (entry.seen) return `${[n, entry.total ?? entry.out].filter(Boolean).join(' of ')} ${unit.toLowerCase()}s ${entry.kind === 'manga' ? 'read' : 'watched'}`;
  const at = n && entry.seasons?.length > 1 && seasonAt(entry.seasons, n);
  const where = at ? ` (season ${at.season}, episode ${at.episode})` : '';
  const start = n ? `${unit} ${n}${where}` : 'Not started';
  if (entry.total) return n ? `${start} of ${entry.total}` : `${start}, ${entry.total} ${unit.toLowerCase()}s`;
  return entry.out ? `${start}, ${entry.out} out so far` : start;
}

// What to start after part `after` of a set, or after the last part begun when
// `after` is left out. Side stories and specials (`extra`) are never "next".
export function nextPart(parts, statusOf, after) {
  const last = after ?? parts.findLastIndex((p) => ['done', 'doing'].includes(statusOf(p)));
  return parts.find((p, i) => i > last && !p.extra && !['done', 'doing', 'no'].includes(statusOf(p))) || null;
}

// A short special between seasons is an extra. One after the last season stays,
// because some series end that way ("Attack on Titan").
export function markExtras(parts) {
  const short = (p) => ['OVA', 'Special', 'TV short', 'Web series', 'One-shot'].includes(p.format) && p.total != null && p.total < 6;
  const lastSeason = parts.findLastIndex((p) => !p.extra && !short(p));
  return parts.map((p, i) => ({ ...p, extra: p.extra || (short(p) && i < lastSeason) }));
}

// How far along a whole set is. Side stories and parts not out yet do not count,
// so a series still running can be finished for now.
export function setProgress(parts, statusOf) {
  const main = parts.filter((p) => !p.extra && !p.upcoming);
  const done = main.filter((p) => statusOf(p) === 'done').length;
  const begun = parts.some((p) => ['done', 'doing'].includes(statusOf(p)));
  return { done, total: main.length, status: main.length && done === main.length ? 'done' : begun ? 'doing' : 'want' };
}

// One entry per character with their best known title, so five seasons of a
// show are one role. Expects the best known titles first.
export function onePerCharacter(roles) {
  const seen = new Set();
  return roles.filter(({ character }) => !seen.has(character) && seen.add(character));
}

const infoboxField = (wikitext, name) => wikitext.replace(/<!--[^]*?-->|<ref[^>]*\/>|<ref[^>]*>[^]*?<\/ref>/gi, '')
  .match(new RegExp(`\\|\\s*${name}\\s*=([^]*?)(?=\\n\\s*\\|\\s*\\w+\\s*=|\\n\\}\\}|$)`, 'i'))?.[1] || '';

// The people linked under "starring" in a Wikipedia film infobox, in billing order.
export function starsFrom(wikitext, name = 'starring') {
  return [...infoboxField(wikitext, name).matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)].map(([, page, name]) => ({ page: page.trim(), name: (name || page).trim() }));
}

// A book's authors. Those without an article of their own are plain text, with no page.
export function authorsFrom(wikitext) {
  const linked = starsFrom(wikitext, 'author');
  if (linked.length) return linked;
  return infoboxField(wikitext, 'author').replace(/\{\{[^|{}]*\|?|\}\}|'{2,}/g, '')
    .split(/<br\s*\/?>|[|\n*,&]|\band\b/i).map((s) => s.trim()).filter((s) => /\p{L}/u.test(s)).map((name) => ({ page: '', name }));
}

// Who turns up most across the titles: [{ name, image, url, titles, stories }].
// `peopleIn` gives a title's people as [{ name, image, url, roles: [{ id, name }] }].
// Someone voicing the same character again is in another season of the same story,
// so `titles` holds every one and `stories` groups them, each under its first title:
// [{ entry, roles, seasons }].
export function recurring(entries, peopleIn) {
  const found = new Map();
  const dated = (e) => e.released || String(e.year || 9999);
  for (const entry of [...entries].sort((a, b) => dated(a).localeCompare(dated(b)))) {
    for (const { name, image, url, roles } of peopleIn(entry)) {
      const key = norm(name) || name; // the catalogs share no ids
      if (!found.has(key)) found.set(key, { name, image, url, titles: [], stories: [] });
      const who = found.get(key);
      who.image ||= image;
      who.url ||= url;
      if (who.titles.at(-1)?.entry !== entry) who.titles.push({ entry, roles: [] });
      who.titles.at(-1).roles.push(...roles);
    }
  }
  for (const who of found.values()) {
    for (const { entry, roles } of who.titles) {
      const known = who.stories.find((s) => s.roles.some((r) => r.id && roles.some((x) => x.id === r.id)));
      if (known) {
        known.seasons++;
        known.roles.push(...roles.filter((r) => !known.roles.some((x) => x.id === r.id)));
      } else who.stories.push({ entry, roles: [...roles], seasons: 1 });
    }
  }
  return [...found.values()].filter((w) => w.stories.length > 1)
    .sort((a, b) => b.stories.length - a.stories.length || b.titles.length - a.titles.length || a.name.localeCompare(b.name));
}

/* ---------- Manga volumes, from Wikipedia's chapter lists ---------- */

// Every {{name…}} in the text as { start, end, parts }, cut at its own "|" only.
function templates(text, name) {
  const found = [];
  for (const m of text.matchAll(new RegExp(`\\{\\{\\s*${name}\\s*(?=[|}])`, 'gi'))) {
    if (found.length && m.index < found.at(-1).end) continue;
    const parts = [];
    let depth = 0, from = m.index + 2, i = m.index;
    for (; i < text.length; i++) {
      const two = text.slice(i, i + 2);
      if (two === '{{' || two === '[[') { depth++; i++; }
      else if (two === '}}' || two === ']]') { if (!--depth) break; i++; }
      else if (text[i] === '|' && depth === 1) { parts.push(text.slice(from, i)); from = i + 1; }
    }
    parts.push(text.slice(from, i));
    found.push({ start: m.index, end: i + 2, parts: parts.slice(1) });
  }
  return found;
}

function wikiPlain(text) {
  let s = text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
  // Innermost templates first; the Japanese ones keep their English part.
  for (let before; before !== s;) {
    before = s;
    s = s.replace(/\{\{([^{}|]*)\|?([^{}]*)\}\}/g, (_, name, args) => (/^\s*(nihongo|nowrap|nobr)/i.test(name) ? args.split('|')[0] : ''));
  }
  return s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/'{2,}/g, '').replace(/\s+/g, ' ').trim().replace(/^["“](.*)["”]$/, '$1');
}

// [{ from, to, name }] in reading order; `from` is null for extras without a number.
function chapterRows(text, last) {
  const rows = [];
  const add = (from, to, name) => { rows.push({ from, to, name: wikiPlain(name) }); if (to) last = to; };
  const lists = templates(text, 'Numbered list');
  let at = 0;
  const lines = (part) => {
    for (const [, bullet, line] of part.matchAll(/^\s*([*#])(?![*#:])(.*)$/gm)) {
      const n = bullet === '#' ? null : line.match(/^\s*(?:chapter\s*)?(\d+)(?:\s*[–-]\s*(\d+))?\s*[.:](?!\d)(.*)$/i);
      if (n) add(Number(n[1]), Number(n[2] || n[1]), n[3]);
      else if (bullet === '#') { const start = Number(line.match(/<li value="?(\d+)/i)?.[1]) || last + 1; add(start, start, line); }
      else add(null, null, line);
    }
  };
  for (const list of lists) {
    lines(text.slice(at, list.start));
    let n = Number(list.parts.map((p) => p.match(/^\s*start\s*=\s*(\d+)/)?.[1]).find(Boolean)) || 1;
    for (const p of list.parts) if (!/^\s*[a-z]\w*\s*=/i.test(p)) { add(n, n, p.trim().split('\n')[0]); n++; }
    at = list.end;
  }
  lines(text.slice(at));
  return rows;
}

// [{ name, title, from, to, names: { number: name } }] for one manga. An article may
// also list its sequels, so the first volume's year and the chapter count must fit.
export function volumesFrom(wikitext, { year, total } = {}) {
  const text = wikitext.replace(/<!--[^]*?-->|<ref[^>]*\/>|<ref[^>]*>[^]*?<\/ref>/gi, '');
  const runs = [];
  for (const t of templates(text, 'Graphic novel list')) {
    const fields = Object.fromEntries(t.parts.map((p) => p.match(/^\s*(\w+)\s*=([^]*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
    const n = parseInt(fields.VolumeNumber, 10);
    if (!n) continue;
    if (!runs.length || n <= runs.at(-1).at(-1).n) runs.push([]);
    runs.at(-1).push({ n, fields, end: t.end });
  }
  for (const run of runs) {
    const first = Number((run[0].fields.OriginalRelDate || run[0].fields.RelDate || '').match(/\b(?:19|20)\d\d\b/)?.[0]);
    if (year && first && (first < year || first > year + 4)) continue;
    let last = 0;
    let volumes = run.map(({ n, fields }) => {
      const rows = chapterRows(Object.entries(fields).filter(([k]) => /^ChapterList/i.test(k)).map(([, v]) => v).join('\n'), last);
      last = rows.findLast((r) => r.to)?.to ?? last;
      const title = [fields.LicensedTitle, fields.Title, fields.OriginalTitle].map((s) => wikiPlain(s || '')).find((s) => /[a-z]/i.test(s)) || '';
      return { name: `Volume ${n}`, title, about: wikiPlain(fields.Summary || ''), rows };
    });
    if (!last) {
      // No numbers at all: reading order is only safe when nothing contradicts it.
      const count = volumes.reduce((sum, v) => sum + v.rows.length, 0);
      if (!count || (total && total !== count)) continue;
      for (const v of volumes) for (const r of v.rows) r.from = r.to = ++last;
    }
    if (total && Math.abs(last - total) > Math.max(5, total * .15)) continue;
    const rest = text.slice(run.at(-1).end).split(/\{\{\s*Graphic novel list\s*[|}]/i)[0];
    const newest = { name: 'Newest chapters', title: 'not in a volume yet', rows: [] };
    for (const r of chapterRows(rest, 0)) if (r.from === last + 1) { newest.rows.push(r); last = r.to; }
    last = 0;
    volumes = [...volumes, newest].map(({ rows, ...v }) => {
      const names = {};
      for (const r of rows) for (let n = r.from; r.from && n <= Math.min(r.to, r.from + 50); n++) if (n > last && n <= (total ?? Infinity) && !names[n]) names[n] = r.name;
      const numbers = Object.keys(names).map(Number);
      if (!numbers.length) return null;
      last = Math.max(...numbers);
      return { ...v, from: Math.min(...numbers), to: last, names };
    }).filter(Boolean);
    if (volumes.length) return volumes;
  }
  return [];
}

// Volumes plus plain groups of 25 for the parts they leave out.
export function partGroups(volumes, total, unit) {
  const groups = [];
  let next = 1;
  const plain = (end) => {
    for (; next <= end; next += 25) {
      const to = Math.min(end, next + 24);
      groups.push({ name: next === 1 && to === total ? `All ${unit.toLowerCase()}s` : `${unit}s ${next} to ${to}`, from: next, to });
    }
    next = end + 1;
  };
  for (const v of volumes) { if (v.from > next) plain(v.from - 1); groups.push(v); next = v.to + 1; }
  if (total >= next) plain(total);
  return groups;
}

// Puts entries of one set together, in the order the set first appears.
export function bundle(entries, setOf) {
  const groups = new Map();
  for (const entry of entries) {
    const set = setOf(entry);
    const key = set ? set.id : entry.id;
    if (!groups.has(key)) groups.set(key, { set, entries: [] });
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()];
}

// Episode number across a whole show -> season and episode.
export function seasonAt(seasons, n) {
  let left = n;
  for (let i = 0; i < seasons.length; i++) {
    if (left <= seasons[i]) return { season: i + 1, episode: left };
    left -= seasons[i];
  }
  return null;
}

// "2012" or "2010-2019" -> [first, last]; empty -> null.
export function yearRange(text) {
  const [from, to = from] = (text || '').split('-').map(Number);
  return from ? [from, to] : null;
}

// My list filters. `score` is "rating-8" (your own, 8 or higher), "score-8"
// (the catalog's average) or "unrated"; an empty filter lets everything through.
export function fitsFilters(e, { genre, years, score }) {
  const range = yearRange(years);
  const [field, least] = (score || '').split('-');
  return (!genre || e.genres.includes(genre))
    && (!range || (e.year >= range[0] && e.year <= range[1]))
    && (!score || (score === 'unrated' ? e.rating == null : e[field] != null && e[field] >= Number(least)));
}

// Finished titles by the year they came out, newest first.
export function yearStats(library, kind) {
  const done = library.filter((e) => e.status === 'done' && (!kind || e.kind === kind));
  const count = (of) => {
    const totals = new Map();
    for (const e of done) if (e.year) totals.set(of(e.year), (totals.get(of(e.year)) || 0) + 1);
    return [...totals].map(([year, n]) => ({ year, count: n })).sort((a, b) => b.year - a.year);
  };
  const decades = count((y) => Math.floor(y / 10) * 10);
  return {
    years: count((y) => y),
    top: decades.reduce((best, d) => (d.count > (best?.count || 0) ? d : best), null),
    unknown: done.filter((e) => !e.year).length,
  };
}

// The page count in a Wikipedia book infobox.
export const pagesFrom = (wikitext) => Number(wikitext.match(/\|\s*pages\s*=[^\d\n|]{0,40}(\d{2,4})\b/i)?.[1]) || null;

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

// Reading speeds behind the estimates, in minutes.
const PER_PAGE = 1.25;
const PER_CHAPTER = { 'Light novel': 20 };
const MANGA_CHAPTER = 5;

// Minutes spent on a title so far; null when its length is not known.
export function timeSpent(e) {
  if (e.status !== 'done' && e.status !== 'doing') return 0;
  const done = e.status === 'done';
  if (e.kind === 'book') return done ? (e.pages ? e.pages * PER_PAGE : null) : 0;
  if (e.kind === 'movie' || e.format === 'Movie') return done ? e.minutes || null : 0;
  const parts = done ? e.total || e.progress || e.out : e.progress || 0;
  if (parts === 0) return 0;
  const each = e.kind === 'manga' ? PER_CHAPTER[e.format] || MANGA_CHAPTER : e.each;
  return parts && each ? parts * each : null;
}

// Total minutes per category, watched and read apart.
export function timeStats(library) {
  const kinds = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  let unknown = 0;
  for (const e of library) {
    const minutes = timeSpent(e);
    if (minutes == null) unknown++;
    else kinds[e.kind] += minutes;
  }
  return { kinds, watched: kinds.anime + kinds.tv + kinds.movie, read: kinds.manga + kinds.book, unknown };
}

// "45 min", "31 h", "12 days 4 h"
export function longTime(minutes) {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return [`${Math.floor(hours / 24)} days`, hours % 24 && `${hours % 24} h`].filter(Boolean).join(' ');
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  return [h && `${h} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// Titles finished against titles started and left, per format that has either.
export function completion(entries) {
  return Object.keys(KINDS).map((kind) => {
    const count = (status) => entries.filter((e) => e.kind === kind && e.status === status).length;
    return { kind, done: count('done'), left: count('doing') };
  }).filter((k) => k.done + k.left);
}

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
      banner: typeof e.banner === 'string' ? link(e.banner) : undefined,
      url: link(e.url),
      wiki: text(e.wiki, 500),
      set: text(e.set, 100),
      synopsis: text(e.synopsis, 10000),
      genres: Array.isArray(e.genres) ? e.genres.filter((g) => typeof g === 'string').slice(0, 30) : [],
      score: Number.isFinite(e.score) ? e.score : null,
      status: e.status,
      rating: Number.isInteger(e.rating) && e.rating >= 1 && e.rating <= 10 ? e.rating : null,
      updated: Number.isFinite(e.updated) ? e.updated : 0,
      progress: count(e.progress) ?? 0,
      seen: Array.isArray(e.seen) ? [...new Set(e.seen.filter((n) => count(n)))].slice(0, 5000).sort((a, b) => a - b) : undefined,
      total: count(e.total),
      minutes: count(e.minutes) ?? undefined, // undefined: looked up again when opened
      each: count(e.each) ?? undefined,
      pages: count(e.pages) ?? undefined,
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
