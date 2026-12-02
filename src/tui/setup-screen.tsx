import { Fragment, useRef, useState } from "react";
import { Box, Text, useInput } from "ink";
import type { Provider } from "../catalog/catalog.js";
import { FEATURES } from "../config/setup.js";
import type { Feature, SetupChoice } from "../config/setup.js";
import { statusLabel } from "../providers/status.js";
import { MIRANTE_VERSION } from "../version.js";
import { ArtHeader } from "./art-header.js";
import { DescriptionBar } from "./description-bar.js";
import { DETAILS_HINTS, barRows, detailsGeometry, detailsMaxScroll } from "./description.js";
import { DetailsPopup, DetailsView } from "./details-view.js";
import { HintLine } from "./hint-line.js";
import { fitHints, setupHintItems } from "./hints.js";
import { HOME_INDENT } from "./home-lines.js";
import { CHECKED_COLOR, EXPERIMENTAL_COLOR, FAILURE_COLOR, NOT_FOUND_COLOR } from "./row.js";
import { moveSelection } from "./selection.js";
import { SETUP_ITEMS, SETUP_TEXTS, welcomeLines } from "./setup-items.js";
import type { SetupItem } from "./setup-items.js";
import { setupLayout } from "./setup-layout.js";
import { useDetails } from "./use-details.js";
import { scrollTop } from "./window.js";

export interface SetupScreenProps {
  /** The boxes that are checked when the screen opens: the saved choice, or the defaults on the first start. */
  initial: SetupChoice;
  /** The CLIs found on PATH when Mirante started. One that is not found shows `(not found)` and can still be checked. */
  installed: ReadonlySet<Provider>;
  /** True on the first start, before anything was saved: the title says so, Escape has nowhere to go, and `q` quits without saving. */
  first: boolean;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** Mirante's version, in the header of the first start. Defaults to `MIRANTE_VERSION`; tests pass one. */
  version?: string;
  /** False while the shell is busy (the save runs): the screen then ignores keys. */
  active: boolean;
  /** True while another owner has taken the keys in the same tick (the shell sets a ref when it leaves this screen or starts the save). Read at the top of every key. */
  blocked?: () => boolean;
  /** A failure text (a save that did not work), shown in red in the place of the description, or of the hint row when the description bar does not fit. */
  notice?: string;
  /** Enter: save these choices. */
  onSave: (choice: SetupChoice) => void;
  /** Escape, from Home's Settings: back without saving. Never called on the first start. */
  onLeave: () => void;
  /** `q`: quit Mirante, saving nothing. Ctrl+C is the shell's, in App. */
  onQuit: () => void;
}

function isChecked(item: SetupItem, choice: SetupChoice): boolean {
  return item.kind === "cli" ? choice.clis.includes(item.provider) : choice.features.includes(item.feature);
}

function flip<T>(list: readonly T[], item: T, order: readonly T[]): T[] {
  const next = list.includes(item) ? list.filter((other) => other !== item) : [...list, item];
  return order.filter((candidate) => next.includes(candidate));
}

/** The choice after the box of `item` was toggled. The lists keep the order of the screen. */
function toggled(item: SetupItem, choice: SetupChoice, order: readonly Provider[]): SetupChoice {
  return item.kind === "cli"
    ? { clis: flip(choice.clis, item.provider, order), features: choice.features }
    : { clis: choice.clis, features: flip<Feature>(choice.features, item.feature, FEATURES) };
}

const CLI_ORDER: readonly Provider[] = SETUP_ITEMS.flatMap((item) => (item.kind === "cli" ? [item.provider] : []));

function OptionLine({ item, checked, selected, found }: { item: SetupItem; checked: boolean; selected: boolean; found: boolean }) {
  const status = item.kind === "cli" ? statusLabel(item.provider) : "";
  return (
    <Text wrap="truncate">
      {HOME_INDENT}{selected ? "> " : "  "}
      <Text color={checked ? CHECKED_COLOR : undefined}>{checked ? "[x]" : "[ ]"}</Text>
      <Text bold={selected}>{` ${item.label}`}</Text>
      {status !== "" && <Text color={EXPERIMENTAL_COLOR}>{`  ${status}`}</Text>}
      {!found && <Text color={NOT_FOUND_COLOR}>{`  ${SETUP_TEXTS.notFound}`}</Text>}
    </Text>
  );
}

/**
 * The Setup screen: what Mirante may do. Two lists, the CLIs to use and the features to turn on, as one list for the keys (up, down, `j`, `k`),
 * with checkboxes (space toggles). Enter saves, `?` opens the details of the focused option, and Escape or `q` leave (see the props). Nothing is
 * written until Enter. It is mounted fresh every time it opens, so an Escape without saving shows the saved choice again next time. Every line is one
 * line of the width, cut and never wrapped; on the first start it has the art header and a welcome block above the lists, and the art goes first when the
 * screen is short. The description bar is dropped before an option line is, and the details open as a popup in its place (see `setupLayout`).
 */
export function SetupScreen({ initial, installed, first, height, width, version = MIRANTE_VERSION, active, blocked, notice, onSave, onLeave, onQuit }: SetupScreenProps) {
  const [choice, setChoice] = useState(initial);
  const [selected, setSelected] = useState(0);
  // The latest as the last key left them: state changes only after a render, and two keys before one must both count.
  const choiceNow = useRef(initial);
  const selectedNow = useRef(0);
  const details = useDetails();

  function move(delta: number): void {
    const next = moveSelection(selectedNow.current, delta, SETUP_ITEMS.length);
    selectedNow.current = next;
    setSelected(next);
  }

  function toggle(): void {
    const item = SETUP_ITEMS[selectedNow.current];
    if (!item) return;
    choiceNow.current = toggled(item, choiceNow.current, CLI_ORDER);
    setChoice(choiceNow.current);
  }

  useInput((input, key) => {
    // `isActive` and the props only take effect after a render, so a key that arrives in the same tick as the one that left this screen or
    // started the save (`blocked`) still reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App).
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    if (details.isOpen()) {
      const length = SETUP_ITEMS[selectedNow.current]?.texts.details.length ?? 0;
      const geometry = detailsGeometry(height, length, SETUP_ITEMS.length);
      details.key(input, key, geometry.textRows, detailsMaxScroll(length, geometry));
      return;
    }
    if (key.upArrow || input === "k") move(-1);
    else if (key.downArrow || input === "j") move(1);
    else if (input === " ") toggle();
    else if (key.return && !key.shift) onSave(choiceNow.current);
    else if (input === "?") details.show();
    else if (key.escape) { if (!first) onLeave(); }
    else if (input === "q") onQuit();
  }, { isActive: active });

  const focused = SETUP_ITEMS[selected];
  const geometry = details.open && focused ? detailsGeometry(height, focused.texts.details.length, SETUP_ITEMS.length) : undefined;
  if (geometry?.mode === "full" && focused) return <DetailsView title={focused.label} details={focused.texts.details} scroll={details.scroll} height={height} width={width} />;
  // With the popup open it takes the place of the description bar, and what is left of the height is laid out as usual: the art goes first.
  const popupRows = geometry?.rows ?? 0;
  const layout = setupLayout(height - popupRows, SETUP_ITEMS.length, popupRows > 0 ? 0 : barRows(focused?.texts), first && popupRows === 0 ? { width, version } : undefined);
  const line = (item: SetupItem, index: number) => (
    <OptionLine key={index} item={item} checked={isChecked(item, choice)} selected={index === selected} found={item.kind === "feature" || installed.has(item.provider)} />
  );
  const clis = SETUP_ITEMS.filter((item) => item.kind === "cli");
  const top = scrollTop(0, selected, layout.itemRows, SETUP_ITEMS.length);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.art
        ? <><ArtHeader version={version} /><Text> </Text></>
        : layout.title && <Text bold wrap="truncate">{HOME_INDENT}{first ? SETUP_TEXTS.titleFirst : SETUP_TEXTS.titleSettings}</Text>}
      {welcomeLines().slice(0, layout.welcome).map((line, index) => (
        <Fragment key={index}>
          {index === 1 && <Text> </Text>}
          <Text bold={index === 0} wrap="truncate">{HOME_INDENT}{line}</Text>
        </Fragment>
      ))}
      {layout.gap && <Text> </Text>}
      {layout.headings
        ? (
          <>
            <Text bold wrap="truncate">{HOME_INDENT}{SETUP_TEXTS.clis}</Text>
            {SETUP_ITEMS.slice(0, clis.length).map((item, index) => line(item, index))}
            <Text> </Text>
            <Text bold wrap="truncate">{HOME_INDENT}{SETUP_TEXTS.features}</Text>
            {SETUP_ITEMS.slice(clis.length).map((item, index) => line(item, clis.length + index))}
          </>
        )
        : SETUP_ITEMS.slice(top, top + layout.itemRows).map((item, index) => line(item, top + index))}
      <Box flexGrow={1} />
      {geometry && focused && <DetailsPopup title={focused.label} details={focused.texts.details} scroll={details.scroll} width={width} textRows={geometry.textRows} />}
      {layout.bar && <DescriptionBar texts={focused?.texts} notice={notice} width={width} />}
      {layout.hints && (geometry ? <HintLine items={fitHints([...DETAILS_HINTS], width)} /> : notice !== undefined && !layout.bar
        // No room for the description bar: the failure takes the hint row, so a failed save is never silent.
        ? <Text color={FAILURE_COLOR} wrap="truncate">{HOME_INDENT}{notice}</Text>
        : <HintLine items={fitHints(setupHintItems(active, first), width)} />)}
    </Box>
  );
}
