// Aylık plan ("kendi fonumuz"): kullanıcının seçtiği bültenin ve endeks ağırlıklarının mekanik takibi (saf; ağ ve D1 yok).
// Hiçbir varlık burada seçilmez: hisseler kaynaktaki sıralamadan gelir. Tavsiye değil, hesap.
// Spec: 2026-12-07-diogenes-aylik-plan-design.md
import {Hata,ayAdi} from "./core.js";
import {bol} from "./yatirim.js";

const sayi=v=>typeof v==="number"&&Number.isFinite(v);
const AY=/^\d{4}-(0[1-9]|1[0-2])$/,GUN=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const sonrakiAy=ay=>{const [y,m]=ay.split("-").map(Number);return m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,"0")}`;};
function grup(o,alanlar,ad){
  if(!o||typeof o!=="object")throw new Hata(`${ad} eksik.`);
  const d=alanlar.map(a=>o[a]);
  if(!d.every(x=>sayi(x)&&x>=0))throw new Hata(`${ad} değerleri geçersiz.`);
  const t=d.reduce((a,b)=>a+b,0);
  if(Math.abs(t-100)>0.05)throw new Hata(`${ad} toplamı 100 değil.`);
  return Object.fromEntries(alanlar.map((a,i)=>[a,d[i]]));
}
export function aylikPlanDogrula(b,bugun){
  if(!b||typeof b!=="object")throw new Hata("Plan okunamadı.");
  const buAy=bugun.slice(0,7);
  if(!AY.test(String(b.ay))||(b.ay!==buAy&&b.ay!==sonrakiAy(buAy)))throw new Hata("Plan ayı geçersiz.");
  const k=b.kaynak||{};
  for(const a of ["bulten_url","agirlik_url"])if(typeof k[a]!=="string"||!k[a].startsWith("https://")||k[a].length>500)throw new Hata("Kaynak bağlantısı geçersiz.");
  for(const a of ["bulten_tarihi","agirlik_tarihi"])if(!GUN.test(String(k[a])))throw new Hata("Kaynak tarihi geçersiz.");
  const ust=grup(b.ust,["fon","mevduat"],"Üst dağılım");
  const fon_ici=grup(b.fon_ici,["tl_hisse","tl_faiz","kiymetli_maden","yabanci_hisse"],"Fon içi dağılım");
  if(!Array.isArray(b.hisseler)||b.hisseler.length!==10)throw new Hata("Hisse listesi 10 kalem olmalı.");
  const hisseler=b.hisseler.map(x=>{
    const kod=String(x?.kod??"").trim().toUpperCase();
    if(!/^[A-Z0-9]{2,12}$/.test(kod))throw new Hata(`Hisse kodu geçersiz: ${kod.slice(0,12)}`);
    if(!(sayi(x.agirlik)&&x.agirlik>0))throw new Hata(`Hisse ağırlığı geçersiz: ${kod}`);
    return {kod,agirlik:x.agirlik};
  });
  if(new Set(hisseler.map(x=>x.kod)).size!==10)throw new Hata("Hisse kodları tekrar ediyor.");
  return {ay:b.ay,kaynak:{bulten_url:k.bulten_url,bulten_tarihi:k.bulten_tarihi,agirlik_url:k.agirlik_url,agirlik_tarihi:k.agirlik_tarihi},ust,fon_ici,hisseler};
}
// Kullanıcının eşleme kuralı: faiz → mevduat, kıymetli maden → gram altın, yabancı hisse → USD, TL hisse → 10 hisse (ağırlıkla).
export function aylikPaylar(p){
  const f=p.ust.fon,hT=p.hisseler.reduce((t,x)=>t+x.agirlik,0);
  const ham=[
    {ad:"Mevduat",tur:"mevduat",kod:"",y:p.ust.mevduat+f*p.fon_ici.tl_faiz/100},
    {ad:"Gram altın",tur:"altin_gram",kod:"GRAM",y:f*p.fon_ici.kiymetli_maden/100},
    {ad:"Dolar",tur:"doviz",kod:"USDTRY",y:f*p.fon_ici.yabanci_hisse/100},
    ...[...p.hisseler].sort((a,b)=>b.agirlik-a.agirlik).map(x=>({ad:x.kod,tur:"hisse",kod:`BIST:${x.kod}`,y:f*p.fon_ici.tl_hisse/100*x.agirlik/hT})),
  ].map(x=>({...x,yy:Math.round(x.y*100)})).filter(x=>x.yy>0);
  let b=0;ham.forEach((x,i)=>{if(x.yy>ham[b].yy)b=i;});
  ham[b].yy+=10000-ham.reduce((t,x)=>t+x.yy,0);
  return ham.map((x,i)=>({ad:x.ad,tur:x.tur,kod:x.kod,oran:x.yy/100,sira:i+1}));
}
export function planYokHatirlatma(gun,{buAyVar,herhangiVar},gonderilmis){
  const anahtar=`aylikplan:yok:${gun.slice(0,7)}`;
  if(Number(gun.slice(8))<7||buAyVar||!herhangiVar||gonderilmis.has(anahtar))return null;
  return {anahtar,baslik:"Aylık plan",metin:"Bu ayın planı gelmedi; paylar eskisi gibi."};
}
export function planHataBildirimi(bugun,neden,gonderilmis){
  const anahtar=`aylikplan:hata:${bugun.slice(0,7)}:${neden}`.slice(0,100);
  if(gonderilmis.has(anahtar))return null;
  return {anahtar,baslik:"Aylık plan",metin:`Aylık plan okunamadı: ${neden}`};
}
const anahtarOf=p=>`${p.tur}|${p.kod}`;
// Mevcut paylarla yeni paylar tür+kod ile eşleşir; aynı tür+kodda birden çok satır varsa en küçük kimlik eşleşir, gerisi silinir.
export function eslestir(paylar,yeni){
  const kalan=[...paylar].sort((a,b)=>a.id-b.id),eslesen=[],eklenen=[];
  for(const y of yeni){
    const i=kalan.findIndex(p=>anahtarOf(p)===anahtarOf(y));
    if(i<0)eklenen.push(y);else eslesen.push({id:kalan.splice(i,1)[0].id,y});
  }
  return {eslesen,eklenen,silinen:kalan};
}
// Çıkan payların bekleyeni buraya aktarılır: mevduat, yoksa en büyük pay.
const aktarimHedefi=yeni=>yeni.find(y=>y.tur==="mevduat")||yeni.reduce((a,b)=>b.oran>a.oran?b:a);
export function planKarsilastir(plan,paylar,varliklar,aylik=null){
  const yeni=aylikPaylar(plan),{eslesen,silinen}=eslestir(paylar,yeni),eski=new Map(eslesen.map(e=>[e.y,paylar.find(p=>p.id===e.id).oran]));
  const tlMap=aylik>0?new Map(bol(aylik,yeni.map((y,i)=>({...y,id:i}))).map(x=>[x.pay_id,x.tutar])):null;
  const kodlar=new Set([...yeni,...varliklar].map(r=>r.kod).filter(k=>k.includes(":")));
  return {ay:plan.ay,baslik:`${ayAdi(plan.ay)} planı hazır (Yapı Kredi, ${plan.kaynak.bulten_tarihi} bülteni)`,kaynak:plan.kaynak,
    satirlar:yeni.map((y,i)=>({ad:y.ad,eski:eski.has(y)?eski.get(y):null,yeni:y.oran,tl:tlMap?tlMap.get(i):null})),
    cikan:silinen.map(p=>({ad:p.ad,oran:p.oran})),
    aktarim:silinen.filter(p=>p.bekleyen_kurus>0).map(p=>({ad:p.ad,tutar:p.bekleyen_kurus})),
    hedef:aktarimHedefi(yeni).ad,
    engel:kodlar.size>20?"Varlıklar ve yatırım planında en çok 20 farklı fon/hisse kodu olabilir.":null};
}
export function planKaydetSql(p,simdi){
  return [
    ["UPDATE aylik_plan SET durum='gecildi',karar=? WHERE ay<? AND durum='bekliyor'",simdi,p.ay],
    ["INSERT INTO aylik_plan(ay,govde,durum,geldi) VALUES(?,?,'bekliyor',?) ON CONFLICT(ay) DO UPDATE SET govde=excluded.govde,geldi=excluded.geldi WHERE aylik_plan.durum='bekliyor'",p.ay,JSON.stringify(p),simdi],
  ];
}
// Tek batch: her ifade planın hâlâ "bekliyor" olmasına bağlı; durum en son değişir. İkinci "Uygula" hiçbir şey yazmaz (son ifade 0 satır).
// Aktarım hedefi MIN(id): eşleşmişse o satır, yeni eklendiyse INSERT'ten sonra gelen tek satır (silmeler INSERT'lerden sonra).
export function aylikUygulaSql(ay,paylar,yeni,simdi){
  const G="EXISTS(SELECT 1 FROM aylik_plan WHERE ay=? AND durum='bekliyor')";
  const {eslesen,eklenen,silinen}=eslestir(paylar,yeni),h=aktarimHedefi(yeni),st=[];
  for(const {id,y} of eslesen)st.push([`UPDATE yatirim_pay SET ad=?,oran=?,sira=? WHERE id=? AND ${G}`,y.ad,y.oran,y.sira,id,ay]);
  for(const y of eklenen)st.push([`INSERT INTO yatirim_pay(ad,tur,kod,oran,sira) SELECT ?,?,?,?,? WHERE ${G}`,y.ad,y.tur,y.kod,y.oran,y.sira,ay]);
  for(const p of silinen){
    st.push([`UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus+COALESCE((SELECT bekleyen_kurus FROM yatirim_pay WHERE id=?),0) WHERE id=(SELECT MIN(id) FROM yatirim_pay WHERE tur=? AND kod=?) AND ${G}`,p.id,h.tur,h.kod,ay]);
    st.push([`DELETE FROM yatirim_pay WHERE id=? AND ${G}`,p.id,ay]);
  }
  // Arada başka bir kayıt payları değiştirdiyse toplam %100 tutmaz: govde NULL olur, NOT NULL hatası bütün partiyi geri alır.
  st.push(["UPDATE aylik_plan SET durum='uygulandi',karar=?,govde=CASE WHEN (SELECT CAST(ROUND(SUM(oran)*100) AS INTEGER) FROM yatirim_pay)=10000 THEN govde ELSE NULL END WHERE ay=? AND durum='bekliyor'",simdi,ay]);
  return st;
}
export const aylikGecSql=(ay,simdi)=>["UPDATE aylik_plan SET durum='gecildi',karar=? WHERE ay=? AND durum='bekliyor'",simdi,ay];
