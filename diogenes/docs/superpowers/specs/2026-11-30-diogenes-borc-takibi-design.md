# Diogenes · Borç ve taksit takibi — Tasarım

- Tarih: 2026-11-30
- Durum: taslak, Diyar'ın onayını bekliyor. Yön sohbette onaylandı: "Evet, başla".
- Kapsam: `D:\Claude\diogenes\app` (worker, core, arayüz) ve tek seferlik canlı ayar.
- Üst spec: `2026-11-27-diogenes-finans-asistani-design.md` §3–§4. Aşama 3 spec'i §9 bunu "var olan bir eksik" olarak kapsam dışı bırakmıştı.

## 1. Amaç

Bugün Diogenes'te borçlar yalnızca kayıttır. Taksit ödense de kalan tutar düşmez; taksit bitince "Borç ve taksitler" zarfının aylık tutarı kendiliğinden küçülmez. Ocak'ta iki taksit bitecek ve zarf olması gerekenden 3.506 TL büyük kalacak.

**Başarı ölçütü:**
- Ödeme günü gelen her taksit için bir onay kartı çıkar. Onaylanınca harcama Borç zarfına yazılır, kalan tutar ve kalan taksit düşer.
- Borç zarfının aylık tutarı her ay o ayın taksitlerine ve bağlı aboneliklere eşit olur; Diyar elle düzeltmez.
- Taksit Dazai'ye söylendiğinde iki kez sayılmaz.

## 2. Kararlar

1. **Borca iki alan eklenir:**
   - `gun` (1–31, boş olabilir): ödeme günü.
   - `zarf_id` (boş olabilir): ödemenin düşeceği zarf.
   - Günü boş borç için öneri üretilmez; bugünkü gibi elle izlenir.
2. **Yeni öneri türü `taksit`.**
   - Üretilme koşulları:
     - borcun günü dolu,
     - borçta kalan var: `kalan_taksit > 0`, ya da `kalan_taksit` boş ve `kalan_kurus > 0`,
     - ödeme günü geldi (`planGunu(ay, gun) <= bugün`),
     - ödeme günü başlangıçtan önce değil.
   - Anahtar `taksit:<borc_id>:<ay>`; her ay en çok bir öneri.
   - Tutar: `min(aylik_kurus, kalan_kurus)`. Aylık tutar 0 ise öneri yok.
   - Kart: "BERSHKA taksidi 2.650 ₺ ödendi mi?" Açıklamada kaç taksit kaldığı yazar, örn. "Onaylarsan Borç ve taksitler zarfından düşerim; 0 taksit kalır."
3. **Onay** tek D1 partisidir:
   - harcama yazılır: `istek_id = taksit:<borc_id>:<ay>`, `kaynak='el'`, zarf = borcun zarfı (zarf yoksa ya da pasifse Atanmamış), tarih = ödeme günü;
   - `kalan_kurus = max(0, kalan_kurus − tutar)`;
   - `kalan_taksit` 1 azalır (boşsa boş kalır, en az 0).
   - **Reddet** hiçbir şeyi değiştirmez ("bu ay ödemedim").
   - Borç onaydan önce silindiyse öneri `eskidi` olur.
4. **Otomatik zarf.**
   - Zarfa `otomatik` bayrağı (0/1) eklenir.
   - Otomatik zarfın o ayki aylık tutarı = (bu zarfa bağlı ve o ay "sayılan" borçların aylık tutarları) + (bu zarfa bağlı aktif aboneliklerin tutarları).
   - Bir borç M ayında şu durumlarda sayılır:
     - kalanı varsa (karar 2'deki koşul), ya da
     - M ayında `taksit:<id>:<M>` harcaması varsa.
   - Böylece ay içinde son taksidi ödenen borç o ay sayılmaya devam eder; zarf ay ortasında küçülüp eksiye düşmez.
   - Hesap saf bir fonksiyondur. Değer `zarflar.aylik_kurus`'a yazılarak saklanır, böylece mevcut dağıtım, kalan ve acil fon hesapları değişmeden çalışır.
   - Yazılma anları:
     - her cron çalışmasında, öneriler üretilmeden önce;
     - borç, abonelik ya da zarf listesi kaydedildiğinde;
     - taksit onayından sonra.
   - Otomatik zarfın aylık alanı ayarlarda elle düzenlenemez; yanında "borç ve aboneliklerden hesaplanır" yazar.
5. **Dazai ile çift sayım önlenir.**
   - `POST /api/dazai/harcama` şu durumda yeni harcama yazmaz:
     - etiket `taksit` ya da açıklama bir borcun adını içeriyor (`katla` ile kelime eşleşmesi), ve
     - o ay o borç için bekleyen bir `taksit` önerisi var ve tutarı aynı.
   - Bunun yerine o öneriyi onaylar ve "BERSHKA taksidi ödendi olarak işlendi; 0 taksit kaldı." döner.
   - Öneri henüz üretilmemişse (ödeme gününden önce söylendiyse) harcama normal yazılır. Aynı ay için o borcun önerisi artık üretilmez ve kalan yine düşer: harcama `taksit:<id>:<ay>` istek kimliğiyle yazılır.
   - Eşleşme yoksa bugünkü davranış değişmez.
6. **Göç `0007_borc_takibi.sql`:**
   - `ALTER TABLE borclar ADD COLUMN gun INTEGER`
   - `ALTER TABLE borclar ADD COLUMN zarf_id INTEGER`
   - `ALTER TABLE zarflar ADD COLUMN otomatik INTEGER NOT NULL DEFAULT 0`
7. **Arayüz (Ayarlar ve sihirbaz):**
   - Borçlar formuna "Ödeme günü" ve "Zarf" alanları eklenir. Zarf, aktif zarflardan seçilir; boş = Atanmamış.
   - Zarflar formuna "Borç ve aboneliklerden hesapla" kutusu eklenir.
   - Öneri kartı mevcut kart bileşenini kullanır; yeni ekran yok.
8. **Asistan:** asistanın borç aracı `gun` ve `zarf` alanlarını da gösterir. Yazma yeteneği eklenmez.
9. **Canlı ayar (yayından sonra, tek seferlik SQL):**
   - Ödeme günleri: Kredi kartı 1, Kredi 1, BERSHKA 3, Lefties 3, İkea 8.
   - Beş borcun zarfı "Borç ve taksitler".
   - Bu zarf otomatik olur.
   - Aralık hesabı bugünkü 14.376 TL ile aynı çıkmalı. Ocak'ta kendiliğinden 10.870 TL olur.

## 3. Hata durumları

- **Geçersiz gün:** 1–31 dışı ya da tam sayı olmayan gün → 400 "Gün 1 ile 31 arasında tam sayı olmalı."
- **Bilinmeyen ya da pasif zarf:** borca seçilmişse 400 "Zarf bulunamadı."
- **Aynı taksit iki kez:** aynı ay için iki onay girişimi `UPDATE oneriler … WHERE durum='bekliyor'` ile tek kez işler. Harcama `istek_id` tekil olduğundan ikinci yazım olmaz.
- **Bağlantısız otomatik zarf:** bağlı borç ya da abonelik yoksa aylık tutarı 0 olur. Ayarlarda uyarı: "Bu zarfa bağlı borç ya da abonelik yok."
- **Elle değiştirilen kalan:** kalan_kurus elle düşürülürse sonraki öneri tutarı `min(aylik, kalan)` olur. Kalan 0 ise öneri çıkmaz.

## 4. Test

**`tests/borc.test.js`:**
- `taksitOnerileri`:
  - gün, başlangıç, kalan taksit 0, kalan_taksit boş ama kalan var;
  - kalan aylıktan az (son taksit kısmi);
  - günü boş borç;
  - anahtarın tekilliği.
- `otomatikAylik`:
  - ay içinde son taksidi ödenen borç o ay sayılır, sonraki ay sayılmaz;
  - abonelik ve borç toplamı;
  - pasif abonelik;
  - başka zarfa bağlı borç.
- `uygulaSql` taksit:
  - harcama, kalan ve kalan taksit SQL'i;
  - zarf yoksa Atanmamış;
  - reddet;
  - silinmiş borç → `eskidi`.
- Dazai eşleşmesi:
  - etiket `taksit` + aynı tutar + bekleyen öneri → öneri onayı;
  - farklı tutar → normal harcama;
  - ad eşleşmesi.
- `listeDogrula('borclar')`: gün ve zarf doğrulaması.

**Uçtan uca (yerel, `--test-scheduled`):**
- borç ekle, cron çalıştır, kartı onayla, kalanın düştüğünü ve otomatik zarfın tutarını doğrula;
- Dazai'den "taksit" harcaması gönder, çift kayıt olmadığını doğrula.

## 5. Kapsam dışı

- Faiz, gecikme cezası ve erken kapama hesabı.
- Kredi kartı ekstresi gibi değişken tutarlı ödemeler. Bunlar bugünkü gibi elle düzenlenir.
- Borç bitince merdivendeki Borçsuzluk basamağının kendiliğinden tamamlanması. Bu zaten `borcToplam` ile hesaplanıyor; değişiklik yok.

## 6. Uygulama notları (2026-11-30)

1. **Dazai yeniden denemesi:** taksit olarak işlenen istekler `taksit_istek` tablosunda tutulur (göç 0007). Aynı istek tekrar gelirse "Bu kayıt zaten yapılmış." döner; son taksitte de iki kez yazılmaz.
2. **Otomatik zarf her zaman bugünün ayıyla hesaplanır.** `aylik_kurus` tek değer olduğu için geçen ayın kartı bu ay onaylansa da bu ayın tutarı yazılır.
3. **Ödenmiş taksit, ödenen tutarla sayılır.** Kalan, aylığın tam katı değilse ya da son taksit kısmiyse zarf ay içinde değişmez.
4. **Taksit algılama her girişte çalışır:** Dazai (zarf söylense de), asistan ve uygulamanın harcama ekranı. Yalnızca harcamanın zarfı borcun zarfından farklıysa taksit sayılmaz.
5. **Ayarlar ekranı:** dörtten fazla alanı olan listeler (borçlar) telefonda üç sütunlu kart düzenine geçer ve her alanın üstünde başlık gösterir. Onay kutusunun etiketi "Otomatik"tir.
6. **Ertelenen küçükler:**
   - aynı tutarlı "Kredi" ve "Kredi kartı" borçlarında ad eşleşmesi kısa adı seçebilir;
   - silinen zarfa bağlı borç listesi kaydedilemeyebilir;
   - taksit harcamasının tutarı düzenlenirse borç düzeltilmez.
7. **Düzeltilenler (2026-12-04):**
   - Borç yalnız harcama gerçekten yazıldıysa düşer (`changes()`); kart ve Dazai aynı anda işlese de bir kez.
   - Taksit harcaması silinince borcun kalanı ve kalan taksidi geri artar, Dazai kaydı temizlenir, o ayın kartı yeniden çıkabilir. İkinci silme etkisizdir.
   - Silinen borcun bekleyen kartı kapanır.
