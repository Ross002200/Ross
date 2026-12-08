// Yatırım planı: kullanıcının kendi payları (saf; ağ ve D1 yok, core'u import etmez). Tavsiye değil, hesap.
// Spec: 2026-12-01-diogenes-yatirim-plani-design.md
export function bol(tutar,paylar){
  if(!paylar.length)return [];
  const out=paylar.map(p=>({pay_id:p.id,ad:p.ad,tutar:Math.floor(tutar*Math.round(p.oran*100)/10000)}));
  let b=0;paylar.forEach((p,i)=>{if(p.oran>paylar[b].oran)b=i;});
  out[b].tutar+=tutar-out.reduce((t,x)=>t+x.tutar,0);
  return out;
}
export function planDurumu(merdiven,paylar,basamakId){
  const i=merdiven.findIndex(b=>b.id===basamakId),b=merdiven[i]||null;
  const havuz=b?b.biriken_kurus:0,bekleyen=paylar.reduce((t,p)=>t+p.bekleyen_kurus,0);
  const o=b?merdiven.slice(0,i).find(x=>!x.tamam):null;
  return {basamak_id:b?b.id:null,basamak_ad:b?b.ad:null,havuz,bekleyen,paylasilmamis:Math.max(0,havuz-bekleyen),fazla:bekleyen>havuz,
    onceki:o?{ad:o.ad,kalan:o.hedef==null?null:Math.max(0,o.hedef-o.biriken_kurus-(o.alinan_kurus||0))}:null};
}
export function yatirimOnerisi(ay,{plan,paylar,mevcut,bekliyor}){
  if(plan.basamak_id==null||!paylar.length||!(plan.paylasilmamis>0)||bekliyor)return null;
  const anahtar=`yatirim:${ay}:${plan.paylasilmamis}`;
  return mevcut.has(anahtar)?null:{tur:"yatirim",anahtar,detay:{ay}};
}
export function payKontrol(eski,rows){
  for(const e of eski.filter(p=>p.bekleyen_kurus>0)){
    const r=rows.find(x=>x.id===e.id);
    if(!r||r.tur!==e.tur||r.kod!==e.kod)return `${e.ad}: Önce bekleyen tutarı iptal et.`;
  }
  return null;
}
// Korumalar ilk INSERT'in alt sorgusunda: bekleyen yoksa, havuz yetmezse ya da basamak/varlık silinmişse düşülecek tutar NULL olur,
// NOT NULL hatası bütün partiyi geri alır. istek_id tekildir; aynı istek de (yarışta bile) partiyi bozar.
export function alimSql({istek,pay,basamakId,varlikId,tutar,komisyon=0,miktar,ondalik,tarih}){
  const d="(SELECT dusulen_kurus FROM yatirim_alim WHERE istek_id=?)",t=tutar+komisyon;
  return [
    ["INSERT INTO yatirim_alim(istek_id,pay_id,varlik_id,tutar_kurus,komisyon_kurus,dusulen_kurus,miktar,tarih) VALUES(?,?,?,?,?,(SELECT MIN(?,p.bekleyen_kurus) FROM yatirim_pay p JOIN merdiven m ON m.id=? WHERE p.id=? AND p.bekleyen_kurus>0 AND MIN(?,p.bekleyen_kurus)<=m.biriken_kurus AND (? IS NULL OR EXISTS(SELECT 1 FROM varliklar v WHERE v.id=? AND v.tur=p.tur AND v.kod=p.kod))),?,?)",
      istek,pay.id,varlikId,tutar,komisyon,t,basamakId,pay.id,t,varlikId,varlikId,miktar,tarih],
    [`UPDATE merdiven SET biriken_kurus=biriken_kurus-${d},alinan_kurus=alinan_kurus+${d} WHERE id=?`,istek,istek,basamakId],
    [`UPDATE yatirim_pay SET bekleyen_kurus=bekleyen_kurus-${d} WHERE id=?`,istek,pay.id],
    varlikId==null
      ?["INSERT INTO varliklar(tur,ad,kod,miktar,alis_tarihi,maliyet_kurus,sira) SELECT ?,?,?,?,?,?,COALESCE(MAX(sira),0)+1 FROM varliklar",pay.tur,pay.ad,pay.kod,miktar,tarih,t]
      :["UPDATE varliklar SET miktar=ROUND(miktar+?,?),maliyet_kurus=CASE WHEN maliyet_kurus IS NULL THEN NULL ELSE maliyet_kurus+? END WHERE id=?",miktar,ondalik,t,varlikId],
  ];
}
// 1 lot (kuruş): hisse/fon 1 adet-pay, altın 1 gram/çeyrek, döviz 1 birim (piyasa kodu pay koduyla aynı); TL/mevduatta kullanıcının alt sınırı.
// fiyatlar worker'da süzülür (son 10 gün, durum ok). Tavsiye değil, hesap.
function lotFiyati(p,fiyatlar,altSinir){
  if(p.tur==="tl"||p.tur==="mevduat")return altSinir>0?altSinir:null;
  const f=fiyatlar[p.kod];
  return f&&f.deger>0?Math.round(f.deger*100):null;
}
export function payGorunum(paylar,{fiyatlar={},altSinir=0,aylik=null}={}){
  const ay=aylik>0&&paylar.length?new Map(bol(aylik,paylar).map(x=>[x.pay_id,x.tutar])):null;
  return paylar.map(p=>{
    const lot=lotFiyati(p,fiyatlar,altSinir),b=p.bekleyen_kurus,yeter=lot==null?b>0:b>=lot;
    return {pay_id:p.id,aylik:ay?ay.get(p.id):null,lot,yeter,adet:lot!=null&&yeter?Math.floor(b/lot):null,eksik:lot!=null&&!yeter?lot-b:null,
      fiyatYok:lot==null&&p.tur!=="tl"&&p.tur!=="mevduat"};
  });
}
// Ayın 5'inden sonra ayda bir; yalnız bekleyeni 1 lota yeten pay varsa. Yönlendiren kelime yok.
export function hatirlatma(gun,adlar,gonderilmis){
  const anahtar=`yatirim:${gun.slice(0,7)}`;
  if(Number(gun.slice(8))<5||!adlar.length||gonderilmis.has(anahtar))return null;
  const kalan=adlar.length-3;
  return {anahtar,baslik:"Yatırım planım",metin:`Bekleyeni 1 lota yeten paylar: ${adlar.slice(0,3).join(", ")}${kalan>0?` ve ${kalan} pay daha`:""}.`};
}
export function yatirimKarnesi(alimlar,ay){
  const s=alimlar.filter(a=>String(a.tarih).slice(0,7)===ay);
  return {adet:s.length,tutar:s.reduce((t,a)=>t+a.tutar_kurus,0),komisyon:s.reduce((t,a)=>t+(a.komisyon_kurus||0),0)};
}
// Payların geçerli fiyat sorgusu: yalnız durum ok ve baslangic gününden yeni; ORDER BY gun → en yeni satır haritada kazanır.
export function fiyatSql(kodlar,baslangic){
  const k=[...new Set(kodlar.filter(Boolean))];if(!k.length)return null;
  return [`SELECT kod,deger,gun FROM piyasa WHERE durum='ok' AND gun>=? AND kod IN (${k.map(()=>"?").join(",")}) ORDER BY gun`,baslangic,...k];
}
