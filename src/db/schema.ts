import { boolean, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';

export const profiles = pgTable('board_profiles', {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar({ length: 60 }).notNull(),
  color: varchar({ length: 12 }).notNull(),
  sessionHash: varchar('session_hash', { length: 64 }).notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  // Hash of the recovery key (shown once; restores access on a new device).
  recoveryHash: varchar('recovery_hash', { length: 64 }).unique(),
  // ===== Accounts: login + password. Passwords and secret words are stored only as scrypt hashes. =====
  login: varchar({ length: 40 }).unique(),
  passwordHash: varchar('password_hash', { length: 200 }),
  secretQuestion: varchar('secret_question', { length: 120 }),
  secretHash: varchar('secret_hash', { length: 200 }),
  // E-mail is encrypted (AES-256-GCM); only the masked form is ever shown in the UI.
  emailEnc: varchar('email_enc', { length: 400 }),
  avatar: varchar({ length: 120 }),
  isAdmin: boolean('is_admin').notNull().default(false),
  // E-mail me when somebody mentions me in chat while I am offline.
  emailNotify: boolean('email_notify').notNull().default(true),
  // Подтверждение почты: адрес становится рабочим только после ввода кода из письма.
  emailVerified: boolean('email_verified').notNull().default(false),
  emailPendingEnc: varchar('email_pending_enc', { length: 400 }),
  emailCodeHash: varchar('email_code_hash', { length: 64 }),
  emailCodeExpiresAt: timestamp('email_code_expires_at', { withTimezone: true }),
  emailCodeAttempts: integer('email_code_attempts').notNull().default(0),
});

/** One row per signed-in device. A profile can have many devices (phone, laptop, ...). */
export const devices = pgTable('board_devices', {
  id: uuid().primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  sessionHash: varchar('session_hash', { length: 64 }).notNull().unique(),
  // Постоянный id браузера (localStorage). Повторный вход с того же устройства обновляет строку, а не создаёт новую.
  clientId: varchar('client_id', { length: 64 }),
  name: varchar({ length: 120 }).notNull().default('Устройство'),
  userAgent: varchar('user_agent', { length: 240 }).notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index().on(t.profileId), uniqueIndex('board_devices_profile_client_uq').on(t.profileId, t.clientId)]);

/** Подписки на push. Адрес подписки зашифрован секретом сервера. Выход из аккаунта удаляет строку вместе с устройством. */
// 8.09 П5: личный фон пользователя поверх общего документа карты. Видит только владелец.
export const userPrefs = pgTable('board_user_prefs', {
  profileId: uuid('profile_id').primaryKey().references(() => profiles.id, { onDelete: 'cascade' }),
  background: varchar({ length: 32 }).notNull(),
  gradient: jsonb(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pushSubscriptions = pgTable('board_push_subscriptions', {
  endpointHash: varchar('endpoint_hash', { length: 64 }).primaryKey(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  deviceId: uuid('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
  endpoint: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.profileId), index().on(t.deviceId)]);

/** Браузеры, с которых уже входили: повторный вход после выхода не считается новым устройством. */
export const knownDevices = pgTable('board_known_devices', {
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  clientId: varchar('client_id', { length: 64 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.profileId, t.clientId] })]);

/** Short-lived, single-use codes that let a phone join an existing profile. */
export const pairCodes = pgTable('board_pair_codes', {
  codeHash: varchar('code_hash', { length: 64 }).primaryKey(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index().on(t.profileId)]);

export const projects = pgTable('board_projects', {
  id: uuid().primaryKey().defaultRandom(),
  // Для зашифрованной карты — шифртекст названия.
  title: text().notNull(),
  description: varchar({ length: 400 }).notNull().default(''),
  color: varchar({ length: 12 }).notNull().default('#a78bfa'),
  document: jsonb().$type<MindMapDoc>().notNull(),
  revision: integer().notNull().default(1),
  // 0 — открытая (старая) карта, >= 1 — номер действующего ключа карты.
  keyVersion: integer('key_version').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // Trash: soft-deleted projects are kept here until restored or purged.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  // Publishing: a read-only snapshot reachable by a secret link.
  // Secret read-only link token (stable while published; cleared on unpublish).
  publishToken: varchar('publish_token', { length: 64 }).unique(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedRevision: integer('published_revision'),
  publishedDocument: jsonb('published_document').$type<MindMapDoc>(),
  // Ключ гостевой ссылки, зашифрованный ключом карты: владелец может снова показать ссылку.
  publishKeyEnc: text('publish_key_enc'),
});

/** Automatic / manual backups: snapshots of a project document, kept with retention. */
export const backups = pgTable('board_backups', {
  id: uuid().primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer().notNull(),
  kind: varchar({ length: 10 }).$type<'auto' | 'manual'>().notNull(),
  title: text().notNull(),
  document: jsonb().$type<MindMapDoc>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.projectId, t.createdAt)]);

/** Server-side drafts: unsent local edits kept per user and project (restored on any device). */
export const drafts = pgTable('board_drafts', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  baseRevision: integer('base_revision').notNull(),
  document: jsonb().$type<MindMapDoc>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.profileId] })]);

export const members = pgTable('board_members', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  role: varchar({ length: 10 }).$type<'owner' | 'editor' | 'viewer'>().notNull(),
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.profileId] }), index().on(t.profileId)]);

export const invites = pgTable('board_invites', {
  id: uuid().primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  role: varchar({ length: 10 }).$type<'editor' | 'viewer'>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revoked: boolean().notNull().default(false),
}, (t) => [index().on(t.projectId)]);

export const versions = pgTable('board_versions', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  revision: integer().notNull(),
  operationId: uuid('operation_id').notNull(),
  authorName: varchar('author_name', { length: 60 }).notNull(),
  label: varchar({ length: 120 }).notNull(),
  document: jsonb().$type<MindMapDoc>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.revision] }), index().on(t.projectId, t.operationId)]);

export const attachments = pgTable('board_attachments', {
  id: uuid().primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  name: varchar({ length: 200 }).notNull(),
  mime: varchar({ length: 100 }).notNull(),
  size: integer().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.projectId)]);

export const presence = pgTable('board_presence', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  nodeId: varchar('node_id', { length: 100 }),
  seenAt: timestamp('seen_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.profileId] })]);

/** Pessimistic edit locks per node/branch: first editor holds the node until release or TTL expiry. */
export const nodeLocks = pgTable('board_node_locks', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  nodeId: varchar('node_id', { length: 100 }).notNull(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  clientId: varchar('client_id', { length: 64 }).notNull().default(''),
  // Устройство, которое держит ветку («Windows · Chrome»), и его User-Agent для подсказки.
  device: varchar('device', { length: 120 }).notNull().default(''),
  userAgent: varchar('user_agent', { length: 400 }).notNull().default(''),
  acquiredAt: timestamp('acquired_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.nodeId] }), index().on(t.projectId, t.expiresAt)]);

// ---- Шифрование и восстановление доступа (этап 5) ----
// Сервер хранит только шифртекст. Приватный ключ пользователя — в двух обёртках:
// encrypted_private_key (мастер-ключ из пароля) и escrowed_private_key (публичный ключ восстановления владельца).
/** Ключи, которые пользователь заменил новыми: копия для владельца и обёртки, сделанные прежним ключом. */
export interface PreviousKeys { publicKey: string; escrow: string; escrowVersion: number; maps: { projectId: string; keyVersion: number; wrapped: string }[]; dialogs: { groupId: string; keyVersion: number; wrapped: string }[] }
export const userKeys = pgTable('board_user_keys', {
  userId: uuid('user_id').primaryKey().references(() => profiles.id, { onDelete: 'cascade' }),
  publicKey: text('public_key').notNull(),
  encryptedPrivateKey: jsonb('encrypted_private_key').notNull(),
  salt: text().notNull(),
  kdfParams: jsonb('kdf_params').notNull(),
  escrowedPrivateKey: text('escrowed_private_key').notNull(),
  // Зарезервировано: sealed box несёт nonce внутри себя.
  escrowNonce: text('escrow_nonce').notNull().default(''),
  escrowVersion: integer('escrow_version').notNull().default(1),
  consentTextVersion: integer('consent_text_version'),
  seedConfirmed: boolean('seed_confirmed').notNull().default(false),
  // Тот же приватный ключ, обёрнутый секретным словом (Argon2id) и сверху секретом сервера: сброс без владельца.
  wordWrap: text('word_wrap'),
  // Копия под секретом сервера. Есть, только если владелец включил «Восстановление одним письмом».
  mailCopy: text('mail_copy'),
  previousKeys: jsonb('previous_keys').$type<PreviousKeys[]>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Ключ карты, обёрнутый публичным ключом участника (sealed box). Старые версии нужны для истории. */
export const mapKeys = pgTable('board_map_keys', {
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  keyVersion: integer('key_version').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId, t.keyVersion] }), index().on(t.userId)]);

/** Комментарии к узлам. text — шифртекст; автор, время и id узла открыты. */
export const comments = pgTable('board_comments', {
  id: uuid().primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  nodeId: varchar('node_id', { length: 100 }).notNull(),
  authorId: uuid('author_id').references(() => profiles.id, { onDelete: 'set null' }),
  authorName: varchar('author_name', { length: 60 }).notNull(),
  parentId: uuid('parent_id'),
  text: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.projectId, t.nodeId, t.createdAt), foreignKey({ columns: [t.parentId], foreignColumns: [t.id] }).onDelete('set null')]);

// Публичный ключ восстановления владельца и служебные настройки шифрования (ключ: 'recovery_public_key').
export const serverSettings = pgTable('board_server_settings', {
  key: varchar({ length: 64 }).primaryKey(),
  value: text().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const recoveryTickets = pgTable('board_recovery_tickets', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  email: varchar({ length: 254 }).notNull(),
  description: text().notNull().default(''),
  status: varchar({ length: 24 }).notNull().default('awaiting_consent'),
  consentTokenHash: varchar('consent_token_hash', { length: 64 }).notNull(),
  consentLinkExpiresAt: timestamp('consent_link_expires_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  consentIp: varchar('consent_ip', { length: 64 }),
  consentUserAgent: varchar('consent_user_agent', { length: 400 }),
  consentTextVersion: integer('consent_text_version'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  // Одноразовая ссылка «новый пароль»: приватный ключ обёрнут кодом, который владелец передаёт лично.
  resetTokenHash: varchar('reset_token_hash', { length: 64 }),
  resetExpiresAt: timestamp('reset_expires_at', { withTimezone: true }),
  resetWrapped: jsonb('reset_wrapped'),
  // ---- 8.05: опросник ----
  lostEmailEnc: text('lost_email_enc'),
  contactEmailEnc: text('contact_email_enc'),
  // Ответы о картах: sealed box на ключ владельца. Без ключа владельца сервер их не прочитает.
  answers: text(),
  wordOk: boolean('word_ok').notNull().default(false),
  emailOk: boolean('email_ok').notNull().default(false),
  checks: jsonb().$type<Record<string, boolean>>().notNull().default({}),
  waitUntil: timestamp('wait_until', { withTimezone: true }),
  waitSkippedAt: timestamp('wait_skipped_at', { withTimezone: true }),
  viewUntil: timestamp('view_until', { withTimezone: true }),
}, (t) => [index().on(t.userId, t.createdAt)]);

// Журнал восстановлений: записи не удаляются (onDelete restrict), видны пользователю.
export const recoveryLog = pgTable('board_recovery_log', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'restrict' }),
  ticketId: uuid('ticket_id').references(() => recoveryTickets.id, { onDelete: 'restrict' }),
  performedBy: varchar('performed_by', { length: 120 }).notNull(),
  performedAt: timestamp('performed_at', { withTimezone: true }).defaultNow().notNull(),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  reason: text().notNull().default(''),
  visibleToUser: boolean('visible_to_user').notNull().default(true),
});

/** Неудаляемый журнал: UPDATE, DELETE и TRUNCATE запрещены триггером (миграция 0010). */
export const auditLog = pgTable('board_audit_log', {
  id: uuid().primaryKey().defaultRandom(),
  at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'restrict' }),
  actor: varchar({ length: 10 }).$type<'user' | 'owner' | 'server'>().notNull().default('user'),
  type: varchar({ length: 40 }).notNull(),
  detail: text().notNull().default(''),
  ip: varchar({ length: 64 }),
  device: varchar({ length: 120 }),
  ticketId: uuid('ticket_id'),
}, (t) => [index().on(t.profileId, t.at), index().on(t.at)]);

/** Уведомления внутри программы: вход с нового устройства, тикет, просмотр владельцем. */
export const notices = pgTable('board_notices', {
  id: uuid().primaryKey().defaultRandom(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  kind: varchar({ length: 24 }).notNull(),
  title: varchar({ length: 160 }).notNull(),
  text: text().notNull(),
  refId: uuid('ref_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (t) => [index().on(t.profileId, t.createdAt)]);

/** Одноразовые ссылки из писем: откат почты, «Это не я», отмена восстановления. Хранится только хэш. */
export const actionTokens = pgTable('board_action_tokens', {
  tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
  kind: varchar({ length: 24 }).notNull(),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  refId: uuid('ref_id'),
  data: text(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index().on(t.profileId)]);

/** Запрос нового устройства на вход. Одобряет устройство с активной сессией. */
export const loginRequests = pgTable('board_login_requests', {
  id: uuid().primaryKey().defaultRandom(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  codeHash: varchar('code_hash', { length: 64 }).notNull().unique(),
  pollHash: varchar('poll_hash', { length: 64 }).notNull().unique(),
  purpose: varchar({ length: 10 }).$type<'login' | 'reset'>().notNull(),
  // Одноразовый публичный ключ нового устройства: на него запечатывается приватный ключ пользователя.
  publicKey: text('public_key').notNull(),
  device: varchar({ length: 120 }).notNull(),
  ip: varchar({ length: 64 }).notNull(),
  region: varchar({ length: 120 }).notNull(),
  status: varchar({ length: 10 }).$type<'waiting' | 'approved' | 'denied'>().notNull().default('waiting'),
  profileId: uuid('profile_id').references(() => profiles.id, { onDelete: 'cascade' }),
  sealedKey: text('sealed_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index().on(t.expiresAt)]);

export const chatGroups = pgTable('board_chat_groups', {
  id: uuid().primaryKey().defaultRandom(),
  // В зашифрованной группе — шифртекст названия вместе со значком.
  title: text().notNull(),
  // 0 — открытая группа, >= 1 — номер действующего ключа диалога.
  keyVersion: integer('key_version').notNull().default(0),
  emoji: varchar({ length: 16 }).notNull().default('🐙'),
  isGeneral: boolean('is_general').notNull().default(false),
  isPublic: boolean('is_public').notNull().default(true),
  createdBy: uuid('created_by').references(() => profiles.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const chatGroupMembers = pgTable('board_chat_group_members', {
  groupId: uuid('group_id').notNull().references(() => chatGroups.id, { onDelete: 'cascade' }),
  profileId: uuid('profile_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.groupId, t.profileId] }), index().on(t.profileId)]);

/** Ключ диалога, обёрнутый публичным ключом участника (dialog_key_grants). */
export const dialogKeys = pgTable('board_dialog_keys', {
  groupId: uuid('group_id').notNull().references(() => chatGroups.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  keyVersion: integer('key_version').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.groupId, t.userId, t.keyVersion] }), index().on(t.userId)]);

export const chatMessages = pgTable('board_chat_messages', {
  id: uuid().primaryKey().defaultRandom(),
  groupId: uuid('group_id').notNull().references(() => chatGroups.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').notNull().references(() => profiles.id, { onDelete: 'cascade' }),
  authorName: varchar('author_name', { length: 60 }).notNull(),
  authorColor: varchar('author_color', { length: 12 }).notNull(),
  text: text().notNull().default(''),
  attachments: jsonb().$type<NodeAttachment[]>().notNull().default([]),
  reactions: jsonb().$type<Record<string, string[]>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.groupId, t.createdAt)]);

export const chatFiles = pgTable('board_chat_files', {
  id: uuid().primaryKey().defaultRandom(),
  groupId: uuid('group_id').notNull().references(() => chatGroups.id, { onDelete: 'cascade' }),
  name: varchar({ length: 200 }).notNull(),
  mime: varchar({ length: 100 }).notNull(),
  size: integer().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index().on(t.groupId)]);

/**
 * 8.2.7 · Анкета «Помогите автору улучшить проект». Анонимная анкета не хранит имя, почту и profileId.
 * Почта — в шифрованном виде (как у профиля). Текст — до 2000 знаков, видит только владелец сервера.
 */
export const surveyResponses = pgTable('board_survey_responses', {
  id: uuid().primaryKey().defaultRandom(),
  mode: varchar({ length: 12 }).$type<'named' | 'anonymous'>().notNull(),
  profileId: uuid('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  name: varchar({ length: 60 }),
  emailEnc: varchar('email_enc', { length: 400 }),
  text: varchar({ length: 2000 }).notNull(),
  // 8.2.7 §6: ответы на 11 вопросов (JSON). У старых анкет — null, открываются по тексту.
  answers: jsonb(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  seenByOwner: boolean('seen_by_owner').notNull().default(false),
}, (t) => [index().on(t.createdAt), index().on(t.profileId)]);

/** Messages to the server owner (support). The owner (is_admin) sees all of them and can reply. */
export const supportTickets = pgTable('board_support_tickets', {
  id: uuid().primaryKey().defaultRandom(),
  profileId: uuid('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  authorName: varchar('author_name', { length: 60 }).notNull(),
  subject: varchar({ length: 120 }).notNull(),
  // После шифрования сервера text и reply — «sup1:…»: их открывают только автор и владелец.
  text: text().notNull(),
  status: varchar({ length: 12 }).$type<'open' | 'answered' | 'closed'>().notNull().default('open'),
  reply: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  seenByAuthor: boolean('seen_by_author').notNull().default(true),
}, (t) => [index().on(t.profileId), index().on(t.status)]);

/** One-time e-mail codes for password reset. Only hashes are stored. */
export const resetCodes = pgTable('board_reset_codes', {
  profileId: uuid('profile_id').primaryKey().references(() => profiles.id, { onDelete: 'cascade' }),
  codeHash: varchar('code_hash', { length: 64 }).notNull(),
  attempts: integer().notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

/* =========================== Mail queue (Stage 1) =========================== */

/** What the letter is about — grows with new mail types in later stages. */
export const mailTypeEnum = pgEnum('email_mail_type', ['recoveryCode', 'mailConnected', 'test', 'chatMention', 'invite', 'emailConfirm', 'securityAlert', 'recovery', 'commentMention', 'survey', 'surveyOwner']);
/** Delivery state: queued → sent, or queued → failed after 3 attempts. */
export const mailStatusEnum = pgEnum('email_mail_status', ['queued', 'sent', 'failed']);

/**
 * Outgoing e-mail is written here first and delivered by a background worker, so a
 * broken SMTP server never blocks the application and pending letters survive a
 * container restart. Never stores SMTP_PASS.
 */
export const emailQueue = pgTable('email_queue', {
  id: uuid().primaryKey().defaultRandom(),
  /** Who the letter is for — lets the cabinet show "my" last 10 letters. */
  profileId: uuid('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  to: varchar({ length: 254 }).notNull(),
  subject: varchar({ length: 254 }).notNull(),
  html: text().notNull(),
  text: text().notNull(),
  type: mailTypeEnum('type').notNull(),
  status: mailStatusEnum('status').notNull().default('queued'),
  attempts: integer().notNull().default(0),
  lastError: text('last_error'),
  /** Backoff: 10s / 30s / 2min between attempts; survives a restart. */
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (t) => [
  index('email_queue_pickup_idx').on(t.status, t.nextAttemptAt),
  index('email_queue_profile_idx').on(t.profileId, t.createdAt),
]);
