import { ChevronLeft, ChevronRight, EyeOff, Eye, MonitorX, Loader2, Languages } from "lucide-react";
import { presenter, slideColumns } from "../../lib/scripture/presenter";
import { clearScreen, showRef } from "../../lib/scripture/actions";
import { shownVersions } from "../../lib/scripture/engine";
import { TRANSLATION_BY_ID } from "../../lib/scripture/bibleSource";
import { formatRef } from "../../lib/scripture/reference";

const controlClass =
  "flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 font-nunito text-sm text-gray-700 transition hover:bg-gray-50 disabled:opacity-40";

function shorts(ids) {
  return ids.map((id) => TRANSLATION_BY_ID.get(id)?.short || id).join(" + ");
}

/** A small copy of the projector, with the controls for it. */
export default function OnScreenPanel({ screen, settings }) {
  const { passage, slides, index, blank, loading, error } = screen;
  const columns = passage && slides[index] ? slideColumns(passage, slides[index]) : null;

  // Offer to redo what is on screen when the chosen versions have changed.
  const chosenIds = shownVersions(settings);
  const shownIds = passage ? passage.versions.map((version) => version.id) : [];
  const versionsChanged = passage && chosenIds.join("+") !== shownIds.join("+");

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex aspect-video flex-col overflow-hidden rounded-xl bg-black p-3 text-white shadow-inner">
        {columns && !blank ? (
          <>
            <div
              className="grid min-h-0 flex-1 gap-3 overflow-hidden font-palatino text-[0.65rem] leading-snug sm:text-[0.7rem]"
              style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
            >
              {columns.map((column) => (
                <div key={column.id} className="flex min-h-0 flex-col overflow-hidden text-center">
                  {columns.length > 1 && (
                    <p className="mb-1 font-nunito text-[0.6rem] font-bold text-[#ffd700]">{column.short}</p>
                  )}
                  <p className="line-clamp-6 flex-1">
                    {column.verses.map((verse) => (
                      <span key={verse.verse}>
                        <sup className="mr-0.5 text-[0.6em] text-[#ffd700]/80">
                          {verse.through ? `${verse.verse}–${verse.through}` : verse.verse}
                        </sup>
                        {verse.text}{" "}
                      </span>
                    ))}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-center font-nunito text-xs font-semibold tracking-wide text-[#ffd700]">
              {formatRef(passage.ref)} · {shorts(shownIds)}
              {slides.length > 1 && ` · ${index + 1}/${slides.length}`}
            </p>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center font-nunito text-xs text-white/40">
            {blank ? `Blanked: ${formatRef(passage.ref)}` : "Screen is empty"}
          </div>
        )}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/70 font-nunito text-sm">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading {loading}…
          </div>
        )}
      </div>

      {error && <p className="rounded-lg bg-amber-50 px-3 py-2 font-nunito text-sm text-amber-800">{error}</p>}

      {versionsChanged && (
        <button
          type="button"
          onClick={() => showRef(passage.ref)}
          className="flex min-h-10 items-center justify-center gap-2 rounded-full border border-[#65007f]/40 bg-[#65007f]/5 px-4 font-nunito text-sm font-semibold text-[#65007f] transition hover:bg-[#65007f]/10"
        >
          <Languages size={16} aria-hidden="true" />
          Show {formatRef(passage.ref)} in {shorts(chosenIds)} instead
        </button>
      )}

      <div className="grid grid-cols-4 gap-2">
        <button type="button" className={controlClass} onClick={() => presenter.prev()} disabled={!passage || index === 0} title="Previous part (←)">
          <ChevronLeft size={16} aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          className={controlClass}
          onClick={() => presenter.next()}
          disabled={!passage || index >= slides.length - 1}
          title="Next part (→)"
        >
          Next <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button type="button" className={controlClass} onClick={() => presenter.toggleBlank()} disabled={!passage} title="Blank the screen (B)">
          {blank ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
          {blank ? "Unblank" : "Blank"}
        </button>
        <button type="button" className={controlClass} onClick={clearScreen} disabled={!passage} title="Clear the screen (Esc)">
          <MonitorX size={16} aria-hidden="true" /> Clear
        </button>
      </div>
    </div>
  );
}
