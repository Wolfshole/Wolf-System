import { randomUUID } from "node:crypto";
import {
  fetchBotGuildChannels,
  fetchBotGuildMember,
  fetchBotGuildMembers,
  fetchBotRoles,
  fetchBotTextChannels,
  hasManageGuildPermission,
  applyBotGuildTimeout,
  banBotGuildMember,
  kickBotGuildMember,
  readDashboardSession,
  setBotGuildMemberRank,
  setBotGuildMemberRoles,
} from "../../../../lib/server/auth.mjs";
import {
  closeTeamPosition,
  claimTeamApplicationReview,
  createTeamAbsenceRequest,
  createTeamProbation,
  createTeamApplication,
  deleteTeamPosition,
  getGuildTeamConfig,
  getGuildTeamProfile,
  getGuildTeamCareerSettings,
  getGuildTeamRankSettings,
  getGuildTeamCalendarSettings,
  getGuildTeamFeatureSettings,
  getGuildTeamDomains,
  getGuildTeamCustomLinks,
  getGuildTeamFeatures,
  getGuildSettings,
  getModerationActivity,
  getTeamActivityEntries,
  getWarningCount,
  getWarnings,
  getTeamPosition,
  getTeamApplications,
  getTeamAbsenceRequests,
  getTeamMemberStatuses,
  getTeamPositions,
  createTeamWorkspaceItem,
  deleteTeamWorkspaceItem,
  getTeamWorkspaceItems,
  updateTeamWorkspaceItem,
  getTeamProbations,
  finishTeamApplicationReview,
  releaseTeamApplicationReview,
  resetStaleTeamApplicationReviews,
  getTeamTicketAssignments,
  getGuildTicketTranscripts,
  getUserPreferences,
  reviewTeamAbsenceRequest,
  recordModerationActivity,
  saveGuildTeamConfig,
  saveGuildTeamProfile,
  saveGuildTeamCareerSettings,
  saveGuildTeamRankSettings,
  saveGuildTeamCalendarSettings,
  saveGuildTeamFeatureSettings,
  saveGuildTeamDomains,
  saveGuildTeamCustomLinks,
  saveTeamPosition,
  saveTeamPositionEditor,
  storeWarning,
  setTeamMemberStatus,
  setTeamTicketAssignment,
  setGuildTeamFeature,
  removeTemporaryBan,
  scheduleTemporaryBan,
  updateTeamPosition,
  updateTeamProbation,
  hasBotJoinedGuild,
} from "../../../../lib/server/db.mjs";
import {
  defaultTeamFeatures,
  teamFeatureKeys,
  teamFeatureGroups,
} from "../../../../lib/team-features.mjs";
import {
  sanitizeTeamFeatureSettings,
  teamFeatureSettings,
} from "../../../../lib/team-feature-settings.mjs";
import { allTeamPermissionKeys, permissionsForTeamRoles } from "../../../../lib/team-careers.mjs";
import { TeamRosterError, sendTeamRoster } from "../../../../lib/server/team-roster.mjs";
import { getApplicationSettings, notifyNewApplication } from "../../../../lib/server/team-applications.mjs";
import { getConcernSettings, logNewConcern } from "../../../../lib/server/team-log.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

// Normalisiert ein Datum/Zeit-Eingabe in eine lokale Wanduhrzeit (ohne Zeitzonen-Umrechnung),
// damit MySQL-DateTime-Spalten das Format "YYYY-MM-DD HH:MM:SS" erhalten.
const toLocalDateTime = (value) => {
  const match = String(value ?? "").trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  return match ? `${match[1]}T${match[2] || "00:00"}` : null;
};

function isDuplicateError(error) {
  return error?.code === "SQLITE_CONSTRAINT_UNIQUE" ||
    error?.code === "ER_DUP_ENTRY" ||
    /UNIQUE constraint failed|Duplicate entry/i.test(error?.message || "");
}

function validatePositionEditor(editor) {
  if (!editor || typeof editor !== "object" || Array.isArray(editor)) return "Ungültige Ausschreibungsdaten.";
  const serialized = JSON.stringify(editor);
  if (serialized.length > 1_500_000) return "Die Ausschreibungsdaten sind zu groß.";
  const translations = editor.translations;
  if (!translations || typeof translations !== "object" || Array.isArray(translations) ||
    !translations["de-DE"] || Object.keys(translations).length > 5) {
    return "Füge eine deutsche Standardübersetzung hinzu.";
  }
  for (const [locale, content] of Object.entries(translations)) {
    if (!/^[a-z]{2}-[A-Z]{2}$/.test(locale) || !content || typeof content !== "object" ||
      typeof content.title !== "string" || !content.title.trim() || content.title.length > 100 ||
      typeof content.shortDescription !== "string" || content.shortDescription.length > 255 ||
      typeof content.description !== "string" || content.description.length > 5000 ||
      typeof content.applicantProfile !== "string" || content.applicantProfile.length > 5000 ||
      !Array.isArray(content.questions) || content.questions.length > 20) {
      return "Prüfe Titel, Beschreibungen und Fragen der Übersetzung.";
    }
    const questionIds = new Set();
    for (const question of content.questions) {
      if (!question || typeof question !== "object" || typeof question.id !== "string" ||
        !question.id || question.id.length > 64 || questionIds.has(question.id) ||
        !["short_text", "long_text", "number"].includes(question.type) ||
        typeof question.text !== "string" || !question.text.trim() || question.text.length > 255 ||
        typeof question.helpText !== "string" || question.helpText.length > 500 ||
        typeof question.placeholder !== "string" || question.placeholder.length > 255 ||
        typeof question.required !== "boolean") {
        return "Prüfe die Fragetypen und Texte deiner Fragen.";
      }
      questionIds.add(question.id);
      for (const key of ["minLength", "maxLength", "minValue", "maxValue"]) {
        const value = question[key];
        if (value !== null && value !== undefined &&
          (!Number.isInteger(value) || value < 0 || value > 5000)) {
          return "Die Grenzen einer Frage müssen zwischen 0 und 5000 liegen.";
        }
      }
      if (question.minLength != null && question.maxLength != null && question.minLength > question.maxLength) {
        return "Die minimale Zeichenanzahl darf nicht größer als die maximale sein.";
      }
      if (question.minValue != null && question.maxValue != null && question.minValue > question.maxValue) {
        return "Der Mindestwert darf nicht größer als der Höchstwert sein.";
      }
    }
  }
  const settings = editor.settings;
  if (!settings || typeof settings !== "object" ||
    !["isActive", "isOpen", "isInternal"].every((key) => typeof settings[key] === "boolean")) {
    return "Prüfe die Ausschreibungseinstellungen.";
  }
  if (settings.defaultProbationDays !== null &&
    (!Number.isInteger(settings.defaultProbationDays) ||
      settings.defaultProbationDays < 0 || settings.defaultProbationDays > 365)) {
    return "Die Standard-Probezeit muss zwischen 0 und 365 Tagen liegen.";
  }
  if (typeof settings.imageData !== "string" ||
    (settings.imageData && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(settings.imageData))) {
    return "Das Ausschreibungsbild muss ein PNG-, JPEG- oder WebP-Bild sein.";
  }
  for (const key of ["allowedRoleIds", "assignableRankRoleIds", "assignableRoleIds", "assignedMemberIds"]) {
    if (!Array.isArray(settings[key]) || settings[key].length > 100 ||
      settings[key].some((id) => !isDiscordId(id))) {
      return "Prüfe die ausgewählten Rollen und Teammitglieder.";
    }
  }
  return null;
}

async function getTeamAccess(request, guildId) {
  if (!isDiscordId(guildId)) {
    return { response: new Response("Ungültige Server-ID.", { status: 400 }) };
  }
  const session = await readDashboardSession(request);
  if (!session) return { response: new Response("Bitte melde dich mit Discord an.", { status: 401 }) };
  if (!await hasBotJoinedGuild(guildId)) {
    return { response: new Response("Wolf ist diesem Server noch nicht beigetreten.", { status: 409 }) };
  }

  const guild = session.guilds.find((entry) => entry.id === guildId);
  const isAdmin = Boolean(guild && hasManageGuildPermission(guild));
  const [config, member, savedFeatures, careerSettings] = await Promise.all([
    getGuildTeamConfig(guildId),
    fetchBotGuildMember(guildId, session.user.id),
    getGuildTeamFeatures(guildId),
    getGuildTeamCareerSettings(guildId),
  ]);
  if (!member) return { response: new Response("Du bist kein Mitglied dieses Servers.", { status: 403 }) };
  const features = { ...defaultTeamFeatures, ...savedFeatures };
  const isLead = member.roles.some((roleId) => config.leadRoleIds.includes(roleId));
  if (!features.team_profile && !isAdmin) {
    return { response: new Response("Das Team-Dashboard ist derzeit deaktiviert.", { status: 403 }) };
  }
  const isTeamMember = isAdmin || isLead ||
    member.roles.some((roleId) => config.rankRoleIds.includes(roleId));
  const permissions = isAdmin || isLead
    ? allTeamPermissionKeys
    : permissionsForTeamRoles(careerSettings, member.roles);
  return {
    session,
    guild,
    config,
    features,
    member,
    isAdmin,
    isLead,
    isTeamMember,
    careerSettings,
    permissions,
  };
}

function jsonBody(request) {
  return request.json().catch(() => null);
}

// Aktivitäts-Übersicht: ?view=activity&from=YYYY-MM-DD&to=YYYY-MM-DD
async function getActivityOverview(request, guildId, access) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
  if (!access.features.activity) return json({ error: "Das Aktivitäts-Modul ist deaktiviert." }, 409);
  if (!access.isAdmin && !access.isLead && !access.permissions.includes("performance")) {
    return json({ error: "Dieser Bereich ist für deine Laufbahn-Rechtegruppe nicht freigegeben." }, 403);
  }

  const query = new URL(request.url).searchParams;
  const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || "") && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
  const from = query.get("from");
  const to = query.get("to");
  if (!isDay(from) || !isDay(to) || from > to) return json({ error: "Ungültiger Zeitraum." }, 400);
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 > 366) {
    return json({ error: "Der Zeitraum darf höchstens 366 Tage umfassen." }, 400);
  }

  const settings = sanitizeTeamFeatureSettings("activity", await getGuildTeamFeatureSettings(guildId, "activity"));
  const [members, entries] = await Promise.all([
    fetchBotGuildMembers(guildId),
    getTeamActivityEntries(guildId, from, to),
  ]);
  const teamMembers = members.filter((member) => member.roles.some((roleId) =>
    access.config.rankRoleIds.includes(roleId) || access.config.leadRoleIds.includes(roleId)));
  const rows = new Map(teamMembers.map((member) => [member.userId, {
    id: member.userId,
    name: member.nickname || member.username,
    avatar: member.avatar ? `https://cdn.discordapp.com/avatars/${member.userId}/${member.avatar}.png?size=64` : null,
    ticket: 0,
    support: 0,
    mod: 0,
  }]));

  const series = new Map();
  const count = (kind, list) => {
    for (const entry of list) {
      const day = series.get(entry.day) || { date: entry.day, ticket: 0, support: 0, mod: 0 };
      day[kind] += 1;
      series.set(entry.day, day);
      const member = rows.get(entry.userId);
      if (member) member[kind] += 1;
    }
  };
  count("ticket", entries.tickets);
  if (settings.includeVoiceSupport) count("support", entries.voice);
  if (settings.includeModeration) count("mod", entries.moderation);

  return json({
    teamSize: teamMembers.length,
    members: [...rows.values()],
    series: [...series.values()].sort((a, b) => a.date.localeCompare(b.date)),
  });
}

export async function GET({ request, params }) {
  const access = await getTeamAccess(request, params.guildId);
  if (access.response) return access.response;
  if (!access.isTeamMember) {
    return new Response("Du hast keinen Zugriff auf die Teamverwaltung.", { status: 403 });
  }

  if (new URL(request.url).searchParams.get("view") === "activity") {
    return getActivityOverview(request, params.guildId, access);
  }

  const [roles, positions, statuses] = await Promise.all([
    fetchBotRoles(params.guildId),
    getTeamPositions(params.guildId),
    getTeamMemberStatuses(params.guildId),
  ]);
  const careerSettings = await getGuildTeamCareerSettings(params.guildId);
  const response = {
    isAdmin: access.isAdmin,
    isLead: access.isLead,
    canReviewApplications: false,
    config: access.config,
    careerSettings,
    domains: await getGuildTeamDomains(params.guildId),
    customLinks: await getGuildTeamCustomLinks(params.guildId),
    permissions: access.permissions,
    features: access.features,
    roles,
    positions,
    statuses,
    ownStatus: statuses.find((status) => status.user_id === access.session.user.id) || {
      status: "active",
      note: "",
    },
  };
  const workspaceItems = await getTeamWorkspaceItems(params.guildId);
  const workspacePermission = {
    post: "nachrichten", calendar: "kalender", document: "dokumente",
    complaint: "kummerkasten", case: "faelle", appeal: "widersprueche", report: "meldungen",
  };
  const workspaceFeature = { complaint: "concerns", appeal: "appeals", document: "documents" };
  response.workspaceItems = workspaceItems.filter((item) => {
    const featureEnabled = !workspaceFeature[item.item_type] || access.features[workspaceFeature[item.item_type]];
    if (!featureEnabled) return false;
    if (access.isAdmin || access.isLead) return true;
    return access.permissions.includes(workspacePermission[item.item_type]) &&
      (item.item_type !== "complaint" || !item.is_anonymous || item.created_by === access.session.user.id);
  });
  const probationRows = access.features.probation
    ? await getTeamProbations(
      params.guildId,
      access.isAdmin || access.isLead ? null : access.session.user.id,
    )
    : [];
  const absenceRows = access.features.absences
    ? await getTeamAbsenceRequests(
      params.guildId,
      access.isAdmin || access.isLead ? null : access.session.user.id,
    )
    : [];
  const assignedPositionIds = new Set(positions
    .filter((position) => {
      const settings = JSON.parse(position.editor_json || "{}").settings || {};
      return settings.assignedMemberIds?.includes(access.session.user.id);
    })
    .map((position) => position.position_id));
  response.canReviewApplications = access.isAdmin || access.isLead || assignedPositionIds.size > 0;
  if (response.canReviewApplications) {
    await resetStaleTeamApplicationReviews(params.guildId);
  }

  if (access.isAdmin || access.isLead) {
    const [members, applications, assignments, channels, activity, ticketTranscripts] = await Promise.all([
      fetchBotGuildMembers(params.guildId),
      getTeamApplications(params.guildId),
      getTeamTicketAssignments(params.guildId),
      fetchBotGuildChannels(params.guildId),
      getModerationActivity(params.guildId),
      getGuildTicketTranscripts(params.guildId),
    ]);
    const teamMembers = members.filter((member) =>
      member.roles.some((roleId) =>
        access.config.rankRoleIds.includes(roleId) || access.config.leadRoleIds.includes(roleId),
      ),
    );
    const ticketAssignments = new Map(
      assignments.map((assignment) => [assignment.ticket_channel_id, assignment.user_id]),
    );
    const membersById = new Map(members.map((member) => [member.userId, member]));
    response.teamMembers = teamMembers.map((member) => ({
      ...member,
      status: statuses.find((status) => status.user_id === member.userId) || {
        status: "active",
        note: "",
      },
    }));
    response.guildMembers = members.map(({ userId, username, nickname, avatar, roles, joinedAt }) => ({ userId, username, nickname, avatar, roles, joinedAt }));
    response.applications = applications;
    response.availableMembers = members.map(({ userId, username }) => ({ userId, username }));
    response.tickets = channels
      .filter((channel) => channel.topic.startsWith("wolf-ticket:open:"))
      .map((channel) => ({
        id: channel.id,
        name: channel.name,
        ownerId: channel.topic.split(":")[3] || "",
        assignedUserId: ticketAssignments.get(channel.id) || "",
      }));
    response.activity = access.features.activity && (access.isAdmin || access.isLead || access.permissions.includes("performance")) ? activity : [];
    response.caseActivity = access.isAdmin || access.isLead || access.permissions.some((permission) => ["faelle", "meldungen", "verwarnungen", "nutzerliste"].includes(permission)) ? activity : [];
    response.ticketTranscripts = access.isAdmin || access.isLead || access.permissions.includes("faelle") ? ticketTranscripts : [];
    if (!access.features.tickets || (!access.isAdmin && !access.isLead && !access.permissions.includes("tickets"))) response.tickets = [];
    response.probations = probationRows.map((probation) => {
      const member = membersById.get(probation.user_id);
      return {
        ...probation,
        username: member?.username || probation.user_id,
        avatar: member?.avatar || null,
        roles: member?.roles || [],
        effectiveStatus: probation.status === "active" &&
          probation.end_date < new Date().toISOString().slice(0, 10)
          ? "decision_pending"
          : probation.status,
      };
    });
    response.absenceRequests = absenceRows.map((absence) => {
      const member = membersById.get(absence.user_id);
      return {
        ...absence,
        username: member?.username || absence.user_id,
        avatar: member?.avatar || null,
      };
    });
  } else {
    const members = await fetchBotGuildMembers(params.guildId);
    const showMemberDirectory = access.permissions.some((permission) => ["nutzerliste", "team", "faelle", "meldungen"].includes(permission));
    const showTeamDirectory = access.permissions.some((permission) => ["team", "tickets"].includes(permission));
    response.guildMembers = showMemberDirectory
      ? members.map(({ userId, username, nickname, avatar, roles, joinedAt }) => ({ userId, username, nickname, avatar, roles, joinedAt }))
      : [];
    response.teamMembers = showTeamDirectory ? members
      .filter((member) => member.roles.some((roleId) =>
        access.config.rankRoleIds.includes(roleId) || access.config.leadRoleIds.includes(roleId),
      ))
      .map((member) => {
        const status = statuses.find((entry) => entry.user_id === member.userId);
        return {
        ...member,
        status: {
          status: status?.status || "active",
          note: status?.note || "",
          updated_at: status?.updated_at || null,
        },
        };
      }) : [];
    response.probations = probationRows.map((probation) => ({
      ...probation,
      username: access.member.username,
      avatar: access.member.avatar,
      roles: access.member.roles,
      effectiveStatus: probation.status === "active" &&
        probation.end_date < new Date().toISOString().slice(0, 10)
        ? "decision_pending"
        : probation.status,
    }));
    response.absenceRequests = absenceRows.map((absence) => ({
      ...absence,
      username: access.member.username,
      avatar: access.member.avatar,
    }));
    if (assignedPositionIds.size) {
      const applications = (await getTeamApplications(params.guildId))
        .filter((application) => assignedPositionIds.has(application.position_id));
      const applicantIds = new Set(applications.map((application) => application.user_id));
      const applicants = await fetchBotGuildMembers(params.guildId);
      response.applications = applications;
      response.availableMembers = applicants
        .filter((applicant) => applicantIds.has(applicant.userId))
        .map(({ userId, username }) => ({ userId, username }));
    }
  }
  if (!access.isAdmin && !access.isLead && !access.permissions.includes("eingang")) {
    response.canReviewApplications = false;
    response.applications = [];
  }

  return Response.json(response, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST({ request, params }) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response("Ungültige Anfragequelle.", { status: 403 });
  }
  const access = await getTeamAccess(request, params.guildId);
  if (access.response) return access.response;
  const body = await jsonBody(request);
  if (!body || typeof body.action !== "string") {
    return new Response("Ungültige Anfrage.", { status: 400 });
  }

  if (body.action === "feature_toggle") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Team-Module ändern.", { status: 403 });
    if (!teamFeatureKeys.includes(body.featureKey) || typeof body.enabled !== "boolean") {
      return new Response("Ungültige Team-Modul-Einstellung.", { status: 400 });
    }
    const feature = teamFeatureGroups.flatMap((group) => group.features)
      .find((entry) => entry.key === body.featureKey);
    if (!feature || feature.phase !== "active") {
      return new Response("Dieses Modul wird in einer späteren Ausbaustufe freigeschaltet.", { status: 409 });
    }
    await setGuildTeamFeature(params.guildId, body.featureKey, body.enabled);
    return Response.json({ ok: true, enabled: body.enabled });
  }

  if (body.action === "custom_domain_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen eigene Domains einrichten.", { status: 403 });
    const normalizeHost = (value) => {
      if (typeof value !== "string") return null;
      const host = value.trim().toLowerCase().replace(/\.$/, "");
      if (!host) return "";
      if (host.length > 253 || host.includes("://") || host.includes("/") || host.includes("@") ||
        !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
      return host;
    };
    const dashboardHost = normalizeHost(body.dashboardHost);
    const applicationsHost = normalizeHost(body.applicationsHost);
    if (dashboardHost === null || applicationsHost === null ||
      (dashboardHost && dashboardHost === applicationsHost)) {
      return new Response("Gib zwei gültige, unterschiedliche Domains ohne https:// oder Pfad ein.", { status: 400 });
    }
    await saveGuildTeamDomains(params.guildId, dashboardHost, applicationsHost);
    return Response.json({ ok: true, domains: { dashboardHost, applicationsHost } });
  }

  if (body.action === "custom_links_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen eigene Team-Links bearbeiten.", { status: 403 });
    if (!Array.isArray(body.links) || body.links.length > 30) {
      return new Response("Du kannst höchstens 30 eigene Links speichern.", { status: 400 });
    }
    const ids = new Set();
    const links = [];
    for (const link of body.links) {
      if (!link || typeof link.id !== "string" || !/^[\w-]{1,64}$/.test(link.id) || ids.has(link.id) ||
        typeof link.label !== "string" || !link.label.trim() || link.label.trim().length > 40 ||
        typeof link.url !== "string" || !link.url.trim() || link.url.trim().length > 500) {
        return new Response("Jeder Link braucht einen eindeutigen Schlüssel, einen Namen und eine gültige Adresse.", { status: 400 });
      }
      const url = link.url.trim();
      const safeRelative = url.startsWith("/") && !url.startsWith("//") && !url.includes("\\") && !/[\u0000-\u001f]/.test(url);
      let safeAbsolute = false;
      try {
        const parsed = new URL(url);
        safeAbsolute = ["https:", "http:"].includes(parsed.protocol) && Boolean(parsed.hostname);
      } catch {}
      if (!safeRelative && !safeAbsolute) return new Response("Links müssen interne Pfade oder HTTP(S)-Adressen sein.", { status: 400 });
      ids.add(link.id);
      links.push({ id: link.id, label: link.label.trim(), url });
    }
    await saveGuildTeamCustomLinks(params.guildId, links);
    return Response.json({ ok: true, customLinks: links });
  }

  if (body.action === "team_profile_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen das Team bearbeiten.", { status: 403 });
    const profile = body.profile;
    if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
      return new Response("Ungültige Team-Daten.", { status: 400 });
    }
    const name = typeof profile.name === "string" ? profile.name.trim() : "";
    const description = typeof profile.description === "string" ? profile.description.trim() : "";
    if (!name || name.length > 60) return new Response("Bitte gib einen Teamnamen mit höchstens 60 Zeichen an.", { status: 400 });
    if (description.length > 255) return new Response("Die Beschreibung darf höchstens 255 Zeichen lang sein.", { status: 400 });
    const teamRoleId = typeof profile.teamRoleId === "string" ? profile.teamRoleId.trim() : "";
    if (teamRoleId) {
      if (!isDiscordId(teamRoleId)) return new Response("Wähle eine gültige Teamrolle.", { status: 400 });
      const roles = await fetchBotRoles(params.guildId).catch(() => []);
      if (!roles.some((role) => role.id === teamRoleId)) {
        return new Response("Diese Rolle existiert auf dem Server nicht.", { status: 400 });
      }
    }
    const color = typeof profile.color === "string" ? profile.color.trim().toLowerCase() : "";
    if (color && !/^#[0-9a-f]{6}$/.test(color)) return new Response("Wähle eine gültige Farbe.", { status: 400 });
    for (const key of ["logo", "banner", "favicon"]) {
      const value = profile[key];
      if (value && (typeof value !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value))) {
        return new Response("Bitte lade gültige Bilder (PNG, JPEG, WEBP oder GIF) hoch.", { status: 400 });
      }
    }
    if (JSON.stringify(profile).length > 4_000_000) {
      return new Response("Die Bilder sind zu groß. Bitte wähle kleinere Dateien.", { status: 413 });
    }
    const saved = await saveGuildTeamProfile(params.guildId, profile);
    return Response.json({ ok: true, profile: saved });
  }

  if (body.action === "workspace_create") {
    const type = body.itemType;
    const allowedTypes = ["complaint", "post", "calendar", "document", "case", "appeal", "report", "todo"];
    if (!allowedTypes.includes(type)) return new Response("Ungültiger Eintragstyp.", { status: 400 });
    const workspaceFeature = { complaint: "concerns", appeal: "appeals", document: "documents", calendar: "calendar", todo: "calendar" }[type];
    if (workspaceFeature && !access.features[workspaceFeature]) return new Response("Dieses Team-Modul ist derzeit deaktiviert.", { status: 409 });
    if (type === "complaint" && !access.isTeamMember) return new Response("Nur Teammitglieder können hier ein Anliegen einreichen.", { status: 403 });
    const concernSettings = type === "complaint" ? await getConcernSettings(params.guildId) : null;
    if (concernSettings && !concernSettings.enabled) return new Response("Der Kummerkasten ist derzeit deaktiviert.", { status: 409 });
    if (type !== "complaint" && !(access.isAdmin || access.isLead)) {
      return new Response("Nur die Teamleitung darf diesen Eintrag erstellen.", { status: 403 });
    }
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 255) : "";
    const content = typeof body.body === "string" ? body.body.trim().slice(0, 10000) : "";
    if (type === "complaint" && content.length < 10) return new Response("Bitte beschreibe dein Anliegen mit mindestens 10 Zeichen.", { status: 400 });
    if (["post", "document", "case", "appeal", "report", "todo"].includes(type) && !title) return new Response("Bitte gib einen Titel an.", { status: 400 });
    const isAnonymous = type === "complaint" && body.isAnonymous === true;
    let startAt = null;
    let endAt = null;
    if (type === "calendar") {
      const start = Date.parse(body.startAt);
      const end = Date.parse(body.endAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return new Response("Bitte prüfe Beginn und Ende des Termins.", { status: 400 });
      startAt = toLocalDateTime(body.startAt);
      endAt = toLocalDateTime(body.endAt);
    } else if (type === "todo") {
      const due = Date.parse(body.startAt);
      if (!Number.isFinite(due)) return new Response("Bitte gib ein Fälligkeitsdatum an.", { status: 400 });
      startAt = toLocalDateTime(body.startAt);
    }
    const metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {};
    const status = type === "calendar" ? "scheduled" : type === "post" || type === "document" ? "published" : "open";
    await createTeamWorkspaceItem({
      id: randomUUID(), guildId: params.guildId, type,
      createdBy: isAnonymous ? null : access.session.user.id,
      isAnonymous, title: title || (type === "complaint" ? "Anliegen" : ""), body: content,
      status, startAt, endAt, metadata,
    });
    if (concernSettings) {
      await logNewConcern({
        guildId: params.guildId,
        origin: new URL(request.url).origin,
        userId: access.session.user.id,
        isAnonymous,
        settings: concernSettings,
      });
    }
    return Response.json({ ok: true }, { status: 201 });
  }

  if (body.action === "workspace_update" || body.action === "workspace_delete") {
    if (!(access.isAdmin || access.isLead)) return new Response("Nur die Teamleitung darf Einträge bearbeiten.", { status: 403 });
    if (typeof body.itemId !== "string" || body.itemId.length > 64) return new Response("Ungültiger Eintrag.", { status: 400 });
    if (body.action === "workspace_delete") {
      await deleteTeamWorkspaceItem(params.guildId, body.itemId);
      return Response.json({ ok: true });
    }
    const currentItems = await getTeamWorkspaceItems(params.guildId);
    const item = currentItems.find((entry) => entry.workspace_item_id === body.itemId);
    if (!item) return new Response("Eintrag nicht gefunden.", { status: 404 });
    const validStatuses = ["open", "processing", "resolved", "published", "scheduled", "cancelled"];
    const status = validStatuses.includes(body.status) ? body.status : item.status;
    await updateTeamWorkspaceItem(params.guildId, body.itemId, {
      title: typeof body.title === "string" ? body.title.trim().slice(0, 160) : item.title,
      body: typeof body.body === "string" ? body.body.trim().slice(0, 10000) : item.body,
      status, startAt: body.startAt ? toLocalDateTime(body.startAt) : item.start_at, endAt: body.endAt ? toLocalDateTime(body.endAt) : item.end_at,
      metadata: item.metadata,
    });
    return Response.json({ ok: true });
  }

  if (body.action === "apply") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    const applicationSettings = await getApplicationSettings(params.guildId);
    if (!applicationSettings.enabled) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!isDiscordId(access.session.user.id)) {
      return new Response("Ungültiges Discord-Profil.", { status: 403 });
    }
    if (typeof body.positionId !== "string") {
      return new Response("Ungültige Ausschreibung.", { status: 400 });
    }
    const position = await getTeamPosition(params.guildId, body.positionId);
    if (!position || !position.is_open) {
      return new Response("Diese Stelle ist nicht mehr ausgeschrieben.", { status: 404 });
    }
    if (!position.is_active) {
      return new Response("Diese Ausschreibung ist derzeit nicht aktiv.", { status: 409 });
    }
    if (position.is_internal) {
      return new Response("Diese Ausschreibung ist nur im Team-Dashboard sichtbar.", { status: 403 });
    }
    const positionEditor = JSON.parse(position.editor_json || "{}");
    const allowedRoleIds = positionEditor.settings?.allowedRoleIds || [];
    if (allowedRoleIds.length && !allowedRoleIds.some((roleId) => access.member.roles.includes(roleId))) {
      return new Response("Deine Discord-Rollen sind für diese Ausschreibung nicht freigeschaltet.", { status: 403 });
    }
    const translations = positionEditor.translations || {};
    const preferredLocale = (await getUserPreferences(access.session.user.id)).language === "en"
      ? "en"
      : "de";
    const selectedContent = translations[preferredLocale === "en" ? "en-US" : "de-DE"] ||
      Object.entries(translations).find(([locale]) => locale.startsWith(`${preferredLocale}-`))?.[1] ||
      translations["de-DE"];
    const questions = selectedContent?.questions || [];
    let applicationMessage;
    if (questions.length) {
      if (!Array.isArray(body.answers) || body.answers.length !== questions.length) {
        return new Response("Bitte beantworte alle Fragen der Ausschreibung.", { status: 400 });
      }
      const submittedAnswers = new Map();
      for (const answer of body.answers) {
        if (!answer || typeof answer.questionId !== "string" ||
          typeof answer.value !== "string" || submittedAnswers.has(answer.questionId)) {
          return new Response("Ungültige Antworten.", { status: 400 });
        }
        submittedAnswers.set(answer.questionId, answer.value);
      }
      const normalizedAnswers = [];
      for (const question of questions) {
        if (!submittedAnswers.has(question.id)) {
          return new Response("Bitte beantworte alle Fragen der Ausschreibung.", { status: 400 });
        }
        const value = submittedAnswers.get(question.id).trim();
        if (question.required && !value) {
          return new Response(`Die Frage „${question.text}“ muss beantwortet werden.`, { status: 400 });
        }
        if (value && ["short_text", "long_text"].includes(question.type) &&
          ((question.minLength != null && value.length < question.minLength) ||
            (question.maxLength != null && value.length > question.maxLength))) {
          return new Response(`Die Antwort auf „${question.text}“ hat eine ungültige Länge.`, { status: 400 });
        }
        if (value && question.type === "number") {
          const number = Number(value);
          if (!Number.isFinite(number) ||
            (question.minValue != null && number < question.minValue) ||
            (question.maxValue != null && number > question.maxValue)) {
            return new Response(`Die Antwort auf „${question.text}“ liegt außerhalb des erlaubten Bereichs.`, { status: 400 });
          }
        }
        normalizedAnswers.push({
          questionId: question.id,
          question: question.text,
          value,
        });
      }
      applicationMessage = JSON.stringify({ version: 1, answers: normalizedAnswers });
    } else {
      if (typeof body.message !== "string" ||
        body.message.trim().length < 20 || body.message.length > 3000) {
        return new Response("Bitte schreibe mindestens 20 und höchstens 3000 Zeichen.", { status: 400 });
      }
      applicationMessage = body.message.trim();
    }
    if (applicationMessage.length > 60_000) {
      return new Response("Die Antworten sind zu lang.", { status: 400 });
    }
    try {
      await createTeamApplication({
        applicationId: randomUUID(),
        guildId: params.guildId,
        positionId: body.positionId,
        userId: access.session.user.id,
        message: applicationMessage,
      });
    } catch (error) {
      if (isDuplicateError(error)) {
        return new Response("Für diese Stelle hast du dich bereits beworben.", { status: 409 });
      }
      throw error;
    }
    await notifyNewApplication({
      guildId: params.guildId,
      origin: new URL(request.url).origin,
      positionTitle: position.title,
      userId: access.session.user.id,
      settings: applicationSettings,
    });
    return Response.json({ ok: true }, { status: 201 });
  }

  if (!access.isTeamMember) {
    return new Response("Du hast keinen Zugriff auf die Teamverwaltung.", { status: 403 });
  }

  if (!access.isAdmin && !access.isLead) {
    const requiredPermission = {
      absence_request: "meins",
      availability: "meins",
      assign_ticket: "tickets",
      probation_start: "probezeiten",
      probation_decision: "probezeiten",
      probation_extend: "probezeiten",
      change_rank: "team",
      member_warn: "nutzerliste",
      member_kick: "nutzerliste",
      workspace_create: body.itemType === "complaint" ? "kummerkasten" : "faelle",
      application_review: "eingang",
    }[body.action];
    const profilePermissionDenied = body.action === "member_profile" &&
      !access.permissions.some((permission) => ["nutzerliste", "team"].includes(permission));
    if (profilePermissionDenied || (requiredPermission && !access.permissions.includes(requiredPermission))) {
      return new Response("Diese Aktion ist für deine Laufbahn-Rechtegruppe nicht freigegeben.", { status: 403 });
    }
  }

  if (["member_profile", "member_warn", "member_kick"].includes(body.action)) {
    if (!isDiscordId(body.userId)) return new Response("Ungültige Nutzer-ID.", { status: 400 });
    if (body.action === "member_profile") {
      const [warnings, settings] = await Promise.all([
        getWarnings(params.guildId, body.userId),
        getGuildSettings(params.guildId),
      ]);
      const warningCount = await getWarningCount(params.guildId, body.userId, settings.moderation_settings.warning_window_days);
      return Response.json({ warnings, warningCount, warningLimit: settings.moderation_settings.minimum_warnings });
    }
    if (!access.isAdmin && !access.isLead) return new Response("Nur die Teamleitung darf diese Aktion ausführen.", { status: 403 });
    if (body.userId === access.session.user.id) return new Response("Du kannst diese Aktion nicht auf dich selbst anwenden.", { status: 403 });
    const target = await fetchBotGuildMember(params.guildId, body.userId);
    if (!target) return new Response("Dieses Mitglied wurde nicht gefunden.", { status: 404 });
    const targetIsLead = target.roles.some((roleId) => access.config.leadRoleIds.includes(roleId));
    if (!access.isAdmin && targetIsLead) return new Response("Du darfst keine Teamleitung verwalten.", { status: 403 });
    const roles = await fetchBotRoles(params.guildId);
    const roleById = new Map(roles.map((role) => [role.id, role]));
    const highestPosition = (roleIds) => Math.max(0, ...roleIds.map((id) => roleById.get(id)?.position || 0));
    const requesterPosition = highestPosition(access.member.roles);
    const targetPosition = highestPosition(target.roles);
    const targetHasAdminRole = target.roles.some((id) => {
      const permissions = BigInt(roleById.get(id)?.permissions || "0");
      return (permissions & (1n << 3n)) !== 0n;
    });
    if (!access.isAdmin && (targetHasAdminRole || requesterPosition <= targetPosition)) {
      return new Response("Du kannst dieses Mitglied wegen seiner Rollen-Hierarchie nicht moderieren.", { status: 403 });
    }
    const moderationSettings = await getGuildSettings(params.guildId);
    const moderationCommand = body.action === "member_warn" ? "warn" : body.action === "member_kick" ? "kick" : "";
    if (moderationCommand && (moderationSettings.modules.moderation === false || moderationSettings.modules[moderationCommand] === false)) {
      return new Response("Diese Moderationsaktion ist für den Server deaktiviert.", { status: 409 });
    }
    const blacklistedRoles = moderationSettings.moderation_roles?.blacklist || [];
    if (target.roles.some((roleId) => blacklistedRoles.includes(roleId))) {
      return new Response("Dieses Mitglied ist durch die Moderations-Blacklist geschützt.", { status: 403 });
    }
    if (body.action === "member_warn") {
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!reason || reason.length > 500) return new Response("Gib einen Grund mit höchstens 500 Zeichen an.", { status: 400 });
      const result = await storeWarning({
        guildId: params.guildId,
        userId: body.userId,
        moderatorId: access.session.user.id,
        reason,
      });
      await recordModerationActivity({ guildId: params.guildId, moderatorId: access.session.user.id, targetId: body.userId, action: "warn", reason }).catch((error) => console.error("[Dashboard] Verwarnung konnte nicht protokolliert werden:", error));
      let automaticAction = "";
      if (result.escalation) {
        const actionReason = `Automatische Strafe nach Verwarnung: ${reason}`;
        try {
          if (result.escalation.action === "mute") {
            await applyBotGuildTimeout(params.guildId, body.userId, result.escalation.mute_duration_minutes * 60_000, actionReason);
            automaticAction = `Timeout für ${result.escalation.mute_duration_minutes} Minuten`;
          } else if (result.escalation.action === "kick") {
            await kickBotGuildMember(params.guildId, body.userId, actionReason);
            automaticAction = "Mitglied wurde automatisch entfernt";
          } else if (["temporary_ban", "permanent_ban"].includes(result.escalation.action)) {
            const expiresAt = result.escalation.action === "temporary_ban"
              ? Date.now() + result.escalation.temporary_ban_hours * 3_600_000
              : null;
            if (expiresAt) await scheduleTemporaryBan(params.guildId, body.userId, expiresAt);
            try {
              await banBotGuildMember(params.guildId, body.userId, actionReason);
            } catch (error) {
              if (expiresAt) await removeTemporaryBan(params.guildId, body.userId).catch(() => {});
              throw error;
            }
            automaticAction = expiresAt ? `Temporärer Bann für ${result.escalation.temporary_ban_hours} Stunden` : "Dauerhafter Bann";
          }
          await recordModerationActivity({ guildId: params.guildId, moderatorId: access.session.user.id, targetId: body.userId, action: result.escalation.action, reason: actionReason }).catch((error) => console.error("[Dashboard] Automatische Strafe konnte nicht protokolliert werden:", error));
        } catch (error) {
          console.error(`[Dashboard] Automatische Warnungsstrafe für ${body.userId} fehlgeschlagen:`, error);
          automaticAction = "Die Verwarnung wurde gespeichert, aber die automatische Strafe ist fehlgeschlagen. Prüfe Bot-Rechte und Rollenhierarchie.";
        }
      }
      return Response.json({ ok: true, warningCount: result.warningCount, warningLimit: moderationSettings.moderation_settings.minimum_warnings, automaticAction }, { status: 201 });
    }
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (!reason || reason.length > 500) return new Response("Gib einen Grund mit höchstens 500 Zeichen an.", { status: 400 });
    try {
      const kicked = await kickBotGuildMember(params.guildId, body.userId, reason);
      if (!kicked) return new Response("Dieses Mitglied wurde nicht gefunden.", { status: 404 });
    } catch (error) {
      console.error(`[Dashboard] Nutzer ${body.userId} konnte nicht entfernt werden:`, error);
      return new Response("Discord hat das Entfernen abgelehnt. Prüfe die Bot-Berechtigung „Mitglieder entfernen“ und die Rollen-Hierarchie.", { status: 502 });
    }
    await recordModerationActivity({ guildId: params.guildId, moderatorId: access.session.user.id, targetId: body.userId, action: "kick", reason }).catch((error) => console.error("[Dashboard] Kick konnte nicht protokolliert werden:", error));
    return Response.json({ ok: true });
  }

  if (body.action === "absence_request") {
    if (!access.features.absences) {
      return new Response("Das Abwesenheitsmodul ist derzeit deaktiviert.", { status: 409 });
    }
    const { startDate, endDate } = body;
    const parsedStart = typeof startDate === "string" ? new Date(`${startDate}T00:00:00Z`) : null;
    const parsedEnd = typeof endDate === "string" ? new Date(`${endDate}T00:00:00Z`) : null;
    const today = new Date().toISOString().slice(0, 10);
    if (
      typeof startDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !parsedStart ||
      Number.isNaN(parsedStart.getTime()) ||
      parsedStart.toISOString().slice(0, 10) !== startDate ||
      startDate < today ||
      typeof endDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      !parsedEnd ||
      Number.isNaN(parsedEnd.getTime()) ||
      parsedEnd.toISOString().slice(0, 10) !== endDate ||
      endDate < startDate ||
      parsedEnd.getTime() > Date.now() + 366 * 24 * 60 * 60 * 1000 ||
      typeof body.reason !== "string" ||
      body.reason.length > 255 ||
      body.reason.trim().length < 3 ||
      body.reason.trim().length > 255
    ) {
      return new Response("Gib einen gültigen zukünftigen Zeitraum (maximal ein Jahr) und einen Grund mit 3 bis 255 Zeichen an.", { status: 400 });
    }
    const existing = await getTeamAbsenceRequests(params.guildId, access.session.user.id);
    if (existing.some((entry) =>
      ["pending", "approved"].includes(entry.status) &&
      entry.start_date <= endDate &&
      entry.end_date >= startDate,
    )) {
      return new Response("Für diesen Zeitraum besteht bereits ein offener oder genehmigter Antrag.", { status: 409 });
    }
    await createTeamAbsenceRequest({
      requestId: randomUUID(),
      guildId: params.guildId,
      userId: access.session.user.id,
      startDate,
      endDate,
      reason: body.reason.trim(),
    });
    return Response.json({ ok: true }, { status: 201 });
  }

  if (body.action === "absence_review") {
    if (!access.isAdmin && !access.isLead) {
      return new Response("Nur Teamleitungen dürfen Abwesenheiten entscheiden.", { status: 403 });
    }
    if (!access.features.absences) {
      return new Response("Das Abwesenheitsmodul ist derzeit deaktiviert.", { status: 409 });
    }
    if (
      typeof body.requestId !== "string" ||
      !["approved", "rejected"].includes(body.status) ||
      typeof body.note !== "string" ||
      body.note.length > 500
    ) {
      return new Response("Ungültige Abwesenheitsentscheidung.", { status: 400 });
    }
    const absence = (await getTeamAbsenceRequests(params.guildId))
      .find((entry) => entry.request_id === body.requestId);
    if (!absence || absence.status !== "pending") {
      return new Response("Dieser Abwesenheitsantrag ist nicht mehr offen.", { status: 404 });
    }
    const updated = await reviewTeamAbsenceRequest(
      params.guildId,
      body.requestId,
      body.status,
      access.session.user.id,
      body.note.trim(),
    );
    if (!updated) {
      return new Response("Dieser Abwesenheitsantrag wurde bereits bearbeitet.", { status: 409 });
    }
    return Response.json({ ok: true });
  }

  if (body.action === "probation_start") {
    if (!access.isAdmin && !access.isLead) {
      return new Response("Nur Teamleitungen dürfen Probezeiten starten.", { status: 403 });
    }
    if (!access.features.probation) {
      return new Response("Das Probezeit-Modul ist derzeit deaktiviert.", { status: 409 });
    }
    const endDate = body.endDate;
    const parsedEnd = typeof endDate === "string" ? new Date(`${endDate}T00:00:00Z`) : null;
    const today = new Date().toISOString().slice(0, 10);
    if (
      !isDiscordId(body.userId) ||
      typeof endDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      !parsedEnd ||
      Number.isNaN(parsedEnd.getTime()) ||
      parsedEnd.toISOString().slice(0, 10) !== endDate ||
      endDate <= today ||
      parsedEnd.getTime() > Date.now() + 366 * 24 * 60 * 60 * 1000 ||
      typeof body.note !== "string" ||
      body.note.length > 1000
    ) {
      return new Response("Gib ein gültiges zukünftiges Enddatum (maximal ein Jahr) und eine Notiz mit höchstens 1000 Zeichen an.", { status: 400 });
    }
    const target = await fetchBotGuildMember(params.guildId, body.userId);
    if (!target) return new Response("Das ausgewählte Mitglied wurde auf diesem Server nicht gefunden.", { status: 404 });
    const existing = await getTeamProbations(params.guildId, body.userId);
    if (existing.some((entry) => ["active", "decision_pending"].includes(entry.status))) {
      return new Response("Für dieses Mitglied besteht bereits eine laufende Probezeit.", { status: 409 });
    }
    await createTeamProbation({
      probationId: randomUUID(),
      guildId: params.guildId,
      userId: body.userId,
      startDate: today,
      endDate,
      note: body.note.trim(),
      createdBy: access.session.user.id,
    });
    return Response.json({ ok: true }, { status: 201 });
  }

  if (body.action === "probation_decision") {
    if (!access.isAdmin && !access.isLead) {
      return new Response("Nur Teamleitungen dürfen Probezeiten entscheiden.", { status: 403 });
    }
    if (!access.features.probation) {
      return new Response("Das Probezeit-Modul ist derzeit deaktiviert.", { status: 409 });
    }
    if (
      typeof body.probationId !== "string" ||
      !["passed", "removed"].includes(body.status) ||
      typeof body.note !== "string" ||
      body.note.length > 1000
    ) {
      return new Response("Ungültige Probezeit-Entscheidung.", { status: 400 });
    }
    const probation = (await getTeamProbations(params.guildId))
      .find((entry) => entry.probation_id === body.probationId);
    if (!probation || !["active", "decision_pending"].includes(probation.status)) {
      return new Response("Diese Probezeit ist nicht mehr offen.", { status: 404 });
    }
    await updateTeamProbation(
      params.guildId,
      body.probationId,
      body.status,
      access.session.user.id,
      body.note.trim(),
    );
    return Response.json({ ok: true });
  }

  if (body.action === "probation_extend") {
    if (!access.isAdmin && !access.isLead) {
      return new Response("Nur Teamleitungen dürfen Probezeiten verlängern.", { status: 403 });
    }
    if (!access.features.probation) {
      return new Response("Das Probezeit-Modul ist derzeit deaktiviert.", { status: 409 });
    }
    const probation = (await getTeamProbations(params.guildId))
      .find((entry) => entry.probation_id === body.probationId);
    const parsedEnd = typeof body.endDate === "string" ? new Date(`${body.endDate}T00:00:00Z`) : null;
    if (
      !probation ||
      !["active", "decision_pending"].includes(probation.status) ||
      typeof body.endDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.endDate) ||
      !parsedEnd ||
      Number.isNaN(parsedEnd.getTime()) ||
      parsedEnd.toISOString().slice(0, 10) !== body.endDate ||
      body.endDate <= probation.end_date ||
      parsedEnd.getTime() > Date.now() + 366 * 24 * 60 * 60 * 1000 ||
      typeof body.note !== "string" ||
      body.note.length > 1000
    ) {
      return new Response("Ungültige Verlängerung der Probezeit.", { status: 400 });
    }
    await updateTeamProbation(
      params.guildId,
      probation.probation_id,
      "active",
      access.session.user.id,
      body.note.trim(),
      body.endDate,
    );
    return Response.json({ ok: true });
  }

  if (body.action === "availability") {
    if (!access.features.absences) {
      return new Response("Das Abwesenheitsmodul ist derzeit deaktiviert.", { status: 409 });
    }
    if (!["active", "limited"].includes(body.status) ||
      typeof body.note !== "string" || body.note.length > 250) {
      return new Response("Ungültige Verfügbarkeitsangabe.", { status: 400 });
    }
    await setTeamMemberStatus(
      params.guildId,
      access.session.user.id,
      body.status,
      body.note.trim(),
    );
    return Response.json({ ok: true });
  }

  if (body.action === "configure") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen das Team konfigurieren.", { status: 403 });
    if (!Array.isArray(body.leadRoleIds) || !Array.isArray(body.rankRoleIds) ||
      [...body.leadRoleIds, ...body.rankRoleIds].some((id) => !isDiscordId(id))) {
      return new Response("Ungültige Rollenauswahl.", { status: 400 });
    }
    const roles = await fetchBotRoles(params.guildId);
    const roleById = new Map(roles.map((role) => [role.id, role]));
    const leadRoleIds = [...new Set(body.leadRoleIds)];
    const requestedRankIds = [...new Set(body.rankRoleIds)];
    if ([...leadRoleIds, ...requestedRankIds].some((id) => !roleById.has(id))) {
      return new Response("Wähle nur Rollen aus, die zu diesem Server gehören.", { status: 400 });
    }
    const rankRoleIds = requestedRankIds;
    await saveGuildTeamConfig(params.guildId, leadRoleIds, rankRoleIds);
    const careerSettings = await getGuildTeamCareerSettings(params.guildId);
    if (careerSettings.groups.length) {
      const byRole = new Map(careerSettings.careers.map((career) => [career.roleId, career]));
      const careers = rankRoleIds.map((roleId, index) => byRole.get(roleId) || ({
        id: randomUUID(),
        name: roleById.get(roleId)?.name || `Laufbahn ${index + 1}`,
        roleId,
        permissionGroupId: careerSettings.groups[0].id,
        position: index,
      })).map((career, index) => ({ ...career, position: index }));
      await saveGuildTeamCareerSettings(params.guildId, { groups: careerSettings.groups, careers });
    }
    return Response.json({ ok: true, rankRoleIds });
  }

  if (body.action === "career_settings_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Laufbahnen und Rechtegruppen bearbeiten.", { status: 403 });
    if (!Array.isArray(body.groups) || !Array.isArray(body.careers) || body.groups.length > 50 || body.careers.length > 100) {
      return new Response("Ungültige Laufbahn- oder Rechtegruppenliste.", { status: 400 });
    }
    const groups = [];
    const groupIds = new Set();
    for (const group of body.groups) {
      if (!group || typeof group.id !== "string" || !/^[\w-]{1,64}$/.test(group.id) || groupIds.has(group.id) ||
        typeof group.name !== "string" || !group.name.trim() || group.name.trim().length > 60 ||
        !Array.isArray(group.permissions) || group.permissions.some((key) => !allTeamPermissionKeys.includes(key))) {
        return new Response("Prüfe Namen und Rechte der Rechtegruppen.", { status: 400 });
      }
      groupIds.add(group.id);
      groups.push({ id: group.id, name: group.name.trim(), permissions: [...new Set(group.permissions)] });
    }
    const careers = [];
    const careerIds = new Set();
    const careerRoleIds = new Set();
    for (const [index, career] of body.careers.entries()) {
      if (!career || typeof career.id !== "string" || !/^[\w-]{1,64}$/.test(career.id) || careerIds.has(career.id) ||
        typeof career.name !== "string" || !career.name.trim() || career.name.trim().length > 60 ||
        !isDiscordId(career.roleId) || careerRoleIds.has(career.roleId) ||
        typeof career.permissionGroupId !== "string" || !groupIds.has(career.permissionGroupId)) {
        return new Response("Jede Laufbahn braucht einen Namen, eine eindeutige Discord-Rolle und eine vorhandene Rechtegruppe.", { status: 400 });
      }
      careerIds.add(career.id);
      careerRoleIds.add(career.roleId);
      careers.push({ id: career.id, name: career.name.trim(), roleId: career.roleId, permissionGroupId: career.permissionGroupId, position: index });
    }
    const roles = await fetchBotRoles(params.guildId);
    if (careers.some((career) => !roles.some((role) => role.id === career.roleId))) {
      return new Response("Wähle nur Discord-Rollen aus, die zu diesem Server gehören.", { status: 400 });
    }
    await saveGuildTeamCareerSettings(params.guildId, { groups, careers });
    await saveGuildTeamConfig(params.guildId, access.config.leadRoleIds, careers.map((career) => career.roleId));
    return Response.json({ ok: true, groups, careers });
  }

  if (body.action === "rank_settings_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen die Up- & Downrank-Einstellungen bearbeiten.", { status: 403 });
    const settings = body.settings;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      return new Response("Ungültige Einstellungen.", { status: 400 });
    }
    const channelId = (value) => (typeof value === "string" ? value.trim() : "");
    const removeLogChannelId = channelId(settings.removeLogChannelId);
    const rankLogChannelId = channelId(settings.rankLogChannelId);
    if ((removeLogChannelId && !isDiscordId(removeLogChannelId)) || (rankLogChannelId && !isDiscordId(rankLogChannelId))) {
      return new Response("Wähle für die Log-Kanäle gültige Discord-Kanäle aus.", { status: 400 });
    }
    if (removeLogChannelId || rankLogChannelId) {
      const channels = await fetchBotTextChannels(params.guildId).catch(() => []);
      const channelIds = new Set(channels.map((channel) => channel.id));
      if ((removeLogChannelId && !channelIds.has(removeLogChannelId)) || (rankLogChannelId && !channelIds.has(rankLogChannelId))) {
        return new Response("Diese Kanäle existieren auf dem Server nicht.", { status: 400 });
      }
    }
    const nicknameFormat = typeof settings.nicknameFormat === "string" ? settings.nicknameFormat.trim() : "";
    if (!nicknameFormat || nicknameFormat.length > 80) {
      return new Response("Bitte gib ein Nickname-Format mit höchstens 80 Zeichen an.", { status: 400 });
    }
    const saved = await saveGuildTeamRankSettings(params.guildId, {
      removeLogChannelId,
      rankLogChannelId,
      removeOldRankRole: settings.removeOldRankRole === true,
      removeAllTeamRoles: settings.removeAllTeamRoles === true,
      nicknameFormat,
    });
    return Response.json({ ok: true, settings: saved });
  }

  if (body.action === "calendar_settings_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen die Kalender-Einstellungen bearbeiten.", { status: 403 });
    const settings = body.settings;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      return new Response("Ungültige Einstellungen.", { status: 400 });
    }
    const saved = await saveGuildTeamCalendarSettings(params.guildId, {
      defaultAccept: settings.defaultAccept === true,
      groups: settings.groups === true,
    });
    return Response.json({ ok: true, settings: saved });
  }

  if (body.action === "team_feature_settings_save") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen diese Einstellungen bearbeiten.", { status: 403 });
    const featureKey = String(body.featureKey || "");
    if (!teamFeatureSettings[featureKey]) {
      return new Response("Unbekannte Einstellungsseite.", { status: 400 });
    }
    const previous = await getGuildTeamFeatureSettings(params.guildId, featureKey);
    const settings = sanitizeTeamFeatureSettings(featureKey, body.settings, previous || {});
    const saved = await saveGuildTeamFeatureSettings(params.guildId, featureKey, settings);
    return Response.json({ ok: true, settings: saved });
  }

  if (body.action === "team_roster_send") {
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen die Teamliste senden.", { status: 403 });
    try {
      const result = await sendTeamRoster(params.guildId);
      return Response.json({ ok: true, created: result.created, memberCount: result.memberCount });
    } catch (error) {
      if (error instanceof TeamRosterError) return new Response(error.message, { status: error.status });
      console.error(`[Teamliste] Senden auf ${params.guildId} fehlgeschlagen:`, error);
      return new Response("Die Teamliste konnte nicht gesendet werden.", { status: 502 });
    }
  }

  if (!access.isAdmin && !access.isLead && body.action !== "application_review") {
    return new Response("Diese Aktion ist Teamleitungen vorbehalten.", { status: 403 });
  }

  if (body.action === "position_create") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Stellen veröffentlichen.", { status: 403 });
    if (typeof body.title !== "string" || !body.title.trim() ||
      body.title.trim().length > 100 || typeof body.description !== "string" ||
      body.description.length > 2000) {
      return new Response("Bitte gib einen Titel und eine Beschreibung mit maximal 2000 Zeichen ein.", { status: 400 });
    }
    if (body.isInternal !== undefined && typeof body.isInternal !== "boolean") {
      return new Response("Die Einstellung „Intern“ muss aktiviert oder deaktiviert sein.", { status: 400 });
    }
    if (body.rankRoleId && !access.config.rankRoleIds.includes(body.rankRoleId)) {
      return new Response("Die ausgewählte Rolle ist kein konfigurierter Teamrang.", { status: 400 });
    }
    const positionId = randomUUID();
    await saveTeamPosition({
      positionId,
      guildId: params.guildId,
      title: body.title.trim(),
      description: body.description.trim(),
      rankRoleId: body.rankRoleId || null,
      isInternal: body.isInternal === true,
      createdBy: access.session.user.id,
    });
    return Response.json({ ok: true, positionId }, { status: 201 });
  }

  if (body.action === "position_editor_save") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Ausschreibungen bearbeiten.", { status: 403 });
    if (typeof body.positionId !== "string" || typeof body.isActive !== "boolean" ||
      typeof body.isOpen !== "boolean" || typeof body.isInternal !== "boolean") {
      return new Response("Ungültige Ausschreibungsdaten.", { status: 400 });
    }
    const position = await getTeamPosition(params.guildId, body.positionId);
    if (!position) return new Response("Diese Ausschreibung wurde nicht gefunden.", { status: 404 });
    const editorError = validatePositionEditor(body.editor);
    if (editorError) return new Response(editorError, { status: 400 });
    const editor = body.editor;
    if (editor.settings.isActive !== body.isActive ||
      editor.settings.isOpen !== body.isOpen ||
      editor.settings.isInternal !== body.isInternal) {
      return new Response("Die Ausschreibungs-Einstellungen stimmen nicht überein.", { status: 400 });
    }
    const content = editor.translations["de-DE"];
    if (body.title !== content.title || body.description !== content.description) {
      return new Response("Titel und Beschreibung müssen aus der deutschen Übersetzung übernommen werden.", { status: 400 });
    }
    const roles = await fetchBotRoles(params.guildId);
    const roleIds = new Set(roles.map((role) => role.id));
    if ([...editor.settings.allowedRoleIds, ...editor.settings.assignableRoleIds]
      .some((roleId) => !roleIds.has(roleId))) {
      return new Response("Wähle nur Discord-Rollen aus, die zu diesem Server gehören.", { status: 400 });
    }
    if (editor.settings.assignableRankRoleIds.some((roleId) =>
      !access.config.rankRoleIds.includes(roleId) || !roleIds.has(roleId),
    )) {
      return new Response("Vergebbare Laufbahnen müssen konfigurierte Teamränge sein.", { status: 400 });
    }
    const members = await fetchBotGuildMembers(params.guildId);
    const teamRoleIds = new Set([...access.config.rankRoleIds, ...access.config.leadRoleIds]);
    const teamMemberIds = new Set(members
      .filter((member) => member.roles.some((roleId) => teamRoleIds.has(roleId)))
      .map((member) => member.userId));
    if (editor.settings.assignedMemberIds.some((userId) => !teamMemberIds.has(userId))) {
      return new Response("Zugewiesene Personen müssen Mitglieder dieses Teams sein.", { status: 400 });
    }
    const rankRoleId = editor.settings.assignableRankRoleIds[0] || "";
    await saveTeamPositionEditor(params.guildId, body.positionId, {
      title: content.title,
      description: content.description,
      rankRoleId,
      isActive: body.isActive,
      isOpen: body.isOpen,
      isInternal: body.isInternal,
      editor,
    });
    return Response.json({ ok: true });
  }

  if (body.action === "position_update") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Ausschreibungen ändern.", { status: 403 });
    if (typeof body.positionId !== "string" || typeof body.isActive !== "boolean" ||
      typeof body.isOpen !== "boolean" || typeof body.isInternal !== "boolean") {
      return new Response("Ungültige Ausschreibungs-Einstellungen.", { status: 400 });
    }
    if (!await getTeamPosition(params.guildId, body.positionId)) {
      return new Response("Diese Ausschreibung wurde nicht gefunden.", { status: 404 });
    }
    await updateTeamPosition(params.guildId, body.positionId, body.isOpen, body.isInternal, body.isActive);
    return Response.json({ ok: true });
  }

  if (body.action === "position_delete") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!access.isAdmin) return new Response("Nur Server-Admins dürfen Ausschreibungen löschen.", { status: 403 });
    if (typeof body.positionId !== "string") {
      return new Response("Ungültige Ausschreibung.", { status: 400 });
    }
    const position = await getTeamPosition(params.guildId, body.positionId);
    if (!position) return new Response("Diese Ausschreibung wurde nicht gefunden.", { status: 404 });
    const deleted = await deleteTeamPosition(params.guildId, body.positionId);
    if (!deleted) {
      return new Response("Diese Ausschreibung hat bereits Bewerbungen. Schließe sie stattdessen, damit die Bewerbungen erhalten bleiben.", { status: 409 });
    }
    return Response.json({ ok: true });
  }

  if (body.action === "position_close") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (!access.isAdmin || typeof body.positionId !== "string") {
      return new Response("Nur Server-Admins dürfen Stellen schließen.", { status: 403 });
    }
    await closeTeamPosition(params.guildId, body.positionId);
    return Response.json({ ok: true });
  }

  if (body.action === "application_review") {
    if (!access.features.applications) {
      return new Response("Das Bewerbungs-System ist derzeit deaktiviert.", { status: 409 });
    }
    if (typeof body.applicationId !== "string" ||
      !["accepted", "rejected"].includes(body.status) ||
      typeof body.note !== "string" || body.note.length > 1000) {
      return new Response("Ungültige Bewerbungsentscheidung.", { status: 400 });
    }

    const application = (await getTeamApplications(params.guildId))
      .find((entry) => entry.application_id === body.applicationId);
    if (!application || application.status !== "pending") {
      return new Response("Diese Bewerbung wurde bereits bearbeitet.", { status: 409 });
    }
    const position = await getTeamPosition(params.guildId, application.position_id);
    if (!position) return new Response("Die Ausschreibung wurde nicht gefunden.", { status: 404 });
    const positionSettings = JSON.parse(position.editor_json || "{}").settings || {};
    const assignedMemberIds = Array.isArray(positionSettings.assignedMemberIds)
      ? positionSettings.assignedMemberIds
      : [];
    if (!access.isAdmin && !access.isLead && !assignedMemberIds.includes(access.session.user.id)) {
      return new Response("Du bist dieser Ausschreibung nicht als Prüfer zugewiesen.", { status: 403 });
    }

    const selectedRankRoleId = body.status === "accepted" ? body.rankRoleId || "" : "";
    const selectedAdditionalRoleIds = body.status === "accepted" ? body.discordRoleIds : [];
    if ((body.status === "accepted" &&
        (typeof body.rankRoleId !== "string" || !Array.isArray(body.discordRoleIds))) ||
      selectedAdditionalRoleIds.some((id) => !isDiscordId(id))) {
      return new Response("Ungültige Rollenauswahl.", { status: 400 });
    }
    const assignableRankRoleIds = Array.isArray(positionSettings.assignableRankRoleIds)
      ? positionSettings.assignableRankRoleIds
      : [];
    const assignableRoleIds = Array.isArray(positionSettings.assignableRoleIds)
      ? positionSettings.assignableRoleIds
      : [];
    const additionalRoleIds = [...new Set(selectedAdditionalRoleIds)];
    if ((selectedRankRoleId && !assignableRankRoleIds.includes(selectedRankRoleId)) ||
      additionalRoleIds.some((id) => !assignableRoleIds.includes(id))) {
      return new Response("Die ausgewählten Rollen sind für diese Ausschreibung nicht freigegeben.", { status: 400 });
    }

    const startProbation = body.status === "accepted" && body.startProbation === true;
    if (body.status === "accepted" && body.startProbation !== undefined &&
      typeof body.startProbation !== "boolean") {
      return new Response("Ungültige Probezeiteinstellung.", { status: 400 });
    }
    let probationEndDate = null;
    const probationDays = body.probationDays;
    if (startProbation) {
      if (!access.features.probation || !Number.isInteger(probationDays) ||
        probationDays < 1 || probationDays > 365) {
        return new Response("Gib eine Probezeit zwischen 1 und 365 Tagen an.", { status: 400 });
      }
      const endDate = new Date();
      endDate.setUTCHours(0, 0, 0, 0);
      endDate.setUTCDate(endDate.getUTCDate() + probationDays);
      probationEndDate = endDate.toISOString().slice(0, 10);
      const existing = await getTeamProbations(params.guildId, application.user_id);
      if (existing.some((entry) => ["active", "decision_pending"].includes(entry.status))) {
        return new Response("Für dieses Mitglied besteht bereits eine laufende Probezeit.", { status: 409 });
      }
    }

    const target = body.status === "accepted"
      ? await fetchBotGuildMember(params.guildId, application.user_id)
      : null;
    if (body.status === "accepted" && !target) {
      return new Response("Der Bewerber ist nicht mehr Mitglied dieses Servers.", { status: 404 });
    }
    const claimed = await claimTeamApplicationReview(
      params.guildId,
      body.applicationId,
      access.session.user.id,
    );
    if (!claimed) return new Response("Diese Bewerbung wird bereits bearbeitet.", { status: 409 });

    try {
      if (body.status === "accepted") {
        let roles = target.roles;
        if (selectedRankRoleId || assignableRankRoleIds.length) {
          const rankUpdated = await setBotGuildMemberRank(
            params.guildId,
            application.user_id,
            access.config.rankRoleIds,
            selectedRankRoleId,
          );
          if (!rankUpdated) throw new Error("Der Bewerber wurde auf Discord nicht gefunden.");
          roles = (await fetchBotGuildMember(params.guildId, application.user_id))?.roles || roles;
        }
        if (additionalRoleIds.some((id) => !roles.includes(id))) {
          const roleUpdated = await setBotGuildMemberRoles(
            params.guildId,
            application.user_id,
            [...roles, ...additionalRoleIds],
          );
          if (!roleUpdated) throw new Error("Der Bewerber wurde auf Discord nicht gefunden.");
        }
        if (startProbation) {
          await createTeamProbation({
            probationId: randomUUID(),
            guildId: params.guildId,
            userId: application.user_id,
            startDate: new Date().toISOString().slice(0, 10),
            endDate: probationEndDate,
            note: body.note.trim(),
            createdBy: access.session.user.id,
          });
        }
      }
      const finished = await finishTeamApplicationReview(
        params.guildId,
        body.applicationId,
        body.status,
        access.session.user.id,
        body.note.trim(),
      );
      if (!finished) throw new Error("Die Bewerbungsentscheidung konnte nicht abgeschlossen werden.");
    } catch (error) {
      await releaseTeamApplicationReview(params.guildId, body.applicationId, access.session.user.id);
      console.error(`[Dashboard] Bewerbung ${body.applicationId} konnte nicht vollständig verarbeitet werden:`, error);
      return new Response(
        "Die Bewerbung konnte nicht vollständig verarbeitet werden. Prüfe Bot-Rollenrechte und versuche es erneut.",
        { status: 502 },
      );
    }
    return Response.json({ ok: true });
  }

  if (body.action === "assign_ticket") {
    if (!access.isAdmin && !access.isLead) {
      return new Response("Nur die Teamleitung darf Tickets zuweisen.", { status: 403 });
    }
    if (!access.features.tickets) {
      return new Response("Die Ticket-Zuweisung ist derzeit deaktiviert.", { status: 409 });
    }
    if (!isDiscordId(body.channelId) || !isDiscordId(body.userId)) {
      return new Response("Ungültige Ticket- oder Nutzer-ID.", { status: 400 });
    }
    const [channels, target] = await Promise.all([
      fetchBotGuildChannels(params.guildId),
      fetchBotGuildMember(params.guildId, body.userId),
    ]);
    const channel = channels.find((entry) =>
      entry.id === body.channelId && entry.topic.startsWith("wolf-ticket:open:"),
    );
    const isTeamTarget = target?.roles.some((roleId) =>
      access.config.rankRoleIds.includes(roleId) || access.config.leadRoleIds.includes(roleId),
    );
    if (!channel || !isTeamTarget) {
      return new Response("Wähle ein offenes Ticket und ein aktuelles Teammitglied.", { status: 400 });
    }
    await setTeamTicketAssignment(
      params.guildId,
      body.channelId,
      body.userId,
      access.session.user.id,
    );
    return Response.json({ ok: true });
  }

  if (body.action === "change_rank") {
    if (!access.features.ranks) {
      return new Response("Die Rangverwaltung ist derzeit deaktiviert.", { status: 409 });
    }
    if (!isDiscordId(body.userId) ||
      (body.rankRoleId !== "" && !access.config.rankRoleIds.includes(body.rankRoleId))) {
      return new Response("Ungültige Rangänderung.", { status: 400 });
    }
    const target = await fetchBotGuildMember(params.guildId, body.userId);
    if (!target || !target.roles.some((roleId) => access.config.rankRoleIds.includes(roleId))) {
      return new Response("Der ausgewählte Nutzer ist kein Teammitglied mit konfiguriertem Rang.", { status: 400 });
    }
    if (
      body.userId === access.session.user.id ||
      (!access.isAdmin && target.roles.some((roleId) => access.config.leadRoleIds.includes(roleId)))
    ) {
      return new Response("Du darfst deinen eigenen Rang oder den Rang einer Teamleitung nicht ändern.", { status: 403 });
    }
    let updated;
    try {
      updated = await setBotGuildMemberRank(
        params.guildId,
        body.userId,
        access.config.rankRoleIds,
        body.rankRoleId || "",
      );
    } catch (error) {
      console.error(`[Dashboard] Rang für ${body.userId} auf ${params.guildId} konnte nicht geändert werden:`, error);
      return new Response(
        "Discord hat die Rangänderung abgelehnt. Prüfe, ob der Bot „Rollen verwalten“ hat und seine höchste Rolle über der Rangrolle steht.",
        { status: 502 },
      );
    }
    if (!updated) return new Response("Das Teammitglied wurde auf Discord nicht gefunden.", { status: 404 });
    return Response.json({ ok: true });
  }

  return new Response("Unbekannte Teamaktion.", { status: 400 });
}
