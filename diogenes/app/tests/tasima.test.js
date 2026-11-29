import {test} from "node:test";
import assert from "node:assert/strict";
import {aureliusKalemleri,tasimaOnizleme,tasimaSql} from "../src/tasima.js";
import {gunlukOneriler} from "../src/core.js";

// Uydurma kayıtlar: gerçek ad ve tutar yok (depo herkese açık).
const abon=(id,data)=>({id,kind:"subscription",day:"2026-01-05",data:{cycle:"monthly",active:true,currency:"TRY",rate:0,installments:0,bucket:"needs",category:"other",note:"",...data}});
const odeme=(sid,day)=>({id:`sub-${sid}-${day}`,kind:"ledger",day,data:{title:"x",amount:-1,category:"needs",tag:"",note:"",subscriptionId:sid}});
export const KAYITLAR=[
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
