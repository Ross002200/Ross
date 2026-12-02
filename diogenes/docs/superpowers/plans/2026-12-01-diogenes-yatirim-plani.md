# Diogenes Yatırım Planım Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yatırım basamağına düşen parayı Diyar'ın paylarına bölmek, bekleyeni izlemek ve alımı varlığa işlemek.

**Architecture:** Hesaplar saf `src/yatirim.js` içindedir (core'u import etmez; core onu import eder). Paylaştırma mevcut öneri akışına `yatirim` türü olarak girer. Alım ve iptal iki yeni uçtur; alım tek D1 partisidir.

**Tech Stack:** Cloudflare Worker + D1, vanilla JS, `node --test`, wrangler 4.92.0.

**Spec:** `diogenes/docs/superpowers/specs/2026-12-01-diogenes-yatirim-plani-design.md`

## Global Constraints

- Para tam sayı kuruş; oran yüzde, en çok 2 ondalık; tarih İstanbul günü.
- Pay önerisi, örnek yüzde, "al/sat" ya da zamanlama yorumu yok. Arayüzde "Aldım" yalnız geçmiş bir işlemi bildirir.
- Depo herkese açık: testlerde uydurma ad ve tutar.
- Yeni paket yok. Commit, push, uzak migrasyon ve deploy Diyar'ın onayına kadar YAPILMAZ; bu yüzden görevlerde commit adımı yoktur.
- Çalışma klasörü `D:\Claude\diogenes\app`. Testler: `npm test`.

## Review Focus

1. İki sekmeden aynı paya farklı `istek_id` ile alım → bekleyen ve biriken eksiye düşmez (Görev 3, SQL içinde `MIN`).
2. Yatırım basamağı silinip yeni basamak aynı kimliği alırsa → plan sessizce ona bağlanmaz (Görev 3).
3. Biriken elle düşürülmüşse → alım reddedilir, varlık yazılmaz (Görev 3).
4. Kart beklerken paylar değişirse → onay güncel paylarla böler, görünen ile yazılan aynı hesaptan gelir (Görev 2).
5. Bildirim servisi hata verirse → anahtar yazılmaz, zamanlayıcının kalanı çalışır (Görev 3).

---

### Task 1: Saf hesaplar

**Files:**
- Create: `src/yatirim.js`, `tests/yatirim.test.js`
- Modify: `package.json` (test listesine `tests/yatirim.test.js`), `scripts/build.mjs` (kopya listesine `yatirim.js`)

**Interfaces — Produces:**
- `bol(tutar, paylar) → [{pay_id, ad, tutar}]`
- `planDurumu(merdiven, paylar, basamakId)`; `merdiven` satırlarında `hedef` ve `tamam` varsa `onceki` dolar. Döner: `{basamak_id, basamak_ad, havuz, bekleyen, paylasilmamis, fazla, onceki}`
- `yatirimOnerisi(ay, {plan, paylar, mevcut, bekliyor}) → öneri | null`
- `payKontrol(eski, rows) → hata metni | null`
- `alimSql({istek, pay, basamakId, varlikId, tutar, miktar, tarih}) → [[sql, ...p]]`
- `hatirlatma(gun, bekleyen, gonderilmis) → {anahtar, baslik, metin} | null` (tutar metni için `yaz` işlevi parametre)

- [ ] **Step 1: Başarısız testleri yaz** — `tests/yatirim.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import {bol,planDurumu,yatirimOnerisi,payKontrol,alimSql,hatirlatma} from "../src/yatirim.js";

// Uydurma paylar (depo herkese açık).
const P=(id,oran,o)=>({id,ad:`Pay${id}`,tur:"fon",kod:`FON:AA${id}`,oran,bekleyen_kurus:0,sira:id,...o});
const M=(id,o)=>({id,ad:`B${id}`,sira:id,biriken_kurus:0,alinan_kurus:0,hedef:null,tamam:false,...o});
const top=x=>x.reduce((t,k)=>t+k.tutar,0);

test("bol: toplam korunur, artan kuruş en büyük paya, eşitlikte ilkine", () => {
  assert.deepEqual(bol(101,[P(1,30),P(2,70)]).map(x=>x.tutar),[30,71]);
  assert.deepEqual(bol(101,[P(1,50),P(2,50)]).map(x=>x.tutar),[51,50]);
  assert.deepEqual(bol(1,[P(1,33.33),P(2,33.33),P(3,33.34)]).map(x=>x.tutar),[0,0,1]);
  assert.deepEqual(bol(500,[P(1,100)]).map(x=>x.tutar),[500]);
  assert.deepEqual(bol(500,[]),[]);
  for(const t of [7,99999,123456789])assert.equal(top(bol(t,[P(1,28.57),P(2,14.29),P(3,57.14)])),t);
});

test("planDurumu: paylaşılmamış, fazla, önceki basamak, basamak yok", () => {
  const m=[M(1,{hedef:1000,biriken_kurus:400}),M(2,{biriken_kurus:900})];
  const d=planDurumu(m,[P(1,60,{bekleyen_kurus:250}),P(2,40)],2);
  assert.equal(d.havuz,900);assert.equal(d.bekleyen,250);assert.equal(d.paylasilmamis,650);assert.equal(d.fazla,false);
  assert.deepEqual(d.onceki,{ad:"B1",kalan:600});
  assert.equal(planDurumu(m,[P(1,100,{bekleyen_kurus:901})],2).fazla,true);
  assert.equal(planDurumu(m,[P(1,100,{bekleyen_kurus:901})],2).paylasilmamis,0);
  assert.equal(planDurumu(m,[],9).basamak_id,null,"silinmiş basamak");
  assert.equal(planDurumu([M(1,{tamam:true,hedef:0}),M(2)],[],2).onceki,null);
});

test("yatirimOnerisi: koşullar ve anahtar", () => {
  const plan={basamak_id:2,paylasilmamis:650},paylar=[P(1,100)],b={plan,paylar,mevcut:new Set(),bekliyor:false};
  assert.deepEqual(yatirimOnerisi("2026-02",b),{tur:"yatirim",anahtar:"yatirim:2026-02:650",detay:{ay:"2026-02"}});
  assert.equal(yatirimOnerisi("2026-02",{...b,plan:{...plan,basamak_id:null}}),null);
  assert.equal(yatirimOnerisi("2026-02",{...b,plan:{...plan,paylasilmamis:0}}),null);
  assert.equal(yatirimOnerisi("2026-02",{...b,paylar:[]}),null);
  assert.equal(yatirimOnerisi("2026-02",{...b,bekliyor:true}),null);
  const red=new Set(["yatirim:2026-02:650"]);
  assert.equal(yatirimOnerisi("2026-02",{...b,mevcut:red}),null,"reddedilen tutar");
  assert.ok(yatirimOnerisi("2026-03",{...b,mevcut:red}),"yeni ay");
});

test("payKontrol: bekleyeni olan pay silinemez, türü/kodu değişmez", () => {
  const eski=[P(1,50,{bekleyen_kurus:5}),P(2,50)];
  assert.match(payKontrol(eski,[P(2,100)]),/bekleyen/);
  assert.match(payKontrol(eski,[P(1,50,{kod:"FON:ZZ"}),P(2,50)]),/bekleyen/);
  assert.equal(payKontrol(eski,[P(1,80),P(2,20)]),null);
  assert.equal(payKontrol(eski,[P(1,100)]),null,"bekleyeni olmayan silinebilir");
});

test("alimSql: yeni varlık, mevcut varlık, tutar sınırı SQL içinde", () => {
  const g={istek:"i1",pay:P(1,100,{bekleyen_kurus:500}),basamakId:2,varlikId:null,tutar:600,miktar:1.5,tarih:"2026-02-10"};
  const s=alimSql(g);
  assert.match(s[0][0],/INSERT INTO yatirim_alim.*SELECT.*MIN\(\?,bekleyen_kurus\)/s);
  assert.match(s[1][0],/UPDATE merdiven SET biriken_kurus=biriken_kurus-\(SELECT dusulen_kurus/);
  assert.match(s[2][0],/UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus-/);
  assert.deepEqual(s[3],["INSERT INTO varliklar(tur,ad,kod,miktar,alis_tarihi,maliyet_kurus,sira) SELECT ?,?,?,?,?,?,COALESCE(MAX(sira),0)+1 FROM varliklar","fon","Pay1","FON:AA1",1.5,"2026-02-10",600]);
  assert.deepEqual(alimSql({...g,varlikId:7})[3],["UPDATE varliklar SET miktar=miktar+?,maliyet_kurus=CASE WHEN maliyet_kurus IS NULL THEN NULL ELSE maliyet_kurus+? END WHERE id=?",1.5,600,7]);
});

test("hatirlatma: ayın 5'inden itibaren ayda bir, yönlendiren kelime yok", () => {
  const yaz=k=>`${k/100} ₺`;
  assert.equal(hatirlatma("2026-02-04",500,new Set(),yaz),null);
  assert.equal(hatirlatma("2026-02-05",0,new Set(),yaz),null);
  const u=hatirlatma("2026-02-09",500,new Set(),yaz);
  assert.equal(u.anahtar,"yatirim:2026-02");assert.match(u.metin,/bekleyen 5 ₺ var/);
  assert.doesNotMatch(u.baslik+u.metin,/\b(al|sat|alın|satın|azalt|artır)\b/i);
  assert.equal(hatirlatma("2026-02-09",500,new Set(["yatirim:2026-02"]),yaz),null);
});
```

- [ ] **Step 2:** `node --test tests/yatirim.test.js` → Expected: FAIL, `yatirim.js` bulunamadı.

- [ ] **Step 3: `src/yatirim.js`:**

```js
// Yatırım planı: kullanıcının kendi payları (saf; ağ ve D1 yok, core'u import etmez). Tavsiye değil, hesap.
// Spec: 2026-12-01-diogenes-yatirim-plani-design.md
export function bol(tutar,paylar){
  if(!paylar.length)return [];
  const out=paylar.map(p=>({pay_id:p.id,ad:p.ad,tutar:Math.floor(tutar*Math.round(p.oran*100)/10000)}));
  let b=0;paylar.forEach((p,i)=>{if(p.oran>paylar[b].oran)b=i;});
  out[b].tutar+=tutar-out.reduce((t,x)=>t+x.tutar,0);
  return out;
}
export function planDurumu(merdiven,paylar,basamakId){
  const i=merdiven.findIndex(b=>b.id===basamakId),b=merdiven[i]||null;
  const havuz=b?b.biriken_kurus:0,bekleyen=paylar.reduce((t,p)=>t+p.bekleyen_kurus,0);
  const o=b?merdiven.slice(0,i).find(x=>!x.tamam):null;
  return {basamak_id:b?b.id:null,basamak_ad:b?b.ad:null,havuz,bekleyen,paylasilmamis:Math.max(0,havuz-bekleyen),fazla:bekleyen>havuz,
    onceki:o?{ad:o.ad,kalan:o.hedef==null?null:Math.max(0,o.hedef-o.biriken_kurus-(o.alinan_kurus||0))}:null};
}
export function yatirimOnerisi(ay,{plan,paylar,mevcut,bekliyor}){
  if(plan.basamak_id==null||!paylar.length||!(plan.paylasilmamis>0)||bekliyor)return null;
  const anahtar=`yatirim:${ay}:${plan.paylasilmamis}`;
  return mevcut.has(anahtar)?null:{tur:"yatirim",anahtar,detay:{ay}};
}
export function payKontrol(eski,rows){
  for(const e of eski.filter(p=>p.bekleyen_kurus>0)){
    const r=rows.find(x=>x.id===e.id);
    if(!r||r.tur!==e.tur||r.kod!==e.kod)return `${e.ad}: Önce bekleyen tutarı iptal et.`;
  }
  return null;
}
// Düşülecek tutar SQL içinde hesaplanır: aynı anda iki alım bekleyeni eksiye düşüremez. istek_id tekildir; tekrar partiyi bozar.
export function alimSql({istek,pay,basamakId,varlikId,tutar,miktar,tarih}){
  const d="(SELECT dusulen_kurus FROM yatirim_alim WHERE istek_id=?)";
  return [
    ["INSERT INTO yatirim_alim(istek_id,pay_id,varlik_id,tutar_kurus,dusulen_kurus,miktar,tarih) SELECT ?,id,?,?,MIN(?,bekleyen_kurus),?,? FROM yatirim_pay WHERE id=?",istek,varlikId,tutar,tutar,miktar,tarih,pay.id],
    [`UPDATE merdiven SET biriken_kurus=biriken_kurus-${d},alinan_kurus=alinan_kurus+${d} WHERE id=?`,istek,istek,basamakId],
    [`UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus-${d} WHERE id=?`,istek,pay.id],
    varlikId==null
      ?["INSERT INTO varliklar(tur,ad,kod,miktar,alis_tarihi,maliyet_kurus,sira) SELECT ?,?,?,?,?,?,COALESCE(MAX(sira),0)+1 FROM varliklar",pay.tur,pay.ad,pay.kod,miktar,tarih,tutar]
      :["UPDATE varliklar SET miktar=miktar+?,maliyet_kurus=CASE WHEN maliyet_kurus IS NULL THEN NULL ELSE maliyet_kurus+? END WHERE id=?",miktar,tutar,varlikId],
  ];
}
export function hatirlatma(gun,bekleyen,gonderilmis,yaz){
  const anahtar=`yatirim:${gun.slice(0,7)}`;
  if(Number(gun.slice(8))<5||!(bekleyen>0)||gonderilmis.has(anahtar))return null;
  return {anahtar,baslik:"Yatırım planım",metin:`Yatırım planında bekleyen ${yaz(bekleyen)} var.`};
}
```

- [ ] **Step 4:** Test listesine ve `build.mjs` kopya listesine ekle. `npm test` → Expected: PASS, 88/88.

### Task 2: Çekirdek ve migrasyon

**Files:**
- Create: `migrations/0008_yatirim_plani.sql` (spec §3 SQL'i aynen)
- Modify: `src/core.js`; Test: `tests/yatirim.test.js`

**Interfaces:**
- Consumes: `bol`, `planDurumu`.
- Produces: `LISTE_SUTUNLARI.yatirim_pay=["ad","tur","kod","oran","sira"]`; `alimDogrula(b, pay, bugun) → {istek, tutar, miktar, tarih, varlikId}`; `uygulaSql`/`oneriGorunum` ctx alanı `yatirim:{paylar, basamakId}`.

- [ ] **Step 1: Testleri ekle:**

```js
import {listeDogrula,merdivenDurumu,merdivenDagit,uygulaSql,oneriGorunum,alimDogrula} from "../src/core.js";

test("listeDogrula yatirim_pay", () => {
  const r=(oran,kod="aa1")=>({ad:"X",tur:"fon",kod,oran});
  assert.deepEqual(listeDogrula("yatirim_pay",[]),[]);
  assert.deepEqual(listeDogrula("yatirim_pay",[r("60"),r("40","bb2")]).map(x=>[x.kod,x.oran,x.sira]),[["FON:AA1",60,1],["FON:BB2",40,2]]);
  assert.equal(listeDogrula("yatirim_pay",[r("33,33"),r("33,33"),r("33,34")]).length,3);
  assert.throws(()=>listeDogrula("yatirim_pay",[r("99,99")]),/Payların toplamı %100 olmalı/);
  assert.throws(()=>listeDogrula("yatirim_pay",[r("100"),r("0")]),/0'dan büyük/);
  assert.throws(()=>listeDogrula("yatirim_pay",[r("33,333"),r("66,667")]),/2 ondalık/);
  assert.throws(()=>listeDogrula("yatirim_pay",Array.from({length:21},()=>r("1"))),/En çok 20/);
});

test("merdiven: alınan tutar hedefte sayılır; alınan yokken eski sonuç", () => {
  const mc={aylikToplam:0,borcToplam:0},b={id:1,ad:"Y",sira:1,kural:null,hedef_kurus:1000,biriken_kurus:200,alinan_kurus:800};
  assert.equal(merdivenDurumu([b],mc)[0].tamam,true);
  const iki=[{...b,alinan_kurus:500},{id:2,ad:"Z",sira:2,kural:null,hedef_kurus:null,biriken_kurus:0}];
  assert.deepEqual(merdivenDagit(iki,400,mc),[{id:1,tutar:300},{id:2,tutar:100}]);
});

test("uygulaSql ve kart: yatirim güncel paylarla böler, reddet yazmaz, eskidi", () => {
  const merdiven=[{id:2,ad:"Y",sira:1,kural:null,hedef_kurus:null,biriken_kurus:1000,alinan_kurus:0}],mctx={aylikToplam:0,borcToplam:0};
  const o={id:5,tur:"yatirim",detay:{ay:"2026-02"}},paylar=[P(1,60,{bekleyen_kurus:200}),P(2,40)];
  const ctx={merdiven,mctx,yatirim:{paylar,basamakId:2},simdi:"t",bugun:"2026-02-06",durum:()=>({zarflar:[]}),aktifZarf:new Set()};
  const {ifadeler}=uygulaSql(o,"onayla",null,ctx),sql="UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus+? WHERE id=?";
  assert.deepEqual(ifadeler.slice(0,2),[[sql,480,1],[sql,320,2]]);
  assert.equal(uygulaSql(o,"reddet",null,ctx).ifadeler.length,1);
  assert.ok(uygulaSql(o,"onayla",null,{...ctx,yatirim:{paylar:[],basamakId:2}}).eskidi);
  assert.ok(uygulaSql(o,"onayla",null,{...ctx,yatirim:{paylar,basamakId:9}}).eskidi);
  const g=oneriGorunum(o,{...ctx,zarfAd:new Map()});
  assert.match(g.baslik,/8 ₺ planına göre bölünsün mü/);
  assert.deepEqual(g.satirlar.map(s=>[s.ad,s.tutar]),[["Pay1",480],["Pay2",320]]);
});

test("alimDogrula: tl'de miktar tutardır, mevduatta varlık seçilmez, hatalar", () => {
  const b={istek_id:"i",tutar:"6",miktar:"1,5",tarih:"2026-02-10",varlik_id:7};
  assert.deepEqual(alimDogrula(b,P(1,100),"2026-02-10"),{istek:"i",tutar:600,miktar:1.5,tarih:"2026-02-10",varlikId:7});
  assert.equal(alimDogrula({...b,miktar:""},P(1,100,{tur:"tl",kod:""}),"2026-02-10").miktar,6);
  assert.equal(alimDogrula(b,P(1,100,{tur:"mevduat",kod:""}),"2026-02-10").varlikId,null);
  assert.throws(()=>alimDogrula({...b,tutar:"0"},P(1,100),"2026-02-10"));
  assert.throws(()=>alimDogrula({...b,miktar:""},P(1,100),"2026-02-10"),/Miktar/);
  assert.throws(()=>alimDogrula({...b,tarih:"2026-02-11"},P(1,100),"2026-02-10"));
  assert.throws(()=>alimDogrula({...b,istek_id:""},P(1,100),"2026-02-10"));
});
```

- [ ] **Step 2:** `node --test tests/yatirim.test.js` → FAIL (`alimDogrula` export yok).

- [ ] **Step 3: `src/core.js`:**
  - Başa: `import {bol,planDurumu} from "./yatirim.js";`
  - `merdivenDurumu`: `tamam:hedef!==null&&b.biriken_kurus+(b.alinan_kurus||0)>=hedef`
  - `merdivenDagit`: `yer=b.hedef===null?kalan:b.hedef-b.biriken_kurus-(b.alinan_kurus||0)`
  - `LISTE_SUTUNLARI.yatirim_pay`.
  - `listeDogrula` dalı:

```js
      case "yatirim_pay":{
        if(!VARLIK_TURLERI.some(([v])=>v===r.tur))throw new Hata("Varlık türü geçersiz.");
        const oran=yuzdeDogrula(r.oran,"Pay");
        if(!(oran>0))throw new Hata("Pay 0'dan büyük olmalı.");
        if(Math.abs(oran*100-Math.round(oran*100))>1e-6)throw new Hata("Pay en çok 2 ondalık olabilir.");
        return {id,ad:metinDogrula(r.ad,"Pay adı",40),tur:r.tur,kod:varlikKodu(r.tur,r.kod),oran,sira:i+1};
      }
```

  - Dönüşten önce (satır sayısı kontrolü `map`'ten önce, toplam sonra):

```js
  if(tablo==="yatirim_pay"&&satirlar.length>20)throw new Hata("En çok 20 pay eklenebilir.");   // map'ten önce
  if(tablo==="yatirim_pay"&&out.length&&out.reduce((t,r)=>t+Math.round(r.oran*100),0)!==10000)throw new Hata("Payların toplamı %100 olmalı.");
```

  - `gelirDogrula` ardına:

```js
export function alimDogrula(b,pay,bugun){
  b=b||{};
  const istek=metinDogrula(b.istek_id,"İstek kimliği",80),tutar=tutarDogrula(b.tutar),tarih=gunDogrula(b.tarih,bugun);
  const para=pay.tur==="tl"||pay.tur==="mevduat";
  return {istek,tutar,miktar:para?tutar/100:miktarDogrula(b.miktar,ONDALIK[pay.tur],false),tarih,varlikId:pay.tur==="mevduat"?null:kimlik(b.varlik_id)};
}
```

  - `uygulaSql`, `taksit` dalından sonra:

```js
  }else if(oneri.tur==="yatirim"){
    if(karar==="onayla"){
      const y=ctx.yatirim,kalan=planDurumu(ctx.merdiven,y.paylar,y.basamakId).paylasilmamis;
      if(!y.paylar.length||!(kalan>0))return {eskidi:"Paylaştırılacak para ya da pay yok."};
      for(const x of bol(kalan,y.paylar))if(x.tutar>0)ekle("UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus+? WHERE id=?",x.tutar,x.pay_id);
    }
```

  - `oneriGorunum` imzasına `yatirim`; dal:

```js
  if(o.tur==="yatirim"){
    const y=yatirim||{paylar:[],basamakId:null},kalan=planDurumu(merdiven,y.paylar,y.basamakId).paylasilmamis;
    if(!y.paylar.length||!(kalan>0))return {...temel,baslik:"Paylaştırılacak yatırım parası yok",aciklama:"Reddedip kapatabilirsin.",satirlar:[],toplam:0};
    return {...temel,baslik:`${tl(kalan)} planına göre bölünsün mü?`,aciklama:"Paylar senin yatırım planından. Reddedersen para basamakta kalır.",
      satirlar:bol(kalan,y.paylar).map(x=>({zarf_id:null,ad:x.ad,tutar:x.tutar})),toplam:kalan};
  }
```

- [ ] **Step 4:** `npm test` → PASS, 92/92.

### Task 3: Sunucu

**Files:** Modify `src/worker.js`; Create `scripts/yatirim-e2e.mjs` yalnız scratchpad'de (depoya girmez).

**Interfaces — Produces:** `GET /api/durum` → `yatirim:{basamak_id,basamak_ad,havuz,bekleyen,paylasilmamis,fazla,onceki,paylar}`; `POST /api/yatirim/alim`; `POST /api/yatirim/iptal {pay_id}`; `POST /api/ayar {anahtar:"yatirim_basamak",deger}`; `PUT /api/liste` `yatirim_pay`.

- [ ] **Step 1: Uçtan uca betiği yaz** (borc-e2e.mjs kalıbı; `e2e-calistir.sh` ile temiz yerel D1). Beklenenler:
  1. Pay listesi 60/40 kaydedilir; 60/30 → 400.
  2. Basamak seçilir, biriken 1000 TL yapılır; sabah cron → `yatirim` kartı, satırlar 600/400.
  3. Onay → bekleyen 600/400, paylaşılmamış 0.
  4. Kısmi alım 250 → bekleyen 350, biriken 750, varlık maliyeti 250; `varlık maliyeti + biriken` = 1000.
  5. Aynı `istek_id` → `zaten` true, değerler değişmez.
  6. İki farklı `istek_id` ile eşzamanlı 350 + 350 → bekleyen 0, biriken 400 (eksi yok); ikincisi ya düşülen 0 ya 400 hatası.
  7. Fazla ödeme: bekleyen 400 iken 450 → düşülen 400.
  8. Biriken elle 0 yapılıp bekleyen bırakılınca alım → 400, varlık sayısı aynı.
  9. Bekleyeni olan pay silme → 400; iptal → bekleyen 0; sonra silme → 200.
  10. Basamak silinir → ayar silinir; aynı kimlikle gelen yeni basamak planın basamağı değildir.
  11. `/api/izleme-listesi` pay kodunu içerir. Yeni ve mevcut varlığa alım; başka türde `varlik_id` → 400.
- [ ] **Step 2:** Betiği çalıştır → FAIL (Bilinmeyen liste).
- [ ] **Step 3: Uygula:**
  - Import: `alimDogrula` (core); `planDurumu,yatirimOnerisi,payKontrol,alimSql,hatirlatma` (yatirim).
  - `veriYukle`: `q("SELECT * FROM yatirim_pay ORDER BY sira,id")` → `v.yatirimPay`; `v.yatirim={paylar:v.yatirimPay,basamakId:Number(v.ayarlar.yatirim_basamak)||null}`.
  - Bütün `oneriGorunum`/`uygulaSql` çağrılarında `mctx:v.mctx` ardına `yatirim:v.yatirim`.
  - Yardımcı: `const planYaniti=v=>({...planDurumu(merdivenDurumu(v.merdiven,v.mctx),v.yatirimPay,v.yatirim.basamakId),paylar:v.yatirimPay});` → `durumYaniti` (`yatirim:planYaniti(v)`) ve asistanın `varliklar` aracı (`{...await varlikDurumu(env,v,bugun),yatirim_plani:planYaniti(v)}`).
  - `LISTE_VERI.yatirim_pay="yatirimPay"`. `listeKaydet`:

```js
  if(tablo==="yatirim_pay"){const s=payKontrol(eski,rows);if(s)throw new Hata(s);}
  if(tablo==="yatirim_pay"||tablo==="varliklar"){
    const diger=tablo==="varliklar"?v.yatirimPay:v.varliklar;
    if(new Set([...rows,...diger].map(r=>r.kod).filter(k=>k.includes(":"))).size>20)throw new Hata("Varlıklar ve yatırım planında en çok 20 farklı fon/hisse kodu olabilir.");
  }
```
    ve `merdiven` silmesinde: `if(tablo==="merdiven"&&id===v.yatirim.basamakId)st.push(env.DB.prepare("DELETE FROM ayarlar WHERE anahtar='yatirim_basamak'"));`
  - `ayarKaydet`:

```js
  if(b.anahtar==="yatirim_basamak"){
    const id=Number(b.deger),v=await veriYukle(env);
    if(!v.merdiven.some(x=>x.id===id))throw new Hata("Basamak bulunamadı.");
    if(id!==v.yatirim.basamakId&&v.yatirimPay.some(p=>p.bekleyen_kurus>0))throw new Hata("Önce bekleyen tutarları iptal et.");
    await env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES('yatirim_basamak',?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger").bind(String(id)).run();
    return {ok:true};
  }
```
  - Uçlar:

```js
async function yatirimAlim(env,b,bugun){
  const v=await veriYukle(env),pay=v.yatirimPay.find(p=>p.id===Number(b.pay_id));
  if(!pay)throw new Hata("Pay bulunamadı.");
  const a=alimDogrula(b,pay,bugun),zaten={ok:true,zaten:true,mesaj:"Bu kayıt zaten yapılmış."};
  const var_=()=>env.DB.prepare("SELECT 1 AS x FROM yatirim_alim WHERE istek_id=?").bind(a.istek).first();
  if(await var_())return zaten;
  const plan=planYaniti(v);
  if(plan.basamak_id==null)throw new Hata("Yatırım basamağını seç.");
  if(!(pay.bekleyen_kurus>0))throw new Hata("Bu payda bekleyen para yok.");
  if(Math.min(a.tutar,pay.bekleyen_kurus)>plan.havuz)throw new Hata("Bekleyenler basamaktaki paradan fazla. Bekleyeni iptal et ya da basamağın birikenini düzelt.");
  if(a.varlikId!=null){const x=v.varliklar.find(x=>x.id===a.varlikId);if(!x||x.tur!==pay.tur||x.kod!==pay.kod)throw new Hata("Varlık bu payla aynı türde değil.");}
  else if(v.varliklar.length>=50)throw new Hata("En çok 50 varlık eklenebilir.");
  try{await env.DB.batch(alimSql({...a,pay,basamakId:plan.basamak_id}).map(([s,...p])=>env.DB.prepare(s).bind(...p)));}
  catch(e){if(await var_())return zaten;throw e;}
  return {ok:true};
}
async function yatirimIptal(env,b){
  const r=await env.DB.prepare("UPDATE yatirim_pay SET bekleyen_kurus=0 WHERE id=?").bind(Number(b.pay_id)||0).run();
  if(!r.meta.changes)throw new Hata("Pay bulunamadı.");
  return {ok:true};
}
```
    Yarış: `alimSql` ilk ifadesi bekleyen 0 iken düşülen 0 yazar; varlık yine eklenir (gerçekten alındığı bildirilmiştir), havuz değişmez.
  - `zamanli`: `baslangic` denetiminden sonra, yalnız sabah cron'unda:

```js
  if(cron==="0 5 * * *"){
    const bekliyor=!!(await env.DB.prepare("SELECT 1 AS x FROM oneriler WHERE tur='yatirim' AND durum IN ('bekliyor','isleniyor')").first());
    const yo=yatirimOnerisi(gun.slice(0,7),{plan:planYaniti(v),paylar:v.yatirimPay,mevcut,bekliyor});
    if(yo)yeni.push(yo);
  }
```
    (`for(const o of yeni)` döngüsünden önce.) Karne bildiriminden sonra:

```js
    const ya=`yatirim:${gun.slice(0,7)}`,hb=hatirlatma(gun,planYaniti(v).bekleyen,new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",ya)).map(r=>r.anahtar)),tl);
    if(hb&&await bildirimGonder(env,hb,"yatirim").catch(e=>{console.error("yatırım bildirimi",e&&e.message);return false;}))await uyariYaz(env,hb.anahtar,gun);
```
  - `piyasaApi` sorgusu: `SELECT kod FROM varliklar WHERE … UNION SELECT kod FROM yatirim_pay WHERE kod LIKE 'FON:%' OR kod LIKE 'BIST:%'` (varliklar sorgusunun sırası `ORDER BY kod` olur).
- [ ] **Step 4:** `npm test` (92/92) ve e2e → bütün maddeler PASS. Yerel `npm run duman` → PASS.

### Task 4: Arayüz

**Files:** Modify `public/app.js`, `public/index.html` (gerekirse tek satır CSS), `public/sw.js` (`diogenes-v7`).

- [ ] **Step 1:** `LISTELER.yatirim_pay`:

```js
  yatirim_pay:{baslik:"Yatırım payları",yeni:{tur:"tl",ad:"",kod:"",oran:""},alanlar:[["tur","Tür","varlik"],["ad","Ad"],["kod","Kod (fon/hisse/USD)"],["oran","Pay (%)","para"]],
    kaynak:()=>D.yatirim.paylar,donustur:r=>({id:r.id,tur:r.tur,ad:r.ad,kod:r.tur==="doviz"?r.kod.replace(/TRY$/,""):r.kod.replace(/^(FON|BIST):/,""),oran:String(r.oran).replace(".",",")})},
```

- [ ] **Step 2:** Kart ve form (`hedeflerEkrani` içinde Politikam'dan sonra `yatirimKarti()`):

```js
function yatirimKarti(){
  const Y=D.yatirim,ed=listeEditoru("yatirim_pay");
  const sec=h("select",{"aria-label":"Yatırım basamağı",onchange:e=>e.target.value&&is(()=>api("/api/ayar",{method:"POST",govde:{anahtar:"yatirim_basamak",deger:e.target.value}}),"Kaydedildi.")},
    h("option",{value:""},"Basamak seç"),D.merdiven.map(b=>h("option",{value:b.id,selected:b.id===Y.basamak_id},b.ad)));
  return h("section",{class:"kart"},h("h2",{},"Yatırım planım"),
    !Y.paylar.length&&h("p",{},"Henüz pay girmedin. Payları sen belirlersin; Diogenes yalnız hesaplar."),
    Y.basamak_id!=null&&!Y.havuz&&Y.onceki&&h("p",{},`Plan henüz başlamadı. Önündeki basamak: ${Y.onceki.ad}${Y.onceki.kalan==null?".":`, kalan ${tl(Y.onceki.kalan)}.`}`),
    Y.fazla&&h("p",{class:"uyari"},"Bekleyenler basamaktaki paradan fazla. Bekleyeni iptal et ya da basamağın birikenini düzelt."),
    Y.paylar.length>0&&h("ul",{class:"gecmis"},Y.paylar.map(p=>h("li",{},h("span",{},`${p.ad} · %${String(p.oran).replace(".",",")}`,h("small",{},`Bekleyen ${tl(p.bekleyen_kurus)}`)),
      p.bekleyen_kurus>0&&h("span",{class:"islemler"},h("button",{onclick:()=>alimFormu(p)},"Aldım"),
        h("button",{onclick:()=>{if(confirm(`${p.ad} için bekleyen tutar iptal edilsin mi? Para basamakta kalır.`))is(()=>api("/api/yatirim/iptal",{method:"POST",govde:{pay_id:p.id}}),"İptal edildi.");}},"İptal et"))))),
    Y.paylasilmamis>0&&h("p",{},`Paylaşılmamış: ${tl(Y.paylasilmamis)}`),
    alan("Yatırım basamağı",sec),
    h("details",{},h("summary",{},"Payları düzenle"),ed.el,h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>is(ed.kaydet,"Kaydedildi.")},"Kaydet"))),
    h("small",{},"Payları sen koyarsın; hesap, tavsiye değil."));
}
function alimFormu(p){
  const para=p.tur==="tl"||p.tur==="mevduat",ayni=p.tur==="mevduat"?[]:(D.varliklar||[]).filter(v=>v.tur===p.tur&&v.kod===p.kod),istek_id=crypto.randomUUID();
  sayfa(`${p.ad}: alım kaydı`,[
    alan("Ödenen (₺)",h("input",{name:"tutar",inputmode:"decimal",required:true,value:tlYaz(p.bekleyen_kurus)})),
    !para&&alan(MIKTAR_ETIKET[p.tur],h("input",{name:"miktar",inputmode:"decimal",required:true,placeholder:"ör. 5,25"})),
    alan("Tarih",h("input",{name:"tarih",type:"date",required:true,value:D.bugun,max:D.bugun})),
    ayni.length>0&&alan("Eklenecek varlık",h("select",{name:"varlik_id"},ayni.map(v=>h("option",{value:v.id},v.ad)),h("option",{value:""},"Yeni varlık"))),
  ],async f=>{
    const r=await api("/api/yatirim/alim",{method:"POST",govde:{istek_id,pay_id:p.id,tutar:f.get("tutar"),miktar:f.get("miktar"),tarih:f.get("tarih"),varlik_id:f.get("varlik_id")||null}});
    bildir(r.mesaj||"Kaydedildi.");
  });
}
```

- [ ] **Step 3:** `npm run build`; tarayıcıda 375 px ve masaüstü: boş durum, pay kaydı, hata mesajı, kart onayı, Aldım (yeni/mevcut varlık), iptal. Konsol hatası yok, yatay kaydırma yok. Öneri kartının zarf olmayan satırı doğru gösterdiğini doğrula.
- [ ] **Step 4:** `npm test` → 92/92.

### Task 5: İnceleme ve yayın hazırlığı

- [ ] Opus inceleyici (Review Focus aynen verilir); Critical/Important tek geçişte RED→GREEN.
- [ ] Spec'e uygulama notları; `Durum` güncellenir.
- [ ] DUR: Diyar'dan onay iste (uzak `0008`, deploy, 401 kontrolü, commit, push). Onaydan önce hiçbirini yapma.
