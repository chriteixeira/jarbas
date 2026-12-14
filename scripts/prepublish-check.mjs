// Run by `npm publish` (prepublishOnly): refuses unless the working tree is clean and HEAD is exactly the tag v<package version>.
// Git is started with argument arrays, never a shell string. No dependency.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const tag = `v${version}`;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

function refuse(reason) {
  process.stderr.write(`Not published: ${reason}\n`);
  process.exit(1);
}

if (git("status", "--porcelain") !== "") refuse("the working tree is not clean.");
if (!git("tag", "--points-at", "HEAD").split("\n").includes(tag)) refuse(`HEAD is not the tag ${tag}.`);
