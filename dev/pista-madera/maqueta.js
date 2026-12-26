// Maqueta de la pista de madera: la pantalla del juego (public/host.html, sin modificarla) con el
// dibujo de dibujo.js y una partida de ejemplo (demo.js).
//   node dev/pista-madera/maqueta.js        -> http://localhost:3001
// ?actual muestra el dibujo de hoy con el mismo ejemplo; ?madera=clara prueba el otro tono.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3001;
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');

function page(query) {
  let html = read('../../public/host.html');
  const swap = (from, to, text) => {
    const start = html.indexOf(from), end = html.indexOf(to);
    if (start < 0 || end < start) throw new Error(`no encontré ${from} en host.html`);
    html = html.slice(0, start) + text + html.slice(end);
  };
  swap('<script src="net.js">', '<script>\nconst $', '<script src="demo.js"></script>\n');
  if (!query.has('actual')) {
    let drawing = read('dibujo.js');
    if (query.get('madera') === 'clara') drawing = drawing.replace("const WOOD = 'miel'", "const WOOD = 'clara'");
    swap('// ---- Dibujo ----', '// ---- Panel ----', drawing);
    // Pista más ancha: 360 en vez de 320. El largo, la salida y el tiro quedan igual.
    swap('const LANE =', 'const ZONE_Y', 'const LANE = { x0: 20, x1: 380, y0: 40, y1: 960 };\n');
  }
  return html;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (status, type, body) => res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  try {
    if (url.pathname === '/') return send(200, 'text/html', page(url.searchParams));
    if (url.pathname === '/demo.js') return send(200, 'text/javascript', read('demo.js'));
    if (url.pathname === '/qr.svg') return send(200, 'image/svg+xml', await QRCode.toString(url.searchParams.get('text') || 'demo', { type: 'svg', margin: 2 }));
    send(404, 'text/plain', 'no encontrado');
  } catch (err) {
    send(500, 'text/plain', err.message);
  }
}).listen(PORT, () => console.log(`Maqueta en http://localhost:${PORT}`));
