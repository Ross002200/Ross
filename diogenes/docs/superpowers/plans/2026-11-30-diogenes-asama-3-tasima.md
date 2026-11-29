# Diogenes Aşama 3 · Taşıma ve Aurelius Temizliği — Uygulama Planı

> **Uygulayıcı için:** Bu plan görev görev uygulanır; gerekli alt skill superpowers:executing-plans (önerilen) ya da superpowers:subagent-driven-development. Adımlar onay kutusu (`- [ ]`) biçimindedir.

**Amaç:**
- Aurelius'taki düzenli kalemleri (abonelik, sabit gider, taksit) tek seferlik bir betikle Diogenes'e taşımak.
- Aurelius'ın para tarafını kapatmak: otomatik defter, abonelik sayfası, Varlık defteri, ödeme satırları ve Koç'un para bağlamı.

**Mimari:**
- Diogenes'te saf bir dönüştürücü (`src/tasima.js`) ve onu çağıran tek seferlik betik (`scripts/tasima.mjs`) yazılır. Worker değişmez, deploy gerekmez.
- Aurelius'ta para kodu silinir. Varlık odası ve Koç, Diogenes özetini mevcut `bugunTopla` bağlantısıyla okur.

**Teknoloji:**
- Diogenes: vanilla JS, `node --test`, wrangler 4.92.0. Çağrı biçimi: `node node_modules/wrangler/bin/wrangler.js`.
- Aurelius: TypeScript, Next uyumlu yapı, Cloudflare. Testler esbuild ile derlenen `tests/*.ts`, çalıştırma `node scripts/test-core.mjs` ve `node scripts/test-jarvis.mjs`. Tip denetimi `node node_modules/typescript/bin/tsc --noEmit`.

**Spec:** `D:\Claude\diogenes\docs\superpowers\specs\2026-11-30-diogenes-asama-3-tasima-design.md`

## Genel kısıtlar

- Bütün kullanıcıya görünen metinler Türkçe.
- Tutarlar Diogenes'te kuruş cinsinden tam sayı. Sınır: 0 < tutar ≤ 10.000.000 TL (1.000.000.000 kuruş).
- Abonelik ve borç adı en çok 40 karakter. Ay günü 1–31.
- Ad çakışması `katla()` (`src/dazai.js`) ile Türkçe harf duyarsız karşılaştırılır.
- **Defter (`ledger`) kayıtları taşınmaz.** Aurelius'taki kayıtlar silinmez.
- **Mevcut Diogenes borçlarına dokunulmaz.**
- **Gelir planı varsayılan olarak Diogenes'teki hâliyle kalır.** "aurelius" seçimi, plana bağlı gelir kaydı ya da plan önerisi varken reddedilir.
- **Ross deposu herkese açık.** Testlerde gerçek ad ve tutar yok; ön izleme ve SQL dosyaları depo dışında, oturumun geçici klasöründe.
- Canlı taşıma yazımı, Aurelius deploy'u, commit ve push için Diyar'dan ayrıca onay alınır.
- Aurelius'ta Diogenes'e ulaşılamaması hiçbir ekranı, bildirimi ya da Koç'u çökertmez.

## İnceleme odağı

Testlerin tam kapsamadığı ve kullanıcıyı en çok etkileyebilecek durumlar, en olasıdan başlayarak:

1. **`uygula` ikinci kez ya da yarıda kalan bir çalışmadan sonra çalıştırılır.** Hiçbir satır iki kez yazılmamalı. Görev 1'deki `NOT EXISTS` testi ve Görev 2'deki yerel ikinci çalıştırma bunu sabitler.
2. **Diogenes kapalı ya da anahtar yanlış.** Varlık odası açılmalı, kart "ulaşılamadı" demeli, Koç cevap vermeli. Görev 5 ve 6'daki yedek satır testleri.
3. **Adında kesme işareti olan kalem** (örn. "Ayşe'nin kursu"). SQL bozulmamalı. Görev 1'deki tırnak kaçışı testi.
4. **`data` alanı bozuk JSON olan bir Aurelius kaydı.** Betik çökmemeli, kaydı "kayıt okunamadı" nedeniyle atlamalı. Görev 1 testi.
5. **Zarfsız taşınan bir aboneliğin önerisi.** Öneri `zarf_id:null` taşımalı (Atanmamış), hata vermemeli. Görev 1'de `gunlukOneriler` testi.

---

## Dosya yapısı

**Diogenes (`D:\Claude\diogenes\app`):**
- Oluştur: `src/tasima.js`, `tests/tasima.test.js`, `scripts/tasima.mjs`
- Değiştir: `package.json` (test listesine `tests/tasima.test.js`)

**Aurelius (`D:\Claude\Aurelius`, dal `sesli-asistan`):**
- Oluştur:
  - `lib/diogenes-ozet.ts`
  - `app/api/diogenes/ozet/route.ts`
  - `app/diogenes-card.tsx`
- Değiştir:
  - `lib/jarvis/baglanti.ts`, `lib/jarvis/tools.ts`, `tests/diogenes.ts`
  - `lib/coach-context.ts`, `lib/coach.ts`, `app/api/assistant/route.ts`, `app/api/assistant/brief/route.ts`
  - `app/api/push/daily/route.ts`, `app/api/push/dazai/route.ts`, `tests/core.ts`
  - `app/aurelius.tsx`, `app/ui.tsx`, `app/dashboard.tsx`, `app/daily-detail.tsx`, `app/extras.tsx`, `app/layout.tsx`, `app/abonelikler/page.tsx`
- **Sil (Diyar'ın onayıyla):**
  - `app/finance.tsx`
  - `app/subscriptions.tsx`
  - `app/subscriptions.css`
  - `lib/subscriptions.ts`
  - `app/api/fx/route.ts` (tek kullanıcısı otomatik deftere yazma)

---

### Görev 1: `src/tasima.js` — saf dönüştürücü

**Dosyalar:**
- Oluştur: `src/tasima.js`, `tests/tasima.test.js`
- Değiştir: `package.json`

**Arayüzler:**
- Kullanır:
  - `katla(s:string):string` (`src/dazai.js`)
  - `Hata` (`src/core.js`)
  - `gunlukOneriler(gun, {...})` (`src/core.js`, yalnız testte)
- Üretir:
  - `aureliusKalemleri(records)` → `Array<{id, title, amount, cycle, nextPayment, type, active, currency, installments, odenen, bozuk?:true}>`
  - `tasimaOnizleme(records, mevcut)`. Girdi: `mevcut = {abonelikler:[{ad}], borclar:[{ad}], gelirPlani:[{ad,tutar_kurus,gun}], gelirler:[{plan_id}], oneriler:[{anahtar}]}`. Çıktı:
    `{abonelikler:[{kaynak,ad,tutar_kurus,gun}], borclar:[{kaynak,ad,kalan_kurus,aylik_kurus,kalan_taksit}], gelir:{aurelius:[{ad,tutar_kurus,gun}], diogenes:[{ad,tutar_kurus,gun}], degistirilebilir:boolean}, atlanan:[{kaynak,ad,neden}]}`
  - `tasimaSql(onizleme, secim)` → `string`. Girdi: `secim = {abonelikler?:string[], borclar?:string[], gelir?:"diogenes"|"aurelius"}`. Boş seçimde `""` döner.
  - `records` elemanı: `{id, kind, day, data}`. `data`, nesne ya da JSON metni olabilir.

- [ ] **Adım 1: Başarısız testi yaz.** `tests/tasima.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import {aureliusKalemleri,tasimaOnizleme,tasimaSql} from "../src/tasima.js";
import {gunlukOneriler} from "../src/core.js";

// Uydurma kayıtlar: gerçek ad ve tutar yok (depo herkese açık).
const abon=(id,data)=>({id,kind:"subscription",day:"2026-01-05",data:{cycle:"monthly",active:true,currency:"TRY",rate:0,installments:0,bucket:"needs",category:"other",note:"",...data}});
const odeme=(sid,day)=>({id:`sub-${sid}-${day}`,kind:"ledger",day,data:{title:"x",amount:-1,category:"needs",tag:"",note:"",subscriptionId:sid}});
const KAYITLAR=[
  abon("a1",{title:"Müzik",amount:99.9,nextPayment:"2026-01-09",type:"subscription"}),
  abon("a2",{title:"İnternet",amount:450,nextPayment:"2026-01-20",type:"fixed"}),
  abon("t1",{title:"Koltuk",amount:1000,nextPayment:"2026-01-03",type:"installment",installments:3}),
  odeme("t1","2026-01-03"),
  abon("t2",{title:"Masa",amount:500,nextPayment:"2026-01-04",type:"installment",installments:2}),
  odeme("t2","2026-01-04"),odeme("t2","2026-02-04"),
  abon("g1",{title:"Maaş",amount:20000,nextPayment:"2026-01-01",type:"income"}),
  abon("p1",{title:"Eski",amount:10,nextPayment:"2026-01-01",type:"subscription",active:false}),
  abon("d1",{title:"Bulut",amount:5,nextPayment:"2026-01-01",type:"subscription",currency:"USD"}),
  abon("h1",{title:"Haftalık",amount:5,nextPayment:"2026-01-01",type:"subscription",cycle:"weekly"}),
  abon("z1",{title:"Sıfır",amount:0,nextPayment:"2026-01-01",type:"subscription"}),
  abon("n1",{title:"Tarihsiz",amount:5,nextPayment:"",type:"subscription"}),
  {id:"b1",kind:"subscription",day:"2026-01-05",data:"{bozuk"},
];
const BOS={abonelikler:[],borclar:[],gelirPlani:[],gelirler:[],oneriler:[]};

test("aureliusKalemleri: ödenmiş taksit sayılır, bozuk JSON işaretlenir", () => {
  const k=aureliusKalemleri(KAYITLAR);
  assert.equal(k.find(x=>x.id==="t1").odenen,1);
  assert.equal(k.find(x=>x.id==="t2").odenen,2);
  assert.equal(k.find(x=>x.id==="a1").odenen,0);
  assert.equal(k.find(x=>x.id==="b1").bozuk,true);
  assert.ok(!k.some(x=>x.id.startsWith("sub-")),"defter kayıtları kalem değildir");
});

test("tasimaOnizleme: türlere göre dönüşüm ve atlama nedenleri", () => {
  const o=tasimaOnizleme(KAYITLAR,BOS);
  assert.deepEqual(o.abonelikler,[
    {kaynak:"a1",ad:"Müzik",tutar_kurus:9990,gun:9},
    {kaynak:"a2",ad:"İnternet",tutar_kurus:45000,gun:20}]);
  assert.deepEqual(o.borclar,[{kaynak:"t1",ad:"Koltuk",kalan_kurus:200000,aylik_kurus:100000,kalan_taksit:2}]);
  assert.deepEqual(o.gelir.aurelius,[{ad:"Maaş",tutar_kurus:2000000,gun:1}]);
  const neden=Object.fromEntries(o.atlanan.map(a=>[a.kaynak,a.neden]));
  assert.deepEqual(neden,{t2:"taksitler bitti",p1:"pasif",d1:"TL dışı para birimi",h1:"aylık değil",z1:"geçersiz tutar",n1:"gün okunamadı",b1:"kayıt okunamadı"});
});

test("tasimaOnizleme: Diogenes'te aynı ad (Türkçe harf duyarsız) atlanır", () => {
  const o=tasimaOnizleme(KAYITLAR,{...BOS,abonelikler:[{ad:"MÜZIK"}],borclar:[{ad:"koltuk"}]});
  assert.deepEqual(o.abonelikler.map(x=>x.kaynak),["a2"]);
  assert.deepEqual(o.borclar,[]);
  assert.equal(o.atlanan.find(a=>a.kaynak==="a1").neden,"Diogenes'te aynı adla var");
  assert.equal(o.atlanan.find(a=>a.kaynak==="t1").neden,"Diogenes'te aynı adla var");
});

test("tasimaOnizleme: Aurelius içinde aynı ad iki kez gelirse ikincisi atlanır", () => {
  const o=tasimaOnizleme([abon("x1",{title:"Spor",amount:5,nextPayment:"2026-01-02",type:"subscription"}),abon("x2",{title:"spor",amount:6,nextPayment:"2026-01-03",type:"fixed"})],BOS);
  assert.deepEqual(o.abonelikler.map(x=>x.kaynak),["x1"]);
  assert.equal(o.atlanan[0].neden,"Aurelius'ta aynı ad iki kez");
});

test("tasimaOnizleme: gelir planı karşılaştırması ve değiştirilebilirlik", () => {
  const plan=[{id:1,ad:"Ayın 1'i",tutar_kurus:100,gun:1}];
  const a=tasimaOnizleme(KAYITLAR,{...BOS,gelirPlani:plan});
  assert.deepEqual(a.gelir.diogenes,[{ad:"Ayın 1'i",tutar_kurus:100,gun:1}]);
  assert.equal(a.gelir.degistirilebilir,true);
  assert.equal(tasimaOnizleme(KAYITLAR,{...BOS,gelirPlani:plan,gelirler:[{plan_id:1}]}).gelir.degistirilebilir,false);
  assert.equal(tasimaOnizleme(KAYITLAR,{...BOS,gelirPlani:plan,gelirler:[{plan_id:null}]}).gelir.degistirilebilir,true);
  assert.equal(tasimaOnizleme(KAYITLAR,{...BOS,gelirPlani:plan,oneriler:[{anahtar:"dagitim:plan:2026-12:1"}]}).gelir.degistirilebilir,false);
});

test("tasimaSql: yalnız seçileni, NOT EXISTS ile ve tırnak kaçışıyla yazar", () => {
  const o=tasimaOnizleme([...KAYITLAR,abon("q1",{title:"Ayşe'nin kursu",amount:300,nextPayment:"2026-01-12",type:"subscription"})],BOS);
  const sql=tasimaSql(o,{abonelikler:["q1"],borclar:["t1"]});
  assert.match(sql,/INSERT INTO abonelikler\(ad,tutar_kurus,gun,zarf_id,aktif\) SELECT 'Ayşe''nin kursu',30000,12,NULL,1 WHERE NOT EXISTS \(SELECT 1 FROM abonelikler WHERE ad='Ayşe''nin kursu'\);/);
  assert.match(sql,/INSERT INTO borclar\(ad,kalan_kurus,aylik_kurus,kalan_taksit\) SELECT 'Koltuk',200000,100000,2 WHERE NOT EXISTS \(SELECT 1 FROM borclar WHERE ad='Koltuk'\);/);
  assert.doesNotMatch(sql,/Müzik|İnternet|gelir_plani/);
  assert.equal(tasimaSql(o,{}),"");
});

test("tasimaSql: gelir 'aurelius' planı değiştirir, korumalı", () => {
  const o=tasimaOnizleme(KAYITLAR,{...BOS,gelirPlani:[{id:1,ad:"Eski plan",tutar_kurus:100,gun:1}]});
  const sql=tasimaSql(o,{gelir:"aurelius"});
  const kosul="WHERE NOT EXISTS (SELECT 1 FROM gelirler WHERE plan_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM oneriler WHERE anahtar LIKE 'dagitim:plan:%')";
  assert.ok(sql.includes(`DELETE FROM gelir_plani ${kosul};`));
  assert.ok(sql.includes(`INSERT INTO gelir_plani(ad,tutar_kurus,gun) SELECT 'Maaş',2000000,1 ${kosul};`));
  assert.ok(sql.indexOf("DELETE")<sql.indexOf("INSERT INTO gelir_plani"));
  assert.equal(tasimaSql(o,{gelir:"diogenes"}),"");
});

test("tasimaSql: geçersiz seçim hata verir", () => {
  const o=tasimaOnizleme(KAYITLAR,BOS);
  assert.throws(()=>tasimaSql(o,{abonelikler:["yok"]}),/Önizlemede olmayan abonelik: yok/);
  assert.throws(()=>tasimaSql(o,{borclar:["a1"]}),/Önizlemede olmayan borç: a1/);
  assert.throws(()=>tasimaSql(o,{gelir:"ikisi"}),/Gelir seçimi 'diogenes' ya da 'aurelius' olmalı/);
  const kilitli=tasimaOnizleme(KAYITLAR,{...BOS,gelirler:[{plan_id:3}]});
  assert.throws(()=>tasimaSql(kilitli,{gelir:"aurelius"}),/Gelir planı değiştirilemez/);
  assert.throws(()=>tasimaSql(tasimaOnizleme([],BOS),{gelir:"aurelius"}),/Aurelius'ta taşınacak gelir yok/);
});

test("taşınan zarfsız abonelik: başlangıçtan önce öneri yok, sonraki ay Atanmamış'a öneri", () => {
  const abonelikler=[{id:1,ad:"Müzik",tutar_kurus:9990,gun:25,zarf_id:null,aktif:1},{id:2,ad:"Bulut",tutar_kurus:500,gun:2,zarf_id:null,aktif:1}];
  const durum=()=>({zarflar:[],atanmamis:0});
  const kasim=gunlukOneriler("2026-11-30",{abonelikler,baslangic:"2026-11-28",durum}).filter(o=>o.tur==="abonelik");
  assert.deepEqual(kasim,[]);
  const aralik=gunlukOneriler("2026-12-02",{abonelikler,baslangic:"2026-11-28",durum}).filter(o=>o.tur==="abonelik");
  assert.deepEqual(aralik.map(o=>[o.anahtar,o.detay.zarf_id]),[["abonelik:2:2026-12",null]]);
});
```

Not: son testteki `durum` taklidi `ayKapanisi` ve `bekleyenDus` tarafından okunur. Uygulama sırasında `src/core.js`'teki `durum(ay)` dönüş biçimine bakılır. Taklit yetmezse gerçek biçime uygun en küçük nesne verilir; testin iddiaları değişmez. Bu değişiklik deftere `Ruling:` satırı olarak yazılır.

- [ ] **Adım 2: Testi çalıştır, başarısız olduğunu gör.**
  - Çalıştır: `cd D:\Claude\diogenes\app; node --test tests/tasima.test.js`
  - Beklenen: FAIL, `Cannot find module '../src/tasima.js'`.

- [ ] **Adım 3: `src/tasima.js`'i yaz.**

```js
// Aurelius → Diogenes tek seferlik taşıma: saf dönüştürücü (ağ ve D1 yok). Spec: 2026-11-30-diogenes-asama-3-tasima-design.md
import {katla} from "./dazai.js";
import {Hata} from "./core.js";

const MAX_KURUS=1_000_000_000;
const AD_MAX=40;
const PLAN_KILIDI="WHERE NOT EXISTS (SELECT 1 FROM gelirler WHERE plan_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM oneriler WHERE anahtar LIKE 'dagitim:plan:%')";

function veri(d){
  if(d&&typeof d==="object")return d;
  try{const v=JSON.parse(String(d));return v&&typeof v==="object"?v:null;}catch{return null;}
}
const kurus=v=>{const n=Number(v);if(!Number.isFinite(n))return null;const k=Math.round(n*100);return k>0&&k<=MAX_KURUS?k:null;};
const ayGunu=s=>{const m=/^\d{4}-\d{2}-(\d{2})$/.exec(String(s??""));const g=m?Number(m[1]):NaN;return g>=1&&g<=31?g:null;};
const q=s=>`'${String(s).replace(/'/g,"''")}'`;

export function aureliusKalemleri(records){
  const odenen=new Map();
  for(const r of records){
    if(r.kind!=="ledger")continue;
    const d=veri(r.data),sid=d?.subscriptionId;
    if(sid)odenen.set(sid,(odenen.get(sid)||0)+1);
  }
  return records.filter(r=>r.kind==="subscription").map(r=>{
    const d=veri(r.data);
    return d?{id:r.id,...d,odenen:odenen.get(r.id)||0}:{id:r.id,bozuk:true,odenen:0};
  });
}

export function tasimaOnizleme(records,mevcut){
  const {abonelikler=[],borclar=[],gelirPlani=[],gelirler=[],oneriler=[]}=mevcut;
  const diogenesAdlari=new Set([...abonelikler,...borclar].map(x=>katla(x.ad)));
  const gorulen=new Set();
  const out={abonelikler:[],borclar:[],
    gelir:{aurelius:[],diogenes:gelirPlani.map(p=>({ad:p.ad,tutar_kurus:p.tutar_kurus,gun:p.gun})),
      degistirilebilir:!gelirler.some(g=>g.plan_id!=null)&&!oneriler.some(o=>String(o.anahtar).startsWith("dagitim:plan:"))},
    atlanan:[]};
  for(const k of aureliusKalemleri(records)){
    const ad=String(k.title??"").trim();
    const atla=neden=>out.atlanan.push({kaynak:k.id,ad,neden});
    if(k.bozuk){atla("kayıt okunamadı");continue;}
    if(!ad){atla("ad yok");continue;}
    if(ad.length>AD_MAX){atla("ad 40 karakterden uzun");continue;}
    if(k.active===false){atla("pasif");continue;}
    if((k.currency||"TRY")!=="TRY"){atla("TL dışı para birimi");continue;}
    if((k.cycle||"monthly")!=="monthly"){atla("aylık değil");continue;}
    const tutar=kurus(k.amount);
    if(tutar===null){atla("geçersiz tutar");continue;}
    const gun=ayGunu(k.nextPayment);
    if(gun===null){atla("gün okunamadı");continue;}
    const tur=k.type||"subscription";
    if(tur==="income"){out.gelir.aurelius.push({ad,tutar_kurus:tutar,gun});continue;}
    if(tur!=="subscription"&&tur!=="fixed"&&tur!=="installment"){atla("bilinmeyen tür");continue;}
    const anahtar=katla(ad);
    if(diogenesAdlari.has(anahtar)){atla("Diogenes'te aynı adla var");continue;}
    if(gorulen.has(anahtar)){atla("Aurelius'ta aynı ad iki kez");continue;}
    if(tur==="installment"){
      const kalan=(Number(k.installments)||0)-k.odenen;
      if(kalan<=0){atla("taksitler bitti");continue;}
      if(kalan*tutar>MAX_KURUS){atla("geçersiz tutar");continue;}
      gorulen.add(anahtar);
      out.borclar.push({kaynak:k.id,ad,kalan_kurus:kalan*tutar,aylik_kurus:tutar,kalan_taksit:kalan});
      continue;
    }
    gorulen.add(anahtar);
    out.abonelikler.push({kaynak:k.id,ad,tutar_kurus:tutar,gun});
  }
  return out;
}

export function tasimaSql(onizleme,secim){
  const ab=new Map(onizleme.abonelikler.map(x=>[x.kaynak,x]));
  const bo=new Map(onizleme.borclar.map(x=>[x.kaynak,x]));
  const satirlar=[];
  for(const id of secim.abonelikler??[]){
    const x=ab.get(id);if(!x)throw new Hata(`Önizlemede olmayan abonelik: ${id}`);
    satirlar.push(`INSERT INTO abonelikler(ad,tutar_kurus,gun,zarf_id,aktif) SELECT ${q(x.ad)},${x.tutar_kurus},${x.gun},NULL,1 WHERE NOT EXISTS (SELECT 1 FROM abonelikler WHERE ad=${q(x.ad)});`);
  }
  for(const id of secim.borclar??[]){
    const x=bo.get(id);if(!x)throw new Hata(`Önizlemede olmayan borç: ${id}`);
    satirlar.push(`INSERT INTO borclar(ad,kalan_kurus,aylik_kurus,kalan_taksit) SELECT ${q(x.ad)},${x.kalan_kurus},${x.aylik_kurus},${x.kalan_taksit} WHERE NOT EXISTS (SELECT 1 FROM borclar WHERE ad=${q(x.ad)});`);
  }
  const g=secim.gelir??"diogenes";
  if(g!=="diogenes"&&g!=="aurelius")throw new Hata("Gelir seçimi 'diogenes' ya da 'aurelius' olmalı.");
  if(g==="aurelius"){
    if(!onizleme.gelir.degistirilebilir)throw new Hata("Gelir planı değiştirilemez: plana bağlı gelir kaydı ya da öneri var.");
    if(!onizleme.gelir.aurelius.length)throw new Hata("Aurelius'ta taşınacak gelir yok.");
    satirlar.push(`DELETE FROM gelir_plani ${PLAN_KILIDI};`);
    for(const p of onizleme.gelir.aurelius)satirlar.push(`INSERT INTO gelir_plani(ad,tutar_kurus,gun) SELECT ${q(p.ad)},${p.tutar_kurus},${p.gun} ${PLAN_KILIDI};`);
  }
  return satirlar.join("\n");
}
```

Not: `gelir_plani` tablosunda `ad`, `tutar_kurus` ve `gun` dışında NOT NULL ve varsayılansız bir sütun varsa (`migrations/0001_init.sql` satır 3) INSERT'e eklenir ve deftere `Ruling:` yazılır.

- [ ] **Adım 4: Testi çalıştır, geçtiğini gör.**
  - Çalıştır: `node --test tests/tasima.test.js`
  - Beklenen: 9/9 PASS.

- [ ] **Adım 5: Test listesine ekle ve bütün takımı çalıştır.**
  - `package.json` içindeki `test` betiğinin sonuna ` tests/tasima.test.js` ekle.
  - Çalıştır: `npm test`
  - Beklenen: 74 test, hepsi PASS (65 + 9).

- [ ] **Adım 6: Commit (Diyar'ın commit onayıyla).**

```bash
cd D:/Claude
git add diogenes/docs/superpowers/specs/2026-11-30-diogenes-asama-3-tasima-design.md diogenes/docs/superpowers/plans/2026-11-30-diogenes-asama-3-tasima.md diogenes/app/src/tasima.js diogenes/app/tests/tasima.test.js diogenes/app/package.json
git commit -m "Diogenes asama 3: tasima donusturucusu (spec, plan, tasima.js ve testler)"
```

---

### Görev 2: `scripts/tasima.mjs` — tek seferlik betik ve yerel deneme

**Dosyalar:**
- Oluştur: `scripts/tasima.mjs`

**Arayüzler:**
- Kullanır: `tasimaOnizleme`, `tasimaSql` (Görev 1).
- Üretir, komut satırından:
  - `node scripts/tasima.mjs onizle <klasor> [--yerel] [--aurelius-json <dosya>]`
  - `node scripts/tasima.mjs uygula <klasor> <secim.json> [--yerel] [--aurelius-json <dosya>]`
- `--yerel`: Diogenes'in yerel D1'ini kullanır.
- `--aurelius-json`: Aurelius verisini canlı D1 yerine bir dosyadan alır (`[{id,kind,day,data}]`). Yerel deneme içindir.

- [ ] **Adım 1: Betiği yaz.**

```js
// Aurelius → Diogenes tek seferlik taşıma. Spec: docs/superpowers/specs/2026-11-30-diogenes-asama-3-tasima-design.md
// Ön izleme ve SQL, verilen <klasor>'e yazılır; bu klasör depo dışında olmalı (kişisel veri).
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {tasimaOnizleme,tasimaSql} from "../src/tasima.js";

const WRANGLER="node_modules/wrangler/bin/wrangler.js";
const [komut,klasorArg,...kalan]=process.argv.slice(2);
const bayrak=a=>kalan.includes(a);
const deger=a=>{const i=kalan.indexOf(a);return i>=0?kalan[i+1]:undefined;};
const yerel=bayrak("--yerel");
const aureliusJson=deger("--aurelius-json");
const dur=m=>{console.error(m);process.exit(1);};
if(!["onizle","uygula"].includes(komut)||!klasorArg)dur("Kullanım: node scripts/tasima.mjs onizle|uygula <klasor> [secim.json] [--yerel] [--aurelius-json dosya]");
const klasor=resolve(klasorArg);
if(klasor.startsWith(resolve("..","..")+"\\")||klasor.startsWith(resolve("..","..")+"/"))dur("Klasör depo dışında olmalı (kişisel veri).");
mkdirSync(klasor,{recursive:true});

function d1(db,arg,uzak){
  const out=execFileSync(process.execPath,[WRANGLER,"d1","execute",db,uzak?"--remote":"--local","--json",...arg],{encoding:"utf8",maxBuffer:64*1024*1024,stdio:["ignore","pipe","pipe"]});
  const j=JSON.parse(out);
  return j.flatMap(x=>x.results??[]);
}
const sorgu=(db,sql,uzak)=>d1(db,["--command",sql],uzak);

function aureliusOku(){
  if(aureliusJson)return JSON.parse(readFileSync(aureliusJson,"utf8"));
  return sorgu("aurelius","SELECT id,kind,day,data FROM records WHERE kind IN ('ledger','subscription')",true);
}
function diogenesOku(){
  const uzak=!yerel;
  return {abonelikler:sorgu("diogenes","SELECT ad FROM abonelikler",uzak),borclar:sorgu("diogenes","SELECT ad FROM borclar",uzak),
    gelirPlani:sorgu("diogenes","SELECT id,ad,tutar_kurus,gun FROM gelir_plani ORDER BY gun,id",uzak),
    gelirler:sorgu("diogenes","SELECT plan_id FROM gelirler",uzak),oneriler:sorgu("diogenes","SELECT anahtar FROM oneriler",uzak)};
}
const tl=k=>(k/100).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" ₺";

let onizleme;
try{onizleme=tasimaOnizleme(aureliusOku(),diogenesOku());}
catch(e){dur(`Veri okunamadı, hiçbir şey yazılmadı: ${e.message}`);}
writeFileSync(join(klasor,"onizleme.json"),JSON.stringify(onizleme,null,2));

if(komut==="onizle"){
  console.log("ABONELİKLER (zarfsız, Atanmamış):");
  for(const x of onizleme.abonelikler)console.log(`  ${x.kaynak}  ${x.ad} · ${tl(x.tutar_kurus)} · ayın ${x.gun}'i`);
  console.log("BORÇLAR (taksit):");
  for(const x of onizleme.borclar)console.log(`  ${x.kaynak}  ${x.ad} · kalan ${tl(x.kalan_kurus)} · ${x.kalan_taksit} × ${tl(x.aylik_kurus)}`);
  console.log("GELİR PLANI · Diogenes (şu an):");
  for(const p of onizleme.gelir.diogenes)console.log(`  ${p.ad} · ${tl(p.tutar_kurus)} · ayın ${p.gun}'i`);
  console.log("GELİR PLANI · Aurelius:");
  for(const p of onizleme.gelir.aurelius)console.log(`  ${p.ad} · ${tl(p.tutar_kurus)} · ayın ${p.gun}'i`);
  console.log(`  Aurelius planı seçilebilir mi: ${onizleme.gelir.degistirilebilir?"evet":"hayır"}`);
  console.log("ATLANANLAR:");
  for(const a of onizleme.atlanan)console.log(`  ${a.kaynak}  ${a.ad||"-"} · ${a.neden}`);
  console.log(`Ön izleme: ${join(klasor,"onizleme.json")}`);
}else{
  const secimDosya=kalan.find(a=>!a.startsWith("--")&&a!==aureliusJson);
  if(!secimDosya)dur("Seçim dosyası gerekli.");
  let sql;
  try{sql=tasimaSql(onizleme,JSON.parse(readFileSync(secimDosya,"utf8")));}
  catch(e){dur(`Seçim geçersiz, hiçbir şey yazılmadı: ${e.message}`);}
  if(!sql){console.log("Yazılacak satır yok.");process.exit(0);}
  const dosya=join(klasor,"tasima.sql");
  writeFileSync(dosya,sql+"\n");
  const once=diogenesOku();
  try{d1("diogenes",["--file",dosya],!yerel);}
  catch(e){dur(`Yazma başarısız, D1 partiyi geri aldı: ${String(e.stderr||e.message).slice(0,400)}`);}
  const sonra=diogenesOku();
  console.log(`Eklendi: ${sonra.abonelikler.length-once.abonelikler.length} abonelik, ${sonra.borclar.length-once.borclar.length} borç. Gelir planı satırı: ${sonra.gelirPlani.length}.`);
}
```

- [ ] **Adım 2: Uydurma Aurelius verisi hazırla (depo dışında).**
  - Dosya: `<scratchpad>/tasima-yerel/aurelius.json`. İçerik, Görev 1 testindeki `KAYITLAR` dizisinin `data` alanı JSON metnine çevrilmiş hâlidir.
  - Kesme işaretli "Ayşe'nin kursu" kaydı da eklenir.
  - Dosyayı kısa bir `node -e` betiği `tests/tasima.test.js`'teki dizinin kopyasından üretir. Gerçek veri kullanılmaz.

- [ ] **Adım 3: Yerel D1'i hazırla ve ön izlemeyi al.**
  - Çalıştır, `D:\Claude\diogenes\app` içinde:
    - `node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --local`
    - `node scripts/tasima.mjs onizle <scratchpad>/tasima-yerel --yerel --aurelius-json <scratchpad>/tasima-yerel/aurelius.json`
  - Beklenen:
    - ABONELİKLER altında Müzik, İnternet, Ayşe'nin kursu.
    - BORÇLAR altında Koltuk (2 taksit).
    - ATLANANLAR altında 7 kalem ve nedenleri.

- [ ] **Adım 4: Uygula ve tekrar güvenliğini doğrula.**
  - `secim.json`: `{"abonelikler":["a1","a2","q1"],"borclar":["t1"],"gelir":"diogenes"}`
  - Çalıştır: `node scripts/tasima.mjs uygula <scratchpad>/tasima-yerel <scratchpad>/tasima-yerel/secim.json --yerel --aurelius-json <scratchpad>/tasima-yerel/aurelius.json`
  - Beklenen: `Eklendi: 3 abonelik, 1 borç.`
  - Aynı komutu tekrar çalıştır. Beklenen: ön izleme artık bu adları "Diogenes'te aynı adla var" olarak atlar ve `tasimaSql` `Önizlemede olmayan abonelik: a1` hatası verir. Betik "Seçim geçersiz, hiçbir şey yazılmadı" der. Bu, ikinci çalıştırmanın yazmadığının kanıtıdır.
  - Ardından `tasima.sql` dosyasını doğrudan bir kez daha çalıştır (`d1 execute diogenes --local --file …`) ve abonelik sayısının değişmediğini sorgula. Bu, `NOT EXISTS` kilidinin kanıtıdır.

- [ ] **Adım 5: Gelir "aurelius" yolunu yerelde dene.**
  - `{"gelir":"aurelius"}` ile uygula. Beklenen: gelir planında yalnız "Maaş" satırı kalır.
  - Ardından yerel D1'e bir `gelirler` satırı ekle: `INSERT INTO gelirler(plan_id,tutar_kurus,aciklama,tarih) VALUES(1,100,'x','2026-12-01')`. Sütunlar `0001_init.sql`'e göre düzeltilir.
  - Yeniden dene. Beklenen: "Gelir planı değiştirilemez" ve yazım yok.

- [ ] **Adım 6: Yerel D1'i temizle ve takımı çalıştır.**
  - `.wrangler/state` içindeki yerel D1'i önceki oturumdaki `temiz.sh` ile sıfırla.
  - `npm test` çalıştır. Beklenen: 74/74 PASS.

- [ ] **Adım 7: Commit (onayla).**

```bash
cd D:/Claude
git add diogenes/app/scripts/tasima.mjs
git commit -m "Diogenes asama 3: tek seferlik tasima betigi (onizle/uygula)"
```

---

### Görev 3: Canlı ön izleme ve taşıma (DUR NOKTASI: Diyar'ın seçimi ve onayı)

**Dosyalar:** yok (çıktılar oturumun geçici klasöründe).

- [ ] **Adım 1: Canlı ön izlemeyi al.**
  - Çalıştır: `node scripts/tasima.mjs onizle <scratchpad>/tasima-canli`
  - Beklenen, bugünkü veriye göre:
    - 7 abonelik ve sabit gider (adlar depoya yazılmaz).
    - 3 taksit borcu, kalan taksit sayılarıyla.
    - Gelir planı karşılaştırması: Diogenes 3 satır, Aurelius 4 satır; "seçilebilir: evet".
    - Atlanan yok.
- [ ] **Adım 2: Ön izlemeyi Diyar'a sohbette tablo olarak göster.**
  - Mevcut borçları taksitlerin yanında ayrıca göster.
  - Diyar'dan istenecekler: hangi satırların yazılacağı ve gelir planı seçimi (diogenes / aurelius).
  - **Diyar cevap verene kadar dur.**
- [ ] **Adım 3: Seçimi uygula.**
  - Diyar'ın cevabından `secim.json` yaz ve çalıştır: `node scripts/tasima.mjs uygula <scratchpad>/tasima-canli <scratchpad>/tasima-canli/secim.json`
  - Beklenen: eklenen sayılar seçimle aynı.
- [ ] **Adım 4: Canlıda doğrula.**
  - `SELECT ad,tutar_kurus,gun,zarf_id FROM abonelikler` ve `SELECT * FROM borclar` sonuçlarını Diyar'a özetle.
  - Ön izleme ve SQL dosyaları geçici klasörde kalır; depoya girmez.

---

### Görev 4: Aurelius `para_kaydet` — deftere yazma kalkar

**Dosyalar:**
- Değiştir: `lib/jarvis/baglanti.ts`, `lib/jarvis/tools.ts`, `tests/diogenes.ts`

**Arayüzler:**
- Kullanır:
  - `paraGovdesi(a, today, now)` (`lib/jarvis/isaretle-govde.ts`)
  - `diogenesGonder(yol, body, deps)`
- Üretir: `paraKaydet(a:Record<string,unknown>, today:string, now:number, deps:BaglantiDeps):Promise<string>` (`lib/jarvis/baglanti.ts`).

- [ ] **Adım 1: Başarısız testi yaz.** `tests/diogenes.ts` içinde `diogenesTests` fonksiyonunun sonuna, kapanan `}`'den önce ekle:

```ts
// para_kaydet: anahtar yoksa hiçbir yere yazmaz, fetch çağrılmaz; anahtar varsa Diogenes'e gider
const {paraKaydet}=await import('../lib/jarvis/baglanti');
let cagri=0;
const anahtarsiz={fetch:async()=>{cagri++;return new Response('{}');},anahtar:()=>undefined};
assert.equal(await paraKaydet({tutar:'50',aciklama:'Kahve'},'2026-12-08',0,anahtarsiz),'Diogenes bağlantısı kurulmamış.');
assert.equal(cagri,0);
const anahtarli={fetch:async(url:string)=>{cagri++;assert.match(url,/\/api\/dazai\/harcama$/);return new Response(JSON.stringify({mesaj:'Yazıldı.'}),{status:200});},anahtar:()=>'k'};
assert.equal(await paraKaydet({tutar:'50',aciklama:'Kahve'},'2026-12-08',0,anahtarli),'Yazıldı.');
assert.equal(cagri,1);
assert.equal(await paraKaydet({tutar:'abc'},'2026-12-08',0,anahtarli),'Tutarı anlayamadım: "abc".');
```

- [ ] **Adım 2: Testi çalıştır, başarısız olduğunu gör.**
  - Çalıştır: `cd D:\Claude\Aurelius; node scripts/test-jarvis.mjs`
  - Beklenen: FAIL, `paraKaydet is not a function`.

- [ ] **Adım 3: Uygula.**
  - `lib/jarvis/baglanti.ts` başına, mevcut import'ların yanına ekle: `import {paraGovdesi} from "@/lib/jarvis/isaretle-govde";`
  - Dosyanın sonuna ekle:

```ts
// Dazai para_kaydet: para yalnız Diogenes'e yazılır (Aşama 3). Anahtar yoksa diogenesGonder "bağlantı kurulmamış" der.
export async function paraKaydet(a:Record<string,unknown>,today:string,now:number,deps:BaglantiDeps):Promise<string>{
  const g=paraGovdesi(a,today,now);
  return typeof g==="string"?g:diogenesGonder(g.yol,g.body,deps);
}
```

  - `lib/jarvis/tools.ts` içindeki `para_kaydet` gövdesinin tamamını şununla değiştir:

```ts
  async para_kaydet(_owner,a,today){
    // Para yalnız Diogenes'e yazılır (Diogenes Aşama 3); Aurelius defteri kapandı.
    return paraKaydet(a,today,Date.now(),baglantiDeps());
  },
```

  - import satırını `import {bugunTopla,diogenesGonder,isaretleGonder,paraKaydet} from "@/lib/jarvis/baglanti";` yap.
  - `tools.ts`'te artık kullanılmayan `MONEY_TYPES`, `ledgerTags`, `schemas`, `insertOnce`, `parseAmount` gibi adları `tsc --noEmit` uyarısına göre kaldır. Başka araçların kullandıklarına dokunma.
  - `paraGovdesi` döngüsel import yaratırsa (`isaretle-govde` → `baglanti`), `paraKaydet`'i `isaretle-govde.ts`'e taşı ve test import'unu ona göre değiştir. Bu durumda deftere `Ruling:` yaz.

- [ ] **Adım 4: Testi çalıştır.**
  - Çalıştır: `node scripts/test-jarvis.mjs; node node_modules/typescript/bin/tsc --noEmit`
  - Beklenen: `Jarvis tests passed.` ve tsc çıktısı boş.

- [ ] **Adım 5: Commit (Aurelius deposunda, onayla).**

```bash
cd D:/Claude/Aurelius
git add lib/jarvis/baglanti.ts lib/jarvis/tools.ts tests/diogenes.ts
git commit -m "Dazai para_kaydet yalniz Diogenes'e yazar (Aurelius defteri kapandi)"
```

---

### Görev 5: Aurelius sunucu tarafı — Koç bağlamı, özet ve bildirimlerden para kalkar

**Dosyalar:**
- Oluştur: `lib/diogenes-ozet.ts`, `app/api/diogenes/ozet/route.ts`
- Değiştir:
  - `lib/coach-context.ts`, `lib/coach.ts`
  - `app/api/assistant/route.ts`, `app/api/assistant/brief/route.ts`
  - `app/api/push/daily/route.ts`, `app/api/push/dazai/route.ts`
  - `tests/core.ts`

**Arayüzler:**
- Kullanır:
  - `bugunTopla(day, deps, ["diogenes"])` (`lib/jarvis/baglanti.ts`)
  - `uygulamaSatirlari(s)` (`lib/jarvis/gunluk.ts`)
  - `baglantiDeps()` (`lib/jarvis/sources.ts`)
- Üretir:
  - `diogenesSatirlari(day:string):Promise<string[]>`. Hiç atmaz; ulaşılamazsa tek satırlık açıklama döner.
  - `coachContext(entries, room, day, diogenes?:string[])`. `varlik` için `{...base, diogenes:string[]}` döner.
  - `GET /api/diogenes/ozet` → `{ok:boolean, satirlar:string[]}` (401 oturumsuz).
- `weekSummary` artık `spent` ve `invested` döndürmez.
- `bridgeSummary` artık `payments` döndürmez. Zenon bu alanı `filter(Boolean)` ile süzdüğü için eksikliğine dayanır.

- [ ] **Adım 1: Başarısız testleri yaz.** `tests/core.ts`:
  - Satır 7'deki `lib/subscriptions` import'unu ve satır 27–56 arasındaki abonelik iddialarını sil: `nextPaymentDate`, `daysUntil`, `monthlyCost`, `dueDates`, `chargeId`, `recurring`, `tryAmount`, `chargeData`, `upcomingPaymentsLine` satırları. Önce satır aralığını okuyup yalnız bu fonksiyonlara ait satırları sil.
  - Satır 160'taki `weekSummary` iddiasından `week.spent` ve `week.invested` alanlarını ve beklenen dizideki karşılıklarını çıkar.
  - `bridgeSummary` iddialarına ekle: `assert.equal('payments' in bridge,false);`
  - En üstteki import'lara `import {coachContext} from '../lib/coach-context';` ekle. `main()` içinde `console.log('Core checks passed…')` satırından önce ekle:

```ts
const varlikBaglam=coachContext([{id:'l1',kind:'ledger',day:'2026-11-02',data:{title:'x',amount:-5,category:'needs',tag:''},revision:1} as Entry,{id:'s1',kind:'subscription',day:'2026-10-01',data:{title:'y',amount:5,cycle:'monthly',nextPayment:'2026-10-01'},revision:1} as Entry],'varlik','2026-11-30',['Yemek zarfı: 100 ₺ kaldı']) as Record<string,unknown>;
assert.deepEqual(varlikBaglam.diogenes,['Yemek zarfı: 100 ₺ kaldı']);
for(const eski of ['recentLedger','recurring','assets','savingsGoals','netWorth','monthByCategory','budgetIncome'])assert.equal(eski in varlikBaglam,false,eski);
assert.deepEqual((coachContext([],'varlik','2026-11-30') as Record<string,unknown>).diogenes,[]);
```

- [ ] **Adım 2: Testi çalıştır, başarısız olduğunu gör.**
  - Çalıştır: `node scripts/test-core.mjs`
  - Beklenen: FAIL. `diogenes` alanı yok ve/veya `payments` var.

- [ ] **Adım 3: Uygula.**
  - `lib/coach-context.ts`:
    - İmzayı `export function coachContext(entries:Entry[],room:Room,day:string,diogenes:string[]=[])` yap.
    - `if(room==="varlik"){…}` bloğunun tamamını şununla değiştir:

```ts
  if(room==="varlik"){
    // Para artık Diogenes'te (Diogenes Aşama 3). Satırlar Diogenes'in günlük özetidir.
    return {...base,diogenes};
  }
```

    - `./subscriptions` import'unu sil.
  - `lib/coach.ts`:
    - `weekSummary` içinden `const ledger=of("ledger");`, `spent:` ve `invested:` satırlarını sil.
    - `bridgeSummary` içinden `payments:` satırını ve `./subscriptions` import'unu sil.
  - `lib/diogenes-ozet.ts`:

```ts
import {bugunTopla} from "@/lib/jarvis/baglanti";
import {uygulamaSatirlari} from "@/lib/jarvis/gunluk";
import {baglantiDeps} from "@/lib/jarvis/sources";

// Varlık odası kartı ve Koç için Diogenes'in günlük özeti. Hiç atmaz: ulaşılamazsa açıklama satırı döner.
export async function diogenesSatirlari(day:string):Promise<string[]>{
  try{const [d]=await bugunTopla(day,baglantiDeps(),["diogenes"]);return uygulamaSatirlari(d);}
  catch{return ["Diogenes'e şu an ulaşılamadı."];}
}
```

  - `app/api/diogenes/ozet/route.ts`:

```ts
import {getChatGPTUser} from "@/app/chatgpt-auth";
import {today} from "@/lib/domain";
import {diogenesSatirlari} from "@/lib/diogenes-ozet";

// Varlık odasındaki Diogenes kartı. Kişisel bütçe verisi: yalnız oturumla, önbelleksiz.
export const dynamic="force-dynamic";
export async function GET(){
  const user=await getChatGPTUser();
  if(!user)return Response.json({error:"Giriş yapman gerekiyor."},{status:401,headers:{"Cache-Control":"no-store"}});
  const satirlar=await diogenesSatirlari(today());
  return Response.json({satirlar},{headers:{"Cache-Control":"no-store"}});
}
```

  - Koç uçları:
    - `app/api/assistant/route.ts` satır 31: `const context=coachContext(entries,input.room,day,input.room==="varlik"?await diogenesSatirlari(day):[]);`
    - `app/api/assistant/brief/route.ts`: `coachContext(await loadCoachEntries(user.userId,day),room,day,room==="varlik"?await diogenesSatirlari(day):[])`
    - İkisine de `import {diogenesSatirlari} from "@/lib/diogenes-ozet";` ekle.
  - `app/api/push/daily/route.ts`:
    - `let paymentText="";` ile başlayan blok, `upcomingPaymentsLine` import'u ve gövde metnindeki `${paymentText}` kalkar.
  - `app/api/push/dazai/route.ts`:
    - `sabahEkleri` içindeki ödemeler `try` bloğu ve import kalkar.
    - Fonksiyonun üstündeki yorum "Eski Aurelius sabah bildiriminden: hava." olur.

- [ ] **Adım 4: Testleri çalıştır.**
  - Çalıştır: `node scripts/test-core.mjs; node scripts/test-jarvis.mjs; node node_modules/typescript/bin/tsc --noEmit`
  - Beklenen: `Core checks passed…`, `Jarvis tests passed.` ve tsc çıktısı boş. Bu noktada `lib/subscriptions.ts`'i yalnız istemci dosyaları kullanıyor (Görev 6'da kalkar).

- [ ] **Adım 5: Commit (onayla).**

```bash
cd D:/Claude/Aurelius
git add lib/diogenes-ozet.ts app/api/diogenes/ozet/route.ts lib/coach-context.ts lib/coach.ts app/api/assistant/route.ts app/api/assistant/brief/route.ts app/api/push/daily/route.ts app/api/push/dazai/route.ts tests/core.ts
git commit -m "Aurelius: Koc ve bildirimler parayi Diogenes'ten okur; odeme satirlari kalkti"
```

---

### Görev 6: Aurelius arayüzü — Varlık odasında Diogenes kartı, para ekranları kalkar

**Dosyalar:**
- Oluştur: `app/diogenes-card.tsx`
- Değiştir:
  - `app/aurelius.tsx`, `app/ui.tsx`, `app/dashboard.tsx`, `app/daily-detail.tsx`, `app/extras.tsx`, `app/layout.tsx`
  - `app/abonelikler/page.tsx`
- Sil (onayla): `app/finance.tsx`, `app/subscriptions.tsx`, `app/subscriptions.css`, `lib/subscriptions.ts`, `app/api/fx/route.ts`

**Arayüzler:**
- Kullanır:
  - `GET /api/diogenes/ozet` → `{satirlar:string[]}` (Görev 5)
  - `Panel`, `RoomNote`, `Tasks` (`app/ui.tsx`)
- Üretir: `DiogenesKarti({ctx}:{ctx:AppContext})`. Varlık odasının tamamı budur: kart, oda notu ve oda görevleri.

- [ ] **Adım 1: Kartı yaz.** `app/diogenes-card.tsx`:

```tsx
"use client";
import {useEffect,useState} from "react";
import {ArrowUpRight} from "lucide-react";
import {AppContext,Panel,RoomNote,Tasks} from "./ui";

// Varlık odası (Diogenes Aşama 3): bütçe Diogenes'te; burada günün özeti ve bağlantı. Görevler ve not Aurelius'ta kalır.
export default function DiogenesKarti({ctx}:{ctx:AppContext}){
  const [satirlar,setSatirlar]=useState<string[]|null>(null);
  useEffect(()=>{let alive=true;
    fetch("/api/diogenes/ozet",{cache:"no-store"}).then(r=>r.ok?r.json():Promise.reject(new Error(String(r.status))))
      .then((b:{satirlar?:string[]})=>{if(alive)setSatirlar(b.satirlar?.length?b.satirlar:["Diogenes'te bugün için not yok."]);})
      .catch(()=>{if(alive)setSatirlar(["Diogenes'e şu an ulaşılamadı."]);});
    return()=>{alive=false;};},[]);
  return <>
    <Panel title="Bütçe · Diogenes" subtitle="Zarf kalanları, bekleyen öneriler ve yaklaşan çekimler">
      {satirlar===null?<p className="muted text-sm">Yükleniyor…</p>
        :<ul className="diogenes-satirlar">{satirlar.map((s,i)=><li key={i}>{s}</li>)}</ul>}
      <a href="https://diogenes.diyarross.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 inline-flex items-center gap-1 mt-3">Diogenes'te aç <ArrowUpRight size={14} aria-hidden="true"/></a>
    </Panel>
    <RoomNote ctx={ctx} room="varlik"/>
    <Tasks ctx={ctx} room="varlik"/>
  </>;
}
```

  - `Panel` başka bir prop imzası istiyorsa (`app/ui.tsx`'te tanım) ona uydurulur.
  - Liste stili: `app/globals.css` sonuna `.diogenes-satirlar{display:grid;gap:.4rem;margin:0;padding-left:1.1rem;list-style:disc}` eklenir.

- [ ] **Adım 2: Odayı bağla, otomatik deftere yazmayı ve kuru kaldır.** `app/aurelius.tsx`:
  - `import Finance from "./finance";` → `import DiogenesKarti from "./diogenes-card";`
  - `import Subscriptions from "./subscriptions";` satırını ve `@/lib/subscriptions` import'unu sil.
  - `const charged=useRef…`, `const [rates,setRates]=…` ve iki `useEffect`'i sil: `/api/fx` yüklemesi ve `subscription` için `save("ledger",…)` yazan döngü (satır 38–41).
  - `ctx` nesnesinden `rates` alanını çıkar.
  - Render'da `room==="abonelikler"?<Subscriptions ctx={ctx}/>:<Finance ctx={ctx}/>` → `<DiogenesKarti ctx={ctx}/>`.
  - `room` prop tipinden `|"abonelikler"`, `kickers`/`subtitles` içinden `abonelikler` anahtarını ve `AssistantPanel`'deki `room==="abonelikler"?"varlik":room` dönüşümünü kaldır (`room={room}`).
  - `FinanceResearch` ve `FinanceIntelligence` kalır.
  - `useRef` başka yerde kullanılmıyorsa import'tan çıkar (tsc söyler).
- [ ] **Adım 3: Tipleri ve diğer ekranları temizle.**
  - `app/ui.tsx`: `AppContext`'ten `rates` alanını ve `Rates` import'unu sil.
  - `app/extras.tsx`:
    - `NetWorth` fonksiyonunu sil.
    - `WeeklyReview` içindeki `label="Harcama"` olan `<Stat …/>`'ı sil.
  - `app/dashboard.tsx`:
    - `expenses=…` tanımını ve `… çıkış</span>` öğesini sil.
    - "Varlığına genel bakış" kartının içeriği: `<h3>Varlığına genel bakış</h3><p>Bütçe ve harcamalar artık Diogenes'te.<br/><a href="/varlik" className="underline underline-offset-4">Varlık odasına git <ArrowUpRight …/></a></p>` (mevcut ikon kullanımı korunur).
  - `app/daily-detail.tsx`: `ledger=…` tanımını ve `title={<a href="/varlik">Varlık</a>}` olan `Panel`'i sil.
  - `app/layout.tsx`: `import './subscriptions.css';` satırını sil.
  - `app/abonelikler/page.tsx`:

```tsx
import {redirect} from "next/navigation";

// Düzenli ödemeler Diogenes'e taşındı (Diogenes Aşama 3).
export const dynamic="force-dynamic";
export default function SubscriptionsPage(){redirect("https://diogenes.diyarross.com");}
```

- [ ] **Adım 4: Dosyaları sil (Diyar'ın onayıyla).**
  - `git rm app/finance.tsx app/subscriptions.tsx app/subscriptions.css lib/subscriptions.ts app/api/fx/route.ts`
  - Önce `grep -rn "subscriptions\|/api/fx\|from \"./finance\"\|NetWorth" app lib scripts tests` ile başka kullanan kalmadığını doğrula. `scripts/verify-*.mjs` `/abonelikler` ya da `/api/fx` çağırıyorsa o iddia yönlendirmeye göre güncellenir ve deftere `Ruling:` yazılır.

- [ ] **Adım 5: Testler, tip denetimi ve derleme.**
  - Çalıştır: `node scripts/test-core.mjs; node scripts/test-jarvis.mjs; node node_modules/typescript/bin/tsc --noEmit; npm run build`
  - Beklenen: iki test geçer, tsc boş, derleme hatasız.

- [ ] **Adım 6: Tarayıcıda kontrol (telefon boyutu, 375×812).**
  - `npm run dev` ile yerel sunucuyu aç, `/varlik` sayfasına git:
    - Kart görünür. Yerelde Diogenes anahtarı olmadığı için kart "Diogenes'e ulaşılamadı (bağlantı kurulmamış)." satırını gösterir; oda çökmez.
    - Oda notu ve görevler çalışır.
    - Haber akışı durur.
    - "Diogenes'te aç" bağlantısı doğru adrese gider.
  - `/abonelikler` Diogenes'e yönlenir.
  - Merkez panelde "çıkış" yok.
  - Konsolda hata yok.
  - Anahtarsız yerel durum, İnceleme odağı #2'nin kanıtıdır.

- [ ] **Adım 7: Commit (onayla).**

```bash
cd D:/Claude/Aurelius
git add -A app lib
git commit -m "Aurelius: Varlik odasi Diogenes karti; otomatik defter, abonelik sayfasi ve para ekranlari kalkti"
```

---

### Görev 7: Son inceleme ve yayın (DUR NOKTASI: deploy ve push onayı)

- [ ] **Adım 1: Bütün değişiklikleri tek inceleme paketinde topla.** Diogenes'in Görev 1 öncesi commit'inden HEAD'e ve Aurelius'un `0352d6a` commit'inden HEAD'e.
  - En yetenekli modelle taze bir inceleyici çalıştır. Spec, plan ve bu dosyanın İnceleme odağı bölümü verilir.
  - Kritik ve önemli bulgular TDD ile tek turda düzeltilir; küçük bulgular "Ertelenen küçükler" olarak listelenir.
- [ ] **Adım 2: Diyar'dan Aurelius deploy'u ve iki depo için push onayı al.**
  - Aurelius yayını: depodaki yayın betiği (`node scripts/deploy.mjs` ya da "Aurelius - Yayınla.cmd"). Önce hangisinin kullanıldığını README'den doğrula.
  - Diogenes worker'ı değişmediği için Diogenes deploy'u gerekmez.
- [ ] **Adım 3: Canlıda doğrula.**
  - `https://diyarross.com/varlik` sayfasında kart gerçek Diogenes satırlarını gösterir.
  - `/abonelikler` yönlenir.
  - Koç'a Varlık odasında bir soru sorulur ve cevap Diogenes satırlarına dayanır.
- [ ] **Adım 4: Spec'e §10 "Uygulama notları" ekle.**
  - Verilen kararlar (`Ruling:` satırları) ve ertelenen küçükler yazılır.
  - Hafıza dosyası `diogenes-beklemede.md` "Aşama 3 tamam" olarak güncellenir.
  - Spec ve hafıza commit'lenir, push edilir.
