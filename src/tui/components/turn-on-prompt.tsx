import { Box, Text, useInput } from "ink";
import type { Feature } from "../../config/setup.js";
import { INDENT } from "../lib/indent.js";
import { FAILURE_COLOR } from "../lib/row.js";
import type { PromptKind } from "../lib/turn-on.js";
import { HintLine } from "./hint-line.js";
import { fitHints, turnOnHintItems } from "./hints.js";
import { promptLayout } from "./turn-on-layout.js";
import { NO_CLI_LINE, TURN_ON_TEXTS } from "./turn-on-texts.js";

export interface TurnOnPromptProps {
  /** The feature the page needs: it gives the title and the texts. */
  feature: Feature;
  /** `turn-on` asks to turn the feature on; `no-cli` says that no CLI is checked and Enter opens Settings. */
  kind: PromptKind;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** False while the shell is busy (the save runs): the prompt then ignores keys and the hint line says only `ctrl+c quit`. */
  active: boolean;
  /** True while another owner has taken the keys in the same tick (the shell sets a ref when it leaves this screen or starts the save). Read at the top of every key. */
  blocked?: () => boolean;
  /** A failure text (a save that did not work), shown in red under the text lines. */
  notice?: string;
  /** Enter: turn the feature on, or open Settings. */
  onConfirm: () => void;
  /** Escape: back to Home. */
  onBack: () => void;
}

/**
 * What a page shows in place of its content when it cannot show anything yet: the title line the page draws, a blank line, a few text lines,
 * a failure notice if there is one, and the key hints at the bottom. Enter confirms and Escape goes back to Home; every other key does nothing (`q`
 * included: Jarbas quits only on Home, and Ctrl+C is the shell's, in App). Every line is one line of the width, cut and never wrapped.
 */
export function TurnOnPrompt({ feature, kind, height, width, active, blocked, notice, onConfirm, onBack }: TurnOnPromptProps) {
  useInput((input, key) => {
    // The props only take effect after a render, so a key that arrives in the same tick as the one that left this screen or started the save
    // (`blocked`) still reaches this handler. Ctrl and Alt combinations are not screen keys (Ctrl+C is the shell's, in App).
    if (!active || blocked?.() || key.ctrl || key.meta) return;
    if (key.return && !key.shift) onConfirm();
    else if (key.escape) onBack();
  }, { isActive: active });

  const { title, lines: texts } = TURN_ON_TEXTS[feature];
  const lines = kind === "no-cli" ? [NO_CLI_LINE] : texts;
  const layout = promptLayout(height, lines.length, notice !== undefined);
  return (
    <Box flexDirection="column" width={width} height={Math.max(0, height)}>
      {layout.title && <Text bold wrap="truncate">{INDENT}{title}</Text>}
      {layout.gap && <Text> </Text>}
      {lines.slice(0, layout.lines).map((line, index) => <Text key={index} wrap="truncate">{INDENT}{line}</Text>)}
      {layout.notice && <Text color={FAILURE_COLOR} wrap="truncate">{INDENT}{notice}</Text>}
      <Box flexGrow={1} />
      {layout.hints && <HintLine items={fitHints(turnOnHintItems(active, kind), width)} />}
    </Box>
  );
}
