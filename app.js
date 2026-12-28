import { KINDS, STATUSES, GENRES, identity, pickSources, rank, readBackup, writeBackup } from './core.js';
import { browse, similar, loadSynopsis } from './sources.js';
import * as store from './store.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const detail = $('detail');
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
  const clear = () => $('toast').replaceChildren();
  // An open dialog covers the page, so the message has to live inside it.
  (detail.open ? detail : document.body).append($('toast'));
  $('toast').replaceChildren(message, ...(action ? [h('button', { onclick: () => { clear(); onAction(); } }, action)] : []));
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

/* ---------- Recommendations ---------- */

const TWO_WEEKS = 14 * 864e5;
const FORMAT = 2; // raise when saved matches gain new fields, so old ones are fetched again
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

const facts = (item) => [item.format, item.year].filter(Boolean).join(', ');

function card(item, meta = facts(item)) {
  const el = h('div', { className: 'card', role: 'listitem' });
  const quick = h('button', { className: 'quick' });
  const paint = () => {
    const entry = entryFor(item);
    quick.classList.toggle('in', !!entry);
    quick.textContent = !entry ? '+' : entry.status === 'done' ? entry.rating ?? '✓' : '…';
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
    quick,
  );
  return el;
}

const cards = (className, items, meta) => h('div', { className, role: 'list' }, items.map((i) => card(i, meta?.(i))));

function chips(options, current, pick, className = 'row', label) {
  return h('div', { className, role: 'group', 'aria-label': label },
    Object.entries(options).map(([value, text]) =>
      h('button', { className: 'chip', 'aria-pressed': String(value === String(current ?? '')), onclick: () => pick(value) }, text)));
}

function problem(error, retry) {
  return h('div', { role: 'alert' }, h('p', {}, error.message), h('button', { className: 'btn', onclick: retry }, 'Try again'));
}

/* ---------- For you ---------- */

async function showNext(turn) {
  const entries = [...library.values()];
  const sources = pickSources(entries);
  view.replaceChildren(h('h1', {}, 'What’s next'));
  if (!sources.length) {
    view.append(
      h('p', {}, entries.length
        ? 'Recommendations come from titles you finished and rated 6 or higher, or haven’t rated yet. Add one to get started.'
        : 'Add a few titles you’ve already finished. Recommendations for anime, manga, movies and books will appear here.'),
      h('button', { className: 'btn main', onclick: () => go('browse') }, 'Browse the catalog'));
    return;
  }
  const status = h('p', { className: 'soft', role: 'status' }, 'Finding matches…');
  const rails = h('div');
  view.append(status, rails);

  const results = [];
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
  status.textContent = `Based on ${results.length} ${results.length === 1 ? 'title' : 'titles'} you finished.`;
  if (failure) rails.append(problem(failure, () => go('next')));
}

const votes = (n) => `${n.toLocaleString()} ${n === 1 ? 'vote' : 'votes'}`;
const reason = (i) => i.fans
  ? `${votes(i.fans.votes)} from fans of ${i.fans.of}`
  : `Because of ${i.because.slice(0, 2).join(' and ')}`;

function drawRails(box, picks) {
  box.replaceChildren(...Object.entries(picks).filter(([, items]) => items.length).flatMap(([kind, items]) => [
    h('h2', {}, KINDS[kind]),
    cards('rail', items, reason),
  ]));
}

/* ---------- Browse ---------- */

const SORTS = { popular: 'Most popular', top: 'Highest rated', trending: 'Trending now' };
const SORTS_FOR = { anime: ['popular', 'top', 'trending'], manga: ['popular', 'top', 'trending'], movie: ['popular'], book: ['popular', 'top'] };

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
      chips(KINDS, state.kind, (kind) => { state.kind = kind; drawControls(); load(); }, 'row kinds', 'Format'),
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
    chips(STATUSES, state.listStatus, (s) => { state.listStatus = s; showList(); }, 'row kinds', 'Status'),
    chips({ '': 'All', ...KINDS }, state.listKind, (k) => { state.listKind = k; showList(); }, 'row kinds', 'Format'),
    mine.length ? cards('grid', mine) : h('p', {}, 'Nothing here yet. Find a title in Browse and add it.'),
    h('h2', {}, 'Backup'),
    h('p', { className: 'soft' }, 'Your list is saved on this device only. Keep a backup file somewhere else in case you lose or reset it.'),
    h('div', { className: 'row' },
      h('button', { className: 'btn', disabled: !library.size, onclick: backup }, 'Save a backup'),
      h('button', { className: 'btn', onclick: () => file.click() }, 'Restore a backup'), file));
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

/* ---------- One title ---------- */

const KIND_NAME = { anime: 'Anime', manga: 'Manga', movie: 'Movie', book: 'Book' };
let detailTurn = 0;
function openDetail(item) {
  const turn = ++detailTurn;
  const actions = h('div');
  const more = h('div');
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
      h('fieldset', {}, h('legend', {}, 'Your rating'),
        chips(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)])), entry?.rating, (n) =>
          update({ rating: entry?.rating === Number(n) ? null : Number(n), ...(entry ? {} : { status: 'done' }) }), 'rate', 'Rating out of 10')),
      entry ? h('button', { className: 'btn', onclick: async () => { await drop(entry); draw(); } }, 'Remove from my list') : '');
    if (entry?.status === 'done' && !more.hasChildNodes()) showSimilar();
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

  detail.replaceChildren(
    h('button', { className: 'btn close', onclick: () => detail.close() }, 'Close'),
    h('div', { className: 'head' }, cover(item), h('div', {},
      h('h1', { id: 'detail-title' }, item.title),
      item.alt && h('p', { className: 'soft' }, item.alt),
      h('p', { className: 'soft' }, facts(item)),
      item.genres.length > 0 && h('p', {}, item.genres.join(', ')),
      item.score && h('p', {}, `Average score: ${item.score.toFixed(1)} out of 10`))),
    actions, h('h2', {}, 'About'), synopsis,
    item.url && h('p', {}, h('a', { href: item.url, target: '_blank', rel: 'noopener' }, `Read more on ${{ anilist: 'AniList', wiki: 'Wikipedia', openlibrary: 'Open Library' }[item.id.split(':')[0]]}`)),
    more);
  draw();
  if (!entryFor(item)) more.append(h('button', { className: 'btn', onclick: showSimilar }, 'Find similar titles'));
  if (!item.synopsis) {
    synopsis.textContent = 'Loading…';
    loadSynopsis(item).then(
      async (text) => {
        synopsis.textContent = text || 'No description available.';
        if (!text) return;
        item.synopsis = text;
        const entry = library.get(item.id);
        if (entry && !entry.synopsis) {
          entry.synopsis = text;
          await store.put('entries', entry);
        }
      },
      () => { synopsis.textContent = 'Could not load the description.'; });
  }
  if (!detail.open) detail.showModal();
  detail.scrollTop = 0;
}

detail.addEventListener('click', (e) => { if (e.target === detail) detail.close(); });
detail.addEventListener('close', () => {
  detailTurn++;
  document.body.append($('toast'));
  refresh();
});

/* ---------- Moving around ---------- */

// After a change, update what is on screen without losing the scroll position in Browse.
function refresh() {
  if (state.view === 'browse') view.querySelectorAll('.card').forEach((c) => c.paint());
  else if (state.view === 'list') showList();
  else showNext(++drawing);
}

function go(name) {
  state.view = name;
  drawing++;
  for (const b of $('nav').children) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  scrollTo(0, 0);
  ({ next: () => showNext(drawing), browse: showBrowse, list: showList })[name]();
}
$('nav').onclick = (e) => { if (e.target.dataset.view) go(e.target.dataset.view); };

try {
  for (const e of await store.all('entries')) library.set(e.id, e);
  go(library.size ? 'next' : 'browse');
} catch {
  view.replaceChildren(h('h1', {}, 'Your list can’t be opened'), h('p', {}, 'This browser is blocking storage. Leave private browsing, then open the app again.'));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
