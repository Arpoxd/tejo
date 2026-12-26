// Lo que comparten host y guest.

// Grados de tiro como máximo, a cada lado: el celular no apunta más que esto, y en single player
// la PC no pone el amarillo más al costado.
const MAX_AIM = 14;

// Conexión WebSocket con reconexión automática.
// La URL se arma desde la página actual, así funciona detrás de un portal o proxy.
function connect({ hello, onMessage, onStatus }) {
  const url = new URL('ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws;
  let retry = 500;
  let timer;
  let replaced = false;

  function open() {
    clearTimeout(timer);
    replaced = false;
    ws = new WebSocket(url);
    onStatus('conectando');
    ws.onopen = () => {
      retry = 500;
      onStatus('conectado');
      ws.send(JSON.stringify(hello()));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'replaced') replaced = true;
      onMessage(msg);
    };
    ws.onclose = () => {
      if (replaced) return; // el mismo jugador entró desde otra pestaña: no pelearle el lugar
      onStatus('desconectado');
      timer = setTimeout(open, retry);
      retry = Math.min(retry * 2, 5000);
    };
  }

  // Al volver a la pestaña (celular bloqueado), reconecta enseguida.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ws.readyState === WebSocket.CLOSED) open();
  });

  open();
  return {
    send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
  };
}
