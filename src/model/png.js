/* 纯 JS 最小 PNG 编码器（RGBA8、zlib stored block）——样本贴图 / 测试 fixture 用，
 * 不依赖 canvas / zlib；浏览器与 node 都能跑。 */
//    GitHub@StarsailsClover

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

function concatBytes(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function u32be(n) {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

function chunk(type, data) {
  const t = new Uint8Array([...type].map((c) => c.charCodeAt(0)));
  const body = concatBytes([t, data]);
  return concatBytes([u32be(data.length), body, u32be(crc32(body))]);
}

/* raw: w*h*4 RGBA bytes → PNG bytes */
export function encodePngRGBA(width, height, rgba) {
  const w = Math.max(1, width | 0), h = Math.max(1, height | 0);
  const stride = w * 4;
  const raw = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; /* filter none */
    raw.set(rgba.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
  }
  /* zlib stream：CMF/FLG + stored deflate blocks + adler32 */
  const blocks = [];
  const MAX = 65535;
  for (let off = 0; off < raw.length; off += MAX) {
    const len = Math.min(MAX, raw.length - off);
    const last = off + len >= raw.length ? 1 : 0;
    const head = new Uint8Array(5);
    head[0] = last;
    head[1] = len & 255; head[2] = (len >>> 8) & 255;
    head[3] = (~len) & 255; head[4] = ((~len) >>> 8) & 255;
    blocks.push(head, raw.subarray(off, off + len));
  }
  const zlib = concatBytes([new Uint8Array([0x78, 0x01]), ...blocks, u32be(adler32(raw))]);
  const ihdr = concatBytes([u32be(w), u32be(h), new Uint8Array([8, 6, 0, 0, 0])]);
  return concatBytes([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib), chunk('IEND', new Uint8Array(0)),
  ]);
}

/* fill(x,y) → [r,g,b,a?]（0..255）→ PNG bytes */
export function makePngBytes(width, height, fill) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = fill(x, y) || [0, 0, 0, 255];
      const o = (y * width + x) * 4;
      data[o] = c[0] & 255; data[o + 1] = c[1] & 255; data[o + 2] = c[2] & 255; data[o + 3] = c[3] === undefined ? 255 : c[3] & 255;
    }
  }
  return encodePngRGBA(width, height, data);
}

export function bytesToBase64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

export function makePngDataUrl(width, height, fill) {
  return `data:image/png;base64,${bytesToBase64(makePngBytes(width, height, fill))}`;
}
