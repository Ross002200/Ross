# Diogenes · Yatırım planım — Tasarım

- Tarih: 2026-12-01
- Durum: uygulandı ve yayında (2026-12-03).
- Kapsam: `D:\Claude\diogenes\app`.
- Komşu tasarım: `2026-11-29-diogenes-varliklar-design.md` (varlıklar, politika).

## 1. Amaç

Ay kapanışında yatırım basamağına düşen para, Diyar'ın kendi girdiği paylara göre TL'ye bölünür, alım yapılana kadar takip edilir ve alınca Varlıklar'a geçer.

**Başarı ölçütü:**
- Paylar girildikten sonra basamağa düşen her kuruş ya "bekleyen" ya "paylaşılmamış" olarak görünür.
- "Aldım" denince para basamaktan çıkar, varlığa girer; hiçbir anda iki yerde birden sayılmaz.
- Payları kurallı ve tek yönlü bir hesap belirler; Diogenes pay önermez.

**Sınır (SPK).** Pay listesi boş gelir. Hazır dağılım, örnek yüzde, "al/sat" yönlendirmesi, fiyat ya da zamanlama yorumu yoktur.

## 2. Kavramlar

- **Yatırım basamağı:** planın para kaynağı olan hedef merdiveni basamağı. Diyar plan kartında seçer; seçim `ayarlar.yatirim_basamak` içinde basamak kimliği olarak tutulur. Merdiven sırası değişmez.
- **Havuz:** basamağın `biriken_kurus` değeri.
- **Bekleyen:** bir paya ayrılmış, henüz alınmamış tutar.
- **Paylaşılmamış:** `max(0, havuz − bekleyenler toplamı)`.

## 3. Veri

Migrasyon `0008_yatirim_plani.sql`:

```sql
CREATE TABLE yatirim_pay (id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT NOT NULL, tur TEXT NOT NULL, kod TEXT NOT NULL DEFAULT '',
  oran REAL NOT NULL, bekleyen_kurus INTEGER NOT NULL DEFAULT 0, sira INTEGER NOT NULL DEFAULT 0);
CREATE TABLE yatirim_alim (istek_id TEXT PRIMARY KEY, pay_id INTEGER NOT NULL, varlik_id INTEGER, tutar_kurus INTEGER NOT NULL,
  dusulen_kurus INTEGER NOT NULL, miktar REAL NOT NULL, tarih TEXT NOT NULL);
ALTER TABLE merdiven ADD COLUMN alinan_kurus INTEGER NOT NULL DEFAULT 0;
```

`bekleyen_kurus` ve `alinan_kurus` liste kaydıyla yazılmaz.

## 4. Davranış

1. **Paylar.** Alanlar: ad, tür (varlık türleriyle aynı), kod (varlık kod kuralları), oran.
   - Oran 0'dan büyük, en çok 2 ondalık. Liste boş olabilir; doluysa toplam tam %100 olmalı. En çok 20 pay.
   - Bekleyeni olan pay silinemez, türü ya da kodu değiştirilemez: "Önce bekleyen tutarı iptal et."
   - Fon ve hisse paylarının kodları `/api/izleme-listesi` birleşimine eklenir. Fiyat gövdesi sınırı için varlıklar ve payların birlikte en çok 20 farklı fon/hisse kodu olabilir.
2. **Paylaştırma kartı.** Sabah zamanlayıcısı, şu koşullarda `tur='yatirim'` öneri üretir: basamak seçili ve duruyor, pay listesi dolu, paylaşılmamış > 0, bekleyen başka `yatirim` önerisi yok.
   - Anahtar `yatirim:<ay>:<paylaşılmamış tutar>`. Reddedilen tutar aynı ay yeniden sorulmaz; tutar ya da ay değişirse sorulur.
   - Kart güncel veriden hesaplanır: "X ₺ planına göre bölünsün mü?" ve satır satır TL.
   - Bölme: her pay `floor(tutar × oran / 100)`; artan kuruşlar en büyük orana (eşitlikte sıradaki ilk paya).
   - Onay: payların `bekleyen_kurus` değeri artar. Paylaşılmamış 0 ise ya da pay yoksa öneri `eskidi` olur.
   - Ret: para paylaşılmamış kalır.
3. **Aldım.** `POST /api/yatirim/alim` `{istek_id, pay_id, tutar, miktar, tarih, varlik_id|null}`.
   - Diyar mevcut bir varlığı (aynı tür ve kod) ya da "Yeni varlık"ı seçer. Mevduat her zaman yeni satırdır. TL ve mevduatta miktar ödenen tutardır, ayrıca sorulmaz.
   - `dusulen = min(tutar, bekleyen)`.
   - Tek D1 partisi: alım satırı eklenir; payın bekleyeni ve basamağın birikeni `dusulen` kadar düşer (en az 0); basamağın `alinan_kurus` değeri `dusulen` kadar artar; varlık eklenir ya da güncellenir.
   - Var olan varlıkta miktar artar. Maliyet kayıtlıysa ödenen tutar eklenir, boşsa boş kalır. Alış tarihi değişmez. Yeni varlıkta maliyet = ödenen tutar, alış tarihi = tarih.
   - Aynı `istek_id` ikinci kez gelirse hiçbir şey yazılmaz, "Bu kayıt zaten yapılmış." döner.
   - Kısmi alımda kalan bekler. Alım bir harcama değildir; zarflara dokunmaz.
4. **Bekleyeni iptal et.** `POST /api/yatirim/iptal` `{pay_id}`: payın bekleyeni 0 olur, para paylaşılmamışa döner. Para kaybolmaz.
5. **Pay değişikliği** yalnızca sonraki paylaştırmaları etkiler.
6. **Basamağın hedefi.** Basamak hedefi varsa tamamlanma ve kalan yer `biriken + alinan` üzerinden hesaplanır (`merdivenDurumu`, `merdivenDagit`). Böylece alım yapmak tamamlanan hedefi geri açmaz. `alinan_kurus` 0 olan basamaklarda davranış değişmez.
7. **Hatırlatma.** Ayın 5'inden itibaren sabah zamanlayıcısında bekleyen toplamı 0'dan büyükse ayda bir bildirim: "Yatırım planında bekleyen X ₺ var." Anahtar `yatirim:<ay>`, `uyarilar` tablosunda. Bildirim gönderilemezse anahtar yazılmaz, ertesi sabah yeniden denenir.
8. **Asistan.** `varliklar` aracı payları, bekleyenleri ve paylaşılmamışı okur. Yazma yeteneği eklenmez.

## 5. Ekran

Varlıklar sekmesinde "Politikam" kartının altında **Yatırım planım** kartı:
- Pay yoksa: "Henüz pay girmedin. Payları sen belirlersin; Diogenes yalnız hesaplar."
- Basamak seçilmemişse basamak seçimi.
- Önünde tamamlanmamış basamak varsa ve havuz 0 ise: "Plan henüz başlamadı. Önündeki basamak: <ad>, kalan X ₺."
- Paylar: ad, oran, bekleyen tutar; bekleyen varsa "Aldım" ve "İptal et".
- "Aldım" formunda ödenen tutar bekleyenle dolu gelir; miktar boştur.
- Altta paylaşılmamış tutar ve "Payları düzenle" (mevcut liste editörü).

Finansal özgürlük birikimi bugünkü gibi varlıklar + merdiven birikenidir; `alinan_kurus` eklenmez.

## 6. Dosyalar

| Dosya | Değişiklik |
|---|---|
| `src/yatirim.js` (yeni) | Saf: `paylasilmamis`, `bol`, `yatirimOnerisi`, `alimSql`, `planBasladiMi`. |
| `migrations/0008_yatirim_plani.sql` | §3. |
| `src/core.js` | `yatirim_pay` doğrulaması, `merdivenDurumu`/`merdivenDagit`, `uygulaSql` ve `oneriGorunum` `yatirim` dalları. |
| `src/worker.js` | Veri yükleme, uçlar, zamanlayıcı, hatırlatma, izleme birleşimi, asistan. |
| `public/app.js`, `index.html`, `sw.js` | Kart, form, önbellek sürümü. |
| `scripts/build.mjs` | Tarayıcı `yatirim.js`'i kullanırsa kopyalama. |
| `tests/yatirim.test.js` (yeni) | §8. |

## 7. Hata durumları

- **Basamak silinmiş:** öneri üretilmez, alım 400 "Yatırım basamağını seç." Bekleyenler görünür kalır.
- **Basamak değiştirme:** bekleyen toplamı 0 değilse reddedilir.
- **Biriken elle düşürülmüş:** bekleyen toplamı havuzdan büyükse kartta "Bekleyenler basamaktaki paradan fazla" uyarısı; birikeni eksiye düşüren işlem yapılmaz.
- **Bilinmeyen ya da türü uymayan varlık / pay:** 400.
- **Tutar 0, gelecek tarih, geçersiz miktar:** mevcut doğrulama hataları.

## 8. Test

`tests/yatirim.test.js` (uydurma verilerle; depo herkese açık):
- `bol`: toplam korunur, yuvarlama en büyük paya, eşit paylar, tek pay, 1 kuruş.
- Paylar: toplam 99,99 ret; 100 kabul; boş liste kabul; bekleyeni olan payın silinmesi ve türünün değişmesi ret.
- Öneri: basamak yok, pay yok, paylaşılmamış 0, bekleyen öneri var, reddedilen tutar, yeni ay.
- Onay: yalnız paylaşılmamış bölünür; eski bekleyen değişmez; `eskidi`.
- Alım: tam, kısmi, fazla ödeme, aynı `istek_id`, yeni ve mevcut varlık, boş maliyet, iki pay.
- Merdiven: hedefli basamakta alımdan sonra tamam kalır; `alinan_kurus` 0 iken eski sonuçlar aynı.
- Metinlerde yönlendiren kelime yok.

**Uçtan uca (yerel):** pay gir → basamağa para → zamanlayıcı → onayla → kısmi al → varlık + biriken toplamının sabit kaldığını doğrula → aynı isteği tekrarla → iptal et. Arayüz 375 px'te denenir.

## 9. Kapsam dışı

Pay önerisi, getiri tahmini, yeniden dengeleme, otomatik alım-satım, satış kaydı, alımı geri alma (Diyar varlığı ve basamağı elle düzeltir), BES, kripto, eurobond, Dazai'den alım kaydı.

## 10. Yayın

Diyar'ın onayıyla: `0008` uzak veritabanına, deploy, 401 kontrolü, commit ve push. Paylar canlıya Diyar tarafından girilir.

## 11. Uygulama notları (2026-12-02)

1. **Alım korumaları SQL içindedir.** Havuz, bekleyen, basamak ya da varlık uymuyorsa parti bütünüyle geri alınır; yarışta da aynı istek iki kez yazılmaz.
2. **Yalnız reddedilen güncel tutar susturulur.** Onaylanan tutar, iptal ya da yeni kapanışla yeniden oluşursa aynı ay sorulur.
3. **Eski sekme koruması.** Listeler ekranın bildiği kimlikleri (`bilinen`), merdiven `eski_biriken`, varlıklar `eski_miktar` gönderir; değiştiyse kayıt reddedilir.
4. **Miktar yuvarlanır** (türün ondalığına); kayan nokta artığı varlık kaydını kilitlemez.
5. **Pay kimliği yeniden kullanılmaz** (AUTOINCREMENT).
6. **Ertelenen küçük:** öneri `eskidi` olduğunda genel mesaj "yenilendi" der, kart ancak sonraki sabah çıkar.
