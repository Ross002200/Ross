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
  const z={id:2,konan:600000,kalan:300000,harcanan:300000};
  assert.deepEqual(H.uyariKontrol(z,"2026-11-10",new Set()),[{anahtar:"hiz:2026-11:2",baslik:"Diogenes · harcama hızı",metin:"Bir zarfın hızı yüksek. Ayrıntı Diogenes'te."}]);
  assert.deepEqual(H.uyariKontrol(z,"2026-11-10",new Set(["hiz:2026-11:2"])),[]);
  assert.deepEqual(H.uyariKontrol(z,"2026-11-03",new Set()),[]);
  const biten={id:2,konan:600000,kalan:0,harcanan:600000};
  assert.deepEqual(H.uyariKontrol(biten,"2026-11-02",new Set(["hiz:2026-11:2"])).map(u=>u.anahtar),["bitti:2026-11:2"],"bitme ilk günlerde de gider");
  assert.deepEqual(H.uyariKontrol({...biten,kalan:-5},"2026-11-12",new Set(["bitti:2026-11:2"])),[],"bitti gönderildiyse hız uyarısına düşmez");
  assert.deepEqual(H.uyariKontrol({id:9,konan:0,kalan:0,harcanan:0},"2026-11-12",new Set()),[],"boş zarf uyarı vermez");
});

test("karneBildirimi: yalnız ayın 1'inde, önceki ay için, bir kez", () => {
  assert.deepEqual(H.karneBildirimi("2026-12-01",new Set()),{anahtar:"karne:2026-11",baslik:"Diogenes · karne",metin:"Kasım 2026 karnesi hazır. Ayrıntı Diogenes'te."});
  assert.equal(H.karneBildirimi("2026-12-01",new Set(["karne:2026-11"])),null);
  assert.equal(H.karneBildirimi("2026-12-02",new Set()),null);
});

test("İnceleme: henüz para konmamış zarfta (konan 0) uyarı gitmez, ayın asıl uyarısı harcanmaz", () => {
  assert.deepEqual(H.uyariKontrol({id:2,konan:0,kalan:-8500,harcanan:8500},"2026-11-02",new Set()),[]);
  assert.deepEqual(H.uyariKontrol({id:2,konan:0,kalan:-80000,harcanan:80000},"2026-11-10",new Set()),[]);
});
test("İnceleme: kapanmamış ayın ilk 6 gününde yıllık karşılık gösterilmez", () => {
  const xs=[1,2,3,4,5].map(i=>hc(`2026-11-0${i}`,1000,2,"Simit"));
  assert.equal(H.dokum(xs,"2026-11","2026-11-06").kucukler[0].yillik,null);
  assert.equal(H.dokum(xs,"2026-11","2026-11-07").kucukler[0].yillik,Math.round(5000*30/7*12));
});
