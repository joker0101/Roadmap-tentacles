'use client';

import React, { useMemo, useState } from 'react';
import { Clock3, Rocket, Search, Smile, Sparkles, ThumbsUp, X } from 'lucide-react';

export const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂', '🎉', '👀', '🚀', '🐙'];
export const GROUP_EMOJIS = ['🐙', '💬', '🎮', '💻', '🎨', '🚀', '🎵', '🐛', '📌', '⚡', '🔒', '🌟'];

interface EmojiItem {
  e: string;
  k: string;
}

interface EmojiCategory {
  id: string;
  icon: string;
  label: string;
  items: EmojiItem[];
}

const CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    icon: '😊',
    label: 'Эмоции',
    items: [
      { e: '😀', k: 'улыбка радость' }, { e: '😄', k: 'смех веселье' }, { e: '😁', k: 'улыбка' },
      { e: '😂', k: 'смех слезы лол' }, { e: '🤣', k: 'ржу смешно' }, { e: '😊', k: 'мило спасибо' },
      { e: '😉', k: 'подмигивание' }, { e: '😍', k: 'любовь супер' }, { e: '🤩', k: 'звезды восторг круто' },
      { e: '😎', k: 'крутой очки' }, { e: '🥳', k: 'праздник релиз ура' }, { e: '🤔', k: 'думаю вопрос хм' },
      { e: '🫡', k: 'есть принято так точно' }, { e: '😏', k: 'хитрый' }, { e: '😌', k: 'спокойно кайф' },
      { e: '😴', k: 'сон устал' }, { e: '🤯', k: 'взрыв мозга шок' }, { e: '😅', k: 'неловко фух' },
      { e: '😬', k: 'ой упс баг' }, { e: '😮', k: 'ого вау' }, { e: '😢', k: 'грусть печаль' },
      { e: '😭', k: 'плачу боль' }, { e: '😤', k: 'злюсь пар' }, { e: '😡', k: 'гнев злость' },
      { e: '🫠', k: 'таю жарко дедлайн' }, { e: '🤗', k: 'обнимаю привет' }, { e: '🤫', k: 'тихо секрет' },
      { e: '🤓', k: 'умник код очки' }, { e: '👻', k: 'призрак' }, { e: '🤖', k: 'робот бот ии' },
      { e: '👾', k: 'игра пиксель монстр' }, { e: '💀', k: 'череп кринж' },
    ],
  },
  {
    id: 'gestures',
    icon: '👍',
    label: 'Жесты',
    items: [
      { e: '👍', k: 'лайк да ок супер' }, { e: '👎', k: 'дизлайк нет' }, { e: '👌', k: 'ок отлично' },
      { e: '👏', k: 'аплодисменты браво' }, { e: '🙌', k: 'ура руки' }, { e: '🤝', k: 'рукопожатие договор команда' },
      { e: '🙏', k: 'спасибо пожалуйста' }, { e: '💪', k: 'сила мощь работаем' }, { e: '✌️', k: 'мир победа' },
      { e: '🤞', k: 'пальцы удача' }, { e: '👀', k: 'глаза смотрю ревью' }, { e: '🫡', k: 'принял' },
      { e: '👋', k: 'привет пока машу' }, { e: '✍️', k: 'пишу правка заметка' }, { e: '🫵', k: 'ты указатель' },
      { e: '☝️', k: 'внимание вверх важно' }, { e: '👇', k: 'вниз тут смотри' }, { e: '👈', k: 'влево' },
      { e: '👉', k: 'вправо сюда' }, { e: '🫶', k: 'сердце руками спасибо' },
    ],
  },
  {
    id: 'work',
    icon: '🚀',
    label: 'Проекты и игры',
    items: [
      { e: '🐙', k: 'осьминог тентакли' }, { e: '🦑', k: 'кальмар щупальца' }, { e: '🚀', k: 'ракета старт релиз' },
      { e: '🔥', k: 'огонь топ горячо' }, { e: '⚡', k: 'молния быстро энергия' }, { e: '💡', k: 'идея инсайт свет' },
      { e: '🎮', k: 'игра геймдев джойстик' }, { e: '🕹️', k: 'аркада геймплей' }, { e: '💻', k: 'ноутбук код разработка' },
      { e: '🖥️', k: 'компьютер монитор пк' }, { e: '🎨', k: 'палитра арт дизайн' }, { e: '🖌️', k: 'кисть текстуры' },
      { e: '🎵', k: 'музыка звук аудио' }, { e: '🎧', k: 'наушники саунд' }, { e: '🎬', k: 'кино трейлер видео' },
      { e: '📷', k: 'камера скриншот фото' }, { e: '🐛', k: 'баг жук ошибка' }, { e: '🛠️', k: 'инструменты фикс ремонт' },
      { e: '⚙️', k: 'шестеренка настройки движок' }, { e: '🧩', k: 'пазл модуль фича' }, { e: '📦', k: 'коробка билд пакет' },
      { e: '📊', k: 'график метрики отчет' }, { e: '📌', k: 'пин важно закрепить' }, { e: '📎', k: 'скрепка файл вложение' },
      { e: '🗂️', k: 'папка проект архив' }, { e: '🏆', k: 'кубок победа релиз' }, { e: '🎯', k: 'цель таргет фокус' },
      { e: '🧭', k: 'компас роадмап курс' }, { e: '⏳', k: 'песочные часы ожидание срок' }, { e: '🔑', k: 'ключ доступ' },
    ],
  },
  {
    id: 'symbols',
    icon: '✅',
    label: 'Символы',
    items: [
      { e: '❤️', k: 'сердце любовь лайк' }, { e: '💜', k: 'фиолетовое сердце' }, { e: '🩵', k: 'голубое сердце' },
      { e: '💚', k: 'зеленое сердце' }, { e: '🧡', k: 'оранжевое сердце' }, { e: '💯', k: 'сто процентов идеально' },
      { e: '✅', k: 'готово сделано галочка' }, { e: '☑️', k: 'чек выполнено' }, { e: '❌', k: 'крестик отмена ошибка' },
      { e: '⚠️', k: 'внимание предупреждение' }, { e: '❓', k: 'вопрос почему' }, { e: '❗', k: 'важно восклицание' },
      { e: '💬', k: 'чат сообщение коммент' }, { e: '🔔', k: 'колокольчик уведомление' }, { e: '🎉', k: 'хлопушка праздник поздравляю' },
      { e: '✨', k: 'искры магия чистота' }, { e: '🌟', k: 'звезда сияние' }, { e: '💎', k: 'алмаз качество ценность' },
      { e: '🟢', k: 'зеленый круг онлайн ок' }, { e: '🟡', k: 'желтый круг в работе' }, { e: '🔴', k: 'красный круг стоп блокер' },
      { e: '🔵', k: 'синий круг план' }, { e: '➡️', k: 'стрелка далее' }, { e: '🔄', k: 'обновить повтор синк' },
    ],
  },
];

const RECENT_KEY = 'tentacles-recent-emojis';
const DEFAULT_RECENT = ['🔥', '👍', '❤️', '😂', '🎉', '👀', '🚀', '🐙', '✅', '💡', '🤔', '👏'];

function loadRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || 'null');
    if (Array.isArray(parsed) && parsed.length > 0) return parsed.slice(0, 16);
  } catch { /* ignore */ }
  return DEFAULT_RECENT;
}

export function rememberEmoji(emoji: string) {
  try {
    const next = [emoji, ...loadRecent().filter((e) => e !== emoji)].slice(0, 16);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
}

export function TelegramEmojiPicker({
  theme,
  onSelect,
  onClose,
}: {
  theme: { surface: string; border: string; borderStrong: string; text: string; textMuted: string; accent: string; isDark: boolean; shadow: string };
  onSelect: (emoji: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<string>('recent');
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(loadRecent);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const cat of CATEGORIES) {
      for (const item of cat.items) {
        if ((item.k.includes(q) || item.e.includes(q)) && !seen.has(item.e)) {
          seen.add(item.e);
          out.push(item.e);
        }
      }
    }
    return out;
  }, [query]);

  const pick = (emoji: string) => {
    rememberEmoji(emoji);
    setRecent(loadRecent());
    onSelect(emoji);
  };

  const activeCategory = CATEGORIES.find((c) => c.id === tab) ?? CATEGORIES[0];
  const emojisToShow = filtered ?? (tab === 'recent' ? recent : activeCategory.items.map((i) => i.e));

  return (
    <div
      data-testid="telegram-emoji-picker"
      onPointerDown={(e) => e.stopPropagation()}
      className="animate-pop-in w-[min(288px,100%)] max-w-full rounded-2xl border p-2.5 select-none"
      style={{
        backgroundColor: theme.isDark ? '#151e2e' : '#ffffff',
        borderColor: theme.borderStrong,
        boxShadow: theme.shadow,
        color: theme.text,
      }}
    >
      {/* Search bar */}
      <div className="mb-2 flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5" style={{ borderColor: theme.border, background: theme.isDark ? 'rgba(0,0,0,.22)' : 'rgba(15,23,42,.04)' }}>
        <Search size={13} style={{ color: theme.textMuted }} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск эмодзи…"
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: theme.text }}
        />
        {query ? (
          <button type="button" onClick={() => setQuery('')} aria-label="Очистить поиск" className="opacity-60 hover:opacity-100">
            <X size={12} />
          </button>
        ) : (
          <button type="button" onClick={onClose} aria-label="Закрыть эмодзи" className="opacity-60 hover:opacity-100">
            <X size={12} />
          </button>
        )}
      </div>

      {/* Category tabs (Telegram-style crisp vector icon strip) */}
      {!filtered && (
        <div className="mb-1.5 flex items-center justify-between gap-0.5 rounded-xl p-0.5" style={{ background: theme.isDark ? 'rgba(255,255,255,.04)' : 'rgba(15,23,42,.04)' }}>
          <button
            type="button"
            onClick={() => setTab('recent')}
            title="Недавние"
            className="flex h-7 flex-1 items-center justify-center rounded-lg transition-colors"
            style={{ background: tab === 'recent' ? `${theme.accent}24` : 'transparent', color: tab === 'recent' ? theme.accent : theme.textMuted }}
          >
            <Clock3 size={14} />
          </button>
          {CATEGORIES.map((cat) => {
            const Icon = cat.id === 'smileys' ? Smile : cat.id === 'gestures' ? ThumbsUp : cat.id === 'work' ? Rocket : Sparkles;
            const active = tab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setTab(cat.id)}
                title={cat.label}
                className="flex h-7 flex-1 items-center justify-center rounded-lg transition-colors"
                style={{ background: active ? `${theme.accent}24` : 'transparent', color: active ? theme.accent : theme.textMuted }}
              >
                <Icon size={14} />
              </button>
            );
          })}
        </div>
      )}

      <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: theme.textMuted }}>
        {filtered ? `Найдено (${filtered.length})` : tab === 'recent' ? 'Недавние и популярные' : activeCategory.label}
      </div>

      {/* Emoji grid */}
      <div
        className="thin-scroll grid max-h-[196px] grid-cols-8 gap-0.5 overflow-y-auto pr-0.5"
        style={{ fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif' }}
      >
        {emojisToShow.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => pick(emoji)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[19px] leading-none transition-transform hover:scale-125 hover:bg-sky-500/15 active:scale-95"
          >
            {emoji}
          </button>
        ))}
        {emojisToShow.length === 0 && (
          <p className="col-span-8 py-6 text-center text-xs" style={{ color: theme.textMuted }}>
            Ничего не найдено
          </p>
        )}
      </div>
    </div>
  );
}
