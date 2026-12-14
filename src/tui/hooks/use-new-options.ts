import { useEffect, useEffectEvent, useState } from "react";
import type { SetupOption } from "../../config/setup.js";

/** Records that Home has named these options, so a later start does not name them again. Rejects when the config cannot be written. */
export type AnnounceOptions = (options: readonly SetupOption[]) => Promise<void>;

/**
 * The options an update turned on that Home names on one line for this run (`options`, decided at start). They are recorded once, right after the
 * first draw, beside whatever else runs; a failed write shows nothing and the line simply comes back at the next start. `seen` ends the line (a
 * Settings save: the user has now seen every option).
 */
export function useNewOptions(options: readonly SetupOption[], announce: AnnounceOptions | undefined): { shown: readonly SetupOption[]; seen: () => void } {
  const [shown, setShown] = useState(options);
  const record = useEffectEvent(() => {
    if (options.length > 0 && announce !== undefined) void announce(options).catch(() => undefined);
  });
  useEffect(() => { record(); }, []);
  return { shown, seen: () => { setShown([]); } };
}
