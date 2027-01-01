import type { MindMapDoc, NodeAttachment } from '@/legacy/types/mindmap';

export type Role = 'owner' | 'editor' | 'viewer';
export type InviteRole = Exclude<Role, 'owner'>;
export const ROLE_NAME: Record<Role, string> = { owner: 'Владелец', editor: 'Редактор', viewer: 'Просмотр' };
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Зашифрованные вложения (в том числе 3D-модели): 50 МБ исходного файла + заголовок шифрования. */
export const MAX_MODEL_BYTES = 50 * 1024 * 1024;
export const MAX_SEALED_BYTES = MAX_MODEL_BYTES + 64;
export const MAX_IMPORT_BYTES = 24 * 1024 * 1024;
export const PROJECT_COLORS = ['#a78bfa', '#54c6dd', '#f091b3', '#55d6ad', '#f1b970', '#8a99fb'];

// Appearance (style, palette, thickness, branch sway…) is a personal per-user preference and is
// deliberately NOT synchronised. The only shared appearance field is appearance.background,
// see diffDocuments/applyChanges in merge.ts. (8.2.7: поля шевеления ветвей — личные.)
export const MAP_KEYS = ['title', 'centers', 'layout', 'links'] as const;
export type Delta = { scope: 'map' | 'node'; key: string; before: unknown; after: unknown };
export interface Mutation { operationId: string; label: string; changes: Delta[] }
export interface Profile { id: string; name: string; color: string; avatar?: string | null }
export interface Member extends Profile { role: Role; joinedAt: string; online?: boolean; nodeId?: string | null; seenAt?: string | null }
/** Сдвиг узла, который участник тянет прямо сейчас; end — отпустил, итог придёт правкой карты. */
export interface PeerDrag { id: string; dx: number; dy: number; to: string | null; end?: boolean }
export interface Collaborator extends Profile { drag?: PeerDrag; connection?: string; device?: string; nodeId: string | null; x?: number; y?: number }
export interface ProjectSummary { id: string; title: string; description: string; color: string; role: Role; revision: number; updatedAt: string; memberCount?: number; keyVersion?: number }
export interface Project extends ProjectSummary { document: MindMapDoc }
export interface Directory { profile: Profile | null; projects: ProjectSummary[]; setupRequired: boolean; realtime: boolean; trashedIds?: string[] }
export interface NodeComment { id: string; nodeId: string; authorId: string | null; authorName: string; parentId: string | null; text: string; createdAt: string }
export interface Peer extends Profile { nodeId: string | null; x?: number; y?: number }
export interface Invite { id: string; role: InviteRole; createdAt: string; expiresAt: string; revoked: boolean }
export interface Version { revision: number; authorName: string; label: string; createdAt: string }
export interface NodeLock {
  nodeId: string;
  profileId: string;
  clientId: string;
  name: string;
  color: string;
  acquiredAt: string;
  expiresAt: string;
  /** Устройство («Windows · Chrome») и полный User-Agent держателя ветки. */
  device?: string;
  userAgent?: string;
}

export interface ChatGroup {
  id: string;
  title: string;
  emoji: string;
  isGeneral: boolean;
  isPublic: boolean;
  createdBy: string | null;
  memberCount: number;
  lastMessageAt: string | null;
  /** 0 — открытая группа, >= 1 — номер действующего ключа диалога. */
  keyVersion: number;
}

export interface ChatMessage {
  id: string;
  groupId: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  text: string;
  attachments: NodeAttachment[];
  reactions: Record<string, string[]>;
  createdAt: string;
}

export interface ChatBootstrap {
  profile: Profile | null;
  emailNotify: boolean;
  setupRequired: boolean;
  realtime: boolean;
  groups: ChatGroup[];
  people: Profile[];
}

export function newId(): string {
  // Web Crypto's randomUUID isn't available on ordinary HTTP LAN addresses.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Private account info, returned only to the account owner. */
export interface AccountInfo {
  id: string;
  name: string;
  color: string;
  avatar: string | null;
  login: string | null;
  hasPassword: boolean;
  secretQuestion: string | null;
  hasSecret: boolean;
  emailMasked: string | null;
  isAdmin: boolean;
  emailRecovery: boolean;
  emailNotify: boolean;
  emailVerified: boolean;
  emailPendingMasked: string | null;
}
export interface AppNotice { id: string; kind: string; title: string; text: string; refId: string | null; createdAt: string; read: boolean }
export interface SupportTicket {
  id: string;
  profileId: string | null;
  authorName: string;
  subject: string;
  text: string;
  status: 'open' | 'answered' | 'closed';
  reply: string | null;
  createdAt: string;
  repliedAt: string | null;
  seenByAuthor: boolean;
}
export const AVATAR_LIBRARY: { id: string; emoji: string; from: string; to: string }[] = [
  { id: 'octopus', emoji: '🐙', from: '#67e8f9', to: '#a78bfa' },
  { id: 'squid', emoji: '🦑', from: '#f472b6', to: '#fb7185' },
  { id: 'whale', emoji: '🐳', from: '#38bdf8', to: '#2563eb' },
  { id: 'fox', emoji: '🦊', from: '#fb923c', to: '#f43f5e' },
  { id: 'cat', emoji: '🐱', from: '#fcd34d', to: '#f97316' },
  { id: 'panda', emoji: '🐼', from: '#e2e8f0', to: '#64748b' },
  { id: 'unicorn', emoji: '🦄', from: '#f0abfc', to: '#818cf8' },
  { id: 'frog', emoji: '🐸', from: '#86efac', to: '#16a34a' },
  { id: 'rocket', emoji: '🚀', from: '#a5b4fc', to: '#4338ca' },
  { id: 'alien', emoji: '👾', from: '#c4b5fd', to: '#7c3aed' },
  { id: 'robot', emoji: '🤖', from: '#5eead4', to: '#0f766e' },
  { id: 'gamer', emoji: '🎮', from: '#fda4af', to: '#be123c' },
  { id: 'artist', emoji: '🎨', from: '#fde68a', to: '#d946ef' },
  { id: 'coder', emoji: '💻', from: '#93c5fd', to: '#1e3a8a' },
  { id: 'star', emoji: '🌟', from: '#fef08a', to: '#eab308' },
  { id: 'fire', emoji: '🔥', from: '#fdba74', to: '#dc2626' },
  { id: 'penguin', emoji: '🐧', from: '#a5f3fc', to: '#0369a1' },
  { id: 'lion', emoji: '🦁', from: '#fde68a', to: '#ea580c' },
  { id: 'tiger', emoji: '🐯', from: '#fed7aa', to: '#ea580c' },
  { id: 'bear', emoji: '🐻', from: '#e7d3c3', to: '#92400e' },
  { id: 'koala', emoji: '🐨', from: '#e2e8f0', to: '#64748b' },
  { id: 'rabbit', emoji: '🐰', from: '#fce7f3', to: '#db2777' },
  { id: 'mouse', emoji: '🐭', from: '#f1f5f9', to: '#64748b' },
  { id: 'duck', emoji: '🦆', from: '#fef9c3', to: '#ca8a04' },
  { id: 'chicken', emoji: '🐔', from: '#ffedd5', to: '#ea580c' },
  { id: 'pig', emoji: '🐷', from: '#fce7f3', to: '#ec4899' },
  { id: 'cow', emoji: '🐮', from: '#f8fafc', to: '#475569' },
  { id: 'monkey', emoji: '🐵', from: '#fde68a', to: '#b45309' },
  { id: 'wolf', emoji: '🐺', from: '#cbd5e1', to: '#334155' },
  { id: 'boar', emoji: '🐗', from: '#e2e8f0', to: '#475569' },
  { id: 'horse', emoji: '🐴', from: '#fed7aa', to: '#9a3412' },
  { id: 'dragon', emoji: '🐲', from: '#bbf7d0', to: '#15803d' },
  { id: 'dino', emoji: '🦖', from: '#d9f99d', to: '#4d7c0f' },
  { id: 'unicorn2', emoji: '🦄', from: '#ddd6fe', to: '#7c3aed' },
  { id: 'bee', emoji: '🐝', from: '#fef08a', to: '#ca8a04' },
  { id: 'butterfly', emoji: '🦋', from: '#c7d2fe', to: '#4338ca' },
  { id: 'ladybug', emoji: '🐞', from: '#fecaca', to: '#b91c1c' },
  { id: 'turtle', emoji: '🐢', from: '#a7f3d0', to: '#047857' },
  { id: 'panda2', emoji: '🐼', from: '#f1f5f9', to: '#1f2937' },
  { id: 'polar', emoji: '🐻‍❄️', from: '#e0f2fe', to: '#0369a1' },
  { id: 'owl', emoji: '🦉', from: '#fed7aa', to: '#7c2d12' },
  { id: 'peacock', emoji: '🦚', from: '#a5f3fc', to: '#0e7490' },
  { id: 'swan', emoji: '🦢', from: '#f1f5f9', to: '#64748b' },
  { id: 'dolphin', emoji: '🐬', from: '#bae6fd', to: '#0369a1' },
  { id: 'shark', emoji: '🦈', from: '#cbd5e1', to: '#1e293b' },
  { id: 'octopus2', emoji: '🐙', from: '#f5d0fe', to: '#a21caf' },
  { id: 'crab', emoji: '🦀', from: '#fecaca', to: '#dc2626' },
  { id: 'lobster', emoji: '🦞', from: '#fecaca', to: '#b91c1c' },
  { id: 'squid', emoji: '🦑', from: '#fbcfe8', to: '#be185d' },
  { id: 'icecream', emoji: '🍦', from: '#fce7f3', to: '#f472b6' },
  { id: 'cake', emoji: '🎂', from: '#ffe4e6', to: '#e11d48' },
  { id: 'pizza', emoji: '🍕', from: '#fed7aa', to: '#ea580c' },
  { id: 'taco', emoji: '🌮', from: '#fef3c7', to: '#d97706' },
  { id: 'cookie', emoji: '🍪', from: '#fde68a', to: '#a16207' },
  { id: 'candy', emoji: '🍬', from: '#fbcfe8', to: '#db2777' },
  { id: 'gem', emoji: '💎', from: '#cffafe', to: '#0891b2' },
  { id: 'crystal', emoji: '🔮', from: '#e9d5ff', to: '#7e22ce' },
  { id: 'robot2', emoji: '🤖', from: '#ccfbf1', to: '#0f766e' },
  { id: 'ghost', emoji: '👻', from: '#f1f5f9', to: '#64748b' },
  { id: 'skull', emoji: '💀', from: '#e2e8f0', to: '#334155' },
  { id: 'alien2', emoji: '👾', from: '#ddd6fe', to: '#6d28d9' },
  { id: 'ufo', emoji: '🛸', from: '#e0e7ff', to: '#4338ca' },
  { id: 'ringed', emoji: '🪐', from: '#fde68a', to: '#7c3aed' },
  { id: 'star2', emoji: '⭐', from: '#fef08a', to: '#ea580c' },
  { id: 'comet', emoji: '☄️', from: '#e0f2fe', to: '#334155' },
  { id: 'crown2', emoji: '👑', from: '#fef3c7', to: '#b45309' },
  { id: 'trophy', emoji: '🏆', from: '#fef08a', to: '#b45309' },
  { id: 'medal', emoji: '🥇', from: '#fef9c3', to: '#ca8a04' },
  { id: 'gamepad', emoji: '🕹️', from: '#ede9fe', to: '#6d28d9' },
  { id: 'dice', emoji: '🎲', from: '#fee2e2', to: '#b91c1c' },
  { id: 'puzzle', emoji: '🧩', from: '#dcfce7', to: '#15803d' },
  { id: 'palette2', emoji: '🎨', from: '#ffedd5', to: '#c2410c' },
  { id: 'guitar', emoji: '🎸', from: '#fee2e2', to: '#991b1b' },
  { id: 'mic', emoji: '🎤', from: '#fce7f3', to: '#a21caf' },
  { id: 'books', emoji: '📚', from: '#fef3c7', to: '#92400e' },
  { id: 'rocket2', emoji: '🚀', from: '#dbeafe', to: '#1d4ed8' },
  { id: 'satellite', emoji: '🛰️', from: '#e2e8f0', to: '#475569' },
];

export type AvatarAccessory = 'crown' | 'headphones' | 'glasses' | 'bow' | 'horns' | 'flower' | 'cap' | 'mustache' | 'scarf';
export interface AvatarMascot {
  id: string;
  from: string;
  to: string;
  accessory: AvatarAccessory;
}

/** Drawn octopus mascots — rendered as inline SVG in Avatar.tsx. */
export const AVATAR_MASCOTS: AvatarMascot[] = [
  { id: 'royal', from: '#312e81', to: '#7c3aed', accessory: 'crown' },
  { id: 'dj', from: '#0f172a', to: '#0ea5e9', accessory: 'headphones' },
  { id: 'nerd', from: '#1e3a5f', to: '#22d3ee', accessory: 'glasses' },
  { id: 'cutie', from: '#831843', to: '#f472b6', accessory: 'bow' },
  { id: 'demon', from: '#450a0a', to: '#ef4444', accessory: 'horns' },
  { id: 'bloom', from: '#14532d', to: '#4ade80', accessory: 'flower' },
  { id: 'sport', from: '#0c4a6e', to: '#38bdf8', accessory: 'cap' },
  { id: 'gent', from: '#3f2d1e', to: '#d9a066', accessory: 'mustache' },
  { id: 'winter', from: '#164e63', to: '#67e8f9', accessory: 'scarf' },
  { id: 'night', from: '#1e1b4b', to: '#a855f7', accessory: 'crown' },
  { id: 'mint', from: '#052e16', to: '#34d399', accessory: 'glasses' },
  { id: 'sunset', from: '#7c2d12', to: '#fb923c', accessory: 'headphones' },
];

/* =========================== Mail queue (Stage 1) =========================== */

/** Тип письма — растёт вместе с новыми типами на следующих этапах. */
export type MailType = 'recoveryCode' | 'mailConnected' | 'test' | 'chatMention' | 'invite' | 'emailConfirm' | 'securityAlert' | 'recovery' | 'commentMention' | 'survey' | 'surveyOwner';
export type MailStatus = 'queued' | 'sent' | 'failed';

export const MAIL_TYPE_LABEL: Record<MailType, string> = {
  survey: 'Открытка после анкеты',
  surveyOwner: 'Новая анкета (владельцу)',
  recoveryCode: 'Код восстановления',
  mailConnected: 'Почта подключена',
  test: 'Тестовое письмо',
  chatMention: 'Упоминание в чате',
  invite: 'Приглашение в карту',
  emailConfirm: 'Код подтверждения почты',
  securityAlert: 'Это были вы? (вход)',
  recovery: 'Восстановление доступа',
  commentMention: 'Упоминание в комментарии',
};

export const MAIL_STATUS_LABEL: Record<MailStatus, string> = {
  queued: 'в очереди',
  sent: 'отправлено',
  failed: 'ошибка',
};

/** Одна строка журнала отправок в личном кабинете. */
export interface MailLogEntry {
  id: string;
  type: MailType;
  to: string;
  subject: string;
  status: MailStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}
