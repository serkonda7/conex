-- The BCM concept document was removed: drop its stored text chapters.
DELETE FROM "document_texts" WHERE "kind" = 'bcm_concept';
