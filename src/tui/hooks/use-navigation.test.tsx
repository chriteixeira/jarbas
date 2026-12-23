import { afterEach, describe, expect, it, vi } from "vitest";
import { Text } from "ink";
import { cleanup, render } from "ink-testing-library";
import type { Provider } from "../../catalog/catalog.js";
import type { SetupChoice } from "../../config/setup.js";
import type { AccountResult } from "../../inventory/account/account-read.js";
import type { AreaKey } from "../../inventory/rows.js";
import type { AccountProvider } from "../../providers/account.js";
import type { Screen } from "../lib/areas.js";
import { useNavigation } from "./use-navigation.js";

afterEach(() => { cleanup(); });

type Navigation = ReturnType<typeof useNavigation>;

const SAVED: SetupChoice = { clis: ["claude-code", "codex"], features: ["mcp", "skills"] };
const READ: AccountResult = { state: "read", outcome: "read", account: { type: "subscription", service: "claude", email: "a@example.com", organization: "Org", plan: "max", limits: [] } };
const FAILED: AccountResult = { state: "read", outcome: "failed" };
const NOT_CHECKED: AccountResult = { state: "not-checked" };

interface Options {
  screen?: Screen;
  agent?: Provider;
  busy?: boolean;
  /** What each agent's overview reads (`overview.reads`); absent reads as `mcp` and `skills` for every agent. */
  reads?: readonly AreaKey[];
  /** The CLIs whose overview shows the account (`overview.hasAccount`). */
  withAccount?: readonly Provider[];
  /** The account results the store already holds. */
  stored?: Partial<Record<AccountProvider, AccountResult>>;
  /** True before the first save: the saved choice is undefined. */
  unsaved?: boolean;
}

/**
 * The hook in a component with fakes for everything it holds or starts. `log` is every call the hook made, in order, so a test pins the order. The fake
 * `probe.enter` and `probe.leave` record the screen the getter shows at that moment (`@screen`), which pins that the switch is visible before its effects.
 */
function draw(options: Options = {}) {
  const { screen = "home", agent = "claude-code", reads = ["mcp", "skills"], withAccount = ["claude-code", "codex"] } = options;
  const log: string[] = [];
  const world = { busy: options.busy ?? false, stored: options.stored ?? {} };
  const api: { nav?: Navigation } = {};
  const nav = (): Navigation => { if (!api.nav) throw new Error("not drawn"); return api.nav; };
  function Host() {
    const navigation = useNavigation({
      start: { screen, agent },
      saved: { get: () => (options.unsaved === true ? undefined : SAVED) },
      overview: {
        reads: (saved, provider) => { log.push(`overview.reads:${provider}:${String(saved === SAVED)}`); return reads; },
        hasAccount: (saved, provider): provider is AccountProvider => saved === SAVED && withAccount.includes(provider),
      },
      shell: {
        busy: { isBusy: () => world.busy },
        probe: {
          enter: (next) => { log.push(`probe.enter:${next}@${nav().getScreen()}`); },
          enterAgent: (provider, areas) => { log.push(`probe.enterAgent:${provider}:${areas.join("+")}@${nav().getScreen()}`); },
          leave: (from) => { log.push(`probe.leave:${from}@${nav().getScreen()}`); },
        },
        accounts: {
          getAccounts: () => world.stored,
          readOne: (provider) => { log.push(`accounts.readOne:${provider}`); },
          abortOne: (provider) => { log.push(`accounts.abortOne:${provider}`); },
        },
        updates: { start: () => { log.push("updates.start"); } },
      },
      clear: { setupNotice: () => { log.push("clear.setupNotice"); }, promptNotice: () => { log.push("clear.promptNotice"); } },
      reads: { readRunning: () => { log.push(`reads.readRunning@${nav().getScreen()}`); } },
    });
    api.nav = navigation;
    return <Text>{`screen:${navigation.screen} agent:${navigation.agent}`}</Text>;
  }
  const view = render(<Host />);
  return { ...view, log, world, nav };
}

describe("useNavigation, goTo", () => {
  it("starts on the screen and the agent it is given", () => {
    const view = draw({ screen: "settings", agent: "codex" });
    expect(view.nav().getScreen()).toBe("settings");
    expect(view.nav().getAgent()).toBe("codex");
    expect(view.lastFrame()).toBe("screen:settings agent:codex");
  });

  it("a switch to the screen already shown does nothing: no notice cleared, nothing left, entered, or started", () => {
    const view = draw({ screen: "home" });
    view.nav().goTo("home");
    expect(view.log).toEqual([]);
    view.nav().goTo("mcp");
    view.log.length = 0;
    view.nav().goTo("mcp");
    expect(view.log).toEqual([]);
    expect(view.nav().getScreen()).toBe("mcp");
  });

  it("an area: the screen is set first, then the prompt notice is cleared, the old screen left, and the new one entered", () => {
    const view = draw();
    view.nav().goTo("mcp");
    expect(view.log).toEqual(["clear.promptNotice", "probe.leave:home@mcp", "probe.enter:mcp@mcp"]);
  });

  it("the getter shows the new screen at once, in the same tick, and a second switch to it does nothing", () => {
    const view = draw();
    view.nav().goTo("skills");
    expect(view.nav().getScreen()).toBe("skills");
    view.log.length = 0;
    view.nav().goTo("skills");
    expect(view.log).toEqual([]);
  });

  it("the Setup screen: clears its own notice first, then the prompt's, and is not Home, so no update check starts", () => {
    const view = draw();
    view.nav().goTo("settings");
    expect(view.log).toEqual(["clear.setupNotice", "clear.promptNotice", "probe.leave:home@settings", "probe.enter:settings@settings"]);
  });

  it("the setup notice is cleared only on a switch to the Setup screen", () => {
    const view = draw({ screen: "settings" });
    view.nav().goTo("home");
    view.nav().goTo("sessions");
    view.nav().goTo("home");
    expect(view.log.filter((line) => line === "clear.setupNotice")).toEqual([]);
    expect(view.log.filter((line) => line === "clear.promptNotice")).toHaveLength(3);
  });

  it("Home again: the update check starts last, after the area was left", () => {
    const view = draw({ screen: "mcp" });
    view.nav().goTo("home");
    expect(view.log).toEqual(["clear.promptNotice", "probe.leave:mcp@home", "probe.enter:home@home", "updates.start"]);
  });

  it("the update check starts on a return to Home from the Setup screen too (the first save goes Home)", () => {
    const view = draw({ screen: "settings" });
    view.nav().goTo("home");
    expect(view.log).toContain("updates.start");
  });

  it("the update check starts only on a return to Home: not for an area, the Setup screen, or an overview", () => {
    const view = draw();
    for (const next of ["sessions", "mcp", "skills", "settings", "agent"] as const) {
      view.nav().goTo(next);
      expect(view.log, next).not.toContain("updates.start");
    }
  });

  it("an overview: the agent's own reads start, narrowed to it, and the account is read when the store has none", () => {
    const view = draw({ agent: "codex" });
    view.nav().goTo("agent");
    expect(view.log).toEqual([
      "clear.promptNotice", "probe.leave:home@agent",
      "overview.reads:codex:true", "probe.enterAgent:codex:mcp+skills@agent",
      "accounts.readOne:codex",
    ]);
  });

  it("an overview reads no account when the store holds a read result (a read, or a failed read), and reads one that was not checked", () => {
    for (const [stored, reads] of [[READ, false], [FAILED, false], [NOT_CHECKED, true]] as const) {
      const view = draw({ agent: "claude-code", stored: { "claude-code": stored } });
      view.nav().goTo("agent");
      expect(view.log.includes("accounts.readOne:claude-code"), JSON.stringify(stored)).toBe(reads);
      expect(view.log).toContain("probe.enterAgent:claude-code:mcp+skills@agent");
    }
  });

  it("an overview reads no account for a CLI whose page shows none (not checked in Settings, or no reader)", () => {
    const view = draw({ agent: "opencode", withAccount: ["claude-code"], reads: [] });
    view.nav().goTo("agent");
    expect(view.log).toEqual(["clear.promptNotice", "probe.leave:home@agent", "overview.reads:opencode:true", "probe.enterAgent:opencode:@agent"]);
  });

  it("leaving an overview: its own account read is aborted after the area it was left, then Home's update check starts", () => {
    const view = draw({ agent: "codex", screen: "agent" });
    view.nav().goTo("home");
    expect(view.log).toEqual(["clear.promptNotice", "probe.leave:agent@home", "accounts.abortOne:codex", "probe.enter:home@home", "updates.start"]);
  });

  it("leaving an overview of a CLI with no account reader aborts no read", () => {
    const view = draw({ agent: "opencode", screen: "agent" });
    view.nav().goTo("home");
    expect(view.log.some((line) => line.startsWith("accounts.abortOne"))).toBe(false);
  });

  it("an account read is aborted only when an overview is left: leaving an area after the agent was shown aborts nothing", () => {
    const view = draw({ agent: "codex" });
    view.nav().openAgent("codex");
    view.nav().goTo("home");
    view.nav().goTo("mcp");
    view.nav().goTo("home");
    expect(view.log.filter((line) => line.startsWith("accounts.abortOne"))).toEqual(["accounts.abortOne:codex"]);
  });

  it("goTo does not look at the busy guard: a save that is busy goes Home through it", () => {
    const view = draw({ screen: "settings", busy: true });
    view.nav().goTo("home");
    expect(view.nav().getScreen()).toBe("home");
    expect(view.log).toContain("updates.start");
  });
});

describe("useNavigation, openArea", () => {
  it("Sessions from Home: the running read starts first, in the same tick, then the switch", () => {
    const view = draw();
    view.nav().openArea("sessions");
    expect(view.log).toEqual(["reads.readRunning@home", "clear.promptNotice", "probe.leave:home@sessions", "probe.enter:sessions@sessions"]);
  });

  it("another area starts no running read", () => {
    const view = draw();
    view.nav().openArea("mcp");
    expect(view.log).toEqual(["clear.promptNotice", "probe.leave:home@mcp", "probe.enter:mcp@mcp"]);
  });

  it("Settings: the Setup screen's notice is cleared, and no running read starts", () => {
    const view = draw();
    view.nav().openArea("settings");
    expect(view.log).toEqual(["clear.setupNotice", "clear.promptNotice", "probe.leave:home@settings", "probe.enter:settings@settings"]);
  });

  it("Sessions while Sessions is already shown: no running read and no switch", () => {
    const view = draw({ screen: "sessions" });
    view.nav().openArea("sessions");
    expect(view.log).toEqual([]);
  });

  it("is refused while the shell is busy: nothing starts, the screen stays", () => {
    const view = draw({ busy: true });
    view.nav().openArea("sessions");
    view.nav().openArea("mcp");
    expect(view.log).toEqual([]);
    expect(view.nav().getScreen()).toBe("home");
  });

  it("two digits in the same tick: the second finds Sessions shown and starts no second read", () => {
    const view = draw();
    view.nav().openArea("sessions");
    view.nav().openArea("sessions");
    expect(view.log.filter((line) => line.startsWith("reads.readRunning"))).toHaveLength(1);
  });
});

describe("useNavigation, openRestore", () => {
  it("from Settings shows the Restore page, which reads nothing, and back to Settings clears the Setup screen's notice and starts no update check", () => {
    const view = draw({ screen: "settings" });
    view.nav().openRestore();
    expect(view.nav().getScreen()).toBe("restore");
    view.nav().goTo("settings");
    expect(view.log).toEqual([
      "clear.promptNotice", "probe.leave:settings@restore", "probe.enter:restore@restore",
      "clear.setupNotice", "clear.promptNotice", "probe.leave:restore@settings", "probe.enter:settings@settings",
    ]);
  });

  it("is refused while the shell is busy, and before the first save (nothing may run then): the screen stays, nothing starts", () => {
    for (const options of [{ busy: true }, { unsaved: true }]) {
      const view = draw({ screen: "settings", ...options });
      view.nav().openRestore();
      expect(view.log, JSON.stringify(options)).toEqual([]);
      expect(view.nav().getScreen()).toBe("settings");
      view.unmount();
    }
  });
});

describe("useNavigation, openAgent", () => {
  it("sets the agent before the switch, so the reads it starts are for that agent", () => {
    const view = draw({ agent: "claude-code" });
    view.nav().openAgent("codex");
    expect(view.nav().getAgent()).toBe("codex");
    expect(view.nav().getScreen()).toBe("agent");
    expect(view.log).toEqual([
      "clear.promptNotice", "probe.leave:home@agent",
      "overview.reads:codex:true", "probe.enterAgent:codex:mcp+skills@agent",
      "accounts.readOne:codex",
    ]);
  });

  it("is refused while the shell is busy: the agent and the screen stay, nothing starts", () => {
    const view = draw({ agent: "claude-code", busy: true });
    view.nav().openAgent("codex");
    expect(view.log).toEqual([]);
    expect(view.nav().getAgent()).toBe("claude-code");
    expect(view.nav().getScreen()).toBe("home");
  });

  it("while an overview is shown it does nothing, as a switch to the screen already shown: the agent stays", () => {
    const view = draw({ agent: "claude-code" });
    view.nav().openAgent("claude-code");
    view.log.length = 0;
    view.nav().openAgent("codex");
    expect(view.log).toEqual([]);
    expect(view.nav().getAgent()).toBe("claude-code");
  });

  it("draws the new screen and agent with the next render", async () => {
    const view = draw();
    view.nav().openAgent("opencode");
    await vi.waitFor(() => { expect(view.lastFrame()).toBe("screen:agent agent:opencode"); });
  });
});
