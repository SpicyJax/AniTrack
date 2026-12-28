// The two cats that play on top of the search box. Tapping one makes it sit up and react.
// Both are drawn from the same head and body, 150 by 80, with their own coat on top.

const pair = (half) => `${half}<g transform="matrix(-1 0 0 1 150 0)">${half}</g>`; // the other side, mirrored
const strokes = (d, colour, width) => `<path d="${d}" stroke="${colour}" stroke-width="${width}"/>`;

const COATS = {
  tabby: {
    light: '#b08c5e', fur: '#8d6b45', dark: '#6b4e30', mark: '#33241a', ear: '#d99a8c', tuft: '#d9c4a0', iris: ['#e6e88a', '#9fae45'], line: '#2a1d14', nose: '#c9776c', leg: '#94714a', ring: '#33241a',
    face: `<path d="M75 23C72 29 71.500 34 72.500 38H77.500C78.500 34 78 29 75 23Z" fill="#b98a58" opacity=".8"/>
      ${pair(`<path d="M60 31.500C62 27 70 27.500 73 33.500C70 39.500 62.500 39 60 31.500Z" fill="#d8bf94"/>${strokes('M74.300 17.500v6.500M71 17.800q.2 4 1.600 7M67.300 18.800q.6 3.600 3 6M64 21q1 2.600 3 4.200', '#33241a', 1.500)}${strokes('M60 32.500q-2.500-.4-4 .8M59.500 36q-2 .2-3.300 1.800M61 39.500q-2.200.8-3.300 2.600', '#33241a', 1.300)}`)}
      <path d="M75 34.500C71.500 38 66 39.500 66 43.500C66 48 71 49.700 75 49.700C79 49.700 84 48 84 43.500C84 39.500 78.500 38 75 34.500Z" fill="#fffdf8"/>`,
    body: pair(strokes('M53.500 60q4 .4 6.500 3M52 65q4 .2 6.500 3M55.500 55.500q3.500.6 5.500 3M59.500 51.500q2.500 1 3.800 3', '#33241a', 1.900)),
    legs: pair(strokes('M66.300 63.500h6M66.300 67h6M66.500 70.300h6', '#33241a', 1.300)),
  },
  ginger: {
    light: '#ffffff', fur: '#f4eee5', dark: '#d8cbbb', mark: '#dd8a3e', ear: '#f0aca0', tuft: '#ffffff', iris: ['#c4e6ee', '#5fa3bd'], line: '#54453a', nose: '#e58f86', leg: '#f8f3ec', ring: '#dd8a3e',
    face: `${pair(`<path d="M73.500 25.500C72.800 20 71.500 17.200 68.500 17.500C61 19 56.500 25 56.300 33C58 35.500 62 34.500 65 32C69.500 30 73 29 73.500 25.500Z" fill="url(#ginger-patch)"/>${strokes('M70 18.800q.6 3 1.500 5M66 20q.8 2.800 2.300 4.800M62.300 23q1.200 2.200 3 3.600M59.500 27q1.200 1.300 2.800 2', '#b8641f', 1.200)}`)}
      <path d="M75 35.500C71.500 39 67 40 67 43.500C67 48 71 49.700 75 49.700C79 49.700 83 48 83 43.500C83 40 78.500 39 75 35.500Z" fill="#fff"/>`,
    body: '<path d="M85 50C93 53 99 61 98.500 69C93 69 89 65 87 60C85.500 56 85 53 85 50Z" fill="url(#ginger-patch)"/>' + strokes('M89 54.500q1 3.500 4 6M93 58q.8 3.400 3.300 5.400', '#b8641f', 1.200),
    legs: '',
  },
};

const defs = (id) => {
  const c = COATS[id];
  const stops = (a, b) => `<stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/>`;
  return `<defs>
    <linearGradient id="${id}-fur" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.light}"/><stop offset=".45" stop-color="${c.fur}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient>
    <radialGradient id="${id}-head" cx=".5" cy=".38" r=".68"><stop stop-color="${c.light}"/><stop offset=".6" stop-color="${c.fur}"/><stop offset="1" stop-color="${c.dark}"/></radialGradient>
    <radialGradient id="${id}-iris" cx=".5" cy=".65" r=".6">${stops(...c.iris)}</radialGradient>
    <linearGradient id="${id}-paw" x1="0" y1="0" x2="0" y2="1">${stops('#ffffff', '#ddd3c5')}</linearGradient>
    <linearGradient id="${id}-patch" x1="0" y1="0" x2="0" y2="1">${stops('#ec9f52', '#cf7830')}</linearGradient>
    <radialGradient id="${id}-yarn" cx=".35" cy=".3" r=".8">${stops('#f58a65', '#b9401f')}</radialGradient>
    <radialGradient id="${id}-pom" cx=".4" cy=".35" r=".75">${stops('#fff8e6', '#d9c294')}</radialGradient>
    <linearGradient id="${id}-post"><stop stop-color="#b8935f"/><stop offset=".4" stop-color="#ecd3a6"/><stop offset="1" stop-color="#a88250"/></linearGradient>
    <linearGradient id="${id}-plush" x1="0" y1="0" x2="0" y2="1">${stops('#66737d', '#333c44')}</linearGradient></defs>`;
};

const shadow = (x, rx) => `<ellipse cx="${x}" cy="78" rx="${rx}" ry="1.600" fill="#000" opacity=".2"/>`;
const paw = (id, x, y = 75.500, rx = 5.200) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="2.900" fill="url(#${id}-paw)"/>${strokes(`M${x - 1.700} ${y + .4}v2M${x + 1.700} ${y + .4}v2`, '#a5988a', .7)}`;

const BOTH_EYES = [67, 83];
// `look` turns the gaze: -1 left, 1 right. `wide` opens the pupils.
function eye(id, x, look = 0, wide = 1) {
  const c = COATS[id];
  const s = x < 75 ? 1 : -1; // outer corner side
  const shape = `M${x - 5.300 * s} 33C${x - 4 * s} 28 ${x + 3 * s} 28 ${x + 5 * s} 34.500C${x + 2 * s} 38.200 ${x - 3.500 * s} 38 ${x - 5.300 * s} 33Z`;
  return `<path d="${shape}" fill="url(#${id}-iris)" stroke="${c.line}" stroke-width=".9"/>
    <ellipse cx="${x + look * 1.500}" cy="33.300" rx="${1.900 * wide}" ry="${3.300 * Math.min(wide, 1.150)}" fill="#0e0b09"/>
    <circle cx="${x + look * 1.500 + 1.100}" cy="31.600" r="1.100" fill="#fff"/><circle cx="${x + look * 1.500 - 1.100}" cy="35" r=".5" fill="#fff" opacity=".8"/>
    ${strokes(`M${x - 5.600 * s} 32.600C${x - 4 * s} 27.600 ${x + 3 * s} 27.600 ${x + 5.200 * s} 34.300`, c.line, 1.300)}`;
}
const eyes = (id, look, wide) => BOTH_EYES.map((x) => eye(id, x, look, wide)).join('');
const lids = (id) => `<g class="cat-lid">${BOTH_EYES.map((x) => `<ellipse cx="${x}" cy="33" rx="5.600" ry="4.800" fill="${id === 'tabby' ? '#a9855a' : '#e9b27a'}"/>`).join('')}</g>`;

function head(id, face) {
  const c = COATS[id];
  const ear = `<g class="cat-ear"><path d="M57 28C54.600 20 54 12 55.300 6C61.500 8.500 67.500 13 71.500 18.500Z" fill="${id === 'tabby' ? `url(#${id}-fur)` : `url(#${id}-patch)`}"/><path d="M59 22.500C57.500 17.500 57.300 13.500 58 10.300C61.800 12.300 65 15 67.300 18.300Z" fill="${c.ear}"/>
    ${strokes('M59.500 22.500q0-4.500 1.800-7.500M61.800 21.500q.3-3.500 2-5.500M64 20.300q.4-1.800 1.300-2.800', c.tuft, .9)}</g>`;
  return `${pair(ear)}
    <path d="M75 16.500C84.500 16 91.500 20 93.700 27.500C95 32 94.700 36 93.200 39.500L96.500 41.700L92.300 42.800L94 46L88.800 45.300C85 49 80 50.300 75 50.300C70 50.300 65 49 61.200 45.300L56 46L57.700 42.800L53.500 41.700L56.800 39.500C55.300 36 55 32 56.300 27.500C58.500 20 65.500 16 75 16.500Z" fill="url(#${id}-head)"/>
    ${c.face}
    ${pair(strokes('M58.500 41l-2.500 1M60.500 43.800l-2.300 1.200', c.dark, .7))}
    ${face}
    <path d="M72.300 38.700Q75 37.700 77.700 38.700Q77 41.300 75 42Q73 41.300 72.300 38.700Z" fill="${c.nose}"/><path d="M73.500 39.200q1.500-.5 3 0" stroke="#fff" stroke-width=".5" opacity=".6"/>
    ${pair(`<path d="M70.500 42.500v.1M69 44.200v.1M71.500 45v.1" stroke="#9b8d7e" stroke-width=".9"/>${strokes('M67.500 42.500Q59 40 50.500 41.300M67.500 43.800Q59 43.500 51 46M68 45.200Q61 46.500 54.500 50', id === 'tabby' ? '#efe8dc' : '#b7a999', .55)}`)}`;
}

const smile = (c) => strokes('M75 42v1.300M75 43.300q-1.800 2.900-4.800 1.700M75 43.300q1.800 2.900 4.800 1.700', c.line, 1);
const arcs = (c, up) => pair(strokes(up ? 'M62.300 35q4.700-6 9.400 0' : 'M62.300 32.500q4.700 4.800 9.400 0', c.line, 1.600) + strokes(up ? 'M62.300 35l-1.800.4' : 'M62.700 33l-1.500 1.200M65 34.600l-.8 1.600', c.line, 1));

function tail(id, path, rings, tip) {
  const c = COATS[id];
  return `${strokes(path, c.dark, 8.600)}${strokes(path, id === 'tabby' ? c.fur : '#faf6f0', 7)}${rings}${tip}`;
}

const PLAYING = {
  tabby: () => `${shadow(62, 44)}
    <g class="tabby-tail">${tail('tabby', 'M31 71C13 69 6 53 14 38', strokes('M9.300 45.500l6.500 1.300M8 53l7-.8M10.500 60.500l6-3.600M16.500 67l4-5.500M24 70.800l1.500-6.500', '#33241a', 2.400), strokes('M12.700 41L14.500 37.500', '#33241a', 7.400))}</g>
    <path d="M23 78C17 60 28 40 48 38.500C62 37.500 76 41 86 47C96 54 95 68 92 78Z" fill="url(#tabby-fur)"/>
    <path d="M58 78C62 72 78 70 92 72V78Z" fill="#c8aa7c" opacity=".55"/>
    ${strokes('M37 42q-4 6-2.500 13M43 39.800q-4 7-2.500 16M49.500 38.600q-3.500 8-1.500 17M56 38.700q-3 8-.5 16.500M62.500 39.500q-2.500 7.500.5 15.500M69 41q-1.500 6.500 1.500 13.500M75 43.200q-.5 5 2 10', '#33241a', 2.100)}
    ${strokes('M57.500 58.500q1.500 4 4.500 6M65.500 58.500q1 4 4 6.500M73 57.500q1 4 3.500 6M27.500 52q2 5 6 7.500M24.500 58.500q3 4.500 7.500 5.500', '#33241a', 1.900)}
    ${strokes('M40 45l-1 3M46.500 44l-.8 3.400M53 43.500l-.4 3.600M59.500 44l.1 3.500M66 45.500l.5 3.200M72 47.500l.8 2.800', '#caa574', .7)}
    <path d="M31 78C28.500 64 40 56.500 50.500 62.500C58 67 58.500 74 57.500 78Z" fill="url(#tabby-fur)" stroke="#6b4e30" stroke-width=".8"/>
    ${strokes('M35.500 66q4.500-.8 7.500 2.200M33.500 70.500q4.500-.6 7.500 2.300M41 61.800q5 .2 7.500 4M48.500 62.200q3.300 1.700 4.300 5', '#33241a', 1.900)}
    <path d="M44 72.800h15a2.700 2.700 0 0 1 0 5.400H44Z" fill="url(#tabby-paw)"/>${strokes('M57 75v2.200M59.700 75v2.200', '#a5988a', .7)}
    <path d="M80 50C87 53 90 62 88.500 76H81C82 66 80 58 80 50Z" fill="#94714a"/>${strokes('M82.300 61.500h6.500M82.300 65h6.600M82 68.500h6.700', '#33241a', 1.300)}${paw('tabby', 87)}
    <path d="M84 50L86 57L88.500 55.500L90.500 62L94 58L97.500 61L98.500 53Z" fill="#fffdf8"/>
    <g class="tabby-arm">${strokes('M84 60L103 67', '#6b4e30', 8.600)}${strokes('M84 60L103 67', '#94714a', 7.200)}${strokes('M89 58.300l-2 6M93.200 59.900l-2 6M97.400 61.500l-2 6', '#33241a', 1.500)}${strokes('M104 67.600l5 1.700', '#fff', 7.800)}${strokes('M109.500 67.300l2 .7M108.700 70.300l2 .7', '#a5988a', .7)}</g>
    <g class="tabby-head"><g transform="translate(21 6.500)">${head('tabby', eyes('tabby', .9, 1.100) + lids('tabby') + smile(COATS.tabby))}</g></g>
    <g class="tabby-ball"><path d="M129 76.500q5 2.500 9 .3t8 .6" stroke="#d3583a" stroke-width="1"/><g class="tabby-spin"><circle cx="123" cy="70.500" r="7.500" fill="url(#tabby-yarn)"/>${strokes('M116.500 67q6.500-3.500 12.500 0M115.700 70q7.300-3.500 14.700.3M116.300 73.500q7-3 13.200.6M119.500 64.200q-3 6.300-.3 12.700M123 63.200q-2.500 7.300.2 14.600M126.700 64q-2 6.500.4 12.500', '#ffc7b2', .75)}</g></g>`,
  ginger: () => `${shadow(40, 30)}${shadow(116, 26)}
    <rect x="11" y="73" width="58" height="5" rx="2.500" fill="url(#ginger-plush)"/>
    <path d="M33 19h13.500v54.500h-13.500Z" fill="url(#ginger-post)"/>${strokes('M33 27.500l13.500-1.500M33 31l13.500-1.500M33 34.500l13.500-1.500M33 38l13.500-1.500M33 41.500l13.500-1.500M33 45l13.500-1.500M33 48.500l13.500-1.500M33 52l13.500-1.500M33 55.500l13.500-1.500M33 59l13.500-1.500M33 62.500l13.500-1.500M33 66l13.500-1.500M33 69.500l13.500-1.500', '#8f6b3d', .7)}
    <path d="M13.500 14.500C13.500 23 66.500 23 66.500 14.500V18C66.500 25.500 13.500 25.500 13.500 18Z" fill="#2c343b"/><ellipse cx="40" cy="14.500" rx="26.500" ry="6" fill="url(#ginger-plush)"/>${strokes('M22 13.500l1 1M29 11.500l1 1M37 13l1 1M45 11.200l1 1M52 13.800l1 1M58 12.700l1 1M33 16.500l1 1M47 16.800l1 1M26 16.500l1 .8', '#83909a', .8)}
    <g class="ginger-pom"><path d="M62 20v26" stroke="#cbbf9f" stroke-width="1.300"/><path d="M62 20v26" stroke="#8f8160" stroke-width="1.300" stroke-dasharray=".1 2.400"/>
      <circle cx="62" cy="52" r="7" fill="url(#ginger-pom)"/>${strokes('M62 44v-1M66 45.500l.8-1M69 48.500l1.200-.7M70 52h1.300M69 55.700l1.200.7M66 58.700l.8 1M62 60v1M58 58.700l-.8 1M55 55.700l-1.200.7M54 52h-1.300M55 48.500l-1.200-.7M58 45.500l-.8-1', '#efdfb8', 1.600)}${strokes('M59 48.500l1 2M64 47.500l-.3 2M66.500 51l-2 .6M64.500 55.500l-1-1.600M59.500 55.500l1-1.600M57.500 52l2 .2', '#b89f6b', .8)}</g>
    <g class="ginger-tail">${tail('ginger', 'M120 73C134 77 146 72 143 58', strokes('M126.500 70.800l-.6 6.800M132.500 70.800l1.700 6.200M137.500 68.300l4.500 4.500M139.600 63.800l6.700 1', '#dd8a3e', 3), strokes('M143.200 59.500L143 57.500', '#dd8a3e', 7.200))}</g>
    <path d="M95 78C90.500 62 93 49 103 45C117 42 131 55 128.500 78Z" fill="url(#ginger-fur)"/>
    <path d="M113 46.500C121 50 127 58 128 66.500C122 67.500 117 63 115 57C113.700 53 113 50 113 46.500Z" fill="url(#ginger-patch)"/>${strokes('M117 51q.8 4 4 7M121.500 55q.7 3.600 3.500 6', '#b8641f', 1.200)}
    <path d="M109 78C106.500 66.500 116.500 61 124 66.500C129 70.500 129 75 128.500 78Z" fill="#efe7dc" stroke="#d3c5b4" stroke-width=".8"/>${strokes('M113 69l1.200 2M117 66.800l1 2.200M121.500 67.500l.6 2.200M111.500 73l1.500 1.500M98 53l1 2.500M101.500 51l.8 2.600M96.500 58l1.200 2.300M105.500 50.500l.5 2.500', '#d3c5b4', .8)}
    <path d="M110 72.800h13a2.700 2.700 0 0 1 0 5.400H110a2.700 2.700 0 0 1 0-5.400Z" fill="url(#ginger-paw)"/>${strokes('M110 75v2.200M112.700 75v2.200', '#b7a999', .7)}
    <path d="M97.500 58C95.500 65 95.500 71 95.800 76h7C103.500 70 103.500 64 103.500 58Z" fill="#faf6f0" stroke="#d3c5b4" stroke-width=".6"/>${paw('ginger', 98.500)}
    <path d="M91 47L94 54L96.500 52.500L98.500 59.500L102 55L105 60L107.500 53.500L111 55.500L113 47Z" fill="#fff"/>
    <g class="ginger-arm">${strokes('M100 57L82 55.500', '#d3c5b4', 8.400)}${strokes('M100 57L82 55.500', '#faf6f0', 7.200)}${strokes('M81 55.400h-2.500', '#fff', 7.800)}${strokes('M76 53.800l-1.500-.1M75.600 56.800l-1.500.1', '#a5988a', .7)}<path d="M80 57.800q1.500 1.200 3 0" stroke="#f0aca0" stroke-width="1.200"/></g>
    <g class="ginger-head"><g transform="translate(26 -2.500)">${head('ginger', eyes('ginger', -.9, 1.100) + lids('ginger') + smile(COATS.ginger))}</g></g>`,
};

const heart = (x, y, n) => `<g class="cat-float f${n}"><path d="M${x} ${y}c-2-4-7-2-5 2l5 5 5-5c2-4-3-6-5-2Z" fill="#e8607a"/><path d="M${x - 3.300} ${y + .3}q.3-1.300 1.500-1.200" stroke="#fff" stroke-width=".9" opacity=".8"/></g>`;
const blush = pair('<ellipse cx="61.500" cy="40.500" rx="3.300" ry="1.900" fill="#f08c8c" opacity=".6"/>');

// `face` goes on the head and moves with it; `extra` stays around the cat.
const MOODS = {
  curious: { says: 'looks curious', face: (id) => eyes(id, .6, 1.500) + strokes('M75 42v1.500', COATS[id].line, 1) + '<ellipse cx="75" cy="45" rx="1.300" ry="1.600" fill="#8f3f3a"/>', extra: () => '<path class="cat-float f1" d="M106 16q0-6 5.500-6t5.500 5q0 3.500-5.500 5.500v3M111.500 28.500v.2" stroke="#f4b936" stroke-width="3"/>' },
  playful: {
    says: 'wants to play',
    face: (id) => `${eye(id, 67, .8, 1.200)}${strokes('M78.300 34.500q4.700-5 9.400 0', COATS[id].line, 1.600)}<path d="M72.700 44.700q2.300 6.500 4.600 0Z" fill="#e8607a"/><path d="M75 45v2.500" stroke="#b83e58" stroke-width=".7"/>${smile(COATS[id])}`,
    extra: (id) => `<g class="cat-wave">${strokes('M91 61L105 46.500', COATS[id].dark, 9)}${strokes('M91 61L105 46.500', COATS[id].leg, 7.600)}${id === 'tabby' ? strokes('M94 53l5 4.600M97.200 49.700l5 4.600', '#33241a', 1.400) : ''}${strokes('M105.500 46l1.800-1.900', '#fff', 8.600)}<ellipse cx="106.500" cy="45.500" rx="1.700" ry="1.400" fill="#f0aca0"/><path d="M104.300 42.300v.1M107 41.300v.1M109.700 42.700v.1" stroke="#f0aca0" stroke-width="1.700"/></g>
      <g class="cat-toss"><circle cx="118" cy="29" r="6.500" fill="url(#${id}-yarn)"/>${strokes('M112.500 26q5.500-3 11 0M111.700 29q6.300-3 12.700.3M112.500 32.300q6-2.600 11 .4M115 23.300q-2.500 5.600-.2 11.300M118 22.600q-2 6.400.2 12.800M121 23.300q-1.600 5.700.4 11', '#ffc7b2', .7)}</g>`,
  },
  sweet: { says: 'is being sweet', face: (id) => arcs(COATS[id], true) + blush + smile(COATS[id]), extra: () => heart(110, 22, 1) + heart(40, 26, 2) + heart(120, 38, 3) },
  sulky: {
    says: 'is sulking',
    face: (id) => `${eyes(id, -1, .9)}${pair(`<path d="M60.500 27.500L73 30.500V34L60.500 31Z" fill="${id === 'tabby' ? '#a9855a' : '#e2934a'}"/>${strokes('M60.800 30.700L73 34', COATS[id].line, 1.600)}`)}${strokes('M75 42v1.500M70.800 46.500q4.200-4.600 8.400 0', COATS[id].line, 1.200)}`,
    extra: () => '<g class="cat-float f1"><path d="M106 24q6-5 11-1M108 31q5-2.500 9 0" stroke="#a3adb5" stroke-width="2.600"/></g>',
  },
  sleepy: { says: 'is getting sleepy', face: (id) => arcs(COATS[id], false) + `${strokes('M75 42v1', COATS[id].line, 1)}<ellipse cx="75" cy="45.600" rx="2.600" ry="2.900" fill="#8f3f3a"/><path d="M73.300 47q1.700-1.200 3.400 0q-1.700 2-3.400 0Z" fill="#e88a95"/>`, extra: () => '<path class="cat-float f1" d="M106 26h6l-6 7h6" stroke="#8fa9d8" stroke-width="2.200"/><path class="cat-float f2" d="M117 12h8l-8 9h8" stroke="#8fa9d8" stroke-width="2.600"/>' },
};

function sitting(id, mood) {
  const c = COATS[id];
  const leg = `<path d="M66 55C65 63 65.500 70 66 76H73.500C74.300 70 74.500 63 74.500 57Z" fill="${c.leg}" stroke="${c.dark}" stroke-width=".6"/>`;
  return `${shadow(77, 36)}<g class="cat-sit ${mood}">
    <g class="cat-tail">${tail(id, 'M95 74C113 77 121 64 112 52', strokes('M102 71.500l-.4 6.600M107.500 70.300l2.600 5.800M111.700 66.300l5.800 3M113.200 61l6.300.4', c.ring, 2.500), strokes('M113.500 55L112 52', c.ring, 7.200))}</g>
    <path d="M51 78C48.500 64 54 52 64 47.500C70 45 80 45 86 47.500C96 52 101.500 64 99 78Z" fill="url(#${id}-fur)"/>${c.body}
    ${pair(`<path d="M50.500 78C48.500 70.500 54 64.500 60.500 66.500C66 68.500 66.500 74 66 78Z" fill="url(#${id}-fur)" stroke="${c.dark}" stroke-width=".7"/>${strokes('M54 69.500l1.200 1.800M57.500 68l.8 2M61 68.700l.3 2', c.dark, .8)}${id === 'tabby' ? strokes('M52.500 73q3.500-.6 6 1.300M54.500 69q3.500-.3 5.800 1.700', c.mark, 1.500) : ''}`)}
    ${paw(id, 59, 76, 4.600)}${paw(id, 91, 76, 4.600)}${pair(leg)}${c.legs}${paw(id, 69.300, 75.500, 4.900)}${paw(id, 80.700, 75.500, 4.900)}
    <path d="M62.500 47L64.500 54.500L67 53L68.500 60L71.500 57.500L75 65L78.500 57.500L81.500 60L83 53L85.500 54.500L87.500 47Z" fill="#fffdf8"/>${strokes('M68 51l.8 3.500M72 53l.6 3.500M75 56v4M78 53l-.6 3.500M82 51l-.8 3.500', '#d8cfc2', .7)}
    <g class="cat-face">${head(id, MOODS[mood].face(id))}</g>${MOODS[mood].extra(id)}</g>`;
}

// First tap: it sits up in a random mood. Second: it offers Surprise me.
// Another tap, or a while alone, and it goes back to its ball.
export function playfulCat(surpriseMe) {
  const id = Math.random() < .5 ? 'tabby' : 'ginger';
  const box = document.createElement('div');
  box.className = 'cat';
  const pet = document.createElement('button');
  pet.className = 'pet';
  pet.setAttribute('aria-label', 'Pet the cat');
  const offer = document.createElement('button');
  offer.className = 'btn main offer';
  offer.textContent = 'Surprise me';
  offer.hidden = true;
  const says = document.createElement('span');
  says.className = 'unseen';
  says.setAttribute('role', 'status');
  box.append(pet, says, offer);

  const draw = (inside) => { pet.innerHTML = `<svg viewBox="0 0 150 80" aria-hidden="true">${defs(id)}<g fill="none" stroke-linecap="round" stroke-linejoin="round">${inside}</g></svg>`; };
  let taps = 0, last, timer;
  const play = () => { clearTimeout(timer); taps = 0; offer.hidden = true; says.textContent = ''; draw(PLAYING[id]()); };
  pet.onclick = () => {
    clearTimeout(timer);
    if (++taps > 2) return play();
    if (taps === 1) {
      const moods = Object.keys(MOODS).filter((m) => m !== last);
      last = moods[Math.floor(Math.random() * moods.length)];
      draw(sitting(id, last));
      says.textContent = `The cat ${MOODS[last].says}`;
    } else offer.hidden = false;
    timer = setTimeout(play, taps === 1 ? 8000 : 12000);
  };
  offer.onclick = () => { play(); surpriseMe(); };
  play();
  return box;
}
