// The Dragon Quest side: the bytes that the patch refers to, unpacked from the player's own APK. Same buffers, bit for bit, as sources.py
// (including Pillow's integer arithmetic for the title logo).
import { inflateSync } from "../vendor/fflate.js";
import type { ZipReader } from "./zip";
import { Sha256 } from "./sha256";
import { concat } from "./util";

const RESOURCE = "res/raw/retro1_res.dat", RESOURCE_KEY = [0x46, 0x78, 0x63, 0x15];
const LAYERS: [string, number, number][] = [
  ["3d31ff2b953b917552bec8ff7417b12995562926f198f9f06d729c0eb6b4e884", 0, 0],
  ["94799154299f7f112e902faab5763ff47de9d05d11df7e05de5ad06f5d82000a", 19, 37],
  ["104c394424f68bd6505eb01f64520913cf3b9a63fbebdbf1b4666d5a3ece8288", 440, 155]];
const SUBTITLES = [
  "0d51a92a46a5447ba62eb8b207af1db26ed6deaaae2bd3522fde3bb7fd8e48f5", "ddffeb9825ec40cef78293a2209a6d115ca7a06031ffe5292be7243e74d874de",
  "36fff1952bb3c6ddec8b16789a03c5dc096b9b588657805b7e48f569e4ab6769", "88272dc4c391f1673bf8b93b6df98203b2d7a69400a7ccaefed22e7fb46ca61e",
  "1a5f4eef0ed2ec96513efa74d96f0499c45a558c20ccbcd811ad03ee561e353e"];

export interface Picture { w: number; h: number; px: Uint8Array; }        // RGBA8888, first row on top

function unxor(data: Uint8Array, key: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
  return out;
}

/** The PNG kinds the game has: 8-bit RGBA and RGB, and 1-bit grey; not interlaced. */
function png(b: Uint8Array): Picture {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const w = v.getUint32(16), h = v.getUint32(20), depth = b[24], type = b[25];
  const channels = type === 6 && depth === 8 ? 4 : type === 2 && depth === 8 ? 3 : type === 0 && depth === 1 ? 1 : 0;
  if (!channels || b[28]) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${b[28]})`);
  const idat: Uint8Array[] = [];
  for (let p = 8; p < b.length;) {
    const n = v.getUint32(p), kind = v.getUint32(p + 4);
    if (kind === 0x49444154) idat.push(b.subarray(p + 8, p + 8 + n));
    p += 12 + n;
  }
  const line = Math.ceil(w * channels * depth / 8), bpp = Math.max(1, channels * depth >> 3);
  const packed = concat(idat);
  const raw = inflateSync(packed.subarray(2, packed.length - 4), { out: new Uint8Array(h * (line + 1)) });      // without the zlib wrapper
  const px = new Uint8Array(w * h * 4);
  let prev: Uint8Array = new Uint8Array(line);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)], row = raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1));
    for (let i = 0; i < line; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) row[i] += a;
      else if (filter === 2) row[i] += u;
      else if (filter === 3) row[i] += (a + u) >> 1;
      else if (filter === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
    }
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      if (channels === 1) px[o] = px[o + 1] = px[o + 2] = (row[x >> 3] >> (7 - (x & 7))) & 1 ? 255 : 0;
      else { px[o] = row[x * channels]; px[o + 1] = row[x * channels + 1]; px[o + 2] = row[x * channels + 2]; }
      px[o + 3] = channels === 4 ? row[x * 4 + 3] : 255;
    }
    prev = row;
  }
  return { w, h, px };
}

function flip(p: Picture): Uint8Array {
  const out = new Uint8Array(p.px.length), n = p.w * 4;
  for (let y = 0; y < p.h; y++) out.set(p.px.subarray(y * n, (y + 1) * n), (p.h - 1 - y) * n);
  return out;
}

/** 8-bit pixels -> little-endian 4-4-4-4 words. */
function words(px: Uint8Array, out: Uint8Array, at: number) {
  const q = (v: number) => ((v * 15 + 127) / 255) | 0;
  for (let i = 0; i < px.length; i += 4) { out[at++] = q(px[i + 2]) << 4 | q(px[i + 3]); out[at++] = q(px[i]) << 4 | q(px[i + 1]); }
}

// ------------------------------------------------------------------ the title logo (Pillow's alpha_composite and LANCZOS resize)
const div255 = (a: number) => ((a >>> 8) + a) >>> 8;

function composite(dst: Picture, src: Picture, x0: number, y0: number) {
  for (let y = 0; y < src.h && y + y0 < dst.h; y++) for (let x = 0; x < src.w && x + x0 < dst.w; x++) {
    const s = (y * src.w + x) * 4, d = ((y + y0) * dst.w + x + x0) * 4, sa = src.px[s + 3];
    if (!sa) continue;
    const outa255 = sa * 255 + dst.px[d + 3] * (255 - sa);
    const c1 = Math.floor(sa * 255 * 255 * 128 / outa255), c2 = 255 * 128 - c1;
    for (let k = 0; k < 3; k++) dst.px[d + k] = div255(src.px[s + k] * c1 + dst.px[d + k] * c2 + (0x80 << 7)) >>> 7;
    dst.px[d + 3] = div255(outa255 + 0x80);
  }
}

function coefficients(from: number, to: number) {
  const scale = from / to, fs = Math.max(1, scale), support = 3 * fs;
  const sinc = (x: number) => (x === 0 ? 1 : Math.sin(x * Math.PI) / (x * Math.PI));
  const lanczos = (x: number) => (-3 <= x && x < 3 ? sinc(x) * sinc(x / 3) : 0);
  return Array.from({ length: to }, (_, i) => {
    const centre = (i + 0.5) * scale;
    const min = Math.max(0, Math.trunc(centre - support + 0.5)), max = Math.min(from, Math.trunc(centre + support + 0.5));
    const k = Array.from({ length: max - min }, (_, x) => lanczos((x + min - centre + 0.5) * (1 / fs)));
    const sum = k.reduce((a, b) => a + b, 0);
    return { min, k: k.map(v => { const n = v / sum * (1 << 22); return Math.trunc(n < 0 ? n - 0.5 : n + 0.5); }) };
  });
}

function resize(p: Picture, w: number, h: number): Picture {
  const clip = (v: number) => { const n = Math.floor(v / (1 << 22)); return n < 0 ? 0 : n > 255 ? 255 : n; };
  const pass = (src: Uint8Array, lines: number, step: number, stride: number, outStep: number, outStride: number, cs: ReturnType<typeof coefficients>, out: Uint8Array) => {
    for (let l = 0; l < lines; l++) cs.forEach((c, i) => {
      for (let ch = 0; ch < 4; ch++) {
        let s = 1 << 21;
        for (let j = 0; j < c.k.length; j++) s += src[l * stride + (c.min + j) * step + ch] * c.k[j];
        out[l * outStride + i * outStep + ch] = clip(s);
      }
    });
    return out;
  };
  const mid = pass(p.px, p.h, 4, p.w * 4, 4, w * 4, coefficients(p.w, w), new Uint8Array(w * p.h * 4));
  return { w, h, px: pass(mid, w, w * 4, 4, w * 4, 4, coefficients(p.h, h), new Uint8Array(w * h * 4)) };
}

function logo(layers: Map<string, Picture>, subtitle: string): Uint8Array {
  const canvas: Picture = { w: 550, h: 175, px: new Uint8Array(550 * 175 * 4) };
  for (const [key, x, y] of [...LAYERS, [subtitle, 163, 27] as [string, number, number]]) {
    const layer = layers.get(key);
    if (!layer) throw new Error("the title pictures are not in this APK");
    composite(canvas, layer, x, y);
  }
  const c = canvas.px;
  for (let i = 0; i < c.length; i += 4) for (let k = 0; k < 3; k++) c[i + k] = div255(c[i + k] * c[i + 3] + 128);
  const small = resize(canvas, 503, 160), s = small.px;
  for (let i = 0; i < s.length; i += 4) { const a = s[i + 3]; if (a && a !== 255) for (let k = 0; k < 3; k++) s[i + k] = Math.min(255, Math.floor(255 * s[i + k] / a)); }
  const box: Picture = { w: 512, h: 160, px: new Uint8Array(512 * 160 * 4) };
  composite(box, small, 4, 0);
  return flip(box);
}

const HERO = "a77a142588b8710ea2d0fd486fd2022fdaab57399bacfd92a3f34ac92ac61908";          // the hero's sheet: eight frames of 20x30

/** The hero's first frame from the helmet to the chest, six times larger, as the 128x128 battle portrait (4-4-4-4, last row first). */
function portrait(sheet: Picture): Uint8Array {
  const box: Picture = { w: 128, h: 128, px: new Uint8Array(128 * 128 * 4) };
  for (let y = 0; y < 126; y++) for (let x = 0; x < 120; x++) {
    const s = ((3 + Math.floor(y / 6)) * sheet.w + Math.floor(x / 6)) * 4;
    box.px.set(sheet.px.subarray(s, s + 4), ((y + 2) * 128 + x + 4) * 4);
  }
  const px = flip(box), out = new Uint8Array(px.length / 2);
  words(px, out, 0);
  for (let i = 0; i < out.length; i += 2) if (!px[i * 2 + 3]) { out[i] = 0xf0; out[i + 1] = 0xff; }      // how the game writes "transparent" there
  return out;
}

/** A 4-4-4-4 texture with some of its colours exchanged; `table` is hexadecimal: old word, new word, ... */
export function recolour(blob: Uint8Array, table: string): Uint8Array {
  const swap = new Uint16Array(65536).map((_, i) => i);
  const word = (at: number) => parseInt(table.slice(at + 2, at + 4) + table.slice(at, at + 2), 16);
  for (let i = 0; i < table.length; i += 8) swap[word(i)] = word(i + 4);
  const out = new Uint8Array(blob.length);
  for (let i = 0; i < blob.length; i += 2) { const v = swap[blob[i] | blob[i + 1] << 8]; out[i] = v; out[i + 1] = v >> 8; }
  return out;
}

export async function dragonQuest(apk: ZipReader, keys: Record<string, string>): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const [name, key] of Object.entries(keys))
    out["dq1:" + name] = unxor(await apk.read("assets/dq1/" + name), key.match(/../g)!.map(h => parseInt(h, 16)));
  const res = out["dq1:resources"] = unxor(await apk.read(RESOURCE), RESOURCE_KEY);
  const layers = new Map<string, Picture>(), views: Uint8Array[] = [];
  const v = new DataView(res.buffer, res.byteOffset, res.length);
  for (let i = 0; i + 8 < res.length;) {
    if (res[i] !== 0x89 || v.getUint32(i) !== 0x89504e47 || v.getUint32(i + 4) !== 0x0d0a1a0a) { i++; continue; }
    let end = i + 8;
    while (v.getUint32(end) !== 0x49454e44) end++;            // "IEND"
    end += 8;
    const file = res.subarray(i, end), pic = png(file);
    layers.set(new Sha256().update(file).hex(), pic);
    views.push(pic.px, flip(pic));
    i = end;
  }
  out["dq1:rgba8888"] = concat(views);
  const small = out["dq1:rgba4444"] = new Uint8Array(out["dq1:rgba8888"].length / 2);
  let at = 0;
  for (const px of views) { words(px, small, at); at += px.length / 2; }
  const hero = layers.get(HERO);
  if (!hero) throw new Error("the hero's pictures are not in this APK");
  out["dq1:portrait"] = portrait(hero);
  out["dq1:logo"] = concat(SUBTITLES.map(s => logo(layers, s)));
  return out;
}
