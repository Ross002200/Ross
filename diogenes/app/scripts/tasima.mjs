// Aurelius → Diogenes tek seferlik taşıma. Spec: docs/superpowers/specs/2026-11-30-diogenes-asama-3-tasima-design.md
// Kullanım (diogenes/app içinde):
//   node scripts/tasima.mjs onizle <klasor> [--yerel] [--aurelius-json dosya]
//   node scripts/tasima.mjs uygula <klasor> <secim.json> [--yerel] [--aurelius-json dosya]
// Ön izleme ve SQL <klasor>'e yazılır; klasör depo dışında olmalı (kişisel veri, depo herkese açık).
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join,resolve,sep} from "node:path";
import {tasimaOnizleme,tasimaSql} from "../src/tasima.js";

const WRANGLER="node_modules/wrangler/bin/wrangler.js";
const [komut,klasorArg,...kalan]=process.argv.slice(2);
const deger=a=>{const i=kalan.indexOf(a);return i>=0?kalan[i+1]:undefined;};
const yerel=kalan.includes("--yerel");
const aureliusJson=deger("--aurelius-json");
const dur=m=>{console.error(m);process.exit(1);};
if(!["onizle","uygula"].includes(komut)||!klasorArg)dur("Kullanım: node scripts/tasima.mjs onizle|uygula <klasor> [secim.json] [--yerel] [--aurelius-json dosya]");
const klasor=resolve(klasorArg),depo=resolve("..","..");
if((klasor+sep).toLowerCase().startsWith((depo+sep).toLowerCase()))dur("Klasör depo dışında olmalı (kişisel veri).");
mkdirSync(klasor,{recursive:true});

function d1(db,arg,uzak){
  const out=execFileSync(process.execPath,[WRANGLER,"d1","execute",db,uzak?"--remote":"--local","--json",...arg],{encoding:"utf8",maxBuffer:64*1024*1024,stdio:["ignore","pipe","pipe"]});
  // Uzak --file modunda wrangler JSON'dan önce ilerleme satırları basar; JSON dizisi ilk "[" satırından başlar.
  const i=out.search(/^\[/m);
  return JSON.parse(i>=0?out.slice(i):out).flatMap(x=>x.results??[]);
}
const sorgu=(db,sql,uzak)=>d1(db,["--command",sql],uzak);

function aureliusOku(){
  if(aureliusJson)return JSON.parse(readFileSync(aureliusJson,"utf8"));
  return sorgu("aurelius","SELECT id,kind,day,data FROM records WHERE kind IN ('ledger','subscription')",true);
}
function diogenesOku(){
  const uzak=!yerel;
  return {abonelikler:sorgu("diogenes","SELECT ad FROM abonelikler",uzak),borclar:sorgu("diogenes","SELECT ad FROM borclar",uzak),
    gelirPlani:sorgu("diogenes","SELECT id,ad,tutar_kurus,gun FROM gelir_plani ORDER BY gun,id",uzak),
    gelirler:sorgu("diogenes","SELECT plan_id FROM gelirler",uzak),oneriler:sorgu("diogenes","SELECT anahtar FROM oneriler",uzak)};
}
const tl=k=>(k/100).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" ₺";

let onizleme;
try{onizleme=tasimaOnizleme(aureliusOku(),diogenesOku());}
catch(e){dur(`Veri okunamadı, hiçbir şey yazılmadı: ${String(e.stderr||e.message).slice(0,400)}`);}
writeFileSync(join(klasor,"onizleme.json"),JSON.stringify(onizleme,null,2));

if(komut==="onizle"){
  console.log("ABONELİKLER (zarfsız, Atanmamış):");
  for(const x of onizleme.abonelikler)console.log(`  ${x.kaynak}  ${x.ad} · ${tl(x.tutar_kurus)} · ayın ${x.gun}. günü`);
  console.log("BORÇLAR (taksit):");
  for(const x of onizleme.borclar)console.log(`  ${x.kaynak}  ${x.ad} · kalan ${tl(x.kalan_kurus)} · ${x.kalan_taksit} × ${tl(x.aylik_kurus)}`);
  console.log("GELİR PLANI · Diogenes (şu an):");
  for(const p of onizleme.gelir.diogenes)console.log(`  ${p.ad} · ${tl(p.tutar_kurus)} · ayın ${p.gun}. günü`);
  console.log("GELİR PLANI · Aurelius:");
  for(const p of onizleme.gelir.aurelius)console.log(`  ${p.ad} · ${tl(p.tutar_kurus)} · ayın ${p.gun}. günü`);
  console.log(`  Aurelius planı seçilebilir mi: ${onizleme.gelir.degistirilebilir?"evet":"hayır"}`);
  console.log("ATLANANLAR:");
  for(const a of onizleme.atlanan)console.log(`  ${a.kaynak}  ${a.ad||"-"} · ${a.neden}`);
  console.log(`Ön izleme: ${join(klasor,"onizleme.json")}`);
}else{
  const secimDosya=kalan.find(a=>!a.startsWith("--")&&a!==aureliusJson);
  if(!secimDosya)dur("Seçim dosyası gerekli.");
  let sql;
  try{sql=tasimaSql(onizleme,JSON.parse(readFileSync(secimDosya,"utf8")));}
  catch(e){dur(`Seçim geçersiz, hiçbir şey yazılmadı: ${e.message}`);}
  if(!sql){console.log("Yazılacak satır yok.");process.exit(0);}
  const dosya=join(klasor,"tasima.sql");
  writeFileSync(dosya,sql+"\n");
  const once=diogenesOku();
  try{d1("diogenes",["--file",dosya],!yerel);}
  catch(e){dur(`Yazma sonucu okunamadı; Diogenes'i sorgulayıp kontrol et (D1 hata verdiyse parti geri alınır): ${String(e.stderr||e.message).slice(0,400)}`);}
  const sonra=diogenesOku();
  console.log(`Eklendi: ${sonra.abonelikler.length-once.abonelikler.length} abonelik, ${sonra.borclar.length-once.borclar.length} borç. Gelir planı satırı: ${sonra.gelirPlani.length}.`);
}
