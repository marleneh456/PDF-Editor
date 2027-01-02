(() => {
'use strict';
const $=id=>document.getElementById(id), $$=s=>Array.from(document.querySelectorAll(s));
const PS=window.PaperworkStructures;
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const clone=x=>typeof structuredClone==='function'?structuredClone(x):JSON.parse(JSON.stringify(x)), clamp=(v,a,b)=>Math.min(b,Math.max(a,v)), num=(v,f=0)=>Number.isFinite(Number(v))?Number(v):f;
// Show whole degrees from 0 to 360, keeping both upright endpoints.
const rotationDegree=v=>{const n=Math.round(num(v)),r=((n%360)+360)%360;return r===0&&n>0?360:r};
const rotationInput=v=>clamp(Math.round(num(v,0)),0,360);
const ZOOM_MIN=10,ZOOM_MAX=400,ZOOM_STEP=10;
const normalizeZoom=v=>Number.isFinite(v)?clamp(Math.round(v),ZOOM_MIN,ZOOM_MAX):100;
const SIZES={letter:[612,792],a4:[595.276,841.89],legal:[612,1008],a5:[419.528,595.276],square:[576,576]};
const PAPER_NAMES={letter:'Letter',a4:'A4',legal:'Legal',a5:'A5',square:'Square',custom:'Custom'};
const mkPage=(size='letter',style='blank',landscape=false)=>{let [w,h]=SIZES[size]||SIZES.letter;if(landscape)[w,h]=[h,w];return{id:uid(),w,h,size,style,color:'#ffffff',background:null,fit:'contain',objects:[]}};
const newDocumentState=(name='Untitled document')=>({version:1,name,index:0,pages:[mkPage()]});
let state=newDocumentState();
let tool='select', selected=null, gesture=null, draft=null, edit=null, zoomPercent=100, viewScale=1, imageMode='object';
let boardCellMode='select',boardCellSelection=null,cellContextId=null,boardCellCopyKind='cells';
let defaults={color:'#223b35',width:3,fill:false,fillColor:'#fff1a9',highlight:'#ffdd30',highlightWidth:20};
const canvas=$('pageCanvas'),ctx=canvas.getContext('2d'),wrap=$('canvasWrap'),scroll=$('canvasScroll');
let undoStack=[],redoStack=[];const images=new Map();
const newEntry=(doc,id=uid())=>({id,state:doc,undo:[],redo:[],view:{zoomPercent:100,scrollTop:0,scrollLeft:0},closedAt:null});
let documents=[newEntry(state)],activeId=documents[0].id;documents[0].undo=undoStack;documents[0].redo=redoStack;
const dirtyDocs=new Set([activeId]),deletedDocs=new Set();
let saveTimer,toastTimer,thumbTimer,db,ready=false, clipboard=null, saveSerial=Promise.resolve();
let workspaceRevision=0,syncApplying=false;
const page=()=>state.pages[state.index];
const object=()=>page().objects.find(o=>o.id===selected);
const hasText=o=>o&&(o.type==='text'||o.type==='sticky');
const isShape=o=>o&&(o.type==='rect'||o.type==='ellipse');
const hasStroke=o=>o&&['pen','highlight','line','arrow','rect','ellipse'].includes(o.type);
const mobile=()=>matchMedia('(max-width:720px)').matches;
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3300);}
function busy(title,detail=''){ $('busyTitle').textContent=title;$('busyDetail').textContent=detail;$('busy').hidden=false }
function clearBusy(){$('busy').hidden=true}
function download(blob,name){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),45000);}
function safeName(){return (state.name.trim()||'Untitled document').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\.(pdf|json)$/i,'')}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('paperwork-pdf-editor',1);req.onupgradeneeded=()=>req.result.createObjectStore('documents');req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);})}
function dbGet(key='current'){return new Promise((res,rej)=>{const req=db.transaction('documents').objectStore('documents').get(key);req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error)})}
function dbPutWorkspace(meta,records,removed){return new Promise((res,rej)=>{const tx=db.transaction('documents','readwrite'),store=tx.objectStore('documents');for(const [id,doc] of records)store.put(doc,'doc:'+id);for(const id of removed)store.delete('doc:'+id);store.put(meta,'workspace');tx.oncomplete=res;tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}
function activeEntry(){return documents.find(d=>d.id===activeId)}
function stashActive(){const d=activeEntry();if(!d)return;d.state=state;d.undo=undoStack;d.redo=redoStack;d.view={zoomPercent,fitting:zoomPercent===100,zoom:viewScale,scrollTop:scroll.scrollTop,scrollLeft:scroll.scrollLeft,thumbScroll:$('thumbnails').scrollTop}}
function workspaceMetadata(){return {version:2,activeId,tabs:documents.map(d=>({id:d.id,closedAt:d.closedAt,view:d.view}))}}
function saveNow(){
  clearTimeout(saveTimer);if(!ready||!db)return;stashActive();
  const records=documents.filter(d=>dirtyDocs.has(d.id)).map(d=>[d.id,clone(d.state)]),removed=Array.from(deletedDocs),meta=workspaceMetadata();
  dirtyDocs.clear();deletedDocs.clear();$('saveStatus').textContent='Saving…';
  saveSerial=saveSerial.catch(()=>{}).then(()=>dbPutWorkspace(meta,records,removed)).then(()=>{if(!dirtyDocs.size&&!deletedDocs.size)$('saveStatus').textContent='Saved on this device'}).catch(()=>{for(const [id] of records)if(documents.some(d=>d.id===id))dirtyDocs.add(id);for(const id of removed)deletedDocs.add(id);$('saveStatus').textContent='Not saved — export a project';toast('Browser storage is unavailable or full. Save an editable project.');});
  return saveSerial;
}
function scheduleSave(){if(!ready)return;workspaceRevision++;const d=activeEntry();if(d){d.state=state;dirtyDocs.add(d.id)}$('saveStatus').textContent=db?'Saving…':'Local storage unavailable';clearTimeout(saveTimer);saveTimer=setTimeout(saveNow,350)}
function scheduleViewSave(){if(!ready)return;clearTimeout(saveTimer);saveTimer=setTimeout(saveNow,350)}
function normalizeDocument(doc){doc.index=clamp(Math.round(num(doc.index)),0,doc.pages.length-1);doc.name=doc.name.trim()||'Untitled document';for(const p of doc.pages)for(const o of p.objects)PS.normalizeObject(o);return doc}
async function loadWorkspace(){
  const saved=await dbGet('workspace');
  if(saved&&saved.version===2&&Array.isArray(saved.tabs)){
    const restored=[];
    for(const meta of saved.tabs){if(!meta||typeof meta.id!=='string'||restored.some(d=>d.id===meta.id))continue;const doc=await dbGet('doc:'+meta.id);if(!validProject(doc))continue;const entry=newEntry(normalizeDocument(doc),meta.id);entry.closedAt=Number.isFinite(meta.closedAt)?meta.closedAt:null;if(meta.view&&typeof meta.view==='object')entry.view={zoomPercent:normalizeZoom(meta.view.zoomPercent),scrollTop:Math.max(0,num(meta.view.scrollTop)),scrollLeft:Math.max(0,num(meta.view.scrollLeft)),thumbScroll:Math.max(0,num(meta.view.thumbScroll))};restored.push(entry)}
    if(restored.length){documents=restored;dirtyDocs.clear();let next=documents.find(d=>d.id===saved.activeId&&!d.closedAt)||documents.find(d=>!d.closedAt);if(!next){next=newEntry(newDocumentState());documents.push(next);dirtyDocs.add(next.id)}activeId=next.id;state=next.state;undoStack=next.undo;redoStack=next.redo;zoomPercent=normalizeZoom(next.view.zoomPercent);return}
  }
  // Existing single-document installs are migrated without deleting the old record.
  const legacy=await dbGet('current');if(validProject(legacy)){state=normalizeDocument(legacy);documents=[newEntry(state)];activeId=documents[0].id;undoStack=documents[0].undo;redoStack=documents[0].redo;dirtyDocs.clear();dirtyDocs.add(activeId)}
}
function renderDocumentTabs(scrollToActive=false){
  const host=$('documentTabs');const previous=host.scrollLeft;host.replaceChildren();let activeButton=null;
  for(const d of documents.filter(d=>!d.closedAt)){
    const name=(d.id===activeId?state.name:d.state.name).trim()||'Untitled document';
    const item=document.createElement('div');item.className='document-tab'+(d.id===activeId?' is-active':'');item.dataset.docId=d.id;
    const btn=document.createElement('button');btn.className='document-tab-switch';btn.setAttribute('role','tab');btn.setAttribute('aria-selected',String(d.id===activeId));btn.setAttribute('aria-label',name);btn.title=name;btn.tabIndex=0;
    const icon=document.createElement('span');icon.className='document-tab-icon';icon.setAttribute('aria-hidden','true');icon.textContent='▤';
    const label=document.createElement('span');label.className='document-tab-label';label.textContent=name;btn.append(icon,label);btn.onclick=()=>activateDocument(d.id);
    const close=document.createElement('button');close.className='document-tab-close';close.textContent='×';close.title='Close '+name;close.setAttribute('aria-label','Close '+name);close.onclick=()=>closeDocument(d.id);
    item.append(btn,close);host.append(item);if(d.id===activeId)activeButton=item;
  }
  host.scrollLeft=previous;if(scrollToActive&&activeButton&&typeof activeButton.scrollIntoView==='function')activeButton.scrollIntoView({block:'nearest',inline:'nearest'});
  $('closedDocs').textContent='Closed documents'+(documents.some(d=>d.closedAt)?' ('+documents.filter(d=>d.closedAt).length+')':'');
}
function nextUntitledName(){const used=new Set(documents.map(d=>d.state.name));if(!used.has('Untitled document'))return 'Untitled document';let n=2;while(used.has('Untitled document '+n))n++;return 'Untitled document '+n}
// The same page drawer and toolbar button are used on phones and laptops.
function setPagesOpen(open){
 $('sidebar').classList.toggle('open',!!open);
 $('pageToggle').classList.toggle('active',!!open);
 $('pageToggle').setAttribute('aria-expanded',String(!!open));
}
function applyEntry(d){
  activeId=d.id;state=d.state;undoStack=d.undo;redoStack=d.redo;selected=null;cellContextId=null;boardCellSelection=null;draft=gesture=null;titleBefore=null;zoomPercent=normalizeZoom(d.view.zoomPercent);
  $('docName').value=state.name;setTool('select',false);refreshAll();scroll.scrollTop=d.view.scrollTop||0;scroll.scrollLeft=d.view.scrollLeft||0;$('thumbnails').scrollTop=d.view.thumbScroll||0;
  setPagesOpen(false);if(mobile())$('inspector').classList.remove('open');
  renderDocumentTabs(true);scheduleSave()
}
function activateDocument(id){const d=documents.find(x=>x.id===id&&!x.closedAt);if(!d||d.id===activeId)return;finishEdit();stashActive();applyEntry(d)}
function addDocument(doc=newDocumentState(nextUntitledName()),activate=true){finishEdit();stashActive();const d=newEntry(normalizeDocument(doc));documents.push(d);dirtyDocs.add(d.id);if(activate)applyEntry(d);else renderDocumentTabs();return d}
function closeDocument(id){
  const d=documents.find(x=>x.id===id&&!x.closedAt);if(!d)return;const ordered=documents.filter(x=>!x.closedAt),i=ordered.indexOf(d);
  if(d.id===activeId){finishEdit();stashActive();d.closedAt=Date.now();const next=ordered[i+1]||ordered[i-1];if(next)applyEntry(next);else addDocument()}
  else{d.closedAt=Date.now();renderDocumentTabs();scheduleSave()}
  toast('Document closed. Reopen it from More → Closed documents.')
}
function reopenDocument(id){const d=documents.find(x=>x.id===id&&x.closedAt);if(!d)return;finishEdit();stashActive();d.closedAt=null;applyEntry(d);if($('closedDialog').open)$('closedDialog').close()}
function deleteClosedDocument(id){const d=documents.find(x=>x.id===id&&x.closedAt);if(!d||!confirm('Permanently remove "'+d.state.name+'"? This cannot be undone.'))return;documents=documents.filter(x=>x.id!==id);dirtyDocs.delete(id);deletedDocs.add(id);renderDocumentTabs();renderClosedDocuments();scheduleSave()}
function renderClosedDocuments(){const host=$('closedList');host.replaceChildren();const closed=documents.filter(d=>d.closedAt).sort((a,b)=>b.closedAt-a.closedAt);if(!closed.length){const p=document.createElement('p');p.className='muted';p.textContent='No closed documents.';host.append(p);return}for(const d of closed){const row=document.createElement('div');row.className='closed-document';const info=document.createElement('div');info.className='closed-document-info';info.textContent=d.state.name;const count=document.createElement('small');count.textContent=d.state.pages.length+' page'+(d.state.pages.length===1?'':'s');info.append(count);const reopen=document.createElement('button');reopen.type='button';reopen.textContent='Reopen';reopen.onclick=()=>reopenDocument(d.id);const del=document.createElement('button');del.type='button';del.className='danger';del.textContent='Delete';del.onclick=()=>deleteClosedDocument(d.id);row.append(info,reopen,del);host.append(row)}}

function snapshot(){return clone(state)}
function record(before=snapshot()){undoStack.push(before);if(undoStack.length>25)undoStack.shift();redoStack.length=0;historyButtons()}
function historyButtons(){$('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length}
function changed({thumb=true,inspector=true}={}){draw();if(thumb)scheduleThumbs();if(inspector)syncInspector();updateControls();scheduleSave()}
function mutate(fn){finishEdit();record();fn();changed()}
function restoreState(s){finishEdit(false);state=s;selected=null;cellContextId=null;boardCellSelection=null;tool='select';draft=gesture=null;$('docName').value=state.name;setTool('select',false);refreshAll();renderDocumentTabs();scheduleSave()}
function undo(){finishEdit();if(undoStack.length){redoStack.push(snapshot());restoreState(undoStack.pop());historyButtons()}}
function redo(){finishEdit();if(redoStack.length){undoStack.push(snapshot());restoreState(redoStack.pop());historyButtons()}}
function getImage(src){if(!src)return null;let entry=images.get(src);if(!entry){const im=new Image();entry={im,ready:false,promise:null};entry.promise=new Promise((res,rej)=>{im.onload=()=>{entry.ready=true;res(im);const p=page();if(p&&(p.background===src||p.objects.some(o=>o.type==='image'&&o.src===src)))draw();scheduleThumbs()};im.onerror=()=>rej(new Error('Unable to read image'))});entry.promise.catch(()=>{});images.set(src,entry);im.src=src;}return entry.ready?entry.im:null}
async function waitImages(p){const sources=[p.background,...p.objects.filter(o=>o.type==='image').map(o=>o.src)].filter(Boolean);await Promise.all(sources.map(src=>{getImage(src);return images.get(src).promise}))}
function imageFit(c,im,x,y,w,h,fit='contain'){const iw=im.naturalWidth||im.width,ih=im.naturalHeight||im.height;if(!iw||!ih)return;c.save();c.beginPath();c.rect(x,y,w,h);c.clip();if(fit==='stretch'){c.drawImage(im,x,y,w,h)}else{const s=fit==='cover'?Math.max(w/iw,h/ih):Math.min(w/iw,h/ih);c.drawImage(im,x+(w-iw*s)/2,y+(h-ih*s)/2,iw*s,ih*s)}c.restore()}
function bg(c,p){c.fillStyle=p.color||'#fff';c.fillRect(0,0,p.w,p.h);const im=getImage(p.background);if(im){imageFit(c,im,0,0,p.w,p.h,p.fit);return}
  const s=p.style;c.save();c.strokeStyle='#9fb6c8';c.lineWidth=.55;
  if(s==='lined'||s==='wide'){const step=s==='wide'?32:24;for(let y=step*1.5;y<p.h-10;y+=step){c.beginPath();c.moveTo(0,y);c.lineTo(p.w,y);c.stroke()}c.strokeStyle='#d59090';c.beginPath();c.moveTo(42,0);c.lineTo(42,p.h);c.stroke()}
  if(s==='grid'){c.strokeStyle='#c4d5dd';for(let x=0;x<p.w;x+=18){c.beginPath();c.moveTo(x,0);c.lineTo(x,p.h);c.stroke()}for(let y=0;y<p.h;y+=18){c.beginPath();c.moveTo(0,y);c.lineTo(p.w,y);c.stroke()}}
  if(s==='dots'){c.fillStyle='#a5bcb9';for(let x=18;x<p.w;x+=18)for(let y=18;y<p.h;y+=18){c.beginPath();c.arc(x,y,.8,0,Math.PI*2);c.fill()}}
  if(s==='music'){c.strokeStyle='#88938c';for(let y=35;y+28<p.h;y+=75)for(let i=0;i<5;i++){c.beginPath();c.moveTo(28,y+i*7);c.lineTo(p.w-28,y+i*7);c.stroke()}}
  c.restore();
}
function font(o){return (o.italic?'italic ':'')+(o.bold?'bold ':'')+(o.fontSize||20)+'px '+(['sans-serif','serif','monospace'].includes(o.fontFamily)?o.fontFamily:JSON.stringify(o.fontFamily||'Arial'))}
function linesOf(c,text,w){let lines=[];for(const para of String(text||'').split('\n')){if(para===''){lines.push('');continue}let line='';for(const word of para.split(/(\s+)/)){if(c.measureText(line+word).width<=w){line+=word;continue}if(line.trim()){lines.push(line.trimEnd());line=''}let rest=word.trimStart();if(c.measureText(rest).width<=w){line=rest;continue}for(const char of rest){if(line&&c.measureText(line+char).width>w){lines.push(line);line=''}line+=char}}lines.push(line.trimEnd())}return lines}
function drawText(c,o){const pad=o.type==='sticky'?12:4;const size=o.fontSize||20,lh=size*1.28;c.font=font(o);c.fillStyle=o.color||'#223b35';c.textBaseline='top';const align=o.align||'left',maxW=Math.max(1,o.w-pad*2);c.textAlign=align;let x=align==='center'?o.w/2:align==='right'?o.w-pad:pad;let y=pad;for(const line of linesOf(c,o.text,maxW)){if(y+size>o.h-pad+1)break;c.fillText(line,x,y);let width=c.measureText(line).width;let left=align==='center'?x-width/2:align==='right'?x-width:x;if(o.underline||o.strike){c.strokeStyle=o.color||'#223b35';c.lineWidth=Math.max(.8,size/16);for(const yy of [o.underline?y+size*1.04:null,o.strike?y+size*.55:null])if(yy!==null){c.beginPath();c.moveTo(left,yy);c.lineTo(left+width,yy);c.stroke()}}y+=lh}}
function drawObject(c,o){c.save();c.translate(o.x+o.w/2,o.y+o.h/2);c.rotate((o.rotation||0)*Math.PI/180);c.translate(-o.w/2,-o.h/2);c.globalAlpha=clamp((o.opacity??100)/100,.05,1);c.strokeStyle=o.color||'#223b35';c.fillStyle=o.fillColor||'#fff1a9';c.lineWidth=o.width||3;c.lineCap='round';c.lineJoin='round';
  if(o.type==='text'||o.type==='sticky'){if(o.type==='sticky'){c.fillStyle=o.noteColor||'#fff1a9';c.fillRect(0,0,o.w,o.h);c.fillStyle='#0000000a';c.fillRect(0,o.h-11,o.w,11);c.strokeStyle='#00000012';c.lineWidth=.6;c.strokeRect(0,0,o.w,o.h)}c.save();c.beginPath();c.rect(0,0,o.w,o.h);c.clip();drawText(c,o);c.restore()}
  else if(o.type==='table')PS.tableObject(c,o);
  else if(o.type==='chart')PS.chartObject(c,o);
  else if(o.type==='image'){const im=getImage(o.src);if(im)imageFit(c,im,0,0,o.w,o.h,'stretch')}
  else if(o.type==='pen'||o.type==='highlight'){const pts=o.points||[];if(pts.length){c.beginPath();c.moveTo(pts[0][0]*o.w,pts[0][1]*o.h);for(let i=1;i<pts.length;i++)c.lineTo(pts[i][0]*o.w,pts[i][1]*o.h);if(pts.length===1)c.lineTo(pts[0][0]*o.w+.01,pts[0][1]*o.h+.01);c.stroke()}}
  else if(o.type==='rect'){c.beginPath();c.rect(0,0,o.w,o.h);if(o.fill)c.fill();c.stroke()}
  else if(o.type==='ellipse'){c.beginPath();c.ellipse(o.w/2,o.h/2,o.w/2,o.h/2,0,0,Math.PI*2);if(o.fill)c.fill();c.stroke()}
  else if(o.type==='line'||o.type==='arrow'){const [a,b]=o.points||[[0,0],[1,1]];let x1=a[0]*o.w,y1=a[1]*o.h,x2=b[0]*o.w,y2=b[1]*o.h;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();if(o.type==='arrow'){let a=Math.atan2(y2-y1,x2-x1),l=Math.min(Math.hypot(x2-x1,y2-y1),Math.max(12,(o.width||3)*4));c.beginPath();c.moveTo(x2-l*Math.cos(a-.52),y2-l*Math.sin(a-.52));c.lineTo(x2,y2);c.lineTo(x2-l*Math.cos(a+.52),y2-l*Math.sin(a+.52));c.stroke()}}
  c.restore()
}
function drawPage(c,p){c.save();c.beginPath();c.rect(0,0,p.w,p.h);c.clip();bg(c,p);for(const o of p.objects)drawObject(c,o);c.restore()}
function transform(o,x,y){let a=(o.rotation||0)*Math.PI/180,dx=x-o.w/2,dy=y-o.h/2;return{x:o.x+o.w/2+dx*Math.cos(a)-dy*Math.sin(a),y:o.y+o.h/2+dx*Math.sin(a)+dy*Math.cos(a)}}
function local(o,x,y){let a=-(o.rotation||0)*Math.PI/180,dx=x-o.x-o.w/2,dy=y-o.y-o.h/2;return{x:o.w/2+dx*Math.cos(a)-dy*Math.sin(a),y:o.h/2+dx*Math.sin(a)+dy*Math.cos(a)}}
function selection(c,o){const t=1/viewScale,r=5*t;c.save();c.translate(o.x+o.w/2,o.y+o.h/2);c.rotate((o.rotation||0)*Math.PI/180);c.translate(-o.w/2,-o.h/2);c.strokeStyle='#218362';c.lineWidth=1.5*t;c.setLineDash([5*t,3*t]);c.strokeRect(0,0,o.w,o.h);c.setLineDash([]);c.fillStyle='#fff';for(let [x,y] of [[0,0],[o.w,0],[0,o.h],[o.w,o.h]]){c.fillRect(x-r,y-r,r*2,r*2);c.strokeRect(x-r,y-r,r*2,r*2)}c.beginPath();c.moveTo(o.w/2,0);c.lineTo(o.w/2,-20*t);c.stroke();c.beginPath();c.arc(o.w/2,-24*t,r,0,Math.PI*2);c.fill();c.stroke();c.restore()}
// Keep the delete control in the editor UI (never in the PDF or thumbnails).
// The same control follows every selected object, including rotated ones.
const objectDeleteX=$('objectDeleteX'),objectRotationDegree=$('objectRotationDegree');
const deleteObjectNames={text:'text box',sticky:'sticky note',image:'image',table:'table',chart:'chart',pen:'drawing',highlight:'highlight',rect:'rectangle',ellipse:'circle',line:'line',arrow:'arrow'};
function updateObjectDeleteX(o){
 if(!o||tool!=='select'||gesture||!page()){objectDeleteX.hidden=true;delete objectDeleteX.dataset.objectId;return}
 const radius=mobile()?18:14,step=radius+15,offset=step/viewScale,w=page().w*viewScale,h=page().h*viewScale;
 const mx=Math.min(radius+2,w/2),my=Math.min(radius+2,h/2);
 const toScreen=(x,y)=>{const q=transform(o,x,y);return{x:q.x*viewScale,y:q.y*viewScale}};
 // Prefer the top-right of the selection, then other visible exterior corners.
 // If the object touches a page edge, use an available inward corner instead.
 const points=[[o.w+offset,-offset],[o.w+offset,0],[o.w,-offset],[-offset,-offset],[o.w+offset,o.h+offset],[-offset,o.h+offset],[o.w-offset,offset],[offset,offset],[o.w-offset,o.h-offset],[offset,o.h-offset]].map(([x,y])=>toScreen(x,y));
 const bounds=q=>q.x>=mx&&q.x<=w-mx&&q.y>=my&&q.y<=h-my;
 const picked=points.find(bounds)||points[0];
 const x=clamp(picked.x,mx,w-mx),y=clamp(picked.y,my,h-my);
 objectDeleteX.style.left=x+'px';objectDeleteX.style.top=y+'px';
 objectDeleteX.dataset.objectId=o.id;
 const label='Delete '+(deleteObjectNames[o.type]||'object');objectDeleteX.title=label;objectDeleteX.setAttribute('aria-label',label);
 objectDeleteX.hidden=false;
}
// Keep the degree label upright, beside the circular rotation handle.
// It belongs to the editor overlay, never to the canvas or an exported PDF.
function updateRotationDegree(o){
 if(!o||tool!=='select'||edit||!page()){objectRotationDegree.hidden=true;return}
 const w=page().w*viewScale,h=page().h*viewScale;
 const bw=Math.min(w,mobile()?50:48),bh=Math.min(h,mobile()?26:24);
 const halfW=bw/2,halfH=bh/2;
 const q=transform(o,o.w/2,-24/viewScale),x=q.x*viewScale,y=q.y*viewScale;
 const gap=mobile()?15:11;
 const candidates=[
  [x+gap+halfW,y],[x-gap-halfW,y],
  [x,y-gap-halfH],[x,y+gap+halfH]
 ];
 const nearDelete=([cx,cy])=>{
  if(objectDeleteX.hidden)return false;
  const radius=mobile()?18:14,dx=parseFloat(objectDeleteX.style.left),dy=parseFloat(objectDeleteX.style.top);
  return Math.abs(cx-dx)<halfW+radius+3&&Math.abs(cy-dy)<halfH+radius+3;
 };
 const inside=([cx,cy])=>cx>=halfW&&cx<=w-halfW&&cy>=halfH&&cy<=h-halfH;
 const picked=candidates.find(p=>inside(p)&&!nearDelete(p))||candidates.find(p=>inside(p))||candidates[0];
 objectRotationDegree.style.left=clamp(picked[0],halfW,w-halfW)+'px';
 objectRotationDegree.style.top=clamp(picked[1],halfH,h-halfH)+'px';
 objectRotationDegree.textContent=rotationDegree(o.rotation)+'°';
 objectRotationDegree.hidden=false;
}
function draw(){if(!page()||!canvas.width){updateObjectDeleteX(null);updateRotationDegree(null);return;}const p=page();ctx.setTransform(canvas.width/p.w,0,0,canvas.height/p.h,0,0);ctx.clearRect(0,0,p.w,p.h);drawPage(ctx,p);if(draft)drawObject(ctx,draft);const o=object();if(o&&!edit&&tool==='select'){if(o.type==='table'&&activeBoardCells()?.size){ctx.save();ctx.translate(o.x+o.w/2,o.y+o.h/2);ctx.rotate((o.rotation||0)*Math.PI/180);ctx.translate(-o.w/2,-o.h/2);PS.drawPicked(ctx,o,activeBoardCells());ctx.restore()}selection(ctx,o)}updateObjectDeleteX(o);updateRotationDegree(o)}
// The scroll container's outer width is stable when scrollbars appear.
// Cache its usable width until the actual viewport (or DPR/padding) changes.
let viewportMeasure=null,viewportFrame=null,viewportDeferred=false;
function viewportMetrics(){
 const css=typeof window.getComputedStyle==='function'?window.getComputedStyle(scroll):null;
 const pad=css?(parseFloat(css.paddingLeft)||0)+(parseFloat(css.paddingRight)||0):mobile()?16:48;
 const outer=scroll.offsetWidth||scroll.clientWidth||100;
 const dpr=window.devicePixelRatio||1;
 const key=outer+'|'+pad+'|'+dpr+'|'+(mobile()?1:0);
 return {key,pad,dpr};
}
function stableViewport(){
 const m=viewportMetrics();
 if(!viewportMeasure||viewportMeasure.key!==m.key){
   viewportMeasure={...m,available:Math.max(100,scroll.clientWidth-m.pad)};
 }
 return viewportMeasure;
}
function layout(){
 if(!page())return;
 const p=page(),m=stableViewport(),fitScale=Math.min(1.35,m.available/p.w);
 viewScale=fitScale*zoomPercent/100;
 const w=p.w*viewScale,h=p.h*viewScale,dpr=Math.min(m.dpr,2.5,Math.sqrt(10000000/(w*h)));
 const pixelW=Math.max(1,Math.round(w*dpr)),pixelH=Math.max(1,Math.round(h*dpr));
 // Assigning canvas.width/height resets the backing bitmap even when unchanged.
 // Do it only if needed to avoid flicker and unnecessary rendering work.
 if(canvas.width!==pixelW)canvas.width=pixelW;
 if(canvas.height!==pixelH)canvas.height=pixelH;
 const width=w.toFixed(3)+'px',height=h.toFixed(3)+'px';
 if(canvas.style.width!==width)canvas.style.width=width;
 if(canvas.style.height!==height)canvas.style.height=height;
 if(wrap.style.width!==width)wrap.style.width=width;
 if(wrap.style.height!==height)wrap.style.height=height;
 $('zoomLabel').textContent=zoomPercent+'%';$('zoomOut').disabled=zoomPercent<=ZOOM_MIN;$('zoomIn').disabled=zoomPercent>=ZOOM_MAX;
 if(edit)positionEdit();draw();
}
function scheduleViewportLayout(){
 if(viewportFrame!==null)return;
 const frame=typeof window.requestAnimationFrame==='function'?cb=>window.requestAnimationFrame(cb):cb=>setTimeout(cb,16);
 viewportFrame=frame(()=>{
   viewportFrame=null;if(!ready)return;
   // Ignore scrollbar-only and height-only ResizeObserver notifications.
   if(viewportMeasure?.key===viewportMetrics().key){viewportDeferred=false;return}
   if(gesture||pinchMode){viewportDeferred=true;return}
   viewportDeferred=false;layout();
 });
}
function scheduleThumbs(){clearTimeout(thumbTimer);thumbTimer=setTimeout(renderThumbs,130)}
function renderThumbs(){const list=$('thumbnails'),oldScroll=list.scrollTop;list.replaceChildren();state.pages.forEach((p,i)=>{const btn=document.createElement('button');btn.className='thumb'+(state.index===i?' active':'');btn.setAttribute('aria-label','Page '+(i+1));const c=document.createElement('canvas'),s=Math.min(240/p.w,280/p.h);c.width=Math.round(p.w*s);c.height=Math.round(p.h*s);c.style.width=(c.width*.5)+'px';c.style.height=(c.height*.5)+'px';const g=c.getContext('2d');g.scale(s,s);drawPage(g,p);const label=document.createElement('span');label.textContent='Page '+(i+1);const type=document.createElement('span');type.textContent=p.background?'Image/PDF':p.style[0].toUpperCase()+p.style.slice(1);label.append(type);btn.append(c,label);btn.onclick=()=>{switchPage(i);setPagesOpen(false)};list.append(btn)});list.scrollTop=oldScroll}
function updateControls(){const n=state.pages.length,i=state.index,p=page();$('pageCount').textContent=n+(n===1?' page':' pages');$('pageLabel').textContent='Page '+(i+1)+' of '+n;$('prevPage').disabled=i===0;$('nextPage').disabled=i===n-1;$('moveUp').disabled=i===0;$('moveDown').disabled=i===n-1;$('deletePage').disabled=n===1;$('pageDimensions').textContent=(PAPER_NAMES[p.size]||'Custom')+' · '+(p.w/72).toFixed(2).replace(/0+$/,'').replace(/\.$/,'')+' × '+(p.h/72).toFixed(2).replace(/0+$/,'').replace(/\.$/,'')+' in';historyButtons()}
function refreshAll(){layout();renderThumbs();syncInspector();updateControls()}
function switchPage(i){finishEdit();if(i<0||i>=state.pages.length||i===state.index)return;state.index=i;selected=null;tool='select';setTool('select',false);scroll.scrollTop=scroll.scrollLeft=0;refreshAll();scheduleSave()}
function insertPage(p){finishEdit();record();state.pages.splice(state.index+1,0,p);state.index++;selected=null;setTool('select',false);zoomPercent=100;scroll.scrollTop=scroll.scrollLeft=0;refreshAll();scheduleSave()}
const hints={pan:'Drag to scroll around the page.',select:'Select an object to move or resize it.',text:'Tap the page to add an editable text box.',sticky:'Tap the page to place a sticky note.',pen:'Draw freely with your mouse, finger or stylus.',highlight:'Drag across the page to highlight.',line:'Drag from the start to the end of a line.',arrow:'Drag to the arrow tip.',rect:'Drag a rectangle on the page.',ellipse:'Drag to draw a circle or ellipse.',erase:'Tap an added object to remove it.'};
function toolColor(){return tool==='highlight'?defaults.highlight:defaults.color}
function toolWidth(){return tool==='highlight'?defaults.highlightWidth:defaults.width}
function setTool(t,redraw=true){if(!hints[t])return;finishEdit();tool=t;if(t!=='select'){selected=null;cellContextId=null;boardCellSelection=null;}$$('[data-tool]').forEach(b=>{b.classList.toggle('active',b.dataset.tool===t);b.setAttribute('aria-pressed',b.dataset.tool===t)});$('toolHint').textContent=hints[t];canvas.style.touchAction='none';canvas.style.cursor=t==='pan'?'grab':t==='select'?'default':t==='text'?'text':t==='erase'?'not-allowed':'crosshair';if(redraw){syncInspector();draw()}}
function setVal(id,v){const e=$(id);if(document.activeElement!==e)e.value=v}
function syncInspector(){const p=page(),o=object(),isObj=tool==='select'&&o,isPage=(tool==='select'&&!o)||tool==='pan';$('pagePanel').hidden=!isPage;$('objectPanel').hidden=!isObj;$('toolPanel').hidden=tool==='select'||tool==='pan';
  $('inspectorTitle').textContent=isObj?({text:'Text box',sticky:'Sticky note',pen:'Freehand drawing',highlight:'Highlight',rect:'Rectangle',ellipse:'Circle / ellipse',line:'Line',arrow:'Arrow',image:'Image',table:'Table',chart:'Chart'}[o.type]):isPage?'Page setup':'Tool settings';
  $('inspectorSubtitle').textContent=isObj?'Object properties':isPage?'Paper and background':'Current editing tool';
  if(isPage){setVal('paperSize',p.size||'custom');setVal('pageWidth',+(p.w/72).toFixed(2));setVal('pageHeight',+(p.h/72).toFixed(2));setVal('paperColor',p.color);setVal('imageFit',p.fit);$('imageFit').disabled=!p.background;$('removeBackground').disabled=!p.background;$$('[data-paper]').forEach(b=>b.classList.toggle('active',b.dataset.paper===p.style));}
  if(isObj){const structured=['table','chart'].includes(o.type);$('structuredFields').hidden=!structured;if(structured){$('editStructure').textContent=o.type==='table'?'Edit table design':'Edit chart data and design';$('structureSummary').textContent=o.type==='table'?PS.tableDims(o).nr+' rows · '+PS.tableDims(o).nc+' columns':o.data.length+' data points';$('structureInstructions').textContent=o.type==='table'?'Select multiple cells, edit words, or move the table using the toolbar. Open Table Editor for styling.':'Double-click the chart or use the button to edit. Drag to move it.';}$('textFields').hidden=!hasText(o);$('colorField').hidden=o.type==='image';$('strokeField').hidden=!hasStroke(o);$('fillFields').hidden=!isShape(o);$('noteField').hidden=o.type!=='sticky';$('opacityField').hidden=false;
    if(hasText(o)){setVal('objectText',o.text||'');setVal('fontFamily',o.fontFamily||'Arial');setVal('fontSize',o.fontSize||20);setVal('alignment',o.align||'left');for(let k of ['bold','italic','underline','strike']){$(k).classList.toggle('active',!!o[k]);$(k).setAttribute('aria-pressed',!!o[k]);}}
    setVal('objectColor',o.color||'#223b35');setVal('strokeWidth',o.width||3);$('fillEnabled').checked=!!o.fill;setVal('fillColor',o.fillColor||'#fff1a9');setVal('noteColor',o.noteColor||'#fff1a9');setVal('opacity',o.opacity??100);$('opacityValue').textContent=(o.opacity??100)+'%';setVal('objX',Math.round(o.x));setVal('objY',Math.round(o.y));setVal('objW',Math.round(o.w));setVal('objH',Math.round(o.h));setVal('rotation',rotationDegree(o.rotation));
  }else if(!isPage){$('toolTitle').textContent=tool==='highlight'?'Highlighter':tool==='sticky'?'Sticky note':tool[0].toUpperCase()+tool.slice(1);$('toolInstructions').textContent=hints[tool];setVal('toolColor',toolColor());setVal('toolWidth',toolWidth());$('toolWidthField').hidden=['text','sticky','erase'].includes(tool);$('toolFillFields').hidden=!['rect','ellipse'].includes(tool);$('toolFillEnabled').checked=defaults.fill;setVal('toolFillColor',defaults.fillColor)}
  setVal('quickColor',isObj?(o.color||defaults.color):toolColor());setVal('quickWidth',isObj?(o.width||3):toolWidth());$('quickWidth').disabled=!!(isObj&&['table','chart'].includes(o.type));refreshBoardCellTools();
}
function selectObject(o){finishEdit();selected=o?.id||null;setTool('select',false);syncInspector();draw()}
function changeObject(key,value){const o=object();if(!o)return;record();o[key]=value;if(['fontFamily','bold','italic','align'].includes(key))growText(o);changed();if(edit)positionEdit()}
function changeObjectLive(key,read,id){const e=$(id);let before=null;const begin=()=>{if(!before)before=snapshot()};e.addEventListener('focus',begin);e.addEventListener('pointerdown',begin);e.addEventListener('input',()=>{const o=object();if(!o||(key==='rotation'&&(e.value===''||!Number.isFinite(Number(e.value)))))return;begin();o[key]=read(e);if(key==='rotation'&&e.value!==String(o[key]))e.value=String(o[key]);if(key==='text'||key==='fontSize')growText(o);changed({inspector:false});if(id==='opacity')$('opacityValue').textContent=o.opacity+'%';if(id==='objectText'&&edit)edit.el.value=o.text;if(edit)positionEdit()});const end=()=>{if(before){if(JSON.stringify(before)!==JSON.stringify(state))record(before);before=null}if(key==='rotation'&&object())e.value=String(rotationDegree(object().rotation));syncInspector()};e.addEventListener('change',end);e.addEventListener('blur',end)}
const axis=(e)=>num(e.value);
for(const [id,key,read] of [
 ['objectText','text',e=>e.value],['objectColor','color',e=>e.value],['opacity','opacity',e=>clamp(num(e.value,100),5,100)],['strokeWidth','width',e=>clamp(num(e.value,3),1,50)],['fontSize','fontSize',e=>clamp(num(e.value,20),6,144)],['fillColor','fillColor',e=>e.value],['noteColor','noteColor',e=>e.value],['objX','x',axis],['objY','y',axis],['objW','w',e=>Math.max(8,num(e.value,8))],['objH','h',e=>Math.max(8,num(e.value,8))],['rotation','rotation',e=>rotationInput(e.value)]
])changeObjectLive(key,read,id);
$('fontFamily').onchange=e=>changeObject('fontFamily',e.target.value);
$('alignment').onchange=e=>changeObject('align',e.target.value);
$('fillEnabled').onchange=e=>changeObject('fill',e.target.checked);
['bold','italic','underline','strike'].forEach(k=>$(k).onclick=()=>{const o=object();if(o)changeObject(k,!o[k])});
function setDefaultColor(c){if(tool==='highlight')defaults.highlight=c;else defaults.color=c}
function setDefaultWidth(v){if(tool==='highlight')defaults.highlightWidth=v;else defaults.width=v}
$('quickColor').oninput=e=>{const o=object();if(o&&tool==='select'){if(!e.target._before)e.target._before=snapshot();o.color=e.target.value;changed({inspector:false});setVal('objectColor',o.color)}else{setDefaultColor(e.target.value);setVal('toolColor',e.target.value)}};
$('quickColor').onchange=e=>{if(e.target._before){record(e.target._before);e.target._before=null}syncInspector()};
$('quickWidth').onchange=e=>{let v=clamp(num(e.target.value,3),1,50);if(object()&&tool==='select')changeObject('width',v);else{setDefaultWidth(v);syncInspector()}};
$('toolColor').oninput=e=>{setDefaultColor(e.target.value);setVal('quickColor',e.target.value)};$('toolWidth').onchange=e=>{setDefaultWidth(clamp(num(e.target.value,3),1,50));syncInspector()};$('toolFillEnabled').onchange=e=>defaults.fill=e.target.checked;$('toolFillColor').oninput=e=>defaults.fillColor=e.target.value;
function resizePage(w,h,size='custom'){const p=page();const sx=w/p.w,sy=h/p.h;for(const o of p.objects){o.x*=sx;o.y*=sy;o.w*=sx;o.h*=sy;if(hasText(o))o.fontSize=clamp(o.fontSize*Math.min(sx,sy),6,144);if(hasStroke(o))o.width=clamp(o.width*Math.min(sx,sy),1,50)}p.w=w;p.h=h;p.size=size;layout()}
$('paperSize').onchange=e=>{const s=e.target.value;if(SIZES[s])mutate(()=>resizePage(...SIZES[s],s));else{mutate(()=>page().size='custom')}};
$('pageWidth').onchange=e=>mutate(()=>resizePage(clamp(num(e.target.value,8.5),1,30)*72,page().h));$('pageHeight').onchange=e=>mutate(()=>resizePage(page().w,clamp(num(e.target.value,11),1,30)*72));$('rotatePage').onclick=()=>mutate(()=>resizePage(page().h,page().w,page().size));
$$('[data-paper]').forEach(b=>b.onclick=()=>mutate(()=>{page().style=b.dataset.paper;page().background=null}));
$('paperColor').onchange=e=>mutate(()=>page().color=e.target.value);
$('imageFit').onchange=e=>mutate(()=>page().fit=e.target.value);
$('removeBackground').onclick=()=>mutate(()=>page().background=null);
function copyObject(o){const cp=clone(o);cp.id=uid();cp.x+=12;cp.y+=12;return cp}
$('duplicateObject').onclick=()=>{let o=object();if(o)mutate(()=>{const cp=copyObject(o);page().objects.push(cp);selected=cp.id})};
function deleteObject(){const o=object();if(!o)return;mutate(()=>{page().objects=page().objects.filter(x=>x.id!==o.id);selected=null;cellContextId=null;boardCellSelection=null});canvas.focus({preventScroll:true});toast(o.type==='table'?'Table deleted':o.type==='chart'?'Chart deleted':'Object deleted')}
$('deleteObject').onclick=deleteObject;
// Use an actual button, not a hit-tested drawing. Clicking/tapping the X
// cannot start a resize, rotate, draw, or cell-selection gesture.
objectDeleteX.addEventListener('pointerdown',e=>{e.stopPropagation();if(edit)e.preventDefault()});
objectDeleteX.addEventListener('pointerup',e=>e.stopPropagation());
objectDeleteX.addEventListener('dblclick',e=>e.stopPropagation());
objectDeleteX.onclick=e=>{e.stopPropagation();const o=object();if(tool==='select'&&!gesture&&o&&objectDeleteX.dataset.objectId===o.id)deleteObject()};

$('bringFront').onclick=()=>{let o=object();if(o)mutate(()=>{page().objects=page().objects.filter(x=>x!==o);page().objects.push(o)})};
$('sendBack').onclick=()=>{let o=object();if(o)mutate(()=>{page().objects=page().objects.filter(x=>x!==o);page().objects.unshift(o)})};
$('deselect').onclick=()=>{finishEdit();selectObject(null)};
function point(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*page().w/r.width,y:(e.clientY-r.top)*page().h/r.height}}
function hitObject(p){for(let i=page().objects.length-1;i>=0;i--){const o=page().objects[i],q=local(o,p.x,p.y),margin=Math.max(6/viewScale,(o.width||1)/2);if(q.x>=-margin&&q.x<=o.w+margin&&q.y>=-margin&&q.y<=o.h+margin)return o}return null}
function handle(o,p){if(!o)return null;const q=local(o,p.x,p.y),r=mobile()?13/viewScale:9/viewScale;if(Math.hypot(q.x-o.w/2,q.y+24/viewScale)<r)return 'rotate';for(const [id,x,y] of [['nw',0,0],['ne',o.w,0],['sw',0,o.h],['se',o.w,o.h]])if(Math.hypot(q.x-x,q.y-y)<r)return id;return null}
function baseObject(type,x,y,w,h){return{id:uid(),type,x,y,w,h,rotation:0,color:toolColor(),width:toolWidth(),opacity:type==='highlight'?38:100,fill:defaults.fill,fillColor:defaults.fillColor}}
function drawFrom(points,t){let minX=Math.min(...points.map(p=>p.x)),maxX=Math.max(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxY=Math.max(...points.map(p=>p.y));const w=Math.max(4,maxX-minX),h=Math.max(4,maxY-minY);const o=baseObject(t,minX,minY,w,h);if(['pen','highlight','line','arrow'].includes(t))o.points=points.map(p=>[(p.x-minX)/w,(p.y-minY)/h]);return o}
function placeText(type,p){record();const pg=page(),w=Math.min(type==='sticky'?155:210,pg.w-10),h=Math.min(type==='sticky'?104:75,pg.h-10);const o={...baseObject(type,clamp(p.x,0,pg.w-w),clamp(p.y,0,pg.h-h),w,h),text:'',fontSize:type==='sticky'?15:20,fontFamily:'Arial',align:'left',noteColor:'#fff1a9'};pg.objects.push(o);selected=o.id;setTool('select',false);changed();beginEdit(o)}
function growText(o){if(!hasText(o))return;const pad=o.type==='sticky'?12:4;ctx.save();ctx.font=font(o);const count=linesOf(ctx,o.text,Math.max(1,o.w-pad*2)).length;ctx.restore();const desired=count*(o.fontSize||20)*1.28+pad*2+4;o.h=Math.min(Math.max(o.h,desired),Math.max(o.h,page().h-o.y))}
function positionEdit(){if(!edit)return;const o=object();if(!o)return;if(edit.cell){positionCellEdit(o,edit.el,edit.cell);return}const el=edit.el,pad=o.type==='sticky'?12:4;Object.assign(el.style,{left:o.x*viewScale+'px',top:o.y*viewScale+'px',width:o.w*viewScale+'px',height:o.h*viewScale+'px',fontFamily:o.fontFamily,fontSize:Math.max(12,o.fontSize*viewScale)+'px',fontWeight:o.bold?'bold':'normal',fontStyle:o.italic?'italic':'normal',textAlign:o.align,color:o.color,padding:pad*viewScale+'px',background:o.type==='sticky'?o.noteColor:'#ffffffed',transform:'rotate('+(o.rotation||0)+'deg)'})}
function beginEdit(o){if(!o||!hasText(o))return;finishEdit();selected=o.id;tool='select';const el=document.createElement('textarea');el.value=o.text||'';el.setAttribute('aria-label','Edit '+(o.type==='sticky'?'sticky note':'text box'));el.placeholder='Type here…';const before=snapshot();edit={el,before};wrap.append(el);positionEdit();el.addEventListener('input',()=>{const current=object();if(current){current.text=el.value;growText(current);positionEdit();setVal('objH',Math.round(current.h));setVal('objectText',el.value);draw();scheduleSave()}});el.addEventListener('keydown',e=>{if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){e.preventDefault();finishEdit();draw();canvas.focus()}});el.addEventListener('blur',()=>finishEdit());draw();el.focus();el.setSelectionRange(el.value.length,el.value.length)}
function finishEdit(commit=true){if(!edit)return;const {el,before}=edit;edit=null;el.remove();if(commit){if(JSON.stringify(before)!==JSON.stringify(state))record(before);changed()}else draw()}
$('editText').onclick=()=>{if(mobile())$('inspector').classList.remove('open');beginEdit(object())};
canvas.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;if(gesture)return;e.preventDefault();finishEdit();canvas.focus({preventScroll:true});const p=point(e);
 // Touch taps wait for release so the first finger of a pinch cannot add
 // a text box or erase an object before the second finger arrives.
 if(e.pointerType==='touch'&&['text','sticky','erase'].includes(tool)){
   gesture={kind:'tap',id:e.pointerId,tool,start:p,cx:e.clientX,cy:e.clientY,moved:false};
   canvas.setPointerCapture(e.pointerId);return;
 }
 if(tool==='text'||tool==='sticky'){placeText(tool,p);return}
 if(tool==='pan'){gesture={kind:'pan',id:e.pointerId,cx:e.clientX,cy:e.clientY,sx:scroll.scrollLeft,sy:scroll.scrollTop};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';return}
 if(tool==='erase'){const o=hitObject(p);if(o){record();page().objects=page().objects.filter(x=>x.id!==o.id);selected=null;changed()}return}
 if(tool==='select'){let o=object(),h=handle(o,p);if(h&&o){gesture={kind:h,original:clone(o),before:snapshot(),start:p,id:e.pointerId}}else{const hit=hitObject(p);selectObject(hit);if(hit){const cell=hit.type==='table'?PS.tableCellAt(hit,p):null;if(cell&&boardCellMode==='select'){const initial=new Set(boardCellSelection.picked),key=PS.cellKey(cell.r,cell.c);if(initial.has(key))boardCellSelection.picked.delete(key);else boardCellSelection.picked.add(key);boardCellSelection.anchor=cell;PS.setLastCell(hit,cell);gesture={kind:'cell-select',id:e.pointerId,startCell:cell,endCell:cell,initialPicked:initial,objId:hit.id};refreshBoardCellTools()}else gesture={kind:'move',original:clone(hit),before:snapshot(),start:p,id:e.pointerId,editCell:cell&&boardCellMode==='edit'?cell:null,moved:false}}else if(e.pointerType==='touch')gesture={kind:'pan',id:e.pointerId,cx:e.clientX,cy:e.clientY,sx:scroll.scrollLeft,sy:scroll.scrollTop}}}
 else{gesture={kind:'draw',start:p,points:[p],before:snapshot(),id:e.pointerId};draft=drawFrom([p],tool)}
 if(gesture)canvas.setPointerCapture(e.pointerId);draw();
});
canvas.addEventListener('pointermove',e=>{const p=point(e);if(!gesture){if(tool==='select'){const o=object(),h=handle(o,p);canvas.style.cursor=h==='rotate'?'grab':h==='nw'||h==='se'?'nwse-resize':h?'nesw-resize':hitObject(p)?'move':'default'}return}if(gesture.id!==e.pointerId)return;
 const g=gesture;if(g.kind==='tap'){if(Math.hypot(e.clientX-g.cx,e.clientY-g.cy)>9)g.moved=true;return}if(g.kind==='cell-select'){const o=object();if(!o||o.id!==g.objId)return;const d=PS.tableDims(o),q=local(o,p.x,p.y),cell={r:clamp(Math.floor(q.y/o.h*d.nr),0,d.nr-1),c:clamp(Math.floor(q.x/o.w*d.nc),0,d.nc-1)};if(cell.r!==g.endCell.r||cell.c!==g.endCell.c){g.endCell=cell;boardCellSelection.picked=PS.addCellRange(g.initialPicked,g.startCell,cell);refreshBoardCellTools();draw()}return}if(g.kind==='pan'){scroll.scrollLeft=g.sx+g.cx-e.clientX;scroll.scrollTop=g.sy+g.cy-e.clientY;return}
 if(g.kind==='draw'){if(tool==='pen'||tool==='highlight'){const last=g.points[g.points.length-1];if(Math.hypot(p.x-last.x,p.y-last.y)>.6)g.points.push(p);if(g.points.length>5000)g.points=g.points.filter((_,i)=>i%2===0)}else g.points=[g.start,p];draft=drawFrom(g.points,tool)}
 else{const o=object(),a=g.original;if(!o)return;if(g.kind==='move'){if(g.editCell&&!g.moved&&Math.hypot(p.x-g.start.x,p.y-g.start.y)<4/viewScale)return;g.moved=true;o.x=a.x+p.x-g.start.x;o.y=a.y+p.y-g.start.y}
 else if(g.kind==='rotate'){let center={x:a.x+a.w/2,y:a.y+a.h/2};const initial=Math.atan2(g.start.y-center.y,g.start.x-center.x),next=Math.atan2(p.y-center.y,p.x-center.x);o.rotation=rotationDegree((a.rotation||0)+(next-initial)*180/Math.PI);setVal('rotation',rotationDegree(o.rotation))}
 else{const q=local(a,p.x,p.y),start=local(a,g.start.x,g.start.y),dx=q.x-start.x,dy=q.y-start.y;let l=0,t=0,r=a.w,b=a.h;if(g.kind.includes('w'))l=Math.min(a.w-8,dx);else r=Math.max(8,a.w+dx);if(g.kind.includes('n'))t=Math.min(a.h-8,dy);else b=Math.max(8,a.h+dy);const mid=transform(a,(l+r)/2,(t+b)/2);o.w=r-l;o.h=b-t;o.x=mid.x-o.w/2;o.y=mid.y-o.h/2}
 }draw()
});
function endPointer(e,cancel=false){if(!gesture||gesture.id!==e.pointerId)return;const g=gesture;gesture=null;if(viewportDeferred)scheduleViewportLayout();if(g.kind==='tap'){
 if(!cancel&&!g.moved&&tool===g.tool){
  if(tool==='erase'){const o=hitObject(g.start);if(o){record();page().objects=page().objects.filter(x=>x.id!==o.id);selected=null;changed()}}
  else placeText(g.tool,g.start);
 }return;
 }if(g.kind==='cell-select'){if(cancel&&boardCellSelection)boardCellSelection.picked=g.initialPicked;refreshBoardCellTools();draw();return}if(g.kind==='pan'){canvas.style.cursor=tool==='pan'?'grab':'default';draw();return}if(cancel){state=g.before;draft=null;changed();return}if(g.kind==='move'&&g.editCell&&!g.moved){beginCellEdit(object(),g.editCell);return}if(g.kind==='draw'){if(draft){const moved=g.points.length>1;if(moved||['pen','highlight'].includes(tool)){record(g.before);page().objects.push(draft);draft=null;changed();}else{draft=null;draw()}}}else if(JSON.stringify(g.before)!==JSON.stringify(state)){record(g.before);changed()}else draw()}
canvas.addEventListener('pointerup',e=>endPointer(e));canvas.addEventListener('pointercancel',e=>endPointer(e,true));canvas.addEventListener('dblclick',e=>{if(tool==='select'){const o=hitObject(point(e));if(hasText(o)){selectObject(o);beginEdit(o)}else if(o?.type==='chart'){selectObject(o);openStructureDesigner('chart',o)}else if(o?.type==='table'&&PS.tableCellAt(o,point(e))){selectObject(o);beginCellEdit(o,PS.tableCellAt(o,point(e)))}}});
function findStructureSpace(p,w,h,preferredY){
  const xmax=Math.max(0,p.w-w),ymax=Math.max(0,p.h-h),pref=clamp(preferredY,0,ymax),center=xmax/2;
  const xs=[center,clamp(12,0,xmax),clamp(xmax-12,0,xmax)],ys=[pref,...p.objects.map(o=>clamp(o.y+o.h+12,0,ymax)),clamp(12,0,ymax),ymax];
  for(let y=pref;y<=ymax;y+=Math.max(18,h*.4))ys.push(y);
  const sorted=[...new Set(ys)].sort((a,b)=>Math.abs(a-pref)-Math.abs(b-pref));
  for(const y of sorted)for(const x of xs)if(!p.objects.some(o=>x<o.x+o.w+8&&x+w+8>o.x&&y<o.y+o.h+8&&y+h+8>o.y))return{x,y};
  return{x:center,y:pref}
}
function makeStructureBase(type,w,h){
  const p=page(),ratio=Math.min(type==='table'?.77:.68,(p.w-16)/w,(p.h-16)/h);w=Math.max(8,w*ratio);h=Math.max(8,h*ratio);
  const pos=findStructureSpace(p,w,h,p.h*.18);return baseObject(type,pos.x,pos.y,w,h)
}
function addStructured(o){
  finishEdit();PS.normalizeObject(o);const p=page(),pos=findStructureSpace(p,o.w,o.h,o.y);o.x=pos.x;o.y=pos.y;o.id=uid();record();p.objects.push(o);selectObject(o);changed();toast((o.type==='table'?'Table':'Chart')+' added.')
}
function openStructureDesigner(type,o=null){finishEdit();if(mobile())$('inspector').classList.remove('open');if(type==='table')PS.editTable(o);else PS.editChart(o)}
function activeBoardCells(){const o=object();return o?.type==='table'&&boardCellSelection?.id===o.id?boardCellSelection.picked:null}
function resetCellSelection(mode=true){const o=object();cellContextId=o?.type==='table'?o.id:null;boardCellMode=mode?'select':'edit';boardCellSelection=cellContextId?{id:cellContextId,picked:new Set(),anchor:{r:0,c:0}}:null;}
function refreshBoardCellTools(){
 const o=tool==='select'?object():null,table=o?.type==='table';
 if(table&&cellContextId!==o.id){boardCellCopyKind='cells';resetCellSelection(true)}
 if(!table){cellContextId=null;boardCellSelection=null;boardCellMode='select'}
 $('tableContext').hidden=!table;$('chartContext').hidden=o?.type!=='chart';
 if(!table)return;
 const count=activeBoardCells()?.size||0;
 for(const [id,mode] of [['selectCellsMode','select'],['editCellsMode','edit'],['moveTableMode','move']]){$(id).classList.toggle('active',boardCellMode===mode);$(id).setAttribute('aria-pressed',String(boardCellMode===mode))}
 $('boardCellCount').textContent=count+' selected';$('clearCellSelection').disabled=!count;
 $('copyCellWords').disabled=!count&&!edit?.cell;$('copySelectedCells').disabled=!count&&!edit?.cell;
 $('deleteCellWordsBtn').disabled=!count&&!edit?.cell;$('deleteSelectedCellsBtn').disabled=!count&&!edit?.cell;
 $('pasteTableBtn').disabled=!PS.clipboardTable();$('mobileCellNav').hidden=!edit?.cell;
 $('toolHint').textContent=boardCellMode==='select'?'Tap or drag to select cells. Backspace / Delete removes selected cells.':boardCellMode==='edit'?'Tap a cell to edit words.':'Drag the table to move it.';
}
function setBoardCellMode(mode){finishEdit();resetCellSelection(mode==='select');boardCellMode=mode;refreshBoardCellTools();draw()}
function positionCellEdit(o,el,cell){
  ctx.save();let a=PS.cellLayout(ctx,o,cell.r,cell.c);ctx.restore();const center=transform(o,a.x+a.w/2,a.y+a.h/2);
  Object.assign(el.style,{left:(center.x-a.w/2)*viewScale+'px',top:(center.y-a.h/2)*viewScale+'px',width:a.w*viewScale+'px',height:a.h*viewScale+'px',fontFamily:a.font,fontSize:Math.max(mobile()?16:8,a.size*viewScale)+'px',fontWeight:a.bold?'bold':'normal',fontStyle:a.italic?'italic':'normal',textDecoration:[a.underline?'underline':'',a.strike?'line-through':''].filter(Boolean).join(' '),textAlign:a.align,color:a.color,padding:a.pad*viewScale+'px',background:a.fill,transform:'rotate('+(o.rotation||0)+'deg)'})
}
function navigateCell(delta,vertical=false){const o=object(),cell=edit?.cell;if(!cell||!o)return;const {nr,nc}=PS.tableDims(o),index=cell.r*nc+cell.c+delta*(vertical?nc:1);finishEdit();if(index>=0&&index<nr*nc)beginCellEdit(o,{r:Math.floor(index/nc),c:index%nc});else canvas.focus()}
function beginCellEdit(o,cell){
  if(!o||o.type!=='table'||!cell)return;finishEdit();selected=o.id;tool='select';resetCellSelection(false);PS.setLastCell(o,cell);
  const el=document.createElement('textarea');el.className='cell-inline-editor';el.value=o.rows[cell.r][cell.c]||'';el.maxLength=5000;el.setAttribute('aria-label','Edit table row '+(cell.r+1)+' column '+(cell.c+1));const before=snapshot();edit={el,before,cell:{...cell}};wrap.append(el);positionEdit();refreshBoardCellTools();
  el.addEventListener('input',()=>{const cur=object();if(cur?.type==='table'){PS.updateCell(cur,cell.r,cell.c,el.value,el);if(el.value!==cur.rows[cell.r][cell.c])el.value=cur.rows[cell.r][cell.c];draw();scheduleSave()}});
  el.addEventListener('paste',e=>{const cur=object(),rich=PS.richClipboard(e.clipboardData),matrix=PS.pastedMatrix(e.clipboardData);if(!cur)return;let block=rich?.kind==='cells'?rich.value:rich?.kind==='object'&&rich.value.type==='table'?PS.cellBlockFromTable(PS.normalizeObject(clone(rich.value))):null;if(block||matrix){e.preventDefault();e.stopPropagation();if(block)PS.pasteRichCellsAt(cur,cell.r,cell.c,block);else PS.pasteCellsAt(cur,cell.r,cell.c,matrix);el.value=cur.rows[cell.r][cell.c];positionEdit();draw();scheduleSave()}});
  el.addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();navigateCell(e.shiftKey?-1:1);return}if(e.key==='Escape'||(e.key==='Enter'&&(e.ctrlKey||e.metaKey))){e.preventDefault();finishEdit();canvas.focus()}else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();navigateCell(1,true)}});
  el.addEventListener('blur',()=>finishEdit());draw();el.focus();el.setSelectionRange(el.value.length,el.value.length)
}
function selectedCellKeys(){const picked=activeBoardCells();if(picked?.size)return picked;if(edit?.cell)return new Set([PS.cellKey(edit.cell.r,edit.cell.c)]);return new Set()}
function deleteSelectedTableCells(wordsOnly=false){
 const o=object(),keys=new Set(selectedCellKeys());if(o?.type!=='table'||!keys.size)return false;
 finishEdit();
 let result;record();
 if(wordsOnly){const count=PS.clearCellWords(o,keys);result={count,empty:false};}
 else result=PS.deleteTableCells(o,keys);
 if(result.empty){page().objects=page().objects.filter(x=>x.id!==o.id);selected=null;cellContextId=null;boardCellSelection=null;}
 else if(!wordsOnly){resetCellSelection(true);PS.setLastCell(o,{r:0,c:0});}
 changed();canvas.focus({preventScroll:true});
 toast(result.empty?'Table deleted':wordsOnly?'Selected words deleted':result.count+' cell'+(result.count===1?'':'s')+' deleted');
 return true;
}
function deleteCurrentSelection(){
 const o=object();if(tool!=='select'||!o)return false;
 if(o.type==='table'&&activeBoardCells()?.size)return deleteSelectedTableCells();
 deleteObject();return true;
}
function copySelection(kind=boardCellCopyKind){const o=object();if(!o)return null;const keys=selectedCellKeys();return o.type==='table'&&keys.size?PS.copyCellsOrWords(o,keys,kind,edit?.el):PS.rememberObject(o)}
function anchorCell(o){const picks=activeBoardCells();if(picks?.size){const pts=[...picks].map(k=>k.split(':').map(Number));return{r:Math.min(...pts.map(p=>p[0])),c:Math.min(...pts.map(p=>p[1]))}}const last=PS.getLastCell();return edit?.cell||(last?.id===o.id?last:{r:0,c:0})}
function pasteIntoTable(payload,matrix=null){
 const o=object();if(o?.type!=='table')return false;const cell=anchorCell(o),d=PS.tableDims(o),r=clamp(cell.r,0,d.nr-1),c=clamp(cell.c,0,d.nc-1);let block=null;
 if(payload?.kind==='cells')block=payload.value;else if(payload?.kind==='object'&&payload.value.type==='table')block=PS.cellBlockFromTable(PS.normalizeObject(clone(payload.value)));
 else if(payload?.kind==='words')matrix=[[payload.value]];
 if(!block&&!matrix)return false;
 finishEdit();record();if(block)PS.pasteRichCellsAt(o,r,c,block);else PS.pasteCellsAt(o,r,c,matrix);
 PS.setLastCell(o,{r,c});changed();toast(block?'Cells pasted with formatting':'Words pasted');return true
}
function pastePayload(payload){
 if(!payload)return false;
 if(payload.kind==='object'){if(!validObject(payload.value))return false;finishEdit();const o=PS.normalizeObject(copyObject(payload.value));const p=page();o.x=clamp(o.x,0,Math.max(0,p.w-o.w));o.y=clamp(o.y,0,Math.max(0,p.h-o.h));record();p.objects.push(o);selectObject(o);changed();toast('Object pasted');return true}
 if(object()?.type==='table')return pasteIntoTable(payload);
 if(payload.kind==='cells'){const o=PS.tableDefaults({...makeStructureBase('table',380,130),rows:[['']],hasHeader:false});if(!PS.pasteRichCellsAt(o,0,0,payload.value))return false;addStructured(o);return true}
 if(payload.kind==='words'&&payload.value){finishEdit();const p=page(),o={...baseObject('text',Math.max(0,p.w*.15),Math.max(0,p.h*.15),Math.min(240,p.w*.7),75),text:payload.value,fontSize:16,fontFamily:'Arial',align:'left'};growText(o);record();p.objects.push(o);selectObject(o);changed();return true}
 return false
}
$('addTable').onclick=()=>openStructureDesigner('table');$('addChart').onclick=()=>openStructureDesigner('chart');
$('editStructure').onclick=()=>{const o=object();if(o&&['table','chart'].includes(o.type))openStructureDesigner(o.type,o)};
$('tableDesign').onclick=() => openStructureDesigner('table',object());$('chartDesign').onclick=()=>openStructureDesigner('chart',object());
$('selectCellsMode').onclick=()=>setBoardCellMode('select');$('editCellsMode').onclick=()=>setBoardCellMode('edit');$('moveTableMode').onclick=()=>setBoardCellMode('move');
$('clearCellSelection').onclick=()=>{if(boardCellSelection)boardCellSelection.picked.clear();refreshBoardCellTools();draw()};
$('deleteCellWordsBtn').onclick=()=>deleteSelectedTableCells(true);
$('deleteSelectedCellsBtn').onclick=()=>deleteSelectedTableCells();
$('deleteTableBtn').onclick=()=>{if(object()?.type==='table')deleteObject()};
$('deleteChartBtn').onclick=()=>{if(object()?.type==='chart')deleteObject()};
$('copyCellWords').onclick=()=>{boardCellCopyKind='words';PS.writeClipboardButton(copySelection('words'))};
$('copySelectedCells').onclick=()=>{boardCellCopyKind='cells';PS.writeClipboardButton(copySelection('cells'))};
$('copyTableBtn').onclick=$('copyChartBtn').onclick=()=>{if(object())PS.writeClipboardButton(PS.rememberObject(object()))};
$('pasteObjectBtn').onclick=async()=>{const payload=PS.getLatest();if(payload&&pastePayload(payload))return;try{const text=await navigator.clipboard.readText();if(text)pastePayload({kind:'words',value:text});else toast('Copy an object, cell, or text first.')}catch{toast('Copy an object, cell, or text first.')}};
$('pasteTableBtn').onclick=()=>{const table=PS.clipboardTable();if(table)pastePayload({kind:'object',value:table})};
$('pasteCellsBtn').onclick=async()=>{const o=object();if(o?.type!=='table')return;const payload=PS.getLatest();if(payload&&pasteIntoTable(payload))return;try{const text=await navigator.clipboard.readText();if(object()?.id!==o.id)return;if(text)pasteIntoTable(null,text.includes('\t')?text.split(/\r?\n/).map(s=>s.split('\t')):[[text]]);else toast('Copy cells or words first.')}catch{toast('Copy cells or words first, or use your Paste shortcut.')}};
$('cellPrev').onclick=()=>navigateCell(-1);$('cellNext').onclick=()=>navigateCell(1);$('cellDone').onclick=()=>{finishEdit();canvas.focus()};
for(const id of ['cellPrev','cellNext','cellDone','copyCellWords','copySelectedCells','pasteCellsBtn','deleteCellWordsBtn','deleteSelectedCellsBtn','deleteTableBtn'])$(id).addEventListener('pointerdown',e=>{if(edit?.cell)e.preventDefault()});
function showImagePicker(mode){imageMode=mode;$('imageInput').value='';$('imageInput').click()}
$('pageImage').onclick=()=>showImagePicker('background');$('imageNewPage').onclick=()=>showImagePicker('new');$('objectImage').onclick=()=>showImagePicker('object');
function fileData(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(file)})}
async function loadPicture(file,mode){if(!file)return;try{busy('Opening image…');let src=await fileData(file),im=new Image();await new Promise((res,rej)=>{im.onload=res;im.onerror=()=>rej(new Error('Unsupported image format'));im.src=src});if(im.naturalWidth*im.naturalHeight>16000000||Math.max(im.naturalWidth,im.naturalHeight)>4200){const s=Math.min(4200/Math.max(im.naturalWidth,im.naturalHeight),Math.sqrt(16000000/(im.naturalWidth*im.naturalHeight)));let c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.naturalWidth*s));c.height=Math.max(1,Math.round(im.naturalHeight*s));c.getContext('2d').drawImage(im,0,0,c.width,c.height);src=c.toDataURL('image/png')}
 if(mode==='new'){const p=mkPage();const aspect=im.naturalWidth/im.naturalHeight;if(aspect>1){p.w=792;p.h=Math.max(72,792/aspect)}else{p.h=792;p.w=Math.max(72,792*aspect)}p.size='custom';p.background=src;p.fit='contain';insertPage(p)}
 else if(mode==='background'){mutate(()=>{page().background=src;page().fit='contain';});}
 else{finishEdit();record();const p=page(),s=Math.min(p.w*.6/im.naturalWidth,p.h*.6/im.naturalHeight,1),w=Math.max(8,im.naturalWidth*s),h=Math.max(8,im.naturalHeight*s);const o={...baseObject('image',(p.w-w)/2,(p.h-h)/2,w,h),src};p.objects.push(o);selectObject(o);changed()}
 await waitImages(page());draw();toast('Image added');
 }catch(e){console.error(e);toast(e.message||'Could not open the image.')}finally{clearBusy()}}
$('imageInput').onchange=e=>loadPicture(e.target.files[0],imageMode);
let pdfImportMode='tabs';
function pickPdf(mode){pdfImportMode=mode;$('pdfInput').value='';$('pdfInput').click()}
$('importPdf').onclick=()=>pickPdf('tabs');
$('importIntoCurrent').onclick=()=>{$('moreMenu').hidden=true;pickPdf('insert')};
function isPristineDocument(doc){const p=doc.pages[0];return doc.pages.length===1&&!p.objects.length&&!p.background&&p.style==='blank'&&p.color==='#ffffff'&&p.size==='letter'&&p.w===612&&p.h===792&&/^Untitled document(?: \d+)?$/.test(doc.name.trim())}
function pdfDocument(name,pages){return {version:1,name:name.replace(/\.pdf$/i,'')||'Imported PDF',index:0,pages:pages.map(p=>({...mkPage(),w:p.w,h:p.h,size:'custom',background:p.src,fit:'stretch'}))}}
function openImportedDocuments(imported,mode){
  if(!imported.length)return;
  if(mode==='insert'){
    const pages=imported.flatMap(doc=>doc.pages);record();if(isPristineDocument(state)){state.pages=pages;state.index=0;state.name=imported[0].name}else{state.pages.splice(state.index+1,0,...pages);state.index++}
    selected=null;setTool('select',false);zoomPercent=100;$('docName').value=state.name;refreshAll();renderDocumentTabs(true);scheduleSave();return;
  }
  // The pristine placeholder can become the first PDF; existing edited or named
  // documents stay open. Additional PDFs always get their own independent tabs.
  if(isPristineDocument(state)){
    const first=imported[0],d=activeEntry();record();state=first;d.state=state;selected=null;zoomPercent=100;setTool('select',false);$('docName').value=state.name;refreshAll();renderDocumentTabs(true);scheduleSave();
    imported=imported.slice(1)
  }
  for(const doc of imported)addDocument(doc,false);
  if(imported.length)activateDocument(documents[documents.length-1].id);
}
$('pdfInput').onchange=async e=>{
  const files=Array.from(e.target.files);if(!files.length)return;const mode=pdfImportMode;finishEdit();busy('Importing PDF…');const imported=[],failed=[];
  try{
    for(const file of files){try{const pages=await PaperworkPDF.importPdf(file,(i,total)=>$('busyDetail').textContent=file.name+' · page '+i+' of '+total);if(!pages.length)throw Error('No pages found');imported.push(pdfDocument(file.name,pages))}catch(err){console.error(err);failed.push(file.name+': '+(err.message||'Unknown error'))}}
    if(!imported.length)throw Error(failed[0]||'No pages found');
    const count=imported.reduce((n,d)=>n+d.pages.length,0);openImportedDocuments(imported,mode);await waitImages(page());scheduleSave();
    toast(mode==='insert'?'Inserted '+count+' PDF page'+(count===1?'':'s'):'Opened '+imported.length+' PDF document'+(imported.length===1?'':'s'));
    if(failed.length)setTimeout(()=>toast('Could not import '+failed.length+' file'+(failed.length===1?'':'s')+': '+failed[0]),3400)
  }catch(e){console.error(e);toast('PDF could not be imported: '+(e.message||'Unknown error'))}finally{clearBusy()}
};
function pageFromSetup(source,sizeChoice,styleChoice,landscape){
  const p=mkPage(sizeChoice==='same'?(source.size||'custom'):sizeChoice,styleChoice==='same'?source.style:styleChoice,landscape);
  if(sizeChoice==='same'){
    const short=Math.min(source.w,source.h),long=Math.max(source.w,source.h);
    p.w=landscape?long:short;p.h=landscape?short:long;p.size=source.size||'custom';
  }
  if(styleChoice==='same'){
    p.style=source.style;p.color=source.color||'#ffffff';p.background=source.background||null;p.fit=source.fit||'contain';
  }
  return p;
}
$('newPaper').onchange=()=>{$('samePageHint').hidden=$('newPaper').value!=='same'};
$('addPage').onclick=()=>{
  const source=page();$('addDialog').returnValue='';$('newSize').value='same';$('newPaper').value='same';$('newLandscape').checked=source.w>source.h;
  $('samePageHint').hidden=false;
  $('samePageHint').textContent=source.background?'Keeps the current image/PDF background, color and style without copying added text, drawings or notes.':'Keeps the current paper color and style, without copying added text, drawings or notes.';
  $('addDialog').showModal()
};
$('addDialog').addEventListener('close',()=>{let result=$('addDialog').returnValue;if(result==='add'){insertPage(pageFromSetup(page(),$('newSize').value,$('newPaper').value,$('newLandscape').checked));setPagesOpen(false)}else if(result==='image')showImagePicker('new')});
$('copyPage').onclick=()=>{const cp=clone(page());cp.id=uid();cp.objects.forEach(o=>o.id=uid());insertPage(cp);toast('Page duplicated')};
$('deletePage').onclick=()=>{if(state.pages.length<2)return;if(!confirm('Delete page '+(state.index+1)+'? You can undo this.'))return;finishEdit();record();state.pages.splice(state.index,1);state.index=Math.min(state.index,state.pages.length-1);selected=null;setTool('select',false);refreshAll();scheduleSave()};
function movePage(dir){let i=state.index,j=i+dir;if(j<0||j>=state.pages.length)return;finishEdit();record();[state.pages[i],state.pages[j]]=[state.pages[j],state.pages[i]];state.index=j;refreshAll();scheduleSave()}
$('moveUp').onclick=()=>movePage(-1);$('moveDown').onclick=()=>movePage(1);$('prevPage').onclick=()=>switchPage(state.index-1);$('nextPage').onclick=()=>switchPage(state.index+1);
function changeZoom(percent){
 if(gesture||pinchMode)return;
 flushGestureZoom();trackpadTarget=null;zoomPercent=normalizeZoom(percent);layout();scheduleViewSave()
}
$('zoomIn').onclick=()=>changeZoom(zoomPercent+ZOOM_STEP);
$('zoomOut').onclick=()=>changeZoom(zoomPercent-ZOOM_STEP);
$('fit').onclick=()=>{changeZoom(100);scroll.scrollLeft=0};

// PDF-only zoom: keep the page point between the fingers under their
// midpoint, rather than scaling the whole website or moving the toolbar.
const touchPoints=new Map();
let pinchMode=false,pinch=null,touchSelection=null,marginPan=null,ignoreClickUntil=0;
let zoomFrame=0,pendingZoom=null,trackpadTarget=null,safariPinch=null;
function pageAnchor(x,y){
 const r=canvas.getBoundingClientRect();
 return {u:(x-r.left)/Math.max(1,r.width),v:(y-r.top)/Math.max(1,r.height),doc:activeId,page:page().id};
}
function applyGestureZoom(z){
 if(!z||!ready||z.anchor.doc!==activeId||z.anchor.page!==page().id)return;
 const next=normalizeZoom(z.percent);
 if(next!==zoomPercent){zoomPercent=next;layout()}
 const r=canvas.getBoundingClientRect();
 scroll.scrollLeft+=r.left+r.width*z.anchor.u-z.x;
 scroll.scrollTop+=r.top+r.height*z.anchor.v-z.y;
 scheduleViewSave();
}
function queueGestureZoom(percent,x,y,anchor){
 pendingZoom={percent,x,y,anchor};
 if(!zoomFrame)zoomFrame=requestAnimationFrame(()=>{
  zoomFrame=0;const z=pendingZoom;pendingZoom=null;applyGestureZoom(z);
 });
}
function flushGestureZoom(){
 if(zoomFrame)cancelAnimationFrame(zoomFrame);
 zoomFrame=0;const z=pendingZoom;pendingZoom=null;applyGestureZoom(z);
}
function dropGestureZoom(){
 if(zoomFrame)cancelAnimationFrame(zoomFrame);
 zoomFrame=0;pendingZoom=null;trackpadTarget=null;safariPinch=null;
}
function captureTouch(id){try{scroll.setPointerCapture(id)}catch{}}
function stopTouchEdit(){
 // A partially moved object, draft stroke or cell selection belongs to the
 // interrupted one-finger action, not the two-finger zoom.
 const g=gesture;gesture=null;draft=null;marginPan=null;
 if(g?.before&&g.kind!=='draw'){
  state=g.before;scheduleSave();
 }
 if(touchSelection&&!edit&&touchSelection.doc===activeId&&touchSelection.page===page().id){
  selected=touchSelection.selected;cellContextId=touchSelection.cellContextId;
  boardCellSelection=touchSelection.cells;boardCellMode=touchSelection.mode;
  boardCellCopyKind=touchSelection.copyKind;
 }
 canvas.style.cursor=tool==='pan'?'grab':tool==='select'?'default':tool==='text'?'text':tool==='erase'?'not-allowed':'crosshair';
 syncInspector();draw();
}
function pinchPair(ids){
 const a=touchPoints.get(ids[0]),b=touchPoints.get(ids[1]);
 if(!a||!b)return null;
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
function beginPinch(){
 flushGestureZoom();trackpadTarget=null;
 const ids=Array.from(touchPoints.keys()).slice(0,2),p=pinchPair(ids);
 if(p)pinch={ids,distance:Math.max(8,p.distance),percent:zoomPercent,anchor:pageAnchor(p.x,p.y)};
}
function consumeTouch(e){if(e.cancelable)e.preventDefault();e.stopPropagation()}
scroll.addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch'){if(!pinchMode)ignoreClickUntil=0;return}
 if(!ready)return;
 if(!touchPoints.size){
  ignoreClickUntil=0;flushGestureZoom();trackpadTarget=null;
  touchSelection={doc:activeId,page:page().id,selected,cellContextId,cells:boardCellSelection?clone(boardCellSelection):null,mode:boardCellMode,copyKind:boardCellCopyKind};
 }
 touchPoints.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(touchPoints.size>=2||pinchMode){
  if(!pinchMode){
   pinchMode=true;stopTouchEdit();beginPinch();
   for(const id of touchPoints.keys())captureTouch(id);
  }else{
   captureTouch(e.pointerId);if(!pinch&&touchPoints.size>=2)beginPinch();
  }
  consumeTouch(e);return;
 }
 // The page canvas already handles single-finger editing and pan. In the
 // surrounding workspace, keep single-finger scrolling working too.
 if(e.target===scroll||e.target===wrap){
  marginPan={id:e.pointerId,x:e.clientX,y:e.clientY,left:scroll.scrollLeft,top:scroll.scrollTop};
  captureTouch(e.pointerId);if(e.cancelable)e.preventDefault();
 }
},{capture:true});
scroll.addEventListener('pointermove',e=>{
 if(!touchPoints.has(e.pointerId))return;
 touchPoints.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(pinchMode){
  if(pinch){const p=pinchPair(pinch.ids);if(p)queueGestureZoom(pinch.percent*p.distance/pinch.distance,p.x,p.y,pinch.anchor)}
  consumeTouch(e);return;
 }
 if(marginPan?.id===e.pointerId){
  scroll.scrollLeft=marginPan.left+marginPan.x-e.clientX;
  scroll.scrollTop=marginPan.top+marginPan.y-e.clientY;
  consumeTouch(e);
 }
},{capture:true});
function endTouch(e){
 if(!touchPoints.has(e.pointerId))return;
 if(pinchMode){
  flushGestureZoom();touchPoints.delete(e.pointerId);
  // If a third finger remains, establish a new pair without a zoom jump.
  if(pinch?.ids.includes(e.pointerId)){pinch=null;if(touchPoints.size>=2)beginPinch()}
  if(!touchPoints.size){
   pinchMode=false;pinch=null;touchSelection=null;ignoreClickUntil=performance.now()+450;
   scheduleViewSave();if(viewportDeferred)scheduleViewportLayout();
  }
  consumeTouch(e);return;
 }
 touchPoints.delete(e.pointerId);touchSelection=null;
 if(marginPan?.id===e.pointerId){marginPan=null;scheduleViewSave();consumeTouch(e)}
}
scroll.addEventListener('pointerup',endTouch,true);
scroll.addEventListener('pointercancel',endTouch,true);
// Also clean up uncaptured touches that finish outside the viewport.
window.addEventListener('pointerup',endTouch);
window.addEventListener('pointercancel',endTouch);
// A lifted finger must never generate a delayed click on the delete button
// or a double-click that would open the text/table editor.
for(const type of ['click','dblclick'])scroll.addEventListener(type,e=>{
 if(pinchMode||(e.detail!==0&&performance.now()<ignoreClickUntil)){e.preventDefault();e.stopImmediatePropagation()}
},true);
window.addEventListener('blur',()=>{
 if(pinchMode){flushGestureZoom();ignoreClickUntil=performance.now()+450}
 else if(gesture&&touchPoints.size){stopTouchEdit()}
 touchPoints.clear();pinchMode=false;pinch=null;touchSelection=null;marginPan=null;
 dropGestureZoom();if(viewportDeferred)scheduleViewportLayout();
});
// Precision touchpads in Chrome/Edge/Firefox send Ctrl+wheel for pinches.
// Ordinary wheel/trackpad scrolling remains unchanged.
scroll.addEventListener('wheel',e=>{
 if(!e.ctrlKey)return;
 if(e.cancelable)e.preventDefault();
 if(!ready||gesture||pinchMode||safariPinch)return;
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?scroll.clientHeight:1);
 const previous=trackpadTarget&&Math.abs(trackpadTarget-zoomPercent)<1?trackpadTarget:(pendingZoom?.percent??zoomPercent);
 trackpadTarget=clamp(previous*Math.exp(-delta*.01),ZOOM_MIN,ZOOM_MAX);
 queueGestureZoom(trackpadTarget,e.clientX,e.clientY,pageAnchor(e.clientX,e.clientY));
},{passive:false});
// Safari on a Mac exposes the equivalent trackpad gesture via GestureEvent.
scroll.addEventListener('gesturestart',e=>{
 e.preventDefault();if(!ready||gesture||pinchMode||touchPoints.size)return;
 flushGestureZoom();trackpadTarget=null;
 const r=scroll.getBoundingClientRect(),x=e.clientX??r.left+r.width/2,y=e.clientY??r.top+r.height/2;
 safariPinch={percent:zoomPercent,anchor:pageAnchor(x,y),x,y};
},{passive:false});
scroll.addEventListener('gesturechange',e=>{
 e.preventDefault();if(!safariPinch||pinchMode)return;
 const p=safariPinch;queueGestureZoom(p.percent*e.scale,e.clientX??p.x,e.clientY??p.y,p.anchor);
},{passive:false});
scroll.addEventListener('gestureend',e=>{
 e.preventDefault();if(safariPinch){flushGestureZoom();safariPinch=null}
},{passive:false});


$('download').onclick=()=>{finishEdit();$('exportDialog').returnValue='';$('exportDialog').showModal()};
$('exportDialog').addEventListener('close',async()=>{if($('exportDialog').returnValue!=='export')return;const list=$('exportRange').value==='current'?[page()]:state.pages;const quality=num($('exportQuality').value,3);busy('Creating PDF…');try{const pages=[];for(let i=0;i<list.length;i++){const p=list[i];$('busyDetail').textContent='Rendering page '+(i+1)+' of '+list.length;await waitImages(p);const scale=Math.min(quality,4096/Math.max(p.w,p.h),Math.sqrt(12000000/(p.w*p.h)));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(p.w*scale));c.height=Math.max(1,Math.round(p.h*scale));const g=c.getContext('2d',{alpha:false});g.scale(c.width/p.w,c.height/p.h);drawPage(g,p);pages.push({w:p.w,h:p.h,pxW:c.width,pxH:c.height,data:c.toDataURL('image/jpeg',.97)});c.width=c.height=1;await new Promise(r=>setTimeout(r,0))}download(PaperworkPDF.makePdf(pages),safeName()+'.pdf');toast('PDF downloaded')}catch(e){console.error(e);toast('Unable to export PDF: '+e.message)}finally{clearBusy()}});
let titleBefore=null;
$('docName').addEventListener('focus',()=>titleBefore=snapshot());
$('docName').addEventListener('input',e=>{state.name=e.target.value;renderDocumentTabs();scheduleSave()});
$('docName').addEventListener('change',e=>{state.name=e.target.value.trim()||'Untitled document';e.target.value=state.name;if(titleBefore&&titleBefore.name!==state.name)record(titleBefore);titleBefore=null;renderDocumentTabs();scheduleSave()});
$('more').onclick=e=>{e.stopPropagation();$('moreMenu').hidden=!$('moreMenu').hidden};
document.addEventListener('click',e=>{if(!e.target.closest('.top-actions'))$('moreMenu').hidden=true});
$('newDoc').onclick=()=>{$('moreMenu').hidden=true;addDocument()};
$('newTab').onclick=()=>addDocument();
$('closedDocs').onclick=()=>{$('moreMenu').hidden=true;renderClosedDocuments();$('closedDialog').showModal()};
$('backup').onclick=()=>{finishEdit();$('moreMenu').hidden=true;download(new Blob([JSON.stringify(state)],{type:'application/json'}),safeName()+'.paperwork.json');toast('Editable project saved')};
$('restore').onclick=()=>{$('moreMenu').hidden=true;$('projectInput').value='';$('projectInput').click()};
function validObject(o){return o&&['text','sticky','image','pen','highlight','rect','ellipse','line','arrow','table','chart'].includes(o.type)&&PS.validStructure(o)&&['x','y','w','h'].every(k=>Number.isFinite(o[k]))&&o.w>0&&o.h>0}
function validProject(s){return s&&s.version===1&&typeof s.name==='string'&&Array.isArray(s.pages)&&s.pages.length>0&&s.pages.every(p=>p&&Number.isFinite(p.w)&&Number.isFinite(p.h)&&p.w>0&&p.h>0&&p.w<20000&&p.h<20000&&Array.isArray(p.objects)&&['blank','lined','grid','dots','wide','music'].includes(p.style)&&p.objects.every(validObject))};
$('projectInput').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;const s=JSON.parse(await f.text());if(!validProject(s))throw Error('This is not a compatible Paperwork project.');addDocument(s);toast('Project opened in a new tab')}catch(e){toast(e.message||'Unable to open project')}};
$$('[data-tool]').forEach(b=>b.onclick=()=>{setTool(b.dataset.tool);setPagesOpen(false);if(mobile())$('inspector').classList.remove('open')});
$('undo').onclick=undo;$('redo').onclick=redo;
$('propertiesToggle').onclick=()=>{const i=$('inspector');setPagesOpen(false);if(mobile()){i.classList.toggle('open');i.classList.remove('closed')}else{i.classList.toggle('closed');scheduleViewportLayout()}};
$('mobileProperties').onclick=()=>$('propertiesToggle').click();
$('closeInspector').onclick=()=>$('inspector').classList.remove('open');
$('pageToggle').onclick=()=>{setPagesOpen(!$('sidebar').classList.contains('open'));$('inspector').classList.remove('open')};
function nativeTextTarget(e){return !!(e.target?.isContentEditable||e.target?.matches?.('input,textarea,select,[contenteditable]'))}
document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||nativeTextTarget(e)||$('busy').hidden===false||document.querySelector('dialog[open]'))return;const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();if(mod&&k==='z'){e.preventDefault();e.shiftKey?redo():undo()}else if(mod&&k==='y'){e.preventDefault();redo()}else if(mod&&k==='c'&&object()){PS.fallbackCopyShortcut(copySelection())}else if((e.key==='Delete'||e.key==='Backspace')&&!mod&&!e.altKey&&tool==='select'&&object()){e.preventDefault();if(!e.repeat)deleteCurrentSelection()}else if(e.key==='Escape'){finishEdit();setTool('select');selectObject(null);$('inspector').classList.remove('open');setPagesOpen(false)}else if(!mod&&!e.altKey){const t={v:'select',p:'pen',h:'highlight',t:'text'}[k];if(t)setTool(t)}});
document.addEventListener('copy',e=>{if(nativeTextTarget(e)||document.querySelector('dialog[open]'))return;if(object())PS.writeNativeClipboard(e,copySelection())});
document.addEventListener('paste',e=>{if(nativeTextTarget(e)||document.querySelector('dialog[open]'))return;const data=e.clipboardData,image=Array.from(data?.items||[]).find(i=>i.type.startsWith('image/'))?.getAsFile()||Array.from(data?.files||[]).find(f=>f.type.startsWith('image/'));if(image){e.preventDefault();loadPicture(image,'object');return}const payload=PS.richClipboard(data);if(payload&&pastePayload(payload)){e.preventDefault();return}const matrix=PS.pastedMatrix(data),plain=data?.getData('text/plain');if(object()?.type==='table'&&(matrix||plain)){e.preventDefault();pasteIntoTable(null,matrix||[[plain]])}else if(plain){e.preventDefault();pastePayload({kind:'words',value:plain})}});
PS.bind({uid,page,local,base:makeStructureBase,finishEdit,record,changed,add:addStructured,toast,update:refreshBoardCellTools,resetCellSelection,validObject,pickedCells:o=>o.id===object()?.id?activeBoardCells():null});
if(window.visualViewport&&document.documentElement){const vv=window.visualViewport;const adjust=()=>{document.documentElement.style.setProperty('--designer-vh',vv.height+'px');document.documentElement.style.setProperty('--designer-top',vv.offsetTop+'px')};vv.addEventListener('resize',adjust);vv.addEventListener('scroll',adjust);adjust()}
scroll.addEventListener('pointerdown',e=>{if(!mobile())setPagesOpen(false);else if(e.target===scroll){setPagesOpen(false);$('inspector').classList.remove('open')}});
const ro=new ResizeObserver(scheduleViewportLayout);try{ro.observe(scroll,{box:'border-box'})}catch{ro.observe(scroll)}
window.addEventListener('resize',scheduleViewportLayout,{passive:true});
// PDF workspace bridge. The sync engine works with pages, not flattened exports.
const syncBlocked=()=>!ready||syncApplying||!!gesture||!!edit||!!draft||!$('busy').hidden||!!document.querySelector('dialog[open]:not(#ds-dialog):not(#storage-dialog)')||document.activeElement===$('docName');
function syncCapture(){
  if(!ready||syncApplying)throw Error('Wait for the editor to finish opening or saving.');
  stashActive();
  return {revision:workspaceRevision,activeId,documents:documents.map(d=>({id:d.id,closedAt:d.closedAt,name:d.state.name.trim()||'Untitled document',index:d.state.index,view:{...d.view},pages:d.state.pages.slice()}))};
}
function validateSyncWorkspace(data){
  if(!data||!Array.isArray(data.documents)||!data.documents.length||!data.documents.some(d=>d&&d.closedAt===null))throw Error('Invalid PDF Editor workspace.');
  const ids=new Set();
  for(const d of data.documents){
    if(!d||typeof d.id!=='string'||!d.id.length||d.id.length>256||ids.has(d.id)||!(d.closedAt===null||(Number.isFinite(d.closedAt)&&d.closedAt>0))||!validProject({version:1,name:d.name,pages:d.pages}))throw Error('Invalid or duplicate PDF document in the backup.');
    ids.add(d.id);
  }
  return data;
}
function syncView(v){return {zoomPercent:normalizeZoom(v?.zoomPercent),scrollTop:Math.max(0,num(v?.scrollTop)),scrollLeft:Math.max(0,num(v?.scrollLeft)),thumbScroll:Math.max(0,num(v?.thumbScroll))}}
window.pdfSyncAdapter={
  id:'paperwork-pdf-editor',
  capture:syncCapture,
  unchanged:s=>ready&&!syncApplying&&s.revision===workspaceRevision,
  interacting:syncBlocked,
  validate:validateSyncWorkspace,
  empty:s=>s.documents.length===1&&s.documents[0].closedAt===null&&isPristineDocument({name:s.documents[0].name,pages:s.documents[0].pages}),
  finish:()=>{finishEdit();$('moreMenu').hidden=true;},
  async save(){
    if(!ready||!db)return false;
    saveNow();await saveSerial;
    return !dirtyDocs.size&&!deletedDocs.size&&$('saveStatus').textContent==='Saved on this device';
  },
  async apply(data,expected,{backup=false}={}){
    validateSyncWorkspace(data);
    if(!db)throw Error('Local browser storage is unavailable. Nothing was replaced.');
    if(syncBlocked()||expected.revision!==workspaceRevision)throw Error('Local documents changed or the editor is busy. Your data was kept. Try again.');
    // Freeze writes and editing until the complete IndexedDB transaction commits.
    syncApplying=true;ready=false;clearTimeout(saveTimer);busy('Saving synced documents…','Keep this page open.');
    try{
      await saveSerial;
      const previous=new Map(documents.map(d=>[d.id,d]));
      const next=data.documents.map(d=>{
        const old=previous.get(d.id);
        const index=clamp(Math.round(num(backup?d.index:old?.state.index)),0,d.pages.length-1);
        const doc={version:1,name:d.name,index,pages:d.pages.map(p=>({...p,objects:p.objects.map(o=>o.type==='table'||o.type==='chart'?PS.normalizeObject(clone(o)):o)}))};
        const entry=newEntry(doc,d.id);entry.closedAt=d.closedAt;entry.view=syncView(backup?d.view:old?.view);return entry;
      });
      const wanted=backup?data.activeId:activeId;
      const current=next.find(d=>d.id===wanted&&!d.closedAt)||next.find(d=>!d.closedAt);
      const meta={version:2,activeId:current.id,tabs:next.map(d=>({id:d.id,closedAt:d.closedAt,view:d.view}))};
      const ids=new Set(next.map(d=>d.id));
      await dbPutWorkspace(meta,next.map(d=>[d.id,d.state]),[...new Set([...previous.keys(),...deletedDocs])].filter(id=>!ids.has(id)));
      // No UI or local records are replaced if the transaction failed.
      documents=next;dirtyDocs.clear();deletedDocs.clear();workspaceRevision++;
      images.clear();clearTimeout(thumbTimer);
      ready=true;applyEntry(current);clearTimeout(saveTimer);dirtyDocs.clear();
      $('saveStatus').textContent='Saved on this device';
    }finally{ready=true;syncApplying=false;clearBusy();}
  }
};
window.addEventListener('pagehide',()=>{if(ready)saveNow()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveNow()});
(async()=>{busy('Opening documents…');try{db=await openDB();await loadWorkspace();$('saveStatus').textContent='Saved on this device'}catch(e){console.warn('Local storage unavailable',e);db=null;$('saveStatus').textContent='Local storage unavailable — save projects'}finally{ready=true;$('docName').value=state.name;refreshAll();const d=activeEntry();if(d){scroll.scrollTop=d.view.scrollTop||0;scroll.scrollLeft=d.view.scrollLeft||0;$('thumbnails').scrollTop=d.view.thumbScroll||0}renderDocumentTabs(true);scheduleSave();clearBusy()}})();
})();
