// Abre el juego real para las pruebas: la pantalla de la PC y un navegador aparte por celular,
// conectados al servidor. Las pruebas miran lo mismo que ve un jugador: textos, botones y pista.
const { test: base, expect } = require('@playwright/test');

// Medidas de la pista en el dibujo (400 × 1000). El tejo sale de abajo y avanza hacia arriba.
const PISTA = { x0: 20, x1: 380, y0: 40, y1: 960 };
const LIMITE_AMARILLO = PISTA.y1 - (PISTA.y1 - PISTA.y0) / 3; // termina el primer tercio
const SALIDA = { x: 200, y: 920 };
const ALCANCE = 900; // distancia con fuerza 1

// En cada celular: anota hasta qué marca de la PC le llegó. Ver alDia().
function anotarMarcas() {
  window.WebSocket = class extends WebSocket {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (e) => {
        const { data } = JSON.parse(e.data);
        if (data?.type === 'marca') window.marca = data.numero;
      });
    }
  };
}

async function escribirNombre(page, nombre = '') {
  await page.getByLabel('¿Cómo te llamás?').fill(nombre);
  await page.getByRole('button', { name: 'Entrar a jugar' }).click();
}

class Celular {
  // `nombre`: cómo lo muestra el juego. `escribe`: lo que pone al entrar, si pone algo.
  constructor(juego, context, nombre, escribe = '') {
    Object.assign(this, { juego, context, nombre, escribe });
  }

  // Escanear el QR: abre el link que muestra la PC. Pide el nombre solo la primera vez que se usa
  // ese navegador; después tiene que entrar directo.
  async entrar() {
    this.page = await this.context.newPage();
    await this.page.goto(await this.juego.pc.locator('#link').getAttribute('href'));
    if (!this.entro) await escribirNombre(this.page, this.escribe);
    this.entro = true;
    await expect(this.page.locator('#status')).toContainText(`Conectado como ${this.nombre}`);
    this.turno = this.page.locator('#turn .text');
    this.botonTirar = this.page.locator('#throw');
    this.elegirModo = this.page.locator('#pick');
    this.elegirOtroModo = this.page.locator('#back');
    this.terminarPartida = this.page.locator('#end');
    this.ganaste = this.page.getByText('¡Ganaste!');
    this.tablero = this.page.locator('#board');
  }

  // El renglón de un jugador en el marcador de este celular.
  renglon(jugador) {
    return this.tablero.locator('li').filter({ has: this.page.getByText(jugador.nombre, { exact: true }) });
  }

  async salir() {
    await this.page.close();
    await expect(this.juego.conectados.filter({ hasText: this.nombre })).toHaveCount(0);
  }

  async tocarModo(texto) {
    const boton = this.elegirModo.getByText(texto);
    await expect(boton).toBeVisible();
    await this.page.waitForTimeout(700); // recién aparecidos, los botones ignoran el toque
    await boton.click();
  }

  // Manda un mensaje al juego sin pasar por los botones.
  mandar(data) {
    return this.page.evaluate((d) => net.send({ type: 'msg', data: d }), data);
  }

  // Tira para que caiga justo en (x, y) de la pista, y espera a que caiga.
  async tirar({ x, y }) {
    await expect(this.botonTirar, `Le tiene que tocar a ${this.nombre}`).toBeEnabled();
    const dx = x - SALIDA.x, dy = SALIDA.y - y;
    await this.mandar({ type: 'throw', power: Math.hypot(dx, dy) / ALCANCE, angle: Math.atan2(dx, dy) });
    await this.juego.esperarCaida(this);
  }

  // Tira como una persona: mantiene el botón apretado y lo suelta.
  async tirarConElBoton() {
    await expect(this.botonTirar).toBeEnabled();
    await this.botonTirar.hover();
    await this.page.mouse.down();
    await this.page.waitForTimeout(800);
    await this.page.mouse.up();
    await this.juego.esperarCaida(this);
  }

  // Intenta tirar aunque no le toque.
  async tirarSinPermiso() {
    await expect(this.botonTirar, `A ${this.nombre} no le toca`).toBeDisabled();
    await this.mandar({ type: 'throw', power: 0.6, angle: 0 });
    await this.page.waitForTimeout(300);
    await expect(this.juego.turno, `El tiro de ${this.nombre} no vale`).not.toContainText('tiró');
  }
}

class Juego {
  constructor(pc, browser) {
    Object.assign(this, { pc, browser, celulares: [], marcas: 0 });
    this.turno = pc.locator('#turn .text');
    this.resultado = pc.locator('#winner');
    this.puntos = pc.locator('.player .score');
    this.conectados = pc.locator('#guests li:not(.empty)');
    this.masCercanos = pc.locator('#ranking li:not(.empty)');
    this.siguiente = pc.locator('#restart');
    this.terminarPartida = pc.locator('#end');
    this.confirmacion = pc.locator('#confirm');
  }

  // Entran sin escribir su nombre: se llaman "Celular N".
  conectar(cantidad = 1) { return this.conectarCon(...Array(cantidad).fill('')); }

  // Entra un celular por nombre. Si el juego lo muestra distinto: [lo que escribe, cómo queda].
  async conectarCon(...nombres) {
    const nuevos = [];
    for (const [escribe, queda] of nombres.map((n) => [n].flat())) {
      const context = await this.browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.route('**/log', (route) => route.fulfill({ status: 204 })); // sin registros de calibración
      await context.addInitScript(anotarMarcas);
      const celular = new Celular(this, context, queda || escribe || `Celular ${this.celulares.length + 1}`, escribe);
      this.celulares.push(celular);
      await celular.entrar();
      nuevos.push(celular);
    }
    return nuevos;
  }

  modo(texto) { return this.pc.locator('#modes').getByLabel(texto); }
  tocarModo(texto) { return this.pc.locator('#modes').getByText(texto).click(); }

  async eligiendoModo() {
    await expect(this.turno).toContainText('Elegí el modo de juego');
    await expect(this.pc.locator('#modes :checked')).toHaveCount(0);
  }

  // La tarjeta de un jugador en la PC.
  tarjeta(celular) {
    return this.pc.locator('.player').filter({ has: this.pc.getByText(celular.nombre, { exact: true }) });
  }

  disponibles(celular) {
    return this.tarjeta(celular).locator('.discs .dot:not(.used)');
  }

  // La PC les avisa a los celulares un instante después de cambiar, y hasta entonces muestran el turno
  // anterior. Esto espera a que les llegue: la PC manda una marca detrás de sus avisos, y llegan en orden.
  async alDia() {
    const numero = ++this.marcas;
    await this.pc.evaluate((n) => net.send({ type: 'msg', data: { type: 'marca', numero: n } }), numero);
    const abiertos = this.celulares.filter((c) => !c.page.isClosed());
    await Promise.all(abiertos.map((c) => c.page.waitForFunction((n) => window.marca >= n, numero)));
  }

  async esperarCaida(celular) {
    await expect(this.turno).toContainText(`${celular.nombre} tiró`);
    await this.pc.clock.fastForward(1000); // adelanta el vuelo del tejo
    // Y el deslizamiento: cada cuadro avanza 50 ms como mucho, así que se adelanta de a uno.
    await expect.poll(async () => {
      await this.pc.clock.fastForward(50);
      return this.turno.textContent();
    }, { intervals: [1] }).not.toContain('tiró');
    await this.alDia();
  }

  // El celular al que le toca. Falla si le toca a más de uno.
  async leToca() {
    await this.alDia();
    let habilitados;
    await expect.poll(async () => {
      const listos = await Promise.all(this.celulares.map((c) => !c.page.isClosed() && c.botonTirar.isEnabled()));
      habilitados = this.celulares.filter((_, i) => listos[i]);
      return habilitados.length;
    }, { message: 'Le tiene que tocar a un solo celular' }).toBe(1);
    return habilitados[0];
  }

  async nadiePuedeTirar() {
    for (const c of this.celulares) if (!c.page.isClosed()) await expect(c.botonTirar).toBeDisabled();
  }

  // Dónde se ve el tejo amarillo en la pista; null si no está.
  amarillo() {
    return this.pc.locator('#canvas').evaluate((canvas) => {
      const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (data[i] !== 0xff || data[i + 1] !== 0xd1 || data[i + 2] !== 0x66) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return x1 < 0 ? null : { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    });
  }

  // Por turnos: juega una partida entera, con el amarillo ya tirado, para que la gane `ganador`.
  // El ganador deja un solo tejo cerca, el tercero: a 50 del amarillo, pasado y al costado. Los otros siete
  // quedan lejos. El rival rodea al amarillo con siete a poco más de 60, sin apilarlos, y deja el último
  // más lejos que todos. Así gana la partida solo quien tiene el más cercano, midiendo en línea recta.
  // Devuelve quién tiró cada tejo.
  async jugarPartida(ganador) {
    const orden = [];
    const tirados = new Map();
    for (let i = 0; i < 16; i++) {
      const c = await this.leToca();
      const n = (tirados.get(c) || 0) + 1;
      tirados.set(c, n);
      orden.push(c.nombre);
      // [a la derecha, hacia el jugador] del amarillo; con signo menos, al revés.
      const lejos = n < 3 ? n - 1 : n - 2; // 0 a 6, sin contar el tercero
      const angulo = ([-30, 0, 30, 90, 60, 150, 120][n - 1] * Math.PI) / 180; // el rival rodea al amarillo
      const [dx, dy] = c === ganador
        ? (n === 3 ? [-36, -35] : [lejos % 2 ? 130 : -130, 200 + 40 * Math.floor(lejos / 2)])
        : (n === 8 ? [0, 400] : [(60 + n) * Math.cos(angulo), (60 + n) * Math.sin(angulo)]);
      await c.tirar({ x: AMARILLO.x + dx, y: AMARILLO.y + dy });
    }
    return orden;
  }
}

const AMARILLO = { x: 200, y: 300 }; // un lugar válido para el amarillo

const test = base.extend({
  juego: async ({ page, browser }, use) => {
    await page.clock.install(); // el reloj de la PC se puede adelantar
    await page.goto('./');
    await expect(page.locator('#link')).toHaveAttribute('href', /room=[A-Z]{4}/);
    const juego = new Juego(page, browser);
    await use(juego);
    await Promise.all(juego.celulares.map((c) => c.context.close()));
  },
});

module.exports = { test, escribirNombre, expect, PISTA, LIMITE_AMARILLO, AMARILLO, SALIDA, ALCANCE };
