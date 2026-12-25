# Pantalla + celulares por WebSocket

Prototipo en HTML y JS puro: una pantalla (host) muestra un QR; los celulares (guests) lo escanean y se conectan por WebSocket.

- `server.js`: servidor Node que entrega `public/`, genera el QR en `/qr.svg?text=...` y retransmite mensajes entre el host y los guests de una sala por `/ws`. No sabe nada del juego; el protocolo está comentado al principio del archivo.
- `public/host.html`: pantalla dividida. A la izquierda, la pista de tejo con un disco amarillo al azar en el último tercio. A la derecha, el QR con la URL completa del guest (tomada del origen de la página, así sirve detrás de un portal), los tejos disponibles (8 por partida, compartidos), los tres tejos más cercanos al disco amarillo y los celulares conectados. Gana el más cercano; los tejos que caen fuera de la pista no cuentan.
- `public/guest.html`: se une a la sala de `?room=`, avisa cuando la pantalla lo reconoce y tiene un botón. Por ahora cada toque (`press`) tira un tejo con fuerza y dirección al azar; el gesto de tiro viene después.
- `public/net.js`: conexión WebSocket con reconexión, compartida por las dos páginas.

## Correr

```sh
npm ci
npm start            # http://localhost:3000, o PORT=xxxx
```

En un orb: `amp orb service start tejo --command 'node server.js' --port 3000` y después `amp orb portal 3000 --title 'Tejo host'`.

## Probar

1. Abrí el host (`/`) y anotá la sala que muestra.
2. Abrí la URL del QR en otra pestaña con vista de celular, o simulá un guest con Node (trae `WebSocket` global):

```sh
node -e "const w=new WebSocket('ws://localhost:3000/ws');w.onopen=()=>w.send(JSON.stringify({type:'join',room:'ABCD',id:'sim'}));w.onmessage=e=>{console.log(e.data);if(e.data.includes('welcome'))w.send(JSON.stringify({type:'msg',data:{type:'press'}}))}"
```

El host debe mostrar "Se conectó Celular N", animar el tejo, bajar los tejos disponibles y actualizar el ranking; el guest recibe `welcome`. Con 8 toques termina la partida.

Los portales de Amp piden iniciar sesión fuera del orb, así que un celular sin sesión de Amp no puede abrir la URL del QR.
