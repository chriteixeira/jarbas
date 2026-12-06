import path from "node:path";
import { z } from "zod";
import { isNativeId, nativeIdSchema, providerSchema } from "../catalog/catalog.js";
import type { Provider } from "../catalog/catalog.js";
import { CLI_NAMES } from "./command.js";

/**
 * What a new terminal tab needs to resume one session: the folder, the provider, the native session ID,
 * and the absolute path of its CLI (the tab does not inherit Jarbas's PATH, so the parent finds it), and
 * the parent's own `PATH` value. A CLI that is a `#!/usr/bin/env node` script (Codex installed through npm
 * or nvm) needs `node` on the PATH, which a new tab does not have. It travels as lowercase hex of its JSON,
 * so the command text stays inside its safe alphabet.
 */
export interface NativeRequest {
  cwd: string;
  provider: Provider;
  id: string;
  cliPath: string;
  /** The parent's `PATH`. Optional: `open-native` replaces only `PATH` of the child's environment with it, and carries nothing else. */
  pathEnv?: string;
}

/** The longest payload `open-native` reads, in hex characters (16384 bytes of JSON: a long `PATH`, a deep folder, and the rest fit). */
export const PAYLOAD_MAX_HEX = 32768;

/** The longest `PATH` value a payload may carry, in characters. */
export const PATH_ENV_MAX_CHARS = 4096;

/** A non-empty value of at most `PATH_ENV_MAX_CHARS` characters with no control character (a newline or an escape sequence could not belong to a `PATH`). */
const pathEnvSchema = z.string().min(1).max(PATH_ENV_MAX_CHARS).refine((value) => !/\p{Cc}/u.test(value));

const HEX = /^(?:[0-9a-f]{2})+$/;

const requestSchema = z.object({
  cwd: z.string().min(1).refine(path.isAbsolute),
  provider: providerSchema,
  id: nativeIdSchema,
  cliPath: z.string().min(1).refine(path.isAbsolute),
  pathEnv: pathEnvSchema.optional(),
}).strict();

/**
 * The hex payload for `request`, or undefined when it would be longer than `PAYLOAD_MAX_HEX` or its
 * `pathEnv` is one `decodePayload` would refuse (too long, or with a control character). Only the known
 * fields are written, and `pathEnv` only when there is one. Pure.
 */
export function encodePayload(request: NativeRequest): string | undefined {
  const { cwd, provider, id, cliPath, pathEnv } = request;
  if (pathEnv !== undefined && !pathEnvSchema.safeParse(pathEnv).success) return undefined;
  const hex = Buffer.from(JSON.stringify({ cwd, provider, id, cliPath, ...(pathEnv !== undefined ? { pathEnv } : {}) }), "utf8").toString("hex");
  return hex.length <= PAYLOAD_MAX_HEX ? hex : undefined;
}

/**
 * Reads a payload as untrusted input and returns the request only when every rule holds: at most
 * `PAYLOAD_MAX_HEX` characters of lowercase hex in whole bytes, valid UTF-8 JSON, exactly the four
 * fields and an optional `pathEnv` (non-empty, no control character, at most `PATH_ENV_MAX_CHARS` characters), a known provider, a session ID of that provider's shape (`isNativeId`), absolute
 * paths, and a CLI whose file name is the provider's program name. Pure: the file system is checked
 * by `checkRequest`. Never throws.
 */
export function decodePayload(hex: string): NativeRequest | undefined {
  if (hex.length > PAYLOAD_MAX_HEX || !HEX.test(hex)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(hex, "hex")));
  } catch {
    return undefined;
  }
  const parsed = requestSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const request = parsed.data;
  if (!isNativeId(request.provider, request.id)) return undefined;
  // The name as given, not the link target: the native installer links `claude` to a file named after its version.
  return path.basename(request.cliPath) === CLI_NAMES[request.provider] ? request : undefined;
}

/** The file system checks of a request, injected so tests can decide them. */
interface RequestChecks {
  isDirectory: (directory: string) => Promise<boolean>;
  isExecutableFile: (file: string) => Promise<boolean>;
}

/** True when the folder is an existing directory and the CLI an existing executable file. Never throws. */
export async function checkRequest(request: NativeRequest, checks: RequestChecks): Promise<boolean> {
  try {
    return (await checks.isDirectory(request.cwd)) && (await checks.isExecutableFile(request.cliPath));
  } catch {
    return false;
  }
}
