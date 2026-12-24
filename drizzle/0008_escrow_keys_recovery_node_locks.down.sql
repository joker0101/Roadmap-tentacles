-- Откат миграции 0008 (этап 5.1 и бейдж устройства на локах).
-- ВНИМАНИЕ: удаляет ключи пользователей и журнал восстановлений. Перед откатом — бэкап БД
-- (и отдельно экспорт ключа восстановления владельца). Журнал восстановлений при откате теряется.
DROP TABLE IF EXISTS "board_recovery_log";
DROP TABLE IF EXISTS "board_recovery_tickets";
DROP TABLE IF EXISTS "board_server_settings";
DROP TABLE IF EXISTS "board_user_keys";
ALTER TABLE "board_node_locks" DROP COLUMN IF EXISTS "user_agent";
ALTER TABLE "board_node_locks" DROP COLUMN IF EXISTS "device";
