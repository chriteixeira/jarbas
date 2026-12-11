import type { PageFeature, PromptKind } from "../lib/turn-on.js";
import { ConfirmDialog } from "./confirm-dialog.js";
import type { DialogOption } from "./confirm-dialog.js";
import { NO_CLI_TEXT, TURN_ON_TEXTS } from "./turn-on-texts.js";

/** Yes (`y`) is the first and the one selected when the prompt opens; Not now (`n`) goes Home. */
const OPTIONS: readonly DialogOption[] = [{ id: "yes", label: "Yes", key: "y" }, { id: "not-now", label: "Not now", key: "n" }];

export interface TurnOnPromptProps {
  /** The feature the page needs: it gives the title and the texts. */
  feature: PageFeature;
  /** `turn-on` asks to turn the feature on; `no-cli` says that no CLI is checked, and Yes opens Settings. */
  kind: PromptKind;
  /** Rows the whole screen may use. */
  height: number;
  /** Columns of the terminal. */
  width: number;
  /** False while the shell is busy (the save runs): the prompt then ignores keys and the hint line says only `ctrl+c quit`. */
  active: boolean;
  /** True while another owner has taken the keys in the same tick (the shell sets a ref when it leaves this screen or starts the save). Read at the top of every key. */
  blocked?: () => boolean;
  /** A failure text (a save that did not work), shown in red in the card, under the options. */
  notice?: string;
  /** What the shell waits for (the save, or the sync after it), with the spinner, above the hints. */
  progress?: string;
  /** Yes, by Enter on it or by `y`: turn the feature on, or open Settings. */
  onConfirm: () => void;
  /** Not now, by Enter on it or by `n`, or Escape: back to Home. */
  onBack: () => void;
}

/** What a page shows in place of its content when its feature is off or no CLI is checked: the shared `ConfirmDialog` with the page's words and Yes / Not now. */
export function TurnOnPrompt({ feature, kind, onConfirm, onBack, ...rest }: TurnOnPromptProps) {
  const { title, ...text } = TURN_ON_TEXTS[feature];
  const words = kind === "no-cli" ? NO_CLI_TEXT : text;
  return <ConfirmDialog title={title} {...words} options={OPTIONS} onChoose={(id) => { if (id === "yes") onConfirm(); else onBack(); }} onBack={onBack} {...rest} />;
}
