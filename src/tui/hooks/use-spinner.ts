import { useEffect, useState } from "react";

/** The frames of the spinner, drawn one after another. */
export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;
/** How long each frame shows. */
export const SPINNER_INTERVAL_MS = 80;

/**
 * The spinner's frame. It turns only while `active`: the one interval starts when it becomes active and is cleared when it stops or the component
 * unmounts, so nothing ticks while nothing runs. The state changes only in the interval's callback, never in the effect itself.
 */
export function useSpinner(active: boolean): string {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => { setFrame((current) => (current + 1) % SPINNER_FRAMES.length); }, SPINNER_INTERVAL_MS);
    return () => { clearInterval(timer); };
  }, [active]);
  return SPINNER_FRAMES[frame] ?? SPINNER_FRAMES[0];
}
