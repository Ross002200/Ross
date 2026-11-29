# Diogenes varlıklar, politika ve hesap makineleri: uygulama planı

> **Ajanlar için:** Görev görev uygulamak için superpowers:executing-plans (inline) ya da superpowers:subagent-driven-development kullanılmalıdır. Adımlar `- [ ]` onay kutusu biçimindedir. Görev başlıkları "Task N" biçimindedir, böylece yardımcı betikler onları bulabilir.

**Amaç:** Birikimleri kendi biriminde tutmak ve TL değerini günlük fiyatla hesaplamak. Buna Diyar'ın kendi koyduğu politika kurallarının kontrolü ve üç hesap makinesi eklenir.

**Mimari:**
- Saf hesaplar yeni `src/varlik.js` dosyasında durur: `degerle`, `politikaKontrol`, `projeksiyon`, `mevduatHesabi`, `hedefIcinAylik`, `tufeYillik`. Tarayıcıda da çalışır.
- Liste doğrulaması mevcut `core.js` `listeDogrula` kalıbına eklenir: `varliklar` ve `politika`. Kayıt mevcut `PUT /api/liste` ile yapılır.
- Worker `durum` yanıtına `varlik`, `varliklar`, `politika` ve `piyasaVarsayim` alanlarını ekler.
- `/api/izleme-listesi` sonucu varlıklardaki fon ve hisse kodlarını da içerir.

**Teknoloji:** Cloudflare Worker + D1, vanilla JS PWA, `node --test`, wrangler 4.92.0.

**Spec:** `diogenes/docs/superpowers/specs/2026-11-29-diogenes-varliklar-design.md`

## Genel kısıtlar

- Para kuruş cinsinden tam sayıdır. Fiyat ve miktar REAL'dir. Oranlar yalnızca gösterimde yuvarlanır.
- Diogenes al, sat, azalt gibi yönlendiren kelimeler kullanmaz ve varsayılan bir dağılım sunmaz. Açıklamalarda yalnızca mevcut değer ve Diyar'ın sınırı yazılır.
- Hesap makinesi sonuçlarının altında şu metin bulunur: "Varsayımlarla yapılmış hesap; tavsiye değil."
- Getiri varsayımı alanı boş gelir. Enflasyon ve mevduat alanları son açıklanan veriyle dolar. Stopaj alanı Diyar'ın en son girdiği değerle dolar (`localStorage`); daha önce girilmediyse boş kalır.
- Miktar sınırları: 0 < miktar < 1e9. En fazla ondalık sayısı: tl ve mevduat 2, altın ve döviz 3, fon ve hisse 6.
- Varlık sayısı en fazla 50. `acil` kuralı 0–24 ay. Yüzdelerde `0 ≤ alt ≤ ust ≤ 100`.
- Commit mesajlarının sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## İnceleme odağı

1. **Binlik ayırıcı ile ondalık karışması.** "5.250" fon adedi olarak 5250 okunur, gram altın girişinde de 5250 okunur. "5,25" ise 5,25 olur. Bu kural formda açıkça görünmeli. Ekrandaki yer tutucu metin: "ör. 5,25".
2. **Fiyatı henüz gelmemiş yeni fon.** Toplama katılmaz. Politika kontrolleri `veri_yok` durumuna düşer ve ekranda "fiyat yarın sabah gelir" yazar.
3. **TL tutar olarak taşınan eski birikimler.** Adın sonunda "(TL tutar)" görünür. Değerleri 1 TL = 1 olarak doğru çıkar.
4. **Sihirbaz ve liste editöründe yalnızca seçim kutusu dolu boş satır.** Böyle bir satır doğrulama hatası vermemeli, kayıt sırasında düşmelidir.
5. **Uzak veritabanı taşıması.** `birikimler` içindeki sıfırdan büyük her satır `varliklar` tablosunda bir kez görünmelidir. Yayın görevinde sayılarla doğrulanır.

---

### Task 1: Doğrulama ve saf hesaplar

**Dosyalar:**
- Değiştir: `diogenes/app/src/core.js` (`VARLIK_TURLERI`, `SINIFLAR`, `miktarDogrula`, `ondalikOku`, `LISTE_SUTUNLARI` ve `listeDogrula` içinde `varliklar` ve `politika`)
- Oluştur: `diogenes/app/src/varlik.js`
- Oluştur: `diogenes/app/tests/varlik.test.js`
- Değiştir: `diogenes/app/package.json` (test betiği), `scripts/build.mjs` (`piyasa.js` ve `varlik.js` de kopyalanır), `.gitignore` (`public/piyasa.js`, `public/varlik.js`)

**Arayüzler:**
- Üretir (`core.js`):
  - `VARLIK_TURLERI: [[tur, ad]]`
  - `SINIFLAR: [[sinif, ad]]`
  - `ondalikOku(v) → number | NaN`
  - `listeDogrula("varliklar", satirlar)` → `{id, tur, ad, kod, miktar, alis_tarihi, maliyet_kurus, faiz_yillik, vade_bitis, sira}[]`
    - Satır girdisi alanları: `tur, ad, kod, miktar, alis_tarihi, maliyet, faiz, vade_bitis`.
  - `listeDogrula("politika", satirlar)` → `{id, tur, hedef, alt, ust}[]`
- Üretir (`varlik.js`):
  - `degerle(varliklar, fiyatlar, bugun, tufe) → {satirlar, toplam, siniflar, eksikFiyat}`
    - `fiyatlar`: `{KOD: {deger, gun}}`
    - `tufe`: `[{ay, deger}]` (artan sırada)
    - `satirlar[]`: `{id, tur, ad, kod, miktar, birim, sinif, fiyat, fiyatGun, deger, durum: "ok"|"eski"|"fiyat_yok", kar, karOran, reelOran, faiz_yillik, vade_bitis}`
  - `politikaKontrol(d, kurallar, aylikGider) → [{kural, durum: "uyuyor"|"disinda"|"veri_yok", mevcut, aciklama}]`
  - `projeksiyon({baslangic, aylik, ay, getiriYillik, enflasyonYillik}) → {nominal, reel, katki} | null`
  - `mevduatHesabi({anapara, faizYillik, gun, stopaj, tufeYillik}) → {brut, stopajTutar, net, netYillik, reelYillik}`
  - `hedefIcinAylik({hedef, baslangic, ay, getiriYillik}) → number` (kuruş)
  - `tufeYillik(tufe) → number | null`

- [ ] **Adım 1: Başarısız testi yaz**

`diogenes/app/tests/varlik.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/varlik.js";
import {listeDogrula,ondalikOku} from "../src/core.js";

const yakin=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} ≈ ${b}`);

test("listeDogrula varliklar: miktar biçimi, ondalık sınırı, kod normalleştirme, mevduat alanları", () => {
  const r=listeDogrula("varliklar",[
    {tur:"altin_gram",ad:"Gram",miktar:"5,25"},
    {tur:"fon",ad:"TTE",kod:"tte",miktar:"1.250"},
    {tur:"doviz",ad:"Dolar",kod:"usd",miktar:"200"},
    {tur:"hisse",ad:"THY",kod:"BIST:thyao",miktar:"10"},
    {tur:"mevduat",ad:"Vadeli",miktar:"20.000",faiz:"45,5",vade_bitis:"2026-12-31",alis_tarihi:"2026-11-01",maliyet:"20.000"},
    {tur:"tl",ad:"Cüzdan",kod:"x",miktar:"1500",faiz:"40"},
  ]);
  assert.deepEqual(r.map(x=>[x.tur,x.kod,x.miktar]),[["altin_gram","GRAM",5.25],["fon","FON:TTE",1250],["doviz","USDTRY",200],["hisse","BIST:THYAO",10],["mevduat","",20000],["tl","",1500]]);
  assert.deepEqual([r[4].faiz_yillik,r[4].vade_bitis,r[4].alis_tarihi,r[4].maliyet_kurus],[45.5,"2026-12-31","2026-11-01",2000000]);
  assert.deepEqual([r[5].faiz_yillik,r[5].vade_bitis,r[5].maliyet_kurus,r[5].sira],[null,null,null,6],"mevduat dışında faiz yok");
  assert.throws(()=>listeDogrula("varliklar",[{tur:"altin_gram",ad:"G",miktar:"0,1234"}]),/en çok 3 ondalık/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"fon",ad:"F",kod:"",miktar:"1"}]),/Fon\/hisse kodu/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"doviz",ad:"D",kod:"GBP",miktar:"1"}]),/USD ya da EUR/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"tl",ad:"T",miktar:"0"}]),/0'dan büyük/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"kripto",ad:"K",miktar:"1"}]),/Varlık türü/);
  assert.equal(ondalikOku("45,5"),45.5);assert.ok(Number.isNaN(ondalikOku("")));
});

test("listeDogrula politika: tür, sınıf, sınırlar", () => {
  assert.deepEqual(listeDogrula("politika",[{tur:"sinif",hedef:"altin",alt:"20",ust:"40"},{tur:"tek",ust:"30"},{tur:"acil",alt:"3"},{tur:"sinif",hedef:"doviz",alt:"",ust:"25"}])
    .map(({id,...x})=>x),[{tur:"sinif",hedef:"altin",alt:20,ust:40},{tur:"tek",hedef:"",alt:null,ust:30},{tur:"acil",hedef:"",alt:3,ust:null},{tur:"sinif",hedef:"doviz",alt:0,ust:25}]);
  assert.throws(()=>listeDogrula("politika",[{tur:"sinif",hedef:"altin",alt:"50",ust:"40"}]),/alt sınır üst sınırdan büyük/);
  assert.throws(()=>listeDogrula("politika",[{tur:"acil",alt:"30"}]),/0 ile 24/);
  assert.throws(()=>listeDogrula("politika",[{tur:"tek",ust:""}]),/üst sınır/);
  assert.throws(()=>listeDogrula("politika",[{tur:"sinif",hedef:"kripto",ust:"10"}]),/Sınıf/);
});

const fiyatlar={GRAM:{deger:3000,gun:"2026-11-27"},USDTRY:{deger:42.5,gun:"2026-11-25"}};
const tufe=[{ay:"2026-05",deger:100},{ay:"2026-10",deger:110}];
const varliklar=[
  {id:1,tur:"tl",ad:"Cüzdan",kod:"",miktar:1500},
  {id:2,tur:"mevduat",ad:"Vadeli",kod:"",miktar:20000,faiz_yillik:45},
  {id:3,tur:"altin_gram",ad:"Gram",kod:"GRAM",miktar:5,maliyet_kurus:1200000,alis_tarihi:"2026-05-10"},
  {id:4,tur:"doviz",ad:"Dolar",kod:"USDTRY",miktar:200},
  {id:5,tur:"fon",ad:"TTE",kod:"FON:TTE",miktar:1000},
];

test("degerle: TL değeri, fiyat yok, eski fiyat, sınıflar, nominal ve reel kâr", () => {
  const d=V.degerle(varliklar,fiyatlar,"2026-11-30",tufe);
  assert.deepEqual(d.satirlar.map(s=>[s.ad,s.deger,s.durum,s.sinif,s.birim]),[
    ["Cüzdan",150000,"ok","tl","₺"],["Vadeli",2000000,"ok","tl","₺"],["Gram",1500000,"ok","altin","gr"],["Dolar",850000,"eski","doviz","$"],["TTE",null,"fiyat_yok","fon_hisse","adet"]]);
  assert.equal(d.toplam,4500000);assert.equal(d.eksikFiyat,true);
  assert.equal(d.siniflar.tl.tutar,2150000);yakin(d.siniflar.altin.oran,1/3);assert.equal(d.siniflar.fon_hisse.tutar,0);
  const g=d.satirlar[2];assert.equal(g.kar,300000);yakin(g.karOran,0.25);yakin(g.reelOran,1.25/1.1-1);
  assert.equal(d.satirlar[0].kar,null);assert.equal(d.satirlar[0].reelOran,null);
  assert.equal(V.degerle([{...varliklar[2],alis_tarihi:"2026-11-02"}],fiyatlar,"2026-11-30",tufe).satirlar[0].reelOran,null,"TÜFE alış ayından önce bitiyorsa reel yok");
  assert.deepEqual(V.degerle([],{}, "2026-11-30",[]).siniflar.tl,{tutar:0,oran:null});
});

test("politikaKontrol: bant, tek varlık, acil fon, veri yok, yönlendiren kelime yok", () => {
  const d=V.degerle(varliklar,{...fiyatlar,"FON:TTE":{deger:1.5,gun:"2026-11-27"}},"2026-11-30",tufe);
  assert.equal(d.toplam,4650000);
  const k=V.politikaKontrol(d,[{tur:"sinif",hedef:"altin",alt:20,ust:30},{tur:"sinif",hedef:"tl",alt:40,ust:60},{tur:"tek",ust:40},{tur:"acil",alt:3}],600000);
  assert.deepEqual(k.map(x=>x.durum),["disinda","uyuyor","disinda","uyuyor"]);
  assert.equal(k[0].aciklama,"Altın %32, senin bandın %20–%30.");
  assert.equal(k[2].aciklama,"Vadeli %43, senin sınırın %40.");
  assert.equal(k[3].aciklama,"TL ve mevduat 3,6 aylık gider; senin kuralın en az 3 ay.");
  const sinir={toplam:100,eksikFiyat:false,satirlar:[{ad:"A",deger:40},{ad:"B",deger:60}],siniflar:{tl:{tutar:60,oran:.6},altin:{tutar:40,oran:.4},doviz:{tutar:0,oran:0},fon_hisse:{tutar:0,oran:0}}};
  assert.equal(V.politikaKontrol(sinir,[{tur:"sinif",hedef:"altin",alt:20,ust:40}],0)[0].durum,"uyuyor","sınır dahil");
  assert.deepEqual(V.politikaKontrol(sinir,[{tur:"tek",ust:60}],0).map(x=>[x.durum,x.aciklama]),[["uyuyor","Hiçbir varlık %60 sınırını geçmiyor (en büyük: B %60)."]]);
  assert.equal(V.politikaKontrol(sinir,[{tur:"acil",alt:3}],0)[0].durum,"veri_yok");
  const eksik=V.degerle(varliklar,fiyatlar,"2026-11-30",tufe);
  assert.deepEqual(V.politikaKontrol(eksik,[{tur:"sinif",hedef:"altin",alt:0,ust:30},{tur:"acil",alt:3}],600000).map(x=>x.durum),["veri_yok","uyuyor"],"eksik fiyat oranları bozar; acil fon yalnız TL");
  assert.equal(V.politikaKontrol(V.degerle([],{},"2026-11-30",[]),[{tur:"tek",ust:30}],0)[0].durum,"veri_yok");
  for(const x of k)assert.doesNotMatch(x.aciklama,/(^|\s)(sat|al|azalt|artır|boz)(\s|$|[,.])/i);
});

test("projeksiyon, hedefIcinAylik, mevduatHesabi, tufeYillik", () => {
  assert.deepEqual(V.projeksiyon({baslangic:100000,aylik:10000,ay:12,getiriYillik:0,enflasyonYillik:0}),{nominal:220000,reel:220000,katki:220000});
  const b=V.projeksiyon({baslangic:0,aylik:100000,ay:12,getiriYillik:(1.01**12-1)*100,enflasyonYillik:10});
  assert.ok(Math.abs(b.nominal-1268250)<=2,String(b.nominal));assert.ok(Math.abs(b.reel-Math.round(b.nominal/1.1))<=1);
  assert.equal(V.projeksiyon({baslangic:0,aylik:1,ay:0}),null);assert.equal(V.projeksiyon({baslangic:0,aylik:1,ay:601}),null);
  assert.equal(V.hedefIcinAylik({hedef:1000000,baslangic:0,ay:10,getiriYillik:0}),100000);
  const a=V.hedefIcinAylik({hedef:5000000,baslangic:300000,ay:36,getiriYillik:30});
  const p=V.projeksiyon({baslangic:300000,aylik:a,ay:36,getiriYillik:30,enflasyonYillik:0});
  assert.ok(p.nominal>=5000000&&p.nominal-5000000<100,`${a} → ${p.nominal}`);
  assert.equal(V.hedefIcinAylik({hedef:1000000,baslangic:2000000,ay:10,getiriYillik:0}),0);
  const m=V.mevduatHesabi({anapara:10000000,faizYillik:45,gun:32,stopaj:15,tufeYillik:0.30});
  assert.deepEqual([m.brut,m.stopajTutar,m.net],[394521,59178,335343]);
  yakin(m.netYillik,335343/10000000*365/32);yakin(m.reelYillik,(1+m.netYillik)/1.3-1);
  const y=V.mevduatHesabi({anapara:10000000,faizYillik:45,gun:365,stopaj:15,tufeYillik:null});
  assert.deepEqual([y.brut,y.stopajTutar,y.net,y.reelYillik],[4500000,675000,3825000,null]);yakin(y.netYillik,0.3825);
  const t=Array.from({length:13},(_,i)=>({ay:`${i<3?2025:2026}-${String(i<3?i+10:i-2).padStart(2,"0")}`,deger:100+i*2.75}));
  yakin(V.tufeYillik(t),133/100-1);assert.equal(V.tufeYillik(t.slice(1)),null);assert.equal(V.tufeYillik([]),null);
});
```

`package.json` `"test"` satırının sonuna ` tests/varlik.test.js` eklenir.

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör**

Çalıştır: `cd diogenes/app && node --test tests/varlik.test.js`
Beklenen: FAIL, `Cannot find module '../src/varlik.js'`.

- [ ] **Adım 3: `core.js` eklemeleri**

`BIRIKIM_TURLERI` satırının altına:

```js
export const VARLIK_TURLERI=[["tl","TL (nakit/hesap)"],["mevduat","Mevduat"],["altin_gram","Gram altın"],["altin_ceyrek","Çeyrek altın"],["doviz","Döviz"],["fon","Fon (TEFAS)"],["hisse","Hisse (BIST)"]];
export const SINIFLAR=[["tl","TL"],["altin","Altın"],["doviz","Döviz"],["fon_hisse","Fon ve hisse"]];
const ONDALIK={tl:2,mevduat:2,altin_gram:3,altin_ceyrek:3,doviz:3,fon:6,hisse:6};
// "5,25" → 5.25 · "1.250" → 1250 · "1.250,5" → 1250.5 · "5.25" → 5.25 (nokta binlik ancak 3'lü gruplardaysa).
const ondalikMetin=v=>{let s=String(v??"").trim();if(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))s=s.replace(/\./g,"");s=s.replace(",",".");return /^\d+(\.\d+)?$/.test(s)?s:null;};
export const ondalikOku=v=>{const s=ondalikMetin(v);return s==null?NaN:Number(s);};
function miktarDogrula(v,ondalik){
  const s=ondalikMetin(v);if(s==null)throw new Hata("Miktar okunamadı. Örnek: 5,25");
  const n=Number(s);if(!(n>0)||n>=1e9)throw new Hata("Miktar 0'dan büyük olmalı.");
  if((s.split(".")[1]||"").length>ondalik)throw new Hata(`Miktar en çok ${ondalik} ondalık olabilir.`);
  return n;
}
function varlikKodu(tur,kod){
  const k=String(kod??"").trim().toUpperCase().replace(/^(FON|BIST):/,"");
  switch(tur){
    case "altin_gram":return "GRAM";
    case "altin_ceyrek":return "CEYREK";
    case "doviz":if(k==="USD"||k==="USDTRY")return "USDTRY";if(k==="EUR"||k==="EURTRY")return "EURTRY";throw new Hata("Döviz USD ya da EUR olmalı.");
    case "fon":case "hisse":if(!/^[A-Z0-9]{2,12}$/.test(k))throw new Hata("Fon/hisse kodu 2–12 harf/rakam olmalı.");return (tur==="fon"?"FON:":"BIST:")+k;
    default:return "";
  }
}
const yuzdeDogrula=(v,ad)=>{const n=ondalikOku(v);if(!(n>=0&&n<=100))throw new Hata(`${ad} 0 ile 100 arasında olmalı.`);return n;};
```

`LISTE_SUTUNLARI` içine iki satır eklenir:

```js
  varliklar:["tur","ad","kod","miktar","alis_tarihi","maliyet_kurus","faiz_yillik","vade_bitis","sira"],
  politika:["tur","hedef","alt","ust"],
```

`listeDogrula` içindeki `switch(tablo)` bloğuna, `case "izleme"` satırından önce:

```js
      case "varliklar":{
        if(!VARLIK_TURLERI.some(([v])=>v===r.tur))throw new Hata("Varlık türü geçersiz.");
        const mev=r.tur==="mevduat",tarih=(v,ad)=>{if(bos(v))return null;if(!gecerliGun(v))throw new Hata(`${ad} YYYY-AA-GG biçiminde olmalı.`);return v;};
        const faiz=mev&&!bos(r.faiz)?ondalikOku(r.faiz):null;
        if(faiz!==null&&!(faiz>=0&&faiz<=200))throw new Hata("Faiz 0 ile 200 arasında olmalı.");
        return {id,tur:r.tur,ad:metinDogrula(r.ad,"Varlık adı",40),kod:varlikKodu(r.tur,r.kod),miktar:miktarDogrula(r.miktar,ONDALIK[r.tur]),
          alis_tarihi:tarih(r.alis_tarihi,"Alış tarihi"),maliyet_kurus:bos(r.maliyet)?null:tutarDogrula(r.maliyet),faiz_yillik:faiz,vade_bitis:mev?tarih(r.vade_bitis,"Vade"):null,sira:i+1};
      }
      case "politika":{
        if(!["sinif","tek","acil"].includes(r.tur))throw new Hata("Kural türü geçersiz.");
        if(r.tur==="acil"){const ay=ondalikOku(r.alt);if(!(ay>=0&&ay<=24))throw new Hata("Acil fon 0 ile 24 ay arasında olmalı.");return {id,tur:"acil",hedef:"",alt:ay,ust:null};}
        if(r.tur==="tek"){if(bos(r.ust))throw new Hata("Tek varlık kuralına üst sınır yaz.");return {id,tur:"tek",hedef:"",alt:null,ust:yuzdeDogrula(r.ust,"Üst sınır")};}
        if(!SINIFLAR.some(([v])=>v===r.hedef))throw new Hata("Sınıf geçersiz.");
        const alt=bos(r.alt)?0:yuzdeDogrula(r.alt,"Alt sınır"),ust=bos(r.ust)?100:yuzdeDogrula(r.ust,"Üst sınır");
        if(alt>ust)throw new Hata("Kuralda alt sınır üst sınırdan büyük olamaz.");
        return {id,tur:"sinif",hedef:r.hedef,alt,ust};
      }
```

- [ ] **Adım 4: `varlik.js` dosyasını yaz**

`diogenes/app/src/varlik.js`:

```js
// Varlıklar, kullanıcının kendi politika kuralları ve hesap makineleri (saf). Tavsiye değil, hesap. Tarayıcıda da çalışır.
import {SINIFLAR} from "./core.js";
import {isGunuFarki,ayGeri} from "./piyasa.js";

const SINIF={tl:"tl",mevduat:"tl",altin_gram:"altin",altin_ceyrek:"altin",doviz:"doviz",fon:"fon_hisse",hisse:"fon_hisse"};
const BIRIM={tl:"₺",mevduat:"₺",altin_gram:"gr",altin_ceyrek:"adet",fon:"adet",hisse:"adet"};
const SINIF_AD=Object.fromEntries(SINIFLAR);

// fiyatlar: {KOD:{deger,gun}} (her kodun son "ok" fiyatı). tufe: [{ay,deger}] artan. Fiyatı olmayan satır toplama girmez.
export function degerle(varliklar,fiyatlar,bugun,tufe=[]){
  const tf=new Map(tufe.map(x=>[x.ay,x.deger])),tSon=tufe[tufe.length-1]||null;
  const satirlar=varliklar.map(v=>{
    const birim=v.tur==="doviz"?(v.kod==="EURTRY"?"€":"$"):BIRIM[v.tur];
    let fiyat=null,fiyatGun=null,deger=null,durum="ok";
    if(v.tur==="tl"||v.tur==="mevduat")deger=Math.round(v.miktar*100);
    else{const f=fiyatlar[v.kod];if(!f)durum="fiyat_yok";else{fiyat=f.deger;fiyatGun=f.gun;deger=Math.round(v.miktar*f.deger*100);if(isGunuFarki(f.gun,bugun)>=2)durum="eski";}}
    const kar=deger!=null&&v.maliyet_kurus>0?deger-v.maliyet_kurus:null,karOran=kar!=null?kar/v.maliyet_kurus:null;
    let reelOran=null;
    if(karOran!=null&&v.alis_tarihi&&tSon){const a=v.alis_tarihi.slice(0,7),t0=tf.get(a);if(t0>0&&tSon.ay>a)reelOran=(1+karOran)/(tSon.deger/t0)-1;}
    return {id:v.id,tur:v.tur,ad:v.ad,kod:v.kod,miktar:v.miktar,birim,sinif:SINIF[v.tur],fiyat,fiyatGun,deger,durum,kar,karOran,reelOran,faiz_yillik:v.faiz_yillik??null,vade_bitis:v.vade_bitis??null};
  });
  const say=satirlar.filter(s=>s.deger!=null),toplam=say.reduce((t,s)=>t+s.deger,0);
  const siniflar=Object.fromEntries(SINIFLAR.map(([k])=>{const tutar=say.filter(s=>s.sinif===k).reduce((t,s)=>t+s.deger,0);return [k,{tutar,oran:toplam>0?tutar/toplam:null}];}));
  return {satirlar,toplam,siniflar,eksikFiyat:satirlar.some(s=>s.deger==null)};
}

const yz=x=>`%${Math.round(x*100)}`;
const ayYaz=x=>x.toLocaleString("tr-TR",{maximumFractionDigits:1});
// Yalnız mevcut değer ve kullanıcının sınırı yazılır; yönlendiren kelime yok.
export function politikaKontrol(d,kurallar,aylikGider){
  const out=[];
  for(const k of kurallar){
    if(k.tur==="acil"){
      if(!(aylikGider>0)){out.push({kural:k,durum:"veri_yok",mevcut:null,aciklama:"Aylık zarf gideri yok; acil durum fonu hesaplanamıyor."});continue;}
      const ay=d.siniflar.tl.tutar/aylikGider;
      out.push({kural:k,durum:ay>=k.alt?"uyuyor":"disinda",mevcut:ay,aciklama:`TL ve mevduat ${ayYaz(ay)} aylık gider; senin kuralın en az ${ayYaz(k.alt)} ay.`});continue;
    }
    if(!(d.toplam>0)||d.eksikFiyat){out.push({kural:k,durum:"veri_yok",mevcut:null,aciklama:d.toplam>0?"Bazı varlıkların fiyatı henüz yok; oranlar hesaplanamıyor.":"Henüz değeri hesaplanan varlık yok."});continue;}
    if(k.tur==="sinif"){
      const o=d.siniflar[k.hedef].oran,y=o*100,uy=y>=k.alt-1e-9&&y<=k.ust+1e-9;
      out.push({kural:k,durum:uy?"uyuyor":"disinda",mevcut:o,aciklama:`${SINIF_AD[k.hedef]} ${yz(o)}, senin bandın %${k.alt}–%${k.ust}.`});
    }else if(k.tur==="tek"){
      const xs=d.satirlar.filter(s=>s.deger!=null).map(s=>({s,o:s.deger/d.toplam})).sort((a,b)=>b.o-a.o),asan=xs.filter(x=>x.o*100>k.ust+1e-9);
      if(asan.length)for(const x of asan)out.push({kural:k,durum:"disinda",mevcut:x.o,aciklama:`${x.s.ad} ${yz(x.o)}, senin sınırın %${k.ust}.`});
      else out.push({kural:k,durum:"uyuyor",mevcut:xs[0]?xs[0].o:null,aciklama:`Hiçbir varlık %${k.ust} sınırını geçmiyor${xs[0]?` (en büyük: ${xs[0].s.ad} ${yz(xs[0].o)})`:""}.`});
    }
  }
  return out;
}

const aylikOran=y=>Math.pow(1+(Number(y)||0)/100,1/12)-1;
// Her ay önce getiri işler, sonra katkı eklenir (ozgurlukSuresi ile aynı sıra). Tutarlar kuruş.
export function projeksiyon({baslangic=0,aylik=0,ay,getiriYillik=0,enflasyonYillik=0}){
  if(!Number.isInteger(ay)||ay<1||ay>600)return null;
  const r=aylikOran(getiriYillik);let b=baslangic;
  for(let i=0;i<ay;i++)b=b*(1+r)+aylik;
  return {nominal:Math.round(b),reel:Math.round(b/Math.pow(1+(Number(enflasyonYillik)||0)/100,ay/12)),katki:baslangic+aylik*ay};
}
export function hedefIcinAylik({hedef,baslangic=0,ay,getiriYillik=0}){
  const r=aylikOran(getiriYillik),g=Math.pow(1+r,ay),A=r>0?(g-1)/r:ay;
  return Math.max(0,Math.ceil((hedef-baslangic*g)/A));
}
// Basit faiz; anapara kuruş, oranlar %. tufeYillik ondalık (0.30 = %30) ya da null.
export function mevduatHesabi({anapara,faizYillik,gun,stopaj,tufeYillik=null}){
  const brut=Math.round(anapara*faizYillik/100*gun/365),stopajTutar=Math.round(brut*stopaj/100),net=brut-stopajTutar,netYillik=net/anapara*365/gun;
  return {brut,stopajTutar,net,netYillik,reelYillik:tufeYillik==null?null:(1+netYillik)/(1+tufeYillik)-1};
}
export function tufeYillik(tufe){
  const s=tufe[tufe.length-1];if(!s)return null;
  const o=tufe.find(x=>x.ay===ayGeri(s.ay,12));
  return o&&o.deger>0?s.deger/o.deger-1:null;
}
```

`scripts/build.mjs` dosyasındaki liste `["core.js","dazai.js","harcama.js","piyasa.js","varlik.js"]` olur.
`.gitignore` dosyasına iki satır eklenir: `public/piyasa.js` ve `public/varlik.js`.

- [ ] **Adım 5: Testleri çalıştır**

Çalıştır: `cd diogenes/app && npm test`
Beklenen: Önceki 50 testin ve 5 yeni testin hepsi geçer (55/55).

- [ ] **Adım 6: Commit**

```bash
cd diogenes/app && npm run build
git add src/core.js src/varlik.js tests/varlik.test.js package.json scripts/build.mjs .gitignore
git commit -m "Diogenes varliklar: dogrulama, degerleme, politika kontrolu ve hesap makineleri (saf)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Migrasyon, worker ve duman testi

**Dosyalar:**
- Oluştur: `diogenes/app/migrations/0005_varliklar.sql`
- Değiştir: `diogenes/app/src/worker.js`
- Değiştir: `diogenes/app/scripts/duman.mjs`

**Arayüzler:**
- Kullanır (Task 1): `degerle`, `politikaKontrol`, `tufeYillik`; `listeDogrula("varliklar"|"politika")`
- Üretir:
  - `GET /api/durum` yanıtına eklenen alanlar:
    - `varlik: {satirlar, toplam, siniflar, eksikFiyat, politika: [...]}`
    - `varliklar` (ham satırlar)
    - `politika` (ham kurallar)
    - `piyasaVarsayim: {tufeYillik, mevduat}`
  - `GET /api/izleme-listesi` → `{izleme: [{tur, kod}]}`. İzleme listesine varlıklardaki fon ve hisse kodları da eklenir; tür `fon` ya da `bist` olur, kod önekisizdir.

- [ ] **Adım 1: Duman testini genişlet (başarısız olacak)**

`scripts/duman.mjs` içinde `console.log("Duman testi GEÇTİ");` satırından hemen önce:

```js
// ---- Varlıklar
const gramF=(await tamam("/api/piyasa")).pano.gruplar.flatMap(g=>g.kartlar).find(k=>k.kod==="GRAM").deger;
await tamam("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:[
  {tur:"altin_gram",ad:"Gram",miktar:"2"},{tur:"tl",ad:"Nakit",miktar:"1.000"},{tur:"fon",ad:"AFT fonu",kod:"aft",miktar:"10"}]}});
let dv=await tamam("/api/durum");
assert.deepEqual(dv.varliklar.map(x=>x.kod),["GRAM","","FON:AFT"]);
const gramS=dv.varlik.satirlar.find(s=>s.ad==="Gram");
assert.equal(gramS.deger,Math.round(2*gramF*100),"gram değeri sabah fiyatıyla");
assert.equal(dv.varlik.satirlar.find(s=>s.ad==="AFT fonu").durum,"fiyat_yok");
assert.equal(dv.varlik.toplam,gramS.deger+100000);
assert.ok("tufeYillik" in dv.piyasaVarsayim&&"mevduat" in dv.piyasaVarsayim);
const izl=await fetch(TABAN+"/api/izleme-listesi",{headers:{"x-piyasa-key":vars.PIYASA_KEY}}).then(r=>r.json());
assert.ok(izl.izleme.some(x=>x.tur==="fon"&&x.kod==="AFT"),"varlıktaki fon fiyat toplama listesinde");
assert.equal(izl.izleme.filter(x=>x.tur==="fon"&&x.kod==="AFT").length,1);
await tamam("/api/liste",{method:"PUT",govde:{tablo:"politika",satirlar:[{tur:"acil",alt:"24"},{tur:"tek",ust:"10"}]}});
dv=await tamam("/api/durum");
assert.deepEqual(dv.varlik.politika.map(x=>x.durum),[dv.durum&&dv.aylikToplam>0?"disinda":"veri_yok","veri_yok"],"acil fon kuralı; fon fiyatı yokken tek varlık veri_yok");
assert.equal((await istek("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:[{tur:"altin_gram",ad:"x",miktar:"0,1234"}]}})).status,400);
```

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör**

Çalıştır: scratchpad yardımcısıyla `cp src/worker.js $SP/w.js && bash $SP/calistir.sh $SP/w.js`
Beklenen: FAIL. `/api/liste` 400 döner (`Bilinmeyen liste` değil, `no such table: varliklar` ya da `dv.varliklar` undefined).

- [ ] **Adım 3: Migrasyonu yaz**

`migrations/0005_varliklar.sql`:

```sql
-- Varlıklar kendi biriminde (gram, adet, dolar, TL); TL değeri günlük fiyatla hesaplanır. Politika: Diyar'ın kendi kuralları.
CREATE TABLE varliklar (id INTEGER PRIMARY KEY, tur TEXT NOT NULL, ad TEXT NOT NULL, kod TEXT NOT NULL DEFAULT '', miktar REAL NOT NULL,
  alis_tarihi TEXT, maliyet_kurus INTEGER, faiz_yillik REAL, vade_bitis TEXT, sira INTEGER NOT NULL DEFAULT 0);
CREATE TABLE politika (id INTEGER PRIMARY KEY, tur TEXT NOT NULL, hedef TEXT NOT NULL DEFAULT '', alt REAL, ust REAL);
-- Eski TL tutarlı birikimler TL varlığı olur; altın/döviz/fon olanlar adlarından tanınsın diye "(TL tutar)" alır.
INSERT INTO varliklar(tur,ad,kod,miktar,sira)
  SELECT 'tl', CASE WHEN tur IN ('altin','doviz','fon') THEN substr(ad,1,28)||' (TL tutar)' ELSE ad END, '', tutar_kurus/100.0, id
  FROM birikimler WHERE tutar_kurus>0 ORDER BY id;
```

- [ ] **Adım 4: `worker.js` değişiklikleri**

(a) Import satırları:
- `core.js` import'una `SINIFLAR` gerekmez, değişmez.
- `harcama.js` import satırının altına şu eklenir:

```js
import {degerle,politikaKontrol,tufeYillik} from "./varlik.js";
```

(b) `veriYukle` içinde:
- Promise.all dizisine iki sorgu eklenir: `q("SELECT * FROM varliklar ORDER BY sira,id")` ve `q("SELECT * FROM politika ORDER BY id")`.
- Sol taraftaki adlar listesinin sonuna `varliklar,politika` eklenir.
- `v={…}` nesnesine `varliklar,politika` eklenir.

(c) `durumYaniti` içinde, `const esleme=` satırının altına:

```js
  const kodlar=[...new Set(v.varliklar.map(x=>x.kod).filter(Boolean))];
  const fiyatSatir=kodlar.length?await hepsi(env,`SELECT p.kod,p.deger,p.gun FROM piyasa p JOIN (SELECT kod,MAX(gun) AS g FROM piyasa WHERE durum='ok' AND kod IN (${kodlar.map(()=>"?").join(",")}) GROUP BY kod) s ON p.kod=s.kod AND p.gun=s.g`,...kodlar):[];
  const tufe=await hepsi(env,"SELECT ay,deger FROM piyasa_aylik WHERE kod='TUFE' ORDER BY ay");
  const mevduatSon=await env.DB.prepare("SELECT deger FROM piyasa_aylik WHERE kod='MEVDUAT' ORDER BY ay DESC LIMIT 1").first();
  const deg=degerle(v.varliklar,Object.fromEntries(fiyatSatir.map(r=>[r.kod,{deger:r.deger,gun:r.gun}])),bugun,tufe);
```

Döndürülen nesnenin sonuna, `tahmin:{…}` alanının arkasına:

```js
,varlik:{...deg,politika:politikaKontrol(deg,v.politika,v.mctx.aylikToplam)},varliklar:v.varliklar,politika:v.politika,piyasaVarsayim:{tufeYillik:tufeYillik(tufe),mevduat:mevduatSon?mevduatSon.deger:null}
```

(d) `LISTE_VERI` nesnesine şu eklenir: `varliklar:"varliklar",politika:"politika"`.

(e) `piyasaApi` içindeki `/api/izleme-listesi` satırı şununla değiştirilir:

```js
    if(url.pathname==="/api/izleme-listesi"&&req.method==="GET"){
      // Sahip olunan fon ve hisselerin fiyatı da toplansın (pano yalnız izleme listesini gösterir).
      const [iz,vr]=await Promise.all([hepsi(env,"SELECT tur,kod FROM izleme ORDER BY sira,id"),hepsi(env,"SELECT kod FROM varliklar WHERE kod LIKE 'FON:%' OR kod LIKE 'BIST:%' ORDER BY sira,id")]);
      const gor=new Set(iz.map(x=>`${x.tur}:${x.kod}`)),ek=[];
      for(const {kod} of vr){const [on,k]=kod.split(":"),tur=on==="FON"?"fon":"bist";if(!gor.has(`${tur}:${k}`)){gor.add(`${tur}:${k}`);ek.push({tur,kod:k});}}
      return json({izleme:[...iz,...ek]});
    }
```

- [ ] **Adım 5: Testleri çalıştır**

Çalıştır: `npm test`, ardından `cp src/worker.js $SP/w.js && bash $SP/calistir.sh $SP/w.js`
Beklenen: 55/55 geçer ve duman testi `Duman testi GEÇTİ` yazar.

- [ ] **Adım 6: Commit**

```bash
git add migrations/0005_varliklar.sql src/worker.js scripts/duman.mjs
git commit -m "Diogenes varliklar: tablolar, birikim tasimasi, durum degerlemesi ve politika, fiyat listesi birlesimi

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Arayüz: Varlıklar sekmesi, formlar ve hesap makineleri

**Dosyalar:**
- Değiştir: `diogenes/app/public/app.js`
- Değiştir: `diogenes/app/public/index.html` (CSS)
- Değiştir: `diogenes/app/public/sw.js` (önbellek v4)

**Arayüzler:**
- Kullanır:
  - `D.varlik`, `D.varliklar`, `D.politika`, `D.piyasaVarsayim` (Task 2)
  - `/core.js`: `VARLIK_TURLERI`, `SINIFLAR`
  - `/varlik.js`: `projeksiyon`, `mevduatHesabi`, `hedefIcinAylik`
- Üretir: Kullanıcıya görünen ekran. Başka bir görev bu görevin çıktısını kullanmaz.

- [ ] **Adım 1: Import, sekme adı, liste tanımları**

2. satırdaki import şu olur:

```js
import {tl,kurusa,ayAdi,ozgurlukSuresi,VARSAYILAN_MERDIVEN,VARLIK_TURLERI,SINIFLAR,ondalikOku} from "/core.js";
import {projeksiyon,mevduatHesabi,hedefIcinAylik} from "/varlik.js";
```

`SEKMELER` içindeki `["hedefler","Hedefler"]` → `["hedefler","Varlıklar"]`.

`LISTELER` içindeki `birikimler:{…},` girdisi (iki satır) şununla değiştirilir:

```js
  varliklar:{baslik:"Varlıklar",yeni:{tur:"tl",ad:"",kod:"",miktar:""},alanlar:[["tur","Tür","varlik"],["ad","Ad"],["kod","Kod (fon/hisse/USD)"],["miktar","Miktar (ör. 5,25)","para"]],
    kaynak:()=>D.varliklar||[],donustur:varlikSatiri},
  politika:{baslik:"Politika kuralları",yeni:{tur:"sinif",hedef:"altin",alt:"",ust:""},alanlar:[["tur","Kural","politika"],["hedef","Sınıf","sinif"],["alt","En az (% / ay)","para"],["ust","En çok (%)","para"]],
    kaynak:()=>D.politika||[],donustur:r=>({id:r.id,tur:r.tur,hedef:r.hedef||"altin",alt:r.alt==null?"":String(r.alt).replace(".",","),ust:r.ust==null?"":String(r.ust).replace(".",",")})},
```

`LISTELER` tanımının hemen önüne (bu işlev hem listede hem formda kullanılır):

```js
// Sunucudaki varlık satırı → düzenlenebilir satır (kod öneksiz, sayılar virgüllü). Gizli alanlar da taşınır ki liste kaydı onları silmesin.
const sayiYaz=x=>x==null?"":String(x).replace(".",",");
const varlikSatiri=r=>({id:r.id,tur:r.tur,ad:r.ad,kod:r.tur==="doviz"?r.kod.replace(/TRY$/,""):r.kod.replace(/^(FON|BIST):/,""),miktar:sayiYaz(r.miktar),
  alis_tarihi:r.alis_tarihi||"",maliyet:r.maliyet_kurus==null?"":tlYaz(r.maliyet_kurus),faiz:sayiYaz(r.faiz_yillik),vade_bitis:r.vade_bitis||""});
```

`listeEditoru` içindeki `girdi` işlevinde, `if(tur==="tur")…` satırı şu üç satırla değiştirilir:

```js
    if(tur==="varlik")return h("select",{"aria-label":etiket,onchange:degis},VARLIK_TURLERI.map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    if(tur==="politika")return h("select",{"aria-label":etiket,onchange:degis},[["sinif","Sınıf bandı"],["tek","Tek varlık sınırı"],["acil","Acil fon (ay)"]].map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    if(tur==="sinif")return h("select",{"aria-label":etiket,onchange:degis},SINIFLAR.map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
```

`listeEditoru` içindeki `temiz` satırı şu olur (yalnızca seçim kutusu dolu satırlar düşsün):

```js
  const SECIM=new Set(["zarf","izleme","varlik","politika","sinif"]);
  const temiz=()=>satirlar.filter(r=>L.alanlar.some(([k,,t])=>!SECIM.has(t)&&String(r[k]??"").trim()));
```

`ADIMLAR` içindeki birikimler satırı şununla değiştirilir:

```js
  ["varliklar","Şu anki birikimin","Her varlığı kendi biriminde yaz: TL tutarı, gram, adet ya da dolar. Fon ve hisse için kodu (ör. TTE, THYAO), döviz için USD ya da EUR yaz. Ondalık için virgül: 5,25. Yoksa satırı sil."],
```

`ayarlarEkrani` içindeki liste dizisinde `"birikimler"` → `"varliklar"`.

- [ ] **Adım 2: Varlık formu**

`hedeflerEkrani` işlevinden hemen önce:

```js
const MIKTAR_ETIKET={tl:"Tutar (₺)",mevduat:"Anapara (₺)",altin_gram:"Gram",altin_ceyrek:"Adet",doviz:"Miktar",fon:"Adet",hisse:"Adet"};
function varlikFormu(id=null){
  const tum=(D.varliklar||[]).map(varlikSatiri),r=id==null?{tur:"tl",ad:"",kod:"",miktar:"",alis_tarihi:"",maliyet:"",faiz:"",vade_bitis:""}:tum.find(x=>x.id===id);
  const turG=h("select",{name:"tur"},VARLIK_TURLERI.map(([v,a])=>h("option",{value:v,selected:v===r.tur},a)));
  const kodA=alan("Kod (ör. TTE, THYAO)",h("input",{name:"kod",value:r.kod,maxlength:12,autocapitalize:"characters"}));
  const dovA=alan("Para birimi",h("select",{name:"doviz"},[["USD","Dolar ($)"],["EUR","Euro (€)"]].map(([v,a])=>h("option",{value:v,selected:v===r.kod},a))));
  const faizA=alan("Yıllık faiz (%)",h("input",{name:"faiz",inputmode:"decimal",value:r.faiz}));
  const vadeA=alan("Vade bitişi",h("input",{name:"vade_bitis",type:"date",value:r.vade_bitis}));
  const miktarEt=h("span",{});
  const goster=()=>{const t=turG.value;kodA.hidden=!(t==="fon"||t==="hisse");dovA.hidden=t!=="doviz";faizA.hidden=vadeA.hidden=t!=="mevduat";miktarEt.textContent=MIKTAR_ETIKET[t];};
  turG.addEventListener("change",goster);
  let arka;
  arka=sayfa(id==null?"Varlık ekle":"Varlığı düzenle",[
    alan("Tür",turG),alan("Ad",h("input",{name:"ad",required:true,maxlength:40,value:r.ad})),kodA,dovA,
    h("label",{},miktarEt,h("input",{name:"miktar",inputmode:"decimal",required:true,placeholder:"ör. 5,25",value:r.miktar})),faizA,vadeA,
    alan("Alış tarihi (isteğe bağlı)",h("input",{name:"alis_tarihi",type:"date",value:r.alis_tarihi})),
    alan("Toplam maliyet ₺ (isteğe bağlı)",h("input",{name:"maliyet",inputmode:"decimal",value:r.maliyet})),
    id!=null&&h("button",{type:"button",class:"tehlike",onclick:()=>{if(confirm("Bu varlık silinsin mi?")){arka.remove();is(()=>api("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:tum.filter(x=>x.id!==id)}}),"Silindi.");}}},"Sil"),
  ],async f=>{
    const t=f.get("tur"),yeni={id:id??undefined,tur:t,ad:f.get("ad"),kod:t==="doviz"?f.get("doviz"):f.get("kod"),miktar:f.get("miktar"),
      alis_tarihi:f.get("alis_tarihi"),maliyet:f.get("maliyet"),faiz:f.get("faiz"),vade_bitis:f.get("vade_bitis")};
    await api("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:id==null?[...tum,yeni]:tum.map(x=>x.id===id?yeni:x)}});
    bildir("Kaydedildi.");
  });
  goster();
}
```

- [ ] **Adım 3: Varlıklar ekranı (`hedeflerEkrani` yerine)**

`hedeflerEkrani` işlevi tamamen şununla değiştirilir:

```js
const miktarYaz=s=>s.tur==="tl"?"":s.tur==="mevduat"?(s.faiz_yillik!=null?`yıllık %${sayiYaz(s.faiz_yillik)}`:""):`${s.miktar.toLocaleString("tr-TR",{maximumFractionDigits:6})} ${s.birim}`;
function varlikDetay(s){
  const p=[miktarYaz(s)];
  if(s.durum==="eski")p.push(`eski fiyat (${s.fiyatGun.slice(8)}.${s.fiyatGun.slice(5,7)})`);
  if(s.durum==="fiyat_yok")p.push("fiyat yarın sabah gelir");
  if(s.kar!=null)p.push(`${s.kar>=0?"+":""}${tl(s.kar)} (${yuzdeYaz(s.karOran)}${s.reelOran!=null?`, reel ${yuzdeYaz(s.reelOran)}`:""})`);
  return p.filter(Boolean).join(" · ");
}
function hesapMakineleri(V){
  const P=D.piyasaVarsayim||{},yzd=x=>x==null?"":sayiYaz(Math.round(x*1000)/10),say=el=>ondalikOku(el.value);
  const g=(ad,deger="")=>h("input",{inputmode:"decimal",value:deger,"aria-label":ad}),not=h("small",{},"Varsayımlarla yapılmış hesap; tavsiye değil.");
  const pBas=g("Başlangıç",tlYaz(V.toplam)),pAy=g("Aylık ek"),pSure=g("Süre (ay)","24"),pGet=g("Getiri"),pEnf=g("Enflasyon",yzd(P.tufeYillik)),pSon=h("p",{class:"sayac"});
  const p=()=>{const ay=Math.round(say(pSure)),r=pGet.value.trim()?projeksiyon({baslangic:kurusa(pBas.value)||0,aylik:kurusa(pAy.value)||0,ay,getiriYillik:say(pGet),enflasyonYillik:say(pEnf)||0}):null;
    pSon.textContent=r?`${ay} ay sonra ${tl(r.nominal)}; bugünün parasıyla ${tl(r.reel)} (koyduğun ${tl(r.katki)}).`:"Süreyi (1–600 ay) ve beklediğin yıllık getiriyi gir.";};
  const mAna=g("Anapara"),mFaiz=g("Faiz",P.mevduat==null?"":sayiYaz(P.mevduat)),mGun=g("Gün","32"),mSto=g("Stopaj",sakla.oku("stopaj")||""),mSon=h("p",{class:"sayac"});
  const m=()=>{sakla.yaz("stopaj",mSto.value);const a=kurusa(mAna.value),f=say(mFaiz),gn=Math.round(say(mGun)),s=say(mSto);
    if(!(a>0&&f>=0&&gn>0&&s>=0)){mSon.textContent=mSto.value.trim()?"Anapara, faiz ve gün gir.":"Güncel stopaj oranını bankandan kontrol edip yaz.";return;}
    const r=mevduatHesabi({anapara:a,faizYillik:f,gun:gn,stopaj:s,tufeYillik:P.tufeYillik??null});
    mSon.textContent=`Brüt ${tl(r.brut)}, stopaj ${tl(r.stopajTutar)}, net ${tl(r.net)}. Net yıllık ${yuzdeYaz(r.netYillik).replace("+","")}${r.reelYillik!=null?`; son 12 ay TÜFE'ye göre reel ${yuzdeYaz(r.reelYillik)}`:""}.`;};
  const hHed=g("Hedef"),hSure=g("Süre (ay)","36"),hGet=g("Getiri"),hSon=h("p",{class:"sayac"});
  const hh=()=>{const hd=kurusa(hHed.value),ay=Math.round(say(hSure));
    if(!(hd>0&&ay>=1&&ay<=600&&hGet.value.trim())){hSon.textContent="Hedef tutarı, süreyi ve beklediğin yıllık getiriyi gir.";return;}
    const a=hedefIcinAylik({hedef:hd,baslangic:V.toplam,ay,getiriYillik:say(hGet)});
    hSon.textContent=a===0?"Mevcut birikim hedefe yetiyor.":`Ayda yaklaşık ${tl(a)} (mevcut ${tl(V.toplam)} ile başlayarak).`;};
  for(const [els,fn] of [[[pBas,pAy,pSure,pGet,pEnf],p],[[mAna,mFaiz,mGun,mSto],m],[[hHed,hSure,hGet],hh]])for(const e of els)e.addEventListener("input",fn);
  p();m();hh();
  return h("section",{class:"kart"},h("h2",{},"Hesap makineleri"),
    h("details",{open:true},h("summary",{},"Birikim projeksiyonu"),alan("Başlangıç (₺)",pBas),alan("Aylık ek (₺)",pAy),alan("Süre (ay)",pSure),alan("Beklenen yıllık getiri (%)",pGet),alan("Yıllık enflasyon varsayımı (%)",pEnf),pSon),
    h("details",{},h("summary",{},"Mevduat hesabı"),alan("Anapara (₺)",mAna),alan("Yıllık faiz (%)",mFaiz),alan("Vade (gün)",mGun),alan("Stopaj (%)",mSto),mSon),
    h("details",{},h("summary",{},"Hedefe aylık ne gerekir?"),alan("Hedef (₺)",hHed),alan("Süre (ay)",hSure),alan("Beklenen yıllık getiri (%)",hGet),hSon),not);
}
function hedeflerEkrani(){
  const V=D.varlik,S=V.siniflar;
  const birikim=V.toplam+D.merdiven.reduce((t,b)=>t+b.biriken_kurus,0);
  const yillik=D.aylikToplam*12,hedef=yillik*25,oran=yillik?Math.min(100,Math.round(birikim*0.04/yillik*1000)/10):0;
  const planGelir=D.gelirPlani.reduce((t,g)=>t+g.tutar_kurus,0);
  const ekG=h("input",{inputmode:"decimal",value:tlYaz(Math.max(0,planGelir-D.aylikToplam))});
  const sonuc=h("p",{class:"sayac"});
  const hesapla=()=>{
    const ek=kurusa(ekG.value)||0,s=ozgurlukSuresi(birikim,ek,D.getiri,hedef);
    sonuc.textContent=!yillik?"Önce zarflarını kur."
      :s===null?"Bu tempoyla 50 yılda ulaşılmıyor."
      :`Ayda ${tl(ek)} ile yaklaşık ${Math.floor(s/12)} yıl ${s%12} ay. Yıllık getiri varsayımı %${D.getiri} (Ayarlar'dan değişir). Tavsiye değil, hesap.`;
  };
  ekG.addEventListener("input",hesapla);hesapla();
  const polEd=listeEditoru("politika");
  return h("main",{},
    h("section",{class:"kart"},h("h2",{},"Varlıklarım"),h("div",{class:"buyuk"},tl(V.toplam)),
      V.toplam>0&&h("div",{class:"yigin"},SINIFLAR.map(([k])=>S[k].oran?h("i",{class:"s-"+k,style:`width:${(S[k].oran*100).toFixed(1)}%`}):null)),
      h("div",{class:"lejant"},SINIFLAR.map(([k,a])=>h("span",{},h("i",{class:"s-"+k}),`${a} ${S[k].oran==null?"—":"%"+Math.round(S[k].oran*100)}`))),
      h("ul",{class:"gecmis"},V.satirlar.length?V.satirlar.map(s=>h("li",{onclick:()=>varlikFormu(s.id)},h("span",{},s.ad,h("small",{},varlikDetay(s))),h("b",{},s.deger==null?"—":tl(s.deger)))):h("li",{},"Henüz varlık yok.")),
      h("div",{class:"islemler"},h("button",{onclick:()=>varlikFormu()},"+ Varlık"))),
    h("section",{class:"kart"},h("h2",{},"Politikam"),
      V.politika.length?h("ul",{class:"politika"},V.politika.map(x=>h("li",{class:x.durum},h("span",{},x.durum==="uyuyor"?"✓":x.durum==="disinda"?"!":"…"),x.aciklama)))
        :h("p",{},"Henüz kural koymadın. Örnek kural türleri: sınıf bandı, tek varlık sınırı, acil durum fonu."),
      h("details",{},h("summary",{},"Kuralları düzenle"),polEd.el,h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>is(polEd.kaydet,"Kaydedildi.")},"Kaydet"))),
      h("small",{},"Kuralları sen koyarsın; Diogenes yalnız uyup uymadığını gösterir.")),
    h("section",{class:"kart"},h("h2",{},"Finansal özgürlük"),h("div",{class:"buyuk"},`%${oran}`),h("div",{class:"cubuk"},h("i",{style:`width:${oran}%`})),
      h("small",{},`Birikim ${tl(birikim)} · Hedef ${tl(hedef)} (yıllık zarf giderinin 25 katı, %4 kuralı)`),alan("Aylık ek birikim (₺)",ekG),sonuc),
    h("section",{class:"kart"},h("h2",{},"Hedef merdiveni"),h("ol",{class:"merdiven"},D.merdiven.map(b=>{
      const o=b.hedef?Math.min(100,Math.round(b.biriken_kurus/b.hedef*100)):0;
      return h("li",{class:b.tamam?"tamam":""},
        h("div",{class:"zarf-ust"},h("span",{},(b.tamam?"✓ ":"")+b.ad),h("b",{},b.hedef===null?tl(b.biriken_kurus):`${tl(b.biriken_kurus)} / ${tl(b.hedef)}`)),
        b.hedef!==null&&b.hedef>0&&h("div",{class:"cubuk"},h("i",{style:`width:${o}%`})));
    }))),
    hesapMakineleri(V));
}
```

`yuzdeYaz` ve `degerYaz` dosyada daha aşağıda `const` olarak tanımlı. Bunlar yalnızca ekran çizilirken çağrılır, modül yüklendikten sonra kullanıldıkları için sorun olmaz.

- [ ] **Adım 4: CSS ve service worker**

`index.html` stil bloğunun sonuna:

```css
[hidden]{display:none!important}
.yigin{display:flex;height:10px;border-radius:999px;overflow:hidden;background:var(--kart2);margin:8px 0}.yigin i{display:block;height:100%}
.lejant{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--soluk)}.lejant i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:middle}
.s-tl{background:#60a5fa}.s-altin{background:#f59e0b}.s-doviz{background:#34d399}.s-fon_hisse{background:#a78bfa}
ul.politika{list-style:none;padding:0;margin:0}ul.politika li{display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--cizgi)}ul.politika li span{width:16px;text-align:center}
ul.politika li.disinda span{color:var(--eksi)}ul.politika li.uyuyor span{color:#4ade80}ul.politika li.veri_yok{color:var(--soluk)}
.kart details{margin:8px 0}.kart details summary{cursor:pointer;font-weight:600}
```

`sw.js` içinde `const C="diogenes-v3";` → `const C="diogenes-v4";`.

- [ ] **Adım 5: Tarayıcıda doğrula**

1. Sunucuyu aç: `cp src/worker.js $SP/w.js`, ardından temiz veritabanı ve `wrangler dev --test-scheduled --port 8787 --var AUTH_PASSWORD:yerel-arayuz-testi`, ardından `node scripts/duman.mjs`.
2. Giriş: login yerine `localhost`'ta `fetch('/api/login',{password:'yerel-arayuz-testi'})`.
3. `/?sekme=hedefler` adresinde şunları kontrol et:
   - (a) "Varlıklarım" toplamı, yığın çubuğu ve lejant görünüyor.
   - (b) "+ Varlık" ile mevduat seçince faiz ve vade alanları açılıyor, fon seçince kod alanı açılıyor. Çeyrek altın ekleyince liste güncelleniyor.
   - (c) Satıra dokununca düzenleme formu açılıyor.
   - (d) Politika kuralları kaydediliyor; boş bir satır hata vermiyor.
   - (e) Hesap makineleri: getiri girilince sonuç çıkıyor; stopaj sayfa yenilense de hatırlanıyor.
   - (f) 375 px genişlikte `scrollWidth` = 375.
   - (g) Konsolda uygulama hatası yok.

Beklenen: a–g'nin hepsi sağlanır.

- [ ] **Adım 6: Commit**

```bash
git add public/app.js public/index.html public/sw.js
git commit -m "Diogenes varliklar: Varliklar sekmesi, varlik formu, politika ve hesap makineleri

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Yayın (Diyar'ın onayıyla)

**Dosyalar:** yok; yalnızca komutlar çalıştırılır. Bu görev başlamadan durulur ve onay istenir.

- [ ] **Adım 1: Taşıma öncesi sayım**

Çalıştır: `node node_modules/wrangler/bin/wrangler.js d1 execute diogenes --remote --command "SELECT COUNT(*) AS n FROM birikimler WHERE tutar_kurus>0"`
Beklenen: N (sayı not edilir).

- [ ] **Adım 2: Migrasyon ve doğrulama**

Çalıştır: `node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --remote`
Ardından: `… d1 execute diogenes --remote --command "SELECT COUNT(*) AS n FROM varliklar"`
Beklenen: `0005_varliklar.sql` ✅ ve varlık sayısı = N.

- [ ] **Adım 3: Deploy, canlı kontrol, notlar, push**

1. `npm run deploy`
2. `curl -s -o /dev/null -w "%{http_code}" https://diogenes.diyarross.com/api/durum` → `401`
3. Spec'e "§12 Uygulama notları" eklenir.
4. Commit edilir ve `git push origin claude/daily-increases-site-gumybo` yapılır.
