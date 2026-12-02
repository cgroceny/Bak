// YÖK Akademik: bölüm kadrosunun herkese açık profillerini tarayıcıyla açar, Yayınlar → MAKALE /
// BİLDİRİ / KİTAP sekmelerini sayfa sayfa gezer ve sayfanın gösterdiği kayıtları JSON olarak kaydeder.
// Kullanım: node yok_topla.js yok_bolum.json yok_veri.json   (yok_bolum.json: [{authorGuidId, personelAdiSoyadi, ...}])
// For each department member: open the public profile, open Yayınlar → BİLDİRİ / KİTAP tabs,
// page through while 2025+ items are shown, and keep what the page loads.
const {chromium}=require('playwright');
const fs=require('fs');
const tumKisiler=JSON.parse(fs.readFileSync(process.argv[2]||'yok_bolum.json','utf8'));
// İsteğe bağlı 4. argüman: yalnızca bu profil kimlikleri (virgülle) yeniden toplanır
const secili=(process.argv[4]||'').split(',').filter(Boolean);
const kisiler=secili.length?tumKisiler.filter(k=>secili.indexOf(k.authorGuidId)!==-1):tumKisiler;
const SEKMELER=['MAKALE','BİLDİRİ','KİTAP'];
const ENAZ_YIL=2025;
(async()=>{
 const px=process.env.HTTPS_PROXY||process.env.https_proxy;
 const b=await chromium.launch(px?{proxy:{server:px}}:{});
 const ctx=await b.newContext({ignoreHTTPSErrors:true,viewport:{width:1300,height:1000},locale:'tr-TR'});
 const sonuc={};
 for(const k of kisiler){
   const p=await ctx.newPage();
   const kayit={ad:k.personelAdiSoyadi,unvan:k.kadroUnvanAdi,guid:k.authorGuidId,orcid:k.orcid,yayinlar:{}};
   // Tür, kaydın kendi içeriğinden belirlenir (site tür kimliklerini her istekte farklı şifreler).
   const turBelirle=(x,varsayilan)=>{
     const t=String(x.yayinTuruAdi||'');
     if(/bildiri|poster|sunum/i.test(t)) return 'BİLDİRİ';
     if(/kitap|bölüm|bolum|tercüme|ansiklopedi/i.test(t)) return 'KİTAP';
     if(x.issn||/sci|ssci|esci|ahci|dizin|endeks|index|scopus/i.test(t)) return 'MAKALE';
     if(x.basTarih||x.bitTarih) return 'BİLDİRİ';
     if(x.isbn) return 'KİTAP';
     return varsayilan;
   };
   const LISTE=/\/api\/yayin\/list\?/;
   const yanit=(sayfa)=>p.waitForResponse(r=>LISTE.test(r.url())&&r.status()===200&&(!sayfa||new URL(r.url()).searchParams.get('page')===String(sayfa)),{timeout:60000});
   kayit.kontrol={};
   try{
     for(const sekme of SEKMELER){
      for(let deneme=1;deneme<=3;deneme++){
      try{
       await p.goto('https://akademik.yok.gov.tr/academician-details?authorGuidId='+k.authorGuidId,{waitUntil:'domcontentloaded',timeout:90000});
       const yb=p.getByText('Yayınlar',{exact:true}).locator('visible=true').first();
       await yb.waitFor({state:'visible',timeout:60000});
       // "Yayınlar" açılınca varsayılan sekme (MAKALE) ilk sayfası yüklenir
       let [r]=await Promise.all([yanit(1),yb.click()]);
       if(sekme!=='MAKALE'){
         const t=p.getByText(sekme,{exact:true}).locator('visible=true').first();
         await t.waitFor({state:'visible',timeout:30000}).catch(()=>{});
         if(!(await t.count())){ kayit.kontrol[sekme]={beklenen:0,alinan:0}; break; }
         [r]=await Promise.all([yanit(1),t.click()]);
       }
       const bu={};
       const isle=async(resp)=>{ const j=await resp.json(); const d=j.data||{}; (d.data||[]).forEach(x=>{ bu[x.yayinId]=Object.assign({sekme:turBelirle(x,sekme)},x); }); return d; };
       const ilk=await isle(r);
       const toplamSayfa=Number(ilk.totalPages)||1, beklenen=Number(ilk.totalElements)||Object.keys(bu).length;
       for(let n=2;n<=toplamSayfa;n++){
         const ileri=p.locator('button.p-paginator-next:not(.p-disabled)').first();
         await ileri.waitFor({state:'visible',timeout:30000});
         const [rn]=await Promise.all([yanit(n),ileri.click()]);
         await isle(rn);
       }
       const alinan=Object.keys(bu).length;
       if(alinan<beklenen) throw new Error(sekme+': '+alinan+'/'+beklenen+' kayıt alındı');
       Object.assign(kayit.yayinlar,bu);
       kayit.kontrol[sekme]={beklenen:beklenen,alinan:alinan};
       break; // sekme tamam ve eksiksiz
      }catch(e){
       if(deneme===3) throw e;
       await p.waitForTimeout(5000*deneme); // geçici yavaşlık: bekle ve yeniden dene
      }
      }
     }
   }catch(e){ kayit.hata=e.message.slice(0,200); }
   await p.close();
   const liste=Object.values(kayit.yayinlar);
   kayit.yayinlar=liste;
   sonuc[k.authorGuidId]=kayit;
   const say=s=>liste.filter(x=>x.sekme===s&&Number(x.yil)===2026).length;
   console.log(k.personelAdiSoyadi.padEnd(24),'| makale:',liste.filter(x=>x.sekme==='MAKALE').length,'bildiri:',liste.filter(x=>x.sekme==='BİLDİRİ').length,'kitap:',liste.filter(x=>x.sekme==='KİTAP').length,'| toplanan:',String(liste.length).padStart(3),'| 2026 bildiri:',say('BİLDİRİ'),'| 2026 kitap:',say('KİTAP'),'| site toplamı:',Object.entries(kayit.kontrol).map(([a,v])=>a[0]+':'+v.alinan+'/'+v.beklenen).join(' '),kayit.hata?'| HATA '+kayit.hata:'');
   await new Promise(r=>setTimeout(r,1500));
 }
 fs.writeFileSync(process.argv[3]||'yok_veri.json',JSON.stringify(sonuc,null,1));
 await b.close();
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
