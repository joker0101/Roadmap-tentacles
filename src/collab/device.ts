/**
 * Название устройства по User-Agent: ОС и браузер.
 * Используется и в браузере (подпись «Пётр · Windows» на узле), и на сервере
 * (если клиент не прислал своё значение). Без зависимостей — работает в обеих средах.
 * Порядок проверок важен: у iPhone в UA есть «Mac OS X», у Android — «Linux».
 */
export function deviceOs(ua: string): string {
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux|X11/i.test(ua)) return 'Linux';
  return 'Устройство';
}

export function deviceBrowser(ua: string): string {
  if (/YaBrowser/i.test(ua)) return 'Яндекс';
  if (/Edg(e|A|iOS)?\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/Chrome|CriOS/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  return '';
}

/** «Windows · Chrome». Хранится вместе с локом узла. */
export function deviceLabel(ua: string): string {
  const os = deviceOs(ua);
  const browser = deviceBrowser(ua);
  return browser ? `${os} · ${browser}` : os;
}

/** Только ОС из строки устройства: «Windows · Chrome» → «Windows». */
export function osPart(device: string): string {
  return (device || '').split(' · ')[0] || 'устройство';
}
