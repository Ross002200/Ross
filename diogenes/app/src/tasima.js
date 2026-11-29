// Aurelius → Diogenes tek seferlik taşıma: saf dönüştürücü (ağ ve D1 yok). Spec: 2026-11-30-diogenes-asama-3-tasima-design.md
import {katla} from "./dazai.js";
import {Hata} from "./core.js";

const MAX_KURUS=1_000_000_000;
const AD_MAX=40;
const PLAN_KILIDI="WHERE NOT EXISTS (SELECT 1 FROM gelirler WHERE plan_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM oneriler WHERE anahtar LIKE 'dagitim:plan:%')";

function veri(d){
  if(d&&typeof d==="object")return d;
  try{const v=JSON.parse(String(d));return v&&typeof v==="object"?v:null;}catch{return null;}
}
const kurus=v=>{const n=Number(v);if(!Number.isFinite(n))return null;const k=Math.round(n*100);return k>0&&k<=MAX_KURUS?k:null;};
const ayGunu=s=>{const m=/^\d{4}-\d{2}-(\d{2})$/.exec(String(s??""));const g=m?Number(m[1]):NaN;return g>=1&&g<=31?g:null;};
const q=s=>`'${String(s).replace(/'/g,"''")}'`;

// Aurelius `subscription` kalemleri; `odenen` = o kaleme bağlı `ledger` kaydı (ödenmiş taksit) sayısı.
export function aureliusKalemleri(records){
  const odenen=new Map();
  for(const r of records){
    if(r.kind!=="ledger")continue;
    const sid=veri(r.data)?.subscriptionId;
    if(sid)odenen.set(sid,(odenen.get(sid)||0)+1);
  }
  return records.filter(r=>r.kind==="subscription").map(r=>{
    const d=veri(r.data);
    return d?{...d,id:r.id,odenen:odenen.get(r.id)||0}:{id:r.id,bozuk:true,odenen:0};
  });
}

export function tasimaOnizleme(records,mevcut){
  const {abonelikler=[],borclar=[],gelirPlani=[],gelirler=[],oneriler=[]}=mevcut;
  const diogenesAdlari=new Set([...abonelikler,...borclar].map(x=>katla(x.ad)));
  const gorulen=new Set();
  const out={abonelikler:[],borclar:[],
    gelir:{aurelius:[],diogenes:gelirPlani.map(p=>({ad:p.ad,tutar_kurus:p.tutar_kurus,gun:p.gun})),
      degistirilebilir:!gelirler.some(g=>g.plan_id!=null)&&!oneriler.some(o=>String(o.anahtar).startsWith("dagitim:plan:"))},
    atlanan:[]};
  for(const k of aureliusKalemleri(records)){
    const ad=String(k.title??"").trim();
    const atla=neden=>out.atlanan.push({kaynak:k.id,ad,neden});
    if(k.bozuk){atla("kayıt okunamadı");continue;}
    if(!ad){atla("ad yok");continue;}
    if(ad.length>AD_MAX){atla("ad 40 karakterden uzun");continue;}
    if(k.active===false){atla("pasif");continue;}
    if((k.currency||"TRY")!=="TRY"){atla("TL dışı para birimi");continue;}
    if((k.cycle||"monthly")!=="monthly"){atla("aylık değil");continue;}
    const tutar=kurus(k.amount);
    if(tutar===null){atla("geçersiz tutar");continue;}
    const gun=ayGunu(k.nextPayment);
    if(gun===null){atla("gün okunamadı");continue;}
    const tur=k.type||"subscription";
    if(tur==="income"){out.gelir.aurelius.push({ad,tutar_kurus:tutar,gun});continue;}
    if(tur!=="subscription"&&tur!=="fixed"&&tur!=="installment"){atla("bilinmeyen tür");continue;}
    const anahtar=katla(ad);
    if(diogenesAdlari.has(anahtar)){atla("Diogenes'te aynı adla var");continue;}
    if(gorulen.has(anahtar)){atla("Aurelius'ta aynı ad iki kez");continue;}
    if(tur==="installment"){
      const kalan=(Number(k.installments)||0)-k.odenen;
      if(kalan<=0){atla("taksitler bitti");continue;}
      if(kalan*tutar>MAX_KURUS){atla("geçersiz tutar");continue;}
      gorulen.add(anahtar);
      out.borclar.push({kaynak:k.id,ad,kalan_kurus:kalan*tutar,aylik_kurus:tutar,kalan_taksit:kalan});
      continue;
    }
    gorulen.add(anahtar);
    out.abonelikler.push({kaynak:k.id,ad,tutar_kurus:tutar,gun});
  }
  return out;
}

// Seçilen satırlar için tek partilik SQL. Her INSERT aynı adın birebir tekrarına karşı NOT EXISTS taşır.
export function tasimaSql(onizleme,secim){
  const ab=new Map(onizleme.abonelikler.map(x=>[x.kaynak,x]));
  const bo=new Map(onizleme.borclar.map(x=>[x.kaynak,x]));
  const satirlar=[];
  for(const id of secim.abonelikler??[]){
    const x=ab.get(id);if(!x)throw new Hata(`Önizlemede olmayan abonelik: ${id}`);
    satirlar.push(`INSERT INTO abonelikler(ad,tutar_kurus,gun,zarf_id,aktif) SELECT ${q(x.ad)},${x.tutar_kurus},${x.gun},NULL,1 WHERE NOT EXISTS (SELECT 1 FROM abonelikler WHERE ad=${q(x.ad)});`);
  }
  for(const id of secim.borclar??[]){
    const x=bo.get(id);if(!x)throw new Hata(`Önizlemede olmayan borç: ${id}`);
    satirlar.push(`INSERT INTO borclar(ad,kalan_kurus,aylik_kurus,kalan_taksit) SELECT ${q(x.ad)},${x.kalan_kurus},${x.aylik_kurus},${x.kalan_taksit} WHERE NOT EXISTS (SELECT 1 FROM borclar WHERE ad=${q(x.ad)});`);
  }
  const g=secim.gelir??"diogenes";
  if(g!=="diogenes"&&g!=="aurelius")throw new Hata("Gelir seçimi 'diogenes' ya da 'aurelius' olmalı.");
  if(g==="aurelius"){
    if(!onizleme.gelir.degistirilebilir)throw new Hata("Gelir planı değiştirilemez: plana bağlı gelir kaydı ya da öneri var.");
    if(!onizleme.gelir.aurelius.length)throw new Hata("Aurelius'ta taşınacak gelir yok.");
    satirlar.push(`DELETE FROM gelir_plani ${PLAN_KILIDI};`);
    for(const p of onizleme.gelir.aurelius)satirlar.push(`INSERT INTO gelir_plani(ad,tutar_kurus,gun) SELECT ${q(p.ad)},${p.tutar_kurus},${p.gun} ${PLAN_KILIDI};`);
  }
  return satirlar.join("\n");
}
