// Recognises a verse from its words, for when the preacher reads a passage
// aloud without naming it. Pure functions, so they can run in a Web Worker and
// be tested in Node.
//
// buildIndex() turns every verse into a list of word ids and an inverted index
// (word → verses that contain it). matchQuote() scores verses by the rare words
// they share with what was just heard, then checks the best few properly: the
// heard words must follow the verse's own word order, closely together, and
// cover most of the verse.

// Old forms mapped to the words a modern reader is likely to say, so a
// preacher reading NKJV still matches the KJV text (and the reverse).
const EQUIVALENTS = {
  thee: "you", thou: "you", ye: "you", thy: "your", thine: "your",
  hath: "has", doth: "does", art: "are", shalt: "shall", wilt: "will",
  saith: "says", unto: "to", spake: "spoke",
};

const SUFFIXES = ["eth", "est", "ing", "ed", "es", "s"];

/** A deliberately crude stem: "loveth", "loves", "loved" and "love" all become "lov". */
export function stem(word) {
  let w = EQUIVALENTS[word] || word;
  if (w.length >= 4) {
    for (const suffix of SUFFIXES) {
      if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
        w = w.slice(0, -suffix.length);
        break;
      }
    }
  }
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

export function terms(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map(stem);
}

/**
 * @param entries Array of [bookNr, chapter, verse, text].
 */
export function buildIndex(entries) {
  const n = entries.length;
  const vocab = new Map();
  const flat = [];
  const offsets = new Int32Array(n + 1);
  const refs = new Int32Array(n * 3);

  for (let i = 0; i < n; i += 1) {
    const [bookNr, chapter, verse, text] = entries[i];
    refs[i * 3] = bookNr;
    refs[i * 3 + 1] = chapter;
    refs[i * 3 + 2] = verse;
    offsets[i] = flat.length;
    for (const term of terms(text)) {
      let id = vocab.get(term);
      if (id === undefined) {
        id = vocab.size;
        vocab.set(term, id);
      }
      flat.push(id);
    }
  }
  offsets[n] = flat.length;
  const tokens = Int32Array.from(flat);

  // Document frequency: how many verses contain each word.
  const df = new Int32Array(vocab.size);
  const seen = new Int32Array(vocab.size).fill(-1);
  for (let i = 0; i < n; i += 1) {
    for (let p = offsets[i]; p < offsets[i + 1]; p += 1) {
      const t = tokens[p];
      if (seen[t] !== i) {
        seen[t] = i;
        df[t] += 1;
      }
    }
  }

  const starts = new Int32Array(vocab.size + 1);
  for (let t = 0; t < vocab.size; t += 1) starts[t + 1] = starts[t] + df[t];
  const postings = new Int32Array(starts[vocab.size]);
  const fill = starts.slice(0, vocab.size);
  seen.fill(-1);
  for (let i = 0; i < n; i += 1) {
    for (let p = offsets[i]; p < offsets[i + 1]; p += 1) {
      const t = tokens[p];
      if (seen[t] !== i) {
        seen[t] = i;
        postings[fill[t]] = i;
        fill[t] += 1;
      }
    }
  }

  const idf = new Float32Array(vocab.size);
  for (let t = 0; t < vocab.size; t += 1) idf[t] = Math.log(n / df[t]);

  return { n, vocab, tokens, offsets, refs, starts, postings, idf, scratch: new Float32Array(n) };
}

// Words in more than about one verse in seven ("the", "lord", "said") do not
// help find a verse; they still count when checking word order.
const RARE_IDF = 2;
const MIN_HEARD_WORDS = 6;
const CANDIDATES = 30;
const MIN_CANDIDATE_SCORE = 8;

// Preachers mostly quote part of a verse, loosely: "every good and perfect
// gift", "say to this mountain". Such a fragment is accepted for how
// distinctive its words are (the sum of their rarity), however little of the
// verse it covers. On 55 minutes of the church's recordings these limits found
// five more real quotations at the cost of one wrong suggestion.
const DISTINCTIVE = 19;
const VERY_DISTINCTIVE = 21;
const CLEAR_LEAD = 4; // over the next best verse elsewhere
// Within the chapter being read, much less is needed.
const DISTINCTIVE_NEARBY = 11;
// Turns distinctiveness into the same 0-1 score as a full reading.
const FULL_CONFIDENCE = 30;

/** Longest common subsequence, returning its length and where it falls in `heard`. */
function alignment(verse, heard) {
  const rows = verse.length + 1;
  const cols = heard.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      table[i * cols + j] =
        verse[i - 1] === heard[j - 1]
          ? table[(i - 1) * cols + j - 1] + 1
          : Math.max(table[(i - 1) * cols + j], table[i * cols + j - 1]);
    }
  }
  const matched = [];
  let i = verse.length;
  let j = heard.length;
  while (i > 0 && j > 0) {
    if (verse[i - 1] === heard[j - 1]) {
      matched.push(j - 1);
      i -= 1;
      j -= 1;
    } else if (table[(i - 1) * cols + j] >= table[i * cols + j - 1]) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  matched.reverse();
  return matched;
}

/** The most distinctive close-knit run of matched words: { weight, count, from, to }. */
function bestRun(matched, heard, idf) {
  let best = null;
  for (let a = 0; a < matched.length; a += 1) {
    let weight = 0;
    let rare = 0;
    const counted = new Set();
    for (let b = a; b < matched.length; b += 1) {
      const term = heard[matched[b]];
      if (!counted.has(term)) {
        counted.add(term);
        weight += idf[term];
        if (idf[term] >= RARE_IDF) rare += 1;
      }
      const count = b - a + 1;
      const compact = count / (matched[b] - matched[a] + 1);
      if (count < 4 || rare < 2 || compact < 0.6) continue;
      if (!best || weight * compact > best.weight) best = { weight: weight * compact, count, from: matched[a], to: matched[b] };
    }
  }
  return best;
}

/**
 * Returns the verses that what was heard is most likely reading, best first:
 * [{ bookNr, chapter, verse, score, coverage, fromWord, toWord }]. fromWord
 * and toWord are the first and last of the heard words (counted by spaces in
 * `text`) that matched. Several entries with almost the same score are
 * parallel passages (the same words in two books). `near` is the chapter
 * being read, if known ({ bookNr, chapter }).
 */
export function matchQuote(index, text, near = null) {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  const heard = [];
  const wordOf = [];
  words.forEach((word, position) => {
    for (const term of terms(word)) {
      heard.push(index.vocab.get(term) ?? -1);
      wordOf.push(position);
    }
  });
  const known = heard.filter((t) => t >= 0);
  if (known.length < (near ? 4 : MIN_HEARD_WORDS)) return [];

  const { scratch, idf, starts, postings } = index;
  const touched = [];
  for (const t of new Set(known)) {
    if (idf[t] < RARE_IDF) continue;
    for (let p = starts[t]; p < starts[t + 1]; p += 1) {
      const v = postings[p];
      if (scratch[v] === 0) touched.push(v);
      scratch[v] += idf[t];
    }
  }

  const candidates = touched
    .filter((v) => scratch[v] >= MIN_CANDIDATE_SCORE)
    .sort((a, b) => scratch[b] - scratch[a])
    .slice(0, CANDIDATES);
  for (const v of touched) scratch[v] = 0;

  const results = [];
  const runs = [];
  for (const v of candidates) {
    const verse = index.tokens.subarray(index.offsets[v], index.offsets[v + 1]);
    const matched = alignment(verse, heard);
    const length = matched.length;
    if (length < 4) continue;
    const ref = { bookNr: index.refs[v * 3], chapter: index.refs[v * 3 + 1], verse: index.refs[v * 3 + 2] };
    const run = bestRun(matched, heard, idf);
    if (run) runs.push({ ref, run, size: verse.length });

    // Most of the verse, read more or less word for word.
    let rare = 0;
    for (const position of matched) if (idf[heard[position]] >= RARE_IDF) rare += 1;
    const compact = length / (matched[length - 1] - matched[0] + 1);
    const coverage = length / verse.length;
    if (length < 5 || known.length < MIN_HEARD_WORDS || rare < 2 || compact < 0.6) continue;
    if (!(coverage >= 0.6 || (length >= 10 && coverage >= 0.4))) continue;
    results.push({
      ...ref,
      score: Math.min(1, coverage) * compact,
      coverage: Math.min(1, coverage),
      fromWord: wordOf[matched[0]],
      toWord: wordOf[matched[length - 1]],
    });
  }

  // Part of a verse, recognised by how distinctive its words are.
  const neighbours = (p, q) => p.bookNr === q.bookNr && p.chapter === q.chapter && Math.abs(p.verse - q.verse) <= 1;
  runs.sort((p, q) => q.run.weight - p.run.weight);
  for (const { ref, run, size } of runs) {
    const rival = runs.find((other) => !neighbours(other.ref, ref));
    const lead = run.weight - (rival ? rival.run.weight : 0);
    const nearby = near && near.bookNr === ref.bookNr && near.chapter === ref.chapter;
    const accepted =
      run.weight >= VERY_DISTINCTIVE ||
      (run.weight >= DISTINCTIVE && lead >= CLEAR_LEAD) ||
      (nearby && run.weight >= DISTINCTIVE_NEARBY && lead >= 0);
    if (!accepted) continue;
    results.push({
      ...ref,
      score: Math.min(0.95, run.weight / FULL_CONFIDENCE),
      coverage: Math.min(1, run.count / size),
      fromWord: wordOf[run.from],
      toWord: wordOf[run.to],
    });
  }

  results.sort((a, b) => b.score - a.score);
  // The index may hold several versions: keep each verse once, at its best score.
  const seen = new Set();
  const unique = results.filter((result) => {
    const key = `${result.bookNr}.${result.chapter}.${result.verse}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!unique.length) return [];
  const best = unique[0].score;
  return unique.filter((result) => result.score >= best - 0.05).slice(0, 4);
}
