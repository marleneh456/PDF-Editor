/* Read editable PDF workspace backups one page at a time. */
'use strict';
globalThis.readPdfWorkspaceBackup=async function(file,progress=()=>{}){
 const decoder=new TextDecoder('utf-8',{fatal:true}),step=512*1024;
 let offset=0,buf='',pos=0,eof=false;
 const fail=()=>{throw Error('Invalid or damaged PDF Editor workspace backup.');};
 async function refill(){
  while(pos>=buf.length&&!eof){
   if(offset>=file.size){buf=decoder.decode();pos=0;eof=true;break;}
   const end=Math.min(file.size,offset+step);
   buf=decoder.decode(await file.slice(offset,end).arrayBuffer(),{stream:true});pos=0;offset=end;
  }
  return pos<buf.length;
 }
 async function ws(){while(await refill()){while(pos<buf.length&&/\s/.test(buf[pos]))pos++;if(pos<buf.length)return buf[pos];}return '';}
 async function expect(c){if(await ws()!==c)fail();pos++;}
 async function value(){
  const first=await ws();if(!first)fail();
  const compound=first==='{'||first==='[',quoted=first==='"';
  let stack=[],inside=false,escape=false,parts=[],finished=false;const special=/["\\]/g;
  while(await refill()){
   const start=pos;
   for(;pos<buf.length;pos++){
    // Base64 pictures contain long runs of ordinary JSON string
    // characters. Skip them using the engine's optimized string scan.
    if(inside&&!escape){special.lastIndex=pos;const match=special.exec(buf);if(!match){pos=buf.length;break;}pos=match.index;}
    const c=buf[pos];
    if(inside){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"'){inside=false;if(quoted){pos++;finished=true;break;}}continue;}
    if(c==='"'){inside=true;continue;}
    if(!compound){if(/[\s,}\]]/.test(c)){finished=true;break;}continue;}
    if(c==='{'||c==='[')stack.push(c);
    else if(c==='}'||c===']'){
     if(stack.pop()!==(c==='}'?'{':'['))fail();
     if(!stack.length){pos++;finished=true;break;}
    }
   }
   parts.push(buf.slice(start,pos));if(finished)break;
  }
  if(inside||stack.length||(quoted&&!finished))fail();
  try{return JSON.parse(parts.length===1?parts[0]:parts.join(''));}catch{fail();}
 }
 async function object(onField){
  await expect('{');const seen=new Set();if(await ws()==='}'){pos++;return;}
  while(true){if(await ws()!=='"')fail();const k=await value();if(seen.has(k))fail();seen.add(k);await expect(':');await onField(k);const c=await ws();pos++;if(c==='}')return;if(c!==',')fail();}
 }
 async function array(onItem){
  await expect('[');let i=0;if(await ws()===']'){pos++;return 0;}
  while(true){await onItem(i++);const c=await ws();pos++;if(c===']')return i;if(c!==',')fail();}
 }

 const define=(o,k,v)=>Object.defineProperty(o,k,{value:v,enumerable:true,writable:true,configurable:true});
 let count=0,version,app,data=null;
 await object(async k=>{
  if(k==='version')version=await value();
  else if(k==='app')app=await value();
  else if(k==='data'){
   data={};
   await object(async key=>{
    if(key==='activeId'){data.activeId=await value();return}
    if(key!=='documents'){await value();return}
    data.documents=[];
    await array(async ()=>{
     const doc={};
     await object(async prop=>{
      if(prop!=='pages'){if(['id','name','closedAt','index','view'].includes(prop))define(doc,prop,await value());else await value();return}
      doc.pages=[];
      await array(async ()=>{const page=await value();if(!page||typeof page!=='object')fail();doc.pages.push(page);progress(++count,offset,file.size);await new Promise(r=>setTimeout(r,0))});
     });
     if(!Array.isArray(doc.pages))fail();data.documents.push(doc);
    });
   });
  }else await value();
 });
 if(await ws()||version!==1||app!=='paperwork-pdf-editor'||!Array.isArray(data?.documents))fail();
 return data;
};
