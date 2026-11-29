// Varlıklar, kullanıcının kendi politika kuralları ve hesap makineleri (saf). Tavsiye değil, hesap. Tarayıcıda da çalışır.
import {SINIFLAR} from "./core.js";
import {isGunuFarki,ayGeri} from "./piyasa.js";

const SINIF={tl:"tl",mevduat:"tl",altin_gram:"altin",altin_ceyrek:"altin",doviz:"doviz",fon:"fon_hisse",hisse:"fon_hisse"};
const BIRIM={tl:"₺",mevduat:"₺",altin_gram:"gr",altin_ceyrek:"adet",fon:"adet",hisse:"adet"};
const SINIF_AD=Object.fromEntries(SINIFLAR);

// fiyatlar: {KOD:{deger,gun}} (her kodun son "ok" fiyatı). tufe: [{ay,deger}] artan. Fiyatı olmayan satır toplama girmez.
export function degerle(varliklar,fiyatlar,bugun,tufe=[]){
  const tf=new Map(tufe.map(x=>[x.ay,x.deger])),tSon=tufe[tufe.length-1]||null;
  const satirlar=varliklar.map(v=>{
    const birim=v.tur==="doviz"?(v.kod==="EURTRY"?"€":"$"):BIRIM[v.tur];
    let fiyat=null,fiyatGun=null,deger=null,durum="ok";
    if(v.tur==="tl"||v.tur==="mevduat")deger=Math.round(v.miktar*100);
    else{const f=fiyatlar[v.kod];if(!f)durum="fiyat_yok";else{fiyat=f.deger;fiyatGun=f.gun;deger=Math.round(v.miktar*f.deger*100);if(isGunuFarki(f.gun,bugun)>=2)durum="eski";}}
    const kar=deger!=null&&v.maliyet_kurus>0?deger-v.maliyet_kurus:null,karOran=kar!=null?kar/v.maliyet_kurus:null;
    let reelOran=null;
    if(karOran!=null&&v.alis_tarihi&&tSon){const a=v.alis_tarihi.slice(0,7),t0=tf.get(a);if(t0>0&&tSon.ay>a)reelOran=(1+karOran)/(tSon.deger/t0)-1;}
    return {id:v.id,tur:v.tur,ad:v.ad,kod:v.kod,miktar:v.miktar,birim,sinif:SINIF[v.tur],fiyat,fiyatGun,deger,durum,kar,karOran,reelOran,faiz_yillik:v.faiz_yillik??null,vade_bitis:v.vade_bitis??null};
  });
  const say=satirlar.filter(s=>s.deger!=null),toplam=say.reduce((t,s)=>t+s.deger,0);
  const siniflar=Object.fromEntries(SINIFLAR.map(([k])=>{const tutar=say.filter(s=>s.sinif===k).reduce((t,s)=>t+s.deger,0);return [k,{tutar,oran:toplam>0?tutar/toplam:null}];}));
  return {satirlar,toplam,siniflar,eksikFiyat:satirlar.some(s=>s.deger==null)};
}

const yz=x=>`%${Math.round(x*100)}`;
const ayYaz=x=>x.toLocaleString("tr-TR",{maximumFractionDigits:1});
// Yalnız mevcut değer ve kullanıcının sınırı yazılır; yönlendiren kelime yok.
export function politikaKontrol(d,kurallar,aylikGider){
  const out=[];
  for(const k of kurallar){
    if(k.tur==="acil"){
      if(!(aylikGider>0)){out.push({kural:k,durum:"veri_yok",mevcut:null,aciklama:"Aylık zarf gideri yok; acil durum fonu hesaplanamıyor."});continue;}
      const ay=d.siniflar.tl.tutar/aylikGider;
      out.push({kural:k,durum:ay>=k.alt?"uyuyor":"disinda",mevcut:ay,aciklama:`TL ve mevduat ${ayYaz(ay)} aylık gider; senin kuralın en az ${ayYaz(k.alt)} ay.`});continue;
    }
    if(!(d.toplam>0)||d.eksikFiyat){out.push({kural:k,durum:"veri_yok",mevcut:null,aciklama:d.toplam>0?"Bazı varlıkların fiyatı henüz yok; oranlar hesaplanamıyor.":"Henüz değeri hesaplanan varlık yok."});continue;}
    if(k.tur==="sinif"){
      const o=d.siniflar[k.hedef].oran,y=o*100,uy=y>=k.alt-1e-9&&y<=k.ust+1e-9;
      out.push({kural:k,durum:uy?"uyuyor":"disinda",mevcut:o,aciklama:`${SINIF_AD[k.hedef]} ${yz(o)}, senin bandın %${k.alt}–%${k.ust}.`});
    }else if(k.tur==="tek"){
      const xs=d.satirlar.filter(s=>s.deger!=null).map(s=>({s,o:s.deger/d.toplam})).sort((a,b)=>b.o-a.o),asan=xs.filter(x=>x.o*100>k.ust+1e-9);
      if(asan.length)for(const x of asan)out.push({kural:k,durum:"disinda",mevcut:x.o,aciklama:`${x.s.ad} ${yz(x.o)}, senin sınırın %${k.ust}.`});
      else out.push({kural:k,durum:"uyuyor",mevcut:xs[0]?xs[0].o:null,aciklama:`Hiçbir varlık %${k.ust} sınırını geçmiyor${xs[0]?` (en büyük: ${xs[0].s.ad} ${yz(xs[0].o)})`:""}.`});
    }
  }
  return out;
}

const aylikOran=y=>Math.pow(1+(Number(y)||0)/100,1/12)-1;
// Her ay önce getiri işler, sonra katkı eklenir (ozgurlukSuresi ile aynı sıra). Tutarlar kuruş.
export function projeksiyon({baslangic=0,aylik=0,ay,getiriYillik=0,enflasyonYillik=0}){
  if(!Number.isInteger(ay)||ay<1||ay>600)return null;
  const r=aylikOran(getiriYillik);let b=baslangic;
  for(let i=0;i<ay;i++)b=b*(1+r)+aylik;
  return {nominal:Math.round(b),reel:Math.round(b/Math.pow(1+(Number(enflasyonYillik)||0)/100,ay/12)),katki:baslangic+aylik*ay};
}
export function hedefIcinAylik({hedef,baslangic=0,ay,getiriYillik=0}){
  const r=aylikOran(getiriYillik),g=Math.pow(1+r,ay),A=r>0?(g-1)/r:ay;
  return Math.max(0,Math.ceil((hedef-baslangic*g)/A));
}
// Basit faiz; anapara kuruş, oranlar %. tufeYillik ondalık (0.30 = %30) ya da null.
export function mevduatHesabi({anapara,faizYillik,gun,stopaj,tufeYillik=null}){
  const brut=Math.round(anapara*faizYillik/100*gun/365),stopajTutar=Math.round(brut*stopaj/100),net=brut-stopajTutar,netYillik=net/anapara*365/gun;
  return {brut,stopajTutar,net,netYillik,reelYillik:tufeYillik==null?null:(1+netYillik)/(1+tufeYillik)-1};
}
export function tufeYillik(tufe){
  const s=tufe[tufe.length-1];if(!s)return null;
  const o=tufe.find(x=>x.ay===ayGeri(s.ay,12));
  return o&&o.deger>0?s.deger/o.deger-1:null;
}
