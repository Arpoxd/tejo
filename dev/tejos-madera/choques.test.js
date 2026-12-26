// Comprobaciones de los choques de la maqueta:  node --test dev/tejos-madera/choques.test.js
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { game } = require('./maqueta.js');

// Las medidas y la física tal como quedan en la página de la maqueta (con su ancho de pista).
const html = game(new URLSearchParams());
const cut = (from, to) => html.slice(html.indexOf(from), html.indexOf(to));
const { LANE, START, MAX_DIST, TEJO_R, YELLOW_R, tune, startSlide, stepDiscs, separate, moving } = vm.runInNewContext(
  cut('const TEJOS', 'const ctx') + cut('// ---- Choques', '// ---- Tejos de madera') +
  ';({ LANE, START, MAX_DIST, TEJO_R, YELLOW_R, tune, startSlide, stepDiscs, separate, moving })');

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

// Margen del cálculo: 0,005 unidades son 0,1 mm de pista.
const TOLERANCE = 0.005;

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
        const overlap = a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
        assert.ok(overlap < TOLERANCE, `encimados ${overlap.toFixed(3)} unidades`);
      }
    }
  });
});

test('el amarillo golpeado rebota en el borde y no sale de la pista', () => {
  let againstEdge = 0;
  playGames((discs) => {
    const y = discs[0];
    const beyond = Math.max(LANE.x0 + y.r - y.x, y.x - (LANE.x1 - y.r), LANE.y0 + y.r - y.y, y.y - (LANE.y1 - y.r));
    assert.ok(beyond < TOLERANCE,
      `el amarillo quedó en ${y.x.toFixed(1)}, ${y.y.toFixed(1)}`);
    if (y.hit && (y.x < LANE.x0 + y.r + 0.01 || y.x > LANE.x1 - y.r - 0.01 || y.y < LANE.y0 + y.r + 0.01)) againstEdge++;
  });
  assert.ok(againstEdge > 0, 'el amarillo nunca llegó al borde');
});

test('el tejo sacado de un golpe queda afuera y a la vista', () => {
  let knocked = 0;
  playGames(() => {}, (discs) => {
    for (const d of discs) {
      if (!d.out) continue;
      assert.ok(d.x <= LANE.x0 || d.x >= LANE.x1 || d.y <= LANE.y0 || d.y >= LANE.y1, `salió y quedó dentro: ${d.x}, ${d.y}`);
      if (d.hit) d.knocked = true;
      if (!d.knocked) continue;
      knocked++;
      assert.ok(d.x >= d.r && d.x <= 400 - d.r && d.y >= d.r && d.y <= 1000 - d.r, `no se ve entero: ${d.x}, ${d.y}`);
    }
  });
  assert.ok(knocked > 100, `solo ${knocked}: la prueba no está probando nada`);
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

test('un tiro más fuerte corre más al tejo que golpea', () => {
  // Vale mientras el tejo lo alcance deslizando o tocando la madera antes de su centro: más
  // fuerte que eso, cae más allá y le pasa por arriba.
  for (const settings of SETTINGS) {
    Object.assign(tune, settings);
    for (const away of [350, 520, 700]) {
      for (const offset of [0, 12]) { // de lleno y de costado
        const reach = away - Math.sqrt((2 * TEJO_R) ** 2 - offset ** 2); // largo del tiro que apenas lo toca
        const longest = reach / (1 - tune.slide);                        // cae justo donde empieza a tocarlo
        let before = 0, wasOut = false;
        for (let i = 1; i <= 8; i++) {
          const length = reach + ((longest - reach) * i) / 8;
          const resting = still(START.x + offset, START.y - away);
          run([resting, shotTo(START.x, START.y - length)]);
          const moved = Math.hypot(resting.x - START.x - offset, resting.y - START.y + away);
          // Si lo saca de la pista frena junto al borde, así que alcanza con que más fuerza también lo saque.
          assert.ok(resting.out || (!wasOut && moved > before), `desliza ${tune.slide}, empuja ${tune.push}, tejo a ${away}: con más fuerza corrió ${moved.toFixed(1)} y antes ${before.toFixed(1)}`);
          before = moved;
          wasOut = !!resting.out;
        }
      }
    }
  }
});
