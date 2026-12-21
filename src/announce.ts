// Posts finished official matches and the daily standings to Discord (see src/discord.ts for what a post looks like).
// Run by the "announce" job in sim.yml after the site is published, so every link in a post works.
//   npm run announce                 post what is due
//   npm run announce -- --dry-run    print what would be sent; changes nothing, sends nothing
//   npm run announce -- --baseline   mark everything waiting as posted and send nothing (once, before going live)
//   npm run announce -- --test       send one sample match post, marked as a test (touches no ledger)
// The webhook address comes only from the DISCORD_WEBHOOK_URL secret. It is never printed, logged or written to a file.
import { pathToFileURL } from "node:url";
import { postTeam, type ResultPost } from "./discord.js";
import { ANNOUNCE_FILE, SITE_URL, announce, baseline, loadAnnounce, matchEmbed, saveAnnounce, standingsEmbed, webhookSender, type Embed } from "./discord.js";

/** Team code -> logo version, for logos on the published site (logos.json, written at deploy). Empty if it can't be read. */
async function siteLogos(siteUrl: string): Promise<Map<string, string>> {
  try {
    const r = await fetch(`${siteUrl.replace(/\/+$/, "")}/logos.json`);
    if (!r.ok) return new Map();
    const j = (await r.json()) as { logos?: Record<string, string> };
    return new Map(Object.entries(j.logos ?? {}));
  } catch { return new Map(); }
}

/** A made-up result for the test post (commissioner's request, 2026-12-14). */
const SAMPLE: ResultPost = {
  id: "test", endMs: 0, competition: "Contenders Season 0", region: "AMER", stage: "Group A", day: 1, w: 1, mvp: "Ludwig", sim: Date.UTC(2017, 5, 26, 15),
  t1: postTeam({ id: "TL", name: "Team Liquid", emoji: "🐴" }, "🟦"), t2: postTeam({ id: "SWL", name: "Swole Patrol", emoji: "💪" }, "🟥"),
  maps: [{ mode: "Control", map: "Ilios", w: 1, sc: [2, 1] }, { mode: "Assault", map: "Hanamura", w: 2, sc: [1, 2] },
    { mode: "Hybrid", map: "King's Row", w: 1, sc: [3, 2] }, { mode: "Escort", map: "Dorado", w: 1, sc: [3, 2] }],
};

async function main(): Promise<void> {
  const args = process.argv.slice(2), now = Date.now();
  const file = loadAnnounce(ANNOUNCE_FILE);
  if (args.includes("--baseline")) {
    const n = file.pending.length + file.pendingDays.length;
    saveAnnounce(ANNOUNCE_FILE, baseline(file, now));
    console.log(`Marked ${n} waiting post${n === 1 ? "" : "s"} as already posted; nothing was sent.`);
    return;
  }
  const logos = await siteLogos(SITE_URL);
  if (args.includes("--dry-run")) {
    const embeds: Embed[] = [...file.pending.filter((p) => p.endMs <= now).map((p) => matchEmbed(p, SITE_URL, logos)),
      ...file.pendingDays.filter((d) => d.dueMs <= now).map((d) => standingsEmbed(d, SITE_URL))];
    console.log(embeds.length ? JSON.stringify(embeds, null, 1) : "Nothing is due.");
    return;
  }
  const url = process.env.DISCORD_WEBHOOK_URL ?? "";
  if (!url) { console.log("::warning::No DISCORD_WEBHOOK_URL secret; nothing was posted."); return; }
  if (args.includes("--test")) {
    const e = matchEmbed(SAMPLE, SITE_URL, logos);
    e.author = { name: `🧪 Test post (sample result) · ${e.author?.name ?? ""}` };
    const s = await webhookSender(url)([e]);
    if (s < 200 || s >= 300) throw new Error(`Discord answered HTTP ${s}`);
    console.log("Sent the test post.");
    return;
  }
  if (!file.pending.length && !file.pendingDays.length) { console.log("Nothing waiting to post."); return; }
  const run = await announce(file, webhookSender(url), now, SITE_URL, logos);
  for (const l of run.log) console.log(run.stop || /refused|Could not/.test(l) ? `::warning::${l}` : l);
  if (run.stop) console.log("::warning::Discord refused the webhook. If it was deleted or leaked, make a new one in Discord and replace the DISCORD_WEBHOOK_URL secret.");
  saveAnnounce(ANNOUNCE_FILE, run.file);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  // Never echo an error that could carry the request (and so the address): only its kind.
  main().catch((e: unknown) => { console.error(`::error::Discord posting failed (${e instanceof Error && /^Discord answered/.test(e.message) ? e.message : e instanceof Error ? e.name : "error"}).`); process.exit(1); });
}
