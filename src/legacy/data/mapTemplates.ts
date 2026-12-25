import { newId } from '../../collab/protocol';
import { addDays } from '../../collab/calendar';
import { today } from '../../collab/deadlines';
import { type BranchColorId, type MindMapDoc, type MindNode, type NodeStatus, uid } from '../types/mindmap';

export type TemplateId = 'print3d' | 'animation' | 'game' | 'lifesupport';
/** Этап: название, иконка, длительность в днях, узлы [название, задачи]. */
type Stage = [name: string, icon: string, days: number, nodes: Array<[string, string[]]>];
export interface MapTemplate { id: TemplateId; title: string; tag: string; about: string; accent: string; stages: Stage[]; links: Array<[from: number, to: number, label: string]> }

const COLORS: BranchColorId[] = ['cyan', 'violet', 'blue', 'fuchsia', 'amber', 'emerald', 'cyan'];
export const MAP_TEMPLATES: MapTemplate[] = [
  { id: 'print3d', title: '3D-печать', tag: '3D-печать · FDM и SLA', about: 'Моделинг → подготовка → печать → постобработка → контроль', accent: '#22d3ee', links: [[4, 0, 'исправить модель']], stages: [
    ['Моделинг', 'v:box', 5, [['Размеры и допуски', ['Снять размеры ответных деталей', 'Выбрать зазоры под сопла']], ['Модель без ошибок сетки', ['Проверить толщину стенок', 'Экспорт в STL или 3MF']]]],
    ['Подготовка', 'v:settings', 2, [['Нарезка', ['Ориентация на столе', 'Поддержки', 'Профиль слоя']], ['Материал', ['Выбрать пластик', 'Просушить катушку']]]],
    ['Печать', 'v:rocket', 3, [['Пробный образец', ['Калибровка стола и потока', 'Первый слой']], ['Основная печать', ['Проверка через час', 'Дождаться остывания']]]],
    ['Постобработка', 'v:wand', 3, [['Очистка', ['Снять поддержки', 'Шлифовка']], ['Отделка', ['Грунт', 'Покраска']]]],
    ['Контроль', 'v:shield', 1, [['Размеры и сборка', ['Замер штангенциркулем', 'Пробная сборка']], ['Итог', ['Записать удачные настройки']]]]] },
  { id: 'animation', title: 'Анимационный ролик', tag: 'Анимация · 3D и моушн', about: 'Сценарий → сториборд → моделинг → риггинг → анимация → рендер → композит', accent: '#e879f9', links: [[1, 4, 'тайминг'], [5, 6, 'слои']], stages: [
    ['Сценарий', 'v:file', 4, [['Идея и логлайн', ['Кто герой и чего хочет']], ['Текст по сценам', ['Хронометраж', 'Диалоги']]]],
    ['Сториборд', 'v:image', 5, [['Раскадровка', ['Ракурсы', 'Движение камеры']], ['Аниматик', ['Черновой звук', 'Проверить темп']]]],
    ['Моделинг', 'v:box', 10, [['Персонажи', ['Блокинг', 'Ретопология', 'Текстуры']], ['Окружение', ['Ключевые объекты']]]],
    ['Риггинг', 'v:puzzle', 6, [['Скелет и веса', ['Контроллеры', 'Проверка поз']], ['Мимика', ['Основные фонемы']]]],
    ['Анимация', 'v:film', 12, [['Блокинг ключевых поз', ['Все сцены в ступенях']], ['Сплайны и полировка', ['Дуги', 'Второстепенное движение']]]],
    ['Рендер', 'v:rocket', 5, [['Свет и материалы', ['Тестовые кадры']], ['Финальный просчёт', ['Слои и проходы', 'Проверка битых кадров']]]],
    ['Композит', 'v:wand', 4, [['Сборка слоёв', ['Цветокоррекция', 'Эффекты']], ['Звук и мастер', ['Сведение', 'Экспорт']]]]] },
  { id: 'game', title: 'Разработка игры', tag: 'Игра · Полный цикл', about: 'Концепт → прототип → арт → вертикальный срез → плейтест → релиз', accent: '#818cf8', links: [[4, 3, 'правки'], [1, 3, 'механики']], stages: [
    ['Концепт', 'v:compass', 7, [['Питч на одну страницу', ['Жанр и референсы', 'Главное ощущение']], ['Игровой цикл', ['Что игрок делает каждую минуту']]]],
    ['Прототип', 'v:code', 14, [['Управление и камера', ['Серые блоки вместо арта']], ['Главная механика', ['Проверить на трёх людях', 'Решить: продолжаем или меняем']]]],
    ['Арт', 'v:image', 14, [['Стиль', ['Мудборд', 'Одна эталонная сцена']], ['Ассеты', ['Персонаж', 'Окружение', 'Интерфейс']]]],
    ['Вертикальный срез', 'v:layers', 21, [['Один уровень целиком', ['Геймплей', 'Арт', 'Звук']], ['Сборка', ['Стабильные 60 кадров']]]],
    ['Плейтест', 'v:users', 7, [['Сессии с игроками', ['Записать, где застревают', 'Опрос']], ['Правки', ['Три главные проблемы']]]],
    ['Релиз', 'v:flag', 14, [['Страница в магазине', ['Трейлер', 'Скриншоты']], ['Выпуск', ['Проверка сборки', 'Патч первого дня']]]]] },
  { id: 'lifesupport', title: 'Life support', tag: 'Инженерия · Космос', about: 'Расчёт → схема → приборы → испытания', accent: '#34d399', links: [[3, 0, 'уточнить расчёт'], [2, 3, 'поверка']], stages: [
    ['Расчёт', 'v:target', 7, [['Нагрузки', ['Число людей и режим', 'Кислород, CO₂, влага, тепло']], ['Запасы и резерв', ['Время автономной работы', 'Коэффициент запаса']]]],
    ['Схема', 'v:puzzle', 7, [['Контуры', ['Воздух', 'Вода', 'Терморегуляция']], ['Отказы', ['Единичный отказ каждого узла', 'Ручное управление']]]],
    ['Приборы', 'v:settings', 10, [['Датчики', ['O₂', 'CO₂', 'Давление и влажность']], ['Тревоги', ['Пороги', 'Звук и свет']]]],
    ['Испытания', 'v:shield', 14, [['Стенд без людей', ['Герметичность', 'Длительный прогон']], ['Аварийные режимы', ['Отключение питания', 'Протокол испытаний']]]]] },
];

export const templateBranches = (t: MapTemplate) => t.stages.map(([label], i) => ({ label, color: COLORS[i % COLORS.length], side: (i < Math.ceil(t.stages.length / 2) ? 'right' : 'left') as 'left' | 'right' }));

/** Собирает карту: этапы со статусами, узлы с задачами, связи между этапами. Дальше она шифруется как любая другая. */
export function buildTemplate(id: TemplateId, title = '', dates = false): MindMapDoc {
  const t = MAP_TEMPLATES.find((x) => x.id === id) ?? MAP_TEMPLATES[0], name = title.trim() || t.title, rootId = uid('root');
  const nodes: Record<string, MindNode> = { [rootId]: { id: rootId, parentId: null, text: name, children: [], status: 'none', meta: `этапов: ${t.stages.length}` } };
  const stages: string[] = [];
  let day = today();
  t.stages.forEach(([label, icon, days, parts], i) => {
    const branch = uid('b'), start = day;
    day = addDays(day, days); stages.push(branch); nodes[rootId].children.push(branch);
    const status: NodeStatus = i === 0 ? 'in_progress' : 'todo';
    nodes[branch] = { id: branch, parentId: rootId, text: label, children: [], side: i < Math.ceil(t.stages.length / 2) ? 'right' : 'left', color: COLORS[i % COLORS.length], icon, status, ...(dates ? { dueAt: day } : {}) };
    parts.forEach(([text, tasks], k) => {
      const node = uid('t'); nodes[branch].children.push(node);
      nodes[node] = { id: node, parentId: branch, text, children: [], status: i === 0 && k === 0 ? 'in_progress' : 'todo', tasks: tasks.map((x) => ({ id: uid('task'), text: x, done: false })), ...(dates ? { dueAt: addDays(start, Math.max(1, Math.round(days * (k + 1) / parts.length))) } : {}) };
    });
  });
  const pairs: Array<[number, number, string?]> = [...stages.slice(1).map((_, i): [number, number] => [i, i + 1]), ...t.links];
  const seen = new Set<string>();
  // Пара этапов связана один раз: подпись важнее безымянной стрелки.
  const links = pairs.reverse().filter(([a, b]) => { const k = `${a}-${b}`; if (seen.has(k)) return false; seen.add(k); return true; }).reverse().map(([a, b, label]) => ({ id: uid('link'), fromId: stages[a], toId: stages[b], ...(label ? { label } : {}) }));
  return { id: newId(), title: name, rootId, layout: 'balanced', nodes, links, appearance: { style: 'organic', background: 'dots', animate: true }, updatedAt: new Date().toISOString() };
}
