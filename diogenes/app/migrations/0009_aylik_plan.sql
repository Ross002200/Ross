-- Aylık plan: rutinden gelen bülten + endeks ağırlıkları; kullanıcı "Uygula" diyene kadar paylara dokunulmaz.
CREATE TABLE aylik_plan (ay TEXT PRIMARY KEY, govde TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor',
  geldi TEXT NOT NULL, karar TEXT);
