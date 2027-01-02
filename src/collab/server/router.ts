import { z } from 'zod';
import { db } from '@/db';
import { ensureSchema } from '@/db/ensure-schema';
import { profiles } from '@/db/schema';
import { docSchema, mutationSchema, safeId, titleSchema, uuid } from '@/collab/document';
import { MAX_FILE_BYTES, MAX_IMPORT_BYTES, MAX_SEALED_BYTES, PROJECT_COLORS, type Profile } from '@/collab/protocol';
import type { MindMapDoc } from '@/legacy/types/mindmap';
import { eq } from 'drizzle-orm';
import { addChatGrants, addMembersToGroup, chatKeys, groupPeople, removeGroupMember, rotateChatKey, createChatGroup, deleteChatGroup, getChatBootstrap, listChatMessages, sendChatMessage, serveChatFile, toggleChatReaction, uploadChatFile } from './chat';
import { serveFile, uploadFile } from './files';
import { getUserPrefs, prefsSchema, saveUserPrefs } from './user-prefs';
import { publicUrl, publicHosts, systemSnapshot } from './system';
import { ApiError, checkSetup, clearSessionCookie, deviceLabel, enforceOrigin, getProfile, getSession, input, json, publicProfile, readBytes, readJson, readSession, renewDevice, requireProfile } from './http';
import { addGrants, archiveFile, archiveList, archiveRead, archiveWrite, confirmRecoverySaved, createKeys, createKeysSchema, grantSchema, myKeys, newMapGrant, projectKeys, recoveryKey, rekeyProject, setRecoveryKey, updateKeys, updateKeysSchema, wrappedMapKey, wrapSchema } from './keys';
import { cancelByLink, cancelMine, closeExpiredViews, closeView, codeFinish, codeView, deskSettings, deskTickets, myRecoveryLog, openView, rejectTicket, requestDesk, saveChecks, saveDeskSettings, sendRecoveryCode, skipWait, viewData, viewMessages, waitingTickets } from './recovery-desk';
import { createLoginRequest, decideLoginRequest, finishSessionReset, pollLoginRequest, viewLoginRequest } from './login-requests';
import { encryptionState, startEncryption } from './encrypt-server';
import { listNotices, readNotice } from './notices';
import { pushState, subscribePush, unsubscribePush } from './push';
import { encryptedAt } from './settings';
import { CHECK_ITEMS } from '../crypto/recovery-desk';
import { addComment, commentCounts, deleteComment, listComments } from './comments';
import { acceptInvite, bootstrap, calendar, createInvite, createProject, deleteProject, directory, editProject, getProject, heartbeat, importProjects, importSealed, listMembers, listVersions, previewInvite, removeMember, removeUntouchedDemo, restoreVersion, revokeInvite, roleFor } from './projects';
import { createPairCode, createRecoveryKey, listDevices, recoverWithKey, redeemPairCode, revokeDevice, revokeOtherDevices } from './devices';
import { changeRole, dropDraft, publication, publishProject, readDraft, readPublished, restoreProject, saveDraft, servePublishedFile, trashList, unpublishProject } from './sharing';
import { AI_PURPOSES, type AiPurpose } from '../ai-text';
import { aiStatus, MAX_AI_BYTES, runAi, warmAi } from './ai';
import { listBackups, maintenance, restoreBackup, snapshotProject } from './backups';
import { listBackups as listBackupFiles, runBackupJob } from './ops';
import { readAudit, readSecurityEvents } from './security';
import { acquireLock, listLocks, releaseClientLocks, releaseLock } from './locks';
import { deviceLabel as uaDeviceLabel } from '../device';
import { listMailLog, retryMail, startMailQueue } from './mail-queue';
import { assertInviteMailAllowed, confirmEmail, confirmEmailByLink, notMe, notMeHere, readWordWrap, rollbackEmail, saveWordWrap, resendEmailCode, sendProjectInvite } from './accounts';
import { analyzeSurveys, getSurvey, listSurveys, submitSurvey, surveySchema, surveyUnseen } from './survey';
import { answerTicket, changeEmail, changeLogin, changePassword, changeSecret, createQrLogin, createTicket, emailRecoveryEnabled, finishEmailReset, getAccount, listTickets, login, logout, ownerLogin, recoverBySecret, redeemQrLogin, register, removeAvatarFile, secretQuestionFor, serveAvatar, sendTestEmail, setCredentials, startEmailReset, supportBadge, updateProfile, uploadAvatar } from './accounts';

type Context = { params: Promise<{ segments: string[] }> };
const name = z.string().trim().min(1).max(60);
const credential = z.string().min(1).max(128);
const description = z.string().trim().max(400);
const deviceName = z.string().trim().max(120).optional();

async function dispatch(req: Request, { params }: Context) {
  const path = (await params).segments;
  const [route, id, op, resource, subOp] = path;
  const method = req.method;
  const reply = (body: unknown, status = 200, session?: string) => json(req, body, status, session);
  const url = new URL(req.url);
  if (method !== 'GET') enforceOrigin(req, await publicHosts());

  if (route === 'public-url' && path.length === 1 && method === 'GET') {
    return reply({ url: await publicUrl() });
  }
  if (route === 'system' && path.length === 1 && method === 'GET') {
    return reply(await systemSnapshot());
  }
  if (route === 'push') {
    const session = await getSession(req);
    if (!session) throw new ApiError(401, 'Войдите в аккаунт.');
    if (method === 'GET') return reply(await pushState(session.device.id));
    if (method === 'POST') return reply(await subscribePush(session.profile.id, session.device.id, input(z.object({ endpoint: z.string().min(10).max(2000) }), await readJson(req)).endpoint));
    if (method === 'DELETE') return reply(await unsubscribePush(session.profile.id, session.device.id));
  }
  if (route === 'ai') {
    const actor = await requireProfile(req);
    if (id === 'status' && method === 'GET') return reply(await aiStatus());
    if (id === 'warm' && method === 'POST') return reply(await warmAi());
    if (id === 'run' && method === 'POST') {
      const text = z.string().max(200_000);
      const body = input(z.object({
        kind: z.enum(['generate', 'chat']), purpose: z.enum(Object.keys(AI_PURPOSES) as [AiPurpose, ...AiPurpose[]]), scope: z.union([uuid, z.literal('chat'), z.literal('local')]),
        content: z.boolean(), batch: uuid, system: text.optional(), prompt: text.optional(), json: z.boolean().optional(), stream: z.boolean().optional(),
        messages: z.array(z.object({ role: z.enum(['system', 'user', 'assistant']), content: text })).min(1).max(200).optional(),
      }).refine((b) => (b.kind === 'chat' ? b.messages : b.prompt?.trim()), 'Пустой запрос к ИИ.'), await readJson(req, MAX_AI_BYTES));
      if (body.scope !== 'chat' && body.scope !== 'local') await roleFor(body.scope, actor.id);
      return runAi(req, actor, body.scope, body);
    }
  }
  if (route === 'calendar' && method === 'GET') return reply(await calendar((await requireProfile(req)).id));
  if (route === 'directory' && path.length === 1 && method === 'GET') {
    const session = await getSession(req);
    if (session) await renewDevice(session.device, req);
    return reply(await directory(session?.profile ?? null), 200, session ? readSession(req) : undefined);
  }
  if (route === 'cleanup-demo' && path.length === 1 && method === 'POST') {
    const actor = await requireProfile(req);
    return reply({ removed: await removeUntouchedDemo(actor.id), ...await directory(actor) });
  }
  if (route === 'bootstrap' && path.length === 1 && method === 'POST') {
    const existing = await getProfile(req);
    if (existing) return reply(await directory(existing));
    const body = input(z.object({ name: name.default('Автор карты'), code: z.string().max(256).optional(), seed: z.boolean().default(false), deviceName }), await readJson(req));
    checkSetup(body.code);
    const made = await bootstrap(body.name, body.seed, deviceLabel(req, body.deviceName));
    return reply(await directory(made.actor), 201, made.credential);
  }
  if (route === 'invite-preview' && path.length === 1 && method === 'POST') {
    const body = input(z.object({ token: credential }), await readJson(req));
    return reply(await previewInvite(body.token));
  }
  if (route === 'join' && path.length === 1 && method === 'POST') {
    const body = input(z.object({ token: credential, name: name.default('Участник'), deviceName }), await readJson(req));
    const result = await acceptInvite(body.token, body.name, await getProfile(req), deviceLabel(req, body.deviceName));
    return reply({ projectId: result.projectId, ...await directory(result.actor) }, 200, result.credential);
  }
  if (route === 'profile' && path.length === 1 && method === 'PATCH') {
    const actor = await requireProfile(req);
    const body = input(z.object({ name }), await readJson(req));
    const [renamed] = await db.update(profiles).set(body).where(eq(profiles.id, actor.id)).returning();
    return reply(publicProfile(renamed));
  }
  // 8.09 П5: личный фон (только у владельца). Общий фон карты не меняется.
  if (route === 'user-prefs' && path.length === 1 && method === 'GET') return reply({ prefs: await getUserPrefs((await requireProfile(req)).id) });
  if (route === 'user-prefs' && path.length === 1 && method === 'PUT') return reply({ prefs: await saveUserPrefs((await requireProfile(req)).id, input(prefsSchema, await readJson(req))) });
  if (route === 'import' && path.length === 1 && method === 'POST') {
    const actor = await requireProfile(req);
    const incoming = await readJson(req, MAX_IMPORT_BYTES);
    const list = incoming && typeof incoming === 'object' && 'maps' in incoming ? incoming.maps : [incoming];
    const original = input(z.array(docSchema).min(1).max(12), list);
    const grants = incoming && typeof incoming === 'object' && 'grants' in incoming ? input(z.record(uuid, newMapGrant), incoming.grants) : null;
    return reply({ projects: grants ? await importSealed(actor, original, grants) : await importProjects(actor, original) }, 201);
  }

  // ===== Devices, phone pairing and recovery =====
  if (route === 'devices' && ((path.length === 1 && method === 'GET') || (path.length === 2 && method === 'DELETE'))) {
    const session = await getSession(req);
    if (!session) throw new ApiError(401, 'Сессия не найдена. Откройте рабочее пространство заново.');
    if (path.length === 1) {
      return reply({ devices: await listDevices(session.profile.id, session.device.id) });
    }
    if (id === 'others') return reply(await revokeOtherDevices(session.profile.id, session.device.id));
    const deviceId = input(uuid, id);
    await revokeDevice(session.profile.id, deviceId);
    const response = reply({ ok: true, current: deviceId === session.device.id });
    return deviceId === session.device.id ? clearSessionCookie(response, req) : response;
  }
  if (route === 'devices' && path.length === 2 && id === 'pair' && method === 'POST') {
    const actor = await requireProfile(req);
    return reply(await createPairCode(actor.id), 201);
  }
  if (route === 'devices' && path.length === 2 && id === 'redeem' && method === 'POST') {
    const body = input(z.object({ code: z.string().min(4).max(40), deviceName }), await readJson(req));
    const result = await redeemPairCode(req, body.code, body.deviceName);
    return reply(await directory(result.profile as Profile), 201, result.credential);
  }
  if (route === 'recovery' && path.length === 2 && id === 'create' && method === 'POST') {
    const actor = await requireProfile(req);
    return reply(await createRecoveryKey(actor.id), 201);
  }
  if (route === 'recovery' && path.length === 2 && id === 'restore' && method === 'POST') {
    const body = input(z.object({ key: z.string().min(8).max(80), deviceName }), await readJson(req));
    const result = await recoverWithKey(req, body.key, body.deviceName);
    return reply(await directory(result.profile as Profile), 200, result.credential);
  }
  // ===== Ключи шифрования =====
  if (route === 'keys') {
    // Публично только состояние шифрования: им пользуются start.bat и форма обращения в поддержку.
    if (id === 'status' && path.length === 2 && method === 'GET') {
      const key = await recoveryKey();
      // publicKey нужен форме «Не могу войти»: ответы о картах шифруются для владельца. Он открытый по своей природе.
      return reply({ recoveryConfigured: Boolean(key), activated: Boolean(key && await encryptedAt()), publicKey: key?.publicKey ?? null });
    }
    const actor = await requireProfile(req);
    if (path.length === 1 && method === 'GET') return reply(await myKeys(actor.id));
    if (path.length === 1 && method === 'POST') return reply(await createKeys(actor, input(createKeysSchema, await readJson(req))), 201);
    if (path.length === 1 && method === 'PATCH') return reply(await updateKeys(actor.id, input(updateKeysSchema, await readJson(req))));
    if (id === 'recovery' && path.length === 2 && method === 'POST') {
      const body = input(z.object({ publicKey: createKeysSchema.shape.publicKey }), await readJson(req));
      return reply(await setRecoveryKey(actor.id, body.publicKey), 201);
    }
    if (id === 'recovery-saved' && path.length === 2 && method === 'POST') return reply(await confirmRecoverySaved(actor.id));
    if (id === 'encrypt-server' && path.length === 2 && method === 'GET') return reply(await encryptionState(actor.id));
    if (id === 'encrypt-server' && path.length === 2 && method === 'POST') return reply(await startEncryption(actor), 202);
    if (id === 'word' && path.length === 2 && method === 'POST') return reply(await readWordWrap(req, actor.id, input(z.object({ answer: z.string().min(1).max(120) }), await readJson(req)).answer));
    if (id === 'word' && path.length === 2 && method === 'PUT') {
      const body = input(z.object({ answer: z.string().min(1).max(120), wrap: wrapSchema }), await readJson(req));
      return reply(await saveWordWrap(req, actor.id, body.answer, body.wrap));
    }
    if (id === 'log' && path.length === 2 && method === 'GET') return reply(await myRecoveryLog(actor.id));
    if (id === 'cancel' && op && path.length === 3 && method === 'POST') return reply(await cancelMine(req, actor.id, input(uuid, op)));
    if (id === 'settings' && path.length === 2 && method === 'GET') return reply(await deskSettings(actor.id));
    if (id === 'settings' && path.length === 2 && method === 'PATCH') {
      return reply(await saveDeskSettings(actor.id, input(z.object({ minItems: z.number().int().min(1).max(4).optional(), waitHours: z.number().int().min(0).max(160).optional(), mailRecovery: z.boolean().optional() }), await readJson(req))));
    }
    if (id === 'tickets') {
      if (path.length === 2 && method === 'GET') return reply(await deskTickets(actor.id));
      const ticket = input(uuid, op);
      if (path.length === 3 && method === 'PATCH') {
        const body = input(z.object({ checks: z.partialRecord(z.enum(CHECK_ITEMS), z.boolean()) }), await readJson(req));
        return reply(await saveChecks(actor.id, ticket, body.checks));
      }
      if (path.length === 4 && method === 'POST') {
        if (resource === 'skip-wait') return reply(await skipWait(actor.id, ticket));
        if (resource === 'reject') return reply(await rejectTicket(actor.id, ticket));
        if (resource === 'open') return reply(await openView(actor.id, ticket));
        if (resource === 'close') return reply(await closeView(actor.id, ticket, url.searchParams.get('auto') === '1'));
        if (resource === 'restore') {
          const body = input(z.object({ code: z.string().regex(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/), wrap: wrapSchema.nullable(), reason: z.string().trim().max(400).default('') }), await readJson(req));
          return reply(await sendRecoveryCode(req, actor.id, ticket, body));
        }
      }
      if (path.length === 4 && resource === 'data' && method === 'GET') return reply(await viewData(actor.id, ticket));
      if (path.length === 5 && resource === 'chat' && method === 'GET') return reply(await viewMessages(actor.id, ticket, input(uuid, subOp)));
    }
    throw new ApiError(404, 'Маршрут ключей не найден.');
  }
  // ===== Accounts: login + password, recovery, cabinet, QR sign-in, support =====
  const pwd = z.string().min(1).max(128);
  const loginField = z.string().trim().min(1).max(40);
  if (route === 'auth') {
    if (id === 'status' && path.length === 2 && method === 'GET') {
      const session = await getSession(req);
      return reply({ signedIn: Boolean(session), ownerCodeEnabled: Boolean(process.env.WORKSPACE_SETUP_CODE), emailRecovery: emailRecoveryEnabled() });
    }
    if (id === 'register' && path.length === 2 && method === 'POST') {
      const body = input(z.object({
        login: loginField, name: z.string().trim().max(60).default(''), password: pwd,
        secretQuestion: z.string().trim().max(120).default('Секретное слово'), secretAnswer: z.string().min(1).max(120),
        email: z.string().trim().max(200).optional(), inviteToken: credential.optional(), ownerCode: z.string().max(256).optional(), deviceName,
      }), await readJson(req));
      const made = await register(req, body);
      return reply({ projectId: made.projectId ?? null, ...await directory(made.actor) }, 201, made.credential);
    }
    if (id === 'login' && path.length === 2 && method === 'POST') {
      const body = input(z.object({ login: loginField, password: pwd, inviteToken: credential.optional(), deviceName }), await readJson(req));
      const made = await login(req, body);
      let projectId: string | null = null;
      if (body.inviteToken) projectId = (await acceptInvite(body.inviteToken, made.actor.name, made.actor, deviceLabel(req, body.deviceName))).projectId;
      return reply({ projectId, ...await directory(made.actor) }, 200, made.credential);
    }
    if (id === 'owner' && path.length === 2 && method === 'POST') {
      const body = input(z.object({ code: z.string().min(1).max(256), deviceName }), await readJson(req));
      const made = await ownerLogin(req, body.code, body.deviceName);
      if (!made) return reply({ needsRegistration: true });
      return reply({ needsPassword: made.needsPassword, ...await directory(made.actor) }, 200, made.credential);
    }
    if (id === 'logout' && path.length === 2 && method === 'POST') {
      const session = await getSession(req);
      if (session) await logout(session.device.id);
      return clearSessionCookie(reply({ ok: true }), req);
    }
    if (id === 'recover' && op === 'question' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ login: loginField }), await readJson(req));
      return reply(await secretQuestionFor(body.login));
    }
    if (id === 'recover' && op === 'secret' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ login: loginField, answer: z.string().min(1).max(120), newPassword: pwd, deviceName }), await readJson(req));
      const made = await recoverBySecret(req, body);
      return reply(await directory(made.actor), 200, made.credential);
    }
    if (id === 'recover' && op === 'email-start' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ login: loginField }), await readJson(req));
      return reply(await startEmailReset(body.login));
    }
    if (id === 'recover' && op === 'email-finish' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ login: loginField, code: z.string().min(4).max(12), newPassword: pwd, deviceName }), await readJson(req));
      const made = await finishEmailReset(req, body);
      return reply({ ...await directory(made.actor), mailCopy: made.mailCopy }, 200, made.credential);
    }
    // Вход и сброс с помощью устройства, где уже выполнен вход.
    if (id === 'request' && path.length === 2 && method === 'POST') {
      const body = input(z.object({ publicKey: createKeysSchema.shape.publicKey, purpose: z.enum(['login', 'reset']), login: loginField.optional(), origin: z.string().max(300).optional() }), await readJson(req));
      return reply(await createLoginRequest(req, body), 201);
    }
    if (id === 'request' && op === 'poll' && method === 'POST') {
      const { credential: session, actor, ...made } = { credential: undefined, actor: null, ...await pollLoginRequest(req, ...(({ poll, deviceName: d }) => [poll, d] as const)(input(z.object({ poll: credential, deviceName }), await readJson(req)))) };
      return reply({ ...made, ...(actor ? await directory(actor) : {}) }, 200, session);
    }
    if (id === 'recover' && op === 'session-finish' && method === 'POST') {
      const made = await finishSessionReset(req, input(z.object({ grant: credential, newPassword: pwd, wrap: wrapSchema.optional(), email: z.email().max(200).optional(), deviceName }), await readJson(req)));
      return reply(await directory(made.actor), 200, made.credential);
    }
    // Кнопки из писем. Срабатывают по нажатию в программе, а не при открытии ссылки почтовым сканером.
    if (id === 'link' && path.length === 3 && method === 'POST') {
      const { token: secret } = input(z.object({ token: credential }), await readJson(req));
      if (op === 'not-me') return reply(await notMe(req, secret));
      if (op === 'email-undo') return reply(await rollbackEmail(req, secret));
      if (op === 'confirm-email') return reply(await confirmEmailByLink(secret));
      if (op === 'cancel-recovery') return reply(await cancelByLink(req, secret));
    }
    if (id === 'support' && method === 'POST') {
      if (op === 'request') {
        const body = input(z.object({
          login: loginField, lostEmail: z.email().max(200), contactEmail: z.email().max(200), word: z.string().trim().max(120).optional(),
          answers: z.string().regex(/^[A-Za-z0-9+/=]+$/).max(8000).optional(), consent: z.boolean(), textVersion: z.number().int(),
        }), await readJson(req));
        return reply(await requestDesk(req, body));
      }
      const code = z.string().trim().min(16).max(24);
      if (op === 'reset-view') { const body = input(z.object({ login: loginField, code }), await readJson(req)); return reply(await codeView(req, body.login, body.code)); }
      if (op === 'reset') {
        const made = await codeFinish(req, input(z.object({ login: loginField, code, newPassword: pwd, wrap: wrapSchema.optional(), deviceName }), await readJson(req)));
        return reply(await directory(made.actor), 200, made.credential);
      }
    }
    throw new ApiError(404, 'Маршрут входа не найден.');
  }
  if (route === 'account') {
    const session = await getSession(req);
    if (!session) throw new ApiError(401, 'Войдите в аккаунт.');
    const me = session.profile.id;
    if (path.length === 1 && method === 'GET') return reply(await getAccount(me));
    if (path.length === 1 && method === 'PATCH') {
      const body = input(z.object({ name: z.string().trim().max(60).optional(), avatar: z.string().max(120).nullable().optional(), emailNotify: z.boolean().optional() }), await readJson(req));
      if (body.avatar !== undefined) await removeAvatarFile(me);
      return reply(await updateProfile(me, body));
    }
    if (id === 'credentials' && method === 'POST') {
      const body = input(z.object({ login: loginField, password: pwd, secretQuestion: z.string().trim().max(120).default('Секретное слово'), secretAnswer: z.string().min(1).max(120) }), await readJson(req));
      return reply(await setCredentials(me, body));
    }
    if (id === 'password' && method === 'POST') {
      const body = input(z.object({ current: z.string().max(128).optional(), next: pwd, wrap: wrapSchema.optional() }), await readJson(req));
      return reply(await changePassword(req, me, session.device.id, body));
    }
    if (id === 'secret' && method === 'POST') {
      const body = input(z.object({ password: z.string().max(128).optional(), question: z.string().trim().max(120).default('Секретное слово'), answer: z.string().min(1).max(120), wordWrap: wrapSchema.optional() }), await readJson(req));
      return reply(await changeSecret(me, body));
    }
    if (id === 'login' && method === 'POST') {
      const body = input(z.object({ password: z.string().max(128).optional(), login: loginField }), await readJson(req));
      return reply(await changeLogin(me, body));
    }
    if (id === 'email' && method === 'POST') {
      const body = input(z.object({ password: z.string().max(128).optional(), email: z.string().trim().max(200).nullable() }), await readJson(req));
      return reply(await changeEmail(me, body));
    }
    if (id === 'notices' && path.length === 2 && method === 'GET') return reply({ notices: await listNotices(me) });
    if (id === 'notices' && op && path.length === 3 && method === 'POST') return reply(await readNotice(me, input(uuid, op)));
    if (id === 'not-me' && path.length === 2 && method === 'POST') return reply(await notMeHere(me, session.device.id));
    // Неудаляемый журнал. Владелец видит всё, остальные — только своё.
    if (id === 'audit' && path.length === 2 && method === 'GET') return reply({ audit: await readAudit(me, (await getAccount(me)).isAdmin) });
    if (id === 'avatar' && method === 'POST') return reply(await uploadAvatar(me, await readBytes(req, 2 * 1024 * 1024)));
    if (id === 'email-test' && method === 'POST') {
      const row = await getAccount(me);
      if (!row.emailMasked) throw new ApiError(400, 'Сначала привяжите почту выше.');
      const { decryptEmail } = await import('./accounts');
      const full = await db.select({ emailEnc: profiles.emailEnc, name: profiles.name }).from(profiles).where(eq(profiles.id, me));
      const addr = decryptEmail(full[0]?.emailEnc);
      if (!addr) throw new ApiError(400, 'Почта не привязана.');
      await sendTestEmail(addr, full[0]?.name ?? 'Пользователь', me);
      return reply({ sent: true });
    }
    if (id === 'email-confirm' && path.length === 2 && method === 'POST') {
      const body = input(z.object({ code: z.string().trim().min(4).max(12) }), await readJson(req));
      return reply(await confirmEmail(me, body.code));
    }
    if (id === 'email-resend' && path.length === 2 && method === 'POST') {
      return reply(await resendEmailCode(me));
    }
    // Журнал отправки писем: последние 10 писем текущего пользователя.
    if (id === 'mail' && path.length === 2 && method === 'GET') {
      return reply({ mail: await listMailLog(me, 10), smtpConfigured: Boolean(process.env.SMTP_HOST && (process.env.SMTP_FROM || process.env.SMTP_USER)) });
    }
    if (id === 'mail-retry' && op && path.length === 3 && method === 'POST') {
      return reply({ mail: await retryMail(me, input(uuid, op)) });
    }
    // Журнал безопасности: владелец видит все события, остальные — только свои.
    if (id === 'security' && path.length === 2 && method === 'GET') {
      const info = await getAccount(me);
      const events = await readSecurityEvents((e) => info.isAdmin || e.profileId === me || (Boolean(info.login) && e.login === info.login), 50);
      const logins = events.filter((e) => /login|recover/.test(e.type)).slice(0, 15);
      return reply({ scope: info.isAdmin ? 'all' : 'own', events, logins });
    }
    // Резервные копии базы и вложений (только владелец сервера).
    if (id === 'backups' && path.length === 2 && method === 'GET') return reply(await listBackupFiles(me));
    if (id === 'backups' && op === 'run' && path.length === 3 && method === 'POST') return reply(await runBackupJob(me, 'backup'));
    if (id === 'backups' && op === 'restore' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ file: z.string().max(120), confirm: z.string().max(40) }), await readJson(req));
      if (body.confirm.trim() !== 'ВОССТАНОВИТЬ') throw new ApiError(400, 'Чтобы восстановить базу, введите слово ВОССТАНОВИТЬ заглавными буквами.');
      return reply(await runBackupJob(me, 'restore', body.file));
    }
    throw new ApiError(404, 'Маршрут кабинета не найден.');
  }
  if (route === 'avatars' && path.length === 2 && method === 'GET') {
    await requireProfile(req);
    return serveAvatar(input(uuid, id));
  }
  if (route === 'devices' && id === 'approve' && method === 'POST') {
    const actor = await requireProfile(req);
    const by = { token: credential.optional(), code: z.string().max(20).optional(), id: uuid.optional() };
    if (op === 'view') return reply(await viewLoginRequest(actor.id, input(z.object(by), await readJson(req))));
    if (path.length === 2) return reply(await decideLoginRequest(req, actor.id, input(z.object({ ...by, accept: z.boolean(), sealedKey: wrappedMapKey.optional() }), await readJson(req))));
  }
  if (route === 'devices' && id === 'qr' && path.length === 2 && method === 'POST') {
    const actor = await requireProfile(req);
    const body = input(z.object({ origin: z.string().max(300).optional() }), await readJson(req).catch(() => ({})));
    return reply(await createQrLogin(req, actor.id, body.origin), 201);
  }
  if (route === 'devices' && id === 'qr-login' && path.length === 2 && method === 'POST') {
    const body = input(z.object({ token: credential, deviceName }), await readJson(req));
    const made = await redeemQrLogin(req, body.token, body.deviceName);
    return reply(await directory(made.actor), 200, made.credential);
  }
  if (route === 'support') {
    const actor = await requireProfile(req);
    if (path.length === 1 && method === 'GET') return reply(await listTickets(actor.id));
    if (id === 'badge' && path.length === 2 && method === 'GET') { const badge = await supportBadge(actor.id); return reply({ ...badge, recoveries: badge.isAdmin ? await waitingTickets() : 0, surveys: await surveyUnseen(actor.id) }); }
    // 8.2.7 · Анкета: отправка — любому вошедшему; список, карточка и ИИ-анализ — только владельцу (остальным 403 из requireAdmin).
    if (id === 'survey' && path.length === 2 && method === 'POST') return reply(await submitSurvey(actor, input(surveySchema, await readJson(req, 16 * 1024))), 201);
    if (id === 'surveys' && path.length === 2 && method === 'GET') return reply(await listSurveys(actor.id));
    if (id === 'surveys' && op === 'analyze' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ consent: z.boolean() }), await readJson(req, 4 * 1024));
      return analyzeSurveys(req, actor, body.consent === true);
    }
    if (id === 'surveys' && path.length === 3 && method === 'GET') return reply(await getSurvey(actor.id, input(uuid, op)));
    if (path.length === 1 && method === 'POST') {
      const body = input(z.object({ subject: z.string().trim().max(120).default(''), text: z.string().trim().min(1).max(20_000) }), await readJson(req, 64 * 1024));
      return reply(await createTicket(actor, body), 201);
    }
    if (path.length === 2 && method === 'PATCH') {
      const body = input(z.object({ reply: z.string().max(20_000).optional(), status: z.enum(['open', 'answered', 'closed']).optional() }), await readJson(req, 64 * 1024));
      return reply(await answerTicket(actor.id, input(uuid, id), body));
    }
    throw new ApiError(404, 'Маршрут поддержки не найден.');
  }

  if (route === 'trash' && path.length === 1 && method === 'GET') {
    const actor = await requireProfile(req);
    return reply({ projects: await trashList(actor.id) });
  }
  if (route === 'published' && path.length === 4 && op === 'files' && method === 'GET') return servePublishedFile(id ?? '', input(uuid, resource));
  if (route === 'published' && path.length === 2 && method === 'GET') {
    const published = await readPublished(id ?? '');
    if (!published) throw new ApiError(404, 'Ссылка недействительна или карта больше не опубликована.');
    return reply(published);
  }

  // ===== Internal Team Chat API (/api/board/chat/...) =====
  if (route === 'chat') {
    if (id === 'bootstrap' && path.length === 2 && method === 'GET') {
      const actor = await getProfile(req);
      return reply(await getChatBootstrap(actor));
    }
    if (id === 'socket' && path.length === 2 && method === 'GET') {
      const actor = await requireProfile(req);
      return reply(publicProfile(actor));
    }
    const actor = await requireProfile(req);
    if (id === 'keys' && path.length === 2 && method === 'GET') return reply(await chatKeys(actor.id));
    if (id === 'groups' && path.length === 2 && method === 'POST') {
      const body = input(z.object({
        id: uuid.optional(), grants: z.array(grantSchema).min(1).max(500).optional(),
        title: z.string().trim().min(1).max(600),
        emoji: z.string().trim().max(16).default('💬'),
        isPublic: z.boolean().default(true),
        memberIds: z.array(uuid).max(80).default([]),
      }), await readJson(req));
      return reply(await createChatGroup(actor, body), 201);
    }
    if (id === 'groups' && op) {
      const groupId = input(uuid, op);
      if (path.length === 3 && method === 'DELETE') {
        await deleteChatGroup(actor, groupId);
        return reply({ ok: true });
      }
      if (resource === 'members' && path.length === 4 && method === 'POST') {
        const body = input(z.object({ memberIds: z.array(uuid).min(1).max(80) }), await readJson(req));
        await addMembersToGroup(actor, groupId, body.memberIds);
        return reply({ ok: true });
      }
      if (resource === 'members' && path.length === 4 && method === 'GET') return reply(await groupPeople(actor, groupId));
      if (resource === 'members' && subOp && path.length === 5 && method === 'DELETE') return reply(await removeGroupMember(actor, groupId, input(uuid, subOp)));
      if (resource === 'keys' && path.length === 4 && method === 'POST') {
        const body = input(z.object({ keyVersion: z.number().int().min(1), grants: z.array(grantSchema).min(1).max(200) }), await readJson(req));
        return reply(await addChatGrants(actor, groupId, body.keyVersion, body.grants));
      }
      if (resource === 'rekey' && path.length === 4 && method === 'POST') {
        const body = input(z.object({ keyVersion: z.number().int().min(2), title: z.string().max(600), grants: z.array(grantSchema).min(1).max(500) }), await readJson(req));
        return reply(await rotateChatKey(actor, groupId, body));
      }
      if (resource === 'messages' && path.length === 4 && method === 'GET') {
        return reply({ messages: await listChatMessages(actor, groupId, url.searchParams.get('after')) });
      }
      if (resource === 'messages' && path.length === 4 && method === 'POST') {
        const body = input(z.object({
          text: z.string().max(60_000).default(''),
          attachmentIds: z.array(uuid).max(12).default([]),
          names: z.record(uuid, z.string().max(1000)).optional(), mentions: z.array(uuid).max(20).optional(), keyVersion: z.number().int().min(1).optional(),
        }), await readJson(req, 128 * 1024));
        return reply(await sendChatMessage(actor, groupId, body), 201);
      }
      if (resource === 'messages' && subOp && path.length === 5 && method === 'PATCH') {
        const messageId = input(uuid, subOp);
        const body = input(z.object({ emoji: z.string().trim().min(1).max(16) }), await readJson(req));
        return reply(await toggleChatReaction(actor, groupId, messageId, body.emoji));
      }
      if (resource === 'files' && path.length === 4 && method === 'POST') {
        let fileName = 'Вложение';
        try { fileName = decodeURIComponent(req.headers.get('x-file-name') ?? fileName); } catch { /* fallback */ }
        const bytes = await readBytes(req, MAX_FILE_BYTES + 64);
        return reply(await uploadChatFile(actor, groupId, fileName, bytes), 201);
      }
      if (resource === 'files' && subOp && path.length === 5 && method === 'GET') {
        return serveChatFile(actor, groupId, input(uuid, subOp), url.searchParams.has('download'));
      }
    }
    throw new ApiError(404, 'Маршрут чата не найден.');
  }

  if (route === 'projects' && path.length <= 5) {
    const actor = await requireProfile(req);
    if (path.length === 1 && method === 'POST') {
      const body = input(z.object({ title: titleSchema, description: description.default(''), color: z.enum(PROJECT_COLORS).default(PROJECT_COLORS[0]), template: z.enum(['empty', 'game', 'app']).default('empty') }), await readJson(req));
      return reply(await createProject(actor, body), 201);
    }
    if (!id) throw new ApiError(404, 'Маршрут не найден.');
    const projectId = input(uuid, id);
    if (path.length === 2 && method === 'GET') {
      const project = await getProject(projectId, actor.id);
      if (url.searchParams.get('since') === String(project.revision)) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      return reply(project);
    }
    if (path.length === 2 && method === 'PATCH') {
      if (await roleFor(projectId, actor.id) === 'viewer') throw new ApiError(403, 'У вас нет права редактировать карту.');
      const clientId = (req.headers.get('x-client-id') ?? '').trim().slice(0, 64);
      return reply(await editProject(projectId, actor, input(mutationSchema, await readJson(req, 12 * 1024 * 1024)), clientId, Number(req.headers.get('x-key-version')) || 0));
    }
    if (path.length === 2 && method === 'DELETE') {
      // Default: move to trash. ?permanent=1 removes a map that is already in the trash.
      await deleteProject(projectId, actor.id, url.searchParams.get('permanent') === '1');
      return reply({ ok: true });
    }
    if (path.length === 3 && op === 'recover' && method === 'POST') {
      return reply(await restoreProject(projectId, actor));
    }
    const role = await roleFor(projectId, actor.id);
    if (op === 'socket' && path.length === 3 && method === 'GET') return reply({ ...publicProfile(actor), role });
    if (op === 'keys' && path.length === 3 && method === 'GET') return reply(await projectKeys(projectId, actor.id));
    if (op === 'keys' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ keyVersion: z.number().int().min(1), grants: z.array(grantSchema).min(1).max(80) }), await readJson(req));
      return reply(await addGrants(projectId, actor.id, body.keyVersion, body.grants));
    }
    if (op === 'rekey' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ operationId: uuid, current: z.number().int().positive(), keyVersion: z.number().int().positive(), document: z.unknown(), grants: z.array(grantSchema).min(1).max(80) }), await readJson(req, 12 * 1024 * 1024));
      return reply(await rekeyProject(projectId, actor, body));
    }
    if (op === 'archive') {
      if (path.length === 3 && method === 'GET') return reply(await archiveList(projectId, actor.id));
      if (resource === 'files' && subOp && method === 'PUT') return reply(await archiveFile(projectId, actor.id, input(uuid, subOp), await readBytes(req, MAX_SEALED_BYTES)));
      if ((resource === 'versions' || resource === 'backups') && subOp) {
        if (method === 'GET') return reply(await archiveRead(projectId, actor.id, resource, subOp));
        if (method === 'PUT') return reply(await archiveWrite(projectId, actor.id, resource, subOp, input(docSchema, await readJson(req, 12 * 1024 * 1024))));
      }
    }
    if (op === 'comments') {
      if (path.length === 3 && method === 'GET') {
        const nodeId = url.searchParams.get('node');
        return reply(nodeId ? { comments: await listComments(projectId, input(safeId, nodeId)) } : { counts: await commentCounts(projectId) });
      }
      if (path.length === 3 && method === 'POST') {
        const body = input(z.object({ nodeId: safeId, text: z.string().min(1).max(40_000), parentId: uuid.nullable().optional(), mentions: z.array(uuid).max(20).default([]) }), await readJson(req, 128 * 1024));
        return reply(await addComment(projectId, actor, body), 201);
      }
      if (path.length === 4 && resource && method === 'DELETE') return reply(await deleteComment(projectId, actor, role, input(uuid, resource)));
    }
    if (op === 'members' && path.length === 3 && method === 'GET') return reply(await listMembers(projectId, role));
    if (op === 'members' && resource && method === 'PATCH') {
      const body = input(z.object({ role: z.enum(['editor', 'viewer']) }), await readJson(req));
      return reply(await changeRole(projectId, actor.id, input(uuid, resource), body.role));
    }
    if (op === 'members' && resource && method === 'DELETE') { await removeMember(projectId, actor.id, input(uuid, resource)); return reply({ ok: true }); }
    if (op === 'history' && path.length === 3 && method === 'GET') return reply({ versions: await listVersions(projectId) });
    if (op === 'restore' && path.length === 3 && method === 'POST') {
      const body = input(z.object({ revision: z.number().int().positive(), current: z.number().int().positive() }), await readJson(req));
      return reply(await restoreVersion(projectId, actor, body.revision, body.current));
    }
    if (op === 'presence' && path.length === 3 && method === 'PUT') {
      const { nodeId } = input(z.object({ nodeId: safeId.nullable() }), await readJson(req));
      return reply({ peers: await heartbeat(projectId, actor.id, nodeId) });
    }
    if (op === 'locks') {
      const clientIdHeader = (req.headers.get('x-client-id') ?? '').trim().slice(0, 64);
      if (path.length === 3 && method === 'GET') {
        return reply({ locks: await listLocks(projectId) });
      }
      if (path.length === 3 && method === 'POST') {
        if (role === 'viewer') throw new ApiError(403, 'Режим просмотра — редактирование веток недоступно.');
        const body = input(z.object({
          nodeId: safeId,
          clientId: z.string().trim().max(64).optional(),
          device: z.string().trim().max(120).optional(),
          userAgent: z.string().max(400).optional(),
        }), await readJson(req));
        const userAgent = body.userAgent || req.headers.get('user-agent') || '';
        return reply(await acquireLock(projectId, actor, body.nodeId, body.clientId ?? clientIdHeader, { device: body.device || uaDeviceLabel(userAgent), userAgent }));
      }
      if (path.length === 4 && resource === 'release' && method === 'POST') {
        const body = input(z.object({ nodeId: safeId.optional(), clientId: z.string().trim().max(64).optional() }), await readJson(req));
        return reply(await releaseClientLocks(projectId, actor.id, body.clientId ?? clientIdHeader, body.nodeId));
      }
      if (path.length === 4 && resource && method === 'DELETE') {
        const targetNodeId = input(safeId, resource);
        const targetClient = (url.searchParams.get('clientId') ?? clientIdHeader).trim().slice(0, 64);
        return reply(await releaseLock(projectId, actor.id, targetNodeId, targetClient));
      }
    }
    if (op === 'invites' && path.length === 3 && method === 'GET') {
      if (role !== 'owner') throw new ApiError(403, 'Список приглашений доступен владельцу.');
      return reply({ invites: (await listMembers(projectId, role)).invites });
    }
    if (op === 'invites' && path.length === 3 && method === 'POST') {
      const body = input(z.object({
        role: z.enum(['viewer', 'editor']),
        hours: z.union([z.literal(24), z.literal(168), z.literal(720)]),
        email: z.string().trim().max(200).optional(),
      }), await readJson(req));
      // Проверяем почту до создания ссылки — иначе останется приглашение без письма.
      if (body.email) assertInviteMailAllowed(body.email);
      const made = await createInvite(projectId, actor.id, body.role, body.hours);
      if (body.email) {
        const origin = (await publicUrl()) || new URL(req.url).origin;
        await sendProjectInvite({ actor, projectId, email: body.email, role: body.role, token: made.token, origin, hours: body.hours });
      }
      return reply({ ...made, emailed: Boolean(body.email) }, 201);
    }
    if (op === 'invites' && resource && method === 'DELETE') { await revokeInvite(projectId, actor.id, input(uuid, resource)); return reply({ ok: true }); }
    if (op === 'publish' && path.length === 3) {
      if (method === 'GET') return reply(await publication(projectId, actor.id));
      if (method === 'POST') {
        const raw = await readJson(req, 12 * 1024 * 1024).catch(() => null) as { document?: unknown; keyEnc?: unknown } | null;
        const copy = raw?.document ? { document: input(docSchema, raw.document) as MindMapDoc, keyEnc: input(z.string().max(1000), raw.keyEnc) } : undefined;
        return reply(await publishProject(projectId, actor.id, copy), 201);
      }
      if (method === 'DELETE') return reply(await unpublishProject(projectId, actor.id));
    }
    if (op === 'draft' && path.length === 3) {
      if (method === 'GET') return reply(await readDraft(projectId, actor.id));
      if (method === 'PUT') {
        const body = input(z.object({ baseRevision: z.number().int().min(0).max(1_000_000_000), document: z.unknown() }), await readJson(req, 4 * 1024 * 1024));
        return reply(await saveDraft(projectId, actor.id, body.baseRevision, body.document as MindMapDoc));
      }
      if (method === 'DELETE') return reply(await dropDraft(projectId, actor.id));
    }
    if (op === 'backups' && path.length === 3) {
      if (method === 'GET') return reply({ backups: await listBackups(projectId) });
      if (method === 'POST') return reply(await snapshotProject(projectId, actor.id), 201);
    }
    if (op === 'backups' && resource && subOp === 'restore' && path.length === 5 && method === 'POST') {
      return reply(await restoreBackup(projectId, actor, input(uuid, resource)));
    }
    if (op === 'files' && path.length === 3 && method === 'POST') {
      if (role === 'viewer') throw new ApiError(403, 'У вас нет права добавлять вложения.');
      let fileName = 'Вложение';
      try { fileName = decodeURIComponent(req.headers.get('x-file-name') ?? fileName); } catch { /* use the fallback name */ }
      const encrypted = req.headers.get('x-file-encrypted') === '1';
      const bytes = await readBytes(req, encrypted ? MAX_SEALED_BYTES : MAX_FILE_BYTES);
      return reply(await uploadFile(projectId, actor.id, fileName, bytes, encrypted), 201);
    }
    if (op === 'files' && resource && method === 'GET') return serveFile(projectId, input(uuid, resource), url.searchParams.has('download'));
  }
  throw new ApiError(404, 'Маршрут не найден.');
}

let viewsAt = 0;
/** Просмотр данных владельцем закрывается через 15 минут, даже если браузер выключили. */
function expireViews() {
  if (Date.now() - viewsAt < 60_000) return;
  viewsAt = Date.now();
  void closeExpiredViews().catch((error: unknown) => console.error('View expiry failed:', error));
}

export async function handle(req: Request, context: Context) {
  try {
    await ensureSchema();
    maintenance();
    startMailQueue();
    expireViews();
    return await dispatch(req, context);
  }
  catch (error) {
    if (error instanceof ApiError) return json(req, { error: error.message, ...error.details }, error.status);
    console.error('Tentacles API:', error);
    return json(req, { error: 'Сервер не смог выполнить запрос. Попробуйте ещё раз.' }, 500);
  }
}
