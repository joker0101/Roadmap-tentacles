-- Откат миграции 0012 (push в 8.06). ВНИМАНИЕ: сначала сделайте бэкап БД.
-- Теряются только подписки на уведомления: включить их можно заново в кабинете, раздел «Устройства».
DROP TABLE IF EXISTS "board_push_subscriptions";
DELETE FROM "board_server_settings" WHERE "key" = 'push_key';
