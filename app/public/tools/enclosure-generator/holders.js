// 3D-printed holders for parts that have no holes for M3 screws, such as the HC-SR04.
// A holder grips the part, and two M3 screws go through the panel into it. The nuts sit in pockets of the holder.
//
// Three kinds:
//   cap      a flat frame that presses a module against the panel from behind. Its back is open for pins and wires.
//   cradle   a base with four corner posts. The module clicks in between them.
//   rails    two rails for a module that stands at a right angle to the panel. It slides in until it clicks.
//
// Everything is drawn in the frame of the component's model (see models.js): x right, y up, 0, 0 in the middle of its
// opening. e is the distance from the panel, going into the box. All holders print without support.
import { BOARDS, PARTS, SCREWS } from './boards.js';

const BACK = 2.4;                                // thickness behind a module, and of a base
const WALL = 1.6;                                // four lines of a 0.4 mm nozzle
const NUT = { flat: 5.9, deep: 2.6 };            // pocket for an M3 nut (5.5 x 2.4 mm)
const BOSS = 4.4;                                // plastic around a nut pocket: 1.8 mm below the nut
const EAR = 4.8;                                 // its radius
const LIFT = 6;                                  // how high a cradle holds a floor module

/**
 *   pcb, at     size of the module and its middle. A round part has one size.
 *   back        cap: distance from the panel to the back of the module
 *   pinch       cap: how much the pocket is less deep, so the module cannot rattle. Below 0: loose, for glass
 *   ledge       cap: how far the frame reaches over the edge of the module's back, [sideways, up-down]
 *   open        cap: extra cut-outs [x, y, w, h] for pins
 *   panel       a smaller opening for a part that now sits behind the panel instead of in it: [w, h]
 *   push        how far the part moves back for that, or to leave room for solder on the front of the module.
 *               'flush': its front touches the panel
 *   under, t    cradle: height of the module's underside, and its thickness
 *   along       cradle: length of the corner posts
 *   window      cradle and rails: the opening in the base, [x, y, w, h]
 *   board       rails: [width, thickness, length, middle up-down, distance from the panel]
 *   standard    false: not used by itself, only when someone asks for it
 */
export const HOLDERS = {
  'oled': { kind: 'cap', pcb: [27.4, 27.9], back: 2.7, pinch: -0.1, ledge: [1.5, 1.5], open: [[0, 12.4, 11.5, 3.6]] },
  'seven-seg': { kind: 'cap', pcb: [12.6, 19], back: 8, pinch: 0, ledge: [1.2, 0], panel: [10.6, 17], push: 4 },
  'dht11': { kind: 'cap', pcb: [14.7, 34.2], at: [0, -7.25], back: 2.6, push: 1, ledge: [1.5, 1.5], open: [[0, -24.8, 10, 5]] },
  'ultrasonic': { kind: 'cap', pcb: [45.2, 20.6], back: 1.6, ledge: [2, 2], open: [[0, -10.8, 13, 6]] },
  'pir': { kind: 'cap', pcb: [32.7, 24.7], back: 2.6, push: 1, ledge: [2.5, 0], open: [[0, -13.5, 10, 5]] },
  'servo': { kind: 'cap', pcb: [32.6, 12.4], back: 2.5, ledge: [4.3, 0] },
  'buzzer': { kind: 'cap', pcb: [12], back: 9.5, pinch: 0, ledge: [1.4], panel: [7, 7], push: 'flush' },
  'led': { kind: 'cap', pcb: [5.8], back: 1, ledge: [0.6], standard: false },
  'rgb-led': { kind: 'cap', pcb: [5.8], back: 1, ledge: [0.6], standard: false },
  'hw508': { kind: 'cradle', pcb: [14.6, 18], at: [0, -1.5], under: 6, t: 1.6, along: 4, window: [0, 0, 14], ears: true },
  'rcwl': { kind: 'cradle', pcb: [35.9, 17.3], under: LIFT, t: 1.4, along: 2.2 },
  'tilt': { kind: 'cradle', pcb: [15, 18.5], under: LIFT, t: 1.6, along: 4 },
  'mosfet': { kind: 'cradle', pcb: [17, 34], under: LIFT, t: 1.6, along: 5 },
  'ir': { kind: 'rails', board: [14, 1.6, 32, -1.2, 8], window: [0, 0, 13, 8] },
  'ldr-module': { kind: 'rails', board: [14, 1.6, 32, -1.2, 11], window: [0, 0, 8] }
};

/** How a component can be fixed: [value, text]. Empty when there is no choice. */
export const holdChoices = (part) => (HOLDERS[part] ? [['printed', 'Printed holder, M3 screws'], PARTS[part].screw ? ['own', `Its own holes, ${PARTS[part].screw} screws`] : ['none', 'Glue or tape']] : []);

/** Length of the corner posts of the main board. */
export const gripOf = (p) => Math.min(BOARDS[p.board].grip ?? 6, p.w / 4);
/** The plan of a cradle for the main board. */
export const boardSpec = (p) => ({ kind: 'cradle', pcb: [p.l, p.w], under: p.under, t: p.t, along: gripOf(p), spine: true });

const plans = new Map();
/** The holder of a component from the design, or null. `ears`: its screws. `w`, `h`, `off`, `depth`: its space. */
export function holderOf(p, c) {
  if (c.hold !== 'printed' || !HOLDERS[c.part]) return null;
  const key = [c.part, p.fit, p.shrink].join();
  if (!plans.has(key)) {
    if (plans.size > 300) plans.clear();
    plans.set(key, plan(HOLDERS[c.part], p));
  }
  return plans.get(key);
}

export function plan(s, p) {
  const room = p.fit + p.shrink, [ox, oy] = s.at ?? [0, 0];
  const out = { ...s, room, ox, oy };
  if (s.kind === 'cap') {
    const [w, h = w] = s.pcb, x = w / 2 + room + 0.95 + NUT.flat / 2;
    const inner = s.back - (s.pinch ?? 0.2);     // depth of the pocket
    out.inner = inner;
    out.stack = Math.max(BOSS, inner + BACK);    // what a screw has to go through
    out.ears = [[ox - x, oy], [ox + x, oy]];
    out.size = [2 * (x + EAR), Math.max(2 * EAR, h + 2 * (room + WALL))];
    out.depth = out.stack;
  } else if (s.kind === 'cradle') {
    const [w, h] = s.pcb, half = w / 2 + 2 + EAR - 0.6;
    out.stack = BOSS;
    // The screws sit below the module. Only a module that faces the panel needs them at its sides.
    if (s.ears) out.ears = [[ox - half, oy], [ox + half, oy]];
    else { const far = Math.max(EAR + 0.2, Math.min(Math.max(w, h) / 4, 30)); out.ears = w > h ? [[ox - far, oy], [ox + far, oy]] : [[ox, oy - far], [ox, oy + far]]; }
    out.size = [s.ears ? 2 * (half + EAR) : w + 2 * LIP[0], h + 2 * LIP[1]];
    out.depth = s.under + s.t + 1.7;
  } else {
    const [w, , long, y, from] = s.board, edge = w / 2 + 0.25 + 2.2, x = edge + 0.4 + NUT.flat / 2 + 0.6;
    Object.assign(out, { edge, stack: BOSS, ears: [[-x, y], [x, y]], oy: 0, size: [2 * (x + EAR), 13], depth: from + long + 3 });
  }
  return out;
}

/** How far a component moves away from the panel (into the box) because of its holder. t: thickness of the panel. */
export const pushOf = (h, t, part) => (!h ? 0 : PARTS[part].shape === 'none' ? h.under - 5 : h.push === 'flush' ? t + 1 : h.push ?? 0);

/** Length of the M3 screws: through the panel and up to the end of the nut. */
export const screwLength = (h, panel) => [6, 8, 10, 12, 16, 20, 25, 30].find((n) => n >= panel + h.stack - 0.5) ?? 35;

const LIP = [1.45, 1.75];                         // how far a cradle reaches past its module, sideways and up-down

/** Four posts that a board rests on. A small bump on each side lip clicks over its edge. Used for printed boxes too. */
export function cornerPosts({ Manifold, CrossSection }, k, { x, y, l, w, from, z, t, along, lipX = 1.75, room = 0.25 }) {
  const lip = 1.75, pad = 2.2, top = z + t + 1.7, list = [];
  const box = (x0, y0, z0, x1, y1, z1) => k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const space = box(x - room, y - room, z, x + l + room, y + w + room, top + 1);
  for (const ex of [0, 1]) for (const ey of [0, 1]) {
    const sx = ex ? -1 : 1, sy = ey ? -1 : 1, cx = x + ex * l, cy = y + ey * w;
    const span = (c, s, a, b) => [Math.min(c + s * a, c + s * b), Math.max(c + s * a, c + s * b)];
    const [x0, x1] = span(cx, sx, -lipX, pad), [y0, y1] = span(cy, sy, -lip, along);
    const post = k(box(x0, y0, from, x1, y1, top).subtract(space));
    // Bump: a wedge along x on the side lip, 0.4 mm over the board
    const yf = cy - sy * room, zt = z + t + 0.25;
    const wedge = k(CrossSection.ofPolygons([[[yf - sy * 0.5, zt], [yf + sy * 0.65, zt + 0.65], [yf - sy * 0.5, zt + 1.3]]], 'NonZero'));
    list.push(post, k(k(wedge.extrude(x1 - x0)).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, x0, 0, 0, 1])));
  }
  return list;
}

/** Builds a holder. e goes up, so the panel is at the bottom. */
function shape(wasm, k, s) {
  const { Manifold, CrossSection } = wasm, SEG = 48;
  const rect = (x, y, w, h, r = 0) => (r ? k(k(k(CrossSection.square([w - 2 * r, h - 2 * r], true)).offset(r, 'Round', 2, SEG)).translate([x, y])) : k(k(CrossSection.square([w, h], true)).translate([x, y])));
  const disc = (x, y, d) => k(k(CrossSection.circle(d / 2, SEG)).translate([x, y]));
  const spot = ([x, y, w, h], grow = 0) => (h === undefined ? disc(x, y, w + 2 * grow) : rect(x, y, w + 2 * grow, h + 2 * grow));
  const up = (flat, z0, z1) => k(k(flat.extrude(z1 - z0)).translate([0, 0, z0]));
  const join = (list) => k(Manifold.union(list)), cut = (a, list) => k(a.subtract(join(list)));
  const hex = ([x, y]) => k(k(k(CrossSection.circle(NUT.flat / Math.sqrt(3), 6)).rotate(30)).translate([x, y]));
  const drills = s.ears.flatMap((at) => [up(disc(...at, SCREWS.M3.print), -1, 99), up(hex(at), s.stack - NUT.deep, 99)]);
  const ears = s.ears.map((at) => disc(...at, 2 * EAR));

  if (s.kind === 'cap') {
    const all = [s.ox, s.oy, ...s.pcb], { room, ledge: [lx, ly = lx] } = s;
    const body = s.pcb.length > 1 ? rect(s.ox, s.oy, s.pcb[0] + 2 * (room + WALL), s.pcb[1] + 2 * (room + WALL), 1.5) : disc(s.ox, s.oy, s.pcb[0] + 2 * (room + WALL));
    const window = s.pcb.length > 1 ? rect(s.ox, s.oy, s.pcb[0] + 2 * (room - lx), s.pcb[1] + 2 * (room - ly)) : disc(s.ox, s.oy, s.pcb[0] - 2 * lx);
    return cut(up(k(CrossSection.union([body, k(CrossSection.hull(ears))])), 0, s.stack),
      [up(spot(all, room), -1, s.inner), up(window, -1, 99), ...(s.open ?? []).map((o) => up(spot(o), -1, 99)), ...drills]);
  }
  if (s.kind === 'cradle') {
    const [w, h] = s.pcb, posts = cornerPosts(wasm, k, { x: s.ox - w / 2, y: s.oy - h / 2, l: w, w: h, from: 0, z: s.under, t: s.t, along: s.along, lipX: LIP[0] });
    // Under a main board the base is narrow, because its header pins point down along both long sides
    const flat = !s.spine ? [rect(s.ox, s.oy, w + 2 * LIP[0], h + 2 * LIP[1])]
      : [rect(s.ox, s.oy, w, Math.max(2 * EAR, h - 10)), ...[-1, 1].map((q) => rect(s.ox + q * (w / 2 - 0.5), s.oy, 2 * LIP[0] + 1, h + 2 * LIP[1]))];
    const plate = up(k(CrossSection.union([...flat, k(CrossSection.hull(ears))])), 0, BACK);
    return cut(join([plate, ...ears.map((c) => up(c, 0, BOSS)), ...posts]), [...drills, ...(s.window ? [up(spot(s.window), -1, BACK + 0.01)] : [])]);
  }
  // Rails. The module lies flat between them, so its edges run away from the panel.
  const [w, t, long, y, from] = s.board, gap = 0.25, end = from + long + 0.4, top = end + 2.2, half = t / 2 + gap;
  const rails = [], cuts = [];
  for (const side of [-1, 1]) {
    const inner = w / 2 - 1.1, mid = side * (inner + s.edge) / 2;
    rails.push(up(rect(mid, y, s.edge - inner, 2 * (half + 1.8)), 0, top));
    const groove = w / 2 + gap - inner + 1;
    cuts.push(up(rect(side * (inner - 1 + groove / 2), y, groove, 2 * half), from, 99));
    cuts.push(up(rect(side * (w / 2 - 1.55), y + half + 2, 2, 4), from, 99));             // less grip on the side with the parts
    // The hook at the end: slopes on both sides, so the module can also be pulled out
    const x = w / 2 + gap, hook = k(CrossSection.ofPolygons([[[x + 0.3, end], [x - 0.75, end + 0.75], [x - 0.75, end + 1], [x + 0.3, top]]], 'NonZero'));
    const bar = k(k(hook.extrude(2 * half + 0.4)).transform([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, y + half + 0.2, 0, 1]));
    rails.push(side > 0 ? bar : k(bar.mirror([1, 0, 0])));
  }
  const plate = up(k(CrossSection.union([rect(0, 0, 2 * s.edge, 13, 1), k(CrossSection.hull(ears))])), 0, BACK);
  const hooks = rails.filter((_, i) => i % 2), blocks = rails.filter((_, i) => !(i % 2));
  return join([cut(join([plate, ...ears.map((c) => up(c, 0, BOSS)), ...blocks]), [...drills, ...cuts, up(spot(s.window), -1, from - 1.5)]), ...hooks]);
}

const kept = new Map();
/**
 * Every holder of a design: [{ id, name, qty, index: [which cuts], board, mesh, print, screw, spec }].
 * `mesh` is in the frame of the component's model (for the main board: its front-left corner, z = 0 on the floor).
 * `print` lies on the print bed.
 */
export function buildHolders(wasm, p, d, toMesh) {
  const list = [];
  const add = (key, id, name, spec, wall) => {
    if (!kept.has(key)) {
      const bin = [], k = (o) => { bin.push(o); return o; };
      const drawn = shape(wasm, k, spec), real = wall ? k(drawn.mirror([0, 0, 1])) : drawn;       // z points out of the box at a wall
      const lying = spec.kind === 'cap' ? k(real.translate([0, 0, spec.stack])) : wall ? k(real.rotate([180, 0, 0])) : real;
      if (kept.size > 60) kept.clear();
      kept.set(key, { mesh: toMesh(real), print: toMesh(lying) });
      bin.forEach((o) => o.delete());
    }
    list.push({ id, name, qty: 1, index: [], spec, ...kept.get(key) });
    return list.at(-1);
  };
  if (d.mount === 'cradle') add(JSON.stringify([p.l, p.w, p.under, p.t]), 'board', 'Holder for the board', { ...d.cradle, ox: p.l / 2, oy: p.w / 2, ears: d.cradle.ears.map(([x, y]) => [x + p.l / 2, y + p.w / 2]) }, false).board = true;
  p.cuts.forEach((c, i) => {
    const spec = holderOf(p, c);
    if (!spec) return;
    const same = list.find((h) => h.id === c.part) ?? add([c.part, p.fit, p.shrink].join(), c.part, `Holder for ${PARTS[c.part].name}`, spec, PARTS[c.part].shape !== 'none');
    if (same.index.length) same.qty++;
    same.index.push(i);
  });
  return list;
}

/** All holders next to each other, as one mesh for one print bed. */
export function onOneBed(holders, bed = 200, gap = 4) {
  const items = holders.flatMap((h) => Array.from({ length: h.qty }, () => h.print)).map(({ positions: v, indices }) => {
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let i = 0; i < v.length; i += 3) for (const a of [0, 1]) { lo[a] = Math.min(lo[a], v[i + a]); hi[a] = Math.max(hi[a], v[i + a]); }
    return { v, indices, lo, w: hi[0] - lo[0], h: hi[1] - lo[1] };
  }).sort((a, b) => b.h - a.h);
  let x = 0, y = 0, row = 0, count = 0;
  const positions = [], indices = [];
  for (const q of items) {
    if (x && x + q.w > bed) { x = 0; y += row + gap; row = 0; }
    for (let i = 0; i < q.v.length; i += 3) positions.push(q.v[i] - q.lo[0] + x, q.v[i + 1] - q.lo[1] + y, q.v[i + 2]);
    for (const n of q.indices) indices.push(n + count);
    count += q.v.length / 3;
    x += q.w + gap;
    row = Math.max(row, q.h);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}
