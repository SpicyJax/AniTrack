// The two cats that play on top of the search box. Tapping one makes it sit up and react.
// Drawn like an inked comic, 150 by 80: black outlines, fur that breaks the edge, flat colour and one flat shadow.

const INK = '#1f1a1d';
const COATS = {
  tabby: { fur: '#c39363', mark: '#6a4a33', pale: '#f8ead4', paw: '#f8ead4', lid: '#c39363', iris: '#d3cf6a', nose: '#d0604a' },
  ginger: { fur: '#fffdf8', mark: '#f2a058', pale: '#fffdf8', paw: '#fffdf8', lid: '#f2a058', iris: '#9fd0d2', nose: '#dc5a41' },
};

/* ---------- Pen and brush ---------- */

const round = (n) => Math.round(n * 100) / 100;
const line = (pts) => `M${pts.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}`;
const flip = ([x, y, h]) => [150 - x, y, h];
const pair = (half) => `${half}<g transform="matrix(-1 0 0 1 150 0)">${half}</g>`; // the other side, mirrored

// A smooth curve through the points, as evenly spaced steps. A third number on a point is carried along.
function curve(pts, step = .5) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[i - 1] || pts[i], pts[i], pts[i + 1], pts[i + 2] || pts[i + 1]];
    const n = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const mix = (j) => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([mix(0), mix(1), (b[2] || 0) + ((c[2] || 0) - (b[2] || 0)) * t]);
    }
  }
  out.push(pts.at(-1));
  return out;
}
const across = (c, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; };

// An edge with tufts lying along it; the third number on a point is how far they stick out.
// They stand to the left of the way it runs, or to the right with `side` -1.
function fur(pts, side = 1) {
  const c = curve(pts), out = [];
  for (let i = 0, k = 0; i < c.length; k++) {
    const wild = Math.abs(Math.sin(k * 12.9 + pts[0][0])); // the same every time, but uneven
    const h = (c[i][2] || 0) * (.6 + .7 * wild);
    out.push(c[i]);
    if (h < .15) { i++; continue; }
    if (wild < .3) { for (const rest = i + 5; ++i < rest && i < c.length;) out.push(c[i]); continue; } // a smooth stretch here and there
    const long = 6 + Math.round(wild * 6), tip = Math.min(c.length - 1, i + long), mid = Math.min(c.length - 1, i + (long >> 1));
    const [mx, my] = across(c, mid), [tx, ty] = across(c, tip);
    out.push([c[mid][0] + mx * h * .3 * side, c[mid][1] + my * h * .3 * side], [c[tip][0] + tx * h * side, c[tip][1] + ty * h * side]);
    i += Math.max(1, long - 2);
  }
  return out;
}
const closed = (...edges) => `${line(edges.flat())}Z`;
const even = (pts) => { const right = fur(pts); return closed(right, right.map(flip).reverse()); }; // from its right edge, top to bottom
const blob = (pts) => closed(fur([...pts, pts[0]]));

// A limb or tail along a line; the third number is its thickness.
function limb(pts, tuft = 0) {
  const c = curve(pts), end = c.at(-1), before = c.at(-3), turn = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const edge = (s) => fur(c.filter((_, i) => i % 3 === 0 || i === c.length - 1).map((p, i, all) => { const [x, y] = across(all, i); return [p[0] + x * s * p[2] / 2, p[1] + y * s * p[2] / 2, i > 1 && i < all.length - 3 ? tuft : 0]; }), s);
  const cap = Array.from({ length: 9 }, (_, i) => { const a = turn - Math.PI / 2 + Math.PI * (i + 1) / 10; return [end[0] + Math.cos(a) * end[2] / 2, end[1] + Math.sin(a) * end[2] / 2]; });
  return closed(edge(1), cap, edge(-1).reverse());
}

// The same as a part, left open where it joins the body.
const joined = (pts, tuft, colour, inside) => { const d = limb(pts, tuft); return part(d, colour, inside, .95, d.slice(0, -1)); };

// A brush stroke: thin at both ends, or only at its far end.
function ink(pts, width = 1, colour = INK, both = true) {
  const c = curve(pts), half = (i) => { const t = i / (c.length - 1); return width / 2 * (both ? Math.sin(Math.PI * (.08 + .84 * t)) ** .7 : 1 - t * .85); };
  const edge = (s) => c.map((p, i) => { const [x, y] = across(c, i); return [p[0] + x * s * half(i), p[1] + y * s * half(i)]; });
  return `<path d="${closed(edge(1), edge(-1).reverse())}" fill="${colour}"/>`;
}
const flat = (d, colour) => `<path d="${d}" fill="${colour}"/>`;
const shade = (d) => `<path d="${d}" fill="#4a3350" opacity=".15"/>`;
const oval = (x, y, rx, ry) => `M${round(x - rx)} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;

// Colour, then what is painted on it and kept inside it, then the outline.
let parts = 0;
function part(d, colour, inside = '', width = .95, edge = d) {
  const id = `cat-part-${parts++}`;
  return `<clipPath id="${id}"><path d="${d}"/></clipPath>${flat(d, colour)}<g clip-path="url(#${id})">${inside}</g><path d="${edge}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="miter" stroke-miterlimit="3"/>`;
}

/* ---------- The cats ---------- */

const paw = (id, x, y = 75.6, rx = 4.8, ry = 2.9) => part(oval(x, y, rx, ry), COATS[id].paw, shade(`M${x - rx} ${y + 1.5}h${rx * 2}v3h${-rx * 2}Z`), 1.1) + ink([[x - 1.6, y + .3], [x - 1.8, y + 2.4]], .8) + ink([[x + 1.6, y + .3], [x + 1.8, y + 2.4]], .8);
const yarn = (x, y, r) => part(oval(x, y, r, r), '#e8674a', shade(`M${x - r} ${y + r}Q${x + r * .6} ${y + r * .7} ${x + r * .7} ${y - r}H${x + r * 2}V${y + r * 2}Z`), 1.2)
  + ink([[x - r * .8, y - r * .2], [x, y - r * .6], [x + r * .75, y - r * .3]], .9) + ink([[x - r * .85, y + r * .35], [x, y - r * .05], [x + r * .85, y + r * .25]], .9) + ink([[x - r * .2, y - r * .85], [x - r * .5, y], [x - r * .15, y + r * .85]], .9);

const BOTH_EYES = [66, 84];
// `look` turns the gaze: -1 left, 1 right. `wide` opens the eyes.
function eye(id, x, look = 0, wide = 1) {
  const s = x < 75 ? 1 : -1; // outer corner side
  const almond = `M${x - 4.4 * s} 32.5Q${x - 1.5 * s} ${33 - 5 * wide} ${x + 3 * s} ${32 - 1.8 * wide}Q${x + 5 * s} 33 ${x + 4 * s} 35.6Q${x - 1 * s} ${34 + 4.6 * wide} ${x - 4.4 * s} 32.5Z`;
  return part(almond, COATS[id].iris, flat(oval(x + look * 1.4, 33.6, 2 * wide, 3.6 * wide), INK) + flat(oval(x + look * 1.4 + 1.1, 32, 1, 1.1), '#fff'), .8)
    + ink([[x - 5.4 * s, 33], [x - 2.5 * s, 33.2 - 3.4 * wide], [x + 2 * s, 32.4 - 2.4 * wide], [x + 4.8 * s, 34]], 1.7);
}
const eyes = (id, look, wide) => BOTH_EYES.map((x) => eye(id, x, look, wide)).join('');
const lids = (id) => `<g class="cat-lid">${BOTH_EYES.map((x) => flat(oval(x, 33.4, 5.4, 5), COATS[id].lid)).join('')}</g>`;
const shut = (up) => pair(ink(up ? [[60.8, 35], [65.5, 31.8], [70.8, 34.2]] : [[60.8, 32.4], [65.5, 35.6], [70.8, 33.4]], 1.6));
const smile = () => ink([[75, 42], [75, 44]], 1) + pair(ink([[75, 43.8], [73.2, 45.7], [70, 45]], 1.2));

const FACE = [[75, 17.3], [82, 17.8, .3], [89, 21.2, .4], [94, 28, .5], [95.8, 35, 1], [92.8, 42.5, 1.4], [85.5, 47.8, 1], [75, 49.8]];
const HEAD = even(FACE);
const COAT = {
  tabby: flat(blob([[75, 36.5, .4], [83, 40, .6], [86, 46, .6], [80, 52, 0], [70, 52, 0], [64, 46, .6], [67, 40, .6]]), COATS.tabby.pale)
    + ink([[75, 16], [75, 25.5]], 2.6, COATS.tabby.mark, false) + pair(ink([[69.5, 16.5], [70.6, 24]], 2.4, COATS.tabby.mark, false) + ink([[53, 33], [59.5, 34.5]], 2, COATS.tabby.mark, false) + ink([[53.5, 38.5], [59.5, 38.8]], 2, COATS.tabby.mark, false)),
  ginger: flat(blob([[74, 15], [73.2, 24, .4], [71.8, 32, .6], [68, 38.5, .8], [60, 41.5, .8], [50, 42], [50, 14]]), COATS.ginger.mark) + flat(blob([[76, 15], [100, 14], [100, 38], [91, 39.5, .8], [82, 38.5, .8], [78.2, 32, .6], [76.8, 24, .4]]), COATS.ginger.mark)
    + ink([[56, 27], [61, 25.5]], 2, '#dc7c36', false) + ink([[94, 27], [89, 25.5]], 2, '#dc7c36', false),
};

// `lift` tips the face up, chin out.
function head(id, face, lift = 0) {
  const c = COATS[id];
  const ear = `<g class="cat-ear">${part('M55.8 30Q53.5 18.5 55.8 8.5Q64.5 11.5 71.5 19.5Z', id === 'tabby' ? c.fur : c.mark, flat('M58.5 26Q56.5 18.5 58.2 12.5Q64 14.8 67.5 20Z', '#f2a79c') + ink([[60, 23], [60.5, 14]], 1) + ink([[62.5, 22], [62, 16.5]], .9) + ink([[65.5, 20.5], [63.8, 16.5]], .8))}</g>`;
  return `${pair(ear)}${part(HEAD, c.fur, COAT[id] + shade('M52 43Q64 48.5 76 47.5Q90 46 98 34V54H52Z'))}
    ${pair(ink([[57.5, 43], [60, 45.5]], .9) + ink([[60, 41.8], [62, 44]], .8))}
    ${pair(ink([[63, 27.5], [61, 22], [57.5, 17]], .55, INK, false) + ink([[65.5, 27], [65, 21.5], [63, 16]], .55, INK, false))}
    <g transform="translate(0 ${-lift})">${face}
    ${part('M72.2 38.8Q75 37.6 77.8 38.8Q77.3 41.3 75 42.2Q72.7 41.3 72.2 38.8Z', c.nose, '', .8)}
    ${pair(ink([[66, 42], [56, 39], [43, 38.5]], .8, INK, false) + ink([[66, 43.5], [55, 43], [42.5, 45]], .8, INK, false) + ink([[66.5, 45], [57, 47], [47, 51.5]], .8, INK, false))}</g>`;
}

const set = (x, y, size, drawing) => `<g transform="translate(${x} ${y}) scale(${size}) translate(-75 -49)">${drawing}</g>`; // the chin goes at x, y

const TAIL_MARKS = (id, bands) => bands.map(([a, b]) => ink([a, b], id === 'tabby' ? 3.2 : 3.6, id === 'tabby' ? COATS.tabby.mark : '#dc7c36')).join('');
const tail = (id, pts, bands) => part(limb(pts, .9), id === 'tabby' ? COATS.tabby.fur : COATS.ginger.mark, TAIL_MARKS(id, bands));

const lying = () => `${part(closed(fur([[92, 50], [78, 45, .5], [64, 41.5, .9], [50, 40.5, 1], [37, 43, 1.1], [27, 51, 1.2], [22, 62, 1.2], [22.5, 72, .9], [25, 77.5]], -1), [[90, 77.5], [95, 68]]), COATS.tabby.fur,
      shade('M20 74Q50 66 70 71Q84 73 98 64V80H20Z') + ink([[36, 40], [34, 48], [36, 55]], 3.4, COATS.tabby.mark, false) + ink([[44, 38], [42, 48], [44.5, 57]], 3.4, COATS.tabby.mark, false) + ink([[53, 38], [51, 47], [53, 56]], 3.2, COATS.tabby.mark, false) + ink([[62, 39], [60.5, 47], [62, 54]], 3, COATS.tabby.mark, false) + ink([[70.5, 41], [69.5, 47], [71, 53]], 2.8, COATS.tabby.mark, false))}
    ${ink([[33, 74], [31.5, 66], [38, 59.5], [47, 60], [54, 66.5], [56, 74]], 1.4)}${ink([[36, 66], [41, 68]], 2.2, COATS.tabby.mark, false)}${ink([[35, 71], [40, 72]], 2.2, COATS.tabby.mark, false)}
    ${joined([[43, 75.2, 5], [58, 75.2, 5.4]], 0, COATS.tabby.paw, '')}${ink([[58, 75], [60.5, 75]], .8)}`;

const PLAYING = {
  tabby: () => `<g class="tabby-tail">${tail('tabby', [[32, 72, 7], [20, 70, 7.5], [11, 60, 8], [10, 48, 8], [15, 37, 6]], [[[21, 65], [18, 76]], [[14, 61], [5, 67]], [[15, 52], [4, 53]], [[17, 43], [7, 41]]])}</g>
    ${lying()}
    ${joined([[84, 58, 8], [85.5, 68, 7], [86, 74, 6.5]], .3, COATS.tabby.fur, shade('M85 56h8v22h-8Z') + ink([[80, 65], [90, 65.5]], 2, COATS.tabby.mark))}${paw('tabby', 87.5)}
    <g class="tabby-arm">${joined([[82, 59, 8], [93, 64, 7.2], [109, 69.3, 7]], .2, COATS.tabby.fur, flat('M103 58L100 76H116V58Z', COATS.tabby.paw) + ink([[90, 57], [87.5, 68]], 2, COATS.tabby.mark) + ink([[96, 59.5], [93.5, 70]], 2, COATS.tabby.mark))}${ink([[109.5, 68], [112, 68.9]], .8)}${ink([[108.7, 70.7], [111, 71.5]], .8)}</g>
    <g class="tabby-head">${set(97, 53.5, .9, head('tabby', eyes('tabby', .9, 1.05) + lids('tabby') + smile()))}</g>
    <g class="tabby-ball">${ink([[128, 76.5], [134, 77.6], [140, 76.2], [147, 77.2]], 1.3, '#e8674a')}<g class="tabby-spin">${yarn(123, 70.3, 7)}</g></g>`,
  ginger: () => `${part('M33 18h13.5v56h-13.5Z', '#e5bf8a', shade('M41.5 17h6v58h-6Z') + [24, 29, 34, 39, 44, 49, 54, 59, 64, 69].map((y) => ink([[32, y + 1], [40, y + .6], [47.5, y - 1]], 1)).join(''))}
    ${part('M14 72.5H66Q69 72.5 69 75Q69 77.5 66 77.5H14Q11 77.5 11 75Q11 72.5 14 72.5Z', '#8d9a8a', shade('M10 75.5h60v3h-60Z'))}${part('M17 11H63Q66.5 11 66.5 15Q66.5 19 63 19H17Q13.5 19 13.5 15Q13.5 11 17 11Z', '#8d9a8a', shade('M12 15.5h56v4h-56Z'))}
    <g class="ginger-pom">${ink([[62, 19], [62.3, 32], [62, 46]], 1.2)}${yarn(62, 51.5, 6.5)}</g>
    <g class="ginger-tail">${tail('ginger', [[119, 73, 7], [130, 75, 7.5], [140, 70, 8], [144, 60, 7.5], [141, 51, 5.5]], [[[128, 69], [129, 81]], [[135, 67], [140, 78]], [[138, 62], [150, 67]], [[137, 55], [149, 55]]])}</g>
    ${part(closed(fur([[107, 36], [115, 43, .8], [124.5, 55, 1.2], [130.5, 68, 1.2], [130, 74, .8], [128, 77.5]]), fur([[97, 38], [94.8, 52, .8], [94.5, 65, .9], [96, 74, .5], [96.5, 77.5]], -1).reverse()), COATS.ginger.fur,
      flat(blob([[107, 34], [110.5, 48, .8], [116, 58, 1], [117, 66, 1], [124, 72, 1], [136, 74], [136, 34]]), COATS.ginger.mark) + ink([[124, 53], [118, 55]], 2.6, '#dc7c36', false) + ink([[131, 64], [124, 64.5]], 2.6, '#dc7c36', false) + shade('M92 58Q100 74 134 72V80H92Z'))}
    ${ink([[109, 74], [108.5, 67], [114, 61.5], [121, 63.5]], 1.4)}${joined([[111, 75.2, 5], [124, 75.2, 5.4]], 0, COATS.ginger.paw, '')}
    ${ink([[104.5, 60], [103.5, 67], [103.5, 73]], 1.2)}${paw('ginger', 99.5)}${ink([[103, 53], [105, 57]], .9)}${ink([[106, 51], [107.5, 55]], .8)}
    <g class="ginger-arm">${joined([[101, 57, 8], [92, 56.5, 7.2], [79, 55.3, 7]], .2, COATS.ginger.fur, shade('M76 57.5L104 59V64H76Z'))}${ink([[79, 54], [76.3, 53.9]], .8)}${ink([[79, 56.6], [76.5, 56.6]], .8)}</g>
    <g class="ginger-head">${set(101, 43, .86, head('ginger', eyes('ginger', -.9, 1.05) + lids('ginger') + smile()))}</g>`,
};

const heart = (x, y, n) => `<g class="cat-float f${n}">${part(`M${x} ${y}c-2-4-7-2-5 2l5 5 5-5c2-4-3-6-5-2Z`, '#e8607a', '', 1)}</g>`;
const blush = pair(ink([[58, 40.5], [59.5, 38.5]], .9, '#d9513c') + ink([[60.3, 41], [61.8, 39]], .9, '#d9513c') + ink([[62.6, 41.3], [64.1, 39.3]], .9, '#d9513c'));

// `face` goes on the head and moves with it; `extra` stays around the cat.
const MOODS = {
  curious: { says: 'looks curious', face: (id) => eyes(id, .6, 1.2) + ink([[75, 42], [75, 44.5]], 1) + flat(oval(75, 45.8, 1.2, 1.5), INK), extra: () => '<path class="cat-float f1" d="M106 16q0-6 5.5-6t5.5 5q0 3.5-5.5 5.5v3M111.5 28.5v.2" stroke="#f4b936" stroke-width="3"/>' },
  playful: {
    says: 'wants to play',
    face: (id) => `${eye(id, 66, .8, 1.1)}${ink([[79.2, 34.2], [84.5, 31.5], [89.2, 35]], 1.6)}${part('M72.6 44.8Q75 52 77.4 44.8Z', '#e8708a', '', .9)}${smile()}`,
    extra: (id) => `<g class="cat-wave">${joined([[84.5, 56, 8.5], [96, 52, 7.5], [106.5, 42.5, 7]], .3, COATS[id].fur, flat('M96 43.5L108 55.5L118 38L104 31Z', COATS[id].paw))}${ink([[106, 41], [107.3, 39.2]], .8)}${ink([[108.3, 42.8], [110, 41.5]], .8)}</g>
      <g class="cat-toss">${yarn(119, 28, 6.5)}</g>`,
  },
  sweet: { says: 'is being sweet', lift: 3.5, face: () => shut(true) + blush + smile(), extra: () => heart(112, 20, 1) + heart(38, 24, 2) + heart(122, 36, 3) },
  sulky: {
    says: 'is sulking',
    face: (id) => `${eyes(id, -1, .85)}${pair(flat('M59 24L72.5 29V33.5L59 30Z', COATS[id].lid) + ink([[59.5, 29.5], [66, 31.3], [72.3, 34]], 2, INK))}${ink([[75, 42], [75, 44]], 1)}${ink([[70.5, 47], [75, 44.3], [79.5, 47]], 1.3)}`,
    extra: () => `<g class="cat-float f1">${ink([[106, 24], [111, 20], [117, 23]], 2.8, '#a3adb5')}${ink([[108, 31], [112.5, 28.5], [117, 31]], 2.8, '#a3adb5')}</g>`,
  },
  sleepy: { says: 'is getting sleepy', face: () => shut(false) + ink([[75, 42], [75, 44]], 1) + part(oval(75, 46, 2.2, 2.3), '#b5473c', '', .8), extra: () => '<path class="cat-float f1" d="M106 26h6l-6 7h6" stroke="#8fa9d8" stroke-width="2.2"/><path class="cat-float f2" d="M117 12h8l-8 9h8" stroke="#8fa9d8" stroke-width="2.6"/>' },
};

const SEAT = even([[81, 34], [85.5, 41, .8], [89.5, 50, 1.3], [94.5, 60, 1.5], [98, 69, 1.5], [98.5, 74, .9], [96.5, 77.5]]);
const SEAT_COAT = {
  tabby: flat(blob([[66, 34], [84, 34], [83.5, 46, .9], [81, 56, .9], [75, 63, .6], [69, 56, .9], [66.5, 46, .9]]), COATS.tabby.pale) + pair(ink([[56, 51], [63, 53]], 2.8, COATS.tabby.mark, false) + ink([[52, 60], [59.5, 61.5]], 2.8, COATS.tabby.mark, false) + ink([[49, 68.5], [56, 69.5]], 2.6, COATS.tabby.mark, false)),
  ginger: flat(blob([[46, 32], [67, 32], [65.5, 43, .8], [62, 52, 1], [61, 60, 1], [56, 68, 1], [44, 73]]), COATS.ginger.mark) + flat(blob([[86, 34], [104, 40], [104, 65], [96.5, 63, .9], [91, 55, 1], [87.5, 45, .8]]), COATS.ginger.mark) + ink([[55.5, 51], [61, 52.5]], 2.6, '#dc7c36', false) + ink([[52, 59.5], [58, 60.5]], 2.6, '#dc7c36', false),
};
function sitting(id, mood) {
  const waves = mood === 'playful'; // the front paw on the right is up in the air, so not on the ground too
  const leg = ink([[65.3, 51], [66.5, 62], [66.6, 72.5]], 1);
  return `<g class="cat-sit ${mood}">
    <g class="cat-tail">${tail(id, [[93, 73, 7], [104, 75, 7.5], [113, 70, 8], [116, 60, 7.5], [112, 50.5, 5.5]], [[[102, 69], [102.5, 81]], [[108, 67], [113, 78]], [[110, 62], [122, 66]], [[108.5, 54], [120.5, 54]]])}</g>
    ${part(SEAT, COATS[id].fur, SEAT_COAT[id] + shade('M58 40Q75 53 92 39L93 54Q84 64 87 78H102V32H48Z'))}
    ${pair(ink([[56.5, 60.5], [62, 65], [63.2, 73]], 1.1))}${waves ? leg + ink([[75.5, 55], [74.3, 64], [73.8, 73]], 1.1) : pair(leg) + flat('M75 57Q76.5 67 76.8 77.5H73.2Q73.5 67 75 57Z', INK)}
    ${ink([[71, 48], [72, 51.5]], .8)}${ink([[75.5, 49.5], [75.3, 53]], .8)}${ink([[79.5, 47.5], [78.5, 51]], .7)}
    ${paw(id, 58.5, 75.8, 4.6, 2.5)}${paw(id, 91.5, 75.8, 4.6, 2.5)}${paw(id, 70)}${waves ? '' : paw(id, 80)}
    <g class="cat-face">${set(75, 43, .86, head(id, MOODS[mood].face(id), MOODS[mood].lift))}</g>${MOODS[mood].extra(id)}</g>`;
}

export { INK, COATS, curve, line, part, joined, limb, ink, shade, oval, tail, head, set, shut, lying, sitting }; // tools/build-icons.mjs draws the app icon with these

// The present that holds a surprise, 64 by 64, in the app's own colours. style.css lifts the lid.
export function gift() {
  const paper = 'var(--accent)', ribbon = '#fbeed2';
  const loop = part(line(curve([[32, 19], [25, 8], [15, 5], [12, 12], [19, 18], [32, 19]])) + 'Z', ribbon, shade('M32 19L20 11L12 13L19 19Z'), 1.6);
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">
    ${part('M10 30L54 30L52.5 59L11.5 59Z', paper, `${flat('M27 28H37V61H27Z', ribbon)}${shade('M8 28H56V35H8Z')}${shade('M44 28H56V61H42Z')}`, 1.6)}
    <g class="gift-lid">${loop}<g transform="matrix(-1 0 0 1 64 0)">${loop}</g>
      ${part('M6.5 19.5L57.5 19L58 31L6 31Z', paper, `${flat('M26.5 17H37.5V33H26.5Z', ribbon)}${shade('M46 17H60V33H45Z')}`, 1.6)}
      ${part(oval(32, 18.5, 4.2, 3.6), ribbon, '', 1.6)}</g></g></svg>`;
}

// A tap makes it sit up in a random mood, with a present beside it: Surprise me.
// Another tap, or a while alone, and it goes back to its ball.
export function playfulCat(surpriseMe) {
  const id = Math.random() < .5 ? 'tabby' : 'ginger';
  const box = document.createElement('div');
  box.className = 'cat';
  const pet = document.createElement('button');
  pet.className = 'pet';
  pet.setAttribute('aria-label', 'Pet the cat');
  const offer = document.createElement('button');
  offer.className = 'offer';
  offer.setAttribute('aria-label', 'Surprise me');
  offer.innerHTML = gift();
  offer.hidden = true;
  const says = document.createElement('span');
  says.className = 'unseen';
  says.setAttribute('role', 'status');
  box.append(pet, says, offer);

  const draw = (inside) => { pet.innerHTML = `<svg viewBox="0 0 150 80" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round">${inside}</g></svg>`; };
  let last, timer;
  const play = () => { clearTimeout(timer); offer.hidden = true; says.textContent = ''; draw(PLAYING[id]()); };
  pet.onclick = () => {
    if (!offer.hidden) return play();
    const moods = Object.keys(MOODS).filter((m) => m !== last);
    last = moods[Math.floor(Math.random() * moods.length)];
    draw(sitting(id, last));
    says.textContent = `The cat ${MOODS[last].says}`;
    offer.hidden = false;
    timer = setTimeout(play, 12000);
  };
  offer.onclick = () => { play(); surpriseMe(); };
  play();
  return box;
}
