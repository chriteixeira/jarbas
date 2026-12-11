import { Text } from "ink";
import { segmentColor } from "../lib/limits.js";
import type { LimitSegment } from "../lib/limits.js";

/**
 * The pieces of a usage limit line, each in its own colour: a share in its level's colour (the percent is written), a failed refresh in red (its words
 * say it), a dim piece dim, the rest plain. Drawn inside the caller's line, which cuts it to the width.
 */
export function LimitSegments({ segments }: { segments: readonly LimitSegment[] }) {
  return segments.map((segment, index) => <Text key={index} color={segmentColor(segment)} dimColor={segment.dim === true}>{segment.text}</Text>);
}
