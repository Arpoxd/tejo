// Una sola persona no puede ocupar el servidor y dejar afuera a los demás.
const { expect } = require('@playwright/test');
const { once } = require('node:events');
const http = require('node:http');
const os = require('node:os');
const WebSocket = require('ws');
const { test: base } = require('./servidor.js');

const RESERVA = 30 * 60 * 1000; // lo que se le guarda la sala a la PC
const SALAS = 50, CONEXIONES = 200, CONEXIONES_TOTAL = 5000;

const test = base.extend({
  // Abre una conexión. `desde` es lo que manda el proxy en X-Forwarded-For. Devuelve null si el servidor la rechaza.
  conexion: async ({ servidor }, use) => {
    const abiertas = [];
    await use(async (desde, url = servidor.url) => {
      const ws = new WebSocket(new URL('ws', url), { headers: desde ? { 'x-forwarded-for': desde } : {} });
      abiertas.push(ws);
      ws.on('error', () => {});
      ws.respuesta = async (msg) => {
        ws.send(JSON.stringify(msg));
        return JSON.parse((await once(ws, 'message'))[0]);
      };
      return new Promise((listo) => {
        ws.on('open', () => listo(ws));
        ws.on('unexpected-response', (req, res) => { expect(res.statusCode).toBe(503); req.destroy(); listo(null); });
      });
    });
    for (const ws of abiertas) ws.terminate();
  },

  // Una PC que pide una sala: { ws, type: 'room' o 'error', room, key }.
  pc: async ({ conexion }, use) => {
    await use(async (desde, url, sala = {}) => {
      const ws = await conexion(desde, url);
      return { ws, ...await ws.respuesta({ type: 'host', ...sala }) };
    });
  },
});

const varias = (cantidad, abrir) => Promise.all(Array.from({ length: cantidad }, (_, i) => abrir(i)));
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
    const salas = await varias(CONEXIONES + 1, () => pc());
    expect(salas.filter((s) => s.type === 'room')).toHaveLength(CONEXIONES + 1);
  });

  test('Desde una dirección entran 200 conexiones y no más; al cerrar una, entra otra', async ({ conexion }) => {
    const conexiones = await varias(CONEXIONES, () => conexion('1.1.1.1'));
    expect(conexiones.filter(Boolean)).toHaveLength(CONEXIONES);
    expect(await conexion('1.1.1.1')).toBeNull();
    expect(await conexion('1.1.1.2')).not.toBeNull();
    await cerrar(conexiones[0]);
    await expect.poll(async () => !!await conexion('1.1.1.1')).toBe(true);
    expect(await conexion('1.1.1.1')).toBeNull();
  });

  test('El servidor acepta 5000 conexiones en total', async ({ conexion }) => {
    let abiertas = 0;
    while (abiertas < CONEXIONES_TOTAL) abiertas += (await varias(100, () => conexion())).filter(Boolean).length;
    expect(abiertas).toBe(CONEXIONES_TOTAL);
    expect(await conexion('1.1.1.1')).toBeNull();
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
});
