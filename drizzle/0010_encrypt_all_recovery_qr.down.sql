-- Откат миграции 0010 (8.05 → 8.02). ВНИМАНИЕ: сначала сделайте бэкап БД.
-- Если чаты уже зашифрованы, 8.02 их не прочитает: откат останавливается.
-- Тогда восстановите дамп, который программа сделала перед шифрованием сервера.
-- Журнал board_audit_log при откате теряется.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "board_chat_groups" WHERE "key_version" > 0) THEN
    RAISE EXCEPTION 'Есть зашифрованные чаты: откат 0010 сделает их нечитаемыми. Восстановите бэкап.';
  END IF;
  -- Ключи, выданные сервером до первого входа (srv:…), версия 8.02 не понимает.
  IF EXISTS (SELECT 1 FROM "board_map_keys" WHERE "wrapped_key" LIKE 'srv:%') THEN
    RAISE EXCEPTION 'Часть пользователей ещё не вошла после шифрования сервера: их карты в 8.02 не откроются. Восстановите бэкап.';
  END IF;
END $$;
DROP TRIGGER IF EXISTS "board_recovery_log_keep_all" ON "board_recovery_log";
DROP TRIGGER IF EXISTS "board_recovery_log_keep" ON "board_recovery_log";
DROP TABLE IF EXISTS "board_audit_log";
DROP FUNCTION IF EXISTS "board_forbid_change"();
DROP TABLE IF EXISTS "board_notices";
DROP TABLE IF EXISTS "board_known_devices";
DROP TABLE IF EXISTS "board_action_tokens";
DROP TABLE IF EXISTS "board_login_requests";
DROP TABLE IF EXISTS "board_dialog_keys";
ALTER TABLE "board_chat_messages" ALTER COLUMN "text" SET DATA TYPE varchar(8000);
ALTER TABLE "board_chat_messages" ALTER COLUMN "text" SET DEFAULT ''::varchar;
ALTER TABLE "board_chat_groups" ALTER COLUMN "title" SET DATA TYPE varchar(80);
ALTER TABLE "board_chat_groups" DROP COLUMN IF EXISTS "key_version";
ALTER TABLE "board_support_tickets" ALTER COLUMN "text" SET DATA TYPE varchar(4000);
ALTER TABLE "board_support_tickets" ALTER COLUMN "reply" SET DATA TYPE varchar(4000);
ALTER TABLE "board_user_keys" DROP COLUMN IF EXISTS "word_wrap", DROP COLUMN IF EXISTS "mail_copy";
ALTER TABLE "board_recovery_tickets"
  DROP COLUMN IF EXISTS "lost_email_enc", DROP COLUMN IF EXISTS "contact_email_enc", DROP COLUMN IF EXISTS "answers",
  DROP COLUMN IF EXISTS "word_ok", DROP COLUMN IF EXISTS "email_ok", DROP COLUMN IF EXISTS "checks",
  DROP COLUMN IF EXISTS "wait_until", DROP COLUMN IF EXISTS "wait_skipped_at", DROP COLUMN IF EXISTS "view_until";
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM drizzle.__drizzle_migrations);
