// Borç ve taksit takibi: saf hesaplar (ağ ve D1 yok). Spec: 2026-11-30-diogenes-borc-takibi-design.md
import {planGunu,BORC_DUS} from "./core.js";
export {BORC_DUS};
import {katla} from "./dazai.js";

export const kalanVar=b=>b.kalan_taksit!=null?b.kalan_taksit>0&&b.kalan_kurus>0:b.kalan_kurus>0;
export const taksitTutari=b=>Math.min(b.aylik_kurus,b.kalan_kurus);
// Taksit harcaması silinince: önce harcama silinir, borç yalnız silme gerçekten olduysa geri artar; o ayın kartı yeniden üretilebilir.
export function taksitGeriAlSql(h){
  const m=/^taksit:(\d+):(\d{4}-\d{2})$/.exec(h.istek_id||"");
  if(!m)return null;
  return [
    ["DELETE FROM harcamalar WHERE id=?",h.id],
    ["UPDATE borclar SET kalan_kurus=kalan_kurus+?,kalan_taksit=CASE WHEN kalan_taksit IS NULL THEN NULL ELSE kalan_taksit+1 END WHERE id=? AND changes()>0",h.tutar_kurus,Number(m[1])],
    ["DELETE FROM taksit_istek WHERE harcama_istek=?",h.istek_id],
    ["UPDATE oneriler SET anahtar=anahtar||':silindi:'||id WHERE anahtar=? AND durum<>'bekliyor'",h.istek_id],
  ];
}
const anahtar=(id,ay)=>`taksit:${id}:${ay}`;

// Ödeme günü gelmiş, kalanı olan borçlar için ayda en çok bir onay kartı.
export function taksitOnerileri(gun,{borclar=[],mevcut=new Set(),odenmis=new Set(),baslangic}){
  const ay=gun.slice(0,7),out=[];
  for(const b of borclar){
    if(b.gun==null||!kalanVar(b))continue;
    const tutar=taksitTutari(b),tarih=planGunu(ay,b.gun),k=anahtar(b.id,ay);
    if(tutar<=0||tarih>gun||(baslangic&&tarih<baslangic)||mevcut.has(k)||odenmis.has(k))continue;
    out.push({tur:"taksit",anahtar:k,detay:{borc_id:b.id,ad:b.ad,tutar,zarf_id:b.zarf_id??null,tarih,kalan_taksit_sonra:b.kalan_taksit==null?null:Math.max(0,b.kalan_taksit-1)}});
  }
  return out;
}

// Borç o ay zarfın aylığına girer mi: kalanı varsa ya da o ayın taksidi ödenmişse (son taksit ay ortasında bitse de).
export const borcAydaSayilir=(b,ay,odenmis)=>odenmis.has(anahtar(b.id,ay))||kalanVar(b);

// odenmis: taksit istek kimliği → ödenen tutar (Map). O ay ödenmişse ödenen tutar sayılır; zarf ay içinde değişmez.
export function otomatikAylik(zarfId,ay,{borclar=[],abonelikler=[],odenmis=new Map()}){
  let t=0;
  for(const b of borclar){
    if(b.zarf_id!==zarfId||!borcAydaSayilir(b,ay,odenmis))continue;
    const k=anahtar(b.id,ay);
    t+=odenmis.has(k)?(odenmis.get?.(k)??taksitTutari(b)):taksitTutari(b);
  }
  for(const a of abonelikler)if(a.aktif&&a.zarf_id===zarfId)t+=a.tutar_kurus;
  return t;
}

const kelimeIcinde=(metin,kelime)=>(" "+metin+" ").includes(" "+kelime+" ");
// Dazai harcaması bir taksit mi: borç adı tam kelime olarak geçer ya da etiket "taksit" ve tutar tek bir borca uyar.
export function taksitEslesme({aciklama,etiket,tutar_kurus},{borclar=[],bekleyen=[]}){
  const adaylar=borclar.filter(b=>b.gun!=null&&kalanVar(b)&&taksitTutari(b)===tutar_kurus);
  const metin=katla(aciklama);
  const adla=adaylar.filter(b=>{const n=katla(b.ad);return n.length>=2&&kelimeIcinde(metin,n);});
  let borc=null;
  if(adla.length===1)borc=adla[0];
  else if(adla.length>1)return null;
  else if(katla(etiket)==="taksit"&&adaylar.length===1)borc=adaylar[0];
  if(!borc)return null;
  const o=bekleyen.find(x=>x.detay.borc_id===borc.id);
  return {borc,oneri_id:o?o.id:null};
}
