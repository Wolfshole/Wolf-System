export const teamPermissionDefinitions = [
  { key: "start", label: "Startseite", group: "Allgemein" },
  { key: "meins", label: "Meins", group: "Allgemein" },
  { key: "nachrichten", label: "Nachrichten", group: "Allgemein" },
  { key: "kummerkasten", label: "Kummerkasten", group: "Allgemein" },
  { key: "kalender", label: "Kalender", group: "Allgemein" },
  { key: "dokumente", label: "Dokumente", group: "Allgemein" },
  { key: "nutzerliste", label: "Nutzerliste", group: "Nutzer" },
  { key: "faelle", label: "Fälle", group: "Nutzer" },
  { key: "widersprueche", label: "Widersprüche", group: "Nutzer" },
  { key: "meldungen", label: "Meldungen", group: "Nutzer" },
  { key: "team", label: "Teamliste", group: "Team" },
  { key: "tickets", label: "Tickets", group: "Team" },
  { key: "probezeiten", label: "Probezeiten", group: "Team" },
  { key: "abwesenheiten", label: "Abwesenheiten", group: "Team" },
  { key: "verwarnungen", label: "Verwarnungen", group: "Team" },
  { key: "ausschreibungen", label: "Ausschreibungen", group: "Bewerbungen" },
  { key: "eingang", label: "Bewerbungseingang", group: "Bewerbungen" },
  { key: "performance", label: "Performance", group: "Performance" },
];

export const allTeamPermissionKeys = teamPermissionDefinitions.map(({ key }) => key);

export function permissionsForTeamRoles(careerSettings, roleIds, fallbackPermissions = allTeamPermissionKeys) {
  if (!careerSettings?.groups?.length || !careerSettings?.careers?.length) return [...fallbackPermissions];
  const career = [...careerSettings.careers]
    .filter((entry) => roleIds.includes(entry.roleId))
    .sort((left, right) => (left.position ?? 0) - (right.position ?? 0))[0];
  if (!career) return [];
  const group = careerSettings.groups.find((entry) => entry.id === career.permissionGroupId);
  return group && Array.isArray(group.permissions) ? group.permissions : [];
}
