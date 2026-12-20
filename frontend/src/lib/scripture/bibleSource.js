// Fetches Bible text live. Most versions here are public domain or under an
// open licence (CC BY-SA) that only asks for a credit line, which the
// projector shows, and come straight from free sources.
//
// NLT, NIV and MSG are copyrighted: they come through the church's own
// server, which gets them from API.Bible's free non-commercial plan (see
// backend apiBible.js; three copyrighted Bibles per key), and are only listed
// once the server says they are available. NKJV, ESV and AMP have no such
// source here and need permission from their publishers.
//
// A verse is { verse, text }, or { verse, through, text } where a version
// joins several verses into one block (The Message: Psalm 23:1–3).
//
// Each version lists its sources in order. getbible.net and
// bible.helloao.org serve one chapter as a small JSON file (the browser keeps
// it for a month); bible-api.com is a last resort for KJV and WEB. Chapters
// are kept in memory, and the same request is never made twice at once, so a
// chapter fetched when the preacher said "Romans 8" is ready by "verse 28".

import { BOOK_BY_NR, formatRef } from "./reference.js";

export const TRANSLATIONS = [
  // English
  { id: "kjv", short: "KJV", label: "King James Version", group: "English",
    sources: [["getbible", "kjv"], ["helloao", "eng_kjv"], ["bibleapi", "kjv"]] },
  { id: "bsb", short: "BSB", label: "Berean Standard Bible (modern, close to the NIV)", group: "English",
    sources: [["helloao", "BSB"]] },
  { id: "fbv", short: "FBV", label: "Free Bible Version (simple modern English)", group: "English",
    sources: [["helloao", "eng_fbv"]], credit: "Free Bible Version © 2018 Dr. A. Nyland, CC BY-SA 4.0" },
  { id: "nlt", short: "NLT", label: "New Living Translation", group: "English", server: true,
    sources: [["church", "nlt"]],
    credit: "Holy Bible, New Living Translation © 1996, 2004, 2015 Tyndale House Foundation. Used by permission. All rights reserved. Via API.Bible" },
  { id: "niv", short: "NIV", label: "New International Version (2011)", group: "English", server: true,
    sources: [["church", "niv"]],
    credit: "Holy Bible, New International Version® NIV® © 1973, 1978, 1984, 2011 by Biblica, Inc.® Used by permission. All rights reserved worldwide. Via API.Bible" },
  { id: "msg", short: "MSG", label: "The Message (paraphrase)", group: "English", server: true,
    sources: [["church", "msg"]],
    credit: "THE MESSAGE © 1993, 2002, 2018 by Eugene H. Peterson. Used by permission of NavPress. All rights reserved. Via API.Bible" },
  { id: "web", short: "WEB", label: "World English Bible", group: "English",
    sources: [["getbible", "web"], ["helloao", "ENGWEBP"], ["bibleapi", "web"]] },
  { id: "lsv", short: "LSV", label: "Literal Standard Version", group: "English",
    sources: [["helloao", "eng_lsv"]], credit: "LSV © 2020 Covenant Press, CC BY-SA 4.0" },
  { id: "bbe", short: "BBE", label: "Bible in Basic English", group: "English",
    sources: [["helloao", "eng_bbe"]] },
  { id: "asv", short: "ASV", label: "American Standard Version (1901)", group: "English",
    sources: [["getbible", "asv"], ["helloao", "eng_asv"]] },
  { id: "ylt", short: "YLT", label: "Young's Literal Translation", group: "English",
    sources: [["getbible", "ylt"], ["helloao", "eng_ylt"]] },
  { id: "dby", short: "DBY", label: "Darby Translation", group: "English",
    sources: [["helloao", "eng_dby"]] },
  { id: "gnv", short: "GNV", label: "Geneva Bible (1599, original spelling)", group: "English",
    sources: [["helloao", "eng_gnv"]] },
  // Yoruba
  { id: "yor", short: "BM", label: "Bíbélì Mímọ́ (Yorùbá Òde-Òní, contemporary Yoruba)", group: "Yorùbá",
    sources: [["helloao", "yor_bib"]], credit: "Bíbélì Mímọ́ Yorùbá Òde-Òní © 2009, 2017 Biblica, Inc., CC BY-SA 4.0",
    // Book names as this Bible prints them, so the projector reads "Johanu 3:16".
    bookNames: [
      "Gẹnẹsisi", "Eksodu", "Lefitiku", "Numeri", "Deuteronomi", "Joṣua", "Onidajọ", "Rutu", "1 Samuẹli",
      "2 Samuẹli", "1 Ọba", "2 Ọba", "1 Kronika", "2 Kronika", "Esra", "Nehemiah", "Esteri", "Jobu", "Saamu",
      "Òwe", "Oniwaasu", "Orin Solomoni", "Isaiah", "Jeremiah", "Ẹkún Jeremiah", "Esekiẹli", "Daniẹli", "Hosea",
      "Joẹli", "Amosi", "Obadiah", "Jona", "Mika", "Nahumu", "Habakuku", "Sefaniah", "Hagai", "Sekariah",
      "Malaki", "Matiu", "Marku", "Luku", "Johanu", "Ìṣe àwọn Aposteli", "Romu", "1 Kọrinti", "2 Kọrinti",
      "Galatia", "Efesu", "Filipi", "Kolose", "1 Tẹsalonika", "2 Tẹsalonika", "1 Timotiu", "2 Timotiu", "Titu",
      "Filemoni", "Heberu", "Jakọbu", "1 Peteru", "2 Peteru", "1 Johanu", "2 Johanu", "3 Johanu", "Juda", "Ìfihàn",
    ] },
];

export const TRANSLATION_BY_ID = new Map(TRANSLATIONS.map((item) => [item.id, item]));

// The book codes bible.helloao.org uses, in order (1 = Genesis … 66 = Revelation).
const USFM_BOOKS = (
  "GEN,EXO,LEV,NUM,DEU,JOS,JDG,RUT,1SA,2SA,1KI,2KI,1CH,2CH,EZR,NEH,EST,JOB,PSA,PRO,ECC,SNG,ISA,JER,LAM,EZK," +
  "DAN,HOS,JOL,AMO,OBA,JON,MIC,NAM,HAB,ZEP,HAG,ZEC,MAL,MAT,MRK,LUK,JHN,ACT,ROM,1CO,2CO,GAL,EPH,PHP,COL,1TH," +
  "2TH,1TI,2TI,TIT,PHM,HEB,JAS,1PE,2PE,1JN,2JN,3JN,JUD,REV"
).split(",");

const TIMEOUT_MS = 8000;
const chapters = new Map();
// For text from the church's server: { copyright, fumsToken } per chapter.
const chapterMeta = new Map();

/** KJV marks words added by the translators with [brackets]; they are shown plain. */
export function cleanVerseText(text) {
  return String(text ?? "")
    .replace(/[[\]]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?’”)])/g, "$1")
    .trim();
}

/** A bible.helloao.org verse is a list of text pieces, footnote markers and line breaks. */
export function helloaoVerseText(content) {
  const pieces = [];
  for (const piece of content || []) {
    if (typeof piece === "string") pieces.push(piece);
    else if (piece && typeof piece.text === "string") pieces.push(piece.text);
  }
  return cleanVerseText(pieces.join(" "));
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

const FETCHERS = {
  async getbible(code, bookNr, chapter) {
    const data = await fetchJson(`https://api.getbible.net/v2/${code}/${bookNr}/${chapter}.json`);
    return (data.verses || []).map((verse) => ({ verse: verse.verse, text: cleanVerseText(verse.text) }));
  },
  async helloao(code, bookNr, chapter) {
    const data = await fetchJson(`https://bible.helloao.org/api/${code}/${USFM_BOOKS[bookNr - 1]}/${chapter}.json`);
    return (data.chapter?.content || [])
      .filter((item) => item.type === "verse")
      .map((item) => ({ verse: item.number, text: helloaoVerseText(item.content) }))
      .filter((verse) => verse.text);
  },
  // Copyrighted versions, through the church's own server (needs the admin sign-in).
  async church(code, bookNr, chapter) {
    const { apiJson } = await import("../api.js");
    const data = await apiJson(`/bible/${code}/${bookNr}/${chapter}`);
    chapterMeta.set(`${code}/${bookNr}/${chapter}`, { copyright: data.copyright || "", fumsToken: data.fumsToken || "" });
    return (data.verses || []).map((verse) =>
      verse.through > verse.verse
        ? { verse: verse.verse, through: verse.through, text: cleanVerseText(verse.text) }
        : { verse: verse.verse, text: cleanVerseText(verse.text) }
    );
  },
  async bibleapi(code, bookNr, chapter) {
    const book = BOOK_BY_NR.get(bookNr);
    const query = encodeURIComponent(`${book.name} ${chapter}`);
    const data = await fetchJson(`https://bible-api.com/${query}?translation=${code}`);
    return (data.verses || []).map((verse) => ({ verse: verse.verse, text: cleanVerseText(verse.text) }));
  },
};

async function fetchChapter(translation, bookNr, chapter) {
  const version = TRANSLATION_BY_ID.get(translation) || TRANSLATIONS[0];
  let lastError = null;
  for (const [source, code] of version.sources) {
    try {
      const verses = await FETCHERS[source](code, bookNr, chapter);
      if (verses.length) return verses;
      lastError = new Error("No verses returned");
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("No source answered");
}

/** Resolves to [{ verse, text }] for the whole chapter. */
export function getChapter(translation, bookNr, chapter) {
  const key = `${translation}/${bookNr}/${chapter}`;
  if (!chapters.has(key)) {
    const request = fetchChapter(translation, bookNr, chapter).catch((error) => {
      // Forget failures so the next request tries again.
      chapters.delete(key);
      throw error;
    });
    chapters.set(key, request);
  }
  return chapters.get(key);
}

/** Starts loading a chapter without waiting for it. */
export function prefetchChapter(translation, bookNr, chapter) {
  getChapter(translation, bookNr, chapter).catch(() => {});
}

/**
 * Resolves to a passage ready to show:
 * { ref, label, translationId, translation, credit, verses: [{ verse, text }] }.
 */
export async function getPassage(translation, ref) {
  const version = TRANSLATION_BY_ID.get(translation) || TRANSLATIONS[0];
  const all = await getChapter(version.id, ref.bookNr, ref.chapter);
  const end = ref.verseEnd || ref.verse;
  // A joined block (verses 1–3) is included when it overlaps the passage.
  const verses = all.filter((verse) => verse.verse <= end && (verse.through || verse.verse) >= ref.verse);
  if (!verses.length) throw new Error(`${formatRef(ref)} was not found in the ${version.short}.`);
  // "John 3:16" becomes "Johanu 3:16" for a Bible with its own book names.
  const bookName = version.bookNames?.[ref.bookNr - 1];
  const english = BOOK_BY_NR.get(ref.bookNr)?.name;
  const label = bookName && english ? formatRef(ref).replace(english, bookName) : formatRef(ref);
  // API.Bible's terms: every showing of their text is reported.
  const meta = version.server ? chapterMeta.get(`${version.id}/${ref.bookNr}/${ref.chapter}`) : null;
  if (meta?.fumsToken) import("./fums.js").then(({ reportFumsView }) => reportFumsView(meta.fumsToken)).catch(() => {});
  return {
    ref,
    label,
    translationId: version.id,
    translation: version.short,
    credit: version.credit || "",
    verses,
  };
}
