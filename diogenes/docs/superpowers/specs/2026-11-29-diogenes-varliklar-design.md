# Diogenes varlıklar, politika ve hesap makineleri: tasarım

Tarih: 2026-11-29. Durum: Diyar'ın onayını bekliyor.
Üst tasarım: `2026-11-27-diogenes-finans-asistani-design.md`. Komşu tasarımlar: `2026-11-28-diogenes-piyasa-ozet-design.md`, `2026-11-29-diogenes-harcama-analizi-design.md`.

## 1. Amaç

Diyar'ın birikimi bugün yalnızca TL tutar olarak tutuluyor. Örneğin "Altın: 30.000 ₺" yazılıyor ve altın fiyatı değişse de bu rakam değişmiyor. Bu alt proje üç soruya cevap verir:

1. **Varlıklar:** Neyim var, kendi biriminde ne kadar ve bugün kaç TL ediyor? Aldığım günden beri nominal ve reel olarak ne kazandım ya da kaybettim?
2. **Politika:** Kendi koyduğum kurallara uyuyor muyum?
3. **Hesap makineleri:** Şu kadar biriktirirsem ne olur? Mevduat enflasyonu yener mi? Hedefe ayda ne kadarla ulaşırım?

**Sınır (SPK).** Diogenes hangi varlığın ne kadar tutulacağını önermez, al ya da sat demez, varsayılan bir dağılım sunmaz. Politikadaki rakamları Diyar koyar. Diogenes yalnızca hesaplar ve kurala uyulup uyulmadığını gösterir. Hesap makinelerinde beklenen getiri ve enflasyon varsayımlarını Diyar girer. Önceden dolu gelen değerler yalnızca son açıklanan verilerdir (son TÜFE ve son mevduat faizi) ve her zaman "varsayım" olarak etiketlenir.

## 2. Kapsam dışı

- Kripto (güvenilir fiyat kaynağı yok), ABD hisseleri, tahvil ve eurobond, BES.
- Alım ve satım işlemlerinin geçmişi. Her varlık tek satırdır; miktar değişince Diyar satırı düzenler.
- Vergi hesabı. Mevduat stopajı hariç: o, hesap makinesinde Diyar'ın girdiği oranla hesaplanır.
- Politika ihlali için bildirim. İhlal yalnızca ekranda görünür.

## 3. Veri

Migrasyon `0005_varliklar.sql`:

```sql
CREATE TABLE varliklar (
  id INTEGER PRIMARY KEY,
  tur TEXT NOT NULL,        -- tl | mevduat | altin_gram | altin_ceyrek | doviz | fon | hisse
  ad TEXT NOT NULL,         -- Diyar'ın verdiği ad, ör. "Ziraat vadeli", "Annemin bileziği"
  kod TEXT NOT NULL DEFAULT '',  -- fiyat kodu: GRAM, CEYREK, USDTRY, EURTRY, FON:TTE, BIST:THYAO; tl/mevduat için boş
  miktar REAL NOT NULL,     -- kendi biriminde: TL, gram, adet, dolar
  alis_tarihi TEXT,         -- isteğe bağlı, YYYY-AA-GG
  maliyet_kurus INTEGER,    -- isteğe bağlı, toplam alış maliyeti
  faiz_yillik REAL,         -- yalnız mevduat: yıllık brüt %
  vade_bitis TEXT,          -- yalnız mevduat, isteğe bağlı
  sira INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE politika (id INTEGER PRIMARY KEY, tur TEXT NOT NULL, hedef TEXT NOT NULL DEFAULT '', alt REAL, ust REAL);
-- tur: sinif (hedef = tl|altin|doviz|fon_hisse, alt/ust %), tek (ust %), acil (alt = ay sayısı)
```

**Taşıma.** Mevcut `birikimler` satırları `varliklar` tablosuna `tur='tl'`, `miktar = tutar_kurus/100` olarak kopyalanır. Satırın adı korunur, ama türü altın, döviz ya da fon ise adın sonuna "(TL tutar)" eklenir. Böylece Diyar bu satırları gerçek birimlerine çevirmesi gerektiğini görür. `birikimler` tablosu silinmez, artık okunmaz.

**Sınıflar.** Politika ve dağılım şu dört sınıfa göre hesaplanır:

| Sınıf | Türler |
|---|---|
| TL | tl, mevduat |
| altın | altin_gram, altin_ceyrek |
| döviz | doviz |
| fon ve hisse | fon, hisse |

## 4. Değerleme

Saf modül `src/varlik.js` içindeki `degerle(varliklar, fiyatlar, bugun)` işlevi.

- **`fiyatlar`:** Her kodun durumu `ok` olan en son `piyasa` satırı: `{deger, gun}`.
- **TL karşılığı:**
  - `tl` ve `mevduat`: `miktar × 100` kuruş.
    - Mevduatta bugüne kadar işleyen faiz eklenmez; anapara gösterilir. Faizi Diyar vade bitince miktara ekler.
  - Diğer türler: `round(miktar × fiyat × 100)` kuruş.
- **Fiyat durumu:**
  - Fiyat yoksa satırın değeri `null` olur, etiketi "fiyat yok" olur ve satır toplamlara katılmaz.
  - Fiyat 2 iş gününden eskiyse etiket "eski fiyat (GG.AA)" olur ve değer yine hesaplanır.
- **Satır alanları:** `{id, tur, ad, kod, miktar, birim, fiyat, fiyatGun, deger, durum, sinif, kar, karOran, reelOran}`
  - `kar` = `deger − maliyet`. Maliyet yoksa `null` olur.
  - `reelOran` = `(1 + karOran) / (TÜFE_son / TÜFE_alisAyi) − 1`. Alış tarihi, maliyet ya da TÜFE verisi yoksa `null` olur.
  - TÜFE bilgisi `piyasa_aylik` tablosundan alınır. TÜFE gecikmeli açıklandığı için son TÜFE ayı kullanılır.
- **Toplam:** `{toplam, siniflar: {tl, altin, doviz, fon_hisse}: {tutar, oran}, eksikFiyat}`

**Fiyat toplama.** `/api/izleme-listesi` ucu bugün izleme listesini döndürüyor. Bu uca varlıklardaki fon ve hisse kodları da eklenir (izleme listesiyle birleşimi, tekrarsız). Böylece GitHub işi bu kodların fiyatlarını da toplar. `piyasa.py` dosyası değişmez. Piyasa panosu ise yalnızca izleme listesini göstermeye devam eder.

**Özgürlük hedefi.** Hedefler ekranındaki birikim hesabı bugün `birikimler` toplamı ile merdivende biriken tutardan oluşuyor. `birikimler` toplamının yerini varlıkların bugünkü değeri alır; merdivende biriken tutar olduğu gibi kalır.

## 5. Politika

Saf işlev `politikaKontrol(degerleme, kurallar, aylikGider)` → `[{kural, durum: "uyuyor" | "disinda" | "veri_yok", mevcut, aciklama}]`.

| Kural türü | Ne kontrol edilir | Örnek açıklama |
|---|---|---|
| `sinif` | Sınıfın toplam içindeki payı `alt` ile `ust` arasında mı? | "Altın %52, senin bandın %20–%40." |
| `tek` | Tek bir varlığın payı `ust` sınırını aşıyor mu? Aşan her varlık ayrı bir satırdır. | "Ziraat vadeli %61, senin sınırın %30." |
| `acil` | TL sınıfının toplamı ≥ `alt` × aylık zarf gideri mi? Aylık zarf gideri = aktif zarfların `aylik_kurus` toplamı. | "TL ve mevduat 2,1 aylık gider; senin kuralın en az 3 ay." |

- Toplam değer 0 ise ya da fiyatı eksik bir varlık sonucu değiştirebiliyorsa durum `veri_yok` olur.
- Açıklamalarda "sat", "al", "azalt" gibi yönlendiren kelimeler kullanılmaz. Yalnızca mevcut değer ve Diyar'ın sınırı yazılır.
- Kural yoksa ekranda şu metin görünür: "Henüz kural koymadın. Örnek kural türleri: sınıf bandı, tek varlık sınırı, acil durum fonu."

## 6. Hesap makineleri

Saf işlevler `src/varlik.js` içindedir ve tarayıcıda da çalışır. Ağ isteği yoktur; hesap anında yapılır.

1. **`projeksiyon({baslangic, aylik, ay, getiriYillik, enflasyonYillik})`** → `{nominal, reel, katki}`
   - Aylık bileşik hesaplanır. Her ay önce getiri işler, sonra katkı eklenir; mevcut `ozgurlukSuresi` ile aynı sıra (plan aşamasında karar verildi).
   - `reel` = `nominal / (1 + enflasyon)^(ay/12)`.
   - `ay` 1 ile 600 arasında olmalıdır.
2. **`mevduatHesabi({anapara, faizYillik, gun, stopaj})`** → `{brut, stopajTutar, net, netYillik, reelYillik}`
   - Faiz basittir: `brüt = anapara × faiz × gün / 365`.
   - `reelYillik`, son 12 aylık TÜFE değişimiyle hesaplanır (§8'deki `tufeYillik`). Veri yoksa `null` olur.
3. **`hedefIcinAylik({hedef, baslangic, ay, getiriYillik})`** → aylık tutar.
   - 1. işlevin tersidir: kapalı formüldür, getiri 0 ise doğrusal hesaplanır.
   - Sonuç negatifse 0 döner ve "Mevcut birikim hedefe yetiyor." yazılır.

**Önceden dolu gelen değerler.**
- Enflasyon: son 12 aylık TÜFE değişimi.
- Mevduat faizi: son `MEVDUAT` değeri.
- Stopaj: Diyar'ın en son girdiği değer. Hiç girilmediyse alan boş kalır ve "Güncel stopaj oranını bankandan kontrol et." yazar.

EVDS anahtarı henüz girilmediği için TÜFE ya da mevduat verisi yoksa ilgili alanlar boş kalır. Getiri varsayımı her zaman boş gelir.

## 7. Ekran

Alt çubuktaki "Hedefler" sekmesinin adı "Varlıklar" olur; sekme anahtarı `hedefler` olarak kalır. Sekmedeki kartlar sırasıyla:

1. **Varlıklarım:**
   - Toplam değer ve dört sınıfın payları, ince yatay bir yığın çubukla.
   - Altında varlık satırları: ad, miktar ve birim, TL değeri, kâr-zarar (varsa nominal ve reel).
   - "+ Varlık" düğmesi forma götürür. Satıra dokununca düzenleme formu açılır.
   - Form alanları türe göre değişir:
     - Kod yalnızca fon ve hisse için sorulur. Altın ve döviz için kod türden gelir; döviz için USD ya da EUR seçilir.
     - Faiz ve vade yalnızca mevduat için sorulur.
     - Alış tarihi ve maliyet isteğe bağlıdır.
2. **Politikam:** Kural listesi ve her kuralın durumu (uyuyor ya da dışında). Kurallar "Kuralları düzenle" ile mevcut liste editörü kalıbında düzenlenir.
3. **Özgürlük hedefi:** Mevcut kart; birikim artık varlıklardan gelir.
4. **Hesap makineleri:** Üç küçük form, sonuçlar anında güncellenir. Her sonucun altında "Varsayımlarla yapılmış hesap; tavsiye değil." yazar.

Kurulum sihirbazındaki "Şu anki birikimin" adımı varlık editörünü kullanır.

## 8. Dosyalar

| Dosya | Değişiklik |
|---|---|
| `src/varlik.js` (yeni) | `degerle`, `politikaKontrol`, `projeksiyon`, `mevduatHesabi`, `hedefIcinAylik`, `tufeYillik`. Hepsi saf işlevdir. Doğrulama `core.js` `listeDogrula` içindedir (döngüsel import olmasın diye; plan aşamasında karar verildi). |
| `migrations/0005_varliklar.sql` | Tablolar ve `birikimler` taşıması. |
| `src/core.js` | `LISTE_SUTUNLARI` ile `listeDogrula` içine `varliklar` ve `politika` eklenir. Kod biçimi: fon/hisse için `^[A-Z0-9]{2,12}$`. Kodun önüne `FON:` ya da `BIST:` öneki türden gelir. |
| `src/worker.js` | `veriYukle` varlıkları, politikayı ve son fiyatları okur. `durum` yanıtına `varlik: {satirlar, toplam, politika}` ve `tufeYillik` eklenir. `/api/izleme-listesi` birleşimi. `LISTE_VERI` eklemeleri. |
| `public/app.js`, `index.html` | Varlıklar sekmesi, varlık formu, politika editörü, hesap makineleri. |
| `scripts/build.mjs` | `varlik.js` ve onun kullandığı `piyasa.js` de `public/` altına kopyalanır (`.gitignore`'a eklenir). |
| `tests/varlik.test.js` (yeni), `scripts/duman.mjs` | Testler. |

## 9. Hatalar ve sınırlar

- **Miktar:** 0'dan büyük ve 1e9'dan küçük olmalı. Altın ve dövizde en fazla 3 ondalık, fon ve hissede en fazla 6 ondalık.
- **Kod:** Fon ya da hisse için kod boşsa ya da biçimi yanlışsa "Fon kodu 2–12 harf/rakam olmalı." hatası verilir.
- **Varlık sayısı:** En fazla 50.
- **Fiyat:** Bilinmeyen bir kodun fiyatı ilk sabah işine kadar "fiyat yok" görünür. Ekranda "Fiyat yarın sabah gelir." yazar.
- **Politika rakamları:** `0 ≤ alt ≤ ust ≤ 100`. `acil` kuralında `alt` 0 ile 24 ay arasında olmalı.

## 10. Test

**`tests/varlik.test.js`:**
- `degerle`:
  - her türün TL değeri;
  - fiyat yokken değerin `null` olması ve toplama katılmaması;
  - eski fiyat etiketi;
  - sınıf oranları;
  - nominal ve reel kâr (TÜFE ile).
- `politikaKontrol`:
  - sınıf bandının içi, dışı ve sınır değerleri;
  - tek varlık sınırının aşılması;
  - acil durum fonu ay hesabı;
  - toplam 0 olduğunda `veri_yok`;
  - açıklamalarda yönlendiren kelime olmaması.
- `projeksiyon`: getiri 0 olduğunda doğrusal; bilinen bir bileşik örnek; reel indirgeme.
- `mevduatHesabi`: 32 gün ve 365 gün örnekleri; stopaj.
- `hedefIcinAylik`: `projeksiyon` ile ters işlev olması (yuvarlama payı içinde); mevcut birikim yeterse 0.
- Taşıma: SQL birim testi yoktur; duman testi taşınan satırları kontrol eder.

**Duman testi:**
- Varlık listesi kaydedilir.
- `durum.varlik` toplamı, sahte piyasa verisiyle doğrulanır.
- `/api/izleme-listesi` sonucunda varlıklardaki fon kodu görünür.
- Bir politika kuralı ihlal durumunu gösterir.

## 11. Yayın

1. `0005` migrasyonu uzak veritabanına uygulanır. Bu, taşımayı da yapar.
2. Diogenes yayınlanır.
3. Diyar varlıklarını kendi birimlerine çevirir.
4. Bir sonraki sabah işinde fon ve hisse fiyatlarının geldiği kontrol edilir.

## 12. Uygulama notları (2026-11-29)

Yayında: `0005` uzakta uygulandı. Canlıda `birikimler` içinde tutarı sıfırdan büyük satır yoktu (kurulum tamamlanmamıştı), bu yüzden taşıma 0 → 0 oldu. Diogenes yayınlandı; `/api/durum` ve `/api/izleme-listesi` anahtarsız 401 döndü.

Kararlar:
- TL dışındaki birimlerde "2.500" gibi nokta + 3 haneli değerler reddedilir ve "Ondalık için virgül kullan" hatası verilir. Baştaki 0 binlik ayırıcı sayılmaz ("0.125" → 0,125). TL ve mevduatta nokta binlik ayırıcıdır (inceleme bulgusu).
- En çok 20 farklı fon ya da hisse kodu eklenebilir; sabah fiyat gövdesinin 2000 satır sınırı aşılmasın diye (inceleme bulgusu).
- Hesap makineleri eksi ve yüzde işaretli girdiyi okur (`isaretliOku`). Okunamayan girdi %0 sayılmaz, uyarı gösterilir (inceleme bulgusu).
- Taşımada kısaltılan adın sonundaki boşluk kırpılır (`rtrim`).
- Doğrulama `core.js` içindedir. Projeksiyonda her ay önce getiri işler, sonra katkı eklenir.

Ertelenen küçük bulgular:
- Alış ayı en eski TÜFE ayından önceyse reel kâr boş kalır; bunu sınayan test yok.
- Formda tür değişince gizli alanlar yine gönderilir; sunucu bunları yok sayar.
- Rakamı boş politika kuralı uyarı verilmeden düşer.
