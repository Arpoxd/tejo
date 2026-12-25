# Pantalla + celulares por WebSocket

Prototipo en HTML y JS puro: una pantalla (host) muestra un QR; los celulares (guests) lo escanean y se conectan por WebSocket.

- `server.js`: servidor Node que entrega `public/`, genera el QR en `/qr.svg?text=...` y retransmite mensajes entre el host y los guests de una sala por `/ws`. No sabe nada del juego; el protocolo está comentado al principio del archivo.
- `public/host.html`: pantalla dividida. A la izquierda, la pista de tejo con un disco amarillo al azar en el último tercio. A la derecha, el QR con la URL completa del guest (tomada del origen de la página, así sirve detrás de un portal), los tejos disponibles (8 por partida, compartidos), los tres tejos más cercanos al disco amarillo y los celulares conectados. Gana el más cercano; los tejos que caen fuera de la pista no cuentan.
- `public/guest.html`: se une a la sala de `?room=` y tira con el movimiento del celular. Mientras se mantiene el botón mide `devicemotion` y `deviceorientation`; al soltar manda `{type:'throw', power, angle, debug}`. Fuerza = curva suave (tanh) del pico de aceleración sin gravedad, con 100% en `FULL_ACCEL`; dirección = giro del celular (orientación alpha; el giróscopo integrado solo si no hay orientación) con zona muerta y tope suave `MAX_AIM`. Calibrado con tiros reales de Android. En iOS el botón "Habilitar sensores" pide el permiso. Sin sensores, el tiro de respaldo carga la fuerza con el tiempo apretado. Las constantes de escala están al principio del script.
- Logs de calibración: el guest manda cada tiro (también los suaves y cancelados) con los datos crudos a `POST /log`, y el servidor los agrega a `logs/throws.jsonl` (ignorado por git). El host tiene un panel "Debug del último tiro".
- `public/net.js`: conexión WebSocket con reconexión, compartida por las dos páginas.

## Correr

```sh
npm ci
npm start            # http://localhost:3000, o PORT=xxxx
```

En un orb: `amp orb service start tejo --command 'node server.js' --port 3000` y después `amp orb portal 3000 --title 'Tejo host'`.

## Probar

1. Abrí el host (`/`) y anotá la sala que muestra.
2. Abrí la URL del QR en otra pestaña con vista de celular (sin sensores usa el tiro de respaldo; se pueden simular con `dispatchEvent(new DeviceMotionEvent('devicemotion', {acceleration: {x, y, z}, rotationRate: {alpha, beta, gamma}, interval: 16}))` mientras se mantiene el botón), o simulá un guest con Node (trae `WebSocket` global):

```sh
node -e "const w=new WebSocket('ws://localhost:3000/ws');w.onopen=()=>w.send(JSON.stringify({type:'join',room:'ABCD',id:'sim'}));w.onmessage=e=>{console.log(e.data);if(e.data.includes('welcome'))w.send(JSON.stringify({type:'msg',data:{type:'throw',power:0.75,angle:0}}))}"
```

El host debe mostrar "Se conectó Celular N", animar el tejo, bajar los tejos disponibles y actualizar el ranking; el guest recibe `welcome`. Con 8 tiros termina la partida.

Para leer los logs: `jq -c '{outcome, mode: .result.mode, power: .result.power, angleDeg: .result.angleDeg, peak: .result.peak, turnDeg: .result.turnDeg, ms: .result.durationMs}' logs/throws.jsonl`.

Los portales de Amp piden iniciar sesión fuera del orb, así que un celular sin sesión de Amp no puede abrir la URL del QR.

## Flujo de desarrollo

Cada tarea es una tarjeta del [tablero de Trello](https://trello.com/b/6Rk82PDC), con su propio thread y su propio branch creado desde `main`. Las columnas, en orden:

1. **Por hacer**: planificada, sin thread.
2. **En curso**: hay un thread trabajando en su branch.
3. **Para probar**: el usuario tiene el link y los pasos para probar.
4. **con PR activo**: el usuario la aprobó y hay un pull request abierto.
5. **Terminadas**: está en `main`.
6. **En produccion**: publicada para los jugadores.

Reglas para cada thread:

- Hacé solo tu tarea. Si aparece otra, reportala a Puck para que vaya en una tarjeta nueva.
- Subí tu branch cuando pasen sus pruebas. No abras un pull request ni hagas merge sin el OK del usuario.
- Reportale a Puck el branch, el commit, el link de prueba y los pasos para probar. Puck crea y mueve las tarjetas.
- Si la prueba del usuario falla, corregí en el mismo thread y el mismo branch.
- `main` está protegida: solo cambia con un pull request.
- Si dos tareas tocan los mismos archivos, van una después de la otra.
