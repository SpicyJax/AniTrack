// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { norm, baseTitle, genresFrom, identity, pickSources, rank, readBackup, writeBackup } from './core.js';

const item = (id, extra = {}) => ({ id, kind: 'anime', title: id, alt: '', format: 'TV', genres: [], ...extra });
const entry = (id, rating, extra = {}) => ({ ...item(id), status: 'done', rating, updated: 1, ...extra });

test('titles compare without punctuation, case or qualifiers', () => {
  assert.equal(norm('Dune (2021 film)'), norm('DUNE'));
  assert.notEqual(norm('進撃の巨人'), '');
  assert.equal(baseTitle('Frieren Season 2'), 'Frieren');
  assert.equal(baseTitle('Season of Blossom'), 'Season of Blossom');
});

test('genres are read from free text', () => {
  assert.deepEqual(genresFrom('a 1982 science fiction film'), ['Sci-Fi']);
});

test('an anime film matches the same movie, but not a same-named series', () => {
  const movie = identity(item('wiki:1', { kind: 'movie', title: 'Your Name' }));
  const animeFilm = identity(item('anilist:1', { title: 'Your Name.', format: 'Movie' }));
  const series = identity(item('anilist:2', { title: 'Your Name', format: 'TV' }));
  assert.ok(movie.some((k) => animeFilm.includes(k)));
  assert.ok(!movie.some((k) => series.includes(k)));
});

test('only finished titles that were not disliked drive recommendations', () => {
  const lib = [entry('good', 9), entry('bad', 3), entry('unrated', null), entry('later', null, { status: 'want' })];
  assert.deepEqual(pickSources(lib).map((e) => e.id).sort(), ['good', 'unrated']);
});

test('logged titles are hidden and shared picks rise', () => {
  const lib = [entry('A', 9), entry('B', 8)];
  const out = rank(lib, [
    { source: lib[0], items: [item('B'), item('X'), item('Both')] },
    { source: lib[1], items: [item('Both'), item('Y')] },
  ]);
  assert.deepEqual(out.anime.map((p) => p.id), ['Both', 'X', 'Y']);
  assert.deepEqual(out.anime[0].because, ['A', 'B']);
});

test('the strongest fan vote is kept when several titles lead to one pick', () => {
  const lib = [entry('A', 9), entry('B', 8)];
  const by = (of, votes) => item('X', { fans: { of, votes } });
  const out = rank(lib, [
    { source: lib[0], items: [by('A', 10)] },
    { source: lib[1], items: [by('B', 400)] },
  ]);
  assert.deepEqual(out.anime[0].fans, { of: 'B', votes: 400 });
});

test('a finished movie steers movie picks more than a loved anime', () => {
  const lib = [entry('Anime', 9), entry('Film', null, { kind: 'movie' })];
  const out = rank(lib, [
    { source: lib[0], items: [item('from anime', { kind: 'movie' })] },
    { source: lib[1], items: [item('from film', { kind: 'movie' })] },
  ]);
  assert.deepEqual(out.movie.map((p) => p.id), ['from film', 'from anime']);
});

test('genres rated low push a pick down', () => {
  const lib = [entry('A', 8), entry('H1', 1, { genres: ['Horror'] }), entry('H2', 1, { genres: ['Horror'] })];
  const out = rank(lib, [{ source: lib[0], items: [item('scary', { genres: ['Horror'] }), item('calm')] }]);
  assert.deepEqual(out.anime.map((p) => p.id), ['calm', 'scary']);
});

test('backups round-trip and bad data is rejected or cleaned', () => {
  const [back] = readBackup(writeBackup([entry('A', 9, { cover: 'https://x/y.jpg' })]));
  assert.equal(back.rating, 9);
  assert.equal(back.cover, 'https://x/y.jpg');
  assert.throws(() => readBackup('nope'));
  assert.throws(() => readBackup('{"entries":[]}'));
  const [dirty] = readBackup(writeBackup([entry('A', 99, { url: 'javascript:alert(1)' }), { junk: true }]));
  assert.equal(dirty.rating, null);
  assert.equal(dirty.url, '');
});
