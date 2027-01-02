/**
 * Единые HTML-шаблоны писем ТЕНТАКЛИ.
 *
 * Тёмная тема в стиле приложения, логотип из public/icons/tentacles-logo.svg
 * (встраивается как data-URL, поэтому письмо не зависит от внешних файлов),
 * подпись разработчика внизу, и у каждого письма обязательная текстовая версия.
 */

import { OCTOPUS_SVG } from '../survey-postcard';

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

const LOGO_PATH = 'public/icons/tentacles-logo.svg';
const FALLBACK_LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="72" height="72"><rect width="48" height="48" rx="11" fill="#0e1a2b"/><text x="24" y="31" font-size="24" text-anchor="middle">🐙</text></svg>';

let logoCache: string | null = null;

/** Inline the app logo as a base64 data-URL (cached for the process lifetime). */
async function logoDataUrl(): Promise<string> {
  if (logoCache) return logoCache;
  try {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const svg = await fs.readFile(path.join(process.cwd(), LOGO_PATH), 'utf8');
    logoCache = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  } catch {
    logoCache = `data:image/svg+xml;base64,${Buffer.from(FALLBACK_LOGO, 'utf8').toString('base64')}`;
  }
  return logoCache;
}

/** Escape user-controlled text before it goes into HTML. */
export function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BRAND = 'ТЕНТАКЛИ';
/** Подзаголовок под логотипом — одинаков во всех письмах. */
const TAGLINE = 'Интерактивное пространство для ваших идей';

interface LayoutInput {
  subject: string;
  heading: string;
  /** HTML-фрагмент основного текста (уже экранирован вызывающим кодом). */
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  /** Мелкий пояснительный блок под текстом. */
  note?: string;
}

/** Подпись разработчика — добавляется в конец каждого письма. */
const SIGNATURE_TEXT = [
  'С уважением,',
  `разработчик "${BRAND}"`,
  'Дубровин Пётр Николаевич',
  'Красноярск 2026',
];

const signatureHtml = `<div style="margin-top:22px;padding-top:16px;border-top:1px solid #1e293b;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.7;color:#94a3b8;">С уважением,<br/>разработчик &quot;${BRAND}&quot;<br/><b style="color:#e2e8f0;">Дубровин Пётр Николаевич</b><br/>Красноярск 2026</div>`;

/** Общий тёмный каркас письма. Возвращает HTML и текстовую версию. */
export async function renderMail(input: LayoutInput): Promise<RenderedMail> {
  const logo = await logoDataUrl();
  const button = input.ctaLabel && input.ctaUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 6px;">
         <tr><td align="center" bgcolor="#6366f1" style="border-radius:10px;">
           <a href="${esc(input.ctaUrl)}" style="display:inline-block;padding:12px 26px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(input.ctaLabel)}</a>
         </td></tr>
       </table>`
    : '';
  const note = input.note
    ? `<p style="margin:18px 0 0;padding:12px 14px;background:rgba(99,102,241,.12);border:1px solid rgba(99,102,241,.35);border-radius:10px;font-size:13px;line-height:1.55;color:#c7d2fe;">${input.note}</p>`
    : '';

  const html = `<!doctype html>
<html lang="ru">
<body style="margin:0;padding:0;background:#070d16;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#070d16;">
    <tr><td align="center" style="padding:28px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#0f1a2c;border:1px solid #1e293b;border-radius:18px;overflow:hidden;">
        <tr><td style="padding:26px 28px 8px;text-align:center;">
          <img src="${logo}" width="64" height="64" alt="${BRAND}" style="display:block;width:64px;height:64px;margin:0 auto 12px;border-radius:16px;" />
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold;letter-spacing:.16em;color:#818cf8;">${BRAND}</div>
          <div style="font-size:11px;letter-spacing:.06em;color:#64748b;margin-top:4px;">${TAGLINE}</div>
        </td></tr>
        <tr><td style="padding:18px 28px 4px;">
          <h1 style="margin:0 0 14px;font-size:21px;line-height:1.35;color:#e2e8f0;font-weight:bold;">${esc(input.heading)}</h1>
          <div style="font-size:14.5px;line-height:1.65;color:#94a3b8;">${input.body}</div>
          ${button}
          ${note}
          ${signatureHtml}
        </td></tr>
        <tr><td style="padding:22px 28px 26px;text-align:center;">
          <div style="font-size:11.5px;line-height:1.6;color:#475569;">
            Это письмо сгенерировано вашим сервером ${BRAND}.<br/>
            Если вы его не ждали — просто удалите его.
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const textParts = [
    `${BRAND} — ${input.heading}`,
    TAGLINE,
    '',
    input.body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
  ];
  if (input.ctaLabel && input.ctaUrl) textParts.push('', `${input.ctaLabel}: ${input.ctaUrl}`);
  if (input.note) textParts.push('', input.note.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  textParts.push('', ...SIGNATURE_TEXT, '', 'Это письмо сгенерировано вашим сервером ТЕНТАКЛИ.');

  return { subject: input.subject, html, text: textParts.join('\n') };
}

/** Код восстановления пароля. */
export async function recoveryCodeMail(params: { code: string; minutes: number; login: string }): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND} — код восстановления пароля`,
    heading: 'Код для смены пароля',
    body: `<p style="margin:0 0 12px;">Здравствуйте! Код для входа в аккаунт <b style="color:#e2e8f0;">${esc(params.login)}</b>:</p>
      <p style="margin:0;text-align:center;font-family:'Courier New',monospace;font-size:30px;letter-spacing:.22em;font-weight:bold;color:#a5b4fc;padding:16px;background:#111c30;border:1px dashed #334155;border-radius:12px;">${esc(params.code)}</p>`,
    note: `Код действует ${params.minutes} минут. Если вы не запрашивали восстановление — проигнорируйте письмо, пароль не изменится.`,
  });
}

/** Код подтверждения почты (после регистрации или привязки адреса). */
export async function emailConfirmMail(params: { name: string; code: string; minutes: number; url?: string }): Promise<RenderedMail> {
  return renderMail({
    ctaLabel: params.url ? 'Подтвердить почту' : undefined, ctaUrl: params.url,
    subject: `${BRAND} — код подтверждения почты`,
    heading: 'Подтвердите адрес почты',
    body: `<p style="margin:0 0 12px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>! Введите этот код в личном кабинете ТЕНТАКЛИ${params.url ? ' или нажмите кнопку ниже' : ''}, чтобы подтвердить почту:</p>
      <p style="margin:0;text-align:center;font-family:'Courier New',monospace;font-size:30px;letter-spacing:.22em;font-weight:bold;color:#a5b4fc;padding:16px;background:#111c30;border:1px dashed #334155;border-radius:12px;">${esc(params.code)}</p>`,
    note: `Код действует ${params.minutes} минут. Если вы не добавляли почту в ТЕНТАКЛИ — проигнорируйте письмо: без подтверждения адрес не используется.`,
  });
}

/** Почта подключена к аккаунту (после подтверждения кодом). */
export async function mailConnectedMail(params: { name: string }): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND} — ваша почта подключена`,
    heading: 'Почта подключена к аккаунту',
    body: `<p style="margin:0 0 10px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>!</p>
      <p style="margin:0 0 10px;">Этот адрес теперь используется для восстановления пароля: на странице входа нажмите «Забыли пароль?» и выберите «Код на почту».</p>
      <p style="margin:0;">Если это были не вы — напишите владельцу сервера через кнопку «Поддержка» в приложении.</p>`,
  });
}

/** Тестовое письмо из кабинета. */
export async function testMail(params: { name: string }): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND} — проверка почты`,
    heading: 'Проверка отправки писем',
    body: `<p style="margin:0 0 10px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>!</p>
      <p style="margin:0;">Это тестовое письмо от вашего сервера ${BRAND}. Если вы его получили — отправка почты работает, и код восстановления пароля тоже придёт.</p>`,
    note: 'Статус отправки видно в личном кабинете: вкладка «Почта» → «История писем».',
  });
}

/** Приглашение в совместную карту по e-mail. */
export async function inviteMail(params: {
  inviter: string; projectTitle: string; role: 'editor' | 'viewer'; url: string; days: number; sealed?: boolean;
}): Promise<RenderedMail> {
  const roleText = params.role === 'editor' ? 'редактора (можно менять карту)' : 'наблюдателя (только просмотр)';
  return renderMail({
    subject: `${BRAND}: ${params.inviter} приглашает вас в карту «${params.projectTitle}»`,
    heading: 'Вас пригласили в совместную карту',
    body: `<p style="margin:0 0 10px;"><b style="color:#e2e8f0;">${esc(params.inviter)}</b> приглашает вас работать над картой <b style="color:#e2e8f0;">«${esc(params.projectTitle)}»</b> в роли ${roleText}.</p>
      <p style="margin:0;">Нажмите кнопку, создайте аккаунт или войдите в свой — карта появится на стартовом экране.</p>${params.sealed ? '<p style="margin:10px 0 0;">Карта зашифрована. Чтобы прочитать её сразу, попросите у пригласившего полную ссылку с ключом. Без неё ключ появится, когда владелец откроет эту карту.</p>' : ''}`,
    ctaLabel: 'Открыть приглашение',
    ctaUrl: params.url,
    note: `Ссылка действительна ${params.days} дней. Если вы не знаете ${esc(params.inviter)} — просто проигнорируйте письмо.`,
  });
}

/** «Это были вы?» — вход или восстановление с нового устройства. */
export async function securityAlertMail(params: {
  name: string; login: string; reason: string; device: string; when: string; ip: string; region: string; resetUrl: string | null;
}): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND} — это были вы? Вход в аккаунт`,
    heading: 'Это были вы?',
    body: `<p style="margin:0 0 10px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>!</p>
      <p style="margin:0 0 10px;">${esc(params.reason)} в аккаунт <b style="color:#e2e8f0;">${esc(params.login)}</b>:</p>
      <p style="margin:0 0 4px;font-size:13.5px;">Устройство и браузер: <b style="color:#e2e8f0;">${esc(params.device)}</b></p>
      <p style="margin:0 0 4px;font-size:13.5px;">Время: <b style="color:#e2e8f0;">${esc(params.when)}</b></p>
      <p style="margin:0;font-size:13.5px;">Регион: <b style="color:#e2e8f0;">${esc(params.region)}</b> (IP ${esc(params.ip)})</p>`,
    ctaLabel: params.resetUrl ? 'Это не я' : undefined,
    ctaUrl: params.resetUrl ?? undefined,
    note: 'Если это вы — ничего делать не нужно. Если не вы — запросите сброс пароля и смените пароль. Кнопка «Это не я» сразу отключит все устройства.',
  });
}

/** Упоминание в чате, когда пользователь не в сети. */
export async function chatMentionMail(params: {
  name: string; author: string; groupTitle: string | null; preview: string; url: string | null;
}): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND}: ${params.author} упоминает вас в чате`,
    heading: 'Вас упомянули в чате',
    body: `<p style="margin:0 0 10px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>!</p>
      <p style="margin:0 0 10px;"><b style="color:#e2e8f0;">${esc(params.author)}</b> написал(а) в чате${params.groupTitle ? ` «${esc(params.groupTitle)}»` : ''}:</p>
      <p style="margin:0;padding:12px 14px;background:#111c30;border-left:3px solid #6366f1;border-radius:8px;color:#cbd5e1;">${esc(params.preview)}</p>`,
    ctaLabel: params.url ? 'Открыть чат' : undefined,
    ctaUrl: params.url ?? undefined,
    note: 'Чтобы не получать такие письма, отключите уведомления в личном кабинете или кнопкой колокольчика в шапке чата.',
  });
}

/** 8.2.7 · Открытка после анкеты (одно письмо тому, кто указал почту; никаких рассылок). */
export async function surveyThanksMail(params: { name: string }): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND}: спасибо за анкету`,
    heading: 'Спасибо, что помогли!',
    body: `<p style="margin:0 0 10px;">Здравствуйте, <b style="color:#e2e8f0;">${esc(params.name)}</b>!</p>
      <p style="margin:0 0 10px;">Ваши ответы прочитает владелец сервера. Они помогут сделать ТЕНТАКЛИ понятнее и удобнее.</p>
      <div style="margin:14px 0;text-align:center;">${OCTOPUS_SVG}</div>
      <p style="margin:0;color:#94a3b8;">С благодарностью, команда ТЕНТАКЛИ</p>`,
    note: 'Вы получили это письмо, потому что указали почту в анкете. Больше писем по этой анкете не будет.',
  });
}

/** 8.2.7 · Владельцу: пришла новая анкета. Без текста анкеты — её можно открыть в поддержке. */
export async function surveyOwnerMail(params: { mode: 'named' | 'anonymous'; name: string | null; when: string }): Promise<RenderedMail> {
  return renderMail({
    subject: `${BRAND}: новая анкета`,
    heading: 'Пришла новая анкета',
    body: `<p style="margin:0 0 10px;">${params.mode === 'named' && params.name ? `Ответил(а) <b style="color:#e2e8f0;">${esc(params.name)}</b>` : 'Ответ анонимный'}, ${esc(params.when)}.</p>
      <p style="margin:0;">Откройте кабинет → Поддержка → Анкеты, чтобы прочитать полный текст.</p>`,
    note: 'Письмо отправлено, потому что для владельца настроена почта. Текст анкеты в письмо не включён.',
  });
}
