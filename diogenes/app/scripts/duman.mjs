// Uçtan uca duman testi: `npm run dev` açıkken temiz yerel veritabanına karşı çalışır.
import fs from "node:fs";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const APP=fileURLToPath(new URL("..",import.meta.url));
const d1=sql=>execFileSync(process.execPath,["node_modules/wrangler/bin/wrangler.js","d1","execute","diogenes","--local","--command",sql],{cwd:APP,stdio:"pipe"});
const TABAN=process.env.DIOGENES_TABAN||"http://127.0.0.1:8787";
const vars=Object.fromEntries(fs.readFileSync(new URL("../.dev.vars",import.meta.url),"utf8").split(/\r?\n/).filter(Boolean).map(l=>l.split(/=(.*)/s).slice(0,2)));
let cerez="";
async function istek(yol,{method="GET",govde}={}){
  const r=await fetch(TABAN+yol,{method,headers:{"Content-Type":"application/json",cookie:cerez},body:govde?JSON.stringify(govde):undefined});
  const sc=r.headers.get("set-cookie");if(sc)cerez=sc.split(";")[0];
  return {status:r.status,j:await r.json().catch(()=>({}))};
}
const tamam=async(yol,o)=>{const r=await istek(yol,o);assert.ok(r.status<300,`${yol} → ${r.status} ${JSON.stringify(r.j)}`);return r.j;};
const zarf=(d,ad)=>d.durum.zarflar.find(z=>z.ad===ad);

assert.equal((await istek("/api/durum")).status,401,"girişsiz durum 401");
assert.equal((await istek("/api/login",{method:"POST",govde:{password:"yanlis"}})).status,401);
await tamam("/api/login",{method:"POST",govde:{password:vars.AUTH_PASSWORD}});
let d=await tamam("/api/durum");assert.equal(d.kurulum,false);

await tamam("/api/liste",{method:"PUT",govde:{tablo:"gelir_plani",satirlar:[{ad:"Aile",tutar:"15.000",gun:1},{ad:"Burs",tutar:"4.000",gun:7},{ad:"Destek",tutar:"16.000",gun:16}]}});
await tamam("/api/liste",{method:"PUT",govde:{tablo:"zarflar",satirlar:[{ad:"Kira",aylik:"10.000"},{ad:"Yemek",aylik:"6.000"}]}});
await tamam("/api/liste",{method:"PUT",govde:{tablo:"merdiven",satirlar:[{ad:"Borçsuzluk",kural:"borc"},{ad:"Acil fon",kural:"acil3"},{ad:"Yatırım"}]}});
await tamam("/api/ayar",{method:"POST",govde:{anahtar:"kurulum",deger:"1"}});

const bozuk=await istek("/api/harcama",{method:"POST",govde:{tutar:"0",aciklama:"x"}});
assert.equal(bozuk.status,400);assert.equal(bozuk.j.error,"Tutar sıfır olamaz.");

await tamam("/api/gelir",{method:"POST",govde:{tutar:"15.000",aciklama:"Deneme geliri"}});
d=await tamam("/api/durum");
assert.equal(d.durum.atanmamis,1500000);
const dag=d.oneriler.find(o=>o.tur==="dagitim");
assert.deepEqual(dag.satirlar.map(s=>[s.ad,s.tutar]),[["Kira",1000000],["Yemek",500000]]);
await tamam("/api/oneri",{method:"POST",govde:{id:dag.id,karar:"onayla"}});
assert.equal((await istek("/api/oneri",{method:"POST",govde:{id:dag.id,karar:"onayla"}})).status,409,"ikinci onay 409");
d=await tamam("/api/durum");
assert.equal(d.durum.atanmamis,0);assert.equal(zarf(d,"Kira").kalan,1000000);

const h={istek_id:"duman-1",tutar:"6.000",aciklama:"Market",zarf_id:zarf(d,"Yemek").id};
await tamam("/api/harcama",{method:"POST",govde:h});
await tamam("/api/harcama",{method:"POST",govde:h});
d=await tamam("/api/durum");
assert.equal(zarf(d,"Yemek").harcanan,600000,"aynı istek_id çoğalmaz");
const kay=d.oneriler.find(o=>o.tur==="kaydirma");assert.ok(kay,"eksi zarf için kaydırma önerisi");
await tamam("/api/oneri",{method:"POST",govde:{id:kay.id,karar:"onayla"}});
d=await tamam("/api/durum");
assert.equal(zarf(d,"Yemek").kalan,0);assert.equal(zarf(d,"Kira").kalan,900000);

const once=(await tamam("/api/durum")).oneriler.length;
for(let i=0;i<2;i++){const r=await fetch(TABAN+"/__scheduled?cron="+encodeURIComponent("0 5 * * *"));assert.equal(r.status,200);}
assert.ok((await tamam("/api/durum")).oneriler.length<=once+3,"zamanlayıcı iki kez çalışınca çift öneri yok");

await tamam("/api/liste",{method:"PUT",govde:{tablo:"zarflar",satirlar:[{id:zarf(d,"Kira").id,ad:"Kira",aylik:"10.000"}]}});
d=await tamam("/api/durum");
assert.equal(d.durum.zarflar.length,1);assert.equal(d.durum.atanmamis,0,"silinen Yemek'in kalanı 0'dı");
const g=await tamam(`/api/gecmis?ay=${d.ay}`);assert.equal(g.harcamalar.length,1);

// K1: silinmiş zarftaki harcama zarfını koruyarak düzenlenebilir; silinince parası atanmamışa döner.
const yemekId=h.zarf_id,market=g.harcamalar[0];
await tamam("/api/harcama/duzenle",{method:"POST",govde:{id:market.id,tutar:"6.000",aciklama:"Market (düzeltildi)",zarf_id:yemekId,tarih:market.tarih}});
await tamam("/api/harcama/sil",{method:"POST",govde:{id:market.id}});
d=await tamam("/api/durum");assert.equal(d.durum.atanmamis,600000,"silinen zarftaki harcama silinince para kaybolmaz");

// Ö4: gelir düzenlenince bekleyen öneri yeni tutarla yenilenir; silinince öneri kalkar.
const ek=await tamam("/api/gelir",{method:"POST",govde:{tutar:"1.000",aciklama:"Ek iş"}});
await tamam("/api/gelir/duzenle",{method:"POST",govde:{id:ek.id,tutar:"500",aciklama:"Ek iş",tarih:d.bugun}});
d=await tamam("/api/durum");
const ekOneri=()=>d.oneriler.filter(o=>o.tur==="dagitim"&&o.baslik.includes("geldi")&&!o.baslik.includes("?"));
assert.deepEqual(ekOneri().map(o=>o.toplam),[50000],"düzenlenen gelirin önerisi yeni tutarla");
await tamam("/api/gelir/sil",{method:"POST",govde:{id:ek.id}});
d=await tamam("/api/durum");assert.equal(ekOneri().length,0,"silinen gelirin önerisi kalkar");

// Ö5: zarfı eksiye düşüren abonelik onayı kaydırma önerisi üretir.
await tamam("/api/liste",{method:"PUT",govde:{tablo:"abonelikler",satirlar:[{ad:"Büyük abonelik",tutar:"10.000",gun:Number(d.bugun.slice(8)),zarf_id:zarf(d,"Kira").id}]}});
await fetch(TABAN+"/__scheduled?cron="+encodeURIComponent("0 5 * * *"));
d=await tamam("/api/durum");
const abo=d.oneriler.find(o=>o.tur==="abonelik");assert.ok(abo,"abonelik önerisi");
await tamam("/api/oneri",{method:"POST",govde:{id:abo.id,karar:"onayla"}});
d=await tamam("/api/durum");assert.ok(zarf(d,"Kira").kalan<0);
assert.ok(d.oneriler.some(o=>o.tur==="kaydirma"),"abonelik sonrası eksi zarf için kaydırma önerisi");

// Ö6: aynı anda gelen yanlış şifreler sınırı aşamaz.
const yanit=await Promise.all(Array.from({length:12},()=>fetch(TABAN+"/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"yanlis"})}).then(r=>r.status)));
assert.ok(yanit.filter(x=>x===401).length<=8,"en çok 8 deneme kontrol edilir: "+yanit.join(","));
// Aşama 2: Dazai uçları (x-dazai-key, oturum çerezi yok).
const dz=async(yol,govde)=>{const r=await fetch(TABAN+"/api/dazai/"+yol,{method:govde?"POST":"GET",headers:{"Content-Type":"application/json","x-dazai-key":vars.DAZAI_KEY},body:govde?JSON.stringify(govde):undefined});return {status:r.status,j:await r.json().catch(()=>({}))};};
assert.equal((await fetch(TABAN+"/api/dazai/bugun")).status,401,"anahtarsız 401");
assert.equal((await fetch(TABAN+"/api/dazai/bugun",{headers:{"x-dazai-key":"yanlis"}})).status,401,"yanlış anahtar 401");
const bg=await dz("bugun");
assert.equal(bg.status,200);assert.equal(bg.j.app,"diogenes");
assert.ok(bg.j.satirlar.some(s=>s.startsWith("Kira:")),"zarf kalanı satırlarda");
assert.ok(bg.j.maddeler.some(m=>m.id.startsWith("oneri:")),"bekleyen öneri madde olarak");
const h1={istek_id:"dz-1",tutar:"200",aciklama:"Kira katkısı",zarf:"kira"};
const r1=await dz("harcama",h1);assert.equal(r1.status,200,JSON.stringify(r1.j));assert.match(r1.j.mesaj,/Kira zarfına/);
assert.match((await dz("harcama",h1)).j.mesaj,/zaten/,"aynı istek_id çoğalmaz");
assert.match((await dz("harcama",{...h1,istek_id:"dz-1b",onceki:"dz-1"})).j.mesaj,/zaten/,"önceki pencerenin anahtarı");
const m1=await dz("harcama",{istek_id:"dz-2",tutar:"150",aciklama:"Market",etiket:"market"});
assert.equal(m1.j.zarf_sor,true);assert.deepEqual(m1.j.zarflar,["Kira"]);
assert.match((await dz("harcama",{istek_id:"dz-2",tutar:"150",aciklama:"Market",etiket:"market",zarf:"Kira"})).j.mesaj,/taşındı/,"zarf sorusunun cevabı aynı kaydı taşır");
const m2=await dz("harcama",{istek_id:"dz-3",tutar:"80",aciklama:"Market",etiket:"market"});
assert.ok(!m2.j.zarf_sor,"öğrenilen eşleme");assert.match(m2.j.mesaj,/Kira zarfına/);
const gec=await tamam(`/api/gecmis?ay=${d.ay}`);
assert.equal(gec.harcamalar.filter(x=>x.aciklama==="Market").length,2,"Market iki kez, çoğalma yok");
assert.equal((await dz("harcama",{istek_id:"dz-4",tutar:"10",aciklama:"x",zarf:"Tatil"})).status,400,"bilinmeyen zarf");
assert.equal((await dz("harcama",{istek_id:"dz-5",tutar:"0",aciklama:"x"})).status,400,"sıfır tutar");
assert.equal((await dz("harcama",{istek_id:"dz-6",tutar:"10",aciklama:"x".repeat(3000)})).status,400,"2 KB sınırı");
const gl=await dz("gelir",{istek_id:"dz-g1",tutar:"2.000",aciklama:"Ek iş"});
assert.equal(gl.status,200,JSON.stringify(gl.j));assert.ok(gl.j.oneri_id);assert.match(gl.j.mesaj,/Onaylayayım mı/);
assert.match((await dz("gelir",{istek_id:"dz-g1",tutar:"2.000",aciklama:"Ek iş"})).j.mesaj,/zaten/,"aynı gelir çoğalmaz");
const on=await dz("onayla",{oneri_id:gl.j.oneri_id,karar:"onayla",tutar:"1.500"});
assert.equal(on.status,200,JSON.stringify(on.j));assert.match(on.j.mesaj,/Onaylandı/);
assert.equal((await dz("onayla",{oneri_id:gl.j.oneri_id,karar:"onayla"})).status,409,"ikinci onay 409");
const gec2=await tamam(`/api/gecmis?ay=${d.ay}`);
assert.equal(gec2.gelirler.find(x=>x.aciklama==="Ek iş").tutar_kurus,150000,"onayda söylenen tutar geçerli");
const kr=await dz("onayla",{tur:"kaydirma",karar:"reddet"});
assert.equal(kr.status,200,JSON.stringify(kr.j));assert.match(kr.j.mesaj,/Reddedildi/);
assert.equal((await dz("onayla",{tur:"kaydirma",karar:"reddet"})).status,400,"bu türde bekleyen yok");
// İnceleme düzeltmeleri (Aşama 2)
assert.match(gl.j.mesaj,/oneri:[0-9]+/,"gelir mesajında öneri id'si");
const ga=await dz("gelir",{istek_id:"dz-g2",tutar:"100",aciklama:"Satış A"});
const gb=await dz("gelir",{istek_id:"dz-g3",tutar:"200",aciklama:"Satış B"});
const bel=await dz("onayla",{tur:"dagitim",karar:"reddet"});
assert.equal(bel.status,400);assert.match(bel.j.error,new RegExp("oneri:"+ga.j.oneri_id));assert.match(bel.j.error,/200 ₺ geldi/,"belirsizlikte başlıklar");
await dz("onayla",{oneri_id:ga.j.oneri_id,karar:"reddet"});await dz("onayla",{oneri_id:gb.j.oneri_id,karar:"reddet"});
const u1=await dz("harcama",{istek_id:"dz-7",tutar:"300",aciklama:"Alışveriş"});assert.equal(u1.j.zarf_sor,true);
const u2=await dz("harcama",{istek_id:"dz-8",tutar:"300",aciklama:"Market alışverişi",zarf:"Kira"});
assert.match(u2.j.mesaj,/taşındı/,"farklı anahtarla gelen cevap son sorulan harcamayı taşır");
assert.equal((await tamam(`/api/gecmis?ay=${d.ay}`)).harcamalar.filter(x=>x.tutar_kurus===30000).length,1,"300 ₺ bir kez");
const b1=await dz("gelir",{istek_id:"dz-g4",tutar:"4.000",aciklama:"Bursum"});assert.equal(b1.status,200,JSON.stringify(b1.j));
const burs=(await tamam(`/api/gecmis?ay=${d.ay}`)).gelirler.find(x=>x.aciklama==="Bursum");
assert.ok(burs&&burs.plan_id,"plan geliri plan_id ile yazılır (zamanlayıcı ikinci öneri üretmez)");
assert.match((await dz("gelir",{istek_id:"dz-g5",tutar:"4.000",aciklama:"burs geldi"})).j.mesaj,/zaten/,"aynı ay ikinci burs yazılmaz");
// Piyasa panosu: anahtarlı veri gönderimi, pano, karne, özet, şerit, izleme listesi.
const pz=async(yol,govde)=>{const r=await fetch(TABAN+yol,{method:govde?"POST":"GET",headers:{"Content-Type":"application/json","x-piyasa-key":vars.PIYASA_KEY},body:govde?JSON.stringify(govde):undefined});return {status:r.status,j:await r.json().catch(()=>({}))};};
assert.equal((await fetch(TABAN+"/api/piyasa",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status,401,"anahtarsız piyasa 401");
assert.equal((await fetch(TABAN+"/api/izleme-listesi",{headers:{"x-piyasa-key":"yanlis"}})).status,401);
await tamam("/api/liste",{method:"PUT",govde:{tablo:"izleme",satirlar:[{tur:"bist",kod:"thyao"},{tur:"fon",kod:"TTE"}]}});
assert.deepEqual((await pz("/api/izleme-listesi")).j.izleme,[{tur:"bist",kod:"THYAO"},{tur:"fon",kod:"TTE"}]);
assert.equal((await istek("/api/liste",{method:"PUT",govde:{tablo:"izleme",satirlar:[{tur:"bist",kod:"THY AO"}]}})).status,400,"geçersiz kod");
const bug=d.bugun,dun=new Date(Date.parse(bug+"T00:00:00Z")-86400000).toISOString().slice(0,10);
const ag=(a,n)=>{let [y,m]=a.split("-").map(Number);m-=n;while(m<=0){m+=12;y--;}return `${y}-${String(m).padStart(2,"0")}`;};
const sonAy=ag(bug.slice(0,7),1),aylik=[];
for(let i=0;i<=12;i++)aylik.push({ay:ag(sonAy,i),kod:"TUFE",deger:100*1.02**(12-i)});
aylik.push({ay:sonAy,kod:"GRAM",deger:200},{ay:ag(sonAy,12),kod:"GRAM",deger:100});
const sat=(gun,kod,grup,tip,deger)=>({gun,kod,grup,tip,ad:kod,deger,birim:"",kaynak:"duman"});
const pGovde={gun:bug,not:"Bugün TÜFE açıklanıyor.",aylik,satirlar:[
  sat(dun,"USDTRY","altin_doviz","doviz",41.9),sat(bug,"USDTRY","altin_doviz","doviz",42.1),
  sat(dun,"GRAM","altin_doviz","altin",4000),sat(bug,"GRAM","altin_doviz","altin",4220),
  sat(dun,"EURTRY","altin_doviz","doviz",48),sat(bug,"EURTRY","altin_doviz","doviz",70),
  sat(dun,"XU100","tr","endeks",10000),sat(bug,"XU100","tr","endeks",10080),sat(bug,"POLITIKA","faiz","faiz",null)]};
const pr=await pz("/api/piyasa",pGovde);
assert.equal(pr.status,200,JSON.stringify(pr.j));assert.equal(pr.j.supheli,1,"EURTRY +%46 şüpheli");
assert.match(pr.j.ozet.bildirim,/^Dolar 42,10 \(\+%0,5\) · gram altın 4\.220 \(\+%5,5\) · BIST 100 10\.080 \(\+%0,8\)/);
assert.match(pr.j.ozet.metin,/Bugün TÜFE açıklanıyor\.$/);
assert.equal((await pz("/api/piyasa",pGovde)).status,200,"aynı gün yeniden");
const pv=await tamam("/api/piyasa");
const kk=Object.fromEntries(pv.pano.gruplar.flatMap(g=>g.kartlar).map(x=>[x.kod,x]));
assert.deepEqual(kk.USDTRY.seri,[41.9,42.1],"yeniden gönderim çoğaltmaz");
assert.equal(kk.EURTRY.durum,"supheli");assert.equal(kk.POLITIKA.durum,"yok");assert.equal(pv.pano.bayat,false);
const gram=pv.karne.satirlar.find(x=>x.kod==="GRAM");assert.ok(Math.abs(gram.r12-(2/1.02**12-1))<1e-6,"karne 12 ay");
assert.ok(pv.karne.satirlar.some(x=>x.kod==="FON:TTE"),"izleme fonu karnede");
assert.match(pv.ozet.metin,/^Dolar 42,10/);
assert.deepEqual((await tamam("/api/durum")).serit.map(x=>x.kod),["USDTRY","GRAM","XU100"]);
assert.equal((await pz("/api/piyasa",{gun:bug,satirlar:Array.from({length:900},()=>sat(bug,"USDTRY","altin_doviz","doviz",42.123456789))})).status,200,"gerçekçi büyük gövde (~110 KB) kabul edilir");
assert.equal((await pz("/api/piyasa",{gun:bug,satirlar:[],not:"x".repeat(600*1024)})).status,400,"512 KB sınırı");
assert.ok(pv.pano.gruplar.flatMap(g=>g.kartlar).every(k=>!k.kod.startsWith("BIST:")||k.kod==="BIST:THYAO"),"yalnız izleme listesindeki hisseler");
assert.ok(kk.GRAM.uzun&&"r12" in kk.GRAM.uzun,"kart uzun değişim taşır");
// ---- Harcama analizi (Yemek daha önce silindi: bu bölüm kendi "Karne" zarfını ekler, mevcut zarfları korur)
let ds=await tamam("/api/durum");
await tamam("/api/liste",{method:"PUT",govde:{tablo:"zarflar",satirlar:[...ds.zarflar.filter(z=>z.aktif).map(z=>({id:z.id,ad:z.ad,aylik:String(z.aylik_kurus/100).replace(".",",")})),{ad:"Karne",aylik:"1000"}]}});
ds=await tamam("/api/durum");const buAy=ds.ay,karneZ=zarf(ds,"Karne").id;
await tamam("/api/harcama",{method:"POST",govde:{istek_id:"duman-karne-1",tutar:"90",aciklama:"Kahve",zarf_id:karneZ}});
await tamam("/api/harcama",{method:"POST",govde:{istek_id:"duman-karne-2",tutar:"85",aciklama:"kahve 2",zarf_id:karneZ}});
ds=await tamam("/api/durum");
assert.ok(Array.isArray(ds.sik)&&ds.sik.some(x=>x.aciklama==="kahve 2"&&x.zarf_id===karneZ&&x.tutar===8500),"durum sık harcamaları taşır");
assert.ok(ds.tahmin&&Array.isArray(ds.tahmin.esleme)&&ds.tahmin.gecmis.some(([k,z])=>k==="kahve"&&z===karneZ),"durum zarf tahminini taşır");
const krn=await tamam(`/api/karne?ay=${buAy}`);
assert.ok(krn.zarflar.some(z=>z.ad==="Karne"&&z.harcanan===17500&&z.plan===100000),"karnede Karne zarfı");
assert.ok("tasarrufOrani" in krn.toplam&&Array.isArray(krn.aylar)&&Array.isArray(krn.dokum.kucukler));
assert.ok(krn.dokum.gruplar.some(g=>g.ad==="Kahve"||g.ad==="kahve 2"),"döküm kahveleri gruplar");
assert.equal(krn.kapandi,false);
assert.equal((await istek("/api/karne?ay=2099-01")).status,400,"gelecek ay 400");
assert.equal((await istek("/api/karne?ay=bozuk")).status,400,"bozuk ay 400");
const kz=await tamam(`/api/karne?ay=${buAy}&zarf=${karneZ}`);
assert.ok(kz.dokum.gruplar.length===1&&kz.dokum.gruplar.every(g=>g.zarf_id===karneZ&&g.adet===2),"döküm zarfa göre süzülür");
// Bildirim anahtarı yerelde yok: harcama yine kaydedilir; Dazai tutarı, zarfı ve kalanı söyler.
const dk=await fetch(TABAN+"/api/dazai/harcama",{method:"POST",headers:{"Content-Type":"application/json","x-dazai-key":vars.DAZAI_KEY},
  body:JSON.stringify({istek_id:"duman-teyit-1",tutar:"51",aciklama:"Simit",zarf:"Karne"})}).then(r=>r.json());
assert.match(dk.mesaj,/^51 ₺ Simit Karne zarfına yazıldı\. Karne kalan /,"Dazai tutarı, zarfı ve kalanı söyler");
// ---- Varlıklar
const gramF=(await tamam("/api/piyasa")).pano.gruplar.flatMap(g=>g.kartlar).find(k=>k.kod==="GRAM").deger;
await tamam("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:[
  {tur:"altin_gram",ad:"Gram",miktar:"2"},{tur:"tl",ad:"Nakit",miktar:"1.000"},{tur:"fon",ad:"AFT fonu",kod:"aft",miktar:"10"}]}});
let dv=await tamam("/api/durum");
assert.deepEqual(dv.varliklar.map(x=>x.kod),["GRAM","","FON:AFT"]);
const gramS=dv.varlik.satirlar.find(s=>s.ad==="Gram");
assert.equal(gramS.deger,Math.round(2*gramF*100),"gram değeri sabah fiyatıyla");
assert.equal(dv.varlik.satirlar.find(s=>s.ad==="AFT fonu").durum,"fiyat_yok");
assert.equal(dv.varlik.toplam,gramS.deger+100000);
assert.ok("tufeYillik" in dv.piyasaVarsayim&&"mevduat" in dv.piyasaVarsayim);
const izl=await fetch(TABAN+"/api/izleme-listesi",{headers:{"x-piyasa-key":vars.PIYASA_KEY}}).then(r=>r.json());
assert.ok(izl.izleme.some(x=>x.tur==="fon"&&x.kod==="AFT"),"varlıktaki fon fiyat toplama listesinde");
assert.equal(izl.izleme.filter(x=>x.tur==="fon"&&x.kod==="AFT").length,1);
await tamam("/api/liste",{method:"PUT",govde:{tablo:"politika",satirlar:[{tur:"acil",alt:"24"},{tur:"tek",ust:"10"}]}});
dv=await tamam("/api/durum");
assert.deepEqual(dv.varlik.politika.map(x=>x.durum),[dv.durum&&dv.aylikToplam>0?"disinda":"veri_yok","veri_yok"],"acil fon kuralı; fon fiyatı yokken tek varlık veri_yok");
assert.equal((await istek("/api/liste",{method:"PUT",govde:{tablo:"varliklar",satirlar:[{tur:"altin_gram",ad:"x",miktar:"0,1234"}]}})).status,400);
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
console.log("Duman testi GEÇTİ");
