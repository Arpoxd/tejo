// ---- Dibujo de la maqueta ----
// Va en el lugar de la sección "Dibujo" de public/host.html, después de la pista (dev/pista-madera),
// fisica.js y tejos.js.

let variant = new URLSearchParams(location.search).get('v');
if (!VARIANTS[variant]) variant = 'a';
let showMoved = true; // marcar dónde estaban los tejos que movió el último tiro
let slide = null;     // el tiro que ya tocó la madera: { shot, disc, discs, last }
let moved = null;     // { landed, marks: [{ from, to, r }] }

const sizeOf = (color) => (color === YELLOW ? YELLOW_R : TEJO_R);

function startSliding(shot, now) {
  const disc = { ...startSlide(shot.to), r: sizeOf(shot.color), yellow: shot.yellow };
  const resting = landed.map((t) => Object.assign(t, { vx: 0, vy: 0, r: TEJO_R, hit: false, out: !t.inLane, fall: t.inLane ? 0 : 1 }));
  if (target) resting.push(Object.assign(target, { vx: 0, vy: 0, r: YELLOW_R, yellow: true, hit: false }));
  const marks = resting.map((d) => ({ disc: d, from: { x: d.x, y: d.y }, r: d.r }));
  marks.push({ disc, from: shot.to, r: disc.r }); // dónde habría frenado sin chocar
  slide = { shot, disc, discs: [...resting, disc], marks, last: now };
  separate(slide.discs); // si cae encima de otro, ya lo corre
}

function advance(now) {
  let dt = Math.min(0.05, (now - slide.last) / 1000);
  slide.last = now;
  for (; dt > 0 && moving(slide.discs); dt -= STEP) stepDiscs(slide.discs);
  if (moving(slide.discs)) return;

  // Todo quieto: se recalculan las distancias de todos, porque pueden haberse movido tejos y amarillo.
  const { shot, disc, marks } = slide;
  const hit = slide.discs.some((d) => d.hit);
  slide = null;
  shot.to = { x: disc.x, y: disc.y };
  if (target) {
    for (const t of landed) {
      t.inLane = !t.out && inside(t);
      t.dist = Math.hypot(t.x - target.x, t.y - target.y) * CM;
    }
  }
  land();
  moved = hit ? { landed, marks: marks.map((m) => ({ from: m.from, to: { x: m.disc.x, y: m.disc.y }, r: m.r })) } : null;
}

// Contorno punteado donde estaba (o donde habría frenado) y una línea hasta donde quedó.
function drawMoved() {
  if (!showMoved || !moved || moved.landed !== landed || flying) return;
  ctx.setLineDash([4, 3]);
  for (const { from, to, r } of moved.marks) {
    if (Math.hypot(to.x - from.x, to.y - from.y) < 3) continue;
    for (const [color, width] of [['#000a', 3.5], ['#fff', 1.5]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(from.x, from.y, r - 1, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    }
  }
  ctx.setLineDash([]);
}

function draw(now) {
  ctx.clearRect(0, 0, 400, 1000);
  ctx.drawImage(court, 0, 0);

  if (slide && slide.shot !== flying) slide = null; // se cortó el juego en pleno tiro
  if (slide) advance(now);

  const resting = [];
  const top = slide ? [] : ranking();
  if (target) resting.push({ x: target.x, y: target.y, color: YELLOW });
  if (missed) resting.push({ x: missed.x, y: missed.y, color: YELLOW, alpha: 0.45 });
  const falling = [];
  const sliding = slide ? [{ ...slide.disc, color: slide.shot.color }] : [];
  for (const t of [...landed, ...sliding]) {
    if (slide ? t.out : !t.inLane) falling.push(t);
    else resting.push({ x: t.x, y: t.y, color: t.color, pos: top.indexOf(t) });
  }

  drawMoved();
  // Los que salieron se achican y desaparecen por debajo de los demás.
  for (const t of falling) {
    const left = slide ? 1 - (t.fall || 0) : 0;
    if (left > 0) disc(t.x, t.y, TEJO_R * (0.6 + 0.4 * left), t.color, left, false);
  }
  // Primero todas las sombras, así ninguna queda sobre otro tejo.
  for (const d of resting) drawShadow(ctx, d.x, d.y, sizeOf(d.color));
  for (const d of resting) disc(d.x, d.y, sizeOf(d.color), d.color, d.alpha, false);
  for (const d of resting) if (d.pos >= 0) label(d.x, d.y - LIFT, d.pos + 1);

  // En el aire: pasa por encima de los demás y toca la madera antes de donde va a frenar.
  if (flying && !slide) {
    const t = flying;
    const touch = startSlide(t.to);
    const k = Math.min(1, (now - t.t0) / FLIGHT_MS);
    const x = START.x + (touch.x - START.x) * k, y = START.y + (touch.y - START.y) * k;
    const h = Math.sin(Math.PI * k) * (0.4 + t.power);
    const r = sizeOf(t.color);
    ctx.fillStyle = '#0000004d';
    ctx.beginPath(); ctx.ellipse(x + h * 26, y + h * 26, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    disc(x, y, r * (1 + h * 0.8), t.color, 1, false);
    if (k >= 1) startSliding(t, now);
  } else if (!flying) {
    // El tejo que hay que tirar espera en la línea de lanzamiento.
    const p = current();
    if (p && !paused() && !roundOver()) {
      const color = target ? p.color : YELLOW;
      disc(START.x, START.y, sizeOf(color), color);
    }
  }
  requestAnimationFrame(draw);
}

function disc(x, y, r, color, alpha = 1, shadow = true) {
  ctx.globalAlpha = alpha;
  if (shadow) drawShadow(ctx, x, y, r);
  drawTejo(ctx, x, y, r, color, variant);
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
