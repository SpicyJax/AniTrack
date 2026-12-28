// Draws the app icon, a torii gate with the two cats, into the three PNGs the app uses.
// Run with: node tools/build-icons.mjs   It needs the Edge that comes with Windows.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { INK, COATS, part, joined, ink, tail, head, set, shut, lying, sitting, oval } from '../cats.js';

const RED = '#df4f33', DARK = '#3a2b30';
const block = (d, colour, inside) => part(d, colour, inside, 5);
const dim = (d) => `<path d="${d}" fill="#4a3350" opacity=".22"/>`;

// Phones may crop the icon to a circle, so everything that matters stays within 205 of the middle.
const gate = `
  ${block('M146 200H180L176 420H136Z', RED, dim('M166 190h20v240h-24Z'))}${block('M366 200H332L336 420H376Z', RED, dim('M354 190h20l10 240h-22Z'))}
  ${block('M132 398H178V421H130Z', DARK)}${block('M380 398H334V421H382Z', DARK)}
  ${block('M243 200H269V252H243Z', RED)}${block('M108 246H404V272H108Z', RED, dim('M100 262h312v14H100Z'))}
  ${block('M102 178Q256 206 410 178L404 208Q256 228 108 208Z', RED, dim('M100 182Q256 212 412 182V196Q256 222 100 196Z'))}
  ${block('M84 150Q256 184 428 150L420 183Q256 208 92 183Z', DARK, '<path d="M96 160Q256 192 416 160" stroke="#6b5058" stroke-width="5"/>')}`;

// Asleep on top, tail hanging over the beam; drawn facing right, then turned round.
const asleep = `
  ${tail('tabby', [[34, 70, 7], [22, 70, 7.5], [14, 77, 8], [14, 89, 7.5], [19, 98, 5.5]], [[[22, 64], [19, 76]], [[19, 78], [7, 76]], [[20, 86], [8, 88]], [[23, 92], [12, 97]]])}
  ${lying()}
  ${joined([[84, 74.8, 6], [108, 75, 6]], 0, COATS.tabby.fur, `<path d="M99 70h16v10H99Z" fill="${COATS.tabby.paw}"/>`)}${ink([[108, 73.8], [111, 73.8]], .8)}${ink([[108, 76.2], [111, 76.2]], .8)}
  ${set(93, 72, .95, head('tabby', shut(false) + ink([[75, 42], [75, 44], [72.500, 45.500]], 1.1)))}`;
const awake = sitting('ginger', 'sweet').replace(/<g class="cat-float[\s\S]*?<\/g><path[^>]*><\/g>/g, '');

const icon = `<svg viewBox="0 0 512 512" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <rect width="512" height="512" fill="#c9d6bd"/><path d="${oval(256, 262, 154, 154)}" fill="#f8eccb"/>
  <path d="M0 419H512V512H0Z" fill="#a9bd9f"/><path d="M0 419H512" stroke="${INK}" stroke-width="4"/>
  <path d="M96 444H214M240 460H372M150 474H190" stroke="#7f9678" stroke-width="5"/>
  ${gate}
  <g transform="translate(340 20) scale(-1.88 1.88)">${asleep}</g>
  <g transform="translate(160 261) scale(2.05)">${awake}</g></svg>`;
if (/cat-float/.test(icon)) throw new Error('the hearts are still on the icon');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const temp = mkdtempSync(join(tmpdir(), 'icons-'));
try {
  for (const size of [180, 192, 512]) {
    const page = join(temp, `${size}.html`);
    const png = fileURLToPath(new URL(`../icon-${size}.png`, import.meta.url));
    writeFileSync(page, `<!DOCTYPE html><style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon}`);
    execFileSync(EDGE, ['--headless', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--user-data-dir=${join(temp, 'profile')}`, `--window-size=${size},${size}`, `--screenshot=${png}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 30000 });
    // The PNG header holds the size at bytes 16 to 24.
    const file = readFileSync(png);
    if (file.readUInt32BE(16) !== size || file.readUInt32BE(20) !== size) throw new Error(`icon-${size}.png came out the wrong size`);
    console.log(`icon-${size}.png`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
