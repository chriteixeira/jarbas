import { Text } from "ink";
import { ART_GAP, TITLE_ART_ROW, titleLines } from "./home-lines.js";
import { INDENT } from "./indent.js";
import { HOME_ART } from "./terminal-art.js";

/**
 * The header of Home, and of the Setup screen on the first start: the mountain art with `Mirante <version>` and the tagline drawn beside it
 * (`ART_HEIGHT` lines). One component, so the two screens never drift apart. The caller has checked that the width fits it (`artLineWidth`).
 */
export function ArtHeader({ version }: { version: string }) {
  const [title, tagline] = titleLines(version);
  return (
    <>
      {HOME_ART.map((segments, index) => (
        <Text key={index} wrap="truncate">
          {INDENT}
          {segments.map((segment, at) => <Text key={at} color={segment.color}>{segment.text}</Text>)}
          {index === TITLE_ART_ROW && <Text bold>{ART_GAP}{title}</Text>}
          {index === TITLE_ART_ROW + 1 && <Text dimColor>{ART_GAP}{tagline}</Text>}
        </Text>
      ))}
    </>
  );
}
