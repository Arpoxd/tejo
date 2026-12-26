// Un servidor propio por prueba, para adelantarle el reloj o llenarlo sin afectar a las demás.
const { test: base } = require('@playwright/test');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');

exports.test = base.extend({
  servidor: async ({}, use, testInfo) => {
    const url = `http://localhost:${3200 + testInfo.parallelIndex}/`;
    const proceso = spawn(process.execPath, ['-e', `
      const { mock } = require('node:test');
      mock.timers.enable({ apis: ['setTimeout'] });
      process.on('message', (ms) => { mock.timers.tick(ms); process.send('listo'); });
      require('./server');
    `], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: new URL(url).port, SIMULADOR: '1' }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    await once(proceso.stdout, 'data');
    await use({ url, adelantar: (ms) => { proceso.send(ms); return once(proceso, 'message'); } });
    proceso.kill();
    await once(proceso, 'exit');
  },
});
