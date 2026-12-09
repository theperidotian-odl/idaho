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
