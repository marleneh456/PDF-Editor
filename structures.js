/* Table and chart designer adapted from the supplied Whiteboard Studio project.
   The PDF editor supplies its own document, canvas geometry, undo and autosave. */
(() => {
'use strict';
const $=id=>document.getElementById(id),clone=x=>typeof structuredClone==='function'?structuredClone(x):JSON.parse(JSON.stringify(x)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const id=()=>host.uid();
let host=null,editorCallback=null,lastTableCell=null,objectClipboard=null,tableClipboard=null,cellClipboard=null,latestClipboard=null;
const style={color:'#24334c',font:'Arial',size:12,align:'left'};
const finishText=()=>host.finishEdit(),snapshot=()=>host.record(),changed=()=>host.changed(),add=o=>host.add(o),status=m=>host.toast(m),updateButtons=()=>host.update();
function base(type,w,h){return host.base(type,w,h)}
function font(o,size=o.size){return (o.italic?'italic ':'')+(o.bold?'bold ':'')+size+'px "'+o.font+'"';}
function wrapped(c,t,w){const lines=[];for(const para of String(t).split('\n')){let line='';for(const word of para.split(' ')){const next=line?line+' '+word:word;if(c.measureText(next).width>w&&line){lines.push(line);line=word;}else line=next;while(c.measureText(line).width>w&&line.length>1){let cut=line.length-1;while(cut>1&&c.measureText(line.slice(0,cut)).width>w)cut--;lines.push(line.slice(0,cut));line=line.slice(cut);}}lines.push(line);}return lines;}
// Keep exact character offsets while wrapping; highlights therefore follow the
// words when a text box is resized, moved, or exported at a different scale.
function textLines(c,value,maxWidth){
  const text=String(value??''),result=[];let offset=0;
  for(const para of text.split('\n')){
    if(!para.length)result.push({text:'',start:offset,end:offset});
    let pos=0;
    while(pos<para.length){
      const rest=para.slice(pos);
      if(c.measureText(rest).width<=maxWidth){result.push({text:rest,start:offset+pos,end:offset+para.length});break;}
      let lo=1,hi=rest.length,fit=1;
      while(lo<=hi){const mid=(lo+hi)>>1;if(c.measureText(rest.slice(0,mid)).width<=maxWidth){fit=mid;lo=mid+1;}else hi=mid-1;}
      if(fit<rest.length&&fit>0&&/[\uD800-\uDBFF]/.test(rest[fit-1])&&/[\uDC00-\uDFFF]/.test(rest[fit]))fit=Math.max(2,fit-1);
      let cut=fit;
      // Break at the last available space, but preserve its character index.
      if(fit<rest.length&&!/\s/.test(rest[fit])){
        for(let i=fit-1;i>0;i--)if(/\s/.test(rest[i])){cut=i+1;break;}
      }else if(fit<rest.length&&/\s/.test(rest[fit])){cut=fit+1;}
      const part=rest.slice(0,cut);result.push({text:part,start:offset+pos,end:offset+pos+part.length});pos+=part.length;
    }
    offset+=para.length+1;
  }
  return result.length?result:[{text:'',start:0,end:0}];
}
function safeMarks(marks,n){
  if(!Array.isArray(marks))return [];
  return marks.filter(m=>m&&Number.isInteger(m.start)&&Number.isInteger(m.end)&&m.start>=0&&m.end>m.start&&m.start<n&&typeof m.color==='string'&&/^#[0-9a-f]{6}$/i.test(m.color)).map(m=>({start:m.start,end:Math.min(n,m.end),color:m.color})).sort((a,b)=>a.start-b.start||a.end-b.end);
}
function mergeMarks(marks,n){
  const sorted=safeMarks(marks,n),out=[];
  for(const m of sorted){const last=out.at(-1);if(last&&last.color===m.color&&last.end>=m.start)last.end=Math.max(last.end,m.end);else out.push({...m});}
  return out;
}
function setMarkRange(marks,n,start,end,color){
  start=Math.max(0,Math.min(n,start));end=Math.max(start,Math.min(n,end));
  const updated=[];
  for(const m of safeMarks(marks,n)){
    if(m.end<=start||m.start>=end)updated.push(m);
    else {if(m.start<start)updated.push({...m,end:start});if(m.end>end)updated.push({...m,start:end});}
  }
  if(color&&end>start)updated.push({start,end,color});
  return mergeMarks(updated,n);
}
function remapMarks(marks,oldText,newText,exact){
  if(oldText===newText)return safeMarks(marks,newText.length);
  let start=0;while(start<oldText.length&&start<newText.length&&oldText[start]===newText[start])start++;
  let oldEnd=oldText.length,newEnd=newText.length;
  while(oldEnd>start&&newEnd>start&&oldText[oldEnd-1]===newText[newEnd-1]){oldEnd--;newEnd--;}
  if(exact){({start,oldEnd,newEnd}=exact);}
  const delta=newEnd-oldEnd,updated=[],old=safeMarks(marks,oldText.length);
  for(const m of old){
    if(m.end<=start){updated.push(m);continue;}
    if(m.start>=oldEnd){updated.push({...m,start:m.start+delta,end:m.end+delta});continue;}
    if(m.start<start)updated.push({...m,end:start});
    if(m.end>oldEnd)updated.push({...m,start:newEnd,end:m.end+delta});
    // Typing or replacing inside a highlighted range preserves its color.
    if(newEnd>start&&m.start<=start&&m.end>=oldEnd&&(oldEnd>start||m.start<start&&m.end>start))updated.push({start,end:newEnd,color:m.color});
  }
  return mergeMarks(updated,newText.length);
}
// Foreground color ranges are independent of highlight/background ranges.
function colorAt(ranges,index,base){return ranges.find(m=>m.start<=index&&index<m.end)?.color||base;}
function effectiveTextColors(value,ranges,base){
  const text=String(value??'');let colors=safeMarks(ranges,text.length);
  if(!colors.length)return colors;
  // A list marker follows the first visible character in its own item, not
  // the text box's default color or any other item.
  for(const row of listRows(text)){
    if(!row.marker)continue;
    const start=row.start+row.indent.length,body=start+row.marker.length;
    const rest=text.slice(body,row.start+row.text.length),first=rest.search(/\S/);
    if(first<0)continue;
    const color=colorAt(colors,body+first,base);
    colors=setMarkRange(colors,text.length,start,body,color===base?null:color);
  }
  return colors;
}
function colorRuns(text,offset,ranges,base){
  const end=offset+text.length,points=new Set([offset,end]);
  for(const m of ranges){if(m.end>offset&&m.start<end){points.add(Math.max(offset,m.start));points.add(Math.min(end,m.end));}}
  const sorted=[...points].sort((a,b)=>a-b),runs=[];
  for(let i=0;i<sorted.length-1;i++){
    const a=sorted[i],b=sorted[i+1],color=colorAt(ranges,a,base),last=runs.at(-1);
    if(last&&last.color===color)last.end=b-offset;
    else runs.push({start:a-offset,end:b-offset,color});
  }
  return runs.map(r=>({...r,text:text.slice(r.start,r.end)}));
}
// Build text runs at both foreground and highlight boundaries. Optional
// selection bounds identify just the characters currently being previewed.
function formattedTextRuns(value,start,end,colors,marks,base,selection){
  const points=new Set([start,end]);
  for(const m of [...colors,...marks]){
    if(m.end>start&&m.start<end){points.add(Math.max(start,m.start));points.add(Math.min(end,m.end));}
  }
  if(selection){for(const pos of selection)if(pos>start&&pos<end)points.add(pos);}
  const sorted=[...points].sort((a,b)=>a-b),runs=[];
  for(let i=0;i<sorted.length-1;i++){
    const a=sorted[i],b=sorted[i+1],color=colorAt(colors,a,base),highlight=colorAt(marks,a,null);
    const selected=!!selection&&a>=selection[0]&&b<=selection[1],last=runs.at(-1);
    if(last&&last.color===color&&last.highlight===highlight&&last.selected===selected){
      last.text+=value.slice(a,b);last.end=b;
    }else runs.push({text:value.slice(a,b),start:a,end:b,color,highlight,selected});
  }
  return runs;
}
function previewFormatting(value,colors,marks,base,preview){
  const n=value.length;
  let fg=safeMarks(colors,n),bg=safeMarks(marks,n);
  if(preview&&preview.value===value){
    if(preview.color!==undefined)fg=setMarkRange(fg,n,preview.start,preview.end,preview.color===base?null:preview.color);
    if(preview.highlight!==undefined)bg=setMarkRange(bg,n,preview.start,preview.end,preview.highlight);
  }
  return {colors:effectiveTextColors(value,fg,base),marks:bg};
}
function drawColorLine(c,text,offset,left,y,ranges,base,size,underline,strike,maxWidth=Infinity){
  const width=c.measureText(text).width,ratio=width?Math.min(1,maxWidth/width):1;
  c.save();c.translate(left,y);c.scale(ratio,1);c.textAlign='left';
  for(const run of colorRuns(text,offset,ranges,base)){
    const x=c.measureText(text.slice(0,run.start)).width,x2=c.measureText(text.slice(0,run.end)).width;
    c.fillStyle=run.color;c.fillText(run.text,x,0);c.strokeStyle=run.color;c.lineWidth=Math.max(.7,size/20);
    for(const dy of [underline?size*1.03:null,strike?size*.55:null])if(dy!==null){c.beginPath();c.moveTo(x,dy);c.lineTo(x2,dy);c.stroke();}
  }
  c.restore();
}
function colorContrast(hex){const n=parseInt(String(hex).replace('#',''),16);return ((n>>16)*299+((n>>8)&255)*587+(n&255)*114)/1000>155?'#24334c':'#ffffff';}
// Tables store string data separately from optional per-cell formatting and
// shared border edges. Older saved tables continue to render without migration.
const CELL_FONTS=['Arial','Georgia','Verdana','Trebuchet MS','Courier New','Times New Roman','Comic Sans MS'];
const BORDER_MODES=[['all','All borders'],['outside','Outside borders'],['inside','Inside borders'],['horizontal','All horizontal'],['vertical','All vertical'],['insideH','Inside horizontal'],['insideV','Inside vertical'],['top','Top border'],['bottom','Bottom border'],['left','Left border'],['right','Right border'],['none','No borders']];
const TABLE_SKINS=[
 {key:'soft',name:'Soft blue',headerColor:'#d6e5f1',bodyColor:'#ffffff',bandColor:'#edf4fa',borderColor:'#a7bbcb',borderWeight:1.5,bandedRows:true,hasHeader:true,borderMode:'all'},
 {key:'grid',name:'Plain grid',headerColor:'#ffffff',bodyColor:'#ffffff',bandColor:'#f3f6f8',borderColor:'#9aa5b1',borderWeight:1,hasHeader:false,borderMode:'all'},
 {key:'accent',name:'Accent header',headerColor:'#087d82',bodyColor:'#ffffff',bandColor:'#e9f4f3',borderColor:'#c1d0d2',borderWeight:1.5,hasHeader:true,bandedRows:true,borderMode:'all'},
 {key:'outline',name:'Outline',headerColor:'#e4edf6',bodyColor:'#ffffff',bandColor:'#f6f8fa',borderColor:'#65829d',borderWeight:2.5,hasHeader:true,borderMode:'outside'},
 {key:'horizontal',name:'Horizontal',headerColor:'#d9e7ef',bodyColor:'#ffffff',bandColor:'#eef3f6',borderColor:'#a8b6c0',borderWeight:1,hasHeader:true,bandedRows:true,borderMode:'horizontal'},
 {key:'minimal',name:'Minimal',headerColor:'#edf2f5',bodyColor:'#ffffff',bandColor:'#f6f8fa',borderColor:'#b4c1ca',borderWeight:1,hasHeader:true,borderMode:'none'},
 {key:'columns',name:'Banded columns',headerColor:'#d9e7f3',bodyColor:'#ffffff',bandColor:'#eaf2f9',borderColor:'#a8b9c8',borderWeight:1,hasHeader:true,bandedCols:true,borderMode:'all'},
 {key:'strong',name:'Strong grid',headerColor:'#223b58',bodyColor:'#6694db',bandColor:'#749ee0',borderColor:'#101826',borderWeight:3.5,hasHeader:true,firstColumn:true,borderMode:'all'}
];
const cellKey=(r,c)=>r+':'+c;
function tableDims(o){return {nr:Math.max(1,o.rows?.length||1),nc:Math.max(1,...(o.rows||[]).map(r=>r.length))};}
function getCellStyle(o,r,c){return o.cellStyles?.[cellKey(r,c)]||{};}
function setCellStyle(o,r,c,props){o.cellStyles||={};const key=cellKey(r,c);const value={...getCellStyle(o,r,c),...props};for(const k of Object.keys(value))if(value[k]===undefined||value[k]===null)delete value[k];if(Object.keys(value).length)o.cellStyles[key]=value;else delete o.cellStyles[key];}
// The weight input accepts 0.5 px increments. Migrate the old 1.2 px
// preset to the new 1.5 px default without changing valid saved weights.
function normalizeTableBorderWeight(value){
  if(value===null||value===undefined||value==='')return 1.5;
  const n=Number(value);
  if(!Number.isFinite(n)||n===1.2)return 1.5;
  return Math.max(.5,Math.min(12,Math.round(n*2)/2));
}
function tableDefaults(o){
  return {...o,rows:rectangular(o.rows),headerColor:o.headerColor||'#087d82',bodyColor:o.bodyColor||'#ffffff',bandColor:o.bandColor||'#edf4f7',borderColor:o.borderColor||'#a9bcc6',borderWeight:normalizeTableBorderWeight(o.borderWeight),borderStyle:o.borderStyle||'solid',borderMode:o.borderMode||(o.tableStyle==='minimal'?'horizontal':'all'),bandedRows:o.bandedRows??(o.tableStyle==='striped'),bandedCols:!!o.bandedCols,hasHeader:o.hasHeader!==false,totalRow:!!o.totalRow,firstColumn:!!o.firstColumn,lastColumn:!!o.lastColumn,cellStyles:clone(o.cellStyles||{}),borderEdges:clone(o.borderEdges||{}),font:o.font||'Arial',size:o.size||12,align:o.align||'left',color:o.color||'#24334c',valign:o.valign||'middle'};
}
function skinProps(t){const {key,name,...p}=t;return {...p,skin:key,bandedRows:!!p.bandedRows,bandedCols:!!p.bandedCols,firstColumn:!!p.firstColumn,lastColumn:!!p.lastColumn,totalRow:!!p.totalRow,borderStyle:'solid'};}
function cellAppearance(o,r,c){
  const {nr,nc}=tableDims(o),s=getCellStyle(o,r,c),emph=(o.hasHeader!==false&&r===0)||(o.totalRow&&r===nr-1)||(o.firstColumn&&c===0)||(o.lastColumn&&c===nc-1);
  const bandRows=o.bandedRows??(o.tableStyle==='striped'),band=(bandRows&&r%2===0)||(o.bandedCols&&c%2===1);
  const fill=s.fill|| (emph?(o.headerColor||'#087d82'):band?(o.bandColor||'#edf4f7'):(o.bodyColor||'#ffffff'));
  return {fill,color:s.color||(emph?colorContrast(fill):o.color||'#24334c'),font:s.font||o.font||'Arial',size:s.size||o.size||22,bold:s.bold??(emph||!!o.bold),italic:s.italic??!!o.italic,underline:s.underline??!!o.underline,strike:s.strike??!!o.strike,align:s.align||o.align||'left',valign:s.valign||o.valign||'middle',marks:s.marks||[],textColors:s.textColors||[]};
}
function cellLayout(c,o,r,k){
 const {nr,nc}=tableDims(o),w=o.w/nc,h=o.h/nr,a=cellAppearance(o,r,k),value=String(o.rows[r]?.[k]??''),pad=Math.max(.6,Math.min(5,w*.09,h*.14)),avail=Math.max(1,w-pad*2),high=Math.max(1,h-pad*2);
 let size=Math.max(2.5,Math.min(Number(a.size)||12,h*.74)),lh,lines;
 do{c.font=font(a,size);lh=size*1.18;lines=textLines(c,value,avail);if(lines.length*lh<=high||size<=2.5)break;size=Math.max(2.5,size-.5)}while(true);
 const count=Math.min(lines.length,Math.max(1,Math.floor(high/lh))),ty=a.valign==='top'?pad:a.valign==='bottom'?Math.max(pad,h-count*lh-pad):Math.max(pad,(h-count*lh)/2);
 return {...a,size,lh,lines,count,ty,pad,x:k*w,y:r*h,w,h,value}
}
function edgeMatches(mode,type,outer,side){
  return mode==='all'||mode==='outside'&&outer||mode==='inside'&&!outer||mode==='horizontal'&&type==='h'||mode==='vertical'&&type==='v'||mode==='insideH'&&type==='h'&&!outer||mode==='insideV'&&type==='v'&&!outer||mode===side;
}
function edgeDefault(o,type,r,c){
  const {nr,nc}=tableDims(o),outer=type==='h'?(r===0||r===nr):(c===0||c===nc),side=type==='h'?(r===0?'top':r===nr?'bottom':''):(c===0?'left':c===nc?'right':'');
  const mode=o.borderMode||(o.tableStyle==='minimal'?'horizontal':'all');
  return edgeMatches(mode,type,outer,side)?{color:o.borderColor||'#a9bcc6',width:o.borderWeight??1.5,style:o.borderStyle||'solid'}:null;
}
function getEdge(o,type,r,c){const key=type+':'+r+':'+c;return o.borderEdges&&Object.prototype.hasOwnProperty.call(o.borderEdges,key)?o.borderEdges[key]:edgeDefault(o,type,r,c);}
function drawTableEdge(c,e,x1,y1,x2,y2){
  if(!e||!(e.width>0))return;c.save();c.strokeStyle=e.color;c.lineWidth=e.width;c.lineCap='butt';
  c.setLineDash(e.style==='dashed'?[e.width*4,e.width*3]:e.style==='dotted'?[e.width,Math.max(2,e.width*2)]:[]);
  if(e.style==='double'){const d=Math.max(1,e.width*.65),horizontal=Math.abs(y2-y1)<1e-5;c.lineWidth=Math.max(.6,e.width*.6);for(const k of [-1,1]){c.beginPath();c.moveTo(x1+(horizontal?0:k*d),y1+(horizontal?k*d:0));c.lineTo(x2+(horizontal?0:k*d),y2+(horizontal?k*d:0));c.stroke();}}
  else{c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();}c.restore();
}
function tableObject(c,o,editing=null){
  const {nr,nc}=tableDims(o),cw=o.w/nc,rh=o.h/nr;c.save();c.beginPath();c.rect(0,0,o.w,o.h);c.clip();
  for(let r=0;r<nr;r++)for(let k=0;k<nc;k++){
    const a=cellLayout(c,o,r,k),x=a.x,y=a.y,colors=effectiveTextColors(a.value,a.textColors,a.color);
    c.fillStyle=a.fill;c.fillRect(x,y,cw,rh);c.save();c.beginPath();c.rect(x+a.pad/2,y+a.pad/2,Math.max(0,cw-a.pad),Math.max(0,rh-a.pad));c.clip();
    c.font=font(a,a.size);c.textBaseline='top';c.textAlign=a.align;const tx=a.align==='center'?x+cw/2:a.align==='right'?x+cw-a.pad:x+a.pad;
    for(let i=0;i<a.count;i++){
      let line=a.lines[i],text=line.text;
      if(i===a.count-1&&a.count<a.lines.length){while(text.length&&c.measureText(text+'…').width>cw-a.pad*2)text=text.slice(0,-1);text+='…';}
      const yy=y+a.ty+i*a.lh,tw=Math.min(c.measureText(text).width,Math.max(1,cw-a.pad*2)),left=a.align==='center'?tx-tw/2:a.align==='right'?tx-tw:tx;
      if(editing&&editing.r===r&&editing.c===k)continue;
      for(const m of safeMarks(a.marks,a.value.length)){const start=Math.max(m.start,line.start),end=Math.min(m.end,line.start+text.length,line.end);if(start<end){const px=left+c.measureText(line.text.slice(0,start-line.start)).width,px2=left+c.measureText(line.text.slice(0,end-line.start)).width;c.fillStyle=m.color;c.fillRect(px,yy,Math.max(1,px2-px),a.lh);}}
      drawColorLine(c,text,line.start,left,yy,colors,a.color,a.size,a.underline,a.strike,Math.max(1,cw-a.pad*2));
    }
    c.restore();
  }
  // Draw each shared edge once, so adjacent cells never double its thickness.
  for(let r=0;r<=nr;r++)for(let k=0;k<nc;k++)drawTableEdge(c,getEdge(o,'h',r,k),k*cw,r*rh,(k+1)*cw,r*rh);
  for(let r=0;r<nr;r++)for(let k=0;k<=nc;k++)drawTableEdge(c,getEdge(o,'v',r,k),k*cw,r*rh,k*cw,(r+1)*rh);
  c.restore();
}
function tableCellAt(o,p){const {nr,nc}=tableDims(o),q=host.local(o,p.x,p.y);if(q.x<0||q.y<0||q.x>o.w||q.y>o.h)return null;return {r:Math.min(nr-1,Math.floor(q.y/o.h*nr)),c:Math.min(nc-1,Math.floor(q.x/o.w*nc))};}
function allCells(o){const {nr,nc}=tableDims(o);return Array.from({length:nr},(_,r)=>Array.from({length:nc},(_,c)=>({r,c}))).flat();}
function scopeCells(o,scope,pick,anchor){const {nr,nc}=tableDims(o),a=anchor||{r:0,c:0};if(scope==='all')return allCells(o);if(scope==='row')return Array.from({length:nc},(_,c)=>({r:a.r,c}));if(scope==='column')return Array.from({length:nr},(_,r)=>({r,c:a.c}));if(scope==='selected'&&pick?.size)return [...pick].map(s=>{const [r,c]=s.split(':').map(Number);return {r,c};});return [a];}
function setTableBorders(o,cells,mode,e,replace=true){
  o.borderEdges||={};const sel=new Set(cells.map(p=>cellKey(p.r,p.c))),edges=new Map(),has=(r,c)=>sel.has(cellKey(r,c));
  for(const {r,c} of cells){
    edges.set('h:'+r+':'+c,{type:'h',outer:!has(r-1,c),side:!has(r-1,c)?'top':''});
    edges.set('h:'+(r+1)+':'+c,{type:'h',outer:!has(r+1,c),side:!has(r+1,c)?'bottom':''});
    edges.set('v:'+r+':'+c,{type:'v',outer:!has(r,c-1),side:!has(r,c-1)?'left':''});
    edges.set('v:'+r+':'+(c+1),{type:'v',outer:!has(r,c+1),side:!has(r,c+1)?'right':''});
  }
  for(const [key,v] of edges){if(mode==='none')o.borderEdges[key]=null;else if(edgeMatches(mode,v.type,v.outer,v.side))o.borderEdges[key]=clone(e);else if(replace)o.borderEdges[key]=null;}
}
function restructureTable(o,rr,cc){
  const oldRows=o.rows,oldStyles=o.cellStyles||{},oldEdges=o.borderEdges||{},styles={},edges={};
  o.rows=rr.map(r=>cc.map(c=>r===null||c===null?'':String(oldRows[r]?.[c]??'')));
  rr.forEach((r,i)=>cc.forEach((c,j)=>{if(r!==null&&c!==null&&oldStyles[cellKey(r,c)])styles[cellKey(i,j)]=clone(oldStyles[cellKey(r,c)]);}));
  const boundary=(arr,i)=>arr[i]!==undefined&&arr[i]!==null?arr[i]:i>0&&arr[i-1]!==null?arr[i-1]+1:null;
  const copy=(oldKey,newKey)=>{if(Object.prototype.hasOwnProperty.call(oldEdges,oldKey))edges[newKey]=clone(oldEdges[oldKey]);};
  for(let i=0;i<=rr.length;i++)for(let j=0;j<cc.length;j++){const r=boundary(rr,i),c=cc[j];if(r!==null&&c!==null)copy('h:'+r+':'+c,'h:'+i+':'+j);}
  for(let i=0;i<rr.length;i++)for(let j=0;j<=cc.length;j++){const r=rr[i],c=boundary(cc,j);if(r!==null&&c!==null)copy('v:'+r+':'+c,'v:'+i+':'+j);}
  o.cellStyles=styles;o.borderEdges=edges;
}
// Delete cells without discarding unselected values or per-cell formatting.
function clearCellWords(o,keys){
 const {nr,nc}=tableDims(o);let count=0;
 for(const key of keys){const [r,c]=key.split(':').map(Number);if(r<0||c<0||r>=nr||c>=nc||!Number.isInteger(r)||!Number.isInteger(c))continue;
  o.rows[r][c]='';setCellStyle(o,r,c,{marks:[],textColors:[]});count++;
 }
 return count;
}
function deleteTableCells(o,keys,keepEmpty=false){
 const {nr,nc}=tableDims(o),rr=Array.from({length:nr},(_,i)=>i),cc=Array.from({length:nc},(_,i)=>i);
 const picked=new Set(allCells(o).map(({r,c})=>cellKey(r,c)).filter(k=>keys.has(k))),count=picked.size,has=(r,c)=>picked.has(cellKey(r,c));
 if(!count)return {count:0,empty:false};
 if(count===nr*nc){
   if(!keepEmpty)return {count,empty:true};
   o.rows=[['']];o.cellStyles={};o.borderEdges={};o.w=Math.max(8,o.w/nc);o.h=Math.max(8,o.h/nr);return {count,empty:false};
 }
 // Fully selected rows and columns collapse. Other selected cells are removed
 // within their own row, shifting surviving cells left and padding blank slots.
 const rows=rr.filter(r=>!cc.every(c=>has(r,c))),cols=cc.filter(c=>!rows.every(r=>has(r,c)));
 const partial=rows.some(r=>cols.some(c=>has(r,c)));
 if(!partial)restructureTable(o,rows,cols);
 else{
   const oldRows=o.rows,oldStyles=o.cellStyles||{},oldEdges=o.borderEdges||{},newStyles={},newEdges={};
   const maps=rows.map(r=>cols.filter(c=>!has(r,c)));
   o.rows=rows.map((r,i)=>Array.from({length:cols.length},(_,j)=>maps[i][j]===undefined?'':String(oldRows[r][maps[i][j]]??'')));
   const copyEdge=(from,to)=>{if(Object.prototype.hasOwnProperty.call(oldEdges,from)&&!Object.prototype.hasOwnProperty.call(newEdges,to))newEdges[to]=clone(oldEdges[from]);};
   rows.forEach((r,i)=>maps[i].forEach((c,j)=>{
    if(oldStyles[cellKey(r,c)])newStyles[cellKey(i,j)]=clone(oldStyles[cellKey(r,c)]);
    copyEdge('h:'+r+':'+c,'h:'+i+':'+j);copyEdge('h:'+(r+1)+':'+c,'h:'+(i+1)+':'+j);
    copyEdge('v:'+r+':'+c,'v:'+i+':'+j);copyEdge('v:'+r+':'+(c+1),'v:'+i+':'+(j+1));
   }));
   o.cellStyles=newStyles;o.borderEdges=newEdges;
 }
 o.w=Math.max(8,o.w*cols.length/nc);o.h=Math.max(8,o.h*rows.length/nr);
 return {count,empty:false};
}
function expandTable(o,nr,nc){const d=tableDims(o);restructureTable(o,Array.from({length:nr},(_,i)=>i<d.nr?i:null),Array.from({length:nc},(_,i)=>i<d.nc?i:null));}
function fitTableGeometry(o){const {nr,nc}=tableDims(o),p=host.page(),maxW=Math.max(8,p.w-16),maxH=Math.max(8,p.h-16);o.w=Math.min(maxW,Math.max(o.w||0,nc*66,Math.min(240,maxW)));o.h=Math.min(maxH,Math.max(o.h||0,nr*28,Math.min(80,maxH)));if(Number.isFinite(o.x))o.x=clamp(o.x,0,Math.max(0,p.w-o.w));if(Number.isFinite(o.y))o.y=clamp(o.y,0,Math.max(0,p.h-o.h));}
const CHART_PALETTES={
  original:['#087d82','#e29b52','#6587bb','#9d78c4','#d56c7c','#76a467','#4ba9bf','#b18a60'],
  ocean:['#124d78','#2588a1','#4eafbf','#739bd5','#304d96','#62b9b0'],
  pastel:['#85b9e1','#efb0bc','#b7d6a3','#e4ca8b','#b6abe3','#95cdd0'],
  sunset:['#bd5642','#ed9b56','#efc56a','#9f6595','#ca7389','#7a639b'],
  forest:['#286d61','#4b967b','#85b05d','#d0bc6b','#507e8f','#93b8a1'],
  mono:['#254d78','#436f9f','#6192bf','#80afcf','#a8c6df','#cbdde9']
};
function chartColors(o){const p=CHART_PALETTES[o.paletteName]||CHART_PALETTES.original;return (o.data||[]).map((_,i)=>o.pointColors?.[i]|| (i===0&&o.accent?o.accent:p[i%p.length]));}
function chartDefaults(o){return {...o,kind:o.kind||'bar',title:o.title??'My chart',font:o.font||'Arial',titleSize:o.titleSize||18,labelSize:o.labelSize||11,chartBackground:o.chartBackground||'#ffffff',color:o.color||'#24334c',paletteName:o.paletteName||'original',accent:o.accent||'#087d82',showValues:o.showValues!==false,showCategory:o.showCategory!==false,showGrid:o.showGrid!==false,showAxes:o.showAxes!==false,showLegend:o.showLegend??['pie','doughnut'].includes(o.kind),legendPosition:o.legendPosition||'right',showPercent:!!o.showPercent,axisX:o.axisX||'',axisY:o.axisY||'',lineWeight:o.lineWeight||3,markerSize:o.markerSize??4,chartBorder:o.chartBorder||'#a7b6c6',chartBorderWeight:o.chartBorderWeight??0,pointColors:clone(o.pointColors||{})};}
function chartObject(c,source){
  const o=chartDefaults(source),w=o.w,h=o.h,rows=o.data||[],colors=chartColors(o),n=rows.length,pie=['pie','doughnut'].includes(o.kind);
  const fontSize=Math.max(3,Math.min(o.labelSize,w/18,h/9)),titleSize=Math.max(5,Math.min(o.titleSize,w/10,h/5)),fmt=v=>Number(v.toPrecision(6)).toString(),titleH=o.title?titleSize+18:10;
  c.save();c.beginPath();c.rect(0,0,w,h);c.clip();c.fillStyle=o.chartBackground;c.fillRect(0,0,w,h);
  if(o.chartBorderWeight){c.strokeStyle=o.chartBorder;c.lineWidth=o.chartBorderWeight;c.strokeRect(c.lineWidth/2,c.lineWidth/2,w-c.lineWidth,h-c.lineWidth);}
  c.fillStyle=o.color;c.font='bold '+titleSize+'px "'+o.font+'"';c.textAlign='center';c.textBaseline='middle';if(o.title)c.fillText(o.title,w/2,titleH/2,Math.max(1,w-20));
  if(!n||w<24||h<24){c.restore();return;}
  const legendRight=o.showLegend&&o.legendPosition==='right',legendBottom=o.showLegend&&!legendRight,legendWidth=legendRight?Math.min(w*.38,Math.max(88,w*.32)):0;
  const legendCols=Math.max(1,Math.floor((w-20)/Math.max(90,fontSize*8))),legendRows=Math.ceil(n/legendCols),legendHeight=legendBottom?Math.min(h*.37,legendRows*(fontSize+7)+10):0;
  let plotW=w-legendWidth,plotBottom=h-legendHeight;
  c.font=fontSize+'px "'+o.font+'"';
  if(pie){
    const total=rows.reduce((sum,r)=>sum+Math.max(0,r[1]),0),cx=plotW/2,cy=(titleH+plotBottom)/2,r=Math.max(3,Math.min(plotW*.43,(plotBottom-titleH)*.43));
    let a=-Math.PI/2;
    rows.forEach(([label,v],i)=>{const sweep=total?Math.max(0,v)/total*Math.PI*2:0,mid=a+sweep/2;c.fillStyle=colors[i];c.beginPath();c.moveTo(cx,cy);c.arc(cx,cy,r,a,a+sweep);c.closePath();c.fill();a+=sweep;
      if(o.showValues&&sweep>.23){const vv=o.showPercent&&total?Math.round(v/total*1000)/10+'%':fmt(v),rr=r*(o.kind==='doughnut'?.78:.61);c.fillStyle=colorContrast(colors[i]);c.textAlign='center';c.fillText(vv,cx+Math.cos(mid)*rr,cy+Math.sin(mid)*rr,Math.max(1,r*.7));}
    });
    if(o.kind==='doughnut'){c.fillStyle=o.chartBackground;c.beginPath();c.arc(cx,cy,r*.54,0,Math.PI*2);c.fill();c.fillStyle=o.color;c.font='bold '+Math.min(titleSize,r*.38)+'px "'+o.font+'"';c.textAlign='center';c.fillText(fmt(total),cx,cy,r);}
  }else{
    const min=Math.min(0,...rows.map(r=>r[1])),max=Math.max(min===0?1:0,...rows.map(r=>r[1])),span=max-min||1;
    const axisMargin=o.axisY?fontSize+14:0;
    const L=o.kind==='horizontal'?Math.min(plotW*.42,Math.max(55,fontSize*5)+axisMargin):Math.max(40,fontSize*3.5)+axisMargin;
    const R=plotW-(o.kind==='horizontal'&&o.showValues?Math.max(28,fontSize*2.2):22),T=titleH+9,B=plotBottom-(o.showCategory?fontSize+18:12)-(o.axisX?fontSize+10:0);
    if(R>L+10&&B>T+10){
      c.font=fontSize+'px "'+o.font+'"';c.lineWidth=1;c.textBaseline='middle';
      if(o.kind==='horizontal'){
        const scale=v=>L+(v-min)/span*(R-L),zero=scale(0),step=(B-T)/n;
        c.font=Math.max(7,Math.min(fontSize,step*.6))+'px "'+o.font+'"';
        if(o.showGrid||o.showAxes)for(let i=0;i<=4;i++){const v=min+span*i/4,x=scale(v);if(o.showGrid){c.strokeStyle='#dce4ef';c.beginPath();c.moveTo(x,T);c.lineTo(x,B);c.stroke();}if(o.showAxes){c.fillStyle=o.color;c.textAlign='center';c.fillText(fmt(v),x,B+fontSize*.65+3,Math.max(1,(R-L)/4));}}
        if(o.showAxes){c.strokeStyle='#8090a4';c.beginPath();c.moveTo(zero,T);c.lineTo(zero,B);c.stroke();}
        rows.forEach(([label,v],i)=>{const y=T+(i+.5)*step,x=scale(v);c.fillStyle=o.color;c.textAlign='right';if(o.showCategory)c.fillText(label,L-7,y,Math.max(1,L-axisMargin-10));c.fillStyle=colors[i];c.fillRect(Math.min(x,zero),y-step*.29,Math.max(1,Math.abs(x-zero)),step*.58);if(o.showValues){c.fillStyle=o.color;c.textAlign=v>=0?'left':'right';c.fillText(fmt(v),x+(v>=0?4:-4),y,Math.max(1,fontSize*4));}});
      }else{
        const scale=v=>B-(v-min)/span*(B-T),zero=scale(0),step=(R-L)/n;
        for(let i=0;i<=4;i++){const v=min+span*i/4,y=scale(v);if(o.showGrid){c.strokeStyle='#dce4ef';c.beginPath();c.moveTo(L,y);c.lineTo(R,y);c.stroke();}if(o.showAxes){c.fillStyle=o.color;c.textAlign='right';c.fillText(fmt(Number(v.toFixed(3))),L-5,y,Math.max(1,L-10));}}
        if(o.showAxes){c.strokeStyle='#8090a4';c.beginPath();c.moveTo(L,zero);c.lineTo(R,zero);c.stroke();}
        if(o.kind==='line'||o.kind==='area'){
          const trace=()=>{c.beginPath();rows.forEach((r,i)=>{const x=L+(i+.5)*step,y=scale(r[1]);i?c.lineTo(x,y):c.moveTo(x,y);});};trace();
          if(o.kind==='area'){c.lineTo(L+(n-.5)*step,zero);c.lineTo(L+.5*step,zero);c.closePath();c.fillStyle=o.accent;c.save();c.globalAlpha*=.22;c.fill();c.restore();trace();}
          c.strokeStyle=o.accent;c.lineWidth=o.lineWeight;c.lineJoin='round';c.stroke();
        }
        rows.forEach(([label,v],i)=>{const x=L+(i+.5)*step,y=scale(v);c.fillStyle=colors[i];if(o.kind==='bar')c.fillRect(x-step*.3,Math.min(y,zero),step*.6,Math.max(1,Math.abs(zero-y)));else if(o.markerSize>0){c.beginPath();c.arc(x,y,o.markerSize,0,Math.PI*2);c.fill();}c.fillStyle=o.color;c.textAlign='center';if(o.showCategory)c.fillText(label,x,B+fontSize*.65+5,Math.max(1,step-3));if(o.showValues)c.fillText(fmt(v),x,y+(v>=0?-fontSize*.75:fontSize*.75),Math.max(1,step-3));});
      }
      c.font='bold '+fontSize+'px "'+o.font+'"';c.fillStyle=o.color;c.textAlign='center';if(o.axisX)c.fillText(o.axisX,(L+R)/2,plotBottom-8,Math.max(1,R-L));
      if(o.axisY){c.save();c.translate(10,(T+B)/2);c.rotate(-Math.PI/2);c.fillText(o.axisY,0,0,Math.max(1,B-T));c.restore();}
    }
  }
  if(o.showLegend){
    c.font=fontSize+'px "'+o.font+'"';c.textAlign='left';c.textBaseline='middle';
    rows.forEach(([label,v],i)=>{
      let x,y,available;
      if(legendRight){const stride=Math.min(fontSize+8,(plotBottom-titleH-10)/n);x=plotW+5;y=titleH+7+i*stride+stride/2;available=w-x-17;}
      else{const col=i%legendCols,row=Math.floor(i/legendCols),cell=(w-20)/legendCols;x=10+col*cell;y=plotBottom+8+row*(fontSize+7)+fontSize/2;available=cell-17;if(y>h-5)return;}
      const swatch=Math.max(5,Math.min(11,fontSize*.8));c.fillStyle=colors[i];c.fillRect(x,y-swatch/2,swatch,swatch);c.fillStyle=o.color;c.fillText(label,x+swatch+5,y,Math.max(1,available));
    });
  }
  c.restore();
}
function listRows(value){
  let offset=0;
  return String(value).split('\n').map(text=>{
    const indent=text.match(/^[ \t]*/)[0],match=text.slice(indent.length).match(/^(?:•(?: |$)|(\d+)\. )/);
    const marker=match?.[0]||'',kind=match?(match[1]===undefined?'bullet':'number'):'none';
    const row={text,start:offset,indent,marker,kind,number:match?.[1]?Number(match[1]):0};
    offset+=text.length+1;return row;
  });
}
function listRowHasText(row){
  return !!row.text.slice(row.indent.length+row.marker.length).trim();
}
function selectedListRows(rows,start,end){
  const first=rows.findIndex((r,i)=>i===rows.length-1||rows[i+1].start>start);
  const last=end===start?first:rows.findIndex((r,i)=>i===rows.length-1||rows[i+1].start>=end);
  return [Math.max(0,first),Math.max(first,last)];
}
function applyListEdits(result,edits){
  let {value,marks,textColors,start,end}=result;
  for(const edit of edits.slice().sort((a,b)=>b.start-a.start)){
    const next=value.slice(0,edit.start)+edit.text+value.slice(edit.end);
    const delta=edit.text.length-(edit.end-edit.start);
    const move=p=>p<edit.start?p:p>=edit.end?p+delta:edit.start+edit.text.length;
    const exact={start:edit.start,oldEnd:edit.end,newEnd:edit.start+edit.text.length};marks=remapMarks(marks,value,next,exact);textColors=remapMarks(textColors,value,next,exact);start=move(start);end=move(end);value=next;
  }
  return {value,marks,textColors,start,end};
}
function prefixEdit(row,marker){
  return {start:row.start+row.indent.length,end:row.start+row.indent.length+row.marker.length,text:marker};
}
// Only renumber numbered runs touching the changed lines, leaving unrelated
// existing lists and other text untouched.
function numberedListEdits(rows,first,last){
  const edits=[];
  for(let i=0;i<rows.length;){
    if(rows[i].kind!=='number'||!listRowHasText(rows[i])){i++;continue;}
    const from=i,items=[];
    while(i<rows.length){
      const row=rows[i];
      if(!listRowHasText(row)){i++;continue;}
      if(row.kind!=='number')break;
      items.push(i++);
    }
    let before=from;while(before>0&&!listRowHasText(rows[before-1]))before--;
    if(i-1<first-1||before>last+1)continue;
    items.forEach((k,n)=>{const marker=(n+1)+'. ';if(rows[k].marker!==marker)edits.push(prefixEdit(rows[k],marker));});
  }
  return edits;
}
// Remove the actual marker characters, rather than hiding them with styling.
// Keep the newline/indentation and remap foreground colors and highlights.
function removeEmptyListMarkers(result){
  const rows=listRows(result.value),edits=rows.filter(row=>row.marker&&!listRowHasText(row)).map(row=>prefixEdit(row,''));
  if(!edits.length)return result;
  const changed=applyListEdits(result,edits);
  const affected=rows.map((row,i)=>row.marker&&!listRowHasText(row)?i:-1).filter(i=>i>=0);
  return applyListEdits(changed,numberedListEdits(listRows(changed.value),affected[0],affected.at(-1)));
}
function cleanListValue(value,marks,textColors){
  return removeEmptyListMarkers({value,marks,textColors,start:0,end:0});
}
function normalizeListDeletion(oldValue,newValue,marks,area,textColors,typingColor,before,editing){
  const start=area.selectionStart,end=area.selectionEnd;
  let exact;
  if(before?.value===oldValue){
    let a=before.start,b=before.end;
    if(before.type?.startsWith('delete')&&a===b&&oldValue.length>newValue.length){
      a=Math.min(a,start);b=a+oldValue.length-newValue.length;
    }
    const c=a+newValue.length-oldValue.length+(b-a);
    if(c>=a&&oldValue.slice(0,a)===newValue.slice(0,a)&&oldValue.slice(b)===newValue.slice(c))exact={start:a,oldEnd:b,newEnd:c};
  }
  let colors=remapMarks(textColors,oldValue,newValue,exact);
  if(typingColor){
    let a=0;while(a<oldValue.length&&a<newValue.length&&oldValue[a]===newValue[a])a++;
    let b=oldValue.length,c=newValue.length;while(b>a&&c>a&&oldValue[b-1]===newValue[c-1]){b--;c--;}
    if(exact){a=exact.start;c=exact.newEnd;}
    if(c>a)colors=setMarkRange(colors,newValue.length,a,c,typingColor);
  }
  let result={value:newValue,marks:remapMarks(marks,oldValue,newValue,exact),textColors:colors,start,end};
  const oldRows=listRows(oldValue);let rows=listRows(result.value);
  let [first,last]=selectedListRows(rows,start,end);
  const pending=editing?.pendingList;
  let structural=rows.length!==oldRows.length||oldRows.filter(r=>r.kind==='number').length!==rows.filter(r=>r.kind==='number').length;
  // If backspace removed the last character of a number marker's spacing,
  // recognize the remaining bare "1." only in an existing numbered list.
  if(before?.type?.startsWith('delete')&&first===last&&oldRows[first]?.kind==='number'&&rows[first]?.kind==='none'&&/^[ \t]*\d+\.[ \t]*$/.test(rows[first].text)){
    const row=rows[first];
    result=applyListEdits(result,[{start:row.start+row.indent.length,end:row.start+row.text.length,text:''}]);
    rows=listRows(result.value);structural=true;
    if(editing)editing.pendingList={kind:'number',row:first};
  }
  if(editing&&before&&['insertLineBreak','insertParagraph'].includes(before.type)&&rows.length>oldRows.length){
    const [oldFirst,oldLast]=selectedListRows(oldRows,before.start,before.end),oldRow=oldRows[oldFirst];
    if(oldFirst===oldLast&&oldRow?.kind!=='none'&&oldRow&&first===oldFirst+1){
      const row=rows[first];
      if(row.kind==='none'&&listRowHasText(row)){
        result=applyListEdits(result,[prefixEdit(row,oldRow.kind==='bullet'?'• ':'1. ')]);
        rows=listRows(result.value);editing.pendingList=null;structural=true;
      }else if(row.kind==='none')editing.pendingList={kind:oldRow.kind,row:first};
    }
  }
  const empty=rows[first];
  if(editing&&first===last&&empty?.marker&&!listRowHasText(empty))editing.pendingList={kind:empty.kind,row:first};
  if(editing&&pending&&first===last&&first===pending.row&&rows[first]?.kind==='none'&&listRowHasText(rows[first])){
    result=applyListEdits(result,[prefixEdit(rows[first],pending.kind==='bullet'?'• ':'1. ')]);
    editing.pendingList=null;structural=true;
  }else if(editing&&pending&&(first!==last||first!==pending.row))editing.pendingList=null;
  const cleaned=removeEmptyListMarkers(result);if(cleaned.value!==result.value)structural=true;result=cleaned;
  if(structural){
    rows=listRows(result.value);[first,last]=selectedListRows(rows,result.start,result.end);
    result=applyListEdits(result,numberedListEdits(rows,first,last));
  }
  if(result.value!==newValue){area.value=result.value;area.setSelectionRange(result.start,result.end);}
  return result;
}

const OBJECT_CLIPBOARD_MIME='application/x-paperwork-object+json',TABLE_CLIPBOARD_MIME='application/x-paperwork-table+json',CELL_CLIPBOARD_MIME='application/x-paperwork-cells+json';
const OBJECT_NAMES={text:'Text',sticky:'Sticky note',image:'Image',table:'Table',chart:'Chart',pen:'Drawing',highlight:'Highlight',rect:'Rectangle',ellipse:'Ellipse',line:'Line',arrow:'Arrow'};
function tableClipboardText(table){return table.rows.map(row=>row.join('\t')).join('\n');}
function objectClipboardText(o){
  if(o.type==='table')return tableClipboardText(o);
  if(o.type==='text')return o.text;
  return 'Paperwork — '+(OBJECT_NAMES[o.type]||'Object')+' ['+o.id+']';
}
function cellsClipboardText(block){return block.map(row=>row.map(cell=>cell?.text??'').join('\t')).join('\n');}
function clipboardPlain(payload){return payload.kind==='words'?payload.value:payload.kind==='cells'?cellsClipboardText(payload.value):objectClipboardText(payload.value);}
function clipboardText(value){return String(value??'').replace(/\r\n/g,'\n');}
function rememberCopiedObject(o){
  objectClipboard=clone(o);latestClipboard={kind:'object',value:objectClipboard};
  if(o.type==='table')tableClipboard=clone(o);
  updateButtons();status((OBJECT_NAMES[o.type]||'Object')+' copied');
  return objectClipboard;
}
function addCellRange(initial,a,b){
  const picked=new Set(initial);
  for(let r=Math.min(a.r,b.r);r<=Math.max(a.r,b.r);r++)for(let c=Math.min(a.c,b.c);c<=Math.max(a.c,b.c);c++)picked.add(cellKey(r,c));
  return picked;
}
function cellSelectionBlock(o,keys){
  const {nr,nc}=tableDims(o),points=[...keys].map(k=>k.split(':').map(Number)).filter(([r,c])=>Number.isInteger(r)&&Number.isInteger(c)&&r>=0&&c>=0&&r<nr&&c<nc);
  if(!points.length)return null;
  const minR=Math.min(...points.map(p=>p[0])),maxR=Math.max(...points.map(p=>p[0])),minC=Math.min(...points.map(p=>p[1])),maxC=Math.max(...points.map(p=>p[1]));
  return Array.from({length:maxR-minR+1},(_,i)=>Array.from({length:maxC-minC+1},(_,j)=>{
    const r=minR+i,c=minC+j;if(!keys.has(cellKey(r,c)))return null;
    // Capture effective formatting, including inherited header/banded colors.
    const style=clone(cellAppearance(o,r,c)),edges={top:clone(getEdge(o,'h',r,c)),bottom:clone(getEdge(o,'h',r+1,c)),left:clone(getEdge(o,'v',r,c)),right:clone(getEdge(o,'v',r,c+1))};
    return {text:o.rows[r]?.[c]??'',style,edges};
  }));
}
function validCellBlock(b){return Array.isArray(b)&&b.length>0&&b.length<=30&&b.every(row=>Array.isArray(row)&&row.length>0&&row.length<=20&&row.every(v=>v===null||v&&typeof v.text==='string'&&v.text.length<=5000&&v.style&&typeof v.style==='object'&&!Array.isArray(v.style)))&&b.some(row=>row.some(Boolean));}
function rememberCopiedCells(block){
  if(!validCellBlock(block))return null;
  cellClipboard=clone(block);latestClipboard={kind:'cells',value:cellClipboard};updateButtons();
  status(block.flat().filter(Boolean).length+' cell(s) copied');return latestClipboard;
}
function cellBlockFromTable(o){return cellSelectionBlock(o,new Set(allCells(o).map(({r,c})=>cellKey(r,c))));}
function wordsFromCells(o,keys){
  const {nr,nc}=tableDims(o),words=[];
  for(let r=0;r<nr;r++)for(let c=0;c<nc;c++)if(keys.has(cellKey(r,c)))words.push(o.rows[r]?.[c]??'');
  return words.join('\n');
}
function rememberCopiedWords(value){
  latestClipboard={kind:'words',value:String(value??'')};updateButtons();status('Words copied (text only)');return latestClipboard;
}
function copyCellsOrWords(o,keys,kind,area=null){
  if(!keys.size)return null;
  if(kind==='words'){
    const selectedText=area&&keys.size===1&&area.selectionStart!==area.selectionEnd?area.value.slice(area.selectionStart,area.selectionEnd):null;
    return rememberCopiedWords(selectedText??wordsFromCells(o,keys));
  }
  return rememberCopiedCells(cellSelectionBlock(o,keys));
}
let clipboardCopySerial=0;
function writeNativeClipboard(e,payload){
  if(!payload||!e.clipboardData)return false;
  const data=e.clipboardData;
  try{data.setData('text/plain',clipboardPlain(payload));}catch{}
  if(payload.kind!=='words')try{data.setData(payload.kind==='cells'?CELL_CLIPBOARD_MIME:OBJECT_CLIPBOARD_MIME,JSON.stringify(payload.value));}catch{}
  if(payload.kind==='object'&&payload.value.type==='table')try{data.setData(TABLE_CLIPBOARD_MIME,JSON.stringify(payload.value));}catch{}
  clipboardCopySerial++;e.preventDefault();return true;
}
function writeClipboardButton(payload){
  if(!payload)return;try{navigator.clipboard?.writeText(clipboardPlain(payload)).catch(()=>{});}catch{}
}
// Some browsers omit a native copy event when the canvas, rather than
// selectable HTML text, has focus. Prepare the in-app data on the keyboard
// shortcut and write the system clipboard only if the native event did not run.
function fallbackCopyShortcut(payload){
  if(!payload)return;
  const before=clipboardCopySerial;
  setTimeout(()=>{if(before===clipboardCopySerial)writeClipboardButton(payload);},0);
}
function clipboardImage(data){
  if(!data)return null;
  return [...(data.items||[])].find(i=>i.kind==='file'&&i.type.startsWith('image/'))?.getAsFile()||[...(data.files||[])].find(f=>f.type.startsWith('image/'))||null;
}
function richClipboard(data){
  if(!data)return latestClipboard;
  try{
    const cells=data.getData(CELL_CLIPBOARD_MIME)||data.getData('application/x-whiteboard-studio-cells+json');
    if(cells){const block=JSON.parse(cells);if(validCellBlock(block))return {kind:'cells',value:block};}
  }catch{}
  try{
    const raw=data.getData(OBJECT_CLIPBOARD_MIME)||data.getData(TABLE_CLIPBOARD_MIME);
    if(raw){const o=JSON.parse(raw);if(o&&host.validObject(o))return {kind:'object',value:o};}
  }catch{}
  // Actual copied photos take precedence over the memorized rich clipboard.
  if(clipboardImage(data))return null;
  if(latestClipboard){
    let plain='';try{plain=data.getData('text/plain');}catch{}
    if((data.types?.length===0)||clipboardText(plain)===clipboardText(clipboardPlain(latestClipboard))&&(plain!==''||Array.from(data.types||[]).includes('text/plain')))return latestClipboard;
  }
  return null;
}
function pastedMatrix(data){
  const raw=data?.getData('text/plain')||'';
  return raw.includes('\t')?clipboardText(raw).replace(/\n$/,'').split('\n').map(line=>line.split('\t')):null;
}
function pasteRichCellsAt(o,r,c,block){
  if(!validCellBlock(block))return false;
  const d=tableDims(o),nr=Math.min(30,Math.max(d.nr,r+block.length)),nc=Math.min(20,Math.max(d.nc,c+Math.max(...block.map(row=>row.length))));
  if(nr!==d.nr||nc!==d.nc){expandTable(o,nr,nc);fitTableGeometry(o);}
  o.cellStyles||={};o.borderEdges||={};
  block.forEach((row,i)=>row.forEach((cell,j)=>{
    const y=r+i,x=c+j;if(!cell||y>=nr||x>=nc)return;
    const style={};
    for(const k of ['fill','color','font','size','bold','italic','underline','strike','align','valign','marks','textColors'])if(cell.style[k]!==undefined)style[k]=clone(cell.style[k]);
    const clean=cleanListValue(cell.text.slice(0,5000),style.marks,style.textColors);o.rows[y][x]=clean.value;
    if(clean.marks!==undefined)style.marks=clean.marks;if(clean.textColors!==undefined)style.textColors=clean.textColors;
    o.cellStyles[cellKey(y,x)]=style;
    if(cell.edges&&typeof cell.edges==='object')for(const [side,key] of [['top','h:'+y+':'+x],['bottom','h:'+(y+1)+':'+x],['left','v:'+y+':'+x],['right','v:'+y+':'+(x+1)]]){
      if(Object.prototype.hasOwnProperty.call(cell.edges,side)){const edge=cell.edges[side];if(edge===null)o.borderEdges[key]=null;else if(edge&&typeof edge.color==='string'&&Number.isFinite(edge.width))o.borderEdges[key]={color:edge.color,width:edge.width,style:edge.style||'solid'};}
    }
  }));
  return true;
}
function pasteCellsAt(o,r,c,rows){
  const d=tableDims(o),nr=Math.min(30,Math.max(d.nr,r+rows.length)),nc=Math.min(20,Math.max(d.nc,c+Math.max(...rows.map(a=>a.length))));
  if(nr!==d.nr||nc!==d.nc){expandTable(o,nr,nc);fitTableGeometry(o);}
  rows.forEach((row,i)=>row.forEach((v,k)=>{if(r+i<nr&&c+k<nc){o.rows[r+i][c+k]=cleanListValue(String(v).slice(0,5000)).value;setCellStyle(o,r+i,c+k,{marks:[],textColors:[]});}}));
}
const tableTemplates=[
 {key:'blank',name:'Blank table',rows:[['','',''],['','',''],['','',''],['','','']],tableStyle:'grid',hasHeader:false,headerColor:'#087d82'},
 {key:'comparison',name:'Comparison',rows:[['Feature','Option A','Option B'],['Price','',''],['Benefits','',''],['Limitations','','']],tableStyle:'striped',hasHeader:true,headerColor:'#087d82'},
 {key:'checklist',name:'Checklist',rows:[['Done','Task','Notes'],['☐','',''],['☐','',''],['☐','',''],['☐','','']],tableStyle:'minimal',hasHeader:true,headerColor:'#286c8d'},
 {key:'weekly',name:'Weekly planner',rows:[['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],['','','','','','',''],['','','','','','',''],['','','','','','','']],tableStyle:'cards',hasHeader:true,headerColor:'#6379ad'},
 {key:'notes',name:'Study notes',rows:[['Topic','Definition','Example'],['','',''],['','',''],['','','']],tableStyle:'striped',hasHeader:true,headerColor:'#316b93'},
 {key:'pros',name:'Pros and cons',rows:[['Pros','Cons'],['',''],['',''],['','']],tableStyle:'grid',hasHeader:true,headerColor:'#567958'},
 {key:'schedule',name:'Schedule',rows:[['Time','Activity','Location'],['9:00 AM','',''],['10:00 AM','',''],['11:00 AM','',''],['12:00 PM','','']],tableStyle:'striped',hasHeader:true,headerColor:'#a56749'},
 {key:'inventory',name:'Inventory',rows:[['Item','Qty','Status','Notes'],['','','',''],['','','',''],['','','','']],tableStyle:'grid',hasHeader:true,headerColor:'#6d618d'}
];
const chartTemplates=[['bar','Column chart'],['horizontal','Horizontal bar'],['line','Line chart'],['area','Area chart'],['pie','Pie chart'],['doughnut','Doughnut chart']];
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;}
function plainButton(text,fn){const b=el('button','',text);b.type='button';b.onclick=fn;return b;}
function labelField(label,input){const l=el('label','',label);l.append(input);return l;}
function fieldInput(type,value){const input=el('input');input.type=type;input.value=value;return input;}
function fieldSelect(options,value){const input=el('select');for(const [v,t] of options){const o=el('option','',t);o.value=v;input.append(o);}input.value=value;return input;}
function templateDialog(title,cb,applyText){const dlg=$('structureDialog');dlg.oncopy=null;dlg.onpaste=null;dlg.onkeydown=null;dlg.classList.remove('full-designer');$('editorTitle').textContent=title;$('applyEditor').textContent=applyText;$('editorFields').replaceChildren();editorCallback=cb;return $('editorFields');}
function galleryPreview(draw){const cv=el('canvas');cv.width=360;cv.height=200;cv.setAttribute('aria-hidden','true');const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,360,200);c.save();c.translate(9,8);c.scale(342/620,184/350);draw(c);c.restore();return cv;}
function templateCard(name,key,preview,onClick){const b=el('button','template-card');b.type='button';b.dataset.template=key;b.setAttribute('aria-pressed','false');b.append(preview,el('span','',name));b.onclick=onClick;return b;}
function highlightTemplate(gallery,key){for(const b of gallery.children){const on=b.dataset.template===key;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));}}
function rectangular(rows){const cols=Math.max(1,...rows.map(r=>r.length));return rows.map(row=>Array.from({length:cols},(_,i)=>String(row[i]??'')));}
const SCOPE_OPTIONS=[['all','Entire table'],['selected','Selected cells'],['cell','Current cell'],['row','Current row'],['column','Current column']];
function designerShell(title,apply,callback){
  const f=templateDialog(title,callback,apply);$('structureDialog').classList.add('full-designer');const layout=el('div','designer-layout'),left=el('div','designer-options'),right=el('div','designer-preview');layout.append(left,right);f.append(layout);return {left,right};
}
function designSection(title,open=true){const box=el('details','design-section'),summary=el('summary','',title),body=el('div','design-section-body');box.open=open;box.append(summary,body);return {box,body};}
function controlsRow(...fields){const d=el('div','design-fields');d.append(...fields);return d;}
function checkboxControl(text,checked,fn){const i=fieldInput('checkbox','yes');i.checked=!!checked;i.onchange=()=>fn(i.checked);const l=el('label','design-check',text);l.append(i);return l;}
function control(label,type,value,on,options){const input=options?fieldSelect(options,String(value)):fieldInput(type,String(value));if(type==='number')input.step='any';input.oninput=()=>on(type==='number'?Number(input.value):input.value);input.onchange=input.oninput;return {label:labelField(label,input),input};}
function addDesignField(panel,label,type,value,on,options){const obj=control(label,type,value,on,options);panel.append(obj.label);return obj.input;}
function createPreview(title,help){const box=el('div','design-preview-box'),h=el('div','preview-heading',title),scroll=el('div','preview-scroll'),cv=el('canvas','designer-canvas');cv.width=900;cv.height=350;cv.setAttribute('aria-label',title);scroll.append(cv);box.append(h,el('p','preview-help',help),scroll);return {box,cv,scroll};}
function drawPreview(cv,o,draw){
  const w=Math.max(1,o.w),h=Math.max(1,o.h),pw=Math.max(180,Math.min(900,Math.round(1400*w/h))),ph=Math.max(45,Math.min(1400,Math.round(h/w*pw)));if(cv.width!==pw)cv.width=pw;if(cv.height!==ph)cv.height=ph;
  const c=cv.getContext('2d');c.clearRect(0,0,pw,ph);c.save();c.scale(pw/w,ph/h);draw(c,o);c.restore();return c;
}
function editTable(o){
  finishText();let draft=tableDefaults(o?clone(o):{...base('table',540,200),...style,size:12,rows:clone(tableTemplates[0].rows),hasHeader:false,tableStyle:'grid',...skinProps(TABLE_SKINS[0])});if(!o){draft.hasHeader=false;draft.bandedRows=false;}
  const draftDims=tableDims(draft);
  let anchor=o&&lastTableCell?.id===o.id?{r:clamp(lastTableCell.r,0,draftDims.nr-1),c:clamp(lastTableCell.c,0,draftDims.nc-1)}:{r:0,c:0},picked=new Set(o?host.pickedCells?.(o)||[]:[]),rangeAnchor={...anchor},activeInput=null,gridInputs=new Map();
  const {left,right}=designerShell(o?'Edit existing table':'Insert and design table',o?'Save changes':'Insert table',()=>{
    const result=tableDefaults(draft);if(o){snapshot();Object.assign(o,result,{id:o.id,type:'table'});host.resetCellSelection(true);changed();}else add({...result,id:id(),type:'table'});
  });
  const preview=createPreview('Live table preview','Click or tap any cells to select them, or drag over a range. Click again to deselect.');preview.cv.tabIndex=0;preview.cv.id='whiteboardTablePreview';gridInputs=new Map();
  const selectionMode={value:'multi'};const selectedLabel=el('div','selected-cell-status'),gridScroll=el('div','sheet-scroll designer-sheet'),gridActions=el('div','designer-actions'),count=el('span','sheet-count');
  let draftCopyKind='cells';
  const copyWordsBtn=plainButton('Copy words',()=>{draftCopyKind='words';selectionView();writeClipboardButton(copyDraftSelection());});
  const copyCellsBtn=plainButton('Copy cells',()=>{draftCopyKind='cells';selectionView();writeClipboardButton(copyDraftSelection());});
  for(const button of [copyWordsBtn,copyCellsBtn])button.addEventListener('pointerdown',e=>{if(document.activeElement?.matches?.('textarea.cell-editor'))e.preventDefault();});
  const editModeBtn=plainButton('Edit words',()=>switchSelectionMode('single'));
  const selectModeBtn=plainButton('Select multiple cells',()=>switchSelectionMode('multi'));
  const rangeModeBtn=plainButton('Select range',()=>switchSelectionMode('range'));
  const modes=el('div','designer-actions cell-copy-choices');modes.append(editModeBtn,selectModeBtn,rangeModeBtn);
  const clearSelectionBtn=plainButton('Clear selection',()=>{picked=new Set();selectionView();preview.cv.focus({preventScroll:true});});
  const deleteWordsBtn=plainButton('Delete words',()=>{if(!picked.size)return;clearCellWords(draft,picked);redrawGrid();preview.cv.focus({preventScroll:true});});deleteWordsBtn.className='danger';deleteWordsBtn.title='Clear cell words without changing the grid or formatting';
  const deleteCellsBtn=plainButton('Delete cells',deleteDraftCells);deleteCellsBtn.className='danger';deleteCellsBtn.title='Remove selected cells; full rows and columns collapse';
  const choices=el('div','designer-actions cell-copy-choices');choices.append(copyWordsBtn,copyCellsBtn,clearSelectionBtn,deleteWordsBtn,deleteCellsBtn);
  right.append(modes,choices,selectedLabel,preview.box,el('div','section-label','Edit table cells'),gridScroll,gridActions,el('p','preview-help','Ctrl+C copies the chosen words or cells. Ctrl+V pastes at the destination.'));
  function fixSelection(){const d=tableDims(draft);anchor={r:clamp(anchor.r,0,d.nr-1),c:clamp(anchor.c,0,d.nc-1)};rangeAnchor={...anchor};picked=new Set([cellKey(anchor.r,anchor.c)]);}
  function pickCell(r,c,event={}){const key=cellKey(r,c);if(event.shiftKey||selectionMode.value==='range'){picked=new Set();for(let i=Math.min(rangeAnchor.r,r);i<=Math.max(rangeAnchor.r,r);i++)for(let k=Math.min(rangeAnchor.c,c);k<=Math.max(rangeAnchor.c,c);k++)picked.add(cellKey(i,k));}else if(event.ctrlKey||event.metaKey||selectionMode.value==='multi'){if(picked.has(key))picked.delete(key);else picked.add(key);rangeAnchor={r,c};}else{picked=new Set([key]);rangeAnchor={r,c};}anchor={r,c};activeInput=gridInputs.get(key)||null;selectionView();}
  function switchSelectionMode(mode){
    if(selectionMode.value===mode)return;
    selectionMode.value=mode;
    if(mode==='multi'){picked=new Set();rangeAnchor={...anchor};draftCopyKind='cells';preview.cv.focus({preventScroll:true});}
    else{picked=new Set([cellKey(anchor.r,anchor.c)]);rangeAnchor={...anchor};if(mode==='single')gridInputs.get(cellKey(anchor.r,anchor.c))?.focus({preventScroll:true});else preview.cv.focus({preventScroll:true});}
    selectionView();
  }
  function selectionView(){
    editModeBtn.classList.toggle('active',selectionMode.value==='single');selectModeBtn.classList.toggle('active',selectionMode.value==='multi');
    editModeBtn.setAttribute('aria-pressed',String(selectionMode.value==='single'));selectModeBtn.setAttribute('aria-pressed',String(selectionMode.value==='multi'));rangeModeBtn.classList.toggle('active',selectionMode.value==='range');rangeModeBtn.setAttribute('aria-pressed',String(selectionMode.value==='range'));
    copyWordsBtn.disabled=copyCellsBtn.disabled=clearSelectionBtn.disabled=deleteWordsBtn.disabled=deleteCellsBtn.disabled=!picked.size;
    copyWordsBtn.classList.toggle('active',draftCopyKind==='words'&&!!picked.size);copyCellsBtn.classList.toggle('active',draftCopyKind==='cells'&&!!picked.size);
    const {nr,nc}=tableDims(draft);for(const [key,input] of gridInputs)input.parentElement?.classList.toggle('picked-cell',picked.has(key));selectedLabel.textContent=picked.size+' cell'+(picked.size===1?'':'s')+' selected · '+nr+' × '+nc;
    drawPreview(preview.cv,draft,(c,t)=>{tableObject(c,t);c.save();c.strokeStyle='#167bd1';c.fillStyle='#167bd12b';c.lineWidth=Math.max(1.5,t.w/400);c.setLineDash([5,3]);const cw=t.w/nc,rh=t.h/nr;for(const key of picked){const [r,k]=key.split(':').map(Number);c.fillRect(k*cw,r*rh,cw,rh);c.strokeRect(k*cw+2,r*rh+2,Math.max(0,cw-4),Math.max(0,rh-4));}c.restore();});
    count.textContent=nr+' rows × '+nc+' columns';
  }
  function adjustGridStyle(){
    for(const [key,inp] of gridInputs){const [r,c]=key.split(':').map(Number),a=cellAppearance(draft,r,c);Object.assign(inp.style,{background:a.fill,color:a.color,fontFamily:a.font,fontSize:clamp(a.size*.65,12,20)+'px',fontWeight:a.bold?'bold':'normal',fontStyle:a.italic?'italic':'normal',textAlign:a.align,textDecoration:[a.underline?'underline':'',a.strike?'line-through':''].filter(Boolean).join(' ')||'none'});}
    selectionView();
  }
  let draftDrag=null;
  function startDraftDrag(e,r,c,surface){
    const cell={r,c},initial=new Set(picked);
    pickCell(r,c,e);preview.cv.focus({preventScroll:true});
    if(selectionMode.value==='multi'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey){
      draftDrag={pointer:e.pointerId,surface,start:cell,end:cell,initial,dragged:false};
      try{surface.setPointerCapture(e.pointerId);}catch{}
    }
  }
  function moveDraftDrag(e,cell){
    const g=draftDrag;if(!g||g.pointer!==e.pointerId||!cell)return;
    if(cell.r===g.end.r&&cell.c===g.end.c)return;
    g.dragged=true;g.end=cell;picked=addCellRange(g.initial,g.start,cell);anchor=cell;activeInput=gridInputs.get(cellKey(cell.r,cell.c))||null;selectionView();
  }
  function finishDraftDrag(e){if(draftDrag?.pointer===e.pointerId)draftDrag=null;}
  for(const surface of [gridScroll,preview.cv]){
    surface.addEventListener('pointerup',finishDraftDrag);
    surface.addEventListener('pointercancel',finishDraftDrag);
    surface.addEventListener('lostpointercapture',finishDraftDrag);
  }
  gridScroll.addEventListener('pointermove',e=>{
    if(draftDrag?.surface!==gridScroll)return;
    const input=document.elementFromPoint(e.clientX,e.clientY)?.closest?.('textarea.cell-editor');
    const cell=input&&gridScroll.contains(input)?{r:Number(input.dataset.row),c:Number(input.dataset.col)}:null;moveDraftDrag(e,cell);
  });
  function redrawGrid(){
    const {nr,nc}=tableDims(draft);gridInputs=new Map();const table=el('table','cell-grid rich-cell-grid'),head=el('thead'),tr=el('tr');tr.append(el('th','',''));
    for(let c=0;c<nc;c++){const th=el('th'),b=plainButton(String.fromCharCode(65+c),()=>{anchor.c=c;picked=new Set(scopeCells(draft,'column',null,anchor).map(p=>cellKey(p.r,p.c)));selectionView();});th.append(b);tr.append(th);}head.append(tr);table.append(head);
    const tbody=el('tbody');
    for(let r=0;r<nr;r++){const tr=el('tr'),th=el('th'),b=plainButton(String(r+1),()=>{anchor.r=r;picked=new Set(scopeCells(draft,'row',null,anchor).map(p=>cellKey(p.r,p.c)));selectionView();});th.append(b);tr.append(th);
      for(let c=0;c<nc;c++){const td=el('td'),inp=el('textarea','cell-editor');inp.value=draft.rows[r][c]??'';inp.rows=2;inp.maxLength=5000;inp.dataset.row=String(r);inp.dataset.col=String(c);inp.setAttribute('aria-label','Row '+(r+1)+' column '+(c+1));gridInputs.set(cellKey(r,c),inp);
        inp.onpointerdown=e=>{if(e.shiftKey||e.ctrlKey||e.metaKey||selectionMode.value!=='single'){e.preventDefault();startDraftDrag(e,r,c,gridScroll);}else pickCell(r,c,e);};
        inp.onfocus=()=>{if(selectionMode.value==='single'&&!picked.has(cellKey(r,c)))pickCell(r,c);activeInput=inp;};
        inp.ondblclick=e=>{if(selectionMode.value!=='single'){e.preventDefault();anchor={r,c};switchSelectionMode('single');}};
        inp.oninput=()=>{const old=draft.rows[r][c]??'';const result=normalizeListDeletion(old,inp.value,getCellStyle(draft,r,c).marks,inp,getCellStyle(draft,r,c).textColors);draft.rows[r][c]=result.value;setCellStyle(draft,r,c,{marks:result.marks,textColors:result.textColors});selectionView();};

        td.append(inp);tr.append(td);
      }tbody.append(tr);
    }table.append(tbody);gridScroll.replaceChildren(table);adjustGridStyle();activeInput=gridInputs.get(cellKey(anchor.r,anchor.c))||null;
  }
  function previewCell(e){const rect=preview.cv.getBoundingClientRect(),{nr,nc}=tableDims(draft);return {r:clamp(Math.floor((e.clientY-rect.top)/rect.height*nr),0,nr-1),c:clamp(Math.floor((e.clientX-rect.left)/rect.width*nc),0,nc-1)};}
  preview.cv.addEventListener('pointerdown',e=>{const {r,c}=previewCell(e);if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&selectionMode.value==='single'){pickCell(r,c,e);gridInputs.get(cellKey(r,c))?.focus({preventScroll:true});}else{e.preventDefault();startDraftDrag(e,r,c,preview.cv);}});
  preview.cv.addEventListener('pointermove',e=>{if(draftDrag?.surface===preview.cv)moveDraftDrag(e,previewCell(e));});
  preview.cv.addEventListener('dblclick',e=>{if(selectionMode.value!=='single'){anchor=previewCell(e);switchSelectionMode('single');}});
  const dims=designSection('Rows and columns'),rowCount=fieldInput('number',tableDims(draft).nr),colCount=fieldInput('number',tableDims(draft).nc);rowCount.min=1;rowCount.max=30;colCount.min=1;colCount.max=20;
  function restructure(rr,cc){restructureTable(draft,rr,cc);fitTableGeometry(draft);fixSelection();rowCount.value=String(rr.length);colCount.value=String(cc.length);sizeTiles();redrawGrid();}
  function deleteDraftCells(){
    if(!picked.size)return;const result=deleteTableCells(draft,picked,true);if(!result.count)return;
    const d=tableDims(draft);anchor={r:clamp(anchor.r,0,d.nr-1),c:clamp(anchor.c,0,d.nc-1)};rangeAnchor={...anchor};picked=new Set();rowCount.value=String(d.nr);colCount.value=String(d.nc);sizeTiles();redrawGrid();preview.cv.focus({preventScroll:true});
  }
  function indices(n){return Array.from({length:n},(_,i)=>i);}
  function insertRow(after){const {nr,nc}=tableDims(draft);if(nr>=30)return;const rr=indices(nr);rr.splice(anchor.r+(after?1:0),0,null);restructure(rr,indices(nc));}
  function insertCol(after){const {nr,nc}=tableDims(draft);if(nc>=20)return;const cc=indices(nc);cc.splice(anchor.c+(after?1:0),0,null);restructure(indices(nr),cc);}
  function deleteRows(){const d=tableDims(draft),remove=new Set([...picked].map(k=>Number(k.split(':')[0]))),rr=indices(d.nr).filter(r=>!remove.has(r));if(rr.length)restructure(rr,indices(d.nc));}
  function deleteCols(){const d=tableDims(draft),remove=new Set([...picked].map(k=>Number(k.split(':')[1]))),cc=indices(d.nc).filter(c=>!remove.has(c));if(cc.length)restructure(indices(d.nr),cc);}
  const sizePicker=el('div','table-size-picker'),sizeCaption=el('p','preview-help','Select a size or enter custom row and column counts.');
  function sizeTiles(){for(const b of sizePicker.children){const on=Number(b.dataset.r)<=Number(rowCount.value)&&Number(b.dataset.c)<=Number(colCount.value);b.classList.toggle('size-selected',on);} }
  for(let r=1;r<=5;r++)for(let c=1;c<=6;c++){const b=plainButton('',()=>{rowCount.value=String(r);colCount.value=String(c);sizeTiles();});b.dataset.r=String(r);b.dataset.c=String(c);b.setAttribute('aria-label',r+' rows by '+c+' columns');b.title=r+' × '+c;sizePicker.append(b);}
  rowCount.oninput=colCount.oninput=sizeTiles;sizeTiles();
  dims.body.append(sizePicker,sizeCaption,controlsRow(labelField('Rows',rowCount),labelField('Columns',colCount)),plainButton('Change table size',()=>{const d=tableDims(draft),r=clamp(Math.floor(Number(rowCount.value)||1),1,30),c=clamp(Math.floor(Number(colCount.value)||1),1,20);if((r<d.nr||c<d.nc)&&!confirm('Remove cells outside the new table size?'))return;restructure(Array.from({length:r},(_,i)=>i<d.nr?i:null),Array.from({length:c},(_,i)=>i<d.nc?i:null));}));
  function copyDraftSelection(){
    const area=selectionMode.value==='single'&&picked.size===1?gridInputs.get(cellKey(anchor.r,anchor.c)):null;
    const p=copyCellsOrWords(draft,picked,draftCopyKind,area);
    if(p)selectedLabel.textContent=draftCopyKind==='words'?'Words copied':'Cells copied';return p;
  }
  function pasteDraftCells(block){
    if(!validCellBlock(block))return;
    const chosen=[...picked].map(k=>k.split(':').map(Number)),r=chosen.length>1?Math.min(...chosen.map(p=>p[0])):anchor.r,c=chosen.length>1?Math.min(...chosen.map(p=>p[1])):anchor.c;
    pasteRichCellsAt(draft,r,c,block);anchor={r,c};fixSelection();const d=tableDims(draft);rowCount.value=String(d.nr);colCount.value=String(d.nc);sizeTiles();redrawGrid();preview.cv.focus({preventScroll:true});selectedLabel.textContent='Cells pasted';
  }
  function pasteDraftMatrix(rows){pasteCellsAt(draft,anchor.r,anchor.c,rows);fixSelection();const d=tableDims(draft);rowCount.value=String(d.nr);colCount.value=String(d.nc);sizeTiles();redrawGrid();preview.cv.focus({preventScroll:true});}
  const dlg=$('structureDialog');
  function canCopyDraftSelection(target){
    const isCell=target?.matches?.('textarea.cell-editor');
    if(nativeTextControl(target)&&!isCell)return false;
    return !!picked.size&&!(isCell&&picked.size===1&&selectionMode.value==='single'&&target.selectionStart!==target.selectionEnd);
  }
  dlg.onkeydown=e=>{if(e.defaultPrevented||e.isComposing)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&canCopyDraftSelection(e.target))fallbackCopyShortcut(copyDraftSelection());
    else if(['Backspace','Delete'].includes(e.key)&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&picked.size&&!nativeTextControl(e.target)){e.preventDefault();if(!e.repeat)deleteDraftCells();}
  };
  dlg.oncopy=e=>{if(canCopyDraftSelection(e.target))writeNativeClipboard(e,copyDraftSelection());};
  dlg.onpaste=e=>{
    const isCell=e.target?.matches?.('textarea.cell-editor');
    if(nativeTextControl(e.target)&&!isCell)return;
    const payload=richClipboard(e.clipboardData);
    if(payload?.kind==='cells'||payload?.kind==='object'&&payload.value.type==='table'){
      e.preventDefault();pasteDraftCells(payload.kind==='cells'?payload.value:cellBlockFromTable(normalizeObject(clone(payload.value))));return;
    }
    if(payload?.kind==='words'){if(!isCell){e.preventDefault();pasteDraftMatrix([[payload.value]]);}return;}
    const matrix=pastedMatrix(e.clipboardData);
    if(matrix){e.preventDefault();pasteDraftMatrix(matrix);return;}
    const plain=e.clipboardData?.getData('text/plain')||'';
    if(!isCell&&plain){e.preventDefault();pasteDraftMatrix([[plain]]);}
  };
  gridActions.append(plainButton('Row above',()=>insertRow(false)),plainButton('Row below',()=>insertRow(true)),plainButton('Column left',()=>insertCol(false)),plainButton('Column right',()=>insertCol(true)),plainButton('Delete rows',deleteRows),plainButton('Delete columns',deleteCols),plainButton('Select all',()=>{picked=new Set(allCells(draft).map(p=>cellKey(p.r,p.c)));selectionView();}),plainButton('Paste cells',()=>{if(cellClipboard)pasteDraftCells(cellClipboard);}),plainButton('Paste words',()=>{if(latestClipboard?.kind==='words')pasteDraftMatrix([[latestClipboard.value]]);else if(navigator.clipboard?.readText)navigator.clipboard.readText().then(t=>{if(t)pasteDraftMatrix(t.replace(/\r/g,'').split('\n').map(row=>row.split('\t')))}).catch(()=>status('Use Ctrl+V to paste words.'))}),count);
  const contents=designSection('Content templates',false),templateSelect=fieldSelect(tableTemplates.map(t=>[t.key,t.name]),draft.templateKey||'blank');
  contents.body.append(labelField('Optional starting layout',templateSelect),plainButton('Use template content',()=>{if(draft.rows.some(r=>r.some(v=>v.trim()))&&!confirm('Replace the current table text with this template?'))return;const t=tableTemplates.find(v=>v.key===templateSelect.value);draft.rows=clone(t.rows);draft.templateKey=t.key;draft.cellStyles={};draft.borderEdges={};draft.hasHeader=t.hasHeader;fitTableGeometry(draft);fixSelection();rowCount.value=String(draft.rows.length);colCount.value=String(draft.rows[0].length);sizeTiles();syncControls();redrawGrid();}),plainButton('Copy whole table',()=>{rememberCopiedObject(draft);writeClipboardButton(latestClipboard);selectedLabel.textContent='Table copied with its design';}),plainButton('Paste copied table',()=>{if(!tableClipboard)return;const old={id:draft.id,x:draft.x,y:draft.y,rotation:draft.rotation};draft=tableDefaults({...clone(tableClipboard),...old});fixSelection();rowCount.value=String(draft.rows.length);colCount.value=String(draft.rows[0].length);sizeTiles();syncControls();redrawGrid();}));
  const looks=designSection('Table styles and colors'),gallery=el('div','table-skin-gallery'),controls={};looks.body.append(gallery);
  for(const t of TABLE_SKINS){const sample={...draft,...skinProps(t),rows:[['A','B','C'],['1','2','3'],['4','5','6']],cellStyles:{},borderEdges:{},w:620,h:350,size:38,align:'center'};gallery.append(templateCard(t.name,t.key,galleryPreview(c=>tableObject(c,sample)),()=>{Object.assign(draft,skinProps(t));draft.borderEdges={};syncControls();adjustGridStyle();}));}
  const appearance=controlsRow();for(const [name,k] of [['Header color','headerColor'],['Cell color','bodyColor'],['Band color','bandColor'],['Default border','borderColor']]){const x=control(name,'color',draft[k],v=>{draft[k]=v;adjustGridStyle();});controls[k]=x.input;appearance.append(x.label);}looks.body.append(appearance);
  const toggles=el('div','design-check-grid');for(const [label,k] of [['Header row','hasHeader'],['Total row','totalRow'],['First column','firstColumn'],['Last column','lastColumn'],['Banded rows','bandedRows'],['Banded columns','bandedCols']]){const l=checkboxControl(label,draft[k],v=>{draft[k]=v;adjustGridStyle();});controls[k]=l.children[0];toggles.append(l);}looks.body.append(toggles);
  const defaultMode=control('Table borders','select',draft.borderMode,v=>{draft.borderMode=v;adjustGridStyle();},BORDER_MODES);controls.borderMode=defaultMode.input;looks.body.append(defaultMode.label);
  function syncControls(){for(const [k,input] of Object.entries(controls)){if(input.type==='checkbox')input.checked=!!draft[k];else input.value=String(draft[k]);}weight.value=String(normalizeTableBorderWeight(draft.borderWeight));lineView();highlightTemplate(gallery,draft.skin||'');}
  const typography=designSection('Cell text formatting'),typScope=fieldSelect(SCOPE_OPTIONS,picked.size?'selected':'all'),fontSelect=fieldSelect(CELL_FONTS.map(f=>[f,f]),draft.font),fontSize=fieldInput('number',draft.size),textColor=fieldInput('color',draft.color),align=fieldSelect([['left','Left'],['center','Center'],['right','Right']],draft.align),valign=fieldSelect([['top','Top'],['middle','Middle'],['bottom','Bottom']],draft.valign||'middle');
  fontSize.min=6;fontSize.max=80;
  function formatCells(prop,value){
    const cells=scopeCells(draft,typScope.value,picked,anchor);
    if(prop==='color'&&activeInput&&activeInput.selectionEnd>activeInput.selectionStart){
      const selectedCell=cells.find(({r,c})=>gridInputs.get(cellKey(r,c))===activeInput);
      if(selectedCell){
        const {r,c}=selectedCell,current=cellAppearance(draft,r,c);
        setCellStyle(draft,r,c,{textColors:setMarkRange(current.textColors,draft.rows[r][c].length,activeInput.selectionStart,activeInput.selectionEnd,value===current.color?null:value)});
        selectionView();return;
      }
    }
    if(typScope.value==='all'){draft[prop]=value;for(const {r,c} of cells)setCellStyle(draft,r,c,{[prop]:['color','bold','italic','underline','strike'].includes(prop)?value:undefined,...(prop==='color'?{textColors:[]}: {})});}
    else for(const {r,c} of cells)setCellStyle(draft,r,c,{[prop]:value,...(prop==='color'?{textColors:[]}: {})});
    adjustGridStyle();
  }
  typography.body.append(labelField('Apply text formatting to',typScope),controlsRow(labelField('Font',fontSelect),labelField('Size',fontSize),labelField('Text color',textColor)),controlsRow(labelField('Horizontal alignment',align),labelField('Vertical alignment',valign)));
  fontSelect.onchange=()=>formatCells('font',fontSelect.value);fontSize.onchange=()=>formatCells('size',clamp(Number(fontSize.value)||12,6,80));textColor.oninput=()=>formatCells('color',textColor.value);align.onchange=()=>formatCells('align',align.value);valign.onchange=()=>formatCells('valign',valign.value);
  // Explicit Apply allows using the already-selected value on a different cell/range.
  typography.body.append(plainButton('Apply text settings',()=>{for(const [k,v] of [['font',fontSelect.value],['size',clamp(Number(fontSize.value)||12,6,80)],['color',textColor.value],['align',align.value],['valign',valign.value]])formatCells(k,v);}));
  const textButtons=el('div','designer-actions');for(const [k,label] of [['bold','Bold'],['italic','Italic'],['underline','Underline'],['strike','Strike']])textButtons.append(plainButton(label,()=>formatCells(k,!cellAppearance(draft,anchor.r,anchor.c)[k])));typography.body.append(textButtons);
  const mark=fieldInput('color','#ffdb49');
  function markSelected(value){const cells=scopeCells(draft,typScope.value==='all'?'selected':typScope.value,picked,anchor);for(const {r,c} of cells){const text=draft.rows[r][c]??'',input=gridInputs.get(cellKey(r,c));let a=0,b=text.length;if(input===activeInput&&input.selectionEnd>input.selectionStart){a=input.selectionStart;b=input.selectionEnd;}setCellStyle(draft,r,c,{marks:setMarkRange(getCellStyle(draft,r,c).marks,text.length,a,b,value)});}selectionView();}
  typography.body.append(controlsRow(labelField('Text highlight',mark)),el('div','designer-actions'));const markBar=typography.body.children[typography.body.children.length-1];markBar.append(plainButton('Highlight words',()=>markSelected(mark.value)),plainButton('Clear highlighting',()=>markSelected(null)));
  const borders=designSection('Border editing'),borderScope=fieldSelect(SCOPE_OPTIONS,picked.size?'selected':'all'),borderMode=fieldSelect(BORDER_MODES,'all'),weight=fieldInput('number',draft.borderWeight),lineStyle=fieldSelect([['solid','Solid'],['dashed','Dashed'],['dotted','Dotted'],['double','Double']],draft.borderStyle),borderColor=fieldInput('color',draft.borderColor),replace=fieldInput('checkbox','yes'),linePreview=el('div','line-preview');weight.min=.5;weight.max=12;weight.step=.5;replace.checked=true;
  const borderGallery=el('div','border-choices');
  for(const [value,name] of BORDER_MODES){const b=plainButton(name,()=>{borderMode.value=value;highlightTemplate(borderGallery,value);});b.dataset.template=value;const sample=galleryPreview(c=>tableObject(c,{...draft,w:620,h:350,rows:[['',''],['','']],cellStyles:{},borderEdges:{},hasHeader:false,firstColumn:false,lastColumn:false,totalRow:false,bandedRows:false,bandedCols:false,bodyColor:'#fff',borderColor:'#536c80',borderWeight:5,borderMode:value}));b.replaceChildren(sample,el('span','',name));borderGallery.append(b);}
  function lineView(){linePreview.style.borderTop=normalizeTableBorderWeight(weight.value)+'px '+lineStyle.value+' '+borderColor.value;}
  function commitBorderWeight(){const n=normalizeTableBorderWeight(weight.value);weight.value=String(n);lineView();return n;}
  weight.oninput=lineView;weight.onchange=commitBorderWeight;weight.onblur=commitBorderWeight;
  weight.addEventListener('keydown',e=>{if(e.key==='Enter')commitBorderWeight();});
  for(const inp of [lineStyle,borderColor]){inp.onchange=lineView;inp.oninput=lineView;}borderMode.onchange=()=>highlightTemplate(borderGallery,borderMode.value);lineView();highlightTemplate(borderGallery,'all');
  borders.body.append(controlsRow(labelField('Apply borders to',borderScope),labelField('Border layout',borderMode)),borderGallery,controlsRow(labelField('Weight (px)',weight),labelField('Line style',lineStyle),labelField('Border color',borderColor)),linePreview,labelField('Replace existing borders in this area',replace),controlsRow(plainButton('Set borders',()=>{const v={color:borderColor.value,width:commitBorderWeight(),style:lineStyle.value};setTableBorders(draft,scopeCells(draft,borderScope.value,picked,anchor),borderMode.value,v,replace.checked);selectionView();}),plainButton('Reset custom borders',()=>{draft.borderEdges={};selectionView();})));
  const shading=designSection('Cell shading'),shadeScope=fieldSelect(SCOPE_OPTIONS,picked.size?'selected':'cell'),fill=fieldInput('color','#f8e6a6');
  shading.body.append(controlsRow(labelField('Apply to',shadeScope),labelField('Fill color',fill)),controlsRow(plainButton('Set shading',()=>{for(const {r,c} of scopeCells(draft,shadeScope.value,picked,anchor))setCellStyle(draft,r,c,{fill:fill.value});adjustGridStyle();}),plainButton('Remove shading',()=>{for(const {r,c} of scopeCells(draft,shadeScope.value,picked,anchor))setCellStyle(draft,r,c,{fill:undefined});adjustGridStyle();})));
  left.append(dims.box,looks.box,typography.box,borders.box,shading.box,contents.box);syncControls();redrawGrid();selectionView();$('structureDialog').showModal();
}
function editChart(o){
  finishText();let draft=chartDefaults(o?clone(o):{...base('chart',650,410),kind:'bar',title:'My chart',data:[['January',12],['February',20],['March',15],['April',25]],color:style.color}),data=draft.data.map(([k,v])=>[k,String(v)]);
  const {left,right}=designerShell(o?'Chart design':'Insert and design chart',o?'Apply design':'Insert chart',()=>{
    const clean=data.map(([label,v])=>{if(!label.trim()||v.trim()===''||!Number.isFinite(Number(v))||Math.abs(Number(v))>1e12)throw Error('Every chart row needs a label and a number.');return [label.trim().slice(0,100),Number(v)];});
    if(['pie','doughnut'].includes(draft.kind)&&(clean.some(r=>r[1]<0)||!clean.some(r=>r[1]>0)))throw Error('Pie and doughnut charts require nonnegative values and at least one positive value.');
    draft.data=clean;if(o){snapshot();Object.assign(o,draft);changed();}else add({...draft,id:id(),type:'chart'});
  });
  const prev=createPreview('Live chart preview','The preview updates as you change values, colors or styles.'),dataWrap=el('div','sheet-scroll designer-sheet'),actions=el('div','designer-actions'),warning=el('p','chart-warning'),count=el('span','sheet-count');right.append(prev.box,warning,el('div','section-label','Chart data'),dataWrap,actions);
  function update(){draft.data=data.map(([label,v])=>[label||'Unnamed',Number.isFinite(Number(v))?clamp(Number(v),-1e12,1e12):0]);const bad=data.some(r=>!r[0].trim()||r[1].trim()===''||!Number.isFinite(Number(r[1]))),pie=['pie','doughnut'].includes(draft.kind);warning.textContent=bad?'Enter a label and number in each row.':pie&&(draft.data.some(r=>r[1]<0)||!draft.data.some(r=>r[1]>0))?'Pie and doughnut charts require nonnegative values.':'';drawPreview(prev.cv,draft,chartObject);count.textContent=data.length+' data points';}
  function redrawData(){const t=el('table','cell-grid chart-data rich-cell-grid'),head=el('thead'),tr=el('tr');for(const x of ['#','Category','Value','Color',''])tr.append(el('th','',x));head.append(tr);t.append(head);const body=el('tbody');const colors=chartColors(draft);
    data.forEach((r,i)=>{const row=el('tr');row.append(el('th','',String(i+1)));r.forEach((v,k)=>{const td=el('td'),inp=fieldInput(k===1?'number':'text',v);if(k===1)inp.step='any';else inp.maxLength=100;inp.setAttribute('aria-label',(k?'Value ':'Category ')+(i+1));inp.oninput=()=>{data[i][k]=inp.value;update();};inp.onpaste=e=>{const raw=e.clipboardData?.getData('text/plain')||'';if(!raw.includes('\t'))return;e.preventDefault();const matrix=raw.replace(/\r/g,'').trimEnd().split('\n').map(l=>l.split('\t'));for(let r=0;r<matrix.length&&i+r<24;r++){while(data.length<=i+r)data.push(['','']);for(let c=0;c<matrix[r].length&&k+c<2;c++)data[i+r][k+c]=matrix[r][c];}update();redrawData();};td.append(inp);row.append(td);});
      const colorTd=el('td'),color=fieldInput('color',colors[i]||'#087d82');color.setAttribute('aria-label','Color '+(i+1));color.oninput=()=>{draft.pointColors[i]=color.value;update();};colorTd.append(color);row.append(colorTd);
      const td=el('td'),rm=plainButton('×',()=>{if(data.length<=1)return;data.splice(i,1);const next={};for(const [k,v] of Object.entries(draft.pointColors)){const n=Number(k);if(n!==i)next[n>i?n-1:n]=v;}draft.pointColors=next;update();redrawData();});rm.disabled=data.length===1;td.append(rm);row.append(td);body.append(row);});t.append(body);dataWrap.replaceChildren(t);}
  actions.append(plainButton('+ Data row',()=>{if(data.length<24){data.push(['','']);update();redrawData();}}),plainButton('Reset point colors',()=>{draft.pointColors={};update();redrawData();}),count);
  let legendCheckbox=null;const types=designSection('Chart type'),gallery=el('div','table-skin-gallery');for(const [k,n] of chartTemplates)gallery.append(templateCard(n,k,galleryPreview(c=>chartObject(c,{...draft,kind:k,w:620,h:350,title:'',showLegend:k==='pie'||k==='doughnut',data:[['A',12],['B',20],['C',15],['D',25]],pointColors:{}})),()=>{draft.kind=k;if(['pie','doughnut'].includes(k)){draft.showLegend=true;if(legendCheckbox)legendCheckbox.checked=true;}highlightTemplate(gallery,k);update();}));types.body.append(gallery);highlightTemplate(gallery,draft.kind);
  const colors=designSection('Colors and appearance'),paletteChoice=fieldSelect(Object.keys(CHART_PALETTES).map(k=>[k,k[0].toUpperCase()+k.slice(1)]),draft.paletteName),accent=fieldInput('color',draft.accent),bg=fieldInput('color',draft.chartBackground),fg=fieldInput('color',draft.color),border=fieldInput('color',draft.chartBorder);
  paletteChoice.onchange=()=>{draft.paletteName=paletteChoice.value;draft.accent=CHART_PALETTES[draft.paletteName][0];accent.value=draft.accent;draft.pointColors={};update();redrawData();};
  for(const [inp,key] of [[accent,'accent'],[bg,'chartBackground'],[fg,'color'],[border,'chartBorder']]){inp.oninput=()=>{draft[key]=inp.value;update();if(key==='accent')redrawData();};}
  colors.body.append(labelField('Color palette',paletteChoice),controlsRow(labelField('Accent / line',accent),labelField('Background',bg),labelField('Text',fg),labelField('Outline',border)));
  const numberControl=(title,key,min,max)=>{const i=fieldInput('number',draft[key]);i.min=min;i.max=max;i.step=1;i.oninput=()=>{draft[key]=clamp(Number(i.value)||min,min,max);update();};return labelField(title,i);};
  colors.body.append(controlsRow(numberControl('Outline width','chartBorderWeight',0,12),numberControl('Line weight','lineWeight',1,12),numberControl('Marker size','markerSize',0,16)));
  const labels=designSection('Chart title and text'),title=fieldInput('text',draft.title),font=fieldSelect(CELL_FONTS.map(f=>[f,f]),draft.font),x=fieldInput('text',draft.axisX),y=fieldInput('text',draft.axisY);
  for(const [i,k] of [[title,'title'],[font,'font'],[x,'axisX'],[y,'axisY']])i.oninput=()=>{draft[k]=i.value;update();};
  labels.body.append(labelField('Chart title',title),labelField('Font',font),controlsRow(numberControl('Title size','titleSize',10,64),numberControl('Label size','labelSize',8,36)),controlsRow(labelField('Horizontal axis title',x),labelField('Vertical axis title',y)));
  const options=designSection('Chart elements'),toggles=el('div','design-check-grid');for(const [label,k] of [['Data values','showValues'],['Category labels','showCategory'],['Gridlines','showGrid'],['Axis values and line','showAxes'],['Legend','showLegend'],['Pie percentages','showPercent']]){const item=checkboxControl(label,draft[k],v=>{draft[k]=v;update();});if(k==='showLegend')legendCheckbox=item.children[0];toggles.append(item);}
  const pos=fieldSelect([['right','Right'],['bottom','Bottom']],draft.legendPosition);pos.onchange=()=>{draft.legendPosition=pos.value;update();};options.body.append(toggles,labelField('Legend position',pos));
  left.append(types.box,colors.box,labels.box,options.box);update();redrawData();$('structureDialog').showModal();
}

function nativeTextControl(target){return ['INPUT','TEXTAREA','SELECT'].includes(target?.tagName)||target?.isContentEditable}
function normalizeObject(o){
 if(!o)return o;
 if(o.type==='table'){
   if(!Array.isArray(o.rows)&&Array.isArray(o.cells)){
     const mode=o.tableStyle;Object.assign(o,{rows:clone(o.cells),font:o.fontFamily||'Arial',size:o.fontSize||12,bodyColor:o.cellColor||'#ffffff',bandColor:o.headerColor||'#dcebe0',hasHeader:mode==='header',bandedRows:mode==='striped',bandedCols:false,borderWeight:o.borderWidth||1,borderMode:mode==='minimal'?'horizontal':'all',valign:'top',skin:mode==='grid'?'grid':mode==='minimal'?'horizontal':'soft',cellStyles:{},borderEdges:{}});
     if(mode==='striped'){for(let r=0;r<o.rows.length;r++)for(let c=0;c<o.rows[r].length;c++)setCellStyle(o,r,c,{fill:r%2===1?o.bandColor:o.bodyColor});o.bandedRows=false}
     if(mode==='header')for(let c=0;c<o.rows[0].length;c++)setCellStyle(o,0,c,{color:o.color||'#223b35'});
     delete o.cells;delete o.cellColor;delete o.borderWidth
   }
   Object.assign(o,tableDefaults(o))
 }else if(o.type==='chart'){
   if(!o.kind){const oldPalettes={forest:['#34785d','#7daa8b','#dec17d','#6e8796','#a5c7ae','#bd826d'],ocean:['#186d95','#479fbb','#79bacd','#3b769c','#84cbbd','#5672b7'],sunset:['#be624b','#d99a5f','#e0c16f','#ad749b','#d3a5a0','#8f6893'],pastel:['#80a5c3','#a8b9de','#e1adc1','#acd0bb','#edcc9b','#bdaacb'],mono:['#34785d']},oldColors=oldPalettes[o.palette]||oldPalettes.forest,legacyPointColors={};(o.data||[]).forEach((_,i)=>{legacyPointColors[i]=(i===0||o.palette==='mono')?(o.color||oldColors[0]):oldColors[i%oldColors.length]});Object.assign(o,{kind:o.chartType==='hbar'?'horizontal':o.chartType||'bar',title:o.chartTitle||'',font:o.fontFamily||'Arial',titleSize:(o.fontSize||11)*1.4,labelSize:o.fontSize||11,paletteName:o.palette||'forest',pointColors:legacyPointColors,accent:o.color||'#34785d',color:o.textColor||'#233b35',chartBackground:o.backgroundColor||'#ffffff',showCategory:true,showAxes:true,showPercent:true,legendPosition:'right',data:(o.data||[]).map(d=>Array.isArray(d)?d:[d.label,d.value])})}
   Object.assign(o,chartDefaults(o))
 }
 return o
}
function validStructure(o){
 if(o.type==='table'){const rows=o.rows||o.cells;return Array.isArray(rows)&&rows.length>=1&&rows.length<=30&&Array.isArray(rows[0])&&rows[0].length>=1&&rows[0].length<=20&&rows.every(r=>Array.isArray(r)&&r.length===rows[0].length&&r.every(v=>typeof v==='string'&&v.length<=5000))}
 if(o.type==='chart'){const kinds=['bar','hbar','horizontal','line','area','pie','doughnut'];return kinds.includes(o.kind||o.chartType)&&Array.isArray(o.data)&&o.data.length>=1&&o.data.length<=24&&o.data.every(d=>{const a=Array.isArray(d)?d:[d?.label,d?.value];return typeof a[0]==='string'&&a[0].length<=100&&Number.isFinite(a[1])&&Math.abs(a[1])<=1e12})}
 return true
}
function drawPicked(c,o,picked){if(!picked?.size)return;const {nr,nc}=tableDims(o),cw=o.w/nc,rh=o.h/nr;c.save();c.fillStyle='#167bd12b';c.strokeStyle='#167bd1';c.lineWidth=Math.max(.8,o.w/420);c.setLineDash([4,3]);for(const k of picked){const [r,col]=k.split(':').map(Number);if(r<nr&&col<nc&&r>=0&&col>=0){c.fillRect(col*cw,r*rh,cw,rh);c.strokeRect(col*cw+1,r*rh+1,Math.max(0,cw-2),Math.max(0,rh-2))}}c.restore()}
function rememberWords(text){return rememberCopiedWords(text)}
function rememberObject(o){rememberCopiedObject(o);return latestClipboard}
function getLatest(){return latestClipboard}
function clipboardTable(){return tableClipboard}
function updateCell(o,r,c,value,area){const old=o.rows[r][c]??'',st=getCellStyle(o,r,c),result=normalizeListDeletion(old,value,st.marks,area,st.textColors);o.rows[r][c]=result.value;setCellStyle(o,r,c,{marks:result.marks,textColors:result.textColors})}
function bind(config){host=config;
 const dlg=$('structureDialog'),form=$('editorForm'),close=()=>{editorCallback=null;dlg.oncopy=dlg.onpaste=dlg.onkeydown=null;dlg.close();$('editorError').textContent=''};
 $('cancelX').onclick=close;$('cancelEditor').onclick=close;dlg.addEventListener('close',()=>{editorCallback=null;dlg.oncopy=dlg.onpaste=dlg.onkeydown=null;$('editorError').textContent=''});
 form.addEventListener('submit',e=>{e.preventDefault();if(!editorCallback)return;try{editorCallback();close()}catch(err){$('editorError').textContent=err.message||'Unable to apply design.'}});
}
window.PaperworkStructures={bind,normalizeObject,validStructure,tableDefaults,chartDefaults,tableObject,chartObject,tableDims,cellAppearance,cellLayout,tableCellAt,cellKey,addCellRange,drawPicked,editTable,editChart,copyCellsOrWords,rememberObject,rememberWords,getLatest,clipboardTable,clipboardPlain,richClipboard,pastedMatrix,writeNativeClipboard,writeClipboardButton,fallbackCopyShortcut,pasteRichCellsAt,pasteCellsAt,cellBlockFromTable,validCellBlock,updateCell,clearCellWords,deleteTableCells,setLastCell:(o,c)=>lastTableCell={id:o.id,...c},getLastCell:()=>lastTableCell,formatCell:setCellStyle,allCells,scopeCells};
})();
