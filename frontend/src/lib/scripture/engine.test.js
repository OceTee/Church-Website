// Run with: npm run test:unit (from frontend/).
import { test } from "node:test";
import assert from "node:assert/strict";

// No network in tests: Bible text requests just fail.
globalThis.fetch = async () => {
  throw new Error("offline");
};
const { engine } = await import("./engine.js");

function at(ms, fn) {
  const realNow = Date.now;
  Date.now = () => ms;
  try {
    fn();
  } finally {
    Date.now = realNow;
  }
}

const labels = () => engine.getSnapshot().suggestions.map((item) => item.label);

test("a reference in an unfinished phrase is suggested once it stops changing", () => {
  engine.clearSuggestions();
  at(1_000, () => engine.hear("so turn with me to John 3", false));
  at(1_500, () => engine.hear("so turn with me to John 3 16 for God so", false));
  assert.deepEqual(labels(), [], "not yet: it only just appeared");
  at(2_000, () => engine.hear("so turn with me to John 3 16 for God so loved", false));
  assert.deepEqual(labels(), [], "still settling");
  at(2_800, () => engine.hear("so turn with me to John 3 16 for God so loved the world", false));
  assert.deepEqual(labels(), ["John 3:16"]);
  // When Chrome finishes the phrase it is not suggested twice.
  at(3_500, () => engine.hear("so turn with me to John 3:16 for God so loved the world", true));
  assert.deepEqual(labels(), ["John 3:16"]);
});

test("a finished phrase is suggested straight away", () => {
  engine.clearSuggestions();
  at(10_000, () => engine.hear("Romans chapter 8 verse 28", true));
  assert.deepEqual(labels(), ["Romans 8:28"]);
});

test("a verse named in the same long phrase as its chapter is suggested while still speaking", () => {
  engine.clearSuggestions();
  at(100_000, () => engine.hear("genesis chapter twelve i form", false));
  at(101_300, () => engine.hear("genesis chapter twelve i form verse one he says", false));
  at(102_600, () => engine.hear("genesis chapter twelve i form verse one he says now the lord", false));
  assert.deepEqual(labels(), ["Genesis 12:1"]);
});

test("a chapter named without a verse offers its start, unless the verse follows", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  engine.clearSuggestions();
  engine.hear("this mountain was spoken of in Psalm 24", true);
  assert.deepEqual(labels(), []);
  t.mock.timers.tick(7000);
  assert.deepEqual(labels(), ["Psalms 24:1"]);
  engine.hear("verse 3 who shall ascend", true);
  assert.deepEqual(labels(), ["Psalms 24:3"], "the guess gives way to the verse");

  engine.clearSuggestions();
  engine.hear("Romans chapter 8", true);
  engine.hear("verse 28", true);
  t.mock.timers.tick(7000);
  assert.deepEqual(labels(), ["Romans 8:28"]);
});
