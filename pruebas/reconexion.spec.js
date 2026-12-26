// El celular y la PC se desconectan y vuelven a encontrarse en la misma sala.
const { expect, devices } = require('@playwright/test');
const { once } = require('node:events');
const { escribirNombre } = require('./juego.js');
const { test: base } = require('./servidor.js');

const RESERVA = 30 * 60 * 1000; // lo que se le guarda la sala a la PC

// En cada página: permite cortar la conexión sin cerrarla, y dejar sin red a la pantalla de la PC.
function controlarConexion() {
  window.WebSocket = class extends WebSocket {
    constructor(url) {
      super(top.sinRed && window !== top ? 'ws://localhost:1/' : url);
      window.socket = this;
    }
  };
}

const test = base.extend({
  // Abre una página en un navegador aparte, como otro dispositivo.
  abrir: async ({ browser }, use) => {
    const contextos = [];
    await use(async (url, dispositivo) => {
      const contexto = await browser.newContext(dispositivo);
      contextos.push(contexto);
      await contexto.addInitScript(controlarConexion);
      const page = await contexto.newPage();
      await page.clock.install();
      if (url) await page.goto(url);
      return page;
    });
    await Promise.all(contextos.map((c) => c.close()));
  },

  pc: async ({ servidor, abrir }, use) => {
    const pc = await abrir(servidor.url);
    await expect(pc.locator('#link')).toHaveAttribute('href', /room=[A-Z]{4}/);
    await use(pc);
  },
});

const link = (pc) => pc.locator('#link').getAttribute('href');
const cortar = (page) => page.evaluate(() => socket.close());
const estado = (celular) => celular.locator('#status');
const pausar = async (page) => page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);

// Con el reloj de la página parado, no vuelve a conectarse hasta que se reanude.
async function desconectar(page) {
  await pausar(page);
  await cortar(page);
}

test.describe('Reconexión', () => {
  for (const modo of ['Single player', 'Por turnos']) {
    for (const vencida of [false, true]) {
      test(`${modo}: el celular recargado sin la PC recupera su turno cuando ella vuelve${vencida ? ', aunque la sala haya vencido' : ''}`, async ({ servidor, abrir, pc }) => {
        const url = await link(pc);
        const celulares = [];
        for (const [i, d] of ['Pixel 7', 'iPhone 13'].entries()) {
          const { defaultBrowserType, ...dispositivo } = devices[d];
          celulares.push(await abrir(url, dispositivo));
          await escribirNombre(celulares[i]);
          await expect(estado(celulares[i])).toContainText(`Conectado como Celular ${i + 1}`);
        }
        await pc.locator('#modes').getByText(modo).click();
        await expect(pc.locator('#turn .text')).toContainText(/Celular \d/);
        const leToca = await pc.evaluate(() => current().name);
        const [activo, otro] = leToca === 'Celular 1' ? celulares : [...celulares].reverse();
        const tirar = activo.locator('#throw');
        await expect(tirar).toBeEnabled();

        await desconectar(pc);
        await expect(estado(activo)).toContainText('La pantalla se desconectó, esperando');
        await activo.reload();
        await expect(estado(activo)).toContainText('La pantalla se desconectó, esperando');
        await expect(tirar).toBeDisabled();
        if (vencida) {
          servidor.adelantar(RESERVA);
          for (const c of celulares) await expect(estado(c)).toContainText('Si no vuelve, escaneá el QR de nuevo');
        }

        await pc.clock.resume();
        for (const [i, c] of celulares.entries()) await expect(estado(c)).toContainText(`Conectado como Celular ${i + 1}`);
        await expect(tirar).toBeEnabled();
        await expect(otro.locator('#throw')).toBeDisabled();
        expect(await pc.evaluate(() => current().name)).toBe(leToca);
        expect(await link(pc)).toBe(url);
      });
    }
  }

  test('Al recargar la PC, vuelve a la misma sala con sus celulares', async ({ abrir, pc }) => {
    const url = await link(pc);
    const celular = await abrir(url);
    await escribirNombre(celular);
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    await pc.reload();
    await expect(pc.locator('#guests')).toContainText('Celular 1');
    await expect(pc.locator('#link')).toHaveAttribute('href', url);
  });

  test('Si la PC se corta mientras el celular cambia su nombre, al volver lo muestra con el nuevo', async ({ abrir, pc }) => {
    const celular = await abrir(await link(pc));
    await escribirNombre(celular, 'Leandro');
    await expect(estado(celular)).toContainText('Conectado como Leandro');
    await celular.getByRole('button', { name: 'Cambiar nombre' }).click();
    await celular.getByLabel('¿Cómo te llamás?').fill('Martín');
    await desconectar(pc);
    await expect(estado(celular)).toContainText('La pantalla se desconectó');
    await celular.getByRole('button', { name: 'Guardar' }).click();
    await expect(estado(celular)).toBeVisible(); // cerró el formulario y sigue esperando a la PC
    await pc.clock.resume();
    await expect(estado(celular)).toContainText('Conectado como Martín');
    await expect(pc.locator('#guests li')).toHaveText(['Martín']);
  });

  for (const corte of ['la PC', 'el celular']) {
    test(`Si "Sofi 2" pide "Sofi", ya libre, con ${corte} sin conexión, al volver lo recibe`, async ({ abrir, pc }) => {
      const url = await link(pc);
      const [primera, segunda] = [await abrir(url), await abrir(url)];
      await escribirNombre(primera, 'Sofi');
      await expect(estado(primera)).toContainText('Conectado como Sofi (');
      await escribirNombre(segunda, 'Sofi');
      await expect(estado(segunda)).toContainText('Conectado como Sofi 2 (');
      await primera.getByRole('button', { name: 'Cambiar nombre' }).click();
      await primera.getByLabel('¿Cómo te llamás?').fill('Ana');
      await primera.getByRole('button', { name: 'Guardar' }).click();
      await expect(pc.locator('#guests li')).toHaveText(['Ana', 'Sofi 2']);

      const cortada = corte === 'la PC' ? pc : segunda;
      await segunda.getByRole('button', { name: 'Cambiar nombre' }).click();
      await desconectar(cortada);
      await expect(estado(segunda)).toContainText(corte === 'la PC' ? 'La pantalla se desconectó' : 'Sin conexión');
      await segunda.getByRole('button', { name: 'Guardar' }).click();
      await expect(estado(segunda)).toBeVisible();
      await cortada.clock.resume();
      await expect(estado(segunda)).toContainText('Conectado como Sofi (');
      await expect(pc.locator('#guests li')).toHaveText(['Ana', 'Sofi']);
    });
  }

  test('Sin la sala, el celular pregunta cada vez menos, hasta cada 15 segundos, y empieza de nuevo después de entrar', async ({ servidor, abrir, pc }) => {
    const celular = await abrir();
    await pausar(celular);
    let pedidos = 0, esperas = 0;
    celular.on('websocket', (ws) => {
      ws.on('framesent', ({ payload }) => { if (JSON.parse(payload).type === 'join') pedidos++; });
      ws.on('framereceived', ({ payload }) => { if (JSON.parse(payload).type === 'waiting') esperas++; });
    });
    // El pedido siguiente sale justo a los `ms`, no antes, y el servidor contesta que la sala no existe.
    const pideALos = async (ms) => {
      const antes = pedidos;
      await celular.clock.runFor(ms - 1);
      await celular.waitForTimeout(100);
      expect(pedidos, `No tiene que preguntar antes de ${ms} ms`).toBe(antes);
      const respuesta = esperas + 1;
      await celular.clock.runFor(1);
      await expect.poll(() => esperas, `Tiene que preguntar a los ${ms} ms`).toBe(respuesta);
      expect(pedidos).toBe(antes + 1);
    };
    const vencerSala = async () => {
      await desconectar(pc);
      await expect(estado(celular)).toContainText('La pantalla se desconectó, esperando');
      servidor.adelantar(RESERVA);
      await expect(estado(celular)).toContainText('Sin conexión');
      await pideALos(500); // la reconexión
      await expect(estado(celular)).toContainText('Si no vuelve, escaneá el QR de nuevo');
    };

    await celular.goto(await link(pc));
    await escribirNombre(celular);
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    await vencerSala();
    for (const ms of [1000, 2000, 4000, 8000, 15_000, 15_000]) await pideALos(ms);

    // Al cortarse, olvida el pedido pendiente: no se suma al de la conexión nueva.
    await cortar(celular);
    await expect(estado(celular)).toContainText('Sin conexión');
    await pideALos(500);
    await pideALos(15_000);

    await pc.clock.resume();
    await expect(pc.locator('#status')).toHaveText('Servidor: conectado');
    await celular.clock.runFor(15_000);
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    await vencerSala();
    await pideALos(1000);
  });

  test('Mientras la sala está reservada, otra PC sin la clave no se queda con ella ni con sus celulares', async ({ servidor, abrir, pc }) => {
    const url = await link(pc);
    const sala = new URL(url).searchParams.get('room');
    const celular = await abrir(url);
    await escribirNombre(celular);
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    await desconectar(pc);
    await expect(estado(celular)).toContainText('La pantalla se desconectó, esperando');

    for (const key of [undefined, 'f'.repeat(32)]) {
      const otra = new WebSocket(new URL('ws', servidor.url));
      await once(otra, 'open');
      otra.send(JSON.stringify({ type: 'host', room: sala, key }));
      const [{ data }] = await once(otra, 'message');
      expect(JSON.parse(data)).toMatchObject({ type: 'room', room: expect.not.stringMatching(sala) });
      otra.close();
    }
    await expect(estado(celular)).toContainText('La pantalla se desconectó, esperando');

    await pc.clock.resume();
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    expect(await link(pc)).toBe(url);
  });

  test('En /prueba, el jugador simulado vuelve solo si pierde la sala y regresa antes que la PC', async ({ servidor, abrir }) => {
    const prueba = await abrir(new URL('prueba', servidor.url).href);
    const pantalla = prueba.frameLocator('#host');
    await expect(pantalla.locator('#link')).toHaveAttribute('href', /room=[A-Z]{4}/);
    const celular = await abrir(await pantalla.locator('#link').getAttribute('href'));
    await escribirNombre(celular);
    await expect(estado(celular)).toContainText('Conectado como Celular 1');
    const boton = prueba.locator('.sim').first().locator('.toggle');
    await boton.click();
    await expect(boton).toHaveText('Desconectar');

    let esperas = 0;
    prueba.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => { if (JSON.parse(payload).type === 'waiting') esperas++; }));
    await prueba.evaluate(() => { window.sinRed = true; document.getElementById('host').contentWindow.socket.close(); });
    await expect(estado(celular)).toContainText('La pantalla se desconectó, esperando');
    servidor.adelantar(RESERVA);
    await expect.poll(() => esperas).toBeGreaterThan(0);
    await expect(boton).toHaveText('Conectando…');

    await prueba.evaluate(() => { window.sinRed = false; });
    await expect(boton).toHaveText('Desconectar', { timeout: 20_000 });
    await expect(pantalla.locator('#guests')).toContainText('Simulado 1');
  });
});
