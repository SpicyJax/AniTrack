// Where titles come from. None of these need a key or an account.
//   Anime, manga: AniList    TV: TVmaze    Movies: Wikipedia    Books: Open Library
// Wikipedia's "more like this" search links the kinds together.
import { GENRES, genresFrom, runtimeFrom, pagesFrom, starsFrom, authorsFrom, onePerCharacter, norm, baseTitle, identity, yearRange, markExtras, volumesFrom } from './core.js';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function getJson(url, options, retry = true) {
  let res;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('Could not reach the catalog. Check your connection and try again.');
  }
  if (res.status === 429 && retry) {
    // AniList says how long to wait only in a header browsers may hide; 5s covers short bursts.
    await wait(Math.min(Number(res.headers.get('retry-after')) || 5, 20) * 1000);
    return getJson(url, options, false);
  }
  if (res.status === 429) throw new Error('The catalog is asking us to slow down. Wait a minute and try again.');
  if (!res.ok) throw new Error(`The catalog returned an error (${res.status}). Try again shortly.`);
  return res.json();
}

const plain = (html) =>
  (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&rsquo;/g, '’')
    .replace(/&mdash;/g, '—')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/* ---------- AniList ---------- */

const MEDIA = `id type format isAdult title{romaji english} description genres averageScore
  startDate{year month day} status coverImage{large} bannerImage siteUrl episodes chapters nextAiringEpisode{episode} trailer{id site} duration`;
const FORMATS = {
  TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'Web series',
  MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot',
};

// AniList allows 30 requests a minute. Going over blocks every request for a
// while, so past 25 in the last minute the next one waits its turn.
const asked = [];
let turnstile = Promise.resolve();
function anilistTurn() {
  turnstile = turnstile.then(async () => {
    if (asked.length >= 25) await wait(asked[asked.length - 25] + 60_000 - Date.now());
    asked.push(Date.now());
  });
  return turnstile;
}

async function anilist(query, variables) {
  await anilistTurn();
  const body = await getJson('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return body.data;
}

// A running series has no final count yet, but AniList knows which episode is next.
const extras = (m) => ({
  total: (m.type === 'ANIME' ? m.episodes : m.chapters) || null,
  out: m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null,
  minutes: m.format === 'MOVIE' ? m.duration || null : null,
  each: m.duration || null, // minutes per episode
  banner: m.bannerImage || '',
  trailer: m.trailer?.site === 'youtube' && /^[\w-]{6,20}$/.test(m.trailer.id) ? m.trailer.id : '',
});

// Sorts as text. An unknown month or day goes last in its year; no date goes last of all.
export function releaseKey(d) {
  const two = (n) => String(n || 99).padStart(2, '0');
  return `${d?.year || 9999}-${two(d?.month)}-${two(d?.day)}`;
}

function fromAnilist(m) {
  const title = m.title.english || m.title.romaji;
  return {
    id: `anilist:${m.id}`,
    kind: m.type === 'ANIME' ? 'anime' : 'manga',
    title,
    alt: m.title.romaji && m.title.romaji !== title ? m.title.romaji : '',
    format: FORMATS[m.format] || '',
    year: m.startDate?.year || null,
    cover: m.coverImage?.large || '',
    url: m.siteUrl || '',
    wiki: '',
    synopsis: plain(m.description),
    genres: m.genres || [],
    score: m.averageScore ? m.averageScore / 10 : null,
    ...extras(m),
    released: releaseKey(m.startDate),
    upcoming: m.status === 'NOT_YET_RELEASED',
  };
}
// MUSIC entries are single music videos, not something to track.
const usable = (m) => m && !m.isAdult && m.format !== 'MUSIC';

async function browseAnilist({ kind, q, genre, years, sort, page }) {
  const range = yearRange(years);
  const data = await anilist(
    `query($type:MediaType,$q:String,$genre:String,$sort:[MediaSort],$page:Int,$after:FuzzyDateInt,$before:FuzzyDateInt){
      Page(page:$page,perPage:30){pageInfo{hasNextPage}
        media(type:$type,search:$q,genre:$genre,sort:$sort,startDate_greater:$after,startDate_lesser:$before,isAdult:false,format_not:MUSIC){${MEDIA}}}}`,
    {
      type: kind === 'anime' ? 'ANIME' : 'MANGA',
      q: q || undefined,
      genre: genre || undefined,
      sort: [q ? 'SEARCH_MATCH' : { popular: 'POPULARITY_DESC', top: 'SCORE_DESC', trending: 'TRENDING_DESC' }[sort]],
      page,
      // Dates are numbers like 20120415; a bare year is 20120000.
      after: range ? range[0] * 10000 - 1 : undefined,
      before: range ? (range[1] + 1) * 10000 : undefined,
    },
  );
  return { items: data.Page.media.filter(usable).map(fromAnilist), more: data.Page.pageInfo.hasNextPage };
}

async function similarAnilist(id) {
  const recs = 'recommendations(perPage:15,sort:RATING_DESC){nodes{rating mediaRecommendation{' + MEDIA + '}}}';
  const data = await anilist(
    `query($id:Int){Media(id:$id){title{romaji english} ${recs} relations{edges{relationType(version:2) node{${MEDIA}
      recommendations(perPage:10,sort:RATING_DESC){nodes{rating mediaRecommendation{${MEDIA}}}}}}}}}`,
    { id },
  );
  const { relations } = data.Media;
  // The story's other forms and what comes next; not every spin-off.
  const close = relations.edges
    .filter((e) => ['ADAPTATION', 'SOURCE', 'SEQUEL', 'PREQUEL', 'PARENT'].includes(e.relationType))
    .map((e) => e.node);
  // AniList members suggest these pairings and vote on them. `fans` keeps that.
  const votedBy = (media) =>
    media.recommendations.nodes
      .filter((n) => usable(n.mediaRecommendation))
      .map((n) => ({
        ...fromAnilist(n.mediaRecommendation),
        ...(n.rating > 0 && { fans: { of: media.title.english || media.title.romaji, votes: n.rating } }),
      }));
  return [...close.filter(usable).map(fromAnilist), ...votedBy(data.Media), ...close.flatMap(votedBy)];
}

// { id, name, parts } for an anime or manga: every season, film and special, oldest first. AniList only links
// neighbours (season 1 to season 2), so follow the links outward from one title.
const MAIN_LINE = ['SEQUEL', 'PREQUEL', 'PARENT'];
async function anilistSet(item) {
  const type = item.kind === 'anime' ? 'ANIME' : 'MANGA';
  const found = new Map();
  const visited = new Set();
  const main = new Set(); // on the sequel line, as opposed to side stories
  let next = [Number(item.id.split(':')[1])];
  const links = (inner) => `relations{edges{relationType(version:2) node{${inner}}}}`;
  for (let round = 0; next.length && round < 6; round++) {
    const data = await anilist(
      `query($ids:[Int]){Page(perPage:50){media(id_in:$ids){${MEDIA} ${links(`${MEDIA} ${links(MEDIA)}`)}}}}`,
      { ids: next.slice(0, 50) },
    );
    const open = new Set();
    const walk = (m) => {
      found.set(m.id, m);
      main.add(m.id);
      if (!m.relations) return open.add(m.id);
      visited.add(m.id);
      for (const { relationType, node } of m.relations.edges) {
        if (node.type !== type || !usable(node)) continue;
        if (MAIN_LINE.includes(relationType)) walk(node);
        else if (relationType === 'SIDE_STORY' && !found.has(node.id)) found.set(node.id, node);
      }
    };
    data.Page.media.forEach(walk);
    next = [...open].filter((id) => !visited.has(id));
  }
  const parts = markExtras([...found.values()]
    .map((m) => ({ ...fromAnilist(m), extra: !main.has(m.id) }))
    .sort((a, b) => a.released.localeCompare(b.released)));
  return { id: parts[0].id, name: baseTitle((parts.find((p) => !p.extra) || parts[0]).title), parts };
}

// Turn Wikipedia article titles into AniList entries, in one request.
async function resolveAnilist(titles) {
  if (!titles.length) return [];
  const vars = Object.fromEntries(titles.map((t, i) => [`q${i}`, t]));
  const data = await anilist(
    `query(${titles.map((_, i) => `$q${i}:String`).join(',')}){${titles
      .map((_, i) => `a${i}:Page(perPage:4){media(search:$q${i},isAdult:false,sort:SEARCH_MATCH){${MEDIA}}}`)
      .join(' ')}}`,
    vars,
  );
  return titles.flatMap((t, i) => {
    const hits = data[`a${i}`].media.filter(usable).map(fromAnilist);
    const match = hits.filter((h) => [h.title, h.alt].some((n) => norm(n).startsWith(norm(t))));
    return ['anime', 'manga'].map((k) => match.find((h) => h.kind === k)).filter(Boolean);
  });
}

/* ---------- TVmaze ---------- */

const TVMAZE = 'https://api.tvmaze.com';
const isAnime = (s) => s.genres.includes('Anime'); // those belong under Anime

function fromTvmaze(s) {
  return {
    id: `tvmaze:${s.id}`,
    kind: 'tv',
    title: s.name,
    alt: '',
    format: 'TV show',
    year: Number(s.premiered?.slice(0, 4)) || null,
    cover: s.image?.medium || '',
    url: `https://www.tvmaze.com/shows/${s.id}`,
    wiki: '',
    synopsis: plain(s.summary),
    genres: genresFrom(s.genres.join('. ')),
    score: s.rating?.average || null,
  };
}

// TVmaze has no popularity list to ask for, so tv.json holds one (tools/build-tv.mjs).
let popular;
function popularShows() {
  popular ??= getJson('tv.json').then((rows) =>
    rows.map(([id, title, year, genres, score, image]) => ({
      id: `tvmaze:${id}`, kind: 'tv', title, alt: '', format: 'TV show', year,
      cover: `https://static.tvmaze.com/uploads/images/${image}`,
      url: `https://www.tvmaze.com/shows/${id}`, wiki: '', synopsis: '', genres, score,
    })));
  popular.catch(() => { popular = undefined; });
  return popular;
}

// Shows with an episode out yesterday: complete listings everywhere, whatever the time zone.
async function airingShows() {
  const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const lists = await Promise.all([`/schedule?country=US&date=${day}`, `/schedule/web?date=${day}`].map((path) => getJson(TVMAZE + path)));
  const shows = new Map(lists.flat().map((e) => e.show || e._embedded.show).map((s) => [s.id, s]));
  return [...shows.values()]
    .filter((s) => !isAnime(s) && !['News', 'Sports', 'Talk Show'].includes(s.type))
    .sort((a, b) => b.weight - a.weight)
    .map(fromTvmaze);
}

async function browseTv({ q, genre, years, sort, page }) {
  const range = yearRange(years);
  let items;
  if (q) items = (await getJson(`${TVMAZE}/search/shows?${new URLSearchParams({ q })}`)).map((r) => r.show).filter((s) => !isAnime(s)).map(fromTvmaze);
  else if (sort === 'trending') items = await airingShows();
  else items = await popularShows();
  if (genre) items = items.filter((i) => i.genres.includes(genre));
  if (range) items = items.filter((i) => i.year >= range[0] && i.year <= range[1]);
  if (!q && sort === 'top') items = [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { items: items.slice((page - 1) * 30, page * 30), more: items.length > page * 30 };
}

// Swap a Wikipedia article for the matching TVmaze show, which has a poster.
async function resolveTv(pages) {
  const shows = await popularShows();
  return pages.map((p) => {
    const item = fromWikipedia(p, 'tv');
    const same = shows.filter((s) => norm(s.title) === norm(item.title));
    return same.find((s) => item.year && Math.abs(s.year - item.year) <= 1) || (same.length === 1 ? same[0] : item);
  });
}

// Well-known shows sharing the most genres, for titles with few close matches.
async function tvByGenre(genres) {
  const mine = genres.filter((g) => GENRES.includes(g));
  if (!mine.length) return [];
  const shared = (s) => s.genres.filter((g) => mine.includes(g)).length;
  return (await popularShows())
    .filter((s) => shared(s) >= Math.min(2, mine.length) && s.score >= 7.5)
    .sort((a, b) => shared(b) - shared(a) || b.score - a.score)
    .slice(0, 10);
}

// Some originals are 4K, which is slow on a phone, so the smallest one is used.
const wideImage = (images) => (images || [])
  .filter((i) => i.type === 'background')
  .map((i) => i.resolutions.original)
  .sort((a, b) => a.width - b.width)[0]?.url || '';

const aired = (e) => e.airstamp && Date.parse(e.airstamp) <= Date.now();
async function tvInfo(item) {
  const path = item.id.startsWith('tvmaze:')
    ? `/shows/${item.id.split(':')[1]}?embed[]=episodes&embed[]=images`
    : `/singlesearch/shows?${new URLSearchParams({ q: item.title, embed: 'episodes' })}`;
  const s = await getJson(TVMAZE + path);
  if (norm(s.name) !== norm(item.title)) return {}; // the search settled for another show
  const out = s._embedded.episodes.filter(aired);
  const seasons = {};
  const years = {};
  for (const e of out) {
    seasons[e.season] = (seasons[e.season] || 0) + 1;
    years[e.season] ??= Number(e.airdate?.slice(0, 4)) || null;
  }
  return {
    synopsis: item.synopsis || plain(s.summary),
    total: s.status === 'Ended' ? out.length || null : null,
    out: out.length || null,
    seasons: Object.values(seasons),
    seasonYears: Object.values(years),
    each: s.averageRuntime || s.runtime || null,
    banner: wideImage(s._embedded.images),
  };
}

/* ---------- Wikipedia ---------- */

const BOXES = { movie: 'Infobox film', tv: 'Infobox television', book: 'Infobox book', animanga: 'Infobox animanga/Header' };
const NOT_A_TITLE = {
  tv: /anime|manga|\bnews|talk show|newspaper|contest|award|television film|\bfilm by\b|web ?series|franchise|aftershow|\blist of\b/i,
  movie: /film series|franchise|cancelled|unproduced|\blist of\b|trilogy/i,
  book: /\b(film|manga|anime|video game|franchise|magazine|comic|graphic novel|television)\b|\blist of\b|series/i,
  animanga: /\blist of\b/i,
};

// Wikipedia rejects bursts, so its requests go one at a time.
let wikiQueue = Promise.resolve();
function wikiJson(url) {
  const result = wikiQueue.then(() => getJson(url));
  wikiQueue = result.then(() => wait(150), () => wait(150));
  return result;
}

async function wikipedia(search, box, { sort, offset = 0 } = {}) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'search', gsrsearch: `${search} hastemplate:"${BOXES[box]}"`.trim(), gsrlimit: '20', gsroffset: offset,
    prop: 'pageimages|extracts|description', pilicense: 'any', piprop: 'thumbnail', pithumbsize: '330', pilimit: '20',
    exintro: '1', explaintext: '1', exlimit: '20',
  });
  if (sort) params.set('gsrsort', sort);
  const body = await wikiJson(`https://en.wikipedia.org/w/api.php?${params}`);
  if (body.error) throw new Error('Wikipedia could not run that search. Try different words.');
  const pages = (body.query?.pages || [])
    .sort((a, b) => a.index - b.index)
    .filter((p) => !NOT_A_TITLE[box].test(`${p.title} ${p.description || ''}`));
  return { pages, next: body.continue?.gsroffset };
}

function fromWikipedia(p, kind) {
  const about = `${p.description || ''}. ${(p.extract || '').slice(0, 260)}`;
  return {
    id: `wiki:${p.pageid}`,
    kind,
    title: p.title.replace(/ \([^)]*\)$/, ''),
    alt: '',
    format: { movie: 'Movie', tv: 'TV show', book: 'Book' }[kind],
    year: Number(about.match(/\b(1[5-9]|20)\d\d\b/)?.[0]) || null,
    cover: p.thumbnail?.source || '',
    url: `https://en.wikipedia.org/?curid=${p.pageid}`,
    wiki: p.title,
    synopsis: p.extract || '',
    genres: genresFrom(about),
    score: null,
  };
}

const quoted = (s) => `"${s.replace(/"/g, ' ').trim()}"`;
const WIKI_GENRE = { 'Sci-Fi': 'science fiction', Historical: 'historical', Romance: 'romantic' };

async function browseMovies({ q, genre, years, page }) {
  const range = yearRange(years);
  // Wikipedia files every film under its year, as in "2012 films".
  const filed = range && `incategory:"${Array.from({ length: range[1] - range[0] + 1 }, (_, i) => `${range[0] + i} films`).join('|')}"`;
  const words = [q.replace(/[^\p{L}\p{N}'’.\- ]/gu, ' '), genre && quoted(`${WIKI_GENRE[genre] || genre.toLowerCase()} film`), filed];
  const { pages, next } = await wikipedia(words.filter(Boolean).join(' '), 'movie', {
    sort: q ? undefined : 'incoming_links_desc',
    offset: (page - 1) * 20,
  });
  return { items: pages.map((p) => fromWikipedia(p, 'movie')), more: next != null };
}

// The Wikipedia article for something found on AniList or Open Library.
async function findArticle(item) {
  if (item.wiki) return item.wiki;
  const box = item.kind === 'book' || item.kind === 'tv' ? item.kind : item.format === 'Movie' ? 'movie' : 'animanga';
  for (const name of [item.title, item.alt].filter(Boolean).map(baseTitle)) {
    const { pages } = await wikipedia(name.replace(/[^\p{L}\p{N}'’ ]/gu, ' '), box);
    const want = norm(name);
    const hit =
      pages.find((p) => norm(p.title) === want) ||
      pages.slice(0, 3).find((p) => norm(p.title).length > 3 && want.startsWith(norm(p.title))) ||
      pages.slice(0, 3).find((p) => norm((p.extract || '').slice(0, 250)).includes(want));
    if (hit) return hit.title;
  }
  return '';
}

/* ---------- Open Library ---------- */

const SUBJECT = { 'Sci-Fi': 'science fiction', Historical: 'historical fiction', Sports: 'sports', War: 'war stories' };

async function browseBooks({ q, genre, years, sort, page }) {
  const range = yearRange(years);
  const parts = [q.replace(/[^\p{L}\p{N}'’.\- ]/gu, ' ').trim(), genre && `subject:"${SUBJECT[genre] || genre.toLowerCase()}"`];
  const params = new URLSearchParams({
    q: [parts.filter(Boolean).join(' ') || 'subject:fiction', range && `first_publish_year:[${range.join(' TO ')}]`].filter(Boolean).join(' '),
    fields: 'key,title,author_name,cover_i,first_publish_year,ratings_average,number_of_pages_median,subject,editions,editions.title,editions.cover_i',
    lang: 'en', limit: '30', page,
  });
  if (!q) params.set('sort', { popular: 'readinglog', top: 'rating' }[sort]);
  const body = await getJson(`https://openlibrary.org/search.json?${params}`);
  const items = body.docs.map((d) => {
    const edition = d.editions?.docs?.[0];
    const cover = edition?.cover_i || d.cover_i;
    const title = edition?.title || d.title;
    return {
      id: `openlibrary:${d.key.split('/').pop()}`,
      kind: 'book',
      title,
      alt: d.title !== title ? d.title : '',
      format: d.author_name?.[0] || 'Book',
      year: d.first_publish_year || null,
      cover: cover > 0 ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : '',
      url: `https://openlibrary.org${d.key}`,
      wiki: '',
      synopsis: '',
      genres: genresFrom((d.subject || []).slice(0, 25).join('. ')),
      score: d.ratings_average ? d.ratings_average * 2 : null,
      pages: d.number_of_pages_median || null,
    };
  });
  return { items, more: page * 30 < body.numFound };
}

// Details that search results leave out: the description, or how long a series is.
export async function loadInfo(item) {
  if (item.kind === 'tv') return tvInfo(item);
  if (item.kind === 'movie') return { minutes: runtimeFrom(await infobox(item)) };
  if (item.id.startsWith('anilist:')) {
    const data = await anilist('query($id:Int){Media(id:$id){type episodes chapters nextAiringEpisode{episode} trailer{id site} format duration bannerImage}}', { id: Number(item.id.split(':')[1]) });
    return extras(data.Media);
  }
  return item.id.startsWith('openlibrary:') && !item.synopsis ? { synopsis: await bookSynopsis(item) } : {};
}

const infobox = async (item) => (await infoboxes([item])).get(item.id) || '';

// Up to 50 articles' opening wikitext, as a Map of id -> text.
async function infoboxes(items) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    pageids: items.map((i) => i.id.split(':')[1]).join('|'), prop: 'revisions', rvprop: 'content', rvslots: 'main', rvsection: '0',
  });
  const body = await wikiJson(`https://en.wikipedia.org/w/api.php?${params}`);
  return new Map((body.query?.pages || []).map((p) => [`wiki:${p.pageid}`, p.revisions?.[0]?.slots?.main?.content || '']));
}

async function bookPages(item) {
  if (!item.id.startsWith('openlibrary:')) return pagesFrom(await infobox(item));
  const params = new URLSearchParams({ q: `key:"/works/${item.id.split(':')[1]}"`, fields: 'number_of_pages_median', limit: '1' });
  return (await getJson(`https://openlibrary.org/search.json?${params}`)).docs[0]?.number_of_pages_median || null;
}

// What the time totals need, as a Map of id -> details. AniList answers for up
// to 50 titles at once; the other catalogs take one title at a time.
export async function loadLengths(items) {
  if (items[0].id.startsWith('anilist:')) {
    const data = await anilist('query($ids:[Int]){Page(perPage:50){media(id_in:$ids){id type episodes chapters nextAiringEpisode{episode} trailer{id site} format duration bannerImage}}}', { ids: items.map((i) => Number(i.id.split(':')[1])) });
    return new Map(data.Page.media.map((m) => [`anilist:${m.id}`, extras(m)]));
  }
  const [item] = items;
  const info = item.kind === 'book' ? { pages: await bookPages(item) } : item.kind === 'tv' ? await tvInfo(item) : { minutes: runtimeFrom(await infobox(item)) };
  return new Map([[item.id, info]]);
}

// Open Library keeps descriptions apart from search results.
async function bookSynopsis(item) {
  const work = await getJson(`https://openlibrary.org/works/${item.id.split(':')[1]}.json`);
  const d = work.description;
  return plain(typeof d === 'string' ? d : d?.value).split(/\n-{3,}|\n\(\[source/i)[0];
}

/* ---------- Wikidata: film, book and TV series ---------- */

// Editors record several dates per title, some only as a year (stored as 1 January).
export function releaseDate(dates) {
  const year = [...dates].sort()[0]?.slice(0, 4);
  if (!year) return releaseKey();
  return dates.filter((d) => d.startsWith(year) && !d.endsWith('-01-01')).sort()[0] || `${year}-99-99`;
}

// Wikidata stores article links the way MediaWiki writes them.
const articleUrl = (title) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/'/g, '%27').replace(/%(3B|40|24|2C|2F|3A)/g, decodeURIComponent)}`;

// `link` is how the set is recorded: P179 is "part of the series", P8345 is
// "media franchise", which is what TV spin-offs use.
async function wikidataSets(who, kind, link = kind === 'tv' ? 'wdt:P179|wdt:P8345' : 'wdt:P179') {
  const same = {
    tv: '?m wdt:P8600 ?tv.',
    book: '?item wdt:P50 ?author. ?m wdt:P50 ?author.', // leaves out unofficial books
    movie: 'OPTIONAL { ?m wdt:P8600 ?tv }',
  }[kind];
  const query = `SELECT ?set ?setLabel ?m ?article (SAMPLE(?tv) AS ?show) (GROUP_CONCAT(DISTINCT STR(?d);separator=" ") AS ?dates) WHERE {
    ${who} ?item ${link} ?set. ?m ${link} ?set. ${same}
    ?article schema:about ?m; schema:isPartOf <https://en.wikipedia.org/>.
    OPTIONAL { ?m wdt:P577|wdt:P580 ?d }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  } GROUP BY ?set ?setLabel ?m ?article LIMIT 400`;
  const body = await getJson(`https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`);
  const sets = new Map();
  for (const row of body.results.bindings) {
    const id = row.set.value.split('/').pop();
    if (!sets.has(id)) sets.set(id, { id, name: row.setLabel.value, members: [] });
    sets.get(id).members.push({
      article: decodeURIComponent(row.article.value.split('/wiki/')[1]).replace(/_/g, ' '),
      show: row.show?.value,
      released: releaseDate((row.dates?.value || '').split(' ').filter(Boolean).map((d) => d.slice(0, 10))),
    });
  }
  // Critics' lists and studio catalogs are recorded like series, but are not one.
  return [...sets.values()].filter((s) => !/^Q\d+$|\b(list|greatest|best|top \d+|\d{2,} (films|movies|books|novels)|studios?|classics)\b/i.test(s.name));
}

async function articles(titles) {
  const pages = [];
  for (let i = 0; i < titles.length; i += 20) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*', titles: titles.slice(i, i + 20).join('|'),
      prop: 'pageimages|extracts|description', pilicense: 'any', piprop: 'thumbnail', pithumbsize: '330', pilimit: '20',
      exintro: '1', explaintext: '1', exlimit: '20',
    });
    pages.push(...((await wikiJson(`https://en.wikipedia.org/w/api.php?${params}`)).query?.pages || []));
  }
  return pages;
}

// Series pages list collections ("The Hobbit trilogy") next to the films themselves.
const IS_PART = {
  movie: (d) => /film/i.test(d) && !/film series|films|trilogy|franchise|short film|\bseries\b/i.test(d),
  book: (d) => !/film|television|video game|trilogy|franchise|book series|novel series|series of|comic/i.test(d),
};

// Null for after-shows and the like, which are not part of the story.
async function relatedShow(id) {
  const show = await getJson(`${TVMAZE}/shows/${id}`);
  return ['Talk Show', 'News', 'Variety', 'Panel Show', 'Award Show'].includes(show.type) ? null : fromTvmaze(show);
}

async function findSets(item) {
  if (item.id.startsWith('anilist:')) return [await anilistSet(item)];
  const [source, key] = item.id.split(':');
  const byArticle = async (title) => {
    const who = `<${articleUrl(title)}> schema:about ?item.`;
    const found = await wikidataSets(who, item.kind);
    return found.length || item.kind !== 'movie' ? found : wikidataSets(who, 'movie', 'wdt:P8345');
  };
  let sets = [];
  if (source === 'tvmaze') sets = await wikidataSets(`?item wdt:P8600 "${key}".`, 'tv');
  if (source === 'openlibrary') sets = await wikidataSets(`?item wdt:P648 "${key}".`, 'book');
  if (!sets.length && source !== 'tvmaze') {
    const title = await findArticle(item);
    if (title) sets = await byArticle(title);
  }
  if (!sets.length) return [];

  const members = sets.flatMap((s) => s.members);
  const items = new Map(); // article title -> item
  if (item.kind === 'tv') {
    const known = new Map((await popularShows()).map((s) => [s.id, s]));
    const ids = [...new Set(members.map((m) => m.show).filter(Boolean))].slice(0, 40);
    let lookups = 0;
    const shows = new Map();
    for (const id of ids) {
      const show = known.get(`tvmaze:${id}`) || (lookups++ < 8 ? await relatedShow(id) : null);
      if (show) shows.set(id, show);
    }
    for (const m of members) if (shows.has(m.show)) items.set(m.article, shows.get(m.show));
  } else {
    for (const p of await articles([...new Set(members.map((m) => m.article))].slice(0, 100))) {
      if (!p.missing && IS_PART[item.kind](p.description || item.kind.replace('movie', 'film'))) items.set(p.title, fromWikipedia(p, item.kind));
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const own = norm(item.title);
  return sets
    .map(({ id, name, members: list }) => ({
      id, name,
      parts: list
        .filter((m) => items.has(m.article))
        .map((m) => {
          const part = items.get(m.article);
          return { ...part, released: m.released, year: Number(m.released.slice(0, 4)) === 9999 ? part.year : Number(m.released.slice(0, 4)), upcoming: m.released.slice(0, 4) === '9999' || (m.released > today && !m.released.startsWith(`${today.slice(0, 4)}-99`)) };
        })
        .sort((a, b) => a.released.localeCompare(b.released))
        // Some titles have two pages, such as a play and its script.
        .filter((p, i, all) => all.findIndex((o) => norm(o.title) === norm(p.title) && o.year === p.year) === i),
    }))
    // Closest set first: "Avengers" before the whole Marvel universe.
    .sort((a, b) => own.includes(norm(b.name)) - own.includes(norm(a.name)) || a.parts.length - b.parts.length);
}

/* ---------- Episode names and descriptions ---------- */

// Kitsu keeps each season's episodes apart. It pages by 20.
async function kitsuNames(id, from, to) {
  const kitsu = 'https://kitsu.io/api/edge';
  const found = await getJson(`${kitsu}/mappings?${new URLSearchParams({ 'filter[externalSite]': 'anilist/anime', 'filter[externalId]': id, include: 'item' })}`);
  const anime = found.included?.[0]?.id;
  if (!anime) return [];
  const offsets = [];
  for (let at = from - 1; at < to; at += 20) offsets.push(at);
  const pages = await Promise.all(offsets.map((at) => getJson(`${kitsu}/anime/${anime}/episodes?${new URLSearchParams({ sort: 'number', 'page[limit]': 20, 'page[offset]': at, 'fields[episodes]': 'number,canonicalTitle,synopsis,description' })}`)));
  return pages.flatMap((p) => p.data).map(({ attributes: e }) => [e.number, e.canonicalTitle, plain(e.synopsis || e.description).replace(/\s*\(Source:[^)]*\)\s*$/i, '')]);
}

// { number: { name, about } } for episodes `from` to `to`, counted from the start of the show.
export async function loadEpisodes(item, from, to) {
  const collect = (list) => Object.fromEntries(list
    .map(([n, name, about = '']) => [n, { name: /^episode \d+$/i.test(name || '') ? '' : name || '', about }])
    .filter(([n, e]) => n >= from && n <= to && (e.name || e.about)));
  if (item.id.startsWith('tvmaze:')) {
    const out = (await getJson(`${TVMAZE}/shows/${item.id.split(':')[1]}/episodes`)).filter(aired);
    return collect(out.map((e, i) => [i + 1, e.name, plain(e.summary)]));
  }
  if (item.kind !== 'anime') return {};
  const id = item.id.split(':')[1];
  const names = collect(await kitsuNames(id, from, to));
  if (Object.keys(names).length) return names;
  // AniList lists a whole show under each of its seasons, so its names are only
  // safe when there are exactly as many as this season has.
  const data = await anilist('query($id:Int){Media(id:$id){streamingEpisodes{title}}}', { id: Number(id) });
  const listed = data.Media.streamingEpisodes.map((e) => e.title.match(/^Episode (\d+)\s*[-–:]\s*(.+)$/)).filter(Boolean).map((m) => [Number(m[1]), m[2]]);
  return listed.length === item.total && Math.max(...listed.map(([n]) => n)) === item.total ? collect(listed) : {};
}

/* ---------- Manga volumes and chapter names ---------- */

// Wikitext of several articles, in the order asked for: [{ title, text }].
async function wikitexts(titles) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1',
    titles: titles.slice(0, 50).join('|'), prop: 'revisions', rvprop: 'content', rvslots: 'main',
  });
  const { query } = await wikiJson(`https://en.wikipedia.org/w/api.php?${params}`);
  const moved = new Map([...(query?.normalized || []), ...(query?.redirects || [])].map((r) => [r.from, r.to]));
  const order = titles.map((t) => { for (let i = 0; i < 3 && moved.has(t); i++) t = moved.get(t); return t; });
  return (query?.pages || []).filter((p) => p.revisions)
    .map((p) => ({ title: p.title, text: p.revisions[0].slots.main.content }))
    .sort((a, b) => order.indexOf(a.title) - order.indexOf(b.title));
}

// Long series spread their chapters over several articles, linked from the main one.
export async function loadVolumes(item) {
  if (item.format === 'Light novel') return [];
  const names = [item.title, item.alt].filter(Boolean).map((t) => t.replace(/[[\]{}|#<>]/g, ' ').trim());
  const asked = new Set();
  let titles = names.flatMap((t) => [`List of ${t} chapters`, `Lists of ${t} chapters`, `List of ${t} manga volumes`, `${t} (manga)`, t]);
  for (let step = 0; step < 3 && titles.length; step++) {
    titles.forEach((t) => asked.add(t));
    const pages = await wikitexts(titles);
    const isList = (p) => /^Lists? of /.test(p.title);
    const texts = [pages.filter(isList).map((p) => p.text).join('\n'), ...pages.filter((p) => !isList(p)).map((p) => p.text)];
    for (const text of texts) {
      const volumes = volumesFrom(text, item);
      if (volumes.length) return volumes;
    }
    const about = [...names, ...pages.filter((p) => !isList(p)).map((p) => p.title)].map((t) => norm(t.split(':')[0])).filter((t) => t.length > 2);
    const links = [...new Set(pages.flatMap((p) => p.text.match(/Lists? of [^\]|{}#\n]*(?:chapters|volumes)[^\]|{}#\n]*/g) || []).map((t) => t.replace(/''/g, '').trim()))]
      .filter((t) => !asked.has(t) && about.some((a) => norm(t).includes(a)));
    const chapters = links.filter((t) => t.includes('chapters'));
    titles = chapters.length ? chapters : links;
  }
  return [];
}

/* ---------- Voice actors and cast ---------- */

// { heading, people: [{ name, role, image, url, face }] }. `face` is the character
// an actor voices. Books have no cast.
export async function loadCast(item) {
  if (item.id.startsWith('anilist:')) {
    const person = 'name{full} image{medium} siteUrl';
    const data = await anilist(`query($id:Int){Media(id:$id){characters(sort:[ROLE,RELEVANCE,ID],perPage:20){edges{role node{${person}} voiceActors(language:JAPANESE){${person}}}}}}`, { id: Number(item.id.split(':')[1]) });
    const edges = data.Media.characters.edges;
    const voiced = edges.filter((e) => e.voiceActors?.length);
    const card = (p, role, face) => ({ name: p.name.full, role, image: p.image?.medium || '', url: p.siteUrl, face });
    return voiced.length
      ? { heading: 'Voice actors', people: voiced.map((e) => card(e.voiceActors[0], e.node.name.full, e.node.image?.medium)) }
      : { heading: 'Characters', people: edges.map((e) => card(e.node, e.role === 'MAIN' ? 'Main' : 'Supporting')) };
  }
  if (item.id.startsWith('tvmaze:')) {
    const cast = (await getJson(`${TVMAZE}/shows/${item.id.split(':')[1]}/cast`)).slice(0, 20);
    return {
      heading: cast.length && cast.every((c) => c.voice) ? 'Voice actors' : 'Cast',
      people: cast.map((c) => ({ name: c.person.name, role: c.character.name, image: c.person.image?.medium || '', url: c.person.url })),
    };
  }
  if (item.kind !== 'movie') return { heading: '', people: [] };
  const stars = starsFrom(await infobox(item)).slice(0, 20);
  const photos = new Map(stars.length ? (await articles(stars.map((s) => s.page))).map((p) => [p.title, p.thumbnail?.source]) : []);
  return {
    heading: 'Cast',
    people: stars.map(({ page, name }) => ({ name, role: '', image: photos.get(page) || '', url: articleOf(page) })),
  };
}
const articleOf = (page) => (page ? `https://en.wikipedia.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}` : '');

// Titles that loadPeople can take in one request: same kind, same catalog.
export const peopleBatch = (items) => {
  const from = (i) => i.kind + i.id.split(':')[0];
  return items.filter((i) => from(i) === from(items[0])).slice(0, { anilist: 25, tvmaze: 1 }[items[0].id.split(':')[0]] || 40);
};

// Who Stats counts in each title, as a Map of id -> [{ name, image, url, roles: [{ id, name, image }] }]:
// voice actors for anime, actors for TV and movies, authors for manga and books.
// `id` is there only for anime, where it tells another season from another show.
export async function loadPeople(items) {
  const [{ id, kind }] = items;
  const numbers = items.map((i) => Number(i.id.split(':')[1]));
  const who = (p, roles = []) => ({ name: p.name.full, image: p.image?.medium || '', url: p.siteUrl, roles });
  const person = 'name{full} image{medium} siteUrl';
  if (id.startsWith('anilist:')) {
    const wanted = kind === 'anime'
      ? `characters(sort:[ROLE,RELEVANCE,ID],perPage:25){edges{node{id name{full} image{large}} voiceActors(language:JAPANESE){${person}}}}`
      : `staff(sort:[RELEVANCE,ID],perPage:12){edges{role node{${person}}}}`;
    const { Page } = await anilist(`query($ids:[Int]){Page(perPage:50){media(id_in:$ids){id ${wanted}}}}`, { ids: numbers });
    return new Map(Page.media.map((m) => [`anilist:${m.id}`, kind === 'anime'
      ? m.characters.edges.filter((e) => e.voiceActors?.length).map((e) => who(e.voiceActors[0], [{ id: e.node.id, name: e.node.name.full, image: pictured(e.node.image?.large) }]))
      // Not the assistants, editors and translators.
      : m.staff.edges.filter((e) => /^(original )?(story|art|story & art|creator)\s*(\(|$)/i.test(e.role)).map((e) => who(e.node))]));
  }
  if (id.startsWith('tvmaze:')) {
    const cast = await getJson(`${TVMAZE}/shows/${numbers[0]}/cast`);
    return new Map([[id, cast.slice(0, 30).map((c) => ({ name: c.person.name, image: c.person.image?.medium || '', url: c.person.url, roles: c.character?.name ? [{ name: c.character.name, image: pictured(c.character.image?.medium) }] : [] }))]]);
  }
  if (id.startsWith('openlibrary:')) {
    const keys = items.map((i) => `"/works/${i.id.split(':')[1]}"`).join(' OR ');
    const { docs } = await getJson(`https://openlibrary.org/search.json?${new URLSearchParams({ q: `key:(${keys})`, fields: 'key,author_name,author_key', limit: '50' })}`);
    return new Map(docs.map((d) => [`openlibrary:${d.key.split('/').pop()}`, (d.author_name || []).slice(0, 4).map((name, i) => ({
      name, roles: [],
      image: d.author_key?.[i] ? `https://covers.openlibrary.org/a/olid/${d.author_key[i]}-M.jpg?default=false` : '',
      url: d.author_key?.[i] ? `https://openlibrary.org/authors/${d.author_key[i]}` : '',
    }))]));
  }
  const people = kind === 'book' ? authorsFrom : starsFrom;
  return new Map([...await infoboxes(items)].map(([key, text]) => [key, people(text).slice(0, 20).map(({ page, name }) => ({ name, image: '', url: articleOf(page), roles: [] }))]));
}

// Photos of people known only by their Wikipedia article, as a Map of url -> picture.
export async function loadPhotos(urls) {
  const pages = await articles(urls.map((u) => decodeURIComponent(u.split('/wiki/')[1]).replace(/_/g, ' ')));
  return new Map(pages.map((p) => [articleOf(p.title), p.thumbnail?.source || '']));
}

// AniList and TVmaze have pictures of characters; AniList gives a grey stand-in when it has none.
const pictured = (url) => (url && !/\/default\.\w+$/.test(url) ? url : '');

// What else someone from loadCast has done: [{ item, role, image }], best known first.
// `image` is the character's picture, where there is one.
export async function loadRoles({ url }) {
  const id = url.match(/\/(?:staff|character|people)\/(\d+)/)?.[1];
  if (url.includes('/character/')) {
    const data = await anilist(`query($id:Int){Character(id:$id){media(sort:POPULARITY_DESC,perPage:25){nodes{${MEDIA}}}}}`, { id: Number(id) });
    return data.Character.media.nodes.filter(usable).map((m) => ({ item: fromAnilist(m), role: '' }));
  }
  if (url.includes('/staff/')) {
    const page = (n) => `p${n}:characterMedia(sort:POPULARITY_DESC,page:${n},perPage:25){edges{characters{id name{full} image{large}} node{${MEDIA}}}}`;
    const { Staff } = await anilist(`query($id:Int){Staff(id:$id){${page(1)} ${page(2)}}}`, { id: Number(id) });
    return onePerCharacter([...Staff.p1.edges, ...Staff.p2.edges].filter((e) => usable(e.node)).flatMap((e) =>
      e.characters.filter(Boolean).map((c) => ({ character: c.id, item: fromAnilist(e.node), role: c.name.full, image: pictured(c.image?.large) }))));
  }
  if (url.includes('tvmaze.com')) {
    const credits = (await getJson(`${TVMAZE}/people/${id}/castcredits?embed[]=show&embed[]=character`))
      .filter((c) => !c.self && c._embedded?.show && !isAnime(c._embedded.show))
      .sort((a, b) => b._embedded.show.weight - a._embedded.show.weight);
    const shows = new Map(credits.reverse().map((c) => [c._embedded.show.id, c]));
    return [...shows.values()].reverse().slice(0, 40).map((c) => ({ item: fromTvmaze(c._embedded.show), role: c._embedded.character?.name || '', image: pictured(c._embedded.character?.image?.medium) }));
  }
  const who = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item', titles: decodeURIComponent(url.split('/wiki/')[1]) });
  const found = (await wikiJson(`https://en.wikipedia.org/w/api.php?${who}`)).query?.pages?.[0]?.pageprops?.wikibase_item;
  if (!found) return [];
  const query = `SELECT ?a (MAX(?n) AS ?links) WHERE { ?m wdt:P161|wdt:P725 wd:${found}; wikibase:sitelinks ?n. ?a schema:about ?m; schema:isPartOf <https://en.wikipedia.org/>. } GROUP BY ?a ORDER BY DESC(?links) LIMIT 60`;
  const rows = (await getJson(`https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`)).results.bindings;
  const titles = rows.map((r) => decodeURIComponent(r.a.value.split('/wiki/')[1]).replace(/_/g, ' '));
  const pages = new Map((await articles(titles)).map((p) => [p.title, p]));
  return titles.map((t) => pages.get(t)).filter((p) => /\bfilm\b/i.test(p?.description || '')).slice(0, 40).map((p) => ({ item: fromWikipedia(p, 'movie'), role: '' }));
}

/* ---------- Used by the app ---------- */

// The sets a title belongs to, each in release order; the first is the closest fit.
export async function setsOf(item) {
  return (await findSets(item)).filter((s) => s.parts.length > 1);
}

export function browse(options) {
  const by = { anime: browseAnilist, manga: browseAnilist, tv: browseTv, movie: browseMovies, book: browseBooks };
  return by[options.kind](options);
}

// Everything similar to one title, best first within each kind.
// `complete` is false when a source failed, so the caller knows not to keep it.
export async function similar(item) {
  const jobs = [];
  if (item.id.startsWith('anilist:')) jobs.push(similarAnilist(Number(item.id.split(':')[1])));

  const article = findArticle(item);
  const like = async (box) => {
    const title = await article;
    return title ? (await wikipedia(`morelikethis:${quoted(title)}`, box)).pages : null;
  };
  for (const kind of ['movie', 'book']) {
    jobs.push(
      like(kind).then(async (pages) => {
        if (pages) return pages.map((p) => fromWikipedia(p, kind));
        const genre = genresFrom(item.genres.join('. '))[0];
        return genre ? (await browse({ kind, q: '', genre, sort: 'popular', page: 1 })).items.slice(0, 10) : [];
      }),
    );
  }
  jobs.push(like('tv').then(async (pages) => {
    const close = await resolveTv(pages || []);
    return item.kind === 'tv' && close.length > 5 ? close : [...close.slice(0, 5), ...(await tvByGenre(item.genres))];
  }));
  if (!item.id.startsWith('anilist:')) {
    jobs.push(like('animanga').then((pages) => resolveAnilist((pages || []).slice(0, 8).map((p) => p.title.replace(/ \([^)]*\)$/, '')))));
  }

  const settled = await Promise.allSettled(jobs);
  const ok = settled.filter((s) => s.status === 'fulfilled');
  if (!ok.length) throw settled[0].reason;
  const self = new Set(identity(item));
  return {
    items: ok.flatMap((s) => s.value).filter((i) => !identity(i).some((id) => self.has(id))),
    complete: ok.length === settled.length,
  };
}
