-- Produktbild (Link auf die Website der Kette) und Rabatt in Prozent.
ALTER TABLE offers ADD COLUMN image_url TEXT;
ALTER TABLE offers ADD COLUMN savings_percentage REAL;
