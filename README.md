# InterDimensional Association of Historic Overwatch - Δ Delta Dimension Δ

The Delta seed of IDAHO (the InterDimensional Association of Historic Overwatch): a simulated Overwatch league with a public website, built on the same design as the Blaseball ODL site
(`theperidotian-odl/blaseball`): a private Google Sheet as the control panel, a GitHub Actions job that simulates and reveals
matches on the real clock, a static site on GitHub Pages, and Discord posts.

**Status:** build step 2 of 8. The page shell, time-of-day theme, team branding, contrast checker and workflows are in place,
with a hello page. The match engine, the sheet link and the job come next.

## What's here

| Path | What it is |
|---|---|
| `site/` | The public website: plain HTML, CSS and JavaScript, no build step. `theme.js` sets the time-of-day colours, `branding.js` + `branding.json` the team colours, emoji and the Your team / Colorblind / Light-Dark controls. |
| `site/branding.json` | One entry per team: code, name, emoji, primary and secondary colour. **The current list is a placeholder.** |
| `tools/contrast.mjs` | Checks every colour pair in the palettes against WCAG AA. Run `npm run contrast` after any palette change. |
| `.github/workflows/sim.yml` | Publishes the site when `site/` changes on `main`. Its match-day schedule is switched off until the match job exists. |
| `.github/workflows/ticker.yml` | Starts the sim every 5 minutes on match days (works around GitHub's unreliable cron). Switched off for now. |
| `.github/workflows/test.yml` | Typecheck and tests on every push. |

## Preview a time of day

Add `?tod=dawn`, `?tod=morning`, `?tod=midday`, `?tod=afternoon` or `?tod=night` (or a time such as `?tod=10:57`) to any page address.

## Rules for this repository

- Nothing goes to `main` without the commissioner's OK: pushing to `main` republishes the site.
- Never commit player attributes, the seed, or anything that lets someone work out results early. Never print the Discord webhook.
- No games Friday to Sunday unless a specific date is approved.

After a publish, viewers may see the old page for up to 10 minutes; a hard refresh fixes it.

If the repository has no activity for 60 days, GitHub switches off scheduled workflows. To switch them back on: open the
repository on GitHub, go to **Actions**, pick the workflow, and press **Enable workflow**.

## Locked results

Ten minutes before an official match starts, the match job saves it in `data/results` and no later build plays it again
(`src/locks.ts`). Editing the Command Center only changes matches that are not locked yet. Until a match ends its file is
encrypted (`.lock`); then it becomes `.json.gz`, the same data its match page shows. Don't edit or delete these files.

## Match history

`data/history.json` (`src/history.ts`) is the permanent list of who played for whom: every finished official match, with both
teams' players on each map and the result. The match job adds matches as they end and never changes one that is there. A player's
teams and the record of every pair of teammates are worked out from it (`npm run history -- <folder>` writes both as CSV).
Season 0 is already in it, with Players tab IDs, so later renames and moves don't matter. Exhibitions are never in it, and a new competition's
job must add its matches too (`addToHistory`). Don't delete it: player chemistry
(`src/chemistry.ts`) is worked out from it. Add a line to `SEASONS` there when a new season starts, so older results fade.
The site shows it in the player pop-up (`site/player.js`), which opens from any element with `data-p="<player name>"`.

## The Archive

A finished competition is frozen in `data/archive/<id>/` (`src/archive.ts`): teams, draw, results, standings, rosters, stats and
logos, plus a fingerprint of each match file in `data/results`. The Archive page, and the Schedule, Stats and match pages for as
long as they show that competition, use this copy, so nothing changed later in the Command Center alters it. The build never
writes to it; don't edit it. The next competition must save its matches under new ids (Season 0 owns `AMER-A-1-1` and so on).

## Discord posts

Each finished **official** match (never an exhibition) is posted to Discord once, and on Contenders group days the group
standings go out at 4:20 PM Eastern (matches still going then are left out). Ported from the Blaseball league's announce job.

- `src/discord.ts`: the post layout (top line with the stage, team 1 first in the title, emoji map line score, one line per
  map, the MVP, the winner's logo and colour, the sim date) and the ledger `data/announce.json`.
- The match job records each match as it reveals it (`queueResult(resultPost(...))`, and `queueStandings(groupDayPost(...))`
  for the day); the `announce` job in `sim.yml` posts what is due after the site is published.
- `npm run announce -- --dry-run` prints what would be sent; `--baseline` marks everything waiting as posted and sends nothing.
- The webhook is read only from the `DISCORD_WEBHOOK_URL` secret and is never printed. If it ever leaks, delete it in Discord,
  make a new one and replace the secret.
