// Where titles come from. None of these need a key or an account.
//   Anime, manga: AniList    Movies: Wikipedia    Books: Open Library
// Wikipedia's "more like this" search links the four kinds together.
import { genresFrom, norm, baseTitle, identity } from './core.js';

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
  startDate{year} coverImage{large} siteUrl`;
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

/* ---------- Wikipedia ---------- */

const BOXES = { movie: 'Infobox film', book: 'Infobox book', animanga: 'Infobox animanga/Header' };
const NOT_A_TITLE = {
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
    format: kind === 'movie' ? 'Movie' : 'Book',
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
  const box = item.kind === 'book' ? 'book' : item.format === 'Movie' ? 'movie' : 'animanga';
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

// Open Library keeps descriptions apart from search results.
export async function loadSynopsis(item) {
  if (item.synopsis || !item.id.startsWith('openlibrary:')) return item.synopsis;
  const work = await getJson(`https://openlibrary.org/works/${item.id.split(':')[1]}.json`);
  const d = work.description;
  return plain(typeof d === 'string' ? d : d?.value).split(/\n-{3,}|\n\(\[source/i)[0];
}

/* ---------- Used by the app ---------- */

export function browse(options) {
  const by = { anime: browseAnilist, manga: browseAnilist, movie: browseMovies, book: browseBooks };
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
