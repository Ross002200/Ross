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
  assert.equal(aylikPlanDogrula(P({ay:"2026-12"}),"2026-12-31").ay,"2026-12");
  assert.equal(aylikPlanDogrula(P({ay:"2027-01"}),"2026-12-31").ay,"2027-01","yıl dönümü");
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
  ret(P({hisseler:[...P().hisseler.slice(0,9),{kod:"AAAAA",agirlik:5}]}),BUGUN);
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
// Uydurma mevcut paylar: ikisi geçici "tl", biri sürecek (gram altın), biri çıkacak hisse (bekleyenli).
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
  assert.deepEqual(k.satirlar[0],{ad:"Mevduat",eski:40,yeni:72.48,tl:null});
  assert.deepEqual(k.satirlar[3],{ad:"AAAAA",eski:null,yeni:2.5,tl:null});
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
  const P2=aylikPlanDogrula(P({ust:{fon:100,mevduat:0},fon_ici:{tl_hisse:40,tl_faiz:0,kiymetli_maden:40,yabanci_hisse:20}}),BUGUN),Y2=aylikPaylar(P2);
  assert.equal(Y2.some(x=>x.tur==="mevduat"),false);
  const db2=vt(ESKI);parti(db2,planKaydetSql(P2,"t1"));
  assert.equal(planKarsilastir(P2,ESKI,[]).hedef,"Gram altın");
  parti(db2,aylikUygulaSql("2027-01",ESKI,Y2,"t2"));
  const r2=paylarOku(db2);
  assert.equal(r2.find(x=>x.tur==="altin_gram").bekleyen_kurus,700+100+340);
  assert.equal(r2.reduce((t,x)=>t+x.bekleyen_kurus,0),1140);
});

test("aylikUygulaSql: arada eklenen pay toplamı bozarsa bütün parti geri alınır; ikinci uygulamada son ifade 0 satır değiştirir", () => {
  const db=vt(ESKI);parti(db,planKaydetSql(PL,"t1"));
  db.exec("INSERT INTO yatirim_pay(id,ad,tur,kod,oran,bekleyen_kurus,sira) VALUES(6,'Arada','tl','',5,0,6)");
  const once=paylarOku(db);
  assert.throws(()=>parti(db,aylikUygulaSql("2027-01",ESKI,YENI,"t2")),/NOT NULL/);
  assert.deepEqual(paylarOku(db),once,"hiçbir şey yazılmadı");
  assert.equal(db.prepare("SELECT durum FROM aylik_plan").get().durum,"bekliyor");
  const db2=vt(ESKI);parti(db2,planKaydetSql(PL,"t1"));
  parti(db2,aylikUygulaSql("2027-01",ESKI,YENI,"t2"));
  const st=aylikUygulaSql("2027-01",paylarOku(db2),YENI,"t3"),son=st.at(-1);
  db2.exec("BEGIN");for(const [s,...p] of st.slice(0,-1))db2.prepare(s).run(...p);
  assert.equal(db2.prepare(son[0]).run(...son.slice(1)).changes,0);db2.exec("COMMIT");
});

test("planKarsilastir: aylık tutar verilince satırlarda TL, toplam tutara eşit; verilmezse null", () => {
  const k=planKarsilastir(PL,ESKI,[],1000000);
  assert.ok(k.satirlar[0].tl>=724800,"en büyük pay kuruş artığını alır");
  assert.equal(k.satirlar.reduce((t,s)=>t+s.tl,0),1000000);
  assert.equal(planKarsilastir(PL,ESKI,[]).satirlar[0].tl,null);
});
