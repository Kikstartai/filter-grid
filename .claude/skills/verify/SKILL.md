---
name: verify
description: Check a change by using the filter-grid demo in a real browser, as a visitor would. Use before committing a change to what the packages or the demo do, or when asked to run the demo or take a screenshot of it. Not for changes to docs or tests alone.
---

# Verify a change in the demo

1. From the repo root, run `bun run build`. Do this after every change: the next step serves the last build.
2. In `apps/demo`, start `bun x next start -p 3055` in the background. Another port than 3040 keeps you off a server that is already running. Stop it when you are done.
3. Open a page that shows the change and use it as a visitor would, at desktop size and at 375 by 812. Then try to break it: odd input, Escape halfway, the same thing twice, Back and reload.
   - In the desktop app, use the Browser pane.
   - In a cloud session, use Playwright from `apps/demo` with `executablePath: process.env.CHROME_PATH`. Put the script in `apps/demo/test-results/`, which git ignores.
4. Look at a screenshot and check the console for errors.
5. Say what you did, what it showed, and, in one line, any check the change still needs on a local machine (`CLAUDE.md` says when to name one). If the demo did not build or start, give the error.

## Which pages work

| Database            | Pages                                                              |
| ------------------- | ------------------------------------------------------------------ |
| Not needed          | `/memory`, `/editing`, `/features`, `/localized/af`, `/components` |
| Needed (local only) | `/orders`, `/storefront`, `/restyled`, `/rtl`                      |

- In a cloud session, use a page from the first row.
- Without a database, the second row's pages still open, but show no rows.
- On a local machine, moving or editing an order on `/orders` writes to the hosted database. Put back what you change.
