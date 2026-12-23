// Run with: npm run test:unit (from frontend/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { MelStream, MELS, SAMPLE_RATE, parseTokens } from "./streamingSpeech.js";
import { resampler } from "./resampler.js";

const tone = (hz, rate, seconds) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
const strength = (x) => Math.sqrt(x.reduce((sum, value) => sum + value * value, 0) / x.length);

/** Sound arrives in blocks of any size; the result must not depend on it. */
function inBlocks(convert, x, size) {
  const out = [];
  for (let i = 0; i < x.length; i += size) out.push(...convert(x.subarray(i, i + size)));
  return Float32Array.from(out);
}

test("sound is brought to 16 kHz from any sound card, whatever the block size", () => {
  for (const rate of [48000, 44100, 96000]) {
    const x = tone(1000, rate, 1);
    const whole = inBlocks(resampler(rate, SAMPLE_RATE), x, x.length);
    const pieces = inBlocks(resampler(rate, SAMPLE_RATE), x, 4096);
    assert.ok(Math.abs(whole.length - 16000) < 40, `${rate}: ${whole.length}`);
    assert.deepEqual(pieces, whole);
    assert.ok(Math.abs(strength(whole.slice(100, -100)) - 0.3536) < 0.005, String(strength(whole)));
  }
});

test("hiss too high for the recogniser is removed, not folded over the speech", () => {
  const hiss = inBlocks(resampler(48000, SAMPLE_RATE), tone(12000, 48000, 0.5), 4096);
  assert.ok(strength(hiss.slice(100, -100)) < 0.002);
});

test("mel frames: 100 a second, the same for any block size, peaking at the right pitch", () => {
  const x = tone(1000, SAMPLE_RATE, 1);
  const whole = new MelStream().push(x);
  assert.ok(whole.length >= 98 && whole.length <= 100, String(whole.length));
  const stream = new MelStream();
  const pieces = [];
  for (let i = 0; i < x.length; i += 777) pieces.push(...stream.push(x.subarray(i, i + 777)));
  assert.deepEqual(pieces, whole);
  const frame = whole[50];
  assert.equal(frame.length, MELS);
  const peak = frame.indexOf(Math.max(...frame));
  assert.ok(peak >= 26 && peak <= 29, String(peak)); // 1000 Hz is about a third of the way up the mel scale
});

test("the token list keeps its numbering", () => {
  assert.deepEqual(parseTokens("<blk> 0\n▁the 1\ns 2\n"), ["<blk>", "▁the", "s"]);
});
