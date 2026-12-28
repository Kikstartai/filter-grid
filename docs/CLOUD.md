# Cloud sessions

Claude Code can work on this repository in a cloud VM. It has no database, so write the code there and, when a change could break them, run `test:db` and `e2e` on a local machine before merging. `typecheck`, `lint`, `test` and `test:browser` need no database.

## Packages

A cloud session starts from a fresh clone, so the `SessionStart` hook in `.claude/settings.json` runs `bun install` there. It does nothing on a local machine. Threads in a Claude project do not run the hook, so run `bun install` first.

bun 1.3.4 could not install packages through the cloud's proxy ([oven-sh/bun#25541](https://github.com/oven-sh/bun/issues/25541)). If an install fails there with 401 errors, check `bun --version` and update it.

## Browser tests

`test:browser` uses the Chrome already on the VM, through the `CHROME_PATH` variable the VM sets, so it needs no browser download. If `CHROME_PATH` is not set, it uses the browser Playwright installed.

## Branches

The cloud's proxy refuses to delete a branch on GitHub. Do not try; a merged branch can stay, so do not ask the user to delete it.

## Database

For now, `test:db`, `e2e` and `e2e:dev` run on a local machine only. We may revisit this. What stands in the way:

- **The connection is untested.** The demo and its tests use `pg`, a direct Postgres connection. A cloud VM's internet traffic goes through an HTTP/HTTPS proxy, and Anthropic's docs do not say whether port 5432 gets through. Neon's HTTP driver may work where `pg` does not, so another project reaching Neon from the cloud does not settle it.
- **The tests write.** `e2e` moves real orders and `test:db` creates and drops a table, so parallel sessions need a database each.
- **The connection string is a secret**, and anyone who uses the environment can read its variables.

To revisit, first check from a cloud session whether a direct connection to Neon opens. If it does, give the cloud its own Neon database or branch. If not, the VM can run its own Postgres, but the preinstalled version is 16 and the migrations need 17 or later.
