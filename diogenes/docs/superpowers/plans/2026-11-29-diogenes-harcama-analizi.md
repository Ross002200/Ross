# Diogenes harcama analizi: uygulama planı

> **Ajanlar için:** Görev görev uygulamak için superpowers:executing-plans (inline) ya da superpowers:subagent-driven-development kullanılmalıdır. Adımlar `- [ ]` onay kutusu biçimindedir.

**Amaç:** Diogenes'e dört özellik eklemek: ay karnesi, harcama hızı uyarısı, hızlı harcama girişi ve harcama dökümü.

**Mimari:**
- Hesapların hepsi yeni ve saf bir modülde durur: `src/harcama.js`. Testleri `tests/harcama.test.js`'tedir.
- Worker şu işleri üstlenir: `/api/karne` ucu, `durum` yanıtına eklenen `sik` ve `tahmin` alanları, harcama kaydından sonra arka planda uyarı gönderimi, ayın 1'inde karne bildirimi.
- Arayüz `harcama.js`'i tarayıcıda da kullanır. `build.mjs` dosyayı `public/` altına kopyalar.

**Teknoloji:** Cloudflare Worker + D1, vanilla JS PWA, `node --test`, wrangler 4.92.0.

**Spec:** `diogenes/docs/superpowers/specs/2026-11-29-diogenes-harcama-analizi-design.md`

## Genel kısıtlar

- Tutarlar kuruş cinsinden tam sayıdır. Oranlar yalnızca gösterimde yuvarlanır.
- Bildirim metninde tutar ya da zarf adı yer almaz, çünkü bildirim servisinin `/son` ucu herkese açıktır. Metinler:
  - "Bir zarfın hızı yüksek. Ayrıntı Diogenes'te."
  - "Bir zarf bitti. Ayrıntı Diogenes'te."
  - "<Ay Yıl> karnesi hazır. Ayrıntı Diogenes'te."
- Hesap gösterilir, tavsiye verilmez. "Azalt", "kes" gibi yönlendiren kelimeler kullanılmaz.
- Bildirim gönderilemezse harcama kaydı yine başarılı sayılır. Bildirim işi kaydı bekletmez (`ctx.waitUntil`).
- `BILDIRIM_TOKEN` yoksa (yerel geliştirme) bildirim denenmez.
- Gizli değerler ekrana ya da kayda yazılmaz.
- Küçük harcama eşiği: tek harcama ≤ 20.000 kuruş (200 ₺) ve ayda 4'ten fazla tekrar (`adet > 4`).
- Sık harcama ve tahmin penceresi 60 gündür. Sık harcama düğmesi en fazla 6 tanedir ve bir grubun en az 2 tekrarı olmalıdır.
- Commit mesajlarının sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## İnceleme odağı

1. Geçmiş aya ait bir harcama girilir ya da düzenlenirse uyarı gitmemelidir. `uyariGonder` ayı kontrol eder; bunun saf testi yok, inceleyen kodu okuyarak doğrulamalı.
2. Bildirim servisi aynı başlık ve metni 20 saat içinde ikinci kez göndermez. Bu yüzden iki farklı zarfın aynı gün gelen hız uyarısından ikincisi düşer ve anahtarı yine yazılır. Spec'te kabul edilmiş bir davranış; yalnızca belgelenmiş olmalı.
3. Ay seçicide gelecek aya geçilirse karne 400 döner ve ekranda hata metni görünmelidir. Uygulama çökmemelidir.
4. Pasif (silinmiş) bir zarfa giden sık harcama düğmesi formu doldururken zarfı seçmemelidir.
5. Ayın 1'inde kapanmamış ayın yıllık ölçeği çok büyük çıkar (× gün sayısı × 12). Hesap doğrudur ama inceleyen göstermenin anlamlı olup olmadığına baksın.

---

### Görev 1: `harcama.js` saf hesapları

**Dosyalar:**
- Oluştur: `diogenes/app/src/harcama.js`
- Oluştur: `diogenes/app/tests/harcama.test.js`
- Değiştir: `diogenes/app/src/piyasa.js` (`harcamaHizi` buradan taşınır; aynı adla yeniden dışa aktarılır)
- Değiştir: `diogenes/app/package.json` (test betiği)
- Değiştir: `diogenes/app/scripts/build.mjs` (`dazai.js` ve `harcama.js` kopyalanır)

**Arayüzler:**
- Kullanır:
  - `core.js`: `gunEkle`, `ayinSonGunu`, `oncekiAy`, `ayAdi`
  - `dazai.js`: `katla`
- Üretir (`harcama.js`):
  - `harcamaHizi(z, bugun) → {biter, ort} | null`
  - `normalAd(aciklama) → string`
  - `karneHesapla(veri, ay, bugun) → {ay, kapandi, zarflar[], zarfsiz, toplam, aylar[]}`
    - `zarflar[]`: `{id, ad, aktif, plan, harcanan, fark, oncekiAy, ort3, degisim}`
    - `toplam`: `{gelir, harcanan, birikime, tasarrufOrani}`
  - `dokum(harcamalar, ay, bugun, zarfId?) → {gruplar: [{ad, adet, toplam, zarf_id}], kucukler: [{ad, adet, toplam, yillik}]}`
  - `sikHarcamalar(harcamalar, bugun) → [{aciklama, zarf_id, tutar}]`
  - `gecmisTahmin(harcamalar, bugun) → [[normalAd, zarf_id]]`
  - `zarfTahmini(aciklama, {esleme, gecmis}, aktifIdler?) → zarf_id | null`
  - `uyariKontrol(z, bugun, gonderilmis) → [{anahtar, baslik, metin}]`
  - `karneBildirimi(bugun, gonderilmis) → {anahtar, baslik, metin} | null`

- [ ] **Adım 1: Başarısız testi yaz**

`diogenes/app/tests/harcama.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import * as H from "../src/harcama.js";

let sayac=0;
const hc=(tarih,tutar,zarf,aciklama="x")=>({id:++sayac,tarih,tutar_kurus:tutar,zarf_id:zarf,aciklama});

test("normalAd: kesme işareti, Türkçe harf, rakam, ilk kelime", () => {
  assert.equal(H.normalAd("Migros'tan"),"migros");
  assert.equal(H.normalAd("Migros market"),"migros");
  assert.equal(H.normalAd("Kahve 2"),"kahve");
  assert.equal(H.normalAd("2 Simit"),"simit");
  assert.equal(H.normalAd("İçecek"),"icecek");
  assert.equal(H.normalAd("Iğdır’da"),"igdir");
  assert.equal(H.normalAd("   "),"");
  assert.equal(H.normalAd(null),"");
});

const veri=()=>({
  zarflar:[{id:1,ad:"Kira",aylik_kurus:1000000,sira:0,aktif:1},{id:2,ad:"Yemek",aylik_kurus:600000,sira:1,aktif:1},
    {id:3,ad:"Eski",aylik_kurus:0,sira:2,aktif:0},{id:4,ad:"Boş pasif",aylik_kurus:0,sira:3,aktif:0}],
  dagitimlar:[{ay:"2026-11",zarf_id:2,tutar_kurus:500000}],
  harcamalar:[hc("2026-11-05",300000,2),hc("2026-11-06",1000000,1),hc("2026-11-07",10000,3),hc("2026-11-08",5000,null),
    hc("2026-10-10",200000,2),hc("2026-09-10",400000,2)],
  gelirler:[{tarih:"2026-11-01",tutar_kurus:2000000}],
  aktarimlar:[{ay:"2026-11",zarf_id:null,tutar_kurus:100000}],
});

test("karneHesapla: plan, fark, geçen ay, 3 ay ortalaması, pasif ve zarfsız", () => {
  const k=H.karneHesapla(veri(),"2026-11","2026-11-20");
  assert.equal(k.kapandi,false);
  assert.deepEqual(k.zarflar.map(z=>z.ad),["Kira","Yemek","Eski"],"harcaması olmayan pasif zarf listede yok");
  const [kira,yemek,eski]=k.zarflar;
  assert.deepEqual([kira.plan,kira.harcanan,kira.fark,kira.oncekiAy,kira.degisim,kira.ort3],[1000000,1000000,0,0,null,0],"dağıtım yoksa aylık plan");
  assert.deepEqual([yemek.plan,yemek.harcanan,yemek.fark,yemek.oncekiAy,yemek.ort3],[500000,300000,200000,200000,300000],"ort3 yalnız verisi olan aylar (Ekim, Eylül)");
  assert.ok(Math.abs(yemek.degisim-0.5)<1e-12);
  assert.deepEqual([eski.aktif,eski.plan,eski.fark],[false,0,-10000]);
  assert.equal(k.zarfsiz,5000);
  assert.deepEqual({...k.toplam,tasarrufOrani:undefined},{gelir:2000000,harcanan:1315000,birikime:100000,tasarrufOrani:undefined});
  assert.ok(Math.abs(k.toplam.tasarrufOrani-0.3425)<1e-12);
  assert.deepEqual(k.aylar,["2026-11","2026-10","2026-09"]);
});

test("karneHesapla: gelir yoksa oran null, kapanmış ay, hiç veri yoksa ort3 null", () => {
  const v=veri();v.gelirler=[];
  assert.equal(H.karneHesapla(v,"2026-11","2026-11-20").toplam.tasarrufOrani,null);
  assert.equal(H.karneHesapla(veri(),"2026-10","2026-11-20").kapandi,true);
  const k=H.karneHesapla(veri(),"2026-09","2026-11-20");
  assert.equal(k.zarflar.find(z=>z.ad==="Yemek").ort3,null,"Eylül'den önce veri yok");
  assert.deepEqual(H.karneHesapla({zarflar:[],harcamalar:[],dagitimlar:[],aktarimlar:[],gelirler:[]},"2026-11","2026-11-20").aylar,["2026-11"]);
});

const dokumVeri=()=>[
  ...["Kahve","kahve","Kahve 2","Kahve","Kahve"].map((a,i)=>hc(`2026-11-0${i+1}`,8500,2,a)),
  hc("2026-11-03",300000,2,"Migros"),hc("2026-11-04",150000,2,"Migros'tan"),
  ...[1,2,3,4].map(i=>hc(`2026-11-1${i}`,2000,2,"Simit")),
  ...[1,2,3,4,5].map(i=>hc(`2026-11-1${i}`,25000,2,"Büyük")),
  ...[1,2,3,4,5].map(i=>hc(`2026-11-0${i}`,20000,null,"Su")),
  hc("2026-10-05",8500,2,"Kahve"),
];

test("dokum: gruplama, sıralama, küçük harcama eşikleri, yıllık ölçek", () => {
  const d=H.dokum(dokumVeri(),"2026-11","2026-11-15");
  assert.deepEqual(d.gruplar.map(g=>[g.ad,g.adet,g.toplam]),[["Migros",2,450000],["Büyük",5,125000],["Su",5,100000],["Kahve",5,42500],["Simit",4,8000]]);
  assert.equal(d.gruplar.find(g=>g.ad==="Su").zarf_id,null);
  // 30 günlük ayın 15'i: ölçek 30/15×12 = 24. Simit 4 kez (eşik 4'ten fazla), Büyük 250 ₺ (eşik 200 ₺) dışarıda; Su tam 200 ₺ içeride.
  assert.deepEqual(d.kucukler,[{ad:"Su",adet:5,toplam:100000,yillik:2400000},{ad:"Kahve",adet:5,toplam:42500,yillik:1020000}]);
  assert.equal(H.dokum(dokumVeri(),"2026-11","2026-12-02").kucukler[1].yillik,510000,"kapanmış ay ×12");
  assert.deepEqual(H.dokum(dokumVeri(),"2026-11","2026-11-15",null).gruplar.map(g=>g.ad),["Su"],"zarfsız süzgeci");
  assert.deepEqual(H.dokum(dokumVeri(),"2026-11","2026-11-15",7).gruplar,[]);
});

test("sikHarcamalar: 60 gün, en az 2 tekrar, sıklık sonra son tarih, en çok 6", () => {
  const xs=[hc("2026-11-10",40000,2,"Market"),hc("2026-11-14",42000,2,"market"),hc("2026-11-18",45000,2,"Market"),
    hc("2026-11-11",8500,5,"Kahve"),hc("2026-11-15",8500,5,"Kahve"),hc("2026-11-19",9000,5,"Kahve"),
    hc("2026-11-02",1000000,1,"Kira"),...[1,2,3,4,5].map(i=>hc(`2026-09-0${i}`,100,2,"Eski"))];
  assert.deepEqual(H.sikHarcamalar(xs,"2026-11-20"),[{aciklama:"Kahve",zarf_id:5,tutar:9000},{aciklama:"Market",zarf_id:2,tutar:45000}]);
  const cok=Array.from({length:8},(_,i)=>[hc("2026-11-01",100,2,`Grup${"abcdefgh"[i]}`),hc("2026-11-02",100,2,`Grup${"abcdefgh"[i]}`)]).flat();
  assert.equal(H.sikHarcamalar(cok,"2026-11-20").length,6);
});

test("gecmisTahmin ve zarfTahmini: önce öğrenilmiş eşleme, sonra geçmiş; pasif zarf seçilmez", () => {
  const xs=[hc("2026-11-01",8500,5,"Kahve"),hc("2026-11-02",8500,5,"kahve 2"),hc("2026-11-03",8500,6,"Kahve"),hc("2026-11-04",100,null,"Kahve")];
  assert.deepEqual(H.gecmisTahmin(xs,"2026-11-20"),[["kahve",5]]);
  const t={esleme:[["migros market",2]],gecmis:H.gecmisTahmin(xs,"2026-11-20")};
  assert.equal(H.zarfTahmini("Migros Market",t,new Set([2,5])),2);
  assert.equal(H.zarfTahmini("Kahve 3",t,new Set([2,5])),5);
  assert.equal(H.zarfTahmini("Kahve",t,new Set([2])),null);
  assert.equal(H.zarfTahmini("",t),null);
});

test("harcamaHizi (taşındı) ve uyariKontrol: ilk 3 gün sessiz, ayda bir, bitince ayrı uyarı", () => {
  assert.deepEqual(H.harcamaHizi({kalan:300000,harcanan:300000},"2026-11-10"),{biter:"2026-11-20",ort:30000});
  const z={id:2,kalan:300000,harcanan:300000};
  assert.deepEqual(H.uyariKontrol(z,"2026-11-10",new Set()),[{anahtar:"hiz:2026-11:2",baslik:"Diogenes · harcama hızı",metin:"Bir zarfın hızı yüksek. Ayrıntı Diogenes'te."}]);
  assert.deepEqual(H.uyariKontrol(z,"2026-11-10",new Set(["hiz:2026-11:2"])),[]);
  assert.deepEqual(H.uyariKontrol(z,"2026-11-03",new Set()),[]);
  const biten={id:2,kalan:0,harcanan:600000};
  assert.deepEqual(H.uyariKontrol(biten,"2026-11-02",new Set(["hiz:2026-11:2"])).map(u=>u.anahtar),["bitti:2026-11:2"],"bitme ilk günlerde de gider");
  assert.deepEqual(H.uyariKontrol({...biten,kalan:-5},"2026-11-12",new Set(["bitti:2026-11:2"])),[],"bitti gönderildiyse hız uyarısına düşmez");
  assert.deepEqual(H.uyariKontrol({id:9,kalan:0,harcanan:0},"2026-11-12",new Set()),[],"boş zarf uyarı vermez");
});

test("karneBildirimi: yalnız ayın 1'inde, önceki ay için, bir kez", () => {
  assert.deepEqual(H.karneBildirimi("2026-12-01",new Set()),{anahtar:"karne:2026-11",baslik:"Diogenes · karne",metin:"Kasım 2026 karnesi hazır. Ayrıntı Diogenes'te."});
  assert.equal(H.karneBildirimi("2026-12-01",new Set(["karne:2026-11"])),null);
  assert.equal(H.karneBildirimi("2026-12-02",new Set()),null);
});
```

`package.json` içinde `"test"` satırı:

```json
"test": "node --test tests/core.test.js tests/dazai.test.js tests/piyasa.test.js tests/harcama.test.js",
```

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör**

Çalıştır: `cd diogenes/app && node --test tests/harcama.test.js`
Beklenen: FAIL, `Cannot find module '../src/harcama.js'`.

- [ ] **Adım 3: `harcama.js` dosyasını yaz**

`diogenes/app/src/harcama.js`:

```js
// Harcama analizi (saf): karne, döküm, sık harcamalar, zarf tahmini, erken uyarı. Tutarlar kuruş. Tavsiye değil, hesap.
// Tarayıcıda da çalışır (build.mjs public/ altına kopyalar).
import {gunEkle,ayinSonGunu,oncekiAy,ayAdi} from "./core.js";
import {katla} from "./dazai.js";

const ayOf=x=>x.tarih.slice(0,7);
const topla=xs=>xs.reduce((t,x)=>t+x.tutar_kurus,0);
const enSik=vs=>{const c=new Map();for(const v of vs)c.set(v,(c.get(v)||0)+1);let en=vs[0],n=0;for(const [v,k] of c)if(k>n){en=v;n=k;}return en;};

// Zarfın bu hızla biteceği gün (ay sonundan önceyse). İlk 3 günde ya da harcama yoksa tahmin yok.
export function harcamaHizi(z,bugun){
  const gun=Number(bugun.slice(8,10));
  if(gun<=3||!(z.harcanan>0))return null;
  const ort=z.harcanan/gun;
  if(z.kalan<=0)return {biter:bugun,ort};
  const bitis=gun+Math.floor(z.kalan/ort);
  return bitis<ayinSonGunu(bugun.slice(0,7))?{biter:`${bugun.slice(0,8)}${String(bitis).padStart(2,"0")}`,ort}:null;
}

// Gruplama anahtarı: kesme işaretinden öncesi, katlanmış (ASCII küçük harf), yalnız harfler, ilk kelime. Ek atılmaz.
export const normalAd=a=>katla(String(a??"").split(/['’]/)[0]).replace(/[^a-z ]/g," ").trim().split(/\s+/)[0]||"";

export function karneHesapla({zarflar=[],harcamalar=[],dagitimlar=[],aktarimlar=[],gelirler=[]},ay,bugun){
  const buAy=bugun.slice(0,7),a1=oncekiAy(ay),a2=oncekiAy(a1),a3=oncekiAy(a2);
  const verili=[a1,a2,a3].filter(a=>harcamalar.some(h=>ayOf(h)===a));
  const zh=(id,a)=>topla(harcamalar.filter(h=>h.zarf_id===id&&ayOf(h)===a));
  const satirlar=[...zarflar].sort((a,b)=>a.sira-b.sira||a.id-b.id).map(z=>{
    const harcanan=zh(z.id,ay);
    if(!z.aktif&&harcanan===0)return null;
    const konan=topla(dagitimlar.filter(d=>d.zarf_id===z.id&&d.ay===ay)),plan=konan||(z.aktif?z.aylik_kurus:0),onc=zh(z.id,a1);
    return {id:z.id,ad:z.ad,aktif:!!z.aktif,plan,harcanan,fark:plan-harcanan,oncekiAy:onc,
      ort3:verili.length?Math.round(verili.reduce((t,a)=>t+zh(z.id,a),0)/verili.length):null,degisim:onc>0?harcanan/onc-1:null};
  }).filter(Boolean);
  const buAydaki=harcamalar.filter(h=>ayOf(h)===ay),gelir=topla(gelirler.filter(g=>ayOf(g)===ay)),harcanan=topla(buAydaki);
  const ilk=[...harcamalar,...gelirler].map(ayOf).sort()[0]||buAy,aylar=[];
  for(let a=buAy;a>=ilk&&aylar.length<13;a=oncekiAy(a))aylar.push(a);
  return {ay,kapandi:ay<buAy,zarflar:satirlar,zarfsiz:topla(buAydaki.filter(h=>h.zarf_id==null)),
    toplam:{gelir,harcanan,birikime:topla(aktarimlar.filter(a=>a.ay===ay)),tasarrufOrani:gelir>0?(gelir-harcanan)/gelir:null},aylar};
}

export const KUCUK_TUTAR=20000,KUCUK_ADET=4;
// zarfId: undefined = hepsi, null = zarfsız, sayı = o zarf.
export function dokum(harcamalar,ay,bugun,zarfId){
  const g=new Map();
  for(const h of harcamalar.filter(h=>ayOf(h)===ay&&(zarfId===undefined||h.zarf_id===zarfId))){const k=normalAd(h.aciklama)||"—";if(!g.has(k))g.set(k,[]);g.get(k).push(h);}
  const gruplar=[...g.values()].map(hs=>({ad:enSik(hs.map(h=>String(h.aciklama).trim())),adet:hs.length,toplam:topla(hs),zarf_id:enSik(hs.map(h=>h.zarf_id)),enBuyuk:Math.max(...hs.map(h=>h.tutar_kurus))}))
    .sort((a,b)=>b.toplam-a.toplam);
  const olcek=ay<bugun.slice(0,7)?12:ayinSonGunu(ay)/Number(bugun.slice(8,10))*12;
  return {gruplar:gruplar.map(({enBuyuk,...x})=>x),
    kucukler:gruplar.filter(x=>x.enBuyuk<=KUCUK_TUTAR&&x.adet>KUCUK_ADET).map(x=>({ad:x.ad,adet:x.adet,toplam:x.toplam,yillik:Math.round(x.toplam*olcek)}))};
}

const son60=(harcamalar,bugun)=>{const bas=gunEkle(bugun,-60);return harcamalar.filter(h=>h.tarih>=bas&&h.tarih<=bugun);};
export function sikHarcamalar(harcamalar,bugun,n=6){
  const g=new Map();
  for(const h of son60(harcamalar,bugun).sort((a,b)=>a.tarih.localeCompare(b.tarih)||a.id-b.id)){const k=normalAd(h.aciklama);if(!k)continue;g.set(k,{adet:(g.get(k)?.adet||0)+1,son:h});}
  return [...g.values()].filter(x=>x.adet>=2).sort((a,b)=>b.adet-a.adet||b.son.tarih.localeCompare(a.son.tarih)).slice(0,n)
    .map(({son})=>({aciklama:son.aciklama,zarf_id:son.zarf_id,tutar:son.tutar_kurus}));
}
export function gecmisTahmin(harcamalar,bugun){
  const g=new Map();
  for(const h of son60(harcamalar,bugun)){if(h.zarf_id==null)continue;const k=normalAd(h.aciklama);if(!k)continue;if(!g.has(k))g.set(k,[]);g.get(k).push(h.zarf_id);}
  return [...g].map(([k,ids])=>[k,enSik(ids)]);
}
// Öğrenilmiş Dazai eşlemesi (tam açıklama) önce, sonra son 60 günün en çok kullanılan zarfı. Yalnız aktif zarflar.
export function zarfTahmini(aciklama,{esleme=[],gecmis=[]}={},aktifIdler){
  const ok=id=>id!=null&&(!aktifIdler||aktifIdler.has(id)),tam=katla(aciklama),n=normalAd(aciklama);
  const e=new Map(esleme).get(tam);if(tam&&ok(e))return e;
  const g=new Map(gecmis).get(n);if(n&&ok(g))return g;
  return null;
}

// Bildirim metninde tutar ve zarf adı yok: bildirim servisinin son bildirimleri herkese açık okunur.
export function uyariKontrol(z,bugun,gonderilmis=new Set()){
  const ay=bugun.slice(0,7);
  if(z.kalan<=0&&z.harcanan>0){const a=`bitti:${ay}:${z.id}`;return gonderilmis.has(a)?[]:[{anahtar:a,baslik:"Diogenes · zarf bitti",metin:"Bir zarf bitti. Ayrıntı Diogenes'te."}];}
  const a=`hiz:${ay}:${z.id}`;
  return harcamaHizi(z,bugun)&&!gonderilmis.has(a)?[{anahtar:a,baslik:"Diogenes · harcama hızı",metin:"Bir zarfın hızı yüksek. Ayrıntı Diogenes'te."}]:[];
}
export function karneBildirimi(bugun,gonderilmis=new Set()){
  if(!bugun.endsWith("-01"))return null;
  const ay=oncekiAy(bugun.slice(0,7)),anahtar=`karne:${ay}`;
  return gonderilmis.has(anahtar)?null:{anahtar,baslik:"Diogenes · karne",metin:`${ayAdi(ay)} karnesi hazır. Ayrıntı Diogenes'te.`};
}
```

`piyasa.js` içinde 64-72. satırlardaki (`// Zarfın bu hızla…` yorumu ve `harcamaHizi` işlevi) blok silinir. Yerine üstteki import'ların altına şu eklenir:

```js
import {harcamaHizi} from "./harcama.js";
export {harcamaHizi};
```

`scripts/build.mjs` dosyasındaki `copyFileSync` satırı şununla değiştirilir:

```js
for(const f of ["core.js","dazai.js","harcama.js"])fs.copyFileSync(new URL("../src/"+f,import.meta.url),new URL("../public/"+f,import.meta.url));
```

Son satır da: `console.log("public/core.js, dazai.js, harcama.js güncellendi.");`

- [ ] **Adım 4: Testleri çalıştır, geçtiğini gör**

Çalıştır: `cd diogenes/app && npm test`
Beklenen: Bütün testler geçer. Önceki 40 teste ek olarak harcama testleri de geçer; `piyasa.test.js` içindeki `harcamaHizi` testi yeniden dışa aktarım sayesinde geçer.

- [ ] **Adım 5: Commit**

```bash
cd diogenes/app && npm run build
git add src/harcama.js src/piyasa.js tests/harcama.test.js package.json scripts/build.mjs public/core.js public/dazai.js public/harcama.js
git commit -m "Diogenes harcama analizi: saf hesaplar (karne, dokum, sik harcamalar, zarf tahmini, uyari)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Görev 2: Worker: karne ucu, durum alanları, uyarı ve karne bildirimi

**Dosyalar:**
- Oluştur: `diogenes/app/migrations/0004_harcama.sql`
- Değiştir: `diogenes/app/src/worker.js`
- Değiştir: `diogenes/app/scripts/duman.mjs`

**Arayüzler:**
- Kullanır (Görev 1): `karneHesapla`, `dokum`, `sikHarcamalar`, `gecmisTahmin`, `uyariKontrol`, `karneBildirimi`
- Üretir:
  - `GET /api/karne?ay=YYYY-AA[&zarf=<id>|yok]` döner: `{ay, kapandi, zarflar, zarfsiz, toplam, aylar, dokum}`
  - `GET /api/durum` yanıtına eklenenler: `sik: [{aciklama, zarf_id, tutar}]`, `tahmin: {esleme: [[kelime, zarf_id]], gecmis: [[ad, zarf_id]]}`, `bugun` (zaten vardı)

- [ ] **Adım 1: Duman testini genişlet (başarısız olacak)**

`scripts/duman.mjs` içinde, son satırdaki `console.log("Duman testi GEÇTİ");` satırından hemen önce:

```js
// ---- Harcama analizi
const ds=await tamam("/api/durum"),buAy=ds.ay;
assert.ok(Array.isArray(ds.sik),"durum sık harcamaları taşır");
assert.ok(ds.tahmin&&Array.isArray(ds.tahmin.esleme)&&Array.isArray(ds.tahmin.gecmis),"durum zarf tahminini taşır");
const kr=await tamam(`/api/karne?ay=${buAy}`);
assert.ok(kr.zarflar.some(z=>z.ad==="Yemek"&&z.harcanan>0),"karnede Yemek harcaması");
assert.ok("tasarrufOrani" in kr.toplam&&Array.isArray(kr.aylar)&&Array.isArray(kr.dokum.gruplar)&&Array.isArray(kr.dokum.kucukler));
assert.equal(kr.kapandi,false);
assert.equal((await istek("/api/karne?ay=2099-01")).status,400,"gelecek ay 400");
assert.equal((await istek("/api/karne?ay=bozuk")).status,400,"bozuk ay 400");
const yemekId=ds.durum.zarflar.find(z=>z.ad==="Yemek").id;
const kz=await tamam(`/api/karne?ay=${buAy}&zarf=${yemekId}`);
assert.ok(kz.dokum.gruplar.every(g=>g.zarf_id===yemekId),"döküm zarfa göre süzülür");
// Bildirim anahtarı yerelde yok: harcama yine kaydedilir.
await tamam("/api/harcama",{method:"POST",govde:{istek_id:"duman-uyari-1",tutar:"9.000",aciklama:"Market",zarf_id:yemekId}});
const dk=await fetch(TABAN+"/api/dazai/harcama",{method:"POST",headers:{"Content-Type":"application/json","x-dazai-key":vars.DAZAI_KEY},
  body:JSON.stringify({istek_id:"duman-teyit-1",tutar:"51",aciklama:"Market",zarf:"Yemek"})}).then(r=>r.json());
assert.match(dk.mesaj,/51,00.*Yemek zarfına yazıldı\. Yemek kalan /,"Dazai tutarı, zarfı ve kalanı söyler");
```

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör**

Çalıştır (scratchpad yardımcısı, yerel D1'i sıfırlar, dev sunucusunu açar, duman testini koşar):
`bash "$SCRATCH/calistir.sh"`. Yardımcı yoksa elle: `npm run dev` açıkken `npm run duman`.
Beklenen: FAIL, `durum sık harcamaları taşır`.

- [ ] **Adım 3: Migrasyonu yaz**

`migrations/0004_harcama.sql`:

```sql
-- Harcama analizi: gönderilmiş uyarı ve karne bildirimleri (ayda bir kez). Anahtar ör. hiz:2026-11:3, bitti:2026-11:3, karne:2026-11.
CREATE TABLE uyarilar (anahtar TEXT PRIMARY KEY, tarih TEXT NOT NULL);
```

- [ ] **Adım 4: `worker.js` değişiklikleri**

(a) Import, `dazai.js` satırının altına:

```js
import {karneHesapla,dokum,sikHarcamalar,gecmisTahmin,uyariKontrol,karneBildirimi} from "./harcama.js";
```

(b) `bildirimFetch` tanımının hemen altına:

```js
// Diogenes'in kendi bildirimi: bildirim servisine /gonder (BILDIRIM_TOKEN = servisteki GONDER_TOKEN). Anahtar yoksa (yerel) denenmez.
async function bildirimGonder(env,u,etiket){
  if(!env.BILDIRIM_TOKEN)return false;
  const r=await bildirimFetch(env,"/gonder",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${env.BILDIRIM_TOKEN}`},
    body:JSON.stringify({title:u.baslik,message:u.metin,tags:[etiket],priority:4})});
  return r.ok;
}
const uyariYaz=(env,anahtar,bugun)=>env.DB.prepare("INSERT INTO uyarilar(anahtar,tarih) VALUES(?,?) ON CONFLICT(anahtar) DO NOTHING").bind(anahtar,bugun).run();
// Harcamadan sonra, kaydı bekletmeden: zarf bu ay hızlı gidiyor ya da bittiyse ayda bir bildirim. Geçmiş ayın harcaması uyarı doğurmaz.
async function uyariGonder(env,zarfId,tarih,bugun){
  const ay=bugun.slice(0,7);
  if(zarfId==null||tarih.slice(0,7)!==ay||!env.BILDIRIM_TOKEN)return;
  const v=await veriYukle(env),z=v.durum(ay).zarflar.find(x=>x.id===zarfId);if(!z)return;
  const gonderilmis=new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar IN (?,?)",`hiz:${ay}:${zarfId}`,`bitti:${ay}:${zarfId}`)).map(r=>r.anahtar));
  for(const u of uyariKontrol(z,bugun,gonderilmis))if(await bildirimGonder(env,u,"uyari"))await uyariYaz(env,u.anahtar,bugun);
}
const arkada=(ctx,is)=>{const p=is.catch(e=>console.error("uyarı",e&&e.message));if(ctx&&ctx.waitUntil)ctx.waitUntil(p);};
```

`bildirimFetch` dosyada `harcamaEkle`'den sonra tanımlanıyor. Bu bir sorun değil: işlev ancak çağrıldığında çözülür, tanımın dosyadaki yeri önemsizdir.

(c) `harcamaEkle(env,b,bugun)` → `harcamaEkle(env,b,bugun,ctx)`. `return {ok:true,id:row.id};` satırından önce:

```js
  arkada(ctx,uyariGonder(env,row.zarf_id,row.tarih,bugun));
```

(d) `harcamaDuzenle(env,b,bugun)` → `harcamaDuzenle(env,b,bugun,ctx)`. `return {ok:true};` satırından önce:

```js
  arkada(ctx,uyariGonder(env,h.zarf_id,h.tarih,bugun));
```

(e) `dazaiHarcama(env,b,bugun)` → `dazaiHarcama(env,b,bugun,ctx)`.
- Taşıma dalında `await eksiKontrol(env,eski.tarih.slice(0,7),zarf.id,eski.id);` satırının arkasına: `arkada(ctx,uyariGonder(env,zarf.id,eski.tarih,bugun));`
- Yeni kayıt dalında `await eksiKontrol(env,h.tarih.slice(0,7),hedef.id,row.id);` satırının arkasına: `arkada(ctx,uyariGonder(env,hedef.id,h.tarih,bugun));`

(f) `dazaiApi(req,env,url,bugun)` → `dazaiApi(req,env,url,bugun,ctx)`. İçindeki çağrı `dazaiHarcama(env,b,bugun,ctx)` olur.

(g) `api(req,env,url)` → `api(req,env,url,ctx)`.
- Dazai yönlendirmesi: `return dazaiApi(req,env,url,bugun,ctx);`
- Harcama yönlendirmeleri: `harcamaEkle(env,b,bugun,ctx)` ve `harcamaDuzenle(env,b,bugun,ctx)`.
- `if(p==="/api/gecmis"&&m==="GET"){` satırının hemen önüne:

```js
    if(p==="/api/karne"&&m==="GET"){
      const a=url.searchParams.get("ay")||bugun.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(a)||a>bugun.slice(0,7))throw new Hata("Ay geçersiz.");
      const zq=url.searchParams.get("zarf"),zarfId=zq==null||zq===""?undefined:zq==="yok"?null:Number(zq);
      const v=await veriYukle(env);
      return json({...karneHesapla(v,a,bugun),dokum:dokum(v.harcamalar,a,bugun,zarfId)});
    }
```

(h) `export default` içinde: `async fetch(req,env){` → `async fetch(req,env,ctx){`. Ayrıca `return await api(req,env,url);` → `return await api(req,env,url,ctx);`.

(i) `durumYaniti` içinde `return {` satırının hemen önüne:

```js
  const esleme=(await hepsi(env,"SELECT kelime,zarf_id FROM zarf_eslemeleri")).map(r=>[r.kelime,r.zarf_id]);
```

Döndürülen nesnenin sonuna, `serit:…` alanının arkasına: `,sik:sikHarcamalar(v.harcamalar,bugun),tahmin:{esleme,gecmis:gecmisTahmin(v.harcamalar,bugun)}`

(j) `zamanli` içinde `console.log(gun,cron,"öneri",yeni.length);` satırının hemen önüne:

```js
  if(cron==="0 5 * * *"){
    const kb=karneBildirimi(gun,new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar LIKE 'karne:%'")).map(r=>r.anahtar)));
    if(kb&&await bildirimGonder(env,kb,"karne").catch(e=>{console.error("karne bildirimi",e&&e.message);return false;}))await uyariYaz(env,kb.anahtar,gun);
  }
```

- [ ] **Adım 5: Duman ve birim testlerini çalıştır**

Çalıştır: `npm test`. Ardından yerel migrasyon dahil duman testi: `bash "$SCRATCH/calistir.sh"`. Yardımcı `temiz.sh` bütün migrasyonları yerelde uygular.
Beklenen: `npm test` geçer, duman testi `Duman testi GEÇTİ` yazar.

- [ ] **Adım 6: Commit**

```bash
git add migrations/0004_harcama.sql src/worker.js scripts/duman.mjs
git commit -m "Diogenes harcama analizi: /api/karne, sik harcama ve zarf tahmini, hiz uyarisi ve karne bildirimi

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Görev 3: Arayüz: Karne sekmesi, döküm, hız satırı, hızlı giriş

**Dosyalar:**
- Değiştir: `diogenes/app/public/app.js`
- Değiştir: `diogenes/app/public/index.html` (CSS)
- Değiştir: `diogenes/app/public/sw.js`

**Arayüzler:**
- Kullanır:
  - `/harcama.js`: `harcamaHizi`, `zarfTahmini`
  - `/api/karne` (Görev 2)
  - `D.sik`, `D.tahmin` (Görev 2)
- Üretir: Yeni sekme anahtarı `karne`. Bildirime dokununca açılan sekme etikete göre: `/?sekme=karne` ya da `/?sekme=zarflar`.

- [ ] **Adım 1: Import ve sekme**

`app.js` 2. satırın altına:

```js
import {harcamaHizi,zarfTahmini} from "/harcama.js";
```

`ciz()` içindeki ekran haritasına `karne:karneEkrani,` eklenir. `SEKMELER` şöyle olur:

```js
const SEKMELER=[["zarflar","Zarflar"],["hedefler","Hedefler"],["gecmis","Geçmiş"],["karne","Karne"],["piyasa","Piyasa"]];
```

- [ ] **Adım 2: Zarf kartında hız satırı**

`zarfSatiri(z)` içinde `h("small",{},\`Konan …\`)` satırının arkasına (aynı `h(...)` çağrısının içine, virgülle) şu eklenir:

```js
    (()=>{const hz=z.kalan>0&&D.ay===D.bugun.slice(0,7)?harcamaHizi(z,D.bugun):null;return hz&&h("small",{class:"hiz"},`Bu hızla ayın ${Number(hz.biter.slice(8))}. günü biter.`);})()
```

- [ ] **Adım 3: Harcama formunda sık düğmeler ve zarf tahmini**

`harcamaFormu(k=null)` tamamen şununla değiştirilir:

```js
function harcamaFormu(k=null){
  const sonZarf=sakla.oku("sonZarf"),istekId=crypto.randomUUID();
  const tutarG=h("input",{name:"tutar",inputmode:"decimal",required:true,value:k?tlYaz(k.tutar_kurus):""});
  const zarfG=zarfSecimi("zarf_id",k?k.zarf_id:sonZarf,!!k);
  const acikG=h("input",{name:"aciklama",required:true,maxlength:80,value:k?k.aciklama:""});
  // Zarfı Diyar seçtiyse tahmin dokunmaz; açıklamadan çıkınca ya da 300 ms yazma durunca tahmin edilir.
  let elle=!!k,zaman=null;
  zarfG.addEventListener("change",()=>{elle=true;});
  const tahminEt=()=>{if(elle)return;const id=zarfTahmini(acikG.value,D.tahmin||{},new Set(D.durum.zarflar.map(z=>z.id)));if(id!=null)zarfG.value=String(id);};
  acikG.addEventListener("input",()=>{clearTimeout(zaman);zaman=setTimeout(tahminEt,300);});
  acikG.addEventListener("blur",tahminEt);
  const sik=!k&&D.sik&&D.sik.length?h("div",{class:"sik"},D.sik.map(s=>h("button",{type:"button",onclick:()=>{
    tutarG.value=tlYaz(s.tutar);acikG.value=s.aciklama;
    if(s.zarf_id!=null&&D.durum.zarflar.some(z=>z.id===s.zarf_id)){zarfG.value=String(s.zarf_id);elle=true;}else tahminEt();
    tutarG.focus();tutarG.select();}},`${s.aciklama} · ${tl(s.tutar)}`))):null;
  let arka;
  arka=sayfa(k?"Harcamayı düzenle":"Harcama ekle",[
    sik,
    alan("Tutar (₺)",tutarG),
    alan("Zarf",zarfG),
    alan("Açıklama",acikG),
    alan("Tarih",h("input",{name:"tarih",type:"date",value:k?k.tarih:D.bugun})),
    k&&h("button",{type:"button",class:"tehlike",onclick:()=>{if(confirm("Bu harcama silinsin mi?")){arka.remove();is(()=>api("/api/harcama/sil",{method:"POST",govde:{id:k.id}}),"Silindi.");}}},"Sil"),
  ],async f=>{
    const g={tutar:f.get("tutar"),zarf_id:f.get("zarf_id")||null,aciklama:f.get("aciklama"),tarih:f.get("tarih")};
    if(k)await api("/api/harcama/duzenle",{method:"POST",govde:{id:k.id,...g}});
    else{await api("/api/harcama",{method:"POST",govde:{istek_id:istekId,...g}});sakla.yaz("sonZarf",g.zarf_id||"");}
    bildir("Kaydedildi.");
  });
}
```

- [ ] **Adım 4: Karne ekranı**

`piyasaEkrani` işlevinden hemen önce:

```js
function karneEkrani(){
  const yer=h("p",{},"Yükleniyor…"),ana=h("main",{},aySecici(),yer);
  api(`/api/karne?ay=${ay}`).then(k=>{
    const t=k.toplam,zad=new Map(D.zarflar.map(z=>[z.id,z.ad])),zarfAdi=id=>id==null?"Zarfsız":zad.get(id)||"Silinmiş zarf";
    const dokumYer=h("div",{});
    const dokumCiz=d=>dokumYer.replaceChildren(
      d.kucukler.length?h("div",{class:"kucukler"},h("h3",{},"Tekrar eden küçük harcamalar"),
        d.kucukler.map(x=>h("p",{},`${x.ad}: ${x.adet} kez, ${tl(x.toplam)}, yılda yaklaşık ${tl(x.yillik)}`))):"",
      h("ul",{class:"gecmis"},d.gruplar.length?d.gruplar.map(x=>h("li",{},h("span",{},x.ad,h("small",{},`${x.adet} kez · ${zarfAdi(x.zarf_id)}`)),h("b",{},tl(x.toplam)))):h("li",{},"Bu ay harcama yok.")));
    const secim=h("select",{"aria-label":"Zarfa göre süz"},h("option",{value:""},"Tüm zarflar"),h("option",{value:"yok"},"Zarfsız"),D.zarflar.map(z=>h("option",{value:z.id},z.ad)));
    secim.addEventListener("change",()=>api(`/api/karne?ay=${k.ay}&zarf=${secim.value}`).then(j=>dokumCiz(j.dokum)).catch(e=>bildir(e.message,true)));
    dokumCiz(k.dokum);
    const veriVar=k.zarflar.some(z=>z.harcanan>0)||k.zarfsiz>0||t.gelir>0;
    yer.replaceWith(
      h("section",{class:"kart"},h("h2",{},k.kapandi?"Ay karnesi":"Şimdiye kadar"),
        h("div",{class:"kozet"},[["Gelir",tl(t.gelir)],["Harcanan",tl(t.harcanan)],["Tasarruf",t.tasarrufOrani==null?"—":`%${Math.round(t.tasarrufOrani*100)}`]]
          .map(([a,b])=>h("div",{},h("small",{},a),h("b",{},b)))),
        t.birikime>0&&h("small",{},`Birikime aktarılan: ${tl(t.birikime)}`)),
      h("section",{class:"kart"},h("h2",{},"Zarflar"),
        veriVar?h("table",{class:"karne"},h("tr",{},h("th",{},""),h("th",{},"Plan"),h("th",{},"Harcanan"),h("th",{},"Fark"),h("th",{},"Geçen aya göre")),
          k.zarflar.map(z=>h("tr",{},h("td",{},z.ad+(z.aktif?"":" (kapalı)")),h("td",{},tl(z.plan)),h("td",{},tl(z.harcanan)),
            h("td",{class:z.fark<0?"eksi":""},tl(z.fark)),h("td",{},yuzdeYaz(z.degisim),z.ort3!=null&&h("small",{class:"puzun"},`3 ay ort. ${tl(z.ort3)}`)))),
          k.zarfsiz>0&&h("tr",{},h("td",{},"Zarfsız"),h("td",{},"—"),h("td",{},tl(k.zarfsiz)),h("td",{},"—"),h("td",{},"—"))):h("p",{},"Bu ay için veri yok."),
        h("small",{},"Geçen ay ve 3 aylık ortalama karşılaştırma içindir. Tavsiye değil, hesap.")),
      h("section",{class:"kart"},h("h2",{},"Nereye gitti?"),secim,dokumYer));
  }).catch(e=>{yer.textContent=e.message;});
  return ana;
}
```

- [ ] **Adım 5: CSS ve service worker**

`index.html` stil bloğunun sonuna:

```css
.kozet{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center}.kozet small{display:block;color:var(--soluk);font-size:12px}.kozet b{font-size:17px}
.sik{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.sik button{font-size:13px;padding:6px 10px;border-radius:999px}
.zarf small.hiz{display:block;color:var(--eksi);margin-top:2px}
.kucukler{background:var(--kart2);border:1px solid var(--cizgi);border-radius:10px;padding:8px 10px;margin:8px 0}.kucukler h3{font-size:14px;margin:0 0 4px}.kucukler p{margin:2px 0;font-size:14px}
table.karne td .puzun{font-size:11px}
```

`sw.js` dosyasında:
- `const C="diogenes-v2";` → `const C="diogenes-v3";`
- `goster` tanımı şununla değiştirilir:

```js
const yol=x=>{const t=x.tags||[];return t.includes("karne")?"/?sekme=karne":t.includes("uyari")?"/?sekme=zarflar":"/?sekme=piyasa";};
const goster=x=>self.registration.showNotification(x.title||"Diogenes",{body:x.message||"Yeni bildirim var",tag:x.id||"diogenes",icon:"/icon-192.png",badge:"/icon-192.png",data:{url:yol(x)}});
```

- [ ] **Adım 6: Tarayıcıda doğrula**

1. Dev sunucusunu ve yerel veriyi `calistir.sh` ile hazırla. Duman testi zaten veri girer.
2. Sunucuyu açık tut: `npm run dev`. Built-in browser ile `http://127.0.0.1:8787` adresini aç ve `.dev.vars` içindeki şifreyle giriş yap.
3. Şunları kontrol et:
   - (a) Karne sekmesi açılıyor; özet, zarf tablosu ve döküm görünüyor.
   - (b) Ay seçiciyle sonraki aya geçince "Ay geçersiz." yazıyor.
   - (c) Döküm süzgeci "Zarfsız"ı seçince liste değişiyor.
   - (d) "+" ile açılan formda sık düğmeleri var. Duman verisinde "Market" iki kez geçiyor. Düğmeye dokununca form doluyor.
   - (e) Açıklamaya "Market" yazınca zarf otomatik seçiliyor.
   - (f) 375 px genişlikte yatay kaydırma yok.
   - (g) Konsolda hata yok.

Beklenen: a–g'nin hepsi sağlanır.

- [ ] **Adım 7: Commit**

```bash
git add public/app.js public/index.html public/sw.js
git commit -m "Diogenes harcama analizi: Karne sekmesi, dokum, hiz satiri, sik harcama dugmeleri ve zarf tahmini

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Görev 4: Yayın (Diyar'ın onayıyla)

**Dosyalar:** yok. Yalnızca komutlar çalıştırılır. Diogenes'te deploy ve gizli değer değişikliği her seferinde Diyar'ın açık onayını ister. Bu görev başlamadan önce durulur ve sorulur.

- [ ] **Adım 1: Uzak migrasyon**

Çalıştır: `cd diogenes/app && node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --remote`
Beklenen: `0004_harcama.sql` uygulandı.

- [ ] **Adım 2: Bildirim anahtarını yenile ve üç yere yaz (değer ekrana basılmaz)**

```bash
cd diogenes/app
TOKEN=$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
printf %s "$TOKEN" | (cd ../bildirim && node ../app/node_modules/wrangler/bin/wrangler.js secret put GONDER_TOKEN)
printf %s "$TOKEN" | node node_modules/wrangler/bin/wrangler.js secret put BILDIRIM_TOKEN
printf %s "$TOKEN" | gh secret set DIOGENES_PUSH_TOKEN --repo Ross002200/Ross
unset TOKEN
```

Beklenen: Üç komut da başarılı olur ("Success! Uploaded secret", "✓ Set Actions secret").

- [ ] **Adım 3: Deploy ve canlı doğrulama**

Çalıştır: `npm run deploy`

Ardından:
- `curl -s -o /dev/null -w "%{http_code}" https://diogenes.diyarross.com/api/karne` → `401` (oturumsuz).
- GitHub'daki piyasa işini elle çalıştır: `gh workflow run diogenes-piyasa.yml --repo Ross002200/Ross --ref claude/daily-increases-site-gumybo`. Kayıtta `bildirim: abone N` (N ≥ 1) görünmeli. Bu, yenilenen anahtarın GitHub tarafında çalıştığını gösterir.

Beklenen: 401 döner, abone sayısı en az 1'dir.

- [ ] **Adım 4: Notlar ve push**

Spec'e §12 "Uygulama notları" eklenir: kararlar, ertelenen küçük bulgular, canlı doğrulama sonucu. Bu bir commit olur. Push Diyar'ın onayıyla yapılır:

```bash
git add ../docs/superpowers/specs/2026-11-29-diogenes-harcama-analizi-design.md
git commit -m "Diogenes harcama analizi: uygulama notlari

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin claude/daily-increases-site-gumybo
```
