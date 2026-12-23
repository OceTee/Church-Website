import { Check, CheckCheck, MessageSquareQuote, Pencil, X } from "lucide-react";
import { engine } from "../../lib/scripture/engine";
import { showRef } from "../../lib/scripture/actions";

const SOURCE_LABEL = {
  reference: "Reference said",
  "follow-up": "Follow-up verse",
  chapter: "Chapter named, no verse yet",
  words: "Heard the words",
};

function timeOf(at) {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Detected passages waiting for the operator. Nothing reaches the projector
 * until Show (or Enter, for the top one) is pressed.
 */
export default function SuggestionList({ suggestions, onChange }) {
  if (!suggestions.length) {
    return (
      <p className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center font-nunito text-sm text-gray-500">
        Nothing yet. Passages the preacher mentions or reads will appear here for you to accept or decline.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {suggestions.map((item, position) => {
        const top = position === 0;
        return (
          <li
            key={item.id}
            className={`rounded-xl border p-4 transition ${
              top ? "border-[#65007f]/40 bg-[#65007f]/[0.04] shadow-sm" : "border-gray-200 bg-white"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-palatino text-xl font-bold text-[#330040]">{item.label}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 font-nunito text-xs">
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-700">
                    {SOURCE_LABEL[item.source]}
                  </span>
                  {item.source === "words" && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-semibold ${
                        item.strong ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {item.strong ? "Strong match" : "Possible match"}
                    </span>
                  )}
                  {item.confirmed && (
                    <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                      <CheckCheck size={12} aria-hidden="true" /> Reference and words agree
                    </span>
                  )}
                  <span className="text-gray-400">{timeOf(item.at)}</span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => showRef(item.ref)}
                  className="flex min-h-10 items-center gap-1.5 rounded-full bg-[#65007f] px-4 font-nunito text-sm font-semibold text-white transition hover:bg-[#500066]"
                >
                  <Check size={16} aria-hidden="true" />
                  Show{top && <kbd className="ml-1 rounded bg-white/20 px-1 text-[0.7rem]">Enter</kbd>}
                </button>
                <button
                  type="button"
                  onClick={() => onChange(item.ref)}
                  className="flex min-h-10 items-center gap-1.5 rounded-full border border-gray-300 px-3 font-nunito text-sm text-gray-700 transition hover:bg-gray-50"
                  title="Choose a different passage"
                >
                  <Pencil size={15} aria-hidden="true" />
                  Change
                </button>
                <button
                  type="button"
                  onClick={() => engine.dismiss(item.id)}
                  className="flex min-h-10 items-center rounded-full border border-red-200 bg-red-50 px-3 text-red-600 transition hover:bg-red-100"
                  aria-label={`Decline ${item.label}`}
                  title={top ? "Decline (Delete)" : "Decline"}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>

            {item.preview && <p className="mt-3 font-palatino text-base leading-relaxed text-gray-800">{item.preview}</p>}
            {item.previewError && <p className="mt-3 font-nunito text-sm text-amber-700">{item.previewError}</p>}
            {!item.preview && !item.previewError && (
              <p className="mt-3 font-nunito text-sm text-gray-400">Loading the text…</p>
            )}

            {item.heard && (
              <p className="mt-2 flex items-start gap-1.5 font-nunito text-xs italic text-gray-500">
                <MessageSquareQuote size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Heard: “{item.heard}”</span>
              </p>
            )}

            {item.alternatives.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 font-nunito text-sm">
                <span className="text-gray-500">Or did they mean:</span>
                {item.alternatives.map((alt) => (
                  <button
                    key={alt.label}
                    type="button"
                    onClick={() => showRef(alt.ref)}
                    className="rounded-full border border-[#65007f]/30 px-3 py-1 text-[#65007f] transition hover:bg-[#65007f]/5"
                  >
                    {alt.label}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
