# Security

## Reporting a problem

Please do not open a public issue for a security problem.

Report it privately on GitHub: open the [Security tab](https://github.com/chriteixeira/jarbas/security) of this repository and choose "Report a vulnerability". Say what you did, what happened, and which Jarbas version (`jarbas --version`) and system you use. Do not include session titles, prompts, or tokens.

You get an answer within a week. Jarbas is maintained by one person in spare time.

## Supported versions

Only the latest version on npm gets fixes. A fix is released as a new version.

## What counts

Jarbas starts the native CLIs on your machine and keeps session metadata in `~/.jarbas`. Examples of a security problem:

- Jarbas starts a program or a command you did not choose.
- Jarbas stores, prints, or sends something [docs/privacy.md](docs/privacy.md) says it does not.
- A session ID, a folder name, or a file written by another program makes Jarbas do something unsafe.

A problem in Claude Code, Codex, or OpenCode itself belongs to that project.
