// Conexión WebSocket con reconexión automática, compartida por host y guest.
// La URL se arma desde la página actual, así funciona detrás de un portal o proxy.
function connect({ hello, onMessage, onStatus }) {
  const url = new URL('ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws;
  let retry = 500;
  let timer;

  function open() {
    clearTimeout(timer);
    ws = new WebSocket(url);
    onStatus('conectando');
    ws.onopen = () => {
      retry = 500;
      onStatus('conectado');
      ws.send(JSON.stringify(hello()));
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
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
