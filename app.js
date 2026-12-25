'use strict';

/* Crosslisting Assist iPad edition.
   Storage: IndexedDB. Supports legacy mobile backup and Windows PC 1.8.x JSON exports.
   Marketplace authentication/publication is never automated inside native marketplace apps.
*/

const PLATFORMS = [
  {id:'vinted',name:'Vinted',url:'https://www.vinted.it/items/new',title:80,description:2000,fee:0,fixed:0},
  {id:'ebay',name:'eBay',url:'https://www.ebay.it/sl/sell',title:80,description:4000,fee:0,fixed:0},
  {id:'wallapop',name:'Wallapop',url:'https://it.wallapop.com/app/catalog/upload',title:50,description:640,fee:0,fixed:0},
  {id:'subito',name:'Subito',url:'https://inserisci.subito.it/',title:50,description:1000,fee:0,fixed:0},
  {id:'facebook',name:'Facebook Marketplace',url:'https://www.facebook.com/marketplace/create/item',title:100,description:5000,fee:0,fixed:0},
  {id:'hennio',name:'Hennio',url:'https://hennio.com/it/vendi',title:160,description:10000,fee:0,fixed:3.99},
  {id:'swappo',name:'Swappo',url:'https://www.swappo.it/',title:5000,description:10000,fee:3,fixed:.50}
];
const DB_NAME='crosslisting-assist-ipad', DB_VERSION=1;
const WORKER_URL='https://crosslisting-vinted-import.martinaasabbioni.workers.dev/';
const EBAY_API_DEFAULT='https://ebay-deletion-endpoint-okk1.onrender.com';
const MAX_PHOTOS=24;
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(Number(n)||0);
const esc=value=>String(value==null?'':value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let db=null,items=[],settings={ebayApiBase:EBAY_API_DEFAULT,ebayApiKey:'',fees:{}},editingId=null,currentItemId=null,currentPlatform='vinted',draftPhotos=[],previewObjectUrls=[];

function toast(message){const node=$('toast');node.textContent=message;node.classList.remove('hidden');clearTimeout(toast.timer);toast.timer=setTimeout(()=>node.classList.add('hidden'),3300);}
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,DB_VERSION);req.onupgradeneeded=()=>{const d=req.result;if(!d.objectStoreNames.contains('items'))d.createObjectStore('items',{keyPath:'id'});if(!d.objectStoreNames.contains('kv'))d.createObjectStore('kv',{keyPath:'key'});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function dbRequest(store,mode,operation){return new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);const req=operation(tx.objectStore(store));req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);tx.onabort=()=>reject(tx.error||new Error('Transazione archivio interrotta'));});}
const dbAll=()=>dbRequest('items','readonly',s=>s.getAll());
const dbPut=item=>dbRequest('items','readwrite',s=>s.put(item));
const dbDelete=id=>dbRequest('items','readwrite',s=>s.delete(id));
const dbClear=()=>dbRequest('items','readwrite',s=>s.clear());
const dbGetSetting=key=>dbRequest('kv','readonly',s=>s.get(key));
const dbPutSetting=(key,value)=>dbRequest('kv','readwrite',s=>s.put({key,value}));

function dataUrlToBlob(dataUrl){const parts=String(dataUrl).split(',');const mime=(parts[0].match(/data:([^;]+)/)||[])[1]||'image/jpeg';const raw=atob(parts[1]||'');const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return new Blob([bytes],{type:mime});}
function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});}
async function normalizePhoto(photo,index){
  if(typeof photo==='string'){
    if(photo.startsWith('data:'))return {name:'foto_'+(index+1)+'.jpg',blob:dataUrlToBlob(photo),type:'image/jpeg'};
    if(/^https:\/\//i.test(photo))return {name:'foto_'+(index+1),url:photo,type:'image/jpeg'};
  }
  if(photo instanceof Blob)return {name:'foto_'+(index+1)+'.jpg',blob:photo,type:photo.type||'image/jpeg'};
  if(photo&&photo.blob instanceof Blob)return {name:photo.name||('foto_'+(index+1)+'.jpg'),blob:photo.blob,type:photo.type||photo.blob.type||'image/jpeg'};
  const raw=photo&&(photo.data||photo.url||photo.src||photo.original||photo.dataUrl);
  if(typeof raw==='string'&&raw.startsWith('data:'))return {name:photo.name||('foto_'+(index+1)+'.jpg'),blob:dataUrlToBlob(raw),type:'image/jpeg'};
  if(typeof raw==='string'&&/^https:\/\//i.test(raw))return {name:photo.name||('foto_'+(index+1)),url:raw,type:'image/jpeg'};
  return null;
}
function photoSrc(photo){if(photo&&photo.blob instanceof Blob){const u=URL.createObjectURL(photo.blob);previewObjectUrls.push(u);return u;}return photo&&photo.url?photo.url:'';}
function clearPreviewUrls(){previewObjectUrls.forEach(u=>URL.revokeObjectURL(u));previewObjectUrls=[];}
async function compressPhoto(file){
  let source,width0,height0,release=()=>{};
  if(typeof createImageBitmap==='function'){source=await createImageBitmap(file);width0=source.width;height0=source.height;release=()=>source.close?.();}
  else{const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});source=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=data;});width0=source.naturalWidth;height0=source.naturalHeight;}
  const scale=Math.min(1,1800/Math.max(width0,height0));const width=Math.max(1,Math.round(width0*scale)),height=Math.max(1,Math.round(height0*scale));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d',{alpha:false});context.drawImage(source,0,0,width,height);release();
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(new Error('Compressione foto non riuscita')),'image/jpeg',.78));
  return {name:(file.name||'foto').replace(/\.[^.]+$/,'')+'.jpg',blob,type:'image/jpeg'};
}
function emptyItem(){return {id:'item-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),title:'',brand:'',category:'',size:'',condition:'Non specificata',colors:'',material:'',price:0,cost:0,package:'',weight:'',location:'',swappoType:'Vendita',swappoSearch:'',desc:'',photos:[],sold:false,status:{},listingUrls:{},sourceUrl:'',createdAt:Date.now(),updatedAt:Date.now(),sku:''};}
function pcToCondition(value){const v=String(value||'').toLowerCase();if(v.includes('senza cartellino'))return 'Nuovo senza cartellino';if(v.includes('cartellino'))return 'Nuovo con cartellino';if(v.includes('ottim'))return 'Ottime condizioni';if(v.includes('buon'))return 'Buone condizioni';if(v.includes('accett')||v.includes('soddisfac'))return 'Condizioni accettabili';if(v.includes('nuovo'))return 'Nuovo senza cartellino';return value||'Non specificata';}
async function mapItem(raw,index=0){
  const p=Array.isArray(raw.photos)?raw.photos:(Array.isArray(raw.foto)?raw.foto:[]);
  const mappedPhotos=[];for(let i=0;i<p.length&&i<MAX_PHOTOS;i++){const photo=await normalizePhoto(p[i],i);if(photo)mappedPhotos.push(photo);}
  const id=String(raw.id||raw.sku||('import-'+Date.now().toString(36)+'-'+index));
  return {
    ...raw,id,
    title:String(raw.title??raw.titolo??''),brand:String(raw.brand??raw.marca??''),category:String(raw.category??raw.cat??''),
    size:String(raw.size??raw.taglia??''),condition:pcToCondition(raw.condition??raw.cond),
    colors:String(raw.colors??raw.colore??''),material:String(raw.material??raw.materiale??''),
    price:Number(raw.price??raw.prezzo??0)||0,cost:Number(raw.cost??raw.costo??raw.costoAcquisto??raw.costo_acquisto??0)||0,
    package:String(raw.package??raw.pacco??''),weight:String(raw.weight??raw.peso??''),location:String(raw.location??raw.loc??''),
    swappoType:String(raw.swappoType??raw.swappoTipo??'Vendita'),swappoSearch:String(raw.swappoSearch??raw.swappoRicerca??''),
    desc:String(raw.desc??raw.description??''),photos:mappedPhotos,sold:Boolean(raw.sold),
    status:Object.fromEntries(Object.entries(raw.status||raw.st||{}).map(([k,v])=>[k,(v==='live'||v==='Pubblicato')?'Pubblicato':v==='removed'?'Rimosso':'Da pubblicare'])),
    listingUrls:raw.listingUrls||{},sourceUrl:String(raw.sourceUrl??raw.vintedUrl??''),
    createdAt:Number(raw.createdAt??raw.ts??Date.now()),updatedAt:Number(raw.updatedAt??raw.ts??raw.createdAt??Date.now()),sku:String(raw.sku||raw.ebaySku||'')
  };
}
async function initStorage(){
  db=await openDb();
  let stored=await dbAll();
  if(!stored.length){
    let legacy=[];try{const mobile=JSON.parse(localStorage.getItem('clMobileItems')||'[]');if(Array.isArray(mobile))legacy=mobile;}catch{}
    if(legacy.length){for(let i=0;i<legacy.length;i++)await dbPut(await mapItem(legacy[i],i));stored=await dbAll();}
  }
  items=[];for(let i=0;i<stored.length;i++)items.push(await mapItem(stored[i],i));
  // Legacy localStorage records were normalized during the one-time migration above.
  const saved=await dbGetSetting('config');if(saved&&saved.value)settings={...settings,...saved.value};
  try{const old=JSON.parse(localStorage.getItem('clMobileCfg')||'{}');settings={...settings,...old};}catch{}
  $('dbStatus').textContent='Archivio iPad attivo';$('dbStatus').classList.add('good');
  if(navigator.storage&&navigator.storage.persist){navigator.storage.persist().then(ok=>{if(!ok)$('dbStatus').textContent='Archivio attivo · backup consigliato';}).catch(()=>{});}
}
async function persistItem(item){item.updatedAt=Date.now();await dbPut(item);const index=items.findIndex(x=>x.id===item.id);if(index>=0)items[index]=item;else items.unshift(item);}
async function persistSettings(){await dbPutSetting('config',settings);localStorage.setItem('clMobileCfg',JSON.stringify(settings));}
function getForm(){return {title:$('title').value.trim(),brand:$('brand').value.trim(),category:$('category').value.trim(),size:$('size').value.trim(),condition:$('condition').value,colors:$('colors').value.trim(),material:$('material').value.trim(),price:Number($('price').value)||0,cost:Number($('cost').value)||0,package:$('package').value,weight:$('weight').value,location:$('location').value.trim(),swappoType:$('swappoType').value,swappoSearch:$('swappoSearch').value.trim(),desc:$('desc').value.trim()};}
function fillForm(item){const keys=['title','brand','category','size','condition','colors','material','price','cost','package','weight','location','swappoType','swappoSearch','desc'];keys.forEach(k=>$(k).value=item?(item[k]??(k==='condition'?'Non specificata':k==='swappoType'?'Vendita':'')):(k==='condition'?'Non specificata':k==='swappoType'?'Vendita':''));}
function setEditor(item){editingId=item?item.id:null;fillForm(item);draftPhotos=item?[...(item.photos||[])]:[];$('editMode').textContent=item?'Modifica articolo':'Nuovo articolo';$('duplicateCurrent').disabled=!item;renderPhotos();updateCalc();}
function renderPhotos(){clearPreviewUrls();$('photoPreview').innerHTML=draftPhotos.map((p,i)=>'<div class="photo"><span class="photo-index">'+(i+1)+'</span><img src="'+esc(photoSrc(p))+'" alt="Foto '+(i+1)+'"><div class="photo-actions"><button type="button" data-photo-up="'+i+'" aria-label="Sposta prima">↑</button><button type="button" data-photo-down="'+i+'" aria-label="Sposta dopo">↓</button><button type="button" data-photo-del="'+i+'" aria-label="Rimuovi foto">×</button></div></div>').join('');$('photoCount').textContent=draftPhotos.length+' / '+MAX_PHOTOS;$('photoStatus').textContent=draftPhotos.length?'Le foto sono nell’archivio locale. Copia di sicurezza inclusa nell’esportazione.':'Nessuna foto aggiunta.';}
async function addPhotoFiles(files){const selected=Array.from(files||[]).filter(f=>f.type.startsWith('image/'));if(!selected.length)return;for(const f of selected){if(draftPhotos.length>=MAX_PHOTOS){toast('Limite massimo di '+MAX_PHOTOS+' foto raggiunto.');break;}try{draftPhotos.push(await compressPhoto(f));}catch(e){toast('Una foto non è stata elaborata: '+(e.message||''));}}renderPhotos();}
function showView(name){document.querySelectorAll('.section').forEach(n=>n.classList.toggle('active',n.id==='view-'+name));document.querySelectorAll('[data-view]').forEach(n=>n.classList.toggle('active',n.dataset.view===name));if(name==='inventory')renderInventory();if(name==='publish')renderPublish();if(name==='settings')renderSettings();}
function renderPlatformChips(){const html=PLATFORMS.map(p=>'<button type="button" data-platform="'+p.id+'" class="'+(currentPlatform===p.id?'active':'')+'">'+p.name+'</button>').join('');$('topPlatforms').innerHTML=html;$('platformTabs').innerHTML=html;}
function statusText(item,platform){return item.status&&item.status[platform]||'Da pubblicare';}
function renderInventory(){
  const q=$('searchItems').value.trim().toLowerCase(),filter=$('filterItems').value;
  const selected=items.filter(it=>(filter==='all'||(filter==='sold'?it.sold:!it.sold))&&[it.title,it.brand,it.category,it.desc].join(' ').toLowerCase().includes(q));
  $('inventoryCount').textContent=items.length+' articoli';
  if(!selected.length){$('inventoryList').innerHTML='<p class="hint">Nessun articolo corrisponde alla ricerca.</p>';return;}
  clearPreviewUrls();
  $('inventoryList').innerHTML=selected.map(it=>{
    const cover=it.photos&&it.photos[0]?photoSrc(it.photos[0]):'';
    const pCount=(it.photos||[]).length;
    const chips=PLATFORMS.map(p=>'<button type="button" data-status="'+p.id+'" data-id="'+esc(it.id)+'" class="'+(statusText(it,p.id)==='Pubblicato'?'live':'')+'">'+esc(p.name)+': '+esc(statusText(it,p.id))+'</button>').join('');
    return '<div class="item-card"><img class="item-cover" src="'+esc(cover)+'" alt=""><div><div class="row between"><span class="item-title">'+esc(it.title||'Senza titolo')+'</span><b>'+money(it.price)+'</b></div><div class="mut">'+esc([it.brand,it.category,it.size].filter(Boolean).join(' · '))+' · '+pCount+' foto '+(it.sold?'· <span class="badge warn">Venduto</span>':'')+'</div><div class="status-grid">'+chips+'</div><div class="actions"><button class="btn secondary" data-edit="'+esc(it.id)+'">Modifica</button><button class="btn neutral" data-prepare="'+esc(it.id)+'">Prepara annuncio</button><button class="btn neutral" data-share="'+esc(it.id)+'">Condividi foto+dati</button><button class="btn neutral" data-duplicate="'+esc(it.id)+'">Duplica</button><button class="btn '+(it.sold?'secondary':'neutral')+'" data-sold="'+esc(it.id)+'">'+(it.sold?'Rimetti in vendita':'Segna venduto')+'</button><button class="btn danger" data-delete="'+esc(it.id)+'">Elimina</button></div></div></div>';
  }).join('');
}
function fieldText(item,platform){const p=PLATFORMS.find(x=>x.id===platform);const title=(item.brand+' '+item.title).trim().slice(0,p.title);const desc=(item.desc||'').slice(0,p.description);const fields=[['Titolo',title],['Prezzo',item.price?Number(item.price).toFixed(2).replace('.',',')+' €':''],['Descrizione',desc],['Marca',item.brand],['Categoria',item.category],['Taglia',item.size],['Condizioni',item.condition],['Colore/i',item.colors],['Materiale',item.material],['Dimensioni pacco',item.package],['Peso',item.weight?item.weight+' kg':''],['Località',item.location]];if(platform==='swappo'){fields.push(['Tipo annuncio',item.swappoType]);if(item.swappoType==='Scambio')fields.push(['Cosa cerchi',item.swappoSearch]);if(item.swappoType!=='Vendita')fields.splice(1,1);}return fields;}
function textForListing(item,platform){return fieldText(item,platform).filter(pair=>pair[1]).map(pair=>pair[0].toUpperCase()+'\n'+pair[1]).join('\n\n');}
function platformFee(platform){const def=PLATFORMS.find(p=>p.id===platform)||PLATFORMS[0];const custom=settings.fees&&settings.fees[platform]||{};return {percent:Number(custom.percent??def.fee)||0,fixed:Number(custom.fixed??def.fixed)||0};}
function updateCalc(){const platform=$('calcPlatform').value||'vinted',fee=platformFee(platform),price=Number($('price').value)||0,cost=Number($('cost').value)||0,other=Number($('otherCost').value)||0,commission=price*fee.percent/100+fee.fixed;const net=price-commission-other;margin=net-cost;$('feeValue').textContent=money(commission);$('netValue').textContent=money(net);$('marginValue').textContent=money(margin);$('feeExplain').textContent=PLATFORMS.find(p=>p.id===platform).name+': '+fee.percent+'% + '+money(fee.fixed)+' a carico del venditore, valori modificabili in Impostazioni. Il margine non è una stima fiscale.';}
function renderPublish(){clearPreviewUrls();renderPlatformChips();const item=items.find(x=>x.id===currentItemId);if(!item){$('publishItemName').textContent='Nessun articolo';$('publishContent').innerHTML='<p class="hint">Apri un articolo dall’Archivio oppure salvalo dalla scheda Articolo.</p>';return;}$('publishItemName').textContent=item.title||'Articolo';const p=PLATFORMS.find(x=>x.id===currentPlatform);const fee=platformFee(currentPlatform);const fields=fieldText(item,currentPlatform);
  let html='<div class="row between"><div><b>'+esc(p.name)+'</b><div class="hint">'+fields.filter(x=>x[1]).length+' campi compilati · '+(item.photos||[]).length+' fotografie</div></div><span class="badge">'+esc(statusText(item,p.id))+'</span></div>';
  html+='<div class="platform-card">'+fields.map((f,i)=>'<div class="field"><div class="row between"><span class="field-name">'+esc(f[0])+'</span><button type="button" class="btn secondary" style="min-height:32px;padding:5px 9px;font-size:12px" data-copy-field="'+i+'">Copia</button></div><div class="field-value">'+(f[1]?esc(f[1]):'<span class="mut">Non compilato</span>')+'</div></div>').join('')+'</div>';
  html+='<div class="platform-card"><div class="row between"><b>Foto ('+(item.photos||[]).length+')</b><span class="hint">Selezione multipla disponibile</span></div><div class="photo-grid">'+(item.photos||[]).map((photo,i)=>'<div class="photo"><img src="'+esc(photoSrc(photo))+'" alt="Foto '+(i+1)+'"></div>').join('')+'</div><div class="actions"><button class="btn secondary" id="shareListing">Condividi dati e foto</button><button class="btn neutral" id="sharePhotos">Condividi solo foto</button></div></div>';
  html+='<div class="platform-card"><b>Link annuncio pubblicato</b><input id="listingUrl" type="url" placeholder="Incolla il link quando hai pubblicato" value="'+esc((item.listingUrls||{})[p.id]||'')+'"><div class="actions"><button class="btn secondary" id="saveListingUrl">Salva link</button><button class="btn neutral" id="openPlatform">Apri '+esc(p.name)+'</button></div></div>';
  html+='<div class="platform-card"><b>Commissioni e margine</b><div class="grid"><div class="stat"><span class="hint">Commissione stimata</span><b>'+money(item.price*fee.percent/100+fee.fixed)+'</b></div><div class="stat"><span class="hint">Incasso prima del costo articolo</span><b>'+money(item.price-(item.price*fee.percent/100+fee.fixed))+'</b></div></div>';
  if(p.id==='hennio')html+='<p class="hint">Hennio: 3,99 € fissi per ordine venditore; spedizione nazionale a carico di Hennio. La pubblicazione si completa sul sito, con accesso richiesto al momento della pubblicazione.</p>';
  if(p.id==='swappo')html+='<p class="hint">Swappo: pubblicazione nell’app ufficiale. Usa Condividi dati e foto: se Swappo accetta il formato dalla condivisione iPadOS, potrai passare direttamente i contenuti; in caso contrario copia i testi e aggiungi le foto nell’app.</p>';
  html+='</div>';
  if(p.id==='ebay')html+='<div class="platform-card"><b>Bozza eBay tramite API ufficiale configurata</b><p class="hint">Richiede endpoint e chiave app in Impostazioni. La bozza viene creata senza pubblicazione.</p><div class="actions"><button class="btn" id="createEbayDraft">Crea bozza eBay</button><button class="btn secondary" id="checkEbayTask">Controlla task eBay</button></div><div id="ebayDraftStatus" class="hint" aria-live="polite"></div></div>';
  html+='<div class="actions"><button class="btn" id="copyAll">Copia tutti i dati</button><button class="btn secondary" id="openPlatform2">Apri '+esc(p.name)+'</button><button class="btn neutral" id="markPublished">Segna come pubblicato</button></div>';
  $('publishContent').innerHTML=html;
  $('publishContent').querySelectorAll('[data-copy-field]').forEach(btn=>btn.addEventListener('click',()=>copyText(fields[Number(btn.dataset.copyField)]?.[1]||'')));
  $('copyAll').onclick=()=>copyText(textForListing(item,currentPlatform));$('openPlatform').onclick=$('openPlatform2').onclick=()=>window.open(p.url,'_blank','noopener');$('saveListingUrl').onclick=async()=>{item.listingUrls=item.listingUrls||{};item.listingUrls[p.id]=$('listingUrl').value.trim();await persistItem(item);toast('Link annuncio salvato');};$('markPublished').onclick=async()=>{item.status=item.status||{};item.status[p.id]='Pubblicato';await persistItem(item);renderPublish();toast('Stato aggiornato');};
  $('shareListing').onclick=()=>shareItem(item,true);$('sharePhotos').onclick=()=>shareItem(item,false);
  if(p.id==='ebay'){$('createEbayDraft').onclick=()=>createEbayDraft(item);$('checkEbayTask').onclick=()=>checkEbayTask();}
}
async function copyText(text){try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);toast('Copiato negli appunti');return;}}catch{}const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();const ok=document.execCommand('copy');area.remove();if(ok)toast('Copiato negli appunti');else alert('Copia non riuscita. Seleziona e copia il testo manualmente.');}
async function photoToFile(photo,index){let blob=photo.blob instanceof Blob?photo.blob:null;if(!blob&&photo.url){const response=await fetch(photo.url,{mode:'cors'});if(!response.ok)throw new Error('Foto '+(index+1)+': download non riuscito.');blob=await response.blob();}if(!blob)throw new Error('Foto '+(index+1)+' non disponibile.');return new File([blob],photo.name||('foto_'+(index+1)+'.jpg'),{type:blob.type||'image/jpeg'});}
async function shareItem(item,includeText){
  if(!navigator.share){await copyText(includeText?textForListing(item,currentPlatform):'');toast('Condivisione file non supportata da questo browser. Usa i pulsanti di copia e le foto dell’archivio.');return;}
  try{const files=[];for(let i=0;i<(item.photos||[]).length;i++)files.push(await photoToFile(item.photos[i],i));const text=includeText?textForListing(item,currentPlatform):'';const payload={title:item.title||'Annuncio Crosslisting',text,files};if(navigator.canShare&&!navigator.canShare({files}))throw new Error('Il foglio Condividi di questo browser non accetta più file insieme.');await navigator.share(payload);toast('Condivisione aperta: scegli l’app di destinazione.');}
  catch(error){if(error&&error.name==='AbortError')return;toast(error.message||'Condivisione non riuscita');}
}
function renderFeeSettings(){
  $('feeSettings').innerHTML=PLATFORMS.map(p=>{const f=platformFee(p.id);return '<div class="platform-card"><b>'+esc(p.name)+'</b><div class="grid"><label>Commissione venditore (%)<input type="number" min="0" max="100" step="0.1" data-fee-percent="'+p.id+'" value="'+f.percent+'"></label><label>Costo fisso per ordine (€)<input type="number" min="0" step="0.01" data-fee-fixed="'+p.id+'" value="'+f.fixed.toFixed(2)+'"></label></div></div>';}).join('');
}
function renderSettings(){$('ebayApiBase').value=settings.ebayApiBase||EBAY_API_DEFAULT;$('ebayApiKey').value=settings.ebayApiKey||'';renderFeeSettings();}
async function requestEbay(path,body){const base=String(settings.ebayApiBase||EBAY_API_DEFAULT).replace(/\/$/,'');const key=String(settings.ebayApiKey||'').trim();if(!key)throw new Error('Inserisci e salva la chiave app eBay in Impostazioni.');let response;try{response=await fetch(base+path,{method:body?'POST':'GET',mode:'cors',cache:'no-store',headers:{'x-crosslisting-key':key,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch(e){throw new Error('Connessione al backend eBay non riuscita: '+(e.message||e));}const raw=await response.text();let data={};try{data=raw?JSON.parse(raw):{};}catch{data={message:raw.slice(0,400)};}if(!response.ok)throw new Error(data.error||data.message||('HTTP '+response.status));return data;}
async function checkEbay(){const out=$('ebayStatus');out.textContent='Verifica collegamento…';try{const d=await requestEbay('/ebay/api/status');out.textContent=d.connected?'Collegamento eBay attivo.':'Backend raggiungibile, collegamento account eBay non attivo.';}catch(e){out.textContent=e.message;}}
function csvCell(value){return '"'+String(value??'').replace(/"/g,'""')+'"';}
function descHtml(value){const escHtml=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');return '<p>'+String(value||'').split(/\n+/).map(escHtml).join('<br>')+'</p>';}
function ebaySpecifics(item){return {'Marca':item.brand||'','Taglia':item.size||'','Reparto':'','Tipo':item.category||'','Colore':item.colors||'','Stile':'','Materiale del rivestimento esterno':item.material||'','Materiale':item.material||'','Fantasia':'','Paese di origine':'','Di tendenza':'','Occasione':'','Tipo di taglia':'','Vintage':''};}
async function createEbayDraft(item){
  const status=$('ebayDraftStatus');status.textContent='Preparazione dati e fotografie…';
  try{
    if(!(Number(item.price)>0))throw new Error('Inserisci un prezzo maggiore di zero.');if(!item.photos||!item.photos.length)throw new Error('Aggiungi almeno una fotografia.');
    const query=[item.brand,item.title,item.category].filter(Boolean).join(' ').trim();
    const catData=await requestEbay('/ebay/api/category-suggestions?q='+encodeURIComponent(query));const suggestions=catData.suggestions||[catData.category].filter(Boolean);if(!suggestions.length)throw new Error('eBay non ha restituito categorie compatibili.');
    const cat=suggestions[0];if(!/^\d+$/.test(String(cat.categoryId||'')))throw new Error('ID categoria eBay non valido.');
    const dataPhotos=[];for(let i=0;i<item.photos.length&&i<20;i++){const f=await photoToFile(item.photos[i],i);dataPhotos.push(await blobToDataUrl(f));}
    const prepared=await requestEbay('/ebay/api/prepare-draft-csv',{photos:dataPhotos});if(!Array.isArray(prepared.imageUrls)||!prepared.imageUrls.length)throw new Error('eBay non ha restituito gli URL delle foto.');
    const sku=String(item.sku||item.id||('CL-'+Date.now())).replace(/[^A-Za-z0-9._-]/g,'-').slice(0,50);const specs=ebaySpecifics(item);const aspectNames=Object.keys(specs);const condition=String(item.condition||'').toLowerCase().includes('nuovo')?1000:3000;
    const headers=['Action(SiteID=Italy|Country=IT|Currency=EUR|Version=1193|CC=UTF-8)','Custom label (SKU)','Category ID','Title','UPC','Price','Quantity','Item photo URL','Condition ID','Description','Format',...aspectNames.map(x=>'C:'+x)];
    const values=['Draft',sku,String(cat.categoryId),[item.brand,item.title].filter(Boolean).join(' ').slice(0,80),'',Number(item.price).toFixed(2),'1',prepared.imageUrls.join('|'),String(condition),descHtml(item.desc||item.title),'FixedPrice',...aspectNames.map(x=>String(specs[x]||''))];
    const csv='\ufeff'+['#INFO;Version=0.0.2;Template= eBay-draft-listings-template_IT;;;;;;;;;','#INFO Action e Category ID sono campi obbligatori. Draft Action crea bozze non pubblicate.;;;;;;;;;','#INFO;;;;;;;;;;',headers.map(csvCell).join(';'),values.map(csvCell).join(';')].join('\r\n');
    status.textContent='Invio bozza a eBay…';const result=await requestEbay('/ebay/api/sellerhub-draft-feed',{csv});if(!result.taskId)throw new Error('eBay non ha restituito il Task ID: '+JSON.stringify(result));item.ebayTaskId=result.taskId;item.ebayCategoryId=String(cat.categoryId);await persistItem(item);status.textContent='Task eBay: '+result.taskId+' · '+(result.status||'in elaborazione')+'. Controlla Seller Hub > Bozze: non è stata richiesta la pubblicazione.';toast('Richiesta bozza eBay inviata.');
  }catch(e){status.textContent='Bozza non confermata: '+e.message;}
}
async function checkEbayTask(){const item=items.find(x=>x.id===currentItemId);const taskId=item&&item.ebayTaskId?item.ebayTaskId:prompt('Inserisci il Task ID eBay da controllare:','');if(!taskId)return;const status=$('ebayDraftStatus');status.textContent='Recupero stato task…';try{const d=await requestEbay('/ebay/api/sellerhub-draft-feed/'+encodeURIComponent(taskId));status.textContent='Task '+taskId+' · '+(d.status||d.task?.status||'stato non comunicato')+' · '+JSON.stringify(d.uploadSummary||d.task?.uploadSummary||{}); }catch(e){status.textContent=e.message;}}
function renderAll(){renderPlatformChips();$('calcPlatform').innerHTML=PLATFORMS.map(p=>'<option value="'+p.id+'">'+p.name+'</option>').join('');$('calcPlatform').value='vinted';renderInventory();renderPublish();updateCalc();}

// Vinted public listing import via the existing Cloudflare Worker. Data is never auto-published.
$('tryVinted').onclick=async()=>{
  const raw=$('vintedUrl').value.trim();let url;try{url=new URL(raw);if(url.protocol!=='https:'||!/(^|\.)vinted\.[a-z.]+$/i.test(url.hostname)||!/^\/items\//.test(url.pathname))throw new Error();}catch{$('vintedStatus').textContent='Inserisci un link pubblico Vinted valido.';return;}
  const button=$('tryVinted');button.disabled=true;button.textContent='Lettura in corso…';$('vintedStatus').textContent='Sto tentando di recuperare i dati pubblici. Vinted può bloccare la richiesta o esporre solo alcuni campi.';$('vintedPreview').textContent='';
  try{const response=await fetch(WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:url.href}),credentials:'omit'});let payload={};try{payload=await response.json();}catch{}if(!response.ok)throw new Error(payload.error||'Vinted/Worker ha risposto HTTP '+response.status);
    const pick=(...keys)=>{for(const key of keys){const value=payload[key];if(typeof value==='string'&&value.trim())return value.trim();}return '';};
    const draft=emptyItem();draft.sourceUrl=url.href;draft.title=pick('title','name').replace(/\s*[|–-]\s*Vinted.*$/i,'').slice(0,120);draft.desc=pick('description','desc');const price=payload.price??payload.sellerPrice??payload.seller_price??'';draft.price=Number(String(price).replace(/[^\d,.]/g,'').replace(',','.'))||0;draft.brand=pick('brand','brandName','brand_name');draft.category=pick('category','categoryName','category_name');draft.size=pick('size','sizeName','size_name');draft.condition=pcToCondition(pick('condition','conditionName','condition_name'));draft.colors=Array.isArray(payload.colors)?payload.colors.join(', '):pick('colors','color');draft.material=pick('material','materials');
    const pics=Array.isArray(payload.images)?payload.images:(Array.isArray(payload.photos)?payload.photos:[]);for(let i=0;i<pics.length&&i<MAX_PHOTOS;i++){const photo=await normalizePhoto(pics[i],i);if(photo)draft.photos.push(photo);}
    setEditor(draft);editingId=null;$('vintedPreview').textContent='Dati ricevuti: '+[draft.title?'titolo':'',draft.brand?'marca':'',draft.category?'categoria':'',draft.size?'taglia':'',draft.condition!=='Non specificata'?'condizioni':'',draft.price?'prezzo':'',draft.desc?'descrizione':''].filter(Boolean).join(', ')+' · '+draft.photos.length+' foto candidate. Verifica e salva l’articolo.';$('vintedStatus').textContent='Importazione completata come bozza locale: non è stato pubblicato nulla.';
  }catch(e){$('vintedStatus').textContent='Importazione non riuscita: '+e.message+'. Puoi creare l’articolo manualmente o riprovare più tardi.';}finally{button.disabled=false;button.textContent='Importa da Vinted';}
};

// Main interactions.
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
document.querySelectorAll('#topPlatforms,#platformTabs').forEach(container=>container.addEventListener('click',e=>{const button=e.target.closest('[data-platform]');if(!button)return;currentPlatform=button.dataset.platform;renderPlatformChips();renderPublish();}));
$('photoPicker').addEventListener('change',async e=>{await addPhotoFiles(e.target.files);e.target.value='';});$('cameraPicker').addEventListener('change',async e=>{await addPhotoFiles(e.target.files);e.target.value='';});
$('photoPreview').addEventListener('click',e=>{const up=e.target.closest('[data-photo-up]'),down=e.target.closest('[data-photo-down]'),del=e.target.closest('[data-photo-del]');let index;if(up){index=Number(up.dataset.photoUp);if(index>0)[draftPhotos[index-1],draftPhotos[index]]=[draftPhotos[index],draftPhotos[index-1]];renderPhotos();}else if(down){index=Number(down.dataset.photoDown);if(index<draftPhotos.length-1)[draftPhotos[index+1],draftPhotos[index]]=[draftPhotos[index],draftPhotos[index+1]];renderPhotos();}else if(del){draftPhotos.splice(Number(del.dataset.photoDel),1);renderPhotos();}});
$('saveItem').onclick=saveCurrentItem;$('prepareItem').onclick=async()=>{const item=await saveCurrentItem();if(item){currentItemId=item.id;showView('publish');}};
async function saveCurrentItem(){const data=getForm();if(!data.title)return toast('Inserisci almeno il titolo.');let item=items.find(x=>x.id===editingId)||emptyItem();Object.assign(item,data,{photos:[...draftPhotos],updatedAt:Date.now()});try{await persistItem(item);editingId=item.id;currentItemId=item.id;$('editMode').textContent='Articolo salvato';renderInventory();toast('Articolo salvato su iPad.');return item;}catch(e){toast('Salvataggio non riuscito: '+e.message);return null;}}
$('startNew').onclick=()=>setEditor(null);$('duplicateCurrent').onclick=()=>{const data=getForm();const duplicate={...emptyItem(),...data,title:data.title+' (copia)',photos:[...draftPhotos]};persistItem(duplicate).then(()=>{setEditor(duplicate);currentItemId=duplicate.id;renderInventory();toast('Articolo duplicato');});};
$('inventoryList').addEventListener('click',async e=>{
 const action=e.target.closest('button');if(!action)return;const id=action.dataset.id||action.dataset.edit||action.dataset.prepare||action.dataset.share||action.dataset.duplicate||action.dataset.sold||action.dataset.delete;const item=items.find(x=>x.id===id);if(!item)return;
 if(action.dataset.edit){setEditor(item);showView('editor');return;}if(action.dataset.prepare){currentItemId=item.id;showView('publish');return;}if(action.dataset.share){await shareItem(item,true);return;}if(action.dataset.duplicate){const clone={...item,id:'item-'+Date.now().toString(36),title:item.title+' (copia)',sold:false,status:{},listingUrls:{},createdAt:Date.now()};await persistItem(clone);renderInventory();toast('Articolo duplicato');return;}if(action.dataset.sold){item.sold=!item.sold;await persistItem(item);renderInventory();toast(item.sold?'Articolo segnato come venduto. Ricordati di rimuovere manualmente gli annunci online.':'Articolo rimesso in vendita.');return;}if(action.dataset.delete){if(!confirm('Eliminare definitivamente questo articolo e le sue foto dall’archivio iPad?'))return;await dbDelete(item.id);items=items.filter(x=>x.id!==item.id);renderInventory();toast('Articolo eliminato');return;}if(action.dataset.status){const platform=action.dataset.status;item.status=item.status||{};item.status[platform]=item.status[platform]==='Pubblicato'?'Da pubblicare':'Pubblicato';await persistItem(item);renderInventory();}
});
$('searchItems').addEventListener('input',renderInventory);$('filterItems').addEventListener('change',renderInventory);
['title','brand','category','size','condition','colors','material','price','cost','package','weight','location','swappoType','swappoSearch','desc','otherCost'].forEach(id=>{ $(id).addEventListener('input',updateCalc); $(id).addEventListener('change',updateCalc); });
$('calcPlatform').addEventListener('change',updateCalc);
$('openVinted').onclick=()=>window.open('https://www.vinted.it/','_blank','noopener');
$('saveSettings').onclick=async()=>{settings.ebayApiBase=$('ebayApiBase').value.trim()||EBAY_API_DEFAULT;settings.ebayApiKey=$('ebayApiKey').value.trim();try{await persistSettings();toast('Impostazioni salvate su iPad');}catch(e){toast('Salvataggio impostazioni non riuscito');}};
$('checkEbay').onclick=checkEbay;
$('saveFees').onclick=async()=>{document.querySelectorAll('[data-fee-percent]').forEach(input=>{settings.fees=settings.fees||{};settings.fees[input.dataset.feePercent]=settings.fees[input.dataset.feePercent]||{};settings.fees[input.dataset.feePercent].percent=Number(input.value)||0;});document.querySelectorAll('[data-fee-fixed]').forEach(input=>{settings.fees=settings.fees||{};settings.fees[input.dataset.feeFixed]=settings.fees[input.dataset.feeFixed]||{};settings.fees[input.dataset.feeFixed].fixed=Number(input.value)||0;});await persistSettings();updateCalc();toast('Commissioni salvate');};

async function exportBackup(){
  const full=[];for(const item of items){const photosOut=[];for(const photo of item.photos||[]){if(photo.blob instanceof Blob)photosOut.push({name:photo.name||'foto.jpg',data:await blobToDataUrl(photo.blob)});else if(photo.url)photosOut.push({name:photo.name||'foto',data:photo.url});}
    full.push({...item,title:item.title,titolo:item.title,brand:item.brand,marca:item.brand,category:item.category,cat:item.category,size:item.size,taglia:item.size,condition:item.condition,cond:item.condition,colors:item.colors,colore:item.colors,material:item.material,materiale:item.material,price:item.price,prezzo:item.price,desc:item.desc,swappoTipo:item.swappoType,swappoRicerca:item.swappoSearch,photos:photosOut.map(x=>x.data),foto:photosOut});}
  const payload={format:'CrosslistingAssistUniversalV2',version:'iPad-2.0',exportedAt:new Date().toISOString(),items:full,cfg:{ebayApiKey:settings.ebayApiKey,ebayApiBase:settings.ebayApiBase,fees:settings.fees}};
  const blob=new Blob([JSON.stringify(payload)],{type:'application/json'});const file=new File([blob],'CrosslistingAssist_Backup_iPad.json',{type:'application/json'});
  if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({title:'Backup Crosslisting Assist',files:[file]});$('backupStatus').textContent='Backup pronto: scegli File o iCloud Drive dal menu Condividi.';return;}catch(e){if(e.name==='AbortError')return;}}
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);$('backupStatus').textContent='Backup esportato. Conserva il file in File/iCloud Drive o su un altro supporto.';
}
async function importBackup(file){
  if(!file)return;const text=await file.text();const payload=JSON.parse(text);const incoming=Array.isArray(payload)?payload:payload.items;if(!Array.isArray(incoming))throw new Error('Il file non contiene un archivio articoli riconosciuto.');
  const mapped=[];for(let i=0;i<incoming.length;i++)mapped.push(await mapItem(incoming[i],i));
  const replace=confirm('Trovati '+mapped.length+' articoli.\n\nOK = sostituisci l’archivio attuale.\nAnnulla = unisci gli articoli al tuo archivio.');
  if(replace){await dbClear();items=[];}
  const map=new Map(items.map(item=>[item.id,item]));for(const item of mapped)map.set(item.id,item);items=Array.from(map.values());for(const item of items)await dbPut(item);
  const config=payload.cfg||payload.settings||{};if(config.ebayApiKey)settings.ebayApiKey=config.ebayApiKey;if(config.ebayApiBase)settings.ebayApiBase=config.ebayApiBase;if(config.fees)settings.fees={...settings.fees,...config.fees};for(const platform of PLATFORMS){const old=config[platform.id];if(old&&typeof old==='object'){settings.fees=settings.fees||{};settings.fees[platform.id]={percent:Number(old.f??platform.fee)||0,fixed:Number(old.x??platform.fixed)||0};}}if(config.hennio)settings.fees.hennio={percent:Number(config.hennio.f)||0,fixed:Number(config.hennio.x??3.99)};if(config.swappo)settings.fees.swappo={percent:Number(config.swappo.f??3)||0,fixed:Number(config.swappo.x??.5)||0};
  await persistSettings();renderInventory();renderSettings();$('backupStatus').textContent='Importazione completata: '+mapped.length+' articoli e '+mapped.reduce((n,x)=>n+(x.photos||[]).length,0)+' fotografie candidate.';toast('Backup importato su iPad');
}
$('exportBackup').onclick=()=>exportBackup().catch(e=>{$('backupStatus').textContent='Esportazione non riuscita: '+e.message;});$('importBackup').onchange=async e=>{try{await importBackup(e.target.files&&e.target.files[0]);}catch(error){$('backupStatus').textContent='Importazione non riuscita: '+error.message;}finally{e.target.value='';}};
$('duplicateCurrent').disabled=true;

(async function start(){
  try{await initStorage();renderAll();renderSettings();
    $('calcPlatform').value='vinted';updateCalc();
    const params=new URLSearchParams(location.search);const transfer=params.get('vinted');if(transfer)$('vintedUrl').value=transfer;
    if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
  }catch(error){$('dbStatus').textContent='Errore archivio';$('dbStatus').classList.add('warn');alert('Non riesco ad aprire l’archivio locale: '+error.message+'. Verifica Safari e ricarica l’app.');}
})();
