// Netstral - pop-up de l'icône : conso (même % que le badge), infos compte,
// projection, réglages (langue/thème/alertes/clé API) et menu.

const $ = (id) => document.getElementById(id);

let t = (k) => k; // remplacé au chargement via getPopupState.lang
let currentLang = "fr"; // langue résolue (choix de l'URL Tipeee)

// Firefox for Android : la pop-up s'ouvre en fenêtre plein écran, mais le
// contenu reste en haut en 13px si on ne force rien. On pose une classe
// html.android pour le CSS (largeur/hauteur 100%, contenu étiré en flex,
// font 16px, cibles 40px, min-height: 100vh sur le body). PAS de min-height
// JS : forcer body à screen.height (> viewport Fenix) poussait le footer
// .links sous le pli et laissait une grande zone blanche.
// Détection robuste : UA "Android" OU chrome.runtime.getPlatformInfo().os
// === "android" (l'UA de la pop-up peut être réduit sur Fenix Android).
function applyAndroidFullscreen() {
  document.documentElement.classList.add("android");
}
if (/Android/i.test(navigator.userAgent)) applyAndroidFullscreen();
try {
  chrome.runtime.getPlatformInfo?.((info) => {
    if (info?.os === "android") applyAndroidFullscreen();
  });
} catch { /* hors extension (page de test) */ }

const versionEl = $("version");
const consoLabelEl = $("conso-label");
const consoPctEl = $("conso-pct");
const barFillEl = $("bar-fill");
const consoDetailEl = $("conso-detail");
const consoSourceEl = $("conso-source");
const planRowEl = $("plan-row");
const accPlanEl = $("acc-plan");
const accWalletEl = $("acc-wallet");
const accResetEl = $("acc-reset");
const accResetInEl = $("acc-reset-in");
const accErrorEl = $("acc-error");
const projEl = $("projection");
const projOver100El = $("proj-over100");
const projFillEl = $("proj-fill");
const projTick100El = $("proj-tick100");
const projMarkEl = $("proj-mark");
const projMarkLabelEl = $("proj-mark-label");
const projRateEl = $("proj-rate");
const proj100El = $("proj-100");

const themeSelect = $("themeSelect");
const langSelect = $("langSelect");
const iconProgressSelect = $("iconProgressSelect");
const alertsEnabledEl = $("alertsEnabled");
const alertPctInput = $("alertPct");
const notifyOnResetEl = $("notifyOnReset");

const btnMenu = $("btn-menu");
const menuEl = $("menu");
const btnChat = $("btn-chat");
const btnRefresh = $("btn-refresh");
const btnSettings = $("btn-settings");
const btnHelp = $("btn-help");
const btnChangelog = $("btn-changelog");
const btnAbout = $("btn-about");

const fmtEUR = (n, cur = "EUR") =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
// Format compact yyyy-MM-dd, composantes UTC (les reset Mistral sont à 00:00:00Z).
const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
};
const ilYA = (ts) => {
  const min = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (min < 1) return t("ago_now");
  if (min < 60) return t("ago_min", { n: min });
  return t("ago_hour", { n: Math.round(min / 60) });
};

const DAY_MS = 86400000;

// Projection à partir du % actuel et de la date de réinitialisation :
// rythme (%/jour), % estimé en fin de période (peut dépasser 100 %),
// jours restants avant 100 % à ce rythme. Sans resetAt connu, on prend le
// mois calendaire UTC comme période.
function computeProjection(b) {
  if (b?.pct == null) return null;
  let resetTs = b.resetAt ? Date.parse(b.resetAt) : NaN;
  let periodDays, daysLeft;
  if (!Number.isNaN(resetTs)) {
    const prev = new Date(resetTs);
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    periodDays = Math.round((resetTs - prev.getTime()) / DAY_MS);
    daysLeft = Math.max(0, Math.ceil((resetTs - Date.now()) / DAY_MS));
  } else {
    const now = new Date();
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    periodDays = Math.round((end - start) / DAY_MS);
    daysLeft = Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS));
  }
  const daysElapsed = Math.max(1, periodDays - daysLeft);
  const rate = b.pct / daysElapsed; // % par jour
  const endPct = rate * periodDays;
  const daysTo100 = b.pct > 0 ? (100 - b.pct) / rate : Infinity;
  return { rate, endPct, daysTo100, daysLeft, periodDays };
}

function renderProjection(b) {
  const p = computeProjection(b);
  if (!p) {
    projEl.classList.add("hidden");
    return;
  }
  projEl.classList.remove("hidden");

  // Échelle : 100 % minimum, sinon assez pour contenir la projection.
  const scaleMax = Math.max(100, Math.ceil(p.endPct / 10) * 10);
  const x = (v) => `${Math.min(100, (v / scaleMax) * 100)}%`;

  projOver100El.style.left = x(100);
  projOver100El.style.width = p.endPct > 100 ? x(scaleMax - 100) : "0%";
  projFillEl.style.width = x(b.pct);
  projFillEl.style.background = b.color ?? "#1a7f37";
  projTick100El.style.left = x(100);
  projMarkEl.style.left = x(p.endPct);
  projMarkLabelEl.style.left = x(p.endPct);
  projMarkLabelEl.textContent = `~${Math.round(p.endPct)} %`;
  projMarkLabelEl.classList.toggle("over", p.endPct > 100);

  projRateEl.textContent = t("proj_rate", {
    r: p.rate.toFixed(1),
    e: p.periodDays - p.daysLeft,
    p: p.periodDays,
    d: p.daysLeft,
  });
  if (Number.isFinite(p.daysTo100)) {
    const j = Math.round(p.daysTo100);
    const avant = p.daysTo100 <= p.daysLeft;
    proj100El.textContent = t(avant ? "proj_100_before" : "proj_100_after", { n: j });
    proj100El.classList.toggle("warn", avant);
  } else {
    proj100El.textContent = t("proj_100_none");
    proj100El.classList.remove("warn");
  }
}

function render(state) {
  versionEl.textContent = state.ok ? `v${state.version}` : "";

  // --- Barre de progression (même % et couleur que le badge) ---
  const b = state.badge;
  if (b && b.pct != null) {
    consoLabelEl.textContent = `${t("conso_title")} — ${t(b.labelKey)}`;
    consoPctEl.textContent = `${b.pct} %`;
    consoPctEl.style.color = b.color;
    barFillEl.style.width = `${b.pct}%`;
    barFillEl.style.background = b.color;
    consoDetailEl.textContent =
      b.total != null
        ? t("amount_of", { a: fmtEUR(b.spent, b.currency), b: fmtEUR(b.total, b.currency) })
        : `${b.pct} %`;
    consoSourceEl.textContent = b.fetchedAt
      ? t("read_ago", { ago: ilYA(b.fetchedAt) })
      : "";
  } else {
    consoLabelEl.textContent = t("conso_title");
    consoPctEl.textContent = "—";
    consoPctEl.style.color = "";
    barFillEl.style.width = "0%";
    barFillEl.style.background = "var(--bar-bg)";
    consoDetailEl.textContent = t("conso_no_budget");
    consoSourceEl.textContent = t("conso_no_budget_hint");
  }
  renderProjection(b);

  // --- Compte ---
  const acc = state.account ?? {};
  // Type de plan : affiché seulement si une valeur a été reconnue — tant que
  // le mapping de billing.subscriptions.* n'est pas confirmé, on masque.
  const plan = acc.subscriptionPlan;
  if (plan?.plan) {
    const label = t(`plan_${plan.plan}`);
    accPlanEl.textContent = label.startsWith("plan_") ? plan.planRaw ?? plan.plan : label;
    planRowEl.classList.remove("hidden");
  } else {
    planRowEl.classList.add("hidden");
  }

  const credits = acc.consoleCredits;
  if (credits && credits.total != null) {
    accWalletEl.textContent =
      credits.total > 0
        ? t("wallet_restants", { n: fmtEUR(credits.total - (credits.spent ?? 0), credits.currency) })
        : t("wallet_none");
  } else {
    accWalletEl.textContent = "—";
  }

  if (b?.resetAt) {
    accResetEl.textContent = fmtDate(b.resetAt);
    const days = Math.ceil((Date.parse(b.resetAt) - Date.now()) / DAY_MS);
    accResetInEl.textContent =
      days > 1 ? t("reset_in_days", { n: days }) : days === 1 ? t("reset_tomorrow") : t("reset_today");
    accResetInEl.classList.remove("hidden");
  } else {
    accResetEl.textContent = "—";
    accResetInEl.classList.add("hidden");
  }

  // Bandeau en haut de la pop-up :
  // - aucune source compte fraîche -> hint « connectez-vous » (ou error + détail) ;
  // - source compte affichée (cache < 1 h) mais dernier refresh en échec ->
  //   warning « les valeurs affichées sont les dernières connues » ;
  // - tout OK -> rien.
  const hasAccountSource = b?.mode === "account";
  // En mode account (badge alimenté par crédits/budget frais), une erreur de
  // la sonde du plan ne déclenche PAS le warning : seules les erreurs des
  // sources du badge comptent. Hors mode account, toutes les erreurs comptent.
  const err = hasAccountSource
    ? (acc.consoleCreditsError ?? acc.accountBudgetError ?? null)
    : (acc.consoleCreditsError ?? acc.accountBudgetError ?? acc.subscriptionPlanError ?? null);
  const link = Object.assign(document.createElement("a"), {
    href: "https://console.mistral.ai/",
    target: "_blank",
    rel: "noreferrer",
    textContent: "console.mistral.ai",
  });
  if (!hasAccountSource) {
    accErrorEl.innerHTML = "";
    const key = err ? "session_error_connect" : "session_connect_hint";
    // Ne pas substituer {link} : il doit rester dans la chaîne pour le split.
    const parts = t(key, { err: err ?? "" }).split("{link}");
    accErrorEl.append(parts[0], link, parts[1] ?? "");
    accErrorEl.className = err ? "error" : "hint";
  } else if (err) {
    accErrorEl.innerHTML = "";
    const parts = t("refresh_failed_cached", { err }).split("{link}");
    accErrorEl.append(parts[0], link, parts[1] ?? "");
    accErrorEl.className = "warn";
  } else {
    accErrorEl.className = "error hidden";
  }

  // --- Réglages (pré-remplis depuis le state) ---
  const s = state.settings ?? {};
  themeSelect.value = s.theme ?? "system";
  langSelect.value = s.lang ?? "system";
  iconProgressSelect.value = s.iconProgress ?? "projection";
  alertsEnabledEl.checked = s.alertsEnabled !== false;
  alertPctInput.value = s.alertPct ?? 90;
  notifyOnResetEl.checked = s.notifyOnReset !== false;
}

async function load() {
  try {
    const state = await chrome.runtime.sendMessage({ type: "getPopupState" });
    if (chrome.runtime.lastError) throw new Error(chrome.runtime.lastError.message);
    currentLang = state.lang ?? "fr";
    t = NetstralI18n.makeT(currentLang);
    NetstralI18n.applyI18n(document, t);
    buildHelp(); // contenus dynamiques : dépendent de la langue résolue
    buildAbout();
    buildChangelog();
    NetstralI18n.applyTheme(state.settings?.theme ?? "system");
    document.documentElement.lang = state.lang ?? "fr";
    render(state);
  } catch (err) {
    consoDetailEl.textContent = `${t("err_prefix")} ${err.message}`;
  }
}

// ---------- Réglages ----------

async function saveSettings(patch) {
  const { settings: prev = {} } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...prev, ...patch } });
}

themeSelect.addEventListener("change", async () => {
  await saveSettings({ theme: themeSelect.value });
  NetstralI18n.applyTheme(themeSelect.value);
});

langSelect.addEventListener("change", async () => {
  await saveSettings({ lang: langSelect.value });
  await load(); // re-lit la langue résolue et réapplique les textes
});

// La pop-up écrit les réglages ; le storage.onChanged du service worker
// déclenche updateBadge() -> l'icône (barre comprise) est re-rendue aussitôt.
iconProgressSelect.addEventListener("change", () =>
  saveSettings({ iconProgress: iconProgressSelect.value })
);

alertsEnabledEl.addEventListener("change", () =>
  saveSettings({ alertsEnabled: alertsEnabledEl.checked })
);
alertPctInput.addEventListener("input", () => {
  const v = Math.min(100, Math.max(1, Number(alertPctInput.value) || 90));
  saveSettings({ alertPct: v });
});
notifyOnResetEl.addEventListener("change", () =>
  saveSettings({ notifyOnReset: notifyOnResetEl.checked })
);

// Navigation entre les vues (main / réglages / aide / changelog / à propos), comme wagonBAR.
const VIEWS = ["main", "settings", "help", "changelog", "about"];

function showView(name) {
  for (const v of VIEWS) $(`view-${v}`).classList.toggle("hidden", v !== name);
  menuEl.classList.add("hidden");
}
btnSettings.addEventListener("click", () => showView("settings"));
btnHelp.addEventListener("click", () => showView("help"));
document.querySelectorAll(".btn-back").forEach((b) =>
  b.addEventListener("click", () => showView("main"))
);

// ---------- Changelog (données embarquées, FR/EN selon la langue résolue) ----------

function buildChangelog() {
  const el = $("changelogContent");
  const lang = currentLang === "en" ? "en" : "fr";
  const frag = document.createDocumentFragment();
  for (const entry of window.NetstralChangelog ?? []) {
    const h = document.createElement("h3");
    h.textContent = entry.h?.[lang] ?? entry.h?.fr ?? entry.h;
    const p = document.createElement("p");
    p.textContent = entry.p?.[lang] ?? entry.p?.fr ?? entry.p; // texte brut embarqué (évite le warning AMO innerHTML)
    frag.append(h, p);
  }
  el.replaceChildren(frag);
}
buildChangelog();

// ---------- Aide (contenu i18n, reconstruit à chaque changement de langue) ----------

function buildHelp() {
  const el = $("helpContent");
  const frag = document.createDocumentFragment();

  const lead = document.createElement("p");
  lead.className = "lead";
  lead.textContent = t("help_lead");
  frag.append(lead);

  const sections = [
    ["help_byok_h", "help_byok_p"],
    ["help_usage_h", "help_usage_p"],
  ];
  for (const [hk, pk] of sections) {
    const h = document.createElement("h3");
    h.textContent = t(hk);
    const p = document.createElement("p");
    p.textContent = t(pk);
    frag.append(h, p);
  }

  const linksH = document.createElement("h3");
  linksH.textContent = t("help_links_h");
  const links = document.createElement("p");
  links.className = "links-list";
  const defs = [
    ["help_links_sub", "https://admin.mistral.ai/subscription"],
    ["help_links_src", "https://github.com/scabon/netstral"],
  ];
  for (const [k, href] of defs) {
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.textContent = t(k);
    links.append(a, document.createElement("br"));
  }
  frag.append(linksH, links);

  const projH = document.createElement("h3");
  projH.textContent = t("help_project_h");
  const projP = document.createElement("p");
  projP.textContent = t("help_project_p");
  frag.append(projH, projP);

  el.replaceChildren(frag);
}

// ---------- À propos (style wagonBAR : site, support, dons) ----------

const DONATION_LIBERAPAY = "https://liberapay.com/cabon14/";
// Tipeee sert une UI française sur fr.tipeee.com et anglaise sur en.tipeee.com
const DONATION_TIPEEE_FR = "https://fr.tipeee.com/cabon14/";
const DONATION_TIPEEE_EN = "https://en.tipeee.com/cabon14/";

// Fiches store publiées (tools/stores.json pour les IDs)
const STORE_AMO = "https://addons.mozilla.org/en-US/firefox/addon/netstral/";
const STORE_EDGE =
  "https://microsoftedge.microsoft.com/addons/detail/netstral/iahobbehkdeofjiopmcamnlanponpjce";

function buildAbout() {
  const el = $("aboutContent");
  const frag = document.createDocumentFragment();

  const brand = document.createElement("p");
  brand.className = "about-name";
  brand.textContent = t("appName");
  let ver = "";
  try {
    ver = chrome.runtime.getManifest().version;
  } catch (e) {
    // page de test (e2e localhost)
  }
  const versionLine = document.createElement("p");
  versionLine.className = "about-version";
  versionLine.textContent = ver ? t("about_version", { v: ver }) : "";

  const tagline = document.createElement("p");
  tagline.textContent = t("about_tagline");

  const note = document.createElement("p");
  note.className = "about-note";
  note.textContent = t("about_note");

  const siteLine = document.createElement("p");
  const madeBy = document.createElement("span");
  madeBy.textContent = `${t("made_by")} `;
  const site = document.createElement("a");
  site.href = "https://cabon14.com/";
  site.target = "_blank";
  site.rel = "noreferrer";
  site.className = "about-site";
  site.textContent = t("about_site");
  siteLine.append(madeBy, site);

  const storesLine = document.createElement("p");
  const storesLabel = document.createElement("span");
  storesLabel.textContent = `${t("about_stores_label")} `;
  const storeFf = document.createElement("a");
  storeFf.href = STORE_AMO;
  storeFf.target = "_blank";
  storeFf.rel = "noreferrer";
  storeFf.className = "about-site";
  storeFf.textContent = t("store_firefox");
  const storeEdge = document.createElement("a");
  storeEdge.href = STORE_EDGE;
  storeEdge.target = "_blank";
  storeEdge.rel = "noreferrer";
  storeEdge.className = "about-site";
  storeEdge.textContent = t("store_edge");
  const sep = document.createElement("span");
  sep.textContent = " · ";
  storesLine.append(storesLabel, storeFf, sep, storeEdge);

  const supportLine = document.createElement("p");
  const supportLabel = document.createElement("span");
  supportLabel.textContent = `${t("support_label")} `;
  const support = document.createElement("a");
  support.href = `mailto:${t("support_email")}`;
  support.className = "about-site";
  support.textContent = t("support_email");
  supportLine.append(supportLabel, support);

  const sourceLine = document.createElement("p");
  const sourceLabel = document.createElement("span");
  sourceLabel.textContent = `${t("source_label")} `;
  const source = document.createElement("a");
  source.href = "https://github.com/scabon/netstral";
  source.target = "_blank";
  source.rel = "noreferrer";
  source.className = "about-source";
  source.textContent = "github.com/scabon/netstral";
  sourceLine.append(sourceLabel, source);

  const donateH = document.createElement("h2");
  donateH.textContent = t("donate_title");
  const donateRow = document.createElement("div");
  donateRow.className = "donate-row";
  const liberapay = document.createElement("a");
  liberapay.href = DONATION_LIBERAPAY;
  liberapay.target = "_blank";
  liberapay.rel = "noreferrer";
  liberapay.className = "donate-liberapay";
  liberapay.textContent = t("donate_liberapay");
  const tipeee = document.createElement("a");
  tipeee.href = currentLang === "fr" ? DONATION_TIPEEE_FR : DONATION_TIPEEE_EN;
  tipeee.target = "_blank";
  tipeee.rel = "noreferrer";
  tipeee.className = "donate-tipeee";
  tipeee.textContent = t("donate_tipeee");
  donateRow.append(liberapay, tipeee);

  frag.append(brand, versionLine, tagline, note, siteLine, storesLine, supportLine, sourceLine, donateH, donateRow);
  el.replaceChildren(frag);
}
buildHelp();
buildAbout();

// ---------- Header / menu ----------

btnMenu.addEventListener("click", (e) => {
  e.stopPropagation();
  menuEl.classList.toggle("hidden");
});
document.addEventListener("click", (e) => {
  if (!menuEl.contains(e.target)) menuEl.classList.add("hidden");
});

// « Ouvrir le chat » = simple raccourci vers chat.mistral.ai.
btnChat.addEventListener("click", () =>
  chrome.tabs.create({ url: "https://chat.mistral.ai/" })
);

btnRefresh.addEventListener("click", async () => {
  btnRefresh.classList.add("spin");
  consoSourceEl.textContent = t("refresh_in_progress");
  try {
    await chrome.runtime.sendMessage({ type: "refreshBudget" });
  } finally {
    await load();
    btnRefresh.classList.remove("spin");
  }
});

btnChangelog.addEventListener("click", () => showView("changelog"));
btnAbout.addEventListener("click", () => showView("about"));

// Rafraîchit en direct quand le badge/les données/les réglages bougent.
chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.consoleCredits ||
      changes.accountBudget ||
      changes.subscriptionPlan ||
      changes.settings)
  ) {
    load();
  }
});

load();
