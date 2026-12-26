// Maqueta: ocupa el lugar de net.js. No hay servidor ni celulares: arma dos jugadores, acomoda los
// tejos de cada ejemplo y tira con las funciones del juego.
let receive;

function connect({ onMessage, onStatus }) {
  receive = onMessage;
  setTimeout(() => { onStatus('conectado'); start(); }); // cuando el juego terminó de cargar
  return { send() {} };
}

// Jugador 0 (rojo) y 1 (azul). `shot.to` es donde frenaría el tiro si no chocara.
const EXAMPLES = [
  {
    name: 'Tiro suave',
    text: 'El rojo tira apenas más allá del azul.',
    target: [120, 200], resting: [[1, 210, 308], [0, 300, 230]],
    shot: { player: 0, to: [200, 298] },
  },
  {
    name: 'Tiro fuerte',
    text: 'La misma pista, con un tiro más fuerte: llega más rápido y lo corre más.',
    target: [120, 200], resting: [[1, 210, 308], [0, 300, 230]],
    shot: { player: 0, to: [200, 205] },
  },
  {
    name: 'Golpea al amarillo',
    text: 'El rojo le pega al amarillo y cambia quién está más cerca.',
    target: [200, 260], resting: [[1, 140, 300], [0, 268, 165]],
    shot: { player: 0, to: [187, 225] },
  },
  {
    name: 'Saca un tejo',
    text: 'El rojo empuja al azul afuera: queda semitransparente y deja de contar.',
    target: [260, 260], resting: [[1, 363, 252], [0, 170, 330]],
    shot: { player: 0, to: [355, 195] },
  },
  {
    name: 'Amarillo al borde',
    text: 'El amarillo rebota en el borde verde y se queda en la pista.',
    target: [350, 240], resting: [[1, 270, 300], [0, 190, 180]],
    shot: { player: 0, to: [350, 150] },
  },
  {
    name: 'Cae encima',
    text: 'Cae justo sobre el azul: no se monta, lo corre.',
    target: [215, 210], resting: [[1, 180, 420], [0, 280, 330]],
    shot: { player: 0, to: [174, 300] },
  },
  {
    name: 'Carambola',
    text: 'Un tiro contra el montón: se reparten sin encimarse.',
    target: [200, 215], resting: [[1, 196, 262], [0, 172, 238], [1, 228, 240], [0, 230, 186], [1, 168, 190]],
    shot: { player: 0, to: [196, 150] },
  },
];

let waiting, selected;

function setUp(example) {
  clearTimeout(waiting);
  setMode('turns');
  const [x, y] = example.target;
  target = { x, y };
  landed = example.resting.map(([i, x, y]) => {
    const p = match.duel[i];
    return { x, y, id: p.id, name: p.name, color: p.color, inLane: true, dist: Math.hypot(x - target.x, y - target.y) * CM };
  });
  // Para que sea el turno del que tira en el ejemplo.
  match.thrower = landed.length % 2 ? example.shot.player : 1 - example.shot.player;
  moved = null;
  update();
}

function shoot(example) {
  const [x, y] = example.shot.to;
  const power = Math.hypot(x - START.x, y - START.y) / MAX_DIST;
  receive({ type: 'msg', from: match.duel[example.shot.player].id, data: { type: 'throw', power, angle: Math.atan2(x - START.x, START.y - y) } });
}

function start() {
  receive({ type: 'room', room: 'DEMO' });
  receive({ type: 'guest-join', id: 'a', name: 'Rojo' });
  receive({ type: 'guest-join', id: 'b', name: 'Azul' });

  // ?ej=3 elige el ejemplo, ?v=b la variante, ?d y ?e el deslizamiento y el empuje (en %);
  // &ancho el ancho de la pista (maqueta.js); &quieto deja la pista acomodada, sin tirar.
  const query = new URLSearchParams(location.search);
  const percent = (key, min, max, fallback) => Math.min(max, Math.max(min, Number(query.get(key)) || fallback));
  tune.slide = percent('d', 5, 45, tune.slide * 100) / 100;
  tune.push = percent('e', 40, 200, tune.push * 100) / 100;
  const remember = () => {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({ v: variant, d: Math.round(tune.slide * 100), e: Math.round(tune.push * 100), ej: selected + 1 })) url.searchParams.set(key, value);
    history.replaceState(null, '', url);
  };

  const style = document.createElement('style');
  style.textContent = `
    #demo { position: fixed; top: 0; left: 0; bottom: 0; width: 196px; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; background: #12161bee; z-index: 1; font-size: 13px; }
    #demo > * { flex: none; }
    #demo b { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #9aa4ae; margin-top: 5px; }
    #demo button, #demo a { text-align: left; padding: 4px 8px; border-radius: 7px; background: #262c33; color: #eef1f4; font-weight: 600; text-decoration: none; }
    #demo button[aria-pressed=true] { background: #ffd166; color: #2a2000; }
    #demo .note { padding: 6px 8px; border-radius: 7px; border: 1px solid #ffd166; color: #ffd166; line-height: 1.3; }
    #demo .what { line-height: 1.3; min-height: 3.9em; }
    #demo label { line-height: 1.3; }
    #demo output { display: block; color: #ffd166; font-weight: 700; }
    #demo input { width: 100%; margin: 2px 0; accent-color: #ffd166; }
    #left { padding-left: 204px; }`;
  const bar = document.createElement('div');
  bar.id = 'demo';
  const add = (tag, text, props = {}) => {
    const el = Object.assign(document.createElement(tag), { textContent: text, ...props });
    bar.append(el);
    return el;
  };
  const pressed = (buttons, isOn) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', isOn(i)));

  add('div', 'Maqueta: el juego todavía no cambió.', { className: 'note' });
  add('b', 'Tejos');
  const keys = Object.keys(VARIANTS);
  const variants = keys.map((key) => add('button', VARIANTS[key], {
    onclick: () => { variant = key; pressed(variants, (i) => keys[i] === variant); remember(); },
  }));
  pressed(variants, (i) => keys[i] === variant);
  add('a', 'Ver de cerca →', { href: 'variantes' });

  add('b', 'Probar choques');
  let what;
  const run = (i, delay = 700) => {
    const example = EXAMPLES[i];
    selected = i;
    setUp(example);
    what.textContent = example.text;
    pressed(examples, (j) => i === j);
    remember();
    waiting = setTimeout(() => shoot(example), delay);
  };
  const examples = EXAMPLES.map((e, i) => add('button', `${i + 1} · ${e.name}`, { onclick: () => run(i) }));
  what = add('div', '', { className: 'what' });
  add('button', 'Tiro al azar encima', {
    onclick: () => {
      clearTimeout(waiting);
      const p = current();
      if (p) receive({ type: 'msg', from: p.id, data: { type: 'throw', power: 0.68 + Math.random() * 0.14, angle: (Math.random() - 0.5) * 0.14 } });
      what.textContent = 'Tiro al azar sobre lo que quedó en la pista.';
    },
  });

  add('b', 'Ajustes');
  const slider = (title, key, min, max, describe) => {
    const label = add('label', title);
    const output = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step: 5, value: Math.round(tune[key] * 100) });
    const show = () => { output.textContent = describe(Number(input.value)); };
    input.oninput = () => { tune[key] = input.value / 100; show(); };
    input.onchange = () => run(selected, 250); // repite el ejemplo con el valor nuevo
    show();
    label.append(output, input);
  };
  // Un tiro a 3/4 de fuerza recorre MAX_DIST × 0,75 unidades de CM centímetros.
  slider('Cuánto deslizan', 'slide', 5, 45, (v) => `${v}% del tiro (${((0.75 * MAX_DIST * CM * v) / 10000).toFixed(1).replace('.', ',')} m en uno fuerte)`);
  slider('Cuánto empujan', 'push', 40, 200, (v) => `${v}%`);
  const mark = add('button', 'Marcar lo movido', { onclick: () => { showMoved = !showMoved; mark.setAttribute('aria-pressed', showMoved); } });
  mark.setAttribute('aria-pressed', showMoved);

  document.head.append(style);
  document.body.append(bar);

  run(percent('ej', 1, EXAMPLES.length, 3) - 1, 1500);
  if (query.has('quieto')) clearTimeout(waiting);
}
