// Netstral - service worker MV3
// Service worker : badge de consommation (usage réel du compte Mistral via la
// session console), alertes à seuil, snapshot pop-up.
// Pas de chat interne — le bouton de la pop-up renvoie vers chat.mistral.ai.

// i18n embarqué : via background.scripts (Firefox) ou importScripts (Chrome MV3)
if (typeof NetstralI18n === "undefined" && typeof importScripts === "function") {
  try {
    // Chemin absolu depuis la racine de l'extension : dans le service worker
    // MV3, un chemin relatif serait résolu par rapport à background/.
    importScripts("/i18n.js");
  } catch (err) {
    console.error("i18n load failed:", err);
  }
}

// Traducteur pour la langue demandée (settings.lang: system|fr|en).
function tFor(settings) {
  if (typeof NetstralI18n === "undefined") return (k) => k;
  const lang = NetstralI18n.resolveLang(
    settings?.lang,
    chrome.i18n?.getUILanguage?.() ?? "fr-FR"
  );
  return NetstralI18n.makeT(lang);
}

function resolveLangFor(settings) {
  if (typeof NetstralI18n === "undefined") return "fr";
  return NetstralI18n.resolveLang(
    settings?.lang,
    chrome.i18n?.getUILanguage?.() ?? "fr-FR"
  );
}

// Le clic sur l'icône ouvre la pop-up (action.default_popup dans le manifest).
// Le chat se fait sur chat.mistral.ai (bouton 💬 de la pop-up) : l'extension
// n'a plus de side panel / sidebar, le navigateur en fournit déjà un en natif.

chrome.runtime.onInstalled.addListener(() => {
  ensureBudgetAlarm();
  refreshBudgetAndBadge().catch((err) =>
    console.error("budget refresh failed:", err)
  );
});

chrome.runtime.onStartup?.addListener(() => {
  ensureBudgetAlarm();
  updateBadge().catch((err) => console.error("updateBadge failed:", err));
});

// Firefox MV3 : les host permissions sont opt-in (et révocables). Dès que
// l'utilisateur les accorde (bouton de la pop-up), on relit la conso.
chrome.permissions?.onAdded?.addListener(() => {
  refreshBudgetAndBadge({ force: true }).catch((err) =>
    console.error("budget refresh failed:", err)
  );
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === BUDGET_ALARM) {
    refreshBudgetAndBadge().catch((err) =>
      console.error("budget refresh failed:", err)
    );
  }
});

// Rafraîchit le badge quand le budget ou les seuils changent
// (la pop-up écrit les réglages, le badge doit refléter immédiatement).
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    updateBadge();
  }
});

// ---------- Usage réel du compte (session console) ----------
// Deux quantités distinctes, toutes deux lues avec le cookie de session
// Mistral (domaine .mistral.ai) du navigateur connecté :
// 1. console.mistral.ai/api/billing/credits — les crédits PAYG de la
//    console (« X€ sur Y€ ») : wallet_amount, credit_notes_amount,
//    ongoing_usage_balance. C'est la source prioritaire du badge.
// 2. admin.mistral.ai/api/local-trpc/billing.budget — le budget de
//    l'abonnement (allocation API incluse dans Vibe Pro), en second.
// Sans session (401/302/login) aucune donnée n'est disponible : pas de
// repli (le chat se fait sur chat.mistral.ai, hors extension).

const CREDITS_URL = "https://console.mistral.ai/api/billing/credits";
const BUDGET_URL =
  "https://admin.mistral.ai/api/local-trpc/billing.budget?input=" +
  encodeURIComponent('{"json":null,"meta":{"values":["undefined"],"v":1}}');
const BUDGET_TTL_MS = 60 * 60 * 1000; // 1 h
const BUDGET_ALARM = "netstral-budget-refresh";

async function fetchJsonWithSession(url) {
  const t = tFor(await getSettings());
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  let response;
  try {
    response = await fetch(url, {
      credentials: "include",
      signal: ctrl.signal,
    });
  } catch (err) {
    return { ok: false, error: t("err_network", { msg: err.message }) };
  } finally {
    clearTimeout(timer);
  }
  if (response.redirected && response.url.includes("auth.mistral.ai")) {
    return { ok: false, error: t("err_session_redirect") };
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, error: t("err_session_http", { status: response.status }) };
  }
  if (!response.ok) {
    return { ok: false, error: t("err_http", { status: response.status }) };
  }
  try {
    return { ok: true, json: await response.json() };
  } catch {
    return { ok: false, error: t("err_not_json") };
  }
}

// Crédits PAYG de la console (source prioritaire).
async function fetchConsoleCredits() {
  const t = tFor(await getSettings());
  const res = await fetchJsonWithSession(CREDITS_URL);
  if (!res.ok) return res;
  const data = res.json;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: t("err_bad_format_credits") };
  }
  const num = (v) => (typeof v === "number" ? v : null);
  const wallet = num(data.wallet_amount);
  const notes = num(data.credit_notes_amount);
  const ongoing = num(data.ongoing_usage_balance);
  const total =
    wallet != null || notes != null ? (wallet ?? 0) + (notes ?? 0) : null;
  const record = {
    fetchedAt: Date.now(),
    source: "console-credits",
    wallet_amount: wallet,
    credit_notes_amount: notes,
    ongoing_usage_balance: ongoing,
    spent: ongoing, // hypothèse : ongoing = consommé ; debug pour confirmer
    total,
    currency: typeof data.currency === "string" ? data.currency : "EUR",
    usage_percentage:
      total != null && total > 0 && ongoing != null
        ? (ongoing / total) * 100
        : null,
    rawNumeric: flattenNumeric(data),
    rawPreview: safePreview(data),
  };
  return { ok: true, consoleCredits: record };
}

// Aplati un objet JSON en "chemin.pointé=valeur" pour les nombres (profondeur 4).
function flattenNumeric(obj, prefix = "", depth = 0, out = {}) {
  if (depth > 4 || !obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "number") out[path] = v;
    else if (v && typeof v === "object" && !Array.isArray(v))
      flattenNumeric(v, path, depth + 1, out);
  }
  return out;
}

// Aperçu JSON tronqué, sans jamais contenir de secret (endpoints billing :
// chiffres et dates uniquement).
function safePreview(data) {
  try {
    return JSON.stringify(data).slice(0, 1200);
  } catch {
    return "";
  }
}

// Allocation de l'abonnement (Vibe Pro) — secondaire.
// Réponse réelle (2026-11-09, sonnées via diagnostic) :
//   { ..., api_budget: {usage_percentage, initial_budget, currency, reset_at},
//     vibe_budget: {...} } — le %/budget du plan Vibe (affiché par
//     admin.mistral.ai/subscription) vit dans vibe_budget ; le top-level
//     ne reflète que l'allocation API.
async function fetchAccountBudget() {
  const t = tFor(await getSettings());
  const res = await fetchJsonWithSession(BUDGET_URL);
  if (!res.ok) return res;
  const data = res.json?.result?.data?.json ?? res.json?.result?.data ?? null;
  if (!data || typeof data !== "object") {
    return { ok: false, error: t("err_bad_format") };
  }
  const pick = (o) =>
    o && typeof o === "object" && typeof o.usage_percentage === "number"
      ? {
          usage_percentage: o.usage_percentage,
          initial_budget: o.initial_budget ?? null,
          currency: o.currency ?? "EUR",
          reset_at: o.reset_at ?? null,
        }
      : null;
  const record = {
    fetchedAt: Date.now(),
    source: "admin-budget",
    // priorité d'affichage : vibe (page /subscription) puis api (allocation)
    vibe: pick(data.vibe_budget),
    api: pick(data.api_budget) ?? pick(data),
    rawNumeric: flattenNumeric(data),
    rawPreview: safePreview(data),
  };
  if (!record.vibe && !record.api) {
    return { ok: false, error: t("err_no_budget") };
  }
  return { ok: true, accountBudget: record };
}

// ---------- Plan du compte (gratuit / pro / entreprise) ----------
// Sonde les procédures local-trpc de la famille subscriptions/info avec la
// session : la réponse (non documentée) porte le palier du compte. Toute
// chaîne ressemblant à un nom de plan est classifiée ; l'aperçu brut est
// conservé pour debug (les options l'affichent).
const SUBSCRIPTION_PROCS = [
  "billing.subscriptions.current",
  "billing.subscription",
  "billing.subscriptions.list",
  "billing.info",
];

const NULL_INPUT = encodeURIComponent(
  '{"json":null,"meta":{"values":["undefined"],"v":1}}'
);
const subscriptionUrl = (proc) =>
  `https://admin.mistral.ai/api/local-trpc/${proc}?input=${NULL_INPUT}`;

// Aplati un objet JSON en "chemin.pointé=valeur" pour les chaînes (profondeur 5).
function flattenStrings(obj, prefix = "", depth = 0, out = {}) {
  if (depth > 5 || !obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[path] = v;
    else if (v && typeof v === "object")
      flattenStrings(v, path, depth + 1, out);
  }
  return out;
}

const PLAN_PATTERNS = [
  [/(enterprise|entreprise)/i, "enterprise"],
  [/^(free|gratuit)$/i, "free"],
  [/^pro$/i, "pro"],
  [/^(basic|starter)$/i, "basic"],
  [/^(team|équipe)$/i, "team"],
  [/^scale$/i, "scale"],
  [/(trial|essai)/i, "trial"],
  [/(payg|pay[- ]as[- ]you[- ]go)/i, "payg"],
];

// Cherche un nom de plan dans les chaînes aplaties : d'abord les chemins
// explicites (plan/tier/subscription/…), puis toutes les autres. Les
// valeurs d'email/URL sont ignorées (faux positifs).
function classifyPlan(strings) {
  const entries = Object.entries(strings).filter(
    ([, v]) => !v.includes("@") && !v.includes("/")
  );
  const explicit = entries.filter(([p]) =>
    /(plan|tier|subscription|level|package|name)/i.test(p)
  );
  for (const [path, v] of [...explicit, ...entries]) {
    for (const [re, label] of PLAN_PATTERNS) {
      if (re.test(v)) return { plan: label, raw: v, path };
    }
  }
  return null;
}

async function fetchSubscriptionPlan() {
  const t = tFor(await getSettings());
  let lastError = null;
  let lastRecord = null; // dernier aperçu brut (debug) même si aucun plan reconnu
  for (const proc of SUBSCRIPTION_PROCS) {
    const res = await fetchJsonWithSession(subscriptionUrl(proc));
    if (!res.ok) {
      lastError = res.error;
      continue;
    }
    const data =
      res.json?.result?.data?.json ?? res.json?.result?.data ?? res.json ?? null;
    if (!data || typeof data !== "object") {
      lastError = t("err_bad_format");
      continue;
    }
    const strings = flattenStrings(data);
    const found = classifyPlan(strings);
    const record = {
      fetchedAt: Date.now(),
      source: `admin-trpc:${proc}`,
      plan: found?.plan ?? null,
      planRaw: found?.raw ?? null,
      planPath: found?.path ?? null,
      rawStrings: strings,
      rawPreview: safePreview(data),
    };
    if (found) return { ok: true, subscriptionPlan: record };
    lastRecord = record;
    lastError = t("err_no_plan");
  }
  return {
    ok: false,
    error: lastError ?? t("err_no_response"),
    subscriptionPlan: lastRecord,
  };
}

// Le palier du compte change rarement : on ne re-sonde les procédures tRPC
// (jusqu'à 4 requêtes non documentées) qu'une fois par jour, sauf refresh
// manuel (force) ou plan encore inconnu.
const PLAN_TTL_MS = 24 * 60 * 60 * 1000;

async function refreshBudgetAndBadge({ force = false } = {}) {
  const { subscriptionPlan: cachedPlan } = await chrome.storage.local.get(
    "subscriptionPlan"
  );
  const planFresh =
    !force &&
    cachedPlan?.plan &&
    Date.now() - (cachedPlan.fetchedAt ?? 0) < PLAN_TTL_MS;
  const [creditsRes, adminRes, planRes] = await Promise.allSettled([
    fetchConsoleCredits(),
    fetchAccountBudget(),
    planFresh ? Promise.resolve(null) : fetchSubscriptionPlan(),
  ]);
  // Un seul storage.set : chaque écriture réveille les listeners onChanged
  // (pop-up comprise), autant n'en déclencher qu'un par rafraîchissement.
  const patch = {};
  const apply = (res, key, errKey) => {
    if (res.status !== "fulfilled" || res.value == null) return;
    const r = res.value;
    if (r[key]) patch[key] = r[key];
    patch[errKey] = r.ok ? null : r.error;
  };
  apply(creditsRes, "consoleCredits", "consoleCreditsError");
  apply(adminRes, "accountBudget", "accountBudgetError");
  apply(planRes, "subscriptionPlan", "subscriptionPlanError");
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  await updateBadge();
}

function ensureBudgetAlarm() {
  chrome.alarms.create(BUDGET_ALARM, { periodInMinutes: 30 });
}

// ---------- Badge ----------

const DEFAULT_SETTINGS = {
  warnPct: 70,
  dangerPct: 90,
  lang: "system", // system | fr | en
  theme: "system", // system | light | dark
  alertsEnabled: true,
  alertPct: 90,
  notifyOnReset: true,
  // Barre de progression DESSINÉE SUR l'icône de l'extension (en plus du
  // chiffre du badge) : "none" | "month" | "projection" (conso projetée à
  // la fin du mois, cappée à 100 % à l'affichage, rouge au-delà).
  iconProgress: "projection",
};

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

// Niveau (ok/warn/danger) : la pop-up colore le TEXTE via des variables CSS
// contrastées par thème ; la couleur hexa ne sert qu'aux barres et au badge.
function badgeLevel(pct, settings) {
  return pct >= settings.dangerPct ? "danger" : pct >= settings.warnPct ? "warn" : "ok";
}

function badgeColor(pct, settings) {
  return pct >= settings.dangerPct
    ? "#b3261e" // rouge
    : pct >= settings.warnPct
      ? "#f9a825" // orange
      : "#1a7f37"; // vert
}

// État du badge, partagé entre l'icône (updateBadge) et la pop-up
// (getPopupState) : même source prioritaire, même % et même couleur.
// Priorité des sources :
// 1. plan Vibe (admin billing.budget.vibe_budget — la page /subscription) ;
// 2. allocation API incluse dans l'abonnement (api_budget) ;
// 3. crédits PAYG de la console (wallet non nul).
// mode "account" = une source 1-3 fraîche, mode "none" = aucune (pas de
// session) : pas de repli, le badge est alors vide.
async function computeBadgeState() {
  const settings = await getSettings();
  const { consoleCredits, accountBudget } = await chrome.storage.local.get([
    "consoleCredits",
    "accountBudget",
  ]);

  const record = pickBudgetRecord(consoleCredits, accountBudget);
  if (!record) {
    return { mode: "none", pct: null, color: null };
  }
  const pct = Math.min(100, Math.round(record.usage_percentage));
  const spent =
    record.total != null
      ? round2((record.usage_percentage / 100) * record.total)
      : null;
  return {
    mode: "account",
    source: record.source ?? null,
    labelKey: record.labelKey,
    pct,
    color: badgeColor(pct, settings),
    level: badgeLevel(pct, settings),
    spent,
    total: record.total != null ? round2(record.total) : null,
    currency: record.currency ?? "EUR",
    resetAt: record.reset_at ?? null,
    fetchedAt: record.fetchedAt ?? null,
  };
}

// ---------- Barre de progression dessinée SUR l'icône ----------
// Côté extension, pas d'ITaskbarList3 (réservé aux apps Windows) : on
// REDESSINE l'icône de la toolbar via chrome.action.setIcon({ imageData }),
// en peignant une barre en bas de l'icône — même esprit que la barre sous
// l'icône taskbar de Systral. Le chiffre du badge (setBadgeText) est rendu
// par le navigateur PAR-DESSUS l'icône : les deux indicateurs coexistent.
// "month" = avancement du mois en cours ; "projection" = % de quota projeté
// à la fin du mois (pct / fraction du mois écoulée — peut dépasser 100 %,
// barre alors pleine et rouge).

const DAY_MS = 86400000;
// En dessous de ce nombre de jours écoulés dans la période, la projection
// extrapole 1-2 jours de conso et part dans tous les sens (5 % le 1er jour
// -> ~150 %) : on ne l'affiche pas (barre d'icône comme pop-up).
const MIN_PROJECTION_DAYS = 3;

// Période de facturation en cours : se termine à resetAt (un mois après son
// début) ; sans resetAt crédible et futur, mois calendaire UTC.
// ⚠ Copie conforme dans popup/popup.js (tests/period-sync-smoke.mjs vérifie
// que les deux restent identiques) : badge et pop-up DOIVENT projeter pareil.
function periodProgress(resetAt, now = Date.now()) {
  const nowTs = typeof now === "number" ? now : now.getTime();
  const resetTs = typeof resetAt === "string" ? Date.parse(resetAt) : NaN;
  let start, end;
  if (Number.isFinite(resetTs) && resetTs > nowTs) {
    const prev = new Date(resetTs);
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    start = prev.getTime();
    end = resetTs;
  } else {
    const d = new Date(nowTs);
    start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  const periodDays = Math.round((end - start) / DAY_MS);
  const daysLeft = Math.min(periodDays, Math.max(0, Math.ceil((end - nowTs) / DAY_MS)));
  const daysElapsed = Math.max(1, periodDays - daysLeft);
  return { periodDays, daysLeft, daysElapsed, fraction: Math.min(1, daysElapsed / periodDays) };
}

// % de quota projeté à la fin de la période (peut dépasser 100), ou null
// (pas de %, ou trop tôt dans la période pour extrapoler).
function projectionPct(pct, resetAt, now = Date.now()) {
  if (pct == null || !Number.isFinite(Number(pct))) return null;
  const p = periodProgress(resetAt, now);
  if (p.daysElapsed < MIN_PROJECTION_DAYS) return null;
  return Number(pct) / p.fraction;
}

// Traduit le réglage iconProgress en barre à dessiner :
// { value: 0..1, color, rawPct } ou { value: -1 } pour ne rien dessiner
// (réglage "none", ou projection inconnue / trop précoce).
function iconProgressFor(setting, pct, settings, resetAt = null, now = Date.now()) {
  if (setting === "month") {
    const f = periodProgress(resetAt, now).fraction;
    return { value: f, color: "#1a7f37", rawPct: round2(f * 100) }; // vert fixe, comme le mode "normal" de la taskbar
  }
  if (setting === "projection") {
    const proj = projectionPct(pct, resetAt, now);
    if (proj == null) return { value: -1 };
    return {
      value: Math.min(1, Math.max(0, proj / 100)),
      color: proj > 100 ? "#b3261e" : badgeColor(Math.min(100, Math.round(proj)), settings),
      rawPct: round2(proj),
    };
  }
  return { value: -1 }; // "none" ou valeur inconnue
}

const DEFAULT_ICON_PATHS = {
  16: "icons/icon-16.png",
  32: "icons/icon-32.png",
  48: "icons/icon-48.png",
  128: "icons/icon-128.png",
};
const ICON_SIZES = [16, 32, 48, 128];

let iconBitmapPromise = null;

// Canvas 2D dans un service worker MV3 (Chrome/Edge : pas de DOM, mais
// OffscreenCanvas) comme dans une event page Firefox (document dispo).
function makeIconCanvas(size) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(size, size);
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    return c;
  }
  return null;
}

// Charge l'icône 128 px de l'extension en bitmap dessinable (mis en cache ;
// en cas d'échec, on remet le cache à null pour retenter au prochain rendu).
function loadIconBitmap() {
  if (!iconBitmapPromise) {
    iconBitmapPromise = (async () => {
      const url = chrome.runtime.getURL("icons/icon-128.png");
      const res = await fetch(url);
      const blob = await res.blob();
      if (typeof createImageBitmap === "function") return await createImageBitmap(blob);
      // Repli (vieux Firefox) : Image + onload.
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("icon load failed"));
        img.src = url;
      });
    })().catch((err) => {
      iconBitmapPromise = null;
      throw err;
    });
  }
  return iconBitmapPromise;
}

// Redessine l'icône avec la barre de progression en bas, ou restaure
// l'icône par défaut (setIcon path) quand il n'y a rien à dessiner.
async function renderIconBar(state, settings, prog) {
  if (state.pct == null || prog.value < 0) {
    await chrome.action.setIcon({ path: DEFAULT_ICON_PATHS });
    return { drawn: false };
  }
  const bitmap = await loadIconBitmap();
  const imageData = {};
  for (const size of ICON_SIZES) {
    const canvas = makeIconCanvas(size);
    if (!canvas) throw new Error("canvas indisponible");
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(bitmap, 0, 0, size, size);
    // Barre en bas de l'icône : piste sombre pleine largeur (comme la
    // rainure de la barre taskbar Windows), remplissage coloré selon value.
    const barH = Math.max(2, Math.round(size / 8));
    const y = size - barH;
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.fillRect(0, y, size, barH);
    ctx.fillStyle = prog.color;
    ctx.fillRect(0, y, Math.max(1, Math.round(size * prog.value)), barH);
    imageData[size] = ctx.getImageData(0, 0, size, size);
  }
  await chrome.action.setIcon({ imageData });
  return { drawn: true, value: prog.value, color: prog.color, rawPct: prog.rawPct };
}

// Met à jour le badge de l'icône à partir de computeBadgeState().
async function updateBadge() {
  const settings = await getSettings();
  const state = await computeBadgeState();
  await maybeNotifyReset(state, settings);
  const prog = iconProgressFor(
    settings.iconProgress ?? "projection",
    state.pct,
    settings,
    state.resetAt
  );
  if (state.pct != null) {
    const t = tFor(settings);
    const amount =
      state.mode === "account" && state.total != null
        ? ` (${state.spent} ${state.currency} / ${state.total} ${state.currency})`
        : "";
    const suffix =
      prog.value >= 0 && prog.rawPct != null
        ? settings.iconProgress === "month"
          ? t("badge_month_suffix", { p: prog.rawPct })
          : t("badge_projection_suffix", { p: prog.rawPct })
        : "";
    await chrome.action.setTitle({
      title: `Netstral — ${t(state.labelKey)} : ${state.pct}%${amount}${suffix}`,
    });
    await chrome.action.setBadgeBackgroundColor({ color: state.color });
    // Sans le '%' : le badge est étroit, le caractère est tronqué de toute
    // façon et le % est évident pour l'utilisateur.
    await chrome.action.setBadgeText({ text: `${state.pct}` });
    // L'icône redessinée ne doit jamais casser la chaîne du badge.
    try {
      await renderIconBar(state, settings, prog);
    } catch (err) {
      console.error("renderIconBar failed:", err);
    }
    await maybeNotify(state, settings);
    return;
  }
  await chrome.action.setTitle({ title: "Netstral" });
  await chrome.action.setBadgeText({ text: "" });
  try {
    await renderIconBar(state, settings, prog);
  } catch (err) {
    console.error("renderIconBar failed:", err);
  }
}

// Notification navigateur quand la conso franchit settings.alertPct
// (une seule fois par passage au-dessus du seuil ; reset quand on redescend).
async function maybeNotify(state, settings) {
  if (settings.alertsEnabled === false || state.pct == null) return;
  const { alertState } = await chrome.storage.local.get("alertState");
  const alerted = alertState?.alertedPct ?? null;
  if (state.pct >= settings.alertPct && alerted == null) {
    if (chrome.notifications?.create) {
      const t = tFor(settings);
      const amount =
        state.mode === "account" && state.total != null
          ? `${state.spent} ${state.currency} / ${state.total} ${state.currency}`
          : "";
      // Fire-and-forget : une notification qui échoue (ou dont la promesse ne
      // se résout pas, vu sur Edge MV3) ne doit jamais bloquer la chaîne.
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: t("notif_title", { pct: state.pct }),
        message: t("notif_body", {
          label: t(state.labelKey),
          pct: state.pct,
          amount,
        }),
      })?.catch?.(() => {});
    }
    await chrome.storage.local.set({ alertState: { alertedPct: state.pct } });
  } else if (state.pct < settings.alertPct && alerted != null) {
    await chrome.storage.local.set({ alertState: { alertedPct: null } });
  }
}

// ---------- Notification de reset de période ----------
// La notif « quota réinitialisé » ne part que quand la période de facturation
// AVANCE (resetAt strictement supérieur à la fin de la dernière période
// connue) : une oscillation de lecture (source api vs vibe, lecture dégradée
// du storage vue sur Firefox Android) ne doit jamais notifier.
//
// parseResetTs n'accepte qu'une date ISO (string) ou un timestamp unix (s/ms)
// dans une plage crédible. Piège : Date.parse(0) coerce 0 en "0" et vaut
// ~an 2000 (> 0) — le simple check « ts > 0 » de la v1.0.1 laissait passer un
// reset_at numérique de 0 (epoch), d'où des notifs fantômes. D'où la borne
// de salubrité explicite : aucune date avant 2020 n'est un reset crédible.
const MIN_RESET_TS = Date.parse("2020-01-01T00:00:00Z");

function parseResetTs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw >= 1e12 && raw < 4e12) return raw; // timestamp ms
    if (raw >= 1e9 && raw < 4e9) return raw * 1000; // timestamp s
    return NaN;
  }
  if (typeof raw !== "string") return NaN;
  const ts = Date.parse(raw);
  return Number.isFinite(ts) && ts >= MIN_RESET_TS ? ts : NaN;
}

// Fin de la période représentée par une clé stockée : date ISO telle quelle,
// ou ancien format v1.0.0 « YYYY-MM » (mois calendaire) -> 1er du mois suivant.
function periodEndTs(period) {
  if (typeof period !== "string") return NaN;
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]), 1);
  return parseResetTs(period);
}

async function maybeNotifyReset(state, settings) {
  if (settings.notifyOnReset === false) return;
  const ts = parseResetTs(state.resetAt);
  // Lecture dégénérée (null, 0, "0", date illisible ou < 2020) : ignorée
  // SANS écraser resetNotif, sinon chaque oscillation notifierait à tort.
  if (!Number.isFinite(ts)) return;
  const periodKey = new Date(ts).toISOString();
  const { resetNotif } = await chrome.storage.local.get("resetNotif");
  const last = resetNotif?.period ?? null;
  if (last === periodKey) return;
  const lastEnd = periodEndTs(last);
  const lastKnown = Number.isFinite(lastEnd) ? lastEnd : null;
  // Pas d'avancée de la période (oscillation, valeur qui revient en arrière) :
  // aucune notif, et on conserve la période la plus récente connue.
  if (lastKnown != null && ts <= lastKnown) return;
  // Premier démarrage (last == null) ou clé héritée illisible (ex. v1.0.1
  // ayant pu écrire une date dégénérée) : on enregistre sans notifier.
  if (last != null && lastKnown != null && chrome.notifications?.create) {
    const t = tFor(settings);
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: t("notif_reset_title"),
      message: t("notif_reset_body"),
    })?.catch?.(() => {});
  }
  await chrome.storage.local.set({ resetNotif: { period: periodKey } });
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// Choisit la source de % la plus fraîche et la plus pertinente.
function pickBudgetRecord(consoleCredits, accountBudget) {
  const fresh = (rec) => rec && Date.now() - rec.fetchedAt < BUDGET_TTL_MS;
  if (fresh(accountBudget)) {
    if (accountBudget.vibe) {
      return {
        ...accountBudget.vibe,
        total: accountBudget.vibe.initial_budget,
        labelKey: "badge_plan_vibe",
        fetchedAt: accountBudget.fetchedAt,
        source: accountBudget.source,
      };
    }
    if (accountBudget.api) {
      return {
        ...accountBudget.api,
        total: accountBudget.api.initial_budget,
        labelKey: "badge_allocation",
        fetchedAt: accountBudget.fetchedAt,
        source: accountBudget.source,
      };
    }
  }
  if (
    fresh(consoleCredits) &&
    consoleCredits.usage_percentage != null &&
    (consoleCredits.total ?? 0) > 0
  ) {
    return { ...consoleCredits, labelKey: "badge_payg" };
  }
  return null;
}

// ---------- Pop-up ----------

const HOST_ORIGINS = ["https://admin.mistral.ai/*", "https://console.mistral.ai/*"];

// Firefox MV3 : host permissions opt-in et révocables. Sans elles, les
// fetch partent sans cookie et la pop-up dirait « connectez-vous » à tort.
// Navigateur sans API permissions (ou erreur) : on suppose l'accès accordé.
async function hasHostAccess() {
  try {
    if (!chrome.permissions?.contains) return true;
    return await chrome.permissions.contains({ origins: HOST_ORIGINS });
  } catch {
    return true;
  }
}

// Snapshot complet pour la pop-up : état du badge (même calcul que
// l'icône), infos compte, plan, erreurs de session.
async function getPopupState() {
  const settings = await getSettings();
  const st = await chrome.storage.local.get([
    "consoleCredits",
    "consoleCreditsError",
    "accountBudget",
    "accountBudgetError",
    "subscriptionPlan",
    "subscriptionPlanError",
  ]);
  const badge = await computeBadgeState();
  return {
    ok: true,
    hostAccess: await hasHostAccess(),
    version: chrome.runtime.getManifest().version,
    lang: resolveLangFor(settings),
    badge,
    settings: {
      warnPct: settings.warnPct,
      dangerPct: settings.dangerPct,
      lang: settings.lang ?? "system",
      theme: settings.theme ?? "system",
      alertsEnabled: settings.alertsEnabled !== false,
      alertPct: settings.alertPct ?? 90,
      notifyOnReset: settings.notifyOnReset !== false,
      iconProgress: settings.iconProgress ?? "projection",
    },
    account: {
      consoleCredits: st.consoleCredits ?? null,
      consoleCreditsError: st.consoleCreditsError ?? null,
      accountBudget: st.accountBudget ?? null,
      accountBudgetError: st.accountBudgetError ?? null,
      subscriptionPlan: st.subscriptionPlan ?? null,
      subscriptionPlanError: st.subscriptionPlanError ?? null,
    },
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "getPopupState") {
    getPopupState()
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true; // réponse asynchrone
  }

  if (msg.type === "refreshBudget") {
    refreshBudgetAndBadge({ force: msg.force === true })
      .then(() =>
        chrome.storage.local.get([
          "consoleCredits",
          "consoleCreditsError",
          "accountBudget",
          "accountBudgetError",
        ])
      )
      .then(sendResponse)
      // Toujours répondre, même si la chaîne échoue : sinon le port reste
      // ouvert (return true) et le await du popup ne se résout jamais.
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true; // réponse asynchrone
  }
});

