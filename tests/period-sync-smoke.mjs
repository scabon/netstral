// Smoke test : periodProgress() est dupliquée dans background.js (barre sur
// l'icône) et popup.js (projection de la pop-up) — les deux scripts ne
// partagent pas de module. Ce test garantit que les copies restent
// identiques, sinon badge et pop-up projetteraient différemment.
// Usage : node tests/period-sync-smoke.mjs
import { readFileSync } from "node:fs";

const extract = (rel, name) => {
  const src = readFileSync(new URL(`../extension/${rel}`, import.meta.url), "utf8");
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) return null;
  const end = src.indexOf("\n}\n", start);
  return src.slice(start, end + 2);
};
const constOf = (rel, name) => {
  const src = readFileSync(new URL(`../extension/${rel}`, import.meta.url), "utf8");
  return new RegExp(`const ${name} = ([^;]+);`).exec(src)?.[1] ?? null;
};

const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

const bg = extract("background/background.js", "periodProgress");
const pop = extract("popup/popup.js", "periodProgress");
check("periodProgress présente dans les deux scripts", !!bg && !!pop);
check("periodProgress identique (background / pop-up)", bg === pop);
for (const c of ["DAY_MS", "MIN_PROJECTION_DAYS"]) {
  const a = constOf("background/background.js", c);
  const b = constOf("popup/popup.js", c);
  check(`${c} identique (${a})`, a != null && a === b, `${a} vs ${b}`);
}

const ok = results.every(Boolean);
console.log(ok ? `\n${results.length}/${results.length} tests OK` : "\nÉCHEC");
process.exit(ok ? 0 : 1);
