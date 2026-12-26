// Una prueba por regla del juego. Las reglas son de Leandro: https://trello.com/c/eIONya92
// Si una falla, el juego dejó de cumplir esa regla: no cambies la prueba sin su OK.
const { test, expect, escribirNombre, PISTA, LIMITE_AMARILLO, AMARILLO, SALIDA, ALCANCE } = require('./juego.js');

// Dos celulares en un juego por turnos. Devuelve quién tira el amarillo y el otro.
async function porTurnos(juego, nombres = ['', '']) {
  const dos = await juego.conectarCon(...nombres);
  await juego.tocarModo('Por turnos');
  const tiraAmarillo = await juego.leToca();
  return { tiraAmarillo, otro: dos.find((c) => c !== tiraAmarillo) };
}

// En el celular: el tiro de respaldo, que carga la fuerza con el tiempo apretado.
function sinSensores() {
  document.getElementById('enable').hidden = true;
  setSensors('off', 'Sin sensores');
}

async function cambiarNombre({ page }, nombre) {
  await page.getByRole('button', { name: 'Cambiar nombre' }).click();
  await page.getByLabel('¿Cómo te llamás?').fill(nombre);
  await page.getByRole('button', { name: 'Guardar' }).click();
}

// El marcador, desde el punto de vista de un jugador: [los suyos, los del otro].
async function marcador(juego, celular) {
  const puntos = (await juego.puntos.allTextContents()).map(Number);
  return celular.nombre === 'Celular 1' ? puntos : puntos.reverse();
}

test.describe('Elegir el modo', () => {
  test('El modo lo elige el primer celular conectado', async ({ juego }) => {
    const [primero] = await juego.conectar(2);
    await primero.tocarModo('Por turnos');
    await expect(juego.modo('Por turnos')).toBeChecked();
  });

  test('La PC también puede elegir el modo', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await juego.tocarModo('Single player');
    await expect(juego.modo('Single player')).toBeChecked();
    await expect(primero.botonTirar).toBeEnabled();
  });

  test('Los demás celulares no pueden elegir el modo', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    await expect(primero.elegirModo).toBeVisible();
    await expect(segundo.turno).toContainText('Celular 1 está eligiendo');
    await expect(segundo.elegirModo).toBeHidden();
    await segundo.mandar({ type: 'mode', mode: 'single' });
    await segundo.page.waitForTimeout(300);
    await juego.eligiendoModo();
  });

  test('Si el primer celular se va, elige el siguiente', async ({ juego }) => {
    const [primero, segundo, tercero] = await juego.conectar(3);
    await primero.salir();
    await expect(tercero.elegirModo).toBeHidden();
    await segundo.tocarModo('Single player');
    await expect(juego.modo('Single player')).toBeChecked();
  });

  test('El primer celular puede volver a elegir el modo mientras falta un jugador', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await primero.tocarModo('Por turnos');
    await expect(primero.turno).toContainText('Falta otro jugador');
    await primero.elegirOtroModo.click();
    await juego.eligiendoModo();
    await expect(primero.elegirModo).toBeVisible();
  });

  test('El primer celular puede volver a elegir el modo al terminar el juego', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    await primero.tocarModo('Single player');
    for (let i = 0; i < 8; i++) {
      await expect(primero.elegirOtroModo).toBeHidden();
      await primero.tirar({ x: 200, y: 300 });
    }
    await expect(segundo.elegirOtroModo).toBeHidden();
    await primero.elegirOtroModo.click();
    await juego.eligiendoModo();

    await primero.tocarModo('Por turnos');
    for (let partida = 1; partida <= 2; partida++) {
      await (await juego.leToca()).tirar(AMARILLO);
      await expect(primero.elegirOtroModo).toBeHidden();
      await juego.jugarPartida(primero);
      if (partida === 1) {
        await expect(primero.turno).toContainText('ganó la partida');
        await expect(primero.elegirOtroModo).toBeHidden(); // terminó la partida, no el juego
        await juego.siguiente.click();
      }
    }
    await expect(segundo.elegirOtroModo).toBeHidden();
    await primero.elegirOtroModo.click();
    await juego.eligiendoModo();
  });

  test('La PC pide confirmación antes de cambiar de modo si hay un juego empezado', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await juego.tocarModo('Single player');
    await primero.tirar({ x: 200, y: 300 });

    await juego.tocarModo('Por turnos');
    await expect(juego.confirmacion).toBeVisible();
    await juego.confirmacion.getByText('Seguir jugando').click();
    await expect(juego.modo('Single player')).toBeChecked();
    await expect(juego.disponibles(primero)).toHaveCount(7);

    await juego.tocarModo('Por turnos');
    await juego.confirmacion.getByRole('button', { name: 'Cambiar de modo' }).click();
    await expect(juego.modo('Por turnos')).toBeChecked();
  });
});

test.describe('Single player', () => {
  test('En single player el tejo amarillo lo tira la PC', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await juego.tocarModo('Single player');
    await expect.poll(() => juego.amarillo()).not.toBeNull();
    await expect(primero.turno).toHaveText('Tu turno: tirá tu tejo');
  });

  test('En single player tira solo el primer celular conectado', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    await juego.tocarModo('Single player');
    for (let quedan = 7; quedan >= 5; quedan--) {
      await segundo.tirarSinPermiso();
      await primero.tirarConElBoton();
      await expect(juego.disponibles(primero)).toHaveCount(quedan);
    }
  });

  test('En single player, "Nueva partida" arranca otra y tira el primer celular conectado', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    // Con el primero afuera juega el segundo, y el primero vuelve en medio de esa partida.
    await primero.salir();
    await juego.tocarModo('Single player');
    await segundo.tirar({ x: 200, y: 300 });
    await primero.entrar();
    await segundo.salir();
    await segundo.entrar();
    expect(await juego.leToca()).toBe(segundo);
    for (let i = 0; i < 7; i++) await segundo.tirar({ x: 200, y: 300 });
    await expect(juego.siguiente).toHaveText('Nueva partida');
    await juego.siguiente.click();
    await expect(juego.masCercanos).toHaveCount(0);
    await expect(juego.disponibles(primero)).toHaveCount(8);
    expect(await juego.leToca()).toBe(primero);
  });

  test('En single player la partida es de 8 tejos', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await juego.tocarModo('Single player');
    for (let quedan = 8; quedan > 0; quedan--) {
      await expect(juego.disponibles(primero)).toHaveCount(quedan);
      await primero.tirar({ x: 200, y: 300 });
    }
    await expect(juego.resultado).toContainText('Fin de la partida');
    await juego.nadiePuedeTirar();
  });
});

test.describe('Tejo amarillo', () => {
  test('En single player el amarillo cae siempre en los dos últimos tercios de la pista', async ({ juego }) => {
    // Los dos extremos del azar y 20 tiros comunes.
    for (const azar of [0, 0.999999, ...Array(20).fill(null)]) {
      await juego.pc.evaluate((valor) => {
        window.azarReal ??= Math.random;
        Math.random = valor === null ? window.azarReal : () => valor;
      }, azar);
      await juego.tocarModo('Por turnos'); // salir y volver a entrar tira otro amarillo
      await expect.poll(() => juego.amarillo()).toBeNull();
      await juego.tocarModo('Single player');
      await expect.poll(() => juego.amarillo()).not.toBeNull();
      const { x, y } = await juego.amarillo();
      expect(x).toBeGreaterThan(PISTA.x0);
      expect(x).toBeLessThan(PISTA.x1);
      expect(y).toBeGreaterThan(PISTA.y0);
      expect(y).toBeLessThan(LIMITE_AMARILLO);
    }
  });

  test('En single player el amarillo cae solo donde un tiro puede llegar', async ({ juego }) => {
    await juego.conectar();
    const apuntado = 14; // grados: hasta dónde apunta el celular. Escrito acá para que un cambio en el juego se note.
    const alBorde = SALIDA.x - PISTA.x0 - 20; // lo más al costado que entra el amarillo, de radio 20
    const salieron = [];
    // Los cuatro rincones del azar (el sorteo usa dos números) y 20 sorteos comunes.
    for (const azar of [[0, 0], [0, 0.999999], [0.999999, 0], [0.999999, 0.999999], ...Array(20).fill(null)]) {
      await juego.pc.evaluate((valores) => {
        window.azarReal ??= Math.random;
        let i = 0;
        Math.random = valores ? () => valores[i++ % 2] : window.azarReal;
      }, azar);
      await juego.tocarModo('Por turnos'); // salir y volver a entrar tira otro amarillo
      await expect.poll(() => juego.amarillo()).toBeNull();
      await juego.tocarModo('Single player');
      await expect.poll(() => juego.amarillo()).not.toBeNull();
      const { x, y } = await juego.amarillo();
      // Con 2 de margen: el lugar se mide en el dibujo.
      const alcance = (SALIDA.y - y) * Math.tan((apuntado * Math.PI) / 180);
      expect(Math.abs(x - SALIDA.x), `El amarillo en (${x}, ${y}) queda al costado de todo tiro`).toBeLessThan(alcance + 2);
      expect(Math.hypot(x - SALIDA.x, SALIDA.y - y)).toBeLessThan(ALCANCE);
      // En un rincón del azar llega al costado hasta donde puede: el tope de los tiros o el borde.
      if (azar) expect(Math.abs(x - SALIDA.x), `El amarillo en (${x}, ${y}) no llega al límite`).toBeGreaterThan(Math.min(alcance, alBorde) - 5);
      salieron.push({ x, y });
    }
    // Usa toda su zona, de punta a punta: desde el fondo hasta donde empieza, y donde se llega, todo el ancho.
    const xs = salieron.map((p) => p.x), ys = salieron.map((p) => p.y);
    expect(Math.min(...ys)).toBeLessThan(PISTA.y0 + 30);
    expect(Math.max(...ys)).toBeGreaterThan(LIMITE_AMARILLO - 30);
    expect(Math.min(...xs)).toBeLessThan(PISTA.x0 + 30);
    expect(Math.max(...xs)).toBeGreaterThan(PISTA.x1 - 30);
  });

  test('Por turnos, si el amarillo cae fuera de los dos últimos tercios, se repite el tiro', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    const afuera = [
      { x: 200, y: LIMITE_AMARILLO + 10 }, // corto por poco
      { x: 200, y: 800 },                  // muy corto
      { x: 200, y: PISTA.y0 - 10 },        // se pasó del fondo
      { x: PISTA.x0 - 10, y: 400 },        // por la izquierda
      { x: PISTA.x1 + 10, y: 400 },        // por la derecha
    ];
    for (const lugar of afuera) {
      await tiraAmarillo.tirar(lugar);
      await expect(tiraAmarillo.turno).toContainText('tirá de nuevo el tejo amarillo');
      await expect(otro.botonTirar).toBeDisabled();
    }
    await tiraAmarillo.tirar({ x: 200, y: LIMITE_AMARILLO - 10 }); // adentro por poco
    await expect(otro.turno).toHaveText('Tu turno: tirá tu tejo');
  });

  test('Por turnos, el amarillo vale en cualquier lugar de los dos últimos tercios', async ({ juego }) => {
    await juego.conectar(2);
    for (const lugar of [
      { x: 200, y: LIMITE_AMARILLO - 10 },
      { x: 200, y: PISTA.y0 + 10 },
      { x: PISTA.x0 + 10, y: 400 },
      { x: PISTA.x1 - 10, y: 400 },
    ]) {
      await juego.tocarModo('Por turnos');
      await (await juego.leToca()).tirar(lugar);
      await expect(juego.turno).toContainText('tira su tejo');
      await juego.tocarModo('Single player');
      await juego.confirmacion.getByRole('button', { name: 'Cambiar de modo' }).click();
    }
  });

  test('El amarillo de la primera partida se sortea', async ({ juego }) => {
    await juego.conectar(2);
    const salieron = new Set();
    // En 30 juegos nuevos, que salga siempre el mismo es casi imposible.
    for (let i = 0; i < 30 && salieron.size < 2; i++) {
      await juego.tocarModo('Por turnos');
      await expect(juego.turno).toContainText('tira el tejo amarillo');
      salieron.add((await juego.leToca()).nombre);
      await juego.tocarModo('Single player');
      await juego.confirmacion.getByRole('button', { name: 'Cambiar de modo' }).click();
      await expect(juego.turno).toHaveText('Turno de Celular 1: tira su tejo');
    }
    expect([...salieron].sort()).toEqual(['Celular 1', 'Celular 2']);
  });

  test('El amarillo lo tira el ganador de la partida anterior', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    // Primero gana el que ya había tirado el amarillo y después el otro:
    // así no se confunde con alternar, con tirar siempre el mismo ni con que tire el perdedor.
    for (const ganador of [tiraAmarillo, otro]) {
      await (await juego.leToca()).tirar(AMARILLO);
      await juego.jugarPartida(ganador);
      await juego.siguiente.click();
      await expect(ganador.turno).toHaveText('Tu turno: tirá el tejo amarillo');
      expect(await juego.leToca()).toBe(ganador);
    }
  });
});

test.describe('Por turnos', () => {
  test('Por turnos juegan 2 jugadores', async ({ juego }) => {
    const [primero] = await juego.conectar();
    await juego.tocarModo('Por turnos');
    await expect(juego.turno).toContainText('Falta otro jugador');
    await expect(primero.botonTirar).toBeDisabled();

    // Con tres conectados juegan los dos primeros y el otro mira.
    await juego.tocarModo('Single player');
    const [segundo, tercero] = await juego.conectar(2);
    await juego.tocarModo('Por turnos');
    expect([primero, segundo]).toContain(await juego.leToca());
    await (await juego.leToca()).tirar(AMARILLO);
    for (let i = 0; i < 4; i++) {
      await tercero.tirarSinPermiso();
      await (await juego.leToca()).tirar({ x: 200, y: 400 });
    }
    await expect(juego.disponibles(primero)).toHaveCount(6);
    await expect(juego.disponibles(segundo)).toHaveCount(6);
  });

  test('8 tejos por jugador en cada partida', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    for (let partida = 1; partida <= 2; partida++) {
      await (await juego.leToca()).tirar(AMARILLO);
      await expect(juego.disponibles(tiraAmarillo)).toHaveCount(8);
      await expect(juego.disponibles(otro)).toHaveCount(8);
      await expect(juego.siguiente).toBeHidden();
      const orden = await juego.jugarPartida(tiraAmarillo);
      expect(orden.filter((nombre) => nombre === tiraAmarillo.nombre)).toHaveLength(8);
      expect(orden.filter((nombre) => nombre === otro.nombre)).toHaveLength(8);
      await expect(juego.siguiente).toBeVisible();
      await juego.nadiePuedeTirar();
      if (partida === 1) await juego.siguiente.click();
    }
  });

  test('Empieza el que no tiró el amarillo', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    expect(await juego.leToca()).toBe(otro);
    // En la segunda lo tira el que ganó, que ahora es el otro.
    await juego.jugarPartida(otro);
    await juego.siguiente.click();
    await otro.tirar(AMARILLO);
    expect(await juego.leToca()).toBe(tiraAmarillo);
  });

  test('Los jugadores se turnan de a un tejo', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    const orden = await juego.jugarPartida(tiraAmarillo);
    expect(orden).toEqual(Array(8).fill([otro.nombre, tiraAmarillo.nombre]).flat());
  });

  test('La PC y los celulares muestran de quién es el turno y qué hay que tirar', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await expect(juego.turno).toHaveText(`Turno de ${tiraAmarillo.nombre}: tira el tejo amarillo`);
    await expect(tiraAmarillo.turno).toHaveText('Tu turno: tirá el tejo amarillo');
    await expect(otro.turno).toHaveText(`Turno de ${tiraAmarillo.nombre}: tira el tejo amarillo`);
    await expect(tiraAmarillo.botonTirar).toBeVisible();
    await expect(otro.botonTirar).toBeHidden(); // no le toca: no hay botón
    await tiraAmarillo.tirar(AMARILLO);
    await expect(juego.turno).toHaveText(`Turno de ${otro.nombre}: tira su tejo`);
    await expect(otro.turno).toHaveText('Tu turno: tirá tu tejo');
    await expect(tiraAmarillo.turno).toHaveText(`Turno de ${otro.nombre}: tira su tejo`);
  });

  test('Cada jugador tiene un color distinto y ninguno es amarillo', async ({ juego }) => {
    await juego.conectar(10); // más que los 8 colores fijos
    await expect(juego.conectados).toHaveCount(10);
    const colores = await juego.conectados.locator('.dot').evaluateAll((dots) => dots.map((d) => getComputedStyle(d).backgroundColor));
    expect(new Set(colores).size).toBe(10);
    for (const color of colores) {
      const [r, g, b] = color.match(/\d+/g).map(Number);
      // Amarillo: mucho rojo y mucho verde, y bastante menos azul.
      expect(Math.min(r, g) > 150 && Math.min(r, g) - b > 60, `${color} parece amarillo`).toBe(false);
    }
  });
});

test.describe('Puntaje y mejor de 3', () => {
  test('El tejo más cercano al amarillo suma 1 punto', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    await expect(juego.puntos).toHaveText(['0', '0']);
    // El rival tiene más tejos cerca, pero el más cercano de todos es del ganador.
    await juego.jugarPartida(otro);
    await expect(juego.resultado).toContainText(`${otro.nombre} ganó la partida`);
    expect(await marcador(juego, otro)).toEqual([1, 0]);
  });

  test('Si alguien gana las dos primeras partidas, termina el juego', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    await juego.jugarPartida(otro);
    await expect(juego.resultado).not.toContainText('ganó el juego');
    await juego.siguiente.click();
    await otro.tirar(AMARILLO);
    await juego.jugarPartida(otro);
    await expect(juego.resultado).toContainText(`${otro.nombre} ganó el juego 2 a 0`);
    await expect(juego.siguiente).toHaveText('Nuevo juego');
    await juego.nadiePuedeTirar();
  });

  test('Con 1 a 1 se juega la tercera partida, y el que la gana gana el juego', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    for (const ganador of [tiraAmarillo, otro, tiraAmarillo]) {
      await expect(juego.resultado).not.toContainText('ganó el juego');
      await (await juego.leToca()).tirar(AMARILLO);
      await juego.jugarPartida(ganador);
      if (await juego.siguiente.textContent() === 'Siguiente partida') await juego.siguiente.click();
    }
    await expect(juego.resultado).toContainText(`${tiraAmarillo.nombre} ganó el juego 2 a 1`);
    expect(await marcador(juego, tiraAmarillo)).toEqual([2, 1]);
    await juego.nadiePuedeTirar();
  });

  test('Los tejos que caen fuera de la pista no cuentan', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar({ x: PISTA.x1 - 45, y: 400 });
    // Los de uno caen afuera, a 64 del amarillo; los del otro, adentro y más lejos.
    for (let i = 0; i < 8; i++) {
      await otro.tirar({ x: PISTA.x1 + 5, y: 440 });
      await tiraAmarillo.tirar({ x: 60 + 40 * i, y: 560 });
    }
    expect(await marcador(juego, tiraAmarillo)).toEqual([1, 0]);
  });

  test('Por turnos, si ningún tejo queda en la pista, la partida se repite sin puntos', async ({ juego }) => {
    const { tiraAmarillo } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    for (let i = 0; i < 16; i++) await (await juego.leToca()).tirar({ x: PISTA.x1 + 20, y: 400 });
    await expect(juego.resultado).toContainText('la partida se repite');
    await expect(juego.puntos).toHaveText(['0', '0']);
    await juego.siguiente.click();
    expect(await juego.leToca()).toBe(tiraAmarillo);
    await expect(tiraAmarillo.turno).toHaveText('Tu turno: tirá el tejo amarillo');
  });
});

test.describe('Nombres', () => {
  test('Cada jugador escribe su nombre al entrar, y así lo muestran la PC y los celulares', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego, ['Leandro', 'Sofi']);
    await expect(juego.conectados).toHaveText(['Leandro', 'Sofi']);
    await expect(juego.pc.locator('.player .name')).toHaveText(['Leandro', 'Sofi']);
    await tiraAmarillo.tirar(AMARILLO);
    await expect(juego.turno).toHaveText(`Turno de ${otro.nombre}: tira su tejo`);
    await expect(tiraAmarillo.turno).toHaveText(`Turno de ${otro.nombre}: tira su tejo`);
    await otro.tirar({ x: 200, y: 400 });
    await expect(juego.masCercanos).toContainText([otro.nombre]);
  });

  test('El que no escribe su nombre se llama "Celular" y un número', async ({ juego }) => {
    // El segundo ya se llama como le tocaría al tercero.
    await juego.conectarCon(['   ', 'Celular 1'], 'Celular 3', ['', 'Celular 4']);
    await expect(juego.conectados).toHaveText(['Celular 1', 'Celular 3', 'Celular 4']);
  });

  test('Si el nombre ya está usado, se le agrega un número', async ({ juego }) => {
    const largo = 'Maximiliano Giménez.'; // 20 letras, el máximo: el número también entra
    await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2'], ['SOFI', 'SOFI 3'], largo, [largo, 'Maximiliano Giméne 2']);
    await expect(juego.conectados).toHaveText(['Sofi', 'Sofi 2', 'SOFI 3', largo, 'Maximiliano Giméne 2']);
  });

  test('El nombre se muestra tal cual, aunque parezca código', async ({ juego }) => {
    const codigo = '<b id=ay>Leo</b>';
    const { tiraAmarillo, otro } = await porTurnos(juego, [codigo, 'Sofi']);
    await tiraAmarillo.tirar(AMARILLO);
    await otro.tirar({ x: 200, y: 400 });
    await tiraAmarillo.tirar({ x: 200, y: 500 });
    await expect(juego.conectados).toHaveText([codigo, 'Sofi']);
    await expect(juego.pc.locator('.player .name')).toHaveText([codigo, 'Sofi']);
    await expect(juego.masCercanos.locator('.name')).toHaveText([otro.nombre, tiraAmarillo.nombre]);
    await expect(otro.tablero.locator('.name')).toHaveText([codigo, 'Sofi']);
    for (const pagina of [juego.pc, otro.page, tiraAmarillo.page]) await expect(pagina.locator('#ay')).toHaveCount(0);
  });

  test('Con el nombre guardado entra directo, en la misma sala y en una nueva', async ({ juego }) => {
    const [celular] = await juego.conectarCon('Leandro', 'Sofi');
    await celular.page.reload();
    await expect(celular.page.locator('#status')).toContainText('Conectado como Leandro');
    await celular.salir();
    await celular.entrar(); // no lo vuelve a escribir
    await expect(juego.conectados).toHaveText(['Leandro', 'Sofi']);

    const otraPC = await celular.context.newPage();
    await otraPC.goto('./');
    await expect(otraPC.locator('#link')).toHaveAttribute('href', /room=[A-Z]{4}/);
    await celular.page.goto(await otraPC.locator('#link').getAttribute('href'));
    await expect(otraPC.locator('#guests li:not(.empty)')).toHaveText(['Leandro']);
    await expect(celular.page.getByLabel('¿Cómo te llamás?')).toBeHidden();
  });

  test('"Cambiar nombre" lo cambia en la PC y en los celulares en medio de una partida, sin perder el turno ni los tejos', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego, ['Leandro', 'Sofi']);
    await tiraAmarillo.tirar(AMARILLO);
    await otro.tirar({ x: 200, y: 400 });
    const color = () => juego.tarjeta(otro).locator('h2 .dot').evaluate((e) => getComputedStyle(e).backgroundColor);
    const antes = await color();

    // Los avisos de la PC que llegan mientras escribe no le cierran el formulario.
    await otro.page.getByRole('button', { name: 'Cambiar nombre' }).click();
    await expect(otro.page.getByLabel('¿Cómo te llamás?')).toHaveValue(otro.nombre);
    await otro.page.getByLabel('¿Cómo te llamás?').fill('Martín');
    await tiraAmarillo.tirar({ x: 200, y: 600 });
    await expect(otro.page.getByLabel('¿Cómo te llamás?')).toHaveValue('Martín');
    await otro.page.getByRole('button', { name: 'Guardar' }).click();

    const nombres = ['Leandro', 'Sofi'].map((n) => (n === otro.nombre ? 'Martín' : n));
    otro.nombre = 'Martín';
    await expect(otro.page.locator('#status')).toContainText('Conectado como Martín');
    await expect(juego.conectados).toHaveText(nombres);
    await expect(juego.pc.locator('.player .name')).toHaveText(nombres);
    await expect(juego.masCercanos.locator('.name')).toHaveText(['Martín', tiraAmarillo.nombre]);
    await expect(juego.turno).toHaveText('Turno de Martín: tira su tejo');
    await expect(tiraAmarillo.turno).toHaveText('Turno de Martín: tira su tejo');
    await expect(tiraAmarillo.tablero.locator('.name')).toHaveText(nombres);
    await expect(juego.disponibles(otro)).toHaveCount(7);
    expect(await color()).toBe(antes);
    await otro.tirar({ x: 200, y: 450 }); // sigue siendo su turno

    await juego.pc.reload(); // y la PC lo sigue conociendo por el nombre nuevo
    await expect(juego.conectados.filter({ hasText: 'Martín' })).toHaveCount(1);
  });

  test('Al cambiar el nombre se puede cancelar, y el propio no cuenta como repetido', async ({ juego }) => {
    const [leandro] = await juego.conectarCon('Leandro', 'Sofi');
    const cambiar = async (nombre, boton) => {
      await leandro.page.getByRole('button', { name: 'Cambiar nombre' }).click();
      await leandro.page.getByLabel('¿Cómo te llamás?').fill(nombre);
      await leandro.page.getByRole('button', { name: boton }).click();
    };
    await cambiar('Martín', 'Cancelar');
    await expect(leandro.page.locator('#status')).toContainText('Conectado como Leandro');
    await cambiar('LEANDRO', 'Guardar');
    await expect(juego.conectados).toHaveText(['LEANDRO', 'Sofi']); // tampoco quedó Martín
    await cambiar('Sofi', 'Guardar');
    await expect(juego.conectados).toHaveText(['Sofi 2', 'Sofi']);
    await cambiar('', 'Guardar');
    await expect(juego.conectados).toHaveText(['Celular 1', 'Sofi']);
  });

  test('El nombre queda guardado en el celular: vuelve con él aunque la PC ya no lo recuerde', async ({ juego }) => {
    const [celular] = await juego.conectarCon('Leandro');
    await celular.salir(); // cierra la página
    await juego.pc.evaluate(() => sessionStorage.removeItem('host-players'));
    await juego.pc.reload(); // la PC vuelve a la misma sala, sin sus jugadores
    await expect(juego.pc.locator('#status')).toHaveText('Servidor: conectado');
    await expect(juego.conectados).toHaveCount(0);
    await celular.entrar(); // no lo vuelve a escribir
    await expect(juego.conectados).toHaveText(['Leandro']);
  });

  test('Dos nombres repetidos no se intercambian si se recarga un celular y después la PC', async ({ juego }) => {
    const [primera, segunda] = await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2']);
    const colores = () => juego.conectados.locator('.dot').evaluateAll((dots) => dots.map((d) => getComputedStyle(d).backgroundColor));
    const antes = await colores();
    await primera.page.reload();
    await expect(primera.page.locator('#status')).toContainText('Conectado como Sofi (');
    await juego.pc.reload();
    await expect(juego.conectados).toHaveText(['Sofi', 'Sofi 2']);
    await expect(primera.page.locator('#status')).toContainText('Conectado como Sofi (');
    await expect(segunda.page.locator('#status')).toContainText('Conectado como Sofi 2 (');
    expect(await colores()).toEqual(antes);
  });

  test('Cuando un nombre queda libre, el que tenía el número puede pedirlo', async ({ juego }) => {
    const [primera, segunda] = await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2']);
    await cambiarNombre(segunda, 'Sofi'); // todavía no está libre
    await juego.alDia();
    await expect(juego.conectados).toHaveText(['Sofi', 'Sofi 2']);
    await cambiarNombre(primera, 'Ana');
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']); // no cambia hasta que lo pida
    await cambiarNombre(segunda, 'Sofi');
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi']);
    await expect(segunda.page.locator('#status')).toContainText('Conectado como Sofi (');
  });

  test('Un nombre hecho solo de caracteres invisibles cuenta como vacío', async ({ juego }) => {
    await juego.conectarCon(['\u200B\u3164', 'Celular 1'], ['\u200B \u2800', 'Celular 2'], '❤️', 'Zoë 👩‍🚀');
    await expect(juego.conectados).toHaveText(['Celular 1', 'Celular 2', '❤️', 'Zoë 👩‍🚀']);
  });

  test('El número de un nombre repetido no parte un emoji', async ({ juego }) => {
    const a = 'A'.repeat(17), b = 'B'.repeat(16);
    await juego.conectarCon(`${a}😀`, [`${a}😀`, `${a} 2`], `${b}🇦🇷`, [`${b}🇦🇷`, `${b} 2`]);
    await expect(juego.conectados).toHaveText([`${a}😀`, `${a} 2`, `${b}🇦🇷`, `${b} 2`]);
  });

  test('Si el nombre es un solo emoji muy largo, el repetido lo conserva junto al número', async ({ juego }) => {
    const familia = '👨🏻‍👩🏻‍👧🏻‍👦🏻'; // ocupa 19 de los 20 caracteres
    await juego.conectarCon(familia, [familia, `${familia} 2`]);
    await expect(juego.conectados).toHaveText([familia, `${familia} 2`]);
  });

  test('Al cortar un nombre en 20 caracteres, el servidor no deja medio emoji al final', async ({ juego }) => {
    const a = 'A'.repeat(19);
    const [celular] = await juego.conectar();
    // Directo al servidor: en Chromium, el campo del nombre ya no deja pasar un emoji que no entra.
    await celular.page.evaluate((name) => net.send({ type: 'name', name }), `${a}😀`);
    await expect(juego.conectados.filter({ hasText: a })).toHaveCount(1);
    expect(await juego.conectados.allTextContents()).toEqual([a]);
  });

  test('Al reconectarse, el que tenía el número lo conserva aunque el nombre esté libre', async ({ juego }) => {
    const [primera, segunda] = await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2']);
    await cambiarNombre(primera, 'Ana');
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
    await segunda.salir();
    await segunda.entrar();
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
    await juego.pc.reload();
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
  });

  test('Pedir un nombre todavía ocupado no lo cambia más tarde, al reconectarse', async ({ juego }) => {
    const [primera, segunda] = await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2']);
    await cambiarNombre(segunda, 'Sofi'); // ocupado: sigue como Sofi 2
    await juego.alDia();
    await cambiarNombre(primera, 'Ana');
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
    await segunda.salir();
    await segunda.entrar();
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
  });

  test('Al recargar la PC, el que se había ido no aparece conectado', async ({ juego }) => {
    const [, segundo] = await juego.conectarCon('Ana', 'Beto');
    await segundo.salir();
    await juego.pc.reload();
    await expect(juego.conectados.filter({ hasText: 'Ana' })).toHaveCount(1);
    await expect(juego.conectados).toHaveText(['Ana']);
  });

  test('Una pestaña duplicada de la PC abre otra sala, sin los nombres de la primera', async ({ juego }) => {
    await juego.conectarCon('Sofi');
    const abierta = juego.pc.waitForEvent('popup');
    await juego.pc.evaluate(() => { open(location.href); }); // copia lo guardado, como "Duplicar pestaña"
    const otra = await abierta;
    const link = otra.locator('#link');
    await expect(link).toHaveAttribute('href', /room=[A-Z]{4}/);
    const sala = await link.getAttribute('href');
    expect(sala).not.toBe(await juego.pc.locator('#link').getAttribute('href'));
    await otra.reload();
    await expect(link).toHaveAttribute('href', sala);
    const [celular] = juego.celulares;
    const nuevo = await celular.context.browser().newPage();
    await nuevo.goto(sala);
    await escribirNombre(nuevo, 'Sofi');
    await expect(nuevo.locator('#status')).toContainText('Conectado como Sofi (');
    await nuevo.context().close();
  });

  test('Con el juego abierto en dos pestañas del mismo celular, el nombre nuevo llega a la PC desde cualquiera', async ({ juego }) => {
    const [celular] = await juego.conectarCon('Leandro');
    const vieja = celular.page;
    await vieja.getByRole('button', { name: 'Cambiar nombre' }).click();
    await celular.entrar(); // otra pestaña, que se queda con la conexión
    await vieja.getByLabel('¿Cómo te llamás?').fill('Martín');
    await vieja.getByRole('button', { name: 'Guardar' }).click();
    await expect(juego.conectados).toHaveText(['Martín']);
    await expect(celular.page.locator('#status')).toContainText('Conectado como Martín');
    await cambiarNombre(celular, 'Sofi');
    await expect(juego.conectados).toHaveText(['Sofi']);
  });

  test('El que tenía el número puede pedir el nombre libre desde la pestaña vieja', async ({ juego }) => {
    const [primera, segunda] = await juego.conectarCon('Sofi', ['Sofi', 'Sofi 2']);
    await cambiarNombre(primera, 'Ana');
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi 2']);
    const vieja = segunda.page;
    await vieja.getByRole('button', { name: 'Cambiar nombre' }).click();
    await segunda.entrar(); // otra pestaña, que se queda con la conexión
    await vieja.getByRole('button', { name: 'Guardar' }).click(); // el mismo texto que ya tenía
    await expect(juego.conectados).toHaveText(['Ana', 'Sofi']);
    await expect(segunda.page.locator('#status')).toContainText('Conectado como Sofi (');
  });
});

test.describe('Doble toque', () => {
  // Toca dos veces en el mismo lugar, con 150 ms entre toques, y revisa que el segundo caiga en `abajo`.
  // El reloj del celular está parado: los tiempos son exactos aunque la prueba corra lenta.
  async function dobleToque({ page }, boton, abajo) {
    const { x, y, width, height } = await page.getByRole('button', { name: boton }).boundingBox();
    const tocar = async () => {
      await page.mouse.down();
      await page.clock.runFor(110); // sin sensores, menos de 75 ms es un tiro muy suave y no sale
      await page.mouse.up();
    };
    await page.mouse.move(x + width / 2, y + height / 2);
    await tocar();
    await page.clock.runFor(150);
    // El botón puede aparecer recién cuando contesta la PC.
    await expect.poll(() => page.evaluate(([a, b]) => document.elementFromPoint(a, b).closest('button')?.id, [x + width / 2, y + height / 2])).toBe(abajo);
    await tocar();
    return tocar;
  }

  async function pararReloj({ page }) {
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
  }

  for (const [width, height] of [[390, 664], [360, 640], [320, 568]]) {
    test(`En un celular de ${width} × ${height}, tocar dos veces "Cancelar" no termina la partida`, async ({ juego }) => {
      const { tiraAmarillo, otro } = await porTurnos(juego);
      await otro.page.setViewportSize({ width, height });
      await tiraAmarillo.tirar(AMARILLO);
      await otro.page.evaluate(sinSensores);
      await tiraAmarillo.salir();
      await expect(otro.terminarPartida).toBeVisible();
      await pararReloj(otro);
      await otro.page.getByRole('button', { name: 'Cambiar nombre' }).click();
      const tocar = await dobleToque(otro, 'Cancelar', 'end');
      await otro.page.waitForTimeout(300);
      await expect(juego.turno).toContainText('Esperando que vuelva');
      await otro.page.clock.runFor(600); // un toque aparte sí la termina
      await tocar();
      await juego.eligiendoModo();
    });
  }

  test('En un celular de 320 × 568 sin sensores, tocar dos veces "Guardar" no gasta un tiro', async ({ juego }) => {
    const { tiraAmarillo } = await porTurnos(juego);
    await tiraAmarillo.page.setViewportSize({ width: 320, height: 568 });
    await tiraAmarillo.page.evaluate(sinSensores);
    await pararReloj(tiraAmarillo);
    await tiraAmarillo.page.getByRole('button', { name: 'Cambiar nombre' }).click();
    const tocar = await dobleToque(tiraAmarillo, 'Guardar', 'throw');
    await tiraAmarillo.page.waitForTimeout(300);
    await expect(juego.turno).toContainText('tira el tejo amarillo');
    await tiraAmarillo.page.clock.runFor(600); // un toque aparte sí tira
    await tocar();
    await expect(juego.turno).toContainText('tiró');
  });

  // Con el turno solo no alcanza: vuelve a decir lo mismo cuando cae el tejo.
  async function nadieTiro({ pc, turno }, texto) {
    await expect(turno).toHaveText(texto);
    await expect(pc.locator('.player .discs .used')).toHaveCount(0);
  }

  // Entra por primera vez un celular de 320 × 568 sin sensores, con el nombre ya escrito y sin tocar "Entrar a jugar".
  async function porEntrar(juego) {
    const context = await juego.browser.newContext({ viewport: { width: 320, height: 568 } });
    await context.route('**/log', (route) => route.fulfill({ status: 204 }));
    const page = await context.newPage();
    await page.goto(await juego.pc.locator('#link').getAttribute('href'));
    await page.evaluate(sinSensores);
    await page.getByLabel('¿Cómo te llamás?').fill('Nuevo');
    await pararReloj({ page });
    return page;
  }

  for (const modo of ['Single player', 'Por turnos']) {
    test(`${modo}: la primera vez, tocar dos veces "Entrar a jugar" no gasta un tiro`, async ({ juego }) => {
      if (modo === 'Por turnos') {
        await juego.conectar();
        await juego.pc.evaluate(() => { Math.random = () => 0.9; }); // el sorteo le toca al que entra
      }
      await juego.tocarModo(modo);
      const page = await porEntrar(juego);
      const tocar = await dobleToque({ page }, 'Entrar a jugar', 'throw');
      await page.waitForTimeout(300);
      await nadieTiro(juego, `Turno de Nuevo: tira ${modo === 'Por turnos' ? 'el tejo amarillo' : 'su tejo'}`);
      await page.clock.runFor(600); // un toque aparte sí tira
      await tocar();
      await expect(juego.turno).toContainText('Nuevo tiró');
      await page.context().close();
    });
  }

  test('Tocar dos veces "Single player" en el celular no gasta un tiro', async ({ juego }) => {
    const page = await porEntrar(juego);
    await page.getByRole('button', { name: 'Entrar a jugar' }).click();
    await expect(page.getByRole('button', { name: 'Single player' })).toBeVisible();
    await page.clock.runFor(700); // recién aparecidos, los botones de modo ignoran el toque
    const tocar = await dobleToque({ page }, 'Single player', 'throw');
    await page.waitForTimeout(300);
    await nadieTiro(juego, 'Turno de Nuevo: tira su tejo');
    await page.clock.runFor(600); // un toque aparte sí tira
    await tocar();
    await expect(juego.turno).toContainText('Nuevo tiró');
    await page.context().close();
  });

  test('Apretar el botón de tirar enseguida después de "Cancelar" tira si se mantiene, y si no, avisa', async ({ juego }) => {
    const [celular] = await juego.conectar();
    const { page } = celular;
    await page.evaluate(sinSensores);
    await juego.tocarModo('Single player');
    await expect(celular.botonTirar).toBeEnabled();
    await pararReloj(celular);
    const cancelarYApretar = async () => {
      await page.getByRole('button', { name: 'Cambiar nombre' }).click();
      await page.getByRole('button', { name: 'Cancelar' }).click();
      await celular.botonTirar.hover();
      await page.clock.runFor(200);
      await page.mouse.down();
    };
    await cancelarYApretar();
    await page.clock.runFor(110);
    await page.mouse.up();
    await expect(page.locator('#result')).toHaveText('Muy rápido, probá de nuevo.');
    await page.waitForTimeout(300);
    await nadieTiro(juego, 'Turno de Celular 1: tira su tejo');

    await cancelarYApretar();
    await page.clock.runFor(110);
    await celular.botonTirar.dispatchEvent('pointercancel'); // lo cortó el sistema: no hay nada que avisar
    await expect(page.locator('#result')).toHaveText('');
    await page.mouse.up();

    await cancelarYApretar();
    await page.clock.runFor(750); // media carga, contada desde que aprieta
    await expect(page.locator('#powerText')).toHaveText('50%');
    await page.mouse.up();
    await expect(juego.turno).toContainText('Celular 1 tiró');
  });

  test('Con sensores, un tiro hecho enseguida después de "Cancelar" vale entero si suelta pasados los 600 ms, y si no, avisa', async ({ juego }) => {
    const [celular] = await juego.conectar();
    const { page } = celular;
    await page.evaluate(() => { DeviceMotionEvent.requestPermission = DeviceOrientationEvent.requestPermission = async () => 'granted'; });
    await page.getByRole('button', { name: 'Habilitar sensores' }).click();
    await juego.tocarModo('Single player');
    await expect(celular.botonTirar).toBeEnabled();
    await pararReloj(celular);
    const mover = (fuerza, giro) => page.evaluate(([x, alpha]) => {
      dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x, y: 0, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 16 }));
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta: 0, gamma: 0 }));
    }, [fuerza, giro]);
    // Aprieta a los 200 ms, hace todo el gesto antes de los 600 y suelta a los `suelta`.
    const tirar = async (suelta) => {
      await page.getByRole('button', { name: 'Cambiar nombre' }).click();
      await page.getByRole('button', { name: 'Cancelar' }).click();
      await celular.botonTirar.hover();
      await page.clock.runFor(200);
      await page.mouse.down();
      await mover(0.4, 100);
      await page.clock.runFor(200);
      await mover(18, 60);
      await page.clock.runFor(100);
      await mover(2, 60);
      await page.clock.runFor(suelta - 500);
      await page.mouse.up();
    };
    await mover(0.2, 100);
    await expect(page.locator('#sensors')).toHaveText('Sensores activos');
    await tirar(550);
    await expect(page.locator('#result')).toHaveText('Muy rápido, probá de nuevo.');
    await page.waitForTimeout(300);
    await nadieTiro(juego, 'Turno de Celular 1: tira su tejo');

    await tirar(700);
    await expect(juego.turno).toContainText('Celular 1 tiró');
    await expect(page.locator('#powerText')).toHaveText('73% (pico 18.0 m/s²)');
    await expect(page.locator('#angleText')).toHaveText('10° a la derecha');
  });

  test('Al entrar por primera vez, "Terminar partida" responde enseguida', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.salir();
    await otro.salir();
    const page = await porEntrar(juego); // con el reloj parado: no pasa ni un milisegundo
    await page.getByRole('button', { name: 'Entrar a jugar' }).click();
    await page.getByRole('button', { name: 'Terminar partida' }).click();
    await juego.eligiendoModo();
    await page.context().close();
  });
});

test.describe('Celular acostado', () => {
  test('En 568 × 320, "Terminar partida" y "Cancelar" se ven enteros sin desplazar la pantalla', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego, ['Maximiliano Giménez.', 'María de los Ángeles']);
    await otro.page.setViewportSize({ width: 568, height: 320 });
    await otro.page.evaluate(() => { document.getElementById('enable').hidden = false; }); // como en un iPhone
    await tiraAmarillo.tirar(AMARILLO);
    await tiraAmarillo.salir();
    for (const nombre of ['Habilitar sensores', 'Terminar partida']) {
      await expect(otro.page.getByRole('button', { name: nombre })).toBeInViewport({ ratio: 1 });
    }
    await otro.page.getByRole('button', { name: 'Cambiar nombre' }).click();
    for (const nombre of ['Guardar', 'Cancelar']) {
      await expect(otro.page.getByRole('button', { name: nombre })).toBeInViewport({ ratio: 1 });
    }
  });
});

test.describe('Marcador en el celular', () => {
  test('Por turnos, todos los celulares muestran las partidas ganadas y los tejos que le quedan a cada uno', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego, ['Leandro', 'Sofi']);
    const [mira] = await juego.conectarCon('Martín');
    const muestran = async (jugador, partidas, tejos) => {
      for (const celular of [tiraAmarillo, otro, mira]) {
        await expect(celular.tablero.locator('li')).toHaveCount(2);
        await expect(celular.renglon(jugador).locator('.score')).toHaveText(String(partidas));
        await expect(celular.renglon(jugador).locator('.discs .dot:not(.used)')).toHaveCount(tejos);
      }
    };
    await tiraAmarillo.tirar(AMARILLO); // el amarillo no gasta un tejo
    await muestran(tiraAmarillo, 0, 8);
    await muestran(otro, 0, 8);
    await juego.jugarPartida(otro);
    await muestran(tiraAmarillo, 0, 0);
    await muestran(otro, 1, 0);
    await juego.siguiente.click();
    await otro.tirar(AMARILLO);
    for (const c of [tiraAmarillo, otro, tiraAmarillo]) await c.tirar({ x: 200, y: 450 });
    await muestran(tiraAmarillo, 0, 6);
    await muestran(otro, 1, 7);
  });

  test('En single player, el celular muestra los tejos que quedan, sin puntaje', async ({ juego }) => {
    const [celular] = await juego.conectarCon('Leandro');
    await expect(celular.tablero).toBeHidden(); // todavía no eligió el modo
    await juego.tocarModo('Single player');
    for (let quedan = 8; quedan >= 6; quedan--) {
      await expect(celular.renglon(celular).locator('.discs .dot:not(.used)')).toHaveCount(quedan);
      await expect(celular.renglon(celular).locator('.score')).toHaveText('');
      await celular.tirar({ x: 200, y: 300 });
    }
  });
});

test.describe('¡Ganaste!', () => {
  test('Al terminar el juego, solo el celular del que ganó dice "¡Ganaste!"', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    const [mira] = await juego.conectar();
    const nadie = async () => { for (const c of [tiraAmarillo, otro, mira]) await expect(c.ganaste).toBeHidden(); };
    await tiraAmarillo.tirar(AMARILLO);
    await juego.jugarPartida(otro);
    await expect(otro.turno).toContainText('va ganando 1 a 0');
    await nadie(); // ganó la partida, no el juego
    await juego.siguiente.click();
    await otro.tirar(AMARILLO);
    await juego.jugarPartida(otro);
    await expect(otro.ganaste).toBeVisible();
    for (const c of [tiraAmarillo, mira]) {
      await expect(c.turno).toContainText(`${otro.nombre} ganó el juego 2 a 0`);
      await expect(c.ganaste).toBeHidden();
    }
    await juego.siguiente.click(); // juego nuevo
    await juego.leToca();
    await nadie();
  });

  test('En single player no aparece "¡Ganaste!"', async ({ juego }) => {
    const [celular] = await juego.conectar();
    await juego.tocarModo('Single player');
    for (let i = 0; i < 8; i++) await celular.tirar({ x: 200, y: 300 });
    await expect(celular.turno).toContainText('Fin de la partida. Ganó Celular 1');
    await expect(celular.ganaste).toBeHidden();
  });
});

test.describe('Desconexión', () => {
  test('En single player, si se va el que juega, el juego lo espera', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    await juego.tocarModo('Single player');
    await primero.tirar({ x: 200, y: 300 });
    await primero.salir();
    await expect(juego.turno).toContainText('Celular 1 se desconectó. Esperando que vuelva');
    await segundo.tirarSinPermiso();
    // Uno que se conecta recién ahora tampoco se queda con sus tejos.
    const [tercero] = await juego.conectar();
    await expect(tercero.turno).toContainText('Celular 1 se desconectó');
    await tercero.tirarSinPermiso();
    await primero.entrar();
    expect(await juego.leToca()).toBe(primero);
    await expect(juego.disponibles(primero)).toHaveCount(7);
  });

  test('En single player, si el que se fue vuelve, el juego sigue donde estaba', async ({ juego }) => {
    const [primero] = await juego.conectar(2);
    await juego.tocarModo('Single player');
    await primero.tirar({ x: 200, y: 300 });
    await primero.tirar({ x: 150, y: 400 });
    await expect.poll(() => juego.amarillo()).not.toBeNull();
    const amarillo = await juego.amarillo();
    const cercanos = await juego.masCercanos.allTextContents();
    await primero.salir();
    await primero.entrar();
    expect(await juego.leToca()).toBe(primero);
    await expect(juego.disponibles(primero)).toHaveCount(6);
    expect(cercanos).toHaveLength(2);
    expect(await juego.masCercanos.allTextContents()).toEqual(cercanos);
    expect(await juego.amarillo()).toEqual(amarillo);
  });

  test('En single player, otro celular conectado puede tocar "Terminar partida"', async ({ juego }) => {
    const [primero, segundo] = await juego.conectar(2);
    await juego.tocarModo('Single player');
    await primero.tirar({ x: 200, y: 300 });
    await expect(segundo.terminarPartida).toBeHidden();
    await primero.salir();
    await segundo.terminarPartida.click();
    await juego.eligiendoModo();
  });

  test('Por turnos, si se va un jugador, el juego lo espera', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    const [tercero] = await juego.conectar();
    await tiraAmarillo.tirar(AMARILLO);
    // Se va el que no tiene el turno: igual se espera.
    await expect(otro.botonTirar).toBeEnabled();
    await tiraAmarillo.salir();
    await expect(juego.turno).toContainText(`${tiraAmarillo.nombre} se desconectó. Esperando que vuelva`);
    await otro.tirarSinPermiso();
    await tercero.tirarSinPermiso();
  });

  test('Por turnos, un celular nuevo no ocupa el lugar del jugador desconectado', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    await otro.salir();
    const [nuevo] = await juego.conectar();
    await expect(nuevo.turno).toContainText(`${otro.nombre} se desconectó. Esperando que vuelva`);
    await juego.nadiePuedeTirar();
    await otro.entrar();
    expect(await juego.leToca()).toBe(otro);
  });

  test('Por turnos, si el que se fue vuelve, el juego sigue donde estaba', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    await juego.jugarPartida(tiraAmarillo);
    await juego.siguiente.click();
    await tiraAmarillo.tirar(AMARILLO);
    await otro.tirar({ x: 200, y: 400 });
    await tiraAmarillo.tirar({ x: 200, y: 450 });
    await otro.tirar({ x: 200, y: 500 });
    await expect.poll(() => juego.amarillo()).not.toBeNull();
    const amarillo = await juego.amarillo();
    const cercanos = await juego.masCercanos.allTextContents();
    await tiraAmarillo.salir();
    await expect(otro.terminarPartida).toBeVisible();
    await tiraAmarillo.entrar();
    await expect(otro.terminarPartida).toBeHidden();
    expect(await juego.leToca()).toBe(tiraAmarillo);
    await expect(juego.disponibles(tiraAmarillo)).toHaveCount(7);
    await expect(juego.disponibles(otro)).toHaveCount(6);
    expect(await marcador(juego, tiraAmarillo)).toEqual([1, 0]);
    expect(await juego.masCercanos.allTextContents()).toEqual(cercanos);
    await expect(tiraAmarillo.turno).toHaveText('Tu turno: tirá tu tejo');
    expect(await juego.amarillo()).toEqual(amarillo);
  });

  test('Por turnos, el jugador que quedó puede tocar "Terminar partida"', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    await tiraAmarillo.tirar(AMARILLO);
    await expect(otro.terminarPartida).toBeHidden();
    await tiraAmarillo.salir();
    await otro.terminarPartida.click();
    await juego.eligiendoModo();
  });

  test('Por turnos, si se van los dos, otro celular conectado puede tocar "Terminar partida"', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    const [tercero] = await juego.conectar();
    await tiraAmarillo.tirar(AMARILLO);
    await tiraAmarillo.salir();
    await otro.salir();
    await tercero.terminarPartida.click();
    await juego.eligiendoModo();
  });

  test('Por turnos, si se va un solo jugador, los que miran no pueden tocar "Terminar partida"', async ({ juego }) => {
    const { tiraAmarillo, otro } = await porTurnos(juego);
    const [tercero] = await juego.conectar();
    await tiraAmarillo.tirar(AMARILLO);
    await tiraAmarillo.salir();
    await expect(otro.terminarPartida).toBeVisible();
    await expect(tercero.turno).toContainText('se desconectó');
    await expect(tercero.terminarPartida).toBeHidden();
    await tercero.mandar({ type: 'end' });
    await tercero.page.waitForTimeout(300);
    await expect(juego.turno).toContainText(`${tiraAmarillo.nombre} se desconectó. Esperando que vuelva`);
  });

  test('La PC puede tocar "Terminar partida" cuando se va un jugador', async ({ juego }) => {
    const { tiraAmarillo } = await porTurnos(juego);
    await expect(juego.terminarPartida).toBeHidden();
    await tiraAmarillo.salir();
    await juego.terminarPartida.click();
    await juego.eligiendoModo();
  });
});
