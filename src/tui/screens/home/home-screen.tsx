import { Box, Text, useInput } from "ink";
import { JARBAS_VERSION } from "../../../version.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import { AREAS, areaForDigit } from "../../lib/areas.js";
import type { Area, AreaId } from "../../lib/areas.js";
import { headerLine, rowSegments } from "./cli-table.js";
import { ArtHeader } from "../../components/art-header.js";
import { DetailsView } from "../../components/details-view.js";
import { homeHintItems } from "../../components/hints.js";
import { areaLine, sessionsDetail, titleLines, updateLine } from "./home-lines.js";
import type { UpdateNotice } from "../../../update/check.js";
import { INDENT } from "../../lib/indent.js";
import { homeLayout } from "./home-layout.js";
import { PANEL_HEADER_STYLE, EXPERIMENTAL_COLOR, agentColor } from "../../lib/row.js";
import { ACCENT_COLOR, DIVIDER_COLOR, WARN_COLOR } from "../../components/accent.js";
import { PANEL_FRAME_WIDTH, Panel } from "../../components/panel.js";
import { ROW_MARK_WIDTH, RowMark } from "../../components/row-mark.js";
import { syncLine } from "./sync-line.js";
import type { SyncState } from "./sync-line.js";
import { cellWidth } from "../../../text.js";
import { ScreenFooter } from "../../components/screen-footer.js";
import { StatusLine } from "../../components/status-line.js";
import { moveSelection } from "../../lib/selection.js";
import { useDetails } from "../../hooks/use-details.js";
import { useLatest } from "../../hooks/use-latest.js";
import { scrollTop } from "../../lib/window.js";

export interface HomeScreenProps {
  /** The CLI table: one row per provider. */
  rows: InventoryRow[];
  /** The sessions in the catalog that are not marked missing: the detail of the Sessions area. */
  sessionCount: number;
  /** How many of those run right now (Claude Code only). Absent or 0: the detail does not mention it. */
  runningCount?: number;
  sync: SyncState;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** Time zone of the Last used column and of the sync time. Defaults to the system zone; tests pass one. */
  timeZone?: string;
  /** Jarbas's version. Defaults to `JARBAS_VERSION`. */
  version?: string;
  /** A newer Jarbas, shown as one green line under the sync line. Absent: no line, and the page is laid out as without it. */
  update?: UpdateNotice;
  /** What runs beside Home (the running read), drawn with a spinner on the sync line while no sync runs. Absent: the sync line as it is. */
  reading?: string;
  /** True while a refresh runs (the running read): `r` is then not listed. The shell ignores it then. */
  refreshing?: boolean;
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

/** The detail after the label of an area line. Only Sessions has one: nothing is read for the MCP servers on Home. */
function detailOf(area: Area, sessionCount: number, runningCount: number): string {
  return area.id === "sessions" ? sessionsDetail(sessionCount, runningCount) : "";
}

/** The sync line: a running sync, else a running read, with a spinner; else what the last sync came to, dim, as before. */
function SyncLine({ sync, reading, width, timeZone }: { sync: SyncState; reading: string | undefined; width: number; timeZone: string | undefined }) {
  const progress = sync.kind === "running" ? syncLine(sync, timeZone) : reading;
  if (progress !== undefined) return <StatusLine status={{ text: progress, busy: true }} width={width} />;
  return <Text dimColor wrap="truncate">{INDENT}{syncLine(sync, timeZone)}</Text>;
}

/**
 * The Home screen, where Jarbas starts: the art and the title, what is installed (the CLI table), the sync line, and the areas to
 * open, and a line under the sync line when a newer Jarbas is out. It owns its selection and its keys, and stays mounted (hidden) while an area is open, so the selection is kept. Every line is
 * one line of the width, cut and never wrapped. The art is the first thing dropped when the screen is small (see `homeLayout`).
 */
export function HomeScreen({ rows, sessionCount, runningCount = 0, sync, height, width, timeZone, version = JARBAS_VERSION, update, reading, refreshing = false, active, hidden = false, blocked, onOpenArea, onReload, onQuit }: HomeScreenProps) {
  const [selected, getSelected, setSelected] = useLatest(0);
  const focused = AREAS[selected];
  // `?` opens the details of the focused area in place of Home.
  const details = useDetails({ item: focused, height, keep: AREAS.length, now: () => AREAS[getSelected()] });

  function move(delta: number): void {
    setSelected(moveSelection(getSelected(), delta, AREAS.length));
  }

  /** Enter. Shift+Enter, which a terminal with the kitty keyboard protocol tells from Enter, is the list's open-in-a-new-tab key and means nothing here. */
  function openSelected(shift: boolean): void {
    const area = AREAS[getSelected()];
    if (area && !shift) onOpenArea(area.id);
  }

  useInput((input, key) => {
    // `isActive` and the props only take effect after a render, so a key that arrives in the same tick as the one that opened an area
    // or started a sync (`blocked`) still reaches this handler.
    if (!active || hidden || blocked?.()) return;
    if (key.ctrl || key.meta) return;
    if (details.key(input, key)) return;
    if (key.upArrow) move(-1);
    else if (key.downArrow) move(1);
    else if (key.return) openSelected(key.shift);
    // A paste arrives as one string and matches none of these single keys, on purpose.
    else if (input === "j") move(1);
    else if (input === "k") move(-1);
    else if (input === "r") onReload();
    else if (input === "q") onQuit();
    else {
      const typed = areaForDigit(input);
      if (typed) onOpenArea(typed.id);
    }
  }, { isActive: active && !hidden });

  // After every hook: the selection stays alive while an area covers Home.
  if (hidden) return null;
  if (details.geometry?.mode === "full" && focused) return <DetailsView title={focused.label} details={focused.texts.details} scroll={details.scroll} height={height} width={width} />;
  // With the popup open it takes the place of the description bar, and what is left of the height is laid out as usual: the art goes first.
  const layout = homeLayout(height - details.popupRows, width, version, AREAS.length, details.bar, update === undefined ? 0 : 1);
  const margin = layout.framed ? "" : INDENT;
  const inner = Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));
  const [title, tagline] = titleLines(version);
  const top = scrollTop(0, selected, layout.areaRows, AREAS.length);
  const cliTable = (
    <>
      {layout.cliHeader && <Text {...PANEL_HEADER_STYLE} wrap="truncate">{margin}{headerLine(inner)}</Text>}
      {rows.slice(0, layout.cliRows).map((row) => {
        const { agent, status, rest } = rowSegments(row, inner, timeZone);
        return <Text key={row.provider} wrap="truncate">{margin}<Text color={agentColor(row.provider)}>{agent}</Text>{status.trim() === "" ? status : <Text color={EXPERIMENTAL_COLOR}>{status}</Text>}{rest}</Text>;
      })}
    </>
  );
  const areaLines = AREAS.slice(top, top + layout.areaRows).map((area, offset) => {
    const isSelected = top + offset === selected;
    // The divider dot is amber, but not on the selected row: under its inverse an amber dot would be an amber block, so it stays plain there.
    const line = areaLine(area, detailOf(area, sessionCount, runningCount), Math.max(0, inner - ROW_MARK_WIDTH));
    return (
      <Text key={area.id} wrap="truncate">
        {margin}<Text inverse={isSelected}><RowMark selected={isSelected} />{line.head}<Text color={isSelected ? undefined : DIVIDER_COLOR}>{line.divider}</Text>{line.tail}</Text>{line.gap}<Text dimColor>{line.detail}</Text>
      </Text>
    );
  });
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.art
        ? <ArtHeader version={version} />
        : <>
          {layout.title >= 1 && <Text bold wrap="truncate">{INDENT}{title}</Text>}
          {layout.title >= 2 && <Text dimColor wrap="truncate">{INDENT}{tagline}</Text>}
        </>}
      {layout.update && update && <Text color={WARN_COLOR} wrap="truncate">{INDENT}{updateLine(update)}</Text>}
      {layout.gaps && <Text> </Text>}
      {layout.framed
        ? <Panel title="Agents" width={width} rows={Number(layout.cliHeader) + layout.cliRows} framed color={ACCENT_COLOR}>{cliTable}</Panel>
        : cliTable}
      {layout.sync && <SyncLine sync={sync} reading={reading} width={width} timeZone={timeZone} />}
      {layout.gaps && !layout.framed && <Text> </Text>}
      {layout.framed
        ? <Panel width={width} rows={layout.areaRows} framed color={ACCENT_COLOR}>{areaLines}</Panel>
        : areaLines}
      <Box flexGrow={1} />
      <ScreenFooter details={details} item={focused} width={width} bar={layout.bar} hints={layout.hints} items={homeHintItems(active, refreshing)} />
    </Box>
  );
}
