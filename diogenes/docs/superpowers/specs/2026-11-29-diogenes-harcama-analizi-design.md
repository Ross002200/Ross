# Diogenes harcama analizi: tasarım

Tarih: 2026-11-29. Durum: Diyar'ın onayını bekliyor.
Üst tasarım: `2026-11-27-diogenes-finans-asistani-design.md`. Komşu tasarım: `2026-11-28-diogenes-piyasa-ozet-design.md`.

## 1. Amaç

Diyar günlük harcamalarını kendisi giriyor ya da Dazai'ye söylüyor. Bu alt proje dört soruya cevap veriyor. Öncelik sırası Diyar'ın belirlediği sıradır:

1. **Karne (B):** Ay bitince para nereye gitti, plana uydu mu, geçen aya göre nasıl?
2. **Erken uyarı (A):** Ay bitmeden bir zarf erken tükenecek mi?
3. **Hızlı giriş (C):** Harcama girmek tek dokunuşa yaklaşabilir mi? Sesli girişte yanlış duyulan tutar hemen fark edilebilir mi?
4. **Döküm (D):** Küçük, tekrar eden harcamalar nereye birikiyor?

Diogenes hesap yapar, yorum yapmaz. "Kahveyi azalt" gibi bir cümle kurmaz, yalnızca rakamı gösterir.

## 2. Kapsam dışı

- Banka ya da kart ekstresi içe aktarma.
- Zarftan ayrı yeni bir kategori sistemi. Zarflar kategori olarak kullanılır.
- Bütçe önerisi ve hedef değiştirme önerisi.
- Grafik kütüphanesi. Görseller mevcut SVG çizgi ve çubuk yaklaşımıyla yapılır.

## 3. Veri

Yeni tablo yok. Hesapların hepsi mevcut tablolardan türetilir:

| Tablo | Kullanılan alanlar |
|---|---|
| `harcamalar` | `tutar_kurus`, `aciklama`, `zarf_id`, `tarih`, `kaynak` |
| `dagitimlar`, `aktarimlar` | Planlanan tutar ve birikime giden tutar |
| `gelirler` | Gelir |
| `zarflar` | `aylik_kurus` |

Uyarıların ayda bir kez gitmesi için `0004_harcama.sql` tek bir tablo ekler:

```sql
CREATE TABLE uyarilar (anahtar TEXT PRIMARY KEY, tarih TEXT NOT NULL);
```

Örnek anahtarlar: `hiz:2026-11:3`, `bitti:2026-11:3`, `karne:2026-11`.

## 4. Karne (B)

Saf işlev `karneHesapla(veri, ay, bugun)`, yeni dosya `src/harcama.js`. Dönen değer:

- **zarflar[]:** `{id, ad, plan, harcanan, fark, oncekiAy, ort3, degisim}`
  - `plan`, o ayın `konan` değeridir. Dağıtım yoksa `aylik_kurus` kullanılır.
  - `fark` = `plan − harcanan`. Eksiyse zarf aşılmıştır.
  - `oncekiAy`, önceki ayın harcamasıdır.
  - `ort3`, önceki 3 ayın ortalamasıdır. Yalnızca verisi olan aylar sayılır, hiç veri yoksa `null` olur.
  - `degisim` = `harcanan / oncekiAy − 1`. `oncekiAy` 0 ise `null` olur.
- **toplam:** `{gelir, harcanan, birikime, tasarrufOrani}`
  - `birikime`, o ay merdivene yapılan aktarımlardır.
  - `tasarrufOrani` = `(gelir − harcanan) / gelir`. Gelir 0 ise `null` olur.
- **kapandi:** `ay < bugünün ayı`. Kapanmamış ay ekranda "şimdiye kadar" etiketiyle gösterilir.
- **atanmamis:** Zarfsız harcamaların toplamı. Zarf listesinde "Zarfsız" satırı olarak çıkar.

Pasif zarflar o ay harcama aldıysa listede yer alır ve "(kapalı)" etiketi taşır.

**Ekran.** Yeni "Karne" sekmesi. Üstte ay seçici bulunur, varsayılan olarak bu ay seçilidir. Ay seçicide yalnızca ilk harcamadan bugüne kadar olan aylar listelenir. Sekmenin içeriği sırasıyla:

1. Üç rakamlık özet: gelir, harcanan, tasarruf oranı.
2. Zarf tablosu: plan, harcanan, fark, geçen aya göre değişim. Aşılan zarf kırmızı gösterilir.
3. Döküm bölümü (bkz. §7).

**API.** `GET /api/karne?ay=YYYY-AA` oturum ister. Ay biçimi geçersizse ya da ay gelecekteyse 400 döner.

**Bildirim.** Ayın 1'inde 05:00 UTC'de çalışan mevcut zamanlanmış görev, önceki ayın karnesi için tek bir bildirim gönderir. Metin: "Kasım karnesi hazır. Ayrıntı Diogenes'te." Bildirimde tutar ya da zarf adı yer almaz, çünkü bildirim servisinin `/son` ucu herkese açıktır. `uyarilar` tablosundaki `karne:AY` anahtarı tekrar gönderimi önler. Bildirime dokununca `/?sekme=karne` açılır.

## 5. Erken uyarı (A)

Mevcut `harcamaHizi(z, bugun)` işlevi kullanılır ve yeri `piyasa.js`'ten `harcama.js`'e taşınır. Hesap şudur: ortalama günlük harcama = harcanan / ayın kaçıncı günü olduğu. Zarf bu hızla ay sonundan önce bitecekse uyarı gerekir. Ayın ilk 3 gününde ya da hiç harcama yokken `null` döner.

**Tetik.** Bir harcama kaydedildiği an kontrol yapılır. Bu, el ile girilen harcamayı, düzenlemeyi, Dazai ile girilen harcamayı ve zarf atamasını kapsar.

- Zarf hızlı gidiyorsa ve o ay o zarf için `hiz:AY:ZARF` anahtarı yoksa bildirim gider: "Bir zarfın hızı yüksek. Ayrıntı Diogenes'te."
- Zarfın kalanı 0 ya da altına düştüyse ve `bitti:AY:ZARF` anahtarı yoksa bildirim gider: "Bir zarf bitti. Ayrıntı Diogenes'te."

Bildirim isteği harcama kaydını bekletmez (`ctx.waitUntil`). Bildirim gönderilemezse harcama yine kaydedilir.

**Ekranda.** Zarflar ekranında hızlı giden zarfın kartında kırmızı bir satır görünür: "bu hızla ayın 22'sinde biter".

**Gönderim.** Diogenes Worker, `BILDIRIM` servis bağlantısı üzerinden `/gonder` ucunu çağırır. Bunun için yeni bir gizli değer gerekir: `BILDIRIM_TOKEN`.

Bu değer bildirim servisindeki `GONDER_TOKEN` ile aynı olmalıdır. Mevcut değer okunamadığı için anahtar yenilenir: yeni bir değer üretilir ve üç yere birden yazılır:

1. Bildirim Worker'ında `GONDER_TOKEN`.
2. Diogenes Worker'ında `BILDIRIM_TOKEN`.
3. GitHub'da `DIOGENES_PUSH_TOKEN`.

Değer ekrana yazılmaz.

**Aynı metin tekrar ederse.** Bildirim servisi aynı başlık ve metni belli bir süre (`TEKRAR_SN`) içinde ikinci kez göndermez. Bu yüzden iki farklı zarfın uyarısı kısa aralıkla gelirse ikincisi düşer. Bu davranış kabul edilmiştir; ayrıntı zaten Diogenes ekranında görünür.

## 6. Hızlı giriş (C)

**Sık harcama düğmeleri.** Harcama formunun üstünde en fazla 6 düğme bulunur. Saf işlev `sikHarcamalar(harcamalar, bugun)` son 60 günü tarar.

- Gruplama anahtarı `normalAd(aciklama)` sonucudur (bkz. §7).
- Bir grup en az 2 kez tekrar ettiyse listeye girer.
- Sıralama sıklığa göre, eşitlikte son tarihe göredir.
- Dönen alanlar: `{aciklama, zarf_id, tutar}`. Açıklama ve tutar grubun son kaydından gelir.

Düğmeye dokununca form dolar. Kaydetme Diyar'ın dokunuşuyla olur.

**Zarf tahmini.** Açıklama alanından çıkıldığında (ya da 300 ms yazma durunca), zarf alanı Diyar tarafından elle değiştirilmemişse doldurulur. Kaynaklar sırasıyla:

1. `zarf_eslemeleri` tablosu (Dazai'nin öğrendiği eşleşmeler).
2. Son 60 günde aynı `normalAd` ile en çok kullanılan zarf.

Bu bilgi `durum` yanıtına `sik` ve `esleme` alanları olarak eklenir. Ek istek gerekmez.

**Dazai'de teyit.** `/api/dazai/harcama` yanıtındaki mesaj tutarı, zarfı ve kalanı zaten söylüyor. Örnek: "50,00 ₺ Market Yemek zarfına yazıldı. Yemek kalan 1.240,00 ₺." Kod değişmez; duman testi bu mesajı sabitler. Aurelius tarafında değişiklik yok.

## 7. Döküm (D)

**`normalAd(aciklama)`** şu adımları uygular:

1. Kesme işaretinden sonrasını atar ("Migros'tan" → "Migros").
2. Dazai'nin `katla` işleviyle Türkçe küçük harfe ve ASCII'ye çevirir.
3. Harf dışındaki karakterleri atar.
4. İlk kelimeyi alır.

Örnekler: "Migros market" → "migros"; "Kahve 2" → "kahve"; "2 Simit" → "simit".

Ek atma yapılmaz (plan aşamasında karar verildi). Kural tabanlı ek atma kökü de bozuyordu ("kahve" → "kahv", "kahveye" → "kahvey"). Özel adlardaki ekler zaten kesme işaretiyle ayrılıyor.

**`dokum(harcamalar, ay, zarfId?)`** şunu döner:

- **gruplar[]:** `{ad, adet, toplam, zarf_id}`. `ad` grubun en sık geçen orijinal yazımıdır. Liste toplama göre büyükten küçüğe sıralanır.
- **kucukler[]:** Tek harcama tutarı en fazla 200 ₺ olan ve o ay 4 kezden fazla tekrar eden gruplar. Her biri `{ad, adet, toplam, yillik}` içerir.
  - `yillik` = `toplam × 12`. Ay kapanmadıysa önce ayın tamamına ölçeklenir: `toplam / geçen gün × ayın gün sayısı × 12`.

**Ekranda.** Karne sekmesinin altında "Nereye gitti?" bölümü bulunur ve zarf seçiciyle daraltılabilir. Küçük harcamalar ayrı bir kutuda gösterilir: "Kahve: 14 kez, 980 ₺, yılda yaklaşık 11.800 ₺".

## 8. Dosyalar

| Dosya | Değişiklik |
|---|---|
| `src/harcama.js` (yeni) | `karneHesapla`, `harcamaHizi` (taşınır), `normalAd`, `dokum`, `sikHarcamalar`, `zarfTahmini`, `uyariKontrol`. Hepsi saf işlevdir. |
| `src/piyasa.js` | `harcamaHizi` buradan `harcama.js`'e import edilir. |
| `src/worker.js` | `GET /api/karne`; harcama yazımından sonra `uyariKontrol` ve bildirim; aylık karne bildirimi; `durum` yanıtına `sik` ve `esleme`. |
| `migrations/0004_harcama.sql` | `uyarilar` tablosu. |
| `public/app.js`, `index.html` | Karne sekmesi, döküm, hız satırı, sık harcama düğmeleri, zarf tahmini. |
| `public/sw.js` | Önbellek sürümü v3. Bildirime dokununca açılan sekme etikete göre seçilir: `karne` → Karne, `uyari` → Zarflar, diğerleri → Piyasa. |
| `scripts/build.mjs` | `dazai.js` ve `harcama.js` da `public/` altına kopyalanır (form içinde zarf tahmini ve hız satırı için). |
| `tests/harcama.test.js` (yeni), `scripts/duman.mjs` | Testler. |

## 9. Hatalar ve sınırlar

- **Bildirim hatası:** Bildirim servisi yanıt vermezse harcama kaydı başarılı sayılır. Hata yalnızca `console.error` ile kaydedilir. `uyarilar` anahtarı bildirim gerçekten gönderildikten sonra yazılır, böylece bir sonraki harcamada yeniden denenir.
- **Karne isteği:** Mevcut `veriYukle` bütün tabloları okur. Tek kullanıcı olduğu için bu yeterli. Ay seçicide en fazla son 13 ay listelenir.
- **Hiç veri yoksa:** Karne ekranında "Bu ay için veri yok." yazar.
- **Para birimi:** Tüm tutarlar kuruş cinsinden tam sayıdır. Oranlar yalnızca gösterim sırasında yuvarlanır.

## 10. Test

**`tests/harcama.test.js`:**
- `karneHesapla`:
  - plan, fark, önceki ay ve 3 ay ortalaması;
  - pasif zarf;
  - zarfsız harcamalar;
  - gelir 0 olduğunda tasarruf oranının `null` olması;
  - kapanmamış ay.
- `normalAd`:
  - Türkçe I/İ;
  - kesme işareti;
  - ekler;
  - kısa kelime korunur.
- `dokum`:
  - gruplama;
  - küçük harcama eşikleri (200 ₺ ve 4 tekrar, sınır değerleri dahil);
  - kapanmamış ayın yıllığa ölçeklenmesi.
- `sikHarcamalar`: 60 gün sınırı, en az 2 tekrar, en fazla 6 düğme, sıralama.
- `uyariKontrol`:
  - ilk 3 gün sessiz kalır;
  - aynı ay ve aynı zarf için ikinci uyarı gitmez;
  - zarf bittiğinde ayrı uyarı gider.

**Duman testi:**
- `GET /api/karne` için 200 ve 400 durumları.
- Harcama sonrası bildirim çağrısı. Yerelde `BILDIRIM` bağlantısı olmadığı için bildirim gönderilemez; harcama yine 200 dönmelidir.
- `durum` yanıtında `sik` alanının bulunması.

## 11. Yayın

1. `0004` migrasyonu uzak veritabanına uygulanır.
2. Token yenilenir (§5).
3. Diogenes ve bildirim Worker'ları yayınlanır.
4. Önbellek v3 olduğu için PWA'nın bir kez yenilenmesi yeterlidir.

## 12. Uygulama notları (2026-11-29)

Yayında: migrasyon 0004 uzakta uygulandı, bildirim anahtarı yenilendi (bildirim servisi `GONDER_TOKEN`, Diogenes `BILDIRIM_TOKEN`, GitHub `DIOGENES_PUSH_TOKEN`), Diogenes yayınlandı. Doğrulama: `/api/karne` oturumsuz 401; piyasa işi yeni anahtarla `bildirim: abone 2`.

Kararlar:
- Uyarılar yalnız bu ay içine para konmuş zarfta (`konan > 0`) çalışır; dağıtımdan önceki harcama ayın uyarı hakkını harcamaz (inceleme bulgusu).
- Kapanmamış ayın ilk 6 gününde küçük harcamaların yıllık karşılığı gösterilmez (`yillik: null`); ölçek ×360'a kadar çıkıyordu.
- Karne ay seçicisi `aylar` listesinin uçlarında durur.
- `normalAd` ek atmaz; yalnız kesme işareti, katlama, ilk kelime.
- `public/dazai.js` ve `public/harcama.js` derleme kopyasıdır, git'te yok sayılır.

Ertelenen küçük bulgular:
- Bildirim servisi aynı metni 20 saat düşürür; aynı gün ikinci zarfın uyarısı gitmez ama anahtarı yazılır.
- Karne bildirimi yalnız ayın 1'inde denenir; o gün başarısızsa tekrarlanmaz; verisiz ay için de gider.
- Sık harcama düğmesinin zarfı pasif ya da boşsa ve tahmin yoksa önceki zarf seçili kalır.
- `/api/karne?zarf=abc` 400 yerine boş döküm döner.
- Test boşlukları: `normalAd` ek/kısa kelime, 60 gün sınırı, geçmiş ay için uyarı gitmemesi (worker).
