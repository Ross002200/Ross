# Diogenes Aşama 3 · Aurelius'tan taşıma ve Aurelius temizliği — Tasarım

- Tarih: 2026-11-30
- Durum: taslak. Tasarım Diyar'ın onayından geçti (sohbette, 2026-11-30); bu yazılı hâli onay bekliyor.
- Üst spec: `2026-11-27-diogenes-finans-asistani-design.md` §7 ve §10.3. Bu belge, o bölümü bugünkü veriye göre günceller. Çelişki olursa bu belge geçerlidir.
- Kapsam: `D:\Claude\diogenes\app` (dönüştürücü ve tek seferlik betik) ve `D:\Claude\Aurelius` (temizlik).

## 1. Amaç

Para işlerinin tek bir yerde durması. Aşama 2'den beri Dazai'nin para kayıtları Diogenes'e gidiyor. Ama Aurelius hâlâ:
- düzenli ödemeleri her ay kendi defterine yazıyor,
- Varlık odasında eski defteri gösteriyor,
- sabah bildiriminde yaklaşan ödemeleri kendi kayıtlarından söylüyor.

Aynı ödeme iki yerde sayılıyor ve iki yer birbirinden kopuyor. Bu aşama Aurelius'taki düzenli kalemleri Diogenes'e taşır ve Aurelius'ın para tarafını kapatır.

**Başarı ölçütü:**
- Aurelius artık para kaydı üretmez ve göstermez.
- Diyar'ın abonelik, sabit gider ve taksitleri Diogenes'te bulunur.
- Varlık odası ve Koç parayı Diogenes'ten okur.

## 2. Canlı verideki durum (2026-11-30)

**Aurelius (`records` tablosu):**

| Tür | Sayı | Not |
|---|---|---|
| `subscription` | 14 | 4 abonelik, 3 sabit gider, 3 taksit (her biri 3 taksit), 4 düzenli gelir. Hepsi TRY, aylık ve aktif. |
| `ledger` | 22 | Hepsi `sub-<id>-<tarih>` kimlikli. Düzenli kalemlerden otomatik üretilmiş; elle girilmiş harcama yok. |
| `asset`, `netWorth`, `savingsGoal` | 0 | — |

**Diogenes:**
- `kurulum=1`, başlangıç 2026-11-28.
- Zarf yok, abonelik yok.
- 2 borç kayıtlı (sihirbazdan).
- 3 satırlık gelir planı (sihirbazdan).
- 1 Dazai harcaması.

Aurelius'taki 4 düzenli gelir, Diogenes'teki plandan farklı bir gün ve tutar dağılımı veriyor; toplamlar da tutmuyor. (Kişisel tutarlar depo herkese açık olduğu için burada yazılmaz.)

## 3. Kararlar

1. **Taşınanlar** (`subscription` kayıtları):
   - `type` = `subscription` veya `fixed` olan kalem → `abonelikler`:
     - `ad` = `title`,
     - `tutar_kurus` = `amount × 100`, yuvarlanır,
     - `gun` = `nextPayment`'ın gün kısmı,
     - `zarf_id` = boş (Atanmamış),
     - `aktif` = 1.
   - `type` = `installment` → `borclar`:
     - `kalan_taksit` = `installments` − ödenmiş taksit sayısı. Ödenmiş taksit, `subscriptionId` değeri bu kaleme eşit olan `ledger` kaydı sayısıdır.
     - `kalan_kurus` = `kalan_taksit × tutar`,
     - `aylik_kurus` = tutar.
     - Kalan taksit 0 veya daha azsa kalem atlanır ("bitti").
   - `type` = `income` → hiçbir şey yazılmaz. Ön izlemede, Diogenes'in gelir planının yanında karşılaştırma olarak gösterilir (bkz. 4).
2. **Atlananlar.** Ön izlemede nedeni yazılır:
   - pasif kalem,
   - TRY dışı para birimi,
   - aylık olmayan sıklık (Diogenes aboneliği yalnızca aylık gün tutar),
   - geçersiz tutar (0, negatif ya da 10.000.000 TL'den büyük),
   - gün okunamıyor,
   - Diogenes'te aynı adlı abonelik ya da borç zaten var. Ad karşılaştırması `katla()` ile büyük/küçük harf ve Türkçe karakter duyarsız yapılır.
3. **Defter (`ledger`) kayıtları taşınmaz.** Hepsi düzenli kalemlerin kopyası ve gerçek harcama bilgisi taşımıyor. Kasım ayına gelir ve harcama yazmak, ay sonu aktarımında var olmayan bir "Atanmamış" para doğurur ve merdivene yanlış öneri gelir. Bedeli: Diogenes'in geçmişi 2026-11-28'de başlar. Kayıtlar Aurelius'ta silinmeden kalır ve JSON yedekte bulunur.
4. **Gelir planı.** Varsayılan: Diogenes'teki plan olduğu gibi kalır (üst spec §7: "Diyar'ın planı geçerli olur").
   - Diyar ön izlemede "Aurelius planını kullan" seçerse Diogenes'in `gelir_plani` satırlarının hepsi silinir ve Aurelius'taki 4 gelir yazılır.
   - Bu seçenek, `plan_id` ile plana bağlı bir `gelirler` satırı varsa reddedilir (betik durur, hiçbir şey yazmaz).
5. **Mevcut borçlara dokunulmaz.** Mevcut bir kredi kartı borcu taksitlerin toplamı olabilir. Betik bunu bilemez. Ön izleme, mevcut borçları taşınacak taksitlerle yan yana gösterir; hangisinin yazılacağını Diyar satır satır seçer.
6. **Yöntem: tek seferlik betik, uygulamada ekran yok.** Veri 14 satır ve iş bir kez yapılacak; kalıcı bir uç, anahtar ya da ekran gereksiz yüzey olur.
   - Betik Aurelius verisini `wrangler d1 execute aurelius --remote --json` ile salt okunur çeker.
   - Dönüştürmeyi saf ve testli `src/tasima.js` yapar.
   - Ön izleme sohbette Diyar'a satır satır gösterilir.
   - Yalnız seçilen satırlar Diogenes'e tek bir SQL dosyasıyla yazılır (`--file`, tek parti).
7. **Tekrar güvenliği.** Yazma SQL'i her satırı `INSERT … SELECT … WHERE NOT EXISTS (aynı katlanmış ad)` biçiminde üretir. Betik iki kez çalıştırılsa da çift kayıt oluşmaz. Katlama SQL'de yapılamadığı için betik yazmadan hemen önce mevcut adları yeniden okur ve çakışanı SQL'e hiç koymaz; `WHERE NOT EXISTS` aynı adın birebir tekrarına karşı ikinci kilittir.
8. **Öneriler aralıktan başlar.** Taşınan aboneliklerin bu ayki günleri (25 Kasım vb.) başlangıç tarihinden (28 Kasım) önce olduğundan geriye dönük öneri oluşmaz. İlk düşüm önerileri 2 Aralık'ta gelir. Uygulama sırasında yerelde doğrulanır.
9. **Kişisel veri depoya girmez.** Ross deposu herkese açık.
   - Testler uydurma kayıtlarla yazılır.
   - Ön izleme ve SQL dosyaları depo dışında, oturumun geçici klasöründe tutulur.

## 4. Diogenes tarafı

**`src/tasima.js` (saf, ağ ve D1 yok):**
- `aureliusKalemleri(records)`: `{id, kind, day, data}` dizisini alır, `subscription` kalemlerine ödenmiş taksit sayısını ekler.
- `tasimaOnizleme(records, mevcut)`:
  - Girdi: `mevcut = {abonelikler, borclar, gelirPlani, gelirler}`.
  - Çıktı: `{abonelikler:[{kaynak, ad, tutar_kurus, gun}], borclar:[{kaynak, ad, kalan_kurus, aylik_kurus, kalan_taksit}], gelir:{aurelius:[{ad, tutar_kurus, gun}], diogenes:[…], degistirilebilir:boolean}, atlanan:[{kaynak, ad, neden}]}`.
  - `kaynak`, Aurelius kayıt kimliğidir.
- `tasimaSql(onizleme, secim)`:
  - Girdi: `secim = {abonelikler:string[], borclar:string[], gelir:"diogenes"|"aurelius"}`; kimlikler `kaynak` değerleridir.
  - Çıktı: SQL metni. Önizlemede olmayan bir kimlik ya da `degistirilebilir=false` iken `gelir:"aurelius"` hata fırlatır.
- Tutar, ad ve gün doğrulaması `core.js`'teki mevcut kurallarla yapılır (`metinDogrula`, ay günü 1–31, tutar sınırı).
- SQL metin değerleri tek tırnak kaçışıyla yazılır.

**`scripts/tasima.mjs`:**
- `node scripts/tasima.mjs onizle <klasor>`:
  - Aurelius ve Diogenes'i salt okur.
  - `<klasor>/onizleme.json` yazar ve okunur bir tablo basar.
- `node scripts/tasima.mjs uygula <klasor> <secim.json>`:
  - Önizlemeyi Diogenes'ten taze okunan veriyle yeniden kurar.
  - `<klasor>/tasima.sql` yazar ve `wrangler d1 execute diogenes --remote --file` ile çalıştırır.
  - Sonunda eklenen satır sayısını basar.
- Betik worker'a girmez; deploy gerekmez.

## 5. Aurelius tarafı

1. **Otomatik deftere yazma durur.** `app/aurelius.tsx` içindeki, düzenli kalemler için `sub-<id>-<tarih>` kaydı yazan etki kaldırılır. Kur (`/api/fx`) yalnız bunun için alınıyorsa o yükleme de kalkar.
2. **Abonelikler sayfası kalkar.** `/abonelikler` adresi `https://diogenes.diyarross.com` adresine yönlendirir.
   - Silinen dosyalar: `app/subscriptions.tsx`, `app/subscriptions.css`.
   - `lib/subscriptions.ts`, başka kullanan kalmazsa silinir.
   - Silinecek dosyalar plan aşamasında kesinleşir ve Diyar'a listelenir.
3. **Varlık odası.**
   - Defter bölümü (`Finance`, yeni harcama/gelir girişi dâhil) ve net varlık (`NetWorth`) odadan kalkar.
   - Yerlerine `DiogenesKarti` gelir:
     - Diogenes'in `ozet` cümlesini ve `satirlar` listesini (zarf kalanları, bekleyen öneriler, yarınki çekimler) gösterir.
     - Bir "Diogenes'te aç" bağlantısı vardır.
     - Veri yeni `GET /api/diogenes/ozet` ucundan gelir. Uç oturum ister ve sunucuda mevcut `bugunTopla(day, deps, ["diogenes"])` ile Diogenes'e sorar.
     - Ulaşılamazsa kart "Diogenes'e şu an ulaşılamadı." der; oda çalışmaya devam eder.
   - Finans haber akışı (`FinanceIntelligence`) ve araştırma rehberi kalır; bunlar para kaydı değildir.
4. **Merkez paneli.** Günün "çıkış" toplamı (`ledger` toplamı) kalkar. Varlık odası özeti Diogenes kartına bağlanmaz; sadece kaldırılır.
5. **Sabah bildirimi.** "3 gün içindeki ödemeler" satırı (`upcomingPaymentsLine`) kalkar. Yaklaşan çekimleri Diogenes, Dazai özetinde zaten veriyor.
6. **Koç bağlamı.**
   - `coachContext` Varlık odası için `ledger`, `subscription`, `asset`, `savingsGoal` ve `netWorth` alanlarını üretmez.
   - Yerine `diogenes: string[]` alanı gelir; satırlar Diogenes özetidir.
   - Koç uçları (`/api/assistant`, `/api/assistant/brief`) bu satırları `bugunTopla` ile alıp `coachContext`'e verir.
   - Ulaşılamazsa alan `["Diogenes'e şu an ulaşılamadı."]` olur.
7. **Dazai `para_kaydet`.** Diogenes anahtarı yoksa Aurelius defterine yazmak yerine "Diogenes bağlantısı kurulmamış." der. Para artık hiçbir koşulda Aurelius'a yazılmaz.
8. **Kayıtlar silinmez.** `ledger` ve `subscription` satırları veritabanında ve JSON yedekte kalır. Kayıt API'si bu türleri reddetmeye zorlanmaz; arayüz yazmadığı için yeni kayıt oluşmaz.

## 6. Hata durumları

- Aurelius ya da Diogenes okunamazsa betik bir şey yazmadan durur ve nedeni basar.
- Seçimde önizlemede olmayan kimlik varsa ya da gelir planı değiştirilemiyorsa betik durur.
- SQL tek parti hâlinde çalışır; hata olursa D1 partiyi geri alır.
- Aurelius'ta Diogenes'e ulaşılamaması hiçbir ekranı ya da bildirimi çökertmez (kart, Koç, sabah özeti).

## 7. Test

- **`tests/tasima.test.js`** (uydurma kayıtlarla):
  - her `type` için dönüşüm,
  - ödenmiş taksit sayımı ve biten taksitin atlanması,
  - pasif, döviz ve haftalık kalemlerin atlanması,
  - Türkçe harf duyarsız ad çakışması ("İKEA" ile "ikea"),
  - gelir planı karşılaştırması ve `degistirilebilir`,
  - `tasimaSql`'in yalnız seçileni yazması, tırnak kaçışı, `NOT EXISTS` ve geçersiz seçimde hata.
- **Yerel uçtan uca:** betik yerel D1'e karşı çalıştırılır.
  - Taşınan aboneliklerden 28 Kasım öncesi için öneri çıkmadığı doğrulanır.
  - Aralık günü için öneri çıktığı doğrulanır (`--test-scheduled`).
  - İkinci çalıştırmanın satır eklemediği doğrulanır.
- **Aurelius:**
  - `para_kaydet` anahtarsız durumda deftere yazmaz (`scripts/test-jarvis.mjs`).
  - `coachContext` Varlık bağlamı `diogenes` alanını taşır ve eski para alanları yoktur.
  - `tsc --noEmit` ve derleme temiz geçer.
  - Telefon boyutunda Varlık odası tarayıcıda kontrol edilir: kart, ulaşılamama metni, `/abonelikler` yönlendirmesi.

## 8. Yayın sırası

1. Diogenes kodu (`tasima.js`, betik, testler) commit edilir.
2. Önizleme canlı veriyle çıkarılır ve Diyar'a gösterilir. Diyar satırları seçer, ardından taşıma çalıştırılır.
3. Aurelius temizliği deploy edilir.

Her canlı adım (taşıma yazımı, Aurelius deploy, push) için ayrıca onay alınır.

## 9. Kapsam dışı

- Aurelius'taki eski para kayıtlarını silmek.
- Diogenes'te zarfları Diyar adına kurmak ve taşınan abonelikleri zarflara bağlamak.
- Borç ödemelerinin kalan tutarı otomatik düşürmesi. Diogenes'te borçlar şimdilik elle güncellenir; bu, var olan bir eksik ve bu aşamanın işi değil.
- Hisse taraması, Seneca ve diğer uygulamalar.

## 10. Uygulama notları (2026-11-30)

1. **Taşıma yapıldı.** Diyar'ın seçimi: bütün abonelik/sabit giderler, bütün taksitler (mevcut borçlardan ayrı) ve gelir planı olarak Aurelius'takiler. İkinci çalıştırma "aynı adla var" diye hiçbir şey yazmadı.
2. **Betik düzeltmesi.** Uzak `--file` modunda wrangler JSON'dan önce ilerleme satırları basıyor; betik bunu hata sanıp "başarısız" demişti, yazım aslında tamamdı. Çıktı artık ilk `[` satırından okunuyor; hata mesajı "kontrol et" diyor.
3. **Ödenmiş taksit sayısı** spec §3.1'e göre defter kayıtlarından sayıldı. Aurelius'un kendi ekranı tarihe göre sayıyordu; iki taksitte bu sayım bir eksik çıkabilir. Kalan taksitleri Diyar Diogenes'te kontrol eder.
4. **Ek temizlik:** masaüstü ve telefon menüsündeki "Abonelikler" öğesi, günlük ayrıntıdaki Varlık para paneli kaldırıldı. Eski para kayıtları Merkez notlarında ve gece özetinde gösterilmez (`paraKaydiMi`).
5. **İnceleme düzeltmesi:** `subscriptions.css` silinince giden iki genel kural (tablette alt oda menüsü, telefonda Koç düğmelerinin sarması) `app/oda-menusu.css` dosyasına, eski yükleme sırasında taşındı.
6. **Ertelenen küçükler:** betik yolları çalışma klasörüne bağlı; `--yerel` Aurelius'u etkilemiyor; Aurelius sorgusunda owner filtresi yok; "ulaşılamadı" metni kendini tekrarlayabiliyor; birkaç kullanılmayan import; `coach-data.ts` eski para türlerini hâlâ yüklüyor; 40 karakterden uzun adlar atlanıyor.
