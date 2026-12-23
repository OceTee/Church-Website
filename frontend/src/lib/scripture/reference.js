// Finds Bible references in what the speech recogniser heard ("Romans chapter
// eight verse twenty-eight", "John 3:16", "first Corinthians thirteen four")
// or in what the operator types ("1 Cor 13:4-7", "jn 3 16").
//
// Only complete references (book, chapter and verse) become suggestions. A
// book and chapter on its own is reported separately so the chapter can be
// fetched before the preacher says the verse number, and "verse 17" on its own
// is reported so it can be read against the chapter already in use.

import { BOOKS } from "./books.js";

export const BOOK_BY_NR = new Map(BOOKS.map((book) => [book.nr, book]));

const UNITS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};
// Book prefixes: "First John", "1st John". ("One John" is handled by UNITS.)
const ORDINALS = { first: "1", second: "2", third: "3", "1st": "1", "2nd": "2", "3rd": "3" };

const CHAPTER_WORDS = new Set(["chapter", "chapters", "chap", "ch"]);
const VERSE_WORDS = new Set(["verse", "verses", "vs", "vv", "v", "vers"]);
// "verse" alone, without a book, is only trusted when said in full.
const FOLLOW_UP_WORDS = new Set(["verse", "verses"]);
const RANGE_WORDS = new Set(["-", "to", "through", "thru", "till", "until", "and"]);
// Allowed between the chapter and the word "verse": "John 3 from verse 16".
const LEAD_INS = new Set(["from", "at", "in", "starting", "beginning", "and", "reading"]);

/** Lower-cases and splits text into words, keeping ":" and "-" between numbers. */
export function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/([a-z])-(?=[a-z])/g, "$1 ")
    .replace(/\b([123])(?!st|nd|rd)([a-z])/g, "$1 $2")
    .replace(/(\d)\s*:\s*(?=\d)/g, "$1 : ")
    .replace(/(\d)\s*[-–—]\s*(?=\d)/g, "$1 - ")
    .replace(/[^a-z0-9: -]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Reads a spoken number ("twenty eight", "one hundred and nineteen") at tokens[i]. */
function readSpokenNumber(tokens, i) {
  let value = 0;
  let j = i;
  let found = false;

  const head = tokens[j];
  const hundredsDigit = head === "a" ? 1 : UNITS[head];
  if (hundredsDigit >= 1 && hundredsDigit <= 9 && tokens[j + 1] === "hundred") {
    value = hundredsDigit * 100;
    j += 2;
    found = true;
  } else if (head === "hundred") {
    value = 100;
    j += 1;
    found = true;
  }
  if (found && tokens[j] === "and" && (TENS[tokens[j + 1]] || UNITS[tokens[j + 1]])) j += 1;

  if (TENS[tokens[j]]) {
    value += TENS[tokens[j]];
    j += 1;
    found = true;
    const unit = UNITS[tokens[j]];
    if (unit >= 1 && unit <= 9) {
      value += unit;
      j += 1;
    }
  } else if (UNITS[tokens[j]]) {
    value += UNITS[tokens[j]];
    j += 1;
    found = true;
  }

  return found ? { value, next: j } : null;
}

/** Turns spoken numbers and ordinals into digits: "first john three sixteen" → 1 john 3 16. */
export function normalizeNumbers(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (ORDINALS[token]) {
      out.push(ORDINALS[token]);
      i += 1;
      continue;
    }
    const spoken = readSpokenNumber(tokens, i);
    if (spoken) {
      out.push(String(spoken.value));
      i = spoken.next;
      continue;
    }
    out.push(token);
    i += 1;
  }
  return out;
}

function buildAliasIndex(includeTyped) {
  const index = new Map();
  for (const book of BOOKS) {
    const names = includeTyped ? [...book.spoken, ...book.typed] : book.spoken;
    for (const name of names) {
      const parts = normalizeNumbers(tokenize(name));
      if (!parts.length) continue;
      const list = index.get(parts[0]) || [];
      list.push({ parts, book });
      index.set(parts[0], list);
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.parts.length - a.parts.length);
  return index;
}

const SPOKEN_ALIASES = buildAliasIndex(false);
const TYPED_ALIASES = buildAliasIndex(true);

function matchBook(tokens, i, aliases) {
  const candidates = aliases.get(tokens[i]);
  if (!candidates) return null;
  for (const { parts, book } of candidates) {
    if (parts.every((part, k) => tokens[i + k] === part)) {
      return { book, next: i + parts.length };
    }
  }
  return null;
}

/** A rough spelling of how a word sounds: "jennace is" and "genesis" both give "jns". */
function soundOf(word) {
  return word
    .replace(/ph/g, "f")
    .replace(/g(?=[eiy])/g, "j")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/[cq]/g, "k")
    .replace(/z/g, "s")
    .replace(/[^a-z]/g, "")
    .replace(/[aeiouyhw]/g, "")
    .replace(/(.)\1+/g, "$1");
}

// Sounds shared by two books (or too short to mean much) are left out.
const BOOK_SOUNDS = new Map();
for (const book of BOOKS) {
  if (/^\d/.test(book.name) || book.name.includes(" ")) continue;
  const sound = soundOf(book.name.toLowerCase());
  if (sound.length >= 3) BOOK_SOUNDS.set(sound, BOOK_SOUNDS.has(sound) ? null : book);
}

/**
 * "Jennace is chapter one": a book name the recogniser misheard. Only trusted
 * right before "chapter" and a number that book has.
 */
function misheardBook(tokens, i) {
  if (tokens[i + 1] !== undefined && CHAPTER_WORDS.has(tokens[i + 1])) {
    return { book: BOOK_SOUNDS.get(soundOf(tokens[i])), next: i + 1 };
  }
  if (CHAPTER_WORDS.has(tokens[i + 2]) && num(tokens[i + 1]) === null) {
    return { book: BOOK_SOUNDS.get(soundOf(tokens[i] + tokens[i + 1])), next: i + 2 };
  }
  return null;
}

function num(token) {
  return token !== undefined && /^\d+$/.test(token) ? Number(token) : null;
}

function verseCount(book, chapter) {
  return book.verses[chapter - 1] || 0;
}

/** Reads an optional "to 30" / "through verse 30" after a verse. */
function readRangeEnd(tokens, j, verse) {
  let m = j;
  if (!RANGE_WORDS.has(tokens[m])) return null;
  m += 1;
  if (VERSE_WORDS.has(tokens[m])) m += 1;
  const end = num(tokens[m]);
  if (end === null || end <= verse) return null;
  return { verseEnd: end, next: m + 1 };
}

/**
 * Speech often runs chapter and verse together ("John 316"). When the number
 * cannot be a chapter of this book, try every split that is a real verse.
 */
function splitRunTogether(book, digits) {
  const options = [];
  for (let k = 1; k < digits.length; k += 1) {
    if (digits[k] === "0") continue;
    const chapter = Number(digits.slice(0, k));
    const verse = Number(digits.slice(k));
    if (chapter >= 1 && verse >= 1 && verse <= verseCount(book, chapter)) {
      options.push({ chapter, verse });
    }
  }
  return options;
}

function readReference(tokens, start, book) {
  let j = start;
  if (CHAPTER_WORDS.has(tokens[j])) j += 1;

  const singleChapter = book.verses.length === 1;

  // "Jude verse 3"
  if (num(tokens[j]) === null) {
    if (singleChapter && VERSE_WORDS.has(tokens[j]) && num(tokens[j + 1]) !== null) {
      return finish(book, 1, num(tokens[j + 1]), tokens, j + 2);
    }
    return null;
  }

  const firstToken = tokens[j];
  const first = num(firstToken);
  j += 1;

  // Where the verse number would start: "3:16", "3 verse 16", "3 16",
  // "3 from verse 16".
  let k = j;
  if (tokens[k] === ":") {
    k += 1;
  } else {
    let m = k;
    let leadIns = 0;
    while (leadIns < 2 && LEAD_INS.has(tokens[m])) {
      m += 1;
      leadIns += 1;
    }
    if (VERSE_WORDS.has(tokens[m])) k = m + 1;
  }
  const verse = num(tokens[k]);

  if (verse !== null) {
    if (singleChapter && first !== 1) return null;
    return finish(book, first, verse, tokens, k + 1);
  }

  if (singleChapter) {
    // "Jude 3" means verse 3 of the only chapter.
    return finish(book, 1, first, tokens, j);
  }

  if (first > book.verses.length && firstToken.length >= 3) {
    const options = splitRunTogether(book, firstToken);
    if (options.length) {
      const [best, ...rest] = options;
      const ref = finish(book, best.chapter, best.verse, tokens, j);
      if (ref && rest.length) {
        ref.alternatives = rest.map((option) => ({
          bookNr: book.nr,
          chapter: option.chapter,
          verse: option.verse,
          verseEnd: option.verse,
        }));
      }
      return ref;
    }
    return null;
  }

  if (first < 1 || first > book.verses.length) return null;
  return { kind: "chapter", bookNr: book.nr, chapter: first, next: j };
}

function finish(book, chapter, verse, tokens, next) {
  if (chapter < 1 || chapter > book.verses.length) return null;
  const count = verseCount(book, chapter);
  if (verse < 1 || verse > count) {
    // A misheard verse number: still worth fetching the chapter.
    return { kind: "chapter", bookNr: book.nr, chapter, next };
  }
  let verseEnd = verse;
  let after = next;
  const range = readRangeEnd(tokens, next, verse);
  if (range) {
    verseEnd = Math.min(range.verseEnd, count);
    after = range.next;
  }
  return { kind: "ref", bookNr: book.nr, chapter, verse, verseEnd, next: after };
}

/**
 * Returns what was found, in the order it was said:
 *   { kind: "ref", bookNr, chapter, verse, verseEnd, alternatives? }
 *   { kind: "chapter", bookNr, chapter }            book + chapter only
 *   { kind: "verse", verse, verseEnd }              "verse 17" with no book
 * `typed: true` also accepts abbreviations such as "jn" or "1 cor".
 */
export function parseScripture(text, { typed = false } = {}) {
  const tokens = normalizeNumbers(tokenize(text));
  const aliases = typed ? TYPED_ALIASES : SPOKEN_ALIASES;
  const items = [];

  let i = 0;
  while (i < tokens.length) {
    let match = matchBook(tokens, i, aliases);
    if (!match && !typed && num(tokens[i]) === null) {
      const guess = misheardBook(tokens, i);
      if (guess?.book) match = guess;
    }
    if (match) {
      const found = readReference(tokens, match.next, match.book);
      if (found) {
        const { next, ...item } = found;
        items.push(item);
        i = next;
      } else {
        i = match.next;
      }
      continue;
    }

    if (FOLLOW_UP_WORDS.has(tokens[i]) && num(tokens[i + 1]) !== null) {
      const verse = num(tokens[i + 1]);
      const range = readRangeEnd(tokens, i + 2, verse);
      items.push({ kind: "verse", verse, verseEnd: range ? range.verseEnd : verse });
      i = range ? range.next : i + 2;
      continue;
    }

    i += 1;
  }

  return items;
}

/** Checks a reference against the verse counts and clamps the range end. */
export function validRef(ref) {
  const book = BOOK_BY_NR.get(ref?.bookNr);
  if (!book) return null;
  const count = verseCount(book, ref.chapter);
  if (!count || ref.verse < 1 || ref.verse > count) return null;
  const verseEnd = Math.min(Math.max(ref.verseEnd || ref.verse, ref.verse), count);
  return { bookNr: book.nr, chapter: ref.chapter, verse: ref.verse, verseEnd };
}

/** "John 3:16", "Romans 8:28–30". */
export function formatRef(ref) {
  const book = BOOK_BY_NR.get(ref.bookNr);
  const name = book ? book.name : "?";
  if (ref.verse == null) return `${name} ${ref.chapter}`;
  const range = ref.verseEnd && ref.verseEnd !== ref.verse ? `–${ref.verseEnd}` : "";
  return `${name} ${ref.chapter}:${ref.verse}${range}`;
}

export function refKey(ref) {
  return `${ref.bookNr}.${ref.chapter}.${ref.verse}-${ref.verseEnd || ref.verse}`;
}
