// node --test pruebas/reconexion.js
// Requiere playwright con Chromium. CHROME permite usar un ejecutable ya instalado.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

test('el celular espera y recupera su turno con la misma PC', async (t) => {
  // Adelantar el reloj del servidor sin cambiar los tiempos del juego.
  const server = spawn(process.execPath, ['-e', `
    const { mock } = require('node:test');
    mock.timers.enable({ apis: ['setTimeout'] });
    process.on('message', ms => mock.timers.tick(ms));
    require('./server');
  `], { env: { ...process.env, PORT: 3198 }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
  t.after(() => server.kill());
  await once(server.stdout, 'data');
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const host = await browser.newPage();
  const a = await browser.newPage(devices['Pixel 7']);
  const b = await browser.newPage(devices['iPhone 13']);
  for (const page of [host, a, b]) {
    page.setDefaultTimeout(5000);
    // Cortar el transporte sin perder la página ni el estado de la partida.
    await page.addInitScript(() => {
      window.WebSocket = class extends WebSocket {
        constructor(url) { super(url); window.socket = this; }
      };
    });
  }
  await host.clock.install();
  await host.goto('http://localhost:3198');
  await host.waitForFunction(() => /^[A-Z]{4}$/.test(room));
  const url = await host.locator('#link').getAttribute('href');
  const connected = (page, n) => page.locator('#status.ok').filter({ hasText: `Celular ${n}` }).waitFor();
  const waiting = page => page.locator('#status').filter({ hasText: /desconectó, esperando/i }).waitFor();
  await a.goto(url);
  await connected(a, 1);
  await b.goto(url);
  await connected(b, 2);
  for (const mode of ['single', 'turns']) {
    await host.locator(`label:has(input[value=${mode}])`).click();
    await host.waitForFunction(() => !!current());
    const player = await host.evaluate(() => current().name);
    const [active, other] = player === 'Celular 1' ? [a, b] : [b, a];
    await active.waitForSelector('#throw:enabled');
    await active.evaluate(() => socket.close());
    await active.waitForSelector('#throw:disabled');
    await active.waitForSelector('#throw:enabled');
    await host.clock.pauseAt(new Date(await host.evaluate(() => Date.now()) + 1000));
    await host.evaluate(() => socket.close());
    await waiting(active);
    await active.reload();
    await waiting(active);
    assert(await active.isDisabled('#throw'));
    if (mode === 'turns') {
      let joins = 0;
      active.on('websocket', ws => ws.on('framesent', ({ payload }) => {
        if (JSON.parse(payload).type === 'join') joins++;
      }));
      const reconnect = active.waitForEvent('websocket');
      server.send(30 * 60 * 1000);
      await reconnect;
      await active.getByText('Esperando a la pantalla…', { exact: true }).waitFor();
      await active.waitForTimeout(3500);
      assert.equal(joins, 3, 'join inicial y dos reintentos (1 y 2 segundos)');
    }
    await host.clock.resume();
    await connected(a, 1);
    await connected(b, 2);
    await active.waitForSelector('#throw:enabled');
    assert(await other.isDisabled('#throw'));
    assert.equal(await host.evaluate(() => current().name), player);
    assert.equal(await host.locator('#link').getAttribute('href'), url);
  }
  await host.reload();
  await host.waitForFunction(() => players.filter(p => p.online).length === 2);
  assert.equal(await host.locator('#link').getAttribute('href'), url);
});
