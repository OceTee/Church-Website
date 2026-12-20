import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Mic, MicOff, MonitorUp, Settings2, FlaskConical } from "lucide-react";
import Header from "../components/Header";
import AudioLevel from "../components/scripture/AudioLevel";
import SuggestionList from "../components/scripture/SuggestionList";
import OnScreenPanel from "../components/scripture/OnScreenPanel";
import VersePicker from "../components/scripture/VersePicker";
import { cardClass, inputClass, labelClass, sectionTitleClass } from "../components/admin/fieldStyles";
import { effectiveRecogniser, engine, RECOGNISERS, SPEECH_LANGUAGES } from "../lib/scripture/engine";
import { presenter } from "../lib/scripture/presenter";
import { clearScreen, openDisplayWindow, showRef } from "../lib/scripture/actions";
import { loadServerVersions, useServerVersions } from "../lib/scripture/serverVersions";
import { TRANSLATIONS } from "../lib/scripture/bibleSource";

const STATUS = {
  off: { text: "Not listening", dot: "bg-gray-300" },
  loading: { text: "Getting ready", dot: "bg-amber-400" },
  listening: { text: "Listening", dot: "bg-emerald-500" },
  reconnecting: { text: "Reconnecting", dot: "bg-amber-400" },
  error: { text: "Stopped", dot: "bg-red-500" },
};

const QUOTE_STATUS = {
  off: "Off",
  loading: "Getting ready (downloading the Bible)…",
  ready: "On",
  error: "Unavailable",
};

// The publishers of the copyrighted versions, linked from their credit lines.
const COPYRIGHT_LINKS = {
  nlt: "https://www.tyndale.com",
  niv: "https://www.biblica.com",
  msg: "https://www.navpress.com",
};

/** Keys only act when the operator is not typing in a field or pressing a button. */
function isTyping(target) {
  const tag = target?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable;
}

function handleKey(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
  const onButton = event.target?.tagName === "BUTTON";
  const [top] = engine.getSnapshot().suggestions;

  if (event.key === "Enter" && !onButton && top) {
    event.preventDefault();
    showRef(top.ref);
  } else if ((event.key === "Delete" || event.key === "Backspace") && top) {
    event.preventDefault();
    engine.dismiss(top.id);
  } else if (event.key === "ArrowRight" || event.key === "PageDown") {
    event.preventDefault();
    presenter.next();
  } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
    event.preventDefault();
    presenter.prev();
  } else if (event.key === "b" || event.key === "B") {
    presenter.toggleBlank();
  } else if (event.key === "Escape") {
    clearScreen();
  }
}

/**
 * The media team's page: listens to the service, suggests passages, and
 * controls the projector window. Nothing is shown without the operator.
 */
export default function ScriptureConsole() {
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const screen = useSyncExternalStore(presenter.subscribe, presenter.getSnapshot);
  const [pickerStart, setPickerStart] = useState({ ref: null, version: 0 });
  const [practiceText, setPracticeText] = useState("");
  const [popupBlocked, setPopupBlocked] = useState(false);
  const serverVersions = useServerVersions();

  useEffect(() => {
    loadServerVersions();
    presenter.attach();
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      engine.stop();
      presenter.detach();
    };
  }, []);

  const listening = state.status !== "off" && state.status !== "error";
  const recogniser = effectiveRecogniser(state.settings.recogniser);
  const status = STATUS[state.status] || STATUS.off;
  const { settings } = state;

  const changeSuggestion = (ref) => {
    setPickerStart((current) => ({ ref, version: current.version + 1 }));
    document.getElementById("scripture-picker")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const openProjector = () => {
    setPopupBlocked(!openDisplayWindow());
  };

  const practise = (event) => {
    event.preventDefault();
    if (!practiceText.trim()) return;
    engine.practice(practiceText);
    setPracticeText("");
  };

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pb-16 pt-28 sm:px-6 sm:pb-20 sm:pt-32">
      <div className="flex w-full max-w-6xl flex-col gap-6">
        <Link to="/admin" className="flex items-center gap-1.5 self-start font-nunito text-sm text-[#65007f] hover:underline">
          <ArrowLeft size={16} aria-hidden="true" /> Back to the dashboard
        </Link>
        <Header
          main="Scripture Display"
          sub="Listens to the service and suggests Bible passages for the projector. Nothing appears on screen until you accept it."
        />

        {!state.supported && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 font-nunito text-sm text-amber-800">
            This browser can&apos;t do speech recognition. Use an up-to-date Chrome, Edge, Firefox or Brave to listen.
            You can still pick and show passages yourself below.
          </p>
        )}

        {/* Forced onto Google's recogniser in a browser that can't use it. */}
        {state.supported && state.browserProblem && recogniser === "browser" && (
          <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 font-nunito text-sm font-semibold text-red-800">
            {state.browserProblem} Or choose the built-in recogniser in the settings below.
          </p>
        )}

        {/* Listening and projector status */}
        <section className={`${cardClass} grid gap-6 lg:grid-cols-2`}>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {listening ? (
                <button
                  type="button"
                  onClick={() => engine.stop()}
                  className="flex min-h-12 items-center gap-2 rounded-full border-2 border-red-300 bg-red-50 px-6 font-nunito font-semibold text-red-700 transition hover:bg-red-100"
                >
                  <MicOff size={18} aria-hidden="true" /> Stop listening
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => engine.start()}
                  disabled={!state.supported}
                  className="flex min-h-12 items-center gap-2 rounded-full bg-[#65007f] px-6 font-nunito font-semibold text-white shadow-sm transition hover:bg-[#500066] disabled:opacity-50"
                >
                  <Mic size={18} aria-hidden="true" /> Start listening
                </button>
              )}
              <span className="flex items-center gap-2 font-nunito text-sm font-semibold text-gray-700" role="status">
                <span className={`h-3 w-3 rounded-full ${status.dot} ${state.hearing && listening ? "animate-pulse" : ""}`} aria-hidden="true" />
                {status.text}
                {state.hearing && listening && <span className="font-normal text-gray-500">· hearing speech</span>}
              </span>
            </div>
            <p className="font-nunito text-xs text-gray-500">
              Recogniser:{" "}
              <span className="font-semibold text-gray-700">
                {recogniser === "builtin" ? "built-in (runs on this computer)" : "Google's (in this browser)"}
              </span>
            </p>
            {state.message && <p className="font-nunito text-sm text-amber-800">{state.message}</p>}
            {listening && state.quiet && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 font-nunito text-sm text-amber-800">
                Nothing has been heard for over a minute. Check that the level bar below moves when someone speaks.
                If it does not, Chrome is listening to the wrong input: click the microphone icon at the right of the
                address bar (or open chrome://settings/content/microphone) and choose the mixer, then press Stop and Start.
              </p>
            )}
            {listening && <AudioLevel />}
            {listening && (
              <p className="font-nunito text-xs text-gray-500">
                Phrases understood so far: <span className="font-semibold text-gray-700">{state.phrasesHeard}</span>
              </p>
            )}
            <label className="flex items-center gap-2 font-nunito text-sm text-gray-700">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#65007f]"
                checked={settings.showHeard}
                onChange={(event) => engine.updateSettings({ showHeard: event.target.checked })}
              />
              Show what it hears (for checking the set-up)
            </label>
            {settings.showHeard && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50 p-3 font-nunito text-sm leading-relaxed text-gray-700" aria-live="off">
                {state.heardLines.length === 0 && !state.heardInterim ? (
                  <p className="italic text-gray-500">{listening ? "Nothing heard yet." : "Press Start listening."}</p>
                ) : (
                  <>
                    {state.heardLines.map((line, position) => (
                      <p key={`${state.phrasesHeard}-${position}`}>{line}</p>
                    ))}
                    {state.heardInterim && <p className="text-gray-500">{state.heardInterim}…</p>}
                  </>
                )}
                {state.recogniserNote && <p className="mt-2 text-xs text-gray-500">{state.recogniserNote}</p>}
              </div>
            )}
            <p className="font-nunito text-xs text-gray-500">
              Verses read aloud (without a reference):{" "}
              <span className="font-semibold text-gray-700">{settings.quoteMode ? QUOTE_STATUS[state.quote] : "Off"}</span>
            </p>
            {state.quoteMessage && <p className="font-nunito text-xs text-amber-700">{state.quoteMessage}</p>}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openProjector}
                className="flex min-h-12 items-center gap-2 rounded-full border-2 border-[#65007f] px-6 font-nunito font-semibold text-[#65007f] transition hover:bg-[#65007f] hover:text-white"
              >
                <MonitorUp size={18} aria-hidden="true" />
                {screen.displayConnected ? "Bring projector window forward" : "Open projector window"}
              </button>
              <span className="flex items-center gap-2 font-nunito text-sm font-semibold text-gray-700">
                <span
                  className={`h-3 w-3 rounded-full ${screen.displayConnected ? "bg-emerald-500" : "bg-gray-300"}`}
                  aria-hidden="true"
                />
                {screen.displayConnected ? "Projector connected" : "Projector not open"}
              </span>
            </div>
            {popupBlocked && (
              <p className="font-nunito text-sm text-amber-800">
                The browser blocked the new window. Allow pop-ups for this site, then press the button again.
              </p>
            )}
            <p className="font-nunito text-xs leading-relaxed text-gray-500">
              Drag the projector window onto the projector screen, then press <kbd className="rounded border px-1">F</kbd>{" "}
              in it (or double-click it) for full screen.
            </p>
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-5">
          <section className={`${cardClass} lg:col-span-3`}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-palatino text-2xl font-bold text-[#330040]">Suggestions</h2>
              {state.suggestions.length > 0 && (
                <button type="button" onClick={() => engine.clearSuggestions()} className="font-nunito text-sm text-gray-500 hover:underline">
                  Clear all
                </button>
              )}
            </div>
            <SuggestionList suggestions={state.suggestions} onChange={changeSuggestion} />
          </section>

          <div className="flex flex-col gap-6 lg:col-span-2">
            <section className={cardClass}>
              <h2 className={sectionTitleClass}>On screen</h2>
              <OnScreenPanel screen={screen} settings={settings} />
            </section>

            <section className={cardClass} id="scripture-picker">
              <h2 className={sectionTitleClass}>Choose a passage</h2>
              <VersePicker
                key={pickerStart.version}
                initial={pickerStart.ref}
                translation={settings.translation}
                alsoShow={settings.alsoShow}
              />
              {serverVersions.size > 0 && (
                <div className="mt-4 flex flex-col gap-1 font-nunito text-xs leading-relaxed text-gray-500">
                  {TRANSLATIONS.filter((item) => item.server && serverVersions.has(item.id)).map((item) => (
                    <p key={item.id}>
                      <span className="font-semibold">{item.short}:</span> {item.credit.replace(/\s*Via API\.Bible$/, "")}{" "}
                      <a href={COPYRIGHT_LINKS[item.id]} target="_blank" rel="noopener noreferrer" className="underline hover:text-[#65007f]">
                        Publisher
                      </a>
                    </p>
                  ))}
                  <p>
                    Text provided by{" "}
                    <a href="https://api.bible" target="_blank" rel="noopener noreferrer" className="underline hover:text-[#65007f]">
                      API.Bible
                    </a>
                    .
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>

        <section className={`${cardClass} font-nunito text-sm text-gray-600`}>
          <p className="mb-2 font-semibold text-gray-800">Keyboard</p>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            <li><kbd className="rounded border px-1">Enter</kbd> show the top suggestion</li>
            <li><kbd className="rounded border px-1">Delete</kbd> decline the top suggestion</li>
            <li><kbd className="rounded border px-1">→</kbd> / <kbd className="rounded border px-1">←</kbd> next / previous part</li>
            <li><kbd className="rounded border px-1">B</kbd> blank or unblank the screen</li>
            <li><kbd className="rounded border px-1">Esc</kbd> clear the screen</li>
            <li>Presentation clickers (Page Up / Page Down) also work</li>
          </ul>
        </section>

        <details className={cardClass}>
          <summary className="flex cursor-pointer items-center gap-2 font-nunito font-semibold text-gray-800">
            <Settings2 size={18} aria-hidden="true" /> Settings
          </summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="scripture-recogniser" className={labelClass}>Speech recogniser</label>
              <select
                id="scripture-recogniser"
                className={inputClass}
                value={settings.recogniser}
                onChange={(event) => engine.updateSettings({ recogniser: event.target.value })}
              >
                {RECOGNISERS.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
              <p className="mt-1 font-nunito text-xs text-gray-500">
                Automatic uses Google&apos;s in Chrome and Edge, and the built-in one in Brave, Chromium and Firefox.
              </p>
            </div>
            <div>
              <label htmlFor="scripture-lang" className={labelClass}>Speech language (Google&apos;s only)</label>
              <select
                id="scripture-lang"
                className={inputClass}
                value={settings.lang}
                disabled={recogniser === "builtin"}
                onChange={(event) => engine.updateSettings({ lang: event.target.value })}
              >
                {SPEECH_LANGUAGES.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </div>
            <label className="flex items-start gap-3 font-nunito text-sm text-gray-700 sm:col-span-2">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#65007f]"
                checked={settings.quoteMode}
                onChange={(event) => engine.updateSettings({ quoteMode: event.target.checked })}
              />
              <span>
                Also recognise verses read aloud without a reference (with Google&apos;s recogniser, or with the
                built-in one when the box below is ticked). This downloads the KJV and a modern version
                (BSB) once, a few megabytes, and runs in the background, so it works whichever version is on screen.
                Turn it off if the PC struggles.
              </span>
            </label>
            <label className="flex items-start gap-3 font-nunito text-sm text-gray-700 sm:col-span-2">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#65007f]"
                checked={settings.builtinWords}
                onChange={(event) => engine.updateSettings({ builtinWords: event.target.checked })}
              />
              <span>
                Built-in recogniser: also listen to every word, for verses read aloud. This needs a fast computer
                (it about triples the work) and switches itself off if the PC can&apos;t keep up. Spoken references
                work without it.
              </span>
            </label>
          </div>
        </details>

        <details className={cardClass}>
          <summary className="flex cursor-pointer items-center gap-2 font-nunito font-semibold text-gray-800">
            <FlaskConical size={18} aria-hidden="true" /> Practise without audio
          </summary>
          <form onSubmit={practise} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="scripture-practice" className={labelClass}>
                Type what the preacher might say
              </label>
              <input
                id="scripture-practice"
                className={inputClass}
                value={practiceText}
                onChange={(event) => setPracticeText(event.target.value)}
                placeholder="e.g. turn with me to Romans chapter eight verse twenty eight"
              />
            </div>
            <button
              type="submit"
              className="min-h-11 rounded-full border-2 border-[#65007f] px-5 font-nunito font-semibold text-[#65007f] transition hover:bg-[#65007f] hover:text-white"
            >
              Pretend I heard this
            </button>
          </form>
        </details>
      </div>
    </div>
  );
}
