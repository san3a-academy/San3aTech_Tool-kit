// Checks the 3D-printed holders of the Enclosure Generator: npm run test:enclosure
// Every holder is compared with the 3D model of its component, inside the panel it is screwed to.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import test from 'node:test';

const dir = new URL('../public/tools/enclosure-generator/', import.meta.url);
register(`data:text/javascript,export const resolve = (id, ctx, next) => next(id === 'three' ? ${JSON.stringify(new URL('vendor/three.module.min.js', dir).href)} : id, ctx);`);
const { default: Module } = await import(new URL('vendor/manifold.js', dir));
const THREE = await import(new URL('vendor/three.module.min.js', dir));
const { BOARDS, EXAMPLES, PARTS, SCREWS } = await import(new URL('boards.js', dir));
const { HOLDERS, holdChoices, holderOf, onOneBed, screwLength } = await import(new URL('holders.js', dir));
const { bodies, boardSettings, build, check, clean, example, layout, openings, place, suggest } = await import(new URL('geometry.js', dir));
const { buildLaser } = await import(new URL('laser.js', dir));
const { boardModel, componentModel } = await import(new URL('models.js', dir));
const { bom, fasteners } = await import(new URL('bom.js', dir));
const { stlBytes } = await import(new URL('export.js', dir));
const wasm = await Module({ wasmBinary: await readFile(new URL('vendor/manifold.wasm', dir)) });
wasm.setup();
const { Manifold, Mesh } = wasm;

const solid = (m) => new Manifold(new Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));
const overlap = (a, b) => a.intersect(b).volume();
const make = (p) => (p.method === 'laser' ? buildLaser(wasm, p) : build(wasm, p));

/** Every shape of a three.js model as a solid. The shapes are convex, or close enough. */
function solids(model) {
  const list = [], v = new THREE.Vector3(), m = new THREE.Matrix4();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh || o.geometry.type === 'PlaneGeometry') return;
    for (let n = 0; n < (o.isInstancedMesh ? o.count : 1); n++) {
      if (o.isInstancedMesh) { o.getMatrixAt(n, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld);
      const at = o.geometry.attributes.position;
      list.push(Manifold.hull(Array.from({ length: at.count }, (_, i) => v.fromBufferAttribute(at, i).applyMatrix4(m).toArray())));
    }
  });
  return list;
}

const flat = (part) => PARTS[part].shape === 'none';
/** A big empty box with one component in the middle of a side. */
const alone = (part, method, extra = {}) => clean({ ...boardSettings('none'), l: 200, w: 200, inside: 180, method, ...extra, cuts: [{ part, face: flat(part) ? 'floor' : 'front', x: 0, z: flat(part) ? 0 : 90, hold: 'printed' }] });
/** Holder, component and panel in the frame of the component's model. */
function setUp(part, method, extra) {
  const p = alone(part, method, extra), r = make(p), d = r.layout, h = r.holders[0], c = p.cuts[0], t = flat(part) ? d.floor : d.wall;
  const spec = holderOf(p, c), s = flat(part) ? -1 : 1, model = componentModel(c, PARTS[part], t, 3, spec);
  let panel = Manifold.cube([120, 120, t], true).translate([0, 0, s * t / 2]);
  const [u0, v0] = flat(part) ? [d.X / 2, d.Y / 2] : [d.X / 2, 90];
  const less = method === 'print' ? 2 * p.shrink : 0;                              // a printed hole comes out smaller than it is drawn
  for (const o of openings(p, d)) {
    const at = [flat(part) ? u0 - o.u : o.u - u0, o.v - v0, 0];                    // seen from below, left and right change
    panel = panel.subtract((o.shape === 'round' ? Manifold.cylinder(40, (o.w - less) / 2, (o.w - less) / 2, 64, true) : Manifold.cube([o.w - less, o.h - less, 40], true)).translate(at));
  }
  return { p, r, d, h, spec, t, s, panel, holder: solid(h.mesh), body: solids(model.children[0]), screws: solids(model.children[1]) };
}

for (const part of Object.keys(HOLDERS)) for (const method of ['laser', 'print']) test(`${part}, ${method}: the holder fits`, () => {
  for (const extra of [{}, method === 'laser' ? { sheet: 5, fit: 0.1 } : { wall: 3, floor: 3, shrink: 0.3 }]) {
    const { d, h, spec, t, s, panel, holder, body, screws, p } = setUp(part, method, extra);
    assert.deepEqual(check(p), []);
    assert.equal(h.mesh.pieces, 1, 'one piece');
    const print = solid(h.print).boundingBox();
    assert.ok(Math.abs(print.min[2]) < 1e-3, 'it lies on the print bed');
    assert.ok(Math.abs(solid(h.print).volume() - holder.volume()) < 0.01);

    // It stands on the panel, and stays in the space that the page keeps free
    const box = holder.boundingBox(), touch = s > 0 ? box.max[2] : box.min[2], [b] = bodies(p, d);
    assert.ok(Math.abs(touch) < 1e-3, `it does not touch the panel: ${touch}`);
    assert.ok((s > 0 ? -box.min[2] : box.max[2]) <= b.depth + 0.01, `deeper than planned: ${b.depth}`);
    assert.ok(box.max[0] - box.min[0] <= b.u[1] - b.u[0] + 0.01 && box.max[1] - box.min[1] <= b.v[1] - b.v[0] + 0.01, `larger than planned ${JSON.stringify([box, b.u, b.v])}`);

    // The holes for the M3 screws are 4 mm wide, in line with the panel
    for (const [x, y] of spec.ears) {
      const rod = (dia) => Manifold.cylinder(30, dia / 2, dia / 2, 48, true).translate([x, y, 0]);
      assert.ok(overlap(holder, rod(SCREWS.M3.print - 0.05)) < 0.01 && overlap(holder, rod(SCREWS.M3.print + 0.2)) > 0.1, 'hole of the holder');
      assert.ok(overlap(panel, rod(3.3)) < 0.01, 'hole of the panel');
    }
    for (const q of screws) assert.ok(overlap(q, holder) < 0.05 && overlap(q, panel) < 0.05, 'a screw or nut does not fit');
    for (const q of screws) for (const o of body) assert.ok(overlap(q, o) < 0.01, 'a screw or nut touches the component');
    const reach = screwLength(spec, t) - t;
    assert.ok(reach >= spec.stack - 0.6 && reach < spec.stack + 4, `the screw is ${reach} mm long behind the panel, the holder ${spec.stack}`);

    // The component sits in it without force, except for the pinch that keeps it from rattling
    const pinch = Math.max(0, spec.kind === 'cap' ? spec.pinch ?? 0.2 : 0);
    const loose = holder.translate([0, 0, -s * pinch]);
    body.forEach((o, i) => {
      assert.ok(overlap(o, loose) < 0.02, `shape ${i} of the component is inside the holder by ${overlap(o, loose)} mm3, ${JSON.stringify(o.boundingBox())}`);
      assert.ok(overlap(o, panel) < 0.02, `shape ${i} of the component is inside the panel by ${overlap(o, panel)} mm3, ${JSON.stringify(o.boundingBox())}`);
    });
    // and it cannot fall out: moved 1 mm any way, it meets the holder or the panel
    const both = holder.add(panel), front = spec.kind === 'cap' && spec.push === 1 ? 2 : 1;       // room for solder
    for (const way of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, front], [0, 0, -1]]) {
      const hit = body.reduce((sum, o) => sum + overlap(o.translate(way), both), 0);
      assert.ok(hit > 0.05, `it can move by ${way}`);
    }
  }
});

test('a holder does not cover the component from outside', () => {
  for (const part of Object.keys(HOLDERS).filter((x) => !flat(x))) {
    const { panel, holder, body } = setUp(part, 'laser');
    assert.ok(body.some((o) => o.boundingBox().max[2] > -1.2), `${part} sits behind its opening`);
    assert.ok(overlap(holder, panel) < 0.01, part);
  }
});

for (const board of Object.keys(BOARDS).filter((id) => BOARDS[id].mount === 'cradle')) test(`${board}: the printed holder grips the board`, () => {
  for (const extra of [{}, { sheet: 5 }, { shape: 'polygon', sides: 6 }, { under: 6 }]) {
    const p = clean({ ...boardSettings(board), method: 'laser', ...extra }), r = buildLaser(wasm, p), d = r.layout, h = r.holders[0];
    assert.deepEqual(check(p).filter((m) => m.level === 'bad'), []);
    assert.equal(h.mesh.pieces, 1);
    const holder = solid(h.mesh).translate([d.bx, d.by, d.floor]);
    for (const x of r.parts) assert.ok(overlap(holder, solid(x.mesh)) < 0.01, `it cuts into ${x.name}`);
    if (!extra.under) for (const [i, o] of solids(boardModel(board, p, d.ports, d.holes)).entries()) assert.ok(overlap(o.translate([d.bx, d.by, d.pcbZ]), holder) < 0.02, `shape ${i} of the board touches it: ${JSON.stringify(o.boundingBox())}`);
    const pcb = Manifold.cube([p.l, p.w, p.t]).translate([d.bx, d.by, d.pcbZ]);
    assert.ok(overlap(pcb, holder) < 0.01);
    for (const way of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) assert.ok(overlap(pcb.translate(way), holder) > 0.05, `it can move by ${way}`);
    assert.equal(openings(p, d).filter((o) => o.label === 'the board holder').length, 2);
  }
});

test('expansion boards have their real holes in the floor, without the one under a pin header', () => {
  for (const [board, size, n] of [['esp32-exp30', 3.4, 4], ['esp32-exp38', 3.8, 3]]) {
    const p = clean({ ...boardSettings(board), method: 'laser' }), d = layout(p), holes = openings(p, d).filter((o) => o.face === 'floor');
    assert.equal(holes.length, n);
    assert.equal(d.holes.length + d.rests.length, 4);
    assert.ok(holes.every((o) => Math.abs(o.w - size) < 1e-9));
    assert.equal(build(wasm, clean({ ...p, method: 'print' })).parts[0].mesh.pieces, 1);
    assert.ok(Math.max(...p.board && BOARDS[board].holes.map(([x, y]) => Math.max(x - p.l, y - p.w))) < -1.7, 'the holes are on the board');
  }
});

test('new components get a holder, old designs stay as they were', () => {
  for (const part of Object.keys(PARTS)) {
    const q = place(clean({ ...boardSettings('none'), l: 160, w: 160, inside: 100 }), part, flat(part) ? 'floor' : 'front').cuts[0];
    assert.equal(q.hold, HOLDERS[part] ? (HOLDERS[part].standard === false ? 'none' : 'printed') : undefined, part);
    const old = clean({ cuts: [{ part, face: 'front' }] }).cuts[0].hold;
    assert.equal(old, HOLDERS[part] ? (PARTS[part].screw ? 'own' : 'none') : undefined, part);
    if (HOLDERS[part]) assert.ok(holdChoices(part).some(([v]) => v === old), part);
  }
  assert.equal(clean({ cuts: [{ part: 'led', face: 'front', hold: '<b>' }] }).cuts[0].hold, 'none');
});

test('the parts list has every holder with its screws, and the STL files are complete', () => {
  for (const method of ['laser', 'print']) for (const id of Object.keys(EXAMPLES)) {
    const p = example(id, { method }), r = make(p), n = p.cuts.filter((c) => holderOf(p, c)).length + (r.layout.cradle ? 1 : 0);
    assert.equal(r.holders.reduce((t, h) => t + h.qty, 0), n, id);
    assert.equal(bom(p, r).filter((x) => x.item.startsWith('Holder')).reduce((t, x) => t + x.qty, 0), n);
    assert.equal(fasteners(p, r.layout).filter((x) => x.item.includes('printed holders')).reduce((t, x) => t + x.qty, 0), 2 * n);
    if (!n) continue;
    const bed = onOneBed(r.holders), all = solid(bed), size = all.boundingBox();
    assert.ok(size.max[0] <= 200.01 && Math.abs(size.min[2]) < 1e-3);
    assert.equal(all.decompose().length, n, 'the holders do not touch each other on the bed');
    assert.equal(stlBytes(bed).length, 84 + bed.indices.length / 3 * 50);
    assert.ok(suggest(p).cuts.every((c, i) => c.hold === p.cuts[i].hold), 'a new size does not take the holders away');
  }
});
