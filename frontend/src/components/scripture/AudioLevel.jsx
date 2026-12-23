import { useEffect, useRef, useState } from "react";
import { TOO_LOUD_ADVICE } from "../../lib/scripture/audioAdvice";
import { inputConstraints } from "../../lib/scripture/builtinSpeech";

// The meter is checked every 80 ms; over each ~3 seconds, if the signal sits
// at the very top most of the time it is distorting (with either recogniser).
const CHECK_TICKS = 40;
const HOT_PEAK = 126; // of 128
const HOT_SHARE = 0.5;
const CALM_SHARE = 0.1;

/**
 * Shows which input the browser is listening to and how loud it is, so the
 * media team can see the mixer feed is arriving. Speech recognition uses the
 * same default input, so this is also a check that it hears the right thing.
 */
export default function AudioLevel({ inputId = "" }) {
  const barRef = useRef(null);
  const [label, setLabel] = useState("");
  const [problem, setProblem] = useState("");
  const [tooLoud, setTooLoud] = useState(false);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) return undefined;

    let active = true;
    let stream = null;
    let context = null;
    let frame = 0;

    media
      .getUserMedia(inputConstraints(inputId))
      .then((granted) => {
        if (!active) {
          granted.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = granted;
        setLabel(granted.getAudioTracks()[0]?.label || "Default input");

        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(granted).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        let last = 0;
        let ticks = 0;
        let hotTicks = 0;

        const tick = (time) => {
          frame = requestAnimationFrame(tick);
          if (time - last < 80) return;
          last = time;
          analyser.getByteTimeDomainData(samples);
          let peak = 0;
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
          if (barRef.current) barRef.current.style.width = `${Math.min(100, Math.round(peak))}%`;
          ticks += 1;
          if (peak >= HOT_PEAK) hotTicks += 1;
          if (ticks >= CHECK_TICKS) {
            const share = hotTicks / ticks;
            if (share > HOT_SHARE) setTooLoud(true);
            else if (share < CALM_SHARE) setTooLoud(false);
            ticks = 0;
            hotTicks = 0;
          }
        };
        frame = requestAnimationFrame(tick);
      })
      .catch(() => {
        if (active) setProblem("The input level can't be shown because microphone access was refused.");
      });

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      context?.close();
    };
  }, [inputId]);

  if (problem) return <p className="font-nunito text-xs text-amber-700">{problem}</p>;

  return (
    <div className="flex flex-col gap-1">
      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200" aria-hidden="true">
        <div
          ref={barRef}
          className={`h-full w-0 rounded-full transition-[width] duration-75 ${tooLoud ? "bg-red-500" : "bg-emerald-500"}`}
        />
      </div>
      <p className="font-nunito text-xs text-gray-500">
        Input: <span className="font-semibold text-gray-700">{label || "starting…"}</span>
      </p>
      {tooLoud && (
        <p className="rounded-lg bg-red-50 px-3 py-2 font-nunito text-sm text-red-800" role="alert">
          {TOO_LOUD_ADVICE}
        </p>
      )}
    </div>
  );
}
