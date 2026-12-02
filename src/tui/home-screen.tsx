import { useRef, useState } from "react";
import { Box, Text, useInput } from "ink";
import { MIRANTE_VERSION } from "../version.js";
import type { InventoryRow } from "../inventory/rows.js";
import { AREAS, areaForDigit } from "./areas.js";
import type { Area, AreaId } from "./areas.js";
import { headerLine, rowSegments } from "./inventory-table.js";
import { ArtHeader } from "./art-header.js";
import { DescriptionBar } from "./description-bar.js";
import { DETAILS_HINTS, barRows, detailsGeometry, detailsMaxScroll } from "./description.js";
import { DetailsPopup, DetailsView } from "./details-view.js";
import { HintLine } from "./hint-line.js";
import { fitHints, homeHintItems } from "./hints.js";
import { HOME_INDENT, areaLine, sessionsDetail, titleLines } from "./home-lines.js";
import { homeLayout } from "./home-layout.js";
import { HEADER_STYLE, EXPERIMENTAL_COLOR, agentColor } from "./row.js";
import { syncLine } from "./sync-line.js";
import type { SyncState } from "./sync-line.js";
import { cellWidth } from "./text.js";
import { moveSelection } from "./selection.js";
import { useDetails } from "./use-details.js";
import { scrollTop } from "./window.js";

export interface HomeScreenProps {
  /** The CLI table: one row per provider. */
  rows: InventoryRow[];
  /** The sessions in the catalog that are not marked missing: the detail of the Sessions area. */
  sessionCount: number;
  sync: SyncState;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** Time zone of the Last used column and of the sync time. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** Mirante's version. Defaults to `MIRANTE_VERSION`. */
  version?: string;
  /** False while the shell is busy (a sync runs): the screen then ignores keys. */
  active: boolean;
  /** True while another screen covers Home: it draws nothing and ignores keys, but keeps its selection. */
  hidden?: boolean;
  /**
   * True while another owner has taken the keys in the same tick, before this screen has re-rendered with `hidden` (the shell sets a ref
   * when it opens an area, or starts a sync). Read at the top of every key.
   */
  blocked?: () => boolean;
  /** Enter or a digit: the user wants this area. */
  onOpenArea: (id: AreaId) => void;
  /** `r`: sync again and run the version checks again. */
  onReload: () => void;
  onQuit: () => void;
}

/** The detail at the right of an area line. Only Sessions has one: nothing is read for the MCP servers on Home. */
function detailOf(area: Area, sessionCount: number): string {
  return area.id === "sessions" ? sessionsDetail(sessionCount) : "";
}

/**
 * The Home screen, where Mirante starts: the art and the title, what is installed (the CLI table), the sync line, and the areas to
 * open. It owns its selection and its keys, and stays mounted (hidden) while an area is open, so the selection is kept. Every line is
 * one line of the width, cut and never wrapped. The art is the first thing dropped when the screen is small (see `homeLayout`).
 */
export function HomeScreen({ rows, sessionCount, sync, height, width, timeZone, version = MIRANTE_VERSION, active, hidden = false, blocked, onOpenArea, onReload, onQuit }: HomeScreenProps) {
  const [selected, setSelected] = useState(0);
  // The selection as the last key left it: state changes only after a render, and two keys before one must both count.
  const selectedNow = useRef(0);
  // `?` opens the details of the focused area in place of Home. Its own state and ref: a key in the same tick as the `?` or the Escape that changes it sees the latest.
  const details = useDetails();

  function move(delta: number): void {
    const next = moveSelection(selectedNow.current, delta, AREAS.length);
    selectedNow.current = next;
    setSelected(next);
  }

  /** Enter. Shift+Enter, which a terminal with the kitty keyboard protocol tells from Enter, is the list's open-in-a-new-tab key and means nothing here. */
  function openSelected(shift: boolean): void {
    const area = AREAS[selectedNow.current];
    if (area && !shift) onOpenArea(area.id);
  }

  useInput((input, key) => {
    // `isActive` and the props only take effect after a render, so a key that arrives in the same tick as the one that opened an area
    // or started a sync (`blocked`) still reaches this handler.
    if (!active || hidden || blocked?.()) return;
    if (key.ctrl || key.meta) return;
    const area = AREAS[selectedNow.current];
    if (details.isOpen()) {
      const geometry = detailsGeometry(height, area?.texts.details.length ?? 0, AREAS.length);
      details.key(input, key, geometry.textRows, detailsMaxScroll(area?.texts.details.length ?? 0, geometry));
      return;
    }
    if (key.upArrow) move(-1);
    else if (key.downArrow) move(1);
    else if (key.return) openSelected(key.shift);
    // A paste arrives as one string and matches none of these single keys, on purpose.
    else if (input === "j") move(1);
    else if (input === "k") move(-1);
    else if (input === "?") details.show();
    else if (input === "r") onReload();
    else if (input === "q") onQuit();
    else {
      const typed = areaForDigit(input);
      if (typed) onOpenArea(typed.id);
    }
  }, { isActive: active && !hidden });

  // After every hook: the selection stays alive while an area covers Home.
  if (hidden) return null;
  const focused = AREAS[selected];
  const geometry = details.open && focused ? detailsGeometry(height, focused.texts.details.length, AREAS.length) : undefined;
  if (geometry?.mode === "full" && focused) return <DetailsView title={focused.label} details={focused.texts.details} scroll={details.scroll} height={height} width={width} />;
  // With the popup open it takes the place of the description bar, and what is left of the height is laid out as usual: the art goes first.
  const popupRows = geometry?.rows ?? 0;
  const layout = homeLayout(height - popupRows, width, version, AREAS.length, popupRows > 0 ? 0 : barRows(focused?.texts));
  const inner = Math.max(0, width - 2 * cellWidth(HOME_INDENT));
  const [title, tagline] = titleLines(version);
  const top = scrollTop(0, selected, layout.areaRows, AREAS.length);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.art
        ? <ArtHeader version={version} />
        : <>
          {layout.title >= 1 && <Text bold wrap="truncate">{HOME_INDENT}{title}</Text>}
          {layout.title >= 2 && <Text dimColor wrap="truncate">{HOME_INDENT}{tagline}</Text>}
        </>}
      {layout.gaps && <Text> </Text>}
      {layout.cliHeader && <Text bold={HEADER_STYLE.bold} color={HEADER_STYLE.color} wrap="truncate">{HOME_INDENT}{headerLine(inner)}</Text>}
      {rows.slice(0, layout.cliRows).map((row) => {
        const { agent, status, rest } = rowSegments(row, inner, timeZone);
        return <Text key={row.provider} wrap="truncate">{HOME_INDENT}<Text color={agentColor(row.provider)}>{agent}</Text>{status.trim() === "" ? status : <Text color={EXPERIMENTAL_COLOR}>{status}</Text>}{rest}</Text>;
      })}
      {layout.sync && <Text dimColor wrap="truncate">{HOME_INDENT}{syncLine(sync, timeZone)}</Text>}
      {layout.gaps && <Text> </Text>}
      {AREAS.slice(top, top + layout.areaRows).map((area, offset) => {
        const line = areaLine(area, top + offset === selected, detailOf(area, sessionCount), inner);
        return (
          <Text key={area.id} wrap="truncate">
            {HOME_INDENT}<Text inverse={top + offset === selected}>{line.lead}</Text>{line.gap}<Text dimColor>{line.detail}</Text>
          </Text>
        );
      })}
      <Box flexGrow={1} />
      {geometry && focused && <DetailsPopup title={focused.label} details={focused.texts.details} scroll={details.scroll} width={width} textRows={geometry.textRows} />}
      {layout.bar && <DescriptionBar texts={focused?.texts} width={width} />}
      {layout.hints && <HintLine items={fitHints(geometry ? [...DETAILS_HINTS] : homeHintItems(active), width)} />}
    </Box>
  );
}
