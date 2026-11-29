-- Varlıklar kendi biriminde (gram, adet, dolar, TL); TL değeri günlük fiyatla hesaplanır. Politika: Diyar'ın kendi kuralları.
CREATE TABLE varliklar (id INTEGER PRIMARY KEY, tur TEXT NOT NULL, ad TEXT NOT NULL, kod TEXT NOT NULL DEFAULT '', miktar REAL NOT NULL,
  alis_tarihi TEXT, maliyet_kurus INTEGER, faiz_yillik REAL, vade_bitis TEXT, sira INTEGER NOT NULL DEFAULT 0);
CREATE TABLE politika (id INTEGER PRIMARY KEY, tur TEXT NOT NULL, hedef TEXT NOT NULL DEFAULT '', alt REAL, ust REAL);
-- Eski TL tutarlı birikimler TL varlığı olur; altın/döviz/fon olanlar adlarından tanınsın diye "(TL tutar)" alır.
INSERT INTO varliklar(tur,ad,kod,miktar,sira)
  SELECT 'tl', CASE WHEN tur IN ('altin','doviz','fon') THEN rtrim(substr(ad,1,28))||' (TL tutar)' ELSE ad END, '', tutar_kurus/100.0, id
  FROM birikimler WHERE tutar_kurus>0 ORDER BY id;
