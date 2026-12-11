// Procedural canvas textures: no external assets needed.
import * as THREE from 'three';
import { fbm, mulberry32 } from './util.js';

let aniso = 8;
export const setAniso = (n) => { aniso = n; };

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
const hex = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;

function pixelFill(size, fn) {
  const c = canvas(size, size), g = c.getContext('2d');
  const im = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, gg, b] = fn(x / size, y / size, x, y);
    const i = (y * size + x) * 4;
    im.data[i] = r; im.data[i + 1] = gg; im.data[i + 2] = b; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}
// tileable fbm (wraps by blending 4 samples)
function tfbm(u, v, f, oct = 4, off = 0) {
  const a = fbm(u * f + off, v * f + off, oct), b = fbm((u - 1) * f + off, v * f + off, oct);
  const c = fbm(u * f + off, (v - 1) * f + off, oct), d = fbm((u - 1) * f + off, (v - 1) * f + off, oct);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

export function makeTextures() {
  const T = {};
  // ---- terrain detail (grey, multiplied with vertex colours) ----
  const grassC = pixelFill(512, (u, v, x, y) => {
    const n = tfbm(u, v, 8, 4), m = tfbm(u, v, 40, 2, 9);
    const s = 0.86 + n * 0.2 + (m - 0.5) * 0.14 + (((x * 7 + y * 13) % 5) / 5 - 0.5) * 0.06;
    const k = Math.min(1, s) * 255;
    return [k, k, k];
  });
  T.ground = tex(grassC);
  T.groundBump = tex(grassC, false);

  // ---- wood planks ----
  const rnd = mulberry32(5);
  const planks = (base, w = 256) => {
    const c = canvas(w, w), g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, w, w);
    const ph = w / 8;
    for (let i = 0; i < 8; i++) {
      const sh = (rnd() - 0.5) * 36;
      g.fillStyle = `rgba(${sh > 0 ? 255 : 0},${sh > 0 ? 235 : 0},${sh > 0 ? 200 : 0},${Math.abs(sh) / 160})`;
      g.fillRect(0, i * ph, w, ph);
      for (let k = 0; k < 14; k++) {
        g.strokeStyle = `rgba(40,20,5,${0.05 + rnd() * 0.1})`; g.lineWidth = 1;
        g.beginPath(); const y0 = i * ph + rnd() * ph; g.moveTo(0, y0);
        g.bezierCurveTo(w * 0.3, y0 + rnd() * 3 - 1.5, w * 0.6, y0 + rnd() * 3 - 1.5, w, y0 + rnd() * 2 - 1); g.stroke();
      }
      g.fillStyle = 'rgba(30,15,5,0.55)'; g.fillRect(0, i * ph, w, 2);
      const off = rnd() * w; g.fillRect(off, i * ph, 2, ph);
    }
    return c;
  };
  T.woodC = planks('#d29a52'); T.wood = tex(T.woodC);
  T.woodDarkC = planks('#94603a'); T.woodDark = tex(T.woodDarkC);

  // ---- stone bricks ----
  const bricks = (base, bw = 64, bh = 32, mortar = '#555') => {
    const w = 256, c = canvas(w, w), g = c.getContext('2d');
    g.fillStyle = mortar; g.fillRect(0, 0, w, w);
    for (let r = 0; r < w / bh; r++) for (let i = -1; i < w / bw + 1; i++) {
      const ox = (r % 2) * bw / 2, sh = (rnd() - 0.5) * 40;
      const [br, bg, bb] = base;
      g.fillStyle = hex(br + sh, bg + sh, bb + sh);
      g.fillRect(i * bw + ox + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(i * bw + ox + 1.5, r * bh + 1.5, bw - 3, 3);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(i * bw + ox + 1.5, r * bh + bh - 5, bw - 3, 3);
    }
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.08})`; g.fillRect(rnd() * w, rnd() * w, 2, 2); }
    return c;
  };
  T.stoneC = bricks([184, 182, 174], 64, 32, '#4b4b4b'); T.stone = tex(T.stoneC);
  T.brickC = bricks([222, 104, 72], 48, 24, '#8a7a70'); T.brick = tex(T.brickC);

  // ---- concrete ----
  T.concrete = tex(pixelFill(256, (u, v, x, y) => {
    const n = tfbm(u, v, 6, 4), s = 0.62 + n * 0.3 + ((x * 31 + y * 17) % 7) / 7 * 0.05;
    const k = s * 255; return [k, k, k * 1.02];
  }));

  // ---- roof tiles ----
  const roofC = canvas(256, 256), rg = roofC.getContext('2d');
  rg.fillStyle = '#a8321f'; rg.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 16; r++) for (let i = -1; i < 9; i++) {
    const sh = (rnd() - 0.5) * 30, x = i * 32 + (r % 2) * 16, y = r * 16;
    rg.fillStyle = hex(226 + sh, 84 + sh * 0.5, 54 + sh * 0.4); rg.beginPath();
    rg.moveTo(x, y); rg.lineTo(x + 32, y); rg.lineTo(x + 32, y + 10); rg.quadraticCurveTo(x + 16, y + 20, x, y + 10); rg.fill();
    rg.fillStyle = 'rgba(60,10,0,0.22)'; rg.fillRect(x, y + 12, 32, 3);
  }
  T.roof = tex(roofC);

  // ---- corrugated metal ----
  T.metal = tex(pixelFill(256, (u, v, x, y) => {
    const ridge = 0.78 + 0.22 * Math.sin(u * Math.PI * 2 * 16), r = fbm(u * 12, v * 12, 3);
    const rust = r > 0.62 ? (r - 0.62) * 2.2 : 0, k = ridge * 215;
    return [k + rust * 70, k - rust * 25, k - rust * 60];
  }));
  T.container = tex(pixelFill(256, (u, v, x, y) => {
    const ridge = 0.68 + 0.32 * Math.sin(u * Math.PI * 2 * 12), edge = (u < 0.03 || u > 0.97 || v < 0.04 || v > 0.96) ? 0.65 : 1;
    const dirt = fbm(u * 9, v * 9, 3) * 0.3, k = (ridge * edge * (1 - dirt * 0.5)) * 255; return [k, k, k];
  }));
  T.plate = tex(pixelFill(256, (u, v, x, y) => {
    const gx = (u * 4) % 1, gy = (v * 4) % 1, edge = (gx < 0.04 || gy < 0.04) ? 0.5 : 1;
    const k = (0.72 + fbm(u * 10, v * 10, 3) * 0.28) * edge * 255; return [k, k, k * 1.03];
  }));

  // ---- building facade (windows) + emissive map ----
  {
    const w = 256, fc = canvas(w, w), fg = fc.getContext('2d'), ec = canvas(w, w), eg = ec.getContext('2d');
    fg.fillStyle = '#7a7d86'; fg.fillRect(0, 0, w, w); eg.fillStyle = '#000'; eg.fillRect(0, 0, w, w);
    const n = 4, cs = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * cs + 8, y = j * cs + 10, ww = cs - 16, hh = cs - 26;
      const lit = rnd() < 0.42;
      fg.fillStyle = '#2b3a4d'; fg.fillRect(x, y, ww, hh);
      const gr = fg.createLinearGradient(x, y, x + ww, y + hh); gr.addColorStop(0, 'rgba(160,210,255,0.5)'); gr.addColorStop(0.5, 'rgba(20,40,70,0.1)'); gr.addColorStop(1, 'rgba(120,180,255,0.35)');
      fg.fillStyle = gr; fg.fillRect(x, y, ww, hh);
      fg.fillStyle = 'rgba(0,0,0,0.35)'; fg.fillRect(x - 2, y + hh, ww + 4, 5);
      if (lit) {
        const col = rnd() < 0.5 ? '#ffd88a' : rnd() < 0.5 ? '#9fe8ff' : '#ffb2e6';
        fg.fillStyle = col; fg.globalAlpha = 0.85; fg.fillRect(x, y, ww, hh); fg.globalAlpha = 1;
        eg.fillStyle = col; eg.fillRect(x, y, ww, hh);
      }
      fg.fillStyle = 'rgba(255,255,255,0.12)'; fg.fillRect(x - 3, y - 4, ww + 6, 3);
    }
    T.facade = tex(fc); T.facadeEm = tex(ec);
  }

  // ---- water normal map ----
  {
    const N = 256, hgt = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) hgt[y * N + x] = tfbm(x / N, y / N, 6, 4, 3) + tfbm(x / N, y / N, 22, 2, 8) * 0.3;
    const c = canvas(N, N), g = c.getContext('2d'), im = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = hgt[y * N + (x + 1) % N] - hgt[y * N + (x + N - 1) % N], gy = hgt[((y + 1) % N) * N + x] - hgt[((y + N - 1) % N) * N + x];
      const i = (y * N + x) * 4; im.data[i] = 128 - gx * 600; im.data[i + 1] = 128 - gy * 600; im.data[i + 2] = 255; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    T.waterN = tex(c, false);
  }

  // ---- cloud puff sprite ----
  {
    const c = canvas(256, 128), g = c.getContext('2d');
    for (let i = 0; i < 26; i++) {
      const x = 40 + rnd() * 176, y = 50 + rnd() * 30 - Math.abs(x - 128) * 0.12, r = 22 + rnd() * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    }
    T.cloud = tex(c, true, false);
  }
  // ---- soft glow ----
  {
    const c = canvas(128, 128), g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    T.glow = tex(c, true, false);
  }
  // ---- build piece textures ----
  T.bWood = T.wood; T.bStone = T.stone; T.bMetal = T.plate;
  // ---- hay / crop rows ----
  T.crop = tex(pixelFill(128, (u, v) => {
    const row = 0.55 + 0.45 * Math.abs(Math.sin(v * Math.PI * 14)), n = fbm(u * 20, v * 20, 2);
    return [row * (150 + n * 60), row * (170 + n * 50), row * 50];
  }));
  return T;
}

export function signTexture(text, { bg = 'rgba(10,12,20,0.0)', fg = '#fff', glow = '#6cf', font = 'bold 120px "Lilita One", Impact, "Arial Black", sans-serif', w = 1024, h = 256 } = {}) {
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = glow; g.shadowBlur = 36; g.fillStyle = fg;
  g.fillText(text, w / 2, h / 2 + 6); g.fillText(text, w / 2, h / 2 + 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
