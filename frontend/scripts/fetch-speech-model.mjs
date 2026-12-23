// Downloads the scripture display's built-in speech recogniser model (see
// src/lib/scripture/speechModel.js, about 71 MB) into public/models/, where
// the site serves it. It is not kept in git.
//
// Runs before `npm run dev` and `npm run build`, and does nothing when the
// files are already there and intact. On Vercel and CI a failed download
// fails the build, so the live site is never missing its model; locally it
// only warns.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL } from "../src/lib/scripture/speechModel.js";

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", MODEL.path);
const strict = Boolean(process.env.VERCEL || process.env.CI);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function fetchFile(name, { sha256: expected }) {
  const target = path.join(folder, name);
  try {
    if (sha256(await readFile(target)) === expected) return;
  } catch {
    // Not downloaded yet.
  }
  console.log(`[speech-model] Downloading ${name}…`);
  const response = await fetch(`${MODEL.source}/${name}`, { signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!response.ok) throw new Error(`${name}: download failed (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== expected) throw new Error(`${name}: the downloaded file is not the expected one`);
  await writeFile(`${target}.part`, data);
  await rename(`${target}.part`, target);
}

try {
  await mkdir(folder, { recursive: true });
  await Promise.all(Object.entries(MODEL.files).map(([name, file]) => fetchFile(name, file)));
} catch (error) {
  console.error(`[speech-model] ${error.message}. The built-in speech recogniser will not work until it is downloaded.`);
  if (strict) process.exit(1);
}
