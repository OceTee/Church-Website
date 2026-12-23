// Background thread for recognising verses read aloud. Downloading and
// indexing the text takes a few seconds on a slow PC; doing it here keeps the
// operator's page responsive.
//
// Two versions are indexed together whatever version is on screen: the KJV
// (old wording) and the Berean Standard Bible (modern wording, close to the
// NIV and similar), so a verse is recognised however the preacher reads it.
//
// Messages in:  { type: "load" }   { type: "match", id, text, near }
// Messages out: { type: "ready" }  { type: "error", message }
//               { type: "match", id, results }

import { buildIndex, matchQuote } from "./quoteIndex.js";
import { cleanVerseText, helloaoVerseText } from "./bibleSource.js";

let index = null;
let loading = null;

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  return response.json();
}

async function kjvEntries() {
  const bible = await download("https://api.getbible.net/v2/kjv.json");
  const entries = [];
  for (const book of bible.books || []) {
    for (const chapter of book.chapters || []) {
      for (const verse of chapter.verses || []) {
        entries.push([book.nr, chapter.chapter, verse.verse, cleanVerseText(verse.text)]);
      }
    }
  }
  return entries;
}

async function bsbEntries() {
  const bible = await download("https://bible.helloao.org/api/BSB/complete.json");
  const entries = [];
  (bible.books || []).forEach((book, position) => {
    for (const chapter of book.chapters || []) {
      for (const item of chapter.chapter?.content || []) {
        if (item.type !== "verse") continue;
        const text = helloaoVerseText(item.content);
        if (text) entries.push([position + 1, chapter.chapter.number, item.number, text]);
      }
    }
  });
  return entries;
}

async function load() {
  try {
    // If the modern version cannot be downloaded, carry on with the KJV alone.
    const [kjv, bsb] = await Promise.all([kjvEntries(), bsbEntries().catch(() => [])]);
    index = buildIndex([...kjv, ...bsb]);
    self.postMessage({ type: "ready" });
  } catch (error) {
    loading = null;
    self.postMessage({ type: "error", message: error?.message || String(error) });
  }
}

self.onmessage = (event) => {
  const message = event.data || {};
  if (message.type === "load") {
    if (!loading) loading = load();
  } else if (message.type === "match") {
    const results = index ? matchQuote(index, message.text, message.near) : [];
    self.postMessage({ type: "match", id: message.id, results });
  }
};
