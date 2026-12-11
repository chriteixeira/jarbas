import { FEATURES } from "../../config/setup.js";
import type { Feature, SetupChoice } from "../../config/setup.js";
import type { AreaId } from "./areas.js";

/** What a page shows in place of its content: the question to turn its feature on, or the note that no CLI is checked. */
export type PromptKind = "turn-on" | "no-cli";

/** The features with no page of their own: Show running sessions only adds a mark to the Sessions list, and Show usage limits only reads what other pages show. */
const NO_PAGE: readonly Feature[] = ["running", "limits"];

/** A feature that a page needs and can ask to turn on. */
export type PageFeature = Exclude<Feature, "running" | "limits">;

/** The page features, in the order of `FEATURES`. */
export const PAGE_FEATURES: readonly PageFeature[] = FEATURES.filter((feature): feature is PageFeature => !NO_PAGE.includes(feature));

/** The feature each page needs, by area. Settings needs none. */
export const FEATURE_OF_AREA: Partial<Record<AreaId, PageFeature>> = { sessions: "sync", mcp: "mcp", skills: "skills" };

/**
 * What a page that needs `feature` shows under the saved choice. With no CLI checked nothing can run, so the page says so (and points to
 * Settings). With a CLI checked and the feature off the page asks to turn it on. Otherwise the page is as usual. With no saved choice
 * (the first start) the Setup screen is the one shown, so there is no prompt.
 */
export function promptKind(saved: SetupChoice | undefined, feature: Feature): PromptKind | undefined {
  if (saved === undefined) return undefined;
  if (saved.clis.length === 0) return "no-cli";
  return saved.features.includes(feature) ? undefined : "turn-on";
}

/** The saved choice with `feature` added. The CLIs and the order of the features that were there stay as they are. */
export function withFeatureOn(saved: SetupChoice, feature: Feature): SetupChoice {
  return { clis: saved.clis, features: [...saved.features, feature] };
}
