// Realistic 3D models of the boards and components, built in code at real size (millimetres).
// The shapes and most sizes come from the 3D view of the San3a Academy Bench simulator
// (apps/web/src/circuit3d) and its measured part drawings. Parts the Bench does not have in 3D are drawn here.
//
// A component is built in its own frame: x to the right, y up, z towards you, with 0, 0 in the middle
// of its opening. z = 0 is the inner face of the panel, so things at z > 0 go through the panel and
// things at z < 0 are inside the box. Modules that are screwed down (shape 'none') stand on z = 0 and
// face away from the panel.
// A board is built from its front-left corner, with z = 0 on the underside of the board.
import * as THREE from 'three';
import { BOARDS } from './boards.js';
import { pushOf, screwLength } from './holders.js';

// ---------- Materials ----------
const cache = new Map();
const keep = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const plastic = (color, roughness = 0.55) => keep(`p${color}${roughness}`, () => new THREE.MeshStandardMaterial({ color, roughness }));
const metal = (color = '#c9cbcc', roughness = 0.35) => keep(`m${color}${roughness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.85 }));
const gold = () => metal('#d7b45a', 0.3);
const lens = (color, roughness = 0.2) => keep(`l${color}${roughness}`, () => new THREE.MeshStandardMaterial({ color, roughness, emissive: color, emissiveIntensity: 0.25 }));

/** A picture painted on a flat face. In Node (tests) there is no canvas, so it becomes one plain colour. */
function painted(w, h, color, paint, px = 14) {
  if (typeof document === 'undefined') return new THREE.MeshStandardMaterial({ color });
  px = Math.min(px, 1024 / Math.max(w, h));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(w * px), height: Math.round(h * px) });
  const g = c.getContext('2d');
  g.scale(px, px);
  g.translate(w / 2, h / 2);                     // paint in millimetres from the middle, y down
  if (color) { g.fillStyle = color; g.fillRect(-w / 2, -h / 2, w, h); }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  paint(g);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, transparent: !color });
}

// ---------- Drawing helpers: each adds one shape to the group ----------
class Kit extends THREE.Group {
  put(geo, mat, x, y, z) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); this.add(m); return m; }
  /** Box in the middle of x, y, from z0 up to z0 + h. */
  box(w, d, h, mat, x, y, z0) { return this.put(new THREE.BoxGeometry(w, d, h), mat, x, y, z0 + h / 2); }
  /** Box with rounded corners, seen from the front. */
  soft(w, d, h, r, mat, x, y, z0) { return this.put(new THREE.ExtrudeGeometry(roundRect(w, d, r), { depth: h, bevelEnabled: false, curveSegments: 6 }), mat, x, y, z0); }
  /** Round post. rTop makes it a cone. */
  rod(r, h, mat, x, y, z0, rTop = r, sides = 28) { const g = new THREE.CylinderGeometry(rTop, r, h, sides); g.rotateX(Math.PI / 2); return this.put(g, mat, x, y, z0 + h / 2); }
  ring(r, tube, mat, x, y, z) { return this.put(new THREE.TorusGeometry(r, tube, 8, 36), mat, x, y, z); }
  dome(r, mat, x, y, z0, flat = 1) { const g = new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2); g.rotateX(Math.PI / 2); g.scale(1, 1, flat); return this.put(g, mat, x, y, z0); }
  /** A flat picture lying on height z. */
  face(w, h, color, paint, x, y, z) { return this.put(new THREE.PlaneGeometry(w, h), painted(w, h, color, paint), x, y, z); }
  /** Circuit board with a printed top. */
  pcb(w, h, color, { x = 0, y = 0, z = 0, t = 1.6, r = 0.8, holes = [], text = [], outline = null } = {}) {
    const s = outline ? new THREE.Shape(outline.map((q) => new THREE.Vector2(...q))) : roundRect(w, h, r);
    for (const [hx, hy, d] of holes) s.holes.push(new THREE.Path().absarc(hx, hy, d / 2, 0, Math.PI * 2, true));
    this.put(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 10 }), plastic(color, 0.6), x, y, z);
    this.face(w, h, null, (g) => {
      for (const [hx, hy, d] of holes) { g.strokeStyle = '#cfae52'; g.lineWidth = 0.7; g.beginPath(); g.arc(hx, -hy, d / 2 + 0.35, 0, 7); g.stroke(); }
      g.fillStyle = '#f2f2ec';
      for (const [t2, tx, ty, size, turn] of text) { g.save(); g.translate(tx, -ty); if (turn) g.rotate(-turn * Math.PI / 2); g.font = `700 ${size}px Arial, sans-serif`; g.fillText(t2, 0, 0); g.restore(); }
    }, x, y, z + t + 0.03);
  }
  /** Row of n header pins, 2.54 mm apart, starting at x, y. dir 'x' or 'y'. The pins stand up from z0. */
  header(n, x, y, z0, { dir = 'x', up = 6, down = 0, rows = 1, color = '#161616' } = {}) {
    const len = n * 2.54, across = rows * 2.54, mid = (n - 1) * 1.27, side = (rows - 1) * 1.27;
    if (dir === 'x') this.box(len, across, 2.5, plastic(color), x + mid, y + side, z0); else this.box(across, len, 2.5, plastic(color), x + side, y + mid, z0);
    const long = up + 2.5 + down, m = new THREE.Matrix4();
    const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.64, 0.64, long), gold(), n * rows);
    for (let i = 0; i < n * rows; i++) { const a = (i % n) * 2.54, b = Math.floor(i / n) * 2.54; pins.setMatrixAt(i, m.makeTranslation(x + (dir === 'x' ? a : b), y + (dir === 'x' ? b : a), z0 - down + long / 2)); }
    this.add(pins);
  }
  /** Female header: black strip with dark holes. */
  socket(n, x, y, z0, h = 8.5, dir = 'x', color = '#161616') {
    const len = n * 2.54, mid = (n - 1) * 1.27;
    this.box(dir === 'x' ? len : 2.54, dir === 'x' ? 2.54 : len, h, plastic(color), x + (dir === 'x' ? mid : 0), y + (dir === 'x' ? 0 : mid), z0);
    const m = new THREE.Matrix4(), hole = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.1), plastic('#6d6350', 0.9), n);
    for (let i = 0; i < n; i++) hole.setMatrixAt(i, m.makeTranslation(x + (dir === 'x' ? i * 2.54 : 0), y + (dir === 'x' ? 0 : i * 2.54), z0 + h + 0.02));
    this.add(hole);
  }
  /** Pins that leave the edge of a module and point down (-y). */
  edgePins(n, y, z) { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 2.54; this.box(0.64, 8, 0.64, gold(), x, y - 2, z + 0.6); } this.box(n * 2.54, 2.5, 2.5, plastic('#161616'), 0, y + 0.8, z); }
  /** Screw terminal block with n ways along x (or y). */
  terminal(n, x, y, z0, dir = 'x', color = '#2c7fd1', pitch = 5) {
    const len = n * pitch, w = 7.6;
    this.box(dir === 'x' ? len : w, dir === 'x' ? w : len, 10, plastic(color), x, y, z0);
    for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * pitch, px = x + (dir === 'x' ? o : 0), py = y + (dir === 'x' ? 0 : o); this.rod(1.7, 0.5, metal(), px, py, z0 + 10); this.box(2.6, 0.5, 0.1, plastic('#4a4d50'), px, py, z0 + 10.5); }
  }
  /** Pan-head screw through the panel, head outside. */
  screw(d, x, y, t, long) { this.rod(d * 0.95, d * 0.6, metal('#b9bcc1'), x, y, t, d * 0.8); this.box(d * 1.1, 0.5, 0.06, plastic('#3a3d40'), x, y, t + d * 0.6); this.box(0.5, d * 1.1, 0.06, plastic('#3a3d40'), x, y, t + d * 0.6); this.rod(d / 2, t + long, metal('#a9acb0'), x, y, -long, d / 2, 14); }
}

function roundRect(w, h, r) {
  r = Math.max(0.01, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  const s = new THREE.Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

const BLUE = '#1e4fa6', BLACK = '#1a1a1c', PLUG = '#161616';
const SPACER = 5;                                 // floor modules stand on spacers this high

const lcd = (cols, rows, pw, ph, bw, bh, vw, vh, words) => (k) => {
  k.pcb(pw, ph, '#1f7a3a', { z: -1.6, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * (pw / 2 - 2.5), b * (ph / 2 - 2.5), 2.9])) });
  k.box(bw, bh, 6.4, plastic('#141414', 0.6), 0, 0, 0);
  k.face(vw, vh, '#2f6fb5', (g) => {
    const cw = vw / (cols + 1.2), ch = vh / (rows + 0.5);
    g.font = `600 ${ch * 0.82}px 'Courier New', monospace`;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      const x = (i - (cols - 1) / 2) * cw, y = (r - (rows - 1) / 2) * ch;
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x - cw * 0.43, y - ch * 0.43, cw * 0.86, ch * 0.86);
      g.fillStyle = '#f4f9ff'; g.fillText(words[r]?.[i] ?? '', x, y + ch * 0.05);
    }
  }, 0, 0, 6.44);
  // I2C backpack soldered behind the display
  k.box(41.5, 19, 1.6, plastic('#1b2c5e'), -pw / 2 + 24, ph / 2 - 9.5, -7);
  k.box(41, 2.5, 3.8, plastic(PLUG), -pw / 2 + 24, ph / 2 - 2.5, -5.4);
  k.box(10, 7.5, 2.5, plastic(PLUG), -pw / 2 + 26, ph / 2 - 11, -9.5);
  k.box(6.6, 6.6, 5, plastic('#2f6fd6'), -pw / 2 + 38, ph / 2 - 11, -12);
  for (let i = 0; i < 4; i++) k.box(8, 0.64, 0.64, gold(), -pw / 2 + 4, ph / 2 - 6 - i * 2.54, -8.5);
};
const led = (color, rough) => (k) => {
  const m = lens(color, rough);
  k.rod(2.9, 1, m, 0, 0, -1); k.rod(2.5, 5.2, m, 0, 0, 0); k.dome(2.5, m, 0, 0, 5.2);
};
/** The board of the IR and LDR modules: 32 x 14 mm, one hole, and a header at its far end. Its back is at z = 0. */
function sensorBoard(k, name) {
  k.pcb(14, 32, BLUE, { y: -19, z: -1.6, holes: [[0, -8.4, 3]] });
  k.box(6.6, 6.6, 5, plastic('#2f6fd6'), -3, -17, -6.6); k.box(5, 5, 1.5, plastic(PLUG), 3.6, -17, -3.1);
  for (const x of [-5, 5]) k.box(1.6, 3.2, 0.8, plastic('#f2f2ee'), x, -27.4, -2.4);
  k.edgePins(3, -34.5, -4.1);
}
/** From the edge of the board outwards, and then forward to z. */
function bentLeg(k, x, z) {
  k.box(0.5, 5, 0.5, metal('#d2d4d6'), x, -2.25, -2.6);
  if (z > -2.1) k.box(0.5, 0.5, z + 2.1, metal('#d2d4d6'), x, 0, -2.1);
}
const legs = (k, xs, long) => { for (const x of xs) k.rod(0.28, long, metal('#d2d4d6'), x, 0, -1 - long, 0.28, 8); };
const button = (r, long) => (k, t) => {           // threaded panel button with a nut behind the panel
  k.rod(r - 0.2, long + t, plastic('#242424', 0.45), 0, 0, -long);
  k.rod(r + 2.2, 2.6, plastic('#2a2a2a', 0.45), 0, 0, -2.6, r + 2.2, 6);
  k.rod(r + 1.6, 2, plastic('#1c1c1c', 0.4), 0, 0, t, r + 1.1);
  k.rod(r - 1.1, 2.6, plastic('#d32a2a', 0.35), 0, 0, t + 1.6, r - 1.5);
  for (const x of [-1, 1]) k.box(0.6, 2.4, 6, metal(), x * r * 0.45, 0, -long - 6);
};
const keypad = (cols, w) => (k, t) => {           // sticks to the outside, the ribbon goes through the slot
  const keys = ['123A', '456B', '789C', '*0#D'];
  k.soft(w, 77, 0.8, 3, plastic('#1d1d20', 0.6), 0, 42, t);
  k.face(w, 77, null, (g) => {
    g.strokeStyle = '#e9e9e6'; g.lineWidth = 0.4; g.strokeRect(-w / 2 + 2.5, -36, w - 5, 72);
    for (let r = 0; r < 4; r++) for (let c = 0; c < cols; c++) {
      const s = keys[r][c], x = (c - (cols - 1) / 2) * 16, y = (r - 1.5) * 16.5;
      g.fillStyle = /[A-D*#]/.test(s) ? '#c8383d' : '#2f93b5';
      g.beginPath(); g.roundRect(x - 5.6, y - 5.6, 11.2, 11.2, 1.5); g.fill();
      g.fillStyle = '#fff'; g.font = '700 6.5px Arial, sans-serif'; g.fillText(s, x, y + 0.4);
    }
  }, 0, 42, t + 0.84);
  k.box((cols + 4) * 2.54, 0.4, t + 5, plastic('#e8e6df', 0.7), 0, 0, -5);
};

// Each entry draws one component from PARTS in boards.js. t is the thickness of the panel.
const COMPONENTS = {
  'oled': (k) => {
    k.pcb(27.3, 27.8, '#14326e', { z: -2.7, t: 1.2, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 11.5, b * 11.5, 2.2])) });
    k.box(26.7, 19.3, 1.4, plastic('#08080a', 0.12), 0, -0.5, -1.45);
    k.face(21.7, 10.9, '#050608', (g) => {
      g.fillStyle = '#ffd23c'; g.font = '700 2.1px Arial, sans-serif'; g.fillText('San3a Academy', 0, -4);
      g.fillStyle = '#58c4ff'; g.font = '700 4.6px Arial, sans-serif'; g.fillText('24\u00b0C  50%', 0, 1.4);
    }, 0, 0, -0.03);
    k.header(4, -3.81, 11.9, -5.2, { up: 0, down: 6 });
  },
  'lcd1602': lcd(16, 2, 80, 36, 71.2, 24.2, 64.5, 16, ['San3a Academy', 'Temp: 24 C']),
  'lcd2004': lcd(20, 4, 98, 60, 97, 39.5, 76, 26, ['San3a Academy', 'Temp:     24 C', 'Humidity: 50 %', 'ZERO to MAKER']),
  'seven-seg': (k) => {
    k.box(12.6, 19, 8, plastic('#1b1b1d', 0.6), 0, 0, -4);
    k.face(12.6, 19, '#e9e7e0', (g) => {
      g.fillStyle = '#1b1b1d'; g.fillRect(-6.3, -9.5, 12.6, 19);
      g.fillStyle = '#ff3b30'; g.transform(1, 0, -0.12, 1, 0, 0);
      for (const [x, y, w, h] of [[-2.8, -7, 5.6, 1.2], [-2.8, -0.6, 5.6, 1.2], [-2.8, 5.8, 5.6, 1.2], [-4.1, -5.9, 1.2, 5], [2.9, -5.9, 1.2, 5], [-4.1, 0.9, 1.2, 5], [2.9, 0.9, 1.2, 5]]) g.fillRect(x, y, w, h);
      g.beginPath(); g.arc(5.6, 6.4, 0.7, 0, 7); g.fill();
    }, 0, 0, 4.03);
    for (const y of [-7.6, 7.6]) for (let i = -2; i <= 2; i++) k.box(0.5, 0.3, 6, metal(), i * 2.54, y, -10);
  },
  'dht11': (k) => {                               // KY-015 module: the blue sensor sits near the top of its board
    k.pcb(14.5, 34, BLUE, { y: -7.25, z: -1.6, holes: [[0, -8.75, 3]], text: [['S', -2.54, -11.8, 1.8], ['+', 0, -11.8, 1.8], ['\u2212', 2.54, -11.8, 1.8]] });
    k.box(12, 15.5, 5.5, plastic('#3f86d8', 0.6), 0, 0, 0);
    k.face(12, 15.5, '#3f86d8', (g) => { g.fillStyle = '#1d4b80'; for (let r = 0; r < 7; r++) for (let i = 0; i < 4; i++) g.fillRect(-4.6 + i * 2.6, -6.5 + r * 2, 1.5, 1); }, 0, 0, 5.53);
    for (let i = -1; i <= 1; i++) k.box(0.64, 9, 0.64, gold(), i * 2.54, -25.7, -2.6);
    k.box(7.6, 2.5, 2.5, plastic(PLUG), 0, -22.5, -4.1);
  },
  'ultrasonic': (k) => {
    k.pcb(44.8, 20.5, BLUE, { z: -1.6, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 21, b * 8.5, 2])), text: [['HC-SR04', 0, 3.2, 1.6]] });
    for (const x of [-13, 13]) {
      k.rod(8, 12, metal('#c4c7ca', 0.3), x, 0, 0, 8, 40);
      k.rod(6.9, 0.2, plastic('#2b2d30', 0.9), x, 0, 12, 6.9, 36);
      k.face(13, 13, null, (g) => { g.fillStyle = 'rgba(190,194,198,.55)'; for (let a = -5.5; a < 6; a += 1.1) for (let b = -5.5; b < 6; b += 1.1) if (a * a + b * b < 36) { g.beginPath(); g.arc(a, b, 0.3, 0, 7); g.fill(); } }, x, 0, 12.23);
    }
    k.edgePins(4, -9.5, -4.1);
    k.box(10, 6, 1.5, plastic(PLUG), 0, 3, -3.1);
    k.soft(11, 4.4, 3.5, 2.1, metal('#d3d5d8', 0.25), 0, 7.5, 0);          // the crystal is on the front
    for (let i = 0; i < 4; i++) k.dome(0.9, metal(), (i - 1.5) * 2.54, -8.65, 0, 1.6);
  },
  'pir': (k) => {
    k.pcb(32.5, 24.5, '#1f6b3a', { z: -1.6, holes: [[-14, 0, 2], [14, 0, 2]] });
    const white = plastic('#f3f2ee', 0.45);
    k.rod(11.4, 4, white, 0, 0, 0, 11.4, 36);
    const cap = new THREE.SphereGeometry(11.2, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2); cap.rotateX(Math.PI / 2);
    k.put(cap, keep('pir', () => new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: 0.4, flatShading: true })), 0, 0, 4);
    for (const x of [-7, 0]) k.rod(3.2, 6, plastic('#e2832b'), x, -6, -7.6);
    k.rod(3, 9, metal(), 8, 4, -10.6);
    k.edgePins(3, -9, -4.1);
  },
  'ldr': (k) => {
    k.rod(2.55, 2.4, plastic('#e0b072', 0.45), 0, 0, 1);
    k.face(4.4, 4.4, null, (g) => { g.strokeStyle = '#a5402c'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-1.6, -1.2); for (let i = 0; i < 5; i++) g.lineTo(i % 2 ? -1.6 : 1.6, -1.2 + i * 0.6); g.stroke(); }, 0, 0, 3.43);
    for (const x of [-1.3, 1.3]) k.rod(0.28, 7, metal('#d2d4d6'), x, 0, -6, 0.28, 8);
  },
  // The IR and LDR modules lie with their back to the panel. The legs of the LEDs and of the sensor are bent towards it.
  'ir': (k) => {
    sensorBoard(k, 'IR');
    for (const [x, c] of [[-3.3, '#141418'], [3.3, '#dfe8ee']]) {
      const m = lens(c, 0.15);
      k.rod(2.9, 1, m, x, 0, -1.6); k.rod(2.5, 5.1, m, x, 0, -0.6); k.dome(2.5, m, x, 0, 4.5);
      for (const s of [-1.27, 1.27]) bentLeg(k, x + s, -1.6);
    }
  },
  'ldr-module': (k) => {
    sensorBoard(k, 'LDR');
    k.rod(2.55, 2, plastic('#e0b072', 0.45), 0, 0, 0.4);
    k.face(4.4, 4.4, null, (g) => { g.strokeStyle = '#a5402c'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-1.6, -1.2); for (let i = 0; i < 5; i++) g.lineTo(i % 2 ? -1.6 : 1.6, -1.2 + i * 0.6); g.stroke(); }, 0, 0, 2.43);
    for (const x of [-1.27, 1.27]) bentLeg(k, x, 0.4);
  },
  'lm35': (k) => { k.box(4.6, 3.5, 4.6, plastic('#1b1b1d', 0.5), 0, 0, -1); k.face(4, 3, null, (g) => { g.fillStyle = '#d8d8d4'; g.font = '700 1.2px Arial, sans-serif'; g.fillText('LM35', 0, 0); }, 0, 0, 3.63); legs(k, [-1.27, 0, 1.27], 10); },
  'slide': (k, t) => {
    k.box(8.6, 4.3, t + 3, metal('#b9bcc1'), 0, 0, -3); k.box(4, 1.8, 0.1, plastic(PLUG), 0, 0, t); k.box(1.8, 1.6, 3.6, plastic(PLUG), -1, 0, t);
    for (let i = -1; i <= 1; i++) k.box(0.6, 0.4, 5, metal(), i * 2.54, 0, -8);
  },
  'hw508': (k) => {                               // blue board, 33 x 13 mm, with the buzzer at one end
    k.pcb(13, 33, BLUE, { y: -9.5, z: -1.6, holes: [[0, -0.5, 3]], text: [['+', -2.54, -11, 1.5], ['S', 0, -11, 1.5], ['\u2212', 2.54, -11, 1.5]] });
    k.rod(5.95, 8, plastic(PLUG, 0.45), 0, 0, 0, 5.95, 36); k.rod(1, 0.1, plastic('#5b5b60'), 0, 0, 8);
    k.box(3, 1.6, 1.1, plastic(PLUG), 0, -15.6, 0);
    k.edgePins(3, -28, 0);
  },
  'tilt': (k, t, c) => {
    stand(k, t, c, 14, 17.5);
    k.pcb(15, 18.5, '#17181a', { z: SPACER, holes: [[-4.9, 6.6, 2.3], [4.9, 6.6, 2.3]], text: [['KY-017', 0, -4, 1.4]] });
    const glass = k.rod(2, 9, plastic('#cfe3ea', 0.15), 0, 0, 0); glass.rotation.x = Math.PI / 2; glass.position.set(0, 3, SPACER + 4.2);
    k.header(3, -2.54, -7.5, SPACER + 1.6);
  },
  'mosfet': (k, t, c) => {
    stand(k, t, c, 16, 33);
    k.pcb(17, 34, '#1b2c5e', { z: SPACER, holes: [[-7.05, -15.35, 2], [7.05, -15.35, 2]], text: [['MOSFET', 0, 2, 1.8]] });
    for (const x of [-4, 4]) k.box(6.5, 7, 2.3, plastic(PLUG), x, -4, SPACER + 1.6);
    k.terminal(2, -3.9, 12.6, SPACER + 1.6, 'x', '#2c7a3f', 3.8); k.terminal(2, 4.1, 12.6, SPACER + 1.6, 'x', '#2c7a3f', 3.8);
    k.header(2, -1.27, -15, SPACER + 1.6);
  },
  'mini-bb': (k) => {
    k.soft(47, 35, 8.5, 1, plastic('#f4f2ea', 0.6), 0, 0, 0);
    k.face(47, 35, null, (g) => {
      g.fillStyle = '#dedad0'; g.fillRect(-23.5, -1.3, 47, 2.6); g.fillStyle = '#3f3c36';
      for (let i = 0; i < 17; i++) for (const s of [-1, 1]) for (let r = 0; r < 5; r++) g.fillRect((i - 8) * 2.54 - 0.5, s * (3.81 + r * 2.54) - 0.5, 1, 1);
    }, 0, 0, 8.53);
  },
  'rcwl': (k, t, c) => {
    k.pcb(35.9, 17.3, '#1b7a3f', { z: SPACER, holes: [], text: [['RCWL-0516', 4, -7, 1.6]] });
    k.box(10, 4, 1.6, plastic(PLUG), -2, 0, SPACER + 1.6);
    k.box(3, 1.6, 1.2, plastic(PLUG), 8, 1, SPACER + 1.6);
    k.header(5, -16, -5.1, SPACER + 1.6, { dir: 'y' });
    stand(k, t, c, 35, 16.4);
  },
  'mpu': (k, t, c) => {
    k.pcb(21, 16, BLUE, { z: SPACER, holes: [[-7.85, 5.5, 3], [7.85, 5.5, 3]], text: [['GY-521', 0, 5.4, 1.7]] });
    k.box(4, 4, 0.9, plastic(PLUG), 0, 0.6, SPACER + 1.6);
    k.box(3, 1.6, 1.2, plastic(PLUG), 6, 0, SPACER + 1.6);
    k.header(8, -8.89, -6.3, SPACER + 1.6);
    spacers(k, t, c, SPACER);
  },
  'button12': button(6, 14), 'button16': button(8, 20),
  'toggle': (k, t) => {
    k.box(13.2, 8, 9.5, plastic('#a8312a', 0.6), 0, 0, -10.5); k.box(13.4, 8.2, 1, metal(), 0, 0, -1);
    k.rod(2.9, t + 5, metal(), 0, 0, 0); k.rod(4.9, 2, metal('#b9bcc1'), 0, 0, t, 4.9, 6);
    const lever = k.rod(1, 10, metal('#dfe1e3', 0.2), 0, 1.6, t + 4, 1.6); lever.rotation.x = -0.3;
    for (const x of [-4.7, 0, 4.7]) k.box(0.8, 2.4, 4.5, metal(), x, 0, -15);
  },
  'rocker': (k, t) => {
    k.box(18.4, 12.4, 13 + t, plastic(BLACK), 0, 0, -13);
    k.soft(21, 15, 2, 1, plastic('#1d1d1f', 0.45), 0, 0, t);
    k.box(13, 9.4, 3, plastic('#c4232a', 0.4), 0, 0, t + 1).rotation.y = 0.14;
    k.face(12, 9, null, (g) => { g.strokeStyle = '#fff'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-4, -1.7); g.lineTo(-4, 1.7); g.stroke(); g.beginPath(); g.arc(4, 0, 1.6, 0, 7); g.stroke(); }, 0, 0, t + 4.06).rotation.y = 0.14;
    for (const x of [-4, 4]) k.box(0.8, 4.8, 8, metal(), x, 0, -21);
  },
  'round-rocker': (k, t) => {
    k.rod(9.8, 13 + t, plastic(BLACK), 0, 0, -13, 9.8, 36);
    k.rod(11.6, 2, plastic('#1d1d1f', 0.45), 0, 0, t, 11.1, 40);
    const top = k.rod(8, 2.6, plastic('#6f7276', 0.45), 0, 0, t + 1, 8, 36); top.rotation.y = 0.14;
    k.face(14, 14, null, (g) => { g.strokeStyle = '#fff'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-4.5, -2); g.lineTo(-4.5, 2); g.stroke(); g.beginPath(); g.arc(4.5, 0, 1.8, 0, 7); g.stroke(); }, 0, 0, t + 3.66).rotation.y = 0.14;
    for (const x of [-4, 4]) k.box(0.8, 4.8, 8, metal(), x, 0, -21);
  },
  'pot': (k, t) => {                              // 16 mm potentiometer with a knob
    k.rod(8, 7, metal('#9aa0a6', 0.45), 0, 0, -8.4); k.rod(7.4, 1.4, plastic('#7a4a2a'), 0, 0, -1.4);
    k.rod(3.4, t + 4, metal(), 0, 0, 0); k.rod(5.6, 2, metal('#b9bcc1'), 0, 0, t, 5.6, 6);
    k.rod(7.5, 11, plastic('#1c1c1c', 0.5), 0, 0, t + 3, 6.6); k.box(0.9, 5, 0.3, plastic('#f2f2f2'), 0, 3.4, t + 14);
    for (const x of [-5, 0, 5]) { k.box(1.6, 5, 0.4, metal(), x, -9.6, -1.4); }
  },
  'keypad4': keypad(4, 69), 'keypad3': keypad(3, 56),
  'led': (k) => { led('#ff2d2d', 0.2)(k); legs(k, [-1.27, 1.27], 9); },
  'rgb-led': (k) => { led('#f4f4f2', 0.55)(k); legs(k, [-1.9, -0.63, 0.63, 1.9], 9); },
  'buzzer': (k, t) => { k.rod(5.95, 9.5, plastic(PLUG, 0.45), 0, 0, t + 1 - 9.5, 5.95, 36); k.rod(1.1, 0.1, plastic('#5b5b60'), 0, 0, t + 1); legs(k, [-3.8, 3.8], 6); },
  'servo': (k) => {
    const blue = plastic('#1f62d1', 0.5);
    k.box(22.4, 11.8, 18.2, blue, 0, 0, -18.2); k.box(22.4, 11.8, 4.5, blue, 0, 0, 0);
    k.soft(32.4, 12.2, 2.4, 0.6, blue, 0, 0, -2.4);
    k.rod(5.9, 2.4, blue, -5.3, 0, 4.5); k.rod(2.6, 2.4, blue, 1.6, 0, 4.5); k.rod(2.4, 3.2, plastic('#f2f2ee'), -5.3, 0, 6.9);
    const arm = new THREE.Shape(); arm.moveTo(-3.5, 0); arm.absarc(0, 0, 3.5, Math.PI, 0, false); arm.lineTo(1.6, 15); arm.absarc(0, 15, 1.6, 0, Math.PI, false); arm.lineTo(-3.5, 0);
    k.put(new THREE.ExtrudeGeometry(arm, { depth: 1.6, bevelEnabled: false }), plastic('#f4f4f0', 0.5), -5.3, 0, 9);
    ['#5a3a22', '#d62f2a', '#f08a1c'].forEach((c, i) => k.box(4, 1.1, 1.1, plastic(c), 13, (i - 1) * 1.2, -16));
  },
  'fan': (k) => {                           // 5010 fan behind a round opening
    const s = roundRect(50, 50, 3); s.holes.push(new THREE.Path().absarc(0, 0, 23.5, 0, Math.PI * 2, true));
    for (const a of [-20, 20]) for (const b of [-20, 20]) s.holes.push(new THREE.Path().absarc(a, b, 2.1, 0, Math.PI * 2, true));
    k.put(new THREE.ExtrudeGeometry(s, { depth: 10, bevelEnabled: false, curveSegments: 20 }), plastic('#1a1a1c'), 0, 0, -10);
    k.rod(12, 9, plastic('#242426', 0.5), 0, 0, -9.5);
    for (let i = 0; i < 7; i++) { const b = new Kit(); b.rotation.z = i * Math.PI * 2 / 7; b.box(1.2, 11.5, 8, plastic('#2b2b2e', 0.45), 0, 17, -9).rotation.y = 0.9; k.add(b); }
  },
  'jack': (k, t) => {
    k.rod(3.9, 12 + t, plastic(BLACK), 0, 0, -12); k.rod(5.4, 2, plastic('#1c1c1c', 0.4), 0, 0, t); k.rod(5.6, 2, metal(), 0, 0, -2, 5.6, 6);
    k.rod(2.8, 0.1, plastic('#050505', 0.9), 0, 0, t + 2); k.rod(1, 0.3, gold(), 0, 0, t + 2);
    for (const x of [-2, 2]) k.box(0.6, 2, 5, metal(), x, 0, -17);
  },
  'relay': (k, t, c) => {
    const z = SPACER + 1.6;
    k.pcb(27, 34, '#17181a', { z: SPACER, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 10.3, b * 14.4, 3.1])), text: [['1 RELAY', -10.5, 0, 1.6, 1]] });
    k.box(15.4, 19.2, 15.5, plastic('#2a8fe6', 0.45), 1, 1.5, z);
    k.face(15.4, 19.2, null, (g) => { g.fillStyle = '#eaf4ff'; g.font = '700 1.7px Arial, sans-serif'; g.fillText('SRD-05VDC-SL-C', 0, 0); g.fillText('10A 250VAC', 0, 2.6); }, 1, 1.5, z + 15.53);
    k.terminal(3, 1, 13, z); k.header(3, 0, -12.6, z);
    k.box(1.6, 0.8, 0.6, lens('#ff4040'), -8, -10, z);
    spacers(k, t, c, SPACER);
  },
  'l298n': (k, t, c) => {
    const z = SPACER + 1.6;
    k.pcb(43, 43, '#b3261e', { z: SPACER, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 18.5, b * 18.5, 3])), text: [['L298N', 4, 2, 2.4]] });
    const black = plastic('#1a1a1a', 0.45);
    k.box(2, 23, 25, black, -16.5, 0, z); for (let i = 0; i < 7; i++) k.box(9, 1.2, 25, black, -12, -10.8 + i * 3.6, z);
    k.box(4.6, 20, 15, plastic('#202020', 0.6), -5, 0, z);
    for (const y of [8.5, -7]) { k.rod(4, 9, plastic('#22252c', 0.4), 6, y, z); k.rod(3.7, 0.2, metal('#c9cbcc'), 6, y, z + 9); }
    k.terminal(3, 17.4, -6, z, 'y', '#2c7fd1', 5); k.terminal(2, 6, 17.4, z); k.terminal(2, 6, -17.4, z);
    k.header(6, 18.6, 3.2, z, { dir: 'y' });
    spacers(k, t, c, SPACER);
  },
  'module': (k, t, c) => {
    k.pcb(Math.max(46, c.sx + 6), Math.max(26, c.sy + 6), '#1f6b52', { z: SPACER, holes: [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * c.sx / 2, b * c.sy / 2, 3.2])) });
    k.box(10, 10, 1.6, plastic(PLUG), -4, 0, SPACER + 1.6); k.header(6, 6, -4, SPACER + 1.6);
    spacers(k, t, c, SPACER);
  }
};

/** Spacers under a module that is screwed down. */
function spacers(k, t, c, h) {
  const { shift = [0, 0] } = c.info;
  for (const [x, y] of corners(c)) k.rod(c.wide, h - 0.05, metal('#c9a24a'), x + shift[0], y + shift[1], 0, c.wide, 6);
}
/** Under a floor module: spacers at its screws, a foam pad if it is glued, or nothing when a printed holder has it. */
function stand(k, t, c, w, h) { if (c.hold === 'own') spacers(k, t, c, SPACER); else if (!c.held) k.box(w, h, SPACER, plastic('#e9e2cf', 0.9), 0, 0, 0); }
const corners = (c) => (c.info.one ? (c.sy ? [[0, -c.sy]] : []) : c.sx || c.sy ? (c.sx ? [-1, 1] : [0]).flatMap((a) => (c.sy ? [-1, 1] : [0]).map((b) => [a * c.sx / 2, b * c.sy / 2])) : []);

/**
 * The model of one component. c: the component from the design, info: its entry in PARTS, d: screw size in mm.
 * held: its printed holder from holders.js. The holder can move the component into the box, and has its own screws.
 */
export function componentModel(c, info, t, d, held = null) {
  const draw = COMPONENTS[c.part];
  if (!draw) return null;
  const k = new Kit(), s = info.shape === 'none' ? -1 : 1, { shift = [0, 0] } = info;
  if (held) {
    const part = new Kit();
    draw(part, t, { ...c, info, held });
    part.position.z = -s * pushOf(held, c);
    k.add(part, holderScrews(held, t, s));
    return k;
  }
  const lift = pushOf(null, c), part = new Kit();
  draw(part, t, { ...c, info, wide: d > 2.5 ? 2.75 : 2 });
  part.position.z = -s * lift;
  k.add(part);
  if (lift) for (const [x, y] of corners({ ...c, info })) {                           // spacer, and the nut behind the module
    k.rod(2.75, lift - 0.05, metal('#c9a24a'), x, y, -lift, 2.75, 6);
    k.rod(3.1, 2.4, metal('#b9bcc1'), x, y, -lift - 1.6 - 2.45, 3.1, 6);
  }
  if (info.screw && c.hold !== 'none') for (const [x, y] of corners({ ...c, info })) k.add(screwAt(d, x + shift[0], y + shift[1], t, 7, s));
  return k;
}
/** A screw with its head outside the box. s: -1 when the model stands on the panel and z points into the box. */
function screwAt(d, x, y, t, long, s) {
  const one = new Kit();
  one.screw(d, 0, 0, t, long);
  if (s < 0) one.rotation.y = Math.PI;
  one.position.set(x, y, 0);
  return one;
}
/** The M3 screws and nuts of a printed holder. */
export function holderScrews(held, t, s) {
  const k = new Kit();
  for (const [x, y] of held.ears) {
    k.add(screwAt(3, x, y, t, screwLength(held, t) - t, s));
    k.rod(3.1, 2.4, metal('#b9bcc1'), x, y, s > 0 ? -held.stack + 0.1 : held.stack - 2.5, 3.1, 6);
  }
  return k;
}

// ---------- Boards ----------
/** An ESP32 module: small board with a silver can and a printed antenna on the far (right) end. */
function wroom(k, x, y, z, name, w = 18, l = 25.5) {
  k.box(l, w, 0.8, plastic('#18191b'), x + l / 2, y, z);
  k.soft(17.4, w - 2, 2.4, 0.4, metal('#c9cbcc', 0.42), x + 9.4, y, z + 0.8);
  k.face(17.4, w - 2, null, (g) => { g.rotate(-Math.PI / 2); g.fillStyle = '#4a4d50'; g.font = '700 1.7px Arial, sans-serif'; g.fillText(name, 0, 0); g.font = '700 2.6px Arial, sans-serif'; g.fillText('ESP32', 0, -4); }, x + 9.4, y, z + 3.23);
  k.face(6.4, w - 1.4, null, (g) => { g.strokeStyle = '#c9a24a'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-2.6, -7); for (let i = 0; i < 6; i++) { const yy = -6 + i * 2.3; g.lineTo(2.4, yy); g.lineTo(2.4, yy + 1.15); g.lineTo(-1, yy + 1.15); g.lineTo(-1, yy + 2.3); } g.stroke(); }, x + l - 3.4, y, z + 0.83);
}
const tact = (k, x, y, z) => { k.box(6, 3.6, 1.4, metal('#d6d6d2'), x, y, z); k.rod(0.9, 0.8, plastic('#232323'), x, y, z + 1.4, 0.9, 14); };
/** Small USB socket, opening to the left. */
const usb = (k, x, y, z, w = 8.6, h = 3.2, long = 7.2) => { k.soft(w, h, long, h / 2.4, metal('#b9bcc1'), 0, 0, 0); const m = k.children.at(-1); m.rotation.set(0, Math.PI / 2, 0); m.rotateZ(Math.PI / 2); m.position.set(x, y, z + h / 2); k.box(0.1, w - 1.6, h - 1.2, plastic('#0b0b0c'), x - 0.02, y, z + 0.6); };

function devkit(k, l, w, z, { rows, first, name, usbW }) {
  const c = w / 2, t = z + 1.6;
  k.pcb(l, w, '#1c1d20', { x: l / 2, y: c, z, r: 1.2, holes: name === 'V1' ? [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 23.35, b * 11.7, 3])) : [-1, 1].flatMap((a) => [-1, 1].map((b) => [a * (l / 2 - 2.2), b * (w / 2 - 2.2), 2.8])), text: [[name === 'V1' ? 'ESP32 DEVKIT V1' : 'ESP32-DevKitC', -8.4, 0, 1.5, 1]] });
  wroom(k, l - 26.1, c, t, 'ESP-WROOM-32');
  k.box(5, 5, 0.9, plastic('#1b1b1b'), 13.5, c + 1, t); k.box(3.5, 6.5, 1.6, plastic(PLUG), 20.5, c - 6, t); k.box(2.8, 3.5, 1.8, plastic('#e8a628'), 24, c + 5, t);
  tact(k, 4, c + 8.2, t); tact(k, 4, c - 8.2, t);
  usb(k, -1, c, t, usbW, 2.9, 5.8);
  for (const y of [1.4, w - 1.4]) k.header(rows, first, y, z - 2.5, { up: -1, down: 6 });
}

const BOARD_MODELS = {
  'esp32-s3': (k, l, w) => {
    k.pcb(l, w, '#17181a', { x: l / 2, y: w / 2, r: 1, text: [['ESP32-S3-DevKitC-1', -21.6, 0, 1.4, 1], ['RGB', -8, 4.4, 1]] });
    wroom(k, l - 19.2, w / 2, 1.6, 'ESP32-S3-WROOM-1');   // the antenna hangs over the end
    k.box(3.4, 4.6, 1.6, plastic(PLUG), 30.5, w / 2 + 5, 1.6); k.box(3.4, 3.4, 0.9, plastic('#1b1b1b'), 13, w / 2 - 4.5, 1.6);
    k.box(3.6, 3.6, 1.2, plastic('#f4f4ef'), 21, w / 2 + 4.4, 1.6); k.rod(1.3, 0.05, lens('#8fd0ff'), 21, w / 2 + 4.4, 2.8);
    tact(k, 28, w / 2 - 4, 1.6); tact(k, 33, w / 2 - 4, 1.6);
    for (const s of [-4.8, 4.8]) usb(k, -1, w / 2 + s, 1.6);
    for (const y of [1.27, w - 1.27]) k.header(22, 4.5, y, -2.5, { up: -1, down: 6 });
  },
  'esp32-30': (k, l, w) => devkit(k, l, w, 0, { rows: 15, first: 9.6, name: 'V1', usbW: 7.6 }),
  'esp32-38': (k, l, w) => devkit(k, l, w, 0, { rows: 19, first: 4.6, name: 'C', usbW: 7.6 }),
  // Measured from photos of the San3a boards. `edge`: the far end has a step on both sides.
  'esp32-exp30': (k, l, w) => expansion(k, l, w, 'esp32-exp30', { color: '#232528', name: 'ESP32 30P', edge: [[65.7, 2.2], [68.5, 5], [68.5, 38], [65.7, 41.5]],
    sockets: [15, 25.1, [14.1, 39.5], '#161616'], rows: [13, 29.8, [10.5, 7.96, 5.42], [43.1, 45.64, 48.18], ['#161616', '#161616', '#161616']],
    blocks: [[17.7, 6], [17.7, 44.8]], caps: [[16.5, 15.6], [17.1, 25]], chip: [8.9, 27.7], dev: [51.5, 28.3, 15.5, 'V1'] }),
  'esp32-exp38': (k, l, w) => expansion(k, l, w, 'esp32-exp38', { color: '#4a2a6b', name: 'ESP32S 38P', edge: [[75, 0], [77.5, 2.6], [77.5, 37], [75, 40.5]],
    sockets: [19, 26.9, [13.7, 36.5, 39.1], '#e8b92c'], rows: [17, 29.2, [9.7, 7.1, 4.5], [43.6, 46.2, 48.8], ['#161616', '#e23b33', '#e8b92c']],
    blocks: [[16.6, 4.7], [18.3, 44.2]], caps: [[18.2, 14.5], [19.1, 23.3]], chip: [10.2, 26.7], dev: [55, 28, 22.3, 'C'] }),
  'uno': (k, l, w, holes) => arduino(k, l, w, holes, false),
  'mega': (k, l, w, holes) => arduino(k, l, w, holes, true),
  'nano': (k, l, w) => {
    k.pcb(l, w, '#14508a', { x: l / 2, y: w / 2, r: 0.8, text: [['NANO', -7, 0, 1.8, 1]] });
    const m = k.box(7, 7, 1, plastic('#1b1b1b'), 24, w / 2, 1.6); m.rotation.z = Math.PI / 4;
    tact(k, 33, w / 2, 1.6);
    for (const y of [1.3, w - 1.3]) k.header(15, 3.8, y, -2.5, { up: -1, down: 6 });
    k.header(3, 40, w / 2 - 2.54, 1.6, { dir: 'y', rows: 2 });
  },
  'pi4': (k, l, w, holes) => {
    k.pcb(l, w, '#1b7a3f', { x: l / 2, y: w / 2, t: 1.4, r: 3, holes: holes.map(([x, y]) => [x - l / 2, y - w / 2, 2.7]), text: [['Raspberry Pi 4', -14, 19, 2.4]] });
    k.box(15, 15, 2.4, metal('#c9cbcc', 0.4), 29.2, 32.5, 1.4); k.box(14, 10, 1, plastic('#1b1b1b'), 45.5, 32.5, 1.4); k.box(12, 10, 1.6, metal('#d6d8da'), 11, 41, 1.4);
    k.box(8, 8, 1, plastic('#1b1b1b'), 60, 36, 1.4); k.box(2.5, 22, 5.5, plastic('#e7e3da'), 4, 28, 1.4); k.box(2.5, 22, 5.5, plastic('#e7e3da'), 46.5, 11.5, 1.4);
    k.header(20, 8.37, 51.2, 1.4, { rows: 2 });
  },
  'breadboard': (k, l, w, holes, t) => {
    k.soft(l, w, t, 1, plastic('#f4f2ea', 0.6), l / 2, w / 2, 0);
    k.face(l, w, '#f4f2ea', (g) => {
      g.fillStyle = '#dedad0'; g.fillRect(-l / 2, -1.5, l, 3);
      for (const s of [-1, 1]) for (const [y, c] of [[w / 2 - 1.4, '#d23b3b'], [w / 2 - 8.2, '#2f62c9']]) { g.fillStyle = c; g.fillRect(-l / 2 + 3, s * y - 0.2, l - 6, 0.4); }
      g.fillStyle = '#3f3c36';
      const n = Math.floor((l - 6) / 2.54), hole = (x, y) => g.fillRect(x - 0.5, y - 0.5, 1, 1);
      for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 2.54; for (const s of [-1, 1]) { for (let r = 0; r < 5; r++) hole(x, s * (3.81 + r * 2.54)); if (i % 6 !== 5) for (const y of [w / 2 - 3.6, w / 2 - 6.1]) hole(x, s * y); } }
    }, l / 2, w / 2, t + 0.03);
  },
  'custom': (k, l, w, holes, t) => {
    k.pcb(l, w, '#1f6b52', { x: l / 2, y: w / 2, t, r: 1, holes: holes.map(([x, y]) => [x - l / 2, y - w / 2, 3.2]) });
    if (l > 25 && w > 20) k.box(10, 10, 1.6, plastic(PLUG), l / 2, w / 2, t);
  }
};

/** An expansion board with its ESP32 plugged in. sockets, rows: how many pins, the first one, and where the rows are. */
function expansion(k, l, w, id, { color, name, edge, sockets: [pins, from, lines, tint], rows: [n, rowFrom, front, back, colors], blocks, caps, chip, dev: [dl, dw, at, kind] }) {
  const { holes, hole } = BOARDS[id], outline = [[0, 0], [edge[0][0], 0], ...edge, [edge.at(-1)[0], w], [0, w]];
  k.pcb(l, w, color, { x: l / 2, y: w / 2, outline: outline.map(([x, y]) => [x - l / 2, y - w / 2]), holes: holes.map(([x, y]) => [x - l / 2, y - w / 2, hole]), text: [[`${name} Expansion board`, 6, 0, 1.9]] });
  for (const y of lines) k.socket(pins, from, y, 1.6, 8.5, 'x', tint);
  for (const side of [front, back]) colors.forEach((c, i) => k.header(n, rowFrom, side[i], 1.6, { color: c }));
  for (const [x, y] of blocks) k.header(4, x, y, 1.6, { rows: 2 });
  for (const [x, y] of caps) k.rod(3.1, 5.8, metal('#c4c7ca'), x, y, 1.6);
  k.box(3.5, 6.5, 1.6, plastic(PLUG), ...chip, 1.6);
  const dev = new Kit();
  devkit(dev, dl, dw, 12.6, { rows: pins, first: from - at, name: kind, usbW: 7.6 });
  dev.position.set(at, (lines[0] + lines.at(-1)) / 2 - dw / 2, 0);
  k.add(dev);
}

function arduino(k, l, w, holes, mega) {
  k.pcb(l, w, '#0b6a78', { x: l / 2, y: w / 2, r: 2, holes: holes.map(([x, y]) => [x - l / 2, y - w / 2, 3.2]), text: [[mega ? 'MEGA 2560' : 'UNO', mega ? -6 : 8, 11, 3.6]] });
  const s = (n, x, y) => k.socket(n, x, y, 1.6);
  s(10, 18.8, 50.8); s(8, 44.7, 50.8);
  if (mega) {
    s(8, 68.6, 50.8); s(8, 26.7, 2.54); s(8, 50.8, 2.54); s(8, 73.7, 2.54);
    for (const x of [94, 96.5]) k.socket(18, x, 5.1, 1.6, 8.5, 'y');
    k.box(14, 14, 1.2, plastic('#1b1b1b'), 55, 26, 1.6);
  } else {
    s(8, 27.9, 2.54); s(6, 50.8, 2.54);
    k.box(35.6, 9, 3.4, plastic('#1d1d1f'), 46.5, 13, 3); k.box(35.6, 7.6, 1.4, plastic('#2a2a2c'), 46.5, 13, 1.6);
    k.header(3, 63.6, 25.4, 1.6, { dir: 'y' });
  }
  k.box(7, 7, 1, plastic('#1b1b1b'), 24, 36, 1.6); k.box(11, 4.5, 3.6, metal(), 22, 27, 1.6); tact(k, 6.5, 48.6, 1.6);
  for (const y of [15, 22]) { k.rod(3.2, 5.5, metal('#c4c7ca'), 13.5, y, 1.6); }
}

/** The connector of one port, opening outwards. q: port from boards.js. */
function connector(k, q, l, w, z) {
  const [a, b, h] = q.body, g = new Kit();        // built opening towards -y, a wide, b deep
  const jack = /jack/i.test(q.label), audio = /audio/i.test(q.label);
  if (jack || audio) {
    g.box(a, b - (audio ? 2.5 : 0), h, plastic(jack ? '#141414' : '#1d1d1f'), 0, b / 2 + (audio ? 1.25 : 0), 0);
    const hole = g.rod(jack ? 3.2 : 2.6, 0.1, plastic('#5a5d60', 0.9), 0, 0, 0); hole.rotation.x = Math.PI / 2; hole.position.set(0, audio ? 2.4 : -0.03, h / 2);
    if (jack) { const pin = g.rod(1, 3, gold(), 0, 0, 0); pin.rotation.x = Math.PI / 2; pin.position.set(0, 1.7, h / 2); }
    if (audio) { const nose = g.rod(3, 2.5, plastic('#1d1d1f'), 0, 0, 0); nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.25, h / 2); }
  } else {
    g.box(a, b, h, metal('#c4c7ca'), 0, b / 2, 0);
    g.box(a - 1.4, 0.1, h - 1.4, plastic('#0d0d0f'), 0, -0.02, 0.7);
    const tongue = /USB 3/.test(q.label) ? '#2a63d6' : /USB-B/.test(q.label) ? '#f2f2ee' : '#26272a';
    if (h > 6) for (const y of /USB [23]/.test(q.label) ? [h * 0.3, h * 0.72] : [h / 2]) g.box(a * 0.62, 0.1, 1.8, plastic(tongue), 0, -0.05, y - 0.9);
  }
  if (q.side === 'front') g.position.set(q.at, -q.over, z);
  if (q.side === 'back') { g.rotation.z = Math.PI; g.position.set(q.at, w + q.over, z); }
  if (q.side === 'left') { g.rotation.z = -Math.PI / 2; g.position.set(-q.over, q.at, z); }
  if (q.side === 'right') { g.rotation.z = Math.PI / 2; g.position.set(l + q.over, q.at, z); }
  k.add(g);
}

/**
 * The model of the main board. `holes` are its mounting holes when it is screwed down.
 * stand: { under, floor, size } draws the spacers, screws and nuts that hold it to a flat floor.
 */
export function boardModel(id, p, ports, holes, stand) {
  const k = new Kit(), draw = BOARD_MODELS[id];
  if (!draw) return k;
  if (stand) for (const [x, y] of holes) {
    const { under, floor, size } = stand;
    if (under > 0.2) k.rod(size * 0.92, under - 0.04, metal('#c9a24a'), x, y, -under, size * 0.92, 6);
    k.rod(size * 0.95, size * 0.6, metal('#b9bcc1'), x, y, -under - floor - size * 0.6);
    k.rod(size / 2, under + floor + p.t + 3.5, metal('#a9acb0'), x, y, -under - floor, size / 2, 14);
    k.rod(size * 1.03, size * 0.8, metal('#b9bcc1'), x, y, p.t + 0.05, size * 1.03, 6);
  }
  draw(k, p.l, p.w, holes, p.t);
  for (const q of ports) if (q.body) connector(k, q, p.l, p.w, p.t);
  return k;
}
