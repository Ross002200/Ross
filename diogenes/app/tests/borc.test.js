import {test} from "node:test";
import assert from "node:assert/strict";
import {kalanVar,taksitTutari,taksitOnerileri,borcAydaSayilir,otomatikAylik,taksitEslesme} from "../src/borc.js";

// Uydurma borçlar (depo herkese açık).
const B=(id,o)=>({id,ad:`Borç${id}`,kalan_kurus:300000,aylik_kurus:100000,kalan_taksit:3,gun:5,zarf_id:9,...o});

test("kalanVar ve taksitTutari", () => {
  assert.equal(kalanVar(B(1)),true);
  assert.equal(kalanVar(B(1,{kalan_taksit:0})),false);
  assert.equal(kalanVar(B(1,{kalan_taksit:null})),true);
  assert.equal(kalanVar(B(1,{kalan_taksit:null,kalan_kurus:0})),false);
  assert.equal(taksitTutari(B(1,{kalan_kurus:40000})),40000);
  assert.equal(taksitTutari(B(1)),100000);
});

test("taksitOnerileri: gün, başlangıç, boş gün, biten borç, tekillik, ödenmiş", () => {
  const borclar=[B(1),B(2,{gun:null}),B(3,{kalan_taksit:0}),B(4,{gun:20}),B(5,{gun:31,kalan_kurus:50000,kalan_taksit:1})];
  const o=taksitOnerileri("2026-02-28",{borclar,mevcut:new Set(),odenmis:new Set(),baslangic:"2026-01-01"});
  assert.deepEqual(o.map(x=>x.anahtar),["taksit:1:2026-02","taksit:4:2026-02","taksit:5:2026-02"]);
  assert.deepEqual(o[0].detay,{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:2});
  assert.equal(o[2].detay.tarih,"2026-02-28","31 → ayın son günü");
  assert.equal(o[2].detay.tutar,50000,"son taksit kısmi");
  assert.equal(taksitOnerileri("2026-02-04",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set()}).length,0,"gün gelmedi");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set(),baslangic:"2026-02-06"}).length,0,"başlangıçtan önce");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(["taksit:1:2026-02"]),odenmis:new Set()}).length,0);
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1)],mevcut:new Set(),odenmis:new Set(["taksit:1:2026-02"])}).length,0,"Dazai ile ödenmiş");
  assert.equal(taksitOnerileri("2026-02-10",{borclar:[B(1,{kalan_taksit:null})],mevcut:new Set(),odenmis:new Set()})[0].detay.kalan_taksit_sonra,null);
});

test("otomatikAylik: son taksit ay içinde ödenirse o ay sayılır, sonraki ay sayılmaz", () => {
  const abonelikler=[{id:1,tutar_kurus:5000,zarf_id:9,aktif:1},{id:2,tutar_kurus:7000,zarf_id:9,aktif:0},{id:3,tutar_kurus:9000,zarf_id:8,aktif:1}];
  const bitmis=B(1,{kalan_kurus:0,kalan_taksit:0});
  const surer=B(2,{aylik_kurus:20000});
  const baska=B(3,{zarf_id:8});
  const odenmis=new Map([["taksit:1:2026-02",100000]]);
  assert.equal(otomatikAylik(9,"2026-02",{borclar:[bitmis,surer,baska],abonelikler,odenmis}),100000+20000+5000);
  assert.equal(otomatikAylik(9,"2026-03",{borclar:[bitmis,surer,baska],abonelikler,odenmis}),20000+5000);
  assert.equal(otomatikAylik(7,"2026-02",{borclar:[surer],abonelikler,odenmis}),0);
  assert.equal(borcAydaSayilir(bitmis,"2026-02",odenmis),true);
  assert.equal(borcAydaSayilir(bitmis,"2026-03",odenmis),false);
});

test("otomatikAylik: ödenen ay ödenen tutarla sayılır (kalan aylığın katı değilse ve kısmi son taksit)", () => {
  // kalan 1.500, aylık 1.000: 1.000 ödendi, kalan 500 → o ay zarf 1.000 kalmalı, sonraki ay 500.
  const k=B(1,{kalan_kurus:50000,aylik_kurus:100000,kalan_taksit:null});
  const od=new Map([["taksit:1:2026-02",100000]]);
  assert.equal(otomatikAylik(9,"2026-02",{borclar:[k],odenmis:od}),100000);
  assert.equal(otomatikAylik(9,"2026-03",{borclar:[k],odenmis:od}),50000);
  // kısmi son taksit: 500 ödendi, kalan 0 → o ay 500 (aylık 1.000 değil).
  const son=B(2,{kalan_kurus:0,aylik_kurus:100000,kalan_taksit:0});
  assert.equal(otomatikAylik(9,"2026-02",{borclar:[son],odenmis:new Map([["taksit:2:2026-02",50000]])}),50000);
});

test("taksitEslesme: ad, etiket, aynı tutarlı iki borç, bekleyen öneri", () => {
  const borclar=[B(1,{ad:"Koltuk"}),B(2,{ad:"Masa"}),B(3,{ad:"Lamba",aylik_kurus:50000})];
  const bekleyen=[{id:77,detay:{borc_id:1}}];
  assert.deepEqual(taksitEslesme({aciklama:"koltuk taksidi",etiket:"",tutar_kurus:100000},{borclar,bekleyen}),{borc:borclar[0],oneri_id:77});
  assert.equal(taksitEslesme({aciklama:"taksit",etiket:"taksit",tutar_kurus:100000},{borclar,bekleyen}),null,"iki borç aynı tutar");
  assert.deepEqual(taksitEslesme({aciklama:"ödeme",etiket:"taksit",tutar_kurus:50000},{borclar,bekleyen}),{borc:borclar[2],oneri_id:null});
  assert.equal(taksitEslesme({aciklama:"koltuk",etiket:"",tutar_kurus:99},{borclar,bekleyen}),null,"tutar tutmuyor");
  assert.equal(taksitEslesme({aciklama:"market",etiket:"market",tutar_kurus:100000},{borclar,bekleyen}),null);
});

import {listeDogrula,uygulaSql,oneriGorunum,tl} from "../src/core.js";

test("listeDogrula: borç günü ve zarfı, otomatik zarf", () => {
  const [b]=listeDogrula("borclar",[{ad:"X",kalan:"300",aylik:"100",kalan_taksit:"3",gun:"5",zarf_id:"9"}]);
  assert.equal(b.gun,5);assert.equal(b.zarf_id,9);
  const [b2]=listeDogrula("borclar",[{ad:"X",kalan:"300",aylik:"100",gun:"",zarf_id:null}]);
  assert.equal(b2.gun,null);assert.equal(b2.zarf_id,null);
  assert.throws(()=>listeDogrula("borclar",[{ad:"X",kalan:"300",gun:"32"}]),/Gün 1 ile 31/);
  const [z]=listeDogrula("zarflar",[{ad:"Borç",aylik:"",otomatik:true}]);
  assert.equal(z.otomatik,1);assert.equal(z.aylik_kurus,0);
  const [z2]=listeDogrula("zarflar",[{ad:"Yemek",aylik:"100"}]);
  assert.equal(z2.otomatik,0);
});

test("uygulaSql taksit: harcama, kalan ve taksit; zarfsız; reddet; silinmiş borç", () => {
  const oneri={id:5,tur:"taksit",detay:{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:2}};
  const ctx={aktifZarf:new Set([9]),borclar:[B(1)],simdi:"t",bugun:"2026-02-06"};
  const {ifadeler}=uygulaSql(oneri,"onayla",null,ctx);
  assert.deepEqual(ifadeler[0],["INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING","taksit:1:2026-02",100000,"Borç1 taksidi",9,"2026-02-05"]);
  assert.deepEqual(ifadeler[1],[BORC_DUS,100000,1]);
  assert.match(ifadeler.at(-1)[0],/UPDATE oneriler SET durum/);
  assert.equal(uygulaSql(oneri,"onayla",null,{...ctx,aktifZarf:new Set()}).ifadeler[0][4],null,"zarf yoksa Atanmamış");
  assert.equal(uygulaSql(oneri,"reddet",null,ctx).ifadeler.length,1,"reddet yalnız öneriyi kapatır");
  assert.match(uygulaSql(oneri,"onayla",null,{...ctx,borclar:[]}).eskidi,/Borç artık yok/);
});

test("oneriGorunum taksit kartı", () => {
  const o={id:5,tur:"taksit",detay:{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05",kalan_taksit_sonra:0}};
  const g=oneriGorunum(o,{durum:()=>({zarflar:[]}),zarfAd:new Map([[9,"Borçlar"]]),merdiven:[],mctx:{}});
  assert.equal(g.baslik,`Borç1 taksidi ${tl(100000)} ödendi mi?`);
  assert.match(g.aciklama,/Borçlar zarfından düşerim; bu son taksit\./);
  assert.deepEqual(g.satirlar,[{zarf_id:9,ad:"Borçlar",tutar:100000}]);
  const g2=oneriGorunum({...o,detay:{...o.detay,zarf_id:null,kalan_taksit_sonra:2}},{durum:()=>({zarflar:[]}),zarfAd:new Map(),merdiven:[],mctx:{}});
  assert.match(g2.aciklama,/Atanmamış zarfından düşerim; 2 taksit kalır\./);
});

// Ertelenen küçükler (2026-12-04): gerçek migrasyonla bellekte SQLite.
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {BORC_DUS,taksitGeriAlSql} from "../src/borc.js";
function vt(){
  const db=new DatabaseSync(":memory:");
  for(const f of fs.readdirSync(new URL("../migrations/",import.meta.url)).sort())db.exec(fs.readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  db.exec("INSERT INTO borclar(id,ad,kalan_kurus,aylik_kurus,kalan_taksit,gun,zarf_id) VALUES(1,'Borç1',300000,100000,3,5,9)");
  db.exec("INSERT INTO oneriler(id,tur,anahtar,detay_json,durum,olusturma) VALUES(5,'taksit','taksit:1:2026-02','{}','onaylandi','t')");
  return db;
}
const parti=(db,xs)=>{db.exec("BEGIN");for(const [s,...p] of xs)db.prepare(s).run(...p);db.exec("COMMIT");};
const borc=db=>({...db.prepare("SELECT kalan_kurus k,kalan_taksit t FROM borclar").get()});
const ode=["INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING","taksit:1:2026-02",100000,"Borç1 taksidi",9,"2026-02-05"];

test("taksit: kart ve Dazai aynı anda işlerse borç bir kez düşer", () => {
  const db=vt();
  parti(db,[ode,[BORC_DUS,100000,1]]);parti(db,[ode,[BORC_DUS,100000,1]]);
  assert.deepEqual(borc(db),{k:200000,t:2});
  assert.equal(uygulaSql({id:5,tur:"taksit",detay:{borc_id:1,ad:"Borç1",tutar:100000,zarf_id:9,tarih:"2026-02-05"}},"onayla",null,{aktifZarf:new Set([9]),borclar:[B(1)],simdi:"t",bugun:"2026-02-06"}).ifadeler[1][0],BORC_DUS,"kart da aynı ifadeyi kullanır");
});

test("taksitGeriAlSql: silinen taksit borcu geri artırır, kart yeniden açılabilir, iki kez silmek iki kez artırmaz", () => {
  const db=vt();parti(db,[ode,[BORC_DUS,100000,1]]);
  db.exec("INSERT INTO taksit_istek VALUES('dz-1','taksit:1:2026-02','2026-02-05')");
  const h={...db.prepare("SELECT id,istek_id,tutar_kurus FROM harcamalar").get()};
  parti(db,taksitGeriAlSql(h));parti(db,taksitGeriAlSql(h));
  assert.deepEqual(borc(db),{k:300000,t:3});
  assert.equal(db.prepare("SELECT count(*) n FROM harcamalar").get().n,0);
  assert.equal(db.prepare("SELECT count(*) n FROM taksit_istek").get().n,0);
  assert.equal(db.prepare("SELECT anahtar FROM oneriler").get().anahtar,"taksit:1:2026-02:silindi:5");
  assert.equal(taksitGeriAlSql({id:3,istek_id:"el-1",tutar_kurus:5}),null,"taksit değilse null");
});

test("taksitGeriAlSql: kalan_taksit boş borçta boş kalır", () => {
  const db=vt();db.exec("UPDATE borclar SET kalan_taksit=NULL");parti(db,[ode,[BORC_DUS,100000,1]]);
  parti(db,taksitGeriAlSql({...db.prepare("SELECT id,istek_id,tutar_kurus FROM harcamalar").get()}));
  assert.deepEqual(borc(db),{k:300000,t:null});
});
