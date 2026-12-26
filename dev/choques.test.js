// Reglas de los choques entre tejos:  node --test dev/choques.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Corre el código de public/host.html sin pantalla: medidas, choques y el cierre de cada tiro.
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'host.html'), 'utf8');
function cut(from, to) {
  const start = html.indexOf(from), end = html.indexOf(to);
  assert.ok(start >= 0 && end > start, `no encontré ${from} … ${to} en host.html`);
  return html.slice(start, end);
}
const game = vm.runInNewContext(`
  let target, landed, flying, missed, mode = 'single', match;
  const update = () => {}, roundOver = () => false;
  ${cut('const TEJOS', 'const ctx')}
  let slide;
  ${cut('function land(', 'const fmt =')}
  ${cut('// ---- Choques', '// ---- Dibujo')}
  ({
    LANE, START, ZONE_Y, CM, MAX_DIST, TEJO_R, TARGET_R, STEP, separate, startSlide,
    set(yellow, discs) { target = yellow; landed = discs; missed = null; },
    // Tira y mueve todo hasta que quede quieto, mirando cada paso. \`to\`: donde frenaría sin chocar.
    shoot(to, yellow, check = () => {}) {
      flying = { to, yellow };
      startSliding(flying, 0);
      const discs = slide.discs;
      check(discs);
      for (let now = 0; slide; now += STEP * 999) {
        if (now > 10000) throw Error('a los 10 segundos todavía se mueven');
        advance(now);
        check(discs);
      }
      return discs;
    },
    state: () => ({ target, landed, missed, ranking: ranking() }),
  });
`);
const { LANE, START, ZONE_Y, CM, MAX_DIST, TEJO_R, TARGET_R } = game;

const TOLERANCE = 0.005; // margen del cálculo: 0,1 mm de pista

// Donde queda clavado un tiro sin choques (la cuenta de throwTejo).
const today = (power, angle) => ({ x: START.x + Math.sin(angle) * power * MAX_DIST, y: START.y - Math.cos(angle) * power * MAX_DIST });
const inside = (d) => d.x > LANE.x0 && d.x < LANE.x1 && d.y > LANE.y0 && d.y < LANE.y1;
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
const at = (x, y) => ({ x, y });

// Partidas de 16 tiros apuntados al amarillo, para que choquen mucho. Dos de cada tres empiezan con
// el amarillo contra un borde o un rincón, a veces montado encima.
function playGames(check, after = () => {}) {
  let seed = 5, hits = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let g = 0; g < 180; g++) {
    const gap = g % 2 ? TARGET_R : 1 + rnd() * TARGET_R; // del centro del amarillo al borde
    const start = at(
      g % 3 ? (g % 4 < 2 ? LANE.x0 + gap : LANE.x1 - gap) : LANE.x0 + TARGET_R + rnd() * (LANE.x1 - LANE.x0 - 2 * TARGET_R),
      g % 3 === 2 ? LANE.y0 + gap : LANE.y0 + TARGET_R + rnd() * 300);
    const yellow = { ...start };
    game.set(yellow, []);
    for (let k = 0; k < 16; k++) {
      const discs = game.shoot(at(yellow.x + (rnd() - 0.5) * 70, yellow.y - rnd() * 90 + 20), false, (all) => check(all, start));
      after(discs);
      if (discs.some((d) => d.hit)) hits++;
    }
  }
  assert.ok(hits > 1500, `solo ${hits} tiros con choque: la prueba no está probando nada`);
}

test('sin choques, el tejo llega igual de lejos que antes', () => {
  for (let power = 0.05; power <= 1; power += 0.05) {
    for (const angle of [-0.4, -0.1, 0, 0.07, 0.4]) {
      const to = today(power, angle);
      const far = at(LANE.x0 + TARGET_R, LANE.y1 - TARGET_R); // el amarillo, fuera del camino
      game.set(far, []);
      game.shoot(to);
      assert.ok(near(game.state().landed[0], to), `fuerza ${power}, ángulo ${angle}`);

      // El tiro del amarillo: vale o se repite según dónde queda.
      game.set(null, []);
      game.shoot(to, true);
      const { target, missed } = game.state();
      const valid = inside(to) && to.y < ZONE_Y;
      assert.ok(near(valid ? target : missed, to), `amarillo con fuerza ${power}, ángulo ${angle}`);
      assert.equal(valid ? missed : target, null);
    }
  }
});

test('los tejos nunca quedan encimados, ni siquiera mientras se mueven', () => {
  playGames((discs) => {
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        const a = discs[i], b = discs[j];
        const overlap = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(overlap < TOLERANCE, `encimados ${overlap.toFixed(3)} unidades`);
      }
    }
  });
});

test('el amarillo golpeado rebota en el borde y no sale de la pista', () => {
  let againstEdge = 0;
  playGames((discs, start) => {
    const y = discs.find((d) => d.yellow);
    const r = y.r;
    // Cuánto puede acercarse a cada borde: su radio, o menos si ya había quedado montado.
    const beyond = Math.max(
      Math.min(LANE.x0 + r, start.x) - y.x, y.x - Math.max(LANE.x1 - r, start.x),
      Math.min(LANE.y0 + r, start.y) - y.y, y.y - Math.max(LANE.y1 - r, start.y));
    assert.ok(beyond < TOLERANCE && inside(y), `el amarillo quedó en ${y.x}, ${y.y}`);
    if (y.hit && (y.x < LANE.x0 + r + 0.01 || y.x > LANE.x1 - r - 0.01)) againstEdge++;
  });
  assert.ok(againstEdge > 0, 'el amarillo nunca llegó al borde');
});

test('el rebote separa al amarillo del vecino en el mismo paso', () => {
  const edge = LANE.y0 + TARGET_R;
  const yellow = { x: 200, y: edge - 0.2, r: TARGET_R, yellow: true, hit: true, vx: 0, vy: -100, wall: [LANE.x0 + TARGET_R, LANE.x1 - TARGET_R, edge, LANE.y1 - TARGET_R] };
  const other = { x: 200, y: edge + TARGET_R + TEJO_R - 0.1, r: TEJO_R, vx: 0, vy: 0 };
  game.separate([yellow, other]);
  assert.ok(other.y - yellow.y > TARGET_R + TEJO_R - TOLERANCE);
  assert.ok(yellow.y >= edge - TOLERANCE && yellow.vy > 0);
});

test('un roce a un amarillo montado en el borde no lo mete de un salto', () => {
  const yellow = at(LANE.x0 + 2, 400);
  game.set(yellow, []);
  const discs = game.shoot(at(LANE.x0 + 2, 400 + TARGET_R + TEJO_R - 1));
  assert.ok(discs.some((d) => d.hit), 'no lo tocó');
  assert.ok(Math.hypot(yellow.x - (LANE.x0 + 2), yellow.y - 400) < 3, `saltó a ${yellow.x}, ${yellow.y}`);
});

test('si el amarillo se mueve, se vuelven a medir todos los tejos, y vale aunque quede en el primer tercio', () => {
  const yellow = at(200, ZONE_Y - 1);
  const previous = { x: 280, y: 500, dist: Math.hypot(80, ZONE_Y - 501) * CM };
  const before = previous.dist;
  game.set(yellow, [previous]);
  game.shoot(at(200, 560)); // cae apenas más allá del amarillo y lo empuja hacia la salida
  const { target, landed, missed } = game.state();
  assert.ok(target === yellow && yellow.y > ZONE_Y && missed === null);
  assert.notEqual(previous.dist, before);
  for (const d of landed) assert.equal(d.dist, Math.hypot(d.x - yellow.x, d.y - yellow.y) * CM);
});

test('un tejo sacado de la pista por un golpe deja de contar y queda a la vista', () => {
  for (const [spot, aim] of [
    [at(200, LANE.y0 + 2), at(200, LANE.y0)],          // por el fondo
    [at(LANE.x1 - 3, 400), at(LANE.x1 - 22, 395)],     // por la derecha
    [at(LANE.x0 + 3, 400), at(LANE.x0 + 22, 395)],     // por la izquierda
    [at(200, 170), today(1, 0)],                       // de lleno y de cerca: saldría de la pantalla
  ]) {
    game.set(at(100, 300), [spot]);
    game.shoot(aim);
    const { ranking } = game.state();
    assert.ok(spot.out && !inside(spot), `no salió: ${spot.x}, ${spot.y}`);
    assert.ok(spot.x >= TEJO_R && spot.x <= 400 - TEJO_R && spot.y >= TEJO_R, `fuera de la pantalla: ${spot.x}, ${spot.y}`);
    assert.equal(ranking.length, 1);
    assert.ok(!ranking.includes(spot));
  }
});

test('un tiro más fuerte desliza más y corre más al tejo que golpea', () => {
  const slid = (power) => game.startSlide(today(power, 0)).y - today(power, 0).y;
  assert.ok(slid(0.9) > slid(0.6) && slid(0.6) > slid(0.3) && slid(0.3) > 0);

  // Mientras lo alcance deslizando: más fuerte que eso, cae más allá y le pasa por arriba.
  for (const away of [350, 520, 700]) {
    const reach = away - 2 * TEJO_R; // largo del tiro que apenas lo toca
    const longest = reach / 0.8;     // cae justo donde empieza a tocarlo
    let before = 0;
    for (let i = 1; i <= 8; i++) {
      const length = reach + ((longest - reach) * i) / 8;
      const resting = at(START.x, START.y - away);
      game.set(at(40, 900), [resting]);
      game.shoot(at(START.x, START.y - length));
      const moved = START.y - away - resting.y;
      assert.ok(moved > before, `tejo a ${away}: con más fuerza corrió ${moved.toFixed(1)} y antes ${before.toFixed(1)}`);
      before = moved;
    }
  }
});

test('un tiro fuerte pasa por arriba de los tejos que están antes de donde cae', () => {
  const resting = at(200, 600), to = today(0.9, 0);
  game.set(at(40, 900), [resting]);
  game.shoot(to);
  assert.ok(near(resting, at(200, 600)));
  assert.ok(near(game.state().landed[1], to));
});
