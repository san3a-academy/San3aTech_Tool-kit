// Packs flat parts on sheets, close together and turned when that saves material.
//
// Every part becomes a grid of 1 mm squares (rounded up, so the real gap is never smaller than asked).
// Parts go in one by one, each to the lowest free place, so parts of any shape can fill each other's corners.
// Several orders are tried and the best one is kept: the fewest sheets, then the smallest used area.

const MARGIN = 4;                                 // free edge of the sheet
const MAX_SHEETS = 60;

const turned = (pts, q) => pts.map(([x, y]) => [[x, y], [-y, x], [-x, -y], [y, -x]][q]);

/** The squares that a shape touches, as [row][from, to, from, to...]. `polys` are the outer lines, grown by half the gap. */
function raster(polys) {
  const all = polys.flat(), x0 = Math.min(...all.map((q) => q[0])), y0 = Math.min(...all.map((q) => q[1]));
  const w = Math.ceil(Math.max(...all.map((q) => q[0])) - x0 - 1e-6), h = Math.ceil(Math.max(...all.map((q) => q[1])) - y0 - 1e-6);
  const cells = Array.from({ length: h }, () => new Uint8Array(w));
  const mark = (row, a, b) => cells[row].fill(1, Math.max(0, Math.floor(a + 1e-6)), Math.max(Math.floor(a + 1e-6) + 1, Math.ceil(b - 1e-6)));
  for (const poly of polys) {
    const pts = poly.map(([x, y]) => [x - x0, y - y0]), hits = Array.from({ length: h }, () => []);
    pts.forEach(([ax, ay], i) => {
      let [bx, by] = pts[(i + 1) % pts.length];
      if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
      const at = (y) => (by - ay < 1e-9 ? ax : ax + (bx - ax) * (y - ay) / (by - ay));
      for (let r = Math.max(0, Math.floor(ay + 1e-6)); r < Math.min(h, Math.max(Math.floor(ay + 1e-6) + 1, Math.ceil(by - 1e-6))); r++) {
        const u = at(Math.max(ay, r)), v = by - ay < 1e-9 ? bx : at(Math.min(by, r + 1));
        mark(r, Math.min(u, v), Math.max(u, v));
        if (ay <= r + 0.5 && by > r + 0.5) hits[r].push(at(r + 0.5));
      }
    });
    hits.forEach((xs, r) => { xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) mark(r, xs[i], xs[i + 1]); });
  }
  const rows = cells.map((line) => { const runs = []; for (let i = 0; i < w; i++) if (line[i] && !line[i - 1]) { let j = i; while (line[j]) j++; runs.push(i, j); i = j; } return runs; });
  return { w, h, rows, x0, y0, real: Math.max(...all.map((q) => q[0])) - x0 };
}

/** One sheet. last[y * W + x] is the nearest taken square at or before x, or -1. */
class Sheet {
  constructor(W, H) { this.W = W; this.H = H; this.last = new Int16Array(W * H).fill(-1); this.from = new Map(); this.top = 0; this.right = 0; }
  /** The lowest free place for a shape, then the one furthest to the left. */
  find(shape, key) {
    const { W, H, last } = this, { w, h, rows } = shape;
    let [x, y] = this.from.get(key) ?? [0, 0], hot = 0;           // a sheet only gets fuller, so earlier places stay taken
    for (; y + h <= H; y++, x = 0) {
      next: while (x + w <= W) {
        for (let k = 0; k < h; k++) {
          const r = (hot + k) % h, runs = rows[r], line = (y + r) * W;
          for (let i = 0; i < runs.length; i += 2) {
            const taken = last[line + x + runs[i + 1] - 1];
            if (taken >= x + runs[i]) { x = taken - runs[i] + 1; hot = r; continue next; }
          }
        }
        this.from.set(key, [x, y]);
        return [x, y];
      }
    }
    this.from.set(key, [0, H]);
    return null;
  }
  put({ w, h, rows }, x, y) {
    const { W, last } = this;
    rows.forEach((runs, r) => {
      const line = (y + r) * W;
      for (let i = 0; i < runs.length; i += 2) {
        const a = x + runs[i], b = x + runs[i + 1];
        for (let c = a; c < b; c++) last[line + c] = c;
        for (let c = b; c < W && last[line + c] < b - 1; c++) last[line + c] = b - 1;
      }
    });
    this.top = Math.max(this.top, y + h);
    this.right = Math.max(this.right, x + w);
  }
}

/**
 * parts: [{key, polys, w, h, area}], the outer lines of each part, already grown by gap / 2.
 * Returns {places: [{part, sheet, turn, x, y}], sheets, tooBig}. A point q of the part lands on
 * turned(q, turn) + [x, y]. Parts that are larger than the sheet are listed in tooBig and placed alone.
 */
export function nest(parts, { W, H, gap, copies = 1, limit = 500, maxSheets = MAX_SHEETS }) {
  const start = Date.now(), cols = Math.floor(W - 2 * MARGIN + gap), rowsH = Math.floor(H - 2 * MARGIN + gap);
  const kinds = parts.map((part, i) => ({ part, i, shapes: [0, 1, 2, 3].map((q) => raster(part.polys.map((pts) => turned(pts, q)))) }));
  const fits = (k) => k.shapes.some((s) => s.w <= cols && s.h <= rowsH);
  const big = kinds.filter((k) => !fits(k)), rest = kinds.filter(fits);

  const run = (order, flip) => {
    const SW = flip ? rowsH : cols, SH = flip ? cols : rowsH, sheets = [], places = [];
    for (const kind of order) for (let c = 0; c < copies; c++) {
      let done = false;
      for (let n = 0; !done; n++) {
        if (n === sheets.length) { if (n === maxSheets) return null; sheets.push(new Sheet(SW, SH)); }
        let best = null;
        kind.shapes.forEach((shape, turn) => {
          const at = sheets[n].find(shape, `${kind.i}/${turn}`);
          if (at && (!best || at[1] + shape.h < best.at[1] + best.shape.h || (at[1] + shape.h === best.at[1] + best.shape.h && at[0] + shape.w < best.at[0] + best.shape.w))) best = { at, shape, turn };
        });
        if (!best) continue;
        sheets[n].put(best.shape, ...best.at);
        places.push({ kind, n, ...best, flip });
        done = true;
      }
    }
    return { places, sheets, flip, cost: (sheets.length - 1) * SW * SH * 4 + (sheets.at(-1) ? sheets.at(-1).top * SW : 0) };
  };
  const by = (value) => [...rest].sort((a, b) => value(b) - value(a));
  const tall = ({ shapes: [s] }) => Math.max(s.w, s.h) * 1e4 + Math.min(s.w, s.h), flat = ({ shapes: [s] }) => Math.min(s.w, s.h) * 1e4 + Math.max(s.w, s.h);
  let best = null;
  if (rest.length) for (const order of [by((k) => k.part.area), by(flat), by(tall)]) for (const flip of [false, true]) {
    if (best && Date.now() - start > limit) break;
    const r = run(order, flip);
    if (r && (!best || r.cost < best.cost)) best = r;
  }
  if (!best && rest.length) return { places: [], sheets: 1, tooMany: true, tooBig: big.map((k) => k.part) };
  // A flipped sheet was packed lying on its side. A quarter turn back puts (u, v) at (v, height - u)
  const edge = MARGIN - gap / 2;
  const places = (best?.places ?? []).map(({ kind, n, at: [u, v], shape, turn, flip }) => {
    if (!flip) return { part: kind.part, sheet: n, turn, x: u - shape.x0 + edge, y: v - shape.y0 + edge };
    const back = kind.shapes[(turn + 3) % 4];
    return { part: kind.part, sheet: n, turn: (turn + 3) % 4, x: v - back.x0 + edge, y: rowsH - u - shape.real - back.y0 + edge };
  });
  let count = best?.sheets.length ?? 0;
  for (const k of big) for (let c = 0; c < copies; c++) places.push({ part: k.part, sheet: count++, turn: 0, x: MARGIN - Math.min(...k.part.polys.flat().map((q) => q[0])), y: MARGIN - Math.min(...k.part.polys.flat().map((q) => q[1])) });
  return { places, sheets: count, tooBig: big.map((k) => k.part) };
}
export const spin = turned;
