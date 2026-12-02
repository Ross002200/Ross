-- Yatırım planı (2026-12-01): kullanıcının payları, alım kayıtları (istek_id tekrar koruması), basamaktan alınan tutar.
CREATE TABLE yatirim_pay (id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT NOT NULL, tur TEXT NOT NULL, kod TEXT NOT NULL DEFAULT '',
  oran REAL NOT NULL, bekleyen_kurus INTEGER NOT NULL DEFAULT 0, sira INTEGER NOT NULL DEFAULT 0);
CREATE TABLE yatirim_alim (istek_id TEXT PRIMARY KEY, pay_id INTEGER NOT NULL, varlik_id INTEGER, tutar_kurus INTEGER NOT NULL,
  dusulen_kurus INTEGER NOT NULL, miktar REAL NOT NULL, tarih TEXT NOT NULL);
ALTER TABLE merdiven ADD COLUMN alinan_kurus INTEGER NOT NULL DEFAULT 0;
