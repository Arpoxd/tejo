// Una prueba por regla del juego. Las reglas son de Leandro: https://trello.com/c/eIONya92
// Si una falla, el juego dejó de cumplir esa regla: no cambies la prueba sin su OK.
const { test, expect, PISTA, LIMITE_AMARILLO, AMARILLO } = require('./juego.js');

// Dos celulares en un juego por turnos. Devuelve quién tira el amarillo y el otro.
async function porTurnos(juego) {
  const dos = await juego.conectar(2);
  await juego.tocarModo('Por turnos');
  const tiraAmarillo = await juego.leToca();
  return { tiraAmarillo, otro: dos.find((c) => c !== tiraAmarillo) };
}

// El marcador, desde el punto de vista de un jugador: [los suyos, los del otro].
async function marcador(juego, celular) {
  const puntos = (await juego.puntos.textContent()).split('–').map(Number);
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
    await expect(juego.puntos).toHaveText('0 – 0');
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
    await expect(juego.puntos).toHaveText('0 – 0');
    await juego.siguiente.click();
    expect(await juego.leToca()).toBe(tiraAmarillo);
    await expect(tiraAmarillo.turno).toHaveText('Tu turno: tirá el tejo amarillo');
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
