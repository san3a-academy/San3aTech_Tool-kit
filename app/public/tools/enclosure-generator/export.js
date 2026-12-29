// Writes the 3D files. Everything happens in the browser; nothing is uploaded.

/** Binary STL for one mesh. */
export function stlBytes({ positions: v, indices: t }) {
  const n = t.length / 3;
  const view = new DataView(new ArrayBuffer(84 + n * 50));
  view.setUint32(80, n, true);
  for (let i = 0, o = 84; i < n; i++, o += 50) {
    const [a, b, c] = [0, 1, 2].map((j) => t[i * 3 + j] * 3);
    const u = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]];
    const w = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
    const nrm = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...nrm) || 1;
    nrm.forEach((x, j) => view.setFloat32(o + j * 4, x / len, true));
    [a, b, c].forEach((p, q) => { for (let j = 0; j < 3; j++) view.setFloat32(o + 12 + q * 12 + j * 4, v[p + j], true); });
  }
  return new Uint8Array(view.buffer);
}
export const toSTL = (mesh) => new Blob([stlBytes(mesh)], { type: 'model/stl' });

/** One 3MF file (millimetres) with several named parts, placed side by side for printing. */
export function to3MF(parts) {
  const f = (n) => +n.toFixed(4);
  let x = 0;
  const items = [];
  const objects = parts.map(({ name, mesh }, i) => {
    const v = mesh.positions;
    let min = Infinity, max = -Infinity;
    for (let j = 0; j < v.length; j += 3) { min = Math.min(min, v[j]); max = Math.max(max, v[j]); }
    items.push(`<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${f(x - min)} 0 0"/>`);
    x += max - min + 10;
    const vs = [], ts = [];
    for (let j = 0; j < v.length; j += 3) vs.push(`<vertex x="${f(v[j])}" y="${f(v[j + 1])}" z="${f(v[j + 2])}"/>`);
    const t = mesh.indices;
    for (let j = 0; j < t.length; j += 3) ts.push(`<triangle v1="${t[j]}" v2="${t[j + 1]}" v3="${t[j + 2]}"/>`);
    return `<object id="${i + 1}" type="model" name="${name.replace(/[<>&"]/g, '')}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>`;
  });
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n';
  return zip({
    '[Content_Types].xml': head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
    '_rels/.rels': head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    '3D/3dmodel.model': head + `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`
  }, 'model/3mf');
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A plain zip without compression. A 3MF file is a zip too. files: { name: text or bytes } */
export function zip(files, type = 'application/zip') {
  const enc = new TextEncoder();
  const body = [], dir = [];
  let at = 0, dirSize = 0;
  const entries = Object.entries(files);
  for (const [name, text] of entries) {
    const n = enc.encode(name), data = typeof text === 'string' ? enc.encode(text) : text;
    const common = new DataView(new ArrayBuffer(26));    // fields shared by both kinds of header
    common.setUint16(0, 20, true);                       // version needed
    common.setUint16(8, 0x21, true);                     // date: 1 Jan 1980
    common.setUint32(10, crc32(data), true);
    common.setUint32(14, data.length, true);
    common.setUint32(18, data.length, true);
    common.setUint16(22, n.length, true);
    const local = Uint8Array.of(0x50, 0x4b, 3, 4);
    body.push(local, common.buffer, n, data);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    dir.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common.buffer, tail.buffer, n);
    at += 30 + n.length + data.length;
    dirSize += 46 + n.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, at, true);
  return new Blob([...body, ...dir, end.buffer], { type });
}
