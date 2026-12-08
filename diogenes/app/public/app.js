// Diogenes arayüzü: tek sayfa, dört sekme ve Ayarlar. Veri /api/durum'dan; hesaplar sunucuda.
import {tl,kurusa,ayAdi,ozgurlukSuresi,VARSAYILAN_MERDIVEN,VARLIK_TURLERI,SINIFLAR,ondalikOku,isaretliOku} from "/core.js";
import {projeksiyon,mevduatHesabi,hedefIcinAylik} from "/varlik.js";
import {harcamaHizi,zarfTahmini} from "/harcama.js";

const $=(s,k=document)=>k.querySelector(s);
const h=(tag,attrs={},...kids)=>{
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(k.startsWith("on"))e.addEventListener(k.slice(2),v);
    else if(v===true)e.setAttribute(k,"");
    else if(v!==false&&v!=null)e.setAttribute(k,v);
  }
  for(const c of kids.flat(Infinity))if(c!=null&&c!==false)e.append(c instanceof Node?c:String(c));
  return e;
};
async function api(yol,{method="GET",govde}={}){
  const r=await fetch(yol,{method,headers:{"Content-Type":"application/json"},body:govde?JSON.stringify(govde):undefined});
  if(r.status===401){location.href="/giris.html";throw new Error("Giriş gerekli.");}
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||"Bir şey ters gitti.");
  return j;
}
const sakla={oku:k=>{try{return localStorage.getItem(k)}catch{return null}},yaz:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
const tlYaz=k=>k==null?"":String(k/100).replace(".",",");

let D=null,sekme="zarflar",ay=null,sihirbazAdim=0;
const kok=$("#kok");
function bildir(m,hata=false){const t=h("div",{class:"bildiri"+(hata?" hata":""),role:"status"},m);document.body.append(t);setTimeout(()=>t.remove(),3500);}
async function yukle(){try{D=await api("/api/durum"+(ay?`?ay=${ay}`:""));ay=D.ay;ciz();}catch(e){bildir(e.message,true);}}
let mesgul=false;
async function is(fn,mesaj){if(mesgul)return;mesgul=true;try{await fn();if(mesaj)bildir(mesaj);await yukle();}catch(e){bildir(e.message,true);}finally{mesgul=false;}}

function ciz(){
  kok.replaceChildren();
  if(!D.kurulum){kok.append(sihirbaz());return;}
  const ekran={zarflar:zarflarEkrani,hedefler:hedeflerEkrani,gecmis:gecmisEkrani,karne:karneEkrani,piyasa:piyasaEkrani,ayarlar:ayarlarEkrani}[sekme]();
  kok.append(ust(),ekran,alt());
}
const SEKMELER=[["zarflar","Zarflar"],["hedefler","Varlıklar"],["gecmis","Geçmiş"],["karne","Karne"],["piyasa","Piyasa"]];
const ust=()=>h("header",{class:"ust"},h("h1",{},sekme==="ayarlar"?"Ayarlar":"Diogenes"),
  h("div",{class:"ust-dugmeler"},
    sekme!=="ayarlar"&&h("button",{class:"ikon","aria-label":"Asistana sor",onclick:()=>sohbetAc()},"💬"),
    h("button",{class:"ikon","aria-label":sekme==="ayarlar"?"Ayarları kapat":"Ayarlar",onclick:()=>{sekme=sekme==="ayarlar"?"zarflar":"ayarlar";ciz();}},sekme==="ayarlar"?"✕":"⚙︎")));
const alt=()=>h("nav",{class:"alt"},SEKMELER.map(([k,ad])=>h("button",{class:sekme===k?"secili":"",onclick:()=>{sekme=k;ciz();}},ad)));
function ayDegis(n){const [y,m]=ay.split("-").map(Number);ay=new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);yukle();}
const aySecici=()=>h("div",{class:"ay"},h("button",{class:"ikon","aria-label":"Önceki ay",onclick:()=>ayDegis(-1)},"‹"),h("strong",{},ayAdi(ay)),h("button",{class:"ikon","aria-label":"Sonraki ay",onclick:()=>ayDegis(1)},"›"));

function sayfa(baslik,icerik,kaydet){
  const arka=h("div",{class:"arka",onclick:e=>{if(e.target===arka)arka.remove();}});
  const form=h("form",{class:"sayfa",onsubmit:async e=>{e.preventDefault();const d=form.querySelector("button[type=submit]");if(d.disabled)return;d.disabled=true;try{await kaydet(new FormData(form));arka.remove();await yukle();}catch(err){bildir(err.message,true);}finally{d.disabled=false;}}},
    h("h2",{},baslik),icerik,h("div",{class:"dugmeler"},h("button",{class:"ana",type:"submit"},"Kaydet"),h("button",{type:"button",onclick:()=>arka.remove()},"Vazgeç")));
  arka.append(form);document.body.append(arka);const ilk=form.querySelector("input");if(ilk)ilk.focus();
  return arka;
}
const alan=(etiket,girdi)=>h("label",{},h("span",{},etiket),girdi);
const zarfSecimi=(ad,secili,pasifOlabilir=false)=>{
  const pasif=pasifOlabilir&&secili!=null&&secili!==""&&!D.durum.zarflar.some(z=>String(z.id)===String(secili))?D.zarflar.find(z=>String(z.id)===String(secili)):null;
  return h("select",{name:ad},h("option",{value:""},"Atanmamış"),D.durum.zarflar.map(z=>h("option",{value:z.id,selected:String(z.id)===String(secili)},z.ad)),
    pasif&&h("option",{value:pasif.id,selected:true},pasif.ad+" (silinmiş)"));
};

function zarflarEkrani(){
  const d=D.durum;
  return h("main",{},piyasaSeridi(),aySecici(),
    D.oneriler.map(oneriKarti),
    h("section",{},d.zarflar.map(zarfSatiri),
      h("div",{class:"zarf"+(d.atanmamis<0?" eksi":"")},h("div",{class:"zarf-ust"},h("span",{},"Atanmamış"),h("b",{},tl(d.atanmamis))))),
    h("div",{class:"islemler"},h("button",{onclick:()=>gelirFormu()},"+ Gelir")),
    h("button",{class:"fab","aria-label":"Harcama ekle",onclick:()=>harcamaFormu()},"+"));
}
function zarfSatiri(z){
  const oran=z.konan>0?Math.max(0,Math.min(100,Math.round(z.kalan/z.konan*100))):0;
  return h("div",{class:"zarf"+(z.kalan<0?" eksi":"")},
    h("div",{class:"zarf-ust"},h("span",{},z.ad),h("b",{},tl(z.kalan))),
    h("div",{class:"cubuk"},h("i",{style:`width:${oran}%`})),
    h("small",{},`Konan ${tl(z.konan)} / ${tl(z.aylik)} · Harcanan ${tl(z.harcanan)}`),
    (()=>{const hz=z.kalan>0&&D.ay===D.bugun.slice(0,7)?harcamaHizi(z,D.bugun):null;return hz&&h("small",{class:"hiz"},`Bu hızla ayın ${Number(hz.biter.slice(8))}. günü biter.`);})());
}
function oneriKarti(o){
  const karar=k=>is(()=>api("/api/oneri",{method:"POST",govde:{id:o.id,karar:k}}),k==="onayla"?"Uygulandı.":"Reddedildi.");
  return h("article",{class:"oneri"},h("h3",{},o.baslik),o.aciklama&&h("p",{},o.aciklama),
    h("ul",{},o.satirlar.map(s=>h("li",{},h("span",{},s.ad),h("b",{},tl(s.tutar))))),
    h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>karar("onayla")},"Onayla"),
      o.duzenlenebilir&&h("button",{onclick:()=>dagitimDuzenle(o)},"Düzenle"),
      h("button",{onclick:()=>karar("reddet")},"Reddet")));
}
function dagitimDuzenle(o){
  const bilgi=h("p",{class:"sayac"});
  const tutarG=h("input",{name:"tutar",inputmode:"decimal",value:tlYaz(o.tutar)});
  const girdiler=D.durum.zarflar.map(z=>{const s=o.satirlar.find(x=>x.zarf_id===z.id);return [z,h("input",{inputmode:"decimal",value:s?tlYaz(s.tutar):""})];});
  const say=()=>{const top=girdiler.reduce((t,[,g])=>t+(kurusa(g.value)||0),0),gelen=kurusa(tutarG.value)||0;bilgi.textContent=`Atanmamış kalacak: ${tl(gelen-top)}`;bilgi.classList.toggle("eksi",top>gelen);};
  for(const g of [tutarG,...girdiler.map(x=>x[1])])g.addEventListener("input",say);
  say();
  sayfa("Dağıtımı düzenle",[alan("Gelen tutar (₺)",tutarG),...girdiler.map(([z,g])=>alan(`${z.ad} (eksik ${tl(z.eksik)})`,g)),bilgi],async()=>{
    await api("/api/oneri",{method:"POST",govde:{id:o.id,karar:"onayla",duzenleme:{tutar:tutarG.value,kalemler:girdiler.filter(([,g])=>g.value.trim()).map(([z,g])=>({zarf_id:z.id,tutar:g.value}))}}});
    bildir("Uygulandı.");
  });
}
function harcamaFormu(k=null){
  const sonZarf=sakla.oku("sonZarf"),istekId=crypto.randomUUID();
  const tutarG=h("input",{name:"tutar",inputmode:"decimal",required:true,value:k?tlYaz(k.tutar_kurus):""});
  const zarfG=zarfSecimi("zarf_id",k?k.zarf_id:sonZarf,!!k);
  const acikG=h("input",{name:"aciklama",required:true,maxlength:80,value:k?k.aciklama:""});
  // Zarfı Diyar seçtiyse tahmin dokunmaz; açıklamadan çıkınca ya da 300 ms yazma durunca tahmin edilir.
  let elle=!!k,zaman=null;
  zarfG.addEventListener("change",()=>{elle=true;});
  const tahminEt=()=>{if(elle)return;const id=zarfTahmini(acikG.value,D.tahmin||{},new Set(D.durum.zarflar.map(z=>z.id)));if(id!=null)zarfG.value=String(id);};
  acikG.addEventListener("input",()=>{clearTimeout(zaman);zaman=setTimeout(tahminEt,300);});
  acikG.addEventListener("blur",tahminEt);
  const sik=!k&&D.sik&&D.sik.length?h("div",{class:"sik"},D.sik.map(s=>h("button",{type:"button",onclick:()=>{
    tutarG.value=tlYaz(s.tutar);acikG.value=s.aciklama;
    if(s.zarf_id!=null&&D.durum.zarflar.some(z=>z.id===s.zarf_id)){zarfG.value=String(s.zarf_id);elle=true;}else tahminEt();
    tutarG.focus();tutarG.select();}},`${s.aciklama} · ${tl(s.tutar)}`))):null;
  let arka;
  arka=sayfa(k?"Harcamayı düzenle":"Harcama ekle",[
    sik,
    alan("Tutar (₺)",tutarG),
    alan("Zarf",zarfG),
    alan("Açıklama",acikG),
    alan("Tarih",h("input",{name:"tarih",type:"date",value:k?k.tarih:D.bugun})),
    k&&h("button",{type:"button",class:"tehlike",onclick:()=>{if(confirm("Bu harcama silinsin mi?")){arka.remove();is(()=>api("/api/harcama/sil",{method:"POST",govde:{id:k.id}}),"Silindi.");}}},"Sil"),
  ],async f=>{
    const g={tutar:f.get("tutar"),zarf_id:f.get("zarf_id")||null,aciklama:f.get("aciklama"),tarih:f.get("tarih")};
    if(k)await api("/api/harcama/duzenle",{method:"POST",govde:{id:k.id,...g}});
    else{await api("/api/harcama",{method:"POST",govde:{istek_id:istekId,...g}});sakla.yaz("sonZarf",g.zarf_id||"");}
    bildir("Kaydedildi.");
  });
}
function gelirFormu(k=null){
  let arka;
  arka=sayfa(k?"Geliri düzenle":"Gelir ekle",[
    alan("Tutar (₺)",h("input",{name:"tutar",inputmode:"decimal",required:true,value:k?tlYaz(k.tutar_kurus):""})),
    alan("Açıklama",h("input",{name:"aciklama",required:true,maxlength:80,value:k?k.aciklama:""})),
    alan("Tarih",h("input",{name:"tarih",type:"date",value:k?k.tarih:D.bugun})),
    k&&h("button",{type:"button",class:"tehlike",onclick:()=>{if(confirm("Bu gelir silinsin mi? Dağıtılmış para Atanmamış'ı eksiye düşürebilir.")){arka.remove();is(()=>api("/api/gelir/sil",{method:"POST",govde:{id:k.id}}),"Silindi.");}}},"Sil"),
  ],async f=>{
    const g={tutar:f.get("tutar"),aciklama:f.get("aciklama"),tarih:f.get("tarih")};
    await api(k?"/api/gelir/duzenle":"/api/gelir",{method:"POST",govde:k?{id:k.id,...g}:g});
    bildir(k?"Kaydedildi.":"Gelir eklendi; dağıtım önerisi hazır.");
  });
}
// Görev 8 ve 9 bu satırın üstüne ekler.
// Sunucudaki varlık satırı → düzenlenebilir satır (kod öneksiz, sayılar virgüllü). Gizli alanlar da taşınır ki liste kaydı onları silmesin.
const sayiYaz=x=>x==null?"":String(x).replace(".",",");
const varlikSatiri=r=>({id:r.id,eski_miktar:r.miktar,tur:r.tur,ad:r.ad,kod:r.tur==="doviz"?r.kod.replace(/TRY$/,""):r.kod.replace(/^(FON|BIST):/,""),miktar:sayiYaz(r.miktar),
  alis_tarihi:r.alis_tarihi||"",maliyet:r.maliyet_kurus==null?"":tlYaz(r.maliyet_kurus),faiz:sayiYaz(r.faiz_yillik),vade_bitis:r.vade_bitis||""});
const LISTELER={
  gelir_plani:{baslik:"Gelir planı",yeni:{ad:"",tutar:"",gun:""},alanlar:[["ad","Ad"],["tutar","Tutar (₺)","para"],["gun","Gün","sayi"]],
    kaynak:()=>D.gelirPlani,donustur:r=>({id:r.id,ad:r.ad,tutar:tlYaz(r.tutar_kurus),gun:String(r.gun)}),
    ilk:()=>[{ad:"Ayın 1'i",tutar:"15000",gun:"1"},{ad:"Ayın 7'si",tutar:"4000",gun:"7"},{ad:"Ayın 16'sı",tutar:"16000",gun:"16"}]},
  zarflar:{baslik:"Zarflar",yeni:{ad:"",aylik:"",otomatik:false},alanlar:[["ad","Zarf adı"],["aylik","Aylık (₺)","para"],["otomatik","Otomatik","onay"]],sirali:true,
    kaynak:()=>D.zarflar.filter(z=>z.aktif).sort((a,b)=>a.sira-b.sira||a.id-b.id),donustur:r=>({id:r.id,ad:r.ad,aylik:tlYaz(r.aylik_kurus),otomatik:!!r.otomatik})},
  abonelikler:{baslik:"Abonelikler",yeni:{ad:"",tutar:"",gun:"",zarf_id:null},alanlar:[["ad","Ad"],["tutar","Tutar (₺)","para"],["gun","Gün","sayi"],["zarf_id","Zarf","zarf"]],
    kaynak:()=>D.abonelikler,donustur:r=>({id:r.id,ad:r.ad,tutar:tlYaz(r.tutar_kurus),gun:String(r.gun),zarf_id:r.zarf_id,aktif:r.aktif})},
  borclar:{baslik:"Borçlar",yeni:{ad:"",kalan:"",aylik:"",kalan_taksit:"",gun:"",zarf_id:null},alanlar:[["ad","Ad"],["kalan","Kalan (₺)","para"],["aylik","Aylık ödeme (₺)","para"],["kalan_taksit","Kalan taksit","sayi"],["gun","Ödeme günü","sayi"],["zarf_id","Zarf","zarf"]],
    kaynak:()=>D.borclar,donustur:r=>({id:r.id,ad:r.ad,kalan:tlYaz(r.kalan_kurus),aylik:tlYaz(r.aylik_kurus),kalan_taksit:r.kalan_taksit==null?"":String(r.kalan_taksit),gun:r.gun==null?"":String(r.gun),zarf_id:r.zarf_id??null})},
  varliklar:{baslik:"Varlıklar",yeni:{tur:"tl",ad:"",kod:"",miktar:""},alanlar:[["tur","Tür","varlik"],["ad","Ad"],["kod","Kod (fon/hisse/USD)"],["miktar","Miktar (ör. 5,25)","para"]],
    kaynak:()=>D.varliklar||[],donustur:varlikSatiri},
  politika:{baslik:"Politika kuralları",yeni:{tur:"sinif",hedef:"altin",alt:"",ust:""},alanlar:[["tur","Kural","politika"],["hedef","Sınıf","sinif"],["alt","En az (% / ay)","para"],["ust","En çok (%)","para"]],
    kaynak:()=>D.politika||[],donustur:r=>({id:r.id,tur:r.tur,hedef:r.hedef||"altin",alt:r.alt==null?"":String(r.alt).replace(".",","),ust:r.ust==null?"":String(r.ust).replace(".",",")})},
  yatirim_pay:{baslik:"Yatırım payları",genis:true,yeni:{tur:"tl",ad:"",kod:"",oran:""},alanlar:[["tur","Tür","varlik"],["ad","Ad"],["kod","Kod (fon/hisse/USD)"],["oran","Pay (%)","para"]],
    kaynak:()=>D.yatirim.paylar,donustur:r=>({id:r.id,tur:r.tur,ad:r.ad,kod:r.tur==="doviz"?r.kod.replace(/TRY$/,""):r.kod.replace(/^(FON|BIST):/,""),oran:String(r.oran).replace(".",",")})},
  merdiven:{baslik:"Hedef merdiveni",yeni:{ad:"",hedef:"",biriken:"",kural:null},alanlar:[["ad","Basamak"],["hedef","Hedef (₺)","para"],["biriken","Biriken (₺)","para"]],sirali:true,
    kaynak:()=>D.merdiven,donustur:r=>({id:r.id,ad:r.ad,kural:r.kural,hedef:r.kural?"":tlYaz(r.hedef_kurus),biriken:tlYaz(r.biriken_kurus),eski_biriken:r.biriken_kurus}),
    ilk:()=>VARSAYILAN_MERDIVEN.map(b=>({ad:b.ad,kural:b.kural,hedef:"",biriken:""}))},
  izleme:{baslik:"İzleme listesi (piyasa)",yeni:{tur:"bist",kod:""},alanlar:[["tur","Tür","izleme"],["kod","Kod (ör. THYAO, AAPL, TTE)"]],
    kaynak:()=>D.izleme||[],donustur:r=>({id:r.id,tur:r.tur,kod:r.kod})},
};
function listeEditoru(anahtar,ekBilgi){
  const L=LISTELER[anahtar];
  let satirlar=L.kaynak().map(L.donustur);
  const bilinen=satirlar.map(r=>r.id).filter(Boolean);
  if(!satirlar.length)satirlar=L.ilk?L.ilk():[{...L.yeni}];
  const kutu=h("div",{class:"liste"});
  const bildirEk=()=>{if(ekBilgi)ekBilgi(satirlar);};
  function girdi(r,[k,etiket,tur]){
    const degis=e=>{r[k]=e.target.value===""&&tur==="zarf"?null:e.target.value;bildirEk();};
    if(tur==="onay"){
      // Otomatik zarf: aylığı bağlı borç ve aboneliklerden hesaplanır (borç takibi).
      const bagsiz=r[k]&&r.id&&!(D.borclar||[]).some(b=>b.zarf_id===r.id)&&!(D.abonelikler||[]).some(a=>a.aktif&&a.zarf_id===r.id);
      return h("label",{class:"onay",title:"Aylığı bağlı borç ve aboneliklerden hesapla"},h("input",{type:"checkbox","aria-label":"Aylığı borç ve aboneliklerden hesapla",checked:!!r[k],onchange:e=>{r[k]=e.target.checked;yeniden();}}),etiket,bagsiz&&h("small",{class:"uyari"}," Bu zarfa bağlı borç ya da abonelik yok."));
    }
    if(tur==="zarf")return h("select",{"aria-label":etiket,onchange:degis},h("option",{value:""},"Atanmamış"),D.zarflar.filter(z=>z.aktif).map(z=>h("option",{value:z.id,selected:String(z.id)===String(r[k])},z.ad)));
    if(tur==="varlik")return h("select",{"aria-label":etiket,onchange:degis},VARLIK_TURLERI.map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    if(tur==="politika")return h("select",{"aria-label":etiket,onchange:degis},[["sinif","Sınıf bandı"],["tek","Tek varlık sınırı"],["acil","Acil fon (ay)"]].map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    if(tur==="sinif")return h("select",{"aria-label":etiket,onchange:degis},SINIFLAR.map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    if(tur==="izleme")return h("select",{"aria-label":etiket,onchange:degis},[["bist","BIST"],["abd","ABD"],["fon","Fon"]].map(([v,a])=>h("option",{value:v,selected:v===r[k]},a)));
    const kurallı=(k==="hedef"&&r.kural)||(k==="aylik"&&r.otomatik);
    return h("input",{"aria-label":etiket,placeholder:kurallı?"Otomatik":etiket,disabled:!!kurallı,value:r[k]??"",inputmode:tur==="para"?"decimal":tur==="sayi"?"numeric":"text",oninput:degis});
  }
  function yeniden(){
    // Beşten fazla alanlı listeler (borçlar) telefonda sığsın: üç sütun, her alanın üstünde küçük başlık.
    const genis=L.genis||L.alanlar.length>4,sutun=L.genis?2:3;
    kutu.replaceChildren(...satirlar.map((r,i)=>h("div",{class:"satir"+(genis?" genis":""),style:genis?`grid-template-columns:repeat(${sutun},minmax(0,1fr))`:`grid-template-columns:repeat(${L.alanlar.length},1fr) auto`},
      L.alanlar.map(a=>genis?h("label",{class:"alan"},h("small",{},a[1]),girdi(r,a)):girdi(r,a)),
      h("div",{class:"satir-dugme"+(genis?" satir-alt":"")},
        L.sirali&&h("button",{type:"button",class:"ikon","aria-label":"Yukarı taşı",disabled:i===0,onclick:()=>{[satirlar[i-1],satirlar[i]]=[satirlar[i],satirlar[i-1]];yeniden();}},"↑"),
        h("button",{type:"button",class:"ikon","aria-label":"Satırı sil",onclick:()=>{satirlar.splice(i,1);yeniden();}},"✕")))),
      h("button",{type:"button",onclick:()=>{satirlar.push({...L.yeni});yeniden();}},"+ Ekle"));
    bildirEk();
  }
  yeniden();
  const SECIM=new Set(["zarf","izleme","varlik","politika","sinif","onay"]);
  const temiz=()=>satirlar.filter(r=>L.alanlar.some(([k,,t])=>!SECIM.has(t)&&String(r[k]??"").trim()));
  return {el:kutu,kaydet:()=>api("/api/liste",{method:"PUT",govde:{tablo:anahtar,bilinen,satirlar:temiz()}})};
}

const ADIMLAR=[
  ["gelir_plani","Gelirin","Para hangi gün ne kadar geliyor? Kontrol et, gerekirse düzelt."],
  ["varliklar","Şu anki birikimin","Her varlığı kendi biriminde yaz: TL tutarı, gram, adet ya da dolar. Fon ve hisse için kodu (ör. TTE, THYAO), döviz için USD ya da EUR yaz. Ondalık için virgül: 5,25. Yoksa satırı sil."],
  ["borclar","Borçların","Kredi kartı, KYK, taksit: kalan tutar ve aylık ödeme. Yoksa satırı sil."],
  ["zarflar","Zarfların","Paranı hangi zarflara ayıracaksın? Üstteki zarf, para gelince önce dolar."],
  ["merdiven","Hedef merdivenin","Ay sonunda kalan para, tamamlanmamış ilk basamağa gider. Kurallı basamakların hedefi kendiliğinden hesaplanır."],
];
function sihirbaz(){
  const [anahtar,baslik,aciklama]=ADIMLAR[sihirbazAdim],son=sihirbazAdim===ADIMLAR.length-1;
  const bilgi=h("p",{class:"sayac"}),plan=D.gelirPlani.reduce((t,g)=>t+g.tutar_kurus,0);
  const ed=listeEditoru(anahtar,anahtar==="zarflar"?s=>{
    const top=s.reduce((t,r)=>t+(kurusa(r.aylik)||0),0);
    bilgi.textContent=`Dağıtılan ${tl(top)} / Gelir ${tl(plan)} · ${tl(plan-top)} atanmamış`;bilgi.classList.toggle("eksi",top>plan);
  }:null);
  return h("main",{class:"sihirbaz"},h("small",{},`Adım ${sihirbazAdim+1}/${ADIMLAR.length}`),h("h1",{},baslik),h("p",{},aciklama),ed.el,bilgi,
    h("div",{class:"dugmeler"},
      sihirbazAdim>0&&h("button",{onclick:()=>{sihirbazAdim--;ciz();}},"Geri"),
      h("button",{class:"ana",onclick:()=>is(async()=>{await ed.kaydet();if(son)await api("/api/ayar",{method:"POST",govde:{anahtar:"kurulum",deger:"1"}});else sihirbazAdim++;},son?"Kurulum tamam.":null)},son?"Bitir":"İleri")));
}
function ayarlarEkrani(){
  const bolum=anahtar=>{const ed=listeEditoru(anahtar);return h("details",{class:"kart"},h("summary",{},LISTELER[anahtar].baslik),ed.el,h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>is(ed.kaydet,"Kaydedildi.")},"Kaydet")));};
  const getiri=h("input",{inputmode:"decimal",value:String(D.getiri)});
  return h("main",{},["zarflar","gelir_plani","abonelikler","borclar","varliklar","merdiven","izleme"].map(bolum),
    h("section",{class:"kart"},h("h2",{},"Bildirimler"),h("p",{},"Hafta içi sabah piyasa ve bütçe özeti telefona gelir. iPhone'da önce uygulamayı ana ekrana ekle, oradan aç."),
      h("button",{onclick:()=>is(bildirimAc,"Bildirimler açıldı.")},"Bildirimleri aç")),
    h("section",{class:"kart"},h("h2",{},"Projeksiyon"),alan("Yıllık getiri varsayımı (%)",getiri),
      h("button",{onclick:()=>is(()=>api("/api/ayar",{method:"POST",govde:{anahtar:"getiri",deger:getiri.value}}),"Kaydedildi.")},"Kaydet")),
    h("button",{class:"tehlike",onclick:()=>is(async()=>{await api("/api/logout",{method:"POST"});location.href="/giris.html";})},"Çıkış yap"));
}
const MIKTAR_ETIKET={tl:"Tutar (₺)",mevduat:"Anapara (₺)",altin_gram:"Gram",altin_ceyrek:"Adet",doviz:"Miktar",fon:"Adet",hisse:"Adet"};
function varlikFormu(id=null){
  const tum=(D.varliklar||[]).map(varlikSatiri),r=id==null?{tur:"tl",ad:"",kod:"",miktar:"",alis_tarihi:"",maliyet:"",faiz:"",vade_bitis:""}:tum.find(x=>x.id===id);
  const turG=h("select",{name:"tur"},VARLIK_TURLERI.map(([v,a])=>h("option",{value:v,selected:v===r.tur},a)));
  const kodA=alan("Kod (ör. TTE, THYAO)",h("input",{name:"kod",value:r.kod,maxlength:12,autocapitalize:"characters"}));
  const dovA=alan("Para birimi",h("select",{name:"doviz"},[["USD","Dolar ($)"],["EUR","Euro (€)"]].map(([v,a])=>h("option",{value:v,selected:v===r.kod},a))));
  const faizA=alan("Yıllık faiz (%)",h("input",{name:"faiz",inputmode:"decimal",value:r.faiz}));
  const vadeA=alan("Vade bitişi",h("input",{name:"vade_bitis",type:"date",value:r.vade_bitis}));
  const miktarEt=h("span",{});
  const goster=()=>{const t=turG.value;kodA.hidden=!(t==="fon"||t==="hisse");dovA.hidden=t!=="doviz";faizA.hidden=vadeA.hidden=t!=="mevduat";miktarEt.textContent=MIKTAR_ETIKET[t];};
  turG.addEventListener("change",goster);
  let arka;
  arka=sayfa(id==null?"Varlık ekle":"Varlığı düzenle",[
    alan("Tür",turG),alan("Ad",h("input",{name:"ad",required:true,maxlength:40,value:r.ad})),kodA,dovA,
    h("label",{},miktarEt,h("input",{name:"miktar",inputmode:"decimal",required:true,placeholder:"ör. 5,25",value:r.miktar})),faizA,vadeA,
    alan("Alış tarihi (isteğe bağlı)",h("input",{name:"alis_tarihi",type:"date",value:r.alis_tarihi})),
    alan("Toplam maliyet ₺ (isteğe bağlı)",h("input",{name:"maliyet",inputmode:"decimal",value:r.maliyet})),
    id!=null&&h("button",{type:"button",class:"tehlike",onclick:()=>{if(confirm("Bu varlık silinsin mi?")){arka.remove();is(()=>api("/api/liste",{method:"PUT",govde:{tablo:"varliklar",bilinen:tum.map(x=>x.id),satirlar:tum.filter(x=>x.id!==id)}}),"Silindi.");}}},"Sil"),
  ],async f=>{
    const t=f.get("tur"),yeni={id:id??undefined,eski_miktar:r.eski_miktar,tur:t,ad:f.get("ad"),kod:t==="doviz"?f.get("doviz"):f.get("kod"),miktar:f.get("miktar"),
      alis_tarihi:f.get("alis_tarihi"),maliyet:f.get("maliyet"),faiz:f.get("faiz"),vade_bitis:f.get("vade_bitis")};
    await api("/api/liste",{method:"PUT",govde:{tablo:"varliklar",bilinen:tum.map(x=>x.id),satirlar:id==null?[...tum,yeni]:tum.map(x=>x.id===id?yeni:x)}});
    bildir("Kaydedildi.");
  });
  goster();
}
const miktarYaz=s=>s.tur==="tl"?"":s.tur==="mevduat"?(s.faiz_yillik!=null?`yıllık %${sayiYaz(s.faiz_yillik)}`:""):`${s.miktar.toLocaleString("tr-TR",{maximumFractionDigits:6})} ${s.birim}`;
function varlikDetay(s){
  const p=[miktarYaz(s)];
  if(s.durum==="eski")p.push(`eski fiyat (${s.fiyatGun.slice(8)}.${s.fiyatGun.slice(5,7)})`);
  if(s.durum==="fiyat_yok")p.push("fiyat yarın sabah gelir");
  if(s.kar!=null)p.push(`${s.kar>=0?"+":""}${tl(s.kar)} (${yuzdeYaz(s.karOran)}${s.reelOran!=null?`, reel ${yuzdeYaz(s.reelOran)}`:""})`);
  return p.filter(Boolean).join(" · ");
}
function hesapMakineleri(V){
  const P=D.piyasaVarsayim||{},yzd=x=>x==null?"":sayiYaz(Math.round(x*1000)/10),say=el=>isaretliOku(el.value),okunmaz=(...els)=>els.some(e=>e.value.trim()&&Number.isNaN(isaretliOku(e.value)));
  const g=(ad,deger="")=>h("input",{inputmode:"decimal",value:deger,"aria-label":ad}),not=h("small",{},"Varsayımlarla yapılmış hesap; tavsiye değil.");
  const pBas=g("Başlangıç",tlYaz(V.toplam)),pAy=g("Aylık ek"),pSure=g("Süre (ay)","24"),pGet=g("Getiri"),pEnf=g("Enflasyon",yzd(P.tufeYillik)),pSon=h("p",{class:"sayac"});
  const p=()=>{if(okunmaz(pSure,pGet,pEnf)){pSon.textContent="Süre, getiri ya da enflasyon okunamadı. Örnek: 30 ya da -5,5";return;}const ay=Math.round(say(pSure)),r=pGet.value.trim()?projeksiyon({baslangic:kurusa(pBas.value)||0,aylik:kurusa(pAy.value)||0,ay,getiriYillik:say(pGet),enflasyonYillik:say(pEnf)||0}):null;
    pSon.textContent=r?`${ay} ay sonra ${tl(r.nominal)}; bugünün parasıyla ${tl(r.reel)} (koyduğun ${tl(r.katki)}).`:"Süreyi (1–600 ay) ve beklediğin yıllık getiriyi gir.";};
  const mAna=g("Anapara"),mFaiz=g("Faiz",P.mevduat==null?"":sayiYaz(P.mevduat)),mGun=g("Gün","32"),mSto=g("Stopaj",sakla.oku("stopaj")||""),mSon=h("p",{class:"sayac"});
  const m=()=>{sakla.yaz("stopaj",mSto.value);if(okunmaz(mFaiz,mGun,mSto)){mSon.textContent="Faiz, gün ya da stopaj okunamadı.";return;}const a=kurusa(mAna.value),f=say(mFaiz),gn=Math.round(say(mGun)),s=say(mSto);
    if(!(a>0&&f>=0&&gn>0&&s>=0)){mSon.textContent=mSto.value.trim()?"Anapara, faiz ve gün gir.":"Güncel stopaj oranını bankandan kontrol edip yaz.";return;}
    const r=mevduatHesabi({anapara:a,faizYillik:f,gun:gn,stopaj:s,tufeYillik:P.tufeYillik??null});
    mSon.textContent=`Brüt ${tl(r.brut)}, stopaj ${tl(r.stopajTutar)}, net ${tl(r.net)}. Net yıllık ${yuzdeYaz(r.netYillik).replace("+","")}${r.reelYillik!=null?`; son 12 ay TÜFE'ye göre reel ${yuzdeYaz(r.reelYillik)}`:""}.`;};
  const hHed=g("Hedef"),hSure=g("Süre (ay)","36"),hGet=g("Getiri"),hSon=h("p",{class:"sayac"});
  const hh=()=>{if(okunmaz(hSure,hGet)){hSon.textContent="Süre ya da getiri okunamadı. Örnek: 30 ya da -5,5";return;}const hd=kurusa(hHed.value),ay=Math.round(say(hSure));
    if(!(hd>0&&ay>=1&&ay<=600&&hGet.value.trim())){hSon.textContent="Hedef tutarı, süreyi ve beklediğin yıllık getiriyi gir.";return;}
    const a=hedefIcinAylik({hedef:hd,baslangic:V.toplam,ay,getiriYillik:say(hGet)});
    hSon.textContent=a===0?"Mevcut birikim hedefe yetiyor.":`Ayda yaklaşık ${tl(a)} (mevcut ${tl(V.toplam)} ile başlayarak).`;};
  for(const [els,fn] of [[[pBas,pAy,pSure,pGet,pEnf],p],[[mAna,mFaiz,mGun,mSto],m],[[hHed,hSure,hGet],hh]])for(const e of els)e.addEventListener("input",fn);
  p();m();hh();
  return h("section",{class:"kart"},h("h2",{},"Hesap makineleri"),
    h("details",{open:true},h("summary",{},"Birikim projeksiyonu"),alan("Başlangıç (₺)",pBas),alan("Aylık ek (₺)",pAy),alan("Süre (ay)",pSure),alan("Beklenen yıllık getiri (%)",pGet),alan("Yıllık enflasyon varsayımı (%)",pEnf),pSon),
    h("details",{},h("summary",{},"Mevduat hesabı"),alan("Anapara (₺)",mAna),alan("Yıllık faiz (%)",mFaiz),alan("Vade (gün)",mGun),alan("Stopaj (%)",mSto),mSon),
    h("details",{},h("summary",{},"Hedefe aylık ne gerekir?"),alan("Hedef (₺)",hHed),alan("Süre (ay)",hSure),alan("Beklenen yıllık getiri (%)",hGet),hSon),not);
}
function aylikPlanKarti(){
  const P=D.aylikPlan;if(!P)return null;
  const yz=x=>x==null?"—":"%"+String(x).replace(".",",");
  const karar=k=>is(()=>api("/api/aylik-plan",{method:"POST",govde:{ay:P.ay,karar:k}}),k==="uygula"?"Paylar güncellendi.":"Bu ay geçildi.");
  const bag=(href,metin)=>h("a",{href,target:"_blank",rel:"noopener noreferrer"},metin);
  return h("section",{class:"kart"},h("h2",{},P.baslik),
    h("ul",{class:"gecmis"},
      P.satirlar.map(s=>h("li",{},h("span",{},s.ad,h("small",{},(s.eski==null?`yeni · ${yz(s.yeni)}`:s.eski===s.yeni?yz(s.yeni):`${yz(s.eski)} → ${yz(s.yeni)}`)+(s.tl!=null?` · ${tl(s.tl)}`:""))))),
      P.cikan.map(c=>h("li",{},h("span",{},c.ad,h("small",{},`çıkıyor · ${yz(c.oran)}`))))),
    P.aktarim.map(a=>h("p",{class:"uyari"},`${a.ad} payında biriken ${tl(a.tutar)} ${P.hedef} payına aktarılacak.`)),
    P.engel&&h("p",{class:"uyari"},P.engel),
    h("p",{},bag(P.kaynak.bulten_url,"Bülten")," · ",bag(P.kaynak.agirlik_url,"Endeks ağırlıkları")),
    h("div",{class:"dugmeler"},
      h("button",{class:"ana",disabled:!!P.engel,onclick:()=>karar("uygula")},"Uygula"),
      h("button",{onclick:()=>{if(confirm("Bu ayın planı geçilsin mi? Paylar değişmez."))karar("gec");}},"Bu ay geç")),
    h("small",{},"Kaynağı sen seçtin; Diogenes yalnız takip eder. Tavsiye değil."));
}
function payNotu(p){
  const g=(D.yatirim.gorunum||[]).find(x=>x.pay_id===p.id)||{},s=[`Bekleyen ${tl(p.bekleyen_kurus)}`];
  if(g.aylik!=null)s.push(`ayda ≈ ${tl(g.aylik)}`);
  if(p.bekleyen_kurus>0){if(g.fiyatYok)s.push("fiyat yok");else if(g.lot!=null)s.push(g.yeter?`1 lota yetiyor (≈ ${g.adet} lot)`:`1 lot ≈ ${tl(g.lot)}, ${tl(g.eksik)} eksik`);}
  return s.join(" · ");
}
function tutarAyari(anahtar,etiket,deger){
  const i=h("input",{inputmode:"decimal",value:tlYaz(deger),placeholder:"boş"});
  return alan(etiket,h("span",{},i,h("button",{type:"button",onclick:()=>is(()=>api("/api/ayar",{method:"POST",govde:{anahtar,deger:i.value}}),"Kaydedildi.")},"Kaydet")));
}
function yatirimKarti(){
  const Y=D.yatirim,ed=listeEditoru("yatirim_pay");
  const sec=h("select",{"aria-label":"Yatırım basamağı",onchange:e=>e.target.value&&is(()=>api("/api/ayar",{method:"POST",govde:{anahtar:"yatirim_basamak",deger:e.target.value}}),"Kaydedildi.").then(()=>{e.target.value=String(D.yatirim.basamak_id??"");})},
    h("option",{value:""},"Basamak seç"),D.merdiven.map(b=>h("option",{value:b.id,selected:b.id===Y.basamak_id},b.ad)));
  return h("section",{class:"kart"},h("h2",{},"Yatırım planım"),
    !Y.paylar.length&&h("p",{},"Henüz pay girmedin. Payları sen belirlersin; Diogenes yalnız hesaplar."),
    Y.basamak_id!=null&&!Y.havuz&&Y.onceki&&h("p",{},`Plan henüz başlamadı. Önündeki basamak: ${Y.onceki.ad}${Y.onceki.kalan==null?".":`, kalan ${tl(Y.onceki.kalan)}.`}`),
    Y.fazla&&h("p",{class:"uyari"},"Bekleyenler basamaktaki paradan fazla. Bekleyeni iptal et ya da basamağın birikenini düzelt."),
    Y.paylar.length>0&&h("ul",{class:"gecmis"},Y.paylar.map(p=>h("li",{},h("span",{},`${p.ad} · %${String(p.oran).replace(".",",")}`,h("small",{},payNotu(p))),
      p.bekleyen_kurus>0&&h("span",{class:"islemler"},h("button",{onclick:()=>alimFormu(p)},"Aldım"),
        h("button",{onclick:()=>{if(confirm(`${p.ad} için bekleyen tutar iptal edilsin mi? Para basamakta kalır.`))is(()=>api("/api/yatirim/iptal",{method:"POST",govde:{pay_id:p.id}}),"İptal edildi.");}},"İptal"))))),
    Y.paylasilmamis>0&&h("p",{},`Paylaşılmamış: ${tl(Y.paylasilmamis)}`),
    alan("Yatırım basamağı",sec),
    h("details",{},h("summary",{},"Tutar ayarları"),
      tutarAyari("yatirim_aylik","Aylık yatırım tutarı (₺)",Y.aylik),
      tutarAyari("yatirim_alt_sinir","TL/mevduat alt sınırı (₺)",Y.altSinir||null)),
    h("details",{},h("summary",{},"Payları düzenle"),ed.el,h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>is(ed.kaydet,"Kaydedildi.")},"Kaydet"))),
    h("small",{},"Payları sen koyarsın; hesap, tavsiye değil."));
}
function alimFormu(p){
  const para=p.tur==="tl"||p.tur==="mevduat",ayni=p.tur==="mevduat"?[]:(D.varliklar||[]).filter(v=>v.tur===p.tur&&v.kod===p.kod),istek_id=crypto.randomUUID();
  sayfa(`${p.ad}: alım kaydı`,[
    alan("Ödenen (₺)",h("input",{name:"tutar",inputmode:"decimal",required:true,value:tlYaz(p.bekleyen_kurus)})),
    alan("Komisyon (₺, isteğe bağlı)",h("input",{name:"komisyon",inputmode:"decimal",placeholder:"0"})),
    !para&&alan(MIKTAR_ETIKET[p.tur],h("input",{name:"miktar",inputmode:"decimal",required:true,placeholder:"ör. 5,25"})),
    alan("Tarih",h("input",{name:"tarih",type:"date",required:true,value:D.bugun,max:D.bugun})),
    ayni.length>0&&alan("Eklenecek varlık",h("select",{name:"varlik_id"},ayni.map(v=>h("option",{value:v.id},v.ad)),h("option",{value:""},"Yeni varlık"))),
  ],async f=>{
    const r=await api("/api/yatirim/alim",{method:"POST",govde:{istek_id,pay_id:p.id,tutar:f.get("tutar"),komisyon:f.get("komisyon"),miktar:f.get("miktar"),tarih:f.get("tarih"),varlik_id:f.get("varlik_id")||null}});
    bildir(r.mesaj||"Kaydedildi.");
  });
}
function hedeflerEkrani(){
  const V=D.varlik,S=V.siniflar;
  const birikim=V.toplam+D.merdiven.reduce((t,b)=>t+b.biriken_kurus,0);
  const yillik=D.aylikToplam*12,hedef=yillik*25,oran=yillik?Math.min(100,Math.round(birikim*0.04/yillik*1000)/10):0;
  const planGelir=D.gelirPlani.reduce((t,g)=>t+g.tutar_kurus,0);
  const ekG=h("input",{inputmode:"decimal",value:tlYaz(Math.max(0,planGelir-D.aylikToplam))});
  const sonuc=h("p",{class:"sayac"});
  const hesapla=()=>{
    const ek=kurusa(ekG.value)||0,s=ozgurlukSuresi(birikim,ek,D.getiri,hedef);
    sonuc.textContent=!yillik?"Önce zarflarını kur."
      :s===null?"Bu tempoyla 50 yılda ulaşılmıyor."
      :`Ayda ${tl(ek)} ile yaklaşık ${Math.floor(s/12)} yıl ${s%12} ay. Yıllık getiri varsayımı %${D.getiri} (Ayarlar'dan değişir). Tavsiye değil, hesap.`;
  };
  ekG.addEventListener("input",hesapla);hesapla();
  const polEd=listeEditoru("politika");
  return h("main",{},
    h("section",{class:"kart"},h("h2",{},"Varlıklarım"),h("div",{class:"buyuk"},tl(V.toplam)),
      V.toplam>0&&h("div",{class:"yigin"},SINIFLAR.map(([k])=>S[k].oran?h("i",{class:"s-"+k,style:`width:${(S[k].oran*100).toFixed(1)}%`}):null)),
      h("div",{class:"lejant"},SINIFLAR.map(([k,a])=>h("span",{},h("i",{class:"s-"+k}),`${a} ${S[k].oran==null?"—":"%"+Math.round(S[k].oran*100)}`))),
      h("ul",{class:"gecmis"},V.satirlar.length?V.satirlar.map(s=>h("li",{onclick:()=>varlikFormu(s.id)},h("span",{},s.ad,h("small",{},varlikDetay(s))),h("b",{},s.deger==null?"—":tl(s.deger)))):h("li",{},"Henüz varlık yok.")),
      h("div",{class:"islemler"},h("button",{onclick:()=>varlikFormu()},"+ Varlık"))),
    h("section",{class:"kart"},h("h2",{},"Politikam"),
      V.politika.length?h("ul",{class:"politika"},V.politika.map(x=>h("li",{class:x.durum},h("span",{},x.durum==="uyuyor"?"✓":x.durum==="disinda"?"!":"…"),x.aciklama)))
        :h("p",{},"Henüz kural koymadın. Örnek kural türleri: sınıf bandı, tek varlık sınırı, acil durum fonu."),
      h("details",{},h("summary",{},"Kuralları düzenle"),polEd.el,h("div",{class:"dugmeler"},h("button",{class:"ana",onclick:()=>is(polEd.kaydet,"Kaydedildi.")},"Kaydet"))),
      h("small",{},"Kuralları sen koyarsın; Diogenes yalnız uyup uymadığını gösterir.")),
    aylikPlanKarti(),
    yatirimKarti(),
    h("section",{class:"kart"},h("h2",{},"Finansal özgürlük"),h("div",{class:"buyuk"},`%${oran}`),h("div",{class:"cubuk"},h("i",{style:`width:${oran}%`})),
      h("small",{},`Birikim ${tl(birikim)} · Hedef ${tl(hedef)} (yıllık zarf giderinin 25 katı, %4 kuralı)`),alan("Aylık ek birikim (₺)",ekG),sonuc),
    h("section",{class:"kart"},h("h2",{},"Hedef merdiveni"),h("ol",{class:"merdiven"},D.merdiven.map(b=>{
      const birikti=b.biriken_kurus+(b.alinan_kurus||0);
      const o=b.hedef?Math.min(100,Math.round(birikti/b.hedef*100)):0;
      return h("li",{class:b.tamam?"tamam":""},
        h("div",{class:"zarf-ust"},h("span",{},(b.tamam?"✓ ":"")+b.ad),h("b",{},b.hedef===null?tl(b.biriken_kurus):`${tl(birikti)} / ${tl(b.hedef)}`)),
        b.hedef!==null&&b.hedef>0&&h("div",{class:"cubuk"},h("i",{style:`width:${o}%`})));
    }))),
    hesapMakineleri(V));
}
function gecmisEkrani(){
  const yer=h("p",{},"Yükleniyor…"),ana=h("main",{},aySecici(),yer);
  api(`/api/gecmis?ay=${ay}`).then(g=>{
    const ad=new Map(g.zarflar.map(z=>[z.id,z.ad])),zad=id=>id==null?"Atanmamış":ad.get(id)||"Silinmiş zarf";
    const secim=h("select",{"aria-label":"Zarfa göre süz"},h("option",{value:""},"Tüm zarflar"),g.zarflar.map(z=>h("option",{value:z.id},z.ad)));
    const liste=h("ul",{class:"gecmis"});
    const listeCiz=()=>{const f=secim.value;const xs=g.harcamalar.filter(x=>!f||String(x.zarf_id)===f);
      liste.replaceChildren(...(xs.length?xs.map(x=>h("li",{onclick:()=>harcamaFormu(x)},h("span",{},`${x.tarih.slice(8)} · ${x.aciklama}`,h("small",{},zad(x.zarf_id))),h("b",{},"−"+tl(x.tutar_kurus)))):[h("li",{},"Bu ay harcama yok.")]));};
    secim.addEventListener("change",listeCiz);listeCiz();
    const aktarilan=g.aktarimlar.reduce((t,a)=>t+a.tutar_kurus,0),toplam=new Map();
    for(const x of g.harcamalar)toplam.set(x.zarf_id,(toplam.get(x.zarf_id)||0)+x.tutar_kurus);
    const enCok=[...toplam].sort((a,b)=>b[1]-a[1])[0];
    yer.replaceWith(
      h("section",{class:"kart"},h("h2",{},"Ay özeti"),h("p",{},`Hedefe aktarılan: ${tl(aktarilan)}`),enCok&&h("p",{},`En çok harcanan: ${zad(enCok[0])} (${tl(enCok[1])})`)),
      h("section",{class:"kart"},h("h2",{},"Gelirler"),h("ul",{class:"gecmis"},g.gelirler.length?g.gelirler.map(x=>h("li",{onclick:()=>gelirFormu(x)},h("span",{},`${x.tarih.slice(8)} · ${x.aciklama}`),h("b",{},"+"+tl(x.tutar_kurus)))):h("li",{},"Bu ay gelir yok."))),
      h("section",{class:"kart"},h("h2",{},"Harcamalar"),secim,liste));
  }).catch(e=>{yer.textContent=e.message;});
  return ana;
}
const yuzdeYaz=x=>x==null?"—":`${x>=0?"+":"−"}%${Math.abs(x*100).toLocaleString("tr-TR",{minimumFractionDigits:1,maximumFractionDigits:1})}`;
const degerYaz=(x,b)=>x==null?"—":x.toLocaleString("tr-TR",x>=1000?{maximumFractionDigits:0}:{minimumFractionDigits:2,maximumFractionDigits:2})+(b?` ${b}`:"");
const yonSinifi=x=>x==null?"":x>=0?"artis":"azalis";
function cizgi(seri){
  const NS="http://www.w3.org/2000/svg",s=document.createElementNS(NS,"svg");
  s.setAttribute("viewBox","0 0 100 24");s.setAttribute("class","cizgi");s.setAttribute("aria-hidden","true");s.setAttribute("preserveAspectRatio","none");
  if(seri.length>1){
    const mn=Math.min(...seri),mx=Math.max(...seri),r=mx-mn||1,pl=document.createElementNS(NS,"polyline");
    pl.setAttribute("points",seri.map((v,i)=>`${(i/(seri.length-1)*100).toFixed(1)},${(22-(v-mn)/r*20).toFixed(1)}`).join(" "));
    pl.setAttribute("fill","none");pl.setAttribute("stroke","currentColor");pl.setAttribute("stroke-width","1.5");s.append(pl);
  }
  return s;
}
function piyasaKarti(k){
  const etiket=k.durum==="yok"?"veri yok":k.durum==="supheli"?"doğrulanamadı":k.durum==="eski"?"eski veri":null;
  const u=k.uzun||{},detay=h("small",{class:"puzun",hidden:true},`1 ay ${yuzdeYaz(u.r1)} · 3 ay ${yuzdeYaz(u.r3)} · 12 ay ${yuzdeYaz(u.r12)}`);
  // Dokununca 1, 3 ve 12 aylık değişim açılır (ay sonu kapanışlarından, nominal).
  return h("div",{class:`pkart ${yonSinifi(k.degisim)}`,role:"button",tabindex:"0","aria-expanded":"false",onclick:e=>{detay.hidden=!detay.hidden;e.currentTarget.setAttribute("aria-expanded",String(!detay.hidden));}},
    h("div",{class:"pust"},h("span",{},k.ad),h("b",{},degerYaz(k.deger,k.birim))),
    h("div",{class:"palt"},h("small",{},etiket?`${etiket}${k.gun?` · son: ${k.gun.slice(8)}.${k.gun.slice(5,7)}`:""}`:yuzdeYaz(k.degisim)),cizgi(k.seri)),detay);
}
function karneEkrani(){
  const yer=h("p",{},"Yükleniyor…"),ana=h("main",{},aySecici(),yer);
  api(`/api/karne?ay=${ay}`).then(k=>{
    const t=k.toplam,zad=new Map(D.zarflar.map(z=>[z.id,z.ad])),zarfAdi=id=>id==null?"Zarfsız":zad.get(id)||"Silinmiş zarf";
    const dokumYer=h("div",{});
    const dokumCiz=d=>dokumYer.replaceChildren(
      d.kucukler.length?h("div",{class:"kucukler"},h("h3",{},"Tekrar eden küçük harcamalar"),
        d.kucukler.map(x=>h("p",{},`${x.ad}: ${x.adet} kez, ${tl(x.toplam)}${x.yillik!=null?`, yılda yaklaşık ${tl(x.yillik)}`:""}`))):"",
      h("ul",{class:"gecmis"},d.gruplar.length?d.gruplar.map(x=>h("li",{},h("span",{},x.ad,h("small",{},`${x.adet} kez · ${zarfAdi(x.zarf_id)}`)),h("b",{},tl(x.toplam)))):h("li",{},"Bu ay harcama yok.")));
    const secim=h("select",{"aria-label":"Zarfa göre süz"},h("option",{value:""},"Tüm zarflar"),h("option",{value:"yok"},"Zarfsız"),D.zarflar.map(z=>h("option",{value:z.id},z.ad)));
    secim.addEventListener("change",()=>api(`/api/karne?ay=${k.ay}&zarf=${secim.value}`).then(j=>dokumCiz(j.dokum)).catch(e=>bildir(e.message,true)));
    dokumCiz(k.dokum);
    const [onceki,sonraki]=ana.querySelectorAll(".ay button");
    if(onceki)onceki.disabled=k.ay<=k.aylar[k.aylar.length-1];
    if(sonraki)sonraki.disabled=k.ay>=k.aylar[0];
    const veriVar=k.zarflar.some(z=>z.harcanan>0)||k.zarfsiz>0||t.gelir>0;
    yer.replaceWith(
      h("section",{class:"kart"},h("h2",{},k.kapandi?"Ay karnesi":"Şimdiye kadar"),
        h("div",{class:"kozet"},[["Gelir",tl(t.gelir)],["Harcanan",tl(t.harcanan)],["Tasarruf",t.tasarrufOrani==null?"—":`%${Math.round(t.tasarrufOrani*100)}`]]
          .map(([a,b])=>h("div",{},h("small",{},a),h("b",{},b)))),
        t.birikime>0&&h("small",{},`Birikime aktarılan: ${tl(t.birikime)}`),
        k.yatirim&&k.yatirim.adet>0&&h("small",{},`Yatırım: ${k.yatirim.adet} alım, ${tl(k.yatirim.tutar)} · komisyon ${tl(k.yatirim.komisyon)}${k.yatirim.tutar>0?` (%${(k.yatirim.komisyon/k.yatirim.tutar*100).toFixed(1).replace(".",",")})`:""}`)),
      h("section",{class:"kart"},h("h2",{},"Zarflar"),
        veriVar?h("table",{class:"karne"},h("tr",{},h("th",{},""),h("th",{},"Plan"),h("th",{},"Harcanan"),h("th",{},"Fark"),h("th",{},"Geçen aya göre")),
          k.zarflar.map(z=>h("tr",{},h("td",{},z.ad+(z.aktif?"":" (kapalı)")),h("td",{},tl(z.plan)),h("td",{},tl(z.harcanan)),
            h("td",{class:z.fark<0?"eksi":""},tl(z.fark)),h("td",{},yuzdeYaz(z.degisim),z.ort3!=null&&h("small",{class:"puzun"},`3 ay ort. ${tl(z.ort3)}`)))),
          k.zarfsiz>0&&h("tr",{},h("td",{},"Zarfsız"),h("td",{},"—"),h("td",{},tl(k.zarfsiz)),h("td",{},"—"),h("td",{},"—"))):h("p",{},"Bu ay için veri yok."),
        h("small",{},"Geçen ay ve 3 aylık ortalama karşılaştırma içindir. Tavsiye değil, hesap.")),
      h("section",{class:"kart"},h("h2",{},"Nereye gitti?"),secim,dokumYer));
  }).catch(e=>{yer.textContent=e.message;});
  return ana;
}
const ORNEK_SORULAR=["Bu ay en çok nereye harcadım?","Altınım ve dövizim ne durumda?","Migros'a 450 lira yaz"];
function sohbetAc(){
  let sohbet=sakla.oku("sohbet")||"",bekliyor=false;
  const liste=h("div",{class:"mesajlar","aria-live":"polite"}),kalan=h("small",{class:"kalan"});
  const girdi=h("textarea",{rows:2,maxlength:1000,placeholder:"Sor ya da yaz: “Migros'a 450 lira yaz”","aria-label":"Mesaj"});
  const gonder=h("button",{class:"ana",type:"submit"},"Gönder");
  const kart=t=>h("div",{class:"tkart "+t.durum},h("span",{},t.ozet),
    t.durum==="bekliyor"?h("div",{class:"dugmeler"},
      h("button",{class:"ana",onclick:()=>karar(t.id,"onayla")},"Onayla"),h("button",{onclick:()=>karar(t.id,"vazgec")},"Vazgeç"))
      :h("small",{},{onaylandi:"✓ Kaydedildi",vazgecildi:"Vazgeçildi",isleniyor:"İşleniyor…"}[t.durum]||t.durum));
  const ciz2=g=>{
    const ogeler=g.mesajlar.map(m=>h("div",{class:"mesaj "+m.rol},m.metin));
    if(!ogeler.length)ogeler.push(h("div",{class:"ornekler"},h("p",{},"Bütçen, harcamaların, varlıkların ve piyasa hakkında sor. İşlemler için onay kartı çıkar; sen onaylamadan hiçbir şey kaydedilmez."),
      ORNEK_SORULAR.map(q=>h("button",{type:"button",onclick:()=>{girdi.value=q;gonderIs();}},q))));
    liste.replaceChildren(...ogeler,...g.taslaklar.map(kart));
    kalan.textContent=`Bugün ${g.kalan_soru} soru hakkın kaldı.`;
    liste.scrollTop=liste.scrollHeight;
  };
  const yenile=async()=>{try{ciz2(await api(`/api/asistan?sohbet=${encodeURIComponent(sohbet)}`));}catch(e){bildir(e.message,true);}};
  async function karar(id,k){
    try{const r=await api(`/api/asistan/${k}`,{method:"POST",govde:{taslak_id:id}});if(r.ozet)bildir("Kaydedildi.");}
    catch(e){bildir(e.message,true);}
    await yenile();
  }
  async function gonderIs(){
    const m=girdi.value.trim();if(!m||bekliyor)return;
    bekliyor=true;gonder.disabled=girdi.disabled=true;gonder.textContent="Düşünüyor…";
    liste.append(h("div",{class:"mesaj user"},m));liste.scrollTop=liste.scrollHeight;
    try{const r=await api("/api/asistan",{method:"POST",govde:{sohbet:sohbet||undefined,mesaj:m}});sohbet=r.sohbet;sakla.yaz("sohbet",sohbet);girdi.value="";}
    catch(e){bildir(e.message,true);}
    finally{bekliyor=false;gonder.disabled=girdi.disabled=false;gonder.textContent="Gönder";}
    await yenile();
  }
  girdi.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();gonderIs();}});
  const arka=h("div",{class:"sohbet",role:"dialog","aria-label":"Asistan"},
    h("header",{class:"ust"},h("h1",{},"Diogenes'e sor"),h("div",{class:"ust-dugmeler"},
      h("button",{class:"ikon","aria-label":"Yeni sohbet",onclick:()=>{sohbet="";sakla.yaz("sohbet","");yenile();}},"＋"),
      h("button",{class:"ikon","aria-label":"Kapat",onclick:()=>{arka.remove();yukle();}},"✕"))),
    liste,h("form",{class:"yaz",onsubmit:e=>{e.preventDefault();gonderIs();}},girdi,gonder),kalan);
  document.body.append(arka);girdi.focus();yenile();
}
function piyasaEkrani(){
  const yer=h("p",{},"Yükleniyor…"),ana=h("main",{},yer);
  api("/api/piyasa").then(p=>{
    const parca=[];
    if(p.pano.bayat)parca.push(h("p",{class:"uyari"},p.pano.sonGun?`Veri ${p.pano.sonGun} tarihinden beri güncellenmedi.`:"Henüz piyasa verisi gelmedi. İlk veri hafta içi sabah 08:00'de gelir."));
    if(p.ozet)parca.push(h("section",{class:"kart"},h("h2",{},"Bugünün özeti"),p.ozet.metin.split("\n").map(x=>h("p",{},x)),h("small",{},`${p.ozet.gun} · 08:00 itibarıyla, gecikmeli`)));
    for(const g of p.pano.gruplar)if(g.kartlar.length)parca.push(h("section",{class:"kart"},h("h2",{},g.ad),h("div",{class:"pizgara"},g.kartlar.map(piyasaKarti)),
      g.grup==="altin_doviz"&&h("small",{},"Gram ve çeyrek altın, ons fiyatı ve kurdan hesaplanır; kuyumcu fiyatı değildir.")));
    parca.push(h("section",{class:"kart"},h("h2",{},"Reel getiri"),
      p.karne.sonAy?h("table",{class:"karne"},h("tr",{},h("th",{},""),h("th",{},"1 ay"),h("th",{},"3 ay"),h("th",{},"12 ay")),
        p.karne.satirlar.map(r=>h("tr",{},h("td",{},r.ad),[r.r1,r.r3,r.r12].map(x=>h("td",{class:yonSinifi(x)},yuzdeYaz(x)))))):h("p",{},"Enflasyon verisi henüz yok (TCMB anahtarı gerekli)."),
      h("small",{},`Enflasyondan arındırılmış getiri${p.karne.sonAy?`, ${ayAdi(p.karne.sonAy)} sonuna kadar`:""}. Geçmiş getiri geleceği göstermez; sıralama aydan aya değişiyor. Tavsiye değil, hesap.`)));
    parca.push(h("section",{class:"kart"},h("h2",{},"Hisse taraması"),h("p",{},h("a",{href:"https://ross002200.github.io/Ross/diogenes/",target:"_blank",rel:"noopener"},"Tarama ekranlarını aç ↗"))));
    yer.replaceWith(...parca);
  }).catch(e=>{yer.textContent=e.message;});
  return ana;
}
const piyasaSeridi=()=>D.serit&&D.serit.length?h("button",{type:"button",class:"serit","aria-label":"Piyasa",onclick:()=>{sekme="piyasa";ciz();}},
  D.serit.map(k=>h("span",{},`${k.ad} ${degerYaz(k.deger)} `,h("small",{class:yonSinifi(k.degisim)},yuzdeYaz(k.degisim))))):null;
const b64uBayt=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
async function bildirimAc(){
  if(!("serviceWorker" in navigator)||!("PushManager" in window))throw new Error("Bu tarayıcı bildirim desteklemiyor. iPhone'da uygulamayı ana ekrana ekleyip oradan aç.");
  if(await Notification.requestPermission()!=="granted")throw new Error("Bildirim izni verilmedi.");
  const reg=await navigator.serviceWorker.ready,{anahtar}=await api("/api/bildirim/vapid");
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64uBayt(anahtar)});
  await api("/api/bildirim/abone",{method:"POST",govde:sub.toJSON()});
}
{const q=new URLSearchParams(location.search).get("sekme");if(q&&SEKMELER.some(([k])=>k===q))sekme=q;}
yukle();
