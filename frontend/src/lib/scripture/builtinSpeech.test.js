// Run with: npm run test:unit (from frontend/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { referenceGrammar, restoreBookNames } from "./builtinSpeech.js";
import { parseScripture, formatRef } from "./reference.js";

const refs = (text) =>
  parseScripture(restoreBookNames(text))
    .filter((item) => item.kind === "ref")
    .map(formatRef);

test("book names the model lacks come back from their sound-alikes", () => {
  assert.deepEqual(refs("philippines four thirteen"), ["Philippians 4:13"]);
  assert.deepEqual(refs("collisions three verse sixteen"), ["Colossians 3:16"]);
  assert.deepEqual(refs("galicians five twenty two"), ["Galatians 5:22"]);
  assert.deepEqual(refs("first thessaloniki five seventeen"), ["1 Thessalonians 5:17"]);
  assert.deepEqual(refs("zachariah four six"), ["Zechariah 4:6"]);
  assert.deepEqual(refs("hag eye two nine"), ["Haggai 2:9"]);
  assert.deepEqual(refs("habit cook two three"), ["Habakkuk 2:3"]);
});

test("the references grammar holds book names, numbers and linking words", () => {
  const words = JSON.parse(referenceGrammar());
  assert.ok(!words.includes("philippians"), "names the model lacks are left out");
  for (const word of ["john", "romans", "psalms", "chapter", "verse", "sixteen", "hundred", "philippines", "[unk]"]) {
    assert.ok(words.includes(word), word);
  }
});

test("audio is brought down to 16 kHz without losing samples between blocks", async () => {
  const { downsampler } = await import("./builtinSpeech.js");
  const convert = downsampler(48000, 16000);
  const block = new Float32Array(4096).fill(0.5);
  const lengths = [convert(block).length, convert(block).length, convert(block).length];
  assert.equal(lengths.reduce((a, b) => a + b, 0), 4096); // 3 × 4096 / 3
  assert.ok(convert(block).every((value) => Math.abs(value - 0.5) < 1e-6));
  const odd = downsampler(44100, 16000);
  let total = 0;
  for (let i = 0; i < 100; i += 1) total += odd(new Float32Array(4096)).length;
  assert.ok(Math.abs(total - (4096 * 100 * 16000) / 44100) <= 1, String(total));
});
