# Diogenes yazılı asistan: uygulama planı

> **Ajanlar için:** Görev görev uygulamak için superpowers:executing-plans (inline) ya da superpowers:subagent-driven-development kullanılmalıdır. Adımlar `- [ ]` onay kutusu biçimindedir.

**Amaç:** Diyar Diogenes'e Türkçe yazar ve kendi verisine dayanan bir cevap alır. İşlem isteklerinde onay kartı çıkar; kayıt Diyar Onayla'ya basınca yapılır.

**Mimari:**
- Saf kısım yeni `src/asistan.js` dosyasındadır: sistem metni, araç tanımları, araç girdisi doğrulama, harcama süzgeci, taslak özeti ve araç döngüsü. Döngü Anthropic istemcisini dışarıdan alır, böylece testte sahte bir istemci kullanılabilir.
- `worker.js` şunları yapar: araçları D1 üzerinde çalıştırır, sohbeti `asistan_mesaj` tablosunda saklar ve onay ile vazgeç uçlarını sağlar.
- Arayüz: üst çubuktaki 💬 düğmesi tam ekran bir sohbet açar.

**Teknoloji:** Cloudflare Worker + D1, `@anthropic-ai/sdk` 0.133.0 (Aurelius'la aynı sürüm), vanilla JS, `node --test`.

**Spec:** `diogenes/docs/superpowers/specs/2026-11-29-diogenes-asistan-design.md`

## Genel kısıtlar

- Model `claude-opus-5-5`, `output_config.effort: "low"`, `max_tokens: 16000`. `thinking` parametresi gönderilmez; Opus 5.5'te düşünme her zaman açıktır.
- Sunucu tarafı yedek açıktır: `client.beta.messages.create` ile `betas: ["server-side-fallback-2026-07-01"]` ve `fallbacks: "default"`. `stop_reason` her yanıtta kontrol edilir.
- `tool_choice` `any` ya da `tool` gönderilmez (Opus 5.5'te 400 döner). Araç sınırına ulaşınca yalnızca `{type: "none"}` gönderilir.
- Asistanın `content` blokları değiştirilmeden saklanır ve geri gönderilir: düşünme, araç çağrısı ve yedek model blokları dahil.
- Kişiye özel al/sat/oran tavsiyesi verilmez. Yazma araçları yalnızca taslak üretir; kayıt yalnızca `/api/asistan/onayla` ucunda yapılır.
- Sınırlar: günde 50 soru, soru başına 6 araç turu, sohbet başına 40 soru, mesaj başına 1.000 karakter, taslak geçerliliği 24 saat, 90 günden eski sohbetler silinir.
- API anahtarı yalnızca `env.ANTHROPIC_API_KEY` içindedir. Kod bu anahtarı hiçbir yere yazmaz; anahtarı Diyar girer.
- Commit mesajlarının sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## İnceleme odağı

1. **Araç sınırında döngü.** Model 6 turdan sonra da araç istiyorsa, son istek `tool_choice: none` ile gider ve kullanıcıya bir metin cevabı döner. Bunun testi Task 1'dedir.
2. **İki kez onay.** Aynı karta iki kez basılırsa ya da iki istek yarışırsa yalnızca bir kayıt oluşur. `istek_id` değeri `asistan:<id>` olduğu ve durum `isleniyor` kilidi kullanıldığı için böyledir. Duman testinde ikinci onay 409 döner.
3. **Sohbet geçmişinin bozulması.** Bir araç hata verse bile `tool_result` blokları eksiksiz ve aynı mesajda gönderilir. API hatası olursa o tur hiç kaydedilmez. Bunun testi Task 1'dedir.
4. **Anahtarsız ve sınırdaki durumlar.** Anahtar yoksa 503, günlük sınır dolduysa 429 döner. Duman testi ikisini de kontrol eder.
5. **Pasif zarfa yazılmış taslak.** Taslak açıkken zarf silinirse onay "Zarf bulunamadı." hatası verir ve kart yeniden `bekliyor` durumuna döner.

---

### Task 1: Saf asistan modülü

**Dosyalar:**
- Oluştur: `diogenes/app/src/asistan.js`
- Oluştur: `diogenes/app/tests/asistan.test.js`
- Değiştir: `diogenes/app/package.json` (test betiği)

**Arayüzler:**
- Kullanır: `core.js` içinden `Hata`, `tl`; `dazai.js` içinden `katla`.
- Üretir:
  - Sabitler: `MODEL`, `MAX_TUR=6`, `GUNLUK_SORU=50`, `SOHBET_TUR=40`, `MESAJ_MAX=1000`.
  - Metin ve tanımlar: `SISTEM: string`, `ARACLAR: Tool[]` (son aracın `cache_control` alanı var).
  - `aracGirdisi(ad, girdi, bugun)`: doğrulanmış girdiyi döndürür; geçersizse `Hata` fırlatır.
  - `harcamaSuz(harcamalar, {ay, zarfId, arama, en_cok}, zarfAd)` → `{adet, toplam, toplam_kurus, satirlar, kesildi}`.
  - `taslakOzeti(tur, detay)` → `string`.
  - `asistanDongusu({client, gecmis, calistir, maxTur})` → `{yeni: MessageParam[], cevap, durum: "tamam" | "red", kullanim: {girdi, cikti}}`.
    - `calistir(ad, girdi)` → `Promise<string>`.

- [ ] **Adım 1: Başarısız testi yaz**

`diogenes/app/tests/asistan.test.js`:

```js
import {test} from "node:test";
import assert from "node:assert/strict";
import * as A from "../src/asistan.js";

test("aracGirdisi: ay, en_cok, taslak alanları, öneri kararı, bilinmeyen araç", () => {
  assert.deepEqual(A.aracGirdisi("zarf_durumu",{},"2026-11-29"),{ay:"2026-11"});
  assert.deepEqual(A.aracGirdisi("karne",{ay:"2026-10"},"2026-11-29"),{ay:"2026-10"});
  assert.throws(()=>A.aracGirdisi("karne",{ay:"2026-13"},"2026-11-29"),/YYYY-AA/);
  assert.throws(()=>A.aracGirdisi("karne",{ay:"2026-12"},"2026-11-29"),/Gelecek ay/);
  assert.deepEqual(A.aracGirdisi("harcamalari_bul",{arama:"migros"},"2026-11-29"),{ay:null,zarf:null,arama:"migros",en_cok:50});
  assert.throws(()=>A.aracGirdisi("harcamalari_bul",{en_cok:500},"2026-11-29"),/1-100/);
  assert.deepEqual(A.aracGirdisi("harcama_taslagi",{tutar:450,aciklama:"Migros"},"2026-11-29"),{tutar:"450",aciklama:"Migros",zarf:null,tarih:null});
  assert.deepEqual(A.aracGirdisi("oneri_karari_taslagi",{oneri_id:3,karar:"reddet"},"2026-11-29"),{oneri_id:3,karar:"reddet"});
  assert.throws(()=>A.aracGirdisi("oneri_karari_taslagi",{oneri_id:3,karar:"sil"},"2026-11-29"),/onayla ya da reddet/);
  assert.throws(()=>A.aracGirdisi("hepsini_sil",{},"2026-11-29"),/Bilinmeyen araç/);
});

test("harcamaSuz: ay, zarf, Türkçe katlanmış arama, yeniden eskiye, kesme", () => {
  const xs=[{id:1,tarih:"2026-11-02",tutar_kurus:45000,aciklama:"Migros'tan",zarf_id:2},{id:2,tarih:"2026-11-05",tutar_kurus:8500,aciklama:"Kahve",zarf_id:3},
    {id:3,tarih:"2026-11-09",tutar_kurus:30000,aciklama:"MİGROS market",zarf_id:2},{id:4,tarih:"2026-10-30",tutar_kurus:10000,aciklama:"Migros",zarf_id:2},{id:5,tarih:"2026-11-10",tutar_kurus:500,aciklama:"Simit",zarf_id:null}];
  const zad=new Map([[2,"Market"],[3,"Keyif"]]);
  const r=A.harcamaSuz(xs,{ay:"2026-11",arama:"migros",en_cok:50},zad);
  assert.equal(r.adet,2);assert.equal(r.toplam_kurus,75000);assert.equal(r.toplam,"750 ₺");
  assert.deepEqual(r.satirlar.map(s=>[s.tarih,s.zarf]),[["2026-11-09","Market"],["2026-11-02","Market"]]);
  assert.equal(A.harcamaSuz(xs,{zarfId:2,en_cok:2},zad).kesildi,true);
  assert.deepEqual(A.harcamaSuz(xs,{ay:"2026-11",zarfId:null},zad).satirlar.map(s=>s.zarf),["Zarfsız"]);
});

test("taslakOzeti ve sistem metni", () => {
  assert.equal(A.taslakOzeti("harcama",{tutar_kurus:45000,aciklama:"Migros",tarih:"2026-11-29",zarf_ad:"Market"}),"Market zarfına 450 ₺ · Migros · 29.11");
  assert.equal(A.taslakOzeti("harcama",{tutar_kurus:5000,aciklama:"Simit",tarih:"2026-11-29",zarf_ad:null}),"Zarfsız 50 ₺ · Simit · 29.11");
  assert.equal(A.taslakOzeti("gelir",{tutar_kurus:400000,aciklama:"Burs",tarih:"2026-12-07"}),"Gelir 4.000 ₺ · Burs · 07.12");
  assert.equal(A.taslakOzeti("oneri",{oneri_id:4,karar:"onayla",baslik:"Gelir dağıtımı"}),"Öneri #4 (Gelir dağıtımı): onayla");
  assert.match(A.SISTEM,/tavsiye/);assert.match(A.SISTEM,/taslak/);
  const adlar=A.ARACLAR.map(t=>t.name);assert.equal(new Set(adlar).size,adlar.length);
  for(const t of A.ARACLAR)assert.equal(t.input_schema.additionalProperties,false,t.name);
  assert.deepEqual(A.ARACLAR.at(-1).cache_control,{type:"ephemeral"});
});

// Sahte istemci: sırayla verilen yanıtları döndürür, istekleri kaydeder.
const sahte=yanitlar=>{const istekler=[];return {istekler,beta:{messages:{create:async p=>{istekler.push(JSON.parse(JSON.stringify(p)));const r=typeof yanitlar==="function"?yanitlar(p,istekler.length):yanitlar.shift();if(r instanceof Error)throw r;return r;}}}};};
const u={input_tokens:100,output_tokens:20,cache_read_input_tokens:900};
const metin=t=>({stop_reason:"end_turn",content:[{type:"thinking",thinking:"",signature:"s"},{type:"text",text:t}],usage:u});
const arac=(id,name,input)=>({stop_reason:"tool_use",content:[{type:"thinking",thinking:"",signature:"s"},{type:"tool_use",id,name,input}],usage:u});
const soru=[{role:"user",content:[{type:"text",text:"[bağlam] Bugün 2026-11-29\nMarkete ne harcadım?"}]}];

test("asistanDongusu: araç sonucu tool_result olarak döner, geçmiş değiştirilmeden saklanır", async () => {
  const c=sahte([arac("t1","harcamalari_bul",{arama:"migros"}),metin("Bu ay Migros'a 750 ₺ harcadın.")]);
  const calisan=[];
  const r=await A.asistanDongusu({client:c,gecmis:soru,calistir:async(ad,g)=>{calisan.push([ad,g]);return '{"toplam":"750 ₺"}';}});
  assert.equal(r.durum,"tamam");assert.equal(r.cevap,"Bu ay Migros'a 750 ₺ harcadın.");
  assert.deepEqual(calisan,[["harcamalari_bul",{arama:"migros"}]]);
  assert.equal(r.yeni.length,3);assert.deepEqual(r.yeni[0].content[0],{type:"thinking",thinking:"",signature:"s"},"düşünme bloğu korunur");
  assert.deepEqual(c.istekler[1].messages.at(-1),{role:"user",content:[{type:"tool_result",tool_use_id:"t1",content:'{"toplam":"750 ₺"}'}]});
  assert.equal(c.istekler[0].model,"claude-opus-5-5");assert.deepEqual(c.istekler[0].output_config,{effort:"low"});
  assert.equal(c.istekler[0].fallbacks,"default");assert.deepEqual(c.istekler[0].betas,["server-side-fallback-2026-07-01"]);
  assert.equal(c.istekler[0].tool_choice,undefined);
  assert.deepEqual(r.kullanim,{girdi:2000,cikti:40});
});

test("asistanDongusu: araç hatası is_error olur; tur sınırında tool_choice none; red", async () => {
  const c=sahte([{stop_reason:"tool_use",content:[{type:"tool_use",id:"a",name:"karne",input:{}},{type:"tool_use",id:"b",name:"varliklar",input:{}}],usage:u},metin("Tamam.")]);
  const r=await A.asistanDongusu({client:c,gecmis:soru,calistir:async ad=>{if(ad==="karne")throw new Error("Ay geçersiz.");return "{}";}});
  assert.deepEqual(c.istekler[1].messages.at(-1).content,[{type:"tool_result",tool_use_id:"a",content:"Ay geçersiz.",is_error:true},{type:"tool_result",tool_use_id:"b",content:"{}"}]);
  assert.equal(r.cevap,"Tamam.");
  const hep=sahte((p,n)=>p.tool_choice?metin("Eldeki bilgiyle: …"):arac("x"+n,"piyasa",{}));
  const s=await A.asistanDongusu({client:hep,gecmis:soru,calistir:async()=>"{}",maxTur:2});
  assert.equal(hep.istekler.length,3);assert.deepEqual(hep.istekler[2].tool_choice,{type:"none"});assert.equal(s.cevap,"Eldeki bilgiyle: …");
  const red=await A.asistanDongusu({client:sahte([{stop_reason:"refusal",content:[],usage:u}]),gecmis:soru,calistir:async()=>"{}"});
  assert.equal(red.durum,"red");assert.match(red.cevap,/cevap veremiyorum/);
  await assert.rejects(A.asistanDongusu({client:sahte([new Error("ağ")]),gecmis:soru,calistir:async()=>"{}"}),/ağ/);
});
```

`package.json` içindeki `"test"` satırının sonuna ` tests/asistan.test.js` eklenir.

- [ ] **Adım 2: Çalıştır, başarısız olduğunu gör**

Çalıştır: `cd diogenes/app && node --test tests/asistan.test.js`
Beklenen: FAIL, `Cannot find module '../src/asistan.js'`.

- [ ] **Adım 3: `asistan.js` dosyasını yaz**

`diogenes/app/src/asistan.js`:

```js
// Diogenes yazılı asistanı (saf kısım): sistem metni, araç tanımları, girdi doğrulama, süzgeç, taslak özeti ve araç döngüsü.
// Anthropic istemcisi dışarıdan verilir (yayında @anthropic-ai/sdk, testte sahte). Tavsiye değil, veri ve hesap.
import {Hata,tl} from "./core.js";
import {katla} from "./dazai.js";

export const MODEL="claude-opus-5-5",MAX_TUR=6,GUNLUK_SORU=50,SOHBET_TUR=40,MESAJ_MAX=1000;

export const SISTEM=`Sen Diogenes'sin: Diyar'ın kişisel bütçe (zarf) ve piyasa asistanı. Türkçe, kısa (1-5 cümle) ve düz metinle cevap ver; markdown kullanma, gerekirse "- " ile kısa liste yap.
Kurallar:
- Rakamları yalnız araç sonuçlarından al. Veri yoksa "verisi yok" de; bir şeyi tahmin edersen "tahmin" diye belirt.
- Kişiye özel yatırım tavsiyesi verme: hangi varlığın alınacağını, satılacağını ya da hangi oranda tutulacağını söyleme. Genel kavramları anlatabilir, Diyar'ın kendi rakamlarını ve kendi koyduğu politika kurallarını gösterebilirsin. Tavsiye istenirse bunun tavsiye olacağını söyle ve Varlıklar sekmesindeki hesap makinelerini öner.
- Harcama, gelir ya da öneri kararı için yalnız taslak araçlarını kullan. Taslak kayıt değildir: "Onay kartı çıktı, Onayla'ya basınca kaydedilir" de; kaydedilmiş gibi konuşma.
- [Not] ile başlayan mesajlar Diyar'ın onay kartındaki kararını bildirir.
- Tutarları "1.250 ₺" biçiminde, tarihleri GG.AA biçiminde yaz.
- Her kullanıcı mesajının başındaki [bağlam] satırı bugünün tarihini verir.`;

const nesne=(properties={},required=[])=>({type:"object",properties,required,additionalProperties:false});
const AY={type:"string",description:"YYYY-AA; boşsa bu ay"};
export const ARACLAR=[
  {name:"zarf_durumu",description:"Bir ayın zarfları (aylık, konan, harcanan, kalan, bu hızla biteceği gün), atanmamış para ve bekleyen öneriler (id ile).",input_schema:nesne({ay:AY})},
  {name:"harcamalari_bul",description:"Harcamaları süzer: ay, zarf adı, açıklamada geçen kelime. Adet, toplam ve en yeni satırlar.",input_schema:nesne({ay:{type:"string",description:"YYYY-AA; boşsa tüm aylar"},zarf:{type:"string"},arama:{type:"string"},en_cok:{type:"integer",description:"1-100, varsayılan 50"}})},
  {name:"karne",description:"Bir ayın karnesi (zarf planı ve harcanan, geçen ay ve 3 ay ortalaması, tasarruf oranı) ve dökümü (nereye gitti, tekrar eden küçük harcamalar).",input_schema:nesne({ay:AY})},
  {name:"varliklar",description:"Varlıklar kendi biriminde ve bugünkü TL değeri, sınıf payları, kâr-zarar ve Diyar'ın kendi politika kurallarının durumu.",input_schema:nesne()},
  {name:"piyasa",description:"Piyasa panosu (dolar, euro, altın, BIST, ABD endeksleri, faiz, izlenen fon ve hisseler: son değer, günlük ve 1/3/12 aylık değişim) ve enflasyondan arındırılmış getiri tablosu.",input_schema:nesne()},
  {name:"plan_bilgisi",description:"Gelir planı, abonelikler, borçlar, hedef merdiveni ve aylık zarf gideri.",input_schema:nesne()},
  {name:"harcama_taslagi",description:"Harcama için onay kartı hazırlar; kaydetmez. Zarf verilmezse açıklamadan tahmin edilir.",input_schema:nesne({tutar:{type:"string",description:"ör. 450 ya da 1.250,50"},aciklama:{type:"string"},zarf:{type:"string"},tarih:{type:"string",description:"YYYY-AA-GG; boşsa bugün"}},["tutar","aciklama"])},
  {name:"gelir_taslagi",description:"Gelir için onay kartı hazırlar; kaydetmez.",input_schema:nesne({tutar:{type:"string"},aciklama:{type:"string"},tarih:{type:"string",description:"YYYY-AA-GG; boşsa bugün"}},["tutar","aciklama"])},
  {name:"oneri_karari_taslagi",description:"Bekleyen bir öneriyi (zarf_durumu'ndaki id) onaylama ya da reddetme kartı hazırlar.",input_schema:nesne({oneri_id:{type:"integer"},karar:{type:"string",enum:["onayla","reddet"]}},["oneri_id","karar"]),cache_control:{type:"ephemeral"}},
];

const ayDogrula=(a,bugun)=>{
  if(a==null||a==="")return bugun.slice(0,7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(a)))throw new Hata("ay YYYY-AA olmalı.");
  if(a>bugun.slice(0,7))throw new Hata("Gelecek ay için veri yok.");
  return a;
};
const kisa=(v,n)=>v==null||v===""?null:String(v).slice(0,n);
export function aracGirdisi(ad,g,bugun){
  g=g&&typeof g==="object"?g:{};
  switch(ad){
    case "zarf_durumu":case "karne":return {ay:ayDogrula(g.ay,bugun)};
    case "harcamalari_bul":{
      const n=g.en_cok==null?50:Number(g.en_cok);if(!Number.isInteger(n)||n<1||n>100)throw new Hata("en_cok 1-100 olmalı.");
      return {ay:g.ay==null||g.ay===""?null:ayDogrula(g.ay,bugun),zarf:kisa(g.zarf,40),arama:kisa(g.arama,40),en_cok:n};
    }
    case "varliklar":case "piyasa":case "plan_bilgisi":return {};
    case "harcama_taslagi":return {tutar:String(g.tutar??""),aciklama:String(g.aciklama??"").slice(0,80),zarf:kisa(g.zarf,40),tarih:kisa(g.tarih,10)};
    case "gelir_taslagi":return {tutar:String(g.tutar??""),aciklama:String(g.aciklama??"").slice(0,80),tarih:kisa(g.tarih,10)};
    case "oneri_karari_taslagi":{
      const id=Number(g.oneri_id);if(!Number.isInteger(id)||id<1)throw new Hata("oneri_id geçersiz.");
      if(g.karar!=="onayla"&&g.karar!=="reddet")throw new Hata("karar onayla ya da reddet olmalı.");
      return {oneri_id:id,karar:g.karar};
    }
    default:throw new Hata(`Bilinmeyen araç: ${String(ad).slice(0,40)}`);
  }
}

// zarfId: undefined = hepsi, null = zarfsız, sayı = o zarf. Arama Türkçe katlanarak (İ/ı, ş, ğ…) açıklamada aranır.
export function harcamaSuz(harcamalar,{ay=null,zarfId,arama=null,en_cok=50},zarfAd=new Map()){
  const k=arama?katla(arama):null;
  const xs=harcamalar.filter(h=>(!ay||h.tarih.startsWith(ay))&&(zarfId===undefined||h.zarf_id===zarfId)&&(!k||katla(h.aciklama).includes(k)))
    .sort((a,b)=>b.tarih.localeCompare(a.tarih)||b.id-a.id);
  const toplam=xs.reduce((t,h)=>t+h.tutar_kurus,0);
  return {adet:xs.length,toplam:tl(toplam),toplam_kurus:toplam,kesildi:xs.length>en_cok,
    satirlar:xs.slice(0,en_cok).map(h=>({tarih:h.tarih,tutar:tl(h.tutar_kurus),aciklama:h.aciklama,zarf:h.zarf_id==null?"Zarfsız":zarfAd.get(h.zarf_id)||"Silinmiş zarf"}))};
}

const gg=t=>`${t.slice(8,10)}.${t.slice(5,7)}`;
export function taslakOzeti(tur,d){
  if(tur==="harcama")return `${d.zarf_ad?`${d.zarf_ad} zarfına`:"Zarfsız"} ${tl(d.tutar_kurus)} · ${d.aciklama} · ${gg(d.tarih)}`;
  if(tur==="gelir")return `Gelir ${tl(d.tutar_kurus)} · ${d.aciklama} · ${gg(d.tarih)}`;
  return `Öneri #${d.oneri_id} (${d.baslik||"öneri"}): ${d.karar}`;
}

const SISTEM_BLOK=[{type:"text",text:SISTEM,cache_control:{type:"ephemeral"}}];
// Araç döngüsü. Yeni mesajlar (asistan blokları değiştirilmeden, araç sonuçları tek mesajda) "yeni" içinde döner; çağıran saklar.
// API hatası yukarı fırlatılır (o tur kaydedilmez). maxTur araç turundan sonra model yalnız metinle cevap verebilir (tool_choice none).
export async function asistanDongusu({client,gecmis,calistir,maxTur=MAX_TUR}){
  const yeni=[],kullanim={girdi:0,cikti:0};let tur=0;
  while(true){
    const r=await client.beta.messages.create({model:MODEL,max_tokens:16000,system:SISTEM_BLOK,tools:ARACLAR,messages:[...gecmis,...yeni],
      output_config:{effort:"low"},betas:["server-side-fallback-2026-07-01"],fallbacks:"default",...(tur>=maxTur?{tool_choice:{type:"none"}}:{})});
    const us=r.usage||{};
    kullanim.girdi+=(us.input_tokens||0)+(us.cache_read_input_tokens||0)+(us.cache_creation_input_tokens||0);kullanim.cikti+=us.output_tokens||0;
    if(r.stop_reason==="refusal")return {yeni,cevap:"Bu soruya cevap veremiyorum. Başka türlü sormayı dene.",durum:"red",kullanim};
    yeni.push({role:"assistant",content:r.content});
    if(r.stop_reason==="pause_turn")continue;
    const araclar=r.content.filter(b=>b.type==="tool_use");
    if(r.stop_reason!=="tool_use"||!araclar.length){
      const m=r.content.filter(b=>b.type==="text").map(b=>b.text).join("\n").trim();
      return {yeni,cevap:m||(r.stop_reason==="max_tokens"?"Cevap çok uzadı; soruyu daralt.":"Cevap üretilemedi."),durum:"tamam",kullanim};
    }
    const sonuclar=[];
    for(const b of araclar){
      try{sonuclar.push({type:"tool_result",tool_use_id:b.id,content:await calistir(b.name,b.input)});}
      catch(e){sonuclar.push({type:"tool_result",tool_use_id:b.id,content:String(e&&e.message||"Araç hatası."),is_error:true});}
    }
    yeni.push({role:"user",content:sonuclar});
    tur++;
  }
}
```

Not: Red (`refusal`) yanıtı `yeni` dizisine eklenmez. Reddedilen bir tur geçmişe girmez; yalnızca kullanıcıya açıklama metni döner.

- [ ] **Adım 4: Testleri çalıştır**

Çalıştır: `npm test`
Beklenen: Önceki 58 testin ve 5 yeni testin hepsi geçer (63/63).

- [ ] **Adım 5: Commit**

```bash
git add src/asistan.js tests/asistan.test.js package.json
git commit -m "Diogenes asistan: sistem metni, araclar, dogrulama ve arac dongusu (saf)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: SDK, migrasyon, sunucu uçları ve duman testi

**Dosyalar:**
- Değiştir: `diogenes/app/package.json` ve `package-lock.json` (`@anthropic-ai/sdk@0.133.0`, `dependencies` altına)
- Oluştur: `diogenes/app/migrations/0006_asistan.sql`
- Değiştir: `diogenes/app/src/worker.js`
- Değiştir: `diogenes/app/scripts/duman.mjs`

**Arayüzler:**
- Kullanır (Task 1): `aracGirdisi`, `harcamaSuz`, `taslakOzeti`, `asistanDongusu`, `GUNLUK_SORU`, `SOHBET_TUR`, `MESAJ_MAX`.
- Üretir:
  - `POST /api/asistan {sohbet?, mesaj}` → `{sohbet, cevap, taslaklar: [{id, tur, ozet, durum}], kalan_soru}`.
    - Hata kodları: 429 (günlük sınır), 503 (anahtar yok), 502 (API hatası), 409 (sohbet 40 soruya ulaştı).
  - `GET /api/asistan?sohbet=` → `{sohbet, mesajlar: [{rol: "user" | "assistant" | "not", metin}], taslaklar, kalan_soru, soru_sayisi}`.
  - `POST /api/asistan/onayla {taslak_id}` → `{ok, ozet}` ya da 409.
  - `POST /api/asistan/vazgec {taslak_id}` → `{ok}` ya da 409.

- [ ] **Adım 1: Paketi kur**

Çalıştır: `cd diogenes/app && npm install --save-exact @anthropic-ai/sdk@0.133.0`
Beklenen: `package.json` içinde `"dependencies": {"@anthropic-ai/sdk": "0.133.0"}`.

- [ ] **Adım 2: Duman testini genişlet (başarısız olacak)**

`scripts/duman.mjs` dosyasının başındaki import'ların altına:

```js
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const APP=fileURLToPath(new URL("..",import.meta.url));
const d1=sql=>execFileSync(process.execPath,["node_modules/wrangler/bin/wrangler.js","d1","execute","diogenes","--local","--command",sql],{cwd:APP,stdio:"pipe"});
```

`console.log("Duman testi GEÇTİ");` satırından hemen önce:

```js
// ---- Asistan (yerelde anahtar yok: soru 503; taslak onayı doğrudan yazılan taslakla)
const bugunA=(await tamam("/api/durum")).bugun;
assert.equal((await istek("/api/asistan",{method:"POST",govde:{mesaj:"Merhaba"}})).status,503,"anahtarsız 503");
d1(`INSERT INTO asistan_kullanim(gun,soru) VALUES('${bugunA}',50) ON CONFLICT(gun) DO UPDATE SET soru=50`);
const sinir=await istek("/api/asistan",{method:"POST",govde:{mesaj:"Merhaba"}});
assert.equal(sinir.status,429);assert.match(sinir.j.error,/50/);
d1(`DELETE FROM asistan_kullanim`);
assert.equal((await istek("/api/asistan",{method:"POST",govde:{mesaj:"x".repeat(1001)}})).status,400,"1000 karakter sınırı");
const tz=JSON.stringify({tutar_kurus:4500,aciklama:"Asistan kahve",tarih:bugunA,zarf_id:karneZ,zarf_ad:"Karne"});
d1(`INSERT INTO asistan_taslak(id,sohbet,tur,detay_json,olusturma) VALUES(9001,'duman-sohbet','harcama','${tz}','${new Date().toISOString()}'),(9002,'duman-sohbet','gelir','{"tutar_kurus":100,"aciklama":"x","tarih":"${bugunA}"}','${new Date().toISOString()}'),(9003,'duman-sohbet','gelir','{"tutar_kurus":100,"aciklama":"eski","tarih":"${bugunA}"}','2000-01-01T00:00:00.000Z')`);
const ona=await tamam("/api/asistan/onayla",{method:"POST",govde:{taslak_id:9001}});
assert.match(ona.ozet,/^Karne zarfına 45 ₺ · Asistan kahve/);
assert.equal((await istek("/api/asistan/onayla",{method:"POST",govde:{taslak_id:9001}})).status,409,"ikinci onay 409");
assert.equal((await tamam("/api/gecmis")).harcamalar.filter(x=>x.aciklama==="Asistan kahve").length,1,"tek kayıt");
await tamam("/api/asistan/vazgec",{method:"POST",govde:{taslak_id:9002}});
assert.equal((await istek("/api/asistan/onayla",{method:"POST",govde:{taslak_id:9002}})).status,409,"vazgeçilen onaylanmaz");
assert.equal((await istek("/api/asistan/onayla",{method:"POST",govde:{taslak_id:9003}})).status,409,"24 saatten eski");
const sg=await tamam("/api/asistan?sohbet=duman-sohbet");
assert.deepEqual(sg.taslaklar.map(t=>[t.id,t.durum]),[[9001,"onaylandi"],[9002,"vazgecildi"],[9003,"bekliyor"]]);
assert.ok(sg.mesajlar.some(m=>m.rol==="not"&&/onayladı/.test(m.metin)));assert.equal(sg.kalan_soru,50);
```

- [ ] **Adım 3: Çalıştır, başarısız olduğunu gör**

Çalıştır: `cp src/worker.js $SP/w.js && bash $SP/calistir.sh $SP/w.js`
Beklenen: FAIL (`anahtarsız 503`; şu an 404 dönüyor).

- [ ] **Adım 4: Migrasyon**

`migrations/0006_asistan.sql`:

```sql
-- Yazılı asistan: sohbet (API'ye giden mesajlar aynen), onay bekleyen taslaklar, günlük kullanım.
CREATE TABLE asistan_mesaj (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, rol TEXT NOT NULL, icerik_json TEXT NOT NULL, olusturma TEXT NOT NULL);
CREATE INDEX asistan_mesaj_sohbet ON asistan_mesaj(sohbet, id);
CREATE TABLE asistan_taslak (id INTEGER PRIMARY KEY, sohbet TEXT NOT NULL, tur TEXT NOT NULL, detay_json TEXT NOT NULL, durum TEXT NOT NULL DEFAULT 'bekliyor', olusturma TEXT NOT NULL, sonuc TEXT);
CREATE TABLE asistan_kullanim (gun TEXT PRIMARY KEY, soru INTEGER NOT NULL DEFAULT 0, girdi_token INTEGER NOT NULL DEFAULT 0, cikti_token INTEGER NOT NULL DEFAULT 0);
```

`rol` değerleri şunlardır:
- `user`: Diyar'ın sorusu.
- `assistant`: modelin cevabı.
- `arac`: araç sonuçları; API'ye `user` rolüyle gider.
- `not`: onay ya da vazgeç bildirimi; API'ye `user` rolüyle gider.

- [ ] **Adım 5: `worker.js` değişiklikleri**

(a) Import'lar. `varlik.js` import satırının altına:

```js
import Anthropic from "@anthropic-ai/sdk";
import {aracGirdisi,harcamaSuz,taslakOzeti,asistanDongusu,GUNLUK_SORU,SOHBET_TUR,MESAJ_MAX} from "./asistan.js";
```

`core.js` import'una `ayAdi` eklenir. `harcama.js` import'una `harcamaHizi` ve `zarfTahmini` eklenir.

(b) Varlık durumu yardımcısı. `durumYaniti` içindeki şu satırlar yeni bir işleve taşınır: `const kodlar=` ile `const deg=degerle(...)` arası, ayrıca `tufe` ve `mevduatSon`. Bu işlev `durumYaniti`'nin hemen üstüne yazılır:

```js
async function varlikDurumu(env,v,bugun){
  const kodlar=[...new Set(v.varliklar.map(x=>x.kod).filter(Boolean))];
  const fiyatSatir=kodlar.length?await hepsi(env,`SELECT p.kod,p.deger,p.gun FROM piyasa p JOIN (SELECT kod,MAX(gun) AS g FROM piyasa WHERE durum='ok' AND kod IN (${kodlar.map(()=>"?").join(",")}) GROUP BY kod) s ON p.kod=s.kod AND p.gun=s.g`,...kodlar):[];
  const tufe=await hepsi(env,"SELECT ay,deger FROM piyasa_aylik WHERE kod='TUFE' ORDER BY ay");
  const mevduatSon=await env.DB.prepare("SELECT deger FROM piyasa_aylik WHERE kod='MEVDUAT' ORDER BY ay DESC LIMIT 1").first();
  const deg=degerle(v.varliklar,Object.fromEntries(fiyatSatir.map(r=>[r.kod,{deger:r.deger,gun:r.gun}])),bugun,tufe);
  return {varlik:{...deg,politika:politikaKontrol(deg,v.politika,v.mctx.aylikToplam)},piyasaVarsayim:{tufeYillik:tufeYillik(tufe),mevduat:mevduatSon?mevduatSon.deger:null}};
}
```

`durumYaniti` içinde bu satırların yerine `const vd=await varlikDurumu(env,v,bugun);` yazılır. Dönüşteki `varlik:{...deg,…},…,piyasaVarsayim:{…}` kısmı `varlik:vd.varlik,varliklar:v.varliklar,politika:v.politika,piyasaVarsayim:vd.piyasaVarsayim` olur.

(c) Asistan işlevleri. `zamanli` işlevinden hemen önce:

```js
// ---- Yazılı asistan. Araçlar D1'i okur; yazma araçları yalnız taslak üretir, kayıt /api/asistan/onayla'da.
async function taslakYaz(env,sohbet,tur,d){
  const r=await env.DB.prepare("INSERT INTO asistan_taslak(sohbet,tur,detay_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,tur,JSON.stringify(d),nowIso()).run();
  return {taslak_id:r.meta.last_row_id,ozet:taslakOzeti(tur,d),durum:"Onay kartı çıktı; kayıt Diyar Onayla'ya basınca yapılır."};
}
async function aracCalistir(env,ad,girdi,bugun,sohbet){
  const g=aracGirdisi(ad,girdi,bugun),v=await veriYukle(env),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad])),J=x=>JSON.stringify(x),aktif=v.zarflar.filter(z=>z.aktif);
  switch(ad){
    case "zarf_durumu":{
      const d=v.dagitimDurumu(g.ay),buAy=g.ay===bugun.slice(0,7);
      const bek=(await hepsi(env,"SELECT * FROM oneriler WHERE durum='bekliyor' ORDER BY id")).map(r=>{const o=oneriGorunum({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx});return {id:r.id,baslik:o.baslik,satirlar:o.satirlar.map(s=>`${s.ad} ${tl(s.tutar)}`)};});
      return J({ay:g.ay,atanmamis:tl(d.atanmamis),zarflar:d.zarflar.map(z=>({ad:z.ad,aylik:tl(z.aylik),konan:tl(z.konan),harcanan:tl(z.harcanan),kalan:tl(z.kalan),bu_hizla_biter:buAy?harcamaHizi(z,bugun)?.biter??null:null})),bekleyen_oneriler:bek});
    }
    case "harcamalari_bul":{
      let zarfId;if(g.zarf){const z=zarfAdiCoz(g.zarf,v.zarflar);if(!z)throw new Hata(`"${g.zarf}" adında zarf yok. Zarflar: ${aktif.map(z=>z.ad).join(", ")}.`);zarfId=z.id;}
      return J(harcamaSuz(v.harcamalar,{ay:g.ay,zarfId,arama:g.arama,en_cok:g.en_cok},zarfAd));
    }
    case "karne":return J({...karneHesapla(v,g.ay,bugun),dokum:dokum(v.harcamalar,g.ay,bugun)});
    case "varliklar":return J(await varlikDurumu(env,v,bugun));
    case "piyasa":{const p=await piyasaGorunumu(env,bugun);return J({son_gun:p.pano.sonGun,bayat:p.pano.bayat,kartlar:p.pano.gruplar.flatMap(gr=>gr.kartlar.map(k=>({grup:gr.ad,ad:k.ad,deger:k.deger,birim:k.birim,gun:k.gun,durum:k.durum,degisim:k.degisim,uzun:k.uzun}))),reel_getiri:p.karne});}
    case "plan_bilgisi":return J({gelir_plani:v.gelirPlani.map(x=>({ad:x.ad,tutar:tl(x.tutar_kurus),gun:x.gun})),abonelikler:v.abonelikler.map(x=>({ad:x.ad,tutar:tl(x.tutar_kurus),gun:x.gun,aktif:!!x.aktif})),
      borclar:v.borclar.map(x=>({ad:x.ad,kalan:tl(x.kalan_kurus),aylik:tl(x.aylik_kurus),kalan_taksit:x.kalan_taksit})),merdiven:merdivenDurumu(v.merdiven,v.mctx),aylik_zarf_gideri:tl(v.mctx.aylikToplam)});
    case "harcama_taslagi":{
      const h=harcamaDogrula({tutar:g.tutar,aciklama:g.aciklama,tarih:g.tarih},bugun);
      let z=null;
      if(g.zarf){z=zarfAdiCoz(g.zarf,aktif);if(!z)throw new Hata(`"${g.zarf}" adında zarf yok. Zarflar: ${aktif.map(z=>z.ad).join(", ")}.`);}
      else{
        const es=await hepsi(env,"SELECT kelime,zarf_id FROM zarf_eslemeleri");
        z=zarfBul(h,aktif,es);
        if(!z){const id=zarfTahmini(h.aciklama,{esleme:es.map(e=>[e.kelime,e.zarf_id]),gecmis:gecmisTahmin(v.harcamalar,bugun)},new Set(aktif.map(x=>x.id)));z=aktif.find(x=>x.id===id)||null;}
      }
      return J(await taslakYaz(env,sohbet,"harcama",{tutar_kurus:h.tutar_kurus,aciklama:h.aciklama,tarih:h.tarih,zarf_id:z?z.id:null,zarf_ad:z?z.ad:null}));
    }
    case "gelir_taslagi":{const x=gelirDogrula({tutar:g.tutar,aciklama:g.aciklama,tarih:g.tarih},bugun);return J(await taslakYaz(env,sohbet,"gelir",{tutar_kurus:x.tutar_kurus,aciklama:x.aciklama,tarih:x.tarih}));}
    case "oneri_karari_taslagi":{
      const r=await env.DB.prepare("SELECT * FROM oneriler WHERE id=? AND durum='bekliyor'").bind(g.oneri_id).first();if(!r)throw new Hata("Bekleyen böyle bir öneri yok.");
      const o=oneriGorunum({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx});
      return J(await taslakYaz(env,sohbet,"oneri",{oneri_id:g.oneri_id,karar:g.karar,baslik:o.baslik}));
    }
  }
}
const kalanSoru=async(env,bugun)=>{const k=await env.DB.prepare("SELECT soru FROM asistan_kullanim WHERE gun=?").bind(bugun).first();return GUNLUK_SORU-(k?k.soru:0);};
const taslakGorunum=t=>({id:t.id,tur:t.tur,ozet:taslakOzeti(t.tur,JSON.parse(t.detay_json)),durum:t.durum});
async function asistanSor(env,b,bugun){
  const kalan=await kalanSoru(env,bugun);
  if(kalan<=0)return json({error:`Bugünlük soru sınırı doldu (${GUNLUK_SORU}).`},429);
  const mesaj=metinDogrula(b.mesaj,"Mesaj",MESAJ_MAX);
  if(!env.ANTHROPIC_API_KEY)return json({error:"Asistanın Claude bağlantısı henüz kurulmadı."},503);
  const sohbet=typeof b.sohbet==="string"&&/^[a-z0-9-]{8,40}$/.test(b.sohbet)?b.sohbet:crypto.randomUUID();
  const satirlar=await hepsi(env,"SELECT rol,icerik_json FROM asistan_mesaj WHERE sohbet=? ORDER BY id",sohbet);
  if(satirlar.filter(r=>r.rol==="user").length>=SOHBET_TUR)return json({error:"Bu sohbet uzadı; Yeni sohbet başlat."},409);
  const gecmis=satirlar.map(r=>({role:r.rol==="assistant"?"assistant":"user",content:JSON.parse(r.icerik_json)}));
  const soru={role:"user",content:[{type:"text",text:`[bağlam] Bugün ${bugun} (${ayAdi(bugun.slice(0,7))}).\n${mesaj}`}]};
  const oncekiTaslak=(await env.DB.prepare("SELECT COALESCE(MAX(id),0) AS m FROM asistan_taslak").first()).m;
  let s;
  try{s=await asistanDongusu({client:new Anthropic({apiKey:env.ANTHROPIC_API_KEY,timeout:55_000,maxRetries:1}),gecmis:[...gecmis,soru],calistir:(ad,g)=>aracCalistir(env,ad,g,bugun,sohbet)});}
  catch(e){console.error("asistan",e&&e.status,e&&e.message);return json({error:"Asistan şu an cevap veremedi, birazdan tekrar dene."},502);}
  const t=nowIso(),ekle=(rol,icerik)=>env.DB.prepare("INSERT INTO asistan_mesaj(sohbet,rol,icerik_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,rol,JSON.stringify(icerik),t);
  await env.DB.batch([
    ...(s.durum==="red"?[]:[ekle("user",soru.content),...s.yeni.map(m=>ekle(m.role==="assistant"?"assistant":"arac",m.content))]),
    env.DB.prepare("INSERT INTO asistan_kullanim(gun,soru,girdi_token,cikti_token) VALUES(?,1,?,?) ON CONFLICT(gun) DO UPDATE SET soru=soru+1,girdi_token=girdi_token+excluded.girdi_token,cikti_token=cikti_token+excluded.cikti_token").bind(bugun,s.kullanim.girdi,s.kullanim.cikti)]);
  const taslaklar=(await hepsi(env,"SELECT * FROM asistan_taslak WHERE sohbet=? AND id>? ORDER BY id",sohbet,oncekiTaslak)).map(taslakGorunum);
  return json({sohbet,cevap:s.cevap,taslaklar,kalan_soru:kalan-1});
}
async function asistanGecmis(env,url,bugun){
  const sohbet=url.searchParams.get("sohbet")||"";
  const [satirlar,taslaklar]=sohbet?await Promise.all([hepsi(env,"SELECT rol,icerik_json FROM asistan_mesaj WHERE sohbet=? ORDER BY id",sohbet),hepsi(env,"SELECT * FROM asistan_taslak WHERE sohbet=? ORDER BY id",sohbet)]):[[],[]];
  const metin=c=>c.filter(x=>x.type==="text").map(x=>x.text).join("\n").trim();
  const mesajlar=satirlar.filter(r=>r.rol!=="arac").map(r=>{const c=JSON.parse(r.icerik_json);let m=metin(c);if(r.rol==="user")m=m.replace(/^\[bağlam\][^\n]*\n/,"");if(r.rol==="not")m=m.replace(/^\[Not\]\s*/,"");return {rol:r.rol,metin:m};}).filter(x=>x.metin);
  return json({sohbet:sohbet||null,mesajlar,taslaklar:taslaklar.map(taslakGorunum),kalan_soru:await kalanSoru(env,bugun),soru_sayisi:satirlar.filter(r=>r.rol==="user").length});
}
const notEkle=(env,sohbet,metin)=>env.DB.prepare("INSERT INTO asistan_mesaj(sohbet,rol,icerik_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,"not",JSON.stringify([{type:"text",text:`[Not] ${metin}`}]),nowIso()).run();
async function asistanOnay(env,b,bugun,ctx){
  const id=Number(b.taslak_id),t=Number.isInteger(id)?await env.DB.prepare("SELECT * FROM asistan_taslak WHERE id=?").bind(id).first():null;
  if(!t)throw new Hata("Kart bulunamadı.");
  if(t.durum!=="bekliyor")return json({error:"Bu kart için zaten karar verilmiş."},409);
  if(Date.now()-Date.parse(t.olusturma)>86400000)return json({error:"Bu kartın süresi doldu (24 saat). Asistana yeniden söyle."},409);
  const al=await env.DB.prepare("UPDATE asistan_taslak SET durum='isleniyor' WHERE id=? AND durum='bekliyor'").bind(id).run();
  if(!al.meta.changes)return json({error:"Bu kart için zaten karar verilmiş."},409);
  const d=JSON.parse(t.detay_json),geri=()=>env.DB.prepare("UPDATE asistan_taslak SET durum='bekliyor' WHERE id=? AND durum='isleniyor'").bind(id).run();
  try{
    if(t.tur==="harcama")await harcamaEkle(env,{istek_id:`asistan:${id}`,tutar:d.tutar_kurus/100,aciklama:d.aciklama,tarih:d.tarih,zarf_id:d.zarf_id},bugun,ctx);
    else if(t.tur==="gelir")await gelirEkle(env,{tutar:d.tutar_kurus/100,aciklama:d.aciklama,tarih:d.tarih},bugun,`asistan:${id}`);
    else{const r=await oneriKarar(env,{id:d.oneri_id,karar:d.karar},bugun);if(r.status!==200){await geri();return r;}}
  }catch(e){await geri();throw e;}
  const ozet=taslakOzeti(t.tur,d);
  await env.DB.prepare("UPDATE asistan_taslak SET durum='onaylandi',sonuc=? WHERE id=?").bind(nowIso(),id).run();
  await notEkle(env,t.sohbet,`Diyar onay kartını onayladı ve kaydedildi: ${ozet}.`);
  return json({ok:true,ozet});
}
async function asistanVazgec(env,b){
  const id=Number(b.taslak_id),t=Number.isInteger(id)?await env.DB.prepare("SELECT * FROM asistan_taslak WHERE id=?").bind(id).first():null;
  if(!t)throw new Hata("Kart bulunamadı.");
  const r=await env.DB.prepare("UPDATE asistan_taslak SET durum='vazgecildi',sonuc=? WHERE id=? AND durum='bekliyor'").bind(nowIso(),id).run();
  if(!r.meta.changes)return json({error:"Bu kart için zaten karar verilmiş."},409);
  await notEkle(env,t.sohbet,`Diyar vazgeçti, kaydedilmedi: ${taslakOzeti(t.tur,JSON.parse(t.detay_json))}.`);
  return json({ok:true});
}
```

(d) Yönlendirmeler. `api()` içinde `if(p==="/api/gecmis"&&m==="GET"){` satırının hemen önüne:

```js
    if(p==="/api/asistan"&&m==="GET")return await asistanGecmis(env,url,bugun);
```

`const b=await govde(req);` satırının hemen altına:

```js
    if(p==="/api/asistan"&&m==="POST")return await asistanSor(env,b,bugun);
    if(p==="/api/asistan/onayla"&&m==="POST")return await asistanOnay(env,b,bugun,ctx);
    if(p==="/api/asistan/vazgec"&&m==="POST")return await asistanVazgec(env,b);
```

(e) Temizlik. `zamanli` içinde `if(cron==="0 5 * * *"){` bloğunun başına:

```js
    const eski=new Date(Date.now()-90*86400000).toISOString();
    await env.DB.batch([env.DB.prepare("DELETE FROM asistan_mesaj WHERE olusturma<?").bind(eski),env.DB.prepare("DELETE FROM asistan_taslak WHERE olusturma<?").bind(eski)]);
```

Not: `zamanli`, kurulum tamamlanmadıysa erken döner. Bu durumda temizlik yapılmaz. Kurulum bitmeden asistan da kullanılmayacağı için bu sorun değildir.

- [ ] **Adım 6: Testleri çalıştır**

Çalıştır: `npm test`, ardından `cp src/worker.js $SP/w.js && bash $SP/calistir.sh $SP/w.js`
Beklenen: Birim testleri 63/63 geçer ve duman testi `Duman testi GEÇTİ` yazar. `npx wrangler deploy --dry-run` (ya da `node node_modules/wrangler/bin/wrangler.js deploy --dry-run --outdir $SP/dist`) paketlemenin SDK ile hatasız olduğunu gösterir.

- [ ] **Adım 7: Commit**

```bash
git add package.json package-lock.json migrations/0006_asistan.sql src/worker.js scripts/duman.mjs
git commit -m "Diogenes asistan: SDK, tablolar, soru/gecmis/onay/vazgec uclari, araclar ve temizlik

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Sohbet ekranı

**Dosyalar:**
- Değiştir: `diogenes/app/public/app.js`
- Değiştir: `diogenes/app/public/index.html` (CSS)
- Değiştir: `diogenes/app/public/sw.js` (önbellek v5)

**Arayüzler:**
- Kullanır: Task 2'deki dört uç.
- Üretir: `sohbetAc()`.

- [ ] **Adım 1: Üst çubuk düğmesi**

`ust` tanımı şununla değiştirilir:

```js
const ust=()=>h("header",{class:"ust"},h("h1",{},sekme==="ayarlar"?"Ayarlar":"Diogenes"),
  h("div",{class:"ust-dugmeler"},
    sekme!=="ayarlar"&&h("button",{class:"ikon","aria-label":"Asistana sor",onclick:()=>sohbetAc()},"💬"),
    h("button",{class:"ikon","aria-label":sekme==="ayarlar"?"Ayarları kapat":"Ayarlar",onclick:()=>{sekme=sekme==="ayarlar"?"zarflar":"ayarlar";ciz();}},sekme==="ayarlar"?"✕":"⚙︎")));
```

- [ ] **Adım 2: Sohbet ekranı**

`piyasaEkrani` işlevinden hemen önce:

```js
const ORNEK_SORULAR=["Bu ay en çok nereye harcadım?","Altınım ve dövizim ne durumda?","Migros'a 450 lira yaz"];
function sohbetAc(){
  let sohbet=sakla.oku("sohbet")||"",bekliyor=false;
  const liste=h("div",{class:"mesajlar","aria-live":"polite"}),kalan=h("small",{class:"kalan"});
  const girdi=h("textarea",{rows:2,maxlength:1000,placeholder:"Sor ya da yaz: “Migros'a 450 lira yaz”","aria-label":"Mesaj"});
  const gonder=h("button",{class:"ana",type:"submit"},"Gönder");
  const kart=t=>h("div",{class:"tkart "+t.durum},h("span",{},t.ozet),
    t.durum==="bekliyor"?h("div",{class:"dugmeler"},
      h("button",{class:"ana",onclick:()=>karar(t.id,"onayla")},"Onayla"),h("button",{onclick:()=>karar(t.id,"vazgec")},"Vazgeç"))
      :h("small",{},{onaylandi:"✓ Kaydedildi",vazgecildi:"Vazgeçildi",isleniyor:"İşleniyor…"}[t.durum]||t.durum));
  const ciz2=g=>{
    const ogeler=g.mesajlar.map(m=>h("div",{class:"mesaj "+m.rol},m.metin));
    if(!ogeler.length)ogeler.push(h("div",{class:"ornekler"},h("p",{},"Bütçen, harcamaların, varlıkların ve piyasa hakkında sor. İşlemler için onay kartı çıkar; sen onaylamadan hiçbir şey kaydedilmez."),
      ORNEK_SORULAR.map(q=>h("button",{type:"button",onclick:()=>{girdi.value=q;gonderIs();}},q))));
    liste.replaceChildren(...ogeler,...g.taslaklar.map(kart));
    kalan.textContent=`Bugün ${g.kalan_soru} soru hakkın kaldı.`;
    liste.scrollTop=liste.scrollHeight;
  };
  const yenile=async()=>{try{ciz2(await api(`/api/asistan?sohbet=${encodeURIComponent(sohbet)}`));}catch(e){bildir(e.message,true);}};
  async function karar(id,k){
    try{const r=await api(`/api/asistan/${k}`,{method:"POST",govde:{taslak_id:id}});if(r.ozet)bildir("Kaydedildi.");}
    catch(e){bildir(e.message,true);}
    await yenile();
  }
  async function gonderIs(){
    const m=girdi.value.trim();if(!m||bekliyor)return;
    bekliyor=true;gonder.disabled=girdi.disabled=true;gonder.textContent="Düşünüyor…";
    liste.append(h("div",{class:"mesaj user"},m));liste.scrollTop=liste.scrollHeight;
    try{const r=await api("/api/asistan",{method:"POST",govde:{sohbet:sohbet||undefined,mesaj:m}});sohbet=r.sohbet;sakla.yaz("sohbet",sohbet);girdi.value="";}
    catch(e){bildir(e.message,true);}
    finally{bekliyor=false;gonder.disabled=girdi.disabled=false;gonder.textContent="Gönder";}
    await yenile();
  }
  girdi.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();gonderIs();}});
  const arka=h("div",{class:"sohbet",role:"dialog","aria-label":"Asistan"},
    h("header",{class:"ust"},h("h1",{},"Diogenes'e sor"),h("div",{class:"ust-dugmeler"},
      h("button",{class:"ikon","aria-label":"Yeni sohbet",onclick:()=>{sohbet="";sakla.yaz("sohbet","");yenile();}},"＋"),
      h("button",{class:"ikon","aria-label":"Kapat",onclick:()=>{arka.remove();yukle();}},"✕"))),
    liste,h("form",{class:"yaz",onsubmit:e=>{e.preventDefault();gonderIs();}},girdi,gonder),kalan);
  document.body.append(arka);girdi.focus();yenile();
}
```

- [ ] **Adım 3: CSS ve service worker**

`index.html` stil bloğunun sonuna:

```css
.ust-dugmeler{display:flex;gap:4px}
.sohbet{position:fixed;inset:0;z-index:50;background:var(--zemin,#0b0f17);display:flex;flex-direction:column;max-width:640px;margin:0 auto}
.sohbet .mesajlar{flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:8px}
.mesaj{max-width:85%;padding:8px 12px;border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.4}
.mesaj.user{align-self:flex-end;background:#1d4ed8;color:#fff}.mesaj.assistant{align-self:flex-start;background:var(--kart);border:1px solid var(--cizgi)}
.mesaj.not{align-self:center;font-size:12px;color:var(--soluk);background:none;padding:2px}
.tkart{align-self:flex-start;background:var(--kart2);border:1px solid var(--cizgi);border-radius:12px;padding:10px;max-width:90%}.tkart.bekliyor{border-color:#f59e0b}.tkart small{display:block;color:var(--soluk);margin-top:4px}
.ornekler{display:flex;flex-direction:column;gap:6px}.ornekler p{color:var(--soluk);font-size:14px}.ornekler button{text-align:left}
.sohbet form.yaz{display:flex;gap:8px;padding:8px 16px}.sohbet form.yaz textarea{flex:1;resize:none;min-width:0}
.sohbet .kalan{display:block;text-align:center;color:var(--soluk);padding:0 16px 10px}
```

`sw.js` içinde `const C="diogenes-v4";` → `const C="diogenes-v5";`.

- [ ] **Adım 4: Tarayıcıda doğrula**

1. Duman verisiyle yerel sunucuyu aç. Bunun için önce `.dev.vars` ile duman testini çalıştır, sonra sunucuyu `--var AUTH_PASSWORD:yerel-arayuz-testi` ile yeniden başlat.
2. Örnek bir taslağı `d1` ile yaz: sohbet `"tarayici-sohbet"`, durum `bekliyor`.
3. Tarayıcıda `localStorage.sohbet="tarayici-sohbet"` ayarla ve sayfayı yenile.
4. Şunları kontrol et:
   - (a) 💬 düğmesi sohbeti açıyor ve ✕ kapatıyor.
   - (b) Taslak kartında Onayla'ya basınca "✓ Kaydedildi" yazıyor ve not satırı görünüyor.
   - (c) "Gönder" anahtarsız olduğu için "Asistanın Claude bağlantısı henüz kurulmadı." bildirimi veriyor ve ekran kilitli kalmıyor.
   - (d) "＋" ile boş sohbete geçince örnek sorular görünüyor.
   - (e) 375 px genişlikte taşma yok.
   - (f) Konsolda uygulama hatası yok.

Beklenen: a–f'nin hepsi sağlanır.

- [ ] **Adım 5: Commit**

```bash
git add public/app.js public/index.html public/sw.js
git commit -m "Diogenes asistan: sohbet ekrani ve onay kartlari

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Yayın (Diyar'ın onayıyla)

- [ ] **Adım 1:** `node node_modules/wrangler/bin/wrangler.js d1 migrations apply diogenes --remote` → `0006_asistan.sql` ✅.
- [ ] **Adım 2:** Diyar anahtarı kendisi girer. `diogenes/app` klasöründe: `npx wrangler secret put ANTHROPIC_API_KEY`.
- [ ] **Adım 3:** `npm run deploy`. Oturum olmadan `curl https://diogenes.diyarross.com/api/asistan` → 401.
- [ ] **Adım 4:** Diyar uygulamada üç örnek soruyu sorar. Bir taslak kartını onaylayınca harcama Geçmiş'te görünmeli.
- [ ] **Adım 5:** Spec'e §12 eklenir, commit edilir ve push edilir.
