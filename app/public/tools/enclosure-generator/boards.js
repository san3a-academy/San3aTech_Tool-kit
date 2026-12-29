// Board and part data for the Enclosure Generator. All sizes are in millimetres.
//
// How to read a board:
//   l, w        board length (left to right) and width (front to back)
//   t           board thickness
//   top         tallest part above the board
//   under       free space needed below the board (header pins, solder)
//   holes       mounting holes as [x, y], measured from the front-left corner
//   hole        their diameter
//   covered     numbers of the holes that a part on the board covers, counted from 0. They get no screw
//   screw       board screw to start with. M3 is the default; use a smaller one only if M3 does not go in
//   overhang    parts that stick out past the board edge without needing an opening, for example an antenna
//   slack       extra room in the floor holes, where the hole positions are not certain
//   grip        longest corner posts that stay clear of the parts on the board (6 mm if left out)
//   mount       'posts' (screw posts) or 'cradle' (printed holder with M3 screws, for boards without usable holes)
//   ports       openings made automatically:
//     side      'left', 'right', 'front' or 'back'
//     at        centre of the port along that side, from the front-left corner
//     z         centre of the port above the top face of the board
//     w, h      size of the opening (big enough for the cable's plastic plug)
//     body      [width, depth, height] of the connector, only used for the drawing
//     over      how far the connector sticks out past the board edge
//
// Sources: Espressif DevKitC-1 PCB drawing (62.74 x 25.40), Raspberry Pi product drawings (85 x 56, holes 58 x 49),
// and the NopSCADlib board list for the Uno, Nano, 30-pin ESP32 and connector positions. The expansion boards were
// measured from top-view photos of the San3a boards, with the 2.54 mm header pins as the ruler. The 30-pin one agrees
// with its Fritzing drawing within 0.1 mm. The 38-pin one agrees with the sizes shops give (77 to 78 x 53 to 54 mm).
// Clone boards differ, so the page asks people to measure theirs.

export const BOARDS = {
  'esp32-s3': {
    name: 'ESP32-S3 DevKitC-1',
    note: 'The official board is 62.7 mm long, but many copies are about 63.5 mm. One wide opening covers both USB ports. The antenna hangs over the far end.',
    l: 63.5, w: 25.4, t: 1.6, top: 6, under: 10, holes: [], screw: 'M3', mount: 'cradle', grip: 2.6, overhang: { right: 6.3 },
    ports: [{ label: 'Two USB ports', side: 'left', at: 12.7, z: 1.6, w: 22, h: 8, body: [20, 7, 3.2], over: 1 }]
  },
  'esp32-30': {
    name: 'ESP32 DevKit V1 (30 pins)',
    note: 'Hole spacing 46.7 x 23.4 mm. Copies vary. The holes are about 3 mm, so an M3 screw can be tight: use M2.5 if it does not go in.',
    l: 51.5, w: 28.3, t: 1.6, top: 6, under: 10, screw: 'M3', hole: 3, mount: 'posts',
    holes: [[2.4, 2.45], [49.1, 2.45], [49.1, 25.85], [2.4, 25.85]],
    ports: [{ label: 'USB port', side: 'left', at: 14.15, z: 1.5, w: 13, h: 8, body: [8, 6, 3], over: 1 }]
  },
  'esp32-38': {
    name: 'ESP32 DevKitC (38 pins)',
    note: 'The holes of this board (2.8 mm, some copies have none) are too small for M3, so a holder grips its corners. Copies vary by up to 1 mm.',
    l: 55, w: 28, t: 1.6, top: 6, under: 10, holes: [], screw: 'M3', mount: 'cradle',
    ports: [{ label: 'USB port', side: 'left', at: 14, z: 1.5, w: 13, h: 8, body: [8, 6, 3], over: 1 }]
  },
  'esp32-exp30': {
    name: 'ESP32 expansion board (30 pins)',
    note: 'With the ESP32 plugged in. Four 3.5 mm holes for M3 screws. The USB port of the ESP32 sits about 15 mm behind the wall: upload your code first, or push the plug through its opening.',
    l: 68.5, w: 53.5, t: 1.6, top: 20, under: 5, screw: 'M3', hole: 3.5, mount: 'posts',
    holes: [[13.3, 2.05], [15.05, 50.9], [66, 7.63], [66, 35.65]],
    ports: [
      { label: 'Power jack', side: 'left', at: 7.8, z: 6, w: 11.5, h: 12.5, body: [9, 13.5, 11], over: 4.5 },
      { label: 'Board Micro USB port (power)', side: 'left', at: 18.8, z: 1.6, w: 11.5, h: 8, body: [7.6, 5.6, 2.9], over: 1 },
      { label: 'ESP32 USB port', side: 'left', at: 26.8, z: 14, w: 13, h: 9, over: 0 },
      { label: 'Board USB-C port (power)', side: 'left', at: 38.2, z: 1.6, w: 13, h: 8, body: [9, 7, 3.2], over: 1 }
    ]
  },
  'esp32-exp38': {
    name: 'ESP32 expansion board (38 pins)',
    note: 'With the ESP32 plugged in. It has four 3.5 mm holes, but a pin header covers half of one, so three M3 screws are used. The one beside the power jack has little room for its nut: if it does not fit, the other two hold the board. Hole positions come from a photo, so the holes in the floor get 0.4 mm extra room. The USB port of the ESP32 sits about 22 mm behind the wall: upload your code first, or push the plug through its opening.',
    l: 77.5, w: 54, t: 1.6, top: 20, under: 5, screw: 'M3', hole: 3.5, slack: 0.4, mount: 'posts',
    holes: [[14.25, 1.95], [15.4, 49.7], [75.3, 7.05], [75.3, 34.7]], covered: [3],
    ports: [
      { label: 'Power jack', side: 'left', at: 7.2, z: 6, w: 11.5, h: 12.5, body: [9, 13.5, 11], over: 1 },
      { label: 'Board Micro USB port (power)', side: 'left', at: 18.3, z: 1.6, w: 11.5, h: 8, body: [7.6, 5.6, 2.9], over: 0.4 },
      { label: 'ESP32 USB port', side: 'left', at: 26.2, z: 14, w: 13, h: 9, over: 0 },
      { label: 'Board USB-C port (power)', side: 'left', at: 38.7, z: 1.6, w: 13, h: 8, body: [9, 7, 3.2], over: 0.4 }
    ]
  },
  'uno': {
    name: 'Arduino Uno R3',
    note: 'Leave more room above if you plug in a shield.',
    l: 68.6, w: 53.4, t: 1.6, top: 12, under: 4, screw: 'M3', hole: 3.2, mount: 'posts',
    holes: [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]],
    ports: [
      { label: 'USB-B port', side: 'left', at: 37.8, z: 5.4, w: 13.5, h: 12.5, body: [12, 16, 10.8], over: 6.3 },
      { label: 'Power jack', side: 'left', at: 7.6, z: 6, w: 11.5, h: 12.5, body: [9, 13.5, 11], over: 1.9 }
    ]
  },
  'nano': {
    name: 'Arduino Nano',
    note: 'The opening fits Mini, Micro and USB-C versions. The holes are too small for normal screws, so a holder grips its corners.',
    l: 43.2, w: 17.8, t: 1.6, top: 9, under: 10, holes: [], screw: 'M3', mount: 'cradle',
    ports: [{ label: 'USB port', side: 'left', at: 8.9, z: 2, w: 13, h: 8.5, body: [7.7, 9, 3.9], over: 1 }]
  },
  'pi4': {
    name: 'Raspberry Pi 4',
    note: 'Turn on ventilation: this board runs warm. Its holes are 2.7 mm, so M3 does not fit and M2.5 is used. The SD card is reached by opening the case.',
    l: 85, w: 56, t: 1.4, top: 17, under: 4, screw: 'M2.5', hole: 2.7, mount: 'posts',
    holes: [[3.5, 3.5], [61.5, 3.5], [61.5, 52.5], [3.5, 52.5]],
    ports: [
      { label: 'USB-C power', side: 'front', at: 11.2, z: 1.6, w: 13, h: 8, body: [9, 7.4, 3.2], over: 1.5 },
      { label: 'HDMI 0', side: 'front', at: 26, z: 1.5, w: 12.5, h: 8, body: [6.6, 7.5, 3], over: 1.5 },
      { label: 'HDMI 1', side: 'front', at: 39.5, z: 1.5, w: 12.5, h: 8, body: [6.6, 7.5, 3], over: 1.5 },
      { label: 'Audio', side: 'front', at: 54, z: 3, w: 9, h: 9, body: [7, 14, 6], over: 2.5 },
      { label: 'USB 2', side: 'right', at: 9, z: 8, w: 15.5, h: 17, body: [13.2, 17, 15.6], over: 3 },
      { label: 'USB 3', side: 'right', at: 27, z: 8, w: 15.5, h: 17, body: [13.2, 17, 15.6], over: 3 },
      { label: 'Ethernet', side: 'right', at: 45.75, z: 6.9, w: 17, h: 14.6, body: [16, 21, 13.6], over: 3 }
    ]
  },
  'mega': {
    name: 'Arduino Mega 2560',
    note: 'Leave more room above if you plug in a shield.',
    l: 101.6, w: 53.4, t: 1.6, top: 12, under: 4, screw: 'M3', hole: 3.2, mount: 'posts',
    holes: [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56], [90.17, 50.8], [96.52, 2.54]],
    ports: [
      { label: 'USB-B port', side: 'left', at: 37.8, z: 5.4, w: 13.5, h: 12.5, body: [12, 16, 10.8], over: 6.3 },
      { label: 'Power jack', side: 'left', at: 7.6, z: 6, w: 11.5, h: 12.5, body: [9, 13.5, 11], over: 1.9 }
    ]
  },
  'breadboard': {
    name: 'Half breadboard (400 points)',
    note: 'Stick it down with its own tape. "Tallest part above" is the room for your board and wires.',
    l: 83, w: 55, t: 9, top: 25, under: 0, holes: [], screw: 'M3', mount: 'none', ports: []
  },
  'custom': {
    name: 'My own board',
    note: 'Type the size of your board, then add its ports under Openings.',
    l: 70, w: 50, t: 1.6, top: 12, under: 5, screw: 'M3', mount: 'posts', holes: 'grid', ports: []
  },
  'none': {
    name: 'Empty box',
    note: 'A plain box with no board holders. Good for breadboards, batteries or loose parts.',
    l: 90, w: 60, t: 0, top: 0, under: 0, holes: [], screw: 'M3', mount: 'none', ports: []
  }
};

// Components that show on a panel (or screw to the floor). This is the library to grow.
//   shape       'rect', 'round', 'pair' (two round holes, `gap` mm between centres) or 'none'
//   w, h        size of the part that goes through the panel; `w` is the diameter of round holes
//   fit         true: the opening is made bigger by the tolerance on every side. Leave it out for windows and cables.
//   extra       small openings for things on the front of the module: [right, up, width, height]. On the HC-SR04 these are
//               its crystal, which is 3.5 mm high, and the soldered pins
//   sx, sy      screw holes: distance apart sideways and up-down. sy 0 means two screws in one line.
//   snug        true: a round part that is pushed into a hole of exactly its own diameter, such as an LED
//   one         true: the module has one mounting hole. `sy` is how far it lies below the middle of the opening.
//   slot        extra height of that hole in the panel, where its place differs between copies of the module
//   lift        length of the spacer that keeps the module off the panel, so there is room for its solder joints
//   screw       screw size to start with. M3 is the default; smaller only where the module's own holes are smaller.
//   holes       the module's own mounting holes: [how many, diameter, apart sideways, apart up-down]
//   shift       [right, up] from the middle of the opening to the middle of the screws
//   body        [width, height, depth] of the space taken up behind the panel, plugs and wires included
//   off         [right, up] from the middle of the opening to the middle of that space
//   out, solid  how far it sticks out, and whether models.js draws it
// Sizes come from the Bench simulator (docs/PARTS.md, docs/COMPONENTS.md and its 3D models) where it has the
// part. The others are the usual size of that module. Cheap modules differ between sellers, so measure yours.
// Mounting holes: HC-SR501 data sheet (28 mm apart, M2), 1602A data sheets (75 x 31 mm, 2.5 to 3 mm), SG90 drawings,
// FC-51 data sheet (one 3 mm hole), people who measured the HC-SR04 (42 x 17 mm, 2 mm), and the Fritzing drawings.
// The place of the hole on the IR and LDR modules was measured from photos, with the 2.54 mm pins as the ruler.
// On the DHT11 module it is an estimate, and some copies have no hole. So the panel gets a slot there.
// Every module is held by its own holes. Only those without usable holes start with a printed holder, see holders.js.
export const PARTS = {
  'oled': { name: 'OLED 0.96"', holes: [4, 2.2, 23, 23], group: 'Displays', shape: 'rect', w: 25, h: 14, sx: 23, sy: 23, screw: 'M2', body: [27.3, 27.8, 16], solid: true },
  'lcd1602': { name: 'LCD 16x2 with I2C', holes: [4, 2.9, 75, 31], group: 'Displays', shape: 'rect', w: 71.2, h: 24.2, fit: true, sx: 75, sy: 31, screw: 'M3', body: [80, 36, 22], out: 3, solid: true },
  'lcd2004': { name: 'LCD 20x4 with I2C', holes: [4, 2.9, 93, 55], group: 'Displays', shape: 'rect', w: 97, h: 39.5, fit: true, sx: 93, sy: 55, screw: 'M3', body: [98, 60, 22], out: 3, solid: true },
  'seven-seg': { name: '7-segment digit 0.56"', group: 'Displays', shape: 'rect', w: 12.6, h: 19, fit: true, body: [14, 20, 16], out: 1, solid: true },
  'dht11': { name: 'DHT11 module (KY-015)', holes: [1, 3, 0, 0], group: 'Sensors', shape: 'rect', w: 12, h: 15.5, fit: true, one: true, sy: 16, slot: 5, lift: 3, screw: 'M3', body: [14.5, 40, 12], off: [0, -10.2], out: 2.5, solid: true },
  'ultrasonic': { name: 'Ultrasonic HC-SR04', holes: [4, 2, 42, 17], group: 'Sensors', shape: 'pair', w: 16, h: 16, fit: true, gap: 26, extra: [[0, 7.5, 11.4, 4.8], [0, -8.65, 11, 2.8]], body: [45, 26, 16], off: [0, -2.6], out: 9, solid: true },
  'pir': { name: 'Motion sensor HC-SR501', holes: [2, 2, 28, 0], group: 'Sensors', shape: 'round', w: 23, h: 23, fit: true, sx: 28, sy: 0, screw: 'M2', body: [33, 28, 18], off: [0, -1.5], out: 12, solid: true },
  'ir': { name: 'IR obstacle sensor', holes: [1, 3, 0, 0], group: 'Sensors', shape: 'pair', w: 5, h: 5, gap: 6.6, fit: true, one: true, sy: 27.4, lift: 3, screw: 'M3', body: [14, 45, 10], off: [0, -19.5], out: 4, solid: true },
  'lm35': { name: 'Temperature sensor LM35', group: 'Sensors', shape: 'rect', w: 4.8, h: 3.8, fit: true, body: [8, 6, 16], out: 3, solid: true },
  'ldr-module': { name: 'Light sensor module (LDR)', holes: [1, 3, 0, 0], group: 'Sensors', shape: 'round', w: 5.2, h: 5.2, fit: true, one: true, sy: 27.4, lift: 3, screw: 'M3', body: [14, 45, 10], off: [0, -19.5], solid: true },
  'ldr': { name: 'Light sensor (LDR)', group: 'Sensors', shape: 'round', w: 5.2, h: 5.2, snug: true, body: [8, 8, 8], out: 1, solid: true },
  'button12': { name: 'Push button (12 mm)', group: 'Controls', shape: 'round', w: 12, h: 12, fit: true, body: [17, 17, 22], out: 5, solid: true },
  'button16': { name: 'Push button (16 mm)', group: 'Controls', shape: 'round', w: 16, h: 16, fit: true, body: [21, 21, 28], out: 5, solid: true },
  'toggle': { name: 'Toggle switch (6 mm)', group: 'Controls', shape: 'round', w: 6, h: 6, fit: true, body: [14, 14, 22], out: 14, solid: true },
  'slide': { name: 'Slide switch (small, glued)', group: 'Controls', shape: 'rect', w: 8.6, h: 4.4, fit: true, body: [10, 6, 12], out: 4, solid: true },
  'rocker': { name: 'Rocker switch (19 x 13)', group: 'Controls', shape: 'rect', w: 18.8, h: 12.8, fit: true, body: [21, 15, 24], out: 4, solid: true },
  'round-rocker': { name: 'Round ON/OFF switch (20 mm)', group: 'Controls', shape: 'round', w: 20, h: 20, fit: true, body: [23.2, 23.2, 24], out: 4, solid: true },
  'pot': { name: 'Potentiometer with knob', group: 'Controls', shape: 'round', w: 7, h: 7, fit: true, body: [17, 24, 16], off: [0, -3.5], out: 14, solid: true },
  'keypad4': { name: 'Keypad 4x4 (stick-on)', group: 'Controls', shape: 'rect', w: 21, h: 3, body: [70, 84, 6], off: [0, 38.5], out: 1, solid: true },
  'keypad3': { name: 'Keypad 3x4 (stick-on)', group: 'Controls', shape: 'rect', w: 18.5, h: 3, body: [57, 84, 6], off: [0, 38.5], out: 1, solid: true },
  'led': { name: 'LED (5 mm)', group: 'Light, sound and motion', shape: 'round', w: 5, h: 5, snug: true, body: [7, 7, 12], out: 5, solid: true },
  'rgb-led': { name: 'RGB LED (5 mm)', group: 'Light, sound and motion', shape: 'round', w: 5, h: 5, snug: true, body: [7, 7, 12], out: 5, solid: true },
  'buzzer': { name: 'Buzzer (12 mm)', group: 'Light, sound and motion', shape: 'round', w: 12, h: 12, snug: true, body: [14, 14, 13], out: 1, solid: true },
  'hw508': { name: 'Buzzer module HW-508', holes: [1, 3, 0, 0], group: 'Light, sound and motion', shape: 'round', w: 12, h: 12, fit: true, one: true, sy: 10, slot: 3, lift: 3, screw: 'M3', body: [14, 41, 8], off: [0, -13.5], out: 2, solid: true },
  'servo': { name: 'Servo SG90', holes: [2, 2, 27.8, 0], group: 'Light, sound and motion', shape: 'rect', w: 22.8, h: 12.2, fit: true, sx: 27.8, sy: 0, screw: 'M2', body: [33, 13, 26], out: 8, solid: true },
  'fan': { name: 'Fan 50 mm (5010)', holes: [4, 4.3, 40, 40], group: 'Light, sound and motion', shape: 'round', w: 47, h: 47, sx: 40, sy: 40, screw: 'M3', body: [50, 50, 14], solid: true },
  'usb-c': { name: 'USB-C cable', group: 'Power and cables', shape: 'rect', w: 13, h: 8, body: [13, 8, 1] },
  'micro-usb': { name: 'Micro USB cable', group: 'Power and cables', shape: 'rect', w: 13, h: 8.5, body: [13, 8.5, 1] },
  'jack': { name: 'DC power socket (8 mm)', group: 'Power and cables', shape: 'round', w: 8, h: 8, fit: true, body: [12, 12, 18], out: 2, solid: true },
  'cable': { name: 'Cable hole', group: 'Power and cables', shape: 'round', w: 6, h: 6, body: [6, 6, 1] },
  'relay': { name: 'Relay module (1 channel)', holes: [4, 3.1, 20.6, 28.8], group: 'Modules to screw down', shape: 'none', w: 27, h: 34, sx: 20.6, sy: 28.8, screw: 'M3', body: [27, 34, 26], solid: true },
  'l298n': { name: 'Motor driver L298N', holes: [4, 3, 37, 37], group: 'Modules to screw down', shape: 'none', w: 43, h: 43, sx: 37, sy: 37, screw: 'M3', body: [43, 43, 34], solid: true },
  'mpu': { name: 'Motion module MPU6050', holes: [2, 3, 15.7, 0], group: 'Modules to screw down', shape: 'none', w: 21, h: 16, sx: 15.7, sy: 0, shift: [0, 5.5], screw: 'M3', body: [21, 16, 24], solid: true },
  'rcwl': { name: 'Microwave motion RCWL-0516', group: 'Modules to screw down', shape: 'none', w: 35.9, h: 17.3, body: [36, 17.5, 18], solid: true },
  'tilt': { name: 'Tilt switch KY-017', holes: [2, 2.3, 9.8, 0], group: 'Modules to screw down', shape: 'none', w: 15, h: 18.5, sx: 9.8, sy: 0, shift: [0, 6.6], screw: 'M2', body: [17, 20, 20], solid: true },
  'mosfet': { name: 'MOSFET switch module', holes: [2, 2, 14.1, 0], group: 'Modules to screw down', shape: 'none', w: 17, h: 34, sx: 14.1, sy: 0, shift: [0, -15.35], screw: 'M2', body: [19, 36, 24], solid: true },
  'mini-bb': { name: 'Mini breadboard (170 points)', group: 'Modules to screw down', shape: 'none', w: 47, h: 35, body: [47, 35, 30], solid: true },
  'module': { name: 'Other module (4 screws)', holes: [4, 3.2, 40, 20], group: 'Modules to screw down', shape: 'none', w: 46, h: 26, sx: 40, sy: 20, screw: 'M3', body: [46, 26, 20], solid: true },
  'rect': { name: 'Rectangle', group: 'Plain holes', shape: 'rect', w: 15, h: 10, body: [15, 10, 1] },
  'round': { name: 'Round hole', group: 'Plain holes', shape: 'round', w: 10, h: 10, body: [10, 10, 1] }
};

// Complete projects to start from. `add` lists [component, face, x, turned] and the page finds room for them.
export const EXAMPLES = {
  'smart-home': {
    name: 'Smart Home Monitor (ESP32)', board: 'esp32-30',
    add: [['oled', 'front', -18], ['button12', 'front', 8], ['button12', 'front', 28], ['dht11', 'right', 0, true]]
  },
  'distance-alarm': {
    name: 'Distance Alarm (Arduino Uno)', board: 'uno',
    add: [['ultrasonic', 'front', 0], ['lcd1602', 'lid', 0], ['buzzer', 'right', 0], ['led', 'front', 32]]
  },
  'motor-box': {
    name: 'Two-motor Controller (Arduino Uno)', board: 'uno',
    add: [['l298n', 'floor', 0], ['pot', 'lid', 0], ['rocker', 'lid', -30], ['cable', 'back', 0]]
  },
  'weather-hexagon': {
    name: 'Hexagon Weather Station (ESP32)', board: 'esp32-30', shape: { shape: 'polygon', sides: 6 },
    add: [['oled', 'a2', 0], ['button12', 'a3', 0], ['dht11', 'a5', 0]]
  },
  'smart-house': {
    name: 'Smart House with a roof (ESP32)', board: 'esp32-30', shape: { roof: 40, close: 'snap' },
    add: [['pir', 'a1', 0], ['dht11', 'a2', 0, true], ['led', 'a1', 30]]
  },
  'pyramid-lamp': {
    name: 'Pyramid Lamp (no board)', board: 'none', shape: { l: 90, w: 90, inside: 45, taper: 45, roof: 50, follow: true, close: 'snap' },
    add: [['pot', 'a1', 0], ['usb-c', 'a3', 0]]
  },
  'control-panel': {
    name: 'T-shaped Control Panel (Arduino Uno)', board: 'uno', shape: { add: [{ kind: 'box', on: 1, w: 46, out: 40, shift: 0 }] },
    add: [['lcd1602', 'lid', 0], ['button12', 'b2', -10], ['button12', 'b2', 10], ['buzzer', 'a2', 0]]
  }
};

// Hole sizes for each screw. pilot: the screw cuts its own thread in plastic.
// insert: for a heat-set brass insert. clear: the screw passes freely through a laser-cut hole (0.2 mm room on
// every side). print: the same for a 3D-printed hole. Plastic shrinks and holes come out about 0.4 mm smaller than
// drawn, so a hole for M3 is drawn 4 mm wide.
export const SCREWS = {
  'M2': { size: 2, pilot: 1.7, insert: 3.2, clear: 2.4, print: 3 },
  'M2.5': { size: 2.5, pilot: 2.1, insert: 3.6, clear: 2.9, print: 3.5 },
  'M3': { size: 3, pilot: 2.5, insert: 4.0, clear: 3.4, print: 4 }
};
