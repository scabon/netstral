// Smoke test des données du changelog (extension/changelog.js) : chaque
// entrée a un titre et un paragraphe FR + EN non vides, et la première
// entrée matche la version du manifest.json.
// Usage : node tests/changelog-smoke.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const EXT = fileURLToPath(new URL("../extension/", import.meta.url));

const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

// changelog.js est un <script> (window.*) : on émule window puis on l'importe
globalThis.window = globalThis;
await import("../extension/changelog.js");
const data = globalThis.NetstralChangelog;

const manifest = JSON.parse(readFileSync(EXT + "manifest.json", "utf8"));

check("entrées présentes", Array.isArray(data) && data.length > 0, `${data?.length ?? 0} entrées`);

let allBilingual = true;
for (const [i, e] of (data ?? []).entries()) {
  const ok =
    e.h && typeof e.h.fr === "string" && e.h.fr && typeof e.h.en === "string" && e.h.en &&
    e.p && typeof e.p.fr === "string" && e.p.fr && typeof e.p.en === "string" && e.p.en;
  if (!ok) {
    allBilingual = false;
    console.log(`  entrée ${i} incomplète:`, JSON.stringify(e).slice(0, 120));
  }
}
check("toutes les entrées ont h/p en fr ET en", allBilingual);

check(
  `la première entrée matche la version du manifest (v${manifest.version})`,
  typeof data?.[0]?.h?.fr === "string" && data[0].h.fr.startsWith(`v${manifest.version} `),
  data?.[0]?.h?.fr
);
check("même check côté EN", typeof data?.[0]?.h?.en === "string" && data[0].h.en.startsWith(`v${manifest.version} `), data?.[0]?.h?.en);

const pass = results.every(Boolean);
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
