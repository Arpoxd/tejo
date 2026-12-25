# Pantalla + celulares por WebSocket

Prototipo en HTML y JS puro: una pantalla (host) muestra un QR; los celulares (guests) lo escanean y se conectan por WebSocket.

- `server.js`: servidor Node que entrega `public/`, genera el QR en `/qr.svg?text=...` y retransmite mensajes entre el host y los guests de una sala por `/ws`. No sabe nada del juego; el protocolo está comentado al principio del archivo.
- `public/host.html`: toda la lógica del juego. A la izquierda, la pista; a la derecha, el modo, el turno, el QR con la URL completa del guest (tomada del origen de la página, así sirve detrás de un portal), los tejos disponibles, los tres tejos más cercanos al amarillo y los celulares conectados. Gana el más cercano; los tejos que caen fuera de la pista no cuentan. El amarillo vale en los dos últimos tercios de la pista, y ese color no lo usa ningún jugador.
  - El modo lo elige la PC o el primer celular conectado; los demás ven que se está eligiendo. Si el primero se va, elige el siguiente. Vale cada vez que se vuelve a la selección de modo.
  - Single player: el host pone el amarillo al azar y tira los 8 tejos el primer celular conectado.
  - Por turnos: 2 jugadores (los dos primeros conectados; el resto mira), juego al mejor de 3 partidas de 8 tejos cada uno. El amarillo lo tira uno por sorteo y después el ganador de la partida anterior, y repite si cae fuera de zona. Se turnan de a un tejo; empieza el que no tiró el amarillo. `STOP_WHEN_DECIDED` corta el juego con 2 a 0. Si uno se desconecta el juego se pausa: el otro puede esperar o tocar "Terminar partida", que corta el juego y vuelve a la selección de modo.
  - Después de cada cambio, `update()` manda a cada guest `{type:'turn', text, disc, canThrow, flying, canEnd, canPick}`. El guest contesta con `{type:'throw', ...}`, `{type:'end'}` o `{type:'mode', mode:'single'|'turns'}`; el host ignora los que no corresponden.
- `public/guest.html`: se une a la sala de `?room=` con un id guardado en `localStorage`, así recupera su lugar al recargar o reescanear el QR. Muestra el turno y tira con el movimiento del celular. Mientras se mantiene el botón mide `devicemotion` y `deviceorientation`; al soltar manda `{type:'throw', power, angle, debug}`. Fuerza = curva suave (tanh) del pico de aceleración sin gravedad, con 100% en `FULL_ACCEL`; dirección = giro del celular (orientación alpha; el giróscopo integrado solo si no hay orientación) con zona muerta y tope suave `MAX_AIM`. Calibrado con tiros reales de Android. En iOS el botón "Habilitar sensores" pide el permiso. Sin sensores, el tiro de respaldo carga la fuerza con el tiempo apretado. Las constantes de escala están al principio del script.
- Logs de calibración: el guest manda cada tiro (también los suaves y cancelados) con los datos crudos a `POST /log`, y el servidor los agrega a `logs/throws.jsonl` (ignorado por git). El host tiene un panel "Debug del último tiro".
- `dev/prueba.html`: herramienta de prueba, la pantalla del juego más un botón que conecta y desconecta un segundo jugador simulado que juega solo sus turnos. El servidor la entrega en `/prueba` solo si arranca con `SIMULADOR=1`; sin eso da 404.
- `public/net.js`: conexión WebSocket con reconexión, compartida por las dos páginas.

## Correr

```sh
npm ci
npm start            # http://localhost:3000, o PORT=xxxx
```

En un orb: `amp orb service start tejo --command 'node server.js' --port 3000` y después `amp orb portal 3000 --title 'Tejo host'`.

## Probar

1. Abrí el host (`/`) y anotá la sala que muestra.
2. Elegí el modo y abrí la URL del QR en otra pestaña con vista de celular (para un segundo jugador usá una ventana de incógnito u otro navegador: dos pestañas del mismo navegador son el mismo jugador; sin sensores usa el tiro de respaldo; se pueden simular con `dispatchEvent(new DeviceMotionEvent('devicemotion', {acceleration: {x, y, z}, rotationRate: {alpha, beta, gamma}, interval: 16}))` mientras se mantiene el botón), o simulá un guest con Node (trae `WebSocket` global):

```sh
node -e "const w=new WebSocket('ws://localhost:3000/ws');w.onopen=()=>w.send(JSON.stringify({type:'join',room:'ABCD',id:'sim'}));w.onmessage=e=>{console.log(e.data);if(e.data.includes('welcome'))w.send(JSON.stringify({type:'msg',data:{type:'throw',power:0.75,angle:0}}))}"
```

El host debe mostrar "Se conectó Celular N", animar el tejo, bajar los tejos disponibles y actualizar el ranking; el guest recibe `welcome`. En single player, con 8 tiros termina la partida. Por turnos hacen falta dos guests con `id` distinto, y cada uno tira solo cuando recibe `canThrow: true`.

Para probar por turnos con un solo celular: `SIMULADOR=1 npm start`, abrí `/prueba`, escaneá el QR y tocá "Conectar jugador".

Para leer los logs: `jq -c '{outcome, mode: .result.mode, power: .result.power, angleDeg: .result.angleDeg, peak: .result.peak, turnDeg: .result.turnDeg, ms: .result.durationMs}' logs/throws.jsonl`.

Los portales de Amp piden iniciar sesión fuera del orb, así que un celular sin sesión de Amp no puede abrir la URL del QR.
