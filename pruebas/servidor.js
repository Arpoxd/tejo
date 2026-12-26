// Un servidor propio por prueba, para adelantarle el reloj, frenarle una conexión o llenarlo sin afectar a las demás.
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
      const conexiones = new Map(); // puerto del cliente -> su conexión, del lado del servidor
      require('node:diagnostics_channel').subscribe('net.server.socket', ({ socket }) => conexiones.set(socket.remotePort, socket));
      process.on('message', ([orden, valor]) => {
        if (orden === 'adelantar') mock.timers.tick(valor); else conexiones.get(valor)?.[orden]();
        process.send('listo');
      });
      require('./server');
    `], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: new URL(url).port, SIMULADOR: '1' }, stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    await once(proceso.stdout, 'data');
    const pedir = (orden, valor) => { proceso.send([orden, valor]); return once(proceso, 'message'); };
    await use({
      url,
      adelantar: (ms) => pedir('adelantar', ms),
      // Lo que el servidor le manda a ese cliente queda pendiente, sin salir, hasta soltarlo: una red que no acepta más.
      frenar: (ws) => pedir('cork', ws._socket.localPort),
      soltar: (ws) => pedir('uncork', ws._socket.localPort),
    });
    proceso.kill();
    await once(proceso, 'exit');
  },
});
