# Diogenes yazılı asistan: tasarım

Tarih: 2026-11-29. Durum: Diyar'ın onayını bekliyor.
Üst tasarım: `2026-11-27-diogenes-finans-asistani-design.md`. Bu asistan, komşu tasarımlarda kurulan verileri (zarflar, karne, varlıklar, piyasa) okur.

## 1. Amaç

Diyar Diogenes'e Türkçe yazarak soru sorar ve kendi verisine dayanan bir cevap alır. Örnek sorular: "Bu ay markete ne kadar harcadım?", "Altınım ne durumda?", "Geçen aya göre neredeyim?". İsterse işlem de yaptırır, örneğin "Migros'a 450 lira yaz". Her işlem kaydedilmeden önce Diyar'ın onayını bekler.

Sesli kullanım bu tasarımın kapsamında değil; sesli taraf Dazai'de (Aurelius) kalır.

## 2. Sınırlar

- **Tavsiye yok (SPK).** Asistan kişiye özel "al", "sat", "şu oranda tut", "şuraya yatır" demez. Genel kavramları anlatabilir (fon nedir, mevduat stopajı nasıl işler) ve Diyar'ın kendi rakamlarını gösterebilir. Diyar'ın kendi koyduğu politika kurallarını hatırlatabilir. Tavsiye istendiğinde bunu nazikçe söyler ve hesap makinelerine yönlendirir.
- **Uydurma yok.** Rakamlar yalnızca araçlardan gelir. Araç cevap vermiyorsa ya da veri yoksa asistan "bilmiyorum" ya da "verisi yok" der.
- **Onaysız değişiklik yok.** Asistan yazma araçlarıyla yalnızca taslak oluşturur; kaydı Diyar'ın dokunuşu yapar. Silme, zarf ya da liste değiştirme, politika değiştirme yetkisi yoktur.
- **Gizlilik.** Soru ve araç sonuçları cevap üretmek için Anthropic API'ye gider. Bildirim servisine ya da başka bir yere gitmez. Sohbet metni GitHub kayıtlarına yazılmaz.
- **Maliyet.** Günde en çok 50 soru sorulabilir. Tek bir soruda en çok 6 araç turu yapılır.

## 3. Mimari

Asistan, Diogenes Worker içinde Anthropic Messages API ile çalışır. Araç döngüsü (tool use) Worker'da elle yazılır; araçlar D1 üzerinde mevcut saf işlevleri çağırır.

Neden Managed Agents değil: araçlar D1'e ve Worker'daki işlevlere bağlı, tek kullanıcı var, kısa soru-cevaplar yapılıyor. Kardeş proje Aurelius da aynı yolu (Messages API) kullanıyor.

- **Model:** `claude-opus-5-5`, `output_config.effort: "low"`. Düşünme açık kalır; Opus 5.5'te kapatılamaz. Gerekirse effort sonradan ayarlanır.
- **Yedek model:** Sunucu tarafı yedek açıktır (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). `stop_reason` her durumda kontrol edilir; `refusal` gelirse kullanıcıya kısa bir açıklama gösterilir.
- **İstemci:** Resmî `@anthropic-ai/sdk` paketi kullanılır. Bu yeni bir paket bağımlılığıdır ve kurulumu için Diyar'ın onayı gerekir. Anahtar Worker gizli değeri `ANTHROPIC_API_KEY` olarak tutulur; Diyar `wrangler secret put` ile kendisi girer.
- **Önbellek:** Sistem metni ve araç tanımları sabittir. Bunlara `cache_control` konur; değişken bilgiler (bugünün tarihi gibi) kullanıcı mesajında gönderilir.
- **Araç girdileri:** Her araç girdisi şemaya göre sunucuda doğrulanır. Araçlarda `strict: true` kullanılır.

## 4. Araçlar

### Okuma araçları

Bu araçlar hemen çalışır ve sonucu JSON olarak döndürür. Tutarlar kuruş cinsinden ve ayrıca "1.250 ₺" biçiminde yazıyla verilir.

| Araç | Girdi | Döndürdüğü |
|---|---|---|
| `zarf_durumu` | `ay?` | Zarflar (konan, harcanan, kalan, hız tahmini), atanmamış para, bekleyen öneriler |
| `harcamalari_bul` | `ay?`, `zarf?`, `arama?`, `en_cok?` (varsayılan 50) | Harcama satırları, toplam, adet |
| `karne` | `ay` | `karneHesapla` ve `dokum` sonucu |
| `varliklar` | — | `degerle` sonucu ve politika kontrolü |
| `piyasa` | — | Pano kartları (son değer, değişim, 1, 3 ve 12 aylık değişim) ve reel getiri karnesi |
| `plan_bilgisi` | — | Gelir planı, abonelikler, borçlar, hedef merdiveni, özgürlük hesabı girdileri |

### Yazma araçları (taslak)

Bu araçlar kayıt yapmaz. `asistan_taslak` tablosuna bir taslak yazar ve modele `{taslak_id, ozet}` döndürür. Model kullanıcıya onay kartının çıktığını söyler.

| Araç | Girdi |
|---|---|
| `harcama_taslagi` | `tutar`, `aciklama`, `zarf?`, `tarih?` |
| `gelir_taslagi` | `tutar`, `aciklama`, `tarih?` |
| `oneri_karari_taslagi` | `oneri_id`, `karar` (`onayla` ya da `reddet`) |

**Taslağın çözümlenmesi ve doğrulanması.**
- Zarf adı `zarfAdiCoz` ile çözülür. Zarf verilmemişse `zarfBul` (Dazai eşlemeleri) ve `zarfTahmini` ile tahmin edilir.
- Tutar ve tarih, mevcut `harcamaDogrula` ve `gelirDogrula` ile taslak anında doğrulanır. Geçersizse araç hata döndürür ve model bunu kullanıcıya söyler.

**Onay ve vazgeçme.**
- Diyar karttaki **Onayla** düğmesine basınca `POST /api/asistan/onayla {taslak_id}` çağrılır. Bu uç mevcut `harcamaEkle`, `gelirEkle` ya da `oneriKarar` işlevini çağırır.
- Harcamanın `istek_id` değeri `asistan:<taslak_id>` olur. Böylece aynı taslak iki kez kaydedilemez.
- Sonuç sohbete bir sistem notu olarak eklenir, örneğin "Diyar onayladı: Market zarfına 450 ₺ yazıldı."
- **Vazgeç** düğmesi taslağın durumunu `vazgecildi` yapar.
- 24 saatten eski taslaklar onaylanamaz.

## 5. Veri

Migrasyon `0006_asistan.sql`:

```sql
CREATE TABLE asistan_mesaj (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, rol TEXT NOT NULL, icerik_json TEXT NOT NULL, olusturma TEXT NOT NULL);
CREATE INDEX asistan_mesaj_sohbet ON asistan_mesaj(sohbet, id);
CREATE TABLE asistan_taslak (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, tur TEXT NOT NULL, detay_json TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor', olusturma TEXT NOT NULL, sonuc TEXT);
CREATE TABLE asistan_kullanim (gun TEXT PRIMARY KEY, soru INTEGER NOT NULL DEFAULT 0, girdi_token INTEGER NOT NULL DEFAULT 0, cikti_token INTEGER NOT NULL DEFAULT 0);
```

**Mesajların saklanması.**
- `asistan_mesaj`, API'ye giden konuşmayı tam olarak saklar: kullanıcı metni, asistanın `content` blokları (düşünme ve araç çağrısı blokları dahil, değiştirilmeden) ve araç sonuçları. Sonraki istekte geçmiş aynen geri gönderilir; Opus 5.5'in korunan düşünme blokları bu yüzden bozulmaz.
- Sohbetin kimliği `sohbet` alanıdır. "Yeni sohbet" yeni bir kimlik üretir. Ekran yalnızca son sohbeti gösterir.
- Bir sohbette en çok 40 kullanıcı ve asistan turu tutulur. Sınıra gelince "Yeni sohbet başlat" uyarısı çıkar; geçmiş silinmez, kırpılmaz.
- 90 günden eski sohbetler günlük zamanlayıcıda silinir.

## 6. Uçlar

Hepsi oturum gerektirir ve aynı kaynaktan (same-origin) gelmelidir.

| Uç | Ne yapar |
|---|---|
| `POST /api/asistan` | Gövde: `{sohbet?, mesaj}`. Mesaj en çok 1.000 karakter. Araç döngüsü sunucuda tamamlanır. Dönen: `{sohbet, cevap, taslaklar: [{id, tur, ozet}], kalan_soru}` |
| `GET /api/asistan?sohbet=` | Ekran için sohbet geçmişi: yalnızca kullanıcı ve asistan metinleri ile taslak kartları |
| `POST /api/asistan/onayla` | `{taslak_id}` |
| `POST /api/asistan/vazgec` | `{taslak_id}` |

**Günlük sınır.** `asistan_kullanim` tablosunda o günün sayacı 50'ye ulaştıysa uç 429 döndürür: "Bugünlük soru sınırı doldu (50)."

**Hata durumları.**
- API anahtarı yoksa uç 503 döndürür: "Asistanın Claude bağlantısı henüz kurulmadı."
- Ağ ya da API hatasında kullanıcıya "Asistan şu an cevap veremedi, birazdan tekrar dene." gösterilir. O tur kaydedilmez.

## 7. Sistem metni (özü)

Sistem metni Türkçe ve kısadır. Asistanın kim olduğunu tanımlar: Diogenes, Diyar'ın kişisel bütçe ve piyasa asistanı. Kuralları:

- Rakam yalnızca araç sonucundan gelir; tahmin edilen rakam açıkça "tahmin" diye belirtilir.
- Kişiye özel yatırım tavsiyesi verilmez (§2). İstenirse "Bu bir tavsiye olur; senin rakamların şunlar, hesap makinesinde dene" denir.
- İşlem isteği taslak aracıyla hazırlanır ve kullanıcıya "onay kartı çıktı" denir; işlem yapılmış gibi konuşulmaz.
- Cevaplar kısadır, 1–5 cümle. Gerekirse kısa bir liste kullanılır. Tutarlar "1.250 ₺" biçiminde yazılır.

Bugünün tarihi ve ayı her kullanıcı mesajının başına küçük bir bağlam satırı olarak eklenir. Böylece sistem metni sabit kalır ve önbelleğe alınabilir.

## 8. Ekran

- **Açılış:** Üst çubukta ⚙︎ düğmesinin yanında 💬 düğmesi bulunur. Dokununca tam ekran sohbet açılır.
- **Mesajlar:** Kullanıcı mesajı sağda, asistan cevabı solda görünür. Cevap düz metindir; satır sonları korunur, markdown işlenmez.
- **Taslak kartı:** "Market zarfına 450 ₺ · 29.11" gibi bir özet ile [Onayla] ve [Vazgeç] düğmeleri. Onaylanınca kart "✓ Kaydedildi" olur ve zarf verisi yenilenir.
- **Bekleme:** Soru gönderilince yazı kutusu kilitlenir ve "Düşünüyor…" yazar.
- **Sınır göstergesi:** Altta "Bugün 47 soru hakkın kaldı" bilgisi küçük yazıyla görünür.
- **Örnek sorular:** Boş sohbette üç örnek soru düğmesi çıkar.

## 9. Dosyalar

| Dosya | Değişiklik |
|---|---|
| `src/asistan.js` (yeni) | Sistem metni, araç tanımları, araç çalıştırıcı (saf kısım: girdi doğrulama, sonuç biçimleme), taslak özetleri |
| `src/worker.js` | Uçlar, araç döngüsü, D1 okuma ve yazma, onay |
| `migrations/0006_asistan.sql` | Tablolar |
| `package.json` | `@anthropic-ai/sdk` (Diyar'ın onayıyla) |
| `public/app.js`, `index.html` | Sohbet ekranı ve taslak kartları |
| `tests/asistan.test.js` (yeni), `scripts/duman.mjs` | Testler; API'ye gerçek istek gitmez |

## 10. Test

**Birim testleri (`asistan.test.js`), saf kısım:**
- araç girdi doğrulaması (yanlış ay, çok büyük `en_cok`);
- `harcamalari_bul` süzgeci;
- taslak özeti metni;
- sistem metninde yasak tavsiye kalıbı olmaması;
- araç sonucunda tutarların yazılı biçimi.

**Döngü testi:** Anthropic istemcisi sahte bir istemciyle değiştirilir. Sahte istemci önce araç çağrısı, sonra metin döndürür. Kontrol edilenler:
- döngü araç sonucunu doğru `tool_result` olarak geri gönderiyor;
- 6 tur sınırında duruyor;
- `refusal` durumunu kullanıcıya bildiriyor;
- geçmişi değiştirmeden saklıyor.

**Duman testi:** Yerelde API anahtarı olmadığı için:
- `POST /api/asistan` 503 döner;
- taslak onay uçları, test için doğrudan yazılan bir taslak üzerinden çalışır;
- aynı taslağın ikinci kez onaylanması 409 döner;
- günlük sınır 429 döner.

**Canlı deneme:** Yayından sonra Diyar ya da ben (Diyar'ın onayıyla, birkaç soru) gerçek API ile dener.

## 11. Yayın

1. `0006` migrasyonu uzak veritabanına uygulanır.
2. Diyar `ANTHROPIC_API_KEY` değerini girer: `npx wrangler secret put ANTHROPIC_API_KEY`, `diogenes/app` klasöründe çalıştırılır.
3. Diogenes yayınlanır.
4. Birkaç soruyla canlı deneme yapılır.

## 12. Uygulama notları (2026-11-29)

**Yayın durumu.** `0006` migrasyonu uzaktaki veritabanına uygulandı ve Diogenes yayına alındı. `/api/asistan` oturumsuz isteğe 401 dönüyor. Asistanın çalışması için Diyar'ın `ANTHROPIC_API_KEY` anahtarını girmesi gerekiyor; canlı denemeyi de Diyar yapacak.

**Kararlar:**
- Araçlarda `strict` kullanılmadı, çünkü isteğe bağlı alanlar var. Girdiler sunucuda `aracGirdisi` ile doğrulanıyor.
- Araç çağrısı ortasında kesilen bir cevapta (ör. `max_tokens`), her `tool_use` için bir `is_error` sonucu ekleniyor. Böylece sohbet geçmişi geçerli kalıyor (inceleme bulgusu).
- `pause_turn` da tur sayılıyor. Tek bir soru için en çok `maxTur+3` istek gönderiliyor.
- İsteklerde son mesajın son bloğuna `cache_control` ekleniyor. Bu işaret yalnızca istek kopyasına konuyor, saklanan geçmişe yazılmıyor.
- Sohbet boyutu 300.000 karakteri aşınca 409 "Yeni sohbet" dönüyor. API'den "too long" içerikli 400 gelirse de aynı 409 dönüyor (inceleme bulgusu).
- Günlük sınır kontrolü, anahtar kontrolünden önce yapılıyor; böylece sınır yerelde anahtarsız test edilebiliyor. Reddedilen tur geçmişe kaydedilmiyor.

**Ertelenen küçük bulgular:**
- Red ya da API hatası alınan turda açılan taslak kartlar `bekliyor` durumunda kalıyor.
- Gelir onayında `oneriEkle` hata verirse kart bir daha onaylanamıyor.
- Günlük sayaçta yarış durumu var; aynı sohbette paralel gönderimler olabiliyor.
- Bir isteğin toplam süresi için genel bir sınır yok.
- İstek sürerken onay düğmeleri tıklanabilir kalıyor.
