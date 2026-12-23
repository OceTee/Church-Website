// Run with: npm run test:unit (from frontend/). Uses Node's built-in test runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScripture, formatRef } from "./reference.js";
import { buildIndex, matchQuote, stem } from "./quoteIndex.js";
import { cleanVerseText, helloaoVerseText } from "./bibleSource.js";
import { toSlides, slideColumns } from "./presenter.js";

function refs(text, options) {
  return parseScripture(text, options)
    .filter((item) => item.kind === "ref")
    .map((item) => formatRef(item));
}

test("references written the way speech recognition writes them", () => {
  const cases = [
    ["for God so loved the world, John 3:16", "John 3:16"],
    ["turn with me to John chapter 3 verse 16", "John 3:16"],
    ["John three sixteen", "John 3:16"],
    ["John 316", "John 3:16"],
    ["John 3 16", "John 3:16"],
    ["Romans chapter eight verse twenty eight", "Romans 8:28"],
    ["Romans 8 verses 28 to 30", "Romans 8:28–30"],
    ["Romans 8:28-30", "Romans 8:28–30"],
    ["Romans 8 from verse 28 through verse 30", "Romans 8:28–30"],
    ["first Corinthians thirteen four", "1 Corinthians 13:4"],
    ["1st Corinthians 13 verse 4 to 7", "1 Corinthians 13:4–7"],
    ["second Timothy 3 16", "2 Timothy 3:16"],
    ["Psalm one hundred and nineteen verse one hundred and five", "Psalms 119:105"],
    ["Psalms 23 verse 1", "Psalms 23:1"],
    ["Psalm twenty three one", "Psalms 23:1"],
    ["Isaiah forty one ten", "Isaiah 41:10"],
    ["the book of Jude verse 24", "Jude 1:24"],
    ["Jude 3", "Jude 1:3"],
    ["third John 2", "3 John 1:2"],
    ["Song of Solomon 2 4", "Song of Solomon 2:4"],
    ["Revelations 21 4", "Revelation 21:4"],
    ["Acts of the Apostles 2 38", "Acts 2:38"],
    ["Hebrews eleven one", "Hebrews 11:1"],
    ["Philippians 4:13 and 4:19", "Philippians 4:13"],
  ];
  for (const [heard, expected] of cases) {
    assert.deepEqual(refs(heard), [expected], heard);
  }
});

test("finds several references in one sentence", () => {
  assert.deepEqual(refs("read John 3:16 and then 1 John 1:9"), ["John 3:16", "1 John 1:9"]);
});

test("ignores incomplete or impossible references", () => {
  for (const heard of [
    "turn with me to Romans",
    "the Gospel of John is beautiful",
    "John 30 verse 1",
    "John 3 verse 99",
    "he had a job to do",
    "I counted the numbers twice",
    "we mark this day",
  ]) {
    assert.deepEqual(refs(heard), [], heard);
  }
});

test("a book and chapter is reported so the chapter can be fetched early", () => {
  const items = parseScripture("let us turn to Romans chapter 8");
  assert.deepEqual(items, [{ kind: "chapter", bookNr: 45, chapter: 8 }]);
});

test("'verse 17' on its own is a follow-up", () => {
  assert.deepEqual(parseScripture("now look at verse 17"), [{ kind: "verse", verse: 17, verseEnd: 17 }]);
  assert.deepEqual(parseScripture("verses 3 to 5"), [{ kind: "verse", verse: 3, verseEnd: 5 }]);
});

test("typed abbreviations are only accepted when typed", () => {
  assert.deepEqual(refs("jn 3 16", { typed: true }), ["John 3:16"]);
  assert.deepEqual(refs("1 cor 13:4-7", { typed: true }), ["1 Corinthians 13:4–7"]);
  assert.deepEqual(refs("1cor 13 4", { typed: true }), ["1 Corinthians 13:4"]);
  assert.deepEqual(refs("ps 23 1", { typed: true }), ["Psalms 23:1"]);
  assert.deepEqual(refs("jn 3 16"), []);
});

test("stemming treats old and modern forms alike", () => {
  assert.equal(stem("loveth"), stem("loves"));
  assert.equal(stem("believeth"), stem("believe"));
  assert.equal(stem("thee"), stem("you"));
});

const SAMPLE = [
  [43, 3, 16, "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life."],
  [43, 3, 17, "For God sent not his Son into the world to condemn the world; but that the world through him might be saved."],
  [45, 8, 28, "And we know that all things work together for good to them that love God, to them who are the called according to his purpose."],
  [50, 4, 13, "I can do all things through Christ which strengtheneth me."],
  [19, 23, 1, "The LORD is my shepherd; I shall not want."],
  [1, 1, 1, "In the beginning God created the heaven and the earth."],
  [43, 11, 35, "Jesus wept."],
  [40, 7, 12, "Therefore all things whatsoever ye would that men should do to you, do ye even so to them: for this is the law and the prophets."],
  [42, 6, 31, "And as ye would that men should do to you, do ye also to them likewise."],
];

test("recognises a verse read aloud without its reference", () => {
  const index = buildIndex(SAMPLE);
  const [best] = matchQuote(
    index,
    "and the pastor said church listen for God so loved the world that he gave his only begotten son that whosoever believes in him"
  );
  assert.deepEqual([best.bookNr, best.chapter, best.verse], [43, 3, 16]);

  const [modern] = matchQuote(index, "we know that all things work together for good to those who love God");
  assert.deepEqual([modern.bookNr, modern.chapter, modern.verse], [45, 8, 28]);
});

test("reports which of the heard words matched", () => {
  const index = buildIndex(SAMPLE);
  const heard = "good morning I can do all things through Christ which strengtheneth me amen";
  const [best] = matchQuote(index, heard);
  const words = heard.split(" ");
  assert.equal(words.slice(best.fromWord, best.toWord + 1).join(" "), "I can do all things through Christ which strengtheneth me");
});

test("helloao verse pieces become clean text, without footnote markers", () => {
  const content = [
    { text: "For God so loved the world that He gave His one and only", wordsOfJesus: true },
    { noteId: 17 },
    { text: "Son , that everyone who believes", wordsOfJesus: true },
    { lineBreak: true },
    "shall not perish.",
  ];
  assert.equal(
    helloaoVerseText(content),
    "For God so loved the world that He gave His one and only Son, that everyone who believes shall not perish."
  );
  assert.equal(cleanVerseText("he that acknowledgeth the Son [hath] the Father"), "he that acknowledgeth the Son hath the Father");
});

test("the same verse found in two versions is suggested once", () => {
  // SAMPLE already holds the KJV wording; add a modern wording of the same verse,
  // plus unrelated filler so that word rarity behaves as it does in a whole Bible.
  const filler = Array.from({ length: 40 }, (_, i) => [1, 2, i + 1, `filler sentence number ${i} about nothing at all`]);
  const index = buildIndex([...SAMPLE, ...filler, [50, 4, 13, "I can do all things through Christ who strengthens me."]]);
  const results = matchQuote(index, "I can do all things through Christ who strengthens me");
  assert.deepEqual(
    results.map((r) => [r.bookNr, r.chapter, r.verse]),
    [[50, 4, 13]]
  );
});

test("slides keep the same verses together across side-by-side versions", () => {
  const words = (n) => Array.from({ length: n }, () => "word").join(" ");
  const kjv = { id: "kjv", short: "KJV", label: "Psalms 23:1–4", verses: [1, 2, 3, 4].map((verse) => ({ verse, text: words(15) })) };
  const yor = { id: "yor", short: "BM", label: "Saamu 23:1–4", verses: [1, 2, 3, 4].map((verse) => ({ verse, text: words(20) })) };

  // One version: 60 words a slide, so all four 15-word verses fit.
  assert.deepEqual(toSlides([kjv]), [[1, 2, 3, 4]]);
  // Two versions: 50 words a slide, decided by the longer (20-word) wording.
  const slides = toSlides([kjv, yor]);
  assert.deepEqual(slides, [[1, 2], [3, 4]]);

  const columns = slideColumns({ versions: [kjv, yor] }, slides[1]);
  assert.deepEqual(columns.map((column) => [column.short, column.verses.map((verse) => verse.verse)]), [
    ["KJV", [3, 4]],
    ["BM", [3, 4]],
  ]);
});

test("a verse missing from one version still gets its slide", () => {
  const a = { verses: [{ verse: 1, text: "one" }, { verse: 2, text: "two" }] };
  const b = { verses: [{ verse: 1, text: "one" }] };
  assert.deepEqual(toSlides([a, b]), [[1, 2]]);
});

test("does not match ordinary preaching", () => {
  const index = buildIndex(SAMPLE);
  for (const heard of [
    "good morning church we thank God for the gift of life and for all things he has done this week",
    "the world is changing and we must love one another as the son of God taught us",
  ]) {
    assert.deepEqual(matchQuote(index, heard), [], heard);
  }
});

test("a misheard book name is recognised right before its chapter", () => {
  const items = (text) => parseScripture(text).map((item) => [item.kind, item.bookNr, item.chapter]);
  assert.deepEqual(items("jennace is chapter one"), [["chapter", 1, 1]]); // heard on a church recording
  assert.deepEqual(items("filipians chapter 4"), [["chapter", 50, 4]]);
  assert.deepEqual(items("the next chapter two of my life"), []);
  assert.deepEqual(items("this is chapter 3"), []);
});

test("part of a verse is recognised when its words are distinctive, or near what is being read", () => {
  const others = Array.from({ length: 3000 }, (_, i) => [2, 1 + (i % 40), 1 + Math.floor(i / 40), `common words again item${i} thing${i % 700}`]);
  const index = buildIndex([
    ...others,
    [59, 1, 17, "Every good gift and every perfect gift is from above, and cometh down from the Father of lights, with whom is no variableness"],
    [9, 9, 11, "And as they went up the hill to the city, they found young maidens going out to draw water, and said unto them, Is the seer here?"],
  ]);
  const first = (text, near) => matchQuote(index, text, near).map((r) => [r.bookNr, r.chapter, r.verse])[0];
  assert.deepEqual(first("so the bible says every good and perfect gift comes from above"), [59, 1, 17]);
  assert.equal(first("we went up the hill"), undefined);
  assert.deepEqual(first("we went up the hill", { bookNr: 9, chapter: 9 }), [9, 9, 11]);
});
