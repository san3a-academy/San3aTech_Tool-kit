// The wires of a Bench project inside the box: where they run, how long they must be, and the list to connect them.
// No page code and no three.js here, so it can be tested with Node.
import { PARTS } from './boards.js';
import { layout, seat } from './geometry.js';
import { holderOf, pushOf } from './holders.js';

const row = (n, x, y, z, dx = 2.54, dy = 0) => Array.from({ length: n }, (_, i) => [x + i * dx, y + i * dy, z]);
const pins = (names, points) => Object.fromEntries(names.split(' ').map((id, i) => [id, points[i]]));
const lugs = (names, x, z) => pins(names, row(names.split(' ').length, -x, 0, z, names.split(' ').length > 1 ? 2 * x / (names.split(' ').length - 1) : 0));

/** Where a wire joins each Bench part, in the frame of its model (see models.js). */
const PINS = {
  'led-5mm': lugs('A K', 1.27, -9), 'led-rgb-cc': lugs('R K G B', 1.9, -9),
  'pushbutton': { '1a': [-2.7, 0, -19], '1b': [-2.7, 0, -19], '2a': [2.7, 0, -19], '2b': [2.7, 0, -19] },
  'tact-2pin': lugs('1 2', 2.7, -19), 'pushbutton-round': lugs('1 2', 2.7, -19),
  'slide-switch': lugs('1 COM 3', 2.54, -7), 'toggle-switch': lugs('L1 COM L2', 4.7, -14),
  'switch-rocker': lugs('1 2', 4, -20), 'switch-round-led': lugs('IN LOAD GND', 4, -20),
  'potentiometer': pins('1 W 3', row(3, -5, -12, -1.2, 5)),
  'keypad-4x4': pins('R1 R2 R3 R4 C1 C2 C3 C4', row(8, -8.89, 0, -5)), 'keypad-3x4': pins('R1 R2 R3 R4 C1 C2 C3', row(7, -7.62, 0, -5)),
  'lcd1602-i2c': pins('GND VCC SDA SCL', row(4, -40, 12, -8.2, 0, -2.54)),
  'seven-seg-cc': { ...pins('e d K1 c dp', row(5, -5.08, -7.6, -9)), ...pins('g f K2 a b', row(5, -5.08, 7.6, -9)) },
  'hcsr04': pins('VCC TRIG ECHO GND', row(4, -3.81, -15, -3.2)), 'ir-obstacle': pins('VCC GND OUT', row(3, -2.54, 0.8, -45)),
  'dht11': pins('DATA VCC GND', row(3, -2.54, -30, -2.3)), 'lm35': lugs('VS VOUT GND', 1.27, -10),
  'ldr-module': pins('VCC AO DO GND', row(4, -3.81, 0.8, -50)), 'hw508': pins('S + -', row(3, -2.54, -16, -9.2)),
  'sg90': pins('GND V+ SIG', row(3, 15, -1.2, -15.5, 0, 1.2)), 'fan-5v': pins('+ -', row(2, 20, -23, -5, 3)),
  'mpu6050': pins('VCC GND SCL SDA XDA XCL AD0 INT', row(8, -8.89, -6.3, 15)), 'rcwl0516': pins('3V3 GND OUT VIN CDS', row(5, -16, -5.1, 15, 0, 2.54)),
  'ky017-tilt': pins('- + S', row(3, -2.54, -7.5, 15)),
  'relay-1ch': { ...pins('VCC GND IN', row(3, 0, -12.6, 15)), ...pins('NO COM NC', row(3, -4, 17, 12, 5)) },
  'l298n': { ...pins('ENB IN4 IN3 IN2 IN1 ENA', row(6, 18.6, 3.2, 15, 0, 2.54)), ...pins('V5 GND VS', row(3, 21, -11, 12, 0, 5)), ...pins('OUT1 OUT2', row(2, 3.5, 21, 12, 5)), ...pins('OUT3 OUT4', row(2, 3.5, -21, 12, 5)) },
  'mosfet-pwm': { ...pins('TRIG SGND', row(2, -1.27, -15, 15)), ...pins('OUT+ OUT- VIN+ VIN-', row(4, -5.8, 16.5, 10, 3.8)) },
  'adapter-5v': lugs('+ -', 2, -16), 'adapter-9v': lugs('+ -', 2, -16)
};
const add = (a, b, s = 1) => a.map((x, i) => x + b[i] * s);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const middle = (list) => list.reduce((a, b) => add(a, b), [0, 0, 0]).map((x) => x / list.length);

/** A pin of a placed component in box coordinates, and the way into the box. */
function partPin(p, c, d, type, pin) {
  const s = seat(c, d), out = cross(s.right, s.up), [r, u] = c.turn ? [s.up, s.right.map((x) => -x)] : [s.right, s.up];
  const [x, y, z0] = PINS[type]?.[pin] ?? [0, 0, 0], none = PARTS[c.part].shape === 'none';
  const z = z0 - (none ? -1 : 1) * pushOf(holderOf(p, c), { lid: d.lidT, floor: d.floor }[c.face] ?? d.wall, c.part);
  return { at: add(add(add(s.at, r, x), u, y), out, z), way: none ? out : out.map((n) => -n), move: c.face };
}

/** A pin of the main board. Bare boards have their pins below, expansion boards on top. */
function boardPin(p, d, { x, y }) {
  const top = p.board.startsWith('esp32-exp'), side = y < p.w / 2 ? -1 : 1, at = [d.bx + x, d.by + y, top ? d.pcbTop + 9 : d.pcbZ - 7];
  return { at, way: top ? [0, 0, 1] : [0, side, 0], out: top ? 0 : (side < 0 ? y : p.w - y) + 5, move: 'floor' };
}

/** A smooth line through the points (Catmull-Rom). */
function smooth(pts, steps = 6) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, e] = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - e[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + e[j]) * t ** 3)));
    }
  }
  return [...out, pts.at(-1)];
}
const long = (pts) => pts.slice(1).reduce((sum, q, i) => sum + Math.hypot(...add(q, pts[i], -1)), 0);

/**
 * Every wire: {link, points, length, buy} and every part on the wires: {part, at}.
 * `points` is empty when one end has no place in the box. `buy` is the length to use, in cm: the way through the
 * box and 40 mm to be able to open it. `shift` moves the ends with their panels in the exploded view.
 */
export function routes(p, d = layout(p), shift = {}) {
  const { circuit } = p;
  if (!circuit) return { wires: [], loose: [] };
  const type = new Map(circuit.parts.map((q) => [q.id, q.type])), cuts = new Map(p.cuts.filter((c) => c.ref).map((c) => [c.ref, c]));
  const known = circuit.board === p.board;
  const fixed = (e) => (e.part === 'board' ? (known ? boardPin(p, d, e) : null) : cuts.has(e.part) ? partPin(p, cuts.get(e.part), d, type.get(e.part), e.pin) : null);
  const zone = d.span ?? { x: [0, d.X], y: [0, d.Y] };
  const keep = ([x, y, z]) => [Math.max(zone.x[0] + 1.5, Math.min(zone.x[1] - 1.5, x)), Math.max(zone.y[0] + 1.5, Math.min(zone.y[1] - 1.5, y)), Math.max(d.floor + 1.5, Math.min(d.H - 1.5, z))];

  // A loose part, such as a resistor, hangs between the things it is connected to
  const loose = circuit.parts.filter((q) => q.type === 'resistor').map((part, i) => {
    const near = circuit.links.flatMap((l) => (l.a.part === part.id ? [l.b] : l.b.part === part.id ? [l.a] : [])).map(fixed).filter(Boolean);
    const at = near.length ? middle(near.map((e) => e.at)) : [d.X / 2, d.Y / 2, d.H / 2];
    return { part, at: keep(add(at, [0, 0, 6 + (i % 4) * 4])), move: near[0]?.move };
  });
  const hang = new Map(loose.map((q) => [q.part.id, q]));
  const end = (e) => fixed(e) ?? (hang.has(e.part) ? { at: add(hang.get(e.part).at, [e.pin === '1' ? -6 : 6, 0, 0]), way: [e.pin === '1' ? -1 : 1, 0, 0], move: hang.get(e.part).move } : null);
  const path = (a, b, moved) => {
    const go = (e) => {
      const s = moved ? shift[e.move] ?? [0, 0, 0] : [0, 0, 0], tip = e.at, off = e.out ?? 7;
      const list = [tip, keep(add(tip, e.way, off))];
      if (e.out) list.push(keep(add(list[1], [0, e.way[1] * 2, 12])));      // up along the side of the board
      return list.map((q) => add(q, s));
    };
    const from = go(a), to = go(b), mid = add(middle([from.at(-1), to.at(-1)]), [0, 0, 3]);
    return smooth([...from, moved ? mid : keep(mid), ...to.reverse()]);
  };
  const wires = circuit.links.map((link) => {
    const a = end(link.a), b = end(link.b);
    if (!a || !b) return { link, points: [], length: 0, buy: 0 };
    const length = long(path(a, b)), need = length + 40;
    return { link, points: path(a, b, true), length, buy: need <= 100 ? 10 : need <= 200 ? 20 : Math.ceil(need / 100) * 10 };
  });
  return { wires, loose: loose.map((q) => ({ part: q.part, at: add(q.at, shift[q.move] ?? [0, 0, 0]) })) };
}

export const partLabel = (q) => [q.name, q.tag, q.value && `(${q.value})`].filter(Boolean).join(' ');

/** Board pins and legs that must hold more than one wire: [{label, count}]. */
export function joints(circuit) {
  const count = new Map();
  for (const { b } of circuit?.links ?? []) if (b.part === 'board') count.set(b.pin, { label: b.label, count: (count.get(b.pin)?.count ?? 0) + 1 });
  const byLabel = new Map();
  for (const { label, count: n } of count.values()) if (n > 1) byLabel.set(label, (byLabel.get(label) ?? 0) + n);
  return [...byLabel].map(([label, n]) => ({ label, count: n }));
}
