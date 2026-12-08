# Diogenes: Yatırım planı ekleri (TL karşılığı, lot kontrolü, alım eşiği, komisyon)

Tarih: 2026-12-08. Durum: tasarım onaylandı, spec incelemede.

## Amaç

Kullanıcının kendi seçtiği payları uygulamayı kolaylaştırmak. Oranlara ya da varlık seçimine dokunulmaz;
yalnız gösterim, hatırlatma ve kayıt iyileşir. Tavsiye değil, hesap.

## 1. Aylık yatırım tutarı ve TL karşılığı

- Yeni ayar `yatirim_aylik` (kuruş, tam sayı; boş = yok). "Yatırım planım" kartında "Aylık yatırım tutarı"
  alanı ile girilir; `POST /api/ayar` `{anahtar:"yatirim_aylik", deger}`. Boş değer ayarı siler.
  Doğrulama: mevcut `tutarDogrula` (0'dan büyük); boş metin silme demektir.
- Ayar doluysa:
  - Aylık plan kartında her satıra o tutardan düşen TL eklenir ("ASELS · yeni %2,68 · 268 ₺").
  - "Yatırım planım" listesinde her payın yanında "ayda ≈ 268 ₺" görünür.
- Hesap mevcut `bol(tutar, paylar)` ile yapılır (yatirim.js); toplam her zaman girilen tutara eşittir.
- Ayar boşsa yalnız yüzdeler görünür (bugünkü davranış).

## 2. Lot fiyatı ve "alınabilir"

Her pay için 1 lot fiyatı (kuruş):

| tur | kod | 1 lot |
|---|---|---|
| hisse | `BIST:X` | piyasa `BIST:X` (1 adet) |
| fon | `FON:X` | piyasa `FON:X` (1 pay) |
| altin_gram | `GRAM` | piyasa `GRAM` |
| altin_ceyrek | `CEYREK` | piyasa `CEYREK` |
| doviz | `USDTRY`/`EURTRY` | piyasa aynı kod |
| tl, mevduat | — | ayar `yatirim_alt_sinir` (kuruş); boşsa 0 |

- Fiyat: piyasa tablosunda o kodun `durum='ok'` olan, bugünden en çok 10 gün önceki en son değeri
  (TL; kuruşa `Math.round(deger*100)`). Yoksa fiyat yok.
- `alinabilir`:
  - fiyat (ya da alt sınır) varsa ve > 0: `bekleyen_kurus >= lot`;
  - alt sınır 0 ya da fiyat yoksa: `bekleyen_kurus > 0`.
- Kart gösterimi ("Yatırım planım", bekleyeni > 0 olan paylar):
  - alınabilir ve lot fiyatı varsa: "1 lota yetiyor (≈ N lot)", N = `floor(bekleyen/lot)`;
  - alınabilir değilse: "1 lot ≈ X ₺, Y ₺ eksik";
  - fiyat yoksa: "fiyat yok".
- "Aldım" düğmesi her zaman görünür.
- Yeni ayar `yatirim_alt_sinir` (kuruş) "Yatırım planım" kartında "TL/mevduat alt sınırı" alanı;
  doğrulama ve silme `yatirim_aylik` gibi.

## 3. Hatırlatma

Mevcut `hatirlatma(gun, bekleyen, gonderilmis, yaz)` yerine `hatirlatma(gun, alinabilirler, gonderilmis)`:

- Ayın 5'i ya da sonrası, o ay gönderilmemiş (`yatirim:YYYY-AA`), ve en az bir alınabilir pay varsa.
- Metin: "Bekleyeni 1 lota yeten paylar: A, B, C." (en çok 3 ad; fazlası "ve N pay daha").
  "Alınabilir" kullanılmaz: mevcut test bildirimde yönlendiren kelimeleri (`al` vb.) yasaklıyor.
- Hiç alınabilir pay yoksa bildirim yok ve anahtar yazılmaz (ay içinde sonra alınabilir olursa gelir).

## 4. Komisyon

- "Aldım" formuna "Komisyon (₺, isteğe bağlı)" alanı. "Ödenen" varlığa giden tutardır.
- `alimDogrula` `komisyon` okur: boş → 0; değilse `tutarDogrula(…,{sifir:true})`;
  komisyon > ödenen ise `Hata("Komisyon ödenen tutardan büyük olamaz.")`.
- `alimSql`: düşülen = `MIN(tutar + komisyon, bekleyen)` (havuz koruması aynı kalır); varlık maliyeti
  `tutar + komisyon` artar (yeni varlıkta maliyet = tutar + komisyon). `yatirim_alim.komisyon_kurus`
  yazılır.
- Asistan/Dazai yolundan gelen alımlarda komisyon 0.
- Göç `0010_komisyon.sql`: `ALTER TABLE yatirim_alim ADD COLUMN komisyon_kurus INTEGER NOT NULL DEFAULT 0;`

## 5. Karne

`/api/karne?ay=` yanıtına `yatirim: {adet, tutar, komisyon}` eklenir (o ayın `yatirim_alim` satırları,
`tarih` ayın içinde; `tutar` = Σ tutar_kurus, `komisyon` = Σ komisyon_kurus). Karne ekranında, adet > 0
ise: "Yatırım: 4 alım, 1.240 ₺ · komisyon 18 ₺ (%1,5)". Oran = komisyon / tutar.

## Kapsam dışı

- Komisyon oranı tahmini ya da aracı kurum karşılaştırması.
- Kesirli hisse alımı.
- Lot büyüklüğünün 1'den farklı olduğu araçlar.

## Testler

- `lotFiyati` / `alinabilir`: her tür; fiyat yok; 10 günden eski fiyat; alt sınır boş ve dolu; şüpheli
  (`durum!='ok'`) fiyat yok sayılır.
- `hatirlatma`: 5'inden önce yok; alınabilir yok → null; 4 alınabilir → 3 ad + "ve 1 pay daha";
  gönderilmiş → null.
- TL karşılığı: `bol` ile toplam = girilen tutar (mevcut testlerle birlikte).
- `alimDogrula`: komisyon boş, negatif, ödenenden büyük, geçerli.
- `alimSql` (SQLite): komisyonlu alımda bekleyen, basamak, maliyet ve `komisyon_kurus`; toplam bekleyeni
  aşınca düşülen bekleyenle sınırlı.
- Karne toplamı: ay içi ve dışı alımlar.

Testlerde gerçek tutar ve kişisel veri kullanılmaz.
