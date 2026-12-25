// Dragon Quest on top of the finished Dragon Quest V data: the same steps as install.py, streamed.
//   1 check the APK, unpack it and the patch (in a worker)
//   2 the ordinary Dragon Quest V conversion; the files that the patch changes stay in memory instead of being written
//   3 write each changed file as copies from both games plus the new bytes, checking its SHA-256
import { convertAll, InputError, type Progress } from "./pipeline";
import { openHandle, type ByteSource, type SourceHandle } from "./source";
import { ZipReader } from "./zip";
import type { Pool } from "./pool";
import type { Sink, SinkWriter } from "./sinks";
import { Sha256 } from "./sha256";
import { dragonQuest, recolour } from "./dq1sources";
import { unxz } from "./xz";

export const DQ1_MD5 = "5eb8760032d39c4f00fc652e095d4db2";        // Dragon Quest v1.0.9 APK (com.square_enix.android_googleplay.dq1_gp)
const CONFIG = `# Dragon Quest (PS Vita) -- one key=value per line, # starts a comment
lang=en
# confirm=circle     swap Cross and Circle
`;

interface PatchHead {
  schema: string; tables: number; new: number;
  sources: { name: string; size: number }[];
  sound_keys: Record<string, string>;
  recoloured: [number, number, string][];
  files: { name: string; size: number; sha256: string; ops: number }[];
}
export interface Prepared { head: PatchHead; body: Uint8Array; dq1: Record<string, Uint8Array>; }

/** Worker side of step 1. */
export async function prepare(apk: SourceHandle, patch: Uint8Array): Promise<Prepared> {
  if (String.fromCharCode(...patch.subarray(0, 4)) !== "DQ1P") throw new Error("the patch is damaged");
  const n = new DataView(patch.buffer, patch.byteOffset).getUint32(4, true);
  const head: PatchHead = JSON.parse(new TextDecoder().decode(patch.subarray(8, 8 + n)));
  if (head.schema !== "dq1-mod-patch/v1") throw new Error("unknown patch format " + head.schema);
  const dq1 = await dragonQuest(await ZipReader.open(await openHandle(apk)), head.sound_keys);
  return { head, body: unxz(patch.subarray(8 + n), head.tables + head.new), dq1 };
}

/** Passes the Dragon Quest V output through, except the files the patch needs: those stay in memory. */
class CaptureSink implements Sink {
  readonly kept = new Map<string, Uint8Array>();
  constructor(private out: Sink, private sizes: Map<string, number>) {}
  async open(path: string): Promise<SinkWriter> {
    const size = this.sizes.get(path);
    if (size === undefined) return this.out.open(path);
    const buf = new Uint8Array(size);
    let at = 0;
    return {
      write: async c => { if (at + c.length > size) throw new Error(`${path} is longer than expected`); buf.set(c, at); at += c.length; },
      close: async () => { if (at !== size) throw new Error(`${path} is not the expected one (${at} bytes instead of ${size})`); this.kept.set(path, buf); },
    };
  }
  async put(path: string, data: Uint8Array) {
    if (path === "config.txt") return;
    if (!this.sizes.has(path)) return this.out.put(path, data);
    const w = await this.open(path); await w.write(data); await w.close();
  }
  async putFile() { /* main.obb: read directly from the user's file in step 3 */ }
  async close() { /* the real sink is closed after step 3 */ }
}

/** Small reads from a file, through a few cached blocks. */
class BlockReader {
  private blocks = new Map<number, Uint8Array>();
  constructor(private src: ByteSource, private block = 4 << 20, private keep = 8) {}
  async read(off: number, n: number): Promise<Uint8Array> {
    const i = Math.floor(off / this.block), at = off - i * this.block;
    if (at + n > this.block) return this.src.read(off, n);
    let b = this.blocks.get(i);
    if (b) this.blocks.delete(i);
    else {
      b = await this.src.read(i * this.block, Math.min(this.block, this.src.size - i * this.block));
      if (this.blocks.size >= this.keep) this.blocks.delete(this.blocks.keys().next().value!);
    }
    this.blocks.set(i, b);                                  // most recently used last
    return b.subarray(at, at + n);
  }
}

export interface Dq1Report { files: { name: string; size: number; sha256: string; ok: boolean }[]; identical: boolean; seconds: number; }

export async function convertDq1(inputs: { dq1: SourceHandle; apk: SourceHandle; obb: SourceHandle }, patch: Uint8Array, sink: Sink, pool: Pool,
                                 progress: (p: Progress) => void): Promise<Dq1Report> {
  const t0 = performance.now();
  progress({ phase: "dq1", frac: 0 });
  let zip: ZipReader;
  try { zip = await ZipReader.open(await openHandle(inputs.dq1)); } catch (e: any) { throw new InputError("bad_zip", "dq1", "Dragon Quest APK is not a valid zip file: " + e.message); }
  if (!zip.has("res/raw/retro1_res.dat")) throw new InputError("wrong_dq1", "dq1", "this APK is not Dragon Quest");
  const sum = await pool.run<string>({ t: "md5", file: inputs.dq1 });
  if (sum !== DQ1_MD5) throw new InputError("md5", "dq1", `Dragon Quest APK md5 mismatch: expected ${DQ1_MD5}, got ${sum}`, sum);
  progress({ phase: "dq1", frac: 0.2 });
  const { head, body, dq1 } = await pool.run<Prepared>({ t: "dq1", apk: inputs.dq1, patch });
  progress({ phase: "dq1", frac: 1 });

  const changed = new Set(head.files.map(f => f.name));
  const inMemory = new Map(head.sources.filter(s => changed.has(s.name) && s.name !== "main.obb").map(s => [s.name, s.size]));
  const capture = new CaptureSink(sink, inMemory);
  const rep = await convertAll({ apk: inputs.apk, obb: inputs.obb }, { lang: "en", layout: "landscape" }, capture, pool, progress);
  if (!rep.identical || rep.failures.length) throw new Error("the Dragon Quest V conversion differs from the reference one, so the patch cannot be applied" + (rep.failures[0] ? ": " + rep.failures[0] : ""));

  progress({ phase: "build", frac: 0 });
  const obbFile = await openHandle(inputs.obb), obb = new BlockReader(obbFile);
  const tex = capture.kept.get("pack/tex.pak")!;
  const pieces = head.recoloured.map(([o, n, table]) => recolour(tex.subarray(o, o + n), table));
  const painted = new Uint8Array(pieces.reduce((s, p) => s + p.length, 0));
  pieces.reduce((o, p) => (painted.set(p, o), o + p.length), 0);
  const sources = head.sources.map(s => {
    const data = s.name === "main.obb" ? null : s.name === "dqv:recoloured" ? painted : capture.kept.get(s.name) ?? dq1[s.name];
    const size = data === null ? obbFile.size : data?.length;
    if (size !== s.size) throw new Error(`${s.name} is not the expected one (${size} bytes instead of ${s.size})`);
    return data;
  });

  const total = head.files.reduce((s, f) => s + f.size, 0), files: Dq1Report["files"] = [];
  let done = 0, fresh = head.tables, table = 0;
  const chunk = new Uint8Array(4 << 20);
  for (const f of head.files) {
    // three columns of 64-bit numbers (source, position, length), all below 2^31: the low words are enough
    const col = new Int32Array(body.buffer, body.byteOffset + table, f.ops * 6); table += f.ops * 24;
    const hash = new Sha256(), w = await sink.open(f.name);
    let used = 0, size = 0;
    const flush = async () => {
      if (!used) return;
      const c = chunk.subarray(0, used); hash.update(c); await w.write(c);
      size += used; done += used; used = 0;
      progress({ phase: "build", frac: Math.min(0.999, done / total) });
    };
    try {
      for (let i = 0; i < f.ops; i++) {
        const s = col[i * 2];
        let at = col[(f.ops + i) * 2], left = col[(2 * f.ops + i) * 2];
        if (s < 0) { at = fresh; fresh += left; }
        const data = s < 0 ? body : sources[s];
        while (left > 0) {
          const n = Math.min(left, chunk.length - used);
          chunk.set(data ? data.subarray(at, at + n) : await obb.read(at, n), used);
          used += n; at += n; left -= n;
          if (used === chunk.length) await flush();
        }
      }
      await flush();
      await w.close();
    } catch (e) { w.abort?.(); throw e; }
    const sha256 = hash.hex();
    files.push({ name: f.name, size, sha256, ok: size === f.size && sha256 === f.sha256 });
  }
  await sink.put("config.txt", new TextEncoder().encode(CONFIG));
  await sink.close();
  progress({ phase: "build", frac: 1 });
  return { files, identical: files.every(f => f.ok), seconds: (performance.now() - t0) / 1000 };
}
