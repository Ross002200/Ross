import {test} from "node:test";
import assert from "node:assert/strict";
import * as V from "../src/varlik.js";
import {listeDogrula,ondalikOku,isaretliOku} from "../src/core.js";

const yakin=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} ≈ ${b}`);

test("listeDogrula varliklar: miktar biçimi, ondalık sınırı, kod normalleştirme, mevduat alanları", () => {
  const r=listeDogrula("varliklar",[
    {tur:"altin_gram",ad:"Gram",miktar:"5,25"},
    {tur:"fon",ad:"TTE",kod:"tte",miktar:"1250"},
    {tur:"doviz",ad:"Dolar",kod:"usd",miktar:"200"},
    {tur:"hisse",ad:"THY",kod:"BIST:thyao",miktar:"10"},
    {tur:"mevduat",ad:"Vadeli",miktar:"20.000",faiz:"45,5",vade_bitis:"2026-12-31",alis_tarihi:"2026-11-01",maliyet:"20.000"},
    {tur:"tl",ad:"Cüzdan",kod:"x",miktar:"1500",faiz:"40"},
  ]);
  assert.deepEqual(r.map(x=>[x.tur,x.kod,x.miktar]),[["altin_gram","GRAM",5.25],["fon","FON:TTE",1250],["doviz","USDTRY",200],["hisse","BIST:THYAO",10],["mevduat","",20000],["tl","",1500]]);
  assert.deepEqual([r[4].faiz_yillik,r[4].vade_bitis,r[4].alis_tarihi,r[4].maliyet_kurus],[45.5,"2026-12-31","2026-11-01",2000000]);
  assert.deepEqual([r[5].faiz_yillik,r[5].vade_bitis,r[5].maliyet_kurus,r[5].sira],[null,null,null,6],"mevduat dışında faiz yok");
  assert.throws(()=>listeDogrula("varliklar",[{tur:"altin_gram",ad:"G",miktar:"0,1234"}]),/en çok 3 ondalık/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"fon",ad:"F",kod:"",miktar:"1"}]),/Fon\/hisse kodu/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"doviz",ad:"D",kod:"GBP",miktar:"1"}]),/USD ya da EUR/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"tl",ad:"T",miktar:"0"}]),/0'dan büyük/);
  assert.throws(()=>listeDogrula("varliklar",[{tur:"kripto",ad:"K",miktar:"1"}]),/Varlık türü/);
  assert.equal(ondalikOku("45,5"),45.5);assert.ok(Number.isNaN(ondalikOku("")));
});

test("listeDogrula politika: tür, sınıf, sınırlar", () => {
  assert.deepEqual(listeDogrula("politika",[{tur:"sinif",hedef:"altin",alt:"20",ust:"40"},{tur:"tek",ust:"30"},{tur:"acil",alt:"3"},{tur:"sinif",hedef:"doviz",alt:"",ust:"25"}])
    .map(({id,...x})=>x),[{tur:"sinif",hedef:"altin",alt:20,ust:40},{tur:"tek",hedef:"",alt:null,ust:30},{tur:"acil",hedef:"",alt:3,ust:null},{tur:"sinif",hedef:"doviz",alt:0,ust:25}]);
  assert.throws(()=>listeDogrula("politika",[{tur:"sinif",hedef:"altin",alt:"50",ust:"40"}]),/alt sınır üst sınırdan büyük/);
  assert.throws(()=>listeDogrula("politika",[{tur:"acil",alt:"30"}]),/0 ile 24/);
  assert.throws(()=>listeDogrula("politika",[{tur:"tek",ust:""}]),/üst sınır/);
  assert.throws(()=>listeDogrula("politika",[{tur:"sinif",hedef:"kripto",ust:"10"}]),/Sınıf/);
});

const fiyatlar={GRAM:{deger:3000,gun:"2026-11-27"},USDTRY:{deger:42.5,gun:"2026-11-25"}};
const tufe=[{ay:"2026-05",deger:100},{ay:"2026-10",deger:110}];
const varliklar=[
  {id:1,tur:"tl",ad:"Cüzdan",kod:"",miktar:1500},
  {id:2,tur:"mevduat",ad:"Vadeli",kod:"",miktar:20000,faiz_yillik:45},
  {id:3,tur:"altin_gram",ad:"Gram",kod:"GRAM",miktar:5,maliyet_kurus:1200000,alis_tarihi:"2026-05-10"},
  {id:4,tur:"doviz",ad:"Dolar",kod:"USDTRY",miktar:200},
  {id:5,tur:"fon",ad:"TTE",kod:"FON:TTE",miktar:1000},
];

test("degerle: TL değeri, fiyat yok, eski fiyat, sınıflar, nominal ve reel kâr", () => {
  const d=V.degerle(varliklar,fiyatlar,"2026-11-30",tufe);
  assert.deepEqual(d.satirlar.map(s=>[s.ad,s.deger,s.durum,s.sinif,s.birim]),[
    ["Cüzdan",150000,"ok","tl","₺"],["Vadeli",2000000,"ok","tl","₺"],["Gram",1500000,"ok","altin","gr"],["Dolar",850000,"eski","doviz","$"],["TTE",null,"fiyat_yok","fon_hisse","adet"]]);
  assert.equal(d.toplam,4500000);assert.equal(d.eksikFiyat,true);
  assert.equal(d.siniflar.tl.tutar,2150000);yakin(d.siniflar.altin.oran,1/3);assert.equal(d.siniflar.fon_hisse.tutar,0);
  const g=d.satirlar[2];assert.equal(g.kar,300000);yakin(g.karOran,0.25);yakin(g.reelOran,1.25/1.1-1);
  assert.equal(d.satirlar[0].kar,null);assert.equal(d.satirlar[0].reelOran,null);
  assert.equal(V.degerle([{...varliklar[2],alis_tarihi:"2026-11-02"}],fiyatlar,"2026-11-30",tufe).satirlar[0].reelOran,null,"TÜFE alış ayından önce bitiyorsa reel yok");
  assert.deepEqual(V.degerle([],{}, "2026-11-30",[]).siniflar.tl,{tutar:0,oran:null});
});

test("politikaKontrol: bant, tek varlık, acil fon, veri yok, yönlendiren kelime yok", () => {
  const d=V.degerle(varliklar,{...fiyatlar,"FON:TTE":{deger:1.5,gun:"2026-11-27"}},"2026-11-30",tufe);
  assert.equal(d.toplam,4650000);
  const k=V.politikaKontrol(d,[{tur:"sinif",hedef:"altin",alt:20,ust:30},{tur:"sinif",hedef:"tl",alt:40,ust:60},{tur:"tek",ust:40},{tur:"acil",alt:3}],600000);
  assert.deepEqual(k.map(x=>x.durum),["disinda","uyuyor","disinda","uyuyor"]);
  assert.equal(k[0].aciklama,"Altın %32, senin bandın %20–%30.");
  assert.equal(k[2].aciklama,"Vadeli %43, senin sınırın %40.");
  assert.equal(k[3].aciklama,"TL ve mevduat 3,6 aylık gider; senin kuralın en az 3 ay.");
  const sinir={toplam:100,eksikFiyat:false,satirlar:[{ad:"A",deger:40},{ad:"B",deger:60}],siniflar:{tl:{tutar:60,oran:.6},altin:{tutar:40,oran:.4},doviz:{tutar:0,oran:0},fon_hisse:{tutar:0,oran:0}}};
  assert.equal(V.politikaKontrol(sinir,[{tur:"sinif",hedef:"altin",alt:20,ust:40}],0)[0].durum,"uyuyor","sınır dahil");
  assert.deepEqual(V.politikaKontrol(sinir,[{tur:"tek",ust:60}],0).map(x=>[x.durum,x.aciklama]),[["uyuyor","Hiçbir varlık %60 sınırını geçmiyor (en büyük: B %60)."]]);
  assert.equal(V.politikaKontrol(sinir,[{tur:"acil",alt:3}],0)[0].durum,"veri_yok");
  const eksik=V.degerle(varliklar,fiyatlar,"2026-11-30",tufe);
  assert.deepEqual(V.politikaKontrol(eksik,[{tur:"sinif",hedef:"altin",alt:0,ust:30},{tur:"acil",alt:3}],600000).map(x=>x.durum),["veri_yok","uyuyor"],"eksik fiyat oranları bozar; acil fon yalnız TL");
  assert.equal(V.politikaKontrol(V.degerle([],{},"2026-11-30",[]),[{tur:"tek",ust:30}],0)[0].durum,"veri_yok");
  for(const x of k)assert.doesNotMatch(x.aciklama,/(^|\s)(sat|al|azalt|artır|boz)(\s|$|[,.])/i);
});

test("projeksiyon, hedefIcinAylik, mevduatHesabi, tufeYillik", () => {
  assert.deepEqual(V.projeksiyon({baslangic:100000,aylik:10000,ay:12,getiriYillik:0,enflasyonYillik:0}),{nominal:220000,reel:220000,katki:220000});
  const b=V.projeksiyon({baslangic:0,aylik:100000,ay:12,getiriYillik:(1.01**12-1)*100,enflasyonYillik:10});
  assert.ok(Math.abs(b.nominal-1268250)<=2,String(b.nominal));assert.ok(Math.abs(b.reel-Math.round(b.nominal/1.1))<=1);
  assert.equal(V.projeksiyon({baslangic:0,aylik:1,ay:0}),null);assert.equal(V.projeksiyon({baslangic:0,aylik:1,ay:601}),null);
  assert.equal(V.hedefIcinAylik({hedef:1000000,baslangic:0,ay:10,getiriYillik:0}),100000);
  const a=V.hedefIcinAylik({hedef:5000000,baslangic:300000,ay:36,getiriYillik:30});
  const p=V.projeksiyon({baslangic:300000,aylik:a,ay:36,getiriYillik:30,enflasyonYillik:0});
  assert.ok(p.nominal>=5000000&&p.nominal-5000000<100,`${a} → ${p.nominal}`);
  assert.equal(V.hedefIcinAylik({hedef:1000000,baslangic:2000000,ay:10,getiriYillik:0}),0);
  const m=V.mevduatHesabi({anapara:10000000,faizYillik:45,gun:32,stopaj:15,tufeYillik:0.30});
  assert.deepEqual([m.brut,m.stopajTutar,m.net],[394521,59178,335343]);
  yakin(m.netYillik,335343/10000000*365/32);yakin(m.reelYillik,(1+m.netYillik)/1.3-1);
  const y=V.mevduatHesabi({anapara:10000000,faizYillik:45,gun:365,stopaj:15,tufeYillik:null});
  assert.deepEqual([y.brut,y.stopajTutar,y.net,y.reelYillik],[4500000,675000,3825000,null]);yakin(y.netYillik,0.3825);
  const t=Array.from({length:13},(_,i)=>({ay:`${i<3?2025:2026}-${String(i<3?i+10:i-2).padStart(2,"0")}`,deger:100+i*2.75}));
  yakin(V.tufeYillik(t),133/100-1);assert.equal(V.tufeYillik(t.slice(1)),null);assert.equal(V.tufeYillik([]),null);
});

test("İnceleme: noktalı miktar 1000 kat sessizce büyümez", () => {
  const m=(tur,miktar,kod)=>listeDogrula("varliklar",[{tur,ad:"x",miktar,kod}])[0].miktar;
  assert.equal(m("altin_gram","0.125"),0.125,"baştaki 0 binlik grubu olamaz");
  assert.equal(m("altin_gram","5.25"),5.25);
  assert.throws(()=>m("altin_gram","2.500"),/virgül/,"gramda nokta+3 hane belirsiz");
  assert.throws(()=>m("fon","12.345","TTE"),/virgül/);
  assert.equal(m("fon","12,345","TTE"),12.345);
  assert.equal(m("tl","20.000"),20000,"TL tutarında nokta binliktir");
  assert.equal(ondalikOku("0.125"),0.125);
});
test("İnceleme: en çok 20 farklı fon/hisse kodu (sabah fiyat gövdesi sınırı)", () => {
  const xs=n=>Array.from({length:n},(_,i)=>({tur:"fon",ad:"F"+i,kod:"F"+String(i).padStart(2,"0"),miktar:"1"}));
  assert.equal(listeDogrula("varliklar",xs(20)).length,20);
  assert.throws(()=>listeDogrula("varliklar",xs(21)),/En çok 20/);
  assert.equal(listeDogrula("varliklar",[...xs(20),{tur:"fon",ad:"tekrar",kod:"F00",miktar:"2"}]).length,21,"aynı kod tekrar sayılmaz");
});
test("İnceleme: hesap makinesi girdisi işaretli ve yüzde işaretli okunur, okunamazsa NaN", () => {
  assert.equal(isaretliOku("-5"),-5);assert.equal(isaretliOku("−2,5"),-2.5);assert.equal(isaretliOku("%30"),30);assert.equal(isaretliOku("30%"),30);
  assert.ok(Number.isNaN(isaretliOku("otuz")));assert.ok(Number.isNaN(isaretliOku("")));
});
