// Checks the import of San3a Bench projects, the wiring list and the parts list: npm run test:enclosure
// bench-samples/ holds small projects saved by the Bench itself.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const dir = new URL('../public/tools/enclosure-generator/', import.meta.url), at = (name) => new URL(`bench-samples/${name}`, import.meta.url);
const { default: Module } = await import(new URL('vendor/manifold.js', dir));
const { BENCH_PARTS, fromBench, placeBench, readBench, waiting } = await import(new URL('bench.js', dir));
const { allParts } = await import(new URL('vendor/bench-reader.js', dir));
const { PARTS } = await import(new URL('boards.js', dir));
const { check, clean, layout } = await import(new URL('geometry.js', dir));
const { buildLaser } = await import(new URL('laser.js', dir));
const { build } = await import(new URL('geometry.js', dir));
const { joints, routes } = await import(new URL('wiring.js', dir));
const { bom, toCSV } = await import(new URL('bom.js', dir));
const wasm = await Module({ wasmBinary: await readFile(new URL('vendor/manifold.wasm', dir)) });
wasm.setup();

const file = async (name) => new File([await readFile(at(name))], name);
const FILES = ['platformio.zip', 'arduino.zip', 'ex-dht-lcd.json', 'button-led.json', 'ex-panel-switches.json'];

test('every Bench part has a plan, and every plan a component', async () => {
  for (const { type } of allParts()) assert.ok(BENCH_PARTS[type], `${type} is new in the Bench: add it to BENCH_PARTS`);
  for (const [type, plan] of Object.entries(BENCH_PARTS)) assert.ok(plan.loose || PARTS[plan.part], type);
});

for (const name of FILES) for (const method of ['laser', 'print']) test(`${name}, ${method}: everything gets a place and nothing collides`, async () => {
  const circuit = await readBench(await file(name)), p = fromBench(clean({ method }), circuit);
  assert.equal(p.board, circuit.board);
  assert.deepEqual(waiting(p), []);
  assert.deepEqual(check(p), []);
  assert.deepEqual(clean(JSON.parse(JSON.stringify(p))), p, 'saving and opening changes nothing');
  const d = layout(p), { wires } = routes(p, d);
  assert.equal(wires.length, circuit.links.length);
  for (const { points, length, buy } of wires) {
    assert.ok(length > 5 && buy * 10 >= length + 40, 'the wire is long enough');
    for (const q of points) assert.ok(q.every(Number.isFinite) && q[0] > -30 && q[0] < d.X + 30 && q[1] > -30 && q[1] < d.Y + 30);
  }
  const rows = bom(p, method === 'laser' ? buildLaser(wasm, p) : build(wasm, p)), count = (g) => rows.filter((r) => r.group === g).reduce((t, r) => t + r.qty, 0);
  assert.equal(count('Electronics'), circuit.parts.length + 1);
  assert.equal(rows.filter((r) => r.item.startsWith('Wire,')).reduce((t, r) => t + r.qty, 0), circuit.links.length);
});

test('the wires of a known circuit are right', async () => {
  const { name, links, parts } = await readBench(await file('platformio.zip'));
  assert.equal(name, 'ultrasonic-distance-on-an-lcd');
  assert.equal(parts.length, 4);
  const to = (part, pin) => links.filter((l) => l.a.part === part && l.a.pin === pin).map((l) => l.b.label);
  assert.deepEqual(to('hcsr041', 'TRIG'), ['GPIO6']);
  assert.deepEqual(to('lcd1', 'SDA'), ['GPIO8']);
  assert.deepEqual(to('lcd1', 'VCC'), ['5V']);
  assert.deepEqual(joints({ links }).map((j) => j.label), ['GPIO7', '5V']);
});

test('a share link gives the same circuit as the file', async () => {
  const a = await readBench(await readFile(at('share.txt'), 'utf8')), b = await readBench(await file('arduino.zip'));
  assert.deepEqual(a.links, b.links);
  assert.deepEqual(a.parts, b.parts);
});

test('files that are not Bench projects are refused with a message', async () => {
  const bad = [new File(['PK nope'], 'a.zip'), new File(['{}'], 'a.json'), new File(['hello'], 'a.json'), new File(['[]'], 'a.json'), 'hello', 'https://x/#share=abc', '#share='];
  for (const source of bad) await assert.rejects(readBench(source), (e) => e instanceof Error && !(e instanceof TypeError) && !(e instanceof SyntaxError) && e.message.length > 10);
});

test('a circuit from a link cannot carry other shops, markup in colours or wires to nowhere', () => {
  const p = clean({ circuit: { board: 'uno', parts: [{ id: 'a', type: 'led-5mm', name: '<b>', shop: 'https://evil.example/' }, { id: 'b', type: 'led-5mm', name: 'B', shop: 'javascript:alert(1)' }, null],
    links: [{ a: { part: 'a', pin: 'A' }, b: { part: 'zz', pin: '1' } }, { a: { part: 'a', pin: 'A' }, b: { part: 'board', pin: '1', x: 1e9, y: 'x' }, color: 'red;}' }] } });
  assert.deepEqual(p.circuit.parts.map((q) => q.shop), ['', '']);
  assert.equal(p.circuit.links.length, 1);
  assert.equal(p.circuit.links[0].color, '#3b82f6');
  assert.ok(p.circuit.links[0].b.x <= 320);
  assert.equal(clean({ circuit: { board: 'nope', parts: [], links: [] } }).circuit, null);
});

test('a component that was removed can be put back', async () => {
  const p = fromBench(clean({}), await readBench(await file('arduino.zip'))), less = clean({ ...p, cuts: p.cuts.slice(1) });
  assert.equal(waiting(less).length, 1);
  assert.ok(routes(less).wires.some((w) => !w.buy));
  assert.deepEqual(waiting(placeBench(less)), []);
});

test('the CSV multiplies by the number of boxes and cannot run a formula from a name', () => {
  const csv = toCSV([{ group: 'E', item: '=1+1', detail: 'a, "b"', qty: 2 }, { group: 'B', item: 'Sheet', detail: '', qty: 3, all: true }], 5).split('\r\n');
  assert.equal(csv[1], `E,'=1+1,"a, ""b""",10,,=D2*E2,`);
  assert.equal(csv[2], 'B,Sheet,,3,,=D3*E3,');
  assert.equal(csv[3], ',,,,Sum,=SUM(F2:F3)');
});
