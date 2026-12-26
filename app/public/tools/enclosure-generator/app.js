// Page logic: keeps the settings, rebuilds the parts when something changes, and saves files.
import Module from './vendor/manifold.js';
import { BOARDS, EXAMPLES, PARTS, SCREWS } from './boards.js';
import { LIMITS, NO_ROOM, boardSettings, build, check, clean, example, faceList, faceName, layout, makeRoom, openings, place, reshape, suggest } from './geometry.js';
import { ADD_LIMITS, MAX_ADD, isPlain } from './shapes.js';
import { buildLaser, checkLaser, toDXF, toSVG } from './laser.js';
import { toSCAD } from './scad.js';
import { to3MF, toSTL, zip } from './export.js';
import { Viewer } from './viewer.js';

const $ = (id) => document.getElementById(id);
const KEEP = 'san3a-enclosure';
const PLA = 1.24 / 1000;                       // grams per mm3
const SELECTS = ['method', 'mount', 'screw', 'close', 'fix', 'vents'];

let p = load();
let wasm, viewer, result, dragFrom, selected = -1, view = 'open';
const past = [];

function setView(next) {
  view = next;
  document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.view === view));
  const sheet = view === 'sheet';
  $('sheetView').hidden = !sheet;
  $('fitView').hidden = sheet;
  $('tip').textContent = sheet ? 'The used corner of your sheet. Blue lines are holes and are cut first. Red lines are outlines and are cut last. Black is the part names, on the waste.'
    : 'Drag to turn, scroll or pinch to zoom. Drag a component to move it.';
  if (viewer) {
    viewer.renderer.domElement.hidden = sheet;
    if (!sheet) { viewer.view = view; viewer.framed = false; viewer.show(); }
  }
}

// ---------- Saving and loading the design ----------
function load() {
  const read = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const hash = location.hash.slice(1);
  let linked = null;
  if (hash.startsWith('d=')) { try { linked = read(decodeURIComponent(hash.slice(2))); } catch { /* broken link */ } }
  let kept = null;
  try { kept = read(localStorage.getItem(KEEP)); } catch { /* storage is off */ }
  return linked || kept ? clean(linked || kept) : example('smart-home');
}
function keep() { try { localStorage.setItem(KEEP, JSON.stringify(p)); } catch { /* storage is off */ } }

/** Every change goes through here, so Undo works for all of them. */
function change(next) {
  past.push(JSON.stringify(p));
  if (past.length > 100) past.shift();
  p = clean({ ...p, ...next });
  refresh();
}
function changeCut(i, next) { change({ cuts: p.cuts.map((c, j) => (j === i ? { ...c, ...next } : c)) }); }

// ---------- Form ----------
function numberField(label, limits, step, onChange, unit = 'mm') {
  const box = document.createElement('span');
  box.className = 'num';
  box.dataset.unit = unit;
  const input = Object.assign(document.createElement('input'), { type: 'number', min: limits[0], max: limits[1], step });
  input.inputMode = 'decimal';
  input.addEventListener('change', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) onChange(Math.min(limits[1], Math.max(limits[0], v)));
    else refresh();                            // empty: put the old number back
  });
  box.append(input);
  label.append(box);
  return input;
}

const RESHAPE = ['sides', 'taper', 'roof'];         // these move the components to the new walls
const numbers = {};
for (const label of document.querySelectorAll('[data-num]')) {
  const key = label.dataset.num;
  numbers[key] = numberField(label, LIMITS[key], label.dataset.step || 1, (v) => (RESHAPE.includes(key) ? changeShape({ [key]: v }) : change({ [key]: v })), label.dataset.unit);
}
const fill = (select, items) => select.replaceChildren(...items.map(([v, t]) => new Option(t, v)));
fill($('board'), Object.entries(BOARDS).map(([id, b]) => [id, b.name]));
fill($('example'), [['', 'Choose an example'], ...Object.entries(EXAMPLES).map(([id, x]) => [id, x.name]), ['blank', 'Blank: board only']]);
for (const group of new Set(Object.values(PARTS).map((x) => x.group))) {
  const og = Object.assign(document.createElement('optgroup'), { label: group });
  og.append(...Object.entries(PARTS).filter(([, x]) => x.group === group).map(([id, x]) => new Option(x.name, id)));
  $('newPart').append(og);
}
const faceOptions = () => faceList(p).map((f) => [f.id, f.name]);

// ---------- Shape of the box ----------
const NO_SHAPE = { shape: 'box', taper: 0, roof: 0, follow: false, add: [] };
const ngon = (n) => Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + (2 * i - 1) * Math.PI / n; return `${(16 + 12 * Math.cos(a)).toFixed(1)},${(16 + 12 * Math.sin(a)).toFixed(1)}`; }).join(' ');
const PRESETS = [                                  // name, settings, icon lines, is it this one?
  ['Box', {}, ['4,8 28,8 28,24 4,24'], () => p.shape === 'box' && !p.taper && !p.roof],
  ['Hexagon', { shape: 'polygon', sides: 6 }, [ngon(6)], () => p.shape === 'polygon' && p.sides === 6 && !p.taper],
  ['Octagon', { shape: 'polygon', sides: 8 }, [ngon(8)], () => p.shape === 'polygon' && p.sides === 8 && !p.taper],
  ['Polygon', { shape: 'polygon', sides: 5 }, [ngon(5)], () => p.shape === 'polygon' && p.sides !== 6 && p.sides !== 8 && !p.taper],
  ['Pyramid', { taper: 45, roof: 40, follow: true }, ['16,4 29,27 3,27'], () => p.taper > 0 && p.roof > 0],
  ['Cut-off pyramid', { taper: 35 }, ['11,8 21,8 29,25 3,25'], () => p.taper > 0 && !p.roof],
  ['House', { roof: 40 }, ['16,3 28,14 4,14', '6,14 26,14 26,28 6,28'], () => p.shape === 'box' && !p.taper && p.roof > 0]
];
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => { const el = document.createElementNS(SVG, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); el.append(...kids); return el; };
$('presets').append(...PRESETS.map(([name, next, lines]) => {
  const b = Object.assign(document.createElement('button'), { type: 'button' });
  b.append(svg('svg', { viewBox: '0 0 32 32', 'aria-hidden': 'true' }, ...lines.map((points) => svg('polygon', { points }))), name);
  b.addEventListener('click', () => changeShape({ ...NO_SHAPE, ...NO_ROOM, ...next }));
  return b;
}));

/** Changes the shape. The components move to the walls that face the same way. */
function changeShape(next) {
  if (viewer) viewer.framed = false;
  selected = -1;
  change(reshape(p, next));
}
$('follow').addEventListener('change', (e) => changeShape({ follow: e.target.checked }));
$('addShape').addEventListener('click', () => {
  if (p.taper || p.roof) say('Merged boxes have straight walls and a flat lid, so the slope and the roof were removed. Undo brings them back.');
  const sides = p.shape === 'polygon' ? p.sides : 4, d = layout(p);
  // Keep the wall with the USB port free if there is another one
  const open = d.faces ? d.shapePorts.map((q) => +q.face.slice(1)) : d.ports.map((q) => ['front', 'right', 'back', 'left'].indexOf(q.side) + 1);
  const used = [...open, ...p.add.map((s) => s.on)], on = Array.from({ length: sides }, (_, i) => i + 1).find((i) => !used.includes(i)) ?? 1;
  const len = Math.hypot(...[0, 1].map((i) => layoutBase()[on % sides][i] - layoutBase()[on - 1][i]));
  changeShape({ add: [...p.add, { kind: 'box', sides: 6, on, w: Math.max(30, Math.round(len * 0.6)), out: 35, shift: 0 }] });
});
/** Corners of the main shape, before anything is merged with it. */
const layoutBase = () => { const d = layout(p); return d.base ?? [[0, 0], [d.X, 0], [d.X, d.Y], [0, d.Y]]; };

function drawShape() {
  const merged = p.add.length > 0;
  [...$('presets').children].forEach((b, i) => b.setAttribute('aria-pressed', PRESETS[i][3]()));
  $('follow').checked = p.follow;
  $('addShape').disabled = p.add.length >= MAX_ADD;
  $('shapeNote').textContent = isPlain(p) ? 'Pick a shape, or merge shapes to make an L, a T or your own outline.'
    : p.method === 'laser' ? 'Joints that are not square leave small gaps on the outside. Use wood glue and sand the corners. Cut a test corner first.'
      : 'All these shapes print without support.';
  const sides = p.shape === 'polygon' ? Array.from({ length: p.sides }, (_, i) => `Wall ${i + 1}`) : ['Front wall', 'Right wall', 'Back wall', 'Left wall'];
  const changeAdd = (i, next) => changeShape({ add: p.add.map((s, j) => (j === i ? { ...s, ...next } : s)) });
  $('adds').replaceChildren(...p.add.map((s, i) => {
    const el = Object.assign(document.createElement('div'), { className: 'cut' }), head = document.createElement('header'), grid = Object.assign(document.createElement('div'), { className: 'grid' });
    const name = `Shape ${'BCDEF'[i]}`, del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small', textContent: 'Remove' });
    del.setAttribute('aria-label', `Remove ${name}`);
    del.addEventListener('click', () => changeShape({ add: p.add.filter((_, j) => j !== i) }));
    head.append(Object.assign(document.createElement('span'), { textContent: name }), del);
    const pick = (text, options, value, onChange) => {
      const label = document.createElement('label'), select = document.createElement('select');
      fill(select, options);
      select.value = value;
      select.addEventListener('change', () => onChange(select.value));
      label.append(text, select);
      grid.append(label);
    };
    const field = (text, key) => {
      const label = document.createElement('label');
      label.append(text);
      numberField(label, ADD_LIMITS[key], 1, (v) => changeAdd(i, { [key]: v }), key === 'sides' ? '' : 'mm').value = s[key];
      grid.append(label);
    };
    pick('Kind', [['box', 'Rectangle'], ['polygon', 'Polygon']], s.kind, (kind) => changeAdd(i, { kind }));
    pick('Against', sides.map((t, j) => [j + 1, t]), Math.min(s.on, sides.length), (on) => changeAdd(i, { on: +on }));
    if (s.kind === 'polygon') field('Number of sides', 'sides');
    field('Width', 'w');
    field('Sticks out', 'out');
    field('Slide right', 'shift');
    el.append(head, grid);
    return el;
  }));
  // The box from above, with wall names
  const d = layout(p);
  $('plan').hidden = !d.faces;
  if (!d.faces) return;
  const [x0, x1] = d.span.x, [y0, y1] = d.span.y, size = Math.max(x1 - x0, (y1 - y0) * 1.6), text = size / 19, pad = text * 3;
  const pts = (list) => list.map(([x, y]) => `${x.toFixed(1)},${(-y).toFixed(1)}`).join(' ');
  const labels = d.walls.map((f) => {
    const l = Math.hypot(f.n[0], f.n[1]), at = [0, 1].map((i) => f.o[i] + f.U[i] * f.len / 2 + f.n[i] / l * (d.wall + text * 1.3));
    return svg('text', { x: at[0].toFixed(1), y: (-at[1] + text * 0.35).toFixed(1), 'font-size': text.toFixed(1), 'text-anchor': f.n[0] / l > 0.5 ? 'start' : f.n[0] / l < -0.5 ? 'end' : 'middle' }, f.name.replace(' wall', '').replace('Wall ', ''));
  });
  $('plan').replaceChildren(svg('svg', { viewBox: [x0 - pad * 1.4, -y1 - pad, x1 - x0 + pad * 2.8, y1 - y0 + pad * 2].map((n) => n.toFixed(1)).join(' ') },
    svg('polygon', { points: pts(d.floorPoly), class: 'outline' }), ...(d.taper < 1 ? [svg('polygon', { points: pts(d.topPoly), class: 'top' })] : []),
    ...(d.hasBoard ? [svg('rect', { x: d.bx, y: -d.by - p.w, width: p.l, height: p.w, class: 'pcb' })] : []), ...labels));
}

$('board').addEventListener('change', (e) => { viewer && (viewer.framed = false); change(makeRoom(clean({ ...p, ...NO_ROOM, ...boardSettings(e.target.value) }))); });
$('example').addEventListener('change', (e) => {
  const id = e.target.value;
  e.target.value = '';
  if (!id) return;
  selected = -1;
  if (viewer) viewer.framed = false;
  change(id === 'blank' ? { ...NO_ROOM, cuts: [], name: 'enclosure' } : example(id, p));
  say('New design ready. Undo brings the old one back.');
});
$('labels').addEventListener('change', (e) => change({ labels: e.target.checked }));
for (const id of SELECTS) $(id).addEventListener('change', (e) => { if (id === 'method' && viewer) viewer.framed = false; change({ [id]: e.target.value }); });
$('tabs').addEventListener('change', (e) => change({ tabs: e.target.checked }));
$('name').addEventListener('change', (e) => change({ name: e.target.value }));
$('form').addEventListener('submit', (e) => e.preventDefault());

$('addCut').addEventListener('click', () => {
  const before = layout(p).outer;
  selected = p.cuts.length;
  change(place(p, $('newPart').value, $('newFace').value));
  const now = layout(p).outer;
  if (now.x !== before.x || now.y !== before.y || now.z !== before.z) say('The box grew to make room for it.');
});

function drawCuts() {
  $('cuts').replaceChildren(...p.cuts.map((c, i) => {
    const part = PARTS[c.part];
    const el = document.createElement('div');
    el.className = 'cut' + (i === selected ? ' on' : '');
    const head = document.createElement('header');
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small', textContent: 'Remove' });
    del.setAttribute('aria-label', `Remove ${part.name}`);
    del.addEventListener('click', () => { selected = -1; change({ cuts: p.cuts.filter((_, j) => j !== i) }); });
    const turn = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small', textContent: 'Turn' });
    turn.setAttribute('aria-label', `Turn ${part.name}`);
    turn.addEventListener('click', () => { selected = i; change(makeRoom(clean({ ...p, cuts: p.cuts.map((x, j) => (j === i ? { ...x, turn: !x.turn } : x)) }))); });
    const name = Object.assign(document.createElement('span'), { textContent: part.name });
    head.append(name, turn, del);
    const grid = document.createElement('div');
    grid.className = 'grid';
    const face = document.createElement('label');
    face.append('On');
    const pick = document.createElement('select');
    fill(pick, faceOptions());
    pick.value = c.face;
    pick.addEventListener('change', () => {
      // Take it off and put it back in a free place on the other face
      const others = p.cuts.filter((_, j) => j !== i);
      selected = others.length;
      change(place({ ...p, cuts: others }, c.part, pick.value, 0, c));
    });
    face.append(pick);
    grid.append(face);
    const field = (text, key, limits) => {
      const label = document.createElement('label');
      label.append(text);
      numberField(label, limits, 0.5, (v) => changeCut(i, { [key]: v })).value = c[key];
      grid.append(label);
    };
    field('Right of centre', 'x', [-200, 200]);
    field(c.face === 'lid' || c.face === 'floor' ? 'Back from centre' : 'Height from bottom', 'z', [-200, 200]);
    const what = part.fit ? 'Part' : 'Opening';
    if (part.shape !== 'none') field(part.shape === 'rect' ? `${what} width` : part.fit ? 'Part diameter' : 'Hole diameter', 'w', [1, 200]);
    if (part.shape === 'rect') field(`${what} height`, 'h', [1, 200]);
    if (part.screw) {
      field('Screws apart, across', 'sx', [0, 200]);
      if (part.sy) field('Screws apart, up', 'sy', [0, 200]);
      const label = document.createElement('label'), screw = document.createElement('select');
      fill(screw, Object.keys(SCREWS).map((x) => [x, x]));
      screw.value = c.screw;
      screw.addEventListener('change', () => changeCut(i, { screw: screw.value }));
      label.append('Screws', screw);
      grid.append(label);
    }
    el.append(head, grid);
    el.addEventListener('pointerdown', () => select(i));
    el.addEventListener('focusin', () => select(i));
    return el;
  }));
}
function select(i) {
  if (selected === i) return;
  selected = i;
  [...$('cuts').children].forEach((el, j) => el.classList.toggle('on', j === i));
  if (viewer) { viewer.selected = i; viewer.show(); }
}

function drawForm() {
  const board = BOARDS[p.board], hasBoard = p.board !== 'none';
  for (const k in numbers) numbers[k].value = p[k];
  for (const id of ['board', ...SELECTS]) $(id).value = p[id];
  $('tabs').checked = p.tabs;
  $('labels').checked = p.labels;
  const laser = p.method === 'laser';
  $('mountPosts').textContent = laser ? 'Screws and spacers' : 'Screw posts';
  $('mountCorners').textContent = laser ? 'Zip ties' : 'Click-in corners';
  $('wallsTitle').textContent = laser ? 'Material and laser' : 'Lid and walls';
  $('name').value = p.name;
  $('boardNote').textContent = board.note;
  $('lName').textContent = hasBoard ? 'Length' : 'Inside length';
  $('wName').textContent = hasBoard ? 'Width' : 'Inside width';
  const show = (cls, on) => document.querySelectorAll('.' + cls).forEach((el) => { el.hidden = !on; });
  show('only-board', hasBoard);
  show('only-box', !hasBoard);
  show('only-posts', hasBoard && p.mount === 'posts');
  show('only-grid', hasBoard && p.mount === 'posts' && !(Array.isArray(board.holes) && board.holes.length));
  show('only-screws', p.close === 'screws');
  show('only-laser', laser);
  show('only-print', !laser);
  const polygon = p.shape === 'polygon', plain = isPlain(p);
  show('only-polygon', polygon);
  show('only-wide', polygon && hasBoard);
  show('only-single', !p.add.length);
  show('only-follow', p.taper > 0 && p.roof > 0);
  show('only-box-shape', !polygon);
  show('only-w', hasBoard || !polygon);
  show('only-straight', !laser && !p.taper);
  show('only-roof', !laser && p.roof > 0);
  if (!hasBoard && polygon) $('lName').textContent = 'Inside, side to side';
  $('ventSides').textContent = plain ? 'Front and back' : 'All walls';
  $('ventBoth').textContent = plain ? 'Lid, front and back' : 'Lid and all walls';
  const keepFace = $('newFace').value;
  fill($('newFace'), faceOptions());
  if (faceList(p).some((f) => f.id === keepFace)) $('newFace').value = keepFace;
  drawShape();
  if (view === (laser ? 'print' : 'sheet')) setView('open');
  $('portNote').textContent = board.ports.length
    ? `Already open for this board: ${board.ports.map((q) => q.label).join(', ')}. Pick a component and a side. The page finds a free place and makes room for it.`
    : 'Pick a component and a side. The page finds a free place and makes room for it.';
  $('undo').disabled = !past.length;
  drawCuts();
}

// ---------- Building ----------
const DOWNLOADS = ['dlAll', 'dlDxf', 'dlSvg', 'dlScad', 'dl3mf', 'dlBase', 'dlLid', 'dlRoof'];
function rebuild(dragging = false) {
  if (!wasm) return;
  const laser = p.method === 'laser';
  try {
    result = laser ? buildLaser(wasm, p) : build(wasm, p);
  } catch (err) {
    console.error(err);
    result = null;
  }
  const messages = result ? [...check(p), ...(laser ? checkLaser(p, result) : [])] : [{ level: 'bad', text: 'These sizes cannot be built. Undo the last change.' }];
  if (result?.parts.some((x) => x.mesh.pieces !== 1)) {
    messages.unshift({ level: 'bad', text: 'An opening cuts a part into separate pieces. Move it or make it smaller.' });
  }
  // Messages change the height of the preview, which would make a dragged part jump. They follow on release.
  if (!dragging) $('messages').replaceChildren(...messages.map((m) => {
    const li = Object.assign(document.createElement('li'), { className: m.level, textContent: m.text });
    if (m.fix) {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Make room' });
      b.addEventListener('click', () => change(makeRoom(p)));
      li.append(b);
    }
    return li;
  }));
  for (const id of DOWNLOADS) $(id).disabled = !result;
  if (!result) return;
  const d = result.layout, holes = openings(p, d);
  viewer.selected = selected;
  viewer.show({ p, result, holes });
  // The SVG is made from numbers only, so it is safe to use as markup.
  $('sheetView').innerHTML = laser ? toSVG(result.sheet, true) : '';
  if (!dragging) drawFacts();
}

const mm = (n) => Math.round(n * 10) / 10;
function shopping() {
  const d = result.layout, list = [];
  if (d.laser) {
    if (d.mount === 'posts' && d.holes.length) {
      const long = Math.ceil((p.sheet + p.under + p.t + 3) / 2) * 2;
      list.push(`${d.holes.length} x ${p.screw} x ${long} mm screws with nuts`);
      if (p.under > 0) list.push(`${d.holes.length} spacers, ${mm(p.under)} mm`);
    }
    if (d.mount === 'ties') list.push('2 zip ties');
  } else {
    if (d.corners.length) list.push(`${d.corners.length} x M3 x ${Math.ceil((p.lid + 8) / 2) * 2} mm screws${p.fix === 'insert' ? `, ${d.corners.length} M3 inserts` : ''}`);
    if (d.holes.length) list.push(`${d.holes.length} x ${p.screw} x ${p.under >= 6 ? 6 : 5} mm screws for the board`);
  }
  const small = {};                                   // screws that hold the components
  p.cuts.forEach((c) => { const n = openings({ ...p, cuts: [c] }, d).filter((o) => o.screw).length; if (n) small[c.screw] = (small[c.screw] || 0) + n; });
  for (const [size, n] of Object.entries(small)) list.push(`${n} x ${size} screws with nuts for the components`);
  return list;
}

function drawFacts() {
  const d = result.layout;
  const facts = [
    ['Outside', `${mm(d.size.x)} x ${mm(d.size.y)} x ${mm(d.size.z)} mm`],
    ['Inside', `${mm(d.X)} x ${mm(d.Y)} x ${mm(d.H - d.floor)} mm`],
    d.laser ? ['Cutting', `${(result.sheet.length / 1000).toFixed(1)} m, uses ${result.sheet.count > 1 ? `${result.sheet.count} sheets` : `${Math.ceil(result.sheet.used[0])} x ${Math.ceil(result.sheet.used[1])} mm of the sheet`}`]
      : ['Plastic', `up to ${Math.round(result.parts.reduce((t, x) => t + x.mesh.volume, 0) * PLA)} g PLA`]
  ];
  if (shopping().length) facts.push(['You need', shopping().join(', ')]);
  $('facts').replaceChildren(...facts.map(([k, v]) => {
    const row = document.createElement('div');
    row.append(Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v }));
    return row;
  }));
}

const inside = (q) => { const d = layout(q); return [d.X, d.Y, d.H - d.floor].map(Math.round).join(' x ') + ' mm'; };

/** Suggested box size for the chosen board and components. */
let better = null;
function drawSuggestion() {
  const count = p.cuts.length, now = inside(p);
  better = count || p.board !== 'none' ? suggest(p) : null;
  $('suggest').hidden = !better;
  if (!better) return;
  const volume = (q) => { const o = layout(q).size; return o.x * o.y * o.z; };
  const same = volume(p) < volume(better) * 1.05;       // a few millimetres are not worth moving things for
  const what = [p.board !== 'none' && 'this board', count && `${count} component${count > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
  const size = Object.assign(document.createElement('strong'), { textContent: same ? now : inside(better) });
  $('suggestText').replaceChildren(...(same ? ['The inside size, ', size, `, is a good fit for ${what}.`] : ['Suggested inside size: ', size, ` for ${what}. Yours is ${now}.`]));
  $('useSize').hidden = same;
}
$('useSize').addEventListener('click', () => {
  if (!better) return;
  if (viewer) viewer.framed = false;
  selected = -1;
  change(better);
  say('Box resized. Some components may have moved. Undo brings the old size back.');
});

/** What the component in the "add" list needs, before it is added. */
function drawPreview() {
  const id = $('newPart').value, part = PARTS[id], [w, h, depth] = part.body;
  const next = p.cuts.length < 30 && place(p, id, $('newFace').value);
  $('addNote').textContent = `Takes ${w} x ${h} mm${depth > 1 ? ` and ${depth} mm behind the panel` : ''}. ${next ? (inside(next) === inside(p) ? 'It fits in your box now.' : `The inside will become ${inside(next)}.`) : ''}`;
}
$('newPart').addEventListener('change', drawPreview);
$('newFace').addEventListener('change', drawPreview);

// These try many layouts, so they wait until the page has shown the change.
let advice;
function drawAdvice() { clearTimeout(advice); advice = setTimeout(() => { drawSuggestion(); drawPreview(); }, 60); }

function refresh() { better = null; $('useSize').hidden = true; keep(); drawForm(); rebuild(); drawAdvice(); }

// ---------- Buttons ----------
$('undo').addEventListener('click', () => { if (past.length) { p = clean(JSON.parse(past.pop())); selected = -1; refresh(); } });
$('openFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== 'object' || !data.board) throw new Error('not a design');
    if (viewer) viewer.framed = false;
    selected = -1;
    change(clean(data));
    say('Design opened.');
  } catch { say('That file is not a design. Open the design.json file from a download.'); }
});
let sayTimer;
function say(text) {
  $('said').textContent = text;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { $('said').textContent = ''; }, 6000);
}
$('copyLink').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#d=${encodeURIComponent(JSON.stringify(p))}`;
  try { await navigator.clipboard.writeText(url); say('Link copied. Anyone who opens it gets this design.'); }
  catch { location.hash = url.split('#')[1]; say('Copy the address from the address bar.'); }
});
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));
$('showBoard').addEventListener('change', (e) => { if (viewer) { viewer.showBoard = e.target.checked; viewer.show(); } });
$('fitView').addEventListener('click', () => viewer?.fit());

const fileName = () => p.name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'enclosure';
function save(blob, ending) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName() + ending });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const text = (t, type) => new Blob([t], { type });
$('dlDxf').addEventListener('click', () => save(text(toDXF(result.sheet), 'image/vnd.dxf'), '.dxf'));
$('dlSvg').addEventListener('click', () => save(text(toSVG(result.sheet), 'image/svg+xml'), '.svg'));
$('dlScad').addEventListener('click', () => save(text(toSCAD(p, result), 'text/plain'), '.scad'));
$('dlAll').addEventListener('click', () => {
  const n = fileName();
  save(zip({ [`${n}.dxf`]: toDXF(result.sheet), [`${n}.svg`]: toSVG(result.sheet), [`${n}.scad`]: toSCAD(p, result), 'design.json': JSON.stringify(p, null, 2), 'READ-ME.txt': guide() }), '.zip');
});
const partMesh = (id, key = 'mesh') => result.parts.find((x) => x.id === id)[key];
$('dl3mf').addEventListener('click', () => save(to3MF(result.parts.map((x) => ({ name: x.name, mesh: x.print ?? x.mesh }))), '.3mf'));
$('dlBase').addEventListener('click', () => save(toSTL(partMesh('box')), '-box.stl'));
$('dlLid').addEventListener('click', () => save(toSTL(partMesh('lid', 'print')), '-lid.stl'));
$('dlRoof').addEventListener('click', () => save(toSTL(partMesh('roof', 'print')), '-roof.stl'));

/** Assembly notes that go into the ZIP. */
function guide() {
  const d = result.layout;
  const cuts = p.cuts.map((c) => `- ${PARTS[c.part].name}: ${faceName(p, c.face).toLowerCase()}`);
  return [
    `${p.name}`, 'Made with the San3a Academy Enclosure Generator', '',
    `Outside size: ${mm(d.size.x)} x ${mm(d.size.y)} x ${mm(d.size.z)} mm`,
    `Material: ${mm(p.sheet)} mm sheet, ${p.sheetW} x ${p.sheetH} mm, ${result.sheet.count} sheet(s)`,
    `Joint clearance ${p.play} mm. Kerf ${p.kerf} mm is already in the DXF and SVG, so turn kerf correction off in your laser program.`, '',
    'YOU NEED', `- ${BOARDS[p.board].name}`, ...cuts, ...shopping().map((x) => `- ${x}`), '',
    'CUTTING', '1. Cut a small test joint on scrap first. Change the clearance on the page if it is too tight or too loose.',
    '2. Cut CUT_INSIDE (blue), then CUT_OUTSIDE (red). NAMES (black) is on the waste: engrave it or skip it.', '',
    'PUTTING IT TOGETHER', '1. Fix the board to the floor panel.', '2. Fix each component to its panel.',
    d.faces ? '3. Stand the walls in the floor one after the other, in the order of the names. Use wood glue and tape: these corners do not hold by themselves.'
      : '3. Join the front and back to the floor, then add the left and right walls.', '4. Connect the wires and test the project.',
    '5. Press the lid on. Do not glue the lid.', ...(d.roofH ? ['6. Glue the roof panels to each other and then to the lid. The tip stays open.'] : []), '', 'Open design.json on the page to change the design again.', ''
  ].join('\r\n');
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#d=')) { past.push(JSON.stringify(p)); p = load(); refresh(); } });

// ---------- Dragging an opening in the preview ----------
let frame = 0;
function onDrag(i, du, dv, done) {
  if (done) {
    dragFrom = null;
    refresh();
    return;
  }
  if (!dragFrom) { dragFrom = { ...p.cuts[i] }; past.push(JSON.stringify(p)); }
  const flip = dragFrom.face === 'back' || dragFrom.face === 'left' ? -1 : 1;
  const half = (n) => Math.round(n * 2) / 2;
  p = clean({ ...p, cuts: p.cuts.map((c, j) => (j === i ? { ...c, x: half(dragFrom.x + flip * du), z: half(dragFrom.z + dv) } : c)) });
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (dragFrom) rebuild(true); });
}

// ---------- Start ----------
drawForm();
drawAdvice();
try {
  viewer = new Viewer($('view'), { onDrag, onPick: (i) => select(i) });
  wasm = await Module();
  wasm.setup();
  $('loading').remove();
  setView(view);
  rebuild();
} catch (err) {
  console.error(err);
  $('loading').textContent = 'The 3D engine could not start. Use a recent Chrome, Edge, Firefox or Safari with WebGL turned on.';
}
