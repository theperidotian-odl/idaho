// Placeholder self-test until the match engine and the job exist (build steps 3-5).
// It checks that every team in site/branding.json has a code, a name and valid colours, so a bad edit fails the Tests workflow.
import { readFileSync } from "node:fs";

type Team = { id: string; name: string; emoji?: string; primary?: string; secondary?: string; formerly?: string[] };
const { teams } = JSON.parse(readFileSync(new URL("../site/branding.json", import.meta.url), "utf8")) as { teams: Team[] };
const HEX = /^#[0-9a-fA-F]{6}$/;
const seen = new Set<string>();
let bad = 0;
for (const t of teams) {
  if (!t.id || !t.name) { console.log(`FAIL a team is missing its code or name: ${JSON.stringify(t)}`); bad++; }
  if (seen.has(t.id)) { console.log(`FAIL team code used twice: ${t.id}`); bad++; }
  seen.add(t.id);
  for (const c of [t.primary, t.secondary]) if (c && !HEX.test(c)) { console.log(`FAIL ${t.id}: colour ${c} is not #rrggbb`); bad++; }
}
console.log(bad ? `${bad} problems` : `branding.json OK (${teams.length} teams)`);
process.exit(bad ? 1 : 0);
