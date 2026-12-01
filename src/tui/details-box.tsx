import { Text } from "ink";
import type { CatalogEntry } from "../catalog/catalog.js";
import { detailFields, detailLines } from "./detail-fields.js";

export interface DetailsProps {
  /** The selected session. Undefined when nothing is selected (the list is empty). */
  entry: CatalogEntry | undefined;
  /** Home directory, shortened to `~` in the folder. Injected, never read from the environment here. */
  home: string;
  /** Columns inside the box. */
  width: number;
  timeZone?: string;
}

export const NO_SELECTION = "No session selected.";

/** The content of the Details box: four one-line fields with dim labels (the Agent value in the agent's colour), or one dim line when nothing is selected. */
export function DetailsContent({ entry, home, width, timeZone }: DetailsProps) {
  if (!entry) return <Text dimColor wrap="truncate">{NO_SELECTION}</Text>;
  const lines = detailLines(detailFields(entry, home, timeZone), width);
  return (
    <>
      {lines.map((pieces) => (
        <Text key={pieces[0]?.text} wrap="truncate">
          {pieces.map((piece, index) => <Text key={index} dimColor={piece.label} color={piece.tint}>{piece.text}</Text>)}
        </Text>
      ))}
    </>
  );
}
