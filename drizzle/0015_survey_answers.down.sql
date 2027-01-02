-- Откат миграции 0015 (ответы на 11 вопросов, 8.2.7). Ответы JSON теряются; текст анкеты (text) остаётся.
-- Сделайте бэкап БД перед откатом.
ALTER TABLE "board_survey_responses" DROP COLUMN IF EXISTS "answers";
