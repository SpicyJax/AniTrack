// Rebuilds tv.json, the popular-shows list behind Browse > TV.
// Run now and then: node tools/build-tv.mjs   (takes a few minutes)
// Data from TVmaze (https://www.tvmaze.com/api), licensed CC BY-SA 4.0.
import { writeFile } from 'node:fs/promises';
import { genresFrom } from '../core.js';

const KEEP = 2500;
const TYPES = ['Scripted', 'Animation', 'Reality', 'Documentary', 'Miniseries'];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function page(n) {
  for (let tries = 0; tries < 8; tries++) {
    const res = await fetch(`https://api.tvmaze.com/shows?page=${n}`).catch(() => null);
    if (res?.status === 404) return null; // past the last page
    if (res?.ok) return res.json();
    await wait(3000);
  }
  throw new Error(`TVmaze did not answer for page ${n}`);
}

const shows = [];
let done = false;
let next = 0;
async function worker() {
  while (!done) {
    const list = await page(next++);
    if (!list) done = true;
    else shows.push(...list.filter((s) => TYPES.includes(s.type) && !s.genres.includes('Anime') && s.image && s.premiered));
    await wait(1500); // TVmaze allows 20 requests per 10 seconds
  }
}
await Promise.all([1, 2, 3].map(worker));

const rows = shows
  .sort((a, b) => b.weight - a.weight || (b.rating.average ?? 0) - (a.rating.average ?? 0) || a.id - b.id)
  .slice(0, KEEP)
  .map((s) => [s.id, s.name, Number(s.premiered.slice(0, 4)), genresFrom(s.genres.join('. ')), s.rating.average, s.image.medium.split('/images/')[1]]);
await writeFile(new URL('../tv.json', import.meta.url), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(`${rows.length} shows kept of ${shows.length}`);
