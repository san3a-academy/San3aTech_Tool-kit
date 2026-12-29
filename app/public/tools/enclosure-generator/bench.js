// Opens a project from the San3a Academy Bench: its board, its components and every wire.
// The Bench keeps the circuit in circuit.json, inside its .zip files and its share links.
// vendor/bench-reader.js is the Bench's own code for reading that file, so old files work too.
import { BOARDS, PARTS } from './boards.js';
import { boardSettings, clean, NO_ROOM, place, suggest } from './geometry.js';

const LIMIT = 8 * 1024 * 1024;                    // most that a file or link may unpack to

/**
 * What each Bench part becomes in a box.
 *   part, face    the component from boards.js and the side it starts on
 *   turn          start it a quarter turn to the left
 *   loose         stays inside, on the wires
 *   outside       stays outside; its cable goes through a hole
 *   swap          the box needs another version of the part
 *   note          shown when this part is in the box
 */
const PANEL_BUTTON = 'The small button of the breadboard cannot be fixed to a panel. A 12 mm panel button takes its place.';
const OUT = { part: 'cable', face: 'back', outside: true };
export const BENCH_PARTS = {
  'led-5mm': { part: 'led', face: 'front' },
  'led-rgb-cc': { part: 'rgb-led', face: 'front' },
  'pushbutton': { part: 'button12', face: 'front', swap: true, note: PANEL_BUTTON },
  'tact-2pin': { part: 'button12', face: 'front', swap: true, note: PANEL_BUTTON },
  'pushbutton-round': { part: 'button16', face: 'front', note: 'The hole of the round push button is 16 mm. This size is not measured yet: check your button first.' },
  'slide-switch': { part: 'slide', face: 'front' },
  'toggle-switch': { part: 'toggle', face: 'front' },
  'switch-rocker': { part: 'rocker', face: 'back' },
  'switch-round-led': { part: 'round-rocker', face: 'back' },
  'potentiometer': { part: 'pot', face: 'front' },
  'keypad-4x4': { part: 'keypad4', face: 'lid' },
  'keypad-3x4': { part: 'keypad3', face: 'lid' },
  'lcd1602-i2c': { part: 'lcd1602', face: 'lid' },
  'seven-seg-cc': { part: 'seven-seg', face: 'lid' },
  'hcsr04': { part: 'ultrasonic', face: 'front' },
  'ir-obstacle': { part: 'ir', face: 'front' },
  'dht11': { part: 'dht11', face: 'right', turn: true },
  'lm35': { part: 'lm35', face: 'right' },
  'ldr-module': { part: 'ldr-module', face: 'lid' },
  'hw508': { part: 'hw508', face: 'right' },
  'sg90': { part: 'servo', face: 'lid' },
  'fan-5v': { part: 'fan', face: 'back' },
  'mpu6050': { part: 'mpu', face: 'floor' },
  'rcwl0516': { part: 'rcwl', face: 'floor' },
  'ky017-tilt': { part: 'tilt', face: 'floor' },
  'relay-1ch': { part: 'relay', face: 'floor' },
  'l298n': { part: 'l298n', face: 'floor' },
  'mosfet-pwm': { part: 'mosfet', face: 'floor' },
  'adapter-5v': { part: 'jack', face: 'back' },
  'adapter-9v': { part: 'jack', face: 'back' },
  'soil-moisture-v2': OUT, 'halogen-bulb': OUT, 'dc-motor-toy': OUT, 'tt-motor': OUT, 'water-pump': OUT,
  'resistor': { loose: true }
};
/** The Bench board as a board of this page. `first` is where the header pin nearest to the USB port sits. */
const BENCH_BOARDS = {
  'esp32-s3-devkitc-1-n16r8': { id: 'esp32-s3', first: 4.5 },
  'esp32-devkit-v1-30': { id: 'esp32-30', first: 9.6 },
  'esp32-devkitc-38': { id: 'esp32-38', first: 4.6 },
  'esp32-devkit-v1-30+': { id: 'esp32-exp30', first: 25.1 },
  // The Bench draws this board 62 mm wide. The real one is 54 mm: its header rows are 3.3 mm closer to the ESP32.
  'esp32-devkitc-38+': { id: 'esp32-exp38', first: 26.9, middle: 26.4, closer: 3.3 }
};

// ---------- Reading files and links ----------
async function unpack(bytes, format) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > LIMIT) { reader.cancel(); throw new Error('This file is too large.'); }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

/** Finds circuit.json in a .zip. The one closest to the top is the project's own. */
async function circuitFromZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This .zip cannot be read.');
  let at = v.getUint32(end + 16, true), best = null;
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
    const long = v.getUint16(at + 28, true), name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + long));
    if (/(^|\/)circuit\.json$/.test(name) && !name.startsWith('__MACOSX') && (!best || name.split('/').length < best.name.split('/').length)) {
      best = { name, how: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) };
    }
    at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  if (!best) throw new Error('There is no circuit in this .zip. In the Bench, use Export and open that file here.');
  const from = best.at + 30 + v.getUint16(best.at + 26, true) + v.getUint16(best.at + 28, true), data = bytes.subarray(from, from + best.size);
  const text = best.how === 0 ? new TextDecoder().decode(data) : await unpack(data, 'deflate-raw');
  return { name: best.name.split('/').at(-2) ?? '', text };
}

/** A Bench share link: everything after #share= is the project itself. */
async function circuitFromLink(link) {
  const code = link.trim().split('#share=')[1]?.split(/[&\s]/)[0];
  if (!code) throw new Error('This is not a Bench share link. It must contain "#share=".');
  let project;
  try {
    const raw = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    project = JSON.parse(await unpack(Uint8Array.from(raw, (c) => c.charCodeAt(0)), 'deflate'));
  } catch { throw new Error('This link is not complete. Chat apps sometimes cut long links: use the .zip file instead.'); }
  const text = project?.files?.['circuit.json'];
  if (typeof text !== 'string') throw new Error('This Bench project has no circuit.');
  return { name: String(project.name ?? ''), text };
}

/** Reads a File (.zip or circuit.json) or the text of a share link. Returns the circuit for the design. */
export async function readBench(source) {
  let found;
  if (typeof source === 'string') found = await circuitFromLink(source);
  else {
    if (source.size > LIMIT) throw new Error('This file is too large.');
    const bytes = new Uint8Array(await source.arrayBuffer());
    found = bytes[0] === 0x50 && bytes[1] === 0x4b ? await circuitFromZip(bytes) : { name: '', text: new TextDecoder().decode(bytes) };
    if (!found.name || found.name === 'circuit') found.name = source.name.replace(/\.(zip|json)$/i, '');
  }
  return toCircuit(found.name, found.text, await import('./vendor/bench-reader.js'));
}

// ---------- From the breadboard to a list of wires ----------
const POWER = { '5V': '#e5484d', '3V3': '#f5a524', GND: '#1b1b1b' };
const round = (n) => Math.round(n * 10) / 10;

/**
 * The circuit as the box needs it: {name, board, breadboard, parts: [{id, type, name, value, tag, shop}], links: [{a, b, color}]}.
 * On the Bench, wires meet in the breadboard. Here every link is one real wire: `a` is a pin of a component,
 * `b` is a pin of the board ({pin, label, x, y}, in mm from the board's front-left corner) or of another component.
 */
export function toCircuit(name, text, { parseCircuit, buildNetlist, partDef, boardModel, pinIdOf }) {
  let raw;
  try { raw = JSON.parse(text); } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.parts) || !raw.board) throw new Error('This is not a Bench circuit.');
  const { doc } = parseCircuit(text), { nets } = buildNetlist(doc);
  const known = BENCH_BOARDS[doc.board.type + (doc.board.expansion ? '+' : '')], model = boardModel(doc.board), size = BOARDS[known.id];
  const last = Math.max(...model.pins.filter((q) => !q.expansion).map((q) => q.y));
  // The Bench draws the board upright with the USB port at the bottom. Here the USB port is on the left.
  const across = (q) => {
    const off = model.size.w / 2 - q.x;
    return (known.middle ? known.middle + off : size.w / 2 + off * size.w / model.size.w) - (q.expansion ? Math.sign(off) * (known.closer ?? 0) : 0);
  };
  const boardPins = new Map(model.pins.map((q) => [pinIdOf(q), {
    pin: pinIdOf(q), label: q.gpio !== undefined ? `GPIO${q.gpio}` : q.kind === 'ground' ? 'GND' : q.power ?? q.label,
    x: round(known.first + last - q.y), y: round(across(q)),
    // On an expansion board the ESP32's own pins are in the sockets. The DC input is only used when a wire goes there.
    free: (!doc.board.expansion || !!q.expansion) && !pinIdOf(q).startsWith('DC')
  }]));

  const count = {};
  const parts = doc.parts.slice(0, 80).filter((q) => partDef(q.type)).map((q) => {
    const def = partDef(q.type), n = count[q.type] = (count[q.type] ?? 0) + 1, { ohms, color, volts } = { ...Object.fromEntries(def.props.map((x) => [x.key, x.default])), ...q.props };
    const same = doc.parts.filter((x) => x.type === q.type).length;
    const value = q.type === 'resistor' || q.type === 'potentiometer' ? (ohms >= 1e6 ? `${ohms / 1e6} MΩ` : ohms >= 1000 ? `${ohms / 1000} kΩ` : `${ohms} Ω`)
      : q.type === 'adapter-9v' ? `${volts} V` : q.type === 'led-5mm' || q.type === 'seven-seg-cc' ? String(color) : '';
    return { id: q.id, type: q.type, name: def.name, value, tag: same > 1 ? String(n) : '', shop: def.shopUrl ?? '' };
  });
  const byId = new Map(parts.map((q) => [q.id, q]));

  const used = new Map(), links = [];
  const touches = (key) => doc.wires.filter((w) => `${w.from.item}:${w.from.pin}` === key || `${w.to.item}:${w.to.pin}` === key);
  for (const net of nets) {
    const split = net.map((key) => [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1), key]);
    // Legs that a part joins inside itself (a 4-leg button) need one wire, not two
    const seen = new Set();
    const ends = split.filter(([id, pin]) => byId.has(id) && !seen.has(id + twin(byId.get(id).type, pin)) && seen.add(id + twin(byId.get(id).type, pin)));
    const onBoard = split.filter(([id]) => id === 'board').map(([, pin]) => boardPins.get(pin)).filter(Boolean);
    if (!ends.length || ends.length + (onBoard.length ? 1 : 0) < 2) continue;
    const label = onBoard[0]?.label, power = POWER[label];
    const paint = ([, , key]) => power ?? touches(key).map((w) => w.color).find((c) => !Object.values(POWER).includes(c)) ?? '#3b82f6';
    const end = ([id, pin]) => ({ part: id, pin, label: partDef(byId.get(id).type).pins.find((q) => q.id === pin)?.id ?? pin });
    if (!onBoard.length) {
      for (const e of ends.slice(1)) links.push({ a: end(e), b: end(ends[0]), color: paint(e) });
      continue;
    }
    for (const e of ends) {
      // First the board pin this wire goes to on the Bench, then pins with other wires, then any free one
      const direct = touches(e[2]).flatMap((w) => [w.from, w.to]).find((x) => x.item === 'board' && onBoard.some((q) => q.pin === x.pin))?.pin;
      const wired = (q) => touches(`board:${q.pin}`).length > 0, times = (q) => used.get(q.pin) ?? 0;
      const choice = onBoard.find((q) => q.pin === direct)
        ?? onBoard.filter((q) => q.free || wired(q)).sort((a, b) => times(a) - times(b) || wired(b) - wired(a))[0] ?? onBoard[0];
      used.set(choice.pin, times(choice) + 1);
      links.push({ a: end(e), b: { part: 'board', pin: choice.pin, label: choice.label, x: choice.x, y: choice.y }, color: paint(e) });
    }
  }
  return { name: String(name).slice(0, 40), board: known.id, breadboard: !!doc.breadboard, parts, links };
}
const twin = (type, pin) => (type === 'pushbutton' ? pin[0] : type === 'seven-seg-cc' && /^K/.test(pin) ? 'K' : pin);

// ---------- Putting it in the box ----------
/** Bench parts that have no place in the box yet. */
export const waiting = (p) => (p.circuit?.parts ?? []).filter((q) => BENCH_PARTS[q.type]?.part && !p.cuts.some((c) => c.ref === q.id));

/** Puts these Bench parts in the box, the largest first. Each one goes to its usual side. */
export function placeBench(p, parts = waiting(p)) {
  const area = (q) => { const [w, h] = PARTS[BENCH_PARTS[q.type].part].body; return w * h; };
  for (const q of parts.filter((x) => BENCH_PARTS[x.type]?.part).sort((a, b) => area(b) - area(a))) {
    if (p.cuts.length >= 30) break;
    const { part, face, turn = false } = BENCH_PARTS[q.type];
    p = place(p, part, wallFor(p, face), 0, { turn, ref: q.id });
  }
  return p;
}
/** A side of this box: clean() turns front, back, left and right into the wall of another shape that faces that way. */
const wallFor = (p, face) => (face === 'floor' || (face === 'lid' && !p.roof) ? face : clean({ ...p, cuts: [{ part: 'led', face: face === 'lid' ? 'front' : face }] }).cuts[0].face);

/** Starts a design from a Bench project. The shape of the box and the machine settings stay as they are. */
export function fromBench(p, circuit) {
  const empty = clean({ ...p, ...NO_ROOM, ...boardSettings(circuit.board), name: circuit.name || p.name, cuts: [], circuit });
  const full = placeBench(empty);
  return suggest(full) ?? full;
}
