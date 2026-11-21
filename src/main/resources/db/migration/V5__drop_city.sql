-- The weather greeting is gone, and with it the only reason to keep the user's city.
ALTER TABLE users DROP COLUMN city_enc;
