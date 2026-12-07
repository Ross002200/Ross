# Diogenes: Aylık plan ("kendi fonumuz") tasarımı

Tarih: 2026-12-07. Durum: tasarım onaylandı, spec incelemede.

## Amaç

Yatırım planının payları her ay kendiliğinden güncel kalsın, ama hiçbir varlığı Claude ya da Diogenes
seçmesin. Kullanıcının seçtiği iki kaynak ve onun koyduğu kurallar mekanik olarak uygulanır:

- **Üst dağılım:** Yapı Kredi aylık bülteninin "Dengeli" profili (fon/mevduat ve fon içi dağılım).
- **Hisse dilimi:** BIST 30'un endeks ağırlığına göre en büyük 10 hissesi, ağırlıklarıyla.
- **Eşleme kuralı (kullanıcının):** TL faiz → mevduat, yabancı hisse → USD, kıymetli maden → gram altın,
  TL hisse → 10 hisse.

Değişiklik her zaman kullanıcının onayıyla uygulanır ("Uygula" düğmesi). Bu bir yatırım tavsiyesi değil,
kullanıcının seçtiği yayınlanmış bir modelin otomatik takibidir.

## Veri akışı

1. **Bulut rutini** (aylık, her ayın 4'ü 04:00 UTC = 07:00 TR; 05:00 UTC piyasa iş akışından önce biter). Yapı Kredi bültenini ve BIST 30
   ağırlıklarını okur, `aylik_plan.json` dosyasını ntfy veri konusuna ek olarak yükler. Depoya push etmez.
   Hisse seçmez: listeyi kaynaktaki ağırlık sıralamasından olduğu gibi alır.
2. **`scan/relay.py`** dosyayı `data/aylik_plan.json` olarak alır (TARGETS + REQUIRED: `ay`, `kaynak`,
   `ust`, `fon_ici`, `hisseler`).
3. **`scan/piyasa.py`** sabah gönderiminde dosya varsa ve `ay` bu ay ya da sonrasıysa gövdeye `aylik_plan` alanı olarak ekler.
4. **Worker** (`/api/piyasa`) planı denetler, geçerliyse `aylik_plan` tablosuna `bekliyor` olarak yazar.
   Paylara dokunmaz.
5. **Uygulama** ana sayfada kartı gösterir; "Uygula" ya da "Bu ay geç".

## Dosya biçimi

```json
{
  "ay": "2027-01",
  "kaynak": {"bulten_url": "https://...", "bulten_tarihi": "2027-01-03",
             "agirlik_url": "https://...", "agirlik_tarihi": "2027-01-02"},
  "ust": {"fon": 50, "mevduat": 50},
  "fon_ici": {"tl_hisse": 25, "tl_faiz": 45, "kiymetli_maden": 20, "yabanci_hisse": 10},
  "hisseler": [{"kod": "AAAAA", "agirlik": 12.3}]
}
```

`hisseler` tam 10 kalem içerir (örnekte kısaltıldı).

## Denetim (`aylikPlanDogrula`, saf fonksiyon)

Bir kural bozulursa plan reddedilir, tabloya yazılmaz:

- `ust` iki alanı, `fon_ici` dört alanı sayıdır, hiçbiri negatif değildir; her grubun toplamı
  100 ± 0,05.
- `hisseler` tam 10 kalem; kodlar benzersiz, `^[A-Z0-9]{2,12}$` (büyük harfe çevrildikten sonra);
  her `agirlik` > 0 ve sonlu.
- `ay` `YYYY-AA` biçiminde ve İstanbul tarihine göre bu ay ya da gelecek ay.
- `kaynak` içindeki iki URL `https://` ile başlar; iki tarih `YYYY-AA-GG`.

Ret sonucu: kullanıcıya bir kez bildirim ("Aylık plan okunamadı: <neden>"), aynı ay ve aynı neden için
tekrar gönderilmez.

## Hesap (`aylikPaylar`, saf fonksiyon)

Girdi: denetlenmiş plan. Çıktı: `yatirim_pay` satırları (`ad, tur, kod, oran, sira`).

| Pay | tur / kod | Oran |
|---|---|---|
| Her hisse i | `hisse` / `BIST:<kod>` | `fon × tl_hisse/100 × agirlik_i / Σagirlik` |
| Mevduat | `mevduat` / `''` | `ust.mevduat + fon × tl_faiz/100` |
| Gram altın | `altin_gram` / `GRAM` | `fon × kiymetli_maden/100` |
| USD | `doviz` / `USDTRY` | `fon × yabanci_hisse/100` |

- Her oran 2 ondalığa yuvarlanır (kuruş gibi tam sayı yüzde-yüzde ile çalışılır: `Math.round(x*100)`).
- 0 çıkan pay listeden düşer.
- Toplam 10000'den (yüzde-yüzde) saparsa fark en büyük paya eklenir; eşitlikte listede önce gelen.
- Sıra: mevduat, altın, USD, sonra hisseler ağırlık sırasıyla.
- Sonuç mevcut `yatirim_pay` doğrulamasından (`listeDogrula`) geçmelidir: en çok 20 pay, toplam %100.

## Saklama

Yeni göç `0009_aylik_plan.sql`:

```sql
CREATE TABLE aylik_plan (ay TEXT PRIMARY KEY, govde TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor',
  geldi TEXT NOT NULL, karar TEXT);
```

- `durum`: `bekliyor` | `uygulandi` | `gecildi`.
- Aynı ay için `bekliyor` kayıt varsa yeni gelen onun yerine geçer (gövde ve `geldi` güncellenir).
- `uygulandi` ya da `gecildi` kayıt varsa yeni gelen yok sayılır.
- Yeni plan gelince daha eski aylardan `bekliyor` kalan kayıtlar `gecildi` olur.

## Kart

Ana sayfa yanıtına `aylikPlan` alanı eklenir (yalnızca `bekliyor` kayıt varsa):

- başlık: "<Ay> planı hazır (Yapı Kredi, <bülten tarihi> bülteni)";
- mevcut ve yeni paylar yan yana; değişen, eklenen, çıkan satırlar işaretli;
- çıkan bir payın bekleyeni varsa uyarı satırı: "<ad> payında biriken <tutar> mevduata aktarılacak.";
- kaynak bağlantıları;
- fon/hisse kod sınırı (varlıklarla birlikte 20) aşılacaksa "Uygula" kapalı ve nedeni yazılı;
- düğmeler: "Uygula", "Bu ay geç".

## Uygulama (`POST /api/aylik-plan`, gövde `{ay, karar: "uygula"|"gec"}`)

`gec`: kayıt `gecildi` olur, paylar değişmez.

`uygula`: tek D1 batch'i (tek işlem):

1. Eşleşen paylar (aynı `tur` + `kod`): yalnızca `ad`, `oran`, `sira` güncellenir; `bekleyen_kurus` korunur.
2. Yeni paylar eklenir (`bekleyen_kurus` 0).
3. Planda olmayan paylar silinir; bekleyenleri önce mevduat payının (mevduat payı yoksa en büyük payın) bekleyenine eklenir.
   Mevduat eşleşmesi aynı batch'te önce yapılır.
4. Kayıt `uygulandi` olur; `karar` zamanı yazılır. Kayıt `bekliyor` değilse batch hiçbir şey yapmaz
   (`changes()` koşulu) ve yanıt "Bu plan zaten karara bağlandı." olur.

Hata olursa batch geri alınır, kart açık kalır.

## Gelmeyen plan

Sabah cron'unda: İstanbul tarihi ayın 7'si ya da sonrası, tabloda en az bir plan var ve bu ay için kayıt yoksa, ayda bir
kez "Bu ayın planı gelmedi; paylar eskisi gibi." bildirimi (mevcut `uyari` anahtar düzeniyle).

## Rutin istemi (özet)

Rutin şunları yapar:

1. Yapı Kredi'nin en güncel aylık yatırım bültenini bulur. "Dengeli" profilin fon/mevduat oranını ve
   fon içi dağılımını (TL hisse, TL faiz, kıymetli maden, yabancı hisse) okur.
2. BIST 30 endeks ağırlıklarını bulur. Kaynakta yazan sıralamaya göre ilk 10'u alır, kodları ve
   ağırlıklarıyla.
3. Kendi yorumunu katmaz, hiçbir varlığı seçmez ya da değiştirmez. Bir sayıyı bulamazsa dosya göndermez.
4. JSON'u yukarıdaki biçimde yazar ve ntfy veri konusuna yükler. Depoya push etmez.

Rutinin oluşturulması ayrı bir onay adımıdır.

## Kapsam dışı

- Hisselerin fiyatı ve tek adet alınabilirlik hesabı (mevcut bekleyen düzeni yeterli).
- Başka profil ya da kaynak seçimi için ayar ekranı.
- Ağırlıkların Diogenes'te hesaplanması.

## Testler

- `aylikPaylar`: örnek bültenle beklenen oranlar; toplam tam 100; 0 pay düşer; yuvarlama farkı en büyük
  paya; sonuç `listeDogrula`'dan geçer.
- `aylikPlanDogrula`: her ret kuralı için bir test; geçerli örnek geçer.
- Uygulama: eşleşen pay bekleyenini korur; yeni pay eklenir; çıkan payın bekleyeni mevduata geçer;
  ikinci "uygula" etkisizdir; `gecildi` olan ay için yeni gelen yok sayılır.
- `relay.py` / `piyasa.py`: `aylik_plan.json` taşınır ve gövdeye eklenir.

Testlerde gerçek tutar ve kişisel veri kullanılmaz; hisse kodları uydurma (`AAAAA` gibi).
