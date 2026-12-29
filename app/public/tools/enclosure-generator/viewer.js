// The 3D preview (three.js). It only draws; the design itself lives in app.js.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { PARTS, SCREWS } from './boards.js';
import { seat } from './geometry.js';
import { holderOf, onOneBed } from './holders.js';
import { boardModel, componentModel, holderScrews } from './models.js';
import { routes } from './wiring.js';

const COLORS = { box: 0xEADFE2, wood: 0xE3C08F, woodEnd: 0xC99B62, lid: 0xCF2027, pick: 0x781629, holder: 0x2F8F9D };

const thick = (d, face) => ({ lid: d.lidT, floor: d.floor }[face] ?? d.wall);

const V3 = (a) => new THREE.Vector3(...a);

/** The axes of a face: u and v run along it, n points out of the box. */
function axes(d, face) {
  if (d.faces) { const f = d.faces[face]; return { o: V3(f.o), u: V3(f.U), v: V3(f.V), n: V3(f.n) }; }
  const flat = face === 'lid' || face === 'floor', side = face === 'left' || face === 'right';
  const n = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], lid: [0, 0, 1], floor: [0, 0, -1] }[face];
  const o = { back: [0, d.Y, 0], right: [d.X, 0, 0], lid: [0, 0, d.H], floor: [0, 0, d.floor] }[face] ?? [0, 0, 0];
  return { o: V3(o), u: side ? V3([0, 1, 0]) : V3([1, 0, 0]), v: flat ? V3([0, 1, 0]) : V3([0, 0, 1]), n: V3(n) };
}

export class Viewer {
  /** onDrag(index, u, v, done) is called while an opening is dragged across its face. */
  constructor(host, { onDrag, onPick }) {
    this.host = host;
    this.view = 'open';
    this.showBoard = this.showWires = true;
    this.selected = -1;
    this.models = new Map();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8a90, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-0.6, -1, 1.6);
    this.scene.add(sun);
    this.scene.environment = studio(this.renderer);
    this.scene.environmentIntensity = 0.55;
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.draw());
    this.handles = [];
    this.#dragging(onDrag, onPick);
    new ResizeObserver(() => this.#resize()).observe(host);
    this.#resize();
  }

  #resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  draw() {                                    // at most once per frame
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => { this.queued = 0; this.renderer.render(this.scene, this.camera); });
  }

  /** scene: { p, result, holes }: the design, its solid parts and its openings. */
  show(scene) {
    if (scene) Object.assign(this, scene);
    if (!this.result) return;
    const { layout: d } = this.result;
    for (const o of this.world.children) if (!o.userData.kept) o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose(); });
    this.world.clear();
    this.handles = [];
    const print = this.view === 'print';
    this.shift = {};
    for (const part of print && d.laser ? [] : this.result.parts) {
      const mesh = solid(print && part.print ? part.print : part.mesh, d.laser ? COLORS.wood : COLORS[part.id] ?? COLORS.lid, d.laser && COLORS.woodEnd, part.normal);
      if (this.view === 'open') mesh.position.set(...part.away);
      if (print && part.print) { mesh.position.y = d.size.y + 10; if (part.id === 'roof') mesh.position.set(d.size.x + 10, 0, 0); }
      this.shift[part.id] = this.view === 'open' ? part.away : [0, 0, 0];
      this.world.add(mesh);
    }
    if (print && this.result.holders.length) {       // the holders lie in front of the box
      const mesh = solid(onOneBed(this.result.holders), COLORS.holder), low = d.laser ? { x: 0, y: 0 } : new THREE.Box3().setFromObject(this.world).min;
      const size = new THREE.Box3().setFromObject(mesh).max;
      mesh.position.set(low.x, low.y - size.y - 10, 0);
      this.world.add(mesh);
    }
    if (this.showBoard && !print) this.world.add(this.#components(d));
    if (d.hasBoard && this.showBoard && !print) {
      const board = this.#board(d);
      board.position.add(new THREE.Vector3(...(this.shift.floor ?? [0, 0, 0])));
      this.world.add(board);
    }
    if (this.showBoard && this.showWires && !print && this.p.circuit) this.#wires(d);
    if (!print) this.#addHandles(d);
    if (!this.framed) this.fit();
    this.draw();
  }

  /** Models are kept, so dragging does not build them again. */
  #model(key, make) {
    if (!this.models.has(key)) {
      if (this.models.size > 80) this.models.clear();
      this.models.set(key, make());
    }
    return this.models.get(key)?.clone();
  }

  /** Displays, buttons and so on, moving together with their panel. */
  #components(d) {
    const g = new THREE.Group();
    this.p.cuts.forEach((c, i) => {
      const s = seat(c, d), size = SCREWS[c.screw].size, held = holderOf(this.p, c);
      const m = this.#model([c.part, c.sx, c.sy, c.hold, size, thick(d, c.face), held && [this.p.fit, this.p.shrink]].join(), () => {
        const k = componentModel(c, PARTS[c.part], thick(d, c.face), size, held);
        if (held) k.add(solid(this.result.holders.find((h) => h.index.includes(i)).mesh, COLORS.holder));
        return k;
      });
      if (!m) return;
      const right = V3(s.right), up = V3(s.up);
      const turn = new THREE.Matrix4().makeBasis(right, up, right.clone().cross(up));
      m.quaternion.setFromRotationMatrix(turn);
      if (c.turn) m.rotateZ(Math.PI / 2);
      m.position.set(...s.at).add(new THREE.Vector3(...(this.shift[c.face] ?? [0, 0, 0])));
      m.userData.index = i;
      g.add(m);
    });
    g.userData.kept = true;
    return g;
  }

  #board(d) {
    const { p } = this;
    const holder = this.result.holders.find((h) => h.board);
    const g = this.#model(['board', p.board, p.l, p.w, p.t, d.holes, d.laser && [p.under, d.floor, p.screw], !!holder].join(), () => {
      const k = boardModel(p.board, p, d.ports, d.holes, d.laser && { under: p.under, floor: d.floor, size: SCREWS[p.screw].size });
      if (holder) {
        const under = new THREE.Group();
        under.add(solid(holder.mesh, COLORS.holder), holderScrews(holder.spec, d.floor, -1));
        under.position.z = -p.under;
        k.add(under);
      }
      return k;
    });
    g.position.set(d.bx, d.by, d.pcbZ);
    g.userData.kept = true;
    return g;
  }

  /** The wires of a Bench project, and the resistors that hang on them. */
  #wires(d) {
    const { wires, loose } = routes(this.p, d, this.shift), byColor = new Map();
    for (const { link, points } of wires) if (points.length) byColor.set(link.color, [...(byColor.get(link.color) ?? []), points]);
    for (const [color, lines] of byColor) {
      const material = new THREE.MeshLambertMaterial({ color });
      for (const points of lines) {
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(V3)), points.length, 0.65, 6);
        const mesh = new THREE.Mesh(tube, material);
        mesh.raycast = () => {};                 // a wire is not in the way when a component is dragged
        this.world.add(mesh);
      }
    }
    for (const { at } of loose) {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.2, 4.5, 4, 10), new THREE.MeshLambertMaterial({ color: 0xd9b382 }));
      body.rotation.z = Math.PI / 2;
      body.position.set(...at);
      body.raycast = () => {};
      this.world.add(body);
    }
  }

  /** A thin see-through plate over each added opening, to grab it with. */
  #addHandles(d) {
    const wall = d.wall;
    for (const o of this.holes.filter((h) => h.from === 'cut' && !h.screw)) {
      const on = o.index === this.selected;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: COLORS.pick, transparent: true, opacity: on ? 0.4 : 0, depthWrite: false }));
      const reach = wall + (this.showBoard ? PARTS[this.p.cuts[o.index].part].out ?? 0 : 0) + 0.4;
      const f = axes(d, o.face);
      m.position.copy(f.o).addScaledVector(f.u, o.u).addScaledVector(f.v, o.v).addScaledVector(f.n, reach).add(V3(this.shift[o.face] ?? [0, 0, 0]));
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.u, f.v, f.u.clone().cross(f.v)));
      m.scale.set(o.w, o.h, 0.6);
      m.userData = { hole: o, at: m.position.clone() };
      this.handles.push(m);
      this.world.add(m);
    }
  }

  #dragging(onDrag, onPick) {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const aim = (e) => {
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    };
    const hit = (e) => {
      aim(e);
      const first = ray.intersectObjects(this.world.children, true).find((h) => h.object.isMesh);
      if (!first) return null;
      if (this.handles.includes(first.object)) return first.object.userData;
      let o = first.object;                      // or any piece of a component's model
      while (o && o.userData.index === undefined) o = o.parent;
      if (!o) return null;
      const { index } = o.userData, { face } = this.p.cuts[index];
      return { hole: { index, face }, at: first.point.clone() };
    };
    let grab = null;
    const at = (e) => {                        // where the pointer meets the grabbed face
      aim(e);
      const f = axes(this.result.layout, grab.hole.face);
      const p = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(f.n, grab.at), new THREE.Vector3());
      return p && [p.dot(f.u), p.dot(f.v)];
    };
    // Capture phase: runs before OrbitControls, so grabbing an opening does not turn the camera.
    this.host.addEventListener('pointerdown', (e) => {
      const h = e.isPrimary && e.button === 0 && hit(e);
      if (!h) return;
      e.stopPropagation();
      grab = { ...h };
      grab.start = at(e);
      this.host.setPointerCapture(e.pointerId);
      onPick(grab.hole.index);
    }, true);
    this.host.addEventListener('pointermove', (e) => {
      if (!grab) { if (e.pointerType === 'mouse' && !e.buttons) el.style.cursor = hit(e) ? 'move' : 'grab'; return; }
      const p = at(e);
      if (p && grab.start) onDrag(grab.hole.index, p[0] - grab.start[0], p[1] - grab.start[1], false);
    });
    const drop = () => { if (grab) { const i = grab.hole.index; grab = null; onDrag(i, 0, 0, true); } };
    this.host.addEventListener('pointerup', drop);
    this.host.addEventListener('pointercancel', drop);
  }

  fit() {
    const ball = new THREE.Box3().setFromObject(this.world).getBoundingSphere(new THREE.Sphere());
    const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const tight = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
    this.controls.target.copy(ball.center);
    this.camera.position.copy(ball.center).add(new THREE.Vector3(-0.75, -1, 0.75).normalize().multiplyScalar((this.view === 'print' ? 1.1 : this.result.layout.faces ? 1 : 0.86) * ball.radius / Math.sin(tight)));
    this.controls.update();
    this.framed = true;
    this.draw();
  }
}

function solid({ positions, indices }, color, endColor, normal) {
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(new THREE.BufferAttribute(indices, 1));
  const geo = indexed.toNonIndexed();
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  if (endColor) burnEdges(geo, mesh.material, color, endColor, normal);
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0x240D18, transparent: true, opacity: 0.55 })));
  return mesh;
}

/** Laser-cut edges are darker than the face of the plywood. The face is the panel's largest direction. */
function burnEdges(geo, material, color, endColor, normal) {
  const n = geo.attributes.normal, pos = geo.attributes.position;
  const area = [0, 0, 0], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const axisOf = (i) => { const v = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs); return v.indexOf(Math.max(...v)); };
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1).sub(a); c.fromBufferAttribute(pos, i + 2).sub(a);
    area[axisOf(i)] += b.cross(c).length();
  }
  const face = area.indexOf(Math.max(...area));
  const onFace = (i) => (normal ? Math.abs(n.getX(i) * normal[0] + n.getY(i) * normal[1] + n.getZ(i) * normal[2]) > 0.9 : axisOf(i) === face);
  const colors = new Float32Array(pos.count * 3), light = new THREE.Color(color), dark = new THREE.Color(endColor);
  for (let i = 0; i < pos.count; i++) (onFace(i) ? light : dark).toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  material.color.set(0xffffff);
  material.vertexColors = true;
}

/** Soft light from all around, so metal parts look like metal. */
function studio(renderer) {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x77726f, side: THREE.BackSide })));
  for (const [x, y, z, w, h, light] of [[0, 0, 9.5, 9, 9, 5], [-9.5, -4, 3, 1, 8, 3], [6, -9.5, 3, 7, 1, 3]]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(w, h, z > 9 ? 0.2 : 7), new THREE.MeshBasicMaterial({ color: new THREE.Color(light, light, light) }));
    lamp.position.set(x, y, z);
    room.add(lamp);
  }
  const maker = new THREE.PMREMGenerator(renderer), map = maker.fromScene(room, 0.04).texture;
  maker.dispose();
  return map;
}
