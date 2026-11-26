import type { Command } from "commander";
import { CLI_NAMES, resumeCommand } from "../launch/command.js";
import type { ResumeCommand } from "../launch/command.js";
import { checkRequest, decodePayload } from "../launch/native-payload.js";
import type { NativeRequest } from "../launch/native-payload.js";
import { describeOutcome, exitCodeFor, isExistingDirectory, runGuarded } from "../launch/open.js";
import { spawnNative } from "../launch/spawn.js";
import { OPEN_NATIVE_COMMAND } from "../launch/self-command.js";
import { isExecutableFile } from "../providers/cli-detect.js";
import type { CliContext } from "./context.js";

/** The one line `open-native` prints for any request it refuses. It never quotes the payload. */
export const OPEN_NATIVE_REFUSAL = "Cannot open: the request is not valid.";

/** The environment the native CLI starts with: Mirante's own, with only `PATH` replaced by the request's, when it has one. */
function childEnvironment(request: NativeRequest, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv | undefined {
  return request.pathEnv === undefined ? undefined : { ...env, PATH: request.pathEnv };
}

/** Every check of an untrusted request; the command to run when all of them pass. */
async function commandFor(parts: string[], env: NodeJS.ProcessEnv): Promise<{ request: NativeRequest; command: ResumeCommand } | undefined> {
  const [payload] = parts;
  if (parts.length !== 1 || payload === undefined) return undefined;
  const request = decodePayload(payload);
  if (!request || !(await checkRequest(request, { isDirectory: isExistingDirectory, isExecutableFile }))) return undefined;
  try {
    const target = { provider: request.provider, nativeSessionId: request.id, projectPath: request.cwd, missing: false };
    const childEnv = childEnvironment(request, env);
    return { request, command: { ...resumeCommand(target, request.cliPath), ...(childEnv ? { env: childEnv } : {}) } };
  } catch {
    return undefined;
  }
}

/**
 * True when a root option (`--catalog`, `--config`) was given on the command line: this command uses
 * none, and "nothing but the payload influences it" holds only if it refuses them.
 */
function givenRootOption(command: Command): boolean {
  const root = command.parent;
  return root !== null && root.options.some((option) => root.getOptionValueSource(option.attributeName()) === "cli");
}

/**
 * `open-native` must see its arguments untouched. Commander would otherwise read `-h`, `--help`, `-V`,
 * and the root options (`--catalog`, `--config`) after the command name, and `--` as the end of the
 * options. So when the command name is the first argument the root hands everything after it over
 * unparsed, and the command itself takes every argument as a plain word. (A root option written
 * before the name is read by the root and refused in the action.)
 */
function takeArgumentsUnparsed(program: Command, command: Command): void {
  const parseRoot = program.parseOptions.bind(program);
  program.parseOptions = (args) => (args[0] === OPEN_NATIVE_COMMAND ? { operands: [OPEN_NATIVE_COMMAND], unknown: args.slice(1) } : parseRoot(args));
  command.parseOptions = (args) => ({ operands: [], unknown: args });
}

/**
 * `mirante open-native <payload>`, hidden from help. A new iTerm2 tab runs it: the payload is the
 * lowercase hex of `{ cwd, provider, id, cliPath, pathEnv? }`, written by the iTerm2 opener. It accepts
 * exactly one argument, the payload: no help flag, no option, no root option, and nothing else
 * influences it. The payload is read as untrusted input (`decodePayload`, then the folder and the CLI
 * file are checked), the arguments come from `resumeCommand`, and the native CLI starts through the same
 * spawn and signal guard as an open in place. Its environment is Mirante's own with `PATH` replaced by
 * the payload's `pathEnv` (a CLI that is a `#!/usr/bin/env node` script needs `node` on it, and a new
 * tab does not have the parent's `PATH`): the one deliberate exception to an unchanged environment.
 * Mirante exits with the child's code. A refused request prints one fixed line and exits 1.
 */
export function registerOpenNative(program: Command, context: CliContext): void {
  const command = program.command(OPEN_NATIVE_COMMAND, { hidden: true })
    .description("Resume one session from an encoded request (used by the iTerm2 targets).")
    .helpOption(false)
    // Every word is collected as an argument and checked below, so Commander never prints one back.
    .argument("[payload...]")
    .allowUnknownOption();
  takeArgumentsUnparsed(program, command);
  command.action(context.action(async (parts: string[], _options: unknown, self: Command) => {
    const checked = givenRootOption(self) ? undefined : await commandFor(parts, context.env);
    if (!checked) {
      context.writeError(`${OPEN_NATIVE_REFUSAL}\n`);
      context.setExitCode(1);
      return;
    }
    const outcome = await runGuarded(checked.command, { listers: [], spawn: context.deps.launchSpawn ?? spawnNative });
    if (outcome.failed) context.writeError(`${describeOutcome(CLI_NAMES[checked.request.provider], outcome)}\n`);
    context.setExitCode(exitCodeFor(outcome));
  }));
}
