import { KINDS, STATUSES, GENRES, norm, baseTitle, identity, pickSources, rank, blocker, surprise, byGenre, genreTaste, stats, completion, nextPart, setProgress, bundle, seasonAt, fitsFilters, yearStats, timeStats, recurring, longTime, UNITS, progressText, watched, markParts, nextUnseen, partGroups, duration, readBackup, writeBackup } from './core.js';
import { browse, similar, loadInfo, loadLengths, loadCast, loadRoles, loadPeople, loadPhotos, peopleBatch, loadEpisodes, loadVolumes, setsOf } from './sources.js';
import * as store from './store.js';
import { playfulCat, gift } from './cats.js';
import { dressedClawd } from './clawd.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const detail = $('detail');
// Kept by reference: redrawing a dialog that holds it takes it off the page.
const toastBox = $('toast');
const sheet = $('sheet'); // small menus, such as reasons
const menu = $('menu');
const library = new Map();
const state = { view: 'next', forYou: '', kind: 'anime', q: '', genre: '', years: '', sort: 'popular', statKind: '', listKind: '', listStatus: 'done', listFilters: {}, filtersOpen: false };
let drawing = 0; // rises on every screen change, so late results from an old screen are dropped

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

let toastTimer;
function toast(message, action, onAction) {
  clearTimeout(toastTimer);
  const clear = () => toastBox.replaceChildren();
  // An open dialog covers the page, so the message has to live inside it.
  [sheet, detail, document.body].find((el) => el === document.body || el.open).append(toastBox);
  toastBox.replaceChildren(message, ...(action ? [h('button', { onclick: () => { clear(); onAction(); } }, action)] : []));
  toastTimer = setTimeout(clear, 6000);
}

/* ---------- Saving ---------- */

// The same story found through another catalog still counts as logged.
function entryFor(item) {
  if (library.has(item.id)) return library.get(item.id);
  const ids = new Set(identity(item));
  return [...library.values()].find((e) => identity(e).some((id) => ids.has(id)));
}

async function save(item, changes) {
  const old = entryFor(item);
  const entry = { status: 'done', rating: null, ...(old || item), ...changes, updated: Date.now() };
  if (entry.status !== 'no') {
    delete entry.reason;
    delete entry.avoid;
  }
  try {
    await store.put('entries', entry);
  } catch {
    toast('Could not save. Your phone may be out of storage.');
    return null;
  }
  library.set(entry.id, entry);
  navigator.storage?.persist?.(); // ask the phone not to clear the list
  return entry;
}

async function drop(entry) {
  await store.remove('entries', entry.id);
  library.delete(entry.id);
  toast(`Removed ${entry.title}`, 'Undo', async () => {
    await store.put('entries', entry);
    library.set(entry.id, entry);
    refresh();
  });
}

/* ---------- Not interested ---------- */

const REASON_TEXT = { genre: (e) => `Less ${e.avoid.join(' and ')}`, series: () => 'Whole series', title: () => 'Only this title' };
const whyNot = (entry) => (REASON_TEXT[entry.reason] || REASON_TEXT.title)(entry);

async function turnDown(item, reason, avoid = []) {
  const before = entryFor(item);
  const entry = await save(item, { status: 'no', rating: null, reason, avoid });
  sheet.close();
  if (!entry) return;
  redrawAll(); // the close event can arrive late
  toast(`${item.title} won’t be suggested again.`, 'Undo', async () => {
    await store.remove('entries', entry.id);
    library.delete(entry.id);
    if (before) {
      await store.put('entries', before);
      library.set(before.id, before);
    }
    redrawAll();
  });
}

function askWhy(item) {
  const reading = item.kind === 'manga' || item.kind === 'book';
  const choice = (title, effect, onclick) => h('button', { className: 'choice', onclick }, h('b', {}, title), h('span', {}, effect));
  openSheet(
    h('h1', { id: 'sheet-title' }, `Why not ${item.title}?`),
    h('p', { className: 'soft' }, 'Your answer changes what gets suggested.'),
    choice(`I’ve already ${reading ? 'read' : 'watched'} it`, 'Adds it to Finished, so you can rate it', async () => {
      const saved = await save(item, { status: 'done' });
      sheet.close();
      if (saved) toast(`Added ${item.title}`, 'Rate it', () => openDetail(item));
    }),
    item.genres.length > 0 && choice('I don’t like this genre', 'Lets you pick a genre to see less of', () => askGenre(item)),
    choice('I’m not into this series', 'Also hides its sequels, seasons and spin-offs', () => turnDown(item, 'series')),
    choice('Just not this one', 'Hides only this title', () => turnDown(item, 'title')));
}

function askGenre(item) {
  const avoid = new Set();
  const stop = h('button', { className: 'btn main', disabled: true, onclick: () => turnDown(item, 'genre', [...avoid]) }, 'Show me less');
  openSheet(
    h('h1', { id: 'sheet-title' }, 'Which genre don’t you like?'),
    h('p', { className: 'soft' }, 'You’ll see less of it in every format. A strong match can still appear, and each time you choose the same genre it counts for more.'),
    h('div', { className: 'row', role: 'group', 'aria-label': 'Genres' }, item.genres.map((g) => {
      const chip = h('button', { className: 'chip', 'aria-pressed': 'false', onclick: () => {
        if (!avoid.delete(g)) avoid.add(g);
        chip.setAttribute('aria-pressed', String(avoid.has(g)));
        stop.disabled = !avoid.size;
      } }, g);
      return chip;
    })),
    h('div', { className: 'row' }, stop, h('button', { className: 'btn', onclick: () => askWhy(item) }, 'Back')));
}

function openSheet(...content) {
  sheet.replaceChildren(h('button', { className: 'btn close', onclick: () => sheet.close() }, 'Close'), ...content.filter(Boolean));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

/* ---------- Surprise me ---------- */

// Titles from the list and from every series on it. Neither For you nor Surprise me offers them.
const mine = () => [...library.values()].flatMap((e) => [e, ...(e.status === 'no' ? [] : setOf(e)?.parts || [])]);

// A test for titles that are new: not on the list, not part of a series on it, not turned down.
function isNew() {
  const known = new Set(mine().flatMap(identity));
  const blocked = blocker([...library.values()]);
  return (i) => !i.upcoming && !identity(i).some((id) => known.has(id)) && !blocked(i);
}

let surprised = []; // shown lately, so they do not come straight back
let lastKind;
async function pickSurprise() {
  const entries = [...library.values()];
  for (const e of entries) await keptSets(e);
  let results = shown?.results || [];
  if (!results.length) {
    // For you may not have been opened yet, so look up a few matches here.
    const found = await Promise.allSettled(pickSources(entries).slice(0, 3).map(async (source) => ({ source, items: await similarTo(source) })));
    results = found.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  }
  const ranked = rank(entries, current(results), mine());
  // Every format has the same chance, except that the last one shown waits its turn.
  const kinds = Object.keys(KINDS).map((k) => [k === lastKind ? 1 : Math.random(), k]).sort(([a], [b]) => a - b);
  let failure;
  for (const [, kind] of kinds) {
    try {
      let pool = ranked[kind].slice(0, 12).filter(isNew());
      if (pool.every((i) => surprised.includes(i.id))) pool = (await popularIn(kind, '')).filter(isNew());
      for (let tries = 0; tries < 6 && pool.length; tries++) {
        const item = surprise(pool, surprised);
        surprised = [...surprised, item.id].slice(-15);
        // The list may hold a part of its series that has not been looked up yet.
        await setsFor(item).catch(() => {});
        if (!(setOf(item)?.parts || []).some((p) => entryFor(p))) {
          lastKind = kind;
          return item;
        }
        pool = pool.filter((i) => i !== item);
      }
    } catch (error) {
      failure = error; // try the next format
    }
  }
  if (failure) throw failure;
  return null;
}

// A present that shakes while a title is found, then opens to show it.
function openSurprise() {
  let turn = 0;
  const card = h('div', { className: 'wonder-card' });
  const box = h('dialog', { className: 'wonder', 'aria-label': 'Surprise me', onclick: (e) => { if (e.target === box) box.close(); }, onclose: () => { turn = -1; box.remove(); } },
    h('button', { className: 'round', 'aria-label': 'Close', onclick: () => box.close() }, '✕'), card);
  const again = (text) => h('button', { className: 'btn', onclick: deal }, text);
  const pause = (ms) => new Promise((done) => setTimeout(done, calm.matches ? 0 : ms));
  async function deal() {
    const now = ++turn;
    const present = h('div', { className: 'present', role: 'status' }, h('span', { className: 'unseen' }, 'Finding something for you'));
    present.insertAdjacentHTML('beforeend', gift());
    card.replaceChildren(present);
    try {
      const [item] = await Promise.all([pickSurprise(), pause(900)]);
      if (turn !== now) return;
      if (item) {
        present.classList.add('opened');
        await pause(450);
        if (turn !== now) return;
      }
      if (!item) return card.replaceChildren(h('p', {}, 'Nothing new to show right now.'), again('Try again'));
      const about = h('p', { className: 'about' }, item.synopsis || '');
      card.replaceChildren(h('div', { className: 'deal' }, cover(item),
        h('p', { className: `kind ${item.kind}` }, KIND_NAME[item.kind]),
        h('h1', {}, item.title),
        h('p', { className: 'soft' }, [item.year, item.score && `★ ${item.score.toFixed(1)}`].filter(Boolean).join(', ')),
        item.genres.length > 0 && h('p', { className: 'soft' }, item.genres.slice(0, 3).join(', ')), about,
        h('div', { className: 'row' }, h('button', { className: 'btn main', onclick: () => { box.close(); openDetail(item); } }, 'See details'), again('Another one'))));
      if (!item.synopsis) loadInfo(item).then((info) => { if (turn === now) about.textContent = info.synopsis || ''; }, () => {});
    } catch (error) {
      if (turn === now) card.replaceChildren(problem(error, deal));
    }
  }
  document.body.append(box);
  box.showModal();
  deal();
}

/* ---------- Recommendations ---------- */

const TWO_WEEKS = 14 * 864e5;
const FORMAT = 3; // raise when saved matches gain new fields, so old ones are fetched again
async function similarTo(item) {
  const kept = await store.get('similar', item.id);
  if (kept?.v === FORMAT && Date.now() - kept.at < TWO_WEEKS) return kept.items;
  try {
    const { items, complete } = await similar(item);
    if (complete) await store.put('similar', { id: item.id, v: FORMAT, at: Date.now(), items }).catch(() => {});
    return items;
  } catch (error) {
    if (kept) return kept.items;
    throw error;
  }
}

/* ---------- Sets: titles that belong together ---------- */

// Item id -> its sets, for everything looked up so far. On disk each set is
// stored once, and each title points to the sets it is in.
const sets = new Map();
const WEEK = TWO_WEEKS / 2;

async function keptSets(item) {
  if (sets.has(item.id)) return sets.get(item.id);
  const pointer = await store.get('similar', `sets:${item.id}`);
  if (!pointer || Date.now() - pointer.at > WEEK) return null;
  const list = (await Promise.all(pointer.sets.map((id) => store.get('similar', `set:${id}`)))).filter(Boolean).map((r) => r.set);
  if (list.length < pointer.sets.length) return null;
  sets.set(item.id, list);
  return list;
}

async function setsFor(item) {
  const kept = await keptSets(item);
  if (kept) return kept;
  const list = await setsOf(item);
  // An anime or manga set is the same from every part, so one lookup covers them all.
  const covers = item.id.startsWith('anilist:') && list.length ? list[0].parts.map((p) => p.id) : [item.id];
  for (const id of covers) sets.set(id, list);
  const at = Date.now();
  await store.put('similar',
    ...list.map((set) => ({ id: `set:${set.id}`, at, set })),
    ...covers.map((id) => ({ id: `sets:${id}`, at, sets: list.map((s) => s.id) }))).catch(() => {});
  return list;
}

// The set shown for a title: the one picked by hand, else the closest fit.
const setOf = (entry) => {
  const list = sets.get(entry.id) || [];
  return list.find((s) => s.id === entry.set) || list[0];
};

// Fast lookups when a screen checks many titles against the list.
function finder() {
  const index = new Map();
  for (const e of library.values()) for (const id of identity(e)) if (!index.has(id)) index.set(id, e);
  return (item) => library.get(item.id) || identity(item).map((id) => index.get(id)).find(Boolean);
}

// Looks up sets for the whole list in the background, slowly enough for the
// catalogs' limits, and redraws as they arrive.
let gathering = false;
async function gatherSets() {
  if (gathering) return;
  gathering = true;
  let failures = 0;
  let fresh = 0;
  const entries = () => [...library.values()].filter((e) => e.status !== 'no' && !sets.has(e.id)).sort((a, b) => b.updated - a.updated);
  try {
    for (const e of entries()) await keptSets(e);
    drawSets();
    const tried = new Set();
    for (let e; (e = entries().find((x) => !tried.has(x.id))) && failures < 2;) {
      tried.add(e.id);
      try {
        await setsFor(e);
        failures = 0;
        if (++fresh % 3 === 0) drawSets();
      } catch {
        failures++;
      }
      await new Promise((done) => setTimeout(done, e.id.startsWith('anilist:') ? 2500 : 800));
    }
  } finally {
    gathering = false;
  }
  if (fresh) drawSets();
}

function drawSets() {
  if (state.view === 'next') {
    if (!state.forYou) return;
    drawUpNext();
    if (shown?.done) drawRails();
  }
  // Redrawing would close a filter menu that is open.
  else if (state.view === 'list' && !detail.open && !sheet.open && document.activeElement?.tagName !== 'SELECT') showList();
}

const progressOf = (set, find) => setProgress(set.parts, (p) => find(p)?.status);
const progressIn = (set, find) => {
  const { done, total } = progressOf(set, find);
  return `${done} of ${total} finished`;
};

// Shown on every title that is on the list. "Watch later" means not started.
const TAGS = { done: '✓ Finished', doing: '▶ In progress', want: '○ Not started' };
const tag = (status) => (TAGS[status] ? h('span', { className: `tag ${status}` }, TAGS[status]) : '');

const when = (p) => (p.upcoming ? `not out yet${p.year ? ` (${p.year})` : ''}` : p.year);

function partRow(p, find, { step, here } = {}) {
  const entry = find(p);
  const more = entry && [entry.status === 'doing' && progressText(entry), entry.rating && `★ ${entry.rating}/10`].filter(Boolean).join(', ');
  const label = entry?.status === 'no' ? h('span', { className: 'meta' }, STATUSES.no) : p.upcoming ? '' : tag(entry?.status || 'want');
  return h('li', { 'aria-current': String(!!here) },
    h('button', { className: 'open', disabled: !!here, onclick: () => openDetail(entry || p) },
      step ? h('span', { className: 'step' }, String(step)) : '', cover(p),
      h('span', {}, h('span', { className: 'name' }, p.title),
        h('span', { className: 'meta' }, [p.format, when(p), p.total > 1 && UNITS[p.kind] && `${p.total} ${UNITS[p.kind].toLowerCase()}s`, p.extra && 'side story'].filter(Boolean).join(', ')),
        h('span', { className: 'line' }, label, more && h('span', { className: 'meta' }, more)))));
}

// Watch next plus the whole set. `item` is the title being viewed, if any.
function setView(list, current, item, pick) {
  const find = finder();
  const { parts } = current;
  const ids = item && new Set(identity(item));
  const here = item ? parts.findIndex((p) => identity(p).some((id) => ids.has(id))) : -1;
  const reading = parts[0].kind === 'manga' || parts[0].kind === 'book';
  const next = nextPart(parts, (p) => find(p)?.status, here >= 0 ? here : undefined);
  const whole = h('ol', { className: 'todo parts' });
  const draw = (all) => {
    // Long sets open around the current part: Marvel alone has dozens of films.
    const from = all || parts.length <= 8 ? 0 : Math.max(0, Math.min((here >= 0 ? here : next ? parts.indexOf(next) : 0) - 1, parts.length - 6));
    const to = all || parts.length <= 8 ? parts.length : from + 6;
    whole.replaceChildren(...parts.slice(from, to).map((p, i) => partRow(p, find, { step: from + i + 1, here: from + i === here })));
    more.hidden = to - from === parts.length;
  };
  const more = h('button', { className: 'btn', onclick: () => draw(true) }, `Show all ${parts.length}`);
  draw(false);
  return [
    h('h2', {}, reading ? 'Read next' : 'Watch next'),
    next ? h('ul', { className: 'todo parts up' }, partRow(next, find)) : h('p', { className: 'soft' }, 'Nothing after this. You’re at the end of the set.'),
    h('h2', {}, `The whole set: ${current.name}`),
    h('p', { className: 'soft' }, [here >= 0 && `Part ${here + 1} of ${parts.length}`, progressIn(current, find), 'in order of release'].filter(Boolean).join(', ')),
    list.length > 1 ? chips(Object.fromEntries(list.map((s) => [s.id, s.name])), current.id, pick, 'row', 'Set') : '',
    whole, h('div', { className: 'row' }, more),
  ];
}

// Remembers which set to follow for a title without moving it up the list.
async function followSet(item, id) {
  const entry = finder()(item);
  if (!entry) return;
  entry.set = id;
  await store.put('entries', entry);
}

function openSet(set) {
  openSheet(h('h1', { id: 'sheet-title' }, set.name), ...setView([set], set));
}

function setCard(set, find) {
  const { done, total, status } = progressOf(set, find);
  const face = cover(set.parts.find((p) => find(p)) || set.parts[0]);
  face.append(tag(status));
  return h('div', { className: 'card', role: 'listitem' },
    h('button', { className: 'open', onclick: () => openSet(set) },
      h('span', { className: 'stack' }, face),
      h('span', { className: 'name' }, set.name), h('span', { className: 'meta' }, progressIn(set, find)),
      h('span', { className: 'track' }, h('i', { style: `width:${total ? (done / total) * 100 : 0}%` }))));
}

// For you: the next part of every set that has been started.
let upNext = h('div');
let sequels = new Map(); // next part -> name of its set
function drawUpNext() {
  const find = finder();
  const blocked = blocker([...library.values()]);
  const started = [...library.values()].filter((e) => e.status === 'done' || e.status === 'doing').sort((a, b) => b.updated - a.updated);
  const after = new Map();
  for (const { set } of bundle(started, setOf)) {
    const next = set && nextPart(set.parts, (p) => find(p)?.status);
    if (next && next.kind === state.forYou && !next.upcoming && !blocked(next)) after.set(next, set.name);
  }
  sequels = after;
  drawHero();
  upNext.replaceChildren(...(after.size ? [h('h2', {}, 'Next in your sets'), cards('rail', [...after.keys()], (i) => `Next in ${after.get(i)}`)] : []));
}

// Wide artwork, or the poster blurred to fill the space where a catalog has none.
function backdrop(item) {
  const box = h('div', { className: 'backdrop' });
  const src = item.banner || item.cover;
  if (!src) return box;
  const img = h('img', { alt: '', referrerPolicy: 'no-referrer', className: item.banner ? '' : 'soften', src });
  img.onerror = () => img.remove();
  box.append(img);
  return box;
}

// The featured title: the next part of a series if there is one, else the best match.
let hero = h('div');
let picks = {};
let featured = null;
async function drawHero() {
  const candidates = [...sequels.keys(), ...(picks[state.forYou] || [])];
  // Stay on the same title while more results load.
  const item = candidates.find((i) => i.id === featured?.id) || candidates[0];
  if (!item) {
    featured = null;
    if (!shown?.ids || shown.done) hero.replaceChildren(h('h1', {}, KINDS[state.forYou]));
    else if (!hero.hasChildNodes()) hero.append(ghostHero());
    return;
  }
  const changed = featured?.id !== item.id;
  if (!changed) item.banner ??= featured.banner;
  featured = item;
  const art = backdrop(item);
  hero.replaceChildren(h('section', { className: 'hero', 'aria-label': 'Featured' }, art,
    h('div', { className: 'hero-body' }, cover(item), h('div', {},
      h('p', { className: 'eyebrow' }, sequels.has(item) ? `Next in ${sequels.get(item)}` : reason(item)),
      h('h1', {}, item.title),
      h('p', { className: 'soft' }, [KIND_NAME[item.kind], item.year, ...item.genres.slice(0, 2)].filter(Boolean).join(', ')))),
    h('div', { className: 'row' }, h('button', { className: 'btn main', onclick: () => openDetail(item) }, 'See details'))));
  follow();
  if (!changed || item.banner !== undefined || !['anime', 'manga', 'tv'].includes(item.kind)) return;
  try {
    item.banner = (await loadInfo(item)).banner || '';
    if (item.banner && featured === item) hero.querySelector('.backdrop')?.replaceWith(backdrop(item));
  } catch { /* the blurred poster stays */ }
}

/* ---------- Shared pieces ---------- */

// `instead` is a picture to show in place of the title's own, which stands in if it won't load.
function cover(item, instead) {
  const box = h('span', { className: `cover ${item.kind}` }, h('span', {}, item.title));
  const src = instead || item.cover;
  if (src) {
    const img = h('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src });
    // An empty box until the picture is here, then it fades in.
    if (!img.complete) {
      img.className = 'coming';
      img.onload = () => { img.className = ''; };
    }
    img.onerror = () => {
      if (instead && item.cover) {
        instead = '';
        img.src = item.cover;
      } else img.remove();
    };
    box.append(img);
  }
  return box;
}

// Empty boxes in the shape of what is on its way. The words are for screen readers.
const blank = (className = '') => h('span', { className: `blank ${className}` });
const ghost = () => h('div', { className: 'ghost' }, h('div', { className: 'glow' }, h('span', { className: 'cover' }), blank(), blank('short')));
const ghosts = (className, n) => h('div', { className, 'aria-hidden': 'true' }, Array.from({ length: n }, ghost));
const ghostRow = () => h('div', { 'aria-hidden': 'true' }, h('h2', {}, blank('heading glow')), ghosts('rail', 6));
const ghostHero = () => h('section', { className: 'hero', 'aria-hidden': 'true' }, h('div', { className: 'backdrop' }),
  h('div', { className: 'hero-body glow' }, h('span', { className: 'cover' }), h('div', {}, blank('short'), blank('heading'), blank())),
  h('div', { className: 'row glow' }, blank('button')));
const waiting = (words, ...shapes) => h('div', { role: 'status' }, h('span', { className: 'unseen' }, words), ...shapes);

const TABS = { ...KINDS, tv: 'TV' }; // short enough for a row of buttons
const facts = (item) => [item.format, item.year].filter(Boolean).join(', ');

// The title in the middle of a sideways row grows, and so does the middle row of a
// grid. style.css ties that to the scrolling itself; this is for a mouse, where the
// title pointed at grows, and for browsers that cannot do it in CSS.
let popped = [];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const mouse = matchMedia('(hover: hover)');
const smooth = CSS.supports('animation-timeline: view()');
function pop(els) {
  if (calm.matches) return;
  for (const el of popped) if (!els.includes(el)) el.classList.remove('popped');
  for (const el of els) el.classList.add('popped');
  popped = els;
}
document.addEventListener('pointerover', (e) => {
  const el = e.pointerType === 'mouse' && mouse.matches && e.target.closest('.card');
  if (el) { pop([el]); follow(); }
});
function popInView(target) {
  const el = target === document ? document.documentElement : target;
  const box = target === document ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : el.getBoundingClientRect();
  const rail = el.matches('.rail');
  const off = (c) => { const b = c.getBoundingClientRect(); return rail ? Math.abs(b.left + b.width / 2 - box.left - box.width / 2) : Math.abs(b.top + b.height / 2 - box.top - box.height / 2); };
  const all = [...el.querySelectorAll(rail ? '.card' : '.grid .card')].filter((c) => c.offsetParent);
  const least = Math.min(...all.map(off));
  if (all.length) pop(all.filter((c) => off(c) < least + 2));
}
let popping = 0;
document.addEventListener('scroll', ({ target }) => {
  if (smooth || mouse.matches || popping) return;
  popping = requestAnimationFrame(() => { popping = 0; popInView(target); });
}, { capture: true, passive: true });

// With a `character` ({ name, image }) the card is about them: no status or rating, and the title is the small print.
function card(item, meta = facts(item), character) {
  const el = h('div', { className: 'card', role: 'listitem' });
  el.item = item;
  const art = cover(item, character?.image);
  const mark = h('span', { className: 'mark' });
  art.append(mark);
  el.paint = () => {
    if (character) return;
    const entry = entryFor(item);
    const label = tag(entry?.status);
    if (label && entry.rating) label.append(` ★ ${entry.rating}`);
    mark.replaceChildren(label);
  };
  el.finished = () => entryFor(item)?.status === 'done';
  el.paint();
  el.append(h('button', { className: 'open', onclick: () => openDetail(item) }, art, h('span', { className: 'name' }, character ? character.name : item.title), h('span', { className: 'meta' }, character ? item.title : meta)));
  return el;
}

const cards = (className, items, meta) =>
  h('div', { className, role: 'list' }, items.map((i) => card(i, meta?.(i))));

function chips(options, current, pick, className = 'row', label) {
  return h('div', { className, role: 'group', 'aria-label': label },
    Object.entries(options).map(([value, text]) =>
      h('button', { className: 'chip', 'aria-pressed': String(value === String(current ?? '')), onclick: () => pick(value) }, text)));
}

function problem(error, retry) {
  return h('div', { role: 'alert' }, h('p', {}, error.message), h('button', { className: 'btn', onclick: retry }, 'Try again'));
}

/* ---------- For you ---------- */

// The art behind For you is that of the title being looked at: the one under the mouse,
// else the middle one of the row being scrolled, or of the row nearest the middle.
let scene = h('div');
let looking = 0;
const nearest = (els, across) => {
  const off = (el) => { const b = el.getBoundingClientRect(); return Math.abs(across ? b.left + b.width / 2 - innerWidth / 2 : b.top + b.height / 2 - innerHeight / 2); };
  return els.reduce((a, b) => (off(b) < off(a) ? b : a));
};
function follow(target) {
  if (looking || !scene.isConnected) return;
  looking = setTimeout(() => {
    looking = 0;
    if (!scene.isConnected) return;
    const pointed = mouse.matches && view.querySelector('.card:hover');
    const rows = [...view.querySelectorAll('.rail')].filter((el) => el.offsetParent && el.children.length);
    if (featured) rows.push(hero);
    if (!rows.length) return;
    const row = rows.includes(target) ? target : nearest(rows);
    paintScene(pointed ? pointed.item : row === hero ? featured : nearest([...row.children], true).item);
  }, 120);
}
function paintScene(item) {
  const src = item?.cover || item?.banner;
  if (!src || scene.dataset.src === src) return;
  scene.dataset.src = src;
  const box = scene;
  const img = h('img', { alt: '', referrerPolicy: 'no-referrer', src });
  // Fades in over the last one, which goes once it is covered.
  img.onload = () => { if (box.dataset.src === src) box.append(img); };
  img.onanimationend = () => { while (box.firstChild !== img) box.firstChild.remove(); };
}
document.addEventListener('scroll', (e) => follow(e.target), { capture: true, passive: true });

// A row's scroll bar shows while the row moves, and goes soon after it stops.
const resting = new WeakMap();
document.addEventListener('scroll', ({ target }) => {
  if (!target.matches?.('main .rail')) return;
  target.classList.add('moving');
  clearTimeout(resting.get(target));
  resting.set(target, setTimeout(() => target.classList.remove('moving'), 900));
}, { capture: true, passive: true });

// What For you is showing, so a small change can re-rank it without starting over.
let shown = null;
const current = (results) => results.map((r) => ({ ...r, source: library.get(r.source.id) || r.source }));

// First the format, then its rows by genre.
const ICONS = {
  anime: 'M12 3l2.200 5.800L20 11l-5.800 2.200L12 19l-2.200-5.800L4 11l5.800-2.200zM19 16l.8 2.200L22 19l-2.200.8L19 22l-.8-2.200L16 19l2.200-.8z',
  manga: 'M12 6c-2-1.500-5-2-9-2v14c4 0 7 .5 9 2 2-1.500 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14M6 8.500h3M6 12h3M15 8.500h3M15 12h3',
  tv: 'M3 7h18v12H3zM8 3l4 4 4-4M7 22h10',
  movie: 'M3 9h18v11H3zM3 9l1-4.500 17-1V9M8 4.300L6.500 9M13.500 4L12 9M19 3.700L17.500 9',
  book: 'M5 4.500A2.500 2.500 0 0 1 7.500 2H19v16H7.500A2.500 2.500 0 0 0 5 20.500zM5 20.500A2 2 0 0 0 7 22h12v-4M9 7h6',
};
// What is popular in a format, kept so the boxes fill at once next time.
async function topOf(kind) {
  const id = `top:${kind}`;
  const kept = await store.get('similar', id);
  if (kept && Date.now() - kept.at < TWO_WEEKS) return kept.items;
  try {
    const items = await popularIn(kind, '');
    await store.put('similar', { id, at: Date.now(), items }).catch(() => {});
    return items;
  } catch {
    return kept?.items || []; // offline: the list's own posters will do
  }
}

// Fills a format's box with posters: the best rated on the list, then popular titles.
const POSTERS = 6;
async function formatArt(box, kind) {
  const own = [...library.values()].filter((e) => e.kind === kind && e.status !== 'no')
    .sort((a, b) => (b.rating || 0) - (a.rating || 0) || b.updated - a.updated);
  await Promise.all(own.map(keptSets));
  const seen = new Set();
  // One poster per series.
  const once = (i) => {
    const name = norm(baseTitle(i.title));
    return i.cover && !seen.has(name) && seen.add(name);
  };
  const posters = bundle(own, setOf).map((g) => g.entries.find((e) => e.cover) || g.entries[0]).filter(once);
  if (posters.length < POSTERS) posters.push(...(await topOf(kind)).filter(isNew()).filter(once));
  // The larger size of the same poster, where the catalog keeps one.
  const larger = (src) => src.replace('/cover/medium/', '/cover/large/').replace(/-M\.jpg$/, '-L.jpg');
  const spare = posters.splice(POSTERS);
  box.replaceChildren(...posters.map((item) => {
    const img = h('img', { alt: '', referrerPolicy: 'no-referrer', src: larger(item.cover) });
    let small = false;
    // A poster that won't load tries its smaller size, then makes way for another title.
    img.onerror = () => {
      if (!small) { small = true; img.src = item.cover; }
      else if ((item = spare.shift())) { small = false; img.src = larger(item.cover); }
      else img.remove();
    };
    return img;
  }));
}

// One wide box per format, filled with posters.
function formatBoxes(pick) {
  return h('div', { className: 'formats' }, Object.entries(KINDS).map(([kind, name]) => {
    const tile = h('button', { className: `format ${kind}`, onclick: () => pick(kind) });
    const art = h('span', { className: 'tile-art' });
    tile.append(art);
    formatArt(art, kind);
    tile.append(icon(ICONS[kind]), h('span', { className: 'name' }, name));
    return tile;
  }));
}

function icon(path) {
  const el = h('span', { className: 'icon' });
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  return el;
}

function showFormats() {
  shown = null;
  view.replaceChildren(h('h1', { className: 'middle' }, 'What are you in the mood for?'),
    formatBoxes((kind) => { deeper(1); state.forYou = kind; scrollTo(0, 0); showNext(++drawing); }));
  gatherSets();
}

async function showNext(turn) {
  if (!state.forYou) return showFormats();
  const entries = [...library.values()];
  const sources = pickSources(entries);
  hero = h('div');
  picks = {};
  upNext = h('div');
  scene = h('div', { className: 'scene' });
  const status = h('p', { className: `soft middle ${sources.length ? 'soon glow' : ''}`, role: 'status' }, sources.length ? 'Finding matches…' : 'Popular titles for now. Finish and rate a few, and this page will follow your taste.');
  const rails = h('div', {}, ghostRow(), ghostRow(), ghostRow());
  const results = [];
  shown = { ids: sources.map((s) => s.id).join(), box: rails, results, done: false, turn };
  view.replaceChildren(
    chips(TABS, state.forYou, (kind) => { state.forYou = kind; showNext(++drawing); }, 'tabs', 'Format'),
    hero, status, upNext, rails, scene);
  drawUpNext();
  let failure;
  // Series already looked up come from this device, so they show at once.
  for (const e of entries) await keptSets(e);
  if (turn !== drawing) return;
  drawUpNext();
  for (const source of sources) {
    try {
      const sequels = setsFor(source).then(() => { if (turn === drawing) drawUpNext(); }, () => {});
      results.push({ source, items: await similarTo(source) });
      await sequels;
    } catch (error) {
      failure = error;
    }
    if (turn !== drawing) return;
    status.textContent = `Finding matches… ${results.length} of ${sources.length} titles checked`;
    // Draw the first results at once, then the finished ranking.
    if (results.length === 1 && sources.length > 1) drawRails();
  }
  shown.done = true;
  drawRails();
  status.classList.remove('soon', 'glow');
  if (sources.length) status.textContent = `Based on ${results.length} ${results.length === 1 ? 'title' : 'titles'} you finished.`;
  if (failure) view.append(problem(failure, () => showNext(++drawing)));
  gatherSets();
}

// Rows that hold few matches are topped up with what is popular in that genre.
const popular = new Map();
const asking = new Map(); // the same, still on the way
async function popularIn(kind, genre) {
  const key = `${kind}:${genre}`;
  if (popular.has(key)) return popular.get(key);
  if (!asking.has(key)) asking.set(key, browse({ kind, genre, q: '', years: '', sort: 'popular', page: 1 }).finally(() => asking.delete(key)));
  popular.set(key, (await asking.get(key)).items);
  return popular.get(key);
}

const votes = (n) => `${n.toLocaleString()} ${n === 1 ? 'vote' : 'votes'}`;
const reason = (i) => i.fans
  ? `${votes(i.fans.votes)} from fans of ${i.fans.of}`
  : `Because of ${i.because.slice(0, 2).join(' and ')}`;

function drawRails() {
  const { box, results, done, turn } = shown;
  const kind = state.forYou;
  const entries = [...library.values()];
  picks = rank(entries, current(results), mine(), 70);
  drawHero();
  const scrolled = Object.fromEntries([...box.querySelectorAll('.rail')].map((r) => [r.dataset.genre, r.scrollLeft]));
  const groups = byGenre(picks[kind]);
  if (done) {
    // At least twelve rows where there are enough genres, starting with the genres rated best.
    const taste = genreTaste(entries);
    const more = genresFor(kind).filter((g) => (taste[g] ?? 0) >= 0).sort((a, b) => (taste[b] ?? 0) - (taste[a] ?? 0));
    for (const g of more) if (groups.length < 12 && !groups.some(([name]) => name === g)) groups.push([g, []]);
  }
  const used = new Set(groups.flatMap(([, items]) => items).flatMap(identity));
  const rows = groups.map(([genre, items]) => {
    const rail = cards('rail', items, reason);
    rail.dataset.genre = genre;
    return { genre, items, rail, row: h('div', { hidden: !items.length }, h('h2', {}, genre), rail) };
  });
  box.replaceChildren(...rows.map((r) => r.row));
  const scrollBack = () => { for (const { rail, genre } of rows) rail.scrollLeft = scrolled[genre] || 0; };
  if (!done) {
    for (let n = rows.filter((r) => r.items.length).length; n < 3; n++) box.append(ghostRow());
    return scrollBack();
  }
  const fill = ({ genre, items, rail, row }, list) => {
    const fits = isNew();
    const extra = list.filter((i) => fits(i) && !identity(i).some((id) => used.has(id))).slice(0, 10 - items.length);
    for (const i of extra) for (const id of identity(i)) used.add(id);
    rail.querySelectorAll('.ghost').forEach((el) => el.remove());
    rail.append(...extra.map((i) => card(i, `Popular in ${genre}`)));
    row.hidden = !rail.children.length;
    follow();
  };
  const thin = rows.filter((r) => r.items.length < 6);
  const toFill = thin.filter((r) => !popular.has(`${kind}:${r.genre}`));
  for (const r of thin) if (!toFill.includes(r)) fill(r, popular.get(`${kind}:${r.genre}`));
  for (const { items, rail, row } of toFill) {
    rail.append(...Array.from({ length: 6 - items.length }, ghost));
    row.hidden = false;
  }
  scrollBack();
  (async () => {
    for (const r of toFill) {
      try {
        const list = await popularIn(kind, r.genre);
        if (turn !== drawing || !r.row.isConnected) return;
        fill(r, list);
      } catch { fill(r, []); /* the row keeps what it has */ }
    }
    if (turn === drawing && box.isConnected && rows.every((r) => r.row.hidden)) box.append(h('p', { className: 'middle' }, 'Nothing to show right now. Check your connection, or undo a choice in My list under Not interested.'));
  })();
}

/* ---------- Browse ---------- */

const SORTS = { popular: 'Most popular', top: 'Highest rated', trending: 'Trending now' };
// Earliest decade offered, and the range for anything older.
const FIRST_YEAR = { anime: [1960], manga: [1960], tv: [1950], movie: [1900], book: [1900, '1000-1899'] };
const SORTS_FOR = { anime: ['popular', 'top', 'trending'], manga: ['popular', 'top', 'trending'], tv: ['popular', 'top', 'trending'], movie: ['popular'], book: ['popular', 'top'] };

function showBrowse() {
  const results = h('div');
  const controls = h('div');
  let typing;
  let search = 0;

  // Runs when results load, not when a title is added,
  // so a card stays put while you are still rating it.
  const hideFinished = () => {
    const hide = localStorage.getItem('show-finished') !== 'yes';
    for (const c of results.querySelectorAll('.card')) c.hidden = hide && c.finished();
  };

  // `skipped` counts pages in a row that were nearly all finished titles.
  const load = async (page = 1, skipped = 0) => {
    const mine = ++search;
    const status = waiting('Loading', ghosts('grid', 24));
    if (page === 1) results.replaceChildren(status);
    else results.append(status);
    try {
      const { items, more } = await browse({ ...state, q: state.q.trim(), page });
      if (mine !== search) return;
      status.remove();
      const grid = cards('grid', items);
      if (items.length) results.append(grid);
      else if (page === 1) results.append(h('p', {}, 'Nothing found. Check the spelling, or try another format, genre or year.'));
      hideFinished();
      const left = [...grid.children].filter((c) => !c.hidden).length;
      if (more && left < items.length && left < 6 && skipped < 4) return load(page + 1, skipped + 1);
      if (items.length && !results.querySelector('.card:not([hidden])')) results.append(h('p', { className: 'soft' }, 'You’ve finished everything here, so it’s hidden. You can change that in Settings.'));
      if (more) {
        const next = h('button', { className: 'btn', onclick: () => { next.remove(); load(page + 1); } }, 'Show more');
        results.append(h('div', { className: 'row' }, next));
      }
    } catch (error) {
      if (mine !== search) return;
      status.replaceWith(problem(error, (e) => { e.target.parentElement.remove(); load(page); }));
    }
  };

  // The pickers show once the search box is tapped, and stay while one is in use.
  const inUse = () => state.genre || state.years || state.sort !== 'popular';
  let open = inUse();
  const fold = (on) => { if (open !== on) { open = on; drawControls(); } };
  const drawControls = () => {
    const select = (label, options, key) => {
      const el = h('select', { 'aria-label': label, onchange: () => { state[key] = el.value; load(); } },
        options.map(([value, text]) => h('option', { value, selected: value === state[key] }, text)));
      return el;
    };
    // Whole decades and single years, grouped so the phone's picker stays easy to scan.
    const yearSelect = () => {
      const [first, older] = FIRST_YEAR[state.kind];
      const last = new Date().getFullYear() + 1;
      const option = (value, text) => h('option', { value, selected: value === state.years }, text);
      const groups = [];
      for (let decade = Math.floor(last / 10) * 10; decade >= first; decade -= 10) {
        const years = Array.from({ length: 10 }, (_, i) => decade + 9 - i).filter((y) => y <= last);
        groups.push(h('optgroup', { label: `${decade}s` }, option(`${decade}-${decade + 9}`, `All ${decade}s`), years.map((y) => option(String(y), String(y)))));
      }
      const el = h('select', { 'aria-label': 'Release year', onchange: () => { state.years = el.value; load(); } },
        option('', 'Any year'), groups, older && option(older, `Before ${first}`));
      return el;
    };
    const sorts = SORTS_FOR[state.kind];
    if (!sorts.includes(state.sort)) state.sort = 'popular';
    const [first] = FIRST_YEAR[state.kind];
    if (state.years && Number(state.years.slice(0, 4)) < first) state.years = '';
    const genres = genresFor(state.kind);
    if (!genres.includes(state.genre)) state.genre = '';
    const formats =       chips(TABS, state.kind, (kind) => { state.kind = kind; drawControls(); load(); }, 'tabs', 'Format');
    controls.replaceChildren(
      open ? h('div', { className: 'row pickers' },
        select('Genre', [['', 'All genres'], ...genres.map((g) => [g, g])], 'genre'),
        yearSelect(),
        sorts.length > 1 && select('Order', sorts.map((s) => [s, SORTS[s]]), 'sort')) : '', formats);
  };

  const box = h('input', {
    type: 'search', placeholder: 'Browse', 'aria-label': 'Browse, search by title', value: state.q, enterKeyHint: 'search', onfocus: () => fold(true),
    oninput: () => { state.q = box.value; clearTimeout(typing); typing = setTimeout(load, 500); },
    onkeydown: (e) => { if (e.key === 'Enter') { clearTimeout(typing); box.blur(); load(); } },
  });
  // One of two cats sits on the search box, picked anew each time Browse opens.
  results.onpointerdown = () => { if (!inUse()) fold(false); };
  view.replaceChildren(h('h1', { className: 'unseen' }, 'Browse'), h('div', { className: 'perch' }, playfulCat(openSurprise)), box, controls, results);
  drawControls();
  load();
}

// AniList rejects genres it does not know, and has a few of its own.
function genresFor(kind) {
  const list = kind === 'anime' || kind === 'manga'
    ? [...GENRES.filter((g) => !['Crime', 'Historical', 'War'].includes(g)), 'Mecha', 'Music', 'Slice of Life'].sort()
    : GENRES;
  return list;
}

/* ---------- My list ---------- */

function showList() {
  if (!state.listKind) {
    view.replaceChildren(h('h1', { className: 'middle' }, 'My list'),
      formatBoxes((kind) => { deeper(2); state.listKind = kind; state.listFilters = {}; state.filtersOpen = false; scrollTo(0, 0); showList(); }));
    gatherSets();
    return;
  }
  const filters = state.listFilters;
  const all = [...library.values()].filter((e) => e.status === state.listStatus && e.kind === state.listKind);
  const mine = all.filter((e) => fitsFilters(e, filters)).sort((a, b) => b.updated - a.updated);
  const count = Object.values(filters).filter(Boolean).length;
  const filtered = count > 0;
  const option = (key) => ([value, text]) => h('option', { value, selected: value === (filters[key] || '') }, text);
  const select = (label, key, ...options) =>
    h('select', { 'aria-label': label, onchange: (e) => { filters[key] = e.target.value; showList(); } }, ...options);
  // Only what this list holds, plus the current choice so it never disappears.
  const genres = [...new Set([...all.flatMap((e) => e.genres), filters.genre])].filter(Boolean).sort();
  const decades = [...new Set([...all.map((e) => e.year && `${Math.floor(e.year / 10) * 10}`), filters.years?.slice(0, 4)])].filter(Boolean).sort((a, b) => b - a);
  const scores = (field) => [9, 8, 7, 6, 5].map((n) => [`${field}-${n}`, `${field === 'rating' ? 'You rated' : 'Average'} ${n} or higher`]);
  const find = finder();
  // Parts of a series score differently, so a score filter lists them one by one.
  const canBundle = state.listStatus !== 'no' && !filters.score;
  const together = localStorage.getItem('separate') !== 'yes';
  const meta = { no: whyNot, doing: progressText }[state.listStatus];
  const groups = together && canBundle ? bundle(mine, setOf) : mine.map((e) => ({ entries: [e] }));
  view.replaceChildren(
    h('div', { className: 'title' },
      h('button', { className: 'quiet', 'aria-label': 'Back to all categories', onclick: () => history.back() }, icon('M15 5l-7 7 7 7')),
      h('h1', {}, KINDS[state.listKind]),
      h('button', { className: 'quiet', 'aria-label': count ? `Filters, ${count} on` : 'Filters', 'aria-expanded': String(state.filtersOpen), onclick: () => { state.filtersOpen = !state.filtersOpen; showList(); } },
        count ? String(count) : '', icon('M4 6h16M7 12h10M10 18h4'))),
    chips(STATUSES, state.listStatus, (s) => { state.listStatus = s; showList(); }, 'tabs', 'Status'),
    state.filtersOpen ? h('div', { className: 'row' },
      select('Genre', 'genre', [['', 'All genres'], ...genres.map((g) => [g, g])].map(option('genre'))),
      select('Score', 'score', option('score')(['', 'Any score']),
        h('optgroup', { label: 'Your rating' }, [...scores('rating'), ['unrated', 'Not rated yet']].map(option('score'))),
        h('optgroup', { label: 'Average score' }, scores('score').map(option('score')))),
      select('Release year', 'years', [['', 'Any year'], ...decades.map((d) => [`${d}-${Number(d) + 9}`, `${d}s`])].map(option('years'))),
      filtered && h('button', { className: 'btn', onclick: () => { state.listFilters = {}; showList(); } }, 'Clear filters')) : '',
    filtered && mine.length ? h('p', { className: 'soft', role: 'status' }, `${mine.length} of ${all.length} titles`) : '',
    state.filtersOpen && canBundle ? h('label', { className: 'switch' },
      h('input', { type: 'checkbox', checked: together, onchange: (e) => { localStorage.setItem('separate', e.target.checked ? 'no' : 'yes'); showList(); } }),
      'Bundle series together') : '',
    mine.length ? h('div', { className: 'grid', role: 'list' }, groups.map((g) => (g.set ? setCard(g.set, find) : card(g.entries[0], meta?.(g.entries[0]))))) : h('p', {}, filtered && all.length ? 'No titles match these filters.' : state.listStatus === 'no'
      ? 'Nothing here. Titles you turn down in For you are kept here, so you can change your mind.'
      : 'Nothing here yet. Find a title in Browse and add it.'));
  gatherSets();
}

async function backup() {
  const name = `next-up-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([writeBackup([...library.values()])], name, { type: 'application/json' });
  // Installed iPhone apps handle the share sheet better than a download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function restore(input) {
  try {
    const incoming = readBackup(await input.files[0].text());
    // Merge: for a title in both places, keep whichever was changed last.
    const fresh = incoming.filter((e) => !(library.get(e.id)?.updated >= e.updated));
    await store.put('entries', ...fresh);
    for (const e of fresh) library.set(e.id, e);
    go(state.view);
    openSettings(); // Save a backup may have been off while the list was empty
    toast(`Restored ${fresh.length} ${fresh.length === 1 ? 'title' : 'titles'}.`);
  } catch (error) {
    toast(error.message);
  }
  input.value = '';
}

/* ---------- Progress ---------- */

// Keeps what loadInfo learned without moving the title to the top of the list.
async function keepInfo(item, info) {
  const entry = library.get(item.id);
  // Compared first: `item` is often the saved entry itself.
  const same = !entry || Object.entries(info).every(([k, v]) => JSON.stringify(entry[k]) === JSON.stringify(v));
  Object.assign(item, info);
  if (same) return;
  Object.assign(entry, info);
  await store.put('entries', entry);
}

// Ticks episodes or chapters on or off, one or many.
async function tick(item, numbers, on, last) {
  const entry = { ...(entryFor(item) || { ...item, status: 'want', progress: 0 }) };
  // A finished title still being released has no total to count back from.
  if (last && entry.status === 'done' && !(entry.total ?? entry.out)) entry.progress = Math.max(last, entry.progress || 0);
  const changes = markParts(entry, numbers, on);
  const finished = changes.progress > 0 && changes.progress === entry.total;
  const saved = await save(item, { ...changes, status: finished ? 'done' : 'doing' });
  if (saved && finished && entry.status !== 'done') toast(`Finished ${entry.title}`, 'Rate it', () => openDetail(entry));
  return saved;
}

async function partsFor(item, from, to) {
  const id = `parts:${item.id}:${from}`;
  const kept = await store.get('similar', id);
  if (kept?.to === to && Date.now() - kept.at < TWO_WEEKS) return kept.parts;
  const parts = await loadEpisodes(item, from, to);
  await store.put('similar', { id, to, at: Date.now(), parts }).catch(() => {});
  return parts;
}

async function volumesFor(item) {
  const id = `volumes:${item.id}`;
  const kept = await store.get('similar', id);
  if (kept && kept.total === item.total && Date.now() - kept.at < TWO_WEEKS) return kept.volumes;
  const volumes = await loadVolumes(item);
  await store.put('similar', { id, total: item.total, at: Date.now(), volumes }).catch(() => {});
  return volumes;
}

// A description, two lines until tapped.
function blurb(text) {
  const el = h('button', { className: 'blurb', 'aria-expanded': 'false', onclick: () => el.setAttribute('aria-expanded', String(el.classList.toggle('open'))) }, text);
  return el;
}

// How far the boxes go when nobody knows the final count: a little past where you are.
const boxesTo = (item, last = 0) => {
  const at = entryFor(item)?.progress || 0;
  return item.upcoming || at < last ? 0 : Math.ceil((at + 1) / 25) * 25;
};

// Seasons of a show, volumes, or groups of 25, each opening to a box per episode or chapter.
function episodeList(item, changed, volumes = []) {
  const unit = UNITS[item.kind];
  const word = unit.toLowerCase();
  const past = item.kind === 'manga' ? 'read' : 'watched';
  const total = item.total ?? item.out ?? 0;
  const groups = [];
  if (item.kind === 'tv') {
    let from = 1;
    item.seasons?.forEach((n, i) => { groups.push({ name: `Season ${i + 1}`, year: item.seasonYears?.[i], from, to: from + n - 1 }); from += n; });
  } else if (total !== 1) {
    groups.push(...partGroups(volumes, total || boxesTo(item, volumes.at(-1)?.to), unit));
  }
  if (!groups.length) return null;
  const last = volumes.at(-1)?.to;
  const painters = groups.map(({ name, title, about, names, year, from, to }) => {
    const numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const meta = h('span', { className: 'meta' });
    const all = h('button', { className: 'btn' });
    const boxes = [];
    const mark = async (list, on) => {
      const saved = await tick(item, list, on, last);
      changed();
      return saved;
    };
    const fill = () => {
      boxes.push(...numbers.map((n) => {
        const title = h('span', { className: 'title' });
        const box = h('input', { type: 'checkbox', onchange: async () => {
          const on = box.checked;
          const saved = await mark([n], on);
          const first = saved && on && saved.status === 'doing' && nextUnseen(saved);
          if (first && first < n) toast(`${unit} ${n - from + 1} ${past}`, 'Mark earlier ones too', () => mark(Array.from({ length: n - 1 }, (_, i) => i + 1), true));
        } });
        return { n, box, title, row: h('li', {}, h('label', {}, box, h('span', {}, `${item.kind === 'tv' ? n - from + 1 : n}`), title)) };
      }));
      for (const b of boxes) b.title.replaceChildren(item.kind === 'manga' ? names?.[b.n] || unit : blank('short'));
      el.append(about ? blurb(about) : '', all, h('ol', { className: 'episodes' }, boxes.map((b) => b.row)));
      if (item.kind === 'manga') return;
      const show = (parts) => {
        for (const b of boxes) {
          b.title.textContent = parts[b.n]?.name || unit;
          if (parts[b.n]?.about) b.row.append(blurb(parts[b.n].about));
        }
      };
      partsFor(item, from, to).then(show, () => { show({}); all.after(h('p', { className: 'soft' }, 'Could not load the names right now. You can still tick these off.')); });
    };
    const el = h('details', { ontoggle: () => { if (el.open && !boxes.length) { fill(); paint(); } } },
      h('summary', {}, h('span', { className: 'name' }, name), meta));
    const paint = () => {
      const entry = entryFor(item);
      const seen = !entry ? new Set() : entry.status === 'done' && !total && last ? new Set(numbers) : watched(entry);
      const done = numbers.filter((n) => seen.has(n)).length;
      meta.textContent = [title, year, `${numbers.length} ${word}${numbers.length === 1 ? '' : 's'}`, done === numbers.length ? `all ${past}` : `${done} ${past}`].filter(Boolean).join(', ');
      const next = entry?.status === 'doing' && nextUnseen(entry);
      for (const b of boxes) { b.box.checked = seen.has(b.n); b.row.classList.toggle('next', b.n === next); }
      const on = done < numbers.length;
      all.textContent = on ? `Mark all as ${past}` : `Mark all as not ${past}`;
      all.onclick = () => mark(numbers, on);
    };
    const find = (n) => { el.hidden = false; el.open = true; if (!boxes.length) { fill(); paint(); } return boxes[n - from].row; };
    return { el, paint, find, from, to };
  });
  const els = painters.map((p) => p.el);
  if (item.kind !== 'tv' && els.length > 12) {
    // Long series start around the part being watched or read.
    const entry = entryFor(item);
    const at = Math.max(0, groups.findIndex((g) => g.to >= (entry && entry.status !== 'done' ? nextUnseen(entry) : 1)) - 1);
    els.forEach((el, i) => { el.hidden = i < at || i >= at + 10; });
    const all = h('button', { className: 'btn', onclick: () => { els.forEach((el) => { el.hidden = false; }); all.remove(); painters[0].el.querySelector('summary').focus(); } }, volumes.length ? 'Show all volumes' : `Show all ${word}s`);
    els.push(all);
  }
  return {
    els,
    paint: () => painters.forEach((p) => p.paint()),
    // The box of one part, with its group opened.
    find: (n) => painters.find((p) => n >= p.from && n <= p.to)?.find(n),
  };
}

// Ten stars; tapping the current one again clears it, sliding across them follows the pointer.
function stars(rating, pick) {
  let held = 0, slid = false, value = rating || 0;
  const buttons = Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
    h('button', { 'aria-label': `${n} out of 10`, 'aria-pressed': String(n === rating), onclick: () => slid || pick(n) }));
  const result = h('p', { className: 'result' });
  const paint = (now) => {
    value = now;
    buttons.forEach((b, i) => { b.className = i < now ? 'on' : ''; b.textContent = i < now ? '★' : '☆'; });
    result.replaceChildren(now ? h('b', {}, `${now}/10`) : h('span', { className: 'soft' }, 'Tap or slide across the stars to rate it'));
  };
  const at = (e) => {
    const box = row.getBoundingClientRect();
    return Math.min(10, Math.max(1, Math.ceil(((e.clientX - box.left) / box.width) * 10)));
  };
  const row = h('div', {
    className: 'stars', role: 'group', 'aria-label': 'Rating out of 10',
    onpointerdown: (e) => {
      slid = false;
      held = e.isPrimary && e.button === 0 ? at(e) : 0;
      if (held) e.target.setPointerCapture(e.pointerId); // keep following when the pointer drifts off the row
    },
    onpointermove: (e) => {
      if (!held || !e.buttons) return;
      const now = at(e);
      if (now !== held) slid = true;
      if (slid && now !== value) paint(now);
    },
    onpointerup: () => {
      held = 0;
      if (!slid) return;
      setTimeout(() => { slid = false; }); // the click that ends a slide comes first
      if (value !== rating) pick(value);
    },
    onpointercancel: () => { held = 0; slid = false; paint(rating || 0); },
  }, buttons);
  paint(value);
  return h('div', {}, row, result);
}

function track(entry) {
  const end = entry.total ?? entry.out;
  return end ? h('span', { className: 'track' }, h('i', { style: `width:${Math.min(100, ((entry.progress || 0) / end) * 100)}%` })) : '';
}

/* ---------- Stats ---------- */

// The whole page counts one format, or all of them while state.statKind is ''.
const counted = () => [...library.values()].filter((e) => !state.statKind || e.kind === state.statKind);

// A part of the page that folds away. It stays as it was left while the app is open.
const unfolded = { ratings: true, genres: true };
function fold(id, name, glance, ...content) {
  const el = h('details', { className: 'fold', open: !!unfolded[id], ontoggle: () => { unfolded[id] = el.open; } },
    h('summary', {}, h('h2', {}, name), glance ? h('span', { className: 'meta' }, glance) : ''),
    h('div', {}, ...content));
  return el;
}

// What was finished against what was started and left, one split bar per format.
function finishedOrNot() {
  const kinds = completion(counted());
  const sum = (key) => kinds.reduce((n, k) => n + k[key], 0);
  const part = (n, className) => (n ? h('i', { className, style: `flex:${n}` }) : '');
  const all = sum('done') + sum('left');
  return fold('left', 'Finished or left', all ? `${sum('done')} of ${all}` : '',
    ...(kinds.length ? [
      h('p', {}, `You finished ${sum('done')} of the ${all} ${all === 1 ? 'title' : 'titles'} you started.`),
      h('table', { className: 'bars' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Format'), h('th', {}),
          h('th', { className: 'num' }, h('i', { className: 'key done' }), 'Finished'), h('th', { className: 'num' }, h('i', { className: 'key left' }), 'Unfinished'))),
        h('tbody', {}, kinds.map(({ kind, done, left }) => h('tr', { onclick: () => openStarted(kind) },
          h('th', { scope: 'row' }, h('button', {}, TABS[kind])),
          h('td', { className: 'wide' }, h('span', { className: 'split' }, part(done, 'done'), part(left, 'left'))),
          h('td', { className: 'num' }, String(done)),
          h('td', { className: 'num' }, String(left)))))),
    ] : [h('p', { className: 'soft' }, 'Nothing started here yet.')]));
}

function openStarted(kind) {
  const of = (status) => [...library.values()].filter((e) => e.kind === kind && e.status === status).sort((a, b) => b.updated - a.updated);
  const group = (name, list, meta) => (list.length ? [h('h2', {}, `${name} (${list.length})`), cards('grid', list, meta)] : []);
  openSheet(h('h1', { id: 'sheet-title' }, KINDS[kind]), ...group('Unfinished', of('doing'), progressText), ...group('Finished', of('done')));
}

function openFinished(name, test, order = 'highest rated first') {
  const list = counted().filter((e) => e.status === 'done' && test(e)).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.updated - a.updated);
  openSheet(
    h('h1', { id: 'sheet-title' }, name),
    h('p', { className: 'soft' }, [KINDS[state.statKind], `${list.length} finished`, order].filter(Boolean).join(', ')),
    cards('grid', list, (e) => [KIND_NAME[e.kind], e.year].filter(Boolean).join(', ')));
}


// Titles added before the app kept lengths, or whose catalog lists them separately.
const lacksLength = (e) => (e.status === 'done' || e.status === 'doing') && ({
  book: e.pages === undefined,
  movie: e.minutes === undefined,
  manga: e.total === undefined,
}[e.kind] ?? e.each === undefined);

let measuring = false;
async function gatherLengths(onChange) {
  if (measuring) return;
  measuring = true;
  try {
    let failures = 0;
    const tried = new Set();
    const waiting = () => [...library.values()].filter((e) => lacksLength(e) && !tried.has(e.id));
    for (let list; (list = waiting()).length && failures < 2;) {
      const batch = list[0].id.startsWith('anilist:') ? list.filter((e) => e.id.startsWith('anilist:')).slice(0, 50) : [list[0]];
      for (const e of batch) tried.add(e.id);
      try {
        const found = await loadLengths(batch);
        // Null marks a length the catalog does not have, so it is not asked for again.
        for (const e of batch) await keepInfo(e, { ...{ book: { pages: null }, movie: { minutes: null }, manga: { total: null } }[e.kind] ?? { each: null }, ...found.get(e.id) });
        failures = 0;
        onChange();
      } catch {
        failures++;
      }
      if (!batch[0].id.startsWith('anilist:')) await new Promise((done) => setTimeout(done, 600));
    }
  } finally {
    measuring = false;
    onChange();
  }
}

// The totals at the top, and the hours per format. Hours come from the length of each
// episode, film, chapter and book, so they are drawn again as lengths arrive.
let drawTime = () => {};
function totals(s) {
  const tiles = h('div');
  const byFormat = h('div');
  drawTime = () => {
    const { kinds, watched, read, unknown } = timeStats(counted());
    const most = Math.max(...Object.values(kinds));
    const rows = Object.entries(kinds).filter(([, minutes]) => minutes).sort((x, y) => y[1] - x[1]);
    const reads = ['manga', 'book'].includes(state.statKind);
    const tile = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, value));
    const note = [
      measuring && 'Still looking up some lengths…',
      !measuring && unknown && `${unknown} ${unknown === 1 ? 'title has' : 'titles have'} no known length, so ${unknown === 1 ? 'it isn’t' : 'they aren’t'} counted.`,
      read && 'Reading time is an estimate: 5 minutes a manga chapter, 20 a light novel chapter and 1¼ a book page.',
    ].filter(Boolean).join(' ');
    tiles.replaceChildren(h('dl', { className: 'tiles' },
      tile('Finished', String(s.finished)),
      tile('Average rating', s.average == null ? '–' : s.average.toFixed(1)),
      reads ? '' : tile('Time watching', longTime(watched)),
      state.statKind && !reads ? '' : tile('Time reading', longTime(read))));
    byFormat.replaceChildren(
      rows.length ? h('table', { className: 'bars plain' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Format'), h('th', { colSpan: 2, className: 'num' }, 'Time'))),
        h('tbody', {}, rows.map(([kind, minutes]) => h('tr', {},
          h('th', { scope: 'row' }, KINDS[kind]),
          h('td', { className: 'wide' }, h('span', { className: 'bar', style: `width:${(minutes / most) * 100}%` })),
          h('td', { className: 'num' }, longTime(minutes)))))) : h('p', { className: 'soft' }, 'No time counted yet.'),
      note ? h('p', { className: 'soft', role: 'status' }, note) : '');
  };
  gatherLengths(() => drawTime());
  drawTime();
  return [tiles, fold('time', 'Your time', '', byFormat)];
}

/* The people behind the titles: who turns up in more than one. */

const CREWS = {
  voice: { kinds: ['anime'], name: 'Voice actors', counted: { '': 'Counts anime you’ve finished or are watching. Seasons of the same show count once.' } },
  actor: { kinds: ['tv', 'movie'], name: 'Actors', counted: { '': 'Counts movies and TV shows you’ve finished or are watching.', tv: 'Counts TV shows you’ve finished or are watching.', movie: 'Counts movies you’ve finished or are watching.' } },
  author: { kinds: ['manga', 'book'], name: 'Authors', counted: { '': 'Counts manga and books you’ve finished or are reading.', manga: 'Counts manga you’ve finished or are reading.', book: 'Counts books you’ve finished or are reading.' } },
};
const PICTURED = 2; // saved people and roles from before this lack the characters' pictures
const crews = new Map(); // item id -> { v, at, people }
const faces = new Map(); // Wikipedia article -> photo, '' while it is not known
const begun = (kinds) => [...library.values()].filter((e) => (e.status === 'done' || e.status === 'doing') && kinds.includes(e.kind));
const storiesOf = (who, crew) => `${who.stories.length} ${crew === 'voice' ? 'anime' : 'titles'}`;

// Looks up the people in every title started, the chosen tab's first, and keeps them on the phone.
let meeting = false;
async function gatherPeople(onChange) {
  if (meeting) return;
  meeting = true;
  try {
    const all = () => begun(Object.values(CREWS).flatMap((c) => c.kinds));
    await Promise.all(all().filter((e) => !crews.has(e.id)).map(async (e) => {
      const kept = await store.get('similar', `people:${e.id}`);
      if (kept) crews.set(e.id, kept);
    }));
    onChange();
    let failures = 0;
    const tried = new Set();
    // What was looked up long ago, or before characters had pictures, still shows and is refreshed.
    const due = (e) => !tried.has(e.id) && !(crews.get(e.id)?.v === PICTURED && Date.now() - crews.get(e.id).at < TWO_WEEKS * 6);
    const first = (e) => (CREWS[state.crew].kinds.includes(e.kind) ? 0 : 1);
    for (let list; (list = all().filter(due).sort((a, b) => first(a) - first(b))).length && failures < 2;) {
      const batch = peopleBatch(list);
      for (const e of batch) tried.add(e.id);
      try {
        const found = await loadPeople(batch);
        const records = batch.map((e) => ({ id: `people:${e.id}`, v: PICTURED, at: Date.now(), people: found.get(e.id) || [] }));
        batch.forEach((e, i) => crews.set(e.id, records[i]));
        await store.put('similar', ...records).catch(() => {});
        failures = 0;
        onChange();
      } catch {
        failures++;
      }
      if (!batch[0].id.startsWith('anilist:')) await new Promise((done) => setTimeout(done, 600));
    }
  } finally {
    meeting = false;
    onChange();
  }
}

const pictureOf = (roles) => roles.find((r) => r.image)?.image;
let drawPeople = () => {};
function peopleSection() {
  const only = state.statKind;
  if (only) state.crew = Object.keys(CREWS).find((c) => CREWS[c].kinds.includes(only));
  state.crew ||= Object.keys(CREWS).find((c) => begun(CREWS[c].kinds).length) || 'voice';
  let all = false;
  let drawn = '';
  const tabs = h('div');
  const about = h('p', { className: 'soft' });
  const list = h('div');
  const note = h('div', { role: 'status' });
  const start = () => { gatherPeople(() => drawPeople()); drawPeople(); };

  drawPeople = () => {
    const { kinds, counted: words } = CREWS[state.crew];
    const titles = begun(only ? [only] : kinds);
    const missing = titles.filter((e) => !crews.has(e.id)).length;
    const everyone = recurring(titles, (e) => crews.get(e.id)?.people || []);
    const top = everyone.slice(0, all ? 50 : 8).map((p) => ({ ...p, image: p.image || faces.get(p.url) || '' }));
    const looking = meeting && missing > 0;
    about.textContent = words[only] || words[''];
    note.replaceChildren(looking ? h('p', { className: 'soft' }, 'Still looking up some titles…')
      : missing ? problem({ message: `Could not look up ${missing} ${missing === 1 ? 'title' : 'titles'}.` }, start)
      : !titles.length ? h('p', { className: 'soft' }, 'Nothing started here yet.')
      : !top.length ? h('p', { className: 'soft' }, 'No one is in more than one of your titles yet.') : '');
    // Lookups finish one after another. Rows are redrawn only when they change, so a tap is never lost.
    const now = JSON.stringify([state.crew, all, looking, everyone.length, top.map((p) => [p.name, p.image, p.stories.map((s) => [s.entry.id, pictureOf(s.roles)])])]);
    if (now === drawn) return;
    drawn = now;
    if (!only) tabs.replaceChildren(chips(Object.fromEntries(Object.entries(CREWS).map(([id, c]) => [id, c.name])), state.crew, (id) => { state.crew = id; all = false; drawPeople(); }, 'row kinds', 'People'));
    list.replaceChildren(
      h('ul', { className: 'todo crew' }, top.map((p) => crewRow(p, state.crew)), looking ? Array.from({ length: Math.max(0, 8 - top.length) }, emptyRow) : []),
      everyone.length > 8 ? h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => { all = !all; drawPeople(); } }, all ? 'Show fewer people' : 'Show more people')) : '');
    findFaces(top);
  };
  start();
  return fold('people', only ? `Most recurring ${CREWS[state.crew].name.toLowerCase()}` : 'Most recurring people', '', tabs, about, list, note);
}

async function findFaces(people) {
  const urls = people.filter((p) => !p.image && p.url.includes('wikipedia.org/wiki/') && !faces.has(p.url)).map((p) => p.url);
  if (!urls.length) return;
  for (const url of urls) faces.set(url, '');
  try {
    for (const [url, photo] of await loadPhotos(urls)) faces.set(url, photo);
    drawPeople();
  } catch {
    for (const url of urls) faces.delete(url); // initials stand in; asked again next time
  }
}

const emptyRow = () => h('li', { 'aria-hidden': 'true' }, h('span', { className: 'open glow' }, h('span', { className: 'photo' }), h('span', {}, blank(), blank('short'))));

const bestFirst = (stories) => [...stories].sort((a, b) => (b.entry.rating ?? 0) - (a.entry.rating ?? 0));

function crewRow(who, crew) {
  return h('li', {}, h('button', { className: 'open', onclick: () => openRecurring(who, crew) },
    portrait(who),
    h('span', {}, h('span', { className: 'name' }, who.name), h('span', { className: 'meta' }, bestFirst(who.stories).slice(0, 4).map((s) => s.entry.title).join(', ')))),
    h('span', { className: 'count' }, storiesOf(who, crew)));
}

function openRecurring(who, crew) {
  const played = (roles) => roles.length > 0 && { name: [...new Set(roles.map((r) => r.name))].join(', '), image: pictureOf(roles) };
  openSheet(
    h('h1', { id: 'sheet-title' }, who.name),
    h('p', { className: 'soft' }, `In ${storiesOf(who, crew)} on your list`),
    who.url && h('p', {}, h('a', { href: who.url, target: '_blank', rel: 'noopener' }, `Read more on ${siteOf(who.url)}`)),
    h('div', { className: 'grid', role: 'list' }, bestFirst(who.stories).map((s) => card(s.entry, [KIND_NAME[s.entry.kind], s.entry.year].filter(Boolean).join(', '), played(s.roles)))));
}

// Which release years the finished titles come from.
function yearChart() {
  const box = h('div');
  const { years, top, unknown } = yearStats(counted());
  const most = Math.max(...years.map((y) => y.count));
  let all = false;
  const draw = () => {
    const note = [top && `Most came out in the ${top.year}s (${top.count})`, unknown && `${unknown} with no known year`].filter(Boolean).join(', ');
    box.replaceChildren(
      h('p', { className: 'soft' }, note || 'Nothing finished here yet.'),
      years.length ? h('table', { className: 'bars' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Year'), h('th', { colSpan: 2, className: 'num' }, 'Finished'))),
        h('tbody', {}, years.slice(0, all ? undefined : 10).map((y) => h('tr', { onclick: () => openFinished(`Released in ${y.year}`, (e) => e.year === y.year) },
          h('th', { scope: 'row' }, h('button', {}, String(y.year))),
          h('td', { className: 'wide' }, h('span', { className: 'bar', style: `width:${(y.count / most) * 100}%` })),
          h('td', { className: 'num' }, String(y.count)))))) : '',
      years.length > 10 ? h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => { all = !all; draw(); } }, all ? 'Show fewer years' : 'Show all years')) : '');
  };
  draw();
  return fold('years', 'Release years', top ? `Mostly ${top.year}s` : '', box);
}

// How many titles got each score. Tapping a column shows them.
function ratingChart(s) {
  const tallest = Math.max(...s.ratings);
  const without = s.finished - s.rated;
  return fold('ratings', 'Your ratings', s.rated ? `${s.rated} rated` : '',
    s.rated ? h('p', { className: 'soft' }, 'Tap a score to see its titles.') : h('p', { className: 'soft' }, 'You haven’t rated anything here yet.'),
    s.rated ? h('ol', { className: 'columns' }, s.ratings.map((n, i) => {
      const score = h('span', { className: 'score' }, String(i + 1));
      return h('li', {}, n
        ? h('button', { 'aria-label': `Rated ${i + 1}: ${n} ${n === 1 ? 'title' : 'titles'}`, onclick: () => openFinished(`Rated ${i + 1}`, (e) => e.rating === i + 1, '') },
          h('span', {}, String(n)), h('i', { style: `height:${(n / tallest) * 75}%` }), score)
        : score);
    })) : '',
    s.rated && without ? h('p', { className: 'soft' }, `${without} finished ${without === 1 ? 'title has' : 'titles have'} no rating yet.`) : '');
}

function genreChart(s) {
  const most = Math.max(...s.genres.map((g) => g.count));
  return fold('genres', 'Top genres', s.genres[0]?.name,
    s.genres.length
      ? h('table', { className: 'bars' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Genre'), h('th', { colSpan: 2, className: 'num' }, 'Finished'), h('th', { className: 'num' }, 'Your average'))),
        h('tbody', {}, s.genres.slice(0, state.allGenres ? undefined : 6).map((g) => h('tr', { onclick: () => openFinished(g.name, (e) => e.genres.includes(g.name)) },
          h('th', { scope: 'row' }, h('button', {}, g.name)),
          h('td', { className: 'wide' }, h('span', { className: 'bar', style: `width:${(g.count / most) * 100}%` })),
          h('td', { className: 'num' }, String(g.count)),
          h('td', { className: 'num' }, g.average == null ? '–' : g.average.toFixed(1))))))
      : h('p', { className: 'soft' }, s.finished ? 'The titles you’ve finished don’t list any genres.' : 'Nothing finished here yet.'),
    s.genres.length > 6 ? h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => { state.allGenres = !state.allGenres; showStats(); } }, state.allGenres ? 'Show fewer genres' : 'Show all genres')) : '');
}

function showStats() {
  view.replaceChildren(h('h1', {}, 'Your stats'));
  if (!begun(Object.keys(KINDS)).length) {
    view.append(h('p', {}, 'Finish and rate a few titles, and your top genres and ratings will appear here.'),
      h('button', { className: 'btn main', onclick: () => go('browse') }, 'Browse the catalog'));
    return;
  }
  const s = stats(counted());
  const [tiles, time] = totals(s);
  view.append(
    chips({ '': 'All', ...TABS }, state.statKind, (kind) => { state.statKind = kind; state.allGenres = false; showStats(); }, 'tabs', 'Format'),
    tiles, ratingChart(s), genreChart(s), finishedOrNot(), peopleSection(), yearChart(), time);
}

/* ---------- One title ---------- */

const KIND_NAME = { anime: 'Anime', manga: 'Manga', tv: 'TV show', movie: 'Movie', book: 'Book' };
// Tapping the picture plays the trailer. Nothing loads from YouTube before that.
// Only AniList names an exact video, so other titles open a YouTube search.
function trailer(item) {
  const label = h('span', { className: 'play' }, '▶ Trailer');
  if (item.kind === 'manga' || item.kind === 'book') return { picture: cover(item), player: '' };
  const player = h('div');
  const words = [item.title, item.kind !== 'anime' && item.year, KIND_NAME[item.kind].toLowerCase(), 'trailer'].filter(Boolean).join(' ');
  const search = `https://www.youtube.com/results?${new URLSearchParams({ search_query: words })}`;
  if (!item.trailer) {
    return { player, picture: h('a', { className: 'poster', href: search, target: '_blank', rel: 'noopener', 'aria-label': `Find the ${item.title} trailer on YouTube` }, cover(item), label) };
  }
  const play = () => player.replaceChildren(
    h('iframe', {
      className: 'video', title: `${item.title} trailer`, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowFullscreen: true,
      referrerPolicy: 'strict-origin-when-cross-origin', // YouTube refuses to play without a referrer
      src: `https://www.youtube-nocookie.com/embed/${item.trailer}?autoplay=1&playsinline=1&rel=0`,
    }),
    h('p', {}, h('a', { href: `https://www.youtube.com/watch?v=${item.trailer}`, target: '_blank', rel: 'noopener' }, 'Won’t play? Open it on YouTube')));
  return { player, picture: h('button', { className: 'poster', 'aria-label': `Play the ${item.title} trailer`, onclick: play }, cover(item), label) };
}

let detailTurn = 0;
let redrawDetail = () => {};
async function castFor(item) {
  const id = `cast:${item.id}`;
  const kept = await store.get('similar', id);
  if (kept && Date.now() - kept.at < TWO_WEEKS) return kept.cast;
  const cast = await loadCast(item);
  await store.put('similar', { id, at: Date.now(), cast }).catch(() => {});
  return cast;
}

async function rolesFor(who) {
  const id = `roles:${who.url}`;
  const kept = await store.get('similar', id);
  if (kept?.v === PICTURED && Date.now() - kept.at < TWO_WEEKS) return kept.roles;
  const roles = await loadRoles(who);
  await store.put('similar', { id, v: PICTURED, at: Date.now(), roles }).catch(() => {});
  return roles;
}

const siteOf = (url) => (url.includes('anilist.co') ? 'AniList' : url.includes('tvmaze.com') ? 'TVmaze' : url.includes('openlibrary.org') ? 'Open Library' : 'Wikipedia');

// Everything else a person has played, or a manga character has appeared in.
function openPerson(who, from) {
  const body = h('div');
  const show = async () => {
    body.replaceChildren(waiting('Loading', ghosts('grid', 8)));
    try {
      // The role they were opened from is already known, in any season of it.
      const roles = (await rolesFor(who)).filter((r) => r.item.id !== from.id && !(who.url.includes('/staff/') && r.role === who.role));
      body.replaceChildren(roles.length
        ? h('div', { className: 'grid', role: 'list' }, roles.map((r) => card(r.item, facts(r.item), r.role && { name: r.role, image: r.image })))
        : h('p', { className: 'soft' }, 'Nothing else found.'));
    } catch (error) {
      body.replaceChildren(problem(error, show));
    }
  };
  openSheet(
    h('h1', { id: 'sheet-title' }, who.name),
    who.role && !who.url.includes('/character/') && h('p', { className: 'soft' }, `${who.role} in ${from.title}`),
    h('p', {}, h('a', { href: who.url, target: '_blank', rel: 'noopener' }, `Read more on ${siteOf(who.url)}`)),
    h('h2', {}, who.url.includes('/character/') ? 'Also appears in' : 'Other roles'), body);
  show();
}

function portrait({ name, image, face }) {
  const photo = (src, className) => {
    const img = h('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', className, src });
    img.onerror = () => img.remove();
    return img;
  };
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('');
  return h('span', { className: 'photo' }, initials, image && photo(image, ''), face && photo(face, 'face'));
}

function person(who, from) {
  const { name, role } = who;
  return h('li', {}, h('button', { className: 'open', onclick: () => openPerson(who, from) },
    portrait(who), h('span', { className: 'name' }, name), role && h('span', { className: 'meta' }, role)));
}

function openDetail(item) {
  if (sheet.open) sheet.close();
  const turn = ++detailTurn;
  const actions = h('div');
  const more = h('div');
  const series = h('div');
  const seasons = h('div');
  const synopsis = h('p', { className: 'synopsis' }, item.synopsis);
  const cast = h('div');

  const update = async (changes) => {
    if (await save(item, changes)) draw();
  };
  const draw = () => {
    const entry = entryFor(item);
    const reading = item.kind === 'manga' || item.kind === 'book';
    actions.replaceChildren(
      h('fieldset', {}, h('legend', {}, 'Status'),
        chips({ done: 'Finished', doing: reading ? 'Reading' : 'Watching', want: reading ? 'Read later' : 'Watch later' }, entry?.status, (status) =>
          // Starting again after finishing: from the first episode, or one more would finish it again.
          update({ status, ...(status === 'doing' && entry?.status === 'done' && entry.progress === entry.total && { progress: 0, seen: undefined }) }), 'row', 'Status')),
      entry?.status === 'doing' && UNITS[entry.kind] ? progressBox(entry) : '',
      h('fieldset', {}, h('legend', {}, 'Your rating'),
        stars(entry?.rating, (n) => update({ rating: entry?.rating === n ? null : n, ...(entry && entry.status !== 'no' ? {} : { status: 'done' }) }))),
      entry?.status === 'no' ? h('p', {}, `You turned this down: ${whyNot(entry).toLowerCase()}.`) : '',
      h('div', { className: 'row' },
        entry && h('button', { className: 'btn', onclick: async () => { await drop(entry); draw(); } }, entry.status === 'no' ? 'Allow suggestions again' : 'Remove from my list'),
        (!entry || entry.status === 'want') && h('button', { className: 'btn', onclick: () => askWhy(item) }, 'Not interested')));
    drawEpisodes();
    drawSeries();
    if (entry?.status === 'done' && !more.hasChildNodes()) showSimilar();
  };
  const progressBox = (entry) => {
    const next = nextUnseen(entry);
    const at = item.kind === 'tv' && item.seasons?.length && seasonAt(item.seasons, next);
    return h('fieldset', {}, h('legend', {}, 'Progress'),
      h('p', { className: 'soft' }, progressText(entry)), track(entry),
      h('button', { className: 'btn', onclick: () => {
        const row = episodes?.find(next);
        row?.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
        row?.querySelector('input').focus({ preventScroll: true });
      } }, `Go to ${at ? `season ${at.season}, episode ${at.episode}` : `${UNITS[entry.kind].toLowerCase()} ${next}`}`));
  };
  let found = [];
  const drawSeries = () => {
    if (!found.length) return;
    const current = found.find((s) => s.id === chosen) || found[0];
    series.replaceChildren(...setView(found, current, item, async (id) => {
      chosen = id;
      drawSeries();
      await followSet(item, id);
    }));
  };
  let chosen = entryFor(item)?.set;
  let episodes;
  let shape;
  let volumes; // undefined while loading; empty when there are none
  const drawEpisodes = () => {
    if (!UNITS[item.kind]) return;
    // Built again only when the number of episodes changes, so open lists stay open.
    const now = [item.total, item.out, item.seasons, volumes?.length, !(item.total ?? item.out) && boxesTo(item, volumes?.at(-1)?.to)].join('|');
    if (now !== shape) {
      shape = now;
      if (item.kind === 'manga' && !volumes) {
        seasons.replaceChildren(waiting('Looking for volumes and chapter names', h('div', { className: 'glow' }, blank('heading'), blank('button'), blank('button'), blank('button'))));
        return;
      }
      episodes = episodeList(item, () => draw(), volumes);
      seasons.replaceChildren(...(episodes ? [h('h2', {}, item.kind === 'tv' ? 'Seasons' : volumes?.length ? 'Volumes' : `${UNITS[item.kind]}s`), upNext, ...episodes.els] : []));
    }
    episodes?.paint();
    const entry = entryFor(item);
    const at = entry && item.kind === 'tv' && item.seasons?.length && entry.status !== 'no' && seasonAt(item.seasons, nextUnseen(entry));
    upNext.textContent = at ? `Watch next: season ${at.season}, episode ${at.episode}` : '';
  };
  const upNext = h('p');
  const showVolumes = async () => {
    let failed;
    volumes = await volumesFor(item).catch(() => { failed = true; return []; });
    if (turn !== detailTurn) return;
    drawEpisodes();
    if (failed) seasons.append(h('p', { className: 'soft' }, 'Could not load volumes and chapter names right now. Open this again in a minute.'));
  };
  const showSeries = async () => {
    try {
      found = await setsFor(item);
      if (turn === detailTurn) drawSeries();
    } catch (error) {
      if (turn === detailTurn) series.replaceChildren(h('h2', {}, 'The whole set'), problem(error, showSeries));
    }
  };
  const showSimilar = async () => {
    more.replaceChildren(waiting('Finding similar titles', ghostRow()));
    try {
      const items = await similarTo(item);
      if (turn !== detailTurn) return;
      const source = { ...item, rating: 10 };
      const picks = rank([...library.values(), { ...item, status: 'done', rating: null, updated: 0 }], [{ source, items }]);
      const fanPicks = Object.values(picks).flat().filter((i) => i.fans).sort((a, b) => b.fans.votes - a.fans.votes);
      const rows = Object.entries(picks).map(([kind, list]) => [kind, list.filter((i) => !i.fans)]).filter(([, list]) => list.length);
      more.replaceChildren(...(fanPicks.length || rows.length
        ? [
          ...(fanPicks.length ? [
            h('h2', {}, 'Fans also recommend'),
            h('p', { className: 'soft' }, 'Suggested and voted on by AniList members.'),
            cards('rail', fanPicks.slice(0, 20), (i) => `${KIND_NAME[i.kind]}, ${votes(i.fans.votes)}`),
          ] : []),
          ...rows.flatMap(([kind, list]) => [h('h2', {}, `Similar ${KINDS[kind].toLowerCase()}`), cards('rail', list.slice(0, 10), facts)]),
        ]
        : [h('p', { className: 'soft' }, 'No similar titles found for this one.')]));
    } catch (error) {
      if (turn === detailTurn) more.replaceChildren(problem(error, showSimilar));
    }
  };

  const lengthLine = h('p', { className: 'soft' });
  const drawFacts = () => { lengthLine.textContent = [facts(item), item.minutes && duration(item.minutes)].filter(Boolean).join(', '); };
  const about = h('div', {},
    h('h1', { id: 'detail-title' }, item.title),
    item.alt && h('p', { className: 'soft' }, item.alt),
    lengthLine,
    item.genres.length > 0 && h('p', {}, item.genres.join(', ')),
    item.score && h('p', {}, `Average score: ${item.score.toFixed(1)} out of 10`));
  // The title's own artwork, faint behind the whole page.
  const art = h('div', { className: 'art' });
  if (item.cover || item.banner) {
    const img = h('img', { alt: '', referrerPolicy: 'no-referrer', src: item.cover || item.banner });
    img.onerror = () => art.remove();
    art.append(h('div', {}, img));
  }
  const top = h('div');
  const drawTop = () => {
    const { picture, player } = trailer(item);
    top.replaceChildren(backdrop(item), h('div', { className: 'head' }, picture, about), player);
  };
  detail.replaceChildren(
    art,
    h('button', { className: 'close round', 'aria-label': 'Close', onclick: () => detail.close() }, '✕'),
    top,
    actions, seasons, series, h('h2', {}, 'About'), synopsis,
    item.url && h('p', {}, h('a', { href: item.url, target: '_blank', rel: 'noopener' }, `Read more on ${{ anilist: 'AniList', tvmaze: 'TVmaze', wiki: 'Wikipedia', openlibrary: 'Open Library' }[item.id.split(':')[0]]}`)),
    cast, more);
  redrawDetail = draw;
  const showCast = async () => {
    try {
      const { heading, people } = await castFor(item);
      if (turn === detailTurn && people.length) cast.replaceChildren(h('h2', {}, heading), h('ul', { className: 'rail people' }, people.map((p) => person(p, item))));
    } catch (error) {
      if (turn === detailTurn) cast.replaceChildren(h('h2', {}, 'Voice actors and cast'), problem(error, showCast));
    }
  };
  drawFacts();
  drawTop();
  draw();
  showSeries();
  if (item.kind === 'manga') showVolumes();
  if (item.kind !== 'book') showCast();
  if (!entryFor(item)) more.append(h('button', { className: 'btn', onclick: showSimilar }, 'Find similar titles'));
  // Series lengths change while a show is running, so look again for anything in progress.
  if (!item.synopsis || item.kind === 'tv' || (item.id.startsWith('anilist:') && item.banner === undefined) || (item.kind === 'movie' && item.minutes === undefined) || (UNITS[item.kind] && (item.total === undefined || item.trailer === undefined || entryFor(item)?.status === 'doing'))) {
    if (!item.synopsis) synopsis.replaceChildren(h('span', { className: 'unseen' }, 'Loading'), h('span', { className: 'glow' }, blank(), blank(), blank(), blank('short')));
    loadInfo(item).then(
      async (info) => {
        const before = [item.trailer, item.banner].join();
        await keepInfo(item, info);
        if (turn !== detailTurn) return;
        drawFacts();
        drawEpisodes();
        // Not while the trailer plays: redrawing would stop it.
        if (before !== [item.trailer, item.banner].join() && !top.querySelector('iframe')) drawTop();
        synopsis.textContent = item.synopsis || 'No description available.';
        if (entryFor(item)?.status === 'doing' && !actions.contains(document.activeElement)) draw();
      },
      () => { if (!item.synopsis) synopsis.textContent = 'Could not load the description.'; });
  }
  if (!detail.open) detail.showModal();
  detail.scrollTop = 0;
}

detail.addEventListener('click', (e) => { if (e.target === detail) detail.close(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener('close', () => {
  (detail.open ? detail : document.body).append(toastBox);
  redrawAll();
});
detail.addEventListener('close', () => {
  detailTurn++;
  detail.querySelector('iframe')?.remove(); // stop the sound
  document.body.append(toastBox);
  refresh();
});

/* ---------- Moving around ---------- */

// After a change, update what is on screen without losing the scroll position in Browse.
function redrawAll() {
  if (detail.open) redrawDetail();
  else refresh();
}

function refresh() {
  if (state.view === 'browse') view.querySelectorAll('.card').forEach((c) => c.paint());
  else if (state.view === 'list') showList();
  else if (state.view === 'stats') showStats();
  else if (!state.forYou) showFormats();
  else {
    drawUpNext();
    if (shown?.done && shown.ids === pickSources([...library.values()]).map((s) => s.id).join()) drawRails();
    else showNext(++drawing);
  }
}

function go(name) {
  state.view = name;
  drawing++;
  for (const b of $('nav').children) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  scrollTo(0, 0);
  ({ next: () => showNext(drawing), browse: showBrowse, list: showList, stats: showStats })[name]();
}
$('nav').onclick = (e) => {
  const button = e.target.closest('[data-view]');
  if (!button) return;
  const name = button.dataset.view;
  // Tapping For you or My list while there goes back to choosing a format.
  if (name === 'next' && state.view === 'next') state.forYou = '';
  if (name === 'next' && !state.forYou && depth) return history.go(-depth); // popstate draws it
  if (depth === 2) { depth = 1; history.back(); }
  else if (name !== 'next' || state.forYou) deeper(1);
  state.listKind = '';
  go(name);
};

// Home is where a format is chosen. Everywhere else is one step away from it in the
// browser's history, and a format in My list is two, so the phone's back button
// returns the same way before it closes the app.
history.scrollRestoration = 'manual';
let depth = 0;
if (history.state?.depth) history.go(-history.state.depth); // reloaded: the app starts at home again
function deeper(to) {
  if (depth >= to) return;
  depth = to;
  history.pushState({ depth }, '');
}
addEventListener('popstate', () => {
  const now = history.state?.depth || 0;
  if (now >= depth) return;
  // Most phones close an open window themselves on back. For the rest, close it and stay on the page.
  const open = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (open) {
    open.close();
    return history.forward();
  }
  depth = now;
  state.listKind = '';
  if (now) return go('list');
  state.forYou = '';
  go('next');
});

/* ---------- Settings and info ---------- */

// Follows the phone until the switch is used once.
const phoneIsDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (localStorage.getItem('theme') || (phoneIsDark.matches ? 'dark' : 'light')) === 'dark';
function applyTheme() {
  const theme = localStorage.getItem('theme');
  if (!theme) return;
  document.documentElement.style.colorScheme = theme;
  for (const bar of document.querySelectorAll('meta[name=theme-color]')) bar.content = theme === 'dark' ? '#1b2025' : '#fffefa';
}

function openSettings() {
  const toggle = (text, checked, change, note) => h('label', { className: 'toggle' }, h('span', {}, text, note),
    h('input', { type: 'checkbox', role: 'switch', checked, onchange: (e) => change(e.target.checked) }));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  const finished = [...library.values()].filter((e) => e.status === 'done').length;
  const hiddenCount = h('span', { className: 'meta', role: 'status' });
  const countHidden = () => {
    hiddenCount.textContent = localStorage.getItem('show-finished') === 'yes' ? 'None hidden' : `${finished} finished ${finished === 1 ? 'title' : 'titles'} hidden`;
  };
  countHidden();
  openSheet(
    h('h1', { id: 'sheet-title' }, 'Settings'),
    toggle('Dark mode', isDark(), (on) => { localStorage.setItem('theme', on ? 'dark' : 'light'); applyTheme(); }),
    toggle('Hide titles I’ve finished in Browse', localStorage.getItem('show-finished') !== 'yes', (on) => {
      localStorage.setItem('show-finished', on ? 'no' : 'yes');
      countHidden();
      if (state.view === 'browse') go('browse');
    }, hiddenCount),
    h('h2', {}, 'Backup'),
    h('p', { className: 'soft' }, 'Your list is saved on this device only. Keep a backup file somewhere else in case you lose or reset it.'),
    h('div', { className: 'row' },
      h('button', { className: 'btn', disabled: !library.size, onclick: backup }, 'Save a backup'),
      h('button', { className: 'btn', onclick: () => file.click() }, 'Restore a backup'), file));
}

const CREDITS = [
  ['AniList', 'https://anilist.co', 'Anime and manga, trailers and fan recommendations'],
  ['TVmaze', 'https://www.tvmaze.com', 'TV shows, under the CC BY-SA license'],
  ['Wikipedia', 'https://www.wikipedia.org', 'Movies, manga volumes and chapter names, and similar titles, under the CC BY-SA license'],
  ['Wikidata', 'https://www.wikidata.org', 'Which movies, books and shows belong together'],
  ['Kitsu', 'https://kitsu.app', 'Anime episode names and descriptions'],
  ['Open Library', 'https://openlibrary.org', 'Books'],
  ['YouTube', 'https://www.youtube.com', 'Plays the trailers'],
];
function openInfo() {
  openSheet(
    h('h1', { id: 'sheet-title' }, 'Info'),
    h('p', {}, 'Next Up is a personal, non-commercial app. Titles, descriptions and pictures come from these sites:'),
    h('ul', { className: 'todo' }, CREDITS.map(([name, url, what]) => h('li', {}, h('span', {},
      h('a', { href: url, target: '_blank', rel: 'noopener' }, name), h('span', { className: 'meta' }, what))))),
    h('p', { className: 'soft' }, 'Artwork and trailers belong to their owners. This app isn’t connected to or endorsed by any of these sites.'));
}

function openMenu() {
  const link = (text, open) => h('button', { onclick: () => { menu.close(); open(); } }, text);
  menu.replaceChildren(
    h('button', { className: 'round', 'aria-label': 'Close menu', onclick: () => menu.close() }, '✕'),
    link('Settings', openSettings), link('Info', openInfo), dressedClawd());
  menu.showModal();
}
$('menu-open').onclick = openMenu;
menu.addEventListener('click', (e) => { if (e.target === menu) menu.close(); });

applyTheme();
try {
  for (const e of await store.all('entries')) library.set(e.id, e);
  go(library.size ? 'next' : 'browse');
} catch {
  view.replaceChildren(h('h1', {}, 'Your list can’t be opened'), h('p', {}, 'This browser is blocking storage. Leave private browsing, then open the app again.'));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
