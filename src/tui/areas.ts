/** The ids of the areas Home opens. */
export type AreaId = "sessions" | "mcp";

/** One area of Home: a screen the user can open, with the number that opens it directly. */
export interface Area {
  id: AreaId;
  label: string;
  number: number;
}

/**
 * The areas, in the order Home lists them. A new area (Skills, Settings) is one more item with the next number, plus its screen in
 * `App`; Home draws whatever this returns, the way the "Open in" menu draws `openTargets()`. Numbers `1` to `9` are keys, so there are at most nine.
 */
export const AREAS: readonly Area[] = [
  { id: "sessions", label: "Sessions", number: 1 },
  { id: "mcp", label: "MCP servers", number: 2 },
];

/** The area a typed key opens: a single digit that is an area's number. Anything else (a paste of two digits, `0`, a letter) is none. */
export function areaForDigit(input: string, areas: readonly Area[] = AREAS): Area | undefined {
  return /^[1-9]$/.test(input) ? areas.find((area) => area.number === Number(input)) : undefined;
}
