# Diogenes · Borç ve Taksit Takibi — Uygulama Planı

> **Uygulayıcı için:** Bu planı adım adım uygulamak için gereken alt skill: superpowers:executing-plans (önerilen) ya da superpowers:subagent-driven-development. Adımlar onay kutusu (`- [ ]`) biçimindedir.

**Amaç:**
- Ödeme günü gelen taksit için onay kartı çıksın. Onaylanınca harcama yazılsın, kalan tutar ve kalan taksit düşsün.
- "Borç ve taksitler" zarfının aylık tutarı kendiliğinden hesaplansın.
- Dazai'ye söylenen taksit iki kez sayılmasın.

**Mimari:**
- Saf hesaplar yeni `src/borc.js` dosyasında: taksit önerileri, otomatik aylık tutar, Dazai eşleşmesi.
- Öneriyi uygulayan SQL ve kart görünümü `src/core.js`'teki mevcut `uygulaSql` / `oneriGorunum` içine `taksit` türü olarak eklenir.
- Worker otomatik zarfları cron'da, liste kaydında ve taksit onayında yazar.

**Teknoloji:** Cloudflare Worker + D1, vanilla JS, `node --test`, wrangler 4.92.0 (`node node_modules/wrangler/bin/wrangler.js`).

**Spec:** `D:\Claude\diogenes\docs\superpowers\specs\2026-11-30-diogenes-borc-takibi-design.md`

## Genel kısıtlar

- Tutarlar kuruş cinsinden tam sayı. Gün 1–31 aralığında tam sayı.
- Metinler Türkçe. Kişisel ad ve tutarlar testlere ve dokümanlara yazılmaz; depo herkese açık.
- Öneri anahtarı `taksit:<borc_id>:<ay>`. Harcama `istek_id` değeri de aynıdır.
- Mevcut testler kırılmaz (74 test).
- Canlı göç, deploy, commit ve push için Diyar'dan ayrıca onay alınır.

## İnceleme odağı

1. **Son taksit ay ortasında ödenir.** Otomatik zarf o ay küçülmemeli, sonraki ay küçülmeli. Görev 1'de `otomatikAylik` testi.
2. **Dazai'ye taksit, öneri çıkmadan (ödeme gününden önce) söylenir.** Kalan düşmeli; o ay ikinci öneri çıkmamalı. Görev 1'de `taksitOnerileri` (odenmis kümesi) testi, Görev 3'te yerel deneme.
3. **Aynı tutarlı iki borç ve "taksit" etiketi.** Tutar tek başına iki borca uyuyorsa yanlış borç seçilmemeli: eşleşme yok, normal harcama. Görev 1 testi.
4. **Borç silinir ama öneri bekler.** Onay `eskidi` dönmeli; harcama yazılmamalı. Görev 2 testi.
5. **Otomatik zarfa elle tutar girilir.** Kayıtta görmezden gelinmeli ve hesaplanan değer yazılmalı. Görev 2'de `listeDogrula` testi ve Görev 3'te sync.

---

## Dosya yapısı

- **Oluştur:**
  - `src/borc.js` (saf)
  - `tests/borc.test.js`
  - `migrations/0007_borc_takibi.sql`
- **Değiştir:**
  - `src/core.js`: `LISTE_SUTUNLARI`, `listeDogrula`, `uygulaSql`, `oneriGorunum`
  - `src/worker.js`: `zamanli`, `listeKaydet`, `oneriKarar` → `oneriUygula`, `dazaiHarcama`, asistan borç satırı
  - `public/app.js`: Borçlar ve Zarflar düzenleyicileri, onay kutusu alanı
  - `scripts/build.mjs`: `borc.js` public'e kopyalanacaksa
  - `.gitignore`: `public/borc.js` kopyası için
  - `package.json`: test listesi

---

### Görev 1: `src/borc.js` — saf hesaplar

**Arayüzler, `src/borc.js` şunları üretir:**

**`kalanVar(b) → boolean`**
- `b.kalan_taksit != null` ise `b.kalan_taksit > 0 && b.kalan_kurus > 0`.
- Değilse `b.kalan_kurus > 0`.

**`taksitTutari(b) → number`**
- `Math.min(b.aylik_kurus, b.kalan_kurus)`.

**`taksitOnerileri(gun, {borclar, mevcut, odenmis, baslangic}) → [{tur:"taksit", anahtar, detay}]`**
- Girdiler: `mevcut` anahtar kümesi (Set); `odenmis` = bu aya ait `taksit:<id>:<ay>` istek kimlikleri kümesi.
- `detay = {borc_id, ad, tutar, zarf_id, tarih, kalan_taksit_sonra}`.
- Öneri üretilmez, eğer:
  - borcun `gun` alanı boşsa,
  - `kalanVar` false ise,
  - tutar 0 ise,
  - `planGunu(ay, gun) > gun` ise (ödeme günü henüz gelmemiş),
  - `baslangic` doluysa ve tarih ondan önceyse,
  - anahtar `mevcut` içindeyse,
  - anahtar `odenmis` içindeyse.
- `kalan_taksit_sonra`: `kalan_taksit == null ? null : Math.max(0, kalan_taksit - 1)`.

**`borcAydaSayilir(b, ay, odenmis) → boolean`**
- `odenmis.has(`taksit:${b.id}:${ay}`) || kalanVar(b)`.
- Burada `odenmis`, harcamaların istek kimlikleri kümesidir.

**`otomatikAylik(zarfId, ay, {borclar, abonelikler, odenmis}) → number`**
- Bu zarfa bağlı ve o ay sayılan borçların `taksitTutari` toplamı + bu zarfa bağlı aktif aboneliklerin `tutar_kurus` toplamı.
- Son taksit kısmi olabileceği için borç tarafında aylık tutar değil `taksitTutari` kullanılır. Ancak taksit bu ay zaten ödendiyse (`odenmis`'te), ödenen tutar sayılır. Bunun için `borcAydaSayilir` true ve `kalan_kurus` 0'a inmişse tutar `b.aylik_kurus` alınır.

**`taksitEslesme({aciklama, etiket, tutar_kurus}, {borclar, bekleyen}) → {borc, oneri_id|null} | null`**
- `bekleyen`: bu ayın bekleyen taksit önerileri, `[{id, detay}]`.
- Aday borçlar: günü dolu, `kalanVar`, `taksitTutari === tutar_kurus`.
- Önce ad eşleşmesi: `katla(aciklama)` içinde borç adının katlanmış hâli tam kelime olarak geçiyor. Birden fazla ad eşleşirse null.
- Ad eşleşmezse ve `katla(etiket) === "taksit"` ise: aday tek ise o borç, değilse null.
- Bulunan borç için `bekleyen` içinde `detay.borc_id === borc.id` olan önerinin id'si `oneri_id` olur, yoksa null.

- [ ] **Adım 1: Başarısız testi yaz.** `tests/borc.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import {kalanVar,taksitTutari,taksitOnerileri,borcAydaSayilir,otomatikAylik,taksitEslesme} from "../src/borc.js";

// Uydurma borçlar (depo herkese açık).
const B=(id,o)=>({id,ad:`Borç${id}`,kalan_kurus:300000,aylik_kurus:100000,kalan_taksit:3,gun:5,zarf_id:9,...o});

test("kalanVar ve taksitTutari", () => {
  assert.equal(kalanVar(B(1)),true);
  assert.equal(kalanVar(B(1,{kalan_taksit:0})),false);
  assert.equal(kalanVar(B(1,{kalan_taksit:null})),true);
  assert.equal(kalanVar(B(1,{kalan_taksit:null,kalan_kurus:0})),false);
  assert.equal(taksitTutari(B(1,{kalan_kurus:40000})),40000);
  assert.equal(taksitTutari(B(1)),100000);
});

test("taksitOnerileri: gün, başlangıç, boş gün, biten borç, tekillik, ödenmiş", () => {
  const borclar=[B(1),B(2,{gun:null}),B(3,{kalan_taksit:0}),B(4,{gun:20}),B(5,{gun:31,kalan_kurus:50000,kalan_taksit:1})];
  const o=taksitOnerileri("2026-02-28",{borclar,mevcut:new Set(),odenmis:new Set(),baslangic:"2026-01-01"});
  assert.deepEqual(o.map(x=>x.anahtar),["taksit:1:2026-02","taksit:4:2026-02","taksit:5:2026-02"]);
  assert.deepEqual(o[0].detay,{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:2});
  assert.equal(o[2].detay.tarih,"2026-02-28","31 → ayın son günü");
  assert.equal(o[2].detay.tutar,50000,"son taksit kısmi");
  assert.equal(taksitOnerileri("2026-02-04",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set()}).length,0,"gün gelmedi");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set(),baslangic:"2026-02-06"}).length,0,"başlangıçtan önce");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(["taksit:1:2026-02"]),odenmis:new Set()}).length,0);
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set(["taksit:1:2026-02"])}).length,0,"Dazai ile ödenmiş");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1,{kalan_taksit:null})],mevcut:new Set(),odenmis:new Set()})[0].detay.kalan_taksit_sonra,null);
});

test("otomatikAylik: son taksit ay içinde ödenirse o ay sayılır, sonraki ay sayılmaz", () => {
  const abonelikler=[{id:1,tutar_kurus:5000,zarf_id:9,aktif:1},{id:2,tutar_kurus:7000,zarf_id:9,aktif:0},{id:3,tutar_kurus:9000,zarf_id:8,aktif:1}];
  const bitmis=B(1,{kalan_kurus:0,kalan_taksit:0});
  const surer=B(2,{aylik_kurus:20000});
  const baska=B(3,{zarf_id:8});
  const odenmis=new Set(["taksit:1:2026-02"]);
  assert.equal(otomatikAylik(9,"2026-02",{borclar:[bitmis,surer,baska],abonelikler,odenmis}),100000+20000+5000);
  assert.equal(otomatikAylik(9,"2026-03",{borclar:[bitmis,surer,baska],abonelikler,odenmis}),20000+5000);
  assert.equal(otomatikAylik(7,"2026-02",{borclar:[surer],abonelikler,odenmis}),0);
  assert.equal(borcAydaSayilir(bitmis,"2026-02",odenmis),true);
  assert.equal(borcAydaSayilir(bitmis,"2026-03",odenmis),false);
});

test("taksitEslesme: ad, etiket, aynı tutarlı iki borç, bekleyen öneri", () => {
  const borclar=[B(1,{ad:"Koltuk"}),B(2,{ad:"Masa"}),B(3,{ad:"Lamba",aylik_kurus:50000})];
  const bekleyen=[{id:77,detay:{borc_id:1}}];
  assert.deepEqual(taksitEslesme({aciklama:"koltuk taksidi",etiket:"",tutar_kurus:100000},{borclar,bekleyen}),{borc:borclar[0],oneri_id:77});
  assert.equal(taksitEslesme({aciklama:"taksit",etiket:"taksit",tutar_kurus:100000},{borclar,bekleyen}),null,"iki borç aynı tutar");
  assert.deepEqual(taksitEslesme({aciklama:"ödeme",etiket:"taksit",tutar_kurus:50000},{borclar,bekleyen}),{borc:borclar[2],oneri_id:null});
  assert.equal(taksitEslesme({aciklama:"koltuk",etiket:"",tutar_kurus:99},{borclar,bekleyen}),null,"tutar tutmuyor");
  assert.equal(taksitEslesme({aciklama:"market",etiket:"market",tutar_kurus:100000},{borclar,bekleyen}),null);
});
```

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör.**
  - Komut: `cd D:\Claude\diogenes\app; node --test tests/borc.test.js`
  - Beklenen: FAIL, modül yok.

- [ ] **Adım 3: `src/borc.js`'i yaz.**

```js
// Borç ve taksit takibi: saf hesaplar (ağ ve D1 yok). Spec: 2026-11-30-diogenes-borc-takibi-design.md
import {planGunu} from "./core.js";
import {katla} from "./dazai.js";

export const kalanVar=b=>b.kalan_taksit!=null?b.kalan_taksit>0&&b.kalan_kurus>0:b.kalan_kurus>0;
export const taksitTutari=b=>Math.min(b.aylik_kurus,b.kalan_kurus);
const anahtar=(id,ay)=>`taksit:${id}:${ay}`;

export function taksitOnerileri(gun,{borclar=[],mevcut=new Set(),odenmis=new Set(),baslangic}){
  const ay=gun.slice(0,7),out=[];
  for(const b of borclar){
    if(b.gun==null||!kalanVar(b))continue;
    const tutar=taksitTutari(b),tarih=planGunu(ay,b.gun),k=anahtar(b.id,ay);
    if(tutar<=0||tarih>gun||(baslangic&&tarih<baslangic)||mevcut.has(k)||odenmis.has(k))continue;
    out.push({tur:"taksit",anahtar:k,detay:{borc_id:b.id,ad:b.ad,tutar,zarf_id:b.zarf_id??null,tarih,kalan_taksit_sonra:b.kalan_taksit==null?null:Math.max(0,b.kalan_taksit-1)}});
  }
  return out;
}

export const borcAydaSayilir=(b,ay,odenmis)=>odenmis.has(anahtar(b.id,ay))||kalanVar(b);

export function otomatikAylik(zarfId,ay,{borclar=[],abonelikler=[],odenmis=new Set()}){
  let t=0;
  for(const b of borclar){
    if(b.zarf_id!==zarfId||!borcAydaSayilir(b,ay,odenmis))continue;
    t+=odenmis.has(anahtar(b.id,ay))&&!kalanVar(b)?b.aylik_kurus:taksitTutari(b);
  }
  for(const a of abonelikler)if(a.aktif&&a.zarf_id===zarfId)t+=a.tutar_kurus;
  return t;
}

const kelimeIcinde=(metin,kelime)=>(" "+metin+" ").includes(" "+kelime+" ");
export function taksitEslesme({aciklama,etiket,tutar_kurus},{borclar=[],bekleyen=[]}){
  const adaylar=borclar.filter(b=>b.gun!=null&&kalanVar(b)&&taksitTutari(b)===tutar_kurus);
  const metin=katla(aciklama);
  const adla=adaylar.filter(b=>{const n=katla(b.ad);return n.length>=2&&kelimeIcinde(metin,n);});
  let borc=null;
  if(adla.length===1)borc=adla[0];
  else if(adla.length>1)return null;
  else if(katla(etiket)==="taksit"&&adaylar.length===1)borc=adaylar[0];
  if(!borc)return null;
  const o=bekleyen.find(x=>x.detay.borc_id===borc.id);
  return {borc,oneri_id:o?o.id:null};
}
```

  - Not: "koltuk taksidi" metninde "koltuk" tam kelime olarak geçer. Türkçe ekli hâller ("koltuğun") eşleşmeyebilir; bu durumda etiket yolu devreye girer. Bu davranış kabul edilmiştir.

- [ ] **Adım 4: Çalıştır.**
  - Komut: `node --test tests/borc.test.js`
  - Beklenen: 4/4 PASS.
  - `package.json` test listesine ` tests/borc.test.js` eklenir.
  - Komut: `npm test`. Beklenen: 78/78.

---

### Görev 2: Göç, doğrulama, öneri uygulama ve kart

**Dosyalar:** `migrations/0007_borc_takibi.sql`, `src/core.js`, `tests/borc.test.js`

**Arayüzler:**
- `LISTE_SUTUNLARI.borclar` → `["ad","kalan_kurus","aylik_kurus","kalan_taksit","gun","zarf_id"]`.
- `LISTE_SUTUNLARI.zarflar` → `["ad","aylik_kurus","sira","otomatik"]`.
- `uygulaSql`, `ctx.borclar` dizisini kullanır (worker `v.borclar` verir).

- [ ] **Adım 1: Göç dosyası.** `migrations/0007_borc_takibi.sql`:

```sql
-- Borç ve taksit takibi (2026-11-30): ödeme günü, ödemenin düşeceği zarf, otomatik hesaplanan zarf.
ALTER TABLE borclar ADD COLUMN gun INTEGER;
ALTER TABLE borclar ADD COLUMN zarf_id INTEGER;
ALTER TABLE zarflar ADD COLUMN otomatik INTEGER NOT NULL DEFAULT 0;
```

- [ ] **Adım 2: Başarısız testleri ekle.** `tests/borc.test.js` sonuna:

```js
import {listeDogrula,uygulaSql,oneriGorunum} from "../src/core.js";

test("listeDogrula: borç günü ve zarfı, otomatik zarf", () => {
  const [b]=listeDogrula("borclar",[{ad:"X",kalan:"300",aylik:"100",kalan_taksit:"3",gun:"5",zarf_id:"9"}]);
  assert.equal(b.gun,5);assert.equal(b.zarf_id,9);
  const [b2]=listeDogrula("borclar",[{ad:"X",kalan:"300",aylik:"100",gun:"",zarf_id:null}]);
  assert.equal(b2.gun,null);assert.equal(b2.zarf_id,null);
  assert.throws(()=>listeDogrula("borclar",[{ad:"X",kalan:"300",gun:"32"}]),/Gün 1 ile 31/);
  const [z]=listeDogrula("zarflar",[{ad:"Borç",aylik:"",otomatik:true}]);
  assert.equal(z.otomatik,1);assert.equal(z.aylik_kurus,0);
  const [z2]=listeDogrula("zarflar",[{ad:"Yemek",aylik:"100"}]);
  assert.equal(z2.otomatik,0);
});

test("uygulaSql taksit: harcama, kalan ve taksit; zarfsız; reddet; silinmiş borç", () => {
  const oneri={id:5,tur:"taksit",detay:{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:2}};
  const ctx={aktifZarf:new Set([9]),borclar:[B(1)],simdi:"t",bugun:"2026-02-06"};
  const {ifadeler}=uygulaSql(oneri,"onayla",null,ctx);
  assert.deepEqual(ifadeler[0],["INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING","taksit:1:2026-02",100000,"Borç1 taksidi",9,"2026-02-05"]);
  assert.deepEqual(ifadeler[1],["UPDATE borclar SET kalan_kurus=MAX(0,kalan_kurus-?),kalan_taksit=CASE WHEN kalan_taksit IS NULL THEN NULL ELSE MAX(0,kalan_taksit-1) END WHERE id=?",100000,1]);
  assert.match(ifadeler.at(-1)[0],/UPDATE oneriler SET durum/);
  assert.equal(uygulaSql(oneri,"onayla",null,{...ctx,aktifZarf:new Set()}).ifadeler[0][4],null,"zarf yoksa Atanmamış");
  assert.equal(uygulaSql(oneri,"reddet",null,ctx).ifadeler.length,1,"reddet yalnız öneriyi kapatır");
  assert.match(uygulaSql(oneri,"onayla",null,{...ctx,borclar:[]}).eskidi,/Borç artık yok/);
});

test("oneriGorunum taksit kartı", () => {
  const o={id:5,tur:"taksit",detay:{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:0}};
  const g=oneriGorunum(o,{durum:()=>({zarflar:[]}),zarfAd:new Map([[9,"Borçlar"]]),merdiven:[],mctx:{}});
  assert.equal(g.baslik,"Borç1 taksidi 1.000 ₺ ödendi mi?");
  assert.match(g.aciklama,/Borçlar zarfından düşerim; bu son taksit\./);
  assert.deepEqual(g.satirlar,[{zarf_id:9,ad:"Borçlar",tutar:100000}]);
});
```

  - Not: `tl(100000)` çıktısı mevcut biçime göre "1.000 ₺" olmalıdır. Farklıysa beklenen metin `tl()`'nin gerçek çıktısına uydurulur ve deftere `Ruling` yazılır.

- [ ] **Adım 3: Çalıştır, başarısız olduğunu gör.** Komut: `node --test tests/borc.test.js`

- [ ] **Adım 4: Uygula, `src/core.js`.**
  - `LISTE_SUTUNLARI`: `zarflar:["ad","aylik_kurus","sira","otomatik"]`, `borclar:[…,"gun","zarf_id"]`.
  - `listeDogrula`:
    - zarflar satırı: `const oto=r.otomatik===true||r.otomatik===1||r.otomatik==="1";` sonra `{id,ad:…,aylik_kurus:oto?0:tutarDogrula(r.aylik,{sifir:true}),sira:i+1,otomatik:oto?1:0}`. Otomatik zarfın tutarı kayıttan sonra worker sync ile yazılır (Görev 3).
    - borclar satırına `gun:bos(r.gun)?null:ayGunu(r.gun),zarf_id:kimlik(r.zarf_id)` ekle.
  - `uygulaSql` içinde `aktarim` dalından sonra:

```js
  }else if(oneri.tur==="taksit"){
    if(karar==="onayla"){
      if(!(ctx.borclar||[]).some(b=>b.id===d.borc_id))return {eskidi:"Borç artık yok."};
      ekle("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING",
        `taksit:${d.borc_id}:${d.tarih.slice(0,7)}`,d.tutar,`${d.ad} taksidi`,ctx.aktifZarf.has(d.zarf_id)?d.zarf_id:null,d.tarih);
      ekle("UPDATE borclar SET kalan_kurus=MAX(0,kalan_kurus-?),kalan_taksit=CASE WHEN kalan_taksit IS NULL THEN NULL ELSE MAX(0,kalan_taksit-1) END WHERE id=?",d.tutar,d.borc_id);
    }
```

  - `oneriGorunum` içinde `aktarim` dalından sonra:

```js
  if(o.tur==="taksit"){
    const son=d.kalan_taksit_sonra===0?"bu son taksit.":d.kalan_taksit_sonra==null?"kalan tutar düşer.":`${d.kalan_taksit_sonra} taksit kalır.`;
    return {...temel,baslik:`${d.ad} taksidi ${tl(d.tutar)} ödendi mi?`,aciklama:`Onaylarsan ${ad(d.zarf_id)} zarfından düşerim; ${son}`,satirlar:[satir({zarf_id:d.zarf_id,tutar:d.tutar})],toplam:d.tutar};
  }
```

- [ ] **Adım 5: Çalıştır.**
  - Komutlar: `node --test tests/borc.test.js; npm test`
  - Beklenen: 7/7 borç testi ve takım 81/81.

---

### Görev 3: Worker — cron, otomatik zarf, liste kaydı, Dazai eşleşmesi

**Dosyalar:** `src/worker.js`

**Arayüzler:**
- `otomatikYaz(env, v, ay) → Promise<boolean>`: otomatik zarflardan aylığı farklı olanları günceller; bir şey yazdıysa true döner.
- `oneriUygula(env, id, karar, duzenleme, bugun) → Response`: `oneriKarar`'ın gövdesi; `oneriKarar(env,b,bugun)` bunu çağırır.

- [ ] **Adım 1: Import.**
  - `import {taksitOnerileri,otomatikAylik,taksitEslesme,taksitTutari,kalanVar} from "./borc.js";`

- [ ] **Adım 2: `otomatikYaz`.**

```js
// Otomatik zarfların aylığı bağlı borç ve aboneliklerden hesaplanır (borç takibi spec §2.4).
async function otomatikYaz(env,v,ay){
  const odenmis=new Set(v.harcamalar.filter(h=>h.istek_id.startsWith("taksit:")).map(h=>h.istek_id));
  const st=[];
  for(const z of v.zarflar.filter(z=>z.aktif&&z.otomatik)){
    const t=otomatikAylik(z.id,ay,{borclar:v.borclar,abonelikler:v.abonelikler,odenmis});
    if(t!==z.aylik_kurus)st.push(env.DB.prepare("UPDATE zarflar SET aylik_kurus=? WHERE id=?").bind(t,z.id));
  }
  if(st.length)await env.DB.batch(st);
  return st.length>0;
}
```

- [ ] **Adım 3: `zamanli`.**
  - `const gun=…,v=…` satırından sonra yaz: `let v=await veriYukle(env);` (const → let) ve `if(await otomatikYaz(env,v,gun.slice(0,7)))v=await veriYukle(env);`. `kurulum` kontrolü ondan önce kalır.
  - `gunlukOneriler` çağrısından sonra:

```js
  const odenmis=new Set(v.harcamalar.filter(h=>h.istek_id.startsWith("taksit:")).map(h=>h.istek_id));
  yeni.push(...taksitOnerileri(gun,{borclar:v.borclar,mevcut,odenmis,baslangic:v.ayarlar.baslangic}));
```

  - `yeni` const ise `const yeni=[...gunlukOneriler(...)]`. Döngü aynı kalır.

- [ ] **Adım 4: `listeKaydet`.**
  - `if(tablo==="abonelikler")…` satırının yanına ekle: `if(tablo==="borclar")for(const r of rows)if(r.zarf_id!=null&&!v.aktifZarf.has(r.zarf_id))throw new Hata("Zarf bulunamadı.");`
  - Yeni zarf INSERT'i: `INSERT INTO zarflar(ad,aylik_kurus,sira,aktif,olusturma,otomatik) VALUES(?,?,?,1,?,?)` ve bind'e `r.otomatik` ekle.
  - Mevcut zarf UPDATE'i `cols` ile `otomatik`'i de yazar.
  - Batch'ten sonra: `if(["zarflar","borclar","abonelikler"].includes(tablo))await otomatikYaz(env,await veriYukle(env),ay);`

- [ ] **Adım 5: `oneriKarar` → `oneriUygula`.**
  - Gövdeyi `async function oneriUygula(env,id,karar,duzenleme,bugun)` olarak taşı.
  - `uygulaSql` çağrısının `ctx`'ine `borclar:v.borclar` ekle.
  - Batch başarılıysa ve `oneri.tur==="taksit"&&karar==="onayla"` ise:
    - `await otomatikYaz(env,await veriYukle(env),oneri.detay.tarih.slice(0,7));`
    - zarf aktifse `await eksiKontrol(env,oneri.detay.tarih.slice(0,7),oneri.detay.zarf_id,"taksit"+id);`
  - `oneriKarar(env,b,bugun)`: id doğrulaması sonra `return oneriUygula(env,id,b.karar,b.duzenleme||null,bugun);`

- [ ] **Adım 6: `dazaiHarcama`, taksit eşleşmesi.**
  - `const h=harcamaDogrula(...)` satırından hemen sonra, eşleme sorgusundan önce:

```js
  if(!zarf){
    const ay=h.tarih.slice(0,7);
    const bekleyen=(await hepsi(env,"SELECT id,detay_json FROM oneriler WHERE tur='taksit' AND durum='bekliyor' AND anahtar LIKE ?",`taksit:%:${ay}`)).map(r=>({id:r.id,detay:JSON.parse(r.detay_json)}));
    const e=taksitEslesme(h,{borclar:v.borclar,bekleyen});
    if(e){
      const sonra=e.borc.kalan_taksit==null?"":` ${Math.max(0,e.borc.kalan_taksit-1)} taksit kaldı.`;
      if(e.oneri_id){
        const r=await oneriUygula(env,e.oneri_id,"onayla",null,bugun);
        if(r.status===200)return {ok:true,mesaj:`${e.borc.ad} taksidi ödendi olarak işlendi.${sonra}`};
      }else if(!(await env.DB.prepare("SELECT 1 AS x FROM harcamalar WHERE istek_id=?").bind(`taksit:${e.borc.id}:${ay}`).first())){
        const zid=v.aktifZarf.has(e.borc.zarf_id)?e.borc.zarf_id:null;
        await env.DB.batch([
          env.DB.prepare("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak,etiket) VALUES(?,?,?,?,?,'dazai',?) ON CONFLICT(istek_id) DO NOTHING").bind(`taksit:${e.borc.id}:${ay}`,h.tutar_kurus,`${e.borc.ad} taksidi`,zid,h.tarih,h.etiket),
          env.DB.prepare("UPDATE borclar SET kalan_kurus=MAX(0,kalan_kurus-?),kalan_taksit=CASE WHEN kalan_taksit IS NULL THEN NULL ELSE MAX(0,kalan_taksit-1) END WHERE id=?").bind(h.tutar_kurus,e.borc.id)]);
        await otomatikYaz(env,await veriYukle(env),ay);
        if(zid!=null)await eksiKontrol(env,ay,zid,"taksit-dazai"+e.borc.id);
        return {ok:true,mesaj:`${e.borc.ad} taksidi ödendi olarak işlendi.${sonra}`};
      }else return {ok:true,mesaj:`${e.borc.ad} taksidi bu ay zaten işlenmiş.`};
    }
  }
```

  - Not: Dazai'nin `istek_id`'si bu yolda kullanılmaz; tekrarı `taksit:<id>:<ay>` önler. Dazai yeniden denerse ikinci çağrı "bu ay zaten işlenmiş" der.
  - `eksiKontrol`'ün üçüncü parametresi mevcut kullanımlardaki gibi benzersiz bir anahtar parçasıdır; imzası uygulama sırasında kontrol edilir.

- [ ] **Adım 7: Asistan borç satırı.**
  - `borclar:v.borclar.map(x=>({…}))` içine `gun:x.gun,zarf:x.zarf_id==null?null:(v.zarflar.find(z=>z.id===x.zarf_id)?.ad??null)` ekle.

- [ ] **Adım 8: Yerel uçtan uca deneme.**
  1. `temiz.sh` çalıştır. `wrangler dev --test-scheduled` başlat (önceki oturum yardımcıları: `calistir.sh`).
  2. Mevcut duman testi kurulumu (`npm run duman`) yeşil geçmeli.
  3. Yerel D1'e SQL ile yaz:
     - zarf: "Borç" (otomatik=1);
     - borçlar: biri günü bugün olan, `kalan_taksit=1`; biri `gun` ileride.
  4. `/__scheduled?cron=0+5+*+*+*` çağır. Beklenen:
     - bir `taksit` önerisi,
     - zarf aylığı iki borcun `taksitTutari` toplamı.
  5. Öneriyi `/api/oneri`'den onayla (yerel test parolasıyla giriş). Beklenen:
     - harcama `taksit:<id>:<ay>` yazıldı,
     - borç `kalan_taksit=0`,
     - zarf aylığı değişmedi (o ay sayılır).
  6. İkinci borç için Dazai harcaması gönder (`x-dazai-key` yerel değeri; `etiket:"taksit"`, tutar aynı). Beklenen:
     - "ödendi olarak işlendi",
     - aynı isteği tekrarla: "bu ay zaten işlenmiş",
     - cron tekrar: o borç için öneri yok.
  7. `npm test` 81/81.

---

### Görev 4: Arayüz — Borçlar ve Zarflar düzenleyicileri

**Dosyalar:** `public/app.js`, gerekirse `public/style.css`

- [ ] **Adım 1: Borçlar.**
  - `LISTELER.borclar`:
    - `yeni`'ye `gun:"",zarf_id:null` ekle;
    - `alanlar`'a `["gun","Ödeme günü","sayi"],["zarf_id","Zarf","zarf"]` ekle;
    - `donustur`'a `gun:r.gun==null?"":String(r.gun),zarf_id:r.zarf_id` ekle.
- [ ] **Adım 2: Zarflar.**
  - `LISTELER.zarflar`:
    - `yeni`'ye `otomatik:false` ekle;
    - `alanlar`'a `["otomatik","Borç ve aboneliklerden hesapla","onay"]` ekle;
    - `donustur`'a `otomatik:!!r.otomatik` ekle.
  - `girdi()` içinde yeni tür:
    - `if(tur==="onay")return h("label",{class:"onay"},h("input",{type:"checkbox",checked:!!r[k],onchange:e=>{r[k]=e.target.checked;yeniden();}}),etiket);`
    - `aylik` alanı `r.otomatik` iken `disabled` olur; `placeholder` "Otomatik" olur.
    - `SECIM` kümesine `"onay"` ekle (boş satır tespitinde sayılmasın).
  - Otomatik zarf için bağlı borç ya da abonelik yoksa düzenleyicinin altında uyarı: "Bu zarfa bağlı borç ya da abonelik yok." Kontrol `D.borclar` ve `D.abonelikler`'den yapılır.
- [ ] **Adım 3: Tarayıcıda 375×812 kontrolü.**
  - Ayarlar → Borçlar: gün ve zarf seçiliyor, kaydediliyor.
  - Zarflar: kutu işaretlenince aylık alanı kilitleniyor; kayıttan sonra hesaplanan tutar görünüyor.
  - Ana ekranda taksit kartı: başlık ve açıklama doğru; Onayla çalışıyor.
  - Konsolda hata yok.
  - `sw.js` önbellek sürümünü bir artır.

---

### Görev 5: İnceleme, yayın ve canlı ayar (DUR NOKTASI: onay)

- [ ] **Adım 1:** En yetenekli modelle taze bir inceleme yapılır. Kritik ve önemli bulgular TDD ile tek turda düzeltilir; küçükler ertelenir.
- [ ] **Adım 2: Diyar'ın onayıyla yayın.**
  1. `wrangler d1 migrations apply diogenes --remote`
  2. `npm run deploy`
  3. Canlı 401 kontrolleri.
- [ ] **Adım 3: Canlı ayar, tek seferlik SQL.** Kişisel adlar yalnız geçici klasördeki SQL dosyasında bulunur, depoya girmez.
  - `UPDATE borclar SET gun=…,zarf_id=<Borç ve taksitler id>` (Diyar'ın verdiği günler: iki borç 1, iki taksit 3, bir taksit 8).
  - `UPDATE zarflar SET otomatik=1 WHERE ad='Borç ve taksitler'`.
  - Ardından `otomatikYaz`'ın sonucunu doğrula. Aralık için aylık değişmemeli: bütün borçların aylık toplamı.
- [ ] **Adım 4: Yayın notları ve commit.**
  - Spec'e §6 "Uygulama notları" ekle.
  - Hafızayı güncelle.
  - Commit ve push.
