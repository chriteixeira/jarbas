import { Box, Text, useInput } from "ink";
import { JARBAS_VERSION } from "../../../version.js";
import type { InventoryRow } from "../../../inventory/rows.js";
import { AREAS, areaForDigit } from "../../lib/areas.js";
import type { Area, AreaId } from "../../lib/areas.js";
import { AGENTS, agentItem } from "../../lib/agents.js";
import type { Provider } from "../../../catalog/catalog.js";
import type { DetailsItem } from "../../components/description.js";
import { headerLine, rowSegments } from "./cli-table.js";
import { ArtHeader } from "../../components/art-header.js";
import { DetailsView } from "../../components/details-view.js";
import { homeHintItems } from "../../components/hints.js";
import { areaLine, sessionsDetail, titleLines, updateLine } from "./home-lines.js";
import type { UpdateNotice } from "../../../update/check.js";
import { INDENT } from "../../lib/indent.js";
import { homeLayout } from "./home-layout.js";
import { PANEL_HEADER_STYLE, EXPERIMENTAL_COLOR, FAILURE_COLOR, agentColor } from "../../lib/row.js";
import { LIMIT_COLORS } from "../../lib/limits.js";
import { limitSegments, nameColumn } from "./limit-lines.js";
import type { HomeLimit, LimitSegment } from "./limit-lines.js";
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
  /** A newer Jarbas, shown as one amber line under the title block. Absent: no line, and the page is laid out as without it. */
  update?: UpdateNotice;
  /**
   * The usage limit lines under the CLI table, one per CLI with limits to show (the app decides which: Show usage limits allows it and the store has
   * them). Only shares, reset times, and read times: never an email or an organisation. Absent or empty: no line, and the page is laid out as without them.
   */
  limits?: readonly HomeLimit[];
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
   * when it opens an area or an agent's overview, or starts a sync). Read at the top of every key.
   */
  blocked?: () => boolean;
  /** Enter or a digit: the user wants this area. */
  onOpenArea: (id: AreaId) => void;
  /** Enter on an agent row: the user wants that agent's overview. */
  onOpenAgent: (provider: Provider) => void;
  /** `r`: sync again and run the version checks again. */
  onReload: () => void;
  onQuit: () => void;
}

/**
 * One focus list across both panels: the agent rows first (index 0 to `AGENTS.length - 1`), then the areas. The start selection is the first area,
 * Sessions, so Enter right after the start still opens Sessions.
 */
type Focus = { kind: "agent"; provider: Provider } | { kind: "area"; area: Area };
const FOCUS: readonly Focus[] = [...AGENTS.map((provider): Focus => ({ kind: "agent", provider })), ...AREAS.map((area): Focus => ({ kind: "area", area }))];
const FIRST_AREA = AGENTS.length;

/** What the description bar and the details show for a focus. */
function itemOf(focus: Focus | undefined): DetailsItem | undefined {
  if (focus === undefined) return undefined;
  return focus.kind === "agent" ? agentItem(focus.provider) : focus.area;
}

/** The detail after the label of an area line. Only Sessions has one: nothing is read for the MCP servers on Home. */
function detailOf(area: Area, sessionCount: number, runningCount: number): string {
  return area.id === "sessions" ? sessionsDetail(sessionCount, runningCount) : "";
}

const NO_LIMITS: readonly HomeLimit[] = [];

/** The colour of a piece of a limit line: a share in its level's colour, a failed refresh in red. */
const segmentColor = (segment: LimitSegment): string | undefined => (segment.failed ? FAILURE_COLOR : segment.level === undefined ? undefined : LIMIT_COLORS[segment.level]);

/**
 * The usage limit lines, under the CLI rows and in from the rows' mark columns: the CLI's name in its agent colour, each share in its level's colour
 * (the percent is written), the read time dim, and a failed refresh in red (its words say it). Each is cut to `width`, never wrapped.
 */
function LimitLines({ limits, margin, width }: { limits: readonly HomeLimit[]; margin: string; width: number }) {
  const names = nameColumn(limits);
  return limits.map((limit) => {
    const [name, ...rest] = limitSegments(limit, names, width);
    return (
      <Text key={limit.provider} wrap="truncate">
        {margin}{" ".repeat(ROW_MARK_WIDTH)}<Text color={agentColor(limit.provider)}>{name?.text}</Text>
        {rest.map((segment, index) => <Text key={index} color={segmentColor(segment)} dimColor={segment.dim === true}>{segment.text}</Text>)}
      </Text>
    );
  });
}

/** The sync line: a running sync, else a running read, with a spinner; else what the last sync came to, dim, as before. */
function SyncLine({ sync, reading, width, timeZone }: { sync: SyncState; reading: string | undefined; width: number; timeZone: string | undefined }) {
  const progress = sync.kind === "running" ? syncLine(sync, timeZone) : reading;
  if (progress !== undefined) return <StatusLine status={{ text: progress, busy: true }} width={width} />;
  return <Text dimColor wrap="truncate">{INDENT}{syncLine(sync, timeZone)}</Text>;
}

/**
 * The Home screen, where Jarbas starts: the art and the title, what is installed (the CLI table), the sync line, and the areas to
 * open, and a line under the title block when a newer Jarbas is out. It owns its selection and its keys, and stays mounted (hidden) while an area is open, so the selection is kept. Every line is
 * one line of the width, cut and never wrapped. The art is the first thing dropped when the screen is small (see `homeLayout`).
 */
export function HomeScreen({ rows, sessionCount, runningCount = 0, sync, height, width, timeZone, version = JARBAS_VERSION, update, limits = NO_LIMITS, reading, refreshing = false, active, hidden = false, blocked, onOpenArea, onOpenAgent, onReload, onQuit }: HomeScreenProps) {
  const [chosen, getChosen, setChosen] = useLatest(FIRST_AREA);
  // An agent row that the height leaves undrawn (the areas come first as the height grows) cannot be selected: the selection is then the first area.
  const firstShown = (cliRows: number): number => (cliRows > 0 ? 0 : FIRST_AREA);
  const shownAt = (index: number, cliRows: number): number => Math.max(firstShown(cliRows), index);
  // The selection as last drawn: `?` and the bar follow it. The layout below needs the bar, so the agents' room is taken from the height alone first.
  const updateRows = update === undefined ? 0 : 1;
  const plain = homeLayout(height, width, version, AREAS.length, 1, updateRows, limits.length);
  const selected = shownAt(chosen, plain.cliRows);
  const focused = FOCUS[selected];
  // `?` opens the details of the focused row in place of Home. With an agent focused the popup keeps the agent rows as well as the areas.
  const details = useDetails({ item: itemOf(focused), height, keep: AREAS.length + (focused?.kind === "agent" ? AGENTS.length : 0), now: () => itemOf(FOCUS[shownAt(getChosen(), plain.cliRows)]) });

  function move(delta: number): void {
    const from = shownAt(getChosen(), plain.cliRows);
    setChosen(Math.max(firstShown(plain.cliRows), moveSelection(from, delta, FOCUS.length)));
  }

  /** Enter. Shift+Enter, which a terminal with the kitty keyboard protocol tells from Enter, is the list's open-in-a-new-tab key and means nothing here. */
  function openSelected(shift: boolean): void {
    const focus = FOCUS[shownAt(getChosen(), plain.cliRows)];
    if (focus === undefined || shift) return;
    if (focus.kind === "agent") onOpenAgent(focus.provider);
    else onOpenArea(focus.area.id);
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
  const item = itemOf(focused);
  if (details.geometry?.mode === "full" && item) return <DetailsView title={item.label} details={item.texts.details} scroll={details.scroll} height={height} width={width} />;
  // With the popup open it takes the place of the description bar, and what is left of the height is laid out as usual: the art goes first.
  const layout = homeLayout(height - details.popupRows, width, version, AREAS.length, details.bar, updateRows, limits.length);
  const margin = layout.framed ? "" : INDENT;
  const inner = Math.max(0, layout.framed ? width - PANEL_FRAME_WIDTH : width - 2 * cellWidth(INDENT));
  const [title, tagline] = titleLines(version);
  const areaSelected = selected - FIRST_AREA;
  // Each panel's window follows the selection when it is in that panel, and otherwise starts at its first row.
  const top = scrollTop(0, Math.max(0, areaSelected), layout.areaRows, AREAS.length);
  const cliTop = scrollTop(0, focused?.kind === "agent" ? selected : 0, layout.cliRows, rows.length);
  const tableWidth = Math.max(0, inner - ROW_MARK_WIDTH);
  const cliTable = (
    <>
      {layout.cliHeader && <Text {...PANEL_HEADER_STYLE} wrap="truncate">{margin}{"  "}{headerLine(tableWidth)}</Text>}
      {rows.slice(cliTop, cliTop + layout.cliRows).map((row) => {
        const isSelected = FOCUS[selected]?.kind === "agent" && AGENTS[selected] === row.provider;
        const { agent, status, rest } = rowSegments(row, tableWidth, timeZone);
        // The selected row is inverse with no agent colour and no status colour, as the session list draws its selected row: a colour under the inverse would be a coloured block.
        return (
          <Text key={row.provider} wrap="truncate">
            {margin}<Text inverse={isSelected}><RowMark selected={isSelected} /><Text color={isSelected ? undefined : agentColor(row.provider)}>{agent}</Text>{status.trim() === "" || isSelected ? status : <Text color={EXPERIMENTAL_COLOR}>{status}</Text>}{rest}</Text>
          </Text>
        );
      })}
      <LimitLines limits={limits.slice(0, layout.limits)} margin={margin} width={tableWidth} />
    </>
  );
  const areaLines = AREAS.slice(top, top + layout.areaRows).map((area, offset) => {
    const isSelected = top + offset === areaSelected;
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
        ? <Panel title="Agents" width={width} rows={Number(layout.cliHeader) + layout.cliRows + layout.limits} framed color={ACCENT_COLOR}>{cliTable}</Panel>
        : cliTable}
      {layout.sync && <SyncLine sync={sync} reading={reading} width={width} timeZone={timeZone} />}
      {layout.gaps && !layout.framed && <Text> </Text>}
      {layout.framed
        ? <Panel width={width} rows={layout.areaRows} framed color={ACCENT_COLOR}>{areaLines}</Panel>
        : areaLines}
      <Box flexGrow={1} />
      <ScreenFooter details={details} item={item} width={width} bar={layout.bar} hints={layout.hints} items={homeHintItems(active, refreshing)} />
    </Box>
  );
}
