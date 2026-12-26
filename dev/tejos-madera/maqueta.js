// Maqueta de los tejos de madera y los choques: la pantalla del juego (public/host.html, sin
// modificarla) con la pista de madera (dev/pista-madera), los tejos nuevos y ejemplos de choques.
//   node dev/tejos-madera/maqueta.js     -> http://localhost:3001
// /variantes compara los tejos de cerca. ?ancho=340 prueba otro ancho; el resto de las opciones, en demo.js.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3001;
const WIDTH = 360; // ancho de la madera, en unidades del canvas (400): el de la pista de madera
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');

// Lo que hay en `text` desde `from` hasta antes de `to`.
function between(text, from, to) {
  const start = text.indexOf(from), end = text.indexOf(to);
  if (start < 0 || end < start) throw new Error(`no encontré ${from} … ${to}`);
  return text.slice(start, end);
}

// Los límites de la pista, centrada en el canvas. Entre 320 (la de hoy) y 380 (entra justo el borde).
function withLane(code, query) {
  const half = Math.min(380, Math.max(320, Number(query.get('ancho')) || WIDTH)) / 2;
  return code.replace(between(code, 'const LANE =', 'const ZONE_Y'), () => `const LANE = { x0: ${200 - half}, x1: ${200 + half}, y0: 40, y1: 960 };\n`);
}

const courtCode = () => between(read('../pista-madera/dibujo.js'), '// ---- Dibujo ----', 'function draw(now)');

function game(query) {
  const html = withLane(read('../../public/host.html'), query);
  return html
    .replace(between(html, '<script src="net.js">', '<script>\nconst $'), () => '<script src="demo.js"></script>\n')
    .replace(between(html, '// ---- Dibujo ----', '// ---- Panel ----'), () => [courtCode(), read('fisica.js'), read('tejos.js'), read('dibujo.js')].join('\n'));
}

// Los colores y medidas del juego, las funciones de la pista (sin dibujarla todavía) y los tejos.
function variants(query) {
  const constants = between(withLane(read('../../public/host.html'), query), 'const YELLOW', 'const ctx');
  const court = between(courtCode(), '// ---- Dibujo ----', 'const court = drawCourt();');
  return read('variantes.html').replace('/* JUEGO */', () => [constants, court, read('tejos.js')].join('\n'));
}

// choques.test.js usa game() sin levantar el servidor.
module.exports = { game };

if (require.main === module) http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (status, type, body) => res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  try {
    if (url.pathname === '/') return send(200, 'text/html', game(url.searchParams));
    if (url.pathname === '/variantes') return send(200, 'text/html', variants(url.searchParams));
    if (url.pathname === '/demo.js') return send(200, 'text/javascript', read('demo.js'));
    if (url.pathname === '/qr.svg') return send(200, 'image/svg+xml', await QRCode.toString(url.searchParams.get('text') || 'demo', { type: 'svg', margin: 2 }));
    send(404, 'text/plain', 'no encontrado');
  } catch (err) {
    send(500, 'text/plain', err.message);
  }
}).listen(PORT, () => console.log(`Maqueta en http://localhost:${PORT}`));
