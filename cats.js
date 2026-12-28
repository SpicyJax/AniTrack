// The two cats that play on top of the search box. Tapping one makes it sit up and react.

const PLAYING = {
  tabby: `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
 <g class="tabby-tail"><path d="M30 70C12 68 6 52 14 38" stroke="#8a6a45" stroke-width="8"/><path d="M12.500 41L14 37.500" stroke="#3a2a1c" stroke-width="8"/><path d="M8.500 55l7-2M13 63.500l5-5" stroke="#3a2a1c" stroke-width="3"/></g>
 <path d="M24 78C18 58 30 38 52 39C66 40 76 42 86 48C95 56 94 68 92 78Z" fill="#8a6a45"/>
 <path d="M40 42q-3 7 0 14M50 39q-3 9 0 18M60 40q-2 8 1 15M69 42q-1 6 2 11M31 53q2 6 7 9M28 64q5 3 11 2" stroke="#3a2a1c" stroke-width="3.200"/>
 <path d="M34 78C32 64 44 58 53 65C59 70 58 78 58 78Z" fill="#7b5d3b"/>
 <path d="M42 66q4 1 6 6M37 71q4 0 6 4" stroke="#3a2a1c" stroke-width="2.600"/>
 <path d="M48 75h14" stroke="#fff" stroke-width="6.500"/>
 <path d="M84 60C88 64 88 72 87 75" stroke="#8a6a45" stroke-width="8"/><path d="M87 75h4" stroke="#fff" stroke-width="6.500"/>
 <path d="M84 52q9 8 6 17" stroke="#fff" stroke-width="6"/>
 <g class="tabby-arm"><path d="M83 60L102 67" stroke="#8a6a45" stroke-width="7.500"/><path d="M90 60.500l-1.500 5M96 62.500l-1.500 5" stroke="#3a2a1c" stroke-width="2.400"/><path d="M104 68l5 1.500" stroke="#fff" stroke-width="7.500"/></g>
 <g class="tabby-head">
  <path d="M80 33L79 16L92 25Z" fill="#8a6a45"/><path d="M100 24L112 15L112 33Z" fill="#8a6a45"/>
  <path d="M82.500 28L82 20.500L88 25Z" fill="#e2a79a"/><path d="M104 24.500L109.500 20L109.500 28Z" fill="#e2a79a"/>
  <ellipse cx="96" cy="40" rx="18.500" ry="16.500" fill="#8a6a45"/>
  <path d="M96 38C90 44 84 46 85 50C88 57 104 57 107 50C108 46 102 44 96 38Z" fill="#fff"/>
  <path d="M96 24v8M90.500 25l1.500 6M101.500 25l-1.500 6M79 38l5 1M79 44l4.500-.5M113 38l-5 1M113 44l-4.500-.5" stroke="#3a2a1c" stroke-width="2.400"/>
  <circle cx="89" cy="40" r="4" fill="#c9d36b"/><circle cx="103" cy="40" r="4" fill="#c9d36b"/>
  <ellipse cx="90" cy="40.500" rx="2.200" ry="3.200" fill="#15110d"/><ellipse cx="104" cy="40.500" rx="2.200" ry="3.200" fill="#15110d"/>
  <circle cx="90.800" cy="39.200" r=".9" fill="#fff"/><circle cx="104.800" cy="39.200" r=".9" fill="#fff"/>
  <g class="tabby-lids" fill="#8a6a45"><circle cx="89" cy="40" r="4.600"/><circle cx="103" cy="40" r="4.600"/></g>
  <path d="M94 45.500h4l-2 2.300Z" fill="#d9827a"/><path d="M96 48q-1.500 2.500-4 1.800M96 48q1.500 2.500 4 1.800" stroke="#3a2a1c" stroke-width="1.100"/>
  <path d="M86 48l-11-1.500M86 50.500l-10 2M106 48l11-1.500M106 50.500l10 2" stroke="#a9a39a" stroke-width=".8"/>
 </g>
 <g class="tabby-ball"><g class="tabby-spin"><circle cx="122" cy="71" r="7" fill="#e0603c"/><path d="M116 68q6-3 12 1M115.500 72.500q7-3 12.500 1.500M119 65q-2 6 1 12.500M125 65q-3 6-.5 12.500" stroke="#ffc3ad" stroke-width="1.200"/></g></g>
</g>`,
  ginger: `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
 <path d="M12 75.500h56" stroke="#39424a" stroke-width="5"/>
 <path d="M33 18h13v56h-13Z" fill="#d8b98a"/><path d="M33 40h13M33 45h13M33 50h13M33 55h13M33 60h13" stroke="#f0dfc0" stroke-width="2.400"/>
 <ellipse cx="40" cy="17" rx="26" ry="6.500" fill="#39424a"/><ellipse cx="40" cy="15" rx="26" ry="5.500" fill="#4c5760"/>
 <g class="ginger-pom"><path d="M62 20v26" stroke="#cfc6b4" stroke-width="1.500"/><circle cx="62" cy="52" r="7" fill="#f3e6cb"/><path d="M57 49q5-3 10 1M56.500 54q6-3 10.500 1M60 46.500q-2 5 1 11" stroke="#c9b48d" stroke-width="1.200"/></g>
 <g class="ginger-tail"><path d="M120 73C134 77 146 72 143 58" stroke="#f6f1ea" stroke-width="7.500"/><path d="M129 71.500l1.500 6M137 68l4.500 4.500M139.500 62l7-.5" stroke="#dd8a3e" stroke-width="3.600"/><path d="M143 59v-1.500" stroke="#dd8a3e" stroke-width="7.500"/></g>
 <path d="M96 78C92 62 94 48 104 44C118 42 130 56 128 78Z" fill="#f6f1ea"/>
 <path d="M119 52q6 4 7 11q-6 0-9-5Z" fill="#dd8a3e"/>
 <path d="M110 78C108 66 118 62 125 68C129 72 128 78 128 78Z" fill="#e9e1d6"/>
 <path d="M112 75.500h9M97 75.500h4M100 60v14" stroke="#f6f1ea" stroke-width="6.500"/><path d="M109 78.200h13M94 78.200h9" stroke="#cbbfae" stroke-width="1"/>
 <g class="ginger-arm"><path d="M100 56L82 55" stroke="#f6f1ea" stroke-width="7"/><path d="M80 55h-2" stroke="#fff" stroke-width="7.500"/><path d="M76 53l2 .5M76 56.500l2-.5" stroke="#cbbfae" stroke-width="1"/></g>
 <g class="ginger-head">
  <path d="M84 24L82 8L96 16Z" fill="#dd8a3e"/><path d="M103 15L116 7L116 24Z" fill="#dd8a3e"/>
  <path d="M86.500 19.500L85.500 12.500L92 16.500Z" fill="#f2b8ac"/><path d="M107.500 15.500L113.500 11.500L113.500 19Z" fill="#f2b8ac"/>
  <ellipse cx="99.500" cy="31" rx="17.500" ry="15.500" fill="#f6f1ea"/>
  <path d="M99 24C98 18 97 16 95 16C86 18 82 25 82.500 31C89 32 96 30 99 24Z" fill="#dd8a3e"/><path d="M101 24C102 18 104 16 106 16.500C113 19 117 25 116.500 32C110 32 103 30 101 24Z" fill="#dd8a3e"/>
  <path d="M90 19l1.500 4.500M86.500 23l3 3.500M110 19.500l-1.500 4.500M113.500 23.500l-3 3.500" stroke="#b9661f" stroke-width="1.800"/>
  <ellipse cx="92" cy="33" rx="3.700" ry="4" fill="#8fc7d8"/><ellipse cx="106" cy="33" rx="3.700" ry="4" fill="#8fc7d8"/>
  <ellipse cx="91" cy="33.500" rx="2.200" ry="3.100" fill="#15110d"/><ellipse cx="105" cy="33.500" rx="2.200" ry="3.100" fill="#15110d"/>
  <circle cx="91.800" cy="32" r=".9" fill="#fff"/><circle cx="105.800" cy="32" r=".9" fill="#fff"/>
  <g class="ginger-lids" fill="#eab77f"><circle cx="92" cy="33" r="4.400"/><circle cx="106" cy="33" r="4.400"/></g>
  <path d="M97 38h4l-2 2.300Z" fill="#e58f86"/><path d="M99 40.500q-1.500 2.300-4 1.600M99 40.500q1.500 2.300 4 1.600" stroke="#8d7a6a" stroke-width="1.100"/>
  <path d="M89 40.500l-10-1.500M89 42.500l-9 2M109 40.500l10-1.500M109 42.500l9 2" stroke="#b5aca0" stroke-width=".8"/>
 </g>
</g>`,
};

// Colours and markings for sitting, seen from the front.
const COATS = {
  tabby: {
    fur: '#8a6a45', ear: '#e2a79a', iris: '#c9d36b', line: '#3a2a1c', chest: '#fff', earFur: '#8a6a45', ring: '#3a2a1c',
    body: '<path d="M55 58q6 1 8 5M53 66q6 0 9 4M95 58q-6 1-8 5M97 66q-6 0-9 4" stroke="#3a2a1c" stroke-width="3"/>',
    face: '<path d="M75 34C69 40 63 42 64 46C67 53 83 53 86 46C87 42 81 40 75 34Z" fill="#fff"/><path d="M75 18v8M69 19l1.500 6M81 19l-1.500 6M57.500 33l5 1M58 39l4.500-.5M92.500 33l-5 1M92 39l-4.500-.5" stroke="#3a2a1c" stroke-width="2.400"/>',
  },
  ginger: {
    fur: '#f6f1ea', ear: '#f2b8ac', iris: '#8fc7d8', line: '#6f5a4a', chest: '#fff', earFur: '#dd8a3e', ring: '#dd8a3e',
    body: '<path d="M88 52q8 6 9 14q-8 0-11-7Z" fill="#dd8a3e"/>',
    face: '<path d="M74 24C73 18 72 16.500 69 16.500C60 19 56 26 56.500 32C64 33 71 31 74 24Z" fill="#dd8a3e"/><path d="M76 24C77 18 78 16.500 81 16.500C90 19 94 26 93.500 32C86 33 79 31 76 24Z" fill="#dd8a3e"/><path d="M65 20l1.500 4.500M61 24l3 3.500M85 20l-1.500 4.500M89 24l-3 3.500" stroke="#b9661f" stroke-width="1.800"/>',
  },
};

const open = (c, size = 3.2, look = 0) => [67, 83].map((x) => `<circle cx="${x}" cy="33" r="4.400" fill="${c.iris}"/><ellipse cx="${x + look}" cy="33" rx="${size * .8}" ry="${size}" fill="#15110d"/><circle cx="${x + look + 1}" cy="31.500" r="1" fill="#fff"/>`).join('');
const curve = (c, d) => `<path d="${d}" stroke="${c.line}" stroke-width="1.800"/>`;
const smile = 'M75 41.500q-2 3-5 2M75 41.500q2 3 5 2';
const heart = (x, y, n) => `<path class="cat-float f${n}" d="M${x} ${y}c-2-4-7-2-5 2l5 5 5-5c2-4-3-6-5-2Z" fill="#e8607a"/>`;

// `face` goes on the head and tilts with it; `extra` stays around the cat.
const MOODS = {
  curious: { says: 'looks curious', face: (c) => open(c, 4) + curve(c, 'M75 41.500v2'), extra: () => '<path class="cat-float f1" d="M106 16q0-6 5.500-6t5.500 5q0 3.500-5.500 5.500v3M111.500 28.500v.2" stroke="#f4b936" stroke-width="3"/>' },
  playful: { says: 'wants to play', face: (c) => `${open(c).split('<circle cx="83"')[0]}${curve(c, 'M79 33.500q4-3.500 8 0')}${curve(c, smile)}<path d="M73 44.500q2 5 4 0Z" fill="#e8607a"/>`, extra: (c) => `<g class="cat-wave"><path d="M92 60L105 46" stroke="${c.fur}" stroke-width="8"/><path d="M105.500 45.500l1.500-1.500" stroke="#fff" stroke-width="8.500"/></g><g class="cat-toss"><circle cx="117" cy="30" r="6" fill="#e0603c"/><path d="M112 28q5-3 10 .5M112 32.500q5-3 9.500 1" stroke="#ffc3ad" stroke-width="1.200"/></g>` },
  sweet: { says: 'is being sweet', face: (c) => curve(c, 'M63 34q4-5 8 0M79 34q4-5 8 0') + curve(c, smile) + '<ellipse cx="61.500" cy="39.500" rx="3" ry="1.800" fill="#f08c8c" opacity=".7"/><ellipse cx="88.500" cy="39.500" rx="3" ry="1.800" fill="#f08c8c" opacity=".7"/>', extra: () => heart(110, 22, 1) + heart(40, 26, 2) + heart(119, 38, 3) },
  sulky: { says: 'is sulking', face: (c) => `${open(c, 2.8, -2)}<path d="M62 28h10v4.500h-10ZM78 28h10v4.500h-10Z" fill="${c.earFur}"/>${curve(c, 'M62 31l9.500 2.500M88 31l-9.500 2.500M70.500 45.500q4.500-4 9 0')}`, extra: () => '<g class="cat-float f1"><path d="M106 24q6-5 11-1M108 31q5-2.500 9 0" stroke="#a3adb5" stroke-width="2.600"/></g>' },
  sleepy: { says: 'is getting sleepy', face: (c) => curve(c, 'M63 33q4 3.500 8 0M79 33q4 3.500 8 0') + '<ellipse cx="75" cy="44" rx="2.600" ry="3.200" fill="#a8483f"/>', extra: () => '<path class="cat-float f1" d="M106 26h6l-6 7h6" stroke="#8fa9d8" stroke-width="2.200"/><path class="cat-float f2" d="M117 12h8l-8 9h8" stroke="#8fa9d8" stroke-width="2.600"/>' },
};

function sitting(coat, mood) {
  const c = COATS[coat];
  return `<g class="cat-sit ${mood}" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <g class="cat-tail"><path d="M95 74C113 77 121 64 112 53" stroke="${c.fur}" stroke-width="7.500"/><path d="M106 71l2.500 6M112.500 65.500l6 2" stroke="${c.ring}" stroke-width="3.200"/><path d="M113 55l-1-1.500" stroke="${c.ring}" stroke-width="7.500"/></g>
    <path d="M51 78C50 58 59 45 75 45C91 45 100 58 99 78Z" fill="${c.fur}"/>${c.body}
    <path d="M66 50q9 7 18 0q3 14-3 27h-12q-6-13-3-27Z" fill="${c.chest}"/>
    <path d="M63 75h7M80 75h7" stroke="#fff" stroke-width="7"/><path d="M75 62v14" stroke="${c.line}" stroke-width="1" opacity=".5"/>
    <g class="cat-face">
      <path class="cat-ear l" d="M57 27L56 8L71 18Z" fill="${c.earFur}"/><path class="cat-ear r" d="M93 27L94 8L79 18Z" fill="${c.earFur}"/>
      <path class="cat-ear l" d="M60 21L59 13L66 18Z" fill="${c.ear}"/><path class="cat-ear r" d="M90 21L91 13L84 18Z" fill="${c.ear}"/>
      <ellipse cx="75" cy="33" rx="19" ry="16.500" fill="${c.fur}"/>${c.face}
      ${MOODS[mood].face(c)}
      <path d="M73 38.500h4l-2 2.500Z" fill="#d9827a"/><path d="M65 41l-11-1.500M65 43.500l-10 2M85 41l11-1.500M85 43.500l10 2" stroke="#a9a39a" stroke-width=".8"/>
    </g>${MOODS[mood].extra(c)}</g>`;
}

// First tap: it sits up in a random mood. Second: it offers Surprise me.
// Another tap, or a while alone, and it goes back to its ball.
export function playfulCat(surpriseMe) {
  const coat = Math.random() < .5 ? 'tabby' : 'ginger';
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

  const draw = (inside) => { pet.innerHTML = `<svg viewBox="0 0 150 80" aria-hidden="true">${inside}</svg>`; };
  let taps = 0, last, timer;
  const play = () => { clearTimeout(timer); taps = 0; offer.hidden = true; says.textContent = ''; draw(PLAYING[coat]); };
  pet.onclick = () => {
    clearTimeout(timer);
    if (++taps > 2) return play();
    if (taps === 1) {
      const moods = Object.keys(MOODS).filter((m) => m !== last);
      last = moods[Math.floor(Math.random() * moods.length)];
      draw(sitting(coat, last));
      says.textContent = `The cat ${MOODS[last].says}`;
    } else offer.hidden = false;
    timer = setTimeout(play, taps === 1 ? 8000 : 12000);
  };
  offer.onclick = () => { play(); surpriseMe(); };
  play();
  return box;
}
