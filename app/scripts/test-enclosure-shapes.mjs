// Checks the polygons, pyramids, roofs and merged boxes of the Enclosure Generator: npm run test:enclosure
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = new URL('../public/tools/enclosure-generator/', import.meta.url);
const load = (name) => import(new URL(name, dir));
const { default: Module } = await load('vendor/manifold.js');
const { PARTS } = await load('boards.js');
const { DEFAULTS, bodies, boardSettings, build, check, clean, faceList, layout, openings, place, reshape, suggest } = await load('geometry.js');
const { buildLaser, toDXF } = await load('laser.js');
const { toSCAD } = await load('scad.js');
const { jointSizes } = await load('plates.js');
const { areaOf, mergeShapes, outlineAt, regular } = await load('shapes.js');
const wasm = await Module({ wasmBinary: await readFile(new URL('vendor/manifold.wasm', dir)) });
wasm.setup();
const { CrossSection, Manifold, Mesh } = wasm;

const solid = (m) => new Manifold(new Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));
const overlap = (a, b) => a.intersect(b).volume();
const design = (board, extra) => clean({ ...DEFAULTS, ...boardSettings(board), ...(board === 'none' ? { l: 90, w: 70, inside: 40 } : {}), ...extra });

const SHAPES = {
  triangle: { shape: 'polygon', sides: 3 }, pentagon: { shape: 'polygon', sides: 5 }, hexagon: { shape: 'polygon', sides: 6 }, octagon: { shape: 'polygon', sides: 8 }, twelve: { shape: 'polygon', sides: 12 },
  pyramid: { taper: 45, roof: 40, follow: true }, 'steep pyramid': { taper: 65 }, 'hexagon pyramid': { shape: 'polygon', sides: 6, taper: 40 }, house: { roof: 40 }, 'octagon tower': { shape: 'polygon', sides: 8, roof: 60 },
  L: { add: [{ kind: 'box', on: 2, w: 40, out: 50, shift: -20 }] }, T: { add: [{ kind: 'box', on: 1, w: 34, out: 40, shift: 0 }] },
  plus: { add: [1, 2, 3, 4].map((on) => ({ kind: 'box', on, w: 30, out: 30, shift: 0 })) },
  'box and hexagon': { add: [{ kind: 'polygon', sides: 6, on: 3, w: 40, out: 32 }] },
  'hexagon and box': { shape: 'polygon', sides: 6, add: [{ kind: 'box', on: 3, w: 60, out: 40 }] }
};
/** Boxes that are big enough for good joints. */
const good = (p) => !check(p).some((m) => /too small for good joints/.test(m.text));

test('merged outlines are the same as the ones from the 3D engine', () => {
  let seed = 7;
  const random = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  for (let i = 0; i < 300; i++) {
    const shapes = [{ id: 'a', pts: regular(Math.round(random(3, 9)), [0, 0], 40, random(0, 360)) }];
    for (const id of 'bcd'.slice(0, 1 + (i % 3))) {
      const a = random(0, 6.28), r = random(20, 55);
      shapes.push({ id, pts: regular(Math.round(random(3, 9)), [r * Math.cos(a), r * Math.sin(a)], random(15, 40), i % 5 ? random(0, 360) : 0) });
    }
    const walls = mergeShapes(shapes), whole = CrossSection.union(shapes.map((s) => CrossSection.ofPolygons([s.pts], 'NonZero')));
    const outline = Math.max(...whole.toPolygons().map(areaOf));        // the outer line, without holes
    assert.ok(Math.abs(areaOf(walls.map((w) => w.a)) - outline) < 0.05, `case ${i}`);
    walls.forEach((w, j) => assert.ok(Math.hypot(w.b[0] - walls[(j + 1) % walls.length].a[0], w.b[1] - walls[(j + 1) % walls.length].a[1]) < 0.01));
    assert.equal(new Set(walls.map((w) => w.id)).size, walls.length, 'every wall has its own name');
  }
});

test('a finger ends at the outside of the corner at every angle', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(jointSizes(Math.PI / 2, 3).reach, 3);
  near(jointSizes(Math.PI / 2, 3).back, 0);
  near(jointSizes(Math.PI / 3, 3).reach, Math.sqrt(3));
  near(jointSizes(Math.PI / 2, 3, true).reach, 0);
  near(jointSizes(Math.PI / 2, 3, true).back, 3);
});

for (const [name, shape] of Object.entries(SHAPES)) {
  test(`${name}, laser: panels fit together`, () => {
    for (const board of ['none', 'esp32-30', 'uno']) for (const sheet of [3, 5]) {
      const p = design(board, { ...shape, method: 'laser', sheet, play: 0 }), r = buildLaser(wasm, p), d = r.layout;
      if (!good(p)) continue;
      assert.equal(r.parts.length, d.walls.length + 2 + (d.roofH ? d.walls.length : 0));
      const solids = r.parts.map((x) => { assert.equal(x.mesh.pieces, 1, `${x.name} is in pieces`); return solid(x.mesh); });
      for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
        const v = overlap(solids[i], solids[j]);
        assert.ok(v < 0.05, `${board} ${sheet}: ${r.parts[i].name} and ${r.parts[j].name} overlap ${v.toFixed(2)} mm3`);
      }
      // Nothing sticks out of a straight box, and the board has its space
      if (d.taper === 1) {
        const hull = Manifold.extrude(CrossSection.ofPolygons([outlineAt(d, 0, sheet + 0.01)], 'NonZero'), d.H + sheet + 0.02).translate([0, 0, -0.01]);
        r.parts.forEach((x, i) => { if (!x.id.startsWith('roof')) assert.ok(solids[i].subtract(hull).volume() < 0.05, `${x.name} sticks out`); });
      }
      if (d.hasBoard) { const pcb = Manifold.cube([p.l, p.w, p.t + p.top]).translate([d.bx, d.by, d.pcbZ]); r.parts.forEach((x, i) => assert.ok(overlap(solids[i], pcb) < 0.01, `${x.name} cuts into the board`)); }
      // Every pair of neighbouring walls is held together by fingers: each reaches over the other's end
      const wallArea = d.walls.map((f) => areaOf(f.poly));
      d.walls.forEach((f, i) => assert.ok(r.parts[i].mesh.volume / sheet > wallArea[i] * 0.6));
    }
  });

  test(`${name}, print: box and lid are solid, fit and hold the board`, () => {
    for (const board of ['none', 'esp32-30', 'uno']) for (const close of ['screws', 'snap']) {
      const p = design(board, { ...shape, method: 'print', close }), r = build(wasm, p), d = r.layout;
      const [box, lid, roof] = r.parts.map((x) => { assert.equal(x.mesh.pieces, 1, `${board} ${close}: ${x.name} is in pieces`); return solid(x.mesh); });
      // Snap ridges sit in their grooves; everything else has a gap
      assert.ok(overlap(box, lid) < 0.05, `${board} ${close}: the lid does not fit, ${overlap(box, lid).toFixed(2)} mm3`);
      assert.equal(!!roof, d.roofH > 0);
      if (roof) assert.ok(overlap(roof, lid) < 0.05);
      if (d.hasBoard) {
        const over = d.board.overhang?.right || 0, pcb = Manifold.cube([p.l + over, p.w, p.t + p.top]).translate([d.bx, d.by, d.pcbZ + 0.01]);
        const box2 = build(wasm, { ...p, mount: 'none' }).parts.map((x) => solid(x.mesh));
        assert.ok(overlap(box2[0], pcb) < 0.01 && overlap(box2[1], pcb) < 0.01, `${board} ${close}: something is in the way of the board`);
      }
      for (const x of r.parts) if (x.print) { const z = solid(x.print).boundingBox().min[2]; assert.ok(Math.abs(z) < 0.01, `${x.name} lies on the print bed`); }
    }
  });
}

for (const [name, shape] of Object.entries(SHAPES)) test(`${name}: components find a place on every wall`, () => {
  for (const method of ['laser', 'print']) for (const board of ['none', 'esp32-30']) {
    const p = design(board, { ...shape, method, close: 'snap' });
    for (const { id } of faceList(p)) for (const part of ['oled', 'dht11', 'button12', 'ultrasonic']) {
      if (id === 'lid' && p.roof) continue;
      const q = place(p, part, id);
      if (!layout(q).faces[id]) continue;                    // a small merged shape can be swallowed when the box grows
      assert.equal(q.cuts.length, 1);
      assert.equal(q.cuts[0].face, id);
      const wrong = check(q).filter((m) => m.level === 'bad' && !/too small/.test(m.text) || m.fix);
      assert.deepEqual(wrong, [], `${part} on ${id}, ${board}, ${method}`);
    }
  }
});

test('component openings go through the panel at the right place on a leaning wall', () => {
  const p = place(design('none', { taper: 40, method: 'print', close: 'snap' }), 'button12', 'a1');
  const r = build(wasm, p), d = r.layout, f = d.faces.a1, o = openings(p, d)[0];
  const at = [0, 1, 2].map((i) => f.o[i] + f.U[i] * o.u + f.V[i] * o.v);
  const plug = Manifold.cylinder(p.wall + 1, o.w / 2 - 0.1, o.w / 2 - 0.1, 32).translate([0, 0, -0.5]).transform([...f.U, 0, ...f.V, 0, ...f.n, 0, ...at, 1]);
  assert.ok(overlap(solid(r.parts[0].mesh), plug) < 0.01);
  const [b] = bodies(p, d);
  assert.equal(b.depth, PARTS.button12.body[2]);
});

test('changing the shape keeps the components', () => {
  let p = design('esp32-30', { method: 'laser' });
  for (const [part, face] of [['oled', 'front'], ['dht11', 'right'], ['button12', 'lid']]) p = place(p, part, face);
  for (const next of Object.values(SHAPES)) {
    const q = reshape(p, next);
    assert.deepEqual(q.cuts.map((c) => c.part), ['oled', 'dht11', 'button12']);
    assert.deepEqual(check(q).filter((m) => m.level === 'bad' && !/too small/.test(m.text)), []);
    const back = reshape(q, { shape: 'box', taper: 0, roof: 0, add: [] });
    assert.ok(back.cuts.every((c) => ['front', 'back', 'left', 'right', 'lid', 'floor'].includes(c.face)));
    assert.deepEqual(clean(JSON.parse(JSON.stringify(q))), q, 'a shared link opens the same design');
  }
});

test('the suggested size also works for other shapes', () => {
  for (const name of ['hexagon', 'octagon', 'pyramid', 'T']) {
    let p = design('esp32-30', { ...SHAPES[name], method: 'laser', wide: 80, roomBack: 60 });
    for (const [part, face] of [['oled', 'a3'], ['button12', 'a2']]) p = place(p, part, face);
    const s = suggest(p), size = (q) => { const { x, y, z } = layout(q).size; return x * y * z; };
    assert.ok(s, name);
    assert.ok(size(s) <= size(p) * 1.001, `${name} is not bigger`);
    assert.deepEqual(check(s).filter((m) => m.level === 'bad' || m.fix), []);
  }
});

test('bad shape values from a link are cleaned', () => {
  const p = clean({ shape: 'star', sides: 99, taper: 'x', roof: 1e9, add: [null, { kind: '<b>', w: -5, on: 1e9 }, 3], cuts: [{ part: 'oled', face: 'zz' }, { part: 'oled', face: 'e12f' }] });
  assert.equal(p.shape, 'box');
  assert.equal(p.sides, 12);
  assert.deepEqual([p.taper, p.roof], [0, 0]);
  assert.deepEqual(p.add, [{ kind: 'box', sides: 6, on: 12, w: 15, out: 30, shift: 0 }]);
  assert.equal(p.cuts.length, 1);
  assert.ok(layout(p).faces[p.cuts[0].face]);
});

const hasScad = spawnSync('openscad', ['--version']).status === 0;
test('OpenSCAD draws the same panels and folds them up the same way', { skip: !hasScad && 'OpenSCAD is not installed' }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'enclosure-'));
  for (const name of ['hexagon', 'pyramid', 'T']) {
    const p = place(design('none', { ...SHAPES[name], method: 'laser' }), 'oled', name === 'T' ? 'a2' : 'a1'), r = buildLaser(wasm, p);
    writeFileSync(join(tmp, 'a.scad'), toSCAD(p, r).replace('view = "assembled"', 'view = "exploded"'));
    execFileSync('openscad', ['-o', join(tmp, 'a.off'), join(tmp, 'a.scad')], { stdio: 'pipe' });
    const lines = readFileSync(join(tmp, 'a.off'), 'utf8').split('\n').filter(Boolean), [nv, nf] = (lines[0].match(/\d+/g) ?? lines[1].match(/\d+/g)).map(Number);
    const start = /\d/.test(lines[0]) ? 1 : 2, v = lines.slice(start, start + nv).map((l) => l.trim().split(/\s+/).map(Number));
    let volume = 0;
    for (const l of lines.slice(start + nv, start + nv + nf)) {
      const [n, ...rest] = l.trim().split(/\s+/).map(Number), t = rest.slice(0, n).map((i) => v[i]);
      for (let i = 1; i < n - 1; i++) { const [a, b, c] = [t[0], t[i], t[i + 1]]; volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
    }
    const ours = r.parts.reduce((t, x) => t + x.mesh.volume, 0);
    assert.ok(Math.abs(volume - ours) < ours * 0.001, `${name}: ${volume} is not ${ours}`);
    for (const i of [0, 1, 2]) {                              // same place in space
      const range = (list) => [Math.min(...list), Math.max(...list)], mine = range(r.parts.flatMap((x) => Array.from({ length: x.mesh.positions.length / 3 }, (_, j) => x.mesh.positions[j * 3 + i] + x.away[i])));
      range(v.map((q) => q[i])).forEach((n, j) => assert.ok(Math.abs(n - mine[j]) < 0.02, `${name}: axis ${i}`));
    }
  }
});

test('the cut file has every panel with its name', () => {
  const p = design('esp32-30', { ...SHAPES['octagon tower'], method: 'laser' }), r = buildLaser(wasm, p);
  assert.equal(r.panels.length, 18);
  assert.equal(new Set(r.panels.map((x) => x.name)).size, 18);
  assert.ok(toDXF(r.sheet).includes('CUT_OUTSIDE'));
});
