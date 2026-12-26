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
const FALL_TIME = 0.5;                     // segundos que tarda en caerse el que sale de la pista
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

// Avanza un paso. Cada disco: { x, y, vx, vy, r, yellow, hit, out, fall }.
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
    if (d.out) d.fall = Math.min(1, (d.fall || 0) + dt / FALL_TIME);
  }
  separate(discs);
}

// Ningún tejo queda encima de otro: se corren y se pasan la velocidad.
function separate(discs) {
  for (let pass = 0; pass < 40; pass++) {
    let touching = false;
    // Sale de la pista cuando su centro pasa el borde, igual que hoy: se cae y ya no se toca con nadie.
    for (const d of discs) if (!d.yellow && !inside(d)) d.out = true;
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
    // Volver al borde puede crear un contacto que no existía al revisar los pares.
    for (const d of discs) if (d.yellow && d.hit && keepOnBoard(d)) touching = true;
    if (!touching) return;
  }
}

// El amarillo rebota en el borde verde. Devuelve si se corrigió su posición.
function keepOnBoard(d) {
  const x = clamp(d.x, LANE.x0 + d.r, LANE.x1 - d.r), y = clamp(d.y, LANE.y0 + d.r, LANE.y1 - d.r);
  if (x === d.x && y === d.y) return false;
  if (x !== d.x && (x - d.x) * d.vx < 0) d.vx *= -WALL_BOUNCE;
  if (y !== d.y && (y - d.y) * d.vy < 0) d.vy *= -WALL_BOUNCE;
  d.x = x;
  d.y = y;
  return true;
}

const moving = (discs) => discs.some((d) => d.vx || d.vy || (d.out && !(d.fall >= 1)));
