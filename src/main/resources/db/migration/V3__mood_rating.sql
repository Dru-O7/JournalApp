-- The mood shared for the weekly email is now a 1-5 day rating instead of a named sentiment.
-- Old values cannot be converted (they are encrypted), so they are dropped.
ALTER TABLE journal_entries RENAME COLUMN report_sentiment_enc TO report_rating_enc;
UPDATE journal_entries SET report_rating_enc = NULL WHERE report_rating_enc IS NOT NULL;
