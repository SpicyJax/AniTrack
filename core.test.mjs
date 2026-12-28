// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { norm, baseTitle, genresFrom, identity, pickSources, rank, blocker, surprise, byGenre, stats, completion, progressText, watched, markParts, nextUnseen, runtimeFrom, pagesFrom, timeSpent, timeStats, longTime, duration, nextPart, setProgress, onePerCharacter, starsFrom, authorsFrom, recurring, markExtras, bundle, yearRange, fitsFilters, yearStats, seasonAt, readBackup, writeBackup, volumesFrom, partGroups } from './core.js';
import { releaseKey, releaseDate } from './sources.js';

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

test('sequels, remakes and namesakes are different works', () => {
  const same = (a, b) => identity(a).some((k) => identity(b).includes(k));
  assert.ok(!same(item('anilist:1', { title: 'K-ON!' }), item('anilist:2', { title: 'K-ON!!' })));
  assert.ok(!same(item('tvmaze:1', { kind: 'tv', title: 'Shameless' }), item('tvmaze:2', { kind: 'tv', title: 'Shameless' })));
  const film = (id, year) => item(id, { kind: 'movie', title: 'Dune', year });
  assert.ok(!same(film('wiki:1', 1984), film('wiki:2', 2021)));
  assert.ok(same(film('wiki:1', 2016), item('anilist:9', { title: 'Dune', format: 'Movie', year: 2017 })));
});

test('parts of a series already started are left to watch next', () => {
  const lib = [entry('One', 9, { genres: ['Drama'] })];
  const results = [{ source: lib[0], items: [item('Three'), item('Other')] }];
  assert.deepEqual(rank(lib, results, [item('Three')]).anime.map((i) => i.id), ['Other']);
});

test('short specials are extras unless they end the series', () => {
  const part = (id, format, total, extra = false) => ({ ...item(id, { format, total }), extra });
  const marked = markExtras([part('S1', 'TV', 12), part('OVA', 'OVA', 2), part('S2', 'TV', 12), part('Side', 'TV', 12, true), part('Finale', 'Special', 1)]);
  assert.deepEqual(marked.filter((p) => p.extra).map((p) => p.id), ['OVA', 'Side']);
  assert.ok(!markExtras([part('A', 'OVA', 1), part('B', 'OVA', 1)]).some((p) => p.extra));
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

test('a disliked genre sinks weak matches, but a strong one can still win', () => {
  const no = (id) => entry(id, null, { status: 'no', reason: 'genre', avoid: ['Horror'] });
  const lib = [entry('A', 10), entry('B', 10), entry('C', 10)];
  const scary = (id) => item(id, { genres: ['Horror'] });
  const results = [
    { source: lib[0], items: [scary('strong'), scary('weak'), item('plain')] },
    { source: lib[1], items: [scary('strong')] },
    { source: lib[2], items: [scary('strong')] },
  ];
  const order = (...noes) => rank([...lib, ...noes], results).anime.map((p) => p.id);
  assert.deepEqual(order(), ['strong', 'weak', 'plain']);
  assert.deepEqual(order(no('x')), ['strong', 'plain', 'weak']);
  const score = (...noes) => rank([...lib, ...noes], results).anime.find((p) => p.id === 'strong').points;
  assert.ok(score(no('x'), no('y')) < score(no('x')) && score(no('x')) < score());
});

test('a disliked series is no longer suggested', () => {
  const no = (id, reason, avoid = []) => entry(id, null, { status: 'no', reason, avoid });
  const lib = [entry('A', 9), no('Gore', 'genre', ['Horror']), no('Naruto: Shippuden', 'series'), no('Dune', 'title'), no('It', 'series')];
  const blocked = blocker(lib);
  assert.ok(!blocked(item('x', { genres: ['Drama', 'Horror'] })));
  assert.ok(blocked(item('Gore', { id: 'other', kind: 'manga', genres: ['Mystery'] })));
  assert.ok(blocked(item('Naruto')));
  assert.ok(blocked(item('Naruto Season 2')));
  assert.ok(blocked(item('y', { alt: 'NARUTO: The Last' })));
  assert.ok(!blocked(item('Narutaru')));
  assert.ok(!blocked(item('Dune Messiah')));
  assert.ok(!blocked(item('It Ends with Us')));
  const out = rank(lib, [{ source: lib[0], items: [item('Dune'), item('Boruto'), item('Naruto')] }]);
  assert.deepEqual(out.anime.map((p) => p.id), ['Boruto']);
});

test('surprise avoids what it just showed, unless nothing else is left', () => {
  const pool = [item('A'), item('B'), item('C')];
  for (const r of [0, 0.5, 0.99]) assert.equal(surprise(pool, ['A', 'C'], () => r).id, 'B');
  assert.ok(surprise(pool, ['A', 'B', 'C']));
  assert.equal(surprise([]), null);
});

test('rows by genre hold each title once', () => {
  const list = [item('1', { genres: ['Action', 'Drama'] }), item('2', { genres: ['Action'] }), item('3', { genres: ['Drama', 'Action'] }), item('4', { genres: ['Drama'] }), item('5', { genres: [] })];
  assert.deepEqual(byGenre(list).map(([g, l]) => [g, l.map((i) => i.id)]), [['Action', ['1', '2', '3']], ['Drama', ['4']]]);
  assert.deepEqual(byGenre(list, 8, 2).map(([g, l]) => [g, l.map((i) => i.id)]), [['Action', ['1', '2']], ['Drama', ['3', '4']]]);
});

test('a set is finished once every part that is out is finished', () => {
  const parts = [item('1'), item('OVA', { extra: true }), item('2'), item('3', { upcoming: true })];
  const at = (seen) => setProgress(parts, (p) => seen[p.id]);
  assert.deepEqual(at({ 1: 'done' }), { done: 1, total: 2, status: 'doing' });
  assert.deepEqual(at({ 1: 'done', 2: 'done' }), { done: 2, total: 2, status: 'done' });
  assert.equal(at({ 1: 'want' }).status, 'want');
  assert.equal(at({ 1: 'doing' }).status, 'doing');
});

test('episodes can be ticked one by one, in any order', () => {
  const show = { kind: 'tv', status: 'doing', progress: 2, total: 5 };
  assert.deepEqual(markParts(show, [3], true), { progress: 3, seen: undefined });
  const skipped = { ...show, ...markParts(show, [5], true) };
  assert.deepEqual(skipped.seen, [1, 2, 5]);
  assert.equal(nextUnseen(skipped), 3);
  assert.equal(progressText(skipped), '3 of 5 episodes watched');
  assert.deepEqual(markParts(skipped, [5], false), { progress: 2, seen: undefined });
  assert.equal(markParts(show, [6], true).progress, 2);
  assert.deepEqual([...watched({ ...show, status: 'done' })], [1, 2, 3, 4, 5]);
  assert.deepEqual(markParts({ ...show, status: 'done' }, [1], false).seen, [2, 3, 4, 5]);
  const entry = { id: 'a', title: 'A', kind: 'tv', status: 'doing', updated: 1, ...skipped };
  assert.deepEqual(readBackup(writeBackup([entry]))[0].seen, [1, 2, 5]);
});

test('each character is one role, under the best known title', () => {
  const roles = [{ character: 1, item: 'Season 1' }, { character: 2, item: 'Other' }, { character: 1, item: 'Season 2' }];
  assert.deepEqual(onePerCharacter(roles).map((r) => r.item), ['Season 1', 'Other']);
});

test('film cast comes from the infobox', () => {
  const box = '| starring = {{Plainlist|<!-- billing -->\n* [[Keanu Reeves]]\n* [[Jang Hye-jin (actress)|Jang Hye-jin]]\n}}\n| music = [[Don Davis]]';
  assert.deepEqual(starsFrom(box), [{ page: 'Keanu Reeves', name: 'Keanu Reeves' }, { page: 'Jang Hye-jin (actress)', name: 'Jang Hye-jin' }]);
  assert.deepEqual(starsFrom('| starring = [[A]], [[B]]\n| music = [[C]]').map((s) => s.name), ['A', 'B']);
  assert.deepEqual(starsFrom('| music = [[C]]'), []);
});

test('book authors come from the infobox, linked or not', () => {
  assert.deepEqual(authorsFrom('| author = {{unbulleted list|[[Terry Pratchett]]|[[Neil Gaiman]]}}\n| genre = [[Fantasy]]').map((a) => a.name), ['Terry Pratchett', 'Neil Gaiman']);
  assert.deepEqual(authorsFrom('| author = Jane Roe and John Doe<ref>x</ref>\n| genre = Y'), [{ page: '', name: 'Jane Roe' }, { page: '', name: 'John Doe' }]);
  assert.deepEqual(authorsFrom('| author = {{ubl|Jane Roe|John Doe}}\n| genre = Y').map((a) => a.name), ['Jane Roe', 'John Doe']);
  assert.deepEqual(authorsFrom('| author = \n| genre = Y'), []);
});

test('recurring people: seasons of one story count once', () => {
  const who = (name, ...ids) => ({ name, image: '', url: '', roles: ids.map((id) => ({ id, name: String(id) })) });
  const cast = {
    S1: [who('Kaji', 1), who('Ono', 9)], S2: [who('Kaji', 1), who('Kaji', 2)], Film: [who('Kaji', 2)], Other: [who('Kaji', 3), who('Miyano', 4)], Late: [who('Miyano', 5)],
  };
  const list = Object.keys(cast).map((id, i) => entry(id, 8, { year: 2010 + i }));
  const [first, second, ...rest] = recurring(list.reverse(), (e) => cast[e.id]);
  assert.deepEqual([first.name, first.stories.map((s) => [s.entry.id, s.seasons, s.roles.map((r) => r.id)]), first.titles.length], ['Kaji', [['S1', 3, [1, 2]], ['Other', 1, [3]]], 4]);
  assert.deepEqual([second.name, second.stories.length], ['Miyano', 2]);
  assert.deepEqual(rest, []);
  // Without character ids every title counts, and the spelling of initials does not matter.
  const books = recurring([entry('A'), entry('B')], (e) => [who(e.id === 'A' ? 'J.R.R. Tolkien' : 'J. R. R. Tolkien')]);
  assert.equal(books[0].stories.length, 2);
});

test('my list filters', () => {
  const e = entry('A', 8, { genres: ['Drama'], year: 2012, score: 7.4 });
  const bare = entry('B', null, { year: null, score: null });
  assert.ok(fitsFilters(e, {}) && fitsFilters(bare, {}));
  assert.ok(fitsFilters(e, { genre: 'Drama', years: '2010-2019', score: 'rating-8' }));
  assert.ok(!fitsFilters(e, { genre: 'Action' }));
  assert.ok(!fitsFilters(e, { score: 'rating-9' }));
  assert.ok(fitsFilters(e, { score: 'score-7' }) && !fitsFilters(e, { score: 'score-8' }));
  assert.ok(!fitsFilters(bare, { score: 'score-5' }) && !fitsFilters(bare, { years: '2010-2019' }));
  assert.ok(fitsFilters(bare, { score: 'unrated' }) && !fitsFilters(e, { score: 'unrated' }));
});

test('time spent', () => {
  const t = (extra) => timeSpent(entry('A', null, extra));
  assert.equal(t({ total: 12, each: 24 }), 288);
  assert.equal(t({ total: 12, each: 24, progress: 5, status: 'doing' }), 120);
  assert.equal(t({ total: 12, each: 24, status: 'want' }), 0);
  assert.equal(t({ total: 12 }), null); // episode length not known
  assert.equal(t({ format: 'Movie', minutes: 107, total: 1 }), 107);
  assert.equal(t({ kind: 'tv', total: null, out: 10, each: 60 }), 600);
  assert.equal(t({ kind: 'manga', format: 'Manga', total: 100 }), 500);
  assert.equal(t({ kind: 'book', pages: 400 }), 500);
  assert.equal(t({ kind: 'book', pages: 400, status: 'doing' }), 0);
  const s = timeStats([entry('A', 8, { total: 12, each: 10 }), entry('B', 8, { kind: 'book', pages: 80 }), entry('C', 8, { kind: 'movie' })]);
  assert.deepEqual([s.watched, s.read, s.unknown], [120, 100, 1]);
  assert.deepEqual([45, 1860, 17520].map(longTime), ['45 min', '31 h', '12 days 4 h']);
  assert.equal(pagesFrom('| pages             = 412 (first edition)<ref>'), 412);
  assert.equal(pagesFrom('| pages = \n| isbn = 9780441013593'), null);
});

test('release years', () => {
  assert.deepEqual(yearRange('2012'), [2012, 2012]);
  assert.deepEqual(yearRange('2010-2019'), [2010, 2019]);
  assert.equal(yearRange(''), null);
  const list = [
    entry('A', 8, { year: 2012 }), entry('B', 8, { year: 2012 }), entry('C', 8, { year: 2024, kind: 'book' }),
    entry('D', 8, { year: null }), entry('E', null, { status: 'want', year: 2020 }),
  ];
  const all = yearStats(list);
  assert.deepEqual(all.years, [{ year: 2024, count: 1 }, { year: 2012, count: 2 }]);
  assert.deepEqual([all.top, all.unknown], [{ year: 2010, count: 2 }, 1]);
  assert.deepEqual(yearStats(list, 'book').years, [{ year: 2024, count: 1 }]);
  assert.equal(yearStats([]).top, null);
});

test('stats count finished titles only', () => {
  const s = stats([
    entry('A', 8, { genres: ['Drama', 'Action'] }), entry('B', 6, { genres: ['Drama'] }),
    entry('C', null, { genres: ['Drama'] }), entry('D', 1, { status: 'doing', genres: ['Horror'] }),
  ]);
  assert.deepEqual([s.finished, s.rated, s.average], [3, 2, 7]);
  assert.deepEqual(s.genres, [{ name: 'Drama', count: 3, average: 7 }, { name: 'Action', count: 1, average: 8 }]);
  assert.deepEqual(s.ratings, [0, 0, 0, 0, 0, 1, 0, 1, 0, 0]);
  assert.equal(stats([]).average, null);
});

test('progress reads naturally and stays in range', () => {
  const e = (extra) => ({ kind: 'anime', progress: 5, ...extra });
  assert.equal(progressText(e({ total: 24 })), 'Episode 5 of 24');
  assert.equal(progressText(e({ total: 24, progress: 0 })), 'Not started, 24 episodes');
  assert.equal(progressText(e({ out: 1180 })), 'Episode 5, 1180 out so far');
  assert.equal(progressText(e({ kind: 'manga' })), 'Chapter 5');
  assert.equal(progressText(e({ kind: 'movie' })), 'In progress');
  const tv = (progress) => progressText({ kind: 'tv', progress, total: 20, seasons: [7, 13] });
  assert.equal(tv(7), 'Episode 7 (season 1, episode 7) of 20');
  assert.equal(tv(8), 'Episode 8 (season 2, episode 1) of 20');
});

test('release dates sort oldest first, with unknown dates last', () => {
  const dates = [{ year: null }, { year: 2023 }, { year: 2023, month: 7, day: 6 }, { year: 2020, month: 10, day: 3 }, { year: 2023, month: 10 }];
  assert.deepEqual(dates.map(releaseKey).sort(), ['2020-10-03', '2023-07-06', '2023-10-99', '2023-99-99', '9999-99-99']);
});

test('film running times are read from the infobox', () => {
  const box = (v) => `{{Infobox film\n| name = X\n| runtime        = ${v}\n| country = Y\n}}`;
  assert.equal(runtimeFrom(box('169 minutes<ref>{{cite web|title=99 minutes}}</ref>')), 169);
  assert.equal(runtimeFrom(box(`88 minutes<!-- 87:30 --><ref name=a>{{cite web|title=${'x'.repeat(500)}\n| year = 1994}}</ref><ref name=b />`)), 88);
  assert.equal(runtimeFrom(box('2 hours 4 minutes')), 124);
  assert.equal(runtimeFrom(box('{{duration|h=2|m=22}}')), 142);
  assert.equal(runtimeFrom(box('{{plainlist|\n* 117 minutes (theatrical)\n* 130 minutes\n}}')), 117);
  assert.equal(runtimeFrom(box('')), null);
  assert.equal(runtimeFrom('{{Infobox film}}'), null);
  assert.deepEqual([169, 120, 45].map(duration), ['2 h 49 min', '2 h', '45 min']);
});

test('watch next follows the last part begun and skips extras', () => {
  const parts = [item('1'), item('OVA', { extra: true }), item('2'), item('3')];
  const next = (seen, after) => nextPart(parts, (p) => seen[p.id], after)?.id;
  assert.equal(next({}), '1');
  assert.equal(next({ 1: 'done' }), '2');
  assert.equal(next({ 1: 'doing' }), '2');
  assert.equal(next({ 1: 'done', 2: 'want' }), '2');
  assert.equal(next({ 1: 'done', 2: 'no' }), '3');
  assert.equal(next({ 2: 'done' }), '3'); // an earlier part skipped on purpose is not nagged about
  assert.equal(next({ 3: 'done' }), undefined);
  assert.equal(next({}, 0), '2');
});

test('entries of one set are bundled, the rest stay single', () => {
  const set = { id: 's' };
  const groups = bundle([item('A'), item('X'), item('B')], (e) => (e.id === 'X' ? undefined : set));
  assert.deepEqual(groups.map((g) => g.entries.map((e) => e.id)), [['A', 'B'], ['X']]);
});

test('episode numbers map to seasons', () => {
  assert.deepEqual(seasonAt([7, 13], 8), { season: 2, episode: 1 });
  assert.equal(seasonAt([7, 13], 21), null);
});

test('a full release date beats a bare year', () => {
  assert.equal(releaseDate(['2003-01-01', '2003-11-05']), '2003-11-05');
  assert.equal(releaseDate(['2004-02-01', '2003-01-01']), '2003-99-99');
  assert.equal(releaseDate([]), '9999-99-99');
});

test('backups round-trip and bad data is rejected or cleaned', () => {
  const [back] = readBackup(writeBackup([entry('A', 9, { cover: 'https://x/y.jpg' })]));
  assert.equal(back.rating, 9);
  const [kept] = readBackup(writeBackup([entry('T', null, { kind: 'tv', status: 'doing', progress: 8, total: 20, out: 20, seasons: [7, 13] })]));
  assert.deepEqual([kept.progress, kept.total, kept.seasons], [8, 20, [7, 13]]);
  assert.equal(back.cover, 'https://x/y.jpg');
  assert.throws(() => readBackup('nope'));
  assert.throws(() => readBackup('{"entries":[]}'));
  const [dirty] = readBackup(writeBackup([entry('A', 99, { url: 'javascript:alert(1)' }), { junk: true }]));
  assert.equal(dirty.rating, null);
  assert.equal(dirty.url, '');
});

const volume = (n, year, chapters, title = '') => `{{Graphic novel list
| VolumeNumber = ${n}
| OriginalRelDate = March 3, ${year}<ref name="a">{{cite web|title=x}}</ref>
| ChapterList =
${chapters}
| LicensedTitle = ${title}
}}`;

test('manga volumes are read from the ways Wikipedia writes them', () => {
  const text = [
    volume(1, 2000, '{{Numbered list|start=1\n|{{nihongo|"Start"|始|{{nowrap|Hajime}}}}\n|"[[Moon|The Moon]]"\n}}', 'First'),
    volume(2, 2001, '* 003–004. {{Nihongo|"Two Parts (1–2)"|二}}\n* 4.5. "Half"\n* Bonus. "Extra"'),
    volume(3, 2002, '#<li value="5">{{nihongo-s|"Five"|五}}</li>\n#"Six"'),
  ].join('\n') + '\n==Not in volumes==\n* 7. "Seven"\n* 2019. "Not a chapter"';
  const volumes = volumesFrom(text, { year: 1999 });
  assert.deepEqual(volumes.map((v) => [v.name, v.title, v.names]), [
    ['Volume 1', 'First', { 1: 'Start', 2: 'The Moon' }],
    ['Volume 2', '', { 3: 'Two Parts (1–2)', 4: 'Two Parts (1–2)' }],
    ['Volume 3', '', { 5: 'Five', 6: 'Six' }],
    ['Newest chapters', 'not in a volume yet', { 7: 'Seven' }],
  ]);
});

test('a sequel or a list that does not fit gets no names', () => {
  const both = volume(1, 2001, '* 1. "Old"') + volume(1, 2014, '* 1. "New"');
  assert.equal(volumesFrom(both, { year: 2014 })[0].names[1], 'New');
  assert.deepEqual(volumesFrom(both, { year: 1980 }), []);
  assert.deepEqual(volumesFrom(volume(1, 2001, '* 1. "One"'), { year: 2001, total: 90 }), []);
  assert.deepEqual(volumesFrom(volume(1, 2001, '* "A"\n* "B"'), { year: 2001, total: 3 }), []);
  assert.deepEqual(volumesFrom(volume(1, 2001, '* "A"\n* "B"'), { year: 2001, total: 2 })[0].names, { 1: 'A', 2: 'B' });
});

test('chapters outside the known volumes still get a group', () => {
  const groups = partGroups([{ name: 'Volume 1', from: 3, to: 5 }], 40, 'Chapter');
  assert.deepEqual(groups.map((g) => [g.name, g.from, g.to]), [['Chapters 1 to 2', 1, 2], ['Volume 1', 3, 5], ['Chapters 6 to 30', 6, 30], ['Chapters 31 to 40', 31, 40]]);
  assert.equal(partGroups([{ name: 'Volume 1', from: 1, to: 5 }], null, 'Chapter').length, 1);
  assert.equal(partGroups([], 12, 'Episode')[0].name, 'All episodes');
});

test('completion compares finished with unfinished titles per format', () => {
  const e = (kind, status) => ({ kind, status });
  assert.deepEqual(completion([e('anime', 'done'), e('anime', 'done'), e('anime', 'doing'), e('anime', 'want'), e('book', 'doing'), e('tv', 'want'), e('movie', 'no')]),
    [{ kind: 'anime', done: 2, left: 1 }, { kind: 'book', done: 0, left: 1 }]);
});
