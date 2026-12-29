// 全部材質貼圖都在瀏覽器即時生成，repo 內沒有任何外部圖檔。
import * as THREE from '../vendor/three.module.min.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mod = (a, n) => ((a % n) + n) % n;
function noise(u, v, px, py, s) {
  const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const x0 = mod(xi, px), x1 = mod(xi + 1, px), y0 = mod(yi, py), y1 = mod(yi + 1, py);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(u, v, px, py, s, oct = 4) { let t = 0, a = .5; for (let i = 0; i < oct; i++) { t += a * noise(u, v, px, py, s + i); px *= 2; py *= 2; a *= .5; } return t; }
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

function bake(size, strength, fn) {
  const px = new Uint8Array(size * size * 4), nm = new Uint8Array(size * size * 4), H = new Float32Array(size * size), o = [0, 0, 0, 0];
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    fn((x + .5) / size, (y + .5) / size, o);
    H[i] = o[3];
    for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.max(0, Math.min(255, o[k] * 255));
    px[i * 4 + 3] = 255;
  }
  const w = size - 1;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (H[y * size + ((x + 1) & w)] - H[y * size + ((x - 1) & w)]) * strength, dy = (H[((y + 1) & w) * size + x] - H[((y - 1) & w) * size + x]) * strength;
    const l = 1 / Math.hypot(dx, dy, 1);
    nm[i * 4] = (-dx * l * .5 + .5) * 255; nm[i * 4 + 1] = (-dy * l * .5 + .5) * 255; nm[i * 4 + 2] = (l * .5 + .5) * 255; nm[i * 4 + 3] = 255;
  }
  const tex = (d, srgb) => { const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: tex(px, true), normalMap: tex(nm, false) };
}

// 錯縫砌塊：石板、方石牆、木板共用。
function courses(rows, per, jitter, seed) {
  const R = rng(seed), out = [];
  for (let r = 0; r < rows; r++) {
    const n = per + (R() < .35 ? 1 : 0), off = R(), e = [];
    for (let i = 0; i < n; i++) e.push((i + (R() - .5) * jitter) / n + off);
    out.push(e);
  }
  return (u, v, aspect) => {
    const y = v * rows, r = mod(Math.floor(y), rows), fy = y - Math.floor(y), e = out[r], n = e.length;
    for (let i = 0; i < n; i++) {
      const a = e[i], b = i + 1 < n ? e[i + 1] : e[0] + 1, x = mod(u - a, 1);
      if (x < b - a) return { id: hash(r, i, seed), dx: Math.min(x, b - a - x) * rows * aspect, dy: Math.min(fy, 1 - fy), fy };
    }
    return { id: 0, dx: 0, dy: 0, fy };
  };
}
const put = (o, c, k, h) => { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = h; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function stone(size, rows, per, jit, seed, A, B, mortar, gap, round, strength) {
  const cell = courses(rows, per, jit, seed);
  return bake(size, strength, (u, v, o) => {
    const wob = (fbm(u, v, 14, 14, seed + 50, 2) - .37) * .05;
    const c = cell(u + wob * .12, v + wob * .12, 1), d = Math.min(c.dx, c.dy), g = fbm(u, v, 24, 24, seed + 9, 4), f = fbm(u, v, 5, 5, seed + 3, 3);
    const m = smooth(gap * .4, gap, d + (g - .47) * gap * 1.1), h = m * (.55 + .45 * smooth(0, round, d)) + g * .22;
    const col = mix(mix(A, B, c.id), [.42, .45, .34], smooth(.52, .72, f) * .35);
    const k = (.72 + .32 * hash(c.id * 9999 | 0, 3, seed)) * (.78 + g * .46) * (.82 + .18 * smooth(0, round, d));
    const q = mix(mortar, col, m); put(o, q, m > .5 ? k : .8 + g * .3, h);
  });
}

export function makeTextures(size) {
  const t = {};
  t.setts = stone(size, 10, 7, .35, 11, [.60, .56, .55], [.47, .49, .53], [.25, .24, .22], .13, .42, 5);
  t.ashlar = stone(size, 6, 3, .3, 23, [.78, .70, .67], [.66, .62, .63], [.52, .48, .45], .05, .14, 4);
  t.rubble = (() => {
    const N = 7; return bake(size, 5, (u, v, o) => {
      const wu = u + (noise(u, v, 16, 16, 5) - .5) * .02, wv = v + (noise(u, v, 16, 16, 8) - .5) * .02, x = wu * N, y = wv * N * 1.5, M = N * 1.5 | 0; let a = 9, b = 9, id = 0;
      const xi = Math.floor(x), Y = wv * M, yi = Math.floor(Y);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = mod(xi + i, N), cy = mod(yi + j, M), dx = xi + i + .15 + .7 * hash(cx, cy, 1) - x, dy = (yi + j + .15 + .7 * hash(cx, cy, 2) - Y) * .8, d = Math.hypot(dx, dy); if (d < a) { b = a; a = d; id = hash(cx, cy, 3); } else if (d < b) b = d; }
      const e = b - a, m = smooth(.03, .11, e), g = fbm(u, v, 24, 24, 41, 4); put(o, mix([.45, .41, .38], mix([.70, .64, .62], [.53, .54, .58], id), m), .68 + g * .6, m * (.6 + .4 * smooth(0, .4, e)) + g * .25);
    });
  })();
  t.plaster = bake(size, 2.2, (u, v, o) => { const g = fbm(u, v, 32, 32, 61, 4), f = fbm(u, v, 4, 4, 66, 4), w = smooth(.55, .7, f); put(o, mix([.93, .90, .84], [.74, .69, .62], w * .6), .82 + g * .26, g * .55 + (1 - w) * .25); });
  t.timber = bake(size, 3, (u, v, o) => { const w = fbm(u, v, 3, 5, 70, 2) * .10, g = fbm(u, v + w, 4, 64, 71, 4), c = smooth(.60, .68, fbm(u, v + w, 3, 40, 75, 2)); put(o, mix([.55, .42, .31], [.33, .24, .17], g * 1.1), 1 - c * .5, g - c * .5); });
  t.planks = (() => { const cell = courses(8, 1, .2, 81); return bake(size, 3, (u, v, o) => { const c = cell(u, v, 1), g = fbm(u + c.id, v + c.id * .125, 4, 80, 82, 4), m = smooth(.01, .06, Math.min(c.dx, c.dy)); put(o, mix([.60, .45, .31], [.40, .29, .20], g), (.72 + .4 * c.id) * (.35 + .65 * m), m * .8 + g * .35); }); })();
  // 魚鱗石板瓦：v 往上是屋脊方向，每片下緣圓弧並壓住下一排。
  t.scale = bake(size, 7, (u, v, o) => {
    const rows = 10, n = 9; let best = null;
    for (let k = 1; k >= 0 && !best; k--) { const r = Math.floor(v * rows) + k, x = u * n + (mod(r, 2) ? .5 : 0), cx = Math.floor(x), fx = x - cx - .5, y = v * rows - r + .55, low = .48 - Math.sqrt(Math.max(0, .25 - fx * fx)) * .96; if (y > low) best = [hash(mod(cx, n), mod(r, rows), 91), y - low, .5 - Math.abs(fx), y]; }
    const [id, e, s, y] = best || [0, 0, 0, 1], g = fbm(u, v, 24, 24, 95, 4), m = smooth(0, .05, Math.min(e, s + .02));
    put(o, mix([.62, .72, .72], [.44, .55, .58], id), (.55 + .45 * m) * (.7 + g * .55) * (1.04 - .3 * smooth(.5, 1.4, y)), (1.3 - y * .7) * m + g * .12);
  });
  t.grass = bake(size, 4, (u, v, o) => { const g = fbm(u, v, 48, 48, 101, 3), f = fbm(u, v, 6, 6, 105, 4); put(o, mix([.34, .40, .19], [.50, .46, .28], smooth(.4, .65, f)), .55 + g * .9, g); });
  t.cloth = bake(256, 2, (u, v, o) => { const w = .5 + .25 * Math.sin(u * 402.12) + .25 * Math.sin(v * 402.12), g = fbm(u, v, 6, 6, 110, 3); put(o, [1, 1, 1], .74 + .1 * w + g * .22, w * .4 + g); });
  t.ripple = bake(256, 5, (u, v, o) => { put(o, [1, 1, 1], 1, fbm(u, v, 5, 5, 121, 3)); });
  return t;
}

export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// 告示牌文字：自動換行、置中，字級取放得下的最大值。英數詞不拆開，句讀不放行首，開引號不放行尾。
export function noteTexture(text) {
  const chunks = []; for (const s of text.match(/[A-Za-z0-9.'’-]+|—+|…+|\s+|./gu) || []) { const last = chunks.at(-1); if (last !== undefined && (/^[\s，。、；：！？）」』》〉—…,!?)]/u.test(s) || /[（「『《〈(]$/u.test(last))) chunks[chunks.length - 1] += s; else chunks.push(s); }
  return canvasTexture(1024, 468, (g, w, h) => {
    g.fillStyle = '#efe2c2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7a5a38'; g.lineWidth = 6; g.strokeRect(16, 16, w - 32, h - 32);
    let size = 112, lines; for (; ; size -= 2) {
      g.font = `600 ${size}px "Noto Serif TC","Songti TC","Noto Serif CJK TC","PMingLiU",serif`; lines = ['']; for (const c of chunks) { const t = lines.at(-1) + c; if (lines.at(-1) && g.measureText(t.trimEnd()).width > w - 88) lines.push(c); else lines[lines.length - 1] = t; }
      if (size <= 30 || (lines.length * size * 1.32 <= h - 64 && lines.every(l => g.measureText(l.trimEnd()).width <= w - 88))) break;
    }
    g.fillStyle = '#2b2018'; g.textAlign = 'center'; g.textBaseline = 'middle'; lines.forEach((l, i) => g.fillText(l.trim(), w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.32, w - 72));
  });
}
