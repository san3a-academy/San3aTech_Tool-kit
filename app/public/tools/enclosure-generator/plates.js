// Laser-cut panels for polygons, pyramids and merged boxes. laser.js cuts plain boxes.
//
// Two panels rarely meet at 90 degrees here, so a finger is as long as the angle needs:
//   turn    how much the outside turns at the corner (90 for a plain box, 60 for a hexagon)
//   reach   sheet * tan(turn / 2): the finger ends exactly at the outside corner (sharper corners: at the outside face)
//   back    reach * cos(turn): between its own fingers a panel steps back this much, to let the others in
// Along every edge the pieces alternate between the two panels. Each wall owns the end pieces on its
// right-hand side and against the lid and floor, so every corner is filled exactly once.
import { layout, openings, toMesh, ventSlots } from './geometry.js';
import { areaOf, offsetPoly } from './shapes.js';

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };

/** How far the fingers of a panel reach past the inside corner, and how far its other pieces stay behind it. */
export function jointSizes(turn, T, hollow = false) {
  const corner = T * Math.tan(turn / 2), sharp = turn > Math.PI / 2;
  const reach = sharp ? T / Math.sin(turn) : corner, back = sharp ? 0 : corner * Math.cos(turn);
  return hollow ? { reach: reach - corner, back: corner + back } : { reach, back };   // hollow: an inside corner of a merged box
}

/**
 * Where the pieces along an edge begin and end. `ends` is how much of each end is lost to the neighbouring
 * panel: the end pieces must be longer than that. Very short walls get no fingers here at all.
 */
export function pieces(length, T, [e0, e1], fingers) {
  const n = fingers(length, T), size = length / n;
  const a = Math.max(size, e0 && e0 + 1.5), b = Math.max(size, e1 && e1 + 1.5), rest = length - a - b;
  if (rest < T * 0.8) return [0, length];
  const m = Math.max(1, Math.min(n - 2, 2 * Math.floor(rest / size / 2 + 0.01) + 1));
  return [0, ...Array.from({ length: m + 1 }, (_, i) => a + rest * i / m), length];
}

/** The panels with their edges: {id, name, U, V, n, o, poly, edges: [{turn, hollow, owns} or null], cap} */
function plates(p, d) {
  const count = d.walls.length;
  const between = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  const side = (a, b) => ({ turn: between(a.n, b.n), hollow: a.U[0] * b.U[1] - a.U[1] * b.U[0] < 0 });
  const lost = (a, b) => { const s = side(a, b); return jointSizes(s.turn, p.sheet, s.hollow).back; };
  const wall = (f, next, prev, top, bottom) => {
    const e0 = lost(prev, f), e1 = lost(f, next);
    return {
      edges: [bottom && { turn: between(f.n, bottom.n), owns: true, ends: [e0, e1] }, { ...side(f, next), owns: true },
        top && { turn: between(f.n, top.n), owns: true, ends: [e1, e0] }, { ...side(prev, f), owns: false }]
    };
  };
  const list = d.walls.map((f, i) => ({ ...f, label: f.name.replace(/(\w) wall/, '$1').toUpperCase(), ...wall(f, d.walls[(i + 1) % count], d.walls[(i + count - 1) % count], d.faces.lid, d.faces.floor) }));
  const flat = (f, label, z) => ({ ...f, label, o: [0, 0, z], N: [0, 0, 1], edges: d.walls.map((w, i) => ({ turn: between(w.n, f.n), owns: false, ends: [lost(d.walls[(i + count - 1) % count], w), lost(w, d.walls[(i + 1) % count])] })) });
  list.push(flat(d.faces.floor, 'FLOOR', 0), flat(d.faces.lid, 'LID', d.H));
  if (d.roofH) {
    // The roof stands on the lid. Its point is left open: that close to the tip there is no room for fingers.
    const z = d.H + p.sheet, tip = [...d.centre, z + d.roofH], n = d.topPoly.length;
    const near = Math.min(...d.topPoly.map((a, i) => { const b = d.topPoly[(i + 1) % n]; return Math.abs((b[0] - a[0]) * (a[1] - tip[1]) - (b[1] - a[1]) * (a[0] - tip[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]); }));
    const cut = Math.min(0.6, (2 * p.sheet + 1) / near);
    const sides = d.topPoly.map((a, i) => {
      const b = d.topPoly[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), U = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, 0], o = [...a, z];
      const up = tip.map((x, j) => x - o[j]), along = dot(up, U), V = unit(up.map((x, j) => x - along * U[j])), high = dot(up, V);
      const at = (u) => [along + (u - along) * cut, high * (1 - cut)];
      return { id: `roof${i + 1}`, label: `ROOF ${i + 1}`, name: `Roof ${i + 1}`, o, U, V, n: cross(U, V), poly: [[0, 0], [len, 0], at(len), at(0)], roof: true };
    });
    sides.forEach((f, i) => list.push({ ...f, ...wall(f, sides[(i + 1) % n], sides[(i + n - 1) % n], null, null) }));
  }
  return list;
}

/** Cuts a convex shape along lines [nx, ny, c]: keeps x*nx + y*ny <= c. */
function trim(pts, lines) {
  for (const [a, b, c] of lines) {
    const out = [];
    pts.forEach((q, i) => {
      const r = pts[(i + 1) % pts.length], dq = q[0] * a + q[1] * b - c, dr = r[0] * a + r[1] * b - c;
      if (dq <= 0) out.push(q);
      if (dq * dr < 0) { const t = dq / (dq - dr); out.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
    });
    pts = out;
    if (pts.length < 3) return null;
  }
  return pts;
}

/** Builds all panels, folded up and flat. Same result as buildLaser() in laser.js. */
export function buildPlates(wasm, p, { fingers, arrange, area }) {
  const { CrossSection } = wasm, d = layout(p), T = p.sheet;
  const bin = [], k = (o) => { bin.push(o); return o; };
  const all = openings(p, d), holes = [...all, ...ventSlots(p, d, all)];
  // Exploded view: walls of a merged box move away from the middle, so they do not cross each other
  const apart = (f) => {
    const far = Math.max(18, Math.min(d.X, d.Y, d.H) * 0.45), level = Math.hypot(f.n[0], f.n[1]);
    if (!p.add.length) return [f.n[0] * far / level, f.n[1] * far / level, 0];
    const half = Math.max(d.X, d.Y) / 2, mid = [0, 1].map((i) => (i ? d.span.y : d.span.x).reduce((a, b) => a + b) / 2);
    return [...[0, 1].map((i) => (f.o[i] + f.U[i] * f.len / 2 - mid[i]) / half * far * 1.5), 0];
  };
  const parts = [], panels = [];
  let thin = Infinity;
  for (const f of plates(p, d)) {
    const n = f.poly.length;
    const sizes = f.edges.map((e) => (e ? jointSizes(e.turn, T, e.hollow) : { reach: 0, back: 0 }));
    const lines = f.poly.map(([ax, ay], i) => {              // every edge as a line, with its outward direction
      const [bx, by] = f.poly[(i + 1) % n], l = Math.hypot(bx - ax, by - ay), t = [(bx - ax) / l, (by - ay) / l];
      return { a: [ax, ay], t, q: [t[1], -t[0]], l };
    });
    const beyond = (i, by) => { const { a, q } = lines[i]; return [q[0], q[1], q[0] * a[0] + q[1] * a[1] + by]; };
    const shapes = [offsetPoly(f.poly, sizes.map((s) => -s.back))];
    f.edges.forEach((e, i) => {
      if (!e) return;
      const { a, t, q, l } = lines[i], steps = pieces(l, T, e.ends ?? [0, 0], fingers), count = steps.length - 1, far = 10 * T + 50, { reach, back } = sizes[i];
      thin = Math.min(thin, ...steps.slice(1).map((s, j) => s - steps[j] - p.play));
      const at = (s, m) => [a[0] + t[0] * s + q[0] * m, a[1] + t[1] * s + q[1] * m];
      for (let j = e.owns ? 0 : 1; j < count; j += 2) {
        const first = j === 0, last = j === count - 1, limits = [];
        // The end pieces run up to the neighbouring edge: past it if this panel owns that corner
        const end = (m) => limits.push(beyond(m, f.edges[m]?.owns ? sizes[m].reach : -sizes[m].back));
        if (first) end((i + n - 1) % n);
        if (last) end((i + 1) % n);
        const s0 = first ? -far : steps[j] + p.play / 2, s1 = last ? l + far : steps[j + 1] - p.play / 2;
        const piece = trim([at(s0, reach), at(s0, -back - 0.05), at(s1, -back - 0.05), at(s1, reach)].reverse(), limits);
        if (piece) shapes.push(piece);
      }
    });
    const whole = k(CrossSection.union(shapes.map((s) => k(CrossSection.ofPolygons([areaOf(s) < 0 ? [...s].reverse() : s], 'NonZero')))));
    const mine = holes.filter((h) => h.face === f.id);
    const cuts = mine.map((o) => (o.shape === 'round' ? k(k(CrossSection.circle(o.w / 2, 48)).translate([o.u, o.v]))
      : k(k(CrossSection.square([o.w, o.h])).translate([o.u - o.w / 2, o.v - o.h / 2]))));
    const flat = cuts.length ? k(whole.subtract(k(CrossSection.union(cuts)))) : whole;

    const N = f.N ?? f.n, matrix = [...f.U, 0, ...f.V, 0, ...N, 0, ...f.o, 1];
    const far = Math.max(18, Math.min(d.X, d.Y, d.H) * 0.45);
    const level = Math.hypot(f.n[0], f.n[1]) || 1;
    const away = f.roof ? [f.n[0] * far / level, f.n[1] * far / level, far * 1.7] : f.wall ? apart(f) : [0, 0, f.id === 'lid' ? far : -far];
    parts.push({ id: f.id, name: f.name, mesh: toMesh(k(k(flat.extrude(T)).transform(matrix))), away, normal: N });

    // The cut path, seen from outside
    const mirror = f.id === 'floor', path = p.kerf > 0 ? k(flat.offset(p.kerf / 2, 'Miter', 4)) : flat;
    const { min, max } = path.bounds(), w = max[0] - min[0], h = max[1] - min[1];
    const turn = ([x, y]) => [mirror ? max[0] - x : x - min[0], y - min[1]];
    const circles = mine.filter((o) => o.shape === 'round');
    const contours = path.toPolygons().map((pts) => {
      const inside = area(pts) < 0;
      const c = inside && circles.find((o) => pts.every(([x, y]) => Math.abs(Math.hypot(x - o.u, y - o.v) - (o.w - p.kerf) / 2) < 0.02));
      return c ? { inside, circle: [...turn([c.u, c.v]), (c.w - p.kerf) / 2] } : { inside, points: pts.map(turn) };
    });
    panels.push({ id: f.id, name: f.label, w, h, contours, holes: mine, outline: whole.toPolygons(), matrix });
  }
  bin.forEach((o) => o.delete());
  return { layout: d, parts, panels, thinnest: thin, sheet: arrange(wasm, panels, p) };
}

const f3 = (n) => String(+n.toFixed(3));
const f6 = (n) => String(+n.toFixed(6));

/** The same panels as an OpenSCAD file. The outlines are finished; the openings can be edited. */
export function platesSCAD(p, panels, away) {
  const row = [];
  let x = 0;
  for (const q of panels) {
    const xs = q.outline.flat().map((c) => c[0]), ys = q.outline.flat().map((c) => c[1]);
    row.push([x - Math.min(...xs), -Math.min(...ys)]);
    x += Math.max(...xs) - Math.min(...xs) + 5;
  }
  const id = (q) => q.name.toLowerCase().replace(/[ -]/g, '_');
  const module = (q) => {
    const holes = q.holes.map((h) => `    ${h.shape === 'round' ? `round_hole(${f3(h.u)}, ${f3(h.v)}, ${f3(h.w)});` : `rect_hole(${f3(h.u)}, ${f3(h.v)}, ${f3(h.w)}, ${f3(h.h)});`}  // ${(h.label ?? 'Ventilation').replace(/[\r\n]/g, ' ')}`);
    const shape = q.outline.map((pts) => `    polygon([${pts.map((c) => `[${f3(c[0])}, ${f3(c[1])}]`).join(', ')}]);`).join('\n');
    return `module ${id(q)}() {\n  difference() {\n${shape}\n${holes.join('\n') || '    // no openings'}\n  }\n}`;
  };
  const m = ({ matrix: a }) => `[${[0, 1, 2].map((i) => `[${[0, 4, 8, 12].map((j) => f6(a[i + j])).join(', ')}]`).join(', ')}]`;
  return `// Laser-cut enclosure, made with the San3a Academy Enclosure Generator.
// All sizes are in millimetres. Press F5 to see it.
// You can move, resize and add openings here. The outlines and fingers are made for ${f3(p.sheet)} mm
// material: to change the size, the shape or the material, use the page and download again.

/* [What to show] */
view = "assembled";      // [assembled, exploded, flat]
// For cutting: choose "flat", press F6, then File > Export > DXF.
kerf = ${f3(p.kerf)};               // laser cut width, used in the flat view

/* [Hidden] */
thickness = ${f3(p.sheet)};
$fn = 48;

module rect_hole(x, y, w, h) { translate([x - w / 2, y - h / 2]) square([w, h]); }
module round_hole(x, y, d) { translate([x, y]) circle(d = d); }

${panels.map(module).join('\n\n')}

module flat_panel(x, y) { translate([x, y]) offset(delta = kerf / 2) children(); }
module panel(move, place) { translate(view == "exploded" ? move : [0, 0, 0]) multmatrix(place) linear_extrude(thickness) children(); }

if (view == "flat") {
${panels.map((q, i) => `  flat_panel(${f3(row[i][0])}, ${f3(row[i][1])}) ${id(q)}();`).join('\n')}
} else {
${panels.map((q) => `  panel([${away(q.id).map(f3).join(', ')}], ${m(q)}) ${id(q)}();`).join('\n')}
}
`;
}
