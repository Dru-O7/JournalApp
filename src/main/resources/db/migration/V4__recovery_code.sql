-- Optional account recovery. The browser derives two keys from a random recovery code: one wraps the
-- user's data key (stored here as recovery_wrapped_key), the other proves the code (stored as bcrypt).
-- The server never sees the code itself, so it still cannot decrypt anything.
ALTER TABLE users
    ADD COLUMN recovery_auth_hash      varchar(100),
    ADD COLUMN recovery_wrapped_key    varchar(200),
    ADD COLUMN recovery_wrapped_key_iv varchar(24),
    ADD CONSTRAINT users_recovery_all_or_none CHECK (
        (recovery_auth_hash IS NULL) = (recovery_wrapped_key IS NULL)
        AND (recovery_wrapped_key IS NULL) = (recovery_wrapped_key_iv IS NULL));
