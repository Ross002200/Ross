import {test} from "node:test";
import assert from "node:assert/strict";
import {bol,planDurumu,yatirimOnerisi,payKontrol,alimSql,hatirlatma,payGorunum,yatirimKarnesi,fiyatSql} from "../src/yatirim.js";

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

// Gerçek migrasyonla bellekte SQLite: alım partisi tek işlem, korumalar SQL içinde.
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
function vt(biriken,bekleyenler){
  const db=new DatabaseSync(":memory:");
  for(const f of fs.readdirSync(new URL("../migrations/",import.meta.url)).sort())db.exec(fs.readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  db.exec(`INSERT INTO merdiven(id,sira,ad,biriken_kurus) VALUES(2,1,'Y',${biriken})`);
  bekleyenler.forEach((b,i)=>db.exec(`INSERT INTO yatirim_pay(id,ad,tur,kod,oran,bekleyen_kurus) VALUES(${i+1},'Pay${i+1}','altin_gram','GRAM',50,${b})`));
  return db;
}
const parti=(db,ifadeler)=>{db.exec("BEGIN");try{for(const [s,...p] of ifadeler)db.prepare(s).run(...p);db.exec("COMMIT");return true;}catch{db.exec("ROLLBACK");return false;}};
const G=o=>({istek:"i1",pay:{id:1,ad:"Pay1",tur:"altin_gram",kod:"GRAM"},basamakId:2,varlikId:null,tutar:100,miktar:0.2,ondalik:3,tarih:"2026-02-10",...o});
const bir=(db,s)=>({...db.prepare(s).get()});

test("alimSql: yeni varlık, tekrar, fazla ödeme", () => {
  const db=vt(500,[300,200]);
  assert.equal(parti(db,alimSql(G({tutar:350}))),true);
  assert.deepEqual(bir(db,"SELECT biriken_kurus b,alinan_kurus a FROM merdiven"),{b:200,a:300});
  assert.deepEqual(bir(db,"SELECT tur,ad,kod,miktar,maliyet_kurus m,alis_tarihi t FROM varliklar"),{tur:"altin_gram",ad:"Pay1",kod:"GRAM",miktar:0.2,m:350,t:"2026-02-10"});
  assert.equal(parti(db,alimSql(G({tutar:350}))),false,"aynı istek");
  assert.equal(bir(db,"SELECT count(*) n FROM varliklar").n,1);
});
test("alimSql: mevcut varlıkta ondalık kayması olmaz, boş maliyet boş kalır", () => {
  const db=vt(500,[300]);db.exec("INSERT INTO varliklar(id,tur,ad,kod,miktar) VALUES(7,'altin_gram','A','GRAM',0.1)");
  assert.equal(parti(db,alimSql(G({varlikId:7}))),true);
  assert.deepEqual(bir(db,"SELECT miktar,maliyet_kurus m FROM varliklar"),{miktar:0.3,m:null});
});
test("alimSql: havuz yetmez, bekleyen yok, silinen varlık/basamak/pay → hiçbir şey yazılmaz", () => {
  const iki=vt(100,[100,100]);
  assert.equal(parti(iki,alimSql(G())),true);
  assert.equal(parti(iki,alimSql(G({istek:"i2",pay:{...G().pay,id:2}}))),false);
  assert.deepEqual(bir(iki,"SELECT biriken_kurus b,alinan_kurus a FROM merdiven"),{b:0,a:100});
  assert.equal(parti(iki,alimSql(G({istek:"i3"}))),false,"bekleyen 0");
  assert.equal(bir(iki,"SELECT count(*) n FROM varliklar").n,1);
  const db=vt(500,[300]);
  assert.equal(parti(db,alimSql(G({varlikId:99}))),false,"silinen varlık");
  assert.equal(parti(db,alimSql(G({basamakId:99}))),false,"silinen basamak");
  assert.equal(parti(db,alimSql(G({pay:{...G().pay,id:99}}))),false,"silinen pay");
  assert.equal(parti(db,alimSql(G({pay:{...G().pay,id:99},basamakId:99}))),false);
  assert.deepEqual(bir(db,"SELECT biriken_kurus b,(SELECT count(*) FROM varliklar) v,(SELECT bekleyen_kurus FROM yatirim_pay) p FROM merdiven"),{b:500,v:0,p:300});
});
test("yatirim_pay kimliği yeniden kullanılmaz", () => {
  const db=vt(1,[0]);db.exec("DELETE FROM yatirim_pay;INSERT INTO yatirim_pay(ad,tur,oran) VALUES('x','tl',100)");
  assert.equal(bir(db,"SELECT id FROM yatirim_pay").id,2);
});

test("hatirlatma: 5'inden itibaren, yalnız lota yeten pay varsa, ayda bir; yönlendiren kelime yok", () => {
  assert.equal(hatirlatma("2026-02-04",["A"],new Set()),null);
  assert.equal(hatirlatma("2026-02-09",[],new Set()),null);
  const u=hatirlatma("2026-02-09",["A","B"],new Set());
  assert.deepEqual(u,{anahtar:"yatirim:2026-02",baslik:"Yatırım planım",metin:"Bekleyeni 1 lota yeten paylar: A, B."});
  assert.equal(hatirlatma("2026-02-09",["A","B","C","D"],new Set()).metin,"Bekleyeni 1 lota yeten paylar: A, B, C ve 1 pay daha.");
  assert.doesNotMatch(u.baslik+u.metin,/(al|sat|alın|satın|azalt|artır)/i);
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
  assert.deepEqual(ifadeler[2],["UPDATE oneriler SET anahtar=anahtar||':tamam:'||id WHERE id=?",5]);
  const red=uygulaSql(o,"reddet",null,ctx).ifadeler;
  assert.ok(!red.some(x=>/yatirim_pay/.test(x[0])),"reddet para yazmaz");
  assert.deepEqual(red[1],["UPDATE oneriler SET anahtar=? WHERE id=?","yatirim:2026-02:800",5],"güncel tutar susturulur");
  assert.ok(uygulaSql(o,"onayla",null,{...ctx,yatirim:{paylar:[],basamakId:2}}).eskidi);
  assert.ok(uygulaSql(o,"onayla",null,{...ctx,yatirim:{paylar,basamakId:9}}).eskidi);
  const g=oneriGorunum(o,{...ctx,zarfAd:new Map()});
  assert.match(g.baslik,/8 ₺ planına göre bölünsün mü/);
  assert.deepEqual(g.satirlar.map(s=>[s.ad,s.tutar]),[["Pay1",480],["Pay2",320]]);
});

test("alimDogrula: tl'de miktar tutardır, mevduatta varlık seçilmez, hatalar", () => {
  const b={istek_id:"i",tutar:"6",miktar:"1,5",tarih:"2026-02-10",varlik_id:7};
  assert.deepEqual(alimDogrula(b,P(1,100),"2026-02-10"),{istek:"i",tutar:600,komisyon:0,miktar:1.5,ondalik:6,tarih:"2026-02-10",varlikId:7});
  assert.equal(alimDogrula({...b,miktar:""},P(1,100,{tur:"tl",kod:""}),"2026-02-10").miktar,6);
  assert.equal(alimDogrula(b,P(1,100,{tur:"mevduat",kod:""}),"2026-02-10").varlikId,null);
  assert.throws(()=>alimDogrula({...b,tutar:"0"},P(1,100),"2026-02-10"));
  assert.throws(()=>alimDogrula({...b,miktar:""},P(1,100),"2026-02-10"),/Miktar/);
  assert.throws(()=>alimDogrula({...b,tarih:"2026-02-11"},P(1,100),"2026-02-10"));
  assert.throws(()=>alimDogrula({...b,istek_id:""},P(1,100),"2026-02-10"));
});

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

test("fiyatSql: yalnız son 10 gün ve durum ok; en yeni geçerli fiyat kazanır", () => {
  const db=vt(0,[]);
  db.exec(`INSERT INTO piyasa(gun,kod,grup,tip,ad,deger,durum) VALUES
    ('2026-02-01','BIST:AAAAA','h','h','A',100,'ok'),('2026-02-08','BIST:AAAAA','h','h','A',110,'ok'),('2026-02-09','BIST:AAAAA','h','h','A',999,'supheli'),
    ('2026-01-20','BIST:BBBBB','h','h','B',50,'ok'),('2026-02-09','GRAM','a','a','G',3000,'ok')`);
  const q=fiyatSql(["BIST:AAAAA","BIST:BBBBB","GRAM",""],"2026-01-30");
  const f=Object.fromEntries(db.prepare(q[0]).all(...q.slice(1)).map(x=>[x.kod,x.deger]));
  assert.deepEqual(f,{"BIST:AAAAA":110,"GRAM":3000},"eski ve şüpheli yok sayılır");
  assert.equal(fiyatSql([],"2026-01-30"),null);
});
