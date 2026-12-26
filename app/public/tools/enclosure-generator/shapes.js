// Boxes that are not a plain rectangle: polygons, pyramids, roofs and merged shapes.
// This file only works out sizes and positions. geometry.js uses it for the 3D-printed parts,
// plates.js for the laser-cut panels. A plain box never comes here.
//
// Every wall, the lid and the floor is a "face" with its own axes:
//   o  a point on the inner face     U  to the right, seen from outside     V  up along the wall
//   n  out of the box                poly  the inner face as [u, v] points, anticlockwise
// On a wall v is measured along the wall, and v = floor thickness is where the inside starts.

export const SHAPES = ['box', 'polygon'];
export const SHAPE_LIMITS = { sides: [3, 12], taper: [0, 75], roof: [0, 200], wide: [0, 150] };
export const ADD_LIMITS = { sides: [3, 12], on: [1, 12], w: [15, 250], out: [8, 250], shift: [-150, 150] };
export const MAX_ADD = 4;

/** A plain rectangle with straight walls and a flat lid. */
export const isPlain = (p) => p.shape !== 'polygon' && !p.taper && !p.roof && !p.add?.length;

const BOX_WALLS = ['front', 'right', 'back', 'left'];
const SIDE_ANGLE = { front: -90, right: 0, back: 90, left: 180 };
const DIR = { front: [0, -1], right: [1, 0], back: [0, 1], left: [-1, 0] };
const rad = (a) => a * Math.PI / 180;
const add3 = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
export const areaOf = (pts) => pts.reduce((sum, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return sum + x * b - a * y; }, 0) / 2;

/** Corners of a regular polygon, anticlockwise. The first edge faces `angle` (degrees). `flat` is centre to edge. */
export function regular(sides, [cx, cy], flat, angle) {
  const r = flat / Math.cos(Math.PI / sides);
  return Array.from({ length: sides }, (_, i) => {
    const a = rad(angle) + (2 * i - 1) * Math.PI / sides;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/** Moves every edge outwards by `by` (a number, or one number per edge) and joins them again. */
export function offsetPoly(pts, by) {
  const n = pts.length, off = (i) => (typeof by === 'number' ? by : by[i]);
  const line = (i) => {
    const [ax, ay] = pts[i], [bx, by2] = pts[(i + 1) % n], l = Math.hypot(bx - ax, by2 - ay);
    const q = [(by2 - ay) / l, (ax - bx) / l];             // outward normal
    return [...q, q[0] * ax + q[1] * ay + off(i)];
  };
  return pts.map((_, i) => {
    const [a, b, c] = line((i + n - 1) % n), [d, e, f] = line(i), det = a * e - b * d;
    return [(c * e - b * f) / det, (a * f - c * d) / det];
  });
}

const EPS = 1e-6;
/** The outline around several convex shapes [{id, pts}]. Returns [{id, a, b}] anticlockwise: one entry per wall. */
export function mergeShapes(shapes) {
  const pieces = [];
  shapes.forEach((s, i) => s.pts.forEach((a, e) => {
    const b = s.pts[(e + 1) % s.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let keep = [[0, len]];
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    shapes.forEach((other, j) => {
      if (i === j) return;
      let lo = 0, hi = len, same = false;
      other.pts.forEach((c, k) => {                        // the part of this edge that is inside the other shape
        const d = other.pts[(k + 1) % other.pts.length], l = Math.hypot(d[0] - c[0], d[1] - c[1]);
        const t = [(d[0] - c[0]) / l, (d[1] - c[1]) / l];
        const start = t[0] * (a[1] - c[1]) - t[1] * (a[0] - c[0]);   // distance inside this edge
        const slope = t[0] * dir[1] - t[1] * dir[0];
        if (Math.abs(slope) < EPS) {
          if (start < -EPS) hi = -1;
          else if (start < EPS && t[0] * dir[0] + t[1] * dir[1] > 0) same = true;
        } else if (slope > 0) lo = Math.max(lo, -start / slope);
        else hi = Math.min(hi, -start / slope);
      });
      if (hi - lo < 1e-4 || (same && i < j)) return;       // two walls on one line: the first shape keeps it
      keep = keep.flatMap(([x, y]) => [[x, Math.min(y, lo)], [Math.max(x, hi), y]]).filter(([x, y]) => y - x > 1e-4);
    });
    keep.sort((x, y) => x[0] - y[0]).forEach(([x, y], n) => {
      const at = (t) => [a[0] + dir[0] * t, a[1] + dir[1] * t];
      pieces.push({ id: `${s.id}${e + 1}${n ? 'bcdef'[n - 1] : ''}`, a: at(x), b: at(y), dir });
    });
  }));
  // Chain the pieces into loops and keep the outer one
  const loops = [], near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  while (pieces.length) {
    const loop = [pieces.shift()];
    for (;;) {
      const i = pieces.findIndex((q) => near(q.a, loop.at(-1).b));
      if (i < 0) break;
      loop.push(...pieces.splice(i, 1));
      if (near(loop.at(-1).b, loop[0].a)) break;
    }
    loops.push(loop);
  }
  const size = (l) => areaOf(l.map((q) => q.a));
  const walls = loops.sort((a, b) => size(b) - size(a))[0];
  for (let i = 0; i < walls.length && walls.length > 3;) {   // neighbours on one line become one wall
    const j = (i + 1) % walls.length, q = walls[i], r = walls[j];
    if (Math.abs(q.dir[0] * r.dir[1] - q.dir[1] * r.dir[0]) < EPS && dot(q.dir, r.dir) > 0) {
      walls[i] = { ...(r.id < q.id ? r : q), a: q.a, b: r.b };   // the main shape keeps its names
      walls.splice(j, 1);
      if (j < i) i--;
    } else i++;
  }
  const first = walls.findIndex((q) => q.id === 'a1');
  return first > 0 ? [...walls.slice(first), ...walls.slice(0, first)] : walls;
}

/** The outline of an added shape, sitting against one wall of the main shape. */
function addedShape(s, main) {
  const i = (s.on - 1) % main.length, a = main[i], b = main[(i + 1) % main.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [t[1], -t[0]];
  const far = Math.max(0, (len + s.w) / 2 - 12);            // always share at least 12 mm of wall
  const move = len / 2 + Math.max(-far, Math.min(far, s.shift));
  const at = (u, v) => [a[0] + t[0] * u + n[0] * v, a[1] + t[1] * u + n[1] * v];
  if (s.kind === 'box') {
    const snap = (u) => [0, len].find((end) => Math.abs(u - end) < 14) ?? u;   // no steps that are too small for joints
    const u0 = snap(move - s.w / 2), u1 = snap(move + s.w / 2);
    return [at(u0, 0), at(u0, s.out), at(u1, s.out), at(u1, 0)];
  }
  const out = Math.min(s.out, s.w * 0.85);                  // a polygon must overlap the main shape
  return regular(s.sides, at(move, out - s.w / 2), s.w / 2, Math.atan2(n[1], n[0]) * 180 / Math.PI);
}

/** Adds the outline and the faces to the sizes of a plain box (`d`, from layout()). */
export function shapeLayout(p, d) {
  // The rim of a printed lid stands closer to the board when the walls lean in, so keep it above the board
  if (p.taper && !d.laser && d.hasBoard) d = { ...d, H: d.H + (p.close === 'snap' ? 4 : 1) };
  const polygon = p.shape === 'polygon', screwed = !d.laser && p.close === 'screws';
  const k = 1 - p.taper / 100, inH = d.H - d.floor;
  const scaleAt = (z) => 1 - (1 - k) * (z - d.floor) / inH;
  // The wall with most connectors: the board sits against it.
  const count = (s) => d.ports.filter((q) => q.side === s).length;
  const main = ['left', 'front', 'right', 'back'].reduce((a, b) => (count(b) > count(a) ? b : a), count('left') ? 'left' : 'front');
  const top = d.hasBoard ? d.pcbTop + p.top : d.floor;      // up to here the board needs its full space
  const fit = scaleAt(top);
  const bossR = d.ear.bore / 2 + 2.2;

  let base, centre, floorPoly, topPoly, walls, bosses;
  for (let more = 0; more < 80; more++) {                   // grows until the lid's screw columns, and the lid's rim around them, miss the board
    const angle = polygon ? SIDE_ANGLE[main] : -90;
    let need;                                               // the main shape where it is tightest
    if (!polygon) {
      const [mx, my] = main === 'left' || main === 'right' ? [0, more] : [more, 0];
      need = [[-mx, -my], [d.X + mx, -my], [d.X + mx, d.Y + my], [-mx, d.Y + my]];
      centre = [d.X / 2, d.Y / 2];
    } else {
      let flat = p.l / 2;
      const n1 = DIR[main], foot = [n1[0] > 0 ? d.X : n1[0] < 0 ? 0 : d.X / 2, n1[1] > 0 ? d.Y : n1[1] < 0 ? 0 : d.Y / 2];
      if (d.hasBoard) {
        flat = 0;
        for (let i = 1; i < p.sides; i++) {                 // every corner of the board's space must be inside every wall
          const a = rad(angle) + 2 * i * Math.PI / p.sides, n = [Math.cos(a), Math.sin(a)];
          for (const x of [0, d.X]) for (const y of [0, d.Y]) flat = Math.max(flat, dot(n, [x - foot[0], y - foot[1]]) / (1 - dot(n, n1)));
        }
        flat += (p.wide + more) / 2;
      }
      centre = [foot[0] - n1[0] * flat, foot[1] - n1[1] * flat];
      need = regular(p.sides, centre, flat, angle);
    }
    const grow = (pts, s) => pts.map(([x, y]) => [centre[0] + (x - centre[0]) * s, centre[1] + (y - centre[1]) * s]);
    base = grow(need, 1 / fit);
    const list = [{ id: 'a', pts: base }, ...p.add.map((s, i) => ({ id: 'bcdefgh'[i], pts: addedShape(s, base) }))];
    walls = p.add.length ? mergeShapes(list) : base.map((a, i) => ({ id: `a${i + 1}`, a, b: base[(i + 1) % base.length] }));
    floorPoly = walls.map((q) => q.a);
    topPoly = grow(floorPoly, k);
    if (!screwed) { bosses = []; break; }
    // Screw columns hang in the corners under the lid. Up to six, spread around.
    const n = topPoly.length, turn = (i) => { const a = topPoly[(i + n - 1) % n], b = topPoly[i], c = topPoly[(i + 1) % n]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); };
    const seats = offsetPoly(topPoly, -(bossR - 0.6));
    const corners = topPoly.map((_, i) => i).filter((i) => turn(i) > 0);
    const step = Math.ceil(corners.length / 6);
    bosses = corners.filter((_, i) => i % step === 0).map((i) => ({ corner: i, at: seats[i], reach: Math.hypot(seats[i][0] - topPoly[i][0], seats[i][1] - topPoly[i][1]) + bossR }));
    if (!d.hasBoard) break;
    const gap = ([x, y]) => Math.hypot(Math.max(d.bx - x, x - d.bx - p.l - (d.board.overhang?.right || 0), 0), Math.max(d.by - y, y - d.by - p.w, 0));
    if (bosses.every((b) => gap(b.at) > bossR + 2)) break;
  }

  // Names stay the same when shapes are added: "Wall 2", its other half "Wall 2-2", "Wall B1" on the first added shape
  const wallName = (id) => {
    const [, shape, edge, half] = id.match(/^(.)(\d+)(.?)$/), more = half ? 'abcdef'.indexOf(half) + 1 : 0;
    if (shape === 'a' && !polygon) return `${['Front', 'Right', 'Back', 'Left'][edge - 1]} wall${more ? ` ${more}` : ''}`;
    return `Wall ${shape === 'a' ? '' : shape.toUpperCase()}${edge}${more ? `-${more}` : ''}`;
  };
  const faces = {};
  floorPoly.forEach((a, i) => {
    const b = floorPoly[(i + 1) % floorPoly.length], a2 = topPoly[i], b2 = topPoly[(i + 1) % topPoly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), U = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, 0];
    const rise = [a2[0] - a[0], a2[1] - a[1], inH], V = unit(add3(rise, U, -dot(rise, U)));
    const lo = dot(rise, U), hi = len + dot([b2[0] - b[0], b2[1] - b[1], inH], U), v0 = d.floor, v1 = d.floor + dot(rise, V);
    faces[walls[i].id] = {
      id: walls[i].id, name: wallName(walls[i].id), wall: true,
      o: add3([...a, d.floor], V, -d.floor), U, V, n: cross(U, V), len, v0, v1, mid: [len / 2, (v0 + v1) / 2],
      poly: [[0, v0], [len, v0], [hi, v1], [lo, v1]]
    };
  });
  const middle = p.add.length ? inner(topPoly) : centre;
  const flatFace = (id, name, z, n, poly) => ({ id, name, o: [0, 0, z], U: [1, 0, 0], V: [0, 1, 0], n, poly, mid: middle, len: 0 });
  faces.lid = flatFace('lid', 'Lid', d.H, [0, 0, 1], topPoly);
  faces.floor = flatFace('floor', 'Floor', d.floor, [0, 0, -1], floorPoly);

  // Which wall each connector of the board looks through
  const ports = [], lost = [];
  for (const q of d.ports) {
    const dir = DIR[q.side], side = q.side === 'left' || q.side === 'right', at = q.at + (side ? d.by : d.bx), z = d.pcbTop + q.z;
    const from = side ? [q.side === 'left' ? d.bx : d.bx + p.l, at, z] : [at, q.side === 'front' ? d.by : d.by + p.w, z];
    let hit = null;
    for (const f of Object.values(faces).filter((x) => x.wall)) {
      const flat = unit(f.n.slice(0, 2));
      if (dot(flat, dir) < 0.999) continue;
      const t = dot(add3(f.o, from, -1), f.n) / dot([...dir, 0], f.n);
      const to = add3(from, [...dir, 0], t), u = dot(add3(to, f.o, -1), f.U), v = dot(add3(to, f.o, -1), f.V);
      if (t > -1 && u > 0 && u < f.len && (!hit || t < hit.far)) hit = { ...q, face: f.id, u, v, h: q.h / f.V[2], far: t };
    }
    if (hit && hit.far < 40) ports.push(hit); else lost.push(q.label);
  }

  const offs = Object.values(faces).filter((f) => f.wall).map((f) => d.wall / Math.hypot(f.n[0], f.n[1]));   // wall thickness, measured level
  const outer = [offsetPoly(floorPoly, offs), offsetPoly(topPoly, offs)].flat();
  const range = (pts, i) => [Math.min(...pts.map((q) => q[i])), Math.max(...pts.map((q) => q[i]))];
  const [ox, oy] = [range(outer, 0), range(outer, 1)], [ix, iy] = [range(floorPoly, 0), range(floorPoly, 1)];
  const roofH = !p.roof ? 0 : p.follow && p.taper ? Math.min(250, inH * k / (1 - k)) : p.roof;
  const size = { x: ox[1] - ox[0], y: oy[1] - oy[0], z: d.H + d.lidT + roofH };
  return {
    ...d, faces, walls: Object.values(faces).filter((f) => f.wall), floorPoly, topPoly, base, centre, taper: k, offs, bosses, bossR, main, roofH,
    corners: bosses.map((b) => b.at), shapePorts: ports, lost, inH,
    X: ix[1] - ix[0], Y: iy[1] - iy[0], span: { x: ox, y: oy }, size, outer: size
  };
}

/** A point well inside the outline: the middle of the largest free circle, good to a millimetre or two. */
function inner(poly) {
  const xs = poly.map((q) => q[0]), ys = poly.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  let best = null;
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
    const at = [x0 + w * i / 24, y0 + h * j / 24], room = depthIn(poly, at) - 0.01 * Math.hypot(at[0] - x0 - w / 2, at[1] - y0 - h / 2);
    if (!best || room > best.room) best = { at, room };
  }
  return best.at.map((v) => Math.round(v * 2) / 2);
}

/** How far a point is inside an outline. Negative outside. */
export function depthIn(poly, [x, y]) {
  let inside = false, far = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    const l = (bx - ax) ** 2 + (by - ay) ** 2, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l));
    far = Math.min(far, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return inside ? far : -far;
}

/** Is a rectangle [u0, u1] x [v0, v1] inside an outline, `pad` away from its edges? */
export function rectInside(poly, [u0, u1], [v0, v1], pad = 0) {
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].every((q) => depthIn(poly, q) >= pad - 1e-6)
    && !poly.some(([x, y]) => x > u0 - pad && x < u1 + pad && y > v0 - pad && y < v1 + pad);
}

/** The outline at height z, moved outwards by `by`. */
export function outlineAt(d, z, by = 0) {
  const s = 1 - (1 - d.taper) * (z - d.floor) / d.inH;
  const pts = d.floorPoly.map(([x, y]) => [d.centre[0] + (x - d.centre[0]) * s, d.centre[1] + (y - d.centre[1]) * s]);
  return by === 0 ? pts : offsetPoly(pts, by);
}

export const point = (f, u, v, n = 0) => add3(add3(add3(f.o, f.U, u), f.V, v), f.n, n);

/** Boxes that may be turned: {c: middle, ax: three directions, h: half sizes}. Do two of them overlap by more than `room`? */
export function boxesHit(a, b, room = 0) {
  const t = add3(b.c, a.c, -1), axes = [...a.ax, ...b.ax];
  for (const p of a.ax) for (const q of b.ax) { const c = cross(p, q); if (Math.hypot(...c) > 1e-3) axes.push(unit(c)); }
  const reach = (o, n) => o.ax.reduce((sum, x, i) => sum + Math.abs(dot(x, n)) * o.h[i], 0);
  return axes.every((n) => Math.abs(dot(t, n)) < reach(a, n) + reach(b, n) + room - 1e-6);
}

/** Is a turned box completely inside the enclosure? */
export function boxInside(d, o) {
  const signs = [-1, 1], corners = [];
  for (const i of signs) for (const j of signs) for (const m of signs) corners.push(add3(add3(add3(o.c, o.ax[0], i * o.h[0]), o.ax[1], j * o.h[1]), o.ax[2], m * o.h[2]));
  if (!corners.every((q) => q[2] > d.floor - 0.01 && q[2] < d.H + 0.01 && depthIn(outlineAt(d, q[2]), q) > -0.01)) return false;
  // An inside corner of a merged shape may stick into the box
  return !d.floorPoly.some((q) => { const r = add3([...q, o.c[2]], o.c, -1); return o.ax.every((x, i) => Math.abs(dot(r, x)) < o.h[i] - 0.01); });
}

/** Finds the wall that looks most in the same direction. `dir` is [x, y]. */
export function wallTowards(d, dir) {
  return d.walls.reduce((best, f) => { const s = dot(unit(f.n.slice(0, 2)), unit(dir)) + f.len / 1e5; return !best || s > best.s + 1e-9 ? { s, id: f.id } : best; }, null).id;
}
export const sideDir = (side) => DIR[side];
export const boxWall = (id) => BOX_WALLS[id.charCodeAt(1) - 49];
