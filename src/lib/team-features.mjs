export const teamFeatureGroups = [
  {
    title: "Allgemein",
    description: "Dein Team, seine Laufbahnen und der Zugang zum Team-Dashboard.",
    features: [
      {
        key: "team_profile",
        title: "Team",
        description: "Teamzugriff und die Teamrollen für diesen Discord-Server konfigurieren.",
        icon: "♧",
        phase: "active",
        configurable: true,
      },
      {
        key: "careers",
        title: "Laufbahnen & Rechte",
        description: "Laufbahnen legen Ränge und Reihenfolge fest; Teamrollen bestimmen Zugriffsrechte.",
        icon: "♙",
        phase: "active",
        configurable: true,
      },
      {
        key: "custom_domain",
        title: "Eigene Domain",
        description: "Das Team-Dashboard unter einer eigenen Adresse bereitstellen.",
        icon: "◎",
        phase: "active",
        configurable: true,
      },
      {
        key: "custom_links",
        title: "Eigene Links",
        description: "Eigene Links in der Seitenleiste des Team-Dashboards.",
        icon: "↗",
        phase: "active",
        configurable: true,
      },
    ],
  },
  {
    title: "Team verwalten",
    description: "Alles für den Alltag deines Teams.",
    features: [
      {
        key: "ranks",
        title: "Up- & Downrank",
        description: "Teammitglieder befördern, zurückstufen und aus dem Team entfernen.",
        icon: "↕",
        phase: "active",
        configurable: true,
      },
      {
        key: "calendar",
        title: "Kalender & Meetings",
        description: "Termine mit Zu- und Absagen, Anwesenheit und Erinnerungen.",
        icon: "▣",
        phase: "active",
        configurable: true,
      },
      {
        key: "absences",
        title: "Abwesenheiten",
        description: "Mitglieder reichen Anträge mit Zeitraum ein; die Teamleitung entscheidet darüber.",
        icon: "◷",
        phase: "active",
      },
      {
        key: "activity",
        title: "Aktivität",
        description: "Aktuell protokollierte Moderationsaktionen; weitere Kennzahlen und Teamziele folgen.",
        icon: "⌁",
        phase: "active",
      },
      {
        key: "tickets",
        title: "Ticket-Zuweisung",
        description: "Offene Support-Tickets im Team-Dashboard Teammitgliedern zuweisen.",
        icon: "▣",
        phase: "active",
      },
      {
        key: "discord_roster",
        title: "Teamliste in Discord",
        description: "Eine automatisch aktuelle Liste der Teammitglieder in einem Discord-Kanal.",
        icon: "☷",
        phase: "planned",
      },
      {
        key: "team_warnings",
        title: "Team-Verwarnungen",
        description: "Interne Verwarnungen mit Höchstzahl und Protokollkanal.",
        icon: "⚠",
        phase: "planned",
      },
      {
        key: "concerns",
        title: "Kummerkasten",
        description: "Mitglieder senden vertrauliche Anliegen an die Teamleitung.",
        icon: "▱",
        phase: "active",
        dashboardSection: "kummerkasten",
      },
      {
        key: "appeals",
        title: "Widersprüche",
        description: "Mitglieder können Moderationsentscheidungen anfechten; das Team prüft sie.",
        icon: "☷",
        phase: "active",
        dashboardSection: "widersprueche",
      },
      {
        key: "documents",
        title: "Dokumente",
        description: "Regelwerke und Leitfäden mit Ordnern, Freigaben und Änderungsverlauf.",
        icon: "▤",
        phase: "active",
        dashboardSection: "dokumente",
      },
    ],
  },
  {
    title: "Bewerbungen & neue Mitglieder",
    description: "Von der Bewerbung bis zum Ende der Probezeit.",
    features: [
      {
        key: "applications",
        title: "Bewerbungs-System",
        description: "Ausschreibungen und Bewerbungen, bearbeitet im Team-Dashboard.",
        icon: "＋",
        phase: "active",
        configurable: true,
      },
      {
        key: "probation",
        title: "Probezeit",
        description: "Neue Mitglieder begleiten, mit Erinnerungen und eigener Rolle.",
        icon: "⌛",
        phase: "active",
        configurable: true,
      },
    ],
  },
];

export const teamFeatureKeys = teamFeatureGroups.flatMap((group) =>
  group.features.map((feature) => feature.key),
);

export const defaultTeamFeatures = Object.fromEntries(
  teamFeatureGroups.flatMap((group) => group.features.map((feature) => [
    feature.key,
    feature.phase === "active",
  ])),
);
