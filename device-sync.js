/* Paperwork PDF Editor: private GitHub sync and local workspace storage.
   Based on Spiral Notepad's content-addressed page transport. */
(() => {
'use strict';
const a=window.pdfSyncAdapter, ID=a.id, PATH=ID+'/data.json', PREFIX='personalSync.v1.'+ID+'.',
 CHUNK=4*1024*1024, MAX_PAGE=128*1024*1024, MAX_ROOT=16*1024*1024;
const $=id=>document.getElementById(id), utf=s=>new TextEncoder().encode(s);
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
const hash=s=>digest(utf(s)), hex=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const encode=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const decode=s=>{const raw=atob(s.replace(/\s/g,'')),b=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)b[i]=raw.charCodeAt(i);return b};
const pause=()=>new Promise(r=>setTimeout(r,0));
const bytesLabel=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GiB':n>=1048576?(n/1048576).toFixed(2)+' MiB':Math.round(n/1024)+' KiB';
let conn=null,busy=false,conflict=null,retryAt=0,cachedPlan=null,cachedRemote=null,restored=false;
try{restored=localStorage.getItem(PREFIX+'restore-pending')==='1'}catch{}
function setRestored(v){restored=v;try{v?localStorage.setItem(PREFIX+'restore-pending','1'):localStorage.removeItem(PREFIX+'restore-pending')}catch{}}
function status(s,state=''){
 $('ds-status').textContent=s;
 const label=!navigator.onLine?'offline':conflict?'conflict':state||(!conn?'local':busy?'syncing':'connected');
 document.querySelectorAll('.ds-open').forEach(b=>{b.textContent='Device Sync'+(label==='conflict'?' (!)':conn?' •':'');b.dataset.state=label;b.title=s});
 $('syncFooter').textContent=label==='synced'?'Local storage · Synced':label==='conflict'?'Sync conflict · Data kept':label==='syncing'?'Device Sync in progress':label==='offline'?'Offline · Local editing':conn?'Connected · Local saving':'Local storage · Sync optional';
}
function setBusy(v){
 busy=v;
 for(const id of ['connect','disconnect','now','local','remote','upload','download','backup','restore','close','auto'])$('ds-'+id).disabled=v;
 for(const id of ['backup','restore','retry','refresh','persist','close'])$('sm-'+id).disabled=v||(id==='persist'&&typeof navigator.storage?.persist!=='function');
 if(!v)$('ds-progress').hidden=true;
}
function progress(done,total){const bar=$('ds-progress');bar.hidden=false;bar.max=Math.max(1,total);bar.value=Math.max(0,done)}
function setConflict(v){conflict=v;$('ds-conflict').hidden=!v}
const key=()=>PREFIX+conn.repo.toLowerCase();
function last(){try{return conn?JSON.parse(localStorage.getItem(key())||'null'):null}catch{return null}}
function showLast(){const l=last();$('ds-last').textContent=l?.at?'Last successful sync: '+new Date(l.at).toLocaleString():''}
function remember(sha,h){
 try{localStorage.setItem(key(),JSON.stringify({sha,hash:h,at:new Date().toISOString()}))}
 catch{status('Synced, but sync history could not be stored. Reconnect carefully.','synced');return false}
 setRestored(false);showLast();return true;
}
async function req(p,{method='GET',body,missing=false,accept='application/vnd.github+json',raw=false}={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
 try{
  const r=await fetch('https://api.github.com/repos/'+conn.repo+p,{method,headers:{Accept:accept,Authorization:'Bearer '+conn.token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
  if(r.status===404&&missing)return null;
  if(!r.ok){
   if(r.status===403||r.status===429){retryAt=Date.now()+Math.max(60000,Number(r.headers.get('Retry-After')||0)*1000);throw Error('GitHub denied access or rate limited the request. Check Contents permissions and try later.')}
   if(r.status===401)throw Error('Token invalid or expired. Disconnect and enter a current token.');
   if(r.status===409||r.status===422)throw Error('GitHub rejected the write. Another device may have saved first. Sync again; local data was not replaced.');
   if(r.status===404)throw Error('Repository not found or token lacks access.');
   throw Error('GitHub request failed (HTTP '+r.status+').');
  }
  return raw?new Uint8Array(await r.arrayBuffer()):await r.json();
 }finally{clearTimeout(timer)}
}
async function verify(){
 const repo=await req('');
 if(repo.private!==true||repo.has_pages!==false)throw Error('Use a PRIVATE data repository with GitHub Pages disabled.');
 if(!repo.default_branch)throw Error('Initialize the private repository with a README first.');
 if(conn.branch&&conn.branch!==repo.default_branch)throw Error('Default branch changed. Disconnect and reconnect.');
 conn.branch=repo.default_branch;
}
const contents=(path)=>'/contents/'+path+'?ref='+encodeURIComponent(conn.branch);
const meta=()=>req(contents(PATH),{missing:true,accept:'application/vnd.github.object+json'});
const chunkPath=h=>ID+'/chunks/'+h+'.bin';
async function readBytes(m,limit){
 if(!m||m.type!=='file'||!m.sha||!Number.isSafeInteger(m.size)||m.size<1||m.size>limit)throw Error('Invalid or oversized GitHub file.');
 const b=m.encoding==='base64'&&m.content?m:await req('/git/blobs/'+encodeURIComponent(m.sha));
 if(b.encoding!=='base64'||!b.content)throw Error('GitHub did not return readable data.');
 const bytes=decode(b.content);if(bytes.length!==m.size)throw Error('Shared file size mismatch.');return bytes;
}
async function transform(bytes,compress){
 const Stream=compress?globalThis.CompressionStream:globalThis.DecompressionStream;
 if(!Stream)throw Error('Update your browser to support compressed sync pages.');
 return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Stream('gzip'))).arrayBuffer());
}
async function uploadChunk(bytes,h){
 let m=await req(contents(chunkPath(h)),{missing:true,accept:'application/vnd.github.object+json'});
 if(m){if(await digest(await readBytes(m,CHUNK))!==h)throw Error('Existing GitHub chunk failed its checksum.');return}
 try{await req('/contents/'+chunkPath(h),{method:'PUT',body:{message:'Store PDF Editor page chunk',content:encode(bytes),branch:conn.branch}})}
 catch(e){m=await req(contents(chunkPath(h)),{missing:true,accept:'application/vnd.github.object+json'});if(!m||await digest(await readBytes(m,CHUNK))!==h)throw e}
}
async function fetchPart(c){
 const p=contents(chunkPath(c.hash));
 try{const b=await req(p,{accept:'application/vnd.github.raw+json',raw:true});if(b.length===c.size&&await digest(b)===c.hash)return b}catch(e){if(Date.now()<retryAt||!navigator.onLine)throw e}
 const b=await readBytes(await req(p,{accept:'application/vnd.github.object+json'}),CHUNK);
 if(b.length!==c.size||await digest(b)!==c.hash)throw Error('A PDF page chunk is damaged; local data kept.');return b;
}
async function makeDescriptor(h,page){
 const bytes=utf(canonical(page));
 if(bytes.length>MAX_PAGE)throw Error('A single PDF page exceeds the 128 MiB sync limit. Download an editable backup.');
 if(await digest(bytes)!==h)throw Error('A page changed during sync. Try again.');
 let stored=bytes,encoding='raw';
 if(bytes.length>1024&&globalThis.CompressionStream&&globalThis.DecompressionStream){
  const zip=await transform(bytes,true);if(zip.length<bytes.length){stored=zip;encoding='gzip'}
 }
 const parts=[];
 for(let off=0;off<stored.length;off+=CHUNK){const b=stored.subarray(off,Math.min(off+CHUNK,stored.length)),h=await digest(b);await uploadChunk(b,h);parts.push({hash:h,size:b.length});await pause()}
 return {hash:h,size:bytes.length,stored:stored.length,encoding,parts};
}
function descriptorValid(d){
 if(!d||!hex(d.hash)||!Number.isSafeInteger(d.size)||d.size<1||d.size>MAX_PAGE||!Number.isSafeInteger(d.stored)||d.stored<1||d.stored>d.size||!['raw','gzip'].includes(d.encoding)||(d.encoding==='raw'&&d.size!==d.stored)||!Array.isArray(d.parts)||d.parts.length!==Math.ceil(d.stored/CHUNK))throw Error('Invalid page descriptor.');
 let total=0;for(const c of d.parts){if(!c||!hex(c.hash)||c.size!==Math.min(CHUNK,d.stored-total))throw Error('Invalid page chunks.');total+=c.size}
}
async function downloadPage(d){
 const bytes=new Uint8Array(d.stored);let off=0;
 for(const c of d.parts){const b=await fetchPart(c);bytes.set(b,off);off+=b.length;await pause()}
 const raw=d.encoding==='gzip'?await transform(bytes,false):bytes;
 if(raw.length!==d.size||await digest(raw)!==d.hash)throw Error('PDF page failed its checksum; local data kept.');
 return JSON.parse(new TextDecoder().decode(raw));
}
function checkCurrent(s){if(!a.unchanged(s)||a.interacting())throw Error('Local documents changed or the editor is busy. No local data was replaced; sync again.')}
async function plan(){
 const s=a.capture();a.validate(s);
 if(cachedPlan?.revision===s.revision)return cachedPlan;
 const docs=[],leaves=new Map();let count=0,total=s.documents.reduce((n,d)=>n+d.pages.length,0);
 for(const d of s.documents){
  const pages=[];
  for(const p of d.pages){const h=await hash(canonical(p));pages.push(h);leaves.set(h,p);progress(++count,total);await pause();checkCurrent(s)}
  docs.push({id:d.id,name:d.name,closedAt:d.closedAt,pages});
 }
 const result={...s,docs,leaves,hash:await hash(canonical(docs))};checkCurrent(s);cachedPlan=result;return result;
}
async function inspect(m){
 if(!m)return null;
 if(cachedRemote?.repo===conn.repo&&cachedRemote.sha===m.sha)return cachedRemote;
 const root=JSON.parse(new TextDecoder().decode(await readBytes(m,MAX_ROOT)));
 if(root?.version!==1||root.app!==ID||root.format!=='pdf-page-chunks-v1'||!hex(root.hash)||!Array.isArray(root.documents)||!root.documents.length)throw Error('This GitHub copy is damaged or belongs to a different app.');
 const descriptors=new Map(),ids=new Set(),docs=[];
 for(const d of root.documents){
  if(!d||typeof d.id!=='string'||!d.id.length||d.id.length>256||ids.has(d.id)||typeof d.name!=='string'||!(d.closedAt===null||(Number.isFinite(d.closedAt)&&d.closedAt>0))||!Array.isArray(d.pages)||!d.pages.length)throw Error('Invalid document metadata.');
  ids.add(d.id);
  const pages=[];
  for(const p of d.pages){descriptorValid(p);pages.push(p.hash);descriptors.set(p.hash,p)}
  docs.push({id:d.id,name:d.name,closedAt:d.closedAt,pages});
 }
 if(!docs.some(d=>d.closedAt===null)||await hash(canonical(docs))!==root.hash)throw Error('GitHub workspace checksum mismatch.');
 return cachedRemote={repo:conn.repo,sha:m.sha,hash:root.hash,docs,descriptors};
}
async function push(m,s,remote){
 checkCurrent(s);
 const descriptors=new Map(remote?.descriptors||[]),needed=[...s.leaves.keys()].filter(h=>!descriptors.has(h));
 let i=0;
 for(const h of needed){status('Uploading changed PDF pages '+(i+1)+' of '+needed.length+'…','syncing');progress(i,needed.length);descriptors.set(h,await makeDescriptor(h,s.leaves.get(h)));progress(++i,needed.length);checkCurrent(s)}
 const manifest={version:1,app:ID,format:'pdf-page-chunks-v1',hash:s.hash,documents:s.docs.map(d=>({...d,pages:d.pages.map(h=>descriptors.get(h))}))};
 const bytes=utf(JSON.stringify(manifest));if(bytes.length>MAX_ROOT)throw Error('PDF workspace manifest is too large. Keep a local backup.');
 checkCurrent(s);status('Publishing PDF workspace…','syncing');
 const body={message:'Sync PDF Editor workspace',content:encode(bytes),branch:conn.branch};if(m)body.sha=m.sha;
 const r=await req('/contents/'+PATH,{method:'PUT',body});
 if(!r.content?.sha)throw Error('GitHub did not confirm the save. Sync again.');
 cachedRemote={repo:conn.repo,sha:r.content.sha,hash:s.hash,docs:s.docs,descriptors:new Map([...s.leaves.keys()].map(h=>[h,descriptors.get(h)]))};
 setConflict(null);if(remember(r.content.sha,s.hash))status('Synced to GitHub.','synced');
}
async function pull(m,s,remote){
 checkCurrent(s);
 const leaves=new Map(),needed=[];
 for(const [h,d] of remote.descriptors){if(s.leaves.has(h))leaves.set(h,s.leaves.get(h));else needed.push([h,d])}
 let i=0;
 for(const [h,d] of needed){status('Downloading PDF pages '+(i+1)+' of '+needed.length+'…','syncing');progress(i,needed.length);leaves.set(h,await downloadPage(d));progress(++i,needed.length);checkCurrent(s)}
 const data={documents:remote.docs.map(d=>({...d,pages:d.pages.map(h=>leaves.get(h))}))};
 a.validate(data);checkCurrent(s);
 status('Saving downloaded documents locally…','syncing');
 await a.apply(data,s);cachedPlan=null;setConflict(null);
 if(remember(m.sha,remote.hash))status('Synced from GitHub.','synced');
}
function markConflict(m,s,message){setConflict({sha:m?.sha||null,hash:s.hash});status(message+' Back up both devices, then choose which copy to keep.','conflict')}
async function sync(mode='auto'){
 if(!conn||busy)return;
 if(mode==='auto'&&(! $('ds-auto').checked||restored||conflict||document.hidden||a.interacting()||Date.now()<retryAt))return;
 if(!navigator.onLine){status('Offline — your local documents remain available.','offline');return}
 if(a.interacting()){status('Finish the current edit or close the editor dialog, then sync again.');return}
 if(restored&&mode==='manual'){status('Backup restored. Choose Upload This Device or Download GitHub Copy to resume sync.');return}
 setBusy(true);status('Checking PDF workspace…','syncing');
 try{
  await verify();
  const m=await meta(),s=await plan(),l=last();checkCurrent(s);
  const remote=await inspect(m);checkCurrent(s);
  if(remote?.hash===s.hash){setConflict(null);if(remember(m.sha,s.hash))status('Up to date — both copies match.','synced');return}
  if(mode==='upload'){await push(m,s,remote);return}
  if(mode==='download'){if(!remote)throw Error('No PDF workspace has been uploaded. Upload the correct copy first.');await pull(m,s,remote);return}
  if(mode==='local'||mode==='remote'){
   if(!conflict||conflict.sha!==(m?.sha||null)||conflict.hash!==s.hash){markConflict(m,s,'A version changed since the conflict appeared.');return}
   if(mode==='local'){await push(m,s,remote);return}
   if(!remote)throw Error('No GitHub copy exists.');await pull(m,s,remote);return;
  }
  if(!remote){if(l?.sha){markConflict(m,s,'Previously synced GitHub copy is missing.');return}await push(null,s,null);return}
  if(!l&&a.empty(s)){await pull(m,s,remote);return}
  const localChanged=!l||s.hash!==l.hash,remoteChanged=!l||m.sha!==l.sha;
  if(!l||(localChanged&&remoteChanged)){markConflict(m,s,'This device and GitHub contain different versions.');return}
  if(remoteChanged){await pull(m,s,remote);return}
  if(localChanged){await push(m,s,remote);return}
  status('Up to date.','synced');
 }catch(e){status(navigator.onLine?(e.message||'Sync failed.'):'Offline — local editing remains available.','error')}
 finally{setBusy(false)}
}
async function connect(){
 if(busy)return;
 const repo=$('ds-repo').value.trim(),token=$('ds-token').value.trim();
 if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||/\/\.{1,2}$/.test(repo)||!token.startsWith('github_pat_')){status('Enter username/repository and a fine-grained personal access token.');return}
 if(!isSecureContext||!crypto.subtle){status('Open the HTTPS GitHub Pages site to connect.');return}
 conn={repo,token};cachedRemote=null;setBusy(true);
 try{
  await verify();try{localStorage.setItem(PREFIX+'repo',repo)}catch{}
  $('ds-token').value='';$('ds-setup').hidden=true;$('ds-connected').hidden=false;$('ds-account').textContent='Connected to '+repo;
  $('ds-auto').checked=false;setConflict(null);showLast();
  status(restored?'Connected. Choose a sync direction after verifying the restored backup.':'Connected. Upload from the device with your correct documents, then download on the other. Automatic sync is off until you enable it.','connected');
 }catch(e){conn=null;status(e.message||'Unable to connect.','error')}
 finally{setBusy(false)}
}
function disconnect(){conn=null;cachedRemote=null;setConflict(null);$('ds-setup').hidden=false;$('ds-connected').hidden=true;$('ds-token').value='';$('ds-auto').checked=false;showLast();status('Disconnected. Local documents are still saved.')}
async function backup(){
 if(busy)return;
 setBusy(true);status('Building full editable workspace backup…','syncing');
 try{
  a.finish();const s=a.capture();a.validate(s);
  const parts=['{"version":1,"app":',JSON.stringify(ID),',"data":{"activeId":',JSON.stringify(s.activeId),',"documents":['];
  let count=0,total=s.documents.reduce((n,d)=>n+d.pages.length,0);
  for(let j=0;j<s.documents.length;j++){
   const {pages,...d}=s.documents[j];if(j)parts.push(',');
   parts.push(JSON.stringify(d).slice(0,-1),',"pages":[');
   for(let i=0;i<pages.length;i++){if(i)parts.push(',');parts.push(new Blob([JSON.stringify(pages[i])]));progress(++count,total);await pause();if(!a.unchanged(s))throw Error('Documents changed during backup. Try again.')}
   parts.push(']}');
  }
  parts.push(']}}');
  const blob=new Blob(parts,{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=ID+'-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  status('Backup downloaded ('+bytesLabel(blob.size)+'). Keep it private.',conn?'connected':'local');
 }catch(e){status('Backup stopped: '+e.message,'error')}
 finally{setBusy(false)}
}
async function restore(file){
 if(!file||busy||!confirm('Replace ALL PDF Editor documents on this device with the backup? Download a current backup first.'))return;
 setBusy(true);status('Reading backup one page at a time…','syncing');
 try{
  a.finish();const s=a.capture();
  const data=await window.readPdfWorkspaceBackup(file,(n,done,total)=>{status('Reading backup · '+n+' pages…','syncing');progress(done,total)});
  a.validate(data);checkCurrent(s);status('Saving restored documents…','syncing');
  await a.apply(data,s,{backup:true});cachedPlan=null;setConflict(null);$('ds-auto').checked=false;setRestored(true);
  status('Restore complete. Verify your documents before uploading or resuming sync.',conn?'connected':'local');
 }catch(e){status('Restore stopped: '+e.message,'error')}
 finally{setBusy(false)}
}
const dialog=document.createElement('dialog');dialog.id='ds-dialog';dialog.setAttribute('aria-labelledby','ds-title');
dialog.innerHTML=`<div class="ds-head"><h2 id="ds-title">Device Synchronization</h2><button id="ds-close" type="button" aria-label="Close">×</button></div><p>Use the same private GitHub data repository on your phone and laptop.</p><div id="ds-setup"><label>Private GitHub repository<input id="ds-repo" placeholder="username/pdf-editor-data" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label>GitHub access token<input id="ds-token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…"></label><button id="ds-connect" type="button">Connect</button></div><div id="ds-connected" hidden><p id="ds-account"></p><label class="ds-check"><input id="ds-auto" type="checkbox"> Automatic sync (every 15 seconds while open)</label><div class="ds-grid"><button id="ds-now" type="button">Sync Now</button><button id="ds-disconnect" type="button">Disconnect</button></div><div class="ds-grid ds-direction"><button id="ds-upload" type="button">Upload This Device</button><button id="ds-download" type="button">Download GitHub Copy</button></div><div id="ds-conflict" hidden><p>Two versions exist. Back up both devices first. Choosing a version replaces the other copy.</p><div class="ds-grid"><button id="ds-local" type="button">Keep this device</button><button id="ds-remote" type="button">Use GitHub copy</button></div></div></div><div class="ds-grid"><button id="ds-backup" type="button">Download Local Backup</button><button id="ds-restore" type="button">Restore Backup</button></div><input id="ds-file" type="file" accept=".json,application/json" hidden><progress id="ds-progress" max="1" value="0" hidden aria-label="Sync progress"></progress><p id="ds-status" role="status" aria-live="polite"></p><p id="ds-last"></p><small>The token is held in memory only. Reconnect after closing or reloading the website. Sync includes all editable open and closed documents. Back up both devices before replacing either copy. Keep the repository and backups private.</small>`;
document.body.append(dialog);
const storage=document.createElement('dialog');storage.id='storage-dialog';storage.setAttribute('aria-labelledby','sm-title');
storage.innerHTML=`<div class="ds-head"><h2 id="sm-title">Storage Manager</h2><button id="sm-close" type="button" aria-label="Close">×</button></div><p><strong>PDF Editor storage:</strong> IndexedDB</p><p id="sm-book">Calculating…</p><p id="sm-quota"></p><progress id="sm-progress" max="100" value="0" hidden aria-label="Browser storage used"></progress><p id="sm-persistent"></p><div class="ds-grid"><button id="sm-refresh" type="button">Refresh usage</button><button id="sm-persist" type="button">Protect storage</button><button id="sm-backup" type="button">Download all documents</button><button id="sm-retry" type="button">Retry local save</button><button id="sm-restore" type="button">Restore workspace backup</button></div><p id="sm-status" role="status" aria-live="polite"></p><small>Usage and quota are browser estimates for this website origin, which may include other apps. Protecting storage is a browser request, not a guarantee. Clearing website data still removes local documents. Keep private backups.</small>`;
document.body.append(storage);
let measuring=0;
async function refreshStorage(){
 const run=++measuring;
 try{
  const s=a.capture();let bytes=0,pages=0,closed=0;
  for(const d of s.documents){if(d.closedAt)closed++;bytes+=new Blob([JSON.stringify({...d,pages:[]})]).size;for(const p of d.pages){bytes+=new Blob([JSON.stringify(p)]).size;pages++;await pause();if(run!==measuring)return}}
  if(!a.unchanged(s))throw Error('Documents changed. Refresh usage again.');
  $('sm-book').textContent=s.documents.length+' documents ('+(s.documents.length-closed)+' open, '+closed+' closed) · '+pages+' pages · '+bytesLabel(bytes)+' of editable content';
  const e=await navigator.storage?.estimate?.();
  if(e&&Number.isFinite(e.quota)&&e.quota>0){$('sm-quota').textContent='Browser estimate: '+bytesLabel(e.usage||0)+' used / '+bytesLabel(e.quota)+' quota ('+bytesLabel(Math.max(0,e.quota-(e.usage||0)))+' estimated available)';$('sm-progress').hidden=false;$('sm-progress').value=Math.min(100,100*(e.usage||0)/e.quota)}
  else{$('sm-quota').textContent='Browser quota estimate unavailable.';$('sm-progress').hidden=true}
  const persistent=await navigator.storage?.persisted?.();$('sm-persistent').textContent=persistent?'Persistent storage: granted':'Persistent storage: not granted or unsupported';
  $('sm-persist').disabled=busy||typeof navigator.storage?.persist!=='function';
 }catch(e){$('sm-status').textContent='Could not measure storage: '+e.message}
}
try{$('ds-repo').value=localStorage.getItem(PREFIX+'repo')||''}catch{}
document.querySelectorAll('.ds-open').forEach(b=>b.onclick=()=>{a.finish();if(!dialog.open)dialog.showModal()});
$('storageManager').onclick=()=>{a.finish();if(!storage.open)storage.showModal();$('sm-status').textContent='';refreshStorage()};
$('ds-close').onclick=()=>{if(!busy)dialog.close()};
$('sm-close').onclick=()=>{if(!busy){measuring++;storage.close()}};
for(const d of [dialog,storage])d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
$('ds-connect').onclick=connect;$('ds-disconnect').onclick=disconnect;$('ds-now').onclick=()=>sync('manual');
$('ds-upload').onclick=()=>{if(confirm('Upload all documents from this device? This replaces the shared PDF Editor copy. Back up both devices first.'))sync('upload')};
$('ds-download').onclick=()=>{if(confirm('Replace all local PDF Editor documents with the GitHub copy? Back up this device first.'))sync('download')};
$('ds-local').onclick=()=>{if(confirm('Replace the shared PDF Editor copy with this device?'))sync('local')};
$('ds-remote').onclick=()=>{if(confirm('Replace all local PDF Editor documents with GitHub?'))sync('remote')};
$('ds-backup').onclick=backup;$('ds-restore').onclick=()=>$('ds-file').click();
$('ds-file').onchange=e=>{const f=e.target.files[0];e.target.value='';restore(f)};
$('ds-auto').onchange=()=>{if($('ds-auto').checked){if(restored){$('ds-auto').checked=false;status('Choose Upload This Device or Download GitHub Copy after restoring.');return}sync('auto')}};
$('sm-refresh').onclick=refreshStorage;
$('sm-persist').onclick=async()=>{try{const ok=await navigator.storage.persist();$('sm-status').textContent=ok?'Browser granted persistent storage.':'Browser did not grant persistent storage. Back up regularly.';await refreshStorage()}catch{$('sm-status').textContent='Persistent storage request is unavailable.'}};
$('sm-retry').onclick=async()=>{if(busy)return;$('sm-retry').disabled=true;try{const ok=await a.save();$('sm-status').textContent=ok?'All pending local changes saved.':'Local save is still unavailable. Download a backup before closing.';await refreshStorage()}catch(e){$('sm-status').textContent='Save failed: '+e.message}finally{$('sm-retry').disabled=busy}};
const openSyncFromStorage=()=>{measuring++;storage.close();dialog.showModal()};
$('sm-backup').onclick=()=>{openSyncFromStorage();backup()};
$('sm-restore').onclick=()=>{openSyncFromStorage();$('ds-file').click()};
window.addEventListener('online',()=>{if(conn&&$('ds-auto').checked)sync('auto');else status(conn?'Connected. Local saving works.':'Not connected. Local saving works.')});
window.addEventListener('offline',()=>status('Offline — local editing is still available.','offline'));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto')});
window.addEventListener('focus',()=>sync('auto'));
setInterval(()=>sync('auto'),15000);
status(navigator.onLine?'Not connected. Local saving still works.':'Offline — local editing still works.');
})();
