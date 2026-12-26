// The laser-cut version: six flat panels with finger joints, and the sheet they are cut from.
// The 3D view, the DXF and SVG files and the tests all use the panels made here.
// scad.js writes the same rules as OpenSCAD code.
//
// Three separate settings decide how the joints fit:
//   sheet  thickness of the material = how deep the fingers are
//   play   joint clearance = each finger is this much narrower than its slot
//   kerf   width the laser burns away = outlines grow and holes shrink by half of it, only in the cut files
// Polygons, pyramids and merged boxes get their panels from plates.js.
import { layout, openings, toMesh, ventSlots } from './geometry.js';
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
  if (!isPlain(p)) return buildPlates(wasm, p, { fingers, arrange, area });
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
  return { layout: d, parts, panels, thinnest: thin, sheet: arrange(panels, p) };
}

const area = (pts) => pts.reduce((sum, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return sum + x * b - a * y; }, 0) / 2;

const GAP = 4, LABEL = 5;                                    // space between parts, and height of a name line

/** Puts the panels in rows on as few sheets as it can. */
function arrange(panels, p) {
  const room = p.labels ? LABEL : 0;
  const items = panels.map((panel) => {
    const fits = (w, h) => w + 2 * GAP <= p.sheetW && h + room + 2 * GAP <= p.sheetH;
    const turned = !fits(panel.w, panel.h) && fits(panel.h, panel.w);
    return { panel, turned, w: turned ? panel.h : panel.w, h: (turned ? panel.w : panel.h) + room, fits: turned || fits(panel.w, panel.h) };
  }).sort((a, b) => b.h - a.h || b.w - a.w);
  const sheets = [];
  for (const it of items) {
    let spot = null;
    for (const s of sheets) {
      const row = s.rows.find((r) => r.x + it.w + GAP <= p.sheetW && it.h <= r.h);
      if (row) { spot = [s, row]; break; }
      const y = s.rows.reduce((sum, r) => sum + r.h + GAP, GAP);
      if (y + it.h + GAP <= p.sheetH) { const r = { x: GAP, y, h: it.h }; s.rows.push(r); spot = [s, r]; break; }
    }
    if (!spot) { const r = { x: GAP, y: GAP, h: it.h }; const s = { rows: [r] }; sheets.push(s); spot = [s, r]; }
    const [s, r] = spot;
    it.sheet = sheets.indexOf(s);
    it.x = r.x;
    it.y = r.y;
    r.x += it.w + GAP;
  }
  // Everything in one drawing. A second sheet is drawn to the right of the first.
  const cuts = [], labels = [];
  let length = 0;
  for (const it of items) {
    const ox = it.x + it.sheet * (p.sheetW + 20), oy = it.y + room;
    const move = ([x, y]) => (it.turned ? [ox + it.panel.h - y, oy + x] : [ox + x, oy + y]);
    for (const c of it.panel.contours) {
      if (c.circle) {
        const [cx, cy, r] = c.circle;
        cuts.push({ inside: c.inside, circle: [...move([cx, cy]), r] });
        length += 2 * Math.PI * r;
      } else {
        const points = c.points.map(move);
        cuts.push({ inside: c.inside, points });
        length += points.reduce((sum, a, i) => { const b = points[(i + 1) % points.length]; return sum + Math.hypot(a[0] - b[0], a[1] - b[1]); }, 0);
      }
    }
    if (p.labels) labels.push(...letters(it.panel.name, ox + 1, it.y + 0.5, 3.5));
  }
  const used = [0, 1].map((i) => Math.max(...items.map((it) => (i ? it.y + it.h : it.x + it.sheet * (p.sheetW + 20) + it.w))) + GAP);
  cuts.sort((a, b) => b.inside - a.inside);                  // holes first, so parts do not move while they are cut
  return { cuts, labels, count: sheets.length, tooBig: items.filter((i) => !i.fits).map((i) => i.panel.name), length, used, w: p.sheetW, h: p.sheetH };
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

/** SVG in real millimetres; the preview shows only the used corner of the sheet. Blue = holes (cut first), red = outlines (cut last), black = names. */
export function toSVG(sheet, preview = false) {
  const W = sheet.count * (sheet.w + 20) - 20, H = sheet.h;
  const path = (pts, close) => `M${pts.map(([x, y]) => `${f(x)},${f(H - y)}`).join('L')}${close ? 'Z' : ''}`;
  const draw = (inside) => sheet.cuts.filter((c) => c.inside === inside).map((c) => (c.circle
    ? `<circle cx="${f(c.circle[0])}" cy="${f(H - c.circle[1])}" r="${f(c.circle[2])}"/>` : `<path d="${path(c.points, true)}"/>`)).join('');
  const width = preview ? 'vector-effect="non-scaling-stroke"' : '';
  const style = preview ? '<style>path,circle{vector-effect:non-scaling-stroke;stroke-width:1.3px}</style>' : '';
  const boards = preview ? Array.from({ length: sheet.count }, (_, i) => `<rect x="${i * (sheet.w + 20)}" y="0" width="${sheet.w}" height="${H}" fill="#fff" stroke="#8C7A80" ${width}/>`).join('') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${preview ? '' : `width="${W}mm" height="${H}mm" `}viewBox="${preview ? `-2 ${f(H - sheet.used[1] - 2)} ${f(sheet.used[0] + 4)} ${f(sheet.used[1] + 4)}` : `0 0 ${W} ${H}`}">${style}${boards}`
    + `<g id="CUT_INSIDE" fill="none" stroke="#0000ff" stroke-width="0.1">${draw(true)}</g>`
    + `<g id="CUT_OUTSIDE" fill="none" stroke="#ff0000" stroke-width="0.1">${draw(false)}</g>`
    + `<g id="NAMES" fill="none" stroke="#000000" stroke-width="0.1">${sheet.labels.map((l) => `<path d="${path(l)}"/>`).join('')}</g></svg>`;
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
  for (const l of sheet.labels) line(l, 'NAMES', false);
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
  else if (result.sheet.count > 1) out.push({ level: 'warn', text: `This needs ${result.sheet.count} sheets. They are side by side in the file.` });
  if (result.thinnest < p.sheet) out.push({ level: 'warn', text: 'Some fingers are thinner than the material and may break. Make the box taller or use thinner material.' });
  return out;
}
