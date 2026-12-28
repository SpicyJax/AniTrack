// Where titles come from. None of these need a key or an account.
//   Anime, manga: AniList    TV: TVmaze    Movies: Wikipedia    Books: Open Library
// Wikipedia's "more like this" search links the kinds together.
import { GENRES, genresFrom, runtimeFrom, norm, baseTitle, identity } from './core.js';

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
  startDate{year month day} status coverImage{large} siteUrl episodes chapters nextAiringEpisode{episode} trailer{id site} duration`;
const FORMATS = {
  TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'Web series',
  MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot',
};

async function anilist(query, variables) {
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

async function browseAnilist({ kind, q, genre, sort, page }) {
  const data = await anilist(
    `query($type:MediaType,$q:String,$genre:String,$sort:[MediaSort],$page:Int){
      Page(page:$page,perPage:30){pageInfo{hasNextPage}
        media(type:$type,search:$q,genre:$genre,sort:$sort,isAdult:false,format_not:MUSIC){${MEDIA}}}}`,
    {
      type: kind === 'anime' ? 'ANIME' : 'MANGA',
      q: q || undefined,
      genre: genre || undefined,
      sort: [q ? 'SEARCH_MATCH' : { popular: 'POPULARITY_DESC', top: 'SCORE_DESC', trending: 'TRENDING_DESC' }[sort]],
      page,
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

// Every season, film and special of a series, oldest first. AniList only links
// neighbours (season 1 to season 2), so follow the links outward from one title.
const MAIN_LINE = ['SEQUEL', 'PREQUEL', 'PARENT'];
export async function seriesOf(item) {
  const type = item.kind === 'anime' ? 'ANIME' : 'MANGA';
  const found = new Map();
  const visited = new Set();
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
  return [...found.values()].map(fromAnilist).sort((a, b) => a.released.localeCompare(b.released));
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

async function browseTv({ q, genre, sort, page }) {
  let items;
  if (q) items = (await getJson(`${TVMAZE}/search/shows?${new URLSearchParams({ q })}`)).map((r) => r.show).filter((s) => !isAnime(s)).map(fromTvmaze);
  else if (sort === 'trending') items = await airingShows();
  else items = await popularShows();
  if (genre) items = items.filter((i) => i.genres.includes(genre));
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

async function tvInfo(item) {
  const path = item.id.startsWith('tvmaze:')
    ? `/shows/${item.id.split(':')[1]}?embed=episodes`
    : `/singlesearch/shows?${new URLSearchParams({ q: item.title, embed: 'episodes' })}`;
  const s = await getJson(TVMAZE + path);
  if (norm(s.name) !== norm(item.title)) return {}; // the search settled for another show
  const out = s._embedded.episodes.filter((e) => e.airstamp && Date.parse(e.airstamp) <= Date.now());
  const seasons = {};
  for (const e of out) seasons[e.season] = (seasons[e.season] || 0) + 1;
  return {
    synopsis: item.synopsis || plain(s.summary),
    total: s.status === 'Ended' ? out.length || null : null,
    out: out.length || null,
    seasons: Object.values(seasons),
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

async function browseMovies({ q, genre, page }) {
  const words = [q.replace(/[^\p{L}\p{N}'’.\- ]/gu, ' '), genre && quoted(`${WIKI_GENRE[genre] || genre.toLowerCase()} film`)];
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

async function browseBooks({ q, genre, sort, page }) {
  const parts = [q.replace(/[^\p{L}\p{N}'’.\- ]/gu, ' ').trim(), genre && `subject:"${SUBJECT[genre] || genre.toLowerCase()}"`];
  const params = new URLSearchParams({
    q: parts.filter(Boolean).join(' ') || 'subject:fiction',
    fields: 'key,title,author_name,cover_i,first_publish_year,ratings_average,subject,editions,editions.title,editions.cover_i',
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
    };
  });
  return { items, more: page * 30 < body.numFound };
}

// Details that search results leave out: the description, or how long a series is.
export async function loadInfo(item) {
  if (item.kind === 'tv') return tvInfo(item);
  if (item.kind === 'movie') return { minutes: await movieRuntime(item) };
  if (item.id.startsWith('anilist:')) {
    const data = await anilist('query($id:Int){Media(id:$id){type episodes chapters nextAiringEpisode{episode} trailer{id site} format duration}}', { id: Number(item.id.split(':')[1]) });
    return extras(data.Media);
  }
  return item.id.startsWith('openlibrary:') && !item.synopsis ? { synopsis: await bookSynopsis(item) } : {};
}

async function movieRuntime(item) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    pageids: item.id.split(':')[1], prop: 'revisions', rvprop: 'content', rvslots: 'main', rvsection: '0',
  });
  const body = await wikiJson(`https://en.wikipedia.org/w/api.php?${params}`);
  return runtimeFrom(body.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || '');
}

// Open Library keeps descriptions apart from search results.
async function bookSynopsis(item) {
  const work = await getJson(`https://openlibrary.org/works/${item.id.split(':')[1]}.json`);
  const d = work.description;
  return plain(typeof d === 'string' ? d : d?.value).split(/\n-{3,}|\n\(\[source/i)[0];
}

/* ---------- Used by the app ---------- */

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
