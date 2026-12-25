// Minimal .xz reader (one or more LZMA2 blocks, no other filter): the patch is shared with the Python installer, whose standard library writes xz.
// The container's own checksums are not verified: every file built from the patch is checked with SHA-256.

const CHECK_BYTES = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64];

export function unxz(src: Uint8Array, size: number): Uint8Array {
  if (src[0] !== 0xfd || src[1] !== 0x37 || src[2] !== 0x7a) throw new Error("the patch is damaged (not an xz stream)");
  const check = CHECK_BYTES[src[7] & 15];
  const out = new Uint8Array(size);
  let at = 12, done = 0;
  while (src[at] !== 0) {                                   // 0 = the index: no more blocks
    if (src[at + 1] & 3) throw new Error("unsupported xz filter");
    const start = at + (src[at] + 1) * 4;
    [at, done] = lzma2(src, start, out, done);
    at = start + ((at - start + 3) & ~3) + check;
  }
  if (done !== size) throw new Error(`the patch is damaged (${done} bytes instead of ${size})`);
  return out;
}

const HALF = 1024;
const IS_MATCH = 0, IS_REP = 192, IS_REP_G0 = 204, IS_REP_G1 = 216, IS_REP_G2 = 228, IS_REP0_LONG = 240, POS_SLOT = 432, SPEC_POS = 688, ALIGN = 816,
  LEN = 832, REP_LEN = 1346, LITERAL = 1860;                // a length coder takes 2 + 128 + 128 + 256 = 514

function lzma2(src: Uint8Array, at: number, out: Uint8Array, pos: number): [number, number] {
  let lc = 3, lp = 0, pb = 2, base = pos;
  let probs = new Uint16Array(LITERAL + (0x300 << 4));
  let state = 0, rep0 = 0, rep1 = 0, rep2 = 0, rep3 = 0, range = 0, code = 0;

  const bit = (p: number): number => {
    const v = probs[p], bound = (range >>> 11) * v;
    let b: number;
    if (code < bound) { range = bound; probs[p] = v + ((2048 - v) >> 5); b = 0; }
    else { range -= bound; code -= bound; probs[p] = v - (v >> 5); b = 1; }
    if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[at++]) >>> 0; }
    return b;
  };
  const tree = (p: number, bits: number): number => {
    let m = 1;
    for (let i = 0; i < bits; i++) m = (m << 1) | bit(p + m);
    return m - (1 << bits);
  };
  const reverse = (p: number, bits: number): number => {
    let m = 1, v = 0;
    for (let i = 0; i < bits; i++) { const b = bit(p + m); m = (m << 1) | b; v |= b << i; }
    return v;
  };
  const length = (p: number, ps: number): number =>
    !bit(p) ? tree(p + 2 + (ps << 3), 3) : !bit(p + 1) ? 8 + tree(p + 130 + (ps << 3), 3) : 16 + tree(p + 258, 8);
  const reset = () => { probs.fill(HALF); state = rep0 = rep1 = rep2 = rep3 = 0; };

  for (;;) {
    const control = src[at++];
    if (control === 0) return [at, pos];
    if (control < 0x80) {                                   // stored
      if (control > 2) throw new Error("the patch is damaged (LZMA2 control)");
      if (control === 1) base = pos;
      const n = ((src[at] << 8) | src[at + 1]) + 1;
      out.set(src.subarray(at + 2, at + 2 + n), pos);
      at += 2 + n; pos += n;
      continue;
    }
    const end = pos + ((control & 31) << 16) + ((src[at] << 8) | src[at + 1]) + 1;
    const next = at + 4 + ((src[at + 2] << 8) | src[at + 3]) + 1 + (control >= 0xc0 ? 1 : 0);
    at += 4;
    if (end > out.length || next > src.length) throw new Error("the patch is damaged (LZMA2 sizes)");
    if (control >= 0xe0) base = pos;
    if (control >= 0xc0) {
      let d = src[at++];
      lc = d % 9; d = (d / 9) | 0; lp = d % 5; pb = (d / 5) | 0;
    }
    if (control >= 0xa0) reset();
    range = 0xffffffff; code = ((src[at + 1] << 24) | (src[at + 2] << 16) | (src[at + 3] << 8) | src[at + 4]) >>> 0; at += 5;
    const pbMask = (1 << pb) - 1, lpMask = (1 << lp) - 1;
    while (pos < end) {
      const ps = (pos - base) & pbMask;
      if (!bit(IS_MATCH + (state << 4) + ps)) {
        const lit = LITERAL + 0x300 * ((((pos - base) & lpMask) << lc) + ((pos > base ? out[pos - 1] : 0) >> (8 - lc)));
        let m = 1;
        if (state >= 7) {
          let match = out[pos - rep0 - 1];
          do {
            const mb = (match >> 7) & 1; match <<= 1;
            const b = bit(lit + ((1 + mb) << 8) + m);
            m = (m << 1) | b;
            if (mb !== b) break;
          } while (m < 0x100);
        }
        while (m < 0x100) m = (m << 1) | bit(lit + m);
        out[pos++] = m;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      let len: number;
      if (!bit(IS_REP + state)) {
        rep3 = rep2; rep2 = rep1; rep1 = rep0;
        len = length(LEN, ps);
        state = state < 7 ? 7 : 10;
        const slot = tree(POS_SLOT + (Math.min(len, 3) << 6), 6);
        if (slot < 4) rep0 = slot;
        else {
          const bits = (slot >> 1) - 1;
          rep0 = ((2 | (slot & 1)) << bits) >>> 0;
          if (slot < 14) rep0 += reverse(SPEC_POS + rep0 - slot, bits);
          else {
            let v = 0;
            for (let i = bits - 4; i > 0; i--) {
              range >>>= 1;
              if (code >= range) { code -= range; v = (v << 1) | 1; } else v <<= 1;
              if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | src[at++]) >>> 0; }
            }
            rep0 = rep0 + (v >>> 0) * 16 + reverse(ALIGN, 4);
          }
        }
      } else {
        if (!bit(IS_REP_G0 + state)) {
          if (!bit(IS_REP0_LONG + (state << 4) + ps)) {
            state = state < 7 ? 9 : 11;
            out[pos] = out[pos - rep0 - 1]; pos++;
            continue;
          }
        } else {
          let d: number;
          if (!bit(IS_REP_G1 + state)) d = rep1;
          else { if (!bit(IS_REP_G2 + state)) d = rep2; else { d = rep3; rep3 = rep2; } rep2 = rep1; }
          rep1 = rep0; rep0 = d;
        }
        len = length(REP_LEN, ps);
        state = state < 7 ? 8 : 11;
      }
      len += 2;
      let from = pos - rep0 - 1;
      if (from < base || pos + len > end) throw new Error("the patch is damaged (LZMA match)");
      if (rep0 + 1 >= len) { out.copyWithin(pos, from, from + len); pos += len; }
      else for (const stop = pos + len; pos < stop;) out[pos++] = out[from++];
    }
    at = next;
  }
}
