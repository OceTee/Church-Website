// Background thread for the built-in recogniser, so listening never slows the
// operator's page.
//
// Messages in:  { type: "load" }  { type: "start", rate }  { type: "stop" }
//               { type: "sound", samples }
// Messages out: { type: "progress", share }  { type: "ready" }
//               { type: "error", message }   { type: "text", text, isFinal }
//               { type: "slow", behind }     behind = seconds being skipped

import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { loadStreamingModel, SAMPLE_RATE } from "./streamingSpeech.js";
import { resampler } from "./resampler.js";
import { MODEL } from "./speechModel.js";

ort.env.wasm.numThreads = 1; // more needs special page headers the site does not send
ort.env.wasm.wasmPaths = { wasm: wasmUrl };

// If the PC cannot keep up, sound older than this is skipped, so what is
// suggested is always about what is being said now.
const LONGEST_WAIT_SECONDS = 6;

let modelLoading = null;
let stream = null;
let convert = null;
let waiting = [];
let working = false;

/** Fetches a model file, keeping it for next time. onBytes(n) reports progress. */
async function fetchFile(name, onBytes) {
  const url = `${MODEL.path}/${name}`;
  // The ordinary browser cache refuses files this large in some browsers.
  const cache = await caches.open(MODEL.cache).catch(() => null);
  const saved = await cache?.match(url).catch(() => null);
  if (saved) {
    const bytes = new Uint8Array(await saved.arrayBuffer());
    if (bytes.length === MODEL.files[name].size) {
      onBytes(bytes.length);
      return bytes;
    }
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  const bytes = new Uint8Array(MODEL.files[name].size);
  let at = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > bytes.length) throw new Error("the speech model is not the expected size");
    bytes.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  if (at !== bytes.length) throw new Error("the download was cut short");
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

async function load() {
  // Forget models from earlier versions of the site.
  const names = await caches.keys().catch(() => []);
  for (const name of names) if (name.startsWith("speech-model-") && name !== MODEL.cache) caches.delete(name);

  const total = Object.values(MODEL.files).reduce((sum, file) => sum + file.size, 0);
  let got = 0;
  let told = 0;
  const onBytes = (count) => {
    got += count;
    if (got - told > total / 100) {
      told = got;
      self.postMessage({ type: "progress", share: got / total });
    }
  };
  const [encoder, decoder, joiner, tokens] = await Promise.all(
    ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"].map((name) => fetchFile(name, onBytes))
  );
  return loadStreamingModel(ort, { encoder, decoder, joiner, tokens: new TextDecoder().decode(tokens) });
}

async function work() {
  if (working) return;
  working = true;
  while (waiting.length && stream) {
    const seconds = waiting.reduce((sum, block) => sum + block.length, 0) / SAMPLE_RATE;
    if (seconds > LONGEST_WAIT_SECONDS) {
      waiting = waiting.slice(-1);
      self.postMessage({ type: "slow", behind: seconds });
    }
    const current = stream;
    try {
      await current.push(waiting.shift());
    } catch (error) {
      self.postMessage({ type: "error", message: String(error?.message || error) });
      stream = null;
    }
  }
  working = false;
}

self.onmessage = async ({ data }) => {
  if (data.type === "load") {
    try {
      modelLoading ||= load();
      await modelLoading;
      self.postMessage({ type: "ready" });
    } catch (error) {
      modelLoading = null;
      self.postMessage({ type: "error", message: String(error?.message || error) });
    }
  } else if (data.type === "start") {
    const model = await modelLoading;
    waiting = [];
    convert = resampler(data.rate, SAMPLE_RATE);
    const mine = model.createStream((text, isFinal) => {
      if (stream === mine) self.postMessage({ type: "text", text, isFinal });
    });
    stream = mine;
  } else if (data.type === "sound" && stream) {
    waiting.push(convert(data.samples));
    work();
  } else if (data.type === "stop") {
    stream = null;
    waiting = [];
  }
};
