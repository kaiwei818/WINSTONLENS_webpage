-- Spelling and capitals in three sets. Each change only applies while the old
-- text is still there, so anything corrected by hand since is left alone.
UPDATE sets SET location = 'Rocky Mountains' WHERE location = 'Rockie Mountains';
UPDATE sets SET title = 'Vikings vs SAIT 10/17' WHERE title = 'Vikings vs Sait 10/17';
UPDATE sets SET title = 'Taiwan Barbet' WHERE title = 'Taiwan barbet';
