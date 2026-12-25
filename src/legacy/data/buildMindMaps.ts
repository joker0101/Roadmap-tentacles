import { newId } from '@/collab/protocol';
import { addDays } from '@/collab/calendar';
import { today } from '@/collab/deadlines';
import {
  BranchColorId,
  MindMapDoc,
  MindNode,
  MindWorkspace,
  NodeSide,
  NodeStatus,
  uid,
} from '../types/mindmap';

export type PresetId = 'gamedev' | 'app' | 'launch' | 'study';

export interface PresetBranch {
  label: string;
  color: BranchColorId;
  side: NodeSide;
  icon: string;
  note?: string;
  tasks: Array<[text: string, status: NodeStatus, hours?: number]>;
}

export interface RoadmapPreset {
  id: PresetId;
  title: string;
  tag: string;
  description: string;
  meta: string;
  accent: string;
  rootIcon?: string;
  branches: PresetBranch[];
}

export const ROADMAP_PRESETS: RoadmapPreset[] = [
  {
    id: 'gamedev',
    title: 'GameDev: инди-проект',
    tag: 'GameDev · Инди и 3D',
    description: 'От кор-механики и прототипа до арта, звука, плейтеста и релиза.',
    meta: 'Прототип → Контент → Релиз',
    accent: '#22d3ee',
    branches: [
      {
        label: 'Концепция и ядро',
        color: 'cyan',
        side: 'right',
        icon: 'v:compass',
        note: 'Жанровые ориентиры, игровой цикл и первые ощущения от управления.',
        tasks: [
          ['Референсы и питч проекта', 'done', 4],
          ['Основной игровой цикл (Core Loop)', 'done', 6],
          ['Прототип управления и камеры', 'in_progress', 12],
        ],
      },
      {
        label: 'Геймдизайн и баланс',
        color: 'violet',
        side: 'right',
        icon: 'v:game',
        tasks: [
          ['Ключевые механики и прогрессия', 'in_progress', 14],
          ['Дизайн уровней и темп', 'todo', 18],
          ['Экономика и сложность', 'todo', 10],
        ],
      },
      {
        label: 'Код и системы',
        color: 'blue',
        side: 'right',
        icon: 'v:code',
        tasks: [
          ['Архитектура и структура сцен', 'done', 8],
          ['ИИ, физика и интеракции', 'in_progress', 20],
          ['Сохранения, настройки и UI', 'todo', 12],
        ],
      },
      {
        label: 'Визуал и анимации',
        color: 'fuchsia',
        side: 'left',
        icon: 'v:palette',
        tasks: [
          ['Арт-дирекшн и палитра', 'done', 6],
          ['Модели, спрайты и окружение', 'in_progress', 24],
          ['Эффекты, свет и шейдеры', 'todo', 12],
        ],
      },
      {
        label: 'Звук и атмосфера',
        color: 'emerald',
        side: 'left',
        icon: 'v:music',
        tasks: [
          ['Музыкальные темы', 'todo', 10],
          ['Звуки действий и интерфейса', 'todo', 8],
        ],
      },
      {
        label: 'Плейтест и релиз',
        color: 'amber',
        side: 'left',
        icon: 'v:rocket',
        tasks: [
          ['Закрытый плейтест с друзьями', 'todo', 6],
          ['Страница игры, трейлер и демо', 'todo', 12],
          ['Оптимизация и релизная сборка', 'todo', 10],
        ],
      },
    ],
  },
  {
    id: 'app',
    title: 'Веб / Мобильное приложение',
    tag: 'SaaS · Продукт и сервис',
    description: 'Исследование пользователей, дизайн-система, клиент, API и запуск.',
    meta: 'MVP → Бета → Продакшен',
    accent: '#818cf8',
    branches: [
      {
        label: 'Исследование и UX',
        color: 'cyan',
        side: 'right',
        icon: 'v:search',
        tasks: [
          ['Задачи пользователей и сценарии', 'done', 6],
          ['Карта экранов и навигации', 'done', 5],
          ['Интерактивный прототип', 'in_progress', 8],
        ],
      },
      {
        label: 'Дизайн-система',
        color: 'fuchsia',
        side: 'right',
        icon: 'v:layers',
        tasks: [
          ['Цвета, типографика и сетка', 'done', 5],
          ['Компоненты и состояния UI', 'in_progress', 12],
          ['Адаптив под мобильные экраны', 'todo', 8],
        ],
      },
      {
        label: 'Клиентская часть',
        color: 'indigo',
        side: 'right',
        icon: 'v:monitor',
        tasks: [
          ['Основные экраны и формы', 'in_progress', 16],
          ['Состояние, кэш и офлайн-режим', 'todo', 10],
          ['Скорость загрузки и полировка', 'todo', 8],
        ],
      },
      {
        label: 'Сервер и база данных',
        color: 'blue',
        side: 'left',
        icon: 'v:database',
        tasks: [
          ['Схема БД и миграции', 'done', 6],
          ['Авторизация, роли и API', 'in_progress', 14],
          ['Файлы и живые обновления', 'todo', 10],
        ],
      },
      {
        label: 'Инфраструктура',
        color: 'emerald',
        side: 'left',
        icon: 'v:shield',
        tasks: [
          ['Сборка в Docker и деплой', 'todo', 6],
          ['Мониторинг и резервные копии', 'todo', 5],
        ],
      },
      {
        label: 'Тесты и запуск',
        color: 'amber',
        side: 'left',
        icon: 'v:flag',
        tasks: [
          ['Проверка ключевых сценариев', 'todo', 6],
          ['Приглашение первых пользователей', 'todo', 4],
        ],
      },
    ],
  },
  {
    id: 'launch',
    title: 'Запуск и продвижение',
    tag: 'Релиз · Маркетинг и комьюнити',
    description: 'Позиционирование, лендинг, контент-план, бета-сообщество и аналитика.',
    meta: 'Анонс → Сообщество → Старт',
    accent: '#e879f9',
    branches: [
      {
        label: 'Позиционирование',
        color: 'fuchsia',
        side: 'right',
        icon: 'v:target',
        tasks: [
          ['Портрет аудитории и боли', 'done', 4],
          ['Ключевая ценность и оффер', 'done', 4],
          ['Тон коммуникации и визуал', 'in_progress', 6],
        ],
      },
      {
        label: 'Площадка и материалы',
        color: 'cyan',
        side: 'right',
        icon: 'v:image',
        tasks: [
          ['Лендинг с демонстрацией', 'in_progress', 10],
          ['Короткое видео и скриншоты', 'todo', 8],
          ['Пресс-кит и ответы на вопросы', 'todo', 4],
        ],
      },
      {
        label: 'Сообщество',
        color: 'violet',
        side: 'left',
        icon: 'v:users',
        tasks: [
          ['Закрытая группа бета-тестеров', 'in_progress', 5],
          ['Регулярный девлог и опросы', 'todo', 8],
        ],
      },
      {
        label: 'Релизная кампания',
        color: 'amber',
        side: 'left',
        icon: 'v:megaphone',
        tasks: [
          ['Публикации в профильных медиа', 'todo', 8],
          ['День релиза и поддержка', 'todo', 6],
          ['Анализ метрик первой недели', 'todo', 4],
        ],
      },
    ],
  },
  {
    id: 'study',
    title: 'Обучение и пет-проект',
    tag: 'Навыки · Личный план',
    description: 'Структурный маршрут освоения технологии с практикой и проектом в портфолио.',
    meta: 'База → Практика → Проект',
    accent: '#34d399',
    branches: [
      {
        label: 'База и инструменты',
        color: 'emerald',
        side: 'right',
        icon: 'v:learn',
        tasks: [
          ['Цель на 8 недель и программа', 'done', 2],
          ['Рабочее окружение и Git', 'done', 3],
          ['Ключевые концепции и конспект', 'in_progress', 10],
        ],
      },
      {
        label: 'Практика по модулям',
        color: 'cyan',
        side: 'right',
        icon: 'v:puzzle',
        tasks: [
          ['Серия небольших упражнений', 'in_progress', 12],
          ['Разбор реального open-source проекта', 'todo', 6],
        ],
      },
      {
        label: 'Собственный прототип',
        color: 'violet',
        side: 'left',
        icon: 'v:wand',
        tasks: [
          ['Выбор идеи и минимальный MVP', 'todo', 8],
          ['Основная функциональность', 'todo', 16],
          ['Чистый код и тесты', 'todo', 6],
        ],
      },
      {
        label: 'Портфолио и ревью',
        color: 'amber',
        side: 'left',
        icon: 'v:trophy',
        tasks: [
          ['Оформление README и демо', 'todo', 4],
          ['Обратная связь от коллег', 'todo', 3],
        ],
      },
    ],
  },
];

export function countPresetTasks(preset: RoadmapPreset): number {
  return preset.branches.reduce((sum, b) => sum + b.tasks.length, 0);
}

export function buildPresetMap(presetId: PresetId, customTitle?: string, dates = false): MindMapDoc {
  const preset = ROADMAP_PRESETS.find((p) => p.id === presetId) ?? ROADMAP_PRESETS[0];
  const title = customTitle?.trim() || preset.title;
  const rootId = uid('root');
  const now = new Date().toISOString();
  const nodes: Record<string, MindNode> = {
    [rootId]: {
      id: rootId,
      parentId: null,
      text: title,
      children: [],
      status: 'none',
      meta: preset.meta,
    },
  };

  let day = today();
  for (const branch of preset.branches) {
    const branchId = uid('b');
    nodes[rootId].children.push(branchId);
    nodes[branchId] = {
      id: branchId,
      parentId: rootId,
      text: branch.label,
      children: [],
      side: branch.side,
      color: branch.color,
      icon: branch.icon,
      note: branch.note,
      status: 'none',
    };
    for (const [taskText, status, hours] of branch.tasks) {
      const taskId = uid('t');
      nodes[branchId].children.push(taskId);
      nodes[taskId] = {
        id: taskId,
        parentId: branchId,
        text: taskText,
        children: [],
        status,
        hours,
        ...(dates ? { dueAt: (day = addDays(day, Math.max(1, Math.round((hours ?? 8) / 6)))) } : {}),
      };
    }
  }

  return {
    id: newId(),
    title,
    rootId,
    layout: 'balanced',
    nodes,
    links: [],
    appearance: { style: 'organic', background: 'dots', animate: true },
    updatedAt: now,
  };
}

export function createBlankMap(title = 'Новая карта'): MindMapDoc {
  const cleanTitle = title.trim() || 'Новая карта';
  const rootId = uid('root');
  const firstId = uid('n');
  const secondId = uid('n');
  const now = new Date().toISOString();
  return {
    id: newId(),
    title: cleanTitle,
    rootId,
    layout: 'balanced',
    nodes: {
      [rootId]: {
        id: rootId,
        parentId: null,
        text: cleanTitle,
        children: [firstId, secondId],
        status: 'none',
      },
      [firstId]: {
        id: firstId,
        parentId: rootId,
        text: 'Этап 1',
        children: [],
        side: 'right',
        color: 'cyan',
        status: 'none',
      },
      [secondId]: {
        id: secondId,
        parentId: rootId,
        text: 'Этап 2',
        children: [],
        side: 'left',
        color: 'violet',
        status: 'none',
      },
    },
    links: [],
    appearance: { style: 'organic', background: 'dots', animate: true },
    updatedAt: now,
  };
}

export function createInitialWorkspace(firstMap?: MindMapDoc): MindWorkspace {
  const map = firstMap ?? createBlankMap('Новый проект');
  return {
    schemaVersion: 4,
    activeMapId: map.id,
    theme: 'europa',
    maps: [map],
    updatedAt: new Date().toISOString(),
  };
}
