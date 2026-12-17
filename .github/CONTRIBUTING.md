# Contributing to Vibench

Issues and pull requests are welcome.

## License and CLA

Vibench is licensed under the AGPLv3 with an additional permission for the Claude Agent SDK (see [LICENSE](../LICENSE)). Before your pull request can be merged you need to agree to the [Contributor License Agreement](CLA.md): tick the CLA box in the pull request description. The CLA lets the maintainer also offer Vibench under commercial licenses; you keep the copyright in your work.

New dependencies must be compatible with the AGPLv3. Proprietary libraries need a section 7 exception in LICENSE, so ask in an issue before adding one.

## Working on the code

The development conventions are in [AGENTS.md](../AGENTS.md) at the repository root and in the `AGENTS.md` of each app and package. Read the one for the module you are changing first.

Before opening a pull request, run from the repository root:

```bash
pnpm test --changed
pnpm typecheck
```

## Trademarks

Forks are welcome under the license, but they need their own name. See [TRADEMARK.md](TRADEMARK.md).
