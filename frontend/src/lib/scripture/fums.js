// API.Bible's fair-use counter (FUMS). Their terms require every website that
// shows their copyrighted text (the NLT) to report each time it is shown. The
// report is a plain request carrying the token that came with the text; it
// holds no personal data (the ids below are random and identify nothing).

const ENDPOINT = "https://fums.api.bible/f3";
const DEVICE_KEY = "cac-fums-device";

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return "unknown";
  }
}

let sessionId = null;

/** Reports one view of API.Bible text. Never throws. */
export function reportFumsView(token) {
  if (!token || typeof window === "undefined") return;
  try {
    sessionId ||= randomId();
    const params = new URLSearchParams({ t: token, dId: deviceId(), sId: sessionId });
    fetch(`${ENDPOINT}?${params}`, { mode: "no-cors", keepalive: true }).catch(() => {});
  } catch {
    // Reporting must never get in the way of showing the passage.
  }
}
