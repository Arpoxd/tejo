// ---- Choques (maqueta) ----
// El tejo cae un poco antes de donde hoy queda clavado, se desliza y frena en ese mismo punto si no
// toca a nadie. Usa LANE, TARGET_R y START del juego; las unidades son las del canvas (400 × 1000).

// Los dos valores que se eligen probando en la maqueta.
// slide: qué parte del tiro es deslizada; un tiro más fuerte desliza más y llega más rápido al golpe.
// push: cuánto se corre el golpeado; 1 es lo que daría la física, 2 lo corre el doble.
const tune = { slide: 0.2, push: 1 };
const DECEL = 400;                         // frenado sobre la madera, unidades/s²
const BOUNCE = 0.9;                        // cuánto rebota un tejo contra otro (todos pesan igual)
const WALL_BOUNCE = 0.7;                   // cuánto rebota el amarillo en el borde verde
const YELLOW_R = TARGET_R + 4;             // el aro blanco es parte del disco: nada lo puede pisar
const STEP = 1 / 600;                      // paso de la simulación: ningún tejo avanza más de 1 unidad

const inside = (d) => d.x > LANE.x0 && d.x < LANE.x1 && d.y > LANE.y0 && d.y < LANE.y1;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Dónde toca la madera y con qué velocidad arranca un tiro que hoy quedaría clavado en `to`.
function startSlide(to) {
  const length = Math.hypot(to.x - START.x, to.y - START.y);
  const ux = length ? (to.x - START.x) / length : 0, uy = length ? (to.y - START.y) / length : -1;
  const slide = length * tune.slide;
  const speed = Math.sqrt(2 * DECEL * slide);
  return { x: to.x - ux * slide, y: to.y - uy * slide, vx: ux * speed, vy: uy * speed };
}

// Avanza un paso. Cada disco: { x, y, vx, vy, r, yellow, hit, out }.
function stepDiscs(discs, dt = STEP) {
  for (const d of discs) {
    const v = Math.hypot(d.vx, d.vy);
    if (v > 1e-6) {
      const t = Math.min(dt, v / DECEL);
      const s = v * t - (DECEL * t * t) / 2;
      d.x += (d.vx / v) * s;
      d.y += (d.vy / v) * s;
      const k = (v - DECEL * t) / v;
      d.vx *= k;
      d.vy *= k;
    } else d.vx = d.vy = 0;
    if (d.out && d.hit) park(d);
  }
  separate(discs);
}

// Ningún tejo queda encima de otro: se corren y se pasan la velocidad.
function separate(discs) {
  for (let pass = 0; pass < 40; pass++) {
    let touching = false;
    for (const d of discs) if (!d.yellow && !d.out && !inside(d)) leave(d);
    // El borde va antes de separar: si fuera después, podría dejar al amarillo encima de otro.
    for (const d of discs) if (d.yellow && d.hit) keepOnBoard(d);
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        const a = discs[i], b = discs[j];
        if (a.out || b.out) continue;
        let dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
        const gap = a.r + b.r - dist;
        if (gap <= 1e-6) continue;
        touching = true;
        if (dist < 1e-6) { // cayó justo en el centro: sigue la dirección en la que venía
          dx = a.vx - b.vx;
          dy = a.vy - b.vy;
          dist = Math.hypot(dx, dy);
          if (!dist) { dx = 1; dist = 1; }
        }
        const nx = dx / dist, ny = dy / dist;
        a.x -= (nx * gap) / 2; a.y -= (ny * gap) / 2;
        b.x += (nx * gap) / 2; b.y += (ny * gap) / 2;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing > 0) {
          const impulse = ((1 + BOUNCE) / 2) * closing;
          // El golpeado es el que venía más despacio: tune.push agranda o achica lo que se corre.
          const boost = Math.sqrt(tune.push), slower = Math.hypot(a.vx, a.vy) < Math.hypot(b.vx, b.vy);
          const toA = impulse * (slower ? boost : 1), toB = impulse * (slower ? 1 : boost);
          a.vx -= toA * nx; a.vy -= toA * ny;
          b.vx += toB * nx; b.vy += toB * ny;
        }
        a.hit = b.hit = true;
      }
    }
    if (!touching) break;
  }
  // Recién ahora los de afuera: se acomodan sin mover a los que siguen en juego.
  const placed = discs.filter((d) => !d.out);
  for (const d of discs) {
    if (!d.out) continue;
    moveAside(d, placed);
    placed.push(d);
  }
}

// Sale de la pista cuando su centro pasa el borde, igual que hoy. No vuelve a entrar ni a contar.
function leave(d) {
  d.out = true;
  if ((d.x <= LANE.x0 && d.vx > 0) || (d.x >= LANE.x1 && d.vx < 0)) d.vx = 0;
  if ((d.y <= LANE.y0 && d.vy > 0) || (d.y >= LANE.y1 && d.vy < 0)) d.vy = 0;
}

// Hasta dónde puede ir un tejo de afuera sin salirse de la pantalla: [x mínimo, x máximo, y mínimo, y máximo].
// A los costados hay poco lugar; arriba y abajo entra entero apenas afuera de la madera.
function limits(d) {
  const side = Math.max(0, LANE.x0 - d.r);
  return [LANE.x0 - side, LANE.x1 + side, LANE.y0 - d.r, LANE.y1 + d.r];
}

// El que sacaron de un golpe queda entero a la vista, junto al borde.
function park(d) {
  const [x0, x1, y0, y1] = limits(d);
  const x = clamp(d.x, x0, x1), y = clamp(d.y, y0, y1);
  if (x !== d.x || y !== d.y) d.vx = d.vy = 0;
  d.x = x;
  d.y = y;
}

// Corre a un tejo de afuera, a lo largo del borde por el que salió, hasta el lugar libre más cercano.
function moveAside(d, others) {
  const sideways = Math.max(LANE.x0 - d.x, d.x - LANE.x1) >= Math.max(LANE.y0 - d.y, d.y - LANE.y1);
  const along = sideways ? 'y' : 'x', across = sideways ? 'x' : 'y';
  const taken = [];
  for (const o of others) {
    const reach = d.r + o.r, off = d[across] - o[across];
    if (Math.abs(off) >= reach) continue;
    const half = Math.sqrt(reach * reach - off * off);
    taken.push([o[along] - half, o[along] + half]);
  }
  const free = (v) => taken.every(([from, to]) => v <= from + 1e-9 || v >= to - 1e-9);
  if (free(d[along])) return;
  // Sin pasarse de las esquinas, para que siga en la pantalla.
  const [x0, x1, y0, y1] = limits(d);
  const [min, max] = sideways ? [y0, y1] : [x0, x1];
  const from = d[along];
  const [spot] = taken.flat().filter((v) => v >= min && v <= max && free(v)).sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
  if (spot !== undefined) d[along] = spot;
}

// El amarillo rebota en el borde verde y no sale.
function keepOnBoard(d) {
  const x = clamp(d.x, LANE.x0 + d.r, LANE.x1 - d.r), y = clamp(d.y, LANE.y0 + d.r, LANE.y1 - d.r);
  if (x !== d.x && (x - d.x) * d.vx < 0) d.vx *= -WALL_BOUNCE;
  if (y !== d.y && (y - d.y) * d.vy < 0) d.vy *= -WALL_BOUNCE;
  d.x = x;
  d.y = y;
}

const moving = (discs) => discs.some((d) => d.vx || d.vy);
