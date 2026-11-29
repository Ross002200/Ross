-- Yazılı asistan: sohbet (API'ye giden mesajlar aynen), onay bekleyen taslaklar, günlük kullanım.
CREATE TABLE asistan_mesaj (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, rol TEXT NOT NULL, icerik_json TEXT NOT NULL, olusturma TEXT NOT NULL);
CREATE INDEX asistan_mesaj_sohbet ON asistan_mesaj(sohbet, id);
CREATE TABLE asistan_taslak (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, tur TEXT NOT NULL, detay_json TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor', olusturma TEXT NOT NULL, sonuc TEXT);
CREATE TABLE asistan_kullanim (gun TEXT PRIMARY KEY, soru INTEGER NOT NULL DEFAULT 0, girdi_token INTEGER NOT NULL DEFAULT 0, cikti_token INTEGER NOT NULL DEFAULT 0);
