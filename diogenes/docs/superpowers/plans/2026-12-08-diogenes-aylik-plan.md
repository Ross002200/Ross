# Aylık plan ("kendi fonumuz") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kullanıcının seçtiği aylık bülten ve BIST 30 ağırlıkları bir bulut rutininden gelsin. Diogenes bunları yatırım paylarına çevirip onay kartıyla sunsun.

**Architecture:**
- Yeni saf modül `src/aylikplan.js` denetimi, pay hesabını, eşleştirmeyi ve SQL üretimini yapar. SQLite bellekte, gerçek migrasyonlarla test edilir.
- Worker şu dört noktaya bağlanır:
  - `/api/piyasa`: gövdedeki `aylik_plan` alanı;
  - ana sayfa yanıtı: `aylikPlan` alanı;
  - `POST /api/aylik-plan`;
  - sabah cron'u.
- Veri `scan/relay.py` → `scan/piyasa.py` hattıyla gelir.

**Tech Stack:** Cloudflare Worker + D1, vanilla JS PWA, `node --test` (node:sqlite), Python (pytest) tarayıcı betikleri.

**Spec:** `docs/superpowers/specs/2026-12-07-diogenes-aylik-plan-design.md`

## Global Constraints

- Claude ya da Diogenes hiçbir varlık seçmez. Hisse listesi kaynaktaki sıralamadan olduğu gibi gelir.
- Depo herkese açık. Testlerde gerçek tutar, kişisel veri ya da gerçek hisse kodu kullanılmaz (`AAAAA` gibi uydurma kodlar).
- Paylar her zaman 2 ondalıktır, toplamları tam %100'dür, en çok 20 pay olabilir.
- Fon ve hisse kodları varlıklarla birlikte en çok 20 farklı kod olabilir.
- Payları değiştiren her yazım tek D1 batch'inde yapılır.
- Kullanıcıya görünen metinler Türkçedir ve "tavsiye değil" çizgisini korur.
- Commit, deploy, push ve rutin oluşturma ayrı onay ister. Plan adımlarındaki commit'ler yalnızca kullanıcının uygulama onayından sonra yapılır.

## Spec'ten sapmalar (kurallar)

1. **Rutin saati 04:00 UTC** (ayın 4'ü). Spec 06:00 diyordu. Piyasa iş akışı 05:00 UTC'de çalışıyor; rutin ondan önce bitmeli ki plan aynı sabah gelsin.
2. **Yeni plan gelince eski aylardan `bekliyor` kalan kayıtlar `gecildi` olur.** Yoksa yeni ay uygulandıktan sonra eski kart geri çıkar.
3. **"Plan gelmedi" bildirimi yalnızca tabloda en az bir plan varsa gider.** İlk plan gelmeden yayına alındığında yersiz bildirim olmasın.
4. **Bekleyen aktarımının hedefi mevduat payıdır; mevduat payı yoksa en büyük pay.** Spec mevduatın her zaman var olduğunu varsayıyor.
5. **`piyasa.py` planı yalnızca `ay`'ı bu ay ya da sonrasıysa gönderir.** Geçen ayın dosyası her sabah "ay geçersiz" reddi doğurmasın.

## Review Focus

1. **Kart açıkken payların elle düzenlenmesi.** Uygula, eşleşmeyi o andaki paylarla yeniden kurmalı (worker uygulamadan hemen önce `veriYukle` yapar) ve kaybolan bir bekleyen olmamalı.
2. **Aynı anda iki "Uygula".** İkincisi hiçbir şey yazmamalı. Test: Task 2, "ikinci uygula etkisiz".
3. **Mevcut payların arasında aynı tür ve kodda iki satır olması** (şu an üç tane `tl` pay var). En küçük kimlikli olan eşleşir, diğerleri silinir ve bekleyenleri aktarılır. Test: Task 2, "çift satır".
4. **Geçersiz plan her sabah yeniden gönderilir.** Bildirim aynı ay ve aynı neden için bir kez gider. Test: Task 1, `planHataBildirimi`.
5. **Ağırlıklarda yuvarlama ya da eşit ağırlık.** Toplam her durumda tam 10000 (yüzde-yüzde) olmalı ve sıra kararlı kalmalı. Test: Task 1, "eşit ağırlık".

---

### Task 1: Denetim ve pay hesabı (`src/aylikplan.js`)

**Files:**
- Create: `app/src/aylikplan.js`
- Create: `app/tests/aylikplan.test.js`
- Modify: `app/package.json` (test listesine `tests/aylikplan.test.js`)

**Interfaces:**
- Produces:
  - `aylikPlanDogrula(b, bugun) → plan`. `plan` şu alanları taşır: `{ay, kaynak:{bulten_url,bulten_tarihi,agirlik_url,agirlik_tarihi}, ust:{fon,mevduat}, fon_ici:{tl_hisse,tl_faiz,kiymetli_maden,yabanci_hisse}, hisseler:[{kod,agirlik}]}`. Plan geçersizse `Hata` fırlatır.
  - `aylikPaylar(plan) → [{ad,tur,kod,oran,sira}]`.
  - `planYokHatirlatma(gun, {buAyVar, herhangiVar}, gonderilmis:Set) → {anahtar,baslik,metin}|null`.
  - `planHataBildirimi(bugun, neden, gonderilmis:Set) → {anahtar,baslik,metin}|null`.

- [ ] **Step 1: Write the failing test** (`app/tests/aylikplan.test.js`)

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import {aylikPlanDogrula,aylikPaylar,planYokHatirlatma,planHataBildirimi} from "../src/aylikplan.js";
import {listeDogrula} from "../src/core.js";

// Uydurma kodlar ve örnek bülten oranları (depo herkese açık).
const KODLAR=["AAAAA","BBBBB","CCCCC","DDDDD","EEEEE","FFFFF","GGGGG","HHHHH","IIIII","JJJJJ"];
const AG=[20,15,12,10,9,8,7,7,6,6];
const P=o=>({ay:"2027-01",kaynak:{bulten_url:"https://ornek.test/b",bulten_tarihi:"2027-01-03",agirlik_url:"https://ornek.test/a",agirlik_tarihi:"2027-01-02"},
  ust:{fon:50,mevduat:50},fon_ici:{tl_hisse:25,tl_faiz:45,kiymetli_maden:20,yabanci_hisse:10},
  hisseler:KODLAR.map((kod,i)=>({kod,agirlik:AG[i]})),...o});
const BUGUN="2027-01-04";

test("aylikPlanDogrula: geçerli plan geçer, kodlar büyük harfe çevrilir", () => {
  const p=aylikPlanDogrula(P({hisseler:KODLAR.map((kod,i)=>({kod:kod.toLowerCase(),agirlik:AG[i]}))}),BUGUN);
  assert.equal(p.hisseler[0].kod,"AAAAA");
  assert.equal(aylikPlanDogrula(P({ay:"2027-02"}),BUGUN).ay,"2027-02","gelecek ay da olur");
  assert.equal(aylikPlanDogrula(P({ay:"2026-12",kaynak:{...P().kaynak}}),"2026-12-31").ay,"2026-12");
  assert.doesNotThrow(()=>aylikPlanDogrula(P({ust:{fon:50.03,mevduat:50}}),BUGUN),"±0,05 tolerans");
});

test("aylikPlanDogrula: ret kuralları", () => {
  const ret=(o,bugun=BUGUN)=>assert.throws(()=>aylikPlanDogrula(o,bugun),{name:"Hata"});
  ret(null);
  ret(P({ay:"2026-12"}));ret(P({ay:"2027-03"}));ret(P({ay:"2027-1"}));
  ret(P({ay:"2027-01"}),"2026-11-30");
  ret(P({kaynak:{...P().kaynak,bulten_url:"http://ornek.test"}}));
  ret(P({kaynak:{...P().kaynak,agirlik_url:"javascript:alert(1)"}}));
  ret(P({kaynak:{...P().kaynak,bulten_tarihi:"3 Ocak"}}));
  ret(P({ust:{fon:60,mevduat:50}}));ret(P({ust:{fon:-10,mevduat:110}}));ret(P({ust:{fon:"50",mevduat:50}}));
  ret(P({fon_ici:{tl_hisse:25,tl_faiz:45,kiymetli_maden:20}}));
  ret(P({fon_ici:{tl_hisse:25,tl_faiz:45,kiymetli_maden:20,yabanci_hisse:11}}));
  ret(P({hisseler:P().hisseler.slice(0,9)}));
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"AAAAA",agirlik:5}]}),"tekrar");
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"A",agirlik:5}]}));
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"KKK-K",agirlik:5}]}));
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"KKKKK",agirlik:0}]}));
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"KKKKK",agirlik:Infinity}]}));
});

test("aylikPaylar: örnek bülten, yuvarlama farkı en büyük paya, toplam tam 100", () => {
  const r=aylikPaylar(aylikPlanDogrula(P(),BUGUN));
  assert.deepEqual(r.slice(0,3),[
    {ad:"Mevduat",tur:"mevduat",kod:"",oran:72.48,sira:1},
    {ad:"Gram altın",tur:"altin_gram",kod:"GRAM",oran:10,sira:2},
    {ad:"Dolar",tur:"doviz",kod:"USDTRY",oran:5,sira:3}]);
  assert.deepEqual(r.slice(3).map(x=>[x.ad,x.kod,x.oran]),[
    ["AAAAA","BIST:AAAAA",2.5],["BBBBB","BIST:BBBBB",1.88],["CCCCC","BIST:CCCCC",1.5],["DDDDD","BIST:DDDDD",1.25],["EEEEE","BIST:EEEEE",1.13],
    ["FFFFF","BIST:FFFFF",1],["GGGGG","BIST:GGGGG",0.88],["HHHHH","BIST:HHHHH",0.88],["IIIII","BIST:IIIII",0.75],["JJJJJ","BIST:JJJJJ",0.75]]);
  assert.equal(r.reduce((t,x)=>t+Math.round(x.oran*100),0),10000);
  assert.doesNotThrow(()=>listeDogrula("yatirim_pay",r),"mevcut pay doğrulamasından geçer");
});

test("aylikPaylar: sıfır pay düşer, eşit ağırlıkta sıra kararlı, ağırlık toplamı 100 olmak zorunda değil", () => {
  const r=aylikPaylar(aylikPlanDogrula(P({fon_ici:{tl_hisse:25,tl_faiz:45,kiymetli_maden:30,yabanci_hisse:0},hisseler:KODLAR.map(kod=>({kod,agirlik:3.3}))}),BUGUN));
  assert.equal(r.some(x=>x.tur==="doviz"),false);
  assert.deepEqual(r.filter(x=>x.tur==="hisse").map(x=>x.ad),KODLAR);
  assert.equal(r.reduce((t,x)=>t+Math.round(x.oran*100),0),10000);
  assert.deepEqual(r.map(x=>x.sira),r.map((_,i)=>i+1));
  assert.doesNotThrow(()=>listeDogrula("yatirim_pay",r));
});

test("planYokHatirlatma: 7'sinden önce, plan varken, hiç plan yokken ya da gönderilmişse yok", () => {
  const b=s=>planYokHatirlatma(s.gun,{buAyVar:s.buAy??false,herhangiVar:s.her??true},new Set(s.g||[]));
  assert.equal(b({gun:"2027-01-06"}),null);
  assert.deepEqual(b({gun:"2027-01-07"}),{anahtar:"aylikplan:yok:2027-01",baslik:"Aylık plan",metin:"Bu ayın planı gelmedi; paylar eskisi gibi."});
  assert.equal(b({gun:"2027-01-09",buAy:true}),null);
  assert.equal(b({gun:"2027-01-09",her:false}),null);
  assert.equal(b({gun:"2027-01-09",g:["aylikplan:yok:2027-01"]}),null);
});

test("planHataBildirimi: aynı ay ve aynı neden için bir kez", () => {
  const u=planHataBildirimi("2027-01-04","Hisse listesi 10 kalem olmalı.",new Set());
  assert.deepEqual(u,{anahtar:"aylikplan:hata:2027-01:Hisse listesi 10 kalem olmalı.",baslik:"Aylık plan",metin:"Aylık plan okunamadı: Hisse listesi 10 kalem olmalı."});
  assert.equal(planHataBildirimi("2027-01-05","Hisse listesi 10 kalem olmalı.",new Set([u.anahtar])),null);
  assert.notEqual(planHataBildirimi("2027-01-05","Plan ayı geçersiz.",new Set([u.anahtar])),null);
  assert.ok(planHataBildirimi("2027-01-05","x".repeat(300),new Set()).anahtar.length<=100);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && node --test tests/aylikplan.test.js`
Expected: FAIL, "Cannot find module ... aylikplan.js".

- [ ] **Step 3: Write minimal implementation** (`app/src/aylikplan.js`)

```js
// Aylık plan ("kendi fonumuz"): kullanıcının seçtiği bültenin ve endeks ağırlıklarının mekanik takibi (saf; ağ ve D1 yok).
// Hiçbir varlık burada seçilmez: hisseler kaynaktaki sıralamadan gelir. Tavsiye değil, hesap.
// Spec: 2026-12-07-diogenes-aylik-plan-design.md
import {Hata,ayAdi} from "./core.js";

const sayi=v=>typeof v==="number"&&Number.isFinite(v);
const AY=/^\d{4}-(0[1-9]|1[0-2])$/,GUN=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const sonrakiAy=ay=>{const [y,m]=ay.split("-").map(Number);return m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,"0")}`;};
function grup(o,alanlar,ad){
  if(!o||typeof o!=="object")throw new Hata(`${ad} eksik.`);
  const d=alanlar.map(a=>o[a]);
  if(!d.every(x=>sayi(x)&&x>=0))throw new Hata(`${ad} değerleri geçersiz.`);
  const t=d.reduce((a,b)=>a+b,0);
  if(Math.abs(t-100)>0.05)throw new Hata(`${ad} toplamı 100 değil.`);
  return Object.fromEntries(alanlar.map((a,i)=>[a,d[i]]));
}
export function aylikPlanDogrula(b,bugun){
  if(!b||typeof b!=="object")throw new Hata("Plan okunamadı.");
  const buAy=bugun.slice(0,7);
  if(!AY.test(String(b.ay))||(b.ay!==buAy&&b.ay!==sonrakiAy(buAy)))throw new Hata("Plan ayı geçersiz.");
  const k=b.kaynak||{};
  for(const a of ["bulten_url","agirlik_url"])if(typeof k[a]!=="string"||!k[a].startsWith("https://")||k[a].length>500)throw new Hata("Kaynak bağlantısı geçersiz.");
  for(const a of ["bulten_tarihi","agirlik_tarihi"])if(!GUN.test(String(k[a])))throw new Hata("Kaynak tarihi geçersiz.");
  const ust=grup(b.ust,["fon","mevduat"],"Üst dağılım");
  const fon_ici=grup(b.fon_ici,["tl_hisse","tl_faiz","kiymetli_maden","yabanci_hisse"],"Fon içi dağılım");
  if(!Array.isArray(b.hisseler)||b.hisseler.length!==10)throw new Hata("Hisse listesi 10 kalem olmalı.");
  const hisseler=b.hisseler.map(x=>{
    const kod=String(x?.kod??"").trim().toUpperCase();
    if(!/^[A-Z0-9]{2,12}$/.test(kod))throw new Hata(`Hisse kodu geçersiz: ${kod.slice(0,12)}`);
    if(!(sayi(x.agirlik)&&x.agirlik>0))throw new Hata(`Hisse ağırlığı geçersiz: ${kod}`);
    return {kod,agirlik:x.agirlik};
  });
  if(new Set(hisseler.map(x=>x.kod)).size!==10)throw new Hata("Hisse kodları tekrar ediyor.");
  return {ay:b.ay,kaynak:{bulten_url:k.bulten_url,bulten_tarihi:k.bulten_tarihi,agirlik_url:k.agirlik_url,agirlik_tarihi:k.agirlik_tarihi},ust,fon_ici,hisseler};
}
// Kullanıcının eşleme kuralı: faiz → mevduat, kıymetli maden → gram altın, yabancı hisse → USD, TL hisse → 10 hisse (ağırlıkla).
export function aylikPaylar(p){
  const f=p.ust.fon,hT=p.hisseler.reduce((t,x)=>t+x.agirlik,0);
  const ham=[
    {ad:"Mevduat",tur:"mevduat",kod:"",y:p.ust.mevduat+f*p.fon_ici.tl_faiz/100},
    {ad:"Gram altın",tur:"altin_gram",kod:"GRAM",y:f*p.fon_ici.kiymetli_maden/100},
    {ad:"Dolar",tur:"doviz",kod:"USDTRY",y:f*p.fon_ici.yabanci_hisse/100},
    ...[...p.hisseler].sort((a,b)=>b.agirlik-a.agirlik).map(x=>({ad:x.kod,tur:"hisse",kod:`BIST:${x.kod}`,y:f*p.fon_ici.tl_hisse/100*x.agirlik/hT})),
  ].map(x=>({...x,yy:Math.round(x.y*100)})).filter(x=>x.yy>0);
  let b=0;ham.forEach((x,i)=>{if(x.yy>ham[b].yy)b=i;});
  ham[b].yy+=10000-ham.reduce((t,x)=>t+x.yy,0);
  return ham.map((x,i)=>({ad:x.ad,tur:x.tur,kod:x.kod,oran:x.yy/100,sira:i+1}));
}
export function planYokHatirlatma(gun,{buAyVar,herhangiVar},gonderilmis){
  const anahtar=`aylikplan:yok:${gun.slice(0,7)}`;
  if(Number(gun.slice(8))<7||buAyVar||!herhangiVar||gonderilmis.has(anahtar))return null;
  return {anahtar,baslik:"Aylık plan",metin:"Bu ayın planı gelmedi; paylar eskisi gibi."};
}
export function planHataBildirimi(bugun,neden,gonderilmis){
  const anahtar=`aylikplan:hata:${bugun.slice(0,7)}:${neden}`.slice(0,100);
  if(gonderilmis.has(anahtar))return null;
  return {anahtar,baslik:"Aylık plan",metin:`Aylık plan okunamadı: ${neden}`};
}
```

> `ayAdi` importu Task 2'deki `planKarsilastir` içinde kullanılır; Task 1'de kullanılmaması sorun değil.

- [ ] **Step 4: Run tests and add to the suite**

`app/package.json` içindeki `test` betiğinin sonuna ` tests/aylikplan.test.js` ekle.
Run: `cd app && node --test tests/aylikplan.test.js && npm test`
Expected: Yeni dosyadaki 6 testin hepsi PASS. Bütün paket PASS (98 + 6).

- [ ] **Step 5: Commit** (yalnızca uygulama onayı alındıysa)

```bash
git add diogenes/app/src/aylikplan.js diogenes/app/tests/aylikplan.test.js diogenes/app/package.json
git commit -m "Diogenes aylik plan: denetim ve pay hesabi"
```

---

### Task 2: Eşleştirme, kart verisi ve SQL (göç 0009)

**Files:**
- Create: `app/migrations/0009_aylik_plan.sql`
- Modify: `app/src/aylikplan.js` (yeni dışa aktarımlar)
- Test: `app/tests/aylikplan.test.js`

**Interfaces:**
- Consumes: `aylikPaylar(plan)` (Task 1).
- Produces:
  - `eslestir(paylar, yeni) → {eslesen:[{id, y}], eklenen:[y], silinen:[pay]}`.
  - `planKarsilastir(plan, paylar, varliklar) → {ay, baslik, kaynak, satirlar:[{ad, eski:number|null, yeni:number}], cikan:[{ad, oran}], aktarim:[{ad, tutar}], hedef:string, engel:string|null}`.
  - `planKaydetSql(plan, simdi) → [[sql, ...params], ...]`.
  - `aylikUygulaSql(ay, paylar, yeni, simdi) → [[sql, ...params], ...]`.
  - `aylikGecSql(ay, simdi) → [sql, ...params]`.

- [ ] **Step 1: Write the migration** (`app/migrations/0009_aylik_plan.sql`)

```sql
-- Aylık plan: rutinden gelen bülten + endeks ağırlıkları; kullanıcı "Uygula" diyene kadar paylara dokunulmaz.
CREATE TABLE aylik_plan (ay TEXT PRIMARY KEY, govde TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor',
  geldi TEXT NOT NULL, karar TEXT);
```

- [ ] **Step 2: Write the failing tests** (`app/tests/aylikplan.test.js` sonuna ekle)

```js
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {eslestir,planKarsilastir,planKaydetSql,aylikUygulaSql,aylikGecSql} from "../src/aylikplan.js";

function vt(paylar){
  const db=new DatabaseSync(":memory:");
  for(const f of fs.readdirSync(new URL("../migrations/",import.meta.url)).sort())db.exec(fs.readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  for(const p of paylar)db.prepare("INSERT INTO yatirim_pay(id,ad,tur,kod,oran,bekleyen_kurus,sira) VALUES(?,?,?,?,?,?,?)").run(p.id,p.ad,p.tur,p.kod,p.oran,p.bekleyen_kurus,p.sira??p.id);
  return db;
}
const parti=(db,ifadeler)=>{db.exec("BEGIN");try{for(const [s,...p] of ifadeler)db.prepare(s).run(...p);db.exec("COMMIT");return true;}catch(e){db.exec("ROLLBACK");throw e;}};
const paylarOku=db=>db.prepare("SELECT id,ad,tur,kod,oran,bekleyen_kurus,sira FROM yatirim_pay ORDER BY sira,id").all().map(r=>({...r}));
const PL=aylikPlanDogrula(P(),BUGUN),YENI=aylikPaylar(PL);
// Uydurma mevcut paylar: üçü geçici "tl", biri sürecek (gram altın), biri çıkacak hisse (bekleyenli).
const ESKI=[
  {id:1,ad:"Geçici 1",tur:"tl",kod:"",oran:20,bekleyen_kurus:0},
  {id:2,ad:"Geçici 2",tur:"tl",kod:"",oran:20,bekleyen_kurus:0},
  {id:3,ad:"Altın",tur:"altin_gram",kod:"GRAM",oran:10,bekleyen_kurus:700},
  {id:4,ad:"Mevduat",tur:"mevduat",kod:"",oran:40,bekleyen_kurus:100},
  {id:5,ad:"ZZZZZ",tur:"hisse",kod:"BIST:ZZZZZ",oran:10,bekleyen_kurus:340},
];

test("eslestir: tür+kod eşleşir, çift satırda en küçük kimlik kalır", () => {
  const e=eslestir(ESKI,YENI);
  assert.deepEqual(e.eslesen.map(x=>[x.id,x.y.tur]),[[4,"mevduat"],[3,"altin_gram"]]);
  assert.equal(e.eklenen.length,YENI.length-2);
  assert.deepEqual(e.silinen.map(p=>p.id),[1,2,5]);
  const cift=eslestir([{id:9,tur:"mevduat",kod:""},{id:8,tur:"mevduat",kod:""}],YENI);
  assert.equal(cift.eslesen[0].id,8);assert.deepEqual(cift.silinen.map(p=>p.id),[9]);
});

test("planKarsilastir: satırlar, çıkanlar, aktarım, kod sınırı", () => {
  const k=planKarsilastir(PL,ESKI,[]);
  assert.equal(k.ay,"2027-01");
  assert.equal(k.baslik,"Ocak 2027 planı hazır (Yapı Kredi, 2027-01-03 bülteni)");
  assert.deepEqual(k.satirlar[0],{ad:"Mevduat",eski:40,yeni:72.48});
  assert.deepEqual(k.satirlar[3],{ad:"AAAAA",eski:null,yeni:2.5});
  assert.deepEqual(k.cikan,[{ad:"Geçici 1",oran:20},{ad:"Geçici 2",oran:20},{ad:"ZZZZZ",oran:10}]);
  assert.deepEqual(k.aktarim,[{ad:"ZZZZZ",tutar:340}]);
  assert.equal(k.hedef,"Mevduat");
  assert.equal(k.engel,null);
  const varliklar=Array.from({length:11},(_,i)=>({kod:`FON:F${String(i).padStart(2,"0")}`}));
  assert.match(planKarsilastir(PL,ESKI,varliklar).engel,/20 farklı/);
});

test("planKaydetSql: yeni ay bekliyor; bekleyen aynı ay güncellenir; karara bağlanan ay yok sayılır; eski bekleyen geçilir", () => {
  const db=vt([]);
  parti(db,planKaydetSql({...PL,ay:"2026-12"},"t0"));
  parti(db,planKaydetSql(PL,"t1"));
  const ay=a=>({...db.prepare("SELECT durum,geldi FROM aylik_plan WHERE ay=?").get(a)});
  assert.deepEqual(ay("2026-12"),{durum:"gecildi",geldi:"t0"});
  assert.deepEqual(ay("2027-01"),{durum:"bekliyor",geldi:"t1"});
  parti(db,planKaydetSql(PL,"t2"));
  assert.equal(ay("2027-01").geldi,"t2");
  parti(db,[aylikGecSql("2027-01","t3")]);
  parti(db,planKaydetSql(PL,"t4"));
  assert.deepEqual(ay("2027-01"),{durum:"gecildi",geldi:"t2"});
});

test("aylikUygulaSql: eşleşen bekleyenini korur, yeni eklenir, çıkanın bekleyeni mevduata geçer, toplam 100", () => {
  const db=vt(ESKI);parti(db,planKaydetSql(PL,"t1"));
  parti(db,aylikUygulaSql("2027-01",ESKI,YENI,"t2"));
  const r=paylarOku(db);
  assert.equal(r.length,YENI.length);
  assert.equal(r.reduce((t,x)=>t+Math.round(x.oran*100),0),10000);
  assert.deepEqual(r[0],{id:4,ad:"Mevduat",tur:"mevduat",kod:"",oran:72.48,bekleyen_kurus:100+340,sira:1});
  assert.deepEqual(r[1],{id:3,ad:"Gram altın",tur:"altin_gram",kod:"GRAM",oran:10,bekleyen_kurus:700,sira:2});
  assert.equal(r.reduce((t,x)=>t+x.bekleyen_kurus,0),100+340+700,"hiçbir bekleyen kaybolmaz");
  assert.deepEqual({...db.prepare("SELECT durum,karar FROM aylik_plan").get()},{durum:"uygulandi",karar:"t2"});
});

test("aylikUygulaSql: ikinci uygula etkisiz; mevduat yoksa aktarım en büyük paya", () => {
  const db=vt(ESKI);parti(db,planKaydetSql(PL,"t1"));
  parti(db,aylikUygulaSql("2027-01",ESKI,YENI,"t2"));
  const once=paylarOku(db);
  parti(db,aylikUygulaSql("2027-01",ESKI,YENI,"t3"));
  assert.deepEqual(paylarOku(db),once);
  // Mevduatsız plan: üst mevduat 0, faiz 0.
  const P2=aylikPlanDogrula(P({ust:{fon:100,mevduat:0},fon_ici:{tl_hisse:40,tl_faiz:0,kiymetli_maden:40,yabanci_hisse:20}}),BUGUN),Y2=aylikPaylar(P2);
  assert.equal(Y2.some(x=>x.tur==="mevduat"),false);
  const db2=vt(ESKI);parti(db2,planKaydetSql(P2,"t1"));
  assert.equal(planKarsilastir(P2,ESKI,[]).hedef,"Gram altın");
  parti(db2,aylikUygulaSql("2027-01",ESKI,Y2,"t2"));
  const r2=paylarOku(db2);
  assert.equal(r2.find(x=>x.tur==="altin_gram").bekleyen_kurus,700+100+340);
  assert.equal(r2.reduce((t,x)=>t+x.bekleyen_kurus,0),1140);
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd app && node --test tests/aylikplan.test.js`
Expected: FAIL, "does not provide an export named 'eslestir'".

- [ ] **Step 4: Implement** (`app/src/aylikplan.js` sonuna ekle)

```js
const anahtarOf=p=>`${p.tur}|${p.kod}`;
// Mevcut paylarla yeni paylar tür+kod ile eşleşir; aynı tür+kodda birden çok satır varsa en küçük kimlik eşleşir, gerisi silinir.
export function eslestir(paylar,yeni){
  const kalan=[...paylar].sort((a,b)=>a.id-b.id),eslesen=[],eklenen=[];
  for(const y of yeni){
    const i=kalan.findIndex(p=>anahtarOf(p)===anahtarOf(y));
    if(i<0)eklenen.push(y);else eslesen.push({id:kalan.splice(i,1)[0].id,y});
  }
  return {eslesen,eklenen,silinen:kalan};
}
// Çıkan payların bekleyeni buraya aktarılır: mevduat, yoksa en büyük pay.
const aktarimHedefi=yeni=>yeni.find(y=>y.tur==="mevduat")||yeni.reduce((a,b)=>b.oran>a.oran?b:a);
export function planKarsilastir(plan,paylar,varliklar){
  const yeni=aylikPaylar(plan),{eslesen,silinen}=eslestir(paylar,yeni),eski=new Map(eslesen.map(e=>[e.y,paylar.find(p=>p.id===e.id).oran]));
  const kodlar=new Set([...yeni,...varliklar].map(r=>r.kod).filter(k=>k.includes(":")));
  return {ay:plan.ay,baslik:`${ayAdi(plan.ay)} planı hazır (Yapı Kredi, ${plan.kaynak.bulten_tarihi} bülteni)`,kaynak:plan.kaynak,
    satirlar:yeni.map(y=>({ad:y.ad,eski:eski.has(y)?eski.get(y):null,yeni:y.oran})),
    cikan:silinen.map(p=>({ad:p.ad,oran:p.oran})),
    aktarim:silinen.filter(p=>p.bekleyen_kurus>0).map(p=>({ad:p.ad,tutar:p.bekleyen_kurus})),
    hedef:aktarimHedefi(yeni).ad,
    engel:kodlar.size>20?"Varlıklar ve yatırım planında en çok 20 farklı fon/hisse kodu olabilir.":null};
}
export function planKaydetSql(p,simdi){
  return [
    ["UPDATE aylik_plan SET durum='gecildi',karar=? WHERE ay<? AND durum='bekliyor'",simdi,p.ay],
    ["INSERT INTO aylik_plan(ay,govde,durum,geldi) VALUES(?,?,'bekliyor',?) ON CONFLICT(ay) DO UPDATE SET govde=excluded.govde,geldi=excluded.geldi WHERE aylik_plan.durum='bekliyor'",p.ay,JSON.stringify(p),simdi],
  ];
}
// Tek batch: her ifade planın hâlâ "bekliyor" olmasına bağlı; durum en son değişir. İkinci "Uygula" hiçbir şey yazmaz.
export function aylikUygulaSql(ay,paylar,yeni,simdi){
  const G="EXISTS(SELECT 1 FROM aylik_plan WHERE ay=? AND durum='bekliyor')";
  const {eslesen,eklenen,silinen}=eslestir(paylar,yeni),h=aktarimHedefi(yeni),st=[];
  for(const {id,y} of eslesen)st.push([`UPDATE yatirim_pay SET ad=?,oran=?,sira=? WHERE id=? AND ${G}`,y.ad,y.oran,y.sira,id,ay]);
  for(const y of eklenen)st.push([`INSERT INTO yatirim_pay(ad,tur,kod,oran,sira) SELECT ?,?,?,?,? WHERE ${G}`,y.ad,y.tur,y.kod,y.oran,y.sira,ay]);
  for(const p of silinen){
    st.push([`UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus+COALESCE((SELECT bekleyen_kurus FROM yatirim_pay WHERE id=?),0) WHERE id=(SELECT MIN(id) FROM yatirim_pay WHERE tur=? AND kod=?) AND ${G}`,p.id,h.tur,h.kod,ay]);
    st.push([`DELETE FROM yatirim_pay WHERE id=? AND ${G}`,p.id,ay]);
  }
  st.push(["UPDATE aylik_plan SET durum='uygulandi',karar=? WHERE ay=? AND durum='bekliyor'",simdi,ay]);
  return st;
}
export const aylikGecSql=(ay,simdi)=>["UPDATE aylik_plan SET durum='gecildi',karar=? WHERE ay=? AND durum='bekliyor'",simdi,ay];
```

> Aktarım hedefi `MIN(id)` ile bulunur. Hedef pay eşleşmişse o satırın kimliğidir. Yeni eklendiyse INSERT'ten sonra gelen tek satırdır, çünkü silme ifadeleri INSERT'lerden sonra çalışır.

- [ ] **Step 5: Run tests**

Run: `cd app && node --test tests/aylikplan.test.js && npm test`
Expected: Bütün testler PASS.

- [ ] **Step 6: Commit** (onaylıysa)

```bash
git add diogenes/app/migrations/0009_aylik_plan.sql diogenes/app/src/aylikplan.js diogenes/app/tests/aylikplan.test.js
git commit -m "Diogenes aylik plan: eslestirme, kart verisi ve SQL"
```

---

### Task 3: Worker bağlantıları

**Files:**
- Modify: `app/src/worker.js`. Değişecek yerler:
  - import satırları (1–11);
  - `durumYaniti` dönüşü (satır ~76);
  - `piyasaYaz` (satır ~330–346);
  - rotalar (satır ~514);
  - `zamanli` (satır ~634–641).

**Interfaces:**
- Consumes: Task 1 ve 2'nin bütün dışa aktarımları; worker'daki `hepsi`, `nowIso`, `bildirimGonder`, `uyariYaz`, `veriYukle`, `Hata` ve `json`.
- Produces:
  - Ana sayfa yanıtında `aylikPlan` alanı (`planKarsilastir` çıktısı ya da `null`).
  - `POST /api/aylik-plan` gövdesi `{ay, karar:"uygula"|"gec"}`, yanıtı `{ok:true}`.
  - `/api/piyasa` yanıtında `aylik_plan` alanı: `"bekliyor"`, `"yok sayıldı"`, `"ret: <neden>"` ya da `null`.

- [ ] **Step 1: Import'u ekle** (satır 9'dan sonra)

```js
import {aylikPlanDogrula,aylikPaylar,planKarsilastir,planKaydetSql,aylikUygulaSql,aylikGecSql,planYokHatirlatma,planHataBildirimi} from "./aylikplan.js";
```

- [ ] **Step 2: Ana sayfa yanıtı.** `durumYaniti` içinde `const vd=await varlikDurumu(env,v,bugun);` satırından sonra şunu ekle:

```js
  const ap=await env.DB.prepare("SELECT govde FROM aylik_plan WHERE durum='bekliyor' ORDER BY ay DESC LIMIT 1").first();
```

Dönüşteki `yatirim:planYaniti(v),piyasaVarsayim:vd.piyasaVarsayim};` parçasını şununla değiştir:

```js
yatirim:planYaniti(v),aylikPlan:ap?planKarsilastir(JSON.parse(ap.govde),v.yatirimPay,v.varliklar):null,piyasaVarsayim:vd.piyasaVarsayim};
```

- [ ] **Step 3: Planı alma.** `piyasaYaz`'dan önce şu fonksiyonu ekle:

```js
// Aylık plan piyasa gövdesiyle gelir; geçersizse piyasa yazımı bozulmaz, kullanıcıya (ay+neden başına bir kez) bildirim gider.
async function aylikPlanAl(env,ham,bugun){
  let p;
  try{p=aylikPlanDogrula(ham,bugun);}
  catch(e){
    if(!(e instanceof Hata))throw e;
    const gon=new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar LIKE 'aylikplan:hata:%'")).map(r=>r.anahtar));
    const u=planHataBildirimi(bugun,e.message,gon);
    if(u&&await bildirimGonder(env,u,"aylikplan").catch(x=>{console.error("aylık plan bildirimi",x&&x.message);return false;}))await uyariYaz(env,u.anahtar,bugun);
    return "ret: "+e.message;
  }
  const r=await env.DB.batch(planKaydetSql(p,nowIso()).map(([s,...a])=>env.DB.prepare(s).bind(...a)));
  return r[1].meta.changes?"bekliyor":"yok sayıldı";
}
```

`piyasaYaz` içinde `return {ok:true,yazilan:...,ozet};` satırını şununla değiştir:

```js
  const aylik_plan=b.aylik_plan!=null?await aylikPlanAl(env,b.aylik_plan,bugun):null;
  return {ok:true,yazilan:g.satirlar.length,supheli:g.satirlar.filter(r=>r.durum==="supheli").length,ozet,aylik_plan};
```

- [ ] **Step 4: Karar ucu.** `yatirimIptal`'dan sonra şunu ekle:

```js
async function aylikPlanKarar(env,b){
  const ay=String(b.ay||""),row=await env.DB.prepare("SELECT govde,durum FROM aylik_plan WHERE ay=?").bind(ay).first();
  if(!row)throw new Hata("Plan bulunamadı.");
  if(row.durum!=="bekliyor")throw new Hata("Bu plan zaten karara bağlandı.");
  if(b.karar==="gec"){const [s,...a]=aylikGecSql(ay,nowIso());await env.DB.prepare(s).bind(...a).run();return {ok:true};}
  if(b.karar!=="uygula")throw new Hata("Geçersiz karar.");
  const plan=JSON.parse(row.govde),v=await veriYukle(env),k=planKarsilastir(plan,v.yatirimPay,v.varliklar);
  if(k.engel)throw new Hata(k.engel);
  await env.DB.batch(aylikUygulaSql(ay,v.yatirimPay,aylikPaylar(plan),nowIso()).map(([s,...a])=>env.DB.prepare(s).bind(...a)));
  return {ok:true};
}
```

Rotalarda `if(p==="/api/yatirim/iptal"&&m==="POST")return json(await yatirimIptal(env,b));` satırından sonra şunu ekle:

```js
    if(p==="/api/aylik-plan"&&m==="POST")return json(await aylikPlanKarar(env,b));
```

- [ ] **Step 5: Cron hatırlatması.** `zamanli` içinde, yatırım hatırlatmasından (`if(hb&&...)` satırı) sonra, aynı `if(cron==="0 5 * * *")` bloğuna şunu ekle:

```js
    const ayk=gun.slice(0,7),[buAy,herhangi,yokG]=await Promise.all([env.DB.prepare("SELECT 1 AS x FROM aylik_plan WHERE ay=?").bind(ayk).first(),
      env.DB.prepare("SELECT 1 AS x FROM aylik_plan LIMIT 1").first(),hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",`aylikplan:yok:${ayk}`)]);
    const py=planYokHatirlatma(gun,{buAyVar:!!buAy,herhangiVar:!!herhangi},new Set(yokG.map(r=>r.anahtar)));
    if(py&&await bildirimGonder(env,py,"aylikplan").catch(e=>{console.error("aylık plan bildirimi",e&&e.message);return false;}))await uyariYaz(env,py.anahtar,gun);
```

- [ ] **Step 6: Doğrula**

Run: `cd app && npm test && node scripts/build.mjs && node node_modules/wrangler/bin/wrangler.js deploy --dry-run --outdir ../.tmp-dry`
Expected:
- testler PASS;
- build "kopyalandı" yazar;
- dry-run derleme hatasız biter (`Total Upload` satırı görünür).

Sonra `.tmp-dry` klasörünü sil.

Yerel duman testi:
1. `npm run dev` çalıştır.
2. Yerel D1'e göç uygula: `node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --local`.
3. Yerel `PIYASA_KEY` ile `/api/piyasa`'ya `{"gun":"<bugün>","satirlar":[],"aylik_plan":<Task 1'deki örnek, ay=bu ay>}` gönder.
4. Yanıtta `aylik_plan:"bekliyor"` olmalı.
5. Ana sayfa JSON'unda (`/api/durum` ya da uygulamanın kullandığı yol) `aylikPlan` dolu olmalı.

- [ ] **Step 7: Commit** (onaylıysa)

```bash
git add diogenes/app/src/worker.js
git commit -m "Diogenes aylik plan: worker baglantilari"
```

---

### Task 4: Arayüz kartı

**Files:**
- Modify: `app/public/app.js` (`yatirimKarti` fonksiyonundan önce yeni fonksiyon; ana sayfada `yatirimKarti()` çağrısından önce çağrı, satır ~349)

**Interfaces:**
- Consumes: `D.aylikPlan` (Task 3), mevcut `h`, `is`, `api`, `tl` ve `confirm`.

- [ ] **Step 1: Kartı yaz** (`function yatirimKarti(){` satırından önce)

```js
function aylikPlanKarti(){
  const P=D.aylikPlan;if(!P)return null;
  const yz=x=>x==null?"—":"%"+String(x).replace(".",",");
  const karar=k=>is(()=>api("/api/aylik-plan",{method:"POST",govde:{ay:P.ay,karar:k}}),k==="uygula"?"Paylar güncellendi.":"Bu ay geçildi.");
  const bag=(href,metin)=>h("a",{href,target:"_blank",rel:"noopener noreferrer"},metin);
  return h("section",{class:"kart"},h("h2",{},P.baslik),
    h("ul",{class:"gecmis"},
      P.satirlar.map(s=>h("li",{},h("span",{},s.ad,h("small",{},s.eski==null?`yeni · ${yz(s.yeni)}`:s.eski===s.yeni?yz(s.yeni):`${yz(s.eski)} → ${yz(s.yeni)}`)))),
      P.cikan.map(c=>h("li",{},h("span",{},c.ad,h("small",{},`çıkıyor · ${yz(c.oran)}`))))),
    P.aktarim.map(a=>h("p",{class:"uyari"},`${a.ad} payında biriken ${tl(a.tutar)} ${P.hedef} payına aktarılacak.`)),
    P.engel&&h("p",{class:"uyari"},P.engel),
    h("p",{},bag(P.kaynak.bulten_url,"Bülten")," · ",bag(P.kaynak.agirlik_url,"Endeks ağırlıkları")),
    h("div",{class:"dugmeler"},
      h("button",{class:"ana",disabled:!!P.engel,onclick:()=>karar("uygula")},"Uygula"),
      h("button",{onclick:()=>{if(confirm("Bu ayın planı geçilsin mi? Paylar değişmez."))karar("gec");}},"Bu ay geç")),
    h("small",{},"Kaynağı sen seçtin; Diogenes yalnız takip eder. Tavsiye değil."));
}
```

- [ ] **Step 2: Ana sayfaya ekle.** Satır ~349'daki `    yatirimKarti(),` satırını şununla değiştir:

```js
    aylikPlanKarti(),
    yatirimKarti(),
```

(`h` fonksiyonu `null` çocukları atıyor mu, kontrol et. `cond&&h(...)` kalıbı zaten kullanılıyor; `null` da aynı yoldan atlanmalı. Atlanmıyorsa `aylikPlanKarti()||""` yaz ve bunu kural olarak ledger'a kaydet.)

- [ ] **Step 3: Tarayıcıda doğrula.** Task 3'teki yerel dev oturumunda planı göndermiştin; şunları kontrol et:
  - kart görünüyor;
  - "Uygula" sonrası "Yatırım planım" kartında 13 pay, toplam %100;
  - kart kayboluyor;
  - konsolda hata yok.

Ayrıca ikinci bir senaryo dene: planı tekrar gönder, ay `uygulandi` olduğu için kart çıkmamalı.

- [ ] **Step 4: Commit** (onaylıysa)

```bash
git add diogenes/app/public/app.js
git commit -m "Diogenes aylik plan: onay karti"
```

---

### Task 5: Veri hattı (relay, piyasa.py, iş akışı)

**Files:**
- Modify: `scan/relay.py:16-21` (TARGETS ve REQUIRED)
- Modify: `scan/piyasa.py` (`PLAN` sabiti, `aylik_plan()` fonksiyonu, `main` içinde gövdeye ekleme ve log)
- Modify: `.github/workflows/diogenes-piyasa.yml:41` (dosyayı da commit'le)
- Test: `scan/tests/test_piyasa.py`

**Interfaces:**
- Produces: `piyasa.aylik_plan(bugun:str) -> dict|None`. Dosyanın `ay` alanı `bugun[:7]` ya da sonrası ise içeriği döner, değilse ya da dosya okunamazsa `None`.

- [ ] **Step 1: Write the failing test** (`scan/tests/test_piyasa.py` sonuna)

```python
def test_aylik_plan(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "PLAN", tmp_path / "aylik_plan.json")
    assert P.aylik_plan("2027-01-04") is None
    (tmp_path / "aylik_plan.json").write_text("bozuk", encoding="utf-8")
    assert P.aylik_plan("2027-01-04") is None
    (tmp_path / "aylik_plan.json").write_text(json.dumps({"ay": "2026-12", "hisseler": []}), encoding="utf-8")
    assert P.aylik_plan("2027-01-04") is None, "geçen ayın planı gönderilmez"
    govde = {"ay": "2027-01", "hisseler": []}
    (tmp_path / "aylik_plan.json").write_text(json.dumps(govde), encoding="utf-8")
    assert P.aylik_plan("2027-01-04") == govde
    assert P.aylik_plan("2026-12-30") == govde, "gelecek ayın planı da gider (worker denetler)"


def test_relay_aylik_plan():
    import relay
    assert relay.TARGETS["aylik_plan.json"].name == "aylik_plan.json"
    assert relay.REQUIRED["aylik_plan.json"] == ("ay", "kaynak", "ust", "fon_ici", "hisseler")
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd scan && python -m pytest tests/test_piyasa.py -k "aylik_plan" -q`
Expected: FAIL (`PLAN` attribute yok / KeyError).

- [ ] **Step 3: Implement**

`scan/relay.py` içinde TARGETS sözlüğüne `"aylik_plan.json": DATA / "aylik_plan.json"`, REQUIRED sözlüğüne `"aylik_plan.json": ("ay", "kaynak", "ust", "fon_ici", "hisseler")` ekle. Modül docstring'indeki dosya listesine `aylik_plan.json` yaz.

`scan/piyasa.py` içinde `NOT = ...` satırından sonra şunu ekle:

```python
PLAN = HERE.parent / "data" / "aylik_plan.json"
```

`gunluk_not` fonksiyonundan sonra şunu ekle:

```python
def aylik_plan(bugun):
    """Rutinin aylık plan dosyası; geçmiş aya aitse gönderilmez. İçeriği worker denetler."""
    try:
        j = json.loads(PLAN.read_text(encoding="utf-8"))
    except Exception:
        return None
    return j if isinstance(j, dict) and str(j.get("ay", "")) >= bugun[:7] else None
```

`main` içinde `govde["not"] = gunluk_not(bugun)` satırından sonra şunu ekle:

```python
    plan = aylik_plan(bugun)
    if plan is not None:
        govde["aylik_plan"] = plan
```

`print("piyasa:", ...)` satırının sonuna `"aylık plan", j.get("aylik_plan")` ekle.

`.github/workflows/diogenes-piyasa.yml` 41. satırının altına ikinci bir satır ekle. `git add` eşleşmeyen bir yol görünce tamamen başarısız olur; ayrı satırlar sayesinde biri eksikken diğeri yine eklenir:

```yaml
          git add diogenes/data/gunluk_not.json 2>/dev/null || true
          git add diogenes/data/aylik_plan.json 2>/dev/null || true
```

- [ ] **Step 4: Run tests**

Run: `cd scan && python -m pytest tests/test_piyasa.py -q`
Expected: hepsi PASS.

- [ ] **Step 5: Commit** (onaylıysa)

```bash
git add diogenes/scan/relay.py diogenes/scan/piyasa.py diogenes/scan/tests/test_piyasa.py .github/workflows/diogenes-piyasa.yml
git commit -m "Diogenes aylik plan: relay ve piyasa gonderimi"
```

---

### Sonrası (ayrı onaylar, plan görevi değil)

1. **Canlı göç:** `node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --remote` (onay ister).
2. **Deploy:** `npm run deploy` (onay ister).
3. **Push** (onay ister).
4. **Bulut rutini** "Diogenes aylık plan", `0 4 4 * *` (ayın 4'ü 07:00 TR), model `claude-sonnet-5-5`, ortam Ross. İstem spec'teki "Rutin istemi" bölümüdür; ntfy veri konusu ve `curl -T aylik_plan.json -H "Filename: aylik_plan.json"` komutu da içinde yer alır. Rutin oluşturmadan önce yapılandırma kullanıcıya gösterilir.
5. **İlk deneme:** Rutin bir kez elle çalıştırılır ("run now"). Ertesi sabah kartın çıktığı kontrol edilir.
