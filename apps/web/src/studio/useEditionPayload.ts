import { useEffect, useState } from "react";
import type { EditionPayload } from "./payload";

/**
 * Fetches an edition's Studio data. `payload` is `null` until the requested edition's data has
 * arrived, so a previous edition's data is never used for a scenario that names another edition.
 */
export function useEditionPayload(dataBase: string, edition: string) {
  const [loaded, setLoaded] = useState<EditionPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    fetch(`${dataBase}${edition}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<EditionPayload>;
      })
      .then((data) => !cancelled && setLoaded(data))
      .catch((error: unknown) => !cancelled && setLoadError(String(error)));
    return () => {
      cancelled = true;
    };
  }, [dataBase, edition]);

  // Until the new edition's data arrives, the previous edition's must not be used: the scenario
  // already names the new edition (its stages, picks and teams).
  const payload = loaded?.edition.slug === edition ? loaded : null;
  return { payload, loadError };
}
