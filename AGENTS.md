# Pantalla + celulares por WebSocket

Prototipo en HTML y JS puro: una pantalla (host) muestra un QR; los celulares (guests) lo escanean y se conectan por WebSocket.

- `server.js`: servidor Node que entrega `public/`, genera el QR en `/qr.svg?text=...` y retransmite mensajes entre el host y los guests de una sala por `/ws`. No sabe nada del juego; el protocolo está comentado al principio del archivo. Al crear una sala le da al host una clave secreta, que la página guarda en `sessionStorage`: sin ella nadie recupera la sala, que queda reservada 30 minutos mientras la PC está desconectada (`ROOM_TTL`); al vencer se borra y se cortan sus celulares. Con `MAX_ROOMS` salas en total, o `MAX_ROOMS_PER_ADDRESS` (50, contando las reservadas) desde una misma dirección de internet, rechaza las nuevas, y la PC muestra el aviso. Recuperar una sala que ya existe siempre se puede. Un pedido inválido se rechaza sin cortar el servidor. Corta la conexión que manda un mensaje de más de 8 KB (`MAX_MESSAGE`) o que junta más de 1 MB sin leer (`MAX_BUFFERED`); si la que se atrasa es una PC, desde la mitad de eso no deja entrar celulares y corta solo al que la atrasó (`toHost()`).
  - Cada celular que entra ocupa un lugar en su sala (`seats`), que se le guarda 30 minutos después de irse: por eso siempre puede volver. Hay `MAX_SEATS` (5000) en total y `MAX_SEATS_PER_ADDRESS` (200) por dirección. Al que no tiene lugar le contesta `waiting` con el motivo, y el celular vuelve a pedir solo.
  - Las conexiones que todavía no entraron a una sala (`pending`) no ocupan lugar: pasadas `MAX_PENDING` (2000) o `MAX_PENDING_PER_ADDRESS` (200), corta la más vieja y nunca rechaza a la que llega.
  - Si llega la clave de una sala que ya tiene PC, le manda un ping a esa conexión (`checkHost()`). Si contesta, la que llegó es otra pestaña y abre una sala nueva; si no contesta en 2 segundos, la reemplaza.
  - La dirección (`addressOf()`) es la de la conexión o, si viene de un proxy en la misma máquina, lo último de `X-Forwarded-For`. Un IPv6 cuenta por su /48. Si el proxy no la informa, los límites por dirección no se aplican, solo los totales: el portal de Amp la borra. Un proxy en otra máquina haría que todos cuenten como una sola persona. Antes de publicar en un lugar nuevo, comprobá qué dirección llega.
- `public/host.html`: toda la lógica del juego. La pista va en el medio y a cada lado la tarjeta de un jugador, con sus partidas ganadas y los tejos que le quedan (en single player, los que faltan y al final el mejor tiro). A los costados también van el modo, el QR con la URL completa del guest (tomada del origen de la página, así sirve detrás de un portal), los celulares conectados y los tres tejos más cercanos al amarillo. La franja de abajo muestra el turno o el resultado y un solo aviso a la vez (`notify()`); tiene alto fijo, así la pista no cambia de tamaño, y `fitStrip()` achica la letra si el texto no entra. Gana el más cercano; los tejos que caen fuera de la pista no cuentan. El amarillo vale en los dos últimos tercios de la pista, y ese color no lo usa ningún jugador.
  - El modo lo elige la PC o el primer celular conectado; los demás ven que se está eligiendo. Si el primero se va, elige el siguiente. Vale cada vez que se vuelve a la selección de modo. El celular que elige tiene un botón para volver ahí mientras falta otro jugador y al terminar el juego. En la PC, cambiar de modo con un juego empezado pide confirmación.
  - Single player: el host pone el amarillo al azar, solo donde un tiro puede llegar (hasta `MAX_AIM` grados a cada lado), y tira los 8 tejos el primer celular conectado. Si se va, el juego lo espera: no sigue otro con sus tejos.
  - Por turnos: 2 jugadores (los dos primeros conectados; el resto mira), juego al mejor de 3 partidas de 8 tejos cada uno. El amarillo lo tira uno por sorteo y después el ganador de la partida anterior, y repite si cae fuera de zona. Se turnan de a un tejo; empieza el que no tiró el amarillo. `STOP_WHEN_DECIDED` corta el juego con 2 a 0.
  - En los dos modos, si se va uno de los que juegan el juego se pausa hasta que vuelva. "Terminar partida" lo corta sin ganador y vuelve a la selección de modo: la tienen la PC y el jugador que quedó o, si no quedó ninguno, todos los que miran.
  - Los tejos son de madera torneada, chocan entre sí y nunca quedan encimados (sección "Choques"). El tejo vuela por encima de los demás, toca la madera antes, desliza (`SLIDE`, 20% del tiro) y sin choques frena donde apunta el tiro. El amarillo también se mueve y rebota en el borde; vale donde quede. El tejo cuyo centro pasa el borde queda semitransparente, no cuenta y no mueve a nadie. Las distancias se miden de nuevo cuando todo queda quieto, y hasta entonces no se puede tirar.
  - El nombre lo escribe cada jugador al entrar (hasta 20 letras). Sin nombre, o con uno sin nada visible (`cleanName()` en el servidor), es "Celular N", y uno repetido lleva un número: "Sofi 2" (`freeName()`). Si el nombre es un solo emoji muy largo, lo conserva entero junto al número. El número se saca solo si el jugador vuelve a guardar su nombre y ya está libre; reconectarse no lo saca. Puede cambiarlo en cualquier momento: el celular manda `{type:'name', name, asked}` al servidor, que lo guarda por si se recarga la PC y se lo pasa a la PC como `guest-name`. `asked` es cuántas veces guardó su nombre: va también al entrar (`join`), y si cambió, la PC vuelve a calcular el nombre. Así no se pierde un pedido hecho con la PC o el celular sin conexión. `setName()` lo cambia también en los tejos ya tirados; el color, el turno y los puntos no se tocan. También guarda la lista de jugadores en `sessionStorage` (`host-players`): al recargar la PC en la misma sala, cada uno conserva su nombre, su color y su orden de llegada. El juego en curso no se guarda. Viene de afuera: mostralo siempre con `textContent`, nunca como HTML.
  - Después de cada cambio, `update()` manda a cada guest `{type:'turn', text, disc, canThrow, flying, canEnd, canPick, canBack, won, players}`. `players` es el marcador que muestra el celular, `[{name, color, score, left}]`: sin `score` en single player y sin `left` cuando terminó la partida. `won` es `true` solo para el que ganó un juego por turnos. El guest contesta con `{type:'throw', ...}`, `{type:'end'}` o `{type:'mode', mode:'single'|'turns'}`; el host ignora los que no corresponden.
- `public/guest.html`: se une a la sala de `?room=` con un id guardado en `localStorage`, así recupera su lugar al recargar o reescanear el QR. El nombre lo pide solo la primera vez que se usa ese celular y lo guarda (`guest-name` en `localStorage`); después entra directo en cualquier sala, también si lo dejó vacío. "Cambiar nombre", en la barra de arriba, abre el mismo formulario mientras está conectado; los avisos de la PC no lo cierran (`naming`). Si se guarda en otra pestaña del mismo celular, aunque sea el mismo texto, la conectada le avisa a la PC (evento `storage` de `guest-name-asked`). Durante 600 ms después de cerrar "Cambiar nombre", los botones que aparecen no responden (`TAP_GUARD_MS`): el segundo toque de un doble toque no termina la partida ni tira. El botón de tirar espera también después de "Entrar a jugar" y de elegir el modo (`movedOnAt`); mide desde que se lo aprieta, pero si se suelta antes de los 600 ms descarta el tiro y avisa "Muy rápido, probá de nuevo." `data-view` en el body dice qué pantalla se ve: `name`, `offline`, `picking`, `throwing` o `waiting`. Si la PC no está, espera: mientras la sala está reservada el servidor le avisa cuando vuelve; si la sala no existe (`waiting`), vuelve a pedir entrar con pausas de 1 a 15 segundos. Muestra el turno y tira con el movimiento del celular. Mientras se mantiene el botón mide `devicemotion` y `deviceorientation`; al soltar manda `{type:'throw', power, angle, debug}`. Fuerza = curva suave (tanh) del pico de aceleración sin gravedad, con 100% en `FULL_ACCEL`; dirección = giro del celular (orientación alpha; el giróscopo integrado solo si no hay orientación) con zona muerta y tope suave `MAX_AIM` (en `net.js`, porque la PC también lo usa). Calibrado con tiros reales de Android. En iOS el botón "Habilitar sensores" pide el permiso. Sin sensores, el tiro de respaldo carga la fuerza con el tiempo apretado. Las demás constantes de escala están al principio del script.
- Logs de calibración: el guest manda cada tiro (también los suaves, los cancelados y los descartados por muy rápidos) con los datos crudos a `POST /log`, y el servidor los agrega a `logs/throws.jsonl` (ignorado por git), hasta 100 MB en total (`MAX_LOG_TOTAL`): al llegar responde 507 y no guarda más hasta que se borre o se mueva el archivo. Cada envío admite hasta 2 MB (`MAX_LOG`) y todos los que llegan a la vez, 20 MB (`MAX_LOG_PENDING`, responde 503); el que tarda más de 15 segundos se corta (`LOG_TIMEOUT`). El host tiene un panel "Debug del último tiro".
- `dev/prueba.html`: herramienta de prueba, la pantalla del juego más botones para conectar y desconectar dos jugadores simulados, que juegan solos sus turnos, y para que toquen "Terminar partida". Para mirar en vez de jugar: conectalos, cerrá la página del celular, elegí el modo en la PC y volvé a entrar. El servidor la entrega en `/prueba` solo si arranca con `SIMULADOR=1`; sin eso da 404.
- `pruebas/`: una prueba por regla del juego, en `reglas.spec.js`. Playwright abre la pantalla y los celulares reales contra el servidor real. `reconexion.spec.js` prueba los cortes, las recargas y el vencimiento de la sala, con un servidor propio por prueba para adelantarle el reloj (`servidor.js`). `limites.spec.js` prueba los límites por persona del servidor, también con uno propio. `juego.js` maneja la PC y los celulares; `resumen.js` arma la lista de reglas que muestra GitHub. `.github/workflows/reglas.yml` las corre en cada push y en cada pull request, junto con `dev/choques.test.js`.
- `public/estilo.css`: colores, letra y piezas comunes a las dos páginas. La letra (Barlow Condensed, licencia OFL) está en `public/fuentes/`, así el juego no depende de otro servidor.
- `public/net.js`: lo que comparten las dos páginas: la conexión WebSocket con reconexión y `MAX_AIM`, el tope de la dirección del tiro.

## Correr

```sh
npm ci
npm start            # http://localhost:3000, o PORT=xxxx
```

En un orb: `amp orb service start tejo --command 'node server.js' --port 3000` y después `amp orb portal 3000 --title 'Tejo host'`.

## Probar

Las reglas de los choques: `node --test dev/choques.test.js`.

Pruebas automáticas de las reglas (la primera vez, `npx playwright install chromium`):

```sh
npm test
npm test -- -g 'mejor de 3'   # solo las que contienen ese texto
```

Si cambia una regla, cambiá su prueba en el mismo pull request. Si una prueba falla sin que haya cambiado la regla, el error está en el juego.

A mano:

1. Abrí el host (`/`) y anotá la sala que muestra.
2. Elegí el modo y abrí la URL del QR en otra pestaña con vista de celular (para un segundo jugador usá una ventana de incógnito u otro navegador: dos pestañas del mismo navegador son el mismo jugador; sin sensores usa el tiro de respaldo; se pueden simular con `dispatchEvent(new DeviceMotionEvent('devicemotion', {acceleration: {x, y, z}, rotationRate: {alpha, beta, gamma}, interval: 16}))` mientras se mantiene el botón), o simulá un guest con Node (trae `WebSocket` global):

```sh
node -e "const w=new WebSocket('ws://localhost:3000/ws');w.onopen=()=>w.send(JSON.stringify({type:'join',room:'ABCD',id:'sim'}));w.onmessage=e=>{console.log(e.data);if(e.data.includes('welcome'))w.send(JSON.stringify({type:'msg',data:{type:'throw',power:0.75,angle:0}}))}"
```

El host debe mostrar "Se conectó Celular N", animar el tejo, bajar los tejos que quedan y actualizar el ranking; el guest recibe `welcome`. En single player, con 8 tiros termina la partida. Por turnos hacen falta dos guests con `id` distinto, y cada uno tira solo cuando recibe `canThrow: true`.

Para probar por turnos con un solo celular: `SIMULADOR=1 npm start`, abrí `/prueba`, escaneá el QR y tocá "Conectar" en Simulado 1.

Para leer los logs: `jq -c '{outcome, mode: .result.mode, power: .result.power, angleDeg: .result.angleDeg, peak: .result.peak, turnDeg: .result.turnDeg, ms: .result.durationMs}' logs/throws.jsonl`.

Los portales de Amp piden iniciar sesión fuera del orb, así que un celular sin sesión de Amp no puede abrir la URL del QR.

## Flujo de desarrollo

Tejo sigue el flujo de desarrollo general del Global AGENTS.md del usuario. Su tablero es https://trello.com/b/6Rk82PDC.
