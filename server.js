// Servidor del prototipo: entrega las páginas, genera el QR y retransmite
// mensajes por WebSocket entre el host y los guests de una misma sala.
// No sabe nada del juego: solo enruta mensajes.
//
// Protocolo (JSON):
//   host  -> {type:'host', room?}            crea la sala (o la recupera tras recargar)
//   srv   -> {type:'room', room}             código de sala asignado al host
//   guest -> {type:'join', room, id, name}   entra a la sala (id lo genera el guest)
//   srv   -> {type:'joined', room, id}       confirmación al guest
//   srv   -> {type:'replaced'}               el mismo guest (id) entró desde otra pestaña; esta se cierra
//   srv   -> {type:'guest-join', id, name}   aviso al host
//   srv   -> {type:'guest-leave', id}        aviso al host
//   guest -> {type:'msg', data}              el host lo recibe como {type:'msg', from:id, data}
//   host  -> {type:'msg', to?, data}         a un guest (to) o a todos; el guest lo recibe como {type:'msg', data}
//   srv   -> {type:'host-left'}              el host se fue
//   srv   -> {type:'error', error}

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const ROUTES = { '/': 'host.html', '/guest': 'guest.html' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/qr.svg') {
    const text = url.searchParams.get('text') || '';
    if (!text || text.length > 1000) return send(res, 400, 'text/plain', 'falta text');
    const svg = await QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    return send(res, 200, 'image/svg+xml', svg);
  }
  if (url.pathname === '/log' && req.method === 'POST') return saveLog(req, res);
  // Herramienta de prueba con un jugador simulado: existe solo si se pide al arrancar.
  if (url.pathname === '/prueba' && process.env.SIMULADOR === '1') return send(res, 200, TYPES['.html'], fs.readFileSync(path.join(__dirname, 'dev', 'prueba.html')));
  const file = ROUTES[url.pathname] || url.pathname.slice(1);
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC + path.sep)) return send(res, 404, 'text/plain', 'no encontrado');
  fs.readFile(full, (err, body) => {
    if (err) return send(res, 404, 'text/plain', 'no encontrado');
    send(res, 200, TYPES[path.extname(full)] || 'application/octet-stream', body);
  });
});

// Logs de calibración: cada POST /log agrega una línea JSON a logs/throws.jsonl.
const LOG_FILE = path.join(__dirname, 'logs', 'throws.jsonl');
const MAX_LOG = 5 * 1024 * 1024;

function saveLog(req, res) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_LOG) { send(res, 413, 'text/plain', 'muy grande'); req.destroy(); }
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    let entry;
    try { entry = JSON.parse(body); } catch { return send(res, 400, 'text/plain', 'JSON inválido'); }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return send(res, 400, 'text/plain', 'JSON inválido');
    const line = JSON.stringify({ receivedAt: new Date().toISOString(), ...entry }) + '\n';
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFile(LOG_FILE, line, (err) => send(res, err ? 500 : 204, 'text/plain', ''));
  });
}

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

// room code -> { host: ws|null, guests: Map<id, ws> }
const rooms = new Map();

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

function out(ws, msg) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return out(ws, { type: 'error', error: 'JSON inválido' }); }

    if (msg.type === 'host' && !ws.role) {
      // Recupera la sala si el host recargó la página y nadie la ocupa.
      let code = typeof msg.room === 'string' && /^[A-Z]{4}$/.test(msg.room) ? msg.room : null;
      let room = code && rooms.get(code);
      if (!code || (room && room.host)) code = newCode(), room = null;
      if (!room) rooms.set(code, room = { host: null, guests: new Map() });
      room.host = ws;
      Object.assign(ws, { role: 'host', room: code });
      out(ws, { type: 'room', room: code });
      for (const [id, g] of room.guests) {
        out(ws, { type: 'guest-join', id, name: g.name });
        out(g, { type: 'joined', room: code, id });
      }
      return;
    }

    if (msg.type === 'join' && !ws.role) {
      const code = String(msg.room || '').toUpperCase();
      const room = rooms.get(code);
      if (!room || !room.host) return out(ws, { type: 'error', error: 'La sala no existe o el host no está conectado' });
      const id = String(msg.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10);
      const name = String(msg.name || '').trim().slice(0, 20);
      // Si el mismo jugador se reconecta, reemplaza su conexión anterior.
      const prev = room.guests.get(id);
      if (prev) { out(prev, { type: 'replaced' }); prev.close(); }
      room.guests.set(id, ws);
      Object.assign(ws, { role: 'guest', room: code, id, name });
      out(ws, { type: 'joined', room: code, id });
      out(room.host, { type: 'guest-join', id, name });
      return;
    }

    if (msg.type === 'msg' && ws.role) {
      const room = rooms.get(ws.room);
      if (!room) return;
      if (ws.role === 'guest') return out(room.host, { type: 'msg', from: ws.id, data: msg.data });
      if (msg.to != null) return out(room.guests.get(msg.to), { type: 'msg', data: msg.data });
      for (const g of room.guests.values()) out(g, { type: 'msg', data: msg.data });
      return;
    }

    out(ws, { type: 'error', error: 'Mensaje no válido' });
  });

  ws.on('close', () => {
    const room = rooms.get(ws.room);
    if (!room) return;
    if (ws.role === 'host' && room.host === ws) {
      room.host = null;
      for (const g of room.guests.values()) out(g, { type: 'host-left' });
      // Da tiempo a que el host recargue la página antes de borrar la sala.
      setTimeout(() => { if (!room.host && rooms.get(ws.room) === room) rooms.delete(ws.room); }, 60_000);
    } else if (ws.role === 'guest' && room.guests.get(ws.id) === ws) {
      room.guests.delete(ws.id);
      out(room.host, { type: 'guest-leave', id: ws.id });
    }
  });
});

// Ping periódico: detecta celulares que se quedaron sin señal o bloquearon la pantalla.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15_000).unref();

server.listen(PORT, () => console.log(`Tejo en http://localhost:${PORT}`));
