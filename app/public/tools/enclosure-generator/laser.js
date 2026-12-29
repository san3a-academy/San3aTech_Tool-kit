// The laser-cut version: six flat panels with finger joints, and the sheet they are cut from.
// The 3D view, the DXF and SVG files and the tests all use the panels made here.
// scad.js writes the same rules as OpenSCAD code.
//
// Three separate settings decide how the joints fit:
//   sheet  thickness of the material = how deep the fingers are
//   play   joint clearance = each finger is this much narrower than its slot
//   kerf   width the laser burns away = outlines grow and holes shrink by half of it, only in the cut files
// Polygons, pyramids and merged boxes get their panels from plates.js.
import { LIMITS, layout, openings, toMesh, ventSlots } from './geometry.js';
import { buildHolders } from './holders.js';
import { nest, spin } from './nest.js';
import { buildPlates } from './plates.js';
import { isPlain } from './shapes.js';

/** Odd number of equal fingers along an edge, each about three times the material thickness. */
export const fingers = (length, sheet) => {
  const n = Math.floor(length / (3 * sheet));
  return Math.max(3, n % 2 ? n : n - 1);
};

/**
 * Who gets which finger: along every edge the segments alternate between the two panels.
 * Front and back own the end segments and the box corners, the left and right walls own the
 * end segments against floor and lid, and the floor and lid take what is left.
 */
const RULES = {
  front: { ends: { side: true, flat: true }, corners: true },
  left: { ends: { side: false, flat: true }, corners: false },
  floor: { ends: { side: false, flat: false }, corners: false }
};
export const PANELS = [
  { id: 'front', name: 'FRONT', kind: 'front' }, { id: 'back', name: 'BACK', kind: 'front' },
  { id: 'left', name: 'LEFT', kind: 'left' }, { id: 'right', name: 'RIGHT', kind: 'left' },
  { id: 'floor', name: 'FLOOR', kind: 'floor' }, { id: 'lid', name: 'LID', kind: 'floor' }
];

/** Builds the six panels, the 3D parts and the cut sheet. */
export function buildLaser(wasm, p) {
  if (!isPlain(p)) { const r = buildPlates(wasm, p, { fingers, arrange, area }); return { ...r, holders: buildHolders(wasm, p, r.layout, toMesh) }; }
  const { CrossSection } = wasm;
  const d = layout(p);
  const T = p.sheet;
  const bin = [];
  const k = (o) => { bin.push(o); return o; };
  const rect = (x0, y0, x1, y1) => k(k(CrossSection.square([x1 - x0, y1 - y0])).translate([x0, y0]));
  const holes = [...openings(p, d), ...ventSlots(p, d, openings(p, d))];

  const parts = [], panels = [];
  let thin = Infinity;
  for (const { id, name, kind } of PANELS) {
    const { ends, corners } = RULES[kind];
    const w = d.faceW[id];                                   // inside size: u runs 0..w, v runs v0..v1
    const [v0, v1] = kind === 'floor' ? [0, d.Y] : [T, d.H];
    const shapes = [rect(0, v0, w, v1)];
    // Fingers along one edge. `put` turns (from, to) along the edge into a rectangle.
    const comb = (length, ownsEnds, put) => {
      const n = fingers(length, T), size = length / n;
      thin = Math.min(thin, size - p.play);
      for (let i = ownsEnds ? 0 : 1; i < n; i += 2) {
        const a = i === 0 && corners ? -T : i * size + p.play / 2;
        const b = i === n - 1 && corners ? length + T : (i + 1) * size - p.play / 2;
        shapes.push(put(a, b));
      }
    };
    comb(w, ends.flat, (a, b) => rect(a, v0 - T, b, v0));                        // bottom edge
    comb(w, ends.flat, (a, b) => rect(a, v1, b, v1 + T));                        // top edge
    comb(v1 - v0, ends.side, (a, b) => rect(-T, v0 + a, 0, v0 + b));             // left edge
    comb(v1 - v0, ends.side, (a, b) => rect(w, v0 + a, w + T, v0 + b));          // right edge
    const mine = holes.filter((h) => h.face === id);
    const cuts = mine.map((o) => (o.shape === 'round'
      ? k(k(CrossSection.circle(o.w / 2, 48)).translate([o.u, o.v]))
      : rect(o.u - o.w / 2, o.v - o.h / 2, o.u + o.w / 2, o.v + o.h / 2)));
    const whole = k(CrossSection.union(shapes));
    const flat = cuts.length ? k(whole.subtract(k(CrossSection.union(cuts)))) : whole;

    // Fold the flat panel up into its place in the box
    const slab = k(flat.extrude(T));
    const solid = k(slab.transform({
      front: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1],
      back: [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, d.Y, 0, 1],
      left: [0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, 0, 0, 0, 1],
      right: [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, d.X, 0, 0, 1],
      floor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      lid: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, d.H, 1]
    }[id]));
    const far = Math.max(18, Math.min(d.X, d.Y, d.H) * 0.55);
    const away = { front: [0, -far, 0], back: [0, far, 0], left: [-far, 0, 0], right: [far, 0, 0], floor: [0, 0, -far], lid: [0, 0, far] }[id];
    parts.push({ id, name, mesh: toMesh(solid), away });

    // The cut path. Seen from outside, so the smoother face can go outwards.
    const mirror = id === 'back' || id === 'left' || id === 'floor';
    const path = p.kerf > 0 ? k(flat.offset(p.kerf / 2, 'Miter', 4)) : flat;
    const box = { x0: -T - p.kerf / 2, y0: v0 - T - p.kerf / 2, w: w + 2 * T + p.kerf, h: v1 - v0 + 2 * T + p.kerf };
    const turn = ([x, y]) => [mirror ? box.w - (x - box.x0) : x - box.x0, y - box.y0];
    const circles = mine.filter((h) => h.shape === 'round');
    const contours = path.toPolygons().map((pts) => {
      const inside = area(pts) < 0;
      const c = inside && circles.find((h) => pts.every(([x, y]) => Math.abs(Math.hypot(x - h.u, y - h.v) - (h.w - p.kerf) / 2) < 0.02));
      return c ? { inside, circle: [...turn([c.u, c.v]), (c.w - p.kerf) / 2] } : { inside, points: pts.map(turn) };
    });
    panels.push({ id, name, w: box.w, h: box.h, contours, holes: mine });
  }
  bin.forEach((o) => o.delete());
  return { layout: d, parts, panels, holders: buildHolders(wasm, p, d, toMesh), thinnest: thin, sheet: arrange(wasm, panels, p) };
}

const SPACE = 20;                                            // between two sheets in one drawing
const area = (pts) => pts.reduce((sum, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return sum + x * b - a * y; }, 0) / 2;

const outerOf = (contours) => contours.filter((c) => !c.inside).map((c) => c.points);
const wide = (text, height) => (text.length * 5.6 - 1.6) * height / 6;

/** Is a rectangle completely outside an outline? */
function clearOf(polys, x0, y0, x1, y1) {
  for (const pts of polys) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[j], [bx, by] = pts[i];
      if ((ay > y0) !== (by > y0) && x0 < (bx - ax) * (y0 - ay) / (by - ay) + ax) inside = !inside;
      let t0 = 0, t1 = 1;                                    // does this edge cross the rectangle?
      for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [ay, by - ay, y0, y1]]) {
        if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) t1 = -1; continue; }
        const a = (lo - p) / d, b = (hi - p) / d;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 < t1) return false;
    }
    if (inside) return false;
  }
  return true;
}

/** Where a part's name goes: in the waste between two fingers if there is room, or else above the part. */
function nameSpot(panel, polys, sheet) {
  for (const size of [1, 0.75]) {
    const height = Math.min(3.5, sheet - 0.7) * size, w = wide(panel.name, height);
    if (height < 1.6) break;
    for (const [across, up, flat] of [[w, height, true], [height, w, false]]) {
      const lines = (room, n) => Array.from({ length: Math.max(0, Math.floor((room - n) * 2) + 1) }, (_, i) => i / 2);
      const xs = flat ? lines(panel.w, across) : [0.05, panel.w - across - 0.05], ys = flat ? [0.05, panel.h - up - 0.05] : lines(panel.h, up);
      for (const y of ys) for (const x of xs) if (clearOf(polys, x - 0.4, y - 0.4, x + across + 0.4, y + up + 0.4)) return { x, y, w: across, h: up, height, flat };
    }
  }
  return { x: 1, y: panel.h + 0.8, w: wide(panel.name, 3.5), h: 3.5, height: 3.5, flat: true };
}

/** Grows an outline by half the gap, straight at the corners. */
const grow = (wasm, polys, by) => {
  const flat = new wasm.CrossSection(polys, 'NonZero'), big = flat.offset(by, 'Miter', 2), out = big.toPolygons();
  flat.delete(); big.delete();
  return out;
};

let kept = { key: '' };                                      // moving a component does not change the outlines, so the packing stays
/** Packs all panels, `copies` times, on as few sheets as it can. */
function arrange(wasm, panels, p, copies = p.copies) {
  const key = JSON.stringify([p.sheetW, p.sheetH, p.gap, p.labels, p.sheet, copies, panels.map((q) => [q.name, outerOf(q.contours).map((c) => c.map((x) => x.map((n) => Math.round(n * 100))))])]);
  if (kept.key !== key) {
    const parts = panels.map((panel) => {
      const outer = outerOf(panel.contours), name = p.labels ? nameSpot(panel, outer, p.sheet) : null;
      const label = name ? [[[name.x, name.y], [name.x + name.w, name.y], [name.x + name.w, name.y + name.h], [name.x, name.y + name.h]]] : [];
      return { id: panel.id, name, area: Math.abs(outer.reduce((t, c) => t + area(c), 0)), polys: [...grow(wasm, outer, p.gap / 2), ...label.flatMap((c) => grow(wasm, [c], 0.3))] };
    });
    kept = { key, ...nest(parts, { W: p.sheetW, H: p.sheetH, gap: p.gap, copies }) };
  }
  // Everything in one drawing. A second sheet is drawn to the right of the first.
  const cuts = [], labels = [], byId = new Map(panels.map((q) => [q.id, q]));
  let length = 0, solid = 0, right = 0, top = 0, lastTop = 0;
  for (const { part, sheet, turn, x, y } of kept.places) {
    const panel = byId.get(part.id), ox = x + sheet * (p.sheetW + SPACE);
    const move = (q) => { const [a, b] = spin([q], turn)[0]; return [a + ox, b + y]; };
    for (const c of panel.contours) {
      if (c.circle) {
        const [cx, cy, r] = c.circle;
        cuts.push({ sheet, inside: c.inside, circle: [...move([cx, cy]), r] });
        length += 2 * Math.PI * r;
      } else {
        const points = c.points.map(move);
        cuts.push({ sheet, inside: c.inside, points });
        length += points.reduce((sum, a, i) => { const b = points[(i + 1) % points.length]; return sum + Math.hypot(a[0] - b[0], a[1] - b[1]); }, 0);
        if (!c.inside) for (const [a, b] of points) { right = Math.max(right, a); top = Math.max(top, b); if (sheet === kept.sheets - 1) lastTop = Math.max(lastTop, b); }
      }
    }
    solid += part.area;
    if (part.name) {
      const { x: nx, y: ny, w, height, flat } = part.name;
      labels.push(...letters(panel.name, 0, 0, height).map((line) => ({ sheet, points: line.map(([a, b]) => move(flat ? [nx + a, ny + b] : [nx + w - b, ny + a])) })));
    }
  }
  cuts.sort((a, b) => a.sheet - b.sheet || b.inside - a.inside);     // holes first, so parts do not move while they are cut
  const count = kept.sheets, last = right - (count - 1) * (p.sheetW + SPACE);
  const share = solid / ((count - 1) * p.sheetW * p.sheetH + last * lastTop) || 0;
  return { cuts, labels, count, tooBig: kept.tooBig.map((q) => byId.get(q.id).name), length, used: [right, top], last: [last, lastTop], share, tooMany: kept.tooMany, w: p.sheetW, h: p.sheetH };
}

/** How many boxes fit on one sheet. 0 when one box already needs more. */
export function fillSheet(wasm, p, panels) {
  const parts = panels.map((q) => ({ polys: grow(wasm, outerOf(q.contours), p.gap / 2), area: Math.abs(outerOf(q.contours).reduce((t, c) => t + area(c), 0)) }));
  const fits = (n) => arrange(wasm, panels, p, n).count === 1;
  let low = 0, high = Math.min(LIMITS.copies[1], Math.floor(p.sheetW * p.sheetH / parts.reduce((t, q) => t + q.area, 0)));
  while (low < high) { const n = Math.ceil((low + high) / 2); if (fits(n)) low = n; else high = n - 1; }
  return low;
}

// Single-line letters on a 4 x 6 grid, because fonts do not survive the trip to laser software.
const FONT = {
  1: '1,5 2,6 2,0|1,0 3,0', 2: '0,5 1,6 3,6 4,5 4,4 0,0 4,0', 3: '0,6 4,6 2,4 4,2.5 4,1 3,0 1,0 0,1', 4: '3,0 3,6 0,2 4,2', 5: '4,6 0,6 0,3.5 3,3.5 4,2.5 4,1 3,0 0,0',
  6: '4,6 1,4 0,2 0,1 1,0 3,0 4,1 4,2 3,3 0.5,3', 7: '0,6 4,6 1,0', 8: '1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3', 9: '0,0 3,2 4,4 4,5 3,6 1,6 0,5 0,4 1,3 3.5,3', 0: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0', '-': '0,3 4,3', W: '0,6 1,0 2,4 3,0 4,6',
  A: '0,0 0,4 2,6 4,4 4,0|0,2.5 4,2.5', B: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|3,3 4,2 4,1 3,0 0,0', C: '4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5',
  D: '0,0 0,6 2.5,6 4,4.5 4,1.5 2.5,0 0,0', E: '4,0 0,0 0,6 4,6|0,3 3,3', F: '0,0 0,6 4,6|0,3 3,3', G: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2.5,3',
  H: '0,0 0,6|4,0 4,6|0,3 4,3', I: '2,0 2,6', K: '0,0 0,6|4,6 0,3 4,0', L: '0,6 0,0 4,0', N: '0,0 0,6 4,0 4,6',
  O: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0', R: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|2,3 4,0', T: '2,0 2,6|0,6 4,6'
};
function letters(text, x, y, height) {
  const s = height / 6;
  return [...text].flatMap((ch, i) => (ch === ' ' ? [] : FONT[ch].split('|').map((line) => line.split(' ').map((pt) => {
    const [a, b] = pt.split(',').map(Number);
    return [x + (a + i * 5.6) * s, y + b * s];
  }))));
}

const f = (n) => String(+n.toFixed(3));

/** One sheet of the drawing, moved to the corner. */
export function oneSheet(sheet, n) {
  const dx = -n * (sheet.w + SPACE), mine = (list) => list.filter((c) => c.sheet === n).map((c) => (c.circle ? { ...c, circle: [c.circle[0] + dx, c.circle[1], c.circle[2]] } : { ...c, points: c.points.map(([x, y]) => [x + dx, y]) }));
  return { ...sheet, count: 1, cuts: mine(sheet.cuts), labels: mine(sheet.labels) };
}

/** SVG in real millimetres; the preview shows only the used corner of a nearly empty sheet. Blue = holes (cut first), red = outlines (cut last), black = names. */
export function toSVG(sheet, preview = false) {
  const W = sheet.count * (sheet.w + SPACE) - SPACE, H = sheet.h;
  const whole = sheet.count > 1 || sheet.used[0] * sheet.used[1] > 0.4 * W * H;
  const path = (pts, close) => `M${pts.map(([x, y]) => `${f(x)},${f(H - y)}`).join('L')}${close ? 'Z' : ''}`;
  const draw = (inside) => sheet.cuts.filter((c) => c.inside === inside).map((c) => (c.circle
    ? `<circle cx="${f(c.circle[0])}" cy="${f(H - c.circle[1])}" r="${f(c.circle[2])}"/>` : `<path d="${path(c.points, true)}"/>`)).join('');
  const width = preview ? 'vector-effect="non-scaling-stroke"' : '';
  const style = preview ? '<style>path,circle{vector-effect:non-scaling-stroke;stroke-width:1.3px}</style>' : '';
  const boards = preview ? Array.from({ length: sheet.count }, (_, i) => `<rect x="${i * (sheet.w + SPACE)}" y="0" width="${sheet.w}" height="${H}" fill="#fff" stroke="#8C7A80" ${width}/>`).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${preview ? '' : `width="${W}mm" height="${H}mm" `}viewBox="${preview && !whole ? `-2 ${f(H - sheet.used[1] - 2)} ${f(sheet.used[0] + 4)} ${f(sheet.used[1] + 4)}` : preview ? `-2 -2 ${W + 4} ${H + 4}` : `0 0 ${W} ${H}`}">${style}${boards}`
    + `<g id="CUT_INSIDE" fill="none" stroke="#0000ff" stroke-width="0.1">${draw(true)}</g>`
    + `<g id="CUT_OUTSIDE" fill="none" stroke="#ff0000" stroke-width="0.1">${draw(false)}</g>`
    + `<g id="NAMES" fill="none" stroke="#000000" stroke-width="0.1">${sheet.labels.map((l) => `<path d="${path(l.points)}"/>`).join('')}</g></svg>`;
}

/** DXF in the old R12 format, which every laser program opens. Units are millimetres. */
export function toDXF(sheet) {
  const out = [];
  const w = (...pairs) => { for (let i = 0; i < pairs.length; i += 2) out.push(pairs[i], pairs[i + 1]); };
  const layers = [['CUT_INSIDE', 5], ['CUT_OUTSIDE', 1], ['NAMES', 7]];
  w(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  w(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB');
  w(0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const [name, color] of layers) w(0, 'LAYER', 2, name, 70, 0, 62, color, 6, 'CONTINUOUS');
  w(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const line = (pts, layer, closed) => {
    w(0, 'POLYLINE', 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, closed ? 1 : 0);
    for (const [x, y] of pts) w(0, 'VERTEX', 8, layer, 10, f(x), 20, f(y), 30, 0);
    w(0, 'SEQEND', 8, layer);
  };
  for (const l of sheet.labels) line(l.points, 'NAMES', false);
  for (const c of sheet.cuts) {
    const layer = c.inside ? 'CUT_INSIDE' : 'CUT_OUTSIDE';
    if (c.circle) w(0, 'CIRCLE', 8, layer, 10, f(c.circle[0]), 20, f(c.circle[1]), 30, 0, 40, f(c.circle[2]));
    else line(c.points, layer, true);
  }
  w(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}

/** Problems that only a laser-cut box can have. */
export function checkLaser(p, result) {
  const out = [];
  if (result.sheet.tooBig.length) out.push({ level: 'bad', text: `Too big for a ${p.sheetW} x ${p.sheetH} mm sheet: ${result.sheet.tooBig.join(', ').toLowerCase()}.` });
  else if (result.sheet.tooMany) out.push({ level: 'bad', text: 'Too many sheets. Make fewer boxes or use a larger sheet.' });
  else if (result.sheet.count > 1) out.push({ level: 'warn', text: `This needs ${result.sheet.count} sheets. They are side by side in the DXF, and the ZIP has one file for each sheet.` });
  if (result.thinnest < p.sheet) out.push({ level: 'warn', text: 'Some fingers are thinner than the material and may break. Make the box taller or use thinner material.' });
  return out;
}
