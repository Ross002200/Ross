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
  assert.deepEqual(c.istekler[1].messages.at(-1),{role:"user",content:[{type:"tool_result",tool_use_id:"t1",content:'{"toplam":"750 ₺"}',cache_control:{type:"ephemeral"}}]});
  assert.deepEqual(r.yeni[1],{role:"user",content:[{type:"tool_result",tool_use_id:"t1",content:'{"toplam":"750 ₺"}'}]},"saklanan sonuçta önbellek işareti yok");
  assert.equal(c.istekler[0].model,"claude-opus-5-5");assert.deepEqual(c.istekler[0].output_config,{effort:"low"});
  assert.equal(c.istekler[0].fallbacks,"default");assert.deepEqual(c.istekler[0].betas,["server-side-fallback-2026-07-01"]);
  assert.equal(c.istekler[0].tool_choice,undefined);
  assert.deepEqual(r.kullanim,{girdi:2000,cikti:40});
});

test("asistanDongusu: araç hatası is_error olur; tur sınırında tool_choice none; red", async () => {
  const c=sahte([{stop_reason:"tool_use",content:[{type:"tool_use",id:"a",name:"karne",input:{}},{type:"tool_use",id:"b",name:"varliklar",input:{}}],usage:u},metin("Tamam.")]);
  const r=await A.asistanDongusu({client:c,gecmis:soru,calistir:async ad=>{if(ad==="karne")throw new Error("Ay geçersiz.");return "{}";}});
  assert.deepEqual(c.istekler[1].messages.at(-1).content,[{type:"tool_result",tool_use_id:"a",content:"Ay geçersiz.",is_error:true},{type:"tool_result",tool_use_id:"b",content:"{}",cache_control:{type:"ephemeral"}}]);
  assert.equal(r.cevap,"Tamam.");
  const hep=sahte((p,n)=>p.tool_choice?metin("Eldeki bilgiyle: …"):arac("x"+n,"piyasa",{}));
  const s=await A.asistanDongusu({client:hep,gecmis:soru,calistir:async()=>"{}",maxTur:2});
  assert.equal(hep.istekler.length,3);assert.deepEqual(hep.istekler[2].tool_choice,{type:"none"});assert.equal(s.cevap,"Eldeki bilgiyle: …");
  const red=await A.asistanDongusu({client:sahte([{stop_reason:"refusal",content:[],usage:u}]),gecmis:soru,calistir:async()=>"{}"});
  assert.equal(red.durum,"red");assert.match(red.cevap,/cevap veremiyorum/);
  await assert.rejects(A.asistanDongusu({client:sahte([new Error("ağ")]),gecmis:soru,calistir:async()=>"{}"}),/ağ/);
});

test("İnceleme: araç çağrısı ortasında kesilen cevap geçmişi bozmaz", async () => {
  const c=sahte([{stop_reason:"max_tokens",content:[{type:"thinking",thinking:"",signature:"s"},{type:"tool_use",id:"k1",name:"karne",input:{}}],usage:u}]);
  const r=await A.asistanDongusu({client:c,gecmis:soru,calistir:async()=>"{}"});
  assert.match(r.cevap,/uzadı/);
  assert.deepEqual(r.yeni.at(-1),{role:"user",content:[{type:"tool_result",tool_use_id:"k1",content:"Cevap yarıda kesildi.",is_error:true}]},"her tool_use'un sonucu var");
  let p=0;const dur=sahte(()=>(++p,{stop_reason:"pause_turn",content:[{type:"text",text:"…"}],usage:u}));
  await A.asistanDongusu({client:dur,gecmis:soru,calistir:async()=>"{}",maxTur:2}).catch(()=>{});
  assert.ok(p<=5,"pause_turn sınırsız dönmez (en çok maxTur+3 istek): "+p);
});
test("İnceleme: son mesaj önbelleğe işaretlenir, saklanan geçmiş değişmez; sohbet boyutu sınırı", async () => {
  const gecmis=JSON.parse(JSON.stringify(soru));const c=sahte([metin("Tamam.")]);
  await A.asistanDongusu({client:c,gecmis,calistir:async()=>"{}"});
  assert.deepEqual(c.istekler[0].messages.at(-1).content.at(-1).cache_control,{type:"ephemeral"});
  assert.equal(gecmis[0].content[0].cache_control,undefined,"geçmiş nesnesi değiştirilmez");
  assert.equal(A.sohbetDolu([{icerik_json:"x".repeat(A.SOHBET_BOYUT)}]),true);
  assert.equal(A.sohbetDolu([{icerik_json:"x".repeat(1000)}]),false);
});
