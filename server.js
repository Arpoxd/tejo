// Servidor del prototipo: entrega las páginas, genera el QR y retransmite
// mensajes por WebSocket entre el host y los guests de una misma sala.
// No sabe nada del juego: solo enruta mensajes.
//
// Protocolo (JSON):
//   host  -> {type:'host', room?, key?}      crea la sala (o la recupera tras recargar, con la clave de esa sala)
//   srv   -> {type:'room', room, key}        código de sala asignado al host, y la clave secreta para recuperarla
//   guest -> {type:'join', room, id, name, asked}   entra a la sala (id lo genera el guest; asked: cuántas veces guardó su nombre)
//   srv   -> {type:'joined', room, id}       confirmación al guest
//   srv   -> {type:'replaced'}               el mismo guest (id) entró desde otra pestaña; esta se cierra
//   srv   -> {type:'guest-join', id, name, asked}   aviso al host
//   srv   -> {type:'guest-leave', id}        aviso al host
//   guest -> {type:'name', name, asked}      cambia su nombre sin salir de la sala
//   srv   -> {type:'guest-name', id, name, asked}   aviso al host
//   guest -> {type:'msg', data}              el host lo recibe como {type:'msg', from:id, data}
//   host  -> {type:'msg', to?, data}         a un guest (to) o a todos; el guest lo recibe como {type:'msg', data}
//   srv   -> {type:'host-left'}              el host se fue
//   srv   -> {type:'waiting'}                no se puede entrar todavía; volver a enviar join más tarde. Con error, no hay lugar para otro celular
//   srv   -> {type:'error', error}           mensaje no válido, o sin lugar para otra sala en el servidor o para esa dirección

const http = require('node:http');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const ROUTES = { '/': 'host.html', '/guest': 'guest.html' };

const server = http.createServer((req, res) => {
  // Un pedido que no se puede procesar (URL inválida, texto que no entra en un QR) se rechaza sin cortar el servidor.
  handle(req, res).catch(() => send(res, 400, 'text/plain', 'pedido inválido'));
});

async function handle(req, res) {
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
}

// Logs de calibración: cada POST /log agrega una línea JSON a logs/throws.jsonl.
const LOG_FILE = path.join(__dirname, 'logs', 'throws.jsonl');
const MAX_LOG = 2 * 1024 * 1024;         // por envío; el tiro más largo que graba el celular ocupa menos de 1,5 MB
const MAX_LOG_PENDING = 20 * 1024 * 1024; // de todos los envíos que se están recibiendo a la vez
const LOG_TIMEOUT = 15_000;              // un envío que tarda más se corta, así no le ocupa el lugar a los demás
const MAX_LOG_TOTAL = 100 * 1024 * 1024; // de todo el archivo; al llegar no se guarda más hasta que se borre o se mueva
let logPending = 0;

const logSize = () => fs.statSync(LOG_FILE, { throwIfNoEntry: false })?.size || 0;

function saveLog(req, res) {
  // Se decide por el tamaño anunciado, antes de guardar nada del cuerpo en memoria.
  const length = Number(req.headers['content-length']);
  if (!length) return send(res, 411, 'text/plain', 'falta content-length');
  if (length > MAX_LOG) return send(res, 413, 'text/plain', 'muy grande');
  if (logSize() + length > MAX_LOG_TOTAL) return send(res, 507, 'text/plain', 'registro lleno');
  if (logPending + length > MAX_LOG_PENDING) return send(res, 503, 'text/plain', 'demasiados envíos a la vez');
  logPending += length;
  const timeout = setTimeout(() => req.destroy(), LOG_TIMEOUT);
  req.on('close', () => { clearTimeout(timeout); logPending -= length; }); // también si el envío se corta a la mitad
  // Un solo buffer: guardar los pedazos por separado gasta mucha más memoria si llegan de a un byte.
  const body = Buffer.allocUnsafe(length);
  let received = 0;
  req.on('data', (chunk) => { received += chunk.copy(body, received); });
  req.on('end', () => {
    let line;
    try {
      const entry = JSON.parse(body.toString());
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('no es un objeto');
      line = JSON.stringify({ receivedAt: new Date().toISOString(), ...entry }) + '\n';
    } catch { return send(res, 400, 'text/plain', 'JSON inválido'); }
    try {
      fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
      // Medir y escribir sin soltar el hilo: varios envíos a la vez no pueden pasarse del total.
      if (logSize() + Buffer.byteLength(line) > MAX_LOG_TOTAL) return send(res, 507, 'text/plain', 'registro lleno');
      fs.appendFileSync(LOG_FILE, line);
    } catch { return send(res, 500, 'text/plain', ''); }
    send(res, 204, 'text/plain', '');
  });
}

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

// room code -> { key, address: quién la creó, host: ws|null, guests: Map<id, ws>, expiry: timer,
//                seats: Map<id, { address, expiry }>, los lugares de los celulares, sent: Map<id, bytes>, ver toHost() }
const rooms = new Map();
// Cuánto se le guarda la sala a una PC desconectada. Mientras exista, nadie puede quedarse con su código sin la clave.
const ROOM_TTL = 30 * 60 * 1000;
const MAX_ROOMS = 10_000; // al llegar se rechazan salas nuevas; una reservada nunca se borra antes de tiempo
const MAX_SEATS = 5000; // lugares para celulares, sumando todas las salas
let seatCount = 0;

// Una sola dirección no puede ocupar todo el servidor. Alcanza de sobra para las PC y los celulares de un bar.
// Las salas y los lugares cuentan también mientras están reservados: por eso quien ya entró siempre puede volver.
const MAX_ROOMS_PER_ADDRESS = 50;
const MAX_SEATS_PER_ADDRESS = 200;
const usage = new Map(); // dirección -> { rooms, seats }

function count(address, what, delta) {
  if (!address) return;
  const used = usage.get(address) || { rooms: 0, seats: 0 };
  used[what] += delta;
  if (used.rooms || used.seats) usage.set(address, used); else usage.delete(address);
}

// La dirección de internet de quien se conecta, o null si no se puede saber: en ese caso valen solo los límites totales.
// X-Forwarded-For se lee solo si lo manda un proxy de esta misma máquina, y solo lo último, que es lo que agregó él:
// lo demás lo puede inventar cualquiera.
function addressOf(req) {
  let address = req.socket.remoteAddress || '';
  if (/^(::ffff:)?127\.|^::1$/.test(address)) address = (req.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
  address = address.replace(/^::ffff:/i, '');
  if (!net.isIPv6(address)) return net.isIPv4(address) ? address : null;
  // En IPv6 una sola persona puede tener hasta un /48 entero: se cuenta como una dirección.
  const groups = address.split('::')[0].split(':');
  return [0, 1, 2].map((i) => groups[i] || '0').join(':');
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

// Hasta 20 letras, sin medio emoji al final. Si no tiene nada visible, queda vacío.
const VISIBLE = /[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
function cleanName(name) {
  const text = String(name || '').trim().slice(0, 20).replace(/[\uD800-\uDBFF]$/, '');
  return VISIBLE.test(text) ? text : '';
}

// Los mensajes del juego no llegan a 1 KB.
const MAX_MESSAGE = 8 * 1024;
const MAX_BUFFERED = 1024 * 1024; // lo que se le guarda a quien no lee; al pasarlo se corta su conexión

function out(ws, msg) {
  if (!ws || ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > MAX_BUFFERED) return ws.terminate();
  ws.send(JSON.stringify(msg));
}

// Conexiones que no ocupan un lugar: todavía no entraron a una sala, o las reemplazó otra del mismo celular.
// Si son demasiadas se corta la más vieja, así las que no hacen nada nunca dejan afuera a quien llega.
const pending = new Set();
const MAX_PENDING = 2000;
const MAX_PENDING_PER_ADDRESS = 200;

function addPending(ws) {
  pending.add(ws);
  const same = ws.address ? [...pending].filter((p) => p.address === ws.address) : [];
  const oldest = same.length > MAX_PENDING_PER_ADDRESS ? same[0] : pending.size > MAX_PENDING ? pending.values().next().value : null;
  if (!oldest) return;
  pending.delete(oldest);
  oldest.terminate();
}

function freeSeat(room, id) {
  const seat = room.seats.get(id);
  clearTimeout(seat.expiry);
  room.seats.delete(id);
  seatCount--;
  count(seat.address, 'seats', -1);
}

const isBehind = (host) => host?.bufferedAmount > MAX_BUFFERED / 2;

// Le pasa a la PC algo que manda un celular. Si la PC viene muy atrasada, corta al que la atrasó y no a ella ni a los
// demás: desde que la PC estuvo al día, cada celular puede mandarle su parte de un cuarto de MAX_BUFFERED.
function toHost(ws, room, msg) {
  if (!room?.host) return;
  if (!room.host.bufferedAmount) room.sent.clear();
  const sent = (room.sent.get(ws.id) || 0) + Buffer.byteLength(JSON.stringify(msg));
  room.sent.set(ws.id, sent);
  if (isBehind(room.host) && sent > MAX_BUFFERED / 4 / room.seats.size) return ws.terminate();
  out(room.host, msg);
}

const PING_WAIT = 2000; // lo que se espera a la conexión anterior de una PC antes de darla por muerta

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MESSAGE });

wss.on('connection', (ws, req) => {
  const address = ws.address = addressOf(req);
  addPending(ws);
  ws.on('close', () => pending.delete(ws));
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  // Una trama inválida corta solo esta conexión; sin este listener cortaría el servidor.
  ws.on('error', () => ws.terminate());

  ws.on('message', (raw) => {
    try { receive(JSON.parse(raw)); } catch { out(ws, { type: 'error', error: 'Mensaje no válido' }); }
  });

  function receive(msg) {
    if (msg.type === 'host' && !ws.role) {
      // Recupera la sala si el host recargó la página y tiene la clave.
      // Si la sala no existe (se reinició el servidor), se crea con el código y la clave que trae.
      let code = typeof msg.room === 'string' && /^[A-Z]{4}$/.test(msg.room) ? msg.room : null;
      let room = code && rooms.get(code);
      let key = typeof msg.key === 'string' && /^[0-9a-f]{32}$/.test(msg.key) ? msg.key : null;
      if (!code || (room && room.key !== key)) code = room = key = null;
      if (room?.host) return checkHost(room, msg);
      if (!room) {
        if (rooms.size >= MAX_ROOMS) return out(ws, { type: 'error', error: 'El servidor está lleno y no puede abrir otra sala. Esperá unos minutos y recargá esta página.' });
        if (usage.get(address)?.rooms >= MAX_ROOMS_PER_ADDRESS) return out(ws, { type: 'error', error: 'Ya hay demasiadas salas abiertas desde esta red. Usá una de las que están abiertas, o esperá media hora y recargá esta página.' });
        code ||= newCode();
        count(address, 'rooms', 1);
        rooms.set(code, room = { address, key: key || crypto.randomBytes(16).toString('hex'), host: null, guests: new Map(), seats: new Map(), sent: new Map() });
      }
      clearTimeout(room.expiry);
      room.host = ws;
      room.sent.clear();
      pending.delete(ws);
      Object.assign(ws, { role: 'host', room: code });
      out(ws, { type: 'room', room: code, key: room.key });
      for (const [id, g] of room.guests) {
        out(ws, { type: 'guest-join', id, name: g.name, asked: g.asked });
        out(g, { type: 'joined', room: code, id });
      }
      return;
    }

    if (msg.type === 'join' && !ws.role) {
      const code = String(msg.room || '').toUpperCase();
      if (!/^[A-Z]{4}$/.test(code)) return out(ws, { type: 'error', error: 'Código de sala no válido' });
      const room = rooms.get(code);
      // Con la PC muy atrasada no entra nadie: cada entrada y cada salida le suman mensajes.
      if (!room || isBehind(room.host)) return out(ws, { type: 'waiting' });
      const id = String(msg.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10);
      const name = cleanName(msg.name), asked = msg.asked;
      const seat = room.seats.get(id);
      if (seat) clearTimeout(seat.expiry);
      else {
        if (seatCount >= MAX_SEATS) return out(ws, { type: 'waiting', error: 'El servidor está lleno. Esperá: entrás solo cuando haya lugar.' });
        if (usage.get(address)?.seats >= MAX_SEATS_PER_ADDRESS) return out(ws, { type: 'waiting', error: 'Ya hay demasiados celulares conectados desde esta red. Esperá: entrás solo cuando haya lugar.' });
        room.seats.set(id, { address });
        seatCount++;
        count(address, 'seats', 1);
      }
      pending.delete(ws);
      // Si el mismo jugador se reconecta, reemplaza su conexión anterior.
      const prev = room.guests.get(id);
      if (prev) { out(prev, { type: 'replaced' }); prev.close(); addPending(prev); }
      room.guests.set(id, ws);
      Object.assign(ws, { role: 'guest', room: code, id, name, asked });
      // En una sala reservada el host avisará a todos al volver, sin otro join.
      if (!room.host) return out(ws, { type: 'host-left' });
      out(ws, { type: 'joined', room: code, id });
      out(room.host, { type: 'guest-join', id, name, asked });
      return;
    }

    if (msg.type === 'name') {
      if (ws.role !== 'guest') return; // todavía no entró: el nombre va en su próximo join
      ws.name = cleanName(msg.name); // quedan guardados para cuando la PC vuelva
      ws.asked = msg.asked;
      return toHost(ws, rooms.get(ws.room), { type: 'guest-name', id: ws.id, name: ws.name, asked: ws.asked });
    }

    if (msg.type === 'msg' && ws.role) {
      const room = rooms.get(ws.room);
      if (!room) return;
      if (ws.role === 'guest') return toHost(ws, room, { type: 'msg', from: ws.id, data: msg.data });
      if (msg.to != null) return out(room.guests.get(msg.to), { type: 'msg', data: msg.data });
      for (const g of room.guests.values()) out(g, { type: 'msg', data: msg.data });
      return;
    }

    out(ws, { type: 'error', error: 'Mensaje no válido' });
  }

  // Llegó la clave de una sala que ya tiene PC. Si esa conexión contesta, es otra pestaña y esta abre una sala nueva.
  // Si no, es la misma PC, que perdió la red sin que el servidor se enterara: se queda con su sala.
  function checkHost(room, msg) {
    if (ws.checking) return;
    ws.checking = true;
    const prev = room.host;
    const finish = (alive) => {
      clearTimeout(timer);
      prev.off('pong', onPong);
      prev.off('close', onClose);
      ws.checking = false;
      if (ws.readyState !== ws.OPEN) return;
      if (!alive && room.host === prev) { room.host = null; prev.terminate(); }
      receive(alive ? { type: 'host' } : msg);
    };
    const onPong = () => finish(true);
    const onClose = () => finish(false);
    const timer = setTimeout(onClose, PING_WAIT);
    prev.on('pong', onPong);
    prev.on('close', onClose);
    prev.ping();
  }

  ws.on('close', () => {
    const room = rooms.get(ws.room);
    if (!room) return;
    if (ws.role === 'host' && room.host === ws) {
      room.host = null;
      for (const g of room.guests.values()) out(g, { type: 'host-left' });
      room.expiry = setTimeout(() => {
        rooms.delete(ws.room);
        count(room.address, 'rooms', -1);
        for (const id of room.seats.keys()) freeSeat(room, id);
        // Si quedaran abiertos, sus tiros le llegarían a la próxima PC que use este código.
        for (const g of room.guests.values()) g.terminate();
      }, ROOM_TTL);
    } else if (ws.role === 'guest' && room.guests.get(ws.id) === ws) {
      room.guests.delete(ws.id);
      room.seats.get(ws.id).expiry = setTimeout(() => freeSeat(room, ws.id), ROOM_TTL);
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
