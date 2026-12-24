export type MapBadge = 'ОБЩАЯ' | 'СВОЯ';
/**
 * Бейдж зависит только от участников: ОБЩАЯ — если кроме владельца есть хотя бы один.
 * Наличие копии на сервере, публикация и отправленное приглашение его не меняют.
 * memberCount приходит с сервера и включает владельца; для карты без копии участников нет.
 */
export function mapBadge(project: { role?: string; memberCount?: number } | null | undefined): MapBadge {
  return (project?.memberCount ?? 1) > 1 ? 'ОБЩАЯ' : 'СВОЯ';
}
