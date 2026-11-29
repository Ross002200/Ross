-- Borç ve taksit takibi (2026-11-30): ödeme günü, ödemenin düşeceği zarf, otomatik hesaplanan zarf.
ALTER TABLE borclar ADD COLUMN gun INTEGER;
ALTER TABLE borclar ADD COLUMN zarf_id INTEGER;
ALTER TABLE zarflar ADD COLUMN otomatik INTEGER NOT NULL DEFAULT 0;
-- Dazai/asistan isteği → taksit harcaması: yeniden deneme taksidi iki kez saymasın.
CREATE TABLE taksit_istek (istek_id TEXT PRIMARY KEY, harcama_istek TEXT NOT NULL, tarih TEXT NOT NULL);
