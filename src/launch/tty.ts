/** A terminal name as `ps` prints it (`ttys003`, `pts/3`): letters and digits, maybe in parts split by `/`. `??`, `?`, and anything else do not fit. */
const TTY = /^[A-Za-z0-9]+(?:\/[A-Za-z0-9]+)*$/;
const TTY_MAX = 32;

/** True for a terminal name that may be used in an argument: the strict pattern, 32 characters at most. Pure. */
export function isTtyName(name: string): boolean {
  return name.length <= TTY_MAX && TTY.test(name);
}
