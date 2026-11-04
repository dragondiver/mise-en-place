-- #158: Tippfehler-tolerante Rezeptsuche. Bei wenigen Rezepten pro Familie reicht es ohne GIN-Index.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
