import {
  Activity, AlarmClock, Anchor, Aperture, Archive, ArrowDownToLine, ArrowUpRight,
  Atom, AudioLines, Award, BatteryCharging, Beaker, Bell, Binary, Blocks,
  BookOpen, Bot, Box, Brain, Brush, Bug, Cable, CalendarDays, Camera,
  CheckCheck, CheckCircle2, CircuitBoard, ClipboardList, Clock3, Cloud,
  Code2, Cog, Compass, Component, Construction, Cpu, Crosshair, Cylinder,
  Database, Dices, Disc3, Download, Drill, Droplets, Earth, Eye, Factory,
  Feather, FileCode2, FileText, Film, Fingerprint, Fish, Flag, Flame,
  FlaskConical, Focus, Folder, Gamepad2, Gauge, Gem, GitBranch, Globe,
  GraduationCap, Hammer, Hand, HardDrive, Headphones, HeartPulse, Hexagon,
  Hourglass, Image, Infinity as InfinityIcon, KeyRound, Keyboard, Layers,
  Leaf, Lightbulb, Link2, ListChecks, LockKeyhole, Magnet, Map as MapIcon, Medal,
  Megaphone, Microscope, Milestone, Monitor, Moon, Mountain, MousePointer2,
  Music2, Navigation, Network, NotebookPen, Orbit, Package, Paintbrush,
  Palette, PencilRuler, Pickaxe, Plane, PlugZap, Podcast, Printer,
  Puzzle, Radar, Radiation, Radio, Rainbow, Recycle, Repeat2, Rocket,
  Route, Ruler, Sailboat, Satellite, ScanLine, Search, Settings2, Shapes,
  ShieldCheck, Ship, Signal, SlidersHorizontal, Snowflake, Sparkles,
  Sprout, Star, Sun, Target, Telescope, Terminal, TestTube2, Thermometer,
  Timer, TriangleAlert, Trophy, Truck, Users, Video, Volume2, WandSparkles,
  Waves, Waypoints, Webcam, Wifi, Wind, Workflow, Wrench, Zap,
  type LucideIcon,
} from 'lucide-react';

import { MDI_ICONS } from '../data/mdiIcons';
import { TENTACLE_ICON_LABELS, TentacleArt, type TentacleArtId } from './TentacleIcons';

export interface IconEntry {
  /** Содержимое svg из набора Iconify. */
  body?: string;
  topics?: string[]; id: string; label: string; category: string; component?: LucideIcon; emoji?: string; art?: TentacleArtId }
const vectors: Array<[string, string, string, LucideIcon]> = [
  ['rocket', 'Ракета полёт', 'Космос', Rocket], ['orbit', 'Орбита', 'Космос', Orbit],
  ['satellite', 'Спутник связь', 'Космос', Satellite], ['planet', 'Планета', 'Космос', Globe],
  ['moon', 'Луна спутник', 'Космос', Moon], ['earth', 'Земля', 'Космос', Earth],
  ['telescope', 'Телескоп', 'Космос', Telescope], ['star', 'Звезда', 'Космос', Star],
  ['sun', 'Солнце свет', 'Космос', Sun], ['radiation', 'Радиация', 'Космос', Radiation],
  ['atom', 'Атом реактор', 'Инженерия', Atom], ['cpu', 'Процессор', 'Инженерия', Cpu],
  ['circuit', 'Плата электроника', 'Инженерия', CircuitBoard], ['cog', 'Шестерня', 'Инженерия', Cog],
  ['wrench', 'Ключ ремонт', 'Инженерия', Wrench], ['hammer', 'Молоток', 'Инженерия', Hammer],
  ['drill', 'Бур дрель', 'Инженерия', Drill], ['factory', 'Производство', 'Инженерия', Factory],
  ['battery', 'Аккумулятор батарея', 'Инженерия', BatteryCharging], ['gauge', 'Прибор давление', 'Инженерия', Gauge],
  ['thermometer', 'Температура', 'Инженерия', Thermometer], ['cylinder', 'Цилиндр баллон', 'Инженерия', Cylinder],
  ['cable', 'Кабель контур', 'Инженерия', Cable], ['plug', 'Электропитание', 'Инженерия', PlugZap],
  ['zap', 'Энергия', 'Инженерия', Zap], ['settings', 'Настройки', 'Инженерия', Settings2],
  ['sliders', 'Регулировка', 'Инженерия', SlidersHorizontal], ['component', 'Узел деталь', 'Инженерия', Component],
  ['construction', 'Сборка строительство', 'Инженерия', Construction], ['magnet', 'Магнит', 'Инженерия', Magnet],
  ['printer', '3D принтер печать', '3D и арт', Printer], ['box', 'Модель 3D', '3D и арт', Box],
  ['layers', 'Слои текстуры', '3D и арт', Layers], ['palette', 'Палитра PBR', '3D и арт', Palette],
  ['brush', 'Кисть текстурирование', '3D и арт', Brush], ['paint', 'Краска материал', '3D и арт', Paintbrush],
  ['ruler', 'Линейка размеры', '3D и арт', Ruler], ['pencil', 'Чертёж', '3D и арт', PencilRuler],
  ['shapes', 'Формы геометрия', '3D и арт', Shapes], ['hexagon', 'Изогрид сетка', '3D и арт', Hexagon],
  ['aperture', 'Диафрагма рендер', '3D и арт', Aperture], ['image', 'Изображение карта', '3D и арт', Image],
  ['camera', 'Камера', '3D и арт', Camera], ['focus', 'Фокус', '3D и арт', Focus],
  ['eye', 'Визуализация', '3D и арт', Eye], ['scan', 'Развёртка UV скан', '3D и арт', ScanLine],
  ['snow', 'Лёд холод', 'Мир и жизнь', Snowflake], ['waves', 'Волны океан', 'Мир и жизнь', Waves],
  ['anchor', 'Якорь', 'Мир и жизнь', Anchor], ['fish', 'Рыба фауна', 'Мир и жизнь', Fish],
  ['leaf', 'Лист флора', 'Мир и жизнь', Leaf], ['sprout', 'Росток еда', 'Мир и жизнь', Sprout],
  ['droplet', 'Вода жидкость', 'Мир и жизнь', Droplets], ['mountain', 'Гора скалы', 'Мир и жизнь', Mountain],
  ['wind', 'Воздух СЖО', 'Мир и жизнь', Wind], ['flame', 'Огонь нагрев', 'Мир и жизнь', Flame],
  ['gem', 'Кристалл', 'Мир и жизнь', Gem], ['microscope', 'Микроскоп биология', 'Мир и жизнь', Microscope],
  ['flask', 'Химия', 'Мир и жизнь', FlaskConical], ['beaker', 'Реактив', 'Мир и жизнь', Beaker],
  ['tube', 'Пробирка', 'Мир и жизнь', TestTube2], ['recycle', 'Рециркуляция', 'Мир и жизнь', Recycle],
  ['ship', 'Корабль батискаф', 'Мир и жизнь', Ship], ['sail', 'Судно', 'Мир и жизнь', Sailboat],
  ['game', 'Игра UE5', 'Разработка', Gamepad2], ['code', 'Код программирование', 'Разработка', Code2],
  ['terminal', 'Терминал', 'Разработка', Terminal], ['binary', 'Данные двоичный', 'Разработка', Binary],
  ['database', 'База данных', 'Разработка', Database], ['bug', 'Баг ошибка', 'Разработка', Bug],
  ['git', 'Git ветка', 'Разработка', GitBranch], ['workflow', 'Пайплайн', 'Разработка', Workflow],
  ['blocks', 'Блоки Blueprint', 'Разработка', Blocks], ['puzzle', 'Механика модуль', 'Разработка', Puzzle],
  ['monitor', 'Экран интерфейс', 'Разработка', Monitor], ['keyboard', 'Клавиатура ввод', 'Разработка', Keyboard],
  ['mouse', 'Управление курсор', 'Разработка', MousePointer2], ['bot', 'Бот ИИ', 'Разработка', Bot],
  ['brain', 'Мозг логика ИИ', 'Разработка', Brain], ['dices', 'Случайность', 'Разработка', Dices],
  ['harddrive', 'Диск сохранение', 'Разработка', HardDrive], ['download', 'Скачать импорт', 'Разработка', Download],
  ['arrow-down', 'Загрузка', 'Разработка', ArrowDownToLine], ['network', 'Сеть', 'Разработка', Network],
  ['music', 'Музыка', 'Звук и сюжет', Music2], ['audio', 'Звук волна', 'Звук и сюжет', AudioLines],
  ['headphones', 'Наушники', 'Звук и сюжет', Headphones], ['volume', 'Громкость', 'Звук и сюжет', Volume2],
  ['radio', 'Радио связь', 'Звук и сюжет', Radio], ['signal', 'Сигнал', 'Звук и сюжет', Signal],
  ['radar', 'Радар сонар', 'Звук и сюжет', Radar], ['podcast', 'Голос', 'Звук и сюжет', Podcast],
  ['book', 'Книга лор', 'Звук и сюжет', BookOpen], ['file', 'Документ', 'Звук и сюжет', FileText],
  ['note', 'Заметка сюжет', 'Звук и сюжет', NotebookPen], ['film', 'Фильм кинематик', 'Звук и сюжет', Film],
  ['video', 'Видео', 'Звук и сюжет', Video], ['megaphone', 'Анонс девлог', 'Звук и сюжет', Megaphone],
  ['disc', 'Запись диск', 'Звук и сюжет', Disc3], ['webcam', 'Трансляция', 'Звук и сюжет', Webcam],
  ['target', 'Цель', 'Планирование', Target], ['flag', 'Флаг этап', 'Планирование', Flag],
  ['check', 'Готово', 'Планирование', CheckCircle2], ['checks', 'Проверено', 'Планирование', CheckCheck],
  ['list', 'Чеклист задачи', 'Планирование', ListChecks], ['clipboard', 'План список', 'Планирование', ClipboardList],
  ['calendar', 'Календарь срок', 'Планирование', CalendarDays], ['clock', 'Время часы', 'Планирование', Clock3],
  ['timer', 'Таймер', 'Планирование', Timer], ['alarm', 'Будильник', 'Планирование', AlarmClock],
  ['hourglass', 'Ожидание', 'Планирование', Hourglass], ['milestone', 'Этап веха', 'Планирование', Milestone],
  ['warning', 'Вопрос опасность', 'Планирование', TriangleAlert], ['bell', 'Уведомление', 'Планирование', Bell],
  ['idea', 'Идея лампа', 'Планирование', Lightbulb], ['sparkle', 'Новое', 'Планирование', Sparkles],
  ['wand', 'Магия улучшение', 'Планирование', WandSparkles], ['trophy', 'Достижение', 'Планирование', Trophy],
  ['award', 'Награда', 'Планирование', Award], ['medal', 'Медаль', 'Планирование', Medal],
  ['lock', 'Замок блокер', 'Планирование', LockKeyhole], ['key', 'Ключ доступ', 'Планирование', KeyRound],
  ['shield', 'Защита безопасность', 'Планирование', ShieldCheck], ['heart', 'Здоровье', 'Планирование', HeartPulse],
  ['users', 'Команда', 'Планирование', Users], ['folder', 'Папка', 'Планирование', Folder],
  ['archive', 'Архив', 'Планирование', Archive], ['package', 'Пакет', 'Планирование', Package],
  ['link', 'Связь', 'Планирование', Link2], ['repeat', 'Повтор', 'Планирование', Repeat2],
  ['map', 'Карта', 'Планирование', MapIcon], ['compass', 'Компас', 'Планирование', Compass],
  ['search', 'Поиск исследование', 'Планирование', Search],
  ['route', 'Маршрут', 'Планирование', Route], ['navigation', 'Направление', 'Планирование', Navigation],
  ['arrow', 'В работе стрелка', 'Планирование', ArrowUpRight], ['infinity', 'Бесконечность', 'Планирование', InfinityIcon],
  ['waypoints', 'Точки пути', 'Планирование', Waypoints], ['pickaxe', 'Добыча', 'Инженерия', Pickaxe],
  ['activity', 'Состояние', 'Инженерия', Activity], ['fingerprint', 'Сканер', 'Разработка', Fingerprint],
  ['file-code', 'Файл скрипт', 'Разработка', FileCode2], ['hand', 'Ручная работа', 'Инженерия', Hand],
  ['cloud', 'Облако', 'Разработка', Cloud], ['wifi', 'Беспроводная связь', 'Разработка', Wifi],
  ['feather', 'Написание', 'Звук и сюжет', Feather], ['rainbow', 'Цвет', '3D и арт', Rainbow],
  ['plane', 'Полёт', 'Космос', Plane], ['truck', 'Доставка', 'Инженерия', Truck],
  ['crosshair', 'Прицел', 'Разработка', Crosshair], ['learn', 'Обучение', 'Планирование', GraduationCap],
];

const emojiGroups: Array<[string, string]> = [
  ['Космос', '🚀 🛸 🛰️ 🌍 🌕 🪐 🌌 ☄️ 🌠 ⭐ 🌟 ☀️ 🌙 👽 🧑‍🚀 🔭'],
  ['Инженерия', '⚛️ ⚙️ 🔧 🛠️ 🔨 🔩 🧰 🧲 🔋 ⚡ 🔌 💡 🔦 📡 🧯 🏭 🏗️ ⛓️'],
  ['3D и арт', '🧊 📐 📏 🎨 🖌️ ✏️ 🖼️ 📷 🎬 🧱 🧵 💎 🔶 🔷 🟣 🟦'],
  ['Мир и жизнь', '🌊 💧 🐟 🦑 🐙 🪸 🦠 🧬 🌱 🌿 🍄 🔥 ❄️ 🪨 ⛰️ 🌋 🫧 🍀 🌳 🥬'],
  ['Разработка', '🎮 🕹️ 💻 🖥️ ⌨️ 🖱️ 💾 🧮 🐛 🤖 🧠 🧩 🎲 📱 🔍 🔒 🔑 🛡️'],
  ['Звук и сюжет', '🎵 🎶 🎧 🎙️ 🔊 📻 📖 📚 📝 📜 📺 🎥 🎞️ 📢 💬 🗯️'],
  ['Планирование', '🎯 ✅ ☑️ ⚠️ ❓ ❗ 🏁 🚩 📌 📍 🗂️ 📦 📅 ⏳ ⏱️ 🕒 🏆 🥇 💯 💬 💡 ❤️ 🟢 🟡 🔴'],
];

/** Темы: значок может стоять сразу в нескольких разделах. */
const TOPICS: Array<[topic: string, ids: string]> = [
  ['3D-печать', 'v:printer v:box v:layers v:ruler v:cylinder v:thermometer v:snow 🧊 📐 📏 🧱 🧵 🔥'],
  ['Электроника', 'v:cpu v:circuit v:cable v:plug v:battery v:zap v:radio v:signal v:wifi 🔋 ⚡ 🔌 💡 📡 📱 🔦'],
  ['Дизайн', 'v:palette v:brush v:paint v:pencil v:shapes v:image v:aperture v:eye 🎨 🖌️ ✏️ 🖼️ 💎'],
  ['Код', 'v:code v:terminal v:binary v:database v:git v:workflow v:blocks v:file-code v:bot 💻 🖥️ ⌨️ 💾 🤖 🧩'],
  ['Тесты', 'v:bug v:flask v:beaker v:microscope v:check v:checks v:gauge 🐛 🔍 ✅ ☑️ 🧬'],
  ['Риски', 'v:warning v:shield v:flame v:lock ⚠️ ❗ ❓ 🔥 🧯 🛡️ 🔴'],
  ['Сроки', 'v:calendar v:clock v:timer v:alarm v:hourglass v:milestone v:flag 📅 ⏳ ⏱️ 🕒 🏁 🚩'],
];

const ALL_ICONS: IconEntry[] = [
  ...TENTACLE_ICON_LABELS.map(([art, label]) => ({ id: `t:${art}`, label, category: 'Тентакли', art })),
  ...vectors.map(([id, label, category, component]) => ({ id: `v:${id}`, label, category, component })),
  ...MDI_ICONS.map(([id, label, category, body]) => ({ id: `m:${id}`, label, category, body })),
  ...emojiGroups.flatMap(([category, emojis]) => emojis.split(' ').map((emoji) => ({ id: emoji, emoji, label: `${category} ${emoji}`, category: 'Эмодзи' }))),
];
export const ICON_CATALOG: IconEntry[] = Array.from(new Map(ALL_ICONS.map((entry) => [entry.id, entry])).values());
const ICONS = new Map(ICON_CATALOG.map((i) => [i.id, i]));
for (const [topic, ids] of TOPICS) for (const id of ids.split(' ')) { const entry = ICONS.get(id); if (entry && entry.category !== topic) (entry.topics ??= []).push(topic); }
/** Из этого списка выбирает ИИ: одни эмодзи. */
export const EMOJI_LIST = ICON_CATALOG.filter((i) => i.emoji).map((i) => i.id);
export const ICON_CATEGORIES = ['Все', 'Инженерия', '3D-печать', 'Электроника', 'Космос', 'Дизайн', 'Код', 'Тесты', 'Риски', 'Сроки', 'Тентакли', '3D и арт', 'Мир и жизнь', 'Разработка', 'Звук и сюжет', 'Планирование', 'Эмодзи'];

export function iconLabel(value: string) { return ICONS.get(value)?.label ?? value; }

export function TaskIcon({ value, size = 16, color = 'currentColor', inSvg = false }: { value: string; size?: number; color?: string; inSvg?: boolean }) {
  const entry = ICONS.get(value);
  if (entry?.art) return <TentacleArt name={entry.art} size={size} color={color} />;
  if (entry?.component) {
    const Icon = entry.component;
    return <Icon width={size} height={size} color={color} strokeWidth={1.8} />;
  }
  if (entry?.body) return <svg viewBox="0 0 24 24" width={size} height={size} color={color} aria-hidden="true" dangerouslySetInnerHTML={{ __html: entry.body }} />;
  if (inSvg) return <text x={size / 2} y={size / 2} textAnchor="middle" dominantBaseline="central" fontSize={size} fontFamily="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">{entry?.emoji ?? value}</text>;
  return <span style={{ fontSize: size, lineHeight: 1 }}>{entry?.emoji ?? value}</span>;
}