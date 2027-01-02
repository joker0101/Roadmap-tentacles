/**
 * 8.2.7 §6 · Анкета «Помогите автору улучшить проект»: 11 вопросов. Общий модуль клиента и сервера.
 * Ответы хранятся JSON в board_survey_responses.answers; старое текстовое поле остаётся (text).
 * Без зависимостей от браузера и сервера.
 */
import { z } from 'zod';

export const MOST_USED = [
  { id: 'maps', label: 'Карты и холст' },
  { id: 'branches', label: 'Ветки и узлы' },
  { id: 'tasks', label: 'Задачи и сроки' },
  { id: 'collab', label: 'Совместная работа' },
  { id: 'security', label: 'Шифрование и аккаунт' },
  { id: 'style', label: 'Иконки и оформление' },
] as const;

export const MISSING = [
  { id: 'export', label: 'Экспорт в PDF и картинку' },
  { id: 'mobile', label: 'Полноценная мобильная версия' },
  { id: 'templates', label: 'Больше шаблонов и фонов' },
  { id: 'hotkeys', label: 'Горячие клавиши' },
  { id: 'offline', label: 'Работа без интернета' },
  { id: 'calendar', label: 'Интеграция с календарём' },
  { id: 'sync', label: 'Быстрее синхронизация' },
  { id: 'other', label: 'Другое' },
] as const;

export const SPEED = [
  { id: 'fast', label: 'Быстро' },
  { id: 'normal', label: 'Нормально' },
  { id: 'slow', label: 'Медленно' },
] as const;

export const AI_USEFUL = [
  { id: 'useful', label: 'Да' },
  { id: 'meh', label: 'Не очень' },
  { id: 'none', label: 'Не пользуюсь' },
] as const;

export const ENCRYPTION = [
  { id: 'very', label: 'Очень важно' },
  { id: 'ordinary', label: 'Обыкновенно' },
  { id: 'never', label: 'Не задумывался' },
] as const;

export const DEVICE = [
  { id: 'pc', label: 'ПК' },
  { id: 'phone', label: 'Телефон' },
  { id: 'both', label: 'И то и то' },
] as const;

export const LIMITS = { likes: 500, annoys: 500, aiImprove: 500, other: 200, wish: 200 } as const;

const opt = (max: number) => z.string().trim().max(max, `Не длиннее ${max} знаков.`).optional()
  .transform((v) => (v ? v : undefined));

const ids = <const T extends readonly { id: string }[]>(list: T) => list.map((x) => x.id) as [string, ...string[]];

export const surveyAnswersSchema = z.object({
  q1_rating: z.int({ error: 'Поставьте оценку от 1 до 5.' }).min(1, 'Поставьте оценку от 1 до 5.').max(5, 'Поставьте оценку от 1 до 5.'),
  q2_most_used: z.array(z.enum(ids(MOST_USED), { error: 'Выберите пункт из списка.' }))
    .min(1, 'Выберите хотя бы один пункт.'),
  q3_speed: z.enum(ids(SPEED), { error: 'Выберите скорость работы.' }),
  q4_likes: opt(LIMITS.likes),
  q5_annoys: opt(LIMITS.annoys),
  q6_missing: z.array(z.enum(ids(MISSING), { error: 'Выберите пункт из списка.' })).default([]),
  q6_other: opt(LIMITS.other),
  q7_ai: z.enum(ids(AI_USEFUL), { error: 'Выберите вариант.' }).optional(),
  q7_improve: opt(LIMITS.aiImprove),
  q8_encryption: z.enum(ids(ENCRYPTION), { error: 'Выберите вариант.' }).optional(),
  q9_device: z.enum(ids(DEVICE), { error: 'Укажите устройство.' }),
  q10_report_errors: z.boolean({ error: 'Ответьте «Да» или «Нет».' }).optional(),
  q11_wish: z.string().trim().min(1, 'Напишите главную хотелку.').max(LIMITS.wish, `Не длиннее ${LIMITS.wish} знаков.`),
}).superRefine((a, ctx) => {
  if (a.q6_missing.includes('other') && !a.q6_other) {
    ctx.addIssue({ code: 'custom', path: ['q6_other'], message: 'Напишите, чего не хватает.' });
  }
});

export type SurveyAnswers = z.output<typeof surveyAnswersSchema>;

const label = (list: readonly { id: string; label: string }[], id?: string) => list.find((x) => x.id === id)?.label ?? '—';

/** Вопросы и ответы по порядку (для окна владельца и для ИИ-анализа). */
export function answerRows(a: Partial<SurveyAnswers>): { q: string; a: string }[] {
  const yesNo = a.q10_report_errors === undefined ? '—' : a.q10_report_errors ? 'Да' : 'Нет';
  const missing = (a.q6_missing ?? []).map((id) => (id === 'other' ? `Другое: ${a.q6_other ?? ''}` : label(MISSING, id)));
  return [
    { q: '1. Общая оценка проекта (1–5)', a: a.q1_rating ? String(a.q1_rating) : '—' },
    { q: '2. Чем пользуетесь чаще всего', a: (a.q2_most_used ?? []).map((id) => label(MOST_USED, id)).join(', ') || '—' },
    { q: '3. Скорость работы', a: label(SPEED, a.q3_speed) },
    { q: '4. Что нравится', a: a.q4_likes ?? '—' },
    { q: '5. Что раздражает', a: a.q5_annoys ?? '—' },
    { q: '6. Чего не хватает', a: missing.join('; ') || '—' },
    { q: '7. Полезен ли ИИ-помощник', a: label(AI_USEFUL, a.q7_ai) },
    { q: '7б. Что доработать в ИИ', a: a.q7_improve ?? '—' },
    { q: '8. Важность шифрования', a: label(ENCRYPTION, a.q8_encryption) },
    { q: '9. С какого устройства работаете', a: label(DEVICE, a.q9_device) },
    { q: '10. Сообщать об ошибках автоматически', a: yesNo },
    { q: '11. Главная хотелка', a: a.q11_wish ?? '—' },
  ];
}

/** Короткая строка для списка владельца: оценка и хотелка. */
export function answerSummary(a: Partial<SurveyAnswers> | null | undefined): { rating: number | null; wish: string | null } {
  return { rating: a?.q1_rating ?? null, wish: a?.q11_wish ?? null };
}
