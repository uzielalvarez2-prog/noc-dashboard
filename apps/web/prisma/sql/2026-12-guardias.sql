-- ============================================================
-- GUARDIAS — quién cubrió los días festivos oficiales (Art. 74 LFT)
-- Ejecutar en Neon SQL Editor (noc-dashboard prod) o con:
--   node scripts/apply-sql.mjs prisma/sql/2026-12-guardias.sql
-- Solo crea una tabla nueva (aditivo, seguro). Idempotente (IF NOT EXISTS).
--
-- Tras correr esto:  npx prisma generate
-- ============================================================

-- Guardia — una fila por (día festivo × colaborador que lo cubrió).
--   "fecha"         = el día festivo (medianoche, zona México).
--   "nombreFestivo" = etiqueta del festivo ("Navidad", "Independencia", …).
--   Los festivos NO se guardan como catálogo; se calculan en lib/guardias.ts.
--   Aquí solo vive la asignación de quién cubrió cada uno.
CREATE TABLE IF NOT EXISTS "Guardia" (
  "id"            TEXT NOT NULL PRIMARY KEY,
  "fecha"         TIMESTAMP(3) NOT NULL,
  "nombreFestivo" TEXT NOT NULL DEFAULT '',
  "colaboradorId" TEXT NOT NULL,
  "nota"          TEXT NOT NULL DEFAULT '',
  "createdBy"     TEXT NOT NULL DEFAULT '',
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Guardia_colaborador_fkey"
    FOREIGN KEY ("colaboradorId") REFERENCES "Colaborador"("id") ON DELETE CASCADE
);

-- Una misma persona no cubre dos veces el mismo festivo.
CREATE UNIQUE INDEX IF NOT EXISTS "Guardia_fecha_colaborador_key"
  ON "Guardia" ("fecha", "colaboradorId");
CREATE INDEX IF NOT EXISTS "Guardia_fecha_idx"       ON "Guardia" ("fecha");
CREATE INDEX IF NOT EXISTS "Guardia_colaborador_idx" ON "Guardia" ("colaboradorId");
