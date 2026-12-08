# Yatırım planı ekleri Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yatırım planında aylık TL karşılığı, 1 lot kontrolü, lota göre hatırlatma, komisyon kaydı ve karnede yatırım satırı.

**Architecture:**
- Saf hesaplar `src/yatirim.js` içinde: `payGorunum`, yeni `hatirlatma`, `yatirimKarnesi` ve komisyonlu `alimSql`.
- Komisyon doğrulaması `src/core.js` içindeki `alimDogrula`'da yapılır.
- Worker, fiyatları piyasa tablosundan okur ve iki yeni ayarı saklar.
- Arayüz yalnızca hazır alanları gösterir.

**Tech Stack:** Cloudflare Worker + D1, vanilla JS, `node --test` (node:sqlite).

**Spec:** `docs/superpowers/specs/2026-12-08-diogenes-yatirim-ekleri-design.md`

## Global Constraints

- Oranlara ve varlık seçimine dokunulmaz. Yalnızca gösterim, hatırlatma ve kayıt değişir.
- Para tam sayı kuruştur.
- Bildirim metinlerinde yönlendiren kelime kullanılmaz (`al`, `sat`, `alın`, `satın`…). Mevcut test bunu denetliyor.
- Testlerde gerçek tutar ve kişisel veri kullanılmaz.
- Commit, deploy ve push kullanıcı onayıyla yapılır.

## Spec'ten sapmalar (kurallar)

1. **"Alınabilir" yerine "1 lota yetiyor".** Mevcut hatırlatma testi bildirimde `\b(al|…)\b` desenini yasaklıyor; "Alınabilir" kelimesindeki "Al" bu desene takılıyor (ı harfi ASCII sözcük karakteri sayılmıyor). Yeni metinler:
   - kart: "1 lota yetiyor (≈ N lot)";
   - bildirim: "Bekleyeni 1 lota yeten paylar: A, B, C."
2. **10 günlük fiyat süzgeci SQL'de.** Süzme worker'daki `payFiyatlari` sorgusunda (`gun>=bugun-10`, `durum='ok'`) yapılır. `payGorunum` yalnızca kendisine verilen fiyatı kullanır.

## Review Focus

1. **Fiyatı bayat ya da şüpheli bir hisse.** "fiyat yok" görünmeli ve bekleyeni 0'dan büyükse pay lota yetmiş sayılmalı. Bu davranış worker sorgusunda; yerel duman testinde kontrol edilecek (Task 3).
2. **Komisyon, bekleyeni aşan bir alımda.** Düşülen tutar bekleyenle sınırlı kalmalı, basamak eksiye düşmemeli. Test: Task 2.
3. **Aylık tutar boşken ya da silinmişken.** TL karşılığı görünmemeli ve hata çıkmamalı. Test: Task 1, `aylik:null`.
4. **TL/mevduat alt sınırı boşken.** Pay, bekleyeni 0'dan büyükse lota yetmiş sayılmalı (bugünkü davranış). Test: Task 1.
5. **Önceki aya ait alımlar.** Karne yalnızca seçili ayı saymalı. Test: Task 1, `yatirimKarnesi`.

---

### Task 1: Saf hesaplar (`src/yatirim.js`)

**Files:**
- Modify: `app/src/yatirim.js` (hatirlatma değişir; payGorunum ve yatirimKarnesi eklenir)
- Modify: `app/src/aylikplan.js` (`planKarsilastir` dördüncü parametre `aylik`)
- Test: `app/tests/yatirim.test.js`, `app/tests/aylikplan.test.js`

**Interfaces:**
- Produces:
  - `payGorunum(paylar, {fiyatlar={}, altSinir=0, aylik=null}) → [{pay_id, aylik:number|null, lot:number|null, yeter:boolean, adet:number|null, eksik:number|null, fiyatYok:boolean}]`. `fiyatlar` şeklindedir: `{[kod]: {deger: TL, gun}}`.
  - `hatirlatma(gun, adlar:string[], gonderilmis:Set) → {anahtar, baslik, metin}|null`.
  - `yatirimKarnesi(alimlar:[{tarih, tutar_kurus, komisyon_kurus}], ay) → {adet, tutar, komisyon}`.
  - `planKarsilastir(plan, paylar, varliklar, aylik=null)`: her satıra `tl:number|null` eklenir.

- [ ] **Step 1: Write the failing tests.** `tests/yatirim.test.js` içinde:
  - import satırına `payGorunum,yatirimKarnesi` ekle;
  - eski `hatirlatma` testini (satır 96–104) aşağıdakiyle değiştir;
  - yeni testleri ekle.

```js
test("hatirlatma: 5'inden itibaren, yalnız lota yeten pay varsa, ayda bir; yönlendiren kelime yok", () => {
  assert.equal(hatirlatma("2026-02-04",["A"],new Set()),null);
  assert.equal(hatirlatma("2026-02-09",[],new Set()),null);
  const u=hatirlatma("2026-02-09",["A","B"],new Set());
  assert.deepEqual(u,{anahtar:"yatirim:2026-02",baslik:"Yatırım planım",metin:"Bekleyeni 1 lota yeten paylar: A, B."});
  assert.equal(hatirlatma("2026-02-09",["A","B","C","D"],new Set()).metin,"Bekleyeni 1 lota yeten paylar: A, B, C ve 1 pay daha.");
  assert.doesNotMatch(u.baslik+u.metin,/\b(al|sat|alın|satın|azalt|artır)\b/i);
  assert.equal(hatirlatma("2026-02-09",["A"],new Set(["yatirim:2026-02"])),null);
});

test("payGorunum: lot fiyatı, yetme, eksik, fiyat yok, alt sınır, aylık TL", () => {
  const P=(id,tur,kod,oran,b)=>({id,ad:`P${id}`,tur,kod,oran,bekleyen_kurus:b});
  const paylar=[P(1,"hisse","BIST:AAAAA",40,26800),P(2,"altin_gram","GRAM",30,100000),P(3,"mevduat","",20,5000),P(4,"fon","FON:BBB",10,700),P(5,"doviz","USDTRY",0.5,0)];
  const fiyatlar={"BIST:AAAAA":{deger:312.4,gun:"2026-02-09"},"GRAM":{deger:3000,gun:"2026-02-09"},"USDTRY":{deger:42.1,gun:"2026-02-09"}};
  const g=payGorunum(paylar,{fiyatlar,altSinir:0,aylik:null});
  assert.deepEqual(g[0],{pay_id:1,aylik:null,lot:31240,yeter:false,adet:null,eksik:4440,fiyatYok:false});
  assert.deepEqual(g[1],{pay_id:2,aylik:null,lot:300000,yeter:false,adet:null,eksik:200000,fiyatYok:false});
  assert.deepEqual(g[2],{pay_id:3,aylik:null,lot:null,yeter:true,adet:null,eksik:null,fiyatYok:false},"alt sınır yok → bekleyen>0 yeter");
  assert.deepEqual(g[3],{pay_id:4,aylik:null,lot:null,yeter:true,adet:null,eksik:null,fiyatYok:true},"fiyat yok → bekleyen>0 yeter");
  assert.equal(g[4].yeter,false,"bekleyen 0 ve lot var");
  const g2=payGorunum([P(1,"hisse","BIST:AAAAA",100,62500)],{fiyatlar});
  assert.deepEqual([g2[0].yeter,g2[0].adet,g2[0].eksik],[true,2,null]);
  const g3=payGorunum([P(3,"mevduat","",100,5000)],{altSinir:10000});
  assert.deepEqual([g3[0].lot,g3[0].yeter,g3[0].eksik],[10000,false,5000]);
  const g4=payGorunum(paylar.slice(0,4),{fiyatlar,aylik:1000000});
  assert.deepEqual(g4.map(x=>x.aylik),[400000,300000,200000,100000]);
  assert.equal(g4.reduce((t,x)=>t+x.aylik,0),1000000);
});

test("yatirimKarnesi: yalnız seçili ay", () => {
  const a=[{tarih:"2026-02-01",tutar_kurus:10000,komisyon_kurus:150},{tarih:"2026-02-28",tutar_kurus:5000,komisyon_kurus:0},{tarih:"2026-01-31",tutar_kurus:9999,komisyon_kurus:99}];
  assert.deepEqual(yatirimKarnesi(a,"2026-02"),{adet:2,tutar:15000,komisyon:150});
  assert.deepEqual(yatirimKarnesi([],"2026-02"),{adet:0,tutar:0,komisyon:0});
});
```

`tests/aylikplan.test.js` sonuna ekle:

```js
test("planKarsilastir: aylık tutar verilince satırlarda TL, toplam tutara eşit; verilmezse null", () => {
  const k=planKarsilastir(PL,ESKI,[],1000000);
  assert.ok(k.satirlar[0].tl>=724800,"en büyük pay kuruş artığını alır");
  assert.equal(k.satirlar.reduce((t,s)=>t+s.tl,0),1000000);
  assert.equal(planKarsilastir(PL,ESKI,[]).satirlar[0].tl,null);
});
```

- [ ] **Step 2: Run, verify fail**

Run: `cd app && node --test tests/yatirim.test.js tests/aylikplan.test.js`
Expected: FAIL. Hata "does not provide an export named 'payGorunum'" ya da hatirlatma beklentisi.

- [ ] **Step 3: Implement.** `src/yatirim.js` içindeki mevcut `hatirlatma` fonksiyonunu kaldır ve dosyanın sonuna şunları ekle:

```js
// 1 lot (kuruş): hisse/fon 1 adet-pay, altın 1 gram/çeyrek, döviz 1 birim (piyasa kodu pay koduyla aynı); TL/mevduatta kullanıcının alt sınırı.
// fiyatlar worker'da süzülür (son 10 gün, durum ok). Tavsiye değil, hesap.
function lotFiyati(p,fiyatlar,altSinir){
  if(p.tur==="tl"||p.tur==="mevduat")return altSinir>0?altSinir:null;
  const f=fiyatlar[p.kod];
  return f&&f.deger>0?Math.round(f.deger*100):null;
}
export function payGorunum(paylar,{fiyatlar={},altSinir=0,aylik=null}={}){
  const ay=aylik>0&&paylar.length?new Map(bol(aylik,paylar).map(x=>[x.pay_id,x.tutar])):null;
  return paylar.map(p=>{
    const lot=lotFiyati(p,fiyatlar,altSinir),b=p.bekleyen_kurus,yeter=lot==null?b>0:b>=lot;
    return {pay_id:p.id,aylik:ay?ay.get(p.id):null,lot,yeter,adet:lot!=null&&yeter?Math.floor(b/lot):null,eksik:lot!=null&&!yeter?lot-b:null,
      fiyatYok:lot==null&&p.tur!=="tl"&&p.tur!=="mevduat"};
  });
}
// Ayın 5'inden sonra ayda bir; yalnız bekleyeni 1 lota yeten pay varsa. Yönlendiren kelime yok.
export function hatirlatma(gun,adlar,gonderilmis){
  const anahtar=`yatirim:${gun.slice(0,7)}`;
  if(Number(gun.slice(8))<5||!adlar.length||gonderilmis.has(anahtar))return null;
  const kalan=adlar.length-3;
  return {anahtar,baslik:"Yatırım planım",metin:`Bekleyeni 1 lota yeten paylar: ${adlar.slice(0,3).join(", ")}${kalan>0?` ve ${kalan} pay daha`:""}.`};
}
export function yatirimKarnesi(alimlar,ay){
  const s=alimlar.filter(a=>String(a.tarih).slice(0,7)===ay);
  return {adet:s.length,tutar:s.reduce((t,a)=>t+a.tutar_kurus,0),komisyon:s.reduce((t,a)=>t+(a.komisyon_kurus||0),0)};
}
```

`src/aylikplan.js` içinde importa `import {bol} from "./yatirim.js";` ekle. `planKarsilastir` imzasını `planKarsilastir(plan,paylar,varliklar,aylik=null)` yap. Fonksiyonun ilk satırından sonra şunu ekle:

```js
  const tlMap=aylik>0?new Map(bol(aylik,yeni.map((y,i)=>({...y,id:i}))).map(x=>[x.pay_id,x.tutar])):null;
```

`satirlar:yeni.map(y=>({...}))` satırını şu biçime getir:

```js
    satirlar:yeni.map((y,i)=>({ad:y.ad,eski:eski.has(y)?eski.get(y):null,yeni:y.oran,tl:tlMap?tlMap.get(i):null})),
```

Mevcut `planKarsilastir` testinde iki `deepEqual(k.satirlar[...],{...})` satırına `tl:null` ekle.

- [ ] **Step 4: Run.** `cd app && npm test` → hepsi PASS. (Worker henüz eski `hatirlatma` imzasını çağırıyor; Task 3 düzeltir. Testler worker'ı import etmiyor.)

- [ ] **Step 5: Commit** (onaylıysa): `git add diogenes/app/src/yatirim.js diogenes/app/src/aylikplan.js diogenes/app/tests && git commit -m "Diogenes yatirim ekleri: saf hesaplar"`

---

### Task 2: Komisyon (göç 0010, `alimDogrula`, `alimSql`)

**Files:**
- Create: `app/migrations/0010_komisyon.sql`
- Modify: `app/src/core.js:286-292` (`alimDogrula`)
- Modify: `app/src/yatirim.js` (`alimSql`)
- Test: `app/tests/yatirim.test.js`

**Interfaces:**
- Produces:
  - `alimDogrula(...)` dönüşüne `komisyon:number` (kuruş) eklenir.
  - `alimSql({..., komisyon=0})`.

- [ ] **Step 1: Göç**

```sql
-- Alım komisyonu: payın bekleyeninden düşer, varlığın maliyetine eklenir.
ALTER TABLE yatirim_alim ADD COLUMN komisyon_kurus INTEGER NOT NULL DEFAULT 0;
```

- [ ] **Step 2: Failing tests** (`tests/yatirim.test.js` sonuna)

```js
test("alimSql: komisyon bekleyenden ve basamaktan düşer, maliyete eklenir, kaydedilir; bekleyeni aşamaz", () => {
  const db=vt(500,[300]);
  assert.equal(parti(db,alimSql(G({tutar:250,komisyon:10}))),true);
  assert.deepEqual(bir(db,"SELECT biriken_kurus b,alinan_kurus a FROM merdiven"),{b:240,a:260});
  assert.deepEqual(bir(db,"SELECT bekleyen_kurus k FROM yatirim_pay WHERE id=1"),{k:40});
  assert.deepEqual(bir(db,"SELECT maliyet_kurus m FROM varliklar"),{m:260});
  assert.deepEqual(bir(db,"SELECT tutar_kurus t,komisyon_kurus k,dusulen_kurus d FROM yatirim_alim"),{t:250,k:10,d:260});
  const db2=vt(500,[300]);
  assert.equal(parti(db2,alimSql(G({tutar:295,komisyon:10}))),true);
  assert.deepEqual(bir(db2,"SELECT bekleyen_kurus k FROM yatirim_pay WHERE id=1"),{k:0},"bekleyenle sınırlı");
  assert.deepEqual(bir(db2,"SELECT biriken_kurus b FROM merdiven"),{b:200});
  const db3=vt(500,[300]);db3.exec("INSERT INTO varliklar(id,tur,ad,kod,miktar,maliyet_kurus) VALUES(7,'altin_gram','A','GRAM',0.1,1000)");
  assert.equal(parti(db3,alimSql(G({varlikId:7,komisyon:5}))),true);
  assert.deepEqual(bir(db3,"SELECT maliyet_kurus m FROM varliklar"),{m:1105});
});

test("alimDogrula: komisyon boş → 0, negatif ve ödenenden büyük reddedilir", () => {
  const pay={id:1,tur:"altin_gram",kod:"GRAM"},b=o=>({istek_id:"i1",tutar:"100",miktar:"1",tarih:"2026-02-10",...o});
  assert.equal(alimDogrula(b(),pay,"2026-02-10").komisyon,0);
  assert.equal(alimDogrula(b({komisyon:""}),pay,"2026-02-10").komisyon,0);
  assert.equal(alimDogrula(b({komisyon:"2,5"}),pay,"2026-02-10").komisyon,250);
  assert.throws(()=>alimDogrula(b({komisyon:"-1"}),pay,"2026-02-10"),{name:"Hata"});
  assert.throws(()=>alimDogrula(b({komisyon:"101"}),pay,"2026-02-10"),/Komisyon ödenen tutardan büyük olamaz/);
});
```

(`alimDogrula` aynı test dosyasında satır 106'da zaten import ediliyor.)

- [ ] **Step 3: Run, verify fail.** `cd app && node --test tests/yatirim.test.js` → FAIL. Beklenen hata `komisyon_kurus` alanının yok olması ya da `komisyon` değerinin `undefined` gelmesi.

- [ ] **Step 4: Implement.** `src/core.js` içinde `alimDogrula`:

```js
export function alimDogrula(b,pay,bugun){
  b=b||{};
  const istek=metinDogrula(b.istek_id,"İstek kimliği",80),tutar=tutarDogrula(b.tutar),tarih=gunDogrula(b.tarih,bugun);
  if(tarih>bugun)throw new Hata("Tarih gelecekte olamaz.");
  const komisyon=b.komisyon==null||String(b.komisyon).trim()===""?0:tutarDogrula(b.komisyon,{sifir:true});
  if(komisyon>tutar)throw new Hata("Komisyon ödenen tutardan büyük olamaz.");
  const para=pay.tur==="tl"||pay.tur==="mevduat";
  return {istek,tutar,komisyon,miktar:para?tutar/100:miktarDogrula(b.miktar,ONDALIK[pay.tur],false),ondalik:ONDALIK[pay.tur],tarih,varlikId:pay.tur==="mevduat"?null:kimlik(b.varlik_id)};
}
```

(`tutarDogrula("-1")` zaten Hata fırlatıyor. Fırlatmıyorsa ledger'a kural yaz ve şu kontrolü ekle: `if(komisyon<0)throw new Hata("Komisyon 0'dan küçük olamaz.")`.)

`src/yatirim.js` içinde `alimSql`:

```js
export function alimSql({istek,pay,basamakId,varlikId,tutar,komisyon=0,miktar,ondalik,tarih}){
  const d="(SELECT dusulen_kurus FROM yatirim_alim WHERE istek_id=?)",t=tutar+komisyon;
  return [
    ["INSERT INTO yatirim_alim(istek_id,pay_id,varlik_id,tutar_kurus,komisyon_kurus,dusulen_kurus,miktar,tarih) VALUES(?,?,?,?,?,(SELECT MIN(?,p.bekleyen_kurus) FROM yatirim_pay p JOIN merdiven m ON m.id=? WHERE p.id=? AND p.bekleyen_kurus>0 AND MIN(?,p.bekleyen_kurus)<=m.biriken_kurus AND (? IS NULL OR EXISTS(SELECT 1 FROM varliklar v WHERE v.id=? AND v.tur=p.tur AND v.kod=p.kod))),?,?)",
      istek,pay.id,varlikId,tutar,komisyon,t,basamakId,pay.id,t,varlikId,varlikId,miktar,tarih],
    [`UPDATE merdiven SET biriken_kurus=biriken_kurus-${d},alinan_kurus=alinan_kurus+${d} WHERE id=?`,istek,istek,basamakId],
    [`UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus-${d} WHERE id=?`,istek,pay.id],
    varlikId==null
      ?["INSERT INTO varliklar(tur,ad,kod,miktar,alis_tarihi,maliyet_kurus,sira) SELECT ?,?,?,?,?,?,COALESCE(MAX(sira),0)+1 FROM varliklar",pay.tur,pay.ad,pay.kod,miktar,tarih,t]
      :["UPDATE varliklar SET miktar=ROUND(miktar+?,?),maliyet_kurus=CASE WHEN maliyet_kurus IS NULL THEN NULL ELSE maliyet_kurus+? END WHERE id=?",miktar,ondalik,t,varlikId],
  ];
}
```

- [ ] **Step 5: Run.** `cd app && npm test` → hepsi PASS (eski alimSql testleri de geçer).
- [ ] **Step 6: Commit** (onaylıysa): `git add diogenes/app/migrations/0010_komisyon.sql diogenes/app/src/core.js diogenes/app/src/yatirim.js diogenes/app/tests/yatirim.test.js && git commit -m "Diogenes yatirim ekleri: komisyon"`

---

### Task 3: Worker bağlantıları

**Files:**
- Modify: `app/src/worker.js`

**Interfaces:**
- Consumes: Task 1 ve 2'nin dışa aktarımları.
- Produces:
  - durum yanıtında `yatirim` nesnesine `aylik`, `altSinir` ve `gorunum` eklenir.
  - `aylikPlan.satirlar[].tl`.
  - `/api/karne` yanıtında `yatirim:{adet,tutar,komisyon}`.
  - `/api/ayar` iki yeni anahtar kabul eder: `yatirim_aylik` ve `yatirim_alt_sinir`.

- [ ] **Step 1: Import'lar.**
  - core importuna `tutarDogrula` ekle (yoksa).
  - yatirim importunu şöyle yap: `import {planDurumu,yatirimOnerisi,payKontrol,alimSql,hatirlatma,payGorunum,yatirimKarnesi} from "./yatirim.js";`

- [ ] **Step 2: Yardımcılar.** `planYaniti` tanımından sonra şunları ekle:

```js
const payAyar=v=>({altSinir:Number(v.ayarlar.yatirim_alt_sinir||0),aylik:v.ayarlar.yatirim_aylik?Number(v.ayarlar.yatirim_aylik):null});
// Payların son 10 gündeki geçerli fiyatı (en yenisi kazanır); bayat ya da şüpheli fiyat yok sayılır.
async function payFiyatlari(env,paylar,bugun){
  const kodlar=[...new Set(paylar.map(p=>p.kod).filter(Boolean))];if(!kodlar.length)return {};
  const r=await hepsi(env,`SELECT kod,deger,gun FROM piyasa WHERE durum='ok' AND gun>=? AND kod IN (${kodlar.map(()=>"?").join(",")}) ORDER BY gun`,gunEkle(bugun,-10),...kodlar);
  return Object.fromEntries(r.map(x=>[x.kod,{deger:x.deger,gun:x.gun}]));
}
```

(`hepsi`'nin tanımı `planYaniti`'den sonra geliyorsa sorun yok, çünkü function hoisting var. `hepsi` bir `const` ise çağrı çalışma zamanında yapıldığı için yine sorun çıkmaz.)

- [ ] **Step 3: Durum yanıtı.** `durumYaniti` içinde `const ap=...` satırından sonra şunu ekle:

```js
  const pa=payAyar(v),pf=await payFiyatlari(env,v.yatirimPay,bugun);
```

`yatirim:planYaniti(v),aylikPlan:ap?planKarsilastir(JSON.parse(ap.govde),v.yatirimPay,v.varliklar):null` parçasını şununla değiştir:

```js
yatirim:{...planYaniti(v),...pa,gorunum:payGorunum(v.yatirimPay,{fiyatlar:pf,...pa})},aylikPlan:ap?planKarsilastir(JSON.parse(ap.govde),v.yatirimPay,v.varliklar,pa.aylik):null
```

- [ ] **Step 4: Ayarlar.** `ayarKaydet` içinde `throw new Hata("Bilinmeyen ayar.");` satırından önce şunu ekle:

```js
  if(b.anahtar==="yatirim_aylik"||b.anahtar==="yatirim_alt_sinir"){
    if(b.deger==null||String(b.deger).trim()===""){await env.DB.prepare("DELETE FROM ayarlar WHERE anahtar=?").bind(b.anahtar).run();return {ok:true};}
    const k=tutarDogrula(b.deger);
    await env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES(?,?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger").bind(b.anahtar,String(k)).run();
    return {ok:true};
  }
```

- [ ] **Step 5: Alım.** `yatirimAlim` içindeki `if(Math.min(a.tutar,pay.bekleyen_kurus)>plan.havuz)` koşulunu `if(Math.min(a.tutar+a.komisyon,pay.bekleyen_kurus)>plan.havuz)` yap.

- [ ] **Step 6: Hatırlatma.** `zamanli` içinde şu satırı:

```js
    const ya=`yatirim:${gun.slice(0,7)}`,hb=hatirlatma(gun,planYaniti(v).bekleyen,new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",ya)).map(r=>r.anahtar)),tl);
```

şununla değiştir:

```js
    const ya=`yatirim:${gun.slice(0,7)}`,gor=payGorunum(v.yatirimPay,{fiyatlar:await payFiyatlari(env,v.yatirimPay,gun),...payAyar(v)});
    const hb=hatirlatma(gun,v.yatirimPay.filter((p,i)=>gor[i].yeter).map(p=>p.ad),new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",ya)).map(r=>r.anahtar)));
```

- [ ] **Step 7: Karne.** `/api/karne` içindeki dönüşü şununla değiştir:

```js
      const ya=yatirimKarnesi(await hepsi(env,"SELECT tarih,tutar_kurus,komisyon_kurus FROM yatirim_alim WHERE tarih LIKE ?",a+"%"),a);
      return json({...karneHesapla(v,a,bugun),dokum:dokum(v.harcamalar,a,bugun,zarfId),yatirim:ya});
```

- [ ] **Step 8: Doğrula.**
  1. `cd app && npm test && node scripts/build.mjs && node node_modules/wrangler/bin/wrangler.js deploy --dry-run --outdir ../.tmp-dry` → testler PASS, `Total Upload` satırı görünür. Ardından `.tmp-dry` klasörünü sil.
  2. Yerel göç: `d1 migrations apply diogenes --local`.
  3. Duman testi Task 4 ile birlikte yapılır.

- [ ] **Step 9: Commit** (onaylıysa): `git add diogenes/app/src/worker.js && git commit -m "Diogenes yatirim ekleri: worker"`

---

### Task 4: Arayüz

**Files:**
- Modify: `app/public/app.js`. Değişecek yerler:
  - `aylikPlanKarti`;
  - `yatirimKarti`;
  - `alimFormu`;
  - `karneEkrani` (satır ~437).

**Interfaces:**
- Consumes: `D.yatirim.{aylik,altSinir,gorunum}`, `D.aylikPlan.satirlar[].tl`, `k.yatirim`.

- [ ] **Step 1: Yatırım kartı.** `function yatirimKarti(){` satırından önce şunu ekle:

```js
function payNotu(p){
  const g=(D.yatirim.gorunum||[]).find(x=>x.pay_id===p.id)||{},s=[`Bekleyen ${tl(p.bekleyen_kurus)}`];
  if(g.aylik!=null)s.push(`ayda ≈ ${tl(g.aylik)}`);
  if(p.bekleyen_kurus>0){if(g.fiyatYok)s.push("fiyat yok");else if(g.lot!=null)s.push(g.yeter?`1 lota yetiyor (≈ ${g.adet} lot)`:`1 lot ≈ ${tl(g.lot)}, ${tl(g.eksik)} eksik`);}
  return s.join(" · ");
}
function tutarAyari(anahtar,etiket,deger){
  const i=h("input",{inputmode:"decimal",value:tlYaz(deger),placeholder:"boş"});
  return alan(etiket,h("span",{},i,h("button",{onclick:()=>is(()=>api("/api/ayar",{method:"POST",govde:{anahtar,deger:i.value}}),"Kaydedildi.")},"Kaydet")));
}
```

`yatirimKarti` içinde:
- ``h("small",{},`Bekleyen ${tl(p.bekleyen_kurus)}`)`` → `h("small",{},payNotu(p))`;
- `alan("Yatırım basamağı",sec),` satırından sonra şunu ekle:

```js
    h("details",{},h("summary",{},"Tutar ayarları"),
      tutarAyari("yatirim_aylik","Aylık yatırım tutarı (₺)",Y.aylik),
      tutarAyari("yatirim_alt_sinir","TL/mevduat alt sınırı (₺)",Y.altSinir||null)),
```

- [ ] **Step 2: Aylık plan kartı.** `aylikPlanKarti` içindeki satır metninde `h("small",{},s.eski==null?...)` ifadesini şu biçime getir:

```js
h("small",{},(s.eski==null?`yeni · ${yz(s.yeni)}`:s.eski===s.yeni?yz(s.yeni):`${yz(s.eski)} → ${yz(s.yeni)}`)+(s.tl!=null?` · ${tl(s.tl)}`:""))
```

- [ ] **Step 3: Alım formu.** `alimFormu` içinde "Ödenen" alanından sonra şunu ekle:

```js
    alan("Komisyon (₺, isteğe bağlı)",h("input",{name:"komisyon",inputmode:"decimal",placeholder:"0"})),
```

API gövdesine `komisyon:f.get("komisyon"),` ekle.

- [ ] **Step 4: Karne.** `karneEkrani` içindeki ``t.birikime>0&&h("small",{},`Birikime aktarılan: ${tl(t.birikime)}`)),`` satırını şununla değiştir:

```js
        t.birikime>0&&h("small",{},`Birikime aktarılan: ${tl(t.birikime)}`),
        k.yatirim&&k.yatirim.adet>0&&h("small",{},`Yatırım: ${k.yatirim.adet} alım, ${tl(k.yatirim.tutar)} · komisyon ${tl(k.yatirim.komisyon)}${k.yatirim.tutar>0?` (%${(k.yatirim.komisyon/k.yatirim.tutar*100).toFixed(1).replace(".",",")})`:""}`)),
```

- [ ] **Step 5: Yerel duman testi.** `diogenes-dev` önizlemesinde yerel test şifresiyle giriş yap. Yerel D1'de bir yatırım basamağı ve bekleyenli paylar olsun; yoksa wrangler `--local` ile ekle. Bir de `piyasa` satırı ekle: `BIST:AAAAA` için bugünün fiyatı ve 20 gün önceki bir fiyat. Sonra kontrol et:
  - "Tutar ayarları"na 10.000 gir → paylarda "ayda ≈" görünüyor;
  - hisse payında "1 lot ≈ …, … eksik" görünüyor;
  - fiyatı yalnızca 20 gün öncesine ait olan kodda "fiyat yok" yazıyor;
  - "Aldım" formunda 10 ₺ komisyon → bekleyen ödenen+komisyon kadar düşüyor;
  - Karne sekmesinde "Yatırım: 1 alım…" satırı var;
  - konsolda hata yok.

- [ ] **Step 6: Commit** (onaylıysa): `git add diogenes/app/public/app.js && git commit -m "Diogenes yatirim ekleri: arayuz"`

---

### Sonrası (ayrı onaylar)

Canlı göç `0010` (`--remote`), deploy ve push.
