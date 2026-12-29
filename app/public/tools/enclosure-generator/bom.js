// The list of everything the project needs: electronics, wires, screws and the parts of the box.
// The page shows it as a table and saves it as CSV for Google Sheets or Excel.
import { BENCH_PARTS } from './bench.js';
import { BOARDS, PARTS } from './boards.js';
import { openings } from './geometry.js';
import { holderOf, screwLength } from './holders.js';
import { joints, routes } from './wiring.js';

const mm = (n) => Math.round(n * 10) / 10;
const PLA = 1.24 / 1000;                          // grams per mm3
const NOT_A_PART = ['rect', 'round', 'cable'];

/** Screws, nuts and other small things that hold the box together, for one box: [{item, qty}]. */
export function fasteners(p, d) {
  const list = [], put = (item, qty) => list.push({ item, qty });
  if (d.laser) {
    if (d.mount === 'posts' && d.holes.length) {
      put(`${p.screw} x ${Math.ceil((p.sheet + p.under + p.t + 3) / 2) * 2} mm screws with nuts`, d.holes.length);
      if (p.under > 0) put(`${mm(p.under)} mm spacers`, d.holes.length);
    }
    if (d.mount === 'ties') put('Zip ties', 2);
    if (d.faces) put('Wood glue', 1);
  } else {
    if (d.corners.length) { put(`M3 x ${Math.ceil((p.lid + 8) / 2) * 2} mm screws`, d.corners.length); if (p.fix === 'insert') put('M3 heat-set inserts', d.corners.length); }
    if (d.holes.length) put(`${p.screw} x ${p.under >= 6 ? 6 : 5} mm screws for the board`, d.holes.length);
  }
  const m3 = {};                                      // screws of the printed holders, by length
  const hold = (h, panel) => { const n = screwLength(h, panel); m3[n] = (m3[n] ?? 0) + h.ears.length; };
  if (d.cradle) hold(d.cradle, d.floor);
  p.cuts.forEach((c) => { const h = holderOf(p, c); if (h) hold(h, { lid: d.lidT, floor: d.floor }[c.face] ?? d.wall); });
  for (const [size, n] of Object.entries(m3)) put(`M3 x ${size} mm screws with nuts for the printed holders`, n);
  const one = {};                                     // the single screw of modules such as the IR sensor
  let spacers = 0;
  p.cuts.forEach((c) => {
    const { one: single, lift } = PARTS[c.part], panel = { lid: d.lidT, floor: d.floor }[c.face] ?? d.wall;
    if (!single || c.hold !== 'own' || !c.sy) return;
    const long = [8, 10, 12, 16, 20, 25, 30].find((n) => n >= panel + lift + 1.6 + 2.9) ?? 35, key = `${c.screw} x ${long}`;
    one[key] = (one[key] ?? 0) + 1;
    spacers++;
  });
  for (const [size, n] of Object.entries(one)) put(`${size} mm screws with nuts for the sensor modules`, n);
  if (spacers) put('3 mm spacers for the sensor modules (or a nut and a washer)', spacers);
  const small = {};                                   // screws that hold the components
  p.cuts.filter((c) => !PARTS[c.part].one).forEach((c) => { const n = openings({ ...p, cuts: [c] }, d).filter((o) => o.screw === 'own').length; if (n) small[c.screw] = (small[c.screw] || 0) + n; });
  for (const [size, n] of Object.entries(small)) put(`${size} screws with nuts for the components`, n);
  return list;
}

/** All rows: {group, item, detail, qty, shop}. qty is for one box; `all: true` means it is already for every box. */
export function bom(p, result) {
  const d = result.layout, rows = [], { circuit } = p;
  const put = (group, item, detail = '', qty = 1, more = {}) => {
    const same = rows.find((r) => r.group === group && r.item === item && r.detail === detail);
    if (same) same.qty += qty; else rows.push({ group, item, detail, qty, ...more });
  };
  const E = 'Electronics', W = 'Wires', S = 'Screws and small parts', B = 'Box';

  if (p.board !== 'none') put(E, BOARDS[p.board].name, p.board === 'custom' ? `${mm(p.l)} x ${mm(p.w)} mm` : '');
  const inBox = new Map(p.cuts.filter((c) => c.ref).map((c) => [c.ref, c]));
  for (const q of circuit?.parts ?? []) {
    const plan = BENCH_PARTS[q.type] ?? {}, cut = inBox.get(q.id), swap = plan.swap && !!cut;
    const where = plan.outside ? 'outside the box' : plan.loose ? 'on the wires' : cut ? '' : 'not placed in the box yet';
    put(E, swap ? PARTS[cut.part].name : q.name, [q.value, swap && 'instead of the small push button', where].filter(Boolean).join(', '), 1, { shop: swap ? '' : q.shop });
  }
  for (const c of p.cuts) if (!c.ref && !NOT_A_PART.includes(c.part)) put(E, PARTS[c.part].name);

  if (circuit) {
    const { wires } = routes(p, d), sizes = {};
    for (const w of wires) if (w.buy) sizes[w.buy] = (sizes[w.buy] ?? 0) + 1;
    for (const [cm, n] of Object.entries(sizes)) put(W, `Wire, ${cm} cm`, 'with a female end for the board pins', n);
    const open = wires.filter((w) => !w.buy).length;
    if (open) put(W, 'Wire, length not known yet', 'its part is not placed', open);
    for (const j of joints(circuit)) put(W, `Joint for ${j.label}`, `connector or solder joint for ${j.count} wires`);
  }

  for (const f of fasteners(p, d)) put(S, f.item, '', f.qty);

  if (d.laser) {
    const kinds = result.panels.map((q) => ({ name: q.name, size: [q.w - p.kerf, q.h - p.kerf].map(Math.round).join(' x ') + ' mm' }));
    for (const k of kinds) put(B, `Panel ${k.name.toLowerCase()}`, `${k.size}, ${mm(p.sheet)} mm sheet`);
    put(B, `Sheet ${p.sheetW} x ${p.sheetH} x ${mm(p.sheet)} mm`, `plywood or acrylic, ${Math.round(result.sheet.share * 100)}% of the used area becomes parts`, result.sheet.count, { all: true });
  } else for (const q of result.parts) put(B, q.name, `3D print, up to ${Math.round(q.mesh.volume * PLA)} g PLA`);
  for (const h of result.holders) put(B, h.name, `3D print, about ${Math.max(1, Math.round(h.mesh.volume * PLA))} g PLA each`, h.qty);
  return rows;
}

/** CSV with a price column to fill in. The totals are formulas, so they work in Google Sheets and Excel. */
export function toCSV(rows, copies = 1) {
  // A text that starts with = + - or @ would run as a formula
  const cell = (v) => { const s = String(v).replace(/^[=+\-@\t\r]/, "'$&"); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [['Group', 'Item', 'Details', 'Quantity', 'Unit price', 'Total', 'Shop'].join(',')];
  rows.forEach((r, i) => lines.push([cell(r.group), cell(r.item), cell(r.detail), r.all ? r.qty : r.qty * copies, '', `=D${i + 2}*E${i + 2}`, cell(r.shop ?? '')].join(',')));
  lines.push(['', '', '', '', 'Sum', `=SUM(F2:F${rows.length + 1})`].join(','));
  return `\ufeff${lines.join('\r\n')}\r\n`;       // the mark at the start keeps Arabic and signs right in Excel
}
