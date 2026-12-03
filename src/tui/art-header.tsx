import { Text } from "ink";
import { ART_GAP, HOME_TAGLINE } from "./home-lines.js";
import { INDENT } from "./indent.js";
import { HOME_ART, WORDMARK_COLOR } from "./terminal-art.js";

/**
 * The header of Home, and of the Setup screen on the first start: the wordmark with the version beside its last line, and the tagline
 * under it (`ART_HEIGHT` lines). One component, so the two screens never drift apart. The caller has checked that the width fits it
 * (`artLineWidth`).
 */
export function ArtHeader({ version }: { version: string }) {
  return (
    <>
      {HOME_ART.map((line, index) => (
        <Text key={index} wrap="truncate">
          {INDENT}
          <Text color={WORDMARK_COLOR}>{line}</Text>
          {index === HOME_ART.length - 1 && <Text bold>{ART_GAP}{version}</Text>}
        </Text>
      ))}
      <Text dimColor wrap="truncate">{INDENT}{HOME_TAGLINE}</Text>
    </>
  );
}
