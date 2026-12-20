import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CHANNEL_NAME } from "../lib/scripture/presenter";

const KEYS = {
  ArrowRight: "next",
  PageDown: "next",
  ArrowLeft: "prev",
  PageUp: "prev",
  b: "blank",
  B: "blank",
};

/**
 * Finds the largest font size at which the passage fits the screen. With
 * several versions side by side they share one size, set by whichever needs
 * the most room, so the columns line up.
 */
function fitText(box, text) {
  if (!box || !text) return;
  const fits = () =>
    text.offsetHeight <= box.clientHeight &&
    [...text.children].every((child) => child.scrollWidth <= child.clientWidth + 1);
  let low = 14;
  let high = 140;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    text.style.fontSize = `${middle}px`;
    if (fits()) low = middle;
    else high = middle;
  }
  text.style.fontSize = `${low}px`;
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function Verses({ verses }) {
  return verses.map((verse) => (
    <span key={verse.verse}>
      <sup className="mr-[0.15em] align-[0.6em] text-[0.45em] text-[#ffd700]/80">
        {verse.through ? `${verse.verse}–${verse.through}` : verse.verse}
      </sup>
      {verse.text}{" "}
    </span>
  ));
}

const fade = { animation: "fade-in 280ms ease-out both" };

/**
 * The projector window: a black screen showing whatever the operator's page
 * sends, in one version or several side by side. It has no controls of its
 * own beyond full screen; the arrow keys and B are passed back to the
 * operator's page if this window has focus.
 */
export default function ScriptureDisplay() {
  const [slide, setSlide] = useState(null);
  const [linked, setLinked] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const boxRef = useRef(null);
  const textRef = useRef(null);

  useEffect(() => {
    document.title = "Scripture display";
    if (typeof BroadcastChannel === "undefined") return undefined;

    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === "state") {
        setSlide(message.slide);
        setLinked(true);
      } else if (message.type === "console-ready") {
        channel.postMessage({ type: "hello" });
      }
    };
    channel.postMessage({ type: "hello" });
    const ping = setInterval(() => channel.postMessage({ type: "ping" }), 3000);

    const onKey = (event) => {
      if (event.key === "f" || event.key === "F") {
        toggleFullscreen();
      } else if (KEYS[event.key]) {
        event.preventDefault();
        channel.postMessage({ type: "key", key: KEYS[event.key] });
      }
    };
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreen);

    return () => {
      clearInterval(ping);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFullscreen);
      channel.close();
    };
  }, []);

  useLayoutEffect(() => {
    fitText(boxRef.current, textRef.current);
  }, [slide]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => fitText(boxRef.current, textRef.current));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const columns = slide?.columns || [];
  const several = columns.length > 1;
  const credits = [...new Set(columns.map((column) => column.credit).filter(Boolean))];

  return (
    <div
      className={`fixed inset-0 flex select-none flex-col bg-black text-white ${fullscreen ? "cursor-none" : ""}`}
      onDoubleClick={toggleFullscreen}
    >
      <div className={`flex min-h-0 flex-1 flex-col pb-[4vh] pt-[6vh] ${several ? "px-[3vw]" : "px-[6vw]"}`}>
        <div ref={boxRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          {slide && !several && (
            <div key={slide.id} ref={textRef} className="w-full text-center font-palatino leading-[1.3]" style={fade}>
              <p>
                <Verses verses={columns[0].verses} />
              </p>
            </div>
          )}
          {slide && several && (
            <div
              key={slide.id}
              ref={textRef}
              className="grid w-full items-start font-palatino leading-[1.3]"
              style={{ ...fade, gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
            >
              {columns.map((column, position) => (
                <div
                  key={column.id}
                  className={`px-[1.2vw] text-center ${position > 0 ? "border-l border-white/15" : ""}`}
                >
                  <p className="mb-[0.5em] font-nunito text-[0.42em] font-bold tracking-wide text-[#ffd700]">
                    {column.label}
                    <span className="ml-[0.5em] text-[#ffd700]/60">{column.short}</span>
                  </p>
                  <p>
                    <Verses verses={column.verses} />
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {slide && !several && (
          <p
            key={`${slide.id}-label`}
            className="mt-[3vh] text-center font-nunito text-[clamp(1rem,3.2vh,2.6rem)] font-bold tracking-wide text-[#ffd700]"
            style={fade}
          >
            {columns[0].label}
            <span className="ml-[0.6em] font-semibold text-[#ffd700]/60">{columns[0].short}</span>
            {slide.parts > 1 && <span className="ml-[0.6em] font-semibold text-white/40">{slide.part}/{slide.parts}</span>}
          </p>
        )}
        {slide && several && slide.parts > 1 && (
          <p className="mt-[2vh] text-center font-nunito text-[clamp(0.9rem,2.4vh,2rem)] font-semibold text-white/40">
            {slide.part}/{slide.parts}
          </p>
        )}
        {slide && credits.length > 0 && (
          <p className="mt-[0.8vh] text-center font-nunito text-[clamp(0.6rem,1.4vh,1rem)] text-white/35">
            {credits.join(" · ")}
          </p>
        )}
      </div>

      {!fullscreen && (
        <div className="pointer-events-none absolute right-3 top-3 max-w-xs rounded-lg bg-white/10 px-3 py-2 font-nunito text-xs text-white/80">
          <p className="font-semibold">{linked ? "Connected to the operator page." : "Waiting for the operator page…"}</p>
          <p className="mt-1 text-white/60">
            Move this window to the projector, then press F or double-click for full screen. This note disappears in full screen.
          </p>
        </div>
      )}
    </div>
  );
}
