/**
 * 8.2.6 §7 · Режиссёр музыки: накал из локальной активности (без ИИ и без сети).
 * Нажатия, движение указателя, прокрутка, правки карты дают импульсы; без активности накал плавно опускается.
 * Чистая логика: время передаётся извне — тестируется в Node.
 */

export type ActivityKind = 'key' | 'press' | 'move' | 'wheel' | 'edit' | 'error';

/** Вес импульса: правка и ошибка заметнее движения указателя. */
const WEIGHT: Record<ActivityKind, number> = { key: 0.12, press: 0.1, move: 0.02, wheel: 0.03, edit: 0.25, error: 0.4 };
/** Полураспад накала, мс. */
const HALF_LIFE_MS = 6000;
/** Потолок накала от активности (до пресета). */
const CAP = 1;

export class MusicDirector {
  private level = 0;
  private at = 0;
  private started = false;

  /** Один раз фиксирует старт; до первого взаимодействия музыка не звучит (см. engine). */
  markStarted(now: number): void {
    this.started = true;
    this.at = now;
  }

  get active(): boolean { return this.started; }

  /** Накал на момент `now` (0..1): экспоненциальный спад плюс импульсы. */
  intensityAt(now: number): number {
    if (!this.started) return 0;
    const dt = Math.max(0, now - this.at);
    return Math.max(0, Math.min(CAP, this.level * Math.pow(0.5, dt / HALF_LIFE_MS)));
  }

  /** Импульс активности. До старта не копится: музыка стартует только после первого взаимодействия. */
  pulse(kind: ActivityKind, now: number): void {
    if (!this.started) return;
    const current = this.intensityAt(now);
    this.level = Math.min(CAP, current + WEIGHT[kind]);
    this.at = now;
  }
}
