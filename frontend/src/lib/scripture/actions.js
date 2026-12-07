// What the operator's buttons do. Only these put anything on the projector.

import { engine, shownVersions } from "./engine.js";
import { presenter } from "./presenter.js";
import { getPassage, TRANSLATION_BY_ID } from "./bibleSource.js";
import { formatRef, validRef } from "./reference.js";

export const DISPLAY_PATH = "/admin/scripture/display";
const DISPLAY_WINDOW = "cac-scripture-display";

let latest = 0;

/**
 * Loads a passage in every chosen version and puts it on the projector, the
 * versions side by side. If the main version cannot be loaded the screen is
 * left alone; if only an extra version fails, the others are shown and the
 * operator is told.
 */
export async function showRef(rawRef) {
  const ref = validRef(rawRef);
  if (!ref) return;
  const request = ++latest;
  const label = formatRef(ref);
  const ids = shownVersions(engine.getSnapshot().settings);
  presenter.setLoading(label);

  const results = await Promise.allSettled(ids.map((id) => getPassage(id, ref)));
  if (request !== latest) return;

  const [main] = results;
  if (main.status !== "fulfilled") {
    presenter.setError(`Could not load ${label} (${main.reason?.message || "network error"}). The screen was left as it was.`);
    return;
  }

  const versions = [];
  const missing = [];
  results.forEach((result, position) => {
    if (result.status === "fulfilled") {
      const passage = result.value;
      versions.push({
        id: passage.translationId,
        short: passage.translation,
        label: passage.label,
        credit: passage.credit,
        verses: passage.verses,
      });
    } else {
      missing.push(TRANSLATION_BY_ID.get(ids[position])?.short || ids[position]);
    }
  });

  const notice = missing.length
    ? `${missing.join(" and ")} could not be loaded, so ${label} is showing without ${missing.length > 1 ? "them" : "it"}.`
    : "";
  presenter.show({ ref, label: versions[0].label, versions }, notice);
  engine.noteShown(ref);
}

export function clearScreen() {
  latest += 1;
  presenter.clear();
  engine.noteCleared();
}

/** Opens the projector window, or brings it forward if it is already open. */
export function openDisplayWindow() {
  const opened = window.open(DISPLAY_PATH, DISPLAY_WINDOW, "popup=yes,width=1024,height=640");
  opened?.focus();
  return Boolean(opened);
}
