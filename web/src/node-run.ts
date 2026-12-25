// Headless driver (Node): the same pipeline as the page, with worker_threads and a directory sink.
import "./node-env";
import { readFile } from "node:fs/promises";
import { Pool } from "./pool";
import { spawnNodeWorker, NodeDirSink, nodeZipSink } from "./node-env";
import { convertDq1 } from "./dq1";
import type { Progress } from "./pipeline";

export async function runNode(dq1: string, apk: string, obb: string, patch: string, outdir: string, jobs: number, onProgress: (p: Progress) => void, zipPath?: string) {
  const pool = new Pool(jobs, () => spawnNodeWorker(new URL("./node-worker.mjs", import.meta.url)));
  try {
    return await convertDq1({ dq1, apk, obb }, new Uint8Array(await readFile(patch)), zipPath ? nodeZipSink(zipPath) : new NodeDirSink(outdir), pool, onProgress);
  } finally {
    await pool.close();
  }
}
