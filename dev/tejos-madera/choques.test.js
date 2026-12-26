// Comprobaciones de los choques de la maqueta:  node --test dev/tejos-madera/choques.test.js
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { game } = require('./maqueta.js');

// Las medidas y la física tal como quedan en la página de la maqueta (con su ancho de pista).
const html = game(new URLSearchParams());
const cut = (from, to) => html.slice(html.indexOf(from), html.indexOf(to));
const context = vm.createContext();
const { LANE, START, MAX_DIST, TEJO_R, YELLOW_R, ZONE_Y, CM, tune, startSlide, stepDiscs, separate, moving } = vm.runInContext(
  cut('const TEJOS', 'const ctx') + cut('// ---- Choques', '// ---- Tejos de madera') +
  ';({ LANE, START, MAX_DIST, TEJO_R, YELLOW_R, ZONE_Y, CM, tune, startSlide, stepDiscs, separate, moving })', context);

// Ejecuta el cierre del tiro de la maqueta sin dibujar ni enviar mensajes a los celulares.
const playShot = vm.runInContext(`(target, landed, to) => {
  const mode = 'single', update = () => {};
  let flying = { to, color: COLORS[0] };
  ${cut('function land()', 'const fmt =')}
  ${cut('let slide = null;', 'function drawMoved()')}
  startSliding(flying, 0);
  for (let now = 50; slide && now <= 10000; now += 50) advance(now);
  if (slide) throw Error('el tiro no terminó');
  return { target, ranking: ranking() };
}`, context);

// Los extremos y el valor inicial de las dos barras de la maqueta.
const SETTINGS = [0.05, 0.2, 0.45].flatMap((slide) => [0.4, 1, 2].map((push) => ({ slide, push })));

// Donde hoy queda clavado un tiro (la cuenta de throwTejo en public/host.html).
const today = (power, angle) => ({ x: START.x + Math.sin(angle) * power * MAX_DIST, y: START.y - Math.cos(angle) * power * MAX_DIST });
// El tiro que frenaría en (x, y) si no chocara.
const shotTo = (x, y) => ({ ...startSlide({ x, y }), r: TEJO_R });
const still = (x, y, r = TEJO_R, yellow = false) => ({ x, y, r, yellow, vx: 0, vy: 0 });
const yellowAt = (x, y) => still(x, y, YELLOW_R, true);

// Mueve todo hasta que se quede quieto, mirando cada paso.
function run(discs, check = () => {}) {
  for (const d of discs) d.hit = false;
  separate(discs);
  check(discs);
  for (let steps = 0; moving(discs); steps++) {
    assert.ok(steps < 6000, 'a los 10 segundos todavía se mueven');
    stepDiscs(discs);
    check(discs);
  }
}

// Números "al azar" repetibles.
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Partidas de 16 tiros apuntados al amarillo, para que choquen mucho. Un tercio con el amarillo
// en un rincón o contra un borde.
function playGames(check, after = () => {}) {
  let hits = 0;
  for (const settings of SETTINGS) {
    Object.assign(tune, settings);
    const rnd = seeded(5);
    for (let g = 0; g < 60; g++) {
      const edge = () => [LANE.x0 + YELLOW_R, LANE.x1 - YELLOW_R][g % 2];
      const yellow = yellowAt(
        g % 3 ? LANE.x0 + YELLOW_R + rnd() * (LANE.x1 - LANE.x0 - 2 * YELLOW_R) : edge(),
        g % 3 || g % 2 ? LANE.y0 + YELLOW_R + rnd() * 300 : LANE.y0 + YELLOW_R);
      const discs = [yellow];
      for (let k = 0; k < 16; k++) {
        discs.push(shotTo(yellow.x + (rnd() - 0.5) * 70, yellow.y - rnd() * 90 + 20));
        run(discs, check);
        after(discs);
        if (discs.some((d) => d.hit)) hits++;
      }
    }
  }
  assert.ok(hits > 3000, `solo ${hits} tiros con choque: la prueba no está probando nada`);
}

test('los tejos nunca quedan encimados, ni siquiera mientras se mueven', () => {
  playGames((discs) => {
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        const a = discs[i], b = discs[j];
        if (a.out || b.out) continue; // el que salió ya no está sobre la madera
        const overlap = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(overlap < 0.05, `encimados ${overlap.toFixed(3)} unidades`);
      }
    }
  });
});

test('el rebote separa al amarillo del vecino en el mismo paso', () => {
  const edge = LANE.y0 + YELLOW_R;
  const y = yellowAt(START.x, edge - 0.2);
  y.hit = true;
  y.vy = -100;
  const other = still(y.x, edge + YELLOW_R + TEJO_R - 0.1);
  separate([y, other]);
  assert.ok(other.y - y.y > YELLOW_R + TEJO_R - 0.05);
  assert.ok(y.y >= edge && y.vy > 0);
});

test('el amarillo golpeado rebota en el borde y no sale de la pista', () => {
  let againstEdge = 0;
  playGames((discs) => {
    const y = discs[0];
    assert.ok(y.x >= LANE.x0 + y.r - 1e-6 && y.x <= LANE.x1 - y.r + 1e-6 && y.y >= LANE.y0 + y.r - 1e-6 && y.y <= LANE.y1 - y.r + 1e-6,
      `el amarillo quedó en ${y.x.toFixed(1)}, ${y.y.toFixed(1)}`);
    if (y.hit && (y.x < LANE.x0 + y.r + 0.01 || y.x > LANE.x1 - y.r - 0.01 || y.y < LANE.y0 + y.r + 0.01)) againstEdge++;
  });
  assert.ok(againstEdge > 0, 'el amarillo nunca llegó al borde');
});

test('sin choques, el tejo frena donde hoy queda clavado', () => {
  for (const settings of SETTINGS) {
    Object.assign(tune, settings);
    for (let power = 0.05; power <= 1; power += 0.05) {
      for (const angle of [-0.4, -0.1, 0, 0.07, 0.4]) {
        const to = today(power, angle);
        const disc = shotTo(to.x, to.y);
        const far = still(LANE.x0 + TEJO_R, LANE.y1 - TEJO_R); // hay otro tejo, fuera del camino
        run([far, disc]);
        assert.ok(Math.hypot(disc.x - to.x, disc.y - to.y) < 1e-6, `fuerza ${power}, ángulo ${angle}: frenó en ${disc.x}, ${disc.y}`);
      }
    }
  }
});

test('el amarillo empujado al primer tercio sigue valiendo y se actualizan las distancias', () => {
  Object.assign(tune, { slide: 0.2, push: 1 });
  const y = yellowAt(START.x, ZONE_Y - 1);
  const previous = { x: START.x + 80, y: 500, inLane: true, dist: Math.hypot(80, y.y - 500) * CM };
  const landed = [previous];
  // Cae apenas por encima del amarillo y lo empuja hacia la línea de salida.
  const result = playShot(y, landed, { x: START.x, y: 560 });
  assert.ok(y.y > ZONE_Y && y.y <= LANE.y1 - YELLOW_R);
  assert.strictEqual(result.target, y);
  for (const t of landed) assert.equal(t.dist, Math.hypot(t.x - y.x, t.y - y.y) * CM);
});

test('un tejo expulsado por un golpe deja de contar', () => {
  Object.assign(tune, { slide: 0.2, push: 1 });
  const nearEdge = { x: START.x, y: LANE.y0 + 2, inLane: true };
  const { ranking } = playShot(yellowAt(100, 300), [nearEdge], { x: START.x, y: LANE.y0 });
  assert.ok(nearEdge.hit && nearEdge.out && nearEdge.y < LANE.y0);
  assert.equal(ranking.length, 1);
  assert.ok(!ranking.includes(nearEdge));
});

test('un tiro más fuerte desliza más antes de frenar', () => {
  for (const settings of SETTINGS) {
    Object.assign(tune, settings);
    const slide = (to) => startSlide(to).y - to.y;
    assert.ok(slide(today(0.9, 0)) > slide(today(0.3, 0)));
  }
});

test('un tiro más fuerte corre más al tejo que golpea', () => {
  // Vale mientras el tejo lo alcance deslizando o tocando la madera antes de su centro: más
  // fuerte que eso, cae más allá y le pasa por arriba.
  for (const settings of SETTINGS) {
    Object.assign(tune, settings);
    for (const away of [350, 520, 700]) {
      for (const offset of [0, 12]) { // de lleno y de costado
        const reach = away - Math.sqrt((2 * TEJO_R) ** 2 - offset ** 2); // largo del tiro que apenas lo toca
        const longest = reach / (1 - tune.slide);                        // cae justo donde empieza a tocarlo
        let before = 0;
        for (let i = 1; i <= 8; i++) {
          const length = reach + ((longest - reach) * i) / 8;
          const resting = still(START.x + offset, START.y - away);
          run([resting, shotTo(START.x, START.y - length)]);
          const moved = Math.hypot(resting.x - START.x - offset, resting.y - START.y + away);
          assert.ok(moved > before, `desliza ${tune.slide}, empuja ${tune.push}, tejo a ${away}: con más fuerza corrió ${moved.toFixed(1)} y antes ${before.toFixed(1)}`);
          before = moved;
        }
      }
    }
  }
});
