import { KINDS, STATUSES, GENRES, identity, pickSources, rank, surprise, stats, UNITS, clampProgress, progressText, duration, readBackup, writeBackup } from './core.js';
import { browse, similar, loadInfo, seriesOf } from './sources.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const detail = $('detail');
// Kept by reference: redrawing a dialog that holds it takes it off the page.
const toastBox = $('toast');
const sheet = $('sheet'); // small menus: reasons and Surprise me
const library = new Map();
const state = { view: 'next', kind: 'anime', q: '', genre: '', sort: 'popular', listKind: '', listStatus: 'done' };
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

const luck = { from: '', kind: '', last: undefined };
function openSurprise() {
  const entries = [...library.values()];
  const want = entries.filter((e) => e.status === 'want');
  const picks = shown ? rank(entries, currentResults()) : {};
  const fresh = Object.values(picks).flatMap((items) => items.slice(0, 8)); // only the stronger matches
  const item = surprise({ want, fresh }, luck);
  luck.last = item?.id;
  const set = (key) => (value) => { luck[key] = value; openSurprise(); };
  openSheet(
    h('h1', { id: 'sheet-title' }, 'Surprise me'),
    chips({ '': 'Either', want: 'My want list', fresh: 'New to me' }, luck.from, set('from'), 'row kinds', 'Pick from'),
    chips({ '': 'All', ...TABS }, luck.kind, set('kind'), 'row kinds', 'Format'),
    item
      ? h('div', { className: 'head' }, cover(item), h('div', {},
        h('h2', {}, item.title),
        h('p', { className: 'soft' }, [KIND_NAME[item.kind], item.year].filter(Boolean).join(', ')),
        h('p', {}, item.status === 'want' ? 'From your want list' : reason(item))))
      : h('p', {}, shown && !shown.done
        ? 'Still finding matches. Wait a moment, then try again.'
        : luck.from === 'want' ? 'Nothing here on your want list. Try New to me, or another format.' : 'Nothing to pick from here. Try another format.'),
    h('div', { className: 'row' },
      item && h('button', { className: 'btn main', onclick: () => { sheet.close(); openDetail(item); } }, 'See details'),
      h('button', { className: 'btn', onclick: openSurprise }, item ? 'Pick another' : 'Try again')));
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

async function seriesFor(item) {
  const key = (id) => `series:${id}`;
  const kept = await store.get('similar', key(item.id));
  if (kept && Date.now() - kept.at < TWO_WEEKS / 2) return kept.items;
  const items = await seriesOf(item);
  // One lookup covers the whole series, whichever part is opened next.
  await store.put('similar', ...items.map((i) => ({ id: key(i.id), at: Date.now(), items }))).catch(() => {});
  return items;
}

/* ---------- Shared pieces ---------- */

function cover(item) {
  const box = h('span', { className: `cover ${item.kind}` }, h('span', {}, item.title));
  if (item.cover) {
    const img = h('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: item.cover });
    img.onerror = () => img.remove();
    box.append(img);
  }
  return box;
}

const TABS = { ...KINDS, tv: 'TV' }; // short enough for a row of buttons
const facts = (item) => [item.format, item.year].filter(Boolean).join(', ');

function card(item, meta = facts(item), canTurnDown = false) {
  const el = h('div', { className: 'card', role: 'listitem' });
  const quick = h('button', { className: 'quick' });
  const paint = () => {
    const entry = entryFor(item);
    quick.classList.toggle('in', !!entry);
    quick.textContent = !entry ? '+' : entry.status === 'done' ? entry.rating ?? '✓' : entry.status === 'no' ? '✕' : '…';
    quick.setAttribute('aria-label', entry ? `Edit ${item.title}, ${STATUSES[entry.status]}${entry.rating ? `, rated ${entry.rating}` : ''}` : `Mark ${item.title} as finished`);
  };
  quick.onclick = async () => {
    if (entryFor(item)) return openDetail(item);
    if (!(await save(item, { status: 'done' }))) return;
    paint();
    toast(`Added ${item.title}`, 'Rate it', () => openDetail(item));
  };
  el.paint = paint;
  el.finished = () => entryFor(item)?.status === 'done';
  paint();
  el.append(
    h('button', { className: 'open', onclick: () => openDetail(item) }, cover(item), h('span', { className: 'name' }, item.title), h('span', { className: 'meta' }, meta)),
    canTurnDown ? h('button', { className: 'quick no', 'aria-label': `Not interested in ${item.title}`, onclick: () => askWhy(item) }, '✕') : '',
    quick,
  );
  return el;
}

const cards = (className, items, meta, canTurnDown) =>
  h('div', { className, role: 'list' }, items.map((i) => card(i, meta?.(i), canTurnDown)));

function chips(options, current, pick, className = 'row', label) {
  return h('div', { className, role: 'group', 'aria-label': label },
    Object.entries(options).map(([value, text]) =>
      h('button', { className: 'chip', 'aria-pressed': String(value === String(current ?? '')), onclick: () => pick(value) }, text)));
}

function problem(error, retry) {
  return h('div', { role: 'alert' }, h('p', {}, error.message), h('button', { className: 'btn', onclick: retry }, 'Try again'));
}

/* ---------- For you ---------- */

// What For you is showing, so a small change can re-rank it without starting over.
let shown = null;
const currentResults = () => shown.results.map((r) => ({ ...r, source: library.get(r.source.id) || r.source }));

async function showNext(turn) {
  const entries = [...library.values()];
  const sources = pickSources(entries);
  shown = null;
  view.replaceChildren(h('h1', {}, 'What’s next'));
  if (sources.length || entries.some((e) => e.status === 'want')) {
    view.append(h('div', { className: 'row' }, h('button', { className: 'btn main', onclick: openSurprise }, 'Surprise me')));
  }
  if (!sources.length) {
    view.append(
      h('p', {}, entries.length
        ? 'Recommendations come from titles you finished and rated 6 or higher, or haven’t rated yet. Add one to get started.'
        : 'Add a few titles you’ve already finished. Recommendations for anime, manga, TV shows, movies and books will appear here.'),
      h('button', { className: 'btn main', onclick: () => go('browse') }, 'Browse the catalog'));
    return;
  }
  const status = h('p', { className: 'soft', role: 'status' }, 'Finding matches…');
  const rails = h('div');
  view.append(status, rails);

  const results = [];
  shown = { ids: sources.map((s) => s.id).join(), box: rails, results, done: false };
  let failure;
  for (const source of sources) {
    try {
      results.push({ source, items: await similarTo(source) });
    } catch (error) {
      failure = error;
    }
    if (turn !== drawing) return;
    status.textContent = `Finding matches… ${results.length} of ${sources.length} titles checked`;
    // Draw the first results at once, then the finished ranking.
    if (results.length === 1 || source === sources.at(-1)) drawRails(rails, rank([...library.values()], results));
  }
  shown.done = true;
  status.textContent = `Based on ${results.length} ${results.length === 1 ? 'title' : 'titles'} you finished.`;
  if (failure) view.append(problem(failure, () => go('next')));
}

const votes = (n) => `${n.toLocaleString()} ${n === 1 ? 'vote' : 'votes'}`;
const reason = (i) => i.fans
  ? `${votes(i.fans.votes)} from fans of ${i.fans.of}`
  : `Because of ${i.because.slice(0, 2).join(' and ')}`;

function drawRails(box, picks) {
  const scrolled = Object.fromEntries([...box.querySelectorAll('.rail')].map((r) => [r.dataset.kind, r.scrollLeft]));
  const rows = Object.entries(picks).filter(([, items]) => items.length);
  box.replaceChildren(...rows.flatMap(([kind, items]) => {
    const rail = cards('rail', items, reason, true);
    rail.dataset.kind = kind;
    return [h('h2', {}, KINDS[kind]), rail];
  }));
  if (!rows.length) box.append(h('p', {}, 'No suggestions left. Finish and rate more titles, or undo a choice in My list under Not interested.'));
  for (const rail of box.querySelectorAll('.rail')) rail.scrollLeft = scrolled[rail.dataset.kind] || 0;
}

/* ---------- Browse ---------- */

const SORTS = { popular: 'Most popular', top: 'Highest rated', trending: 'Trending now' };
const SORTS_FOR = { anime: ['popular', 'top', 'trending'], manga: ['popular', 'top', 'trending'], tv: ['popular', 'top', 'trending'], movie: ['popular'], book: ['popular', 'top'] };

function showBrowse() {
  const results = h('div');
  const controls = h('div');
  const hiddenNote = h('p', { className: 'soft', role: 'status' });
  let typing;
  let search = 0;

  // Runs when results load or the switch changes, not when a title is added,
  // so a card stays put while you are still rating it.
  const hideFinished = () => {
    const hide = localStorage.getItem('show-finished') !== 'yes';
    let hidden = 0;
    for (const c of results.querySelectorAll('.card')) {
      c.hidden = hide && c.finished();
      if (c.hidden) hidden++;
    }
    hiddenNote.textContent = hidden ? `${hidden} finished ${hidden === 1 ? 'title' : 'titles'} hidden` : '';
  };

  // `skipped` counts pages in a row that were nearly all finished titles.
  const load = async (page = 1, skipped = 0) => {
    const mine = ++search;
    const status = h('p', { className: 'soft', role: 'status' }, 'Loading…');
    if (page === 1) {
      results.replaceChildren(status);
      hiddenNote.textContent = '';
    }
    else results.append(status);
    try {
      const { items, more } = await browse({ ...state, q: state.q.trim(), page });
      if (mine !== search) return;
      status.remove();
      const grid = cards('grid', items);
      if (items.length) results.append(grid);
      else if (page === 1) results.append(h('p', {}, 'Nothing found. Check the spelling, or try another format or genre.'));
      hideFinished();
      const left = [...grid.children].filter((c) => !c.hidden).length;
      if (more && left < items.length && left < 6 && skipped < 4) return load(page + 1, skipped + 1);
      if (more) {
        const next = h('button', { className: 'btn', onclick: () => { next.remove(); load(page + 1); } }, 'Show more');
        results.append(h('div', { className: 'row' }, next));
      }
    } catch (error) {
      if (mine !== search) return;
      status.replaceWith(problem(error, (e) => { e.target.parentElement.remove(); load(page); }));
    }
  };

  const drawControls = () => {
    const select = (label, options, key) => {
      const el = h('select', { 'aria-label': label, onchange: () => { state[key] = el.value; load(); } },
        options.map(([value, text]) => h('option', { value, selected: value === state[key] }, text)));
      return el;
    };
    const sorts = SORTS_FOR[state.kind];
    if (!sorts.includes(state.sort)) state.sort = 'popular';
    controls.replaceChildren(
      chips(TABS, state.kind, (kind) => { state.kind = kind; drawControls(); load(); }, 'row kinds', 'Format'),
      h('div', { className: 'row' },
        select('Genre', [['', 'All genres'], ...genresFor(state.kind).map((g) => [g, g])], 'genre'),
        sorts.length > 1 && select('Order', sorts.map((s) => [s, SORTS[s]]), 'sort')),
      h('label', { className: 'switch' },
        h('input', {
          type: 'checkbox', checked: localStorage.getItem('show-finished') !== 'yes',
          onchange: (e) => { localStorage.setItem('show-finished', e.target.checked ? 'no' : 'yes'); hideFinished(); },
        }), 'Hide titles I’ve finished'));
  };

  const box = h('input', {
    type: 'search', placeholder: 'Search by title', 'aria-label': 'Search by title', value: state.q, enterKeyHint: 'search',
    oninput: () => { state.q = box.value; clearTimeout(typing); typing = setTimeout(load, 500); },
    onkeydown: (e) => { if (e.key === 'Enter') { clearTimeout(typing); box.blur(); load(); } },
  });
  view.replaceChildren(h('h1', {}, 'Browse'), box, controls, hiddenNote, results);
  drawControls();
  load();
}

// AniList rejects genres it does not know, and has a few of its own.
function genresFor(kind) {
  const list = kind === 'anime' || kind === 'manga'
    ? [...GENRES.filter((g) => !['Crime', 'Historical', 'War'].includes(g)), 'Mecha', 'Music', 'Slice of Life'].sort()
    : GENRES;
  if (!list.includes(state.genre)) state.genre = '';
  return list;
}

/* ---------- My list ---------- */

function showList() {
  const mine = [...library.values()]
    .filter((e) => e.status === state.listStatus && (!state.listKind || e.kind === state.listKind))
    .sort((a, b) => b.updated - a.updated);
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  view.replaceChildren(
    h('h1', {}, 'My list'),
    chips(STATUSES, state.listStatus, (s) => { state.listStatus = s; showList(); }, 'row pairs', 'Status'),
    chips({ '': 'All', ...TABS }, state.listKind, (k) => { state.listKind = k; showList(); }, 'row kinds', 'Format'),
    mine.length ? cards('grid', mine, { no: whyNot, doing: progressText }[state.listStatus]) : h('p', {}, state.listStatus === 'no'
      ? 'Nothing here. Titles you turn down in For you are kept here, so you can change your mind.'
      : 'Nothing here yet. Find a title in Browse and add it.'),
    h('h2', {}, 'Backup'),
    h('p', { className: 'soft' }, 'Your list is saved on this device only. Keep a backup file somewhere else in case you lose or reset it.'),
    h('div', { className: 'row' },
      h('button', { className: 'btn', disabled: !library.size, onclick: backup }, 'Save a backup'),
      h('button', { className: 'btn', onclick: () => file.click() }, 'Restore a backup'), file),
    h('p', { className: 'soft' }, 'Titles come from AniList, TVmaze, Wikipedia and Open Library.'));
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
    showList();
    toast(`Restored ${fresh.length} ${fresh.length === 1 ? 'title' : 'titles'}.`);
  } catch (error) {
    toast(error.message);
  }
  input.value = '';
}

/* ---------- Progress ---------- */

// Moves an entry to episode or chapter `n`; reaching the final one finishes it.
async function setProgress(entry, n) {
  const progress = clampProgress(entry, n);
  const finished = progress > 0 && progress === entry.total;
  const saved = await save(entry, { progress, ...(finished && { status: 'done' }) });
  if (saved && finished) toast(`Finished ${entry.title}`, 'Rate it', () => openDetail(entry));
  return saved;
}

// Keeps what loadInfo learned without moving the title to the top of the list.
async function keepInfo(item, info) {
  Object.assign(item, info);
  const entry = library.get(item.id);
  if (!entry || Object.entries(info).every(([k, v]) => JSON.stringify(entry[k]) === JSON.stringify(v))) return;
  Object.assign(entry, info);
  await store.put('entries', entry);
}

function track(entry) {
  const end = entry.total ?? entry.out;
  return end ? h('span', { className: 'track' }, h('i', { style: `width:${Math.min(100, ((entry.progress || 0) / end) * 100)}%` })) : '';
}

/* ---------- Stats ---------- */

function showUnfinished() {
  const list = [...library.values()].filter((e) => e.status === 'doing').sort((a, b) => b.updated - a.updated);
  return [
    h('h2', {}, 'Not finished yet'),
    list.length
      ? h('ul', { className: 'todo' }, list.map((e) => h('li', {},
        h('button', { className: 'open', onclick: () => openDetail(e) }, cover(e),
          h('span', {}, h('span', { className: 'name' }, e.title), h('span', { className: 'meta' }, progressText(e)), track(e))),
        UNITS[e.kind] && h('button', {
          className: 'btn', 'aria-label': `Add one ${UNITS[e.kind].toLowerCase()} to ${e.title}`,
          onclick: async () => { await setProgress(e, (e.progress || 0) + 1); showStats(); },
        }, '+1'))))
      : h('p', { className: 'soft' }, 'Nothing in progress. Open a title and choose Watching or Reading to track it here.'),
  ];
}

function openGenre(name) {
  const list = [...library.values()].filter((e) => e.status === 'done' && e.genres.includes(name)).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  openSheet(
    h('h1', { id: 'sheet-title' }, name),
    h('p', { className: 'soft' }, `${list.length} finished, highest rated first`),
    cards('grid', list, (e) => [KIND_NAME[e.kind], e.year].filter(Boolean).join(', ')));
}


function showStats() {
  const s = stats([...library.values()]);
  view.replaceChildren(h('h1', {}, 'Your stats'));
  view.append(...showUnfinished());
  if (!s.finished) {
    view.append(h('h2', {}, 'Finished'), h('p', {}, 'Finish and rate a few titles, and your top genres and ratings will appear here.'),
      h('button', { className: 'btn main', onclick: () => go('browse') }, 'Browse the catalog'));
    return;
  }
  const most = Math.max(...s.genres.map((g) => g.count));
  const tallest = Math.max(...s.ratings);
  view.append(
    h('dl', { className: 'tiles' },
      h('div', {}, h('dt', {}, 'Finished'), h('dd', {}, String(s.finished))),
      h('div', {}, h('dt', {}, 'Average rating'), h('dd', {}, s.average == null ? '–' : s.average.toFixed(1)))),
    h('h2', {}, 'Top genres'),
    s.genres.length
      ? h('table', { className: 'bars' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Genre'), h('th', { colSpan: 2, className: 'num' }, 'Finished'), h('th', { className: 'num' }, 'Your average'))),
        h('tbody', {}, s.genres.slice(0, state.allGenres ? undefined : 8).map((g) => h('tr', { onclick: () => openGenre(g.name) },
          h('th', { scope: 'row' }, h('button', {}, g.name)),
          h('td', { className: 'wide' }, h('span', { className: 'bar', style: `width:${(g.count / most) * 100}%` })),
          h('td', { className: 'num' }, String(g.count)),
          h('td', { className: 'num' }, g.average == null ? '–' : g.average.toFixed(1))))))
      : h('p', {}, 'The titles you’ve finished don’t list any genres.'),
    s.genres.length > 8 ? h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => { state.allGenres = !state.allGenres; showStats(); } }, state.allGenres ? 'Show fewer genres' : 'Show all genres')) : '',
    h('h2', {}, 'Your ratings'),
    s.rated
      ? h('ol', { className: 'columns' }, s.ratings.map((n, i) => h('li', {},
        h('span', { className: 'unseen' }, `Rated ${i + 1}: `),
        n ? h('span', {}, String(n)) : h('span', { className: 'unseen' }, '0'),
        n ? h('i', { style: `height:${(n / tallest) * 75}%` }) : '',
        h('span', { className: 'score', 'aria-hidden': 'true' }, String(i + 1)))))
      : h('p', {}, 'You haven’t rated anything yet.'),
    s.rated > 0 && s.rated < s.finished ? h('p', { className: 'soft' }, `${s.finished - s.rated} finished ${s.finished - s.rated === 1 ? 'title has' : 'titles have'} no rating yet.`) : '');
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
function openDetail(item) {
  if (sheet.open) sheet.close();
  const turn = ++detailTurn;
  const actions = h('div');
  const more = h('div');
  const series = h('div');
  const synopsis = h('p', { className: 'synopsis' }, item.synopsis);

  const update = async (changes) => {
    if (await save(item, changes)) draw();
  };
  const draw = () => {
    const entry = entryFor(item);
    const reading = item.kind === 'manga' || item.kind === 'book';
    actions.replaceChildren(
      h('fieldset', {}, h('legend', {}, 'Status'),
        chips({ done: 'Finished', doing: reading ? 'Reading' : 'Watching', want: reading ? 'Want to read' : 'Want to watch' }, entry?.status, (status) => update({ status }), 'row', 'Status')),
      entry?.status === 'doing' && UNITS[entry.kind] ? progressBox(entry) : '',
      h('fieldset', {}, h('legend', {}, 'Your rating'),
        chips(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)])), entry?.rating, (n) =>
          update({ rating: entry?.rating === Number(n) ? null : Number(n), ...(entry && entry.status !== 'no' ? {} : { status: 'done' }) }), 'rate', 'Rating out of 10')),
      entry?.status === 'no' ? h('p', {}, `You turned this down: ${whyNot(entry).toLowerCase()}.`) : '',
      h('div', { className: 'row' },
        entry && h('button', { className: 'btn', onclick: async () => { await drop(entry); draw(); } }, entry.status === 'no' ? 'Allow suggestions again' : 'Remove from my list'),
        (!entry || entry.status === 'want') && h('button', { className: 'btn', onclick: () => askWhy(item) }, 'Not interested')));
    drawSeries();
    if (entry?.status === 'done' && !more.hasChildNodes()) showSimilar();
  };
  const progressBox = (entry) => {
    const unit = UNITS[entry.kind];
    const move = async (n) => { if (await setProgress(entry, n)) draw(); };
    const at = entry.progress || 0;
    const box = h('input', { type: 'number', inputMode: 'numeric', min: 0, value: at, 'aria-label': `${unit} you’re on`, onchange: () => move(Number(box.value)) });
    return h('fieldset', {}, h('legend', {}, 'Progress'),
      h('div', { className: 'progress' },
        h('button', { className: 'btn', disabled: !at, 'aria-label': `Back one ${unit.toLowerCase()}`, onclick: () => move(at - 1) }, '−'),
        box,
        h('button', { className: 'btn', 'aria-label': `Forward one ${unit.toLowerCase()}`, onclick: () => move(at + 1) }, '+1')),
      h('p', { className: 'soft' }, progressText(entry)), track(entry));
  };
  let parts = [];
  const drawSeries = () => {
    if (parts.length < 2) return;
    const here = parts.findIndex((p) => p.id === item.id);
    series.replaceChildren(
      h('h2', {}, item.kind === 'anime' ? 'Watch order' : 'Reading order'),
      h('p', { className: 'soft' }, `In order of release. This is ${here + 1} of ${parts.length}.`),
      h('ol', { className: 'todo parts' }, parts.map((p, i) => {
        const entry = library.get(p.id);
        const status = entry && (entry.status === 'doing' ? progressText(entry) : STATUSES[entry.status] + (entry.rating ? `, rated ${entry.rating}` : ''));
        return h('li', { 'aria-current': String(i === here) },
          h('button', { className: 'open', disabled: i === here, onclick: () => openDetail(p) },
            h('span', { className: 'step' }, String(i + 1)), cover(p),
            h('span', {}, h('span', { className: 'name' }, p.title),
              h('span', { className: 'meta' }, [p.format, p.upcoming ? `not out yet${p.year ? ` (${p.year})` : ''}` : p.year].filter(Boolean).join(', ')),
              status && h('span', { className: 'meta' }, status))));
      })));
  };
  const showSeries = async () => {
    try {
      parts = await seriesFor(item);
      if (turn === detailTurn) drawSeries();
    } catch (error) {
      if (turn === detailTurn) series.replaceChildren(h('h2', {}, 'Watch order'), problem(error, showSeries));
    }
  };
  const showSimilar = async () => {
    more.replaceChildren(h('p', { className: 'soft', role: 'status' }, 'Finding similar titles…'));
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
  const top = h('div');
  const drawTop = () => {
    const { picture, player } = trailer(item);
    top.replaceChildren(h('div', { className: 'head' }, picture, about), player);
  };
  detail.replaceChildren(
    h('button', { className: 'btn close', onclick: () => detail.close() }, 'Close'),
    top,
    actions, series, h('h2', {}, 'About'), synopsis,
    item.url && h('p', {}, h('a', { href: item.url, target: '_blank', rel: 'noopener' }, `Read more on ${{ anilist: 'AniList', tvmaze: 'TVmaze', wiki: 'Wikipedia', openlibrary: 'Open Library' }[item.id.split(':')[0]]}`)),
    more);
  redrawDetail = draw;
  drawFacts();
  drawTop();
  draw();
  if (item.id.startsWith('anilist:')) showSeries();
  if (!entryFor(item)) more.append(h('button', { className: 'btn', onclick: showSimilar }, 'Find similar titles'));
  // Series lengths change while a show is running, so look again for anything in progress.
  if (!item.synopsis || item.kind === 'tv' || (item.kind === 'movie' && item.minutes === undefined) || (UNITS[item.kind] && (item.total === undefined || item.trailer === undefined || entryFor(item)?.status === 'doing'))) {
    if (!item.synopsis) synopsis.textContent = 'Loading…';
    loadInfo(item).then(
      async (info) => {
        const before = item.trailer;
        await keepInfo(item, info);
        if (turn !== detailTurn) return;
        drawFacts();
        if (item.trailer && !before) drawTop();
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
  else {
    const entries = [...library.values()];
    if (shown?.done && shown.ids === pickSources(entries).map((s) => s.id).join()) drawRails(shown.box, rank(entries, currentResults()));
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
$('nav').onclick = (e) => { if (e.target.dataset.view) go(e.target.dataset.view); };

try {
  for (const e of await store.all('entries')) library.set(e.id, e);
  go(library.size ? 'next' : 'browse');
} catch {
  view.replaceChildren(h('h1', {}, 'Your list can’t be opened'), h('p', {}, 'This browser is blocking storage. Leave private browsing, then open the app again.'));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
