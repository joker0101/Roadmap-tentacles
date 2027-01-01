import { z } from 'zod';
import type { BranchColorId, NodeVideo } from '@/legacy/types/mindmap';
import { COLOR_ORDER } from '@/legacy/types/mindmap';
import { isSealed } from './crypto/envelope';
import { MAP_KEYS, MAX_SEALED_BYTES } from './protocol';
import { isCanonicalSvgIcon, SVG_ICON_MAX_BYTES } from './svg-icon';

export const uuid = z.uuid();
export const safeId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).refine((v) => !Object.hasOwn(Object.prototype, v) && v !== 'prototype');
// 8.2.6 §1: цвета ветки берём из того же списка, что и клиент (раньше white/silver/graphite/black отвергались сервером — 400/409 при 10+ ветках).
const hue = z.enum(COLOR_ORDER as [BranchColorId, ...BranchColorId[]]);
const offset = z.object({ x: z.number().min(-100000).max(100000), y: z.number().min(-100000).max(100000) });
const hex = z.string().regex(/^#[a-f0-9]{3,8}$/i);
/** Строка открытая (до max) либо шифртекст { v, alg, nonce, ciphertext } — он длиннее исходного текста. */
const secret = (max: number, sealedMax = max * 6 + 400) => z.string().refine((v) => v.length <= max || (isSealed(v) && v.length <= sealedMax), 'Слишком длинный текст.');
const sealed = (max: number) => z.string().max(max).refine(isSealed, 'Ожидался шифртекст.');
export const taskSchema = z.object({ id: safeId, text: secret(400), done: z.boolean(), dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
export const attachmentSchema = z.object({
  id: safeId,
  name: secret(200, 120_000).refine((v) => v.length > 0),
  mime: z.string().min(1).max(100),
  size: z.number().int().min(0).max(MAX_SEALED_BYTES),
  dataUrl: z.string().min(1).max(14_100_000),
  kind: z.enum(['image', 'file']),
  addedAt: z.string().max(64),
});
const directional = z.enum(['up', 'down', 'fish-left', 'fish-right']);
const layoutEnum = z.enum(['balanced', 'right', 'up', 'down', 'fish-left', 'fish-right']);
const nodeSchema = z.looseObject({
  id: safeId, parentId: safeId.nullable(), text: secret(600), children: z.array(safeId).max(900),
  status: z.enum(['none', 'todo', 'in_progress', 'blocked', 'done']), side: z.enum(['left', 'right']).optional(), color: hue.optional(),
  icon: z.string().max(80).optional(), customIcon: z.object({
    strokes: z.array(z.object({ points: z.array(z.tuple([z.number().min(-500).max(500), z.number().min(-500).max(500)])).max(1800), color: hex, width: z.number().min(.1).max(30) })).max(100),
  }).optional(),
  // 8.2.7 §3: SVG-иконка из ИИ. Открыто — только канонический результат очистки (≤12 КБ); зашифровано — шифртекст.
  customSvg: z.string().max(SVG_ICON_MAX_BYTES).refine(isCanonicalSvgIcon, 'Иконка не прошла проверку.').optional(), customSvgEnc: sealed(200_000).optional(),
  customIconEnc: sealed(3_000_000).optional(), videos: (z.union([z.array(z.json()).max(60), sealed(200_000)]) as unknown as z.ZodType<NodeVideo[]>).optional(),
  attachments: z.array(attachmentSchema).max(40).optional(),
  tasks: z.array(taskSchema).max(200).optional(), dueAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), assigneeId: z.uuid().optional(),
  collapsed: z.boolean().optional(), offset: offset.optional(), layoutOffsets: z.partialRecord(directional, offset).optional(), note: secret(14000).optional(),
  meta: secret(240).optional(), hours: z.number().min(0).max(100000).optional(),
  kind: z.enum(['3d', 'texturing', 'spec', 'conflict', 'evolution', 'group', 'sticker']).optional(),
  // 8.2.6 §8: стикер штурма. Открыто — массив строк (≤100 по ≤400); зашифровано — шифртекст всего массива.
  stickerItems: (z.union([z.array(z.string().max(400)).max(100), sealed(120_000)]) as unknown as z.ZodType<string[]>).optional(),
});
const links = z.array(z.object({ id: safeId, fromId: safeId, toId: safeId, label: secret(140).optional(), color: hue.optional() })).max(2000);
export const appearanceSchema = z.looseObject({
  style: z.enum(['organic', 'variantA', 'soft', 'outline', 'neon', 'blueprint', 'minimal', 'topDown', 'bottomUp', 'fishLeft', 'fishRight']).optional(),
  palette: z.enum(['color', 'white', 'silver', 'graphite', 'black']).optional(),
  gradient: z.object({ from: hex, to: hex, angle: z.number().min(-360).max(360) }).nullable().optional(),
  background: z.enum(['dots', 'grid', 'plain', 'blueprint', 'space', 'organic', 'circuit', 'paper', 'dark-plain']).optional(),
  branchWidth: z.number().min(.25).max(3).optional(), fontScale: z.number().min(.5).max(2).optional(),
  animate: z.boolean().optional(), magnetic: z.boolean().optional(), thumbnails: z.boolean().optional(),
  // 8.2.7 §3: шевеление ветвей (множители 0–2; на телефоне игнорируются).
  branchSwaySpeed: z.number().min(0).max(2).optional(), branchSwayAmp: z.number().min(0).max(2).optional(), branchSwayAlways: z.boolean().optional(),
});
export const titleSchema = z.string().trim().min(1).refine((v) => v.length <= 120 || (isSealed(v) && v.length <= 1200), 'Название слишком длинное.');
export const docSchema = z.object({
  id: safeId, title: titleSchema, rootId: safeId, centers: z.array(safeId).max(150).optional(),
  layout: layoutEnum, nodes: z.record(safeId, nodeSchema), links,
  appearance: appearanceSchema.optional(), updatedAt: z.string().max(64),
}).superRefine((map, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: 'custom', message });
  const ids = Object.keys(map.nodes);
  if (!ids.length || ids.length > 900) { bad('Карта должна содержать от 1 до 900 узлов.'); return; }
  const seen = new Set<string>();
  const visit = (id: string, parent: string | null, depth: number): boolean => {
    const n = map.nodes[id];
    if (depth > 55 || !n || n.id !== id || n.parentId !== parent || seen.has(id)) return false;
    seen.add(id);
    return n.children.every((child) => visit(child, id, depth + 1));
  };
  if (![map.rootId, ...(map.centers ?? [])].every((id) => visit(id, null, 0)) || seen.size !== ids.length) {
    bad('Нарушена структура ветвей: проверьте родителей, вложенность и циклы.');
  }
  if (new Set(map.links.map((l) => l.id)).size !== map.links.length || map.links.some((l) => l.fromId === l.toId || !map.nodes[l.fromId] || !map.nodes[l.toId])) {
    bad('В карте есть некорректные связи.');
  }
  if (ids.some((id) => {
    const list = map.nodes[id].attachments ?? [];
    return new Set(list.map((a) => a.id)).size !== list.length;
  })) bad('В узле повторяется вложение.');
});

const optional = <T extends z.ZodType>(schema: T) => schema.nullable();
const mapValue = { title: titleSchema, centers: optional(z.array(safeId).max(150)), layout: layoutEnum, appearance: optional(appearanceSchema), links };
export const mutationSchema = z.object({
  operationId: uuid, label: z.string().trim().min(1).max(120),
  changes: z.array(z.object({ scope: z.enum(['map', 'node']), key: safeId, before: z.json(), after: z.json() })).min(1).max(910),
}).superRefine(({ changes }, ctx) => {
  const seen = new Set<string>();
  for (const change of changes) {
    const path = `${change.scope}:${change.key}`;
    const schema = change.scope === 'node' ? nodeSchema.nullable() : MAP_KEYS.includes(change.key as typeof MAP_KEYS[number]) || change.key === 'appearance' ? mapValue[change.key as keyof typeof mapValue] : null;
    // 8.2.5: в тексте ошибки — путь изменения и поле (только id/ключ, без содержимого): причину видно без журнала сервера.
    const bad = seen.has(path) ? 'повтор' : !schema ? 'неизвестный ключ' : !schema.safeParse(change.before).success ? 'before' : !schema.safeParse(change.after).success ? 'after' : '';
    if (bad) {
      ctx.addIssue({ code: 'custom', message: `Неподдерживаемая правка карты (${path}: ${bad}).` });
      return;
    }
    seen.add(path);
  }
});
