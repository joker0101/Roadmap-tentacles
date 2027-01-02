-- Откат миграции 0014 (анкеты, 8.2.7). ВНИМАНИЕ: сначала сделайте бэкап БД.
-- Теряются все анкеты пользователей и письма типов survey/surveyOwner из журнала писем.
-- Значения enum email_mail_type PostgreSQL штатно не удаляет: они остаются, но больше не используются.
DELETE FROM "email_queue" WHERE "type" IN ('survey', 'surveyOwner');
DROP TABLE IF EXISTS "board_survey_responses";
