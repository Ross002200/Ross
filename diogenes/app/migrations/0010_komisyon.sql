-- Alım komisyonu: payın bekleyeninden düşer, varlığın maliyetine eklenir.
ALTER TABLE yatirim_alim ADD COLUMN komisyon_kurus INTEGER NOT NULL DEFAULT 0;
