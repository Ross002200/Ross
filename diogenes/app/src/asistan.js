// Diogenes yazılı asistanı (saf kısım): sistem metni, araç tanımları, girdi doğrulama, süzgeç, taslak özeti ve araç döngüsü.
// Anthropic istemcisi dışarıdan verilir (yayında @anthropic-ai/sdk, testte sahte). Tavsiye değil, veri ve hesap.
import {Hata,tl} from "./core.js";
import {katla} from "./dazai.js";

export const MODEL="claude-opus-5-5",MAX_TUR=6,GUNLUK_SORU=50,SOHBET_TUR=40,MESAJ_MAX=1000,SOHBET_BOYUT=300_000;
// Saklanan sohbetin toplam JSON boyutu (yaklaşık 100 bin token) aşılınca yeni sohbet istenir: her soruda geçmiş yeniden gönderilir.
export const sohbetDolu=satirlar=>satirlar.reduce((t,r)=>t+r.icerik_json.length,0)>=SOHBET_BOYUT;
// Son mesajın son bloğuna önbellek işareti (kopya üzerinde; saklanan geçmiş değişmez). Böylece büyüyen geçmiş de önbellekten okunur.
const onbellekli=ms=>{if(!ms.length)return ms;const s=ms.at(-1),c=Array.isArray(s.content)?s.content:[{type:"text",text:String(s.content)}];return [...ms.slice(0,-1),{...s,content:[...c.slice(0,-1),{...c.at(-1),cache_control:{type:"ephemeral"}}]}];};

export const SISTEM=`Sen Diogenes'sin: Diyar'ın kişisel bütçe (zarf) ve piyasa asistanı. Türkçe, kısa (1-5 cümle) ve düz metinle cevap ver; markdown kullanma, gerekirse "- " ile kısa liste yap.
Kurallar:
- Rakamları yalnız araç sonuçlarından al. Veri yoksa "verisi yok" de; bir şeyi tahmin edersen "tahmin" diye belirt.
- Kişiye özel yatırım tavsiyesi verme: hangi varlığın alınacağını, satılacağını ya da hangi oranda tutulacağını söyleme. Genel kavramları anlatabilir, Diyar'ın kendi rakamlarını ve kendi koyduğu politika kurallarını gösterebilirsin. Tavsiye istenirse bunun tavsiye olacağını söyle ve Varlıklar sekmesindeki hesap makinelerini öner.
- Harcama, gelir ya da öneri kararı için yalnız taslak araçlarını kullan. Taslak kayıt değildir: "Onay kartı çıktı, Onayla'ya basınca kaydedilir" de; kaydedilmiş gibi konuşma.
- [Not] ile başlayan mesajlar Diyar'ın onay kartındaki kararını bildirir.
- Tutarları "1.250 ₺" biçiminde, tarihleri GG.AA biçiminde yaz.
- Her kullanıcı mesajının başındaki [bağlam] satırı bugünün tarihini verir.`;

const nesne=(properties={},required=[])=>({type:"object",properties,required,additionalProperties:false});
const AY={type:"string",description:"YYYY-AA; boşsa bu ay"};
export const ARACLAR=[
  {name:"zarf_durumu",description:"Bir ayın zarfları (aylık, konan, harcanan, kalan, bu hızla biteceği gün), atanmamış para ve bekleyen öneriler (id ile).",input_schema:nesne({ay:AY})},
  {name:"harcamalari_bul",description:"Harcamaları süzer: ay, zarf adı, açıklamada geçen kelime. Adet, toplam ve en yeni satırlar.",input_schema:nesne({ay:{type:"string",description:"YYYY-AA; boşsa tüm aylar"},zarf:{type:"string"},arama:{type:"string"},en_cok:{type:"integer",description:"1-100, varsayılan 50"}})},
  {name:"karne",description:"Bir ayın karnesi (zarf planı ve harcanan, geçen ay ve 3 ay ortalaması, tasarruf oranı) ve dökümü (nereye gitti, tekrar eden küçük harcamalar).",input_schema:nesne({ay:AY})},
  {name:"varliklar",description:"Varlıklar kendi biriminde ve bugünkü TL değeri, sınıf payları, kâr-zarar ve Diyar'ın kendi politika kurallarının durumu. yatirim_plani: Diyar'ın kendi koyduğu yatırım payları ve bekleyen tutarlar.",input_schema:nesne()},
  {name:"piyasa",description:"Piyasa panosu (dolar, euro, altın, BIST, ABD endeksleri, faiz, izlenen fon ve hisseler: son değer, günlük ve 1/3/12 aylık değişim) ve enflasyondan arındırılmış getiri tablosu.",input_schema:nesne()},
  {name:"plan_bilgisi",description:"Gelir planı, abonelikler, borçlar, hedef merdiveni ve aylık zarf gideri.",input_schema:nesne()},
  {name:"harcama_taslagi",description:"Harcama için onay kartı hazırlar; kaydetmez. Zarf verilmezse açıklamadan tahmin edilir.",input_schema:nesne({tutar:{type:"string",description:"ör. 450 ya da 1.250,50"},aciklama:{type:"string"},zarf:{type:"string"},tarih:{type:"string",description:"YYYY-AA-GG; boşsa bugün"}},["tutar","aciklama"])},
  {name:"gelir_taslagi",description:"Gelir için onay kartı hazırlar; kaydetmez.",input_schema:nesne({tutar:{type:"string"},aciklama:{type:"string"},tarih:{type:"string",description:"YYYY-AA-GG; boşsa bugün"}},["tutar","aciklama"])},
  {name:"oneri_karari_taslagi",description:"Bekleyen bir öneriyi (zarf_durumu'ndaki id) onaylama ya da reddetme kartı hazırlar.",input_schema:nesne({oneri_id:{type:"integer"},karar:{type:"string",enum:["onayla","reddet"]}},["oneri_id","karar"]),cache_control:{type:"ephemeral"}},
];

const ayDogrula=(a,bugun)=>{
  if(a==null||a==="")return bugun.slice(0,7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(a)))throw new Hata("ay YYYY-AA olmalı.");
  if(a>bugun.slice(0,7))throw new Hata("Gelecek ay için veri yok.");
  return a;
};
const kisa=(v,n)=>v==null||v===""?null:String(v).slice(0,n);
export function aracGirdisi(ad,g,bugun){
  g=g&&typeof g==="object"?g:{};
  switch(ad){
    case "zarf_durumu":case "karne":return {ay:ayDogrula(g.ay,bugun)};
    case "harcamalari_bul":{
      const n=g.en_cok==null?50:Number(g.en_cok);if(!Number.isInteger(n)||n<1||n>100)throw new Hata("en_cok 1-100 olmalı.");
      return {ay:g.ay==null||g.ay===""?null:ayDogrula(g.ay,bugun),zarf:kisa(g.zarf,40),arama:kisa(g.arama,40),en_cok:n};
    }
    case "varliklar":case "piyasa":case "plan_bilgisi":return {};
    case "harcama_taslagi":return {tutar:String(g.tutar??""),aciklama:String(g.aciklama??"").slice(0,80),zarf:kisa(g.zarf,40),tarih:kisa(g.tarih,10)};
    case "gelir_taslagi":return {tutar:String(g.tutar??""),aciklama:String(g.aciklama??"").slice(0,80),tarih:kisa(g.tarih,10)};
    case "oneri_karari_taslagi":{
      const id=Number(g.oneri_id);if(!Number.isInteger(id)||id<1)throw new Hata("oneri_id geçersiz.");
      if(g.karar!=="onayla"&&g.karar!=="reddet")throw new Hata("karar onayla ya da reddet olmalı.");
      return {oneri_id:id,karar:g.karar};
    }
    default:throw new Hata(`Bilinmeyen araç: ${String(ad).slice(0,40)}`);
  }
}

// zarfId: undefined = hepsi, null = zarfsız, sayı = o zarf. Arama Türkçe katlanarak (İ/ı, ş, ğ…) açıklamada aranır.
export function harcamaSuz(harcamalar,{ay=null,zarfId,arama=null,en_cok=50},zarfAd=new Map()){
  const k=arama?katla(arama):null;
  const xs=harcamalar.filter(h=>(!ay||h.tarih.startsWith(ay))&&(zarfId===undefined||h.zarf_id===zarfId)&&(!k||katla(h.aciklama).includes(k)))
    .sort((a,b)=>b.tarih.localeCompare(a.tarih)||b.id-a.id);
  const toplam=xs.reduce((t,h)=>t+h.tutar_kurus,0);
  return {adet:xs.length,toplam:tl(toplam),toplam_kurus:toplam,kesildi:xs.length>en_cok,
    satirlar:xs.slice(0,en_cok).map(h=>({tarih:h.tarih,tutar:tl(h.tutar_kurus),aciklama:h.aciklama,zarf:h.zarf_id==null?"Zarfsız":zarfAd.get(h.zarf_id)||"Silinmiş zarf"}))};
}

const gg=t=>`${t.slice(8,10)}.${t.slice(5,7)}`;
export function taslakOzeti(tur,d){
  if(tur==="harcama")return `${d.zarf_ad?`${d.zarf_ad} zarfına`:"Zarfsız"} ${tl(d.tutar_kurus)} · ${d.aciklama} · ${gg(d.tarih)}`;
  if(tur==="gelir")return `Gelir ${tl(d.tutar_kurus)} · ${d.aciklama} · ${gg(d.tarih)}`;
  return `Öneri #${d.oneri_id} (${d.baslik||"öneri"}): ${d.karar}`;
}

const SISTEM_BLOK=[{type:"text",text:SISTEM,cache_control:{type:"ephemeral"}}];
// Araç döngüsü. Yeni mesajlar (asistan blokları değiştirilmeden, araç sonuçları tek mesajda) "yeni" içinde döner; çağıran saklar.
// API hatası yukarı fırlatılır (o tur kaydedilmez). maxTur araç turundan sonra model yalnız metinle cevap verebilir (tool_choice none).
export async function asistanDongusu({client,gecmis,calistir,maxTur=MAX_TUR}){
  const yeni=[],kullanim={girdi:0,cikti:0};let tur=0,adim=0;
  while(true){
    if(++adim>maxTur+3)return {yeni,cevap:"Cevap üretilemedi; soruyu daralt.",durum:"tamam",kullanim};
    const r=await client.beta.messages.create({model:MODEL,max_tokens:16000,system:SISTEM_BLOK,tools:ARACLAR,messages:onbellekli([...gecmis,...yeni]),
      output_config:{effort:"low"},betas:["server-side-fallback-2026-07-01"],fallbacks:"default",...(tur>=maxTur?{tool_choice:{type:"none"}}:{})});
    const us=r.usage||{};
    kullanim.girdi+=(us.input_tokens||0)+(us.cache_read_input_tokens||0)+(us.cache_creation_input_tokens||0);kullanim.cikti+=us.output_tokens||0;
    if(r.stop_reason==="refusal")return {yeni,cevap:"Bu soruya cevap veremiyorum. Başka türlü sormayı dene.",durum:"red",kullanim};
    yeni.push({role:"assistant",content:r.content});
    if(r.stop_reason==="pause_turn"){tur++;continue;}
    const araclar=r.content.filter(b=>b.type==="tool_use");
    if(r.stop_reason!=="tool_use"||!araclar.length){
      // Araç çağrısı ortasında kesildiyse (ör. max_tokens) her tool_use'a hata sonucu eklenir: saklanan geçmiş geçerli kalır.
      if(araclar.length)yeni.push({role:"user",content:araclar.map(b=>({type:"tool_result",tool_use_id:b.id,content:"Cevap yarıda kesildi.",is_error:true}))});
      const m=r.content.filter(b=>b.type==="text").map(b=>b.text).join("\n").trim();
      return {yeni,cevap:m||(r.stop_reason==="max_tokens"?"Cevap çok uzadı; soruyu daralt.":"Cevap üretilemedi."),durum:"tamam",kullanim};
    }
    const sonuclar=[];
    for(const b of araclar){
      try{sonuclar.push({type:"tool_result",tool_use_id:b.id,content:await calistir(b.name,b.input)});}
      catch(e){sonuclar.push({type:"tool_result",tool_use_id:b.id,content:String(e&&e.message||"Araç hatası."),is_error:true});}
    }
    yeni.push({role:"user",content:sonuclar});
    tur++;
  }
}
