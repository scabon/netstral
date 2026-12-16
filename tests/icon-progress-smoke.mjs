// Smoke test de la barre de progression dessinée SUR l'icône (v1.0.4) :
// 1. helpers purs : monthElapsedFraction / monthProjectionPct / iconProgressFor
//    ("month", "projection", "none", projection > 100 % -> barre pleine rouge) ;
// 2. updateBadge() appelle chrome.action.setIcon({ imageData }) aux tailles
//    16/32/48/128 quand une barre est demandée (le badge texte reste posé) ;
// 3. réglage "none" (ou aucune donnée) -> setIcon({ path }) = icône par défaut.
// Le rendu canvas est stubbé (OffscreenCanvas + createImageBitmap factices) :
// on vérifie les appels, pas les pixels.
// Usage : node tests/icon-progress-smoke.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const i18nCode = readFileSync(
  new URL("../extension/i18n.js", import.meta.url),
  "utf8"
);
const code = readFileSync(
  new URL("../extension/background/background.js", import.meta.url),
  "utf8"
);

const results = [];
const check = (name, ok, extra = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

const stored = {
  settings: { warnPct: 70, dangerPct: 90, iconProgress: "projection" },
  accountBudget: {
    fetchedAt: Date.now(),
    source: "admin-budget",
    vibe: {
      usage_percentage: 40,
      initial_budget: 255,
      currency: "EUR",
      // relatif : 15 jours restants -> projection toujours calculable
      reset_at: new Date(Date.now() + 15 * 86400000).toISOString(),
    },
  },
};

const badgeCalls = [];
const iconCalls = [];
const titleCalls = [];

const chromeMock = {
  storage: {
    local: {
      get: async (k) => {
        const want = typeof k === "string" ? [k] : k;
        const out = {};
        for (const key of want) if (key in stored) out[key] = stored[key];
        return out;
      },
      set: async (obj) => Object.assign(stored, obj),
    },
    onChanged: { addListener: () => {} },
  },
  runtime: {
    i18n: { getUILanguage: () => "fr-FR" },
    onInstalled: { addListener: () => {} },
    onStartup: { addListener: () => {} },
    onMessage: { addListener: () => {} },
    getURL: (p) => "moz-extension://fake/" + p,
  },
  action: {
    setBadgeText: async ({ text }) => badgeCalls.push(["text", text]),
    setBadgeBackgroundColor: async ({ color }) => badgeCalls.push(["bg", color]),
    setTitle: async ({ title }) => titleCalls.push(title),
    setIcon: async (arg) => iconCalls.push(arg),
  },
  alarms: {
    onAlarm: { addListener: () => {} },
    create: () => {},
  },
};

// Canvas factice : getImageData renvoie un objet ImageData-like.
class FakeOffscreenCanvas {
  constructor(w, h) {
    this.width = w;
    this.height = h;
  }
  getContext() {
    return {
      fillStyle: null,
      clearRect() {},
      drawImage() {},
      fillRect() {},
      getImageData: (x, y, w, h) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
    };
  }
}

const fetchMock = async (url) => {
  if (String(url).includes("icons/icon-128.png")) {
    return { ok: true, blob: async () => ({ type: "image/png" }) };
  }
  throw new Error("fetch inattendu: " + url);
};

const context = vm.createContext({
  chrome: chromeMock,
  console,
  fetch: fetchMock,
  TextDecoder,
  TextEncoder,
  AbortController,
  Date,
  Math,
  JSON,
  Number,
  Promise,
  setTimeout,
  clearTimeout,
  OffscreenCanvas: FakeOffscreenCanvas,
  createImageBitmap: async () => ({ width: 128, height: 128, close() {} }),
});
vm.runInContext(i18nCode + "\n" + code, context);

const run = (src) => vm.runInContext(src, context);
const approx = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------- 1. Helpers purs ----------
// Projection sur la PÉRIODE DE FACTURATION (fin = resetAt), même calcul que
// la pop-up (periodProgress) — plus le mois calendaire local (v1.0.5).

const settings = stored.settings;
const S = JSON.stringify(settings);
const RESET_FEB1 = '"2026-02-01T00:00:00Z"';
const JAN16 = "Date.UTC(2026, 0, 16, 12)"; // 15,5 j restants -> 16 -> 15 j écoulés

const pp = run(`periodProgress(${RESET_FEB1}, ${JAN16})`);
check(
  "periodProgress(reset 1er fév, 16 jan midi) = 15 j écoulés sur 31",
  pp.periodDays === 31 && pp.daysElapsed === 15 && pp.daysLeft === 16 && approx(pp.fraction, 15 / 31),
  JSON.stringify(pp)
);
const pp14 = run(`periodProgress("2026-02-14T00:00:00Z", Date.UTC(2026, 0, 20, 12))`);
check(
  "reset le 14 : période 14 jan -> 14 fév, 6 j écoulés le 20 (et non 20/31 du mois calendaire)",
  pp14.periodDays === 31 && pp14.daysElapsed === 6,
  JSON.stringify(pp14)
);
const ppNone = run(`periodProgress(null, ${JAN16})`);
const ppPast = run(`periodProgress("2025-12-01T00:00:00Z", ${JAN16})`);
check(
  "sans resetAt, ou resetAt passé -> mois calendaire UTC",
  ppNone.daysElapsed === 15 && ppNone.periodDays === 31 && ppPast.daysElapsed === 15,
  JSON.stringify([ppNone, ppPast])
);
check(
  "projectionPct(40 %, 15/31) = 82.67",
  approx(run(`projectionPct(40, ${RESET_FEB1}, ${JAN16})`), (40 * 31) / 15)
);
check("projectionPct(null) = null", run(`projectionPct(null, ${RESET_FEB1}, ${JAN16})`) === null);
check(
  "projectionPct trop tôt (1 j écoulé) = null",
  run(`projectionPct(5, ${RESET_FEB1}, Date.UTC(2026, 0, 2, 12))`) === null
);

const monthBar = run(`iconProgressFor("month", 40, ${S}, ${RESET_FEB1}, ${JAN16})`);
check(
  'iconProgressFor("month") -> value 15/31, vert fixe, rawPct 48.39',
  approx(monthBar.value, 15 / 31) && monthBar.color === "#1a7f37" && approx(monthBar.rawPct, 48.39, 0.01),
  JSON.stringify(monthBar)
);

const projBar = run(`iconProgressFor("projection", 40, ${S}, ${RESET_FEB1}, ${JAN16})`);
check(
  'iconProgressFor("projection", 40) -> 82.67 % donc orange (seuil warn 70)',
  approx(projBar.value, (40 * 31) / 15 / 100) && projBar.color === "#f9a825" && approx(projBar.rawPct, 82.67),
  JSON.stringify(projBar)
);

const overBar = run(`iconProgressFor("projection", 60, ${S}, ${RESET_FEB1}, ${JAN16})`);
check(
  "projection > 100 % (60 % à 15/31 -> 124) -> value cappée à 1, rouge",
  overBar.value === 1 && overBar.color === "#b3261e" && approx(overBar.rawPct, 124),
  JSON.stringify(overBar)
);

check(
  'iconProgressFor("none") -> value -1 (rien à dessiner)',
  run(`iconProgressFor("none", 40, ${S}, ${RESET_FEB1}, ${JAN16})`).value === -1
);
check(
  "projection sans pct -> value -1",
  run(`iconProgressFor("projection", null, ${S}, ${RESET_FEB1}, ${JAN16})`).value === -1
);
check(
  "projection trop précoce -> value -1 (pas de barre rouge le 1er jour)",
  run(`iconProgressFor("projection", 5, ${S}, ${RESET_FEB1}, Date.UTC(2026, 0, 2, 12))`).value === -1
);

// ---------- 2. updateBadge : setIcon(imageData) + badge texte ----------

badgeCalls.length = 0;
iconCalls.length = 0;
titleCalls.length = 0;
await run("updateBadge()");

const lastBadgeText = badgeCalls.filter((c) => c[0] === "text").pop()?.[1];
check("badge texte toujours posé (40, sans '%' tronqué)", lastBadgeText === "40", String(lastBadgeText));

const iconImg = iconCalls.at(-1);
check(
  "setIcon appelé avec imageData aux 4 tailles",
  !!iconImg && iconImg.imageData && [16, 32, 48, 128].every((s) => {
    const d = iconImg.imageData[s];
    return d && d.width === s && d.height === s && d.data.length === s * s * 4;
  }),
  iconImg ? Object.keys(iconImg.imageData ?? {}).join(",") : "pas d'imageData"
);
check(
  "titre avec suffixe de projection",
  titleCalls.at(-1)?.includes("plan Vibe") && titleCalls.at(-1).includes("40%"),
  titleCalls.at(-1) ?? ""
);

// ---------- 3. Réglage "none" -> icône par défaut (path) ----------

stored.settings = { ...stored.settings, iconProgress: "none" };
badgeCalls.length = 0;
iconCalls.length = 0;
await run("updateBadge()");
const iconPath = iconCalls.at(-1);
check(
  'iconProgress "none" -> setIcon({ path }) icône par défaut, badge gardé',
  !!iconPath && !!iconPath.path && iconPath.path[16] === "icons/icon-16.png" &&
    badgeCalls.filter((c) => c[0] === "text").pop()?.[1] === "40"
);

// ---------- 4. Aucune donnée -> badge vide + icône par défaut ----------

stored.settings = { ...stored.settings, iconProgress: "projection" };
stored.accountBudget = null;
badgeCalls.length = 0;
iconCalls.length = 0;
await run("updateBadge()");
check(
  "pas de source -> badge vide + setIcon({ path })",
  badgeCalls.filter((c) => c[0] === "text").pop()?.[1] === "" &&
    iconCalls.at(-1)?.path?.[128] === "icons/icon-128.png"
);

const pass = results.every(Boolean);
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
