import { useEffect, useState } from "react";
import { engine } from "../../lib/scripture/engine";
import { inputClass, labelClass } from "../admin/fieldStyles";

/**
 * Chooses which sound input the built-in recogniser listens to (the mixer's
 * cable, not the laptop's own microphone). Browsers only give the inputs'
 * names once the microphone has been allowed, so the list appears after the
 * first Start.
 */
export default function InputPicker({ inputId }) {
  const [inputs, setInputs] = useState([]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return undefined;
    let active = true;
    const refresh = () =>
      media
        .enumerateDevices()
        .then((devices) => {
          if (!active) return;
          setInputs(devices.filter((item) => item.kind === "audioinput" && item.label && item.deviceId !== "default"));
        })
        .catch(() => {});
    refresh();
    // Allowing the microphone does not announce itself, so look again when
    // the engine's state changes, and when a cable is plugged in.
    let lastStatus = engine.getSnapshot().status;
    const unsubscribe = engine.subscribe(() => {
      if (engine.getSnapshot().status !== lastStatus) {
        lastStatus = engine.getSnapshot().status;
        refresh();
      }
    });
    media.addEventListener?.("devicechange", refresh);
    return () => {
      active = false;
      unsubscribe();
      media.removeEventListener?.("devicechange", refresh);
    };
  }, []);

  if (inputs.length < 2 && !inputId) return null;
  const missing = inputId && !inputs.some((item) => item.deviceId === inputId);

  return (
    <div>
      <label htmlFor="scripture-input" className={labelClass}>
        Sound input
      </label>
      <select
        id="scripture-input"
        className={inputClass}
        value={inputId}
        onChange={(event) => engine.updateSettings({ inputId: event.target.value })}
      >
        <option value="">The computer&apos;s default input</option>
        {missing && <option value={inputId}>The input chosen before (not found)</option>}
        {inputs.map((item) => (
          <option key={item.deviceId} value={item.deviceId}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  );
}
