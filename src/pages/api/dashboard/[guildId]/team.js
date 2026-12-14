import { randomUUID } from "node:crypto";
import {
  fetchBotGuildChannels,
  fetchBotGuildMember,
  fetchBotGuildMembers,
  fetchBotRoles,
  hasManageGuildPermission,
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
  getGuildTeamFeatures,
  getModerationActivity,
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
  getUserPreferences,
  reviewTeamAbsenceRequest,
  saveGuildTeamConfig,
  saveTeamPosition,
  saveTeamPositionEditor,
  setTeamMemberStatus,
  setTeamTicketAssignment,
  setGuildTeamFeature,
  updateTeamPosition,
  updateTeamProbation,
  hasBotJoinedGuild,
} from "../../../../lib/server/db.mjs";
import {
  defaultTeamFeatures,
  teamFeatureKeys,
  teamFeatureGroups,
} from "../../../../lib/team-features.mjs";

export const prerender = false;

const isDiscordId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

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
  const [config, member] = await Promise.all([
    getGuildTeamConfig(guildId),
    fetchBotGuildMember(guildId, session.user.id),
  ]);
  if (!member) return { response: new Response("Du bist kein Mitglied dieses Servers.", { status: 403 }) };
  const savedFeatures = await getGuildTeamFeatures(guildId);
  const features = { ...defaultTeamFeatures, ...savedFeatures };
  const isLead = member.roles.some((roleId) => config.leadRoleIds.includes(roleId));
  if (!features.team_profile && !isAdmin) {
    return { response: new Response("Das Team-Dashboard ist derzeit deaktiviert.", { status: 403 }) };
  }
  const isTeamMember = isAdmin || isLead ||
    member.roles.some((roleId) => config.rankRoleIds.includes(roleId));
  return {
    session,
    guild,
    config,
    features,
    member,
    isAdmin,
    isLead,
    isTeamMember,
  };
}

function jsonBody(request) {
  return request.json().catch(() => null);
}

export async function GET({ request, params }) {
  const access = await getTeamAccess(request, params.guildId);
  if (access.response) return access.response;
  if (!access.isTeamMember) {
    return new Response("Du hast keinen Zugriff auf die Teamverwaltung.", { status: 403 });
  }

  const [roles, positions, statuses] = await Promise.all([
    fetchBotRoles(params.guildId),
    getTeamPositions(params.guildId),
    getTeamMemberStatuses(params.guildId),
  ]);
  const response = {
    isAdmin: access.isAdmin,
    isLead: access.isLead,
    canReviewApplications: false,
    config: access.config,
    features: access.features,
    roles,
    positions,
    statuses,
    ownStatus: statuses.find((status) => status.user_id === access.session.user.id) || {
      status: "active",
      note: "",
    },
  };
  response.workspaceItems = access.isAdmin || access.isLead
    ? await getTeamWorkspaceItems(params.guildId)
    : (await getTeamWorkspaceItems(params.guildId, "complaint", access.session.user.id))
      .filter((item) => !item.is_anonymous);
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
    const [members, applications, assignments, channels, activity] = await Promise.all([
      fetchBotGuildMembers(params.guildId),
      getTeamApplications(params.guildId),
      getTeamTicketAssignments(params.guildId),
      fetchBotGuildChannels(params.guildId),
      getModerationActivity(params.guildId),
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
    response.guildMembers = members.map(({ userId, username, avatar, roles }) => ({ userId, username, avatar, roles }));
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
    response.activity = access.features.activity ? activity : [];
    if (!access.features.tickets) response.tickets = [];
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
    response.guildMembers = members.map(({ userId, username, avatar, roles }) => ({ userId, username, avatar, roles }));
    response.teamMembers = members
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
      });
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

  if (body.action === "workspace_create") {
    const type = body.itemType;
    const allowedTypes = ["complaint", "post", "calendar", "document", "case", "appeal", "report"];
    if (!allowedTypes.includes(type)) return new Response("Ungültiger Eintragstyp.", { status: 400 });
    if (type === "complaint" && !access.isTeamMember) return new Response("Nur Teammitglieder können hier ein Anliegen einreichen.", { status: 403 });
    if (type !== "complaint" && !(access.isAdmin || access.isLead)) {
      return new Response("Nur die Teamleitung darf diesen Eintrag erstellen.", { status: 403 });
    }
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
    const content = typeof body.body === "string" ? body.body.trim().slice(0, 10000) : "";
    if (type === "complaint" && content.length < 10) return new Response("Bitte beschreibe dein Anliegen mit mindestens 10 Zeichen.", { status: 400 });
    if (["post", "document", "case", "appeal", "report"].includes(type) && !title) return new Response("Bitte gib einen Titel an.", { status: 400 });
    const isAnonymous = type === "complaint" && body.isAnonymous === true;
    let startAt = null;
    let endAt = null;
    if (type === "calendar") {
      const start = Date.parse(body.startAt);
      const end = Date.parse(body.endAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return new Response("Bitte prüfe Beginn und Ende des Termins.", { status: 400 });
      startAt = new Date(start).toISOString();
      endAt = new Date(end).toISOString();
    }
    const status = type === "calendar" ? "scheduled" : type === "post" || type === "document" ? "published" : "open";
    await createTeamWorkspaceItem({
      id: randomUUID(), guildId: params.guildId, type,
      createdBy: isAnonymous ? null : access.session.user.id,
      isAnonymous, title: title || (type === "complaint" ? "Anliegen" : ""), body: content,
      status, startAt, endAt, metadata: {},
    });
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
      status, startAt: body.startAt || item.start_at, endAt: body.endAt || item.end_at,
      metadata: item.metadata,
    });
    return Response.json({ ok: true });
  }

  if (body.action === "apply") {
    if (!access.features.applications) {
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
    return Response.json({ ok: true }, { status: 201 });
  }

  if (!access.isTeamMember) {
    return new Response("Du hast keinen Zugriff auf die Teamverwaltung.", { status: 403 });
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
    return Response.json({ ok: true, rankRoleIds });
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
