// Netstral - données du changelog, affichées dans la vue « Changelog » de la
// pop-up (extension/changelog.js -> window.NetstralChangelog).
// Entrées, plus récente en premier : { h: {fr, en}, p: {fr, en} } (texte brut,
// rendu via textContent) ; la pop-up choisit la langue résolue, fallback fr.
// La première entrée doit matcher la version du manifest (tests/changelog-smoke.mjs).
const NetstralChangelogData = [
  {
    h: {
      fr: "v1.0.5 — Interface rafraîchie, projection plus juste",
      en: "v1.0.5 — Refreshed interface, more accurate projection",
    },
    p: {
      fr: "Nouvelle interface : textes plus grands, pourcentage mis en avant, icônes vectorielles, cartes et bandeaux plus aérés, pop-up plus large. La barre sur l'icône et la pop-up projettent désormais sur la même période (celle qui se termine à la réinitialisation du quota) et n'affichent plus de projection les deux premiers jours, trop peu fiable. Contrastes renforcés (pourcentage, textes secondaires, liens, bouton), focus clavier visible, menu utilisable au clavier (Échap, flèches) et boutons icônes nommés pour les lecteurs d'écran. Montants au format de la langue choisie. Sur Firefox, un bouton « Autoriser l'accès » apparaît si l'accès aux domaines Mistral n'est pas accordé. Le seuil de notification ne s'enregistre plus à chaque frappe, et la ligne Crédits PAYG est masquée quand il n'y a pas de crédits.",
      en: "New interface: larger text, prominent percentage, vector icons, airier cards and banners, wider popup. The icon bar and the popup now project over the same period (the one ending at the quota reset) and no longer show a projection during the first two days, when it is unreliable. Stronger contrast (percentage, secondary text, links, button), visible keyboard focus, keyboard-friendly menu (Escape, arrows) and named icon buttons for screen readers. Amounts follow the chosen language format. On Firefox, a Grant access button appears when access to the Mistral domains is not granted. The notification threshold is no longer saved on every keystroke, and the PAYG credits row is hidden when there are no credits.",
    },
  },
  {
    h: {
      fr: "v1.0.4 — Barre de progression sur l'icône",
      en: "v1.0.4 — Progress bar on the icon",
    },
    p: {
      fr: "En plus du chiffre du badge, l'icône de l'extension affiche désormais une barre de progression dessinée en bas de l'icône : au choix aucune, l'avancement du mois en cours, ou la projection de consommation du quota à la fin du mois (barre pleine et rouge si la projection dépasse 100 %). Nouveau réglage « Barre sur l'icône » dans les réglages ; l'infobulle de l'icône indique aussi la valeur de la barre. Le badge affiche désormais le chiffre seul, sans le '%' (tronqué dans le badge étroit).",
      en: "In addition to the badge number, the extension icon now shows a progress bar drawn along the bottom of the icon: none, current month progress, or projected quota consumption at end of month (full red bar when the projection exceeds 100 %). New \"Bar on the icon\" setting in the settings; the icon tooltip also shows the bar value. The badge now shows the bare number, without the '%' (truncated in the narrow badge).",
    },
  },
  {
    h: {
      fr: "v1.0.3 — Lien Source vers le dépôt GitHub",
      en: "v1.0.3 — Source link to the GitHub repo",
    },
    p: {
      fr: "La vue À propos affiche désormais un lien « Source : github.com/scabon/netstral » vers le code source de l'extension, désormais public — couleur de lien lisible (accent, état visité inclus).",
      en: "The About view now shows a \"Source: github.com/scabon/netstral\" link to the extension's source code, now public — readable link color (accent, visited state included).",
    },
  },
  {
    h: {
      fr: "v1.0.2 — Notif « quota réinitialisé » encore plus fiabilisée",
      en: "v1.0.2 — \"quota reset\" notification made even more reliable",
    },
    p: {
      fr: "La notification de reset ne se déclenche désormais que quand la période de facturation avance réellement : une lecture de resetAt invalide (nombre 0/epoch — Date.parse(0) vaut l'an 2000 et passait le filtre de la v1.0.1, chaîne illisible, date antérieure à 2020), une oscillation entre sources (plan Vibe vs allocation API) ou une clé de période héritée d'une ancienne version ne déclenchent plus jamais la notification, et ne peuvent plus écraser la période connue. Un vrai changement de cycle (ex. 2026-12-01 -> 2027-01-01) notifie toujours une seule fois.",
      en: "The reset notification now only fires when the billing period actually advances: an invalid resetAt reading (0/epoch number — Date.parse(0) is the year 2000 and passed the v1.0.1 filter, unreadable string, date before 2020), an oscillation between sources (Vibe plan vs API allowance), or a period key inherited from an older version can no longer trigger the notification or overwrite the known period. A real cycle change (e.g. 2026-12-01 -> 2027-01-01) still notifies exactly once.",
    },
  },
  {
    h: {
      fr: "v1.0.1 — Correctifs (Firefox Android, notifications, description)",
      en: "v1.0.1 — Fixes (Firefox Android, notifications, description)",
    },
    p: {
      fr: "Pop-up sur Firefox for Android : affichage plein écran réparé (texte 16 px pleine largeur, liens « console / abonnement » visibles en bas de fenêtre — la classe android est désormais aussi détectée via getPlatformInfo, et un min-height JS qui dépassait le viewport de la fenêtre a été supprimé). Notification « quota réinitialisé » intempestive corrigée : une lecture de période invalide (nulle/epoch) n'est plus prise pour un nouveau cycle. Description corrigée : Netstral suit la consommation de ton compte Mistral (badge + pop-up) et ouvre chat.mistral.ai en un clic — il n'y a pas de chat intégré à l'extension.",
      en: "Popup on Firefox for Android: full-screen display fixed (16 px full-width text, \"console / subscription\" links visible at the bottom — the android class is now also detected via getPlatformInfo, and a min-height JS that overflowed the window viewport was removed). Spurious \"quota reset\" notification fixed: an invalid period reading (null/epoch) is no longer mistaken for a new cycle. Description fixed: Netstral tracks your Mistral account usage (badge + popup) and opens chat.mistral.ai in one click — there is no chat built into the extension.",
    },
  },
  {
    h: {
      fr: "v1.0.0 — Release initiale",
      en: "v1.0.0 — Initial release",
    },
    p: {
      fr: "Première version publique : Netstral lit la consommation de ton compte Mistral (crédits PAYG, budget du plan) via la session console, l'affiche sur l'icône et dans la pop-up, avec projection de fin de période et alertes à seuil. Sans session Mistral connectée, aucune donnée n'est affichée (le chat se fait sur chat.mistral.ai, hors extension).",
      en: "First public release: Netstral reads your Mistral account usage (PAYG credits, plan budget) via the console session, shows it on the icon and in the popup, with end-of-period projection and threshold alerts. Without a signed-in Mistral session, no data is shown (chat happens on chat.mistral.ai, outside the extension).",
    },
  },
];
if (typeof window !== "undefined") window.NetstralChangelog = NetstralChangelogData;
if (typeof globalThis !== "undefined") globalThis.NetstralChangelog = NetstralChangelogData;
if (typeof module !== "undefined" && module.exports) module.exports = NetstralChangelogData;
