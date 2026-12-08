// Diogenes sunucusu (Cloudflare Worker + D1). Tek kullanıcı: şifreli giriş, imzalı çerez.
// Bütün hesaplar src/core.js'te (saf, testli); burası yalnız HTTP, D1 ve zamanlayıcı.
import {Hata,ayAdi,istanbulGun,durumOlusturucu,bekleyenDus,merdivenDurumu,dagitimOner,gunlukOneriler,uygulaSql,oneriGorunum,listeDogrula,LISTE_SUTUNLARI,harcamaDogrula,gelirDogrula,alimDogrula,gecerliGun,tl,metinDogrula,gunEkle,tutarDogrula} from "./core.js";
import {panoGorunum,seritOlustur,karne,ozetMetni,piyasaGovdeDogrula,uzunDegisim} from "./piyasa.js";
import {zarfAdiCoz,zarfBul,esleKelimeleri,planBul,bugunCevabi} from "./dazai.js";
import {karneHesapla,dokum,sikHarcamalar,gecmisTahmin,uyariKontrol,karneBildirimi,harcamaHizi,zarfTahmini} from "./harcama.js";
import {degerle,politikaKontrol,tufeYillik} from "./varlik.js";
import {taksitOnerileri,otomatikAylik,taksitEslesme,BORC_DUS,taksitGeriAlSql} from "./borc.js";
import {planDurumu,yatirimOnerisi,payKontrol,alimSql,hatirlatma,payGorunum,yatirimKarnesi,fiyatSql} from "./yatirim.js";
import {aylikPlanDogrula,aylikPaylar,planKarsilastir,planKaydetSql,aylikUygulaSql,aylikGecSql,planYokHatirlatma,planHataBildirimi} from "./aylikplan.js";
import Anthropic from "@anthropic-ai/sdk";
import {aracGirdisi,harcamaSuz,taslakOzeti,asistanDongusu,sohbetDolu,GUNLUK_SORU,SOHBET_TUR,MESAJ_MAX} from "./asistan.js";

const COOKIE="diogenes_oturum",SESSION_SECONDS=180*24*3600,MAX_GOVDE=64*1024;
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
async function sign(secret,payload){const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(await crypto.subtle.sign("HMAC",k,enc.encode(payload)))}
async function safeEqual(a,b){const [x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));const l=new Uint8Array(x),r=new Uint8Array(y);let d=0;for(let i=0;i<l.length;i++)d|=l[i]^r[i];return d===0}
async function createSession(secret){const exp=String(Math.floor(Date.now()/1000)+SESSION_SECONDS);return `${exp}.${await sign(secret,exp)}`}
async function verifySession(secret,token){if(!secret||!token)return false;const [exp,sig,...rest]=token.split(".");if(rest.length||!/^\d{1,12}$/.test(exp||"")||!sig)return false;if(Number(exp)*1000<=Date.now())return false;return safeEqual(sig,await sign(secret,exp))}
const cookieOf=(req,name)=>{const m=(req.headers.get("cookie")||"").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));return m?decodeURIComponent(m[1]):undefined};
const json=(v,status=200,extra={})=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...extra}});
const nowIso=()=>new Date().toISOString();
async function govde(req){const len=Number(req.headers.get("content-length")||0);if(len>MAX_GOVDE)throw new Hata("İstek çok büyük.");const t=await req.text();if(t.length>MAX_GOVDE)throw new Hata("İstek çok büyük.");try{return t?JSON.parse(t):{}}catch{throw new Hata("Geçersiz istek.")}}
function sameOrigin(req){const o=req.headers.get("origin");return !o||o===new URL(req.url).origin}

async function login(req,env){
  if(!sameOrigin(req))return json({error:"İstek reddedildi."},403);
  const ip=req.headers.get("cf-connecting-ip")||"?",since=new Date(Date.now()-15*60000).toISOString();
  await env.DB.prepare("DELETE FROM login_attempts WHERE at<?").bind(new Date(Date.now()-86400000).toISOString()).run();
  // Deneme önce yazılır, sonra sayılır: aynı anda gelen istekler sınırı aşamaz.
  const at=nowIso()+"#"+crypto.randomUUID();
  await env.DB.prepare("INSERT INTO login_attempts(address,at) VALUES(?,?)").bind(ip,at).run();
  const n=await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE address=? AND at>?").bind(ip,since).first();
  if(n&&n.n>8)return json({error:"Çok fazla deneme. 15 dakika sonra tekrar dene."},429);
  let password="";try{password=String((await govde(req)).password||"")}catch{return json({error:"Geçersiz istek."},400)}
  if(!env.AUTH_PASSWORD||!password||!(await safeEqual(password,env.AUTH_PASSWORD)))return json({error:"Şifre yanlış."},401);
  await env.DB.prepare("DELETE FROM login_attempts WHERE address=? AND at=?").bind(ip,at).run();
  return json({ok:true},200,{"Set-Cookie":`${COOKIE}=${await createSession(env.SESSION_SECRET)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`});
}

const hepsi=async(env,sql,...p)=>(await env.DB.prepare(sql).bind(...p).all()).results;
async function veriYukle(env){
  const q=s=>hepsi(env,s);
  const [zarflar,gelirler,dagitimlar,harcamalar,aktarimlar,gelirPlani,abonelikler,borclar,birikimler,merdiven,ayarSatir,izleme,varliklar,politika,yatirimPay]=await Promise.all([
    q("SELECT * FROM zarflar"),q("SELECT * FROM gelirler"),q("SELECT * FROM dagitimlar"),q("SELECT * FROM harcamalar"),q("SELECT * FROM aktarimlar"),
    q("SELECT * FROM gelir_plani ORDER BY gun,id"),q("SELECT * FROM abonelikler ORDER BY gun,id"),q("SELECT * FROM borclar ORDER BY id"),
    q("SELECT * FROM birikimler ORDER BY id"),q("SELECT * FROM merdiven ORDER BY sira,id"),q("SELECT * FROM ayarlar"),q("SELECT * FROM izleme ORDER BY sira,id"),q("SELECT * FROM varliklar ORDER BY sira,id"),q("SELECT * FROM politika ORDER BY id"),q("SELECT * FROM yatirim_pay ORDER BY sira,id")]);
  const v={zarflar,gelirler,dagitimlar,harcamalar,aktarimlar,gelirPlani,abonelikler,borclar,birikimler,merdiven,izleme,varliklar,politika,yatirimPay,ayarlar:Object.fromEntries(ayarSatir.map(r=>[r.anahtar,r.deger]))};
  v.durum=durumOlusturucu(v,istanbulGun(new Date()).slice(0,7));
  v.bekleyen=(await hepsi(env,"SELECT detay_json FROM oneriler WHERE tur='dagitim' AND durum='bekliyor'")).map(r=>JSON.parse(r.detay_json));
  v.dagitimDurumu=ay=>bekleyenDus(v.durum(ay),v.bekleyen);
  v.mctx={aylikToplam:zarflar.filter(z=>z.aktif).reduce((t,z)=>t+z.aylik_kurus,0),borcToplam:borclar.reduce((t,b)=>t+b.kalan_kurus,0)};
  v.yatirim={paylar:yatirimPay,basamakId:Number(v.ayarlar.yatirim_basamak)||null};
  v.aktifZarf=new Set(zarflar.filter(z=>z.aktif).map(z=>z.id));
  return v;
}
const oneriEkle=(env,tur,anahtar,detay)=>env.DB.prepare("INSERT INTO oneriler(tur,anahtar,detay_json,olusturma) VALUES(?,?,?,?) ON CONFLICT(anahtar) DO NOTHING").bind(tur,anahtar,JSON.stringify(detay),nowIso()).run();

const planYaniti=v=>({...planDurumu(merdivenDurumu(v.merdiven,v.mctx),v.yatirimPay,v.yatirim.basamakId),paylar:v.yatirimPay});
const payAyar=v=>({altSinir:Number(v.ayarlar.yatirim_alt_sinir||0),aylik:v.ayarlar.yatirim_aylik?Number(v.ayarlar.yatirim_aylik):null});
// Payların son 10 gündeki geçerli fiyatı (en yenisi kazanır); bayat ya da şüpheli fiyat yok sayılır.
async function payFiyatlari(env,paylar,bugun){
  const q=fiyatSql(paylar.map(p=>p.kod),gunEkle(bugun,-10));if(!q)return {};
  const r=await hepsi(env,...q);
  return Object.fromEntries(r.map(x=>[x.kod,{deger:x.deger,gun:x.gun}]));
}
const yatirimKarneSatiri=async(env,a)=>yatirimKarnesi(await hepsi(env,"SELECT tarih,tutar_kurus,komisyon_kurus FROM yatirim_alim WHERE tarih LIKE ?",a+"%"),a);
const planMetni=v=>{const y=planYaniti(v);return {basamak:y.basamak_ad,basamakta:tl(y.havuz),bekleyen:tl(y.bekleyen),paylasilmamis:tl(y.paylasilmamis),onceki_basamak:y.onceki&&{ad:y.onceki.ad,kalan:y.onceki.kalan==null?null:tl(y.onceki.kalan)},paylar:y.paylar.map(p=>({ad:p.ad,tur:p.tur,kod:p.kod,oran_yuzde:p.oran,bekleyen:tl(p.bekleyen_kurus)}))};};
async function varlikDurumu(env,v,bugun){
  const kodlar=[...new Set(v.varliklar.map(x=>x.kod).filter(Boolean))];
  const fiyatSatir=kodlar.length?await hepsi(env,`SELECT p.kod,p.deger,p.gun FROM piyasa p JOIN (SELECT kod,MAX(gun) AS g FROM piyasa WHERE durum='ok' AND kod IN (${kodlar.map(()=>"?").join(",")}) GROUP BY kod) s ON p.kod=s.kod AND p.gun=s.g`,...kodlar):[];
  const tufe=await hepsi(env,"SELECT ay,deger FROM piyasa_aylik WHERE kod='TUFE' ORDER BY ay");
  const mevduatSon=await env.DB.prepare("SELECT deger FROM piyasa_aylik WHERE kod='MEVDUAT' ORDER BY ay DESC LIMIT 1").first();
  const deg=degerle(v.varliklar,Object.fromEntries(fiyatSatir.map(r=>[r.kod,{deger:r.deger,gun:r.gun}])),bugun,tufe);
  return {varlik:{...deg,politika:politikaKontrol(deg,v.politika,v.mctx.aylikToplam)},piyasaVarsayim:{tufeYillik:tufeYillik(tufe),mevduat:mevduatSon?mevduatSon.deger:null}};
}
async function durumYaniti(env,ay,bugun){
  const v=await veriYukle(env),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad]));
  const bekleyen=await hepsi(env,"SELECT * FROM oneriler WHERE durum='bekliyor' ORDER BY id");
  const esleme=(await hepsi(env,"SELECT kelime,zarf_id FROM zarf_eslemeleri")).map(r=>[r.kelime,r.zarf_id]);
  const vd=await varlikDurumu(env,v,bugun);
  const ap=await env.DB.prepare("SELECT govde FROM aylik_plan WHERE durum='bekliyor' ORDER BY ay DESC LIMIT 1").first();
  const pa=payAyar(v),pf=await payFiyatlari(env,v.yatirimPay,bugun);
  return {bugun,ay,kurulum:v.ayarlar.kurulum==="1",getiri:Number(v.ayarlar.getiri||"0"),durum:v.durum(ay),
    oneriler:bekleyen.map(r=>oneriGorunum({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim})),
    merdiven:merdivenDurumu(v.merdiven,v.mctx),zarflar:v.zarflar,gelirPlani:v.gelirPlani,abonelikler:v.abonelikler,borclar:v.borclar,birikimler:v.birikimler,aylikToplam:v.mctx.aylikToplam,izleme:v.izleme,serit:seritOlustur(await hepsi(env,"SELECT * FROM piyasa WHERE kod IN ('USDTRY','GRAM','XU100') AND gun>=?",gunEkle(bugun,-10)),bugun),sik:sikHarcamalar(v.harcamalar,bugun),tahmin:{esleme,gecmis:gecmisTahmin(v.harcamalar,bugun)},varlik:vd.varlik,varliklar:v.varliklar,politika:v.politika,yatirim:{...planYaniti(v),...pa,gorunum:payGorunum(v.yatirimPay,{fiyatlar:pf,...pa})},aylikPlan:ap?planKarsilastir(JSON.parse(ap.govde),v.yatirimPay,v.varliklar,pa.aylik):null,piyasaVarsayim:vd.piyasaVarsayim};
}
async function zarfKontrol(env,zarfId){
  if(zarfId==null)return;
  const z=await env.DB.prepare("SELECT aktif FROM zarflar WHERE id=?").bind(zarfId).first();
  if(!z||!z.aktif)throw new Hata("Zarf bulunamadı.");
}
// Otomatik zarfların aylığı bağlı borç ve aboneliklerden hesaplanır (borç takibi spec §2.4).
const taksitOdenmis=v=>new Map(v.harcamalar.filter(h=>h.istek_id.startsWith("taksit:")).map(h=>[h.istek_id,h.tutar_kurus]));
// aylik_kurus tek değerdir ve bu ayın tutarıdır: hesap her zaman bugünün ayıyla yapılır (eski ayın kartı onaylansa da).
async function otomatikYaz(env,v){
  const ay=istanbulGun(new Date()).slice(0,7),odenmis=taksitOdenmis(v),st=[];
  for(const z of v.zarflar.filter(z=>z.aktif&&z.otomatik)){
    const t=otomatikAylik(z.id,ay,{borclar:v.borclar,abonelikler:v.abonelikler,odenmis});
    if(t!==z.aylik_kurus)st.push(env.DB.prepare("UPDATE zarflar SET aylik_kurus=? WHERE id=?").bind(t,z.id));
  }
  if(st.length)await env.DB.batch(st);
  return st.length>0;
}
// Taksit olarak işlenmiş istek (Dazai, asistan, ekran): yeniden deneme ikinci harcama yazmaz.
const taksitIstegi=async(env,...ids)=>{for(const id of ids.filter(Boolean))if(await env.DB.prepare("SELECT 1 AS x FROM taksit_istek WHERE istek_id=?").bind(id).first())return true;return false;};
// Harcama bir taksitse iki kez sayılmaz: bekleyen kart onaylanır ya da taksit doğrudan işlenir (borç takibi spec §2.5).
// zarfId verildiyse ve borcun zarfından farklıysa taksit sayılmaz. İşlenirse Diyar'a söylenecek cümle, değilse null döner.
async function taksitIsle(env,v,h,istek,zarfId,bugun){
  const ay=h.tarih.slice(0,7);
  const bekleyen=(await hepsi(env,"SELECT id,detay_json FROM oneriler WHERE tur='taksit' AND durum='bekliyor' AND anahtar LIKE ?",`taksit:%:${ay}`)).map(r=>({id:r.id,detay:JSON.parse(r.detay_json)}));
  const e=taksitEslesme(h,{borclar:v.borclar,bekleyen});
  if(!e||(zarfId!=null&&e.borc.zarf_id!=null&&zarfId!==e.borc.zarf_id))return null;
  const tk=`taksit:${e.borc.id}:${ay}`,sonra=e.borc.kalan_taksit==null?"":` ${Math.max(0,e.borc.kalan_taksit-1)} taksit kaldı.`;
  const kaydet=()=>env.DB.prepare("INSERT INTO taksit_istek(istek_id,harcama_istek,tarih) VALUES(?,?,?) ON CONFLICT(istek_id) DO NOTHING").bind(istek,tk,bugun).run();
  const islenmis=async()=>!!(await env.DB.prepare("SELECT 1 AS x FROM harcamalar WHERE istek_id=?").bind(tk).first());
  if(e.oneri_id){
    const r=await oneriUygula(env,e.oneri_id,"onayla",null,bugun);
    if(r.status===200){await kaydet();return `${e.borc.ad} taksidi ödendi olarak işlendi.${sonra}`;}
    if(await islenmis()){await kaydet();return `${e.borc.ad} taksidi bu ay zaten işlenmiş.`;}
    return null;
  }
  if(await islenmis()){await kaydet();return `${e.borc.ad} taksidi bu ay zaten işlenmiş.`;}
  const zid=v.aktifZarf.has(e.borc.zarf_id)?e.borc.zarf_id:null;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak,etiket) VALUES(?,?,?,?,?,'dazai',?) ON CONFLICT(istek_id) DO NOTHING").bind(tk,h.tutar_kurus,`${e.borc.ad} taksidi`,zid,h.tarih,h.etiket||""),
    env.DB.prepare(BORC_DUS).bind(h.tutar_kurus,e.borc.id),
    env.DB.prepare("INSERT INTO taksit_istek(istek_id,harcama_istek,tarih) VALUES(?,?,?) ON CONFLICT(istek_id) DO NOTHING").bind(istek,tk,bugun)]);
  await otomatikYaz(env,await veriYukle(env));
  if(zid!=null)await eksiKontrol(env,ay,zid,"taksit-"+istek);
  return `${e.borc.ad} taksidi ödendi olarak işlendi.${sonra}`;
}
async function eksiKontrol(env,ay,zarfId,ref){
  if(zarfId==null)return;
  const v=await veriYukle(env),z=v.durum(ay).zarflar.find(z=>z.id===zarfId);
  if(!z||z.kalan>=0)return;
  const var_=await env.DB.prepare("SELECT 1 AS x FROM oneriler WHERE durum='bekliyor' AND anahtar LIKE ?").bind(`kaydirma:${ay}:${zarfId}:%`).first();
  if(!var_)await oneriEkle(env,"kaydirma",`kaydirma:${ay}:${zarfId}:${ref}`,{ay,zarf_id:zarfId});
}
async function harcamaEkle(env,b,bugun,ctx){
  const h=harcamaDogrula(b,bugun);await zarfKontrol(env,h.zarf_id);
  const istek=h.istek_id||crypto.randomUUID();
  if(await taksitIstegi(env,istek))return {ok:true,mesaj:"Bu kayıt zaten yapılmış."};
  const tsk=await taksitIsle(env,await veriYukle(env),h,istek,h.zarf_id,bugun);
  if(tsk)return {ok:true,mesaj:tsk};
  await env.DB.prepare("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak,etiket) VALUES(?,?,?,?,?,'el',?) ON CONFLICT(istek_id) DO NOTHING").bind(istek,h.tutar_kurus,h.aciklama,h.zarf_id,h.tarih,h.etiket).run();
  const row=await env.DB.prepare("SELECT id,zarf_id,tarih FROM harcamalar WHERE istek_id=?").bind(istek).first();
  await eksiKontrol(env,row.tarih.slice(0,7),row.zarf_id,row.id);
  arkada(ctx,uyariGonder(env,row.zarf_id,row.tarih,bugun));
  return {ok:true,id:row.id};
}
// Taksit harcaması silinirse borç geri artar ve otomatik zarf yeniden hesaplanır (borç takibi spec §6).
async function harcamaSil(env,b){
  const h=await env.DB.prepare("SELECT id,istek_id,tutar_kurus FROM harcamalar WHERE id=?").bind(Number(b.id)).first();
  if(!h)return {ok:true};
  const geri=taksitGeriAlSql(h);
  if(!geri){await env.DB.prepare("DELETE FROM harcamalar WHERE id=?").bind(h.id).run();return {ok:true};}
  await env.DB.batch(geri.map(([s,...p])=>env.DB.prepare(s).bind(...p)));
  await otomatikYaz(env,await veriYukle(env));
  return {ok:true,mesaj:"Taksit silindi; borcun kalanı geri arttı."};
}
async function harcamaDuzenle(env,b,bugun,ctx){
  const id=Number(b.id),h=harcamaDogrula({...b,istek_id:null},bugun);
  const eski=await env.DB.prepare("SELECT zarf_id FROM harcamalar WHERE id=?").bind(id).first();
  if(!eski)throw new Hata("Harcama bulunamadı.");
  if(h.zarf_id!==eski.zarf_id)await zarfKontrol(env,h.zarf_id);
  const r=await env.DB.prepare("UPDATE harcamalar SET tutar_kurus=?,aciklama=?,zarf_id=?,tarih=? WHERE id=?").bind(h.tutar_kurus,h.aciklama,h.zarf_id,h.tarih,id).run();
  if(!r.meta.changes)throw new Hata("Harcama bulunamadı.");
  await eksiKontrol(env,h.tarih.slice(0,7),h.zarf_id,id);
  arkada(ctx,uyariGonder(env,h.zarf_id,h.tarih,bugun));
  return {ok:true};
}
async function gelirEkle(env,b,bugun,istek=null,planId=null){
  const g=gelirDogrula(b,bugun);
  const r=await env.DB.prepare("INSERT INTO gelirler(tutar_kurus,aciklama,tarih,istek_id,plan_id) VALUES(?,?,?,?,?)").bind(g.tutar_kurus,g.aciklama,g.tarih,istek,planId).run();
  const id=r.meta.last_row_id,ay=g.tarih.slice(0,7),v=await veriYukle(env),anahtar=`dagitim:gelir:${id}`;
  await oneriEkle(env,"dagitim",anahtar,{ay,tutar:g.tutar_kurus,gelir_id:id,kalemler:dagitimOner(g.tutar_kurus,v.dagitimDurumu(ay)).kalemler});
  const o=await env.DB.prepare("SELECT id,detay_json FROM oneriler WHERE anahtar=?").bind(anahtar).first();
  return {ok:true,id,oneri:o?{id:o.id,detay:JSON.parse(o.detay_json)}:null};
}
// Ö4: gelir düzenlenince ya da silinince bekleyen dağıtım önerisi eskir; düzenlemede yeni tutarla yeniden üretilir.
async function gelirOnerisiYenile(env,id,g){
  const anahtar=`dagitim:gelir:${id}`;
  await env.DB.prepare("UPDATE oneriler SET durum='eskidi',anahtar=anahtar||':eski:'||id,karar=? WHERE anahtar=? AND durum='bekliyor'").bind(nowIso(),anahtar).run();
  const kalan=await env.DB.prepare("SELECT 1 AS x FROM oneriler WHERE anahtar=?").bind(anahtar).first();
  if(!g||kalan)return;
  const ay=g.tarih.slice(0,7),v=await veriYukle(env);
  await oneriEkle(env,"dagitim",anahtar,{ay,tutar:g.tutar_kurus,gelir_id:id,kalemler:dagitimOner(g.tutar_kurus,v.dagitimDurumu(ay)).kalemler});
}
async function oneriKarar(env,b,bugun){
  const id=Number(b.id);if(!Number.isInteger(id))throw new Hata("Öneri bulunamadı.");
  return oneriUygula(env,id,b.karar,b.duzenleme||null,bugun);
}
async function oneriUygula(env,id,karar,duzenleme,bugun){
  const b={karar,duzenleme};
  const row=await env.DB.prepare("SELECT * FROM oneriler WHERE id=?").bind(id).first();
  if(!row)throw new Hata("Öneri bulunamadı.");
  if(row.durum!=="bekliyor")return json({error:"Bu öneri için zaten karar verilmiş."},409);
  const v=await veriYukle(env),oneri={id,tur:row.tur,detay:JSON.parse(row.detay_json)};
  const r=uygulaSql(oneri,b.karar,b.duzenleme||null,{durum:v.durum,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim,aktifZarf:v.aktifZarf,borclar:v.borclar,simdi:nowIso(),bugun});
  const al=await env.DB.prepare("UPDATE oneriler SET durum='isleniyor' WHERE id=? AND durum='bekliyor'").bind(id).run();
  if(!al.meta.changes)return json({error:"Bu öneri için zaten karar verilmiş."},409);
  if(r.eskidi){
    await env.DB.prepare("UPDATE oneriler SET durum='eskidi',anahtar=anahtar||':eski:'||id,karar=? WHERE id=?").bind(nowIso(),id).run();
    if(oneri.tur==="dagitim"){const v2=await veriYukle(env);await oneriEkle(env,"dagitim",row.anahtar,{...oneri.detay,kalemler:dagitimOner(oneri.detay.tutar,v2.dagitimDurumu(oneri.detay.ay)).kalemler});}
    return json({error:`${r.eskidi} ${oneri.tur==="dagitim"?"Öneri yenilendi, tekrar bak.":"Kart kapatıldı."}`},409);
  }
  try{await env.DB.batch(r.ifadeler.map(([sql,...p])=>env.DB.prepare(sql).bind(...p)));}
  catch(e){await env.DB.prepare("UPDATE oneriler SET durum='bekliyor' WHERE id=? AND durum='isleniyor'").bind(id).run();throw e;}
  if(oneri.tur==="abonelik"&&b.karar==="onayla"&&v.aktifZarf.has(oneri.detay.zarf_id))await eksiKontrol(env,oneri.detay.tarih.slice(0,7),oneri.detay.zarf_id,"abonelik"+id);
  if(oneri.tur==="taksit"&&b.karar==="onayla"){
    const ay=oneri.detay.tarih.slice(0,7);
    await otomatikYaz(env,await veriYukle(env));
    if(v.aktifZarf.has(oneri.detay.zarf_id))await eksiKontrol(env,ay,oneri.detay.zarf_id,"taksit"+id);
  }
  return json({ok:true});
}
// ---- Dazai (Aurelius) uçları: x-dazai-key ile, oturumsuz. Cümleleri Dazai aynen söyler.
const DAZAI_GOVDE=2048;
async function dazaiGovde(req){
  const t=await req.text();if(t.length>DAZAI_GOVDE)throw new Hata("İstek çok büyük (en çok 2 KB).");
  try{return t?JSON.parse(t):{}}catch{throw new Hata("Geçersiz istek.")}
}
const istekAl=b=>({istek:metinDogrula(b.istek_id,"İstek kimliği",80),onceki:b.onceki?String(b.onceki).slice(0,80):null});
async function zarfKalani(env,ay,zarfId){const v=await veriYukle(env);return v.durum(ay).zarflar.find(z=>z.id===zarfId)?.kalan??0;}
async function esle(env,b,zarfId,bugun){
  const st=esleKelimeleri(b).map(k=>env.DB.prepare("INSERT INTO zarf_eslemeleri(kelime,zarf_id,guncelleme) VALUES(?,?,?) ON CONFLICT(kelime) DO UPDATE SET zarf_id=excluded.zarf_id,guncelleme=excluded.guncelleme").bind(k,zarfId,bugun));
  if(st.length)await env.DB.batch(st);
}
const zarfCumlesi=(ad,kalan)=>`${ad} kalan ${tl(kalan)}.${kalan<0?" Zarf eksiye düştü; kaydırma önerisi hazır.":""}`;
async function dazaiBugun(env,url,bugun){
  const q=url.searchParams.get("day")||"",day=gecerliGun(q)?q:bugun;
  const v=await veriYukle(env),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad]));
  const oneriler=(await hepsi(env,"SELECT * FROM oneriler WHERE durum='bekliyor' ORDER BY id")).map(r=>({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)}));
  return bugunCevabi({day,durum:v.durum(day.slice(0,7)),zarfAd,abonelikler:v.abonelikler,
    oneriler:oneriler.map(o=>oneriGorunum(o,{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim})),
    kaydirmaZarflari:new Set(oneriler.filter(o=>o.tur==="kaydirma").map(o=>o.detay.zarf_id))});
}
async function dazaiHarcama(env,b,bugun,ctx){
  const {istek,onceki}=istekAl(b),v=await veriYukle(env),aktif=v.zarflar.filter(z=>z.aktif);
  let zarf=null;
  if(b.zarf!=null&&String(b.zarf).trim()){zarf=zarfAdiCoz(b.zarf,aktif);if(!zarf)throw new Hata(`"${String(b.zarf).slice(0,40)}" adında zarf yok. Zarflar: ${aktif.map(z=>z.ad).join(", ")||"henüz yok"}.`);}
  if(await taksitIstegi(env,istek,onceki))return {ok:true,mesaj:"Bu kayıt zaten yapılmış."};
  let eski=await env.DB.prepare("SELECT id,zarf_id,tarih FROM harcamalar WHERE istek_id IN (?,?)").bind(istek,onceki||istek).first();
  if(!eski&&zarf){
    // Zarf sorusunun cevabı farklı anahtarla (geç ya da başka açıklamayla) gelebilir: en son Dazai harcaması zarfsız,
    // aynı tutar ve gündeyse o kayıt taşınır, ikinci kayıt yazılmaz.
    const t=harcamaDogrula({...b,istek_id:istek,zarf_id:null},bugun);
    const son=await env.DB.prepare("SELECT id,zarf_id,tarih,tutar_kurus FROM harcamalar WHERE kaynak='dazai' ORDER BY id DESC LIMIT 1").first();
    if(son&&son.zarf_id==null&&son.tutar_kurus===t.tutar_kurus&&son.tarih===t.tarih)eski=son;
  }
  if(eski){
    if(!zarf||eski.zarf_id!=null)return {ok:true,id:eski.id,mesaj:"Bu kayıt zaten yapılmış."};
    await env.DB.prepare("UPDATE harcamalar SET zarf_id=? WHERE id=? AND zarf_id IS NULL").bind(zarf.id,eski.id).run();
    await esle(env,b,zarf.id,bugun);await eksiKontrol(env,eski.tarih.slice(0,7),zarf.id,eski.id);arkada(ctx,uyariGonder(env,zarf.id,eski.tarih,bugun));
    return {ok:true,id:eski.id,mesaj:`${zarf.ad} zarfına taşındı. ${zarfCumlesi(zarf.ad,await zarfKalani(env,eski.tarih.slice(0,7),zarf.id))}`};
  }
  const h=harcamaDogrula({...b,istek_id:istek,zarf_id:null},bugun);
  const tsk=await taksitIsle(env,v,h,istek,zarf?zarf.id:null,bugun);
  if(tsk)return {ok:true,mesaj:tsk};
  const eslemeler=await hepsi(env,"SELECT kelime,zarf_id FROM zarf_eslemeleri");
  const hedef=zarf||zarfBul(h,aktif,eslemeler);
  await env.DB.prepare("INSERT INTO harcamalar(istek_id,tutar_kurus,aciklama,zarf_id,tarih,kaynak,etiket) VALUES(?,?,?,?,?,'dazai',?) ON CONFLICT(istek_id) DO NOTHING").bind(istek,h.tutar_kurus,h.aciklama,hedef?hedef.id:null,h.tarih,h.etiket).run();
  const row=await env.DB.prepare("SELECT id FROM harcamalar WHERE istek_id=?").bind(istek).first();
  if(zarf)await esle(env,b,zarf.id,bugun);
  if(!hedef)return {ok:true,id:row.id,zarf_sor:true,zarflar:aktif.map(z=>z.ad),mesaj:`${tl(h.tutar_kurus)} ${h.aciklama} şimdilik Atanmamış'a yazıldı. Hangi zarfa yazayım? Zarflar: ${aktif.map(z=>z.ad).join(", ")||"henüz yok"}.`};
  await eksiKontrol(env,h.tarih.slice(0,7),hedef.id,row.id);
  arkada(ctx,uyariGonder(env,hedef.id,h.tarih,bugun));
  return {ok:true,id:row.id,mesaj:`${tl(h.tutar_kurus)} ${h.aciklama} ${hedef.ad} zarfına yazıldı. ${zarfCumlesi(hedef.ad,await zarfKalani(env,h.tarih.slice(0,7),hedef.id))}`};
}
async function dazaiGelir(env,b,bugun){
  const {istek,onceki}=istekAl(b);
  const eski=await env.DB.prepare("SELECT id FROM gelirler WHERE istek_id IN (?,?)").bind(istek,onceki||istek).first();
  if(eski)return {ok:true,id:eski.id,mesaj:"Bu gelir zaten kaydedilmiş."};
  const g=gelirDogrula(b,bugun),ay=g.tarih.slice(0,7);
  const p=planBul(g.aciklama,await hepsi(env,"SELECT id,ad FROM gelir_plani"));
  if(p){
    const bek=await env.DB.prepare("SELECT id,detay_json FROM oneriler WHERE durum='bekliyor' AND anahtar=?").bind(`dagitim:plan:${ay}:${p.id}`).first();
    if(bek){const det=JSON.parse(bek.detay_json);return {ok:true,oneri_id:bek.id,mesaj:`${p.ad} için bekleyen öneri var (${tl(det.tutar)}). Onaylarsan gelir kaydedilir ve dağıtılır${g.tutar_kurus!==det.tutar?`; gelen tutar ${tl(g.tutar_kurus)} ise onaylarken bu tutarı ver`:""}. Onaylayayım mı? (oneri:${bek.id})`};}
    if(await env.DB.prepare("SELECT 1 AS x FROM gelirler WHERE plan_id=? AND substr(tarih,1,7)=?").bind(p.id,ay).first())return {ok:true,mesaj:`${p.ad} bu ay zaten kaydedilmiş.`};
  }
  const r=await gelirEkle(env,b,bugun,istek,p?p.id:null),v=await veriYukle(env),ad=new Map(v.zarflar.map(z=>[z.id,z.ad]));
  const kalem=r.oneri?r.oneri.detay.kalemler.map(k=>`${ad.get(k.zarf_id)} ${tl(k.tutar)}`).join(", "):"";
  return {ok:true,id:r.id,oneri_id:r.oneri?.id,mesaj:`${tl(g.tutar_kurus)} gelir kaydedildi. ${kalem?`Dağıtım önerisi: ${kalem}.`:"Dolduracak zarf yok; Atanmamış'ta kalır."} Onaylayayım mı?${r.oneri?` (oneri:${r.oneri.id})`:""}`};
}
async function dazaiOnayla(env,b,bugun){
  const karar=b.karar;if(karar!=="onayla"&&karar!=="reddet")throw new Hata("Karar onayla ya da reddet olmalı.");
  let id=Number(String(b.oneri_id??"").replace(/^oneri:/,""));
  if(!Number.isInteger(id)||id<=0){
    if(!b.tur)throw new Hata("Hangi öneri? oneri_id ya da tur gerekli.");
    const rows=await hepsi(env,"SELECT id FROM oneriler WHERE durum='bekliyor' AND tur=? ORDER BY id",String(b.tur));
    if(!rows.length)throw new Hata("Bu türde bekleyen öneri yok.");
    if(rows.length>1){
      const v=await veriYukle(env),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad]));
      const liste=await Promise.all(rows.map(async r=>{const o=await env.DB.prepare("SELECT tur,detay_json FROM oneriler WHERE id=?").bind(r.id).first();return `oneri:${r.id} ${oneriGorunum({id:r.id,tur:o.tur,detay:JSON.parse(o.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim}).baslik}`;}));
      throw new Hata(`Bu türde ${rows.length} bekleyen öneri var; hangisi? ${liste.join("; ")}.`);
    }
    id=rows[0].id;
  }
  const row=await env.DB.prepare("SELECT * FROM oneriler WHERE id=?").bind(id).first();
  if(!row)throw new Hata("Öneri bulunamadı.");
  const v=await veriYukle(env),detay=JSON.parse(row.detay_json),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad]));
  const baslik=oneriGorunum({id,tur:row.tur,detay},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim}).baslik;
  let duzenleme=null;
  if(karar==="onayla"&&row.tur==="dagitim"&&b.tutar!=null&&String(b.tutar).trim()!==""){
    const diger=(await hepsi(env,"SELECT detay_json FROM oneriler WHERE durum='bekliyor' AND tur='dagitim' AND id<>?",id)).map(r=>JSON.parse(r.detay_json));
    const tutar=harcamaDogrula({tutar:b.tutar,aciklama:"-"},bugun).tutar_kurus;
    duzenleme={tutar:tl(tutar).replace(/[^\d.,]/g,""),kalemler:dagitimOner(tutar,bekleyenDus(v.durum(detay.ay),diger)).kalemler.map(k=>({zarf_id:k.zarf_id,tutar:(k.tutar/100).toFixed(2)}))};
  }
  const r=await oneriKarar(env,{id,karar,duzenleme},bugun);
  if(r.status!==200)return r;
  return json({ok:true,mesaj:`${karar==="onayla"?"Onaylandı":"Reddedildi"}: ${baslik}`});
}
async function dazaiApi(req,env,url,bugun,ctx){
  const key=req.headers.get("x-dazai-key")||"";
  if(!env.DAZAI_KEY||!key||!(await safeEqual(key,env.DAZAI_KEY)))return json({error:"Yetkisiz."},401);
  const p=url.pathname,m=req.method;
  try{
    if(p==="/api/dazai/bugun"&&m==="GET")return json(await dazaiBugun(env,url,bugun));
    if(m==="POST"){
      const b=await dazaiGovde(req);
      if(p==="/api/dazai/harcama")return json(await dazaiHarcama(env,b,bugun,ctx));
      if(p==="/api/dazai/gelir")return json(await dazaiGelir(env,b,bugun));
      if(p==="/api/dazai/onayla")return await dazaiOnayla(env,b,bugun);
    }
  }catch(e){if(e instanceof Hata)return json({error:e.message},400);throw e;}
  return json({error:"Bulunamadı."},404);
}
// ---- Piyasa panosu: GitHub Actions veriyi x-piyasa-key ile yollar; özet bu sırada kurulur ve cevapta döner.
const PIYASA_GOVDE=512*1024;
const piyasaYetkili=async(req,env)=>{const k=req.headers.get("x-piyasa-key")||"";return !!env.PIYASA_KEY&&!!k&&await safeEqual(k,env.PIYASA_KEY);};
async function piyasaGorunumu(env,bugun){
  const [satirlar,aylik,iz]=await Promise.all([hepsi(env,"SELECT * FROM piyasa WHERE gun>=?",gunEkle(bugun,-50)),hepsi(env,"SELECT * FROM piyasa_aylik"),hepsi(env,"SELECT tur,kod FROM izleme ORDER BY sira,id")]);
  const kalemler=[{kod:"MEVDUAT",ad:"Mevduat (yaklaşık, brüt)"},{kod:"GRAM",ad:"Gram altın"},{kod:"USDTRY",ad:"Dolar"},{kod:"XU100",ad:"BIST 100"},...iz.filter(i=>i.tur==="fon").map(i=>({kod:`FON:${i.kod}`,ad:i.kod}))];
  // Yalnız şu anki izleme listesindeki hisse ve fonlar gösterilir (listeden çıkan eski kalmaz).
  const izKod=new Set(iz.map(i=>`${i.tur==="bist"?"BIST":i.tur==="abd"?"ABD":"FON"}:${i.kod}`));
  const pano=panoGorunum(satirlar.filter(r=>!/^(BIST|ABD|FON):/.test(r.kod)||izKod.has(r.kod)),bugun);
  for(const g of pano.gruplar)for(const k of g.kartlar)k.uzun=uzunDegisim(aylik,k.kod);
  return {pano,karne:karne(aylik,kalemler)};
}
// Aylık plan piyasa gövdesiyle gelir; geçersizse piyasa yazımı bozulmaz, kullanıcıya (ay+neden başına bir kez) bildirim gider.
async function aylikPlanAl(env,ham,bugun){
  let p;
  try{p=aylikPlanDogrula(ham,bugun);}
  catch(e){
    if(!(e instanceof Hata))throw e;
    const gon=new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar LIKE 'aylikplan:hata:%'")).map(r=>r.anahtar));
    const u=planHataBildirimi(bugun,e.message,gon);
    if(u&&await bildirimGonder(env,u,"aylikplan").catch(x=>{console.error("aylık plan bildirimi",x&&x.message);return false;}))await uyariYaz(env,u.anahtar,bugun);
    return "ret: "+e.message;
  }
  const r=await env.DB.batch(planKaydetSql(p,nowIso()).map(([s,...a])=>env.DB.prepare(s).bind(...a)));
  return r[1].meta.changes?"bekliyor":"yok sayıldı";
}
async function piyasaYaz(env,b,bugun){
  const g=piyasaGovdeDogrula(b),st=[];
  for(const r of g.satirlar)st.push(env.DB.prepare("INSERT INTO piyasa(gun,kod,grup,tip,ad,deger,birim,kaynak,durum) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(gun,kod) DO UPDATE SET grup=excluded.grup,tip=excluded.tip,ad=excluded.ad,deger=excluded.deger,birim=excluded.birim,kaynak=excluded.kaynak,durum=excluded.durum").bind(r.gun,r.kod,r.grup,r.tip,r.ad,r.deger,r.birim,r.kaynak,r.durum));
  for(const a of g.aylik)st.push(env.DB.prepare("INSERT INTO piyasa_aylik(ay,kod,deger) VALUES(?,?,?) ON CONFLICT(ay,kod) DO UPDATE SET deger=excluded.deger").bind(a.ay,a.kod,a.deger));
  if(g.not)st.push(env.DB.prepare("INSERT INTO piyasa_not(gun,metin) VALUES(?,?) ON CONFLICT(gun) DO UPDATE SET metin=excluded.metin").bind(g.gun,g.not));
  st.push(env.DB.prepare("DELETE FROM piyasa WHERE gun<?").bind(gunEkle(bugun,-400)));
  for(let i=0;i<st.length;i+=100)await env.DB.batch(st.slice(i,i+100));
  const v=await veriYukle(env),{pano}=await piyasaGorunumu(env,bugun);
  const ozet=ozetMetni({pano,durum:v.ayarlar.kurulum==="1"?v.durum(bugun.slice(0,7)):null,bugun,not:g.not});
  await env.DB.prepare("INSERT INTO ozetler(gun,metin,bildirim,olusturma) VALUES(?,?,?,?) ON CONFLICT(gun) DO UPDATE SET metin=excluded.metin,bildirim=excluded.bildirim,olusturma=excluded.olusturma").bind(g.gun,ozet.metin,ozet.bildirim,nowIso()).run();
  const aylik_plan=b.aylik_plan!=null?await aylikPlanAl(env,b.aylik_plan,bugun):null;
  return {ok:true,yazilan:g.satirlar.length,supheli:g.satirlar.filter(r=>r.durum==="supheli").length,ozet,aylik_plan};
}
async function piyasaApi(req,env,url,bugun){
  if(!(await piyasaYetkili(req,env)))return json({error:"Yetkisiz."},401);
  try{
    if(url.pathname==="/api/izleme-listesi"&&req.method==="GET"){
      // Sahip olunan fon ve hisselerin fiyatı da toplansın (pano yalnız izleme listesini gösterir).
      const [iz,vr]=await Promise.all([hepsi(env,"SELECT tur,kod FROM izleme ORDER BY sira,id"),hepsi(env,"SELECT kod FROM varliklar WHERE kod LIKE 'FON:%' OR kod LIKE 'BIST:%' UNION SELECT kod FROM yatirim_pay WHERE kod LIKE 'FON:%' OR kod LIKE 'BIST:%' ORDER BY kod")]);
      const gor=new Set(iz.map(x=>`${x.tur}:${x.kod}`)),ek=[];
      for(const {kod} of vr){const [on,k]=kod.split(":"),tur=on==="FON"?"fon":"bist";if(!gor.has(`${tur}:${k}`)){gor.add(`${tur}:${k}`);ek.push({tur,kod:k});}}
      return json({izleme:[...iz,...ek]});
    }
    if(url.pathname==="/api/piyasa"&&req.method==="POST"){
      if(Number(req.headers.get("content-length")||0)>PIYASA_GOVDE)throw new Hata("İstek çok büyük (en çok 512 KB).");
      const t=await req.text();if(t.length>PIYASA_GOVDE)throw new Hata("İstek çok büyük (en çok 512 KB).");
      let b;try{b=JSON.parse(t)}catch{throw new Hata("Geçersiz istek.")}
      return json(await piyasaYaz(env,b,bugun));
    }
  }catch(e){if(e instanceof Hata)return json({error:e.message},400);throw e;}
  return json({error:"Bulunamadı."},404);
}
// Bildirim servisine vekâlet (yayında BILDIRIM service binding; yerelde normal adres).
const bildirimFetch=(env,yol,init={})=>{const u=`https://diogenes-bildirim.diyarross.com${yol}`;return env.BILDIRIM?env.BILDIRIM.fetch(new Request(u,init)):fetch(u,init);};
// Diogenes'in kendi bildirimi: bildirim servisine /gonder (BILDIRIM_TOKEN = servisteki GONDER_TOKEN). Anahtar yoksa (yerel) denenmez.
async function bildirimGonder(env,u,etiket){
  if(!env.BILDIRIM_TOKEN)return false;
  const r=await bildirimFetch(env,"/gonder",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${env.BILDIRIM_TOKEN}`},
    body:JSON.stringify({title:u.baslik,message:u.metin,tags:[etiket],priority:4})});
  return r.ok;
}
const uyariYaz=(env,anahtar,bugun)=>env.DB.prepare("INSERT INTO uyarilar(anahtar,tarih) VALUES(?,?) ON CONFLICT(anahtar) DO NOTHING").bind(anahtar,bugun).run();
// Harcamadan sonra, kaydı bekletmeden: zarf bu ay hızlı gidiyor ya da bittiyse ayda bir bildirim. Geçmiş ayın harcaması uyarı doğurmaz.
async function uyariGonder(env,zarfId,tarih,bugun){
  const ay=bugun.slice(0,7);
  if(zarfId==null||tarih.slice(0,7)!==ay||!env.BILDIRIM_TOKEN)return;
  const v=await veriYukle(env),z=v.durum(ay).zarflar.find(x=>x.id===zarfId);if(!z)return;
  const gonderilmis=new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar IN (?,?)",`hiz:${ay}:${zarfId}`,`bitti:${ay}:${zarfId}`)).map(r=>r.anahtar));
  for(const u of uyariKontrol(z,bugun,gonderilmis))if(await bildirimGonder(env,u,"uyari"))await uyariYaz(env,u.anahtar,bugun);
}
const arkada=(ctx,is)=>{const p=is.catch(e=>console.error("uyarı",e&&e.message));if(ctx&&ctx.waitUntil)ctx.waitUntil(p);};
const LISTE_VERI={zarflar:"zarflar",gelir_plani:"gelirPlani",abonelikler:"abonelikler",borclar:"borclar",birikimler:"birikimler",merdiven:"merdiven",izleme:"izleme",varliklar:"varliklar",politika:"politika",yatirim_pay:"yatirimPay"};
async function listeKaydet(env,b,bugun){
  const tablo=b.tablo,rows=listeDogrula(tablo,b.satirlar),cols=LISTE_SUTUNLARI[tablo],v=await veriYukle(env);
  const eski=v[LISTE_VERI[tablo]].filter(r=>tablo!=="zarflar"||r.aktif),mevcut=new Set(eski.map(r=>r.id)),tut=new Set(rows.filter(r=>r.id).map(r=>r.id));
  for(const r of rows)if(r.id&&!mevcut.has(r.id))throw new Hata("Liste bu arada değişti; sayfayı yenile.");
  // Eski sekme koruması: ekran açıkken eklenen satır silinmez, değişen biriken/miktar eski değerle ezilmez (alım, ay kapanışı).
  const eskiMi=(Array.isArray(b.bilinen)&&[...mevcut].some(id=>!b.bilinen.includes(id)))
    ||rows.some((r,i)=>{const e=r.id&&eski.find(x=>x.id===r.id),s=b.satirlar[i];return e&&((tablo==="merdiven"&&s.eski_biriken!=null&&s.eski_biriken!==e.biriken_kurus)||(tablo==="varliklar"&&s.eski_miktar!=null&&s.eski_miktar!==e.miktar));});
  if(eskiMi)throw new Hata("Liste bu arada değişti; sayfayı yenile.");
  if(tablo==="abonelikler")for(const r of rows)if(r.zarf_id!=null&&!v.aktifZarf.has(r.zarf_id))throw new Hata("Abonelikteki zarf bulunamadı.");
  if(tablo==="borclar")for(const r of rows)if(r.zarf_id!=null&&!v.aktifZarf.has(r.zarf_id))throw new Hata("Zarf bulunamadı.");
  if(tablo==="yatirim_pay"){const s=payKontrol(eski,rows);if(s)throw new Hata(s);}
  if(tablo==="yatirim_pay"||tablo==="varliklar"){
    const diger=tablo==="varliklar"?v.yatirimPay:v.varliklar;
    if(new Set([...rows,...diger].map(r=>r.kod).filter(k=>k.includes(":"))).size>20)throw new Hata("Varlıklar ve yatırım planında en çok 20 farklı fon/hisse kodu olabilir.");
  }
  const st=[],ay=bugun.slice(0,7),durum=v.durum(ay);
  for(const r of rows){
    if(r.id)st.push(env.DB.prepare(`UPDATE ${tablo} SET ${cols.map(c=>c+"=?").join(",")} WHERE id=?`).bind(...cols.map(c=>r[c]),r.id));
    else if(tablo==="zarflar")st.push(env.DB.prepare("INSERT INTO zarflar(ad,aylik_kurus,sira,aktif,olusturma,otomatik) VALUES(?,?,?,1,?,?)").bind(r.ad,r.aylik_kurus,r.sira,bugun,r.otomatik));
    else st.push(env.DB.prepare(`INSERT INTO ${tablo}(${cols.join(",")}) VALUES(${cols.map(()=>"?").join(",")})`).bind(...cols.map(c=>r[c])));
  }
  for(const id of mevcut)if(!tut.has(id)){
    if(tablo==="zarflar"){
      st.push(env.DB.prepare("UPDATE zarflar SET aktif=0 WHERE id=?").bind(id));
      const z=durum.zarflar.find(z=>z.id===id);
      if(z&&z.kalan!==0)st.push(env.DB.prepare("INSERT INTO dagitimlar(ay,zarf_id,tutar_kurus,tarih) VALUES(?,?,?,?)").bind(ay,id,-z.kalan,bugun));
    }else st.push(env.DB.prepare(`DELETE FROM ${tablo} WHERE id=?`).bind(id));
    // Silinen borcun bekleyen taksit kartı kapanır.
    if(tablo==="borclar")st.push(env.DB.prepare("UPDATE oneriler SET durum='eskidi',anahtar=anahtar||':eski:'||id,karar=? WHERE tur='taksit' AND durum='bekliyor' AND anahtar LIKE ?").bind(nowIso(),`taksit:${id}:%`));
    // Kimlik yeniden kullanılabilir: silinen yatırım basamağının seçimi yeni basamağa geçmesin.
    if(tablo==="merdiven"&&id===v.yatirim.basamakId)st.push(env.DB.prepare("DELETE FROM ayarlar WHERE anahtar='yatirim_basamak'"));
  }
  if(st.length)await env.DB.batch(st);
  if(["zarflar","borclar","abonelikler"].includes(tablo))await otomatikYaz(env,await veriYukle(env));
  return {ok:true};
}
async function ayarKaydet(env,b,bugun){
  if(b.anahtar==="kurulum"){
    await env.DB.batch([
      env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES('kurulum','1') ON CONFLICT(anahtar) DO UPDATE SET deger='1'"),
      env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES('baslangic',?) ON CONFLICT(anahtar) DO NOTHING").bind(bugun)]);
    return {ok:true};
  }
  if(b.anahtar==="getiri"){
    const n=Number(String(b.deger).replace(",","."));
    if(!Number.isFinite(n)||n<0||n>100)throw new Hata("Getiri 0 ile 100 arasında olmalı.");
    await env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES('getiri',?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger").bind(String(n)).run();
    return {ok:true};
  }
  if(b.anahtar==="yatirim_basamak"){
    const id=Number(b.deger),v=await veriYukle(env);
    if(!v.merdiven.some(x=>x.id===id))throw new Hata("Basamak bulunamadı.");
    if(id!==v.yatirim.basamakId&&v.yatirimPay.some(p=>p.bekleyen_kurus>0))throw new Hata("Önce bekleyen tutarları iptal et.");
    await env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES('yatirim_basamak',?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger").bind(String(id)).run();
    return {ok:true};
  }
  if(b.anahtar==="yatirim_aylik"||b.anahtar==="yatirim_alt_sinir"){
    if(b.deger==null||String(b.deger).trim()===""){await env.DB.prepare("DELETE FROM ayarlar WHERE anahtar=?").bind(b.anahtar).run();return {ok:true};}
    const k=tutarDogrula(b.deger);
    await env.DB.prepare("INSERT INTO ayarlar(anahtar,deger) VALUES(?,?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger").bind(b.anahtar,String(k)).run();
    return {ok:true};
  }
  throw new Hata("Bilinmeyen ayar.");
}
// ---- Yatırım planı
async function yatirimAlim(env,b,bugun){
  if(b.istek_id&&await env.DB.prepare("SELECT 1 AS x FROM yatirim_alim WHERE istek_id=?").bind(String(b.istek_id)).first())return {ok:true,zaten:true,mesaj:"Bu kayıt zaten yapılmış."};
  const v=await veriYukle(env),pay=v.yatirimPay.find(p=>p.id===Number(b.pay_id));
  if(!pay)throw new Hata("Pay bulunamadı.");
  const a=alimDogrula(b,pay,bugun),zaten={ok:true,zaten:true,mesaj:"Bu kayıt zaten yapılmış."};
  const kayitli=()=>env.DB.prepare("SELECT 1 AS x FROM yatirim_alim WHERE istek_id=?").bind(a.istek).first();
  const plan=planYaniti(v);
  if(plan.basamak_id==null)throw new Hata("Yatırım basamağını seç.");
  if(!(pay.bekleyen_kurus>0))throw new Hata("Bu payda bekleyen para yok.");
  if(Math.min(a.tutar+a.komisyon,pay.bekleyen_kurus)>plan.havuz)throw new Hata("Bekleyenler basamaktaki paradan fazla. Bekleyeni iptal et ya da basamağın birikenini düzelt.");
  if(a.varlikId!=null){const x=v.varliklar.find(x=>x.id===a.varlikId);if(!x||x.tur!==pay.tur||x.kod!==pay.kod)throw new Hata("Varlık bu payla aynı türde değil.");}
  else if(v.varliklar.length>=50)throw new Hata("En çok 50 varlık eklenebilir.");
  try{await env.DB.batch(alimSql({...a,pay,basamakId:plan.basamak_id}).map(([s,...p])=>env.DB.prepare(s).bind(...p)));}
  catch(e){if(await kayitli())return zaten;if(/NOT NULL/.test(String(e&&e.message)))throw new Hata("Plan bu arada değişti; sayfayı yenile.");throw e;}
  return {ok:true};
}
async function aylikPlanKarar(env,b){
  const ay=String(b.ay||""),row=await env.DB.prepare("SELECT govde,durum FROM aylik_plan WHERE ay=?").bind(ay).first();
  if(!row)throw new Hata("Plan bulunamadı.");
  if(row.durum!=="bekliyor")throw new Hata("Bu plan zaten karara bağlandı.");
  const zaten=()=>{throw new Hata("Bu plan zaten karara bağlandı.");};
  if(b.karar==="gec"){const [s,...a]=aylikGecSql(ay,nowIso());if(!(await env.DB.prepare(s).bind(...a).run()).meta.changes)zaten();return {ok:true};}
  if(b.karar!=="uygula")throw new Hata("Geçersiz karar.");
  const plan=JSON.parse(row.govde),v=await veriYukle(env),k=planKarsilastir(plan,v.yatirimPay,v.varliklar);
  if(k.engel)throw new Hata(k.engel);
  let r;
  try{r=await env.DB.batch(aylikUygulaSql(ay,v.yatirimPay,aylikPaylar(plan),nowIso()).map(([s,...a])=>env.DB.prepare(s).bind(...a)));}
  catch(e){if(/NOT NULL/.test(String(e&&e.message)))throw new Hata("Paylar bu arada değişti; sayfayı yenile.");throw e;}
  if(!r.at(-1).meta.changes)zaten();
  return {ok:true};
}
async function yatirimIptal(env,b){
  const r=await env.DB.prepare("UPDATE yatirim_pay SET bekleyen_kurus=0 WHERE id=?").bind(Number(b.pay_id)||0).run();
  if(!r.meta.changes)throw new Hata("Pay bulunamadı.");
  return {ok:true};
}
const ayParam=(url,bugun)=>{const a=url.searchParams.get("ay")||"";return /^\d{4}-(0[1-9]|1[0-2])$/.test(a)?a:bugun.slice(0,7)};

async function api(req,env,url,ctx){
  const p=url.pathname,m=req.method,bugun=istanbulGun(new Date());
  if(p==="/api/login"&&m==="POST")return login(req,env);
  if(p.startsWith("/api/dazai/"))return dazaiApi(req,env,url,bugun,ctx);
  if((p==="/api/piyasa"&&m==="POST")||p==="/api/izleme-listesi")return piyasaApi(req,env,url,bugun);
  if(!(await verifySession(env.SESSION_SECRET,cookieOf(req,COOKIE))))return json({error:"Giriş yapman gerekiyor."},401);
  if(m!=="GET"&&!sameOrigin(req))return json({error:"İstek reddedildi."},403);
  try{
    if(p==="/api/logout"&&m==="POST")return json({ok:true},200,{"Set-Cookie":`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`});
    if(p==="/api/durum"&&m==="GET")return json(await durumYaniti(env,ayParam(url,bugun),bugun));
    if(p==="/api/piyasa"&&m==="GET"){
      const [g,oz]=await Promise.all([piyasaGorunumu(env,bugun),env.DB.prepare("SELECT gun,metin FROM ozetler ORDER BY gun DESC LIMIT 1").first()]);
      return json({bugun,...g,ozet:oz||null});
    }
    if(p==="/api/bildirim/vapid"&&m==="GET")return json({anahtar:env.VAPID_PUBLIC||""});
    if(p==="/api/bildirim/son"&&m==="GET"){const r=await bildirimFetch(env,"/son?n=1");return json(await r.json().catch(()=>({bildirimler:[]})));}
    if(p==="/api/karne"&&m==="GET"){
      const a=url.searchParams.get("ay")||bugun.slice(0,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(a)||a>bugun.slice(0,7))throw new Hata("Ay geçersiz.");
      const zq=url.searchParams.get("zarf"),zarfId=zq==null||zq===""?undefined:zq==="yok"?null:Number(zq);
      const v=await veriYukle(env);
      return json({...karneHesapla(v,a,bugun),dokum:dokum(v.harcamalar,a,bugun,zarfId),yatirim:await yatirimKarneSatiri(env,a)});
    }
    if(p==="/api/asistan"&&m==="GET")return await asistanGecmis(env,url,bugun);
    if(p==="/api/gecmis"&&m==="GET"){
      const ay=ayParam(url,bugun);
      const [harcamalar,gelirler,aktarimlar,zarflar]=await Promise.all([
        hepsi(env,"SELECT * FROM harcamalar WHERE substr(tarih,1,7)=? ORDER BY tarih DESC,id DESC",ay),
        hepsi(env,"SELECT * FROM gelirler WHERE substr(tarih,1,7)=? ORDER BY tarih DESC,id DESC",ay),
        hepsi(env,"SELECT * FROM aktarimlar WHERE ay=?",ay),hepsi(env,"SELECT id,ad,aktif FROM zarflar ORDER BY sira,id")]);
      return json({ay,harcamalar,gelirler,aktarimlar,zarflar});
    }
    const b=await govde(req);
    if(p==="/api/asistan"&&m==="POST")return await asistanSor(env,b,bugun);
    if(p==="/api/asistan/onayla"&&m==="POST")return await asistanOnay(env,b,bugun,ctx);
    if(p==="/api/asistan/vazgec"&&m==="POST")return await asistanVazgec(env,b);
    if(p==="/api/bildirim/abone"&&m==="POST"){
      if(!b||typeof b.endpoint!=="string"||!b.endpoint.startsWith("https://"))throw new Hata("Geçersiz abonelik.");
      const r=await bildirimFetch(env,"/abone",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint:b.endpoint,keys:b.keys||null})});
      if(!r.ok)throw new Hata("Bildirim servisi aboneliği kabul etmedi.");
      return json({ok:true});
    }
    if(p==="/api/harcama"&&m==="POST")return json(await harcamaEkle(env,b,bugun,ctx));
    if(p==="/api/harcama/duzenle"&&m==="POST")return json(await harcamaDuzenle(env,b,bugun,ctx));
    if(p==="/api/harcama/sil"&&m==="POST")return json(await harcamaSil(env,b));
    if(p==="/api/gelir"&&m==="POST")return json(await gelirEkle(env,b,bugun));
    if(p==="/api/gelir/duzenle"&&m==="POST"){const g=gelirDogrula(b,bugun);const r=await env.DB.prepare("UPDATE gelirler SET tutar_kurus=?,aciklama=?,tarih=? WHERE id=?").bind(g.tutar_kurus,g.aciklama,g.tarih,Number(b.id)).run();if(!r.meta.changes)throw new Hata("Gelir bulunamadı.");await gelirOnerisiYenile(env,Number(b.id),g);return json({ok:true});}
    if(p==="/api/gelir/sil"&&m==="POST"){await env.DB.prepare("DELETE FROM gelirler WHERE id=?").bind(Number(b.id)).run();await gelirOnerisiYenile(env,Number(b.id),null);return json({ok:true});}
    if(p==="/api/oneri"&&m==="POST")return await oneriKarar(env,b,bugun);
    if(p==="/api/liste"&&m==="PUT")return json(await listeKaydet(env,b,bugun));
    if(p==="/api/yatirim/alim"&&m==="POST")return json(await yatirimAlim(env,b,bugun));
    if(p==="/api/yatirim/iptal"&&m==="POST")return json(await yatirimIptal(env,b));
    if(p==="/api/aylik-plan"&&m==="POST")return json(await aylikPlanKarar(env,b));
    if(p==="/api/ayar"&&m==="POST")return json(await ayarKaydet(env,b,bugun));
  }catch(e){if(e instanceof Hata)return json({error:e.message},400);throw e;}
  return json({error:"Bulunamadı."},404);
}

// ---- Yazılı asistan. Araçlar D1'i okur; yazma araçları yalnız taslak üretir, kayıt /api/asistan/onayla'da.
async function taslakYaz(env,sohbet,tur,d){
  const r=await env.DB.prepare("INSERT INTO asistan_taslak(sohbet,tur,detay_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,tur,JSON.stringify(d),nowIso()).run();
  return {taslak_id:r.meta.last_row_id,ozet:taslakOzeti(tur,d),durum:"Onay kartı çıktı; kayıt Diyar Onayla'ya basınca yapılır."};
}
async function aracCalistir(env,ad,girdi,bugun,sohbet){
  const g=aracGirdisi(ad,girdi,bugun),v=await veriYukle(env),zarfAd=new Map(v.zarflar.map(z=>[z.id,z.ad])),J=x=>JSON.stringify(x),aktif=v.zarflar.filter(z=>z.aktif);
  switch(ad){
    case "zarf_durumu":{
      const d=v.dagitimDurumu(g.ay),buAy=g.ay===bugun.slice(0,7);
      const bek=(await hepsi(env,"SELECT * FROM oneriler WHERE durum='bekliyor' ORDER BY id")).map(r=>{const o=oneriGorunum({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim});return {id:r.id,baslik:o.baslik,satirlar:o.satirlar.map(s=>`${s.ad} ${tl(s.tutar)}`)};});
      return J({ay:g.ay,atanmamis:tl(d.atanmamis),zarflar:d.zarflar.map(z=>({ad:z.ad,aylik:tl(z.aylik),konan:tl(z.konan),harcanan:tl(z.harcanan),kalan:tl(z.kalan),bu_hizla_biter:buAy?harcamaHizi(z,bugun)?.biter??null:null})),bekleyen_oneriler:bek});
    }
    case "harcamalari_bul":{
      let zarfId;if(g.zarf){const z=zarfAdiCoz(g.zarf,v.zarflar);if(!z)throw new Hata(`"${g.zarf}" adında zarf yok. Zarflar: ${aktif.map(z=>z.ad).join(", ")}.`);zarfId=z.id;}
      return J(harcamaSuz(v.harcamalar,{ay:g.ay,zarfId,arama:g.arama,en_cok:g.en_cok},zarfAd));
    }
    case "karne":return J({...karneHesapla(v,g.ay,bugun),dokum:dokum(v.harcamalar,g.ay,bugun),yatirim:await yatirimKarneSatiri(env,g.ay)});
    case "varliklar":return J({...await varlikDurumu(env,v,bugun),yatirim_plani:planMetni(v)});
    case "piyasa":{const p=await piyasaGorunumu(env,bugun);return J({son_gun:p.pano.sonGun,bayat:p.pano.bayat,kartlar:p.pano.gruplar.flatMap(gr=>gr.kartlar.map(k=>({grup:gr.ad,ad:k.ad,deger:k.deger,birim:k.birim,gun:k.gun,durum:k.durum,degisim:k.degisim,uzun:k.uzun}))),reel_getiri:p.karne});}
    case "plan_bilgisi":return J({gelir_plani:v.gelirPlani.map(x=>({ad:x.ad,tutar:tl(x.tutar_kurus),gun:x.gun})),abonelikler:v.abonelikler.map(x=>({ad:x.ad,tutar:tl(x.tutar_kurus),gun:x.gun,aktif:!!x.aktif})),
      borclar:v.borclar.map(x=>({ad:x.ad,kalan:tl(x.kalan_kurus),aylik:tl(x.aylik_kurus),kalan_taksit:x.kalan_taksit,gun:x.gun??null,zarf:x.zarf_id==null?null:(v.zarflar.find(z=>z.id===x.zarf_id)?.ad??null)})),merdiven:merdivenDurumu(v.merdiven,v.mctx),aylik_zarf_gideri:tl(v.mctx.aylikToplam)});
    case "harcama_taslagi":{
      const h=harcamaDogrula({tutar:g.tutar,aciklama:g.aciklama,tarih:g.tarih},bugun);
      let z=null;
      if(g.zarf){z=zarfAdiCoz(g.zarf,aktif);if(!z)throw new Hata(`"${g.zarf}" adında zarf yok. Zarflar: ${aktif.map(z=>z.ad).join(", ")}.`);}
      else{
        const es=await hepsi(env,"SELECT kelime,zarf_id FROM zarf_eslemeleri");
        z=zarfBul(h,aktif,es);
        if(!z){const id=zarfTahmini(h.aciklama,{esleme:es.map(e=>[e.kelime,e.zarf_id]),gecmis:gecmisTahmin(v.harcamalar,bugun)},new Set(aktif.map(x=>x.id)));z=aktif.find(x=>x.id===id)||null;}
      }
      return J(await taslakYaz(env,sohbet,"harcama",{tutar_kurus:h.tutar_kurus,aciklama:h.aciklama,tarih:h.tarih,zarf_id:z?z.id:null,zarf_ad:z?z.ad:null}));
    }
    case "gelir_taslagi":{const x=gelirDogrula({tutar:g.tutar,aciklama:g.aciklama,tarih:g.tarih},bugun);return J(await taslakYaz(env,sohbet,"gelir",{tutar_kurus:x.tutar_kurus,aciklama:x.aciklama,tarih:x.tarih}));}
    case "oneri_karari_taslagi":{
      const r=await env.DB.prepare("SELECT * FROM oneriler WHERE id=? AND durum='bekliyor'").bind(g.oneri_id).first();if(!r)throw new Hata("Bekleyen böyle bir öneri yok.");
      const o=oneriGorunum({id:r.id,tur:r.tur,detay:JSON.parse(r.detay_json)},{durum:v.durum,zarfAd,merdiven:v.merdiven,mctx:v.mctx,yatirim:v.yatirim});
      return J(await taslakYaz(env,sohbet,"oneri",{oneri_id:g.oneri_id,karar:g.karar,baslik:o.baslik}));
    }
  }
}
const kalanSoru=async(env,bugun)=>{const k=await env.DB.prepare("SELECT soru FROM asistan_kullanim WHERE gun=?").bind(bugun).first();return GUNLUK_SORU-(k?k.soru:0);};
const taslakGorunum=t=>({id:t.id,tur:t.tur,ozet:taslakOzeti(t.tur,JSON.parse(t.detay_json)),durum:t.durum});
async function asistanSor(env,b,bugun){
  const kalan=await kalanSoru(env,bugun);
  if(kalan<=0)return json({error:`Bugünlük soru sınırı doldu (${GUNLUK_SORU}).`},429);
  const mesaj=metinDogrula(b.mesaj,"Mesaj",MESAJ_MAX);
  if(!env.ANTHROPIC_API_KEY)return json({error:"Asistanın Claude bağlantısı henüz kurulmadı."},503);
  const sohbet=typeof b.sohbet==="string"&&/^[a-z0-9-]{8,40}$/.test(b.sohbet)?b.sohbet:crypto.randomUUID();
  const satirlar=await hepsi(env,"SELECT rol,icerik_json FROM asistan_mesaj WHERE sohbet=? ORDER BY id",sohbet);
  if(satirlar.filter(r=>r.rol==="user").length>=SOHBET_TUR||sohbetDolu(satirlar))return json({error:"Bu sohbet uzadı; Yeni sohbet başlat."},409);
  const gecmis=satirlar.map(r=>({role:r.rol==="assistant"?"assistant":"user",content:JSON.parse(r.icerik_json)}));
  const soru={role:"user",content:[{type:"text",text:`[bağlam] Bugün ${bugun} (${ayAdi(bugun.slice(0,7))}).\n${mesaj}`}]};
  const oncekiTaslak=(await env.DB.prepare("SELECT COALESCE(MAX(id),0) AS m FROM asistan_taslak").first()).m;
  let s;
  try{s=await asistanDongusu({client:new Anthropic({apiKey:env.ANTHROPIC_API_KEY,timeout:55_000,maxRetries:1}),gecmis:[...gecmis,soru],calistir:(ad,g)=>aracCalistir(env,ad,g,bugun,sohbet)});}
  catch(e){console.error("asistan",e&&e.status,e&&e.message);
    if(e&&e.status===400&&/too long|context/i.test(String(e.message)))return json({error:"Bu sohbet uzadı; Yeni sohbet başlat."},409);
    return json({error:"Asistan şu an cevap veremedi, birazdan tekrar dene."},502);}
  const t=nowIso(),ekle=(rol,icerik)=>env.DB.prepare("INSERT INTO asistan_mesaj(sohbet,rol,icerik_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,rol,JSON.stringify(icerik),t);
  await env.DB.batch([
    ...(s.durum==="red"?[]:[ekle("user",soru.content),...s.yeni.map(m=>ekle(m.role==="assistant"?"assistant":"arac",m.content))]),
    env.DB.prepare("INSERT INTO asistan_kullanim(gun,soru,girdi_token,cikti_token) VALUES(?,1,?,?) ON CONFLICT(gun) DO UPDATE SET soru=soru+1,girdi_token=girdi_token+excluded.girdi_token,cikti_token=cikti_token+excluded.cikti_token").bind(bugun,s.kullanim.girdi,s.kullanim.cikti)]);
  const taslaklar=(await hepsi(env,"SELECT * FROM asistan_taslak WHERE sohbet=? AND id>? ORDER BY id",sohbet,oncekiTaslak)).map(taslakGorunum);
  return json({sohbet,cevap:s.cevap,taslaklar,kalan_soru:kalan-1});
}
async function asistanGecmis(env,url,bugun){
  const sohbet=url.searchParams.get("sohbet")||"";
  const [satirlar,taslaklar]=sohbet?await Promise.all([hepsi(env,"SELECT rol,icerik_json FROM asistan_mesaj WHERE sohbet=? ORDER BY id",sohbet),hepsi(env,"SELECT * FROM asistan_taslak WHERE sohbet=? ORDER BY id",sohbet)]):[[],[]];
  const metin=c=>c.filter(x=>x.type==="text").map(x=>x.text).join("\n").trim();
  const mesajlar=satirlar.filter(r=>r.rol!=="arac").map(r=>{const c=JSON.parse(r.icerik_json);let m=metin(c);if(r.rol==="user")m=m.replace(/^\[bağlam\][^\n]*\n/,"");if(r.rol==="not")m=m.replace(/^\[Not\]\s*/,"");return {rol:r.rol,metin:m};}).filter(x=>x.metin);
  return json({sohbet:sohbet||null,mesajlar,taslaklar:taslaklar.map(taslakGorunum),kalan_soru:await kalanSoru(env,bugun),soru_sayisi:satirlar.filter(r=>r.rol==="user").length});
}
const notEkle=(env,sohbet,metin)=>env.DB.prepare("INSERT INTO asistan_mesaj(sohbet,rol,icerik_json,olusturma) VALUES(?,?,?,?)").bind(sohbet,"not",JSON.stringify([{type:"text",text:`[Not] ${metin}`}]),nowIso()).run();
async function asistanOnay(env,b,bugun,ctx){
  const id=Number(b.taslak_id),t=Number.isInteger(id)?await env.DB.prepare("SELECT * FROM asistan_taslak WHERE id=?").bind(id).first():null;
  if(!t)throw new Hata("Kart bulunamadı.");
  if(t.durum!=="bekliyor")return json({error:"Bu kart için zaten karar verilmiş."},409);
  if(Date.now()-Date.parse(t.olusturma)>86400000)return json({error:"Bu kartın süresi doldu (24 saat). Asistana yeniden söyle."},409);
  const al=await env.DB.prepare("UPDATE asistan_taslak SET durum='isleniyor' WHERE id=? AND durum='bekliyor'").bind(id).run();
  if(!al.meta.changes)return json({error:"Bu kart için zaten karar verilmiş."},409);
  const d=JSON.parse(t.detay_json),geri=()=>env.DB.prepare("UPDATE asistan_taslak SET durum='bekliyor' WHERE id=? AND durum='isleniyor'").bind(id).run();
  try{
    if(t.tur==="harcama")await harcamaEkle(env,{istek_id:`asistan:${id}`,tutar:d.tutar_kurus/100,aciklama:d.aciklama,tarih:d.tarih,zarf_id:d.zarf_id},bugun,ctx);
    else if(t.tur==="gelir")await gelirEkle(env,{tutar:d.tutar_kurus/100,aciklama:d.aciklama,tarih:d.tarih},bugun,`asistan:${id}`);
    else{const r=await oneriKarar(env,{id:d.oneri_id,karar:d.karar},bugun);if(r.status!==200){await geri();return r;}}
  }catch(e){await geri();throw e;}
  const ozet=taslakOzeti(t.tur,d);
  await env.DB.prepare("UPDATE asistan_taslak SET durum='onaylandi',sonuc=? WHERE id=?").bind(nowIso(),id).run();
  await notEkle(env,t.sohbet,`Diyar onay kartını onayladı ve kaydedildi: ${ozet}.`);
  return json({ok:true,ozet});
}
async function asistanVazgec(env,b){
  const id=Number(b.taslak_id),t=Number.isInteger(id)?await env.DB.prepare("SELECT * FROM asistan_taslak WHERE id=?").bind(id).first():null;
  if(!t)throw new Hata("Kart bulunamadı.");
  const r=await env.DB.prepare("UPDATE asistan_taslak SET durum='vazgecildi',sonuc=? WHERE id=? AND durum='bekliyor'").bind(nowIso(),id).run();
  if(!r.meta.changes)return json({error:"Bu kart için zaten karar verilmiş."},409);
  await notEkle(env,t.sohbet,`Diyar vazgeçti, kaydedilmedi: ${taslakOzeti(t.tur,JSON.parse(t.detay_json))}.`);
  return json({ok:true});
}
async function zamanli(env,cron,simdi){
  const gun=istanbulGun(simdi);let v=await veriYukle(env);
  if(v.ayarlar.kurulum!=="1")return;
  if(await otomatikYaz(env,v))v=await veriYukle(env);
  const mevcut=new Set((await hepsi(env,"SELECT anahtar FROM oneriler")).map(r=>r.anahtar));
  const yeni=[...gunlukOneriler(gun,{gelirPlani:v.gelirPlani,gelirler:v.gelirler,abonelikler:v.abonelikler,mevcut,bekleyen:v.bekleyen,aksam:cron==="30 20 * * *",baslangic:v.ayarlar.baslangic,durum:v.durum}),
    ...taksitOnerileri(gun,{borclar:v.borclar,mevcut,odenmis:taksitOdenmis(v),baslangic:v.ayarlar.baslangic})];
  if(cron==="0 5 * * *"){
    const bekliyor=!!(await env.DB.prepare("SELECT 1 AS x FROM oneriler WHERE tur='yatirim' AND durum IN ('bekliyor','isleniyor')").first());
    const yo=yatirimOnerisi(gun.slice(0,7),{plan:planYaniti(v),paylar:v.yatirimPay,mevcut,bekliyor});
    if(yo)yeni.push(yo);
  }
  for(const o of yeni)await oneriEkle(env,o.tur,o.anahtar,o.detay);
  if(cron==="0 5 * * *"){
    const eski=new Date(Date.now()-90*86400000).toISOString();
    await env.DB.batch([env.DB.prepare("DELETE FROM asistan_mesaj WHERE olusturma<?").bind(eski),env.DB.prepare("DELETE FROM asistan_taslak WHERE olusturma<?").bind(eski)]);
    const kb=karneBildirimi(gun,new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar LIKE 'karne:%'")).map(r=>r.anahtar)));
    if(kb&&await bildirimGonder(env,kb,"karne").catch(e=>{console.error("karne bildirimi",e&&e.message);return false;}))await uyariYaz(env,kb.anahtar,gun);
    const ya=`yatirim:${gun.slice(0,7)}`,gor=payGorunum(v.yatirimPay,{fiyatlar:await payFiyatlari(env,v.yatirimPay,gun),...payAyar(v)});
    const hb=hatirlatma(gun,v.yatirimPay.filter((p,i)=>gor[i].yeter).map(p=>p.ad),new Set((await hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",ya)).map(r=>r.anahtar)));
    if(hb&&await bildirimGonder(env,hb,"yatirim").catch(e=>{console.error("yatırım bildirimi",e&&e.message);return false;}))await uyariYaz(env,hb.anahtar,gun);
    const ayk=gun.slice(0,7),[buAy,herhangi,yokG]=await Promise.all([env.DB.prepare("SELECT 1 AS x FROM aylik_plan WHERE ay=?").bind(ayk).first(),
      env.DB.prepare("SELECT 1 AS x FROM aylik_plan LIMIT 1").first(),hepsi(env,"SELECT anahtar FROM uyarilar WHERE anahtar=?",`aylikplan:yok:${ayk}`)]);
    const py=planYokHatirlatma(gun,{buAyVar:!!buAy,herhangiVar:!!herhangi},new Set(yokG.map(r=>r.anahtar)));
    if(py&&await bildirimGonder(env,py,"aylikplan").catch(e=>{console.error("aylık plan bildirimi",e&&e.message);return false;}))await uyariYaz(env,py.anahtar,gun);
  }
  console.log(gun,cron,"öneri",yeni.length);
}

const PUBLIC=new Set(["/giris.html","/manifest.webmanifest","/sw.js","/icon.svg","/icon-180.png","/icon-192.png","/icon-512.png"]);
export default {
  async fetch(req,env,ctx){
    const url=new URL(req.url);
    // Oturum çerezi Secure: http ya da sonu noktalı adres çerezi tutamaz, tek doğru adrese yönlendir.
    // Karar Cloudflare'in x-forwarded-proto başlığıyla verilir (wrangler dev yerelde de alan adıyla http iletir, başlık koymaz).
    if(req.headers.get("x-forwarded-proto")==="http"||url.hostname.endsWith(".")){url.protocol="https:";url.hostname=url.hostname.replace(/\.+$/,"");return Response.redirect(url.toString(),308);}
    try{
      if(url.pathname.startsWith("/api/"))return await api(req,env,url,ctx);
      if(PUBLIC.has(url.pathname))return env.ASSETS.fetch(req);
      if(!(await verifySession(env.SESSION_SECRET,cookieOf(req,COOKIE))))return env.ASSETS.fetch(new Request(new URL("/giris.html",url),req));
      if(url.pathname==="/")return env.ASSETS.fetch(new Request(new URL("/index.html",url),req));
      return env.ASSETS.fetch(req);
    }catch(e){console.error("istek hatası",e&&e.message);return json({error:"Sunucu hatası."},500)}
  },
  async scheduled(event,env,ctx){ctx.waitUntil(zamanli(env,event.cron,new Date(event.scheduledTime)))}
};
