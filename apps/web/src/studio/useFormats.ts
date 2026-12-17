import { useEffect, useState } from "react";
import type { FormatsIndex } from "./alternatives";

/**
 * Fetches every edition's format (`/simulate/formats.json`) once `wanted`: when the format
 * options are opened, or a scenario names another format. Kept once loaded.
 */
export function useFormats(url: string, wanted: boolean) {
  const [index, setIndex] = useState<FormatsIndex | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wanted || index) return;
    let cancelled = false;
    setError(null);
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FormatsIndex>;
      })
      .then((data) => !cancelled && setIndex(data))
      .catch((reason: unknown) => !cancelled && setError(String(reason)));
    return () => {
      cancelled = true;
    };
  }, [url, wanted, index]);

  return { index, error };
}
