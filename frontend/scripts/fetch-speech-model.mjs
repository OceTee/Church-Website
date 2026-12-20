// Downloads the speech model used by the scripture display's built-in
// recogniser (Vosk small English, Apache-2.0, about 41 MB) into
// public/models/, where the site serves it. It is not kept in git.
//
// Runs before `npm run dev` and `npm run build`. Does nothing when the file is
// already there and intact. On Vercel a failed download fails the build, so
// the live site is never missing its model; locally it only warns.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = "vosk-model-small-en-us-0.15.tar.gz";
const SOURCE = `https://ccoreilly.github.io/vosk-browser/models/${FILE}`;
const SHA256 = "f0b24bb92a48ca575b6a96500d6b543f0f079c573dfe85bbe16001fc0404e1d8";

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "models");
const target = path.join(folder, FILE);
const strict = Boolean(process.env.VERCEL || process.env.CI);

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

async function main() {
  try {
    if (sha256(await readFile(target)) === SHA256) return;
  } catch {
    // Not downloaded yet.
  }

  console.log(`[speech-model] Downloading ${FILE} (about 41 MB)…`);
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== SHA256) throw new Error("the downloaded file is not the expected model");

  await mkdir(folder, { recursive: true });
  await writeFile(`${target}.part`, data);
  await rename(`${target}.part`, target);
  console.log("[speech-model] Ready.");
}

main().catch((error) => {
  console.error(`[speech-model] ${error.message}. The built-in speech recogniser will not work until it is downloaded.`);
  if (strict) process.exit(1);
});
