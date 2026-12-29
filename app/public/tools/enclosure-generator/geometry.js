// Turns the settings into solid 3D parts. No page code here, so it can be tested with Node
// (see app/scripts/test-enclosure.mjs).
//
// Axes: x = length, y = width, z = up. The inside corner of the box is at x = 0, y = 0
// and the outside of the floor is at z = 0.
//
// Polygons, pyramids and merged shapes are worked out in shapes.js. Their layout has `faces`; a plain box has none.
import { BOARDS, EXAMPLES, PARTS, SCREWS } from './boards.js';
import { boardSpec, buildHolders, cornerPosts, gripOf, holdChoices, holdFirst, holderOf, plan, pushOf } from './holders.js';
import { ADD_LIMITS, MAX_ADD, SHAPES, SHAPE_LIMITS, boxInside, boxWall, boxesHit, isPlain, offsetPoly, outlineAt, point, rectInside, shapeLayout, sideDir, wallTowards } from './shapes.js';

const RIM = 1.5;   // thickness of the lid's inner rim

export const SIDES = ['front', 'back', 'left', 'right'];
export const FACES = [...SIDES, 'lid', 'floor'];
const isFlat = (face) => face === 'lid' || face === 'floor';

export const DEFAULTS = {
  name: 'enclosure', board: 'esp32-s3',
  shape: 'box', sides: 6,                         // 'box' or 'polygon' (3 to 12 sides)
  taper: 0, roof: 0, follow: false,               // % narrower at the top, height of a pointed roof, roof in line with the walls
  wide: 0,                                        // polygon only: extra size
  add: [],                                        // shapes merged with the main one: [{kind, sides, on, w, out, shift}]
  method: 'laser',                                // 'laser' (flat panels) or 'print' (3D printer)
  sheet: 3, play: 0.2, kerf: 0.15,                // laser: material thickness, joint clearance, laser cut width
  fit: 0.2,                                       // room on every side of a component in its opening
  shrink: 0.2,                                    // 3D print: how much smaller a hole comes out, on every side
  sheetW: 600, sheetH: 400, labels: true,         // laser: size of the material, part names on the sheet
  copies: 1, gap: 2,                              // laser: how many boxes to cut, space between parts
  l: 63.5, w: 25.4, t: 1.6, top: 6, under: 10,   // board size, or inside size for an empty box
  inside: 30,                                     // inside height, empty box only
  mount: 'cradle', screw: 'M3', holeL: 62, holeW: 42,
  roomLeft: 0, roomRight: 0, roomFront: 0, roomBack: 0, roomTop: 0,
  wall: 2, floor: 2, lid: 2, radius: 3, tol: 0.2,
  close: 'screws', fix: 'pilot',
  vents: 'none', tabs: false,
  circuit: null,                                  // a Bench project, see toCircuit() in bench.js
  cuts: []                                        // [{part, face, x, z, w, h, sx, sy, screw, turn, hold, ref}]. hold: 'printed', 'own' or 'none', see holders.js. ref: id of the Bench part
};

// [min, max] for every number, used by the form and when a shared link is opened.
export const LIMITS = {
  ...SHAPE_LIMITS,
  l: [10, 300], w: [10, 300], sheet: [1.5, 12], play: [0, 0.6], fit: [0, 1], shrink: [0, 0.5], kerf: [0, 0.6], sheetW: [100, 2000], sheetH: [100, 2000], copies: [1, 60], gap: [0.5, 20],
  t: [0.6, 15], top: [2, 120], under: [0, 60], inside: [8, 200],
  holeL: [4, 295], holeW: [4, 295],
  roomLeft: [0, 150], roomRight: [0, 150], roomFront: [0, 150], roomBack: [0, 150], roomTop: [0, 150],
  wall: [1.2, 6], floor: [1.2, 6], lid: [1.2, 6], radius: [0, 20], tol: [0, 0.6]
};
const CUT_LIMITS = { x: [-200, 200], z: [-200, 200], w: [1, 200], h: [1, 200], sx: [0, 200], sy: [0, 200] };
const CHOICES = {
  shape: SHAPES,
  method: ['laser', 'print'],
  mount: ['posts', 'cradle', 'corners', 'none'], screw: Object.keys(SCREWS), close: ['screws', 'snap'],
  fix: ['pilot', 'insert'], vents: ['none', 'lid', 'sides', 'both'], board: Object.keys(BOARDS)
};

const clamp = (v, [lo, hi], fallback) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** How a component is fixed. Designs from before the printed holders keep their own screws or glue. */
function howHeld({ part, hold }) {
  const list = holdChoices(part).map(([v]) => v);
  return list.length ? { hold: list.includes(hold) ? hold : list.includes('own') ? 'own' : 'none' } : {};
}
/** Older designs do not know the holes of every module, and their IR module stood in one wide slot. */
function newest(c) {
  const { one, w, h } = PARTS[c.part], out = { ...c };
  if (holdChoices(c.part).length && c.hold !== 'own' && !c.sx && !c.sy) out.sx = out.sy = undefined;
  return one && c.w !== c.h && w === h ? { ...out, w, h } : out;
}

/** Keeps only known settings with safe values. Used on everything that comes from a link. */
export function clean(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = { ...DEFAULTS };
  for (const k in LIMITS) out[k] = clamp(src[k], LIMITS[k], DEFAULTS[k]);
  for (const k in CHOICES) if (CHOICES[k].includes(src[k])) out[k] = src[k];
  out.tabs = src.tabs === true;
  out.follow = src.follow === true;
  out.sides = Math.round(out.sides);
  out.copies = Math.round(out.copies);
  out.circuit = cleanCircuit(src.circuit);
  out.add = (Array.isArray(src.add) ? src.add : []).slice(0, MAX_ADD).filter((s) => s && typeof s === 'object').map((s) => ({
    kind: s.kind === 'polygon' ? 'polygon' : 'box',
    sides: Math.round(clamp(s.sides, ADD_LIMITS.sides, 6)), on: Math.round(clamp(s.on, ADD_LIMITS.on, 1)),
    w: clamp(s.w, ADD_LIMITS.w, 50), out: clamp(s.out, ADD_LIMITS.out, 30), shift: clamp(s.shift, ADD_LIMITS.shift, 0)
  }));
  if (out.add.length) out.taper = out.roof = 0;             // merged shapes have straight walls and a flat lid
  out.labels = src.labels !== false;
  if (typeof src.name === 'string') out.name = src.name.slice(0, 40);
  out.cuts = (Array.isArray(src.cuts) ? src.cuts : []).slice(0, 30)
    .filter((c) => c && Object.hasOwn(PARTS, c.part) && (FACES.includes(c.face) || /^[a-e]\d\d?[b-f]?$/.test(c.face)))
    .map(newest).map((c) => ({
      part: c.part, face: c.face,
      x: clamp(c.x, CUT_LIMITS.x, 0), z: clamp(c.z, CUT_LIMITS.z, 0),
      w: clamp(c.w, CUT_LIMITS.w, PARTS[c.part].w), h: clamp(c.h, CUT_LIMITS.h, PARTS[c.part].h),
      sx: clamp(c.sx, CUT_LIMITS.sx, PARTS[c.part].sx || 0), sy: clamp(c.sy, CUT_LIMITS.sy, PARTS[c.part].sy || 0),
      screw: Object.hasOwn(SCREWS, c.screw) ? c.screw : PARTS[c.part].screw || 'M3', turn: c.turn === true,
      ...howHeld(c),
      ...(out.circuit?.parts.some((q) => q.id === c.ref) ? { ref: c.ref } : {})
    }));
  // Wall names differ between a plain box (front, left...) and the other shapes (a1, a2, b1...)
  if (isPlain(out)) out.cuts.forEach((c) => { if (!FACES.includes(c.face)) c.face = (c.face[0] === 'a' && boxWall(c.face)) || 'front'; });
  else if (out.cuts.length) {
    const d = layout(out);
    for (const c of out.cuts) if (!d.faces[c.face]) c.face = lostWall(d, c.face);
  }
  return out;
}

/** Only the shops that the Bench links to, so a design link cannot send anyone to another site. */
const SHOPS = /^https:\/\/(www\.ram-e-shop\.com|makerselectronics\.com|ampere-electronics\.com|lampatronics\.com)\/[^\s"'<>]*$/;

/** A circuit from a link may hold anything, so only short texts and numbers in the right places are kept. */
function cleanCircuit(c) {
  if (!c || !Array.isArray(c.parts) || !Array.isArray(c.links) || !Object.hasOwn(BOARDS, c.board)) return null;
  const text = (v, n = 40) => (typeof v === 'string' ? v.slice(0, n) : '');
  const parts = c.parts.slice(0, 80).filter((q) => q && text(q.id)).map((q) => ({ id: text(q.id), type: text(q.type), name: text(q.name, 60), value: text(q.value), tag: text(q.tag, 4), shop: SHOPS.test(q.shop) ? q.shop.slice(0, 300) : '' }));
  const has = new Set(parts.map((q) => q.id));
  const end = (e) => (e && (e.part === 'board' || has.has(e.part)) ? { part: e.part, pin: text(e.pin), label: text(e.label), ...(e.part === 'board' ? { x: clamp(e.x, [-20, 320], 0), y: clamp(e.y, [-20, 320], 0) } : {}) } : null);
  const links = c.links.slice(0, 300).map((l) => ({ a: end(l?.a), b: end(l?.b), color: /^#[0-9a-f]{6}$/i.test(l?.color) ? l.color : '#3b82f6' })).filter((l) => l.a && l.b && l.a.part !== 'board');
  return { name: text(c.name), board: c.board, breadboard: c.breadboard === true, parts, links };
}

/** The wall that takes over when a wall is gone: the one that faces the same way. */
function lostWall(d, face) {
  const i = face[0] === 'a' ? parseInt(face.slice(1), 10) - 1 : -1, a = d.base[i], b = d.base[(i + 1) % d.base.length];
  return wallTowards(d, sideDir(face) ?? (a ? [b[1] - a[1], a[0] - b[0]] : [0, -1]));
}

/** Every place a component can go: [{id, name}]. */
export function faceList(p) {
  if (isPlain(p)) return FACES.map((id) => ({ id, name: { lid: 'Lid', floor: 'Floor' }[id] ?? `${id[0].toUpperCase()}${id.slice(1)} wall` }));
  return Object.values(layout(p).faces).map(({ id, name }) => ({ id, name }));
}
export const faceName = (p, id) => faceList(p).find((f) => f.id === id)?.name ?? id;

/** Changes the shape and puts every component back on the wall that faces the same way. */
export function reshape(p, next) {
  const old = layout(p), q = clean({ ...p, ...next, cuts: [] }), d = layout(q);
  if (q.roof) {                                              // the roof covers the lid
    q.close = 'snap';
    q.vents = { lid: 'none', both: 'sides' }[q.vents] ?? q.vents;
  }
  const move = (face) => {
    if (face === 'lid' && q.roof) return wallTowards(d, [0, -1]);
    if (isFlat(face)) return face;
    if (d.faces?.[face] && old.faces && next.shape === undefined && next.sides === undefined) return face;
    const dir = old.faces ? old.faces[face].n.slice(0, 2) : sideDir(face);
    if (d.faces) return wallTowards(d, dir);
    return SIDES.reduce((a, b) => (sideDir(b)[0] * dir[0] + sideDir(b)[1] * dir[1] > sideDir(a)[0] * dir[0] + sideDir(a)[1] * dir[1] + 1e-9 ? b : a));
  };
  let out = q;
  for (const c of p.cuts) out = place(out, c.part, move(c.face), c.x, c);
  return out;
}

/** The settings a board starts with. */
export function boardSettings(id) {
  const b = BOARDS[id];
  const s = { board: id, l: b.l, w: b.w, mount: b.mount, screw: b.screw };
  if (id !== 'none') Object.assign(s, { t: b.t, top: b.top, under: b.under });
  if (b.holes === 'grid') Object.assign(s, { holeL: b.l - 8, holeW: b.w - 8 });
  return s;
}

/** All the sizes that the parts, the drawing and the messages share. */
export function layout(p) {
  if (isPlain(p)) return boxLayout(p);
  // The screw columns of these shapes hang inside, so the box itself is worked out as if it had a snap lid.
  const inner = { ...p, close: 'snap', radius: 0, ...(p.shape === 'polygon' ? { roomLeft: 0, roomRight: 0, roomFront: 0, roomBack: 0 } : {}) };
  return shapeLayout(p, boxLayout(inner));
}

function boxLayout(p) {
  const board = BOARDS[p.board];
  const hasBoard = p.board !== 'none';
  const laser = p.method === 'laser';
  const [wall, floor, lidT] = laser ? [p.sheet, p.sheet, p.sheet] : [p.wall, p.floor, p.lid];
  const screwed = !laser && p.close === 'screws';
  const ports = hasBoard ? board.ports : [];
  // Boards without holes for screws sit in four click-in corners. A printed box has them built in. On a laser-cut
  // floor they are a separate printed holder, or the board is held with zip ties.
  const mount = !hasBoard ? 'none' : laser && p.mount === 'corners' ? 'ties' : !laser && p.mount === 'cradle' ? 'corners' : p.mount;
  const over = Object.fromEntries(SIDES.map((s) => [s, Math.max(0, hasBoard && board.overhang?.[s] || 0, ...ports.filter((q) => q.side === s).map((q) => q.over))]));

  // Lid screw columns sit on the outer corners, so they take almost no room inside.
  const lidScrew = SCREWS.M3;
  const bore = lidScrew[p.fix];
  const ear = { r: bore / 2 + 2.7, inner: bore / 2 + 1.6, bore };

  // Space between the board and the walls. A printed lid has a rim that must clear the board.
  const rim = p.tol + RIM + 0.2;
  let gap = laser ? 1 : Math.max(rim + 0.1, mount === 'corners' ? 2.6 : 0);
  // Screw columns need a fairly square corner to hold on to.
  const outR = laser ? 0 : screwed ? Math.min(p.radius, ear.r) : p.radius;
  const inR = Math.max(0, outR - wall);
  if (screwed) gap = Math.max(gap, (ear.inner + rim) / Math.SQRT2 - wall);
  if (!laser && inR > rim) gap = Math.max(gap, inR - (inR - rim) / Math.SQRT2);   // a round corner must not touch the board
  const room = { left: p.roomLeft, right: p.roomRight, front: p.roomFront, back: p.roomBack };
  const g = {};
  for (const s of SIDES) g[s] = (hasBoard ? Math.max(gap, over[s] + 0.5, { ties: [0, 4], cradle: [1.7, 2.2] }[mount]?.[+(s === 'front' || s === 'back')] ?? 0) : 0) + room[s];

  const X = p.l + g.left + g.right;
  const Y = p.w + g.front + g.back;
  const pcbZ = floor + p.under;            // underside of the board
  const pcbTop = pcbZ + p.t;
  const tallest = Math.max(p.top, ...ports.map((q) => q.z + q.h / 2));
  const H = hasBoard ? pcbTop + tallest + 1.5 + p.roomTop : floor + p.inside;   // where the lid starts

  let holes = [], rests = [];
  if (mount === 'posts') {
    if (Array.isArray(board.holes) && board.holes.length) {
      holes = board.holes.filter((_, i) => !board.covered?.includes(i));
      rests = board.holes.filter((_, i) => board.covered?.includes(i));      // the board only lies on these
    }
    else {
      const dx = (p.l - p.holeL) / 2, dy = (p.w - p.holeW) / 2;
      holes = [[dx, dy], [p.l - dx, dy], [p.l - dx, p.w - dy], [dx, p.w - dy]];
    }
  }
  return {
    board, hasBoard, laser, wall, floor, lidT, ports, mount, g, room, X, Y, H, pcbZ, pcbTop, bx: g.left, by: g.front, holes, rests, cradle: mount === 'cradle' ? plan(boardSpec(p), p) : null, ear, outR, inR,
    corners: screwed ? [[-wall, -wall], [X + wall, -wall], [X + wall, Y + wall], [-wall, Y + wall]] : [],
    faceW: { front: X, back: X, left: Y, right: Y, lid: X, floor: X },
    // Full size, with screw columns and wall tabs
    size: {
      x: X + 2 * (wall + Math.max(screwed ? ear.r : 0, !laser && p.tabs ? 14 : 0)),
      y: Y + 2 * (wall + (screwed ? ear.r : 0)), z: H + lidT
    },
    outer: { x: X + 2 * wall, y: Y + 2 * wall, z: H + lidT }
  };
}

/** Every opening as rectangles or circles on a face, in box coordinates (u along x or y, v up). */
export function openings(p, d = layout(p)) {
  const list = [];
  if (d.faces) for (const q of d.shapePorts) list.push({ face: q.face, u: q.u, v: q.v, w: q.w, h: q.h, shape: 'rect', from: 'port', far: q.far, over: q.over, label: q.label });
  else for (const q of d.ports) {
    const u = q.at + (q.side === 'left' || q.side === 'right' ? d.by : d.bx);
    list.push({ face: q.side, u, v: d.pcbTop + q.z, w: q.w, h: q.h, shape: 'rect', from: 'port', label: q.label });
  }
  p.cuts.forEach((c, i) => {
    const part = PARTS[c.part];
    const [u, v] = centre(c, d), to = frame(c), held = holderOf(p, c), extra = d.laser ? 0 : p.shrink;
    const room = part.fit ? 2 * (p.fit + extra) : part.snug ? 2 * extra : 0, clear = d.laser ? 'clear' : 'print';
    const add = (dx, dy, w, h, shape, screw) => {
      const [du, dv] = to(dx, dy);
      list.push({ face: c.face, u: u + du, v: v + dv, w: c.turn ? h : w, h: c.turn ? w : h, shape, screw, from: 'cut', index: i, label: part.name });
    };
    const w = held?.panel ? held.panel[0] + 2 * extra : c.w + room, h = held?.panel ? held.panel[1] + 2 * extra : c.h + room;
    if (held) for (const [x, y] of held.ears) add(x, y, SCREWS.M3[clear], SCREWS.M3[clear], 'round', 'holder');
    if (part.shape === 'pair') for (const s of [-1, 1]) add(s * part.gap / 2, 0, w, w, 'round');
    else if (part.shape === 'round') add(0, 0, w, w, 'round');
    else if (part.shape === 'rect') add(0, 0, w, h, 'rect');
    for (const [x, y, wide, high] of part.extra ?? []) add(x, y, wide + 2 * extra, high + 2 * extra, 'rect', 'extra');
    if (!held && c.hold !== 'none' && part.screw && (c.sx || c.sy)) {
      const [ox, oy] = part.shift || [0, 0], hole = SCREWS[c.screw][clear];
      if (part.one) add(0, -c.sy, hole, hole + (part.slot ?? 0), part.slot ? 'rect' : 'round', 'own');
      else for (const a of c.sx ? [-1, 1] : [0]) for (const b of c.sy ? [-1, 1] : [0]) add(ox + a * c.sx / 2, oy + b * c.sy / 2, hole, hole, 'round', 'own');
    }
  });
  if (d.mount === 'ties') {                                  // two pairs of slots beside the board
    for (const x of [0.25, 0.75]) for (const y of [d.by - 1.7, d.by + p.w + 1.7]) {
      list.push({ face: 'floor', u: d.bx + p.l * x, v: y, w: 4.5, h: 2, shape: 'rect', from: 'board', label: 'the zip ties' });
    }
  }
  if (d.laser && d.mount === 'posts') {
    const size = SCREWS[p.screw].clear + (d.board.slack ?? 0);
    for (const [x, y] of d.holes) list.push({ face: 'floor', u: d.bx + x, v: d.by + y, w: size, h: size, shape: 'round', from: 'board', label: 'the board screws' });
  }
  if (d.cradle) for (const [x, y] of d.cradle.ears) list.push({ face: 'floor', u: d.bx + p.l / 2 + x, v: d.by + p.w / 2 + y, w: SCREWS.M3.clear, h: SCREWS.M3.clear, shape: 'round', from: 'board', label: 'the board holder' });
  return list;
}

/** Centre of a component on its face, and which way "right" goes. x is measured from the middle, as seen from outside. */
function centre(c, d) {
  if (d.faces) { const { mid } = d.faces[c.face]; return [mid[0] + c.x, isFlat(c.face) ? mid[1] + c.z : c.z, 1]; }
  const flip = c.face === 'back' || c.face === 'left' ? -1 : 1;
  return [d.faceW[c.face] / 2 + flip * c.x, isFlat(c.face) ? d.Y / 2 + c.z : c.z, flip];
}

/**
 * Turns sizes measured on the component itself (right, up) into directions on its face.
 * A quarter turn goes to the left. Modules that are screwed down look into the box, the others look out.
 */
export function frame(c) {
  const s = mirrored(c) ? -1 : 1;
  return (x, y) => (c.turn ? [-s * y, x] : [s * x, y]);
}
export const mirrored = (c) => ['back', 'left', 'floor'].includes(c.face) !== (PARTS[c.part].shape === 'none');

/** Middle and size, on its face, of the space a component takes together with its holder, and how deep it is. */
export function footprint(p, c) {
  let { body: [w, h, depth], off: [x, y] = [0, 0] } = PARTS[c.part];
  const held = holderOf(p, c);
  depth += pushOf(held, c);
  if (held) {
    const mix = (a, wa, b, wb) => { const lo = Math.min(a - wa / 2, b - wb / 2), hi = Math.max(a + wa / 2, b + wb / 2); return [(lo + hi) / 2, hi - lo]; };
    [x, w] = mix(x, w, held.ox, held.size[0]);
    [y, h] = mix(y, h, held.oy, held.size[1]);
    depth = Math.ceil(Math.max(depth, held.depth));
  }
  const [ou, ov] = frame(c)(x, y);
  return { ou, ov, bw: c.turn ? h : w, bh: c.turn ? w : h, depth };
}

/** Where a component sits: its middle on the inner face of the panel, and whether it is turned or mirrored. */
export function seat(c, d) {
  const [u, v] = centre(c, d);
  const flat = isFlat(c.face), side = c.face === 'left' || c.face === 'right', flip = mirrored(c);
  if (d.faces) { const f = d.faces[c.face]; return { at: point(f, u, v), right: f.U.map((x) => (flip ? -x : x)), up: f.V }; }
  const n = { front: 0, back: d.Y, left: 0, right: d.X, lid: d.H, floor: d.floor }[c.face];
  const s = flip ? -1 : 1;
  return { at: flat ? [u, v, n] : side ? [n, u, v] : [u, n, v], right: side ? [0, s, 0] : [s, 0, 0], up: flat ? [0, 1, 0] : [0, 0, 1] };
}

/** The space each component takes inside the box: {index, face, min: [x, y, z], max: [x, y, z]}. */
export function bodies(p, d = layout(p)) {
  return p.cuts.map((c, index) => {
    const { ou, ov, bw, bh, depth } = footprint(p, c);
    const [cu, cv] = centre(c, d), u = cu + ou, v = cv + ov;
    const a = [u - bw / 2, u + bw / 2], b = [v - bh / 2, v + bh / 2];
    if (d.faces) {
      const f = d.faces[c.face], axes = [f.U, f.V, f.n];
      return { index, face: c.face, u: a, v: b, depth, box: { c: point(f, u, v, -depth / 2), ax: axes, h: [bw / 2, bh / 2, depth / 2] } };
    }
    const n = { front: [0, depth], back: [d.Y - depth, d.Y], left: [0, depth], right: [d.X - depth, d.X], lid: [d.H - depth, d.H], floor: [d.floor, d.floor + depth] }[c.face];
    const [x, y, z] = isFlat(c.face) ? [a, b, n] : c.face === 'left' || c.face === 'right' ? [n, a, b] : [a, n, b];
    return { index, face: c.face, u: a, v: b, depth, min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] };
  });
}
const hits = (a, b, room = 0) => (a.box || b.box ? boxesHit(asBox(a), asBox(b), room) : boxesTouch(a, b, room));
const asBox = (a) => a.box ?? { c: a.min.map((x, i) => (x + a.max[i]) / 2), ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: a.min.map((x, i) => (a.max[i] - x) / 2) };
const boxesTouch = (a, b, room) => [0, 1, 2].every((i) => a.min[i] < b.max[i] + room && a.max[i] > b.min[i] - room);
const boardSpace = (p, d) => ({ min: [d.bx, d.by, d.floor], max: [d.bx + p.l + (d.board.overhang?.right || 0), d.by + p.w, d.pcbTop + p.top] });
/** The screw columns inside a polygon, pyramid or merged box. */
const columns = (d) => (d.bosses ?? []).map(({ at: [x, y] }) => ({ min: [x - d.bossR, y - d.bossR, d.H - 14], max: [x + d.bossR, y + d.bossR, d.H] }));

/** The lowest place on a wall for a component. Behind a leaning wall, the back of a component hangs lower than its front. */
const lowest = (f, depth) => f.v0 + 1 + Math.max(0, depth * f.n[2]) / f.V[2];

/** What is wrong with the place of a component in a polygon, pyramid or merged box? */
function trouble(p, d, b) {
  const f = d.faces[b.face], flat = isFlat(b.face);
  if (!flat && b.v[0] < lowest(f, b.depth) - 0.01) return 'low';
  if (!flat && b.v[1] > f.v1 - 1) return 'high';
  if (!rectInside(f.poly, b.u, b.v, 0.9)) return 'edge';
  if (d.hasBoard && hits(b, boardSpace(p, d), 0.9)) return 'board';
  if (!boxInside(d, b.box)) return 'deep';
  return columns(d).some((c) => hits(b, c, 0.3)) ? 'column' : null;
}

/** Makes a polygon, pyramid or merged box larger where it helps the given wall. */
function growShape(p, d, face, by) {
  const f = d.faces[face], part = isFlat(face) ? 0 : face.charCodeAt(0) - 97;
  const more = (key, n) => { p[key] = Math.min(LIMITS[key][1], Math.ceil(p[key] + n)); };
  if (part) {                                                // an added rectangle: its sides are as long as it sticks out
    const side = face[1] === '1' || face[1] === '3', wide = side ? by / 4 : by, out = side ? by : by / 4;
    p.add = p.add.map((s, i) => (i === part - 1 ? { ...s, w: Math.min(ADD_LIMITS.w[1], s.w + (s.kind === 'box' ? wide : by)), out: Math.min(ADD_LIMITS.out[1], s.out + (s.kind === 'box' ? out : by / 2)) } : s));
  }
  else if (p.shape === 'polygon') more(d.hasBoard ? 'wide' : 'l', by);
  else {
    const free = (a, b) => (d.ports.some((q) => q.side === a) ? b : a), sideways = Math.abs(f.n[0]) < 0.5;
    if (d.hasBoard && !isFlat(face)) {                       // and more room between this wall and the board
      const key = sideways ? (f.n[1] < 0 ? 'roomFront' : 'roomBack') : f.n[0] < 0 ? 'roomLeft' : 'roomRight';
      if (!d.ports.some((q) => q.side === key.slice(4).toLowerCase())) more(key, by / 3);
    }
    if (!isFlat(face) && sideways || isFlat(face) && d.X < d.Y) d.hasBoard ? more({ left: 'roomLeft', right: 'roomRight' }[free('right', 'left')], by) : more('l', by);
    else d.hasBoard ? more({ back: 'roomBack', front: 'roomFront' }[free('back', 'front')], by) : more('w', by);
  }
}

function makeRoomShape(p) {
  p = { ...p };
  for (let turn = 0; turn < 60; turn++) {
    const d = layout(p), tall = d.hasBoard ? 'roomTop' : 'inside';
    const taller = (by) => { p[tall] = Math.min(LIMITS[tall][1], Math.ceil(p[tall] + by)); };
    const bad = bodies(p, d).map((b) => [b, trouble(p, d, b)]).find(([, t]) => t);
    if (!bad) break;
    const [b, what] = bad, f = d.faces[b.face];
    if (what === 'low') p.cuts = p.cuts.map((c, i) => (i === b.index ? { ...c, z: Math.ceil((c.z + lowest(f, b.depth) - b.v[0]) * 2) / 2 } : c));
    else if (what === 'high') taller(b.v[1] - f.v1 + 1.1);
    else if (b.face === 'lid' && what === 'board') taller(b.depth + 1 - (d.H - d.pcbTop - p.top));
    else if (isFlat(b.face) && b.depth > d.inH - 1) taller(b.depth + 1 - d.inH);
    else if (what === 'board' && b.face[0] === 'a' && p.shape === 'box' && !isFlat(b.face)) {   // more room between this wall and the board
      const s = ['roomLeft', 'roomRight', 'roomFront', 'roomBack'][Math.abs(f.n[0]) > 0.5 ? +(f.n[0] > 0) : 2 + +(f.n[1] > 0)];
      p[s] = Math.min(LIMITS[s][1], p[s] + 2);
    } else growShape(p, d, b.face, 3);
  }
  return p;
}

/** Makes the box bigger where components would hit the board or not fit their face. */
export function makeRoom(p) {
  if (!isPlain(p)) return makeRoomShape(p);
  p = { ...p };
  for (let turn = 0; turn < 60; turn++) {
    const d = layout(p);
    // Grow on a side without ports, so cables still reach.
    const free = (a, b) => (d.ports.some((q) => q.side === a) ? b : a);
    const grow = (side, by) => {
      const key = 'room' + side[0].toUpperCase() + side.slice(1);
      if (d.hasBoard) p[key] = Math.min(LIMITS[key][1], Math.ceil(p[key] + by));
      else { const k = side === 'left' || side === 'right' ? 'l' : 'w'; p[k] = Math.min(300, Math.ceil(p[k] + by)); }
    };
    const taller = (by) => { const k = d.hasBoard ? 'roomTop' : 'inside'; p[k] = Math.min(LIMITS[k][1], Math.ceil(p[k] + by)); };
    let done = true;
    for (const b of bodies(p, d)) {
      const lenOver = Math.max(1 - b.u[0], b.u[1] - d.faceW[b.face] + 1);
      const flat = isFlat(b.face);
      const highOver = flat ? Math.max(1 - b.v[0], b.v[1] - d.Y + 1) : b.v[1] - d.H + 1;
      if (!flat && b.v[0] < d.floor + 1) {           // too low on the wall: lift it
        p.cuts = p.cuts.map((c, i) => (i === b.index ? { ...c, z: Math.ceil((c.z + d.floor + 1 - b.v[0]) * 2) / 2 } : c));
        done = false;
        break;
      }
      // A deep component must not reach the panel on the other side
      const deep = b.depth + 1 - ({ left: d.X, right: d.X, front: d.Y, back: d.Y }[b.face] ?? d.H - d.floor);
      if (deep > 0) { if (flat) taller(deep); else grow(b.face === 'left' || b.face === 'right' ? free('right', 'left') : free('back', 'front'), deep); done = false; break; }
      if (lenOver > 0) { grow(b.face === 'left' || b.face === 'right' ? free('back', 'front') : free('right', 'left'), 2 * lenOver); done = false; break; }
      if (highOver > 0) { if (flat) grow(free('back', 'front'), 2 * highOver); else taller(highOver); done = false; break; }
      if (d.hasBoard && hits(b, boardSpace(p, d), 0.9)) {
        if (b.face === 'lid') taller(b.depth + 1 - (d.H - d.pcbTop - p.top));
        else if (b.face === 'floor') grow(free('back', 'front'), p.w + 1 - Math.min(p.w, b.min[1] - d.by));
        else grow(b.face, b.depth + 1 - (b.face === 'right' ? d.X - boardSpace(p, d).max[0] : d.g[b.face]));
        done = false;
        break;
      }
    }
    if (done) break;
  }
  return p;
}

/**
 * Adds a component in the nearest free place on a face, making the box bigger if needed. A small wall can be too
 * narrow for a printed holder: then the component goes in without one.
 */
export function place(p, part, face, wantX = 0, extra = {}) {
  const size = (r) => { const s = layout(r).size; return s.x * s.y * s.z; };
  if (PARTS[part].one && extra.turn === undefined && !isFlat(face)) {              // these are long: they may lie sideways on a wall
    return [false, true].map((turn) => place(p, part, face, wantX, { ...extra, turn })).reduce((a, b) => (size(b) < size(a) - 1 ? b : a));
  }
  const q = placeOne(p, part, face, wantX, extra);
  if (extra.hold || asNew(part, face).hold !== 'printed') return q;
  const wrong = (r) => check(r, Infinity).some((m) => m.level === 'bad' || m.fix);
  if (!wrong(q)) return q;
  const bare = placeOne(p, part, face, wantX, { ...extra, hold: holdChoices(part).find(([v]) => v !== 'printed')[0] });
  return wrong(bare) ? q : bare;
}

function placeOne(p, part, face, wantX, extra) {
  if (!isPlain(p)) return placeShape(p, part, face, wantX, extra);
  // First look for a place where nothing collides inside the box. If there is none, only the face has to be free.
  const tries = [tryPlace(p, part, face, wantX, extra, true, 14)];
  if (isFlat(face)) {                               // or make the box tall enough for lid and floor parts above each other
    const d = layout(p), other = Math.max(0, ...bodies(p, d).filter((b) => isFlat(b.face) && b.face !== face).map((b) => b.depth));
    const more = Math.ceil(other + footprint(p, asNew(part, face, extra)).depth + 1 - (d.H - d.floor));
    if (other && more > 0) { const k = d.hasBoard ? 'roomTop' : 'inside'; tries.push(tryPlace(clean({ ...p, [k]: p[k] + more }), part, face, wantX, extra, true, 14)); }
  }
  // Something on the lid and something on a wall may need more height to pass each other
  const high = layout(p).hasBoard ? 'roomTop' : 'inside';
  for (let more = 6; !tries.some(Boolean) && more <= 48; more += 6) tries.push(tryPlace(clean({ ...p, [high]: p[high] + more }), part, face, wantX, extra, true, 4));
  const cost = (q) => { const s = layout(q).size; return s.x * s.y * s.z; };
  return tries.filter(Boolean).sort((a, b) => cost(a) - cost(b))[0] || tryPlace(p, part, face, wantX, extra, false, 40);
}

/** A component as it is added to a design: held by its own holes, or with a printed holder if it has none. */
function asNew(part, face, extra = {}, x = 0) {
  const { w, h, sx = 0, sy = 0 } = PARTS[part];
  return { w, h, sx, sy, ...(holdFirst(part) ? { hold: holdFirst(part) } : {}), ...extra, part, face, x, z: 0 };
}

function tryPlace(p, part, face, wantX, extra, strict, turns) {
  const cut = asNew(part, face, extra, wantX);
  const { ou, ov, bw, bh } = footprint(p, cut);
  p = { ...p };
  for (let turn = 0; turn < turns; turn++) {
    const d = layout(p), len = d.faceW[face], flat = isFlat(face);
    const others = [...bodies(p, d).map((b) => ({ ...b, pad: 1.5 })),
      ...d.ports.filter((q) => q.side === face).map((q) => { const u = q.at + (face === 'left' || face === 'right' ? d.by : d.bx), v = d.pcbTop + q.z; return { face, u: [u - q.w / 2, u + q.w / 2], v: [v - q.h / 2, v + q.h / 2], pad: 1.5 }; })
    ].filter((b) => b.face === face);
    if (face === 'floor') others.push(...openings({ ...p, cuts: [] }, d).filter((o) => o.face === 'floor').map((o) => ({ u: [o.u - o.w / 2, o.u + o.w / 2], v: [o.v - o.h / 2, o.v + o.h / 2], pad: 1.5 })));
    if (flat && face === 'floor' && d.hasBoard) others.push({ u: [d.bx, boardSpace(p, d).max[0]], v: [d.by, d.by + p.w], pad: 3 });
    // USB plugs sit level with the board. Everything else starts in the middle of the face.
    const z0 = flat ? 0 : part.includes('usb') && d.hasBoard ? d.pcbTop + 1.6 : Math.max((d.floor + d.H) / 2, d.floor + 1 + bh / 2 - ov);
    const rows = flat ? [0, ...Array.from({ length: 60 }, (_, i) => (i % 2 ? -1 : 1) * 2.5 * (1 + (i >> 1)))].map((n) => Math.round((n - ov) * 10) / 10) : [0];
    const flip = face === 'back' || face === 'left' ? -1 : 1;
    for (const dz of rows) for (let step = 0; step <= 2 * len; step++) {
      const x = wantX + (step % 2 ? 1 : -1) * Math.ceil(step / 2);
      const u = len / 2 + flip * x + ou, v = (flat ? d.Y / 2 + dz : z0) + ov;
      if (u - bw / 2 < 1 || u + bw / 2 > len - 1 || (flat && (v - bh / 2 < 1 || v + bh / 2 > d.Y - 1))) continue;
      if (others.some((b) => u - bw / 2 < b.u[1] + b.pad && u + bw / 2 > b.u[0] - b.pad && v - bh / 2 < b.v[1] + b.pad && v + bh / 2 > b.v[0] - b.pad)) continue;
      const z = Math.round((flat ? dz : z0) * 10) / 10;
      const next = clean(makeRoom({ ...p, cuts: [...p.cuts, { ...cut, x, z }] }));
      if (!strict) return next;
      const all = bodies(next), mine = all.pop();
      if (!all.some((b) => hits(b, mine))) return next;
    }
    // No free place: make the face longer (or deeper, for the floor) and look again.
    const wide = d.ports.some((q) => q.side === 'right') ? 'left' : 'right';
    const side = flat ? (bw + 2 > d.X ? wide : bh + 2 > d.Y || face === 'floor' ? 'back' : wide) : face === 'left' || face === 'right' ? 'back' : wide;
    if (!d.hasBoard) p[side === 'back' ? 'w' : 'l'] += 5;
    else p['room' + side[0].toUpperCase() + side.slice(1)] += 5;
  }
  return strict ? null : clean({ ...p, cuts: [...p.cuts, cut] });
}

/** The same as place(), for polygons, pyramids and merged boxes. */
function placeShape(p, part, face, wantX, extra) {
  // On a wall the component can go beside the board or above it. Take what gives the smaller box.
  const tries = [searchFace(p, part, face, wantX, extra, false)];
  if (p.board !== 'none' && !isFlat(face)) tries.push(searchFace(p, part, face, wantX, extra, true));
  const cost = (t) => { const s = layout(t.p).size; return s.x * s.y * s.z * (t.clear ? 1 : 100); };
  const found = tries.filter(Boolean).sort((a, b) => cost(a) - cost(b))[0];
  return found?.p ?? clean({ ...p, cuts: [...p.cuts, { ...asNew(part, face, extra, wantX), z: isFlat(face) ? 0 : 20 }] });
}

function searchFace(p, part, face, wantX, extra, above) {
  const cut = asNew(part, face, extra, wantX);
  const { ou, ov, bw, bh, depth } = footprint(p, cut), flat = isFlat(face);
  const half = (n) => Math.round(n * 2) / 2;
  let q = { ...p, cuts: [...p.cuts] }, spare = null;
  for (let turn = 0; turn < 30; turn++) {
    const d = layout(q), f = d.faces[face];
    if (!f) break;
    const others = [...bodies(q, d).filter((b) => b.face === face).map((b) => ({ ...b, pad: 1.5 })),
      ...d.shapePorts.filter((o) => o.face === face).map((o) => ({ u: [o.u - o.w / 2, o.u + o.w / 2], v: [o.v - o.h / 2, o.v + o.h / 2], pad: 1.5 }))];
    if (face === 'floor' && d.hasBoard) { const { min, max } = boardSpace(q, d); others.push({ u: [min[0], max[0]], v: [min[1], max[1]], pad: 3 }); }
    const z0 = flat ? 0 : above ? f.v0 + (d.pcbTop + p.top - d.floor + 1.2 + Math.max(0, depth * f.n[2])) / f.V[2] + bh / 2 - ov : part.includes('usb') && d.hasBoard ? d.pcbTop + 1.6 : Math.max((f.v0 + f.v1) / 2, lowest(f, depth) + 0.3 + bh / 2 - ov);
    const span = Math.max(...f.poly.map((c) => c[0])) - Math.min(...f.poly.map((c) => c[0])), deepSpan = flat ? d.Y : 0;
    const taken = bodies(q, d), rows = flat ? Array.from({ length: Math.min(60, Math.ceil(deepSpan / 2.5)) }, (_, i) => half((i % 2 ? -1 : 1) * 2.5 * Math.ceil(i / 2) - ov)) : [half(z0)];
    let tries = 0;
    search: for (const z of rows) for (let step = 0; step <= 2 * span; step += flat ? 3 : 1) {
      const x = half(wantX + (step % 2 ? 1 : -1) * Math.ceil(step / 2));
      const u = f.mid[0] + x + ou, v = (flat ? f.mid[1] : 0) + z + ov, a = [u - bw / 2, u + bw / 2], b = [v - bh / 2, v + bh / 2];
      const checkV = flat ? b : b.map((h) => Math.max(f.v0 + 1, Math.min(f.v1 - 1, h)));    // too tall is solved by a taller box
      if (!rectInside(f.poly, a, checkV, 0.9)) continue;
      if (others.some((o) => a[0] < o.u[1] + o.pad && a[1] > o.u[0] - o.pad && b[0] < o.v[1] + o.pad && b[1] > o.v[0] - o.pad)) continue;
      // Skip places that a larger box cannot save. A lid can still move up, away from the board.
      const mineNow = bodies({ ...q, cuts: [{ ...cut, x, z: flat ? z : z + Math.max(0, lowest(f, depth) - b[0]) }] }, d)[0];
      if (face !== 'lid' && d.hasBoard && hits(mineNow, boardSpace(q, d), 0.9)) continue;
      if (columns(d).some((c) => hits(mineNow, c, 0.3)) || (tries < 4 && taken.some((o) => hits(o, mineNow)))) continue;
      if (++tries > 6) break search;
      const next = clean(makeRoomShape({ ...q, cuts: [...q.cuts, { ...cut, x, z }] })), e = layout(next);
      const all = bodies(next, e), mine = all.at(-1);
      if (all.some((o) => trouble(next, e, o))) continue;
      if (!all.slice(0, -1).some((o) => hits(o, mine))) return { p: next, clear: true };
      spare ??= { p: next };
    }
    const before = JSON.stringify(q);
    growShape(q, d, face, 6);
    if (JSON.stringify(q) === before) break;               // as large as it may be
  }
  return spare;
}

/** A complete starting design. Keeps the maker's own machine settings from `current`. */
export function example(id, current = {}) {
  const e = EXAMPLES[id];
  const machine = Object.fromEntries(['method', 'sheet', 'play', 'kerf', 'fit', 'shrink', 'sheetW', 'sheetH', 'labels', 'copies', 'gap'].filter((k) => k in current).map((k) => [k, current[k]]));
  let p = clean({ ...boardSettings(e.board), ...machine, ...e.shape, name: id });
  for (const [part, face, x, turn = false] of e.add) p = place(p, part, face, x, { turn });
  return { ...(suggest(p) ?? p) };
}

export const NO_ROOM = { wide: 0, roomLeft: 0, roomRight: 0, roomFront: 0, roomBack: 0, roomTop: 0 };

/**
 * The smallest box found that holds this board and these components on the same faces.
 * Returns the whole design, with the components moved if that saves space. Extra room is not kept.
 */
export function suggest(p, turns = 4) {
  const start = clean({ ...p, ...NO_ROOM, ...(p.board === 'none' && !p.add.length ? { l: 20, w: 20, inside: 12 } : {}) });
  const cost = (q) => { const o = layout(q).size; return Math.round(o.x * o.y * o.z / 100); };
  const good = (q) => q.cuts.length === p.cuts.length && !check(q, Infinity).some((m) => m.level === 'bad' || m.fix || m.crash);
  const list = [clean(makeRoom(start))];                                  // everything stays where it is
  const area = (i) => { const { bw, bh } = footprint(p, p.cuts[i]); return bw * bh; };
  const order = p.cuts.map((_, i) => i);
  for (const queue of [order, [...order].sort((a, b) => area(b) - area(a))]) {
    let q = { ...start, cuts: [] };
    for (const i of queue) q = place(q, p.cuts[i].part, p.cuts[i].face, p.cuts[i].x, p.cuts[i]);
    list.push({ ...q, cuts: order.map((i) => q.cuts[queue.indexOf(i)]) });
  }
  const fits = list.filter(good);
  if (!fits.length) return null;
  const best = fits.reduce((a, b) => (cost(b) < cost(a) * 0.98 ? b : a));
  // A new order can open up a smaller box, so look again from there
  return turns > 1 && cost(best) < cost(p) * 0.98 ? suggest(best, turns - 1) ?? best : best;
}

export function ventSlots(p, d, holes) {
  if (d.faces) return shapeVents(p, d, holes);
  const slots = [];
  const clear = (face, u, v, w, h) => holes.every((o) => o.face !== face ||
    Math.abs(o.u - u) > (o.w + w) / 2 + 2 || Math.abs(o.v - v) > (o.h + h) / 2 + 2);
  const add = (face, len, v, h) => {
    const usable = len - 16;
    const n = Math.min(24, Math.floor(usable / 5));
    for (let i = 0; i < n; i++) {
      const u = len / 2 + (i - (n - 1) / 2) * 5;
      if (clear(face, u, v, 2, h)) slots.push({ face, u, v, w: 2, h, shape: 'rect' });
    }
  };
  if ((p.vents === 'lid' || p.vents === 'both') && d.Y > 20) add('lid', d.X, d.Y / 2, Math.min(40, d.Y - 14));
  if (p.vents === 'sides' || p.vents === 'both') {
    const h = Math.min(20, d.H - d.floor - 12);
    if (h >= 4) for (const f of ['front', 'back']) add(f, d.X, d.floor + 4 + h / 2, h);
  }
  return slots;
}

function shapeVents(p, d, holes) {
  const slots = [];
  const row = (f, vmid, high) => {
    const [u0, u1] = [Math.min(...f.poly.map((c) => c[0])), Math.max(...f.poly.map((c) => c[0]))], n = Math.min(24, Math.floor((u1 - u0 - 16) / 5));
    for (let i = 0; i < n; i++) {
      const u = (u0 + u1) / 2 + (i - (n - 1) / 2) * 5;
      for (let h = high; h >= 4; h -= 2) {                  // shorter slots where the lid gets narrow
        if (!rectInside(f.poly, [u - 1, u + 1], [vmid - h / 2, vmid + h / 2], 6)) continue;
        if (f.id === 'lid' && d.bosses.some((b) => Math.abs(b.at[0] - u) < d.bossR + 3 && Math.abs(b.at[1] - vmid) < h / 2 + d.bossR + 2)) continue;
        if (holes.every((o) => o.face !== f.id || Math.abs(o.u - u) > (o.w + 2) / 2 + 2 || Math.abs(o.v - vmid) > (o.h + h) / 2 + 2)) slots.push({ face: f.id, u, v: vmid, w: 2, h, shape: 'rect' });
        break;
      }
    }
  };
  if (p.vents === 'lid' || p.vents === 'both') row(d.faces.lid, d.faces.lid.mid[1], 40);
  if (p.vents === 'sides' || p.vents === 'both') for (const f of d.walls) { const h = Math.min(20, f.v1 - f.v0 - 14); if (h >= 4) row(f, f.v0 + 7 + h / 2, h); }
  return slots;
}

function checkShape(p, bed) {
  const d = layout(p), out = [], holes = openings(p, d);
  const where = (label, face) => `${label} (${d.faces[face].name.toLowerCase()})`;
  const edge = d.laser ? 1 : 0.5;
  for (const o of holes.filter((h) => h.from === 'cut')) {
    if (!rectInside(d.faces[o.face].poly, [o.u - o.w / 2, o.u + o.w / 2], [o.v - o.h / 2, o.v + o.h / 2], edge)) {
      out.push({ level: 'bad', cut: o.index, text: `${where(o.label, o.face)} runs off its face. Move it or make the box bigger.` });
    }
    for (const q of holes) {
      if (q === o || q.face !== o.face || (q.from === 'cut' && q.index <= o.index)) continue;
      if (Math.abs(q.u - o.u) < (q.w + o.w) / 2 + 1 && Math.abs(q.v - o.v) < (q.h + o.h) / 2 + 1) out.push({ level: 'warn', cut: o.index, text: `${where(o.label, o.face)} touches the opening for ${q.label}.` });
    }
  }
  const taken = bodies(p, d);
  for (const b of taken) {
    const name = where(PARTS[p.cuts[b.index].part].name, b.face), what = trouble(p, d, b);
    if (what === 'board') out.push({ level: 'bad', fix: true, text: `${name} hits the board. It needs ${b.depth} mm behind the panel.` });
    else if (what === 'column') out.push({ level: 'warn', fix: true, text: `${name} hits a screw column in the corner. Move it, or use a snap lid.` });
    else if (what) out.push({ level: 'warn', fix: true, text: `${name} is too big for the space there.` });
    for (const c of taken) if (c.index > b.index && hits(b, c)) out.push({ level: 'warn', crash: true, text: `${name} and ${PARTS[p.cuts[c.index].part].name} take the same space inside.` });
  }
  if (d.lost.length) out.push({ level: 'warn', text: `${d.lost.join(' and ')}: no wall in front of this connector. Use a plain box, or add a panel connector to a wall.` });
  for (const q of d.shapePorts) if (q.far - q.over > 6) out.push({ level: 'warn', text: `${q.label} is ${Math.round(q.far - q.over)} mm behind the wall. A cable may not reach it.` });
  if (d.roofH) {
    if (holes.some((h) => h.face === 'lid') || p.vents === 'lid' || p.vents === 'both') out.push({ level: 'bad', text: 'The roof covers everything on the lid. Move those parts to a wall, or remove the roof.' });
    if (d.bosses.length) out.push({ level: 'warn', text: 'The roof covers the lid screws. Choose the snap lid, or do not glue the roof on.' });
  }
  const small = Math.min(...d.topPoly.map((a, i) => { const b = d.topPoly[(i + 1) % d.topPoly.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]); }));
  if (small < 12) out.push({ level: small < 5 * d.floor && d.laser ? 'bad' : 'warn', text: `The shortest wall is ${Math.round(small)} mm wide at the top. That is too small for good joints. Use fewer sides, less slope or a bigger box.` });
  if (d.cradle && p.under < 5.5) out.push({ level: 'bad', text: 'The printed holder and its nuts need at least 6 mm below the board.' });
  if (d.mount === 'posts' && d.board.hole && SCREWS[p.screw].size > d.board.hole + 0.05) out.push({ level: 'bad', text: `${p.screw} screws do not go through the ${d.board.hole} mm holes of this board. Choose a smaller board screw.` });
  if (!d.laser && Math.max(d.size.x, d.size.y, d.size.z) > bed) out.push({ level: 'warn', text: `The box is longer than ${bed} mm. Check that it fits your printer.` });
  return [...new Map(out.map((m) => [m.text, m])).values()];
}

/** Messages about problems in the design. level: 'bad' (will not work) or 'warn'. */
export function check(p, bed = 220) {
  if (!isPlain(p)) return checkShape(p, bed);
  const d = layout(p);
  const out = [];
  const holes = openings(p, d);
  const where = (o) => `${o.label} (${isFlat(o.face) ? o.face : o.face + ' wall'})`;
  for (const o of holes.filter((h) => h.from === 'cut')) {
    const [lo, hi] = isFlat(o.face) ? [0, d.Y] : [d.floor, d.H];
    const pad = d.laser ? 1 : 0.5;
    if (o.u - o.w / 2 < pad || o.u + o.w / 2 > d.faceW[o.face] - pad || o.v - o.h / 2 < lo + pad || o.v + o.h / 2 > hi - pad) {
      out.push({ level: 'bad', cut: o.index, text: `${where(o)} runs off its face. Move it or make the box bigger.` });
    }
    for (const q of holes) {
      if (q === o || q.face !== o.face || (q.from === 'cut' && q.index <= o.index)) continue;
      if (Math.abs(q.u - o.u) < (q.w + o.w) / 2 + 1 && Math.abs(q.v - o.v) < (q.h + o.h) / 2 + 1) {
        out.push({ level: 'warn', cut: o.index, text: `${where(o)} touches the opening for ${q.label}.` });
      }
    }
  }
  const taken = bodies(p, d);
  for (const b of taken) {
    const o = { label: PARTS[p.cuts[b.index].part].name, face: b.face };
    if (d.hasBoard && hits(b, boardSpace(p, d))) out.push({ level: 'bad', fix: true, text: `${where(o)} hits the board. It needs ${b.depth} mm behind the panel.` });
    else if (b.min[0] < 0 || b.min[1] < 0 || b.max[0] > d.X || b.max[1] > d.Y || b.max[2] > d.H || b.min[2] < d.floor) {
      out.push({ level: 'warn', fix: true, text: `${where(o)} is too big for the space inside.` });
    }
    for (const c of taken) if (c.index > b.index && hits(b, c)) {
      out.push({ level: 'warn', crash: true, text: `${where(o)} and ${PARTS[p.cuts[c.index].part].name} take the same space inside.` });
    }
  }
  for (const s of SIDES) {
    if (d.room[s] > 0 && d.ports.some((q) => q.side === s)) {
      out.push({ level: 'warn', text: `Extra room on the ${s} moves the ports ${d.room[s]} mm further from the wall. A cable may not reach.` });
    }
  }
  if (d.holes.length && p.board === 'custom' && (p.holeL > p.l - 3 || p.holeW > p.w - 3)) {
    out.push({ level: 'bad', text: 'The hole spacing is wider than the board.' });
  }
  if (d.cradle && p.under < 5.5) out.push({ level: 'bad', text: 'The printed holder and its nuts need at least 6 mm below the board.' });
  if (d.mount === 'posts' && d.board.hole && SCREWS[p.screw].size > d.board.hole + 0.05) {
    out.push({ level: 'bad', text: `${p.screw} screws do not go through the ${d.board.hole} mm holes of this board. Choose a smaller board screw.` });
  }
  if (!d.laser && Math.max(d.size.x, d.size.y) > bed) out.push({ level: 'warn', text: `The box is longer than ${bed} mm. Check that it fits your printer.` });
  return [...new Map(out.map((m) => [m.text, m])).values()];
}

/** Builds the two parts. Returns meshes plus volumes in mm3. `wasm` is a loaded Manifold module. */
export function build(wasm, p) {
  const { Manifold, CrossSection } = wasm;
  p = { ...p, method: 'print' };
  const d = layout(p);
  const bin = [];
  const k = (o) => { bin.push(o); return o; };            // remember, so memory can be freed
  const SEG = 48;

  const rect2 = (x, y, w, h, r = 0) => {
    r = Math.min(r, w / 2 - 0.01, h / 2 - 0.01);
    if (r <= 0.05) return k(k(CrossSection.square([w, h])).translate([x, y]));
    return k(k(k(CrossSection.square([w - 2 * r, h - 2 * r])).offset(r, 'Round', 2, SEG)).translate([x + r, y + r]));
  };
  const circle2 = (x, y, r) => k(k(CrossSection.circle(r, SEG)).translate([x, y]));
  const up = (shape, z0, z1) => k(k(shape.extrude(z1 - z0)).translate([0, 0, z0]));
  const box = (x0, y0, z0, x1, y1, z1) => k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const cyl = (x, y, z0, z1, r) => up(circle2(x, y, r), z0, z1);
  const join = (list) => k(Manifold.union(list));
  const cut = (a, list) => (list.length ? k(a.subtract(join(list))) : a);

  // A hole through a face: a flat shape, pushed from depth a to depth b along the face's normal.
  const through = (o, a, b) => {
    const shape = o.shape === 'round' ? circle2(o.u, o.v, o.w / 2)
      : rect2(o.u - o.w / 2, o.v - o.h / 2, o.w, o.h, Math.min(1, o.w / 2.1, o.h / 2.1));
    const solid = up(shape, a, b);
    if (isFlat(o.face)) return solid;
    if (d.faces) { const { U, V, n, o: at } = d.faces[o.face]; return k(solid.transform([...U, 0, ...V, 0, ...n, 0, ...at, 1])); }
    return o.face === 'left' || o.face === 'right'
      ? k(solid.transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]))    // (u, v, n) -> y, z, x
      : k(solid.transform([1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1]));   // (u, v, n) -> x, z, y
  };
  const OUT = p.wall + 12;                                  // clears the outer wall and the corner columns
  const depth = (face, inside) => (d.faces ? [-inside, OUT] : {
    left: [-OUT, inside], right: [d.X - inside, d.X + OUT], front: [-OUT, inside], back: [d.Y - inside, d.Y + OUT]
  }[face]);

  // Outlines, seen from above. For the other shapes: where the lid sits.
  const flat2 = (pts, r = 0) => {
    const shape = k(CrossSection.ofPolygons([pts], 'NonZero'));
    return r > 0.05 ? k(k(shape.offset(-r, 'Miter', 4)).offset(r, 'Round', 2, SEG)) : shape;
  };
  const straight = d.faces && d.taper === 1;
  const round = straight ? Math.min(p.radius, 0.25 * Math.min(...d.walls.map((f) => f.len))) : 0;
  const roundIn = Math.max(0, round - p.wall);
  let outline = d.faces ? flat2(outlineAt(d, d.H, d.offs), round) : rect2(-p.wall, -p.wall, d.outer.x, d.outer.y, d.outR);
  let cavity = d.faces ? flat2(d.topPoly, roundIn) : rect2(0, 0, d.X, d.Y, d.inR);
  if (d.faces) for (const { corner, at } of d.bosses) cavity = k(cavity.subtract(k(CrossSection.hull([circle2(...at, d.bossR), circle2(...d.topPoly[corner], 0.5)]))));
  else for (const [x, y] of d.corners) {
    outline = k(outline.add(circle2(x, y, d.ear.r)));
    cavity = k(cavity.subtract(circle2(x, y, d.ear.inner)));
  }

  // Holes that go through walls. Board ports start at the board edge so they also clear the lid's rim.
  const holes = openings(p, d);
  const wallCuts = [];
  for (const o of holes.filter((h) => !isFlat(h.face))) {
    const inside = o.from === 'port' ? (o.far ?? d.g[o.face]) - 0.05 : 3;
    wallCuts.push(through(o, ...depth(o.face, inside)));
  }
  const vents = ventSlots(p, d, holes);
  for (const o of vents.filter((v) => v.face !== 'lid')) wallCuts.push(through(o, ...depth(o.face, 0.3)));

  // Screw holes for modules on the floor
  const floorCuts = holes.filter((h) => h.face === 'floor').map((o) => through(o, -1, p.floor + 1));

  // ---- Box ----
  const solids = [];
  const drills = [...wallCuts, ...floorCuts];
  if (d.faces) solids.push(...shapeShell());
  else solids.push(k(up(outline, 0, d.H).subtract(up(cavity, p.floor, d.H + 1))));
  if (p.tabs && d.faces) shapeTabs();
  else if (p.tabs) {
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -p.wall - 14 : d.X + p.wall - 1;
      solids.push(up(rect2(x0, d.Y / 2 - 9, 15, 18, 4), 0, 3));
      drills.push(cyl(s < 0 ? x0 + 6 : x0 + 9, d.Y / 2, -1, 4, 2.25));
    }
  }
  for (const [x, y] of d.corners) drills.push(cyl(x, y, Math.max(p.floor, d.H - 14), d.H + 1, d.ear.bore / 2));

  if (d.mount === 'posts') {
    const pilot = SCREWS[p.screw].pilot;
    for (const [hx, hy] of d.holes) {
      const x = d.bx + hx, y = d.by + hy;
      solids.push(cyl(x, y, p.floor - 0.1, d.pcbZ, pilot / 2 + 1.7));
      drills.push(cyl(x, y, p.floor, d.pcbZ + 1, pilot / 2));
    }
    for (const [x, y] of d.rests) solids.push(cyl(d.bx + x, d.by + y, p.floor - 0.1, d.pcbZ, pilot / 2 + 1.7));
  }
  if (d.mount === 'corners') solids.push(...cornerPosts(wasm, k, { x: d.bx, y: d.by, l: p.l, w: p.w, from: p.floor - 0.1, z: d.pcbZ, t: p.t, along: gripOf(p) }));

  /** Straight or leaning walls, with screw columns that hang under the lid and need no support. */
  function shapeShell() {
    const slab = (z0, z1, by, r) => (straight ? up(flat2(outlineAt(d, d.H, by), r), z0, z1)
      : k(Manifold.hull([z0, z1].flatMap((z) => outlineAt(d, z, by).map((q) => [...q, z])))));
    const outside = slab(0, d.H, d.offs, round);
    const shell = k(outside.subtract(slab(p.floor, d.H + 1, 0, roundIn)));
    const posts = d.bosses.map(({ corner, at: [x, y], reach }) => {
      const z = Math.max(p.floor, d.H - 12), low = Math.max(p.floor - 0.1, z - 2 * reach);
      const [fx, fy] = offsetPoly(outlineAt(d, low), 0.3)[corner];
      return k(k(Manifold.hull([cyl(x, y, z, d.H, d.bossR), cyl(fx, fy, low, low + 0.2, 0.4)])).intersect(outside));
    });
    return [shell, ...posts];
  }

  function shapeTabs() {
    for (const dir of [[-1, 0], [1, 0]]) {
      const f = d.faces[wallTowards(d, dir)], n = unit2(f.n), out = p.wall / Math.hypot(f.n[0], f.n[1]);
      const o = point(f, f.len / 2, p.floor), turn = [f.U[0], f.U[1], 0, 0, n[0], n[1], 0, 0, 0, 0, 1, 0, o[0], o[1], 0, 1];
      solids.push(k(up(rect2(-9, out - 1, 18, 15, 4), 0, 3).transform(turn)));
      drills.push(k(cyl(0, out + 8, -1, 4, 2.25).transform(turn)));
    }
  }

  // ---- Lid ----
  const rimDepth = p.close === 'snap' ? 5 : 2;
  const rimOut = k(cavity.offset(-p.tol, 'Round', 2, SEG));
  const rimIn = k(cavity.offset(-p.tol - RIM, 'Round', 2, SEG));
  let lid = up(outline, d.H, d.H + p.lid);
  const rim = k(up(rimOut, d.H - rimDepth, d.H + 0.1).subtract(up(rimIn, d.H - rimDepth - 1, d.H + 0.1)));
  // Cut the rim where connectors or wall parts pass, but never the lid plate itself.
  const lidParts = [lid, cut(rim, wallCuts)];
  if (p.close === 'snap') {
    const z = d.H - 3;
    const ridge = (grow) => {                               // one ridge in the middle of each wall
      if (d.faces) return shapeRidge(grow);
      const r = 0.6 + grow, list = [];
      const tri = (n, s) => k(CrossSection.ofPolygons([[[n - s, z - r - 0.4], [n + s * r, z], [n - s, z + r + 0.4]]], 'NonZero'));
      const runX = d.X * 0.4 + grow * 4, runY = d.Y * 0.4 + grow * 4;
      const o = grow ? 0 : p.tol;                           // ridge starts on the rim, groove on the wall
      for (const [n, s] of [[o, -1], [d.Y - o, 1]]) {
        list.push(k(up(tri(n, s), (d.X - runX) / 2, (d.X + runX) / 2).transform([0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1])));
      }
      for (const [n, s] of [[o, -1], [d.X - o, 1]]) {
        list.push(k(up(tri(n, s), (d.Y - runY) / 2, (d.Y + runY) / 2).transform([1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1])));
      }
      return list;
    };
    const ridges = ridge(0);
    if (ridges.length) lidParts.push(cut(join(ridges), wallCuts));
    drills.push(...ridge(0.12));
  }
  /** One ridge on every wall that is long enough. Leaning walls hold it higher up. */
  function shapeRidge(grow) {
    return d.walls.flatMap((f, i) => {
      const a = d.topPoly[i], b = d.topPoly[(i + 1) % d.topPoly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 15) return [];
      const n = unit2(f.n), lean = Math.abs(f.n[2]) / Math.hypot(f.n[0], f.n[1]), z = d.H - Math.max(1.6, Math.min(3, 0.4 / Math.max(lean, 0.01)));
      const r = 0.6 + grow, o = grow ? 0 : -p.tol, run = len * 0.4 + grow * 4;
      const tri = k(CrossSection.ofPolygons([[[o - r, z - r - 0.4], [o + r, z], [o - r, z + r + 0.4]]], 'NonZero'));
      const bar = up(tri, (len - run) / 2, (len + run) / 2);  // drawn as (outwards, up), then stretched along the wall
      return [k(bar.transform([n[0], n[1], 0, 0, 0, 0, 1, 0, f.U[0], f.U[1], 0, 0, a[0], a[1], 0, 1]))];
    });
  }
  const lidDrills = d.corners.map(([x, y]) => cyl(x, y, d.H - 1, d.H + p.lid + 1, SCREWS.M3.print / 2));
  for (const o of [...holes, ...vents].filter((h) => h.face === 'lid')) lidDrills.push(through(o, d.H - rimDepth - 1, d.H + p.lid + 1));

  const base = cut(join(solids), drills);
  lid = cut(join(lidParts), lidDrills);
  // For printing, the lid lies on its flat outer face.
  const lidPrint = k(k(lid.rotate([180, 0, 0])).translate([0, d.span ? d.span.y[0] + d.span.y[1] : d.Y, d.H + p.lid]));

  const lift = Math.max(25, d.H * 0.9);
  const result = {
    layout: d, holders: buildHolders(wasm, p, d, toMesh),
    parts: [
      { id: 'box', name: 'Box', mesh: toMesh(base), away: [0, 0, 0] },
      { id: 'lid', name: 'Lid', mesh: toMesh(lid), print: toMesh(lidPrint), away: [0, 0, lift] }
    ]
  };
  if (d.roofH) {
    // A hollow pointed roof that is glued on the lid. It prints standing up, without support.
    const z = d.H + p.lid, edge = outlineAt(d, d.H, d.offs), [cx, cy] = d.centre;
    const near = Math.min(...edge.map((a, i) => { const b = edge[(i + 1) % edge.length]; return Math.abs((b[0] - a[0]) * (a[1] - cy) - (b[1] - a[1]) * (a[0] - cx)) / Math.hypot(b[0] - a[0], b[1] - a[1]); }));
    const cone = (s, z0) => k(Manifold.hull([...edge.map(([x, y]) => [cx + (x - cx) * s, cy + (y - cy) * s, z0]), [cx, cy, z0 + d.roofH * s]]));
    const inner = 1 - p.wall * Math.hypot(1 / near, 1 / d.roofH);
    const roof = inner > 0.1 ? k(cone(1, z).subtract(join([cone(inner, z), k(cone(inner, z).translate([0, 0, -0.5]))]))) : cone(1, z);
    result.parts.push({ id: 'roof', name: 'Roof', mesh: toMesh(roof), print: toMesh(k(roof.translate([0, 0, -z]))), away: [0, 0, lift * 1.8] });
  }
  bin.forEach((o) => o.delete());
  return result;
}

export function toMesh(m) {
  const mesh = m.getMesh();
  return {
    positions: mesh.vertProperties.slice(), indices: mesh.triVerts.slice(), volume: m.volume(),
    pieces: m.decompose().map((x) => x.delete()).length
  };
}

const unit2 = ([x, y]) => { const l = Math.hypot(x, y); return [x / l, y / l]; };
