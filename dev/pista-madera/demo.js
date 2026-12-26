// Maqueta: ocupa el lugar de net.js. No hay servidor ni celulares: arma dos jugadores y una partida
// de ejemplo con las funciones del juego, y agrega botones para probarla.
let receive;

function connect({ onMessage, onStatus }) {
  receive = onMessage;
  setTimeout(() => { onStatus('conectado'); stage(); }); // cuando el juego terminó de cargar
  return { send() {} };
}

function stage() {
  receive({ type: 'room', room: 'DEMO' });
  receive({ type: 'guest-join', id: 'a' });
  receive({ type: 'guest-join', id: 'b' });
  setMode('turns');
  match.thrower = 0;
  target = { x: 212, y: 270 };
  const [a, b] = match.duel;
  const throws = [
    [a, 182, 262], [b, 232, 298], [a, 250, 236], [b, 118, 190], [a, 312, 420],
    [b, 92, 640], [a, 150, 760], [b, 290, 130], [a, 372, 560], [b, 205, 560],
  ];
  landed = throws.map(([p, x, y]) => ({
    x, y, id: p.id, name: p.name, color: p.color,
    inLane: x > LANE.x0 && x < LANE.x1 && y > LANE.y0 && y < LANE.y1,
    dist: Math.hypot(x - target.x, y - target.y) * CM,
  }));
  update();
}

addEventListener('DOMContentLoaded', () => {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;top:12px;right:12px;display:flex;flex-direction:column;gap:6px;z-index:1';
  const add = (text, onclick) => {
    const button = document.createElement('button');
    button.textContent = text;
    button.onclick = onclick;
    bar.append(button);
  };
  const go = (key, value) => {
    const url = new URL(location.href);
    if (url.searchParams.has(key)) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
    location.href = url;
  };
  const query = new URLSearchParams(location.search);
  add('Tirar un tejo', () => {
    const p = current();
    if (p) receive({ type: 'msg', from: p.id, data: { type: 'throw', power: 0.55 + Math.random() * 0.3, angle: (Math.random() - 0.5) * 0.25 } });
  });
  add('Volver al ejemplo', () => location.reload());
  add(query.has('actual') ? 'Ver pista nueva' : 'Ver pista actual', () => go('actual', '1'));
  if (!query.has('actual')) add(query.has('madera') ? 'Madera miel' : 'Madera clara', () => go('madera', 'clara'));
  document.body.append(bar);
});
