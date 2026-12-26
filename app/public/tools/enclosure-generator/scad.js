// Writes the laser-cut box as an OpenSCAD file that people can open, read and change.
// It follows the same rules as laser.js; the test renders both and compares them.
// Other shapes are written by plates.js, from the finished panels.
import { layout, openings, ventSlots } from './geometry.js';
import { platesSCAD } from './plates.js';
import { isPlain } from './shapes.js';

const f = (n) => String(+n.toFixed(3));

/** `result` comes from buildLaser(). */
export function toSCAD(p, result) {
  if (!isPlain(p)) return platesSCAD(p, result.panels, (id) => result.parts.find((x) => x.id === id).away);
  const d = layout(p);
  const all = openings(p, d);
  const holes = [...all, ...ventSlots(p, d, all).map((v) => ({ ...v, label: 'Ventilation' }))];
  const faces = { front: 'front', back: 'back', left: 'left', right: 'right', floor: 'floor', lid: 'lid' };
  const list = (face) => {
    let last = '';
    const flat = face === 'floor' || face === 'lid';
    return holes.filter((h) => h.face === face).map((h) => {
      const note = h.label === last ? '' : `  // ${h.label.replace(/[\r\n]/g, ' ')}\n`;
      last = h.label;
      const x = f(h.u - d.faceW[face] / 2), y = flat ? f(h.v - d.Y / 2) : f(h.v - p.sheet);
      return note + (h.shape === 'round' ? `  round_hole(${x}, ${y}, ${f(h.w)});` : `  rect_hole(${x}, ${y}, ${f(h.w)}, ${f(h.h)});`);
    }).join('\n') || '  // no openings';
  };
  return `// Laser-cut enclosure, made with the San3a Academy Enclosure Generator.
// All sizes are in millimetres. Change the numbers below and press F5.

/* [What to show] */
view = "assembled";      // [assembled, exploded, flat]
// For cutting: choose "flat", press F6, then File > Export > DXF.

/* [Inside size] */
inside_length = ${f(d.X)};
inside_width  = ${f(d.Y)};
inside_height = ${f(d.H - p.sheet)};

/* [Material and laser] */
sheet     = ${f(p.sheet)};      // material thickness: measure it, "3 mm" plywood is often 2.7
clearance = ${f(p.play)};    // how much narrower each finger is than its slot
kerf      = ${f(p.kerf)};   // width the laser burns away (only used in the flat view)

/* [Hidden] */
$fn = 48;
part_gap = 6;
explode = view == "exploded" ? max(18, min(inside_length, inside_width, inside_height) * 0.55) : 0;

// ---------- Openings ----------
// round_hole(x, y, diameter) and rect_hole(x, y, width, height).
// Walls: x is from the middle of the wall, y is up from the top of the floor.
// Floor and lid: x and y are from the middle.
${Object.keys(faces).map((id) => `module ${id}_holes() {\n${list(id)}\n}`).join('\n')}

module round_hole(x, y, diameter) { translate([x, y]) circle(d = diameter); }
module rect_hole(x, y, width, height) { translate([x, y]) square([width, height], center = true); }

// ---------- Finger joints ----------
// An odd number of fingers, each about three times the material thickness.
function odd(n) = n % 2 == 1 ? n : n - 1;
function fingers(length) = max(3, odd(floor(length / (3 * sheet))));

// Every second finger along an edge. ends: this panel has the first and last finger.
// corners: the end fingers also fill the corners of the box.
module comb(length, ends, corners) {
  n = fingers(length);
  size = length / n;
  for (i = [(ends ? 0 : 1) : 2 : n - 1]) {
    from = i == 0 && corners ? -sheet : i * size + clearance / 2;
    to = i == n - 1 && corners ? length + sheet : (i + 1) * size - clearance / 2;
    translate([from, -0.01]) square([to - from, sheet + 0.01]);
  }
}

// A panel with fingers on all four edges
module panel(w, h, flat_ends, side_ends, corners) {
  square([w, h]);
  translate([0, h]) comb(w, flat_ends, corners);
  mirror([0, 1]) comb(w, flat_ends, corners);
  translate([w, 0]) mirror([1, -1]) comb(h, side_ends, corners);
  mirror([1, 0]) mirror([1, -1]) comb(h, side_ends, corners);
}

// ---------- The six flat parts ----------
module front_part() { wall_part(inside_length, true) front_holes(); }
module back_part()  { wall_part(inside_length, true) back_holes(); }
module left_part()  { wall_part(inside_width, false) left_holes(); }
module right_part() { wall_part(inside_width, false) right_holes(); }
module floor_part() { flat_part() floor_holes(); }
module lid_part()   { flat_part() lid_holes(); }

module wall_part(w, is_front) {
  difference() {
    panel(w, inside_height, true, is_front, is_front);
    translate([w / 2, 0]) children();
  }
}
module flat_part() {
  difference() {
    panel(inside_length, inside_width, false, false, false);
    translate([inside_length / 2, inside_width / 2]) children();
  }
}

// ---------- Views ----------
module thick(name) { color(name) linear_extrude(sheet) children(); }

module assembled() {
  translate([0, -explode, sheet]) rotate([90, 0, 0]) thick("BurlyWood") front_part();
  translate([0, inside_width + sheet + explode, sheet]) rotate([90, 0, 0]) thick("BurlyWood") back_part();
  translate([-sheet - explode, 0, sheet]) rotate([90, 0, 90]) thick("Tan") left_part();
  translate([inside_length + explode, 0, sheet]) rotate([90, 0, 90]) thick("Tan") right_part();
  translate([0, 0, -explode]) thick("Wheat") floor_part();
  translate([0, 0, sheet + inside_height + explode]) thick("Wheat") lid_part();
}

module flat() {
  step_x = max(inside_length, inside_width) + 2 * sheet + part_gap;
  wall_y = inside_height + 2 * sheet + part_gap;
  offset(delta = kerf / 2) {
    front_part();
    translate([step_x, 0]) back_part();
    translate([0, wall_y]) left_part();
    translate([step_x, wall_y]) right_part();
    translate([0, 2 * wall_y]) floor_part();
    translate([step_x, 2 * wall_y]) lid_part();
  }
}

if (view == "flat") flat(); else assembled();
`;
}
