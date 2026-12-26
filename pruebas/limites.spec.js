// Una sola persona no puede ocupar el servidor y dejar afuera a los demás.
const { expect } = require('@playwright/test');
const { once } = require('node:events');
const http = require('node:http');
const os = require('node:os');
const WebSocket = require('ws');
const { test: base } = require('./servidor.js');

const RESERVA = 30 * 60 * 1000; // lo que se le guarda la sala a la PC
const SALAS = 50, CELULARES = 200, CELULARES_TOTAL = 5000;
const ESPERA_PING = 2000; // lo que el servidor espera a la conexión anterior de una PC

const test = base.extend({
  // Abre una conexión. `desde` es lo que manda el proxy en X-Forwarded-For.
  conexion: async ({ servidor }, use) => {
    const abiertas = [];
    await use(async (desde, url = servidor.url, opciones = {}) => {
      const ws = new WebSocket(new URL('ws', url), { headers: desde ? { 'x-forwarded-for': desde } : {}, ...opciones });
      abiertas.push(ws);
      ws.on('error', () => {});
      ws.respuesta = async (msg) => {
        ws.send(JSON.stringify(msg));
        return JSON.parse((await once(ws, 'message'))[0]);
      };
      await once(ws, 'open');
      return ws;
    });
    for (const ws of abiertas) ws.terminate();
  },

  // Una PC que pide una sala: { ws, type: 'room' o 'error', room, key }.
  pc: async ({ conexion }, use) => {
    await use(async (desde, url, sala = {}, opciones) => {
      const ws = await conexion(desde, url, opciones);
      return { ws, ...await ws.respuesta({ type: 'host', ...sala }) };
    });
  },

  // Un celular que pide entrar: { ws, type: 'joined', 'host-left' o 'waiting', error }.
  celular: async ({ conexion }, use) => {
    await use(async (room, id, desde, opciones) => {
      const ws = await conexion(desde, undefined, opciones);
      return { ws, ...await ws.respuesta({ type: 'join', room, id }) };
    });
  },
});

// De a cien, para no pasar de lo que el sistema deja en la cola de conexiones nuevas.
async function varias(cantidad, abrir) {
  const todas = [];
  while (todas.length < cantidad) {
    const n = todas.length;
    todas.push(...await Promise.all(Array.from({ length: Math.min(100, cantidad - n) }, (_, i) => abrir(n + i))));
  }
  return todas;
}
const cerrar = async (ws) => { ws.close(); await once(ws, 'close'); };

// Esta máquina vista desde afuera: una conexión directa, sin proxy.
function urlDirecta(servidor) {
  const ip = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal).address;
  return servidor.url.replace('localhost', ip);
}

test.describe('Límites por persona', () => {
  test('Desde una dirección se abren 50 salas y no más; desde otra se puede seguir', async ({ pc }) => {
    const salas = await varias(SALAS, () => pc('1.1.1.1'));
    expect(salas.filter((s) => s.type === 'room')).toHaveLength(SALAS);
    expect(await pc('1.1.1.1')).toMatchObject({ type: 'error', error: expect.stringContaining('desde esta red') });
    expect(await pc('1.1.1.2')).toMatchObject({ type: 'room' });
  });

  test('Una sala reservada sigue contando hasta que vence, y su PC la recupera aunque no haya lugar', async ({ servidor, conexion, pc }) => {
    const [primera, ...resto] = await varias(SALAS, () => pc('1.1.1.1'));
    for (const { ws, room } of [primera, ...resto]) {
      await cerrar(ws);
      // Un celular confirma que el servidor ya registró que la PC se fue: desde ahí corre la reserva.
      await expect.poll(async () => (await (await conexion('2.2.2.2')).respuesta({ type: 'join', room, id: 'a' })).type).toBe('host-left');
    }
    await servidor.adelantar(RESERVA - 1);
    expect(await pc('1.1.1.1')).toMatchObject({ type: 'error' });
    const { room, key } = primera;
    expect(await pc('1.1.1.1', undefined, { room, key })).toMatchObject({ type: 'room', room, key });
    await servidor.adelantar(1); // vencen las demás
    expect((await varias(SALAS - 1, () => pc('1.1.1.1'))).filter((s) => s.type === 'room')).toHaveLength(SALAS - 1);
    expect(await pc('1.1.1.1')).toMatchObject({ type: 'error' });
  });

  test('Inventar direcciones no da más salas: detrás del proxy vale la que agrega él', async ({ pc }) => {
    await varias(SALAS, (i) => pc(`9.9.9.${i}, 1.1.1.1`));
    expect(await pc('9.9.9.99, 1.1.1.1')).toMatchObject({ type: 'error' });
    expect(await pc('1.1.1.1, 9.9.9.99')).toMatchObject({ type: 'room' });
  });

  test('Sin proxy, inventar direcciones tampoco da más salas, y la PC explica por qué no abre otra', async ({ servidor, pc, page }) => {
    const url = urlDirecta(servidor);
    await varias(SALAS, (i) => pc(`9.9.9.${i}`, url));
    await page.goto(url);
    await expect(page.locator('#rejected')).toContainText('Ya hay demasiadas salas abiertas desde esta red');
    await expect(page.locator('#join')).toBeHidden();
  });

  test('Todas las direcciones IPv6 de una misma persona cuentan como una', async ({ pc }) => {
    await varias(SALAS, (i) => pc(`2001:db8:7:${i.toString(16)}::${i + 1}`));
    expect(await pc('2001:db8:7:ffff:1:2:3:4')).toMatchObject({ type: 'error' });
    expect(await pc('2001:db8:8::1')).toMatchObject({ type: 'room' });
  });

  test('Si el proxy no dice la dirección, no se limita a todos juntos como si fueran una persona', async ({ pc }) => {
    const salas = await varias(CELULARES + 1, () => pc());
    expect(salas.filter((s) => s.type === 'room')).toHaveLength(CELULARES + 1);
  });

  for (const [caso, total, desde] of [['sin saber la dirección', CELULARES_TOTAL + 200, undefined], ['desde la misma red', CELULARES + 100, '1.1.1.1']]) {
    test(`Las conexiones que no hacen nada no dejan afuera a nadie, ${caso}`, async ({ conexion, pc, celular }) => {
      const { ws, room, key } = await pc(desde);
      const jugador = await celular(room, 'a', desde);
      const vacias = await varias(total, () => conexion(desde));
      expect(ws.readyState).toBe(WebSocket.OPEN);
      expect(jugador.ws.readyState).toBe(WebSocket.OPEN);
      await cerrar(ws);
      await cerrar(jugador.ws);
      expect(await pc(desde, undefined, { room, key })).toMatchObject({ type: 'room', room });
      expect(await celular(room, 'a', desde)).toMatchObject({ type: 'joined' });
      const nueva = await pc(desde);
      expect(nueva).toMatchObject({ type: 'room' });
      expect(await celular(nueva.room, 'b', desde)).toMatchObject({ type: 'joined' });
      // El servidor cortó las que sobraban, empezando por la más vieja.
      expect(vacias[0].readyState).toBe(WebSocket.CLOSED);
      expect(vacias.at(-1).readyState).toBe(WebSocket.OPEN);
      expect(vacias.filter((v) => v.readyState === WebSocket.OPEN).length).toBeLessThanOrEqual(desde ? 200 : 2000);
    });
  }

  for (const [caso, total, desde, aviso] of [['el servidor', CELULARES_TOTAL, undefined, 'El servidor está lleno'], ['su red', CELULARES, '1.1.1.1', 'desde esta red']]) {
    test(`Con ${caso} sin lugar para más celulares, los que ya jugaban y su PC vuelven`, async ({ servidor, pc, celular }) => {
      const { ws, room, key } = await pc(desde);
      const jugador = await celular(room, 'jugador', desde);
      const otra = await pc('3.3.3.3');
      const demas = await varias(total - 1, (i) => celular(otra.room, `c${i}`, desde));
      expect(demas.filter((c) => c.type === 'joined')).toHaveLength(total - 1);
      await cerrar(ws);
      await cerrar(jugador.ws);
      expect(await celular(room, 'nuevo', desde)).toMatchObject({ type: 'waiting', error: expect.stringContaining(aviso) });
      if (desde) expect(await celular(room, 'de otra red', '1.1.1.2')).toMatchObject({ type: 'host-left' });
      expect(await pc(desde, undefined, { room, key })).toMatchObject({ type: 'room', room });
      const vuelto = await celular(room, 'jugador', desde);
      expect(vuelto).toMatchObject({ type: 'joined' });
      // También el que había entrado desde otra red y vuelve por la que está llena.
      if (desde) expect(await celular(room, 'de otra red', desde)).toMatchObject({ type: 'joined' });

      // El lugar se libera a los 30 minutos de irse, no antes.
      await cerrar(vuelto.ws);
      await expect.poll(async () => (await celular(room, 'nuevo', desde)).type).toBe('waiting');
      await servidor.adelantar(RESERVA - 1);
      expect(await celular(room, 'nuevo', desde)).toMatchObject({ type: 'waiting' });
      await servidor.adelantar(1);
      expect(await celular(room, 'nuevo', desde)).toMatchObject({ type: 'joined' });
      expect(await celular(room, 'otro', desde)).toMatchObject({ type: 'waiting' });
    });
  }

  test('Al vencer una sala se liberan los lugares de sus celulares', async ({ servidor, pc, celular }) => {
    const { ws, room } = await pc('2.2.2.2');
    const celulares = await varias(CELULARES, (i) => celular(room, `c${i}`, '1.1.1.1'));
    const otra = await pc('2.2.2.2');
    expect(await celular(otra.room, 'x', '1.1.1.1')).toMatchObject({ type: 'waiting' });
    const aviso = once(celulares[0].ws, 'message'); // host-left: desde ahí corre la reserva
    ws.close();
    await aviso;
    await servidor.adelantar(RESERVA);
    expect((await varias(CELULARES, (i) => celular(otra.room, `d${i}`, '1.1.1.1'))).filter((c) => c.type === 'joined')).toHaveLength(CELULARES);
    expect(await celular(otra.room, 'x', '1.1.1.1')).toMatchObject({ type: 'waiting' });
  });

  test('El celular que no encuentra lugar lo dice, y entra solo cuando se libera', async ({ servidor, pc, celular, conexion, page }) => {
    const url = urlDirecta(servidor);
    const { ws, room } = await pc();
    ws.on('message', (m) => { const { type, id } = JSON.parse(m); if (type === 'guest-join') ws.send(JSON.stringify({ type: 'msg', to: id, data: { type: 'welcome', name: 'Ana', color: '#fff' } })); });
    const demas = await varias(CELULARES, async (i) => { const c = await conexion(undefined, url); await c.respuesta({ type: 'join', room, id: `c${i}` }); return c; });
    await page.addInitScript(() => localStorage.setItem('guest-name', 'Ana'));
    await page.goto(new URL(`guest?room=${room}`, url).href);
    await expect(page.locator('#status')).toContainText('Ya hay demasiados celulares conectados desde esta red');
    const salida = new Promise((listo) => ws.on('message', (m) => { if (JSON.parse(m).type === 'guest-leave') listo(); }));
    demas[0].close();
    await salida;
    await servidor.adelantar(RESERVA);
    await expect(page.locator('#status')).toContainText('Conectado como Ana', { timeout: 20_000 });
  });

  test('Una PC con 50 salas que pierde la red sin aviso recupera la suya con su clave', async ({ servidor, conexion, pc, celular }) => {
    const { room, key } = await pc('1.1.1.1', undefined, {}, { autoPong: false }); // no contesta: para el servidor sigue abierta
    const jugador = await celular(room, 'a', '1.1.1.1');
    await varias(SALAS - 1, () => pc('1.1.1.1'));
    const vuelve = await conexion('1.1.1.1');
    const recibidos = [];
    vuelve.on('message', (m) => recibidos.push(JSON.parse(m)));
    vuelve.send(JSON.stringify({ type: 'host', room, key }));
    await expect.poll(async () => { await servidor.adelantar(ESPERA_PING); return recibidos[0]; }).toMatchObject({ type: 'room', room, key });
    jugador.ws.send(JSON.stringify({ type: 'msg', data: 'tiro' }));
    await expect.poll(() => recibidos.slice(1)).toEqual([{ type: 'guest-join', id: 'a', name: '' }, { type: 'msg', from: 'a', data: 'tiro' }]);
  });

  test('Otra pestaña con la misma clave no le saca la sala a una PC que sigue conectada', async ({ pc, celular }) => {
    const { ws, room, key } = await pc();
    const otra = await pc(undefined, undefined, { room, key });
    expect(otra).toMatchObject({ type: 'room', room: expect.not.stringMatching(room) });
    expect(ws.readyState).toBe(WebSocket.OPEN);
    const aviso = once(ws, 'message');
    await celular(room, 'a');
    expect(JSON.parse((await aviso)[0])).toMatchObject({ type: 'guest-join', id: 'a' });
  });

  test('Si se corta el wifi de un bar, sus 110 celulares vuelven enseguida aunque el servidor no se haya enterado', async ({ conexion, pc, celular }) => {
    const muerta = { autoPong: false };
    const salas = await varias(10, () => pc('1.1.1.1'));
    await varias(110, (i) => celular(salas[i % 10].room, `c${i}`, '1.1.1.1', muerta));
    await varias(190, () => conexion('1.1.1.1', undefined, muerta)); // y otras que no llegaron a entrar
    const vueltos = await varias(110, (i) => celular(salas[i % 10].room, `c${i}`, '1.1.1.1'));
    expect(vueltos.filter((c) => c.type === 'joined')).toHaveLength(110);
    for (const { ws } of vueltos) expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  test('Los envíos a /log que quedan a medias se cortan a los 15 segundos y dejan lugar', async ({ servidor }) => {
    // El cuerpo no es JSON: si hay lugar responde 400, y no se escribe nada en el registro.
    const enviar = async () => (await fetch(new URL('log', servidor.url), { method: 'POST', body: 'x' })).status;
    const cortes = await varias(10, async () => {
      const req = http.request(new URL('log', servidor.url), { method: 'POST', headers: { 'content-length': 2 * 1024 * 1024 } });
      const corte = once(req, 'error');
      req.write('x');
      return { corte };
    });
    await expect.poll(enviar).toBe(503);
    await servidor.adelantar(14_999);
    expect(await enviar()).toBe(503);
    await servidor.adelantar(1);
    await Promise.all(cortes.map((c) => c.corte));
    expect(await enviar()).toBe(400);
  });

  test('Un mensaje de más de 8 KB corta al que lo manda', async ({ conexion, pc }) => {
    const { ws, room } = await pc();
    const celular = await conexion();
    await celular.respuesta({ type: 'join', room, id: 'a' });
    const mensaje = (largo) => { const vacio = JSON.stringify({ type: 'msg', data: '' }).length; return JSON.stringify({ type: 'msg', data: 'x'.repeat(largo - vacio) }); };
    const llega = new Promise((listo) => ws.on('message', (m) => { if (JSON.parse(m).type === 'msg') listo(); }));
    celular.send(mensaje(8 * 1024));
    await llega;
    celular.send(mensaje(8 * 1024 + 1));
    expect((await once(celular, 'close'))[0]).toBe(1009);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  for (const [que, mensaje] of [['tiros', { type: 'msg', data: 'x'.repeat(8000) }], ['nombres', { type: 'name', name: '€'.repeat(20) }]]) {
    test(`Un celular que manda sin parar ${que} a una PC lenta se corta él, no la PC`, async ({ conexion, pc }) => {
      const { ws, room } = await pc();
      const celular = await conexion();
      await celular.respuesta({ type: 'join', room, id: 'a' });
      ws.pause(); // la PC deja de leer
      const corte = once(celular, 'close');
      while (celular.readyState === WebSocket.OPEN) {
        for (let i = 0; i < 1000; i++) celular.send(JSON.stringify(mensaje));
        await new Promise(setImmediate);
      }
      await corte;
      const aviso = new Promise((listo) => {
        ws.on('message', (m) => { if (JSON.parse(m).type === 'guest-leave') listo('sigue conectada'); });
        ws.on('close', () => listo('cortada'));
      });
      ws.resume();
      expect(await aviso).toBe('sigue conectada');
    });
  }

  // Llena lo que la PC no recibe hasta que el servidor corta al que manda. Con dejar de leer no alcanza: el sistema puede
  // aceptar lo pendiente un rato después, y la PC, apenas pasada del límite, vuelve a estar al día sin haber leído nada.
  async function atrasar(servidor, ws, malo) {
    await servidor.frenar(ws);
    while (malo.readyState === WebSocket.OPEN) {
      for (let i = 0; i < 100; i++) malo.send(JSON.stringify({ type: 'msg', data: 'x'.repeat(8000) }));
      await new Promise(setImmediate);
    }
  }

  test('Entrar y salir sin parar tampoco corta a una PC lenta', async ({ servidor, pc, celular }) => {
    const { ws, room } = await pc();
    const malo = await celular(room, 'malo');
    await atrasar(servidor, ws, malo.ws);
    const recibidos = [];
    ws.on('message', (m) => recibidos.push(JSON.parse(m)));
    for (let vuelta = 0; vuelta < 40; vuelta++) {
      await varias(100, async (i) => { const c = await celular(room, '\u0001'.repeat(36) + i); c.ws.terminate(); });
    }
    expect(await celular(room, 'otro')).toMatchObject({ type: 'waiting' }); // sigue atrasada
    await servidor.soltar(ws);
    await expect.poll(async () => { const c = await celular(room, 'bueno'); return c.type; }).toBe('joined'); // al ponerse al día, entran
    await expect.poll(() => recibidos.some((m) => m.type === 'guest-join' && m.id === 'bueno')).toBe(true);
    expect(ws.readyState).toBe(WebSocket.OPEN);
  });

  test('Con la PC atrasada por otro, el que juega bien no se corta y su tiro llega', async ({ servidor, pc, celular }) => {
    const { ws, room } = await pc();
    const bueno = await celular(room, 'bueno');
    const malo = await celular(room, 'malo');
    await atrasar(servidor, ws, malo.ws);
    const llega = new Promise((listo) => {
      ws.on('message', (m) => { const { from, data } = JSON.parse(m); if (from === 'bueno') listo(data); });
      ws.on('close', () => listo('PC cortada'));
      bueno.ws.on('close', () => listo('jugador cortado'));
    });
    bueno.ws.send(JSON.stringify({ type: 'msg', data: { type: 'throw', power: 0.5, angle: 0 } }));
    await new Promise((listo) => { bueno.ws.ping(); bueno.ws.once('pong', listo); bueno.ws.once('close', listo); });
    await servidor.soltar(ws);
    expect(await llega).toMatchObject({ type: 'throw', power: 0.5 });
    expect(bueno.ws.readyState).toBe(WebSocket.OPEN);
  });
});
