import { useState } from "react";
import { BookOpen } from "lucide-react";
import { BOOKS } from "../../lib/scripture/books";
import { BOOK_BY_NR, formatRef, parseScripture } from "../../lib/scripture/reference";
import { showRef } from "../../lib/scripture/actions";
import { engine } from "../../lib/scripture/engine";
import { TRANSLATIONS } from "../../lib/scripture/bibleSource";
import { useServerVersions } from "../../lib/scripture/serverVersions";
import { inputClass, labelClass } from "../admin/fieldStyles";

const GROUPS = [...new Set(TRANSLATIONS.map((item) => item.group))];

const selectClass = `${inputClass} min-h-11`;

function range(from, to) {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}

/**
 * The operator's own choice of passage: typed ("rom 8 28-30", "jn 3 16") or
 * picked from the lists. Opened pre-filled when a suggestion is changed; the
 * parent remounts it (with a new key) to load a new starting passage.
 */
function VersionOptions({ exclude = [] }) {
  // Copyrighted versions (NLT) only once the church's server can provide them.
  const serverVersions = useServerVersions();
  const listed = (item) => !exclude.includes(item.id) && (!item.server || serverVersions.has(item.id));
  return GROUPS.map((group) => (
    <optgroup key={group} label={group}>
      {TRANSLATIONS.filter((item) => item.group === group && listed(item)).map((item) => (
        <option key={item.id} value={item.id}>
          {item.short} · {item.label}
        </option>
      ))}
    </optgroup>
  ));
}

export default function VersePicker({ initial, translation, alsoShow = [] }) {
  const setExtra = (slot, id) => {
    const next = [...alsoShow];
    next[slot] = id;
    engine.updateSettings({ alsoShow: next.filter(Boolean) });
  };
  const [typed, setTyped] = useState("");
  const [pick, setPick] = useState(() => ({
    bookNr: initial?.bookNr || 43,
    chapter: initial?.chapter || 1,
    verse: initial?.verse || 1,
    verseEnd: initial?.verseEnd || initial?.verse || 1,
  }));

  const book = BOOK_BY_NR.get(pick.bookNr);
  const verseCount = book.verses[pick.chapter - 1];

  const parsed = typed.trim() ? parseScripture(typed, { typed: true })[0] : null;
  const typedRef = parsed?.kind === "ref" ? parsed : null;
  const typedChapter = parsed?.kind === "chapter" ? parsed : null;

  const submitTyped = (event) => {
    event.preventDefault();
    if (typedRef) {
      showRef(typedRef);
      setPick({ bookNr: typedRef.bookNr, chapter: typedRef.chapter, verse: typedRef.verse, verseEnd: typedRef.verseEnd });
      setTyped("");
    } else if (typedChapter) {
      setPick({ bookNr: typedChapter.bookNr, chapter: typedChapter.chapter, verse: 1, verseEnd: 1 });
      setTyped("");
    }
  };

  let hint = "Type a book, chapter and verse, for example jn 3 16 or Romans 8:28-30.";
  if (typedRef) hint = `Press Enter to show ${formatRef(typedRef)}.`;
  else if (typedChapter) hint = `${formatRef(typedChapter)}: add a verse number, or press Enter to pick it below.`;
  else if (typed.trim()) hint = "Not a reference yet.";

  return (
    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor="scripture-version" className={labelClass}>
          Bible version
        </label>
        <select
          id="scripture-version"
          className={selectClass}
          value={translation}
          onChange={(event) => engine.updateSettings({ translation: event.target.value })}
        >
          <VersionOptions />
        </select>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((slot) => {
          // The third version only becomes available once a second is chosen.
          if (slot === 1 && !alsoShow[0]) return null;
          const others = [translation, ...alsoShow.filter((_, i) => i !== slot)];
          return (
            <div key={slot}>
              <label htmlFor={`scripture-also-${slot}`} className={labelClass}>
                {slot === 0 ? "Also show beside it" : "And a third version"}
              </label>
              <select
                id={`scripture-also-${slot}`}
                className={selectClass}
                value={alsoShow[slot] || ""}
                onChange={(event) => setExtra(slot, event.target.value)}
              >
                <option value="">None</option>
                <VersionOptions exclude={others} />
              </select>
            </div>
          );
        })}
      </div>
      <p className="-mt-2 font-nunito text-xs text-gray-500">
        Used for everything you show from now on; extra versions appear side by side on the projector. NIV, NLT, MSG,
        NKJV and ESV are copyrighted, so they can&apos;t be offered for free.
      </p>

      <form onSubmit={submitTyped}>
        <label htmlFor="scripture-typed" className={labelClass}>
          Type a reference
        </label>
        <input
          id="scripture-typed"
          className={inputClass}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="e.g. rom 8 28-30"
          autoComplete="off"
          spellCheck={false}
        />
        <p className={`mt-1 font-nunito text-xs ${typedRef ? "font-semibold text-[#65007f]" : "text-gray-500"}`}>{hint}</p>
      </form>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="scripture-book" className={labelClass}>Book</label>
          <select
            id="scripture-book"
            className={selectClass}
            value={pick.bookNr}
            onChange={(event) => setPick({ bookNr: Number(event.target.value), chapter: 1, verse: 1, verseEnd: 1 })}
          >
            {BOOKS.map((item) => (
              <option key={item.nr} value={item.nr}>{item.name}</option>
            ))}
          </select>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="scripture-chapter" className={labelClass}>Chapter</label>
          <select
            id="scripture-chapter"
            className={selectClass}
            value={pick.chapter}
            onChange={(event) => setPick({ ...pick, chapter: Number(event.target.value), verse: 1, verseEnd: 1 })}
          >
            {range(1, book.verses.length).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="scripture-verse" className={labelClass}>Verse</label>
          <select
            id="scripture-verse"
            className={selectClass}
            value={pick.verse}
            onChange={(event) => {
              const verse = Number(event.target.value);
              setPick({ ...pick, verse, verseEnd: Math.max(verse, pick.verseEnd) });
            }}
          >
            {range(1, verseCount).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="scripture-verse-end" className={labelClass}>To</label>
          <select
            id="scripture-verse-end"
            className={selectClass}
            value={pick.verseEnd}
            onChange={(event) => setPick({ ...pick, verseEnd: Number(event.target.value) })}
          >
            {range(pick.verse, verseCount).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
      </div>

      <button
        type="button"
        onClick={() => showRef(pick)}
        className="flex min-h-11 items-center justify-center gap-2 self-start rounded-full bg-[#65007f] px-6 font-nunito font-semibold text-white transition hover:bg-[#500066]"
      >
        <BookOpen size={18} aria-hidden="true" />
        Show {formatRef(pick)}
      </button>
    </div>
  );
}
