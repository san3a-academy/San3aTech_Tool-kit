# San3a Academy Toolkit

> Built by and for **San3a Academy** (San3a Tech), Cairo.

Internal tools dashboard and course tools for the San3a Academy team: live course scheduling, performance dashboards, a shared whiteboard for online sessions, course-specific tools, and small utilities.

The whole site is one **Cloudflare Worker** with static assets. There is no separate server to run: the Worker serves the pages, handles login, proxies Google Sheets data and hosts the whiteboard's realtime sync.

---

## What's in it
 
### Dashboard and courses (React app)
| Page | URL | Notes |
| :--- | :--- | :--- |
| Dashboard | `/` | Public |
| Course library | `/courses` | |
| Code & Create | `/courses/code-create` | Project journal, challenge wall, student portfolio |
| Debugging Fundamentals | `/courses/debugging` | Wizard, flowchart, system map, developer editor. Public |
| Employability | `/courses/employability` | Pre-course onboarding, PCB Design and Manufacturing |

### Course tools
- **Pre-Course Onboarding**: `/employability/pre-course.html` (also `/onboarding`). Staff link generator and learner onboarding portal. Public.
- **PCB Design and Manufacturing**: `/employability/pcb-design-and-manufacturing/`. San3a PCB fabrication kit: Gerber to 1000 DPI PNG, PNG to G-code (Mods), student guide. Runs fully in the browser. Public. See [PCB fabrication kit](#pcb-fabrication-kit).
- **Code & Create**: `/code-create/*.html`. The student portfolio reads its sheet through `/api/csv/portfolio`.

### General tools
- **Online Whiteboard**: `/whiteboard/`. Shared live board for online sessions. See [Whiteboard](#whiteboard).
- **Crash Courses Calendar**: `/calendar/`. Live schedule from Google Sheets with vacation/clash shifting.
- **Retired, unlisted**: Team & Individual WIGs (`/tools/team-wigs.html`, `/tools/individual-wigs.html`). The pages are kept but removed from all navigation.
- **QR Generator** and **Video to GIF**: `/tools/qr-generator.html`, `/tools/video-to-gif.html`. Run in the browser.
- **Diagram Studio**: `/tools/diagram-studio/`. Public. A library of 26 Mermaid diagram templates. Users copy a ready prompt into any AI chat with their notes, paste the code back, edit it as blocks or code, and export a PNG, JPG, WebP or SVG with San3a branding and a footer credit. Code can be saved and reopened as `.txt`. Runs fully in the browser (Mermaid 11.4.1, bundled in `vendor/`). To add a template, append an object to `app/public/tools/diagram-studio/templates.js`.
- **Enclosure Generator**: `/tools/enclosure-generator/`. Public. For any electronics course: pick a board and components, arrange them on a box, and download laser-cut files (DXF, SVG), editable OpenSCAD, or a 3D-print version (3MF, STL). Runs fully in the browser. See [Enclosure Generator](#enclosure-generator).

---

## Project structure

```text
San3aTech_Tool-kit/
├── README.md
├── PROJECT_STRUCTURE.md
├── docs/media-kit/                 # Brand logos and assets
└── app/                            # Everything that gets deployed
    ├── src/                        # React dashboard + course pages (Vite, TypeScript, Tailwind)
    │   ├── App.tsx                 # Routes and sidebar
    │   └── pages/                  # Dashboard.tsx, CoursesHub.tsx (course tool cards), debugging pages
    ├── public/                     # Static pages, copied as-is into the build
    │   ├── calendar/  code-create/  tools/  onboarding/  whiteboard/
    │   └── employability/
    │       ├── pre-course.html
    │       └── pcb-design-and-manufacturing/   # BUILT PCB kit (generated, do not edit by hand)
    ├── tools-src/
    │   └── PCB Design and Manufacturing/       # PCB kit source (not deployed)
    │       ├── san3a-pcb-fabrication-kit/      # The kit app (Vite + React)
    │       ├── Gerber-2-PNG/  mods-mill-2d-pcb/  media-kit/   # Original projects/assets, for reference
    ├── scripts/build-pcb-kit.mjs   # Builds the kit into public/
    ├── worker/                     # Cloudflare Worker
    │   ├── index.ts                # Routing, login gate, HTML runtime config
    │   ├── session.ts              # Signed session cookie
    │   ├── csv.ts                  # Google Sheets CSV proxy
    │   └── whiteboard.ts           # Whiteboard Durable Object (realtime + storage)
    ├── wrangler.jsonc              # Worker config, vars, Durable Object binding
    └── vite.config.ts              # Vite + PWA config
```

---

## Running locally

Requirements: Node.js 20.19+ (22 or newer recommended).

```bash
cd app
npm install
cp .dev.vars.example .dev.vars    # then fill in the values
```

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Vite dev server for the React app and static pages. **No Worker**: no login, no `/api/*`, no whiteboard sync. |
| `npm run worker:dev` | Builds the app and runs the real Worker locally with Wrangler (login, CSV proxy, whiteboard). Use this to test before deploying. |
| `npm run build` | Production build into `app/dist/`. |
| `npm run build:pcb` | Rebuilds the PCB kit into `public/employability/pcb-design-and-manufacturing/`. |
| `npm run lint` | ESLint for the React/TypeScript code. |

---

## Deploying (Cloudflare)

```bash
cd app
npm run build
npx wrangler deploy
```

`wrangler deploy` uploads the Worker and `dist/` and creates the whiteboard Durable Object on first deploy (migration `v1-whiteboard` in `wrangler.jsonc`).

### Configuration
Set these in the Cloudflare dashboard under the Worker's **Settings → Variables and Secrets**, and in `app/.dev.vars` for local runs:

| Variable | Purpose |
| :--- | :--- |
| `ACCESS_PASSWORD` (secret) | No longer used for access (all pages are public). Only the leftover `/login` page reads it. |
| `TEAM_WIGS_CSV_URL`, `INDIVIDUAL_WIGS_CSV_URL` | Sheets for the retired WIGs dashboards (optional) |
| `PORTFOLIO_CSV_URL` | Student projects portfolio sheet |
| `VACATIONS_CSV_URL`, `SCHEDULER_CSV_URL`, `AVAILABILITY_CSV_URL` | Calendar sheets |

Public onboarding links (Discord invite, survey forms, etc.) are plain `vars` in `wrangler.jsonc`.

### Access control
- Every page and API route is public. The password gate was removed on 2026-12-07.
- `/login`, `/api/login` and `/api/session` still exist so old links don't break, but nothing requires them. `ACCESS_PASSWORD` is no longer needed.
- The sheet URLs never reach the browser: pages fetch `/api/csv/<name>` and the Worker fetches the sheet. Anyone can now read that sheet data through those routes.

### Daily request limit
Cloudflare's free plan counts every request that starts the Worker (100,000 a day), but static files are free and unlimited. `run_worker_first` in `app/wrangler.jsonc` lists the only addresses that start it: `/api/*` and the two onboarding links. **Do not set it to `true`**: then every image and script counts again. `app/public/_headers` tells browsers how long to keep files that rarely change.

### Service worker (PWA)
The React app is installable and cached offline. Only React routes (`/` and `/courses/*`) fall back to the cached app shell. Every other page loads from the network. The PCB kit is not precached. If you add a new React route outside `/courses`, add it to `navigateFallbackAllowlist` in `app/vite.config.ts`.

---

## Whiteboard

- The instructor opens `/whiteboard/`, clicks **Create a new board**, then **Share** to copy the student link (`/whiteboard/?room=<id>`).
- Everything drawn appears live for everyone. Students are **view only** by default. The **Students: view only / can draw** toggle changes that for all students at once, and the server enforces it.
- Boards are saved in a Durable Object (`worker/whiteboard.ts`), so late joiners and refreshes see the full board.
- Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Ctrl+Y) undo and redo each person's own last 50 actions, even after a refresh. **Clear** is instructor only and can be undone.
- The instructor is whoever holds the board's secret key, which is saved in the browser that created it. The Share dialog has a private instructor link for opening the board on another device.
- Boards nobody opens for 30 days are deleted.
- Local testing needs `npm run worker:dev`.

---

## PCB fabrication kit

The kit is a separate Vite app made by the San3a team, kept as-is in `app/tools-src/PCB Design and Manufacturing/san3a-pcb-fabrication-kit/` (see its own README for how it works and the credits). The toolkit deploys only its built output.

**To update the kit:**
1. Change the code in `app/tools-src/PCB Design and Manufacturing/san3a-pcb-fabrication-kit/`.
2. From `app/`, run `npm run build:pcb`. It installs the kit's dependencies if needed and builds it with `BASE_PATH=/employability/pcb-design-and-manufacturing/` into `app/public/employability/pcb-design-and-manufacturing/`.
3. Commit the source changes **and** the regenerated files in `public/employability/pcb-design-and-manufacturing/`, then deploy as usual.

Notes:
- Never put the kit's source or `node_modules` under `app/public/`. Everything there is uploaded, and Cloudflare rejects large deploys (max 20,000 files, 25 MiB per file).
- The kit is built for its exact URL folder. If you move it, change `BASE_PATH` in `app/scripts/build-pcb-kit.mjs` and the card link in `CoursesHub.tsx`.
- The Mods files keep their original names, some with spaces. Don't rename them.
- The card on the Employability page is defined in `app/src/pages/CoursesHub.tsx`.

---

## Enclosure Generator

Plain HTML and JavaScript in `app/public/tools/enclosure-generator/`, with no build step. The solid shapes come from [Manifold](https://github.com/elalish/manifold) 3.5.5 (Apache-2.0) and the preview from [three.js](https://threejs.org) 0.180 (MIT), both bundled in `vendor/`.

| File | What it does |
| :--- | :--- |
| `boards.js` | The library: boards, components, example projects and screw sizes. **Most changes happen here.** |
| `geometry.js` | The design settings, where everything sits, problem checks, and the 3D-print box. |
| `shapes.js` | Polygons, pyramids, roofs and merged shapes: the outline, and the axes of every wall. A plain box does not use it. |
| `plates.js` | Laser-cut panels and OpenSCAD code for those shapes, with joints at any angle. |
| `laser.js` | The finger-joint panels, the cut sheet, DXF and SVG. |
| `nest.js` | Packs the parts close together on the sheets, for one box or many copies. |
| `bench.js` | Opens a San3a Bench project (.zip, circuit.json or share link) and places its components. |
| `wiring.js` | The wires of a Bench project: their way through the box, their length, the wiring list. |
| `bom.js` | The parts list (electronics, wires, screws, box) and its CSV file. |
| `scad.js` | Writes the same laser-cut box as editable OpenSCAD code. |
| `holders.js` | The 3D-printed holders for parts without usable screw holes, such as the HC-SR04: their sizes, shapes, screws and print layout. |
| `models.js` | Realistic 3D models of the boards and components, built in code at real size. |
| `viewer.js` | 3D preview and dragging. |
| `export.js` | Writes STL, 3MF and ZIP files. |
| `app.js` | The form, undo, share links and downloads. |

One design object (saved as `design.json`) feeds all of them, so the 3D view and the files cannot drift apart. The finger-joint rules exist twice, in `laser.js` and `scad.js`: change both, and the test compares them.

- **Add a board**: copy an entry in `BOARDS`. Measure from the front-left corner of the board, in millimetres.
- **Add a component**: copy an entry in `PARTS`. `body` is the space it takes behind the panel, with plugs and wires. Then draw it in `COMPONENTS` in `models.js`, or leave out `solid` to show only its opening. A test checks that the model fits its space and its opening.
- **Where the sizes come from**: the 3D view, part list and measured drawings of the San3a Academy Bench simulator, where it has the part. The models are redrawn here in code, so no Fritzing artwork is included.
- **Defaults**: M3 screws and 0.2 mm tolerance (joints, lid, and every side of a component). A few parts start with smaller screws because their own holes are smaller: OLED, HC-SR501, SG90, KY-017 and the MOSFET module (M2) and Raspberry Pi 4 (M2.5).
- **Mounting holes**: `holes` in `BOARDS` are positions on the board. A hole that a part on the board covers goes in `covered` and gets no screw. `holes` in `PARTS` is what the module itself has: how many, diameter, distance apart.
- **How parts are held**: by their own holes wherever they have them. `hold` is `own`, `printed` or `none` (glue), and `holdFirst()` picks the start value. Modules marked `one` in `boards.js` (IR, LDR, DHT11, HW-508) have a single 3 mm hole. They lie flat behind the panel on a 3 mm spacer (`lift`) with one M3 screw, and `sy` is the distance from the opening to that hole. `slot` makes the hole in the panel longer where copies differ. LEDs, the LDR and the 12 mm buzzer are `snug`: a hole of exactly their own diameter.
- **3D-printed holders**: only the HC-SR04 and the RCWL-0516 start with one (`standard` in `HOLDERS`). The others are there for people who want M3 instead of M2. A `cap` presses a module on the panel from behind, and a `cradle` clicks around a board on the floor. Each one has two M3 screws with nuts. Designs from before the holders keep their own screws or glue until someone changes `hold`.
- **Holes in printed plastic**: they come out smaller than drawn. `SCREWS.print` is the drawn size in 3D prints (4 mm for M3), `SCREWS.clear` the size for the laser. `fit` is the room on every side of a component, and `shrink` is added to it in printed parts only.
- **Not checked on real parts yet**: the holes of the 38-pin expansion board were measured from a photo (about 0.3 mm either way), the hole of the IR and LDR modules too (about 1 mm), the hole of the DHT11 module is an estimate and some copies have none, and cheap modules differ between sellers. Print one holder and try it before you print a class set.
- **Suggested size**: `suggest()` in `geometry.js` places the chosen components again in a box without extra room and keeps the smallest result.
- **Shapes**: `shape`, `sides`, `taper` and `roof` in the design describe the main shape, and `add` holds up to four rectangles or polygons that are merged with it. Merged boxes have straight walls and a flat lid. Wall names: `a1`, `a2`... on the main shape, `b1`... on the first added shape. The ready-made choices are `PRESETS` in `app.js`.
- **Joints that are not square**: a finger is only as long as the angle allows (see the top of `plates.js`), so small gaps stay visible on the outside and these boxes need glue. The tip of a laser-cut roof stays open.
- **San3a Bench projects**: `BENCH_PARTS` in `bench.js` says which component each Bench part becomes and on which side it starts. `vendor/bench-reader.js` is the Bench's own code for reading circuits, compiled. When the Bench gets new boards or parts, make it again with `npm run build:bench-reader -- "/path/to/San3a-Academy-Benc"`, then run the tests: they name every part without a plan. The Bench can also open this page directly with its share code: `/tools/enclosure-generator/#share=...`.
- **Cut sheet**: `nest.js` works on a 1 mm grid, tries several orders and quarter turns, and keeps the best result. The space between parts is never smaller than the setting. It does not know about wood grain.
- **After any change** run `npm run test:enclosure` from `app/`. It builds every board as laser-cut and 3D-printed boxes and checks closed solids, fit, joints and the cut sheet. It also puts every holder around the 3D model of its component and checks that nothing overlaps and that the component cannot fall out. With [OpenSCAD](https://openscad.org) installed, it also renders the exported code and compares every panel.
- The design and the last 100 undo steps are saved in the visitor's browser (`localStorage`: `san3a-enclosure`, `san3a-enclosure-past`), so a refresh loses nothing. A share link holds the design only. Nothing is uploaded.

---

## Adding a new tool

- **Static page**: put it in `app/public/` (for example `app/public/tools/my-tool.html`).
  - For a smooth change from the dashboard, copy the inline `@view-transition` `<style>` line from the head of another tool page, and load scripts with `defer`.
- **General tool**: add a link in the sidebar (`app/src/App.tsx`) and a card in `app/src/pages/Dashboard.tsx`. The QR and GIF pages have their own copy of that menu: add the link in `app/public/tools/qr-generator.html` and `video-to-gif.html` too.
- **Logo**: every page shows the San3a Academy logo in its top bar, also on phones. On a dark background use `/brand/san3a-academy-logo-on-white.png`, on a white one `/brand/san3a-academy-logo.png`.
- **Course tool**: add an entry to that course's `tools` list in `app/src/pages/CoursesHub.tsx`.
- **Separate app with its own build**: keep the source in `app/tools-src/` and build its output into `app/public/`, like the PCB kit.
- **Pages that need the Worker** (a password check, an API): add the path to `run_worker_first` in `app/wrangler.jsonc` and handle it in `app/worker/index.ts`. Without the first step the Worker never sees the request.

---

## Tech stack
- **Dashboard**: React 19, TypeScript, Vite, Tailwind CSS, vite-plugin-pwa
- **Static tools**: HTML, vanilla JavaScript, CSS
- **Backend**: Cloudflare Workers, Durable Objects (SQLite storage, WebSockets)
- **Data**: Google Sheets published CSV, proxied by the Worker
- **PCB kit**: React 18, Vite, Tailwind, pcb-stackup, Mods (MIT CBA / mods CE)

---

## Developer

- **Developer**: Yahya Alariny, San3a Academy: [yahya@san3atech.com](mailto:yahya@san3atech.com)
- **Maintainer**: San3a Academy Engineering Team

For bugs, ideas or access requests, email the developer or open an issue in this repository.
