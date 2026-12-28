// Clawd, the little Claude Code mascot, in a different anime costume each time the menu opens.
// Pixel art on a 48 by 38 grid. The bare Clawd: body 10-38 by 18-32, face above 27, clothes below.

// Each box is 'x y width height'.
const px = (colour, ...boxes) => `<path fill="${colour}" d="${boxes.map((b) => { const [x, y, w, h] = b.split(' '); return `M${x} ${y}h${w}v${h}h-${w}z`; }).join('')}"/>`;
const SKIN = '#d97757', INK = '#1a1210', BLACK = '#23262f', WHITE = '#f4f7fb', STEEL = '#dfe5ea', GREY = '#8b95a1', RED = '#e0342f', YELLOW = '#ffd23f';

// The Hidden Leaf symbol, traced from Naruto's own headband and mirrored. Too fine for the grid, so drawn as a line.
const leaf = (colour, x, y) => `<path transform="translate(${x} ${y}) scale(-.026 .026) translate(-335 -162)" shape-rendering="geometricPrecision" fill="none" stroke="${colour}" stroke-width="19"
  d="M443 73L401 110C380 76 325 72 290 102C272 118 266 135 258 160L228 240C290 250 340 252 368 226C400 196 396 142 358 126C325 114 298 138 302 166C306 194 340 200 350 178M254 178L288 240"/>`;
// Light catching the lower edge of a grey groove makes it look cut into the metal.
const LEAF = leaf('#f1f5f8', 24.25, 16.8) + leaf('#87919c', 24, 16.5);

// `front` goes over the face, `prop` in the hand on the right.
const COSTUMES = {
  Naruto: {
    sleeve: '#ff8a1f', trousers: '#ff8a1f', shoes: '#2e4a86',
    clothes: px('#ff8a1f', '10 27 28 5') + px(BLACK, '10 27 28 2', '23 29 2 3') + px('#4a525c', '18 27 12 1'),
    front: px(YELLOW, '9 13 30 4', '11 10 4 3', '12 8 2 2', '17 9 4 4', '18 6 2 3', '23 8 4 5', '24 5 2 3', '29 9 4 4', '30 6 2 3', '34 10 4 3', '36 8 2 2', '7 14 2 3', '39 14 2 3', '8 17 2 4', '38 17 2 4')
      + px('#e0a51d', '15 13 1 3', '21 12 1 4', '27 12 1 4', '33 13 1 3')
      + px(BLACK, '9 13 30 7') + px('#b9c2cc', '14 13 20 7') + px('#dde4ea', '14 13 20 1', '18 14 3 6', '28 14 1 6')
      + px('#6b757e', '15 14 1 1', '15 16 1 1', '15 18 1 1', '32 14 1 1', '32 16 1 1', '32 18 1 1') + LEAF
      + px('#8f4327', '11 22 3 1', '11 24 3 1', '11 26 3 1', '34 22 3 1', '34 24 3 1', '34 26 3 1'),
    prop: px(GREY, '41 9 1 2', '40 11 3 5', '40 26 3 1', '40 27 1 1', '42 27 1 1', '40 28 3 1') + px('#c7b08a', '41 16 1 10'),
  },
  'Satoru Gojo': {
    sleeve: '#2f365a', trousers: '#2f365a', shoes: '#4a525c',
    clothes: px('#2f365a', '10 27 28 5') + px('#4b5586', '10 27 28 1', '23 28 1 4') + px(YELLOW, '14 29 1 1'),
    front: px(WHITE, '10 14 28 6', '10 11 3 3', '13 9 4 5', '14 7 2 2', '18 7 5 7', '19 4 3 3', '24 8 4 6', '25 5 2 3', '29 7 4 7', '30 5 2 2', '34 10 4 4', '35 8 2 2')
      + px('#b7c5d8', '13 13 1 4', '17 12 1 5', '23 11 1 6', '28 12 1 5', '33 12 1 4', '10 19 28 1')
      + px('#15171d', '10 20 28 5') + px('#3a3f4b', '10 20 28 1'),
    prop: px('#7b3ff2', '40 15 4 6', '39 16 6 4') + px('#c9a6ff', '41 16 2 2'),
  },
  'Ash Ketchum': {
    sleeve: '#2f6fe0', trousers: '#4a525c', shoes: RED,
    clothes: px('#2f6fe0', '10 27 8 5', '30 27 8 5') + px(WHITE, '18 27 12 5') + px(RED, '18 30 12 2') + px(YELLOW, '17 27 1 5', '30 27 1 5') + px('#39b36b', '12 27 2 5', '34 27 2 5'),
    front: px('#1d1d22', '8 17 3 5', '7 19 1 2', '37 17 3 5', '40 19 1 2', '11 19 4 2', '33 19 4 2', '17 19 3 1', '28 19 3 1')
      + px('#e23b3b', '12 10 24 7', '14 8 20 2', '17 7 14 1') + px('#1d1d22', '19 10 10 1', '18 11 1 6', '29 11 1 6') + px('#37c26b', '22 12 4 4') + px('#b52626', '9 17 30 2')
      + px('#8f4327', '12 25 2 1', '13 26 2 1', '34 25 2 1', '33 26 2 1'),
    prop: px('#6b757e', '40 15 4 8', '38 17 8 4', '39 16 6 6') + px(RED, '40 16 4 1', '39 17 6 1') + px(WHITE, '39 20 6 1', '40 21 4 1', '41 18 2 2'),
  },
  Deku: {
    sleeve: '#1f9a7a', trousers: '#1f9a7a', shoes: RED, hand: WHITE,
    clothes: px('#1f9a7a', '10 27 28 5') + px('#d8f5ea', '14 27 1 4', '33 27 1 4') + px(RED, '10 31 28 1') + px(STEEL, '17 27 14 2', '19 29 10 1') + px('#4a525c', '20 28 1 1', '23 28 2 1', '27 28 1 1'),
    front: px('#2a6b50', '8 13 32 5', '7 15 34 4', '10 10 5 3', '16 8 5 5', '21 10 6 4', '27 7 5 6', '33 10 5 3', '8 19 4 3', '36 19 4 3', '14 19 3 1', '21 19 3 1', '28 19 3 1')
      + px('#3fa67c', '11 11 3 1', '17 9 3 1', '28 8 3 1', '34 11 3 1', '13 15 4 1', '25 14 4 1') + px('#16372a', '15 13 1 4', '22 14 1 4', '32 13 1 4', '10 17 1 4', '37 17 1 4')
      + px('#8f4327', '12 24 1 1', '14 25 1 1', '12 26 1 1', '35 24 1 1', '33 25 1 1', '35 26 1 1'),
    prop: `<g class="clawd-spark">${px('#35d98b', '43 13 1 3', '44 15 2 1', '45 16 1 3', '40 17 1 2', '41 18 1 2', '44 26 1 2', '43 27 1 2')}</g>`,
  },
  Tanjiro: {
    sleeve: '#2f9e7d', trousers: '#4a525c', shoes: WHITE,
    clothes: px('#2f9e7d', '10 27 8 5', '30 27 8 5') + px('#15171d', '10 27 2 2', '14 27 2 2', '12 29 2 2', '16 29 2 2', '10 31 2 1', '14 31 2 1', '32 27 2 2', '36 27 2 2', '30 29 2 2', '34 29 2 2', '32 31 2 1', '36 31 2 1')
      + px('#3a3f4b', '18 27 12 4') + px(WHITE, '18 31 12 1', '22 27 1 1', '25 27 1 1') + px(STEEL, '23 29 2 1'),
    front: px('#6b2230', '9 13 30 4', '8 11 4 3', '13 9 5 4', '12 7 2 2', '19 8 5 5', '20 6 2 2', '25 9 5 4', '28 7 3 2', '31 10 5 3', '35 8 3 3', '7 14 2 3', '39 14 2 3', '9 17 4 5', '35 17 4 5', '13 17 3 2', '20 17 3 1')
      + px('#a33a3f', '9 12 2 1', '14 10 3 1', '20 9 3 1', '26 10 3 1', '32 11 3 1', '10 20 1 2', '37 20 1 2', '17 14 1 3', '30 14 1 2')
      + px('#8e1f22', '26 17 3 1', '27 18 4 1', '28 19 2 1', '31 19 1 1')
      + px('#4a525c', '8 25 1 1', '39 25 1 1') + px(WHITE, '7 26 3 5', '38 26 3 5') + px(RED, '8 27 1 1', '39 27 1 1') + px(BLACK, '7 30 3 1', '38 30 3 1'),
    prop: px('#3a3f4b', '41 5 1 16') + px(GREY, '42 6 1 15') + px('#c7b08a', '39 21 5 1') + px('#6b2230', '41 22 2 6'),
  },
  'Levi Ackerman': {
    sleeve: '#9a6b42', trousers: '#ece7dc', shoes: '#5a3a25',
    back: px('#3c6b45', '8 26 32 7', '9 25 30 1'),
    clothes: px('#9a6b42', '15 27 18 5') + px('#4c8557', '10 27 5 5', '33 27 5 5') + px('#3c6b45', '14 27 1 5', '33 27 1 5') + px('#c3cfdf', '20 27 8 5') + px('#5a3a25', '18 27 1 5', '29 27 1 5') + px('#ffffff', '21 27 6 2', '22 29 4 2') + px('#9fb0c4', '23 28 1 2', '25 28 1 1'),
    front: px(SKIN, '15 21 4 1', '29 21 4 1') + px('#2b2324', '15 21 4 .5', '29 21 4 .5')
      + px('#2b2324', '11 12 26 5', '13 10 22 2', '16 9 14 1', '9 14 5 7', '34 14 5 7', '14 17 3 2', '31 17 3 2', '17 17 2 1', '26 17 4 1')
      + px('#57433d', '14 11 6 1', '25 11 7 1', '12 14 1 5', '35 14 1 5', '22 12 1 4', '18 13 1 3', '28 13 1 3'),
    prop: px(STEEL, '41 5 2 16') + px(GREY, '41 9 2 .5', '41 13 2 .5', '41 17 2 .5') + px('#4a525c', '40 21 4 1', '41 22 2 6'),
  },
};

const OPEN = px(INK, '16 21 2 4', '30 21 2 4');
const HAPPY = px(INK, '15 21 4 1', '14 22 2 2', '18 22 2 2', '29 21 4 1', '28 22 2 2', '32 22 2 2');
const SMILE = px(INK, '21 25 1 1', '22 26 4 1', '26 25 1 1');
const LAUGH = px('#7a2418', '21 25 6 1', '22 26 4 1');
const float = (n, drawing) => `<g class="clawd-float f${n}">${drawing}</g>`;

// Each is a face, and what floats beside him. The moves are in style.css under the same name.
const MOODS = {
  idle: [OPEN, ''],
  waving: [OPEN + SMILE, ''],
  fun: [HAPPY + LAUGH, float(1, px('#f4b936', '3 7 1 3', '2 8 3 1')) + float(2, px('#e8607a', '45 1 1 3', '44 2 3 1')) + float(3, px('#4fa3d8', '6 1 1 3', '5 2 3 1'))],
  dancing: [HAPPY + SMILE, float(1, px('#b2609e', '4 4 1 5', '5 4 2 1', '6 5 1 1', '2 8 3 2')) + float(2, px('#3f8f86', '46 0 1 5', '44 4 3 2'))],
  sulking: [px(INK, '16 23 2 2', '30 23 2 2', '14 21 3 1', '17 22 2 1', '31 21 3 1', '29 22 2 1', '22 25 4 1', '21 26 1 1', '26 26 1 1'), float(1, px(GREY, '2 6 6 3', '3 5 3 1', '1 7 8 1') + px('#5b9bd5', '3 10 1 2', '6 11 1 2'))],
  sleeping: [px(INK, '15 23 4 1', '29 23 4 1') + px('#7a2418', '23 25 2 2'), float(1, px('#7f9bd0', '5 9 3 1', '6 10 1 1', '5 11 3 1')) + float(2, px('#7f9bd0', '1 2 4 1', '3 3 1 1', '2 4 1 1', '1 5 4 1'))],
};

function draw(c, mood) {
  const [face, beside] = MOODS[mood];
  const hand = c.hand || SKIN;
  return `<svg viewBox="0 0 48 38" aria-hidden="true" shape-rendering="crispEdges"><ellipse cx="24" cy="36.500" rx="16" ry="1" fill="#000" opacity=".2"/>
    <g class="clawd-all ${mood}">
      <g class="clawd-leg a">${px(c.trousers, '10 31 2 3', '32 31 2 3')}${px(c.shoes, '10 34 2 2', '32 34 2 2')}</g>
      <g class="clawd-leg b">${px(c.trousers, '14 31 2 3', '36 31 2 3')}${px(c.shoes, '14 34 2 2', '36 34 2 2')}</g>
      <g class="clawd-body">${c.back || ''}
        <g class="clawd-arm left">${px(c.sleeve, '8 22 5 3')}${px(hand, '5 22 3 3')}</g>
        <g class="clawd-arm right">${c.prop}${px(c.sleeve, '35 22 5 3')}${px(hand, '40 22 3 3')}</g>
        ${px(SKIN, '10 18 28 14')}${c.clothes}<g class="clawd-eyes">${face}</g>${c.front}</g>
      ${beside}</g></svg>`;
}

const another = (options, last) => {
  const rest = Object.keys(options).filter((o) => o !== last);
  return rest[Math.floor(Math.random() * rest.length)];
};

// He moves on to another mood every few seconds, or when tapped.
let worn;
export function dressedClawd() {
  worn = another(COSTUMES, worn);
  const pet = document.createElement('button');
  pet.className = 'clawd';
  pet.setAttribute('aria-label', `Clawd dressed as ${worn}`);
  const costume = COSTUMES[worn];
  let mood, timer;
  const next = () => {
    clearTimeout(timer);
    mood = another(MOODS, mood);
    pet.innerHTML = draw(costume, mood);
    timer = setTimeout(() => { if (pet.offsetParent) next(); }, 4500); // stops once the menu is closed
  };
  pet.onclick = next;
  next();
  return pet;
}
