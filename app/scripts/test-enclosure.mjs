// Checks the Enclosure Generator without a browser: npm run test:enclosure
// Every design must give one solid piece per part, with the board, connectors and lid fitting.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { register } from 'node:module';

const dir = new URL('../public/tools/enclosure-generator/', import.meta.url);
const { default: Module } = await import(new URL('vendor/manifold.js', dir));
const { BOARDS, EXAMPLES, PARTS, SCREWS } = await import(new URL('boards.js', dir));
const { DEFAULTS, FACES, bodies, boardSettings, build: buildPrint, check, clean, example, layout, makeRoom, openings, place, suggest } = await import(new URL('geometry.js', dir));
const { buildLaser, checkLaser, fillSheet, fingers, oneSheet, toDXF, toSVG } = await import(new URL('laser.js', dir));
const { toSCAD } = await import(new URL('scad.js', dir));
const { toSTL, to3MF } = await import(new URL('export.js', dir));
// models.js imports 'three' by name. The page finds it with an import map, Node with this small hook.
register(`data:text/javascript,export const resolve = (id, ctx, next) => next(id === 'three' ? ${JSON.stringify(new URL('vendor/three.module.min.js', dir).href)} : id, ctx);`);
const THREE = await import(new URL('vendor/three.module.min.js', dir));
const { boardModel, componentModel } = await import(new URL('models.js', dir));
const wasm = await Module({ wasmBinary: await readFile(new URL('vendor/manifold.wasm', dir)) });
wasm.setup();
const { Manifold, Mesh } = wasm;

const design = (extra) => clean({ ...DEFAULTS, method: 'print', ...extra });
const build = (w, p) => { const r = buildPrint(w, p); return { layout: r.layout, base: r.parts[0].mesh, lid: r.parts[1].mesh, lidPrint: r.parts[1].print }; };
const solid = (m) => new Manifold(new Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));
const block = (x, y, z, w, d, h) => Manifold.cube([w, d, h]).translate([x, y, z]);
const overlap = (a, b) => a.intersect(b).volume();

/** Every edge must be used once in each direction, so slicers see a closed shape. */
function assertClosed({ indices: t }, label) {
  const edges = new Map();
  for (let i = 0; i < t.length; i += 3) for (let j = 0; j < 3; j++) {
    const key = `${t[i + j]}>${t[i + (j + 1) % 3]}`;
    edges.set(key, (edges.get(key) || 0) + 1);
  }
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    assert.equal(n, edges.get(`${b}>${a}`), `${label}: open edge ${key}`);
  }
}

for (const board of Object.keys(BOARDS)) for (const close of ['screws', 'snap']) for (const fix of close === 'screws' ? ['pilot', 'insert'] : ['pilot']) {
  test(`${board}, ${close}, ${fix}`, () => {
    for (const extra of [{}, { wall: 1.2, radius: 0 }, { wall: 4, radius: 12, vents: 'both', tabs: true, roomBack: 25 }]) {
      const p = design({ ...boardSettings(board), close, fix, ...extra });
      const r = build(wasm, p), d = r.layout;
      for (const part of ['base', 'lid', 'lidPrint']) {
        assert.equal(r[part].pieces, 1, `${part} is in ${r[part].pieces} pieces`);
        assert.ok(r[part].volume > 0);
        assertClosed(r[part], part);
      }
      const real = solid(r.base).boundingBox();
      assert.ok(Math.abs(real.max[0] - real.min[0] - d.size.x) < 0.1 && Math.abs(real.max[1] - real.min[1] - d.size.y) < 0.1, 'the size shown is wrong');
      const base = solid(r.base), lid = solid(r.lid);
      assert.ok(overlap(base, lid) < 0.01, `lid and box overlap by ${overlap(base, lid)} mm3`);
      assert.ok(Math.abs(solid(r.lidPrint).boundingBox().min[2]) < 1e-3, 'lid must sit on the print bed');
      if (!d.hasBoard) continue;
      const pcb = block(d.bx, d.by, d.pcbZ, p.l, p.w, p.t);
      assert.ok(overlap(base, pcb) < 0.01, `box cuts into the board by ${overlap(base, pcb)} mm3`);
      assert.ok(overlap(lid, pcb) < 0.01, 'lid cuts into the board');
      const parts = block(d.bx, d.by, d.pcbTop, p.l, p.w, p.top);
      assert.ok(overlap(lid, parts) < 0.01, 'lid touches the tallest part');
      for (const q of d.ports) {
        if (!q.body) continue;
        const [w, depth, h] = q.body;
        const body = { left: [d.bx - q.over, d.by + q.at - w / 2, depth, w], right: [d.bx + p.l + q.over - depth, d.by + q.at - w / 2, depth, w], front: [d.bx + q.at - w / 2, d.by - q.over, w, depth] }[q.side];
        const conn = block(body[0], body[1], d.pcbTop, body[2], body[3], h);
        assert.ok(overlap(base, conn) < 0.01 && overlap(lid, conn) < 0.01, `${q.label} hits the case`);
        // Straight path for the plug, from outside to the connector
        const L = 30, pw = q.w - 2.5, ph = q.h - 2.5, z = d.pcbTop + q.z - ph / 2;
        const path = { left: [d.bx - q.over - L, d.by + q.at - pw / 2, L, pw], right: [d.bx + p.l + q.over, d.by + q.at - pw / 2, L, pw], front: [d.bx + q.at - pw / 2, d.by - q.over - L, pw, L] }[q.side];
        const plug = block(path[0], path[1], z, path[2], path[3], ph);
        assert.ok(overlap(base, plug) < 0.01 && overlap(lid, plug) < 0.01, `${q.label}: the plug is blocked`);
      }
    }
  });
}

test('every ready-made part opens a hole on every face', () => {
  const p = { ...boardSettings('none'), l: 180, w: 180, inside: 130 };
  const plain = build(wasm, design(p));
  for (const part of Object.keys(PARTS)) for (const face of FACES) {
    const flat = face === 'lid' || face === 'floor';
    const cut = { part, face, x: 0, z: flat ? (PARTS[part].off ? -PARTS[part].off[1] : 0) : 65 - (face === 'back' ? 0 : PARTS[part].off?.[1] ?? 0), w: PARTS[part].w, h: PARTS[part].h, sx: PARTS[part].sx, sy: PARTS[part].sy, turn: face === 'back' };
    const q = design({ ...p, cuts: [cut] });
    const r = build(wasm, q);
    const [now, before] = face === 'lid' ? [r.lid, plain.lid] : [r.base, plain.base];
    const { screw, shape, fit, snug, one, slot = 0 } = PARTS[part], room = fit ? 2 * (q.fit + q.shrink) : snug ? 2 * q.shrink : 0, W = cut.w + room;
    const hole = SCREWS[screw]?.print;
    const screws = slot ? hole * (hole + slot) : one ? Math.PI * hole ** 2 / 4 : screw ? (cut.sy ? 4 : 2) * Math.PI * SCREWS[screw].print ** 2 / 4 : 0;
    const extra = (PARTS[part].extra ?? []).reduce((t, [, , a, b]) => t + (a + 2 * q.shrink) * (b + 2 * q.shrink), 0);
    const area = screws + extra + { rect: W * (cut.h + room), round: Math.PI * W ** 2 / 4, pair: Math.PI * W ** 2 / 2, none: 0 }[shape];
    const removed = (before.volume - now.volume) / 2;     // walls and lid are 2 mm thick
    assert.ok(Math.abs(removed - area) <= area * 0.05 + 1e-6, `${part} on ${face}: removed ${removed}, expected ${area}`);
    assert.deepEqual(check(q), [], `${part} on ${face}`);
  }
});

test('M3 screws and 0.2 mm tolerance are the defaults', () => {
  assert.deepEqual([DEFAULTS.screw, DEFAULTS.play, DEFAULTS.tol, DEFAULTS.fit, DEFAULTS.shrink], ['M3', 0.2, 0.2, 0.2, 0.2]);
  for (const s of Object.values(SCREWS)) assert.ok(Math.abs(s.clear - s.size - 2 * 0.2) < 1e-9 && s.print === s.size + 1);
  assert.ok(check(clean({ ...boardSettings('pi4'), screw: 'M3' })).some((m) => m.text.includes('do not go through')), 'a screw that is too big is reported');
  for (const b of Object.keys(BOARDS)) assert.deepEqual(check(clean(boardSettings(b))).filter((m) => m.level === 'bad'), [], b);
});

/** Every shape of a model as a box, in the model's own frame. */
function shapes(model) {
  const list = [];
  model.updateMatrixWorld(true);
  model.traverse((o) => { if (o.isInstancedMesh) o.computeBoundingBox(); if (o.isMesh) list.push(o.isInstancedMesh ? o.boundingBox.clone().applyMatrix4(o.matrixWorld) : new THREE.Box3().setFromObject(o)); });
  return list;
}

test('models fit in the space and the opening that the tool plans for them', () => {
  for (const [part, info] of Object.entries(PARTS)) {
    const p = design({ ...boardSettings('none'), l: 200, w: 200, inside: 180, cuts: [{ part, face: 'front', x: 0, z: 90 }] }), c = p.cuts[0], d = layout(p);
    const model = componentModel(c, info, p.wall, SCREWS[c.screw].size);
    assert.equal(!!model, !!info.solid, part);
    if (!model) continue;
    const away = info.shape === 'none' ? 1 : -1, [w, h, depth] = info.body, [ox, oy] = info.off || [0, 0];
    const holes = openings(p, d);
    for (const b of shapes(model)) {
      const inside = away > 0 ? b.max.z : -b.min.z;
      if (inside > 0.05) assert.ok(inside <= depth + 0.01 && b.min.x >= ox - w / 2 - 0.3 && b.max.x <= ox + w / 2 + 0.3 && b.min.y >= oy - h / 2 - 0.3 && b.max.y <= oy + h / 2 + 0.3,
        `${part}: a shape leaves its space, ${JSON.stringify(b)}`);
      if (away < 0 && b.min.z < 0.05 && b.max.z > p.wall - 0.05) {      // goes through the wall
        const u = (b.min.x + b.max.x) / 2 + d.X / 2, v = (b.min.y + b.max.y) / 2 + 90;
        assert.ok(holes.some((o) => Math.abs(o.u - u) + (b.max.x - b.min.x) / 2 <= o.w / 2 + 0.01 && Math.abs(o.v - v) + (b.max.y - b.min.y) / 2 <= o.h / 2 + 0.01), `${part}: does not go through its opening`);
      }
    }
  }
});

test('board models stay inside the box', () => {
  for (const board of Object.keys(BOARDS)) for (const method of ['laser', 'print']) {
    const p = clean({ ...boardSettings(board), method }), d = layout(p);
    for (const b of shapes(boardModel(board, p, d.ports, d.holes))) {
      const at = (n) => [b[n].x + d.bx, b[n].y + d.by, b[n].z + d.pcbZ], lo = at('min'), hi = at('max');
      assert.ok(lo[2] >= d.floor && hi[2] <= d.H && hi[0] <= d.X && hi[1] <= d.Y && lo[1] >= -d.wall - 6.5 && lo[0] >= 0, `${board}, ${method}: ${lo} to ${hi}`);
    }
  }
});

test('the suggested size holds everything and is never bigger', () => {
  const size = (p) => { const s = layout(p).size; return s.x * s.y * s.z; };
  for (const method of ['laser', 'print']) for (const board of ['esp32-30', 'esp32-s3', 'uno', 'none']) {
    let p = clean({ ...boardSettings(board), method });
    for (const [part, face] of [['lcd1602', 'lid'], ['button12', 'front'], ['dht11', 'right'], ['relay', 'floor']]) p = place(p, part, face);
    const big = makeRoom(clean({ ...p, roomRight: 40, roomBack: 40, roomTop: 30, ...(board === 'none' ? { l: 200, w: 150, inside: 90 } : {}) }));
    const s = suggest(big);
    assert.ok(s, `${board}: nothing found`);
    assert.deepEqual(s.cuts.map((c) => [c.part, c.face]), p.cuts.map((c) => [c.part, c.face]));
    assert.deepEqual(check(s), [], board);
    assert.ok(size(s) <= size(p) + 1 && size(s) < size(big), board);
    assert.ok(Math.abs(size(suggest(s)) - size(s)) < 1, `${board}: asking again gives another size`);
  }
});

test('a turned component swaps its width and height', () => {
  const at = (turn, face) => { const p = design({ ...boardSettings('none'), l: 200, w: 200, inside: 90, cuts: [{ part: 'dht11', face, x: 0, z: 45, turn }] }); return { o: openings(p)[0], b: bodies(p)[0] }; };
  const a = at(false, 'front'), b = at(true, 'front'), c = at(true, 'back');
  assert.ok(Math.abs(a.o.w - b.o.h) < 1e-9 && Math.abs(a.o.h - b.o.w) < 1e-9);
  assert.ok(Math.abs((b.b.u[1] - b.b.u[0]) - 40) < 1e-9);
  assert.ok(Math.abs((b.b.u[0] + b.b.u[1]) / 2 - 110.2) < 1e-9 && Math.abs((c.b.u[0] + c.b.u[1]) / 2 - 89.8) < 1e-9, 'pins point right, seen from outside');
});

test('left and right are as seen from outside', () => {
  const p = { ...boardSettings('none'), close: 'snap' };
  for (const [face, axis, sign] of [['front', 0, 1], ['back', 0, -1], ['left', 1, -1], ['right', 1, 1]]) {
    const q = design({ ...p, cuts: [{ part: 'round', face, x: 15, z: 15, w: 10, h: 10 }] });
    const r = build(wasm, q), d = r.layout;
    const c = [d.X / 2, d.Y / 2, 15];
    c[axis] += sign * 15;
    c[1 - axis] = { front: -1, back: d.Y + 1, left: -1, right: d.X + 1 }[face];
    assert.ok(overlap(solid(r.base), block(c[0] - 0.5, c[1] - 0.5, 14.5, 1, 1, 1)) < 1e-6, face);
  }
});

test('problems are reported', () => {
  const far = design({ cuts: [{ part: 'round', face: 'front', x: 100, z: 10, w: 10, h: 10 }] });
  assert.equal(check(far)[0].level, 'bad');
  assert.ok(check(design({ roomLeft: 20 })).some((m) => m.text.includes('further from the wall')));
});

test('bad values from a link are cleaned', () => {
  const p = clean({ wall: 1e9, l: 'x', board: '__proto__', name: 'a'.repeat(99), tabs: 'yes', cuts: [{ part: 'constructor', face: 'front' }, null, { part: 'led', face: 'lid', w: NaN }] });
  assert.equal(p.wall, 6); assert.equal(p.l, DEFAULTS.l); assert.equal(p.board, DEFAULTS.board);
  assert.equal(p.name.length, 40); assert.equal(p.tabs, false); assert.equal(p.cuts.length, 1); assert.equal(p.cuts[0].w, PARTS.led.w);
  assert.doesNotThrow(() => clean(null));
});

test('files have the right shape', async () => {
  const r = build(wasm, design({}));
  const stl = await toSTL(r.base).arrayBuffer();
  assert.equal(stl.byteLength, 84 + r.base.indices.length / 3 * 50);
  const mf = new Uint8Array(await to3MF([{ name: 'box', mesh: r.base }, { name: 'lid', mesh: r.lidPrint }]).arrayBuffer());
  assert.deepEqual([...mf.slice(0, 4)], [0x50, 0x4b, 3, 4]);
});

// ---------- Laser-cut version ----------
const polyArea = (c) => (c.circle ? Math.PI * c.circle[2] ** 2 : Math.abs(c.points.reduce((t, [x, y], i) => { const [a, b] = c.points[(i + 1) % c.points.length]; return t + x * b - a * y; }, 0) / 2));
const laser = (extra) => clean({ ...DEFAULTS, method: 'laser', ...extra });

for (const board of Object.keys(BOARDS)) test(`laser: ${board}`, () => {
  for (const extra of [{}, { sheet: 6, play: 0 }, { sheet: 2, vents: 'both', roomBack: 30 }]) {
    const p = laser({ ...boardSettings(board), ...extra });
    const r = buildLaser(wasm, p), d = r.layout;
    assert.equal(r.parts.length, 6);
    const solids = r.parts.map((x) => { assert.equal(x.mesh.pieces, 1, `${x.id} is in pieces`); assertClosed(x.mesh, x.id); return solid(x.mesh); });
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) assert.ok(overlap(solids[i], solids[j]) < 0.01, `${r.parts[i].id} and ${r.parts[j].id} overlap`);
    if (!d.hasBoard) continue;
    const pcb = block(d.bx, d.by, d.pcbZ, p.l, p.w, p.t + p.top);
    for (const x of solids) assert.ok(overlap(x, pcb) < 0.01, 'a panel cuts into the board');
  }
});

test('laser: with no clearance the fingers fill the whole shell', () => {
  for (const sheet of [2, 3, 6]) {
    const p = laser({ ...boardSettings('none'), sheet, play: 0 });
    const r = buildLaser(wasm, p), { outer: o, X, Y, H } = r.layout;
    const total = r.parts.reduce((t, x) => t + x.mesh.volume, 0);
    assert.ok(Math.abs(total - (o.x * o.y * o.z - X * Y * (H - sheet))) < 0.5);
  }
});

test('laser: clearance and kerf do separate jobs', () => {
  const base = { ...boardSettings('none'), l: 90, w: 60, cuts: [{ part: 'round', face: 'front', x: 0, z: 15, w: 10 }] };
  const run = (extra) => buildLaser(wasm, laser({ ...base, ...extra }));
  const a = run({ play: 0, kerf: 0 }), b = run({ play: 0.2, kerf: 0 }), c = run({ play: 0, kerf: 0.2 });
  const vol = (r) => r.parts.reduce((t, x) => t + x.mesh.volume, 0);
  assert.ok(vol(b) < vol(a), 'clearance makes the parts smaller');
  assert.ok(Math.abs(vol(c) - vol(a)) < 0.01, 'kerf must not change the finished parts');
  const front = (r) => r.panels.find((x) => x.id === 'front');
  assert.ok(Math.abs(front(c).w - front(a).w - 0.2) < 1e-6, 'outline grows by the kerf');
  const hole = (r) => front(r).contours.find((x) => x.circle).circle[2];
  assert.ok(Math.abs(hole(a) - 5) < 1e-6 && Math.abs(hole(c) - 4.9) < 1e-6, 'holes shrink by half the kerf');
});

/** Every part lies on its sheet, and the space between two parts is at least `gap` minus the 0.1 mm of rounding. */
function checkSheet(sheet, gap, name) {
  const grown = sheet.cuts.filter((c) => !c.inside).map((c) => {
    const x = c.points.map((q) => q[0]), y = c.points.map((q) => q[1]), left = c.sheet * (sheet.w + 20);
    const box = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
    assert.ok(box[0] >= left && box[2] <= left + sheet.w && box[1] >= 0 && box[3] <= sheet.h, `${name}: part off the sheet`);
    return { box, shape: wasm.CrossSection.ofPolygons([polyArea2(c.points) < 0 ? [...c.points].reverse() : c.points]).offset(gap / 2 - 0.05, 'Round') };
  });
  grown.forEach((a, i) => grown.forEach((b, j) => {
    if (j <= i || a.box[2] + gap < b.box[0] || b.box[2] + gap < a.box[0] || a.box[3] + gap < b.box[1] || b.box[3] + gap < a.box[1]) return;
    assert.ok(a.shape.intersect(b.shape).area() < 1e-6, `${name}: two parts are closer than ${gap} mm`);
  }));
}
const polyArea2 = (pts) => pts.reduce((sum, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return sum + x * b - a * y; }, 0);

test('laser: parts stay on their sheet and do not touch', () => {
  for (const id of Object.keys(EXAMPLES)) for (const [sheetW, sheetH] of [[600, 400], [300, 200]]) {
    const r = buildLaser(wasm, example(id, { method: 'laser', sheetW, sheetH }));
    assert.deepEqual(r.sheet.tooBig, []);
    assert.equal(r.sheet.cuts.filter((c) => !c.inside).length, r.panels.length);
    checkSheet(r.sheet, 2, id);
    const cutArea = (r.sheet.cuts.filter((c) => !c.inside).reduce((t, c) => t + polyArea(c), 0) - r.sheet.cuts.filter((c) => c.inside).reduce((t, c) => t + polyArea(c), 0));
    const panelArea = r.panels.reduce((t, x) => t + x.contours.reduce((u, c) => u + (c.inside ? -1 : 1) * polyArea(c), 0), 0);
    assert.ok(Math.abs(cutArea - panelArea) < 0.01);
  }
});

test('laser: copies keep their distance, a sheet can be filled, and every sheet can be saved alone', () => {
  for (const id of Object.keys(EXAMPLES)) {
    const p = example(id, { method: 'laser', gap: 1 }), one = buildLaser(wasm, p), n = fillSheet(wasm, p, one.panels);
    assert.ok(n >= 3, `${id}: only ${n} boxes on a sheet`);
    const full = buildLaser(wasm, clean({ ...p, copies: n })), more = buildLaser(wasm, clean({ ...p, copies: n + 1 }));
    assert.equal(full.sheet.count, 1);
    assert.equal(more.sheet.count, 2);
    assert.equal(full.sheet.cuts.length, n * one.sheet.cuts.length);
    checkSheet(more.sheet, 1, `${id} x ${n + 1}`);
    const sheets = [0, 1].map((i) => oneSheet(more.sheet, i));
    assert.equal(sheets[0].cuts.length + sheets[1].cuts.length, more.sheet.cuts.length);
    for (const s of sheets) for (const c of s.cuts) for (const [x, y] of c.points ?? [c.circle]) assert.ok(x > 0 && x < p.sheetW && y > 0 && y < p.sheetH);
  }
});

for (const method of ['laser', 'print']) for (const id of Object.keys(EXAMPLES)) test(`example ${id}, ${method}: no problems, everything fits`, () => {
  const p = example(id, { method });
  assert.equal(p.cuts.length, EXAMPLES[id].add.length);
  assert.deepEqual(check(p), []);
  if (method === 'laser') { const r = buildLaser(wasm, p); assert.deepEqual(checkLaser(p, r), []); assert.equal(r.sheet.count, 1); }
  else { const r = buildPrint(wasm, p); assert.ok(r.parts.every((x) => x.mesh.pieces === 1)); }
});

test('any component can be added to any face of any board', () => {
  for (const board of Object.keys(BOARDS)) for (const part of Object.keys(PARTS)) for (const face of FACES) {
    const p = place(laser(boardSettings(board)), part, face);
    const bad = check(p).filter((m) => m.level === 'bad');
    assert.deepEqual(bad, [], `${part} on ${face} of ${board}`);
  }
});

test('DXF is well formed and holds the same shapes as the SVG', () => {
  const r = buildLaser(wasm, example('smart-home'));
  const dxf = toDXF(r.sheet).trim().split('\r\n'), svg = toSVG(r.sheet);
  assert.equal(dxf.length % 2, 0);
  const kinds = dxf.filter((_, i) => i % 2 && dxf[i - 1] === '0');
  const count = (k) => kinds.filter((x) => x === k).length;
  assert.equal(count('CIRCLE'), (svg.match(/<circle/g) || []).length);
  assert.equal(count('POLYLINE'), (svg.match(/<path/g) || []).length);
  assert.ok(count('CIRCLE') >= 10);
});

const hasScad = spawnSync('openscad', ['--version']).status === 0;
test('OpenSCAD draws exactly the same panels', { skip: !hasScad && 'OpenSCAD is not installed' }, () => {
  const { CrossSection } = wasm;
  const tmp = mkdtempSync(join(tmpdir(), 'enclosure-'));
  const designs = [example('smart-home'), clean({ ...example('distance-alarm'), sheet: 4, play: 0.2, vents: 'both' }), laser({ ...boardSettings('esp32-s3'), kerf: 0 })];
  designs.forEach((p, n) => {
    writeFileSync(join(tmp, `d${n}.scad`), toSCAD(p));
    const r = buildLaser(wasm, { ...p, kerf: 0 });
    for (const panel of r.panels) {
      writeFileSync(join(tmp, 'one.scad'), `use <d${n}.scad>\n${panel.id}_part();`);
      execFileSync('openscad', ['-o', join(tmp, 'one.svg'), join(tmp, 'one.scad')], { stdio: 'pipe' });
      const d = readFileSync(join(tmp, 'one.svg'), 'utf8').match(/<path d="([^"]*)"/)[1];
      const polys = d.split('M').slice(1).map((s) => (s.match(/-?[\d.]+(?:e-?\d+)?,-?[\d.]+(?:e-?\d+)?/g) || []).map((t) => { const [x, y] = t.split(',').map(Number); return [x, -y]; }));
      const theirs = new CrossSection(polys, 'EvenOdd');
      // Our panel: undo the mirror and the shift that the cut sheet uses
      const mirror = ['back', 'left', 'floor'].includes(panel.id), T = p.sheet;
      const back = ([x, y]) => [(mirror ? panel.w - x : x) - T, y - T];
      const ours = new CrossSection(panel.contours.map((c) => (c.circle ? Array.from({ length: 48 }, (_, i) => back([c.circle[0] + c.circle[2] * Math.cos(i * Math.PI / 24), c.circle[1] + c.circle[2] * Math.sin(i * Math.PI / 24)])) : c.points.map(back))), 'EvenOdd');
      const diff = ours.subtract(theirs).area() + theirs.subtract(ours).area();
      assert.ok(ours.area() > 100 && diff < 0.5, `design ${n}, ${panel.id}: ${diff} mm2 different`);
    }
  });
});
