-- Откат миграции 0009 (этап 5.8). ВНИМАНИЕ: перед откатом сделайте бэкап БД.
-- Удаляются обёртки ключей карт и комментарии. Карты, которые уже зашифрованы, после отката
-- прочитать НЕЛЬЗЯ — поэтому откат останавливается, если такие карты есть.
-- Сначала восстановите БД из бэкапа до шифрования либо удалите проверку осознанно.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "board_projects" WHERE "key_version" > 0) THEN
    RAISE EXCEPTION 'Есть зашифрованные карты: откат 0009 сделает их нечитаемыми. Восстановите бэкап.';
  END IF;
END $$;
DROP TABLE IF EXISTS "board_comments";
DROP TABLE IF EXISTS "board_map_keys";
DROP INDEX IF EXISTS "board_devices_profile_client_uq";
ALTER TABLE "board_devices" DROP COLUMN IF EXISTS "client_id";
ALTER TABLE "board_projects" DROP COLUMN IF EXISTS "key_version";
ALTER TABLE "board_projects" DROP COLUMN IF EXISTS "publish_key_enc";
ALTER TABLE "board_projects" ALTER COLUMN "title" SET DATA TYPE varchar(120) USING left("title", 120);
ALTER TABLE "board_backups" ALTER COLUMN "title" SET DATA TYPE varchar(120) USING left("title", 120);
ALTER TABLE "board_user_keys" DROP COLUMN IF EXISTS "seed_confirmed";
ALTER TABLE "board_recovery_tickets" DROP COLUMN IF EXISTS "reset_token_hash";
ALTER TABLE "board_recovery_tickets" DROP COLUMN IF EXISTS "reset_expires_at";
ALTER TABLE "board_recovery_tickets" DROP COLUMN IF EXISTS "reset_wrapped";
-- Значения 'recovery' и 'commentMention' остаются в типе email_mail_type: PostgreSQL не умеет удалять значения enum.
DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = (SELECT max("created_at") FROM "drizzle"."__drizzle_migrations");
