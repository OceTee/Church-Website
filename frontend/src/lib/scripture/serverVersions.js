// Which copyrighted Bible versions the church's server can provide (the NLT,
// through API.Bible). They only appear in the version lists once the server
// says it is set up, so nobody picks a version that cannot load.

import { useSyncExternalStore } from "react";

let available = new Set();
let loading = null;
const listeners = new Set();

/** Asks the server once which versions it provides. Failures leave the list empty. */
export function loadServerVersions() {
  if (!loading) {
    loading = import("../api.js")
      .then(({ apiJson }) => apiJson("/bible/status"))
      .then((data) => {
        available = new Set(Object.entries(data?.versions || {}).filter(([, on]) => on).map(([id]) => id));
        for (const listener of listeners) listener();
      })
      .catch(() => {
        loading = null; // try again next time the console opens
      });
  }
  return loading;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => available;

/** The set of server-provided version ids that are ready ("nlt"). */
export function useServerVersions() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
