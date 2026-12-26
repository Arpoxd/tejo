// ---- Tejos de madera pintada ----
// Cada tejo se dibuja entero dentro de su círculo de choque: dos tejos que se tocan nunca se pisan.
// El círculo completo es el canto y la cara pintada queda corrida hacia arriba: abajo se ven los 2 cm.

const VARIANTS = {
  a: 'A · Laqueado',
  b: 'B · Canto de madera',
  c: 'C · Torneado (elegida)',
};
const LIFT = 2.8; // cuánto sube la cara respecto del canto

// Oscurece un color #rrggbb.
function darken(color, k) {
  if (!color.startsWith('#')) return color; // los tonos hsl del noveno jugador en adelante
  return `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * (1 - k)))})`;
}

function ring(g, x, y, r, color, width) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
  if (width) { g.strokeStyle = color; g.lineWidth = width; g.stroke(); }
  else { g.fillStyle = color; g.fill(); }
}

// Veta de la madera, apenas visible bajo la pintura.
function grain(g, x, y, r, strength) {
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
  g.translate(x, y);
  g.rotate(1.25);
  for (let i = -3; i <= 3; i++) {
    const off = (i * r) / 3.2 + (i % 2) * r * 0.07;
    g.strokeStyle = i % 2 ? `rgba(255,240,210,${strength})` : `rgba(45,20,0,${strength * 1.2})`;
    g.lineWidth = r * (i % 3 ? 0.07 : 0.12);
    g.beginPath();
    g.moveTo(-r, off);
    g.bezierCurveTo(-r / 3, off - r * 0.22, r / 3, off + r * 0.2, r, off - r * 0.05);
    g.stroke();
  }
  g.restore();
}

function drawShadow(g, x, y, r) {
  ring(g, x + 3.5, y + 4.5, r, '#1a0b0040');
  ring(g, x + 2, y + 2.5, r, '#1a0b0052');
}

function drawTejo(g, x, y, r, color, variant) {
  const lift = (LIFT * r) / 14, face = r - lift, fy = y - lift;
  const yellow = color === YELLOW;

  // Canto
  const bare = variant === 'b';
  ring(g, x, y, r, bare ? '#f0cf98' : yellow ? '#d48a00' : darken(color, 0.42)); // el amarillo no se apaga
  if (bare) grain(g, x, y, r, 0.45);
  ring(g, x, y, r - 0.75, '#160d05', 1.5);

  // Cara pintada
  ring(g, x, fy, face, color);
  grain(g, x, fy, face, variant === 'c' ? 0.15 : 0.11);
  if (variant === 'a') { // barniz brillante
    const gloss = g.createRadialGradient(x - face * 0.4, fy - face * 0.45, 0, x, fy, face);
    gloss.addColorStop(0, '#ffffff8c');
    gloss.addColorStop(0.4, '#ffffff14');
    gloss.addColorStop(1, '#00000024');
    ring(g, x, fy, face, gloss);
  }
  if (bare) ring(g, x, fy, face, '#160d05b0', 1);
  else ring(g, x, fy, face - 0.5, '#ffffff66', 1); // filo de la cara: marca el alto también en el negro

  if (yellow) { // como el aprobado con la pista: aro blanco y estrella
    ring(g, x, fy, face - 1.8, '#fff', 2.8);
    g.fillStyle = '#4a3000';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2, d = (face - 3.2) * (i % 2 ? 0.34 : 0.82);
      g.lineTo(x + Math.cos(a) * d, fy + Math.sin(a) * d);
    }
    g.fill();
  } else if (variant === 'c') { // una ranura hecha en el torno, por fuera del lugar del número
    ring(g, x, fy, face * 0.75, '#0000008c', face * 0.1);
    ring(g, x, fy + face * 0.06, face * 0.75, '#ffffff59', face * 0.05);
  }
}
