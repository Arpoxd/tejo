// Datos de ejemplo de los bocetos y el dibujo de la pista.
// El dibujo está copiado sin cambios de dev/pista-madera/dibujo.js (commit 92f0d3e).
const LANE = { x0: 20, x1: 380, y0: 40, y1: 960 };
const ZONE_Y = LANE.y0 + (LANE.y1 - LANE.y0) * 2 / 3;
const START = { x: 200, y: 920 };
const CM = 2, TEJO_R = 14, TARGET_R = 16, YELLOW = '#ffd166';

const WOOD = 'miel'; // tono de la madera
const WOOD_TONES = {
  miel: ['#b67c38', '#ae7433', '#bd8440', '#a86f30', '#b87f3b'],
  clara: ['#d6a963', '#cfa05a', '#dcb06c', '#c99a54', '#d8ab67'],
};
const PLANK_W = 20, BORDER = 10; // ancho de cada tira y del borde verde, en unidades del canvas

// Números "al azar" que salen siempre iguales: la madera y el pasto no cambian al recargar.
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

// Baldosa de pasto que se repite sin costuras: va de fondo en toda la mitad izquierda.
function grassTile(size) {
  const [tile, g] = newCanvas(size, size);
  const rnd = seeded(7);
  g.fillStyle = '#4a7c2f';
  g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  const greens = ['#3b6a24', '#568c35', '#659a3d', '#437529', '#76a847'];
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * size, y = rnd() * size, dx = (rnd() - 0.5) * 5, dy = -3 - rnd() * 6;
    g.strokeStyle = greens[Math.floor(rnd() * greens.length)];
    g.lineWidth = 1 + rnd();
    // Las briznas que salen por un lado entran por el otro.
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + dx, y + oy + dy); g.stroke();
    }
  }
  return tile;
}

// La pista no cambia: se dibuja una sola vez y en cada cuadro se copia.
function drawCourt() {
  const [court, c] = newCanvas(400, 1000);
  const rnd = seeded(11);
  const w = LANE.x1 - LANE.x0, h = LANE.y1 - LANE.y0;
  const line = (x0, y0, x1, y1, color, width = 1) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  };

  // Borde verde, con sombra sobre el pasto.
  c.save();
  c.shadowColor = '#000a';
  c.shadowBlur = 10; // entra en los 10 que quedan hasta el borde del canvas
  c.shadowOffsetY = 4;
  c.fillStyle = '#0f6b3c';
  c.beginPath(); c.roundRect(LANE.x0 - BORDER, LANE.y0 - BORDER, w + 2 * BORDER, h + 2 * BORDER, 10); c.fill();
  c.restore();
  c.lineWidth = 2;
  c.strokeStyle = '#d9f2d055';
  c.beginPath(); c.roundRect(LANE.x0 - BORDER + 1.5, LANE.y0 - BORDER + 1.5, w + 2 * BORDER - 3, h + 2 * BORDER - 3, 9); c.stroke();

  // Tiras de madera a lo largo, con las juntas cortadas a distintas alturas.
  c.save();
  c.beginPath(); c.rect(LANE.x0, LANE.y0, w, h); c.clip();
  for (let x = LANE.x0; x < LANE.x1; x += PLANK_W) {
    for (let y = LANE.y0 - rnd() * 200; y < LANE.y1;) {
      const len = 130 + rnd() * 190;
      c.fillStyle = WOOD_TONES[WOOD][Math.floor(rnd() * WOOD_TONES[WOOD].length)];
      c.fillRect(x, y, PLANK_W, len);
      // Vetas
      for (let i = 0; i < 4; i++) {
        const vx = x + 2 + rnd() * (PLANK_W - 4), bend = (rnd() - 0.5) * 5;
        c.strokeStyle = rnd() < 0.7 ? '#4a280b26' : '#ffe6b824';
        c.lineWidth = 0.6 + rnd();
        c.beginPath(); c.moveTo(vx, y); c.quadraticCurveTo(vx + bend, y + len / 2, vx - bend / 3, y + len); c.stroke();
      }
      line(x, y + 0.5, x + PLANK_W, y + 0.5, '#3b200866');
      y += len;
    }
    line(x + 0.5, LANE.y0, x + 0.5, LANE.y1, '#3b200855');
    line(x + 1.5, LANE.y0, x + 1.5, LANE.y1, '#ffefcf22');
  }
  // Brillo del barniz
  const shine = c.createLinearGradient(LANE.x0, LANE.y0, LANE.x1, LANE.y0 + h * 0.55);
  for (const [stop, color] of [[0.15, '#fff0'], [0.4, '#ffffff1c'], [0.65, '#fff0']]) shine.addColorStop(stop, color);
  c.fillStyle = shine;
  c.fillRect(LANE.x0, LANE.y0, w, h);
  c.restore();
  c.strokeStyle = '#0006';
  c.lineWidth = 2;
  c.strokeRect(LANE.x0, LANE.y0, w, h);

  // Límite de la zona del amarillo y línea de lanzamiento, pintadas de blanco.
  for (const [y, width, color] of [[ZONE_Y, 3, '#fffffff0'], [START.y - 30, 5, '#fff']]) {
    c.setLineDash([10, 10]);
    line(LANE.x0, y + 1.5, LANE.x1, y + 1.5, '#0007', width);
    line(LANE.x0, y, LANE.x1, y, color, width);
  }
  return court;
}

function circle(x, y, r) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
}

// El amarillo se reconoce también sin el color: tiene una estrella y un aro blanco.
function disc(x, y, r, color, alpha = 1, resting = true) {
  ctx.globalAlpha = alpha;
  if (resting) { // sombra de apoyo sobre la madera
    ctx.fillStyle = '#0005';
    circle(x + 2, y + 4, r + 1); ctx.fill();
  }
  if (color === YELLOW) {
    ctx.strokeStyle = '#17110a';
    ctx.lineWidth = 7;
    circle(x, y, r + 2); ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    circle(x, y, r + 2); ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = '#17110a';
  ctx.lineWidth = 3;
  circle(x, y, r); ctx.fill(); ctx.stroke();
  if (color === YELLOW) {
    ctx.fillStyle = '#4a3000';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2, d = r * (i % 2 ? 0.29 : 0.66);
      ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.fill();
  } else {
    ctx.strokeStyle = '#ffffff80';
    ctx.lineWidth = 1.5;
    circle(x, y, r - 3.5); ctx.stroke();
    ctx.fillStyle = '#fff6';
    circle(x - r * 0.3, y - r * 0.3, r * 0.3); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function label(x, y, n) {
  ctx.font = 'bold 15px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#000';
  ctx.strokeText(n, x, y + 1);
  ctx.fillStyle = '#fff';
  ctx.fillText(n, x, y + 1);
}


// ---- Ejemplo: partida 2 de 3, el primer jugador ya ganó la primera ----

let ctx; // lo usan disc() y label()
const query = new URLSearchParams(location.search);
// Las tres ideas nuevas se sacan por separado: ?sin=nombre,marcador,ganaste
const off = (query.get('sin') || '').split(',');
const has = (key) => !off.includes(key);
// ?nombres=largos|repetidos|anchos|sin  (20 letras es el máximo que acepta el servidor)
const NAMES = {
  comunes: ['Leandro', 'Sofi', 'Martín'],
  largos: ['María de los Ángeles', 'Juan Sebastián López', 'Maximiliano Giménez'],
  repetidos: ['Sofi', 'Sofi 2', 'Sofi 3'],
  anchos: ['W'.repeat(20), 'M'.repeat(20), 'O'.repeat(20)],
  sin: ['Celular 1', 'Celular 2', 'Celular 3'],
};
const names = NAMES[has('nombre') ? query.get('nombres') || 'comunes' : 'sin'];
// Los dos primeros juegan; el tercero mira.
const players = ['#e63946', '#2f6bff', '#06d6a0'].map((color, i) => ({ name: names[i], color }));
const target = { x: 212, y: 270 };
// En orden de tiro: se turnan y empieza el segundo jugador, porque el primero tiró el amarillo.
const THROWS = [
  [150, 430], [305, 350], [176, 279], [120, 190], [262, 232], [95, 620], [214, 232], [290, 130],
  [130, 720], [222, 305], [330, 520], [258, 300], [205, 560], [160, 250], [80, 380], [270, 420],
].map(([x, y], i) => ({ x, y, p: i % 2 ? 0 : 1, dist: Math.hypot(x - target.x, y - target.y) * CM }));
const SINGLE = THROWS.filter((t) => t.p === 0); // single player: los 8 tiros del primero
const fmt = (cm) => (cm < 100 ? `${Math.round(cm)} cm` : `${(cm / 100).toFixed(2)} m`);
const ranking = (landed) => [...landed].sort((a, b) => a.dist - b.dist).slice(0, 3);
const left = (landed, p) => 8 - landed.filter((t) => t.p === p).length;

// Cancha quieta: tejos caídos, "next" es el que espera en la línea de lanzamiento y
// "missed" dibuja el amarillo que cayó fuera de zona (sin amarillo en juego).
function paintCourt(canvas, landed, { next, yellow = true, missed } = {}) {
  ctx = canvas.getContext('2d');
  ctx.drawImage(drawCourt(), 0, 0);
  if (yellow) disc(target.x, target.y, TARGET_R, YELLOW);
  if (missed) disc(missed.x, missed.y, TARGET_R, YELLOW, 0.45);
  const top = ranking(landed);
  for (const t of landed) {
    disc(t.x, t.y, TEJO_R, players[t.p].color);
    const pos = top.indexOf(t);
    if (pos >= 0) label(t.x, t.y, pos + 1);
  }
  if (next) disc(START.x, START.y, next === YELLOW ? TARGET_R : TEJO_R, next);
}

const dot = (color) => `<span class="dot" style="background:${color}"></span>`;
const discs = (color, n) => `<span class="discs">${Array.from({ length: 8 }, (_, i) => `<i ${i < n ? `style="background:${color}"` : 'class="used"'}></i>`).join('')}</span>`;
// Marca de anotación: no es parte del diseño.
const idea = (key) => (has(key) ? '<em class="idea">idea nueva</em>' : '');

const style = ['a', 'b', 'c'].includes(query.get('estilo')) ? query.get('estilo') : 'a';
document.documentElement.className = `estilo-${style}`;
document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="estilo-${style}.css">`);
