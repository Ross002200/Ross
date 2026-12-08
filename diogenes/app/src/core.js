// Diogenes çekirdeği (saf; sunucuda ve tarayıcıda çalışır). Tutarlar kuruş (tam sayı), tarihler YYYY-AA-GG (İstanbul).
import {bol,planDurumu} from "./yatirim.js";
// Borç yalnız hemen önceki harcama INSERT'i gerçekten satır yazdıysa düşer (changes()): kart ve Dazai aynı anda işlese de bir kez.
export const BORC_DUS="UPDATE borclar SET kalan_kurus=MAX(0,kalan_kurus-?),kalan_taksit=CASE WHEN kalan_taksit IS NULL THEN NULL ELSE MAX(0,kalan_taksit-1) END WHERE id=? AND changes()>0";
export class Hata extends Error{constructor(m){super(m);this.name="Hata";}}
export const MAX_KURUS=1_000_000_000;

// "1.250,50" | "15.000" | "1250.5" | 1250.5 → kuruş; okunamazsa NaN.
export function kurusa(v){
  if(typeof v==="number")return Number.isFinite(v)?Math.round(v*100):NaN;
  if(typeof v!=="string")return NaN;
  let s=v.replace(/\s|₺/g,"").replace(/tl$/i,"");
  if(!s)return NaN;
  if(s.includes(","))s=s.replace(/\./g,"").replace(",",".");
  else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,"");
  if(!/^-?\d+(\.\d{1,2})?$/.test(s))return NaN;
  return Math.round(Number(s)*100);
}
export function tl(k){
  const s=(Math.abs(k)/100).toLocaleString("tr-TR",{minimumFractionDigits:k%100?2:0,maximumFractionDigits:2});
  return (k<0?"−":"")+s+" ₺";
}

export function istanbulGun(date){
  const f=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"});
  const o=Object.fromEntries(f.formatToParts(date).map(p=>[p.type,p.value]));
  return `${o.year}-${o.month}-${o.day}`;
}
export const ayinSonGunu=ay=>{const [y,m]=ay.split("-").map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};
export function gunEkle(g,n){const d=new Date(g+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export const gecerliGun=g=>typeof g==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(g)&&!Number.isNaN(Date.parse(g+"T00:00:00Z"))&&gunEkle(g,0)===g;
export const planGunu=(ay,gun)=>`${ay}-${String(Math.min(gun,ayinSonGunu(ay))).padStart(2,"0")}`;
export const oncekiAy=ay=>gunEkle(ay+"-01",-1).slice(0,7);
const AYLAR=["Ocak","Şubat","Mart","Nisan","Mayıs","Haziran","Temmuz","Ağustos","Eylül","Ekim","Kasım","Aralık"];
export const ayAdi=ay=>`${AYLAR[Number(ay.slice(5,7))-1]} ${ay.slice(0,4)}`;

export function tutarDogrula(v,{sifir=false}={}){
  const k=kurusa(v);
  if(!Number.isInteger(k))throw new Hata("Tutar okunamadı. Örnek: 1.250,50");
  if(k<0)throw new Hata("Tutar negatif olamaz.");
  if(k===0&&!sifir)throw new Hata("Tutar sıfır olamaz.");
  if(k>MAX_KURUS)throw new Hata("Tutar çok büyük (en çok 10.000.000 ₺).");
  return k;
}
export function metinDogrula(v,ad,max){
  const s=String(v??"").trim();
  if(!s)throw new Hata(`${ad} boş olamaz.`);
  if(s.length>max)throw new Hata(`${ad} en çok ${max} karakter olabilir.`);
  return s;
}
export function gunDogrula(v,bugun){
  if(v==null||v==="")return bugun;
  if(!gecerliGun(v))throw new Hata("Tarih YYYY-AA-GG biçiminde olmalı.");
  return v;
}
export function sayiDogrula(v,ad,min,max){
  const n=typeof v==="number"?v:/^-?\d+$/.test(String(v).trim())?Number(String(v).trim()):NaN;
  if(!Number.isInteger(n)||n<min||n>max)throw new Hata(`${ad} ${min} ile ${max} arasında tam sayı olmalı.`);
  return n;
}

const topla=xs=>xs.reduce((t,x)=>t+x.tutar_kurus,0);
const ayi=x=>x.ay||x.tarih.slice(0,7);

// Zarf kalanı aylık; atanmamış kümülatif (o aya kadar gelir − dağıtım − zarfsız harcama − zarfsız aktarım).
// Pasif (silinmiş) zarfların kalanı da atanmamışa katılır: silindikten sonra düzenlenen kayıtlar parayı kaybettirmez.
export function ayDurumu(ay,{zarflar=[],gelirler=[],dagitimlar=[],harcamalar=[],aktarimlar=[]}){
  const kadar=x=>ayi(x)<=ay,bu=x=>ayi(x)===ay;
  const atanmamis=topla(gelirler.filter(kadar))-topla(dagitimlar.filter(kadar))
    -topla(harcamalar.filter(h=>h.zarf_id==null&&kadar(h)))-topla(aktarimlar.filter(a=>a.zarf_id==null&&kadar(a)));
  const pasif=new Set(zarflar.filter(z=>!z.aktif).map(z=>z.id)),pasifte=xs=>topla(xs.filter(x=>pasif.has(x.zarf_id)&&kadar(x)));
  const pasifKalan=pasifte(dagitimlar)-pasifte(harcamalar)-pasifte(aktarimlar);
  const zarfIcin=(xs,id)=>topla(xs.filter(x=>x.zarf_id===id&&bu(x)));
  const liste=zarflar.filter(z=>z.aktif).sort((a,b)=>a.sira-b.sira||a.id-b.id).map(z=>{
    const konan=zarfIcin(dagitimlar,z.id),harcanan=zarfIcin(harcamalar,z.id),aktarilan=zarfIcin(aktarimlar,z.id);
    return {id:z.id,ad:z.ad,aylik:z.aylik_kurus,konan,harcanan,aktarilan,kalan:konan-harcanan-aktarilan,eksik:Math.max(0,z.aylik_kurus-konan)};
  });
  return {ay,gelir:topla(gelirler.filter(bu)),harcanan:topla(harcamalar.filter(bu)),atanmamis:atanmamis+pasifKalan,zarflar:liste};
}
export const sonrakiAy=ay=>gunEkle(ay+"-01",31).slice(0,7);
// Bir ayın kullanılabilir atanmamışı, sonraki aylarda (bugüne kadar) harcanmış olanı içeremez: en düşük kümülatif değerle sınırlanır.
export function durumOlusturucu(veri,sonAy){
  return ay=>{
    const d=ayDurumu(ay,veri);
    for(let m=ay;m<sonAy;){m=sonrakiAy(m);d.atanmamis=Math.min(d.atanmamis,ayDurumu(m,veri).atanmamis);}
    return d;
  };
}
// Bekleyen dağıtım önerilerinin aynı aydaki kalemlerini zarf eksiklerinden düşer (kopya döner).
export function bekleyenDus(durum,bekleyen=[]){
  const d={...durum,zarflar:durum.zarflar.map(z=>({...z}))};
  for(const b of bekleyen)if(b.ay===d.ay)for(const k of b.kalemler||[]){const z=d.zarflar.find(z=>z.id===k.zarf_id);if(z)z.eksik=Math.max(0,z.eksik-k.tutar);}
  return d;
}

export function dagitimOner(tutar,durum){
  let kalan=tutar;const kalemler=[];
  for(const z of durum.zarflar){
    if(kalan<=0)break;
    const t=Math.min(z.eksik,kalan);
    if(t>0){kalemler.push({zarf_id:z.id,tutar:t});kalan-=t;}
  }
  return {kalemler,artan:kalan};
}

export function kaydirmaOner(durum,zarfId){
  const z=durum.zarflar.find(x=>x.id===zarfId);
  if(!z||z.kalan>=0)return null;
  let ihtiyac=-z.kalan;const kaynaklar=[];
  if(durum.atanmamis>0){const t=Math.min(durum.atanmamis,ihtiyac);kaynaklar.push({zarf_id:null,tutar:t});ihtiyac-=t;}
  for(const a of durum.zarflar.filter(x=>x.id!==zarfId&&x.kalan>0).sort((a,b)=>b.kalan-a.kalan)){
    if(ihtiyac<=0)break;
    const t=Math.min(a.kalan,ihtiyac);kaynaklar.push({zarf_id:a.id,tutar:t});ihtiyac-=t;
  }
  return {zarf_id:zarfId,kaynaklar,karsilanamayan:ihtiyac};
}

export const VARSAYILAN_MERDIVEN=[
  {ad:"Borçsuzluk",kural:"borc",hedef_kurus:null},
  {ad:"Acil fon (3 ay)",kural:"acil3",hedef_kurus:null},
  {ad:"Düzenli yatırım",kural:null,hedef_kurus:null},
  {ad:"Ek gelir",kural:null,hedef_kurus:null},
];
export function etkinHedef(b,{aylikToplam,borcToplam}){
  if(b.kural==="acil3")return aylikToplam*3;
  if(b.kural==="borc")return borcToplam;
  return b.hedef_kurus??null;
}
export function merdivenDurumu(merdiven,mctx){
  return [...merdiven].sort((a,b)=>a.sira-b.sira||a.id-b.id).map(b=>{
    const hedef=etkinHedef(b,mctx);
    return {...b,hedef,tamam:hedef!==null&&b.biriken_kurus+(b.alinan_kurus||0)>=hedef};
  });
}
// Tutarı ilk tamamlanmamış basamaktan başlayarak dağıtır; hedefsiz basamak hepsini alır; artan son basamağa.
export function merdivenDagit(merdiven,tutar,mctx){
  const liste=merdivenDurumu(merdiven,mctx),parcalar=[];let kalan=tutar;
  for(const b of liste){
    if(kalan<=0)break;if(b.tamam)continue;
    const yer=b.hedef===null?kalan:b.hedef-b.biriken_kurus-(b.alinan_kurus||0),t=Math.min(yer,kalan);
    if(t>0){parcalar.push({id:b.id,tutar:t});kalan-=t;}
  }
  if(kalan>0&&liste.length){
    const son=liste[liste.length-1],p=parcalar.find(x=>x.id===son.id);
    if(p)p.tutar+=kalan;else parcalar.push({id:son.id,tutar:kalan});
  }
  return parcalar;
}
// Ay kapanışı: eksi zarflar kapanır (önce atanmamış, sonra en dolu zarflar karşılar); kalan merdivene gidecek kaynaklardır.
export function ayKapanisi(durum){
  const kapama=durum.zarflar.filter(z=>z.kalan<0).map(z=>({zarf_id:z.id,tutar:-z.kalan}));
  let acik=kapama.reduce((t,k)=>t+k.tutar,0);
  const havuz=[];
  if(durum.atanmamis>0)havuz.push({zarf_id:null,tutar:durum.atanmamis});
  for(const z of durum.zarflar.filter(z=>z.kalan>0).sort((a,b)=>b.kalan-a.kalan))havuz.push({zarf_id:z.id,tutar:z.kalan});
  const dusum=[],kaynaklar=[];
  for(const h of havuz){
    const kapa=Math.min(acik,h.tutar);acik-=kapa;
    if(kapa>0&&h.zarf_id!==null)dusum.push({zarf_id:h.zarf_id,tutar:kapa});
    if(h.tutar-kapa>0)kaynaklar.push({zarf_id:h.zarf_id,tutar:h.tutar-kapa});
  }
  return {kapama,dusum,kaynaklar,toplam:kaynaklar.reduce((t,k)=>t+k.tutar,0)};
}
// Hesap, tavsiye değil: aylık bileşik getiriyle hedefe kaç ayda ulaşılır (en çok 600 ay).
export function ozgurlukSuresi(birikim,aylikEk,yillikYuzde,hedef){
  const r=Math.pow(1+(Number(yillikYuzde)||0)/100,1/12)-1;let b=birikim;
  for(let ay=0;ay<=600;ay++){if(b>=hedef)return ay;b=b*(1+r)+aylikEk;}
  return null;
}

export const BIRIKIM_TURLERI=[["nakit","Nakit"],["banka","Banka"],["altin","Altın"],["doviz","Döviz"],["fon","Fon"],["diger","Diğer"]];
export const VARLIK_TURLERI=[["tl","TL (nakit/hesap)"],["mevduat","Mevduat"],["altin_gram","Gram altın"],["altin_ceyrek","Çeyrek altın"],["doviz","Döviz"],["fon","Fon (TEFAS)"],["hisse","Hisse (BIST)"]];
export const SINIFLAR=[["tl","TL"],["altin","Altın"],["doviz","Döviz"],["fon_hisse","Fon ve hisse"]];
const ONDALIK={tl:2,mevduat:2,altin_gram:3,altin_ceyrek:3,doviz:3,fon:6,hisse:6};
// "5,25" → 5.25 · "1.250" → 1250 · "1.250,5" → 1250.5 · "5.25" → 5.25 · "0.125" → 0.125 (nokta binlik ancak 0 ile başlamayan 3'lü gruplardaysa).
const ondalikMetin=v=>{let s=String(v??"").trim();if(/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s))s=s.replace(/\./g,"");s=s.replace(",",".");return /^\d+(\.\d+)?$/.test(s)?s:null;};
export const ondalikOku=v=>{const s=ondalikMetin(v);return s==null?NaN:Number(s);};
// Hesap makinesi girdisi: eksi ve yüzde işaretine izin verir ("-5", "−2,5", "%30"); okunamazsa NaN.
export const isaretliOku=v=>{let s=String(v??"").trim().replace(/%/g,"").trim();const eksi=/^[-−]/.test(s);if(eksi)s=s.slice(1);const n=ondalikOku(s);return eksi?-n:n;};
function miktarDogrula(v,ondalik,para){
  // TL dışındaki birimlerde "2.500" hem 2,5 hem 2500 olabilir: sessizce 1000 kat yanılmak yerine sorulur.
  if(!para&&/^[1-9]\d*(\.\d{3})+$/.test(String(v??"").trim()))throw new Hata("Ondalık için virgül kullan (2,5); binlik ayırıcı yazma (2500).");
  const s=ondalikMetin(v);if(s==null)throw new Hata("Miktar okunamadı. Örnek: 5,25");
  const n=Number(s);if(!(n>0)||n>=1e9)throw new Hata("Miktar 0'dan büyük olmalı.");
  if((s.split(".")[1]||"").length>ondalik)throw new Hata(`Miktar en çok ${ondalik} ondalık olabilir.`);
  return n;
}
function varlikKodu(tur,kod){
  const k=String(kod??"").trim().toUpperCase().replace(/^(FON|BIST):/,"");
  switch(tur){
    case "altin_gram":return "GRAM";
    case "altin_ceyrek":return "CEYREK";
    case "doviz":if(k==="USD"||k==="USDTRY")return "USDTRY";if(k==="EUR"||k==="EURTRY")return "EURTRY";throw new Hata("Döviz USD ya da EUR olmalı.");
    case "fon":case "hisse":if(!/^[A-Z0-9]{2,12}$/.test(k))throw new Hata("Fon/hisse kodu 2–12 harf/rakam olmalı.");return (tur==="fon"?"FON:":"BIST:")+k;
    default:return "";
  }
}
const yuzdeDogrula=(v,ad)=>{const n=ondalikOku(v);if(!(n>=0&&n<=100))throw new Hata(`${ad} 0 ile 100 arasında olmalı.`);return n;};
export const LISTE_SUTUNLARI={
  zarflar:["ad","aylik_kurus","sira","otomatik"],
  gelir_plani:["ad","tutar_kurus","gun"],
  abonelikler:["ad","tutar_kurus","gun","zarf_id","aktif"],
  borclar:["ad","kalan_kurus","aylik_kurus","kalan_taksit","gun","zarf_id"],
  birikimler:["tur","ad","tutar_kurus"],
  merdiven:["ad","sira","kural","hedef_kurus","biriken_kurus"],
  izleme:["tur","kod","sira"],
  varliklar:["tur","ad","kod","miktar","alis_tarihi","maliyet_kurus","faiz_yillik","vade_bitis","sira"],
  politika:["tur","hedef","alt","ust"],
  yatirim_pay:["ad","tur","kod","oran","sira"],
};
const bos=v=>v==null||v==="";
const kimlik=v=>{if(bos(v))return null;const n=Number(v);if(!Number.isInteger(n)||n<=0)throw new Hata("Geçersiz kimlik.");return n;};
const ayGunu=v=>{const n=/^\d+$/.test(String(v).trim())?Number(v):NaN;if(!Number.isInteger(n)||n<1||n>31)throw new Hata("Gün 1 ile 31 arasında tam sayı olmalı.");return n;};
export function listeDogrula(tablo,satirlar){
  if(!(tablo in LISTE_SUTUNLARI))throw new Hata("Bilinmeyen liste.");
  if(!Array.isArray(satirlar)||satirlar.length>50)throw new Hata("Liste en çok 50 satır olabilir.");
  if(tablo==="yatirim_pay"&&satirlar.length>20)throw new Hata("En çok 20 pay eklenebilir.");
  const out=satirlar.map((r,i)=>{
    r=r||{};const id=kimlik(r.id);
    switch(tablo){
      case "zarflar":{
        // Otomatik zarfın aylığı kayıttan sonra borç ve aboneliklerden hesaplanır (borç takibi).
        const oto=r.otomatik===true||r.otomatik===1||r.otomatik==="1";
        return {id,ad:metinDogrula(r.ad,"Zarf adı",40),aylik_kurus:oto?0:tutarDogrula(r.aylik,{sifir:true}),sira:i+1,otomatik:oto?1:0};
      }
      case "gelir_plani":return {id,ad:metinDogrula(r.ad,"Gelir adı",40),tutar_kurus:tutarDogrula(r.tutar),gun:ayGunu(r.gun)};
      case "abonelikler":return {id,ad:metinDogrula(r.ad,"Abonelik adı",40),tutar_kurus:tutarDogrula(r.tutar),gun:ayGunu(r.gun),zarf_id:kimlik(r.zarf_id),aktif:r.aktif===false||r.aktif===0?0:1};
      case "borclar":return {id,ad:metinDogrula(r.ad,"Borç adı",40),kalan_kurus:tutarDogrula(r.kalan,{sifir:true}),aylik_kurus:tutarDogrula(bos(r.aylik)?"0":r.aylik,{sifir:true}),kalan_taksit:bos(r.kalan_taksit)?null:sayiDogrula(r.kalan_taksit,"Kalan taksit",0,600),gun:bos(r.gun)?null:ayGunu(r.gun),zarf_id:kimlik(r.zarf_id)};
      case "birikimler":{
        if(!BIRIKIM_TURLERI.some(([v])=>v===r.tur))throw new Hata("Birikim türü geçersiz.");
        return {id,tur:r.tur,ad:metinDogrula(r.ad,"Birikim adı",40),tutar_kurus:tutarDogrula(r.tutar,{sifir:true})};
      }
      case "merdiven":{
        const kural=bos(r.kural)?null:r.kural;
        if(kural!==null&&kural!=="acil3"&&kural!=="borc")throw new Hata("Geçersiz kural.");
        return {id,ad:metinDogrula(r.ad,"Basamak adı",40),sira:i+1,kural,hedef_kurus:bos(r.hedef)?null:tutarDogrula(r.hedef),biriken_kurus:bos(r.biriken)?0:tutarDogrula(r.biriken,{sifir:true})};
      }
      case "varliklar":{
        if(!VARLIK_TURLERI.some(([v])=>v===r.tur))throw new Hata("Varlık türü geçersiz.");
        const mev=r.tur==="mevduat",tarih=(v,ad)=>{if(bos(v))return null;if(!gecerliGun(v))throw new Hata(`${ad} YYYY-AA-GG biçiminde olmalı.`);return v;};
        const faiz=mev&&!bos(r.faiz)?ondalikOku(r.faiz):null;
        if(faiz!==null&&!(faiz>=0&&faiz<=200))throw new Hata("Faiz 0 ile 200 arasında olmalı.");
        return {id,tur:r.tur,ad:metinDogrula(r.ad,"Varlık adı",40),kod:varlikKodu(r.tur,r.kod),miktar:miktarDogrula(r.miktar,ONDALIK[r.tur],r.tur==="tl"||mev),
          alis_tarihi:tarih(r.alis_tarihi,"Alış tarihi"),maliyet_kurus:bos(r.maliyet)?null:tutarDogrula(r.maliyet),faiz_yillik:faiz,vade_bitis:mev?tarih(r.vade_bitis,"Vade"):null,sira:i+1};
      }
      case "politika":{
        if(!["sinif","tek","acil"].includes(r.tur))throw new Hata("Kural türü geçersiz.");
        if(r.tur==="acil"){const ay=ondalikOku(r.alt);if(!(ay>=0&&ay<=24))throw new Hata("Acil fon 0 ile 24 ay arasında olmalı.");return {id,tur:"acil",hedef:"",alt:ay,ust:null};}
        if(r.tur==="tek"){if(bos(r.ust))throw new Hata("Tek varlık kuralına üst sınır yaz.");return {id,tur:"tek",hedef:"",alt:null,ust:yuzdeDogrula(r.ust,"Üst sınır")};}
        if(!SINIFLAR.some(([v])=>v===r.hedef))throw new Hata("Sınıf geçersiz.");
        const alt=bos(r.alt)?0:yuzdeDogrula(r.alt,"Alt sınır"),ust=bos(r.ust)?100:yuzdeDogrula(r.ust,"Üst sınır");
        if(alt>ust)throw new Hata("Kuralda alt sınır üst sınırdan büyük olamaz.");
        return {id,tur:"sinif",hedef:r.hedef,alt,ust};
      }
      case "yatirim_pay":{
        if(!VARLIK_TURLERI.some(([v])=>v===r.tur))throw new Hata("Varlık türü geçersiz.");
        const oran=yuzdeDogrula(r.oran,"Pay");
        if(!(oran>0))throw new Hata("Pay 0'dan büyük olmalı.");
        if(Math.abs(oran*100-Math.round(oran*100))>1e-6)throw new Hata("Pay en çok 2 ondalık olabilir.");
        return {id,ad:metinDogrula(r.ad,"Pay adı",40),tur:r.tur,kod:varlikKodu(r.tur,r.kod),oran,sira:i+1};
      }
      case "izleme":{
        if(!["bist","abd","fon"].includes(r.tur))throw new Hata("İzleme türü BIST, ABD ya da fon olmalı.");
        const kod=String(r.kod??"").trim().toUpperCase();
        if(!/^[A-Z0-9.]{1,12}$/.test(kod))throw new Hata(`Kod geçersiz: ${kod.slice(0,12)}`);
        return {id,tur:r.tur,kod,sira:i+1};
      }
    }
  });
  if(tablo==="yatirim_pay"&&out.length&&out.reduce((t,r)=>t+Math.round(r.oran*100),0)!==10000)throw new Hata("Payların toplamı %100 olmalı.");
  // Her fon/hisse kodu sabah fiyat gövdesine ~30 satır ekler (sınır 2000): farklı kod sayısı sınırlı.
  if(tablo==="varliklar"&&new Set(out.filter(r=>r.kod.includes(":")).map(r=>r.kod)).size>20)throw new Hata("En çok 20 farklı fon/hisse kodu eklenebilir.");
  if(tablo==="izleme")for(const [tur,ad,max] of [["bist","BIST hissesi",10],["abd","ABD hissesi",10],["fon","fon",5]])
    if(out.filter(r=>r.tur===tur).length>max)throw new Hata(`En çok ${max} ${ad} eklenebilir.`);
  return out;
}
export function harcamaDogrula(b,bugun){
  b=b||{};
  const istek=bos(b.istek_id)?null:metinDogrula(b.istek_id,"İstek kimliği",80);
  return {istek_id:istek,tutar_kurus:tutarDogrula(b.tutar),aciklama:metinDogrula(b.aciklama,"Açıklama",80),zarf_id:kimlik(b.zarf_id),tarih:gunDogrula(b.tarih,bugun),etiket:bos(b.etiket)?"":metinDogrula(b.etiket,"Etiket",20)};
}
export function gelirDogrula(b,bugun){
  b=b||{};
  return {tutar_kurus:tutarDogrula(b.tutar),aciklama:metinDogrula(b.aciklama,"Açıklama",80),tarih:gunDogrula(b.tarih,bugun)};
}
export function alimDogrula(b,pay,bugun){
  b=b||{};
  const istek=metinDogrula(b.istek_id,"İstek kimliği",80),tutar=tutarDogrula(b.tutar),tarih=gunDogrula(b.tarih,bugun);
  if(tarih>bugun)throw new Hata("Tarih gelecekte olamaz.");
  const komisyon=b.komisyon==null||String(b.komisyon).trim()===""?0:tutarDogrula(b.komisyon,{sifir:true});
  if(komisyon>tutar)throw new Hata("Komisyon ödenen tutardan büyük olamaz.");
  const para=pay.tur==="tl"||pay.tur==="mevduat";
  return {istek,tutar,komisyon,miktar:para?tutar/100:miktarDogrula(b.miktar,ONDALIK[pay.tur],false),ondalik:ONDALIK[pay.tur],tarih,varlikId:pay.tur==="mevduat"?null:kimlik(b.varlik_id)};
}

// Zamanlayıcının önerileri. Kurulumdan (baslangic) önceki günler için öneri üretilmez; aynı anahtar ikinci kez üretilmez.
export function gunlukOneriler(gun,{gelirPlani=[],gelirler=[],abonelikler=[],mevcut=new Set(),bekleyen=[],aksam=false,baslangic,durum}){
  const ay=gun.slice(0,7),cikti=[];
  const ekle=(tur,anahtar,detay)=>{if(!mevcut.has(anahtar)){mevcut.add(anahtar);cikti.push({tur,anahtar,detay});}};
  const uygun=t=>t<=gun&&(!baslangic||t>=baslangic);
  const kapanis=a=>{const k=ayKapanisi(durum(a));if(k.toplam>0||k.kapama.length)ekle("aktarim",`aktarim:${a}`,{ay:a});};
  if(!aksam){
    const calisma=bekleyenDus(durum(ay),bekleyen);
    for(const p of [...gelirPlani].sort((a,b)=>a.gun-b.gun||a.id-b.id)){
      const t=planGunu(ay,p.gun),anahtar=`dagitim:plan:${ay}:${p.id}`;
      if(!uygun(t)||mevcut.has(anahtar))continue;
      if(gelirler.some(g=>g.plan_id===p.id&&g.tarih.slice(0,7)===ay))continue;
      const {kalemler}=dagitimOner(p.tutar_kurus,calisma);
      for(const k of kalemler)calisma.zarflar.find(z=>z.id===k.zarf_id).eksik-=k.tutar;
      ekle("dagitim",anahtar,{ay,tutar:p.tutar_kurus,gelir:{plan_id:p.id,aciklama:p.ad,tarih:t},kalemler});
    }
    for(const a of abonelikler.filter(a=>a.aktif)){
      const t=planGunu(ay,a.gun);
      if(uygun(t))ekle("abonelik",`abonelik:${a.id}:${ay}`,{abonelik_id:a.id,ad:a.ad,tutar:a.tutar_kurus,zarf_id:a.zarf_id,tarih:t});
    }
    const onceki=oncekiAy(ay);
    if(!baslangic||baslangic.slice(0,7)<=onceki)kapanis(onceki);
  }
  if(aksam&&gun===planGunu(ay,31))kapanis(ay);
  return cikti;
}

// Öneriyi uygulayan SQL ifadeleri (tek D1 batch'inde çalışır). Son ifade öneriyi kapatır.
export function uygulaSql(oneri,karar,duzenleme,ctx){
  if(karar!=="onayla"&&karar!=="reddet")throw new Hata("Karar onayla ya da reddet olmalı.");
  const d=oneri.detay,id=oneri.id,ifadeler=[],ekle=(sql,...p)=>ifadeler.push([sql,...p]);
  const dagit=(ay,zarf,tutar)=>ekle("INSERT INTO dagitimlar(ay,zarf_id,tutar_kurus,oneri_id,tarih) VALUES(?,?,?,?,?)",ay,zarf,tutar,id,ctx.bugun);
  if(oneri.tur==="dagitim"){
    if(karar==="onayla"){
      const tutar=duzenleme&&!bos(duzenleme.tutar)?tutarDogrula(duzenleme.tutar):d.tutar;
      const kalemler=duzenleme&&Array.isArray(duzenleme.kalemler)
        ?duzenleme.kalemler.map(k=>({zarf_id:Number(k.zarf_id),tutar:tutarDogrula(k.tutar,{sifir:true})})).filter(k=>k.tutar>0)
        :d.kalemler;
      if(kalemler.some(k=>!ctx.aktifZarf.has(k.zarf_id)))return {eskidi:"Önerideki bir zarf artık yok."};
      if(kalemler.reduce((t,k)=>t+k.tutar,0)>tutar)throw new Hata("Dağıtılan, gelen paradan fazla olamaz.");
      if(d.gelir)ekle("INSERT INTO gelirler(plan_id,tutar_kurus,aciklama,tarih,oneri_id) VALUES(?,?,?,?,?)",d.gelir.plan_id,tutar,d.gelir.aciklama,d.gelir.tarih,id);
      else if(tutar!==d.tutar)ekle("UPDATE gelirler SET tutar_kurus=? WHERE id=?",tutar,d.gelir_id);
      for(const k of kalemler)dagit(d.ay,k.zarf_id,k.tutar);
    }
  }else if(oneri.tur==="abonelik"){
    if(karar==="onayla")ekle("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING",
      `abonelik:${d.abonelik_id}:${d.tarih.slice(0,7)}`,d.tutar,d.ad,ctx.aktifZarf.has(d.zarf_id)?d.zarf_id:null,d.tarih);
  }else if(oneri.tur==="kaydirma"){
    if(karar==="onayla"){
      const k=kaydirmaOner(ctx.durum(d.ay),d.zarf_id);
      if(!k||!k.kaynaklar.length)return {eskidi:"Zarf artık eksi değil ya da kaydırılacak para yok."};
      dagit(d.ay,d.zarf_id,k.kaynaklar.reduce((t,x)=>t+x.tutar,0));
      for(const x of k.kaynaklar)if(x.zarf_id!==null)dagit(d.ay,x.zarf_id,-x.tutar);
    }
  }else if(oneri.tur==="aktarim"){
    const k=ayKapanisi(ctx.durum(d.ay));
    let parcalar=[];
    if(karar==="onayla"&&k.toplam>0){parcalar=merdivenDagit(ctx.merdiven,k.toplam,ctx.mctx);if(!parcalar.length)throw new Hata("Önce hedef merdivenini kur.");}
    for(const x of k.kapama)dagit(d.ay,x.zarf_id,x.tutar);
    for(const x of k.dusum)dagit(d.ay,x.zarf_id,-x.tutar);
    if(parcalar.length){
      for(const x of k.kaynaklar)ekle("INSERT INTO aktarimlar(ay,zarf_id,merdiven_id,tutar_kurus,oneri_id,tarih) VALUES(?,?,?,?,?,?)",d.ay,x.zarf_id,parcalar[0].id,x.tutar,id,ctx.bugun);
      for(const p of parcalar)ekle("UPDATE merdiven SET biriken_kurus=biriken_kurus+? WHERE id=?",p.tutar,p.id);
    }else for(const x of k.kaynaklar)if(x.zarf_id!==null)dagit(d.ay,x.zarf_id,-x.tutar);
  }else if(oneri.tur==="taksit"){
    if(karar==="onayla"){
      if(!(ctx.borclar||[]).some(b=>b.id===d.borc_id))return {eskidi:"Borç artık yok."};
      ekle("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak) VALUES(?,?,?,?,?,'el') ON CONFLICT(istek_id) DO NOTHING",
        `taksit:${d.borc_id}:${d.tarih.slice(0,7)}`,d.tutar,`${d.ad} taksidi`,ctx.aktifZarf.has(d.zarf_id)?d.zarf_id:null,d.tarih);
      ekle(BORC_DUS,d.tutar,d.borc_id);
    }
  }else if(oneri.tur==="yatirim"){
    const y=ctx.yatirim,kalan=planDurumu(ctx.merdiven,y.paylar,y.basamakId).paylasilmamis;
    if(karar==="onayla"){
      if(!y.paylar.length||!(kalan>0))return {eskidi:"Paylaştırılacak para ya da pay yok."};
      for(const x of bol(kalan,y.paylar))if(x.tutar>0)ekle("UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus+? WHERE id=?",x.tutar,x.pay_id);
      ekle("UPDATE oneriler SET anahtar=anahtar||':tamam:'||id WHERE id=?",id); // aynı tutar yeniden sorulabilsin
    }else{
      // Yalnız reddedilen güncel tutar o ay susturulur.
      const k=`yatirim:${ctx.bugun.slice(0,7)}:${kalan}`;
      ekle("UPDATE oneriler SET anahtar=anahtar||':eski:'||id WHERE anahtar=? AND id<>?",k,id);
      ekle("UPDATE oneriler SET anahtar=? WHERE id=?",k,id);
    }
  }else throw new Hata("Bilinmeyen öneri türü.");
  ekle("UPDATE oneriler SET durum=?,karar=? WHERE id=?",karar==="onayla"?"onaylandi":"reddedildi",ctx.simdi,id);
  return {ifadeler};
}

// Kartta gösterilecek metin ve satırlar. Kaydırma ve kapanış tutarları güncel veriden hesaplanır.
export function oneriGorunum(o,{durum,zarfAd,merdiven,mctx,yatirim}){
  const d=o.detay,ad=id=>id==null?"Atanmamış":zarfAd.get(id)||"Silinmiş zarf";
  const temel={id:o.id,tur:o.tur,duzenlenebilir:false,aciklama:""};
  const satir=x=>({zarf_id:x.zarf_id,ad:ad(x.zarf_id),tutar:x.tutar});
  if(o.tur==="dagitim"){
    const dag=d.kalemler.reduce((t,k)=>t+k.tutar,0),satirlar=d.kalemler.map(satir);
    if(d.tutar-dag>0)satirlar.push({zarf_id:null,ad:"Atanmamış",tutar:d.tutar-dag});
    return {...temel,baslik:d.gelir?`${d.gelir.aciklama}: ${tl(d.tutar)} geldi mi?`:`${tl(d.tutar)} geldi`,
      aciklama:d.gelir?"Geldiyse şöyle dağıtayım mı? Tutar farklıysa Düzenle'ye bas.":"Şöyle dağıtayım mı?",
      satirlar,toplam:d.tutar,tutar:d.tutar,duzenlenebilir:true};
  }
  if(o.tur==="abonelik")return {...temel,baslik:`${d.ad} ${tl(d.tutar)} çekildi mi?`,aciklama:"Onaylarsan zarftan düşerim.",satirlar:[satir({zarf_id:d.zarf_id,tutar:d.tutar})],toplam:d.tutar};
  if(o.tur==="kaydirma"){
    const k=kaydirmaOner(durum(d.ay),d.zarf_id);
    if(!k)return {...temel,baslik:`${ad(d.zarf_id)} artık eksi değil`,aciklama:"Reddedip kapatabilirsin.",satirlar:[],toplam:0};
    const top=k.kaynaklar.reduce((t,x)=>t+x.tutar,0);
    return {...temel,baslik:`${ad(d.zarf_id)} zarfı ${tl(top+k.karsilanamayan)} eksi`,
      aciklama:k.karsilanamayan>0?`Kaydırılacak para yetmiyor: ${tl(k.karsilanamayan)} açık kalır.`:"Şuradan kaydırayım mı?",
      satirlar:k.kaynaklar.map(satir),toplam:top};
  }
  if(o.tur==="aktarim"){
    const k=ayKapanisi(durum(d.ay)),hedef=merdivenDurumu(merdiven,mctx).find(b=>!b.tamam);
    const eksi=k.kapama.length?` Eksi zarflar (${k.kapama.map(x=>ad(x.zarf_id)).join(", ")}) önce kapatılır.`:"";
    return {...temel,baslik:`${ayAdi(d.ay)} kapanışı: ${tl(k.toplam)} hedefe aktarılsın mı?`,
      aciklama:`${hedef?`Hedef: ${hedef.ad}.`:"Tüm basamaklar tamam; son basamağa eklenir."} Reddedersen kalanlar Atanmamış'a döner.${eksi}`,
      satirlar:k.kaynaklar.map(satir),toplam:k.toplam};
  }
  if(o.tur==="taksit"){
    const son=d.kalan_taksit_sonra===0?"bu son taksit.":d.kalan_taksit_sonra==null?"kalan tutar düşer.":`${d.kalan_taksit_sonra} taksit kalır.`;
    return {...temel,baslik:`${d.ad} taksidi ${tl(d.tutar)} ödendi mi?`,aciklama:`Onaylarsan ${ad(d.zarf_id)} zarfından düşerim; ${son}`,satirlar:[satir({zarf_id:d.zarf_id,tutar:d.tutar})],toplam:d.tutar};
  }
  if(o.tur==="yatirim"){
    const y=yatirim||{paylar:[],basamakId:null},kalan=planDurumu(merdiven,y.paylar,y.basamakId).paylasilmamis;
    if(!y.paylar.length||!(kalan>0))return {...temel,baslik:"Paylaştırılacak yatırım parası yok",aciklama:"Reddedip kapatabilirsin.",satirlar:[],toplam:0};
    return {...temel,baslik:`${tl(kalan)} planına göre bölünsün mü?`,aciklama:"Paylar senin yatırım planından. Reddedersen para basamakta kalır.",
      satirlar:bol(kalan,y.paylar).map(x=>({zarf_id:null,ad:x.ad,tutar:x.tutar})),toplam:kalan};
  }
  return {...temel,baslik:"Bilinmeyen öneri",satirlar:[],toplam:0};
}
