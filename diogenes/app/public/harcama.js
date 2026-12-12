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
  // Kapanmamış ayın ilk 6 gününde yıllığa ölçek çok büyük çıkar (×360'a kadar): yıllık gösterilmez (null).
  const gun=Number(bugun.slice(8,10)),acik=ay>=bugun.slice(0,7),olcek=acik?(gun<7?null:ayinSonGunu(ay)/gun*12):12;
  return {gruplar:gruplar.map(({enBuyuk,...x})=>x),
    kucukler:gruplar.filter(x=>x.enBuyuk<=KUCUK_TUTAR&&x.adet>KUCUK_ADET).map(x=>({ad:x.ad,adet:x.adet,toplam:x.toplam,yillik:olcek==null?null:Math.round(x.toplam*olcek)}))};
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
  // Zarfa bu ay henüz para konmadıysa "bitti/hızlı" anlamsız; ayın tek uyarı hakkı da boşa gitmesin.
  if(!(z.konan>0))return [];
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
