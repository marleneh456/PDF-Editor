/* Offline PDF import and self-contained PDF image writer. */
(() => {
  'use strict';
  const encoder = new TextEncoder();
  function decode64(s) {
    const binary = atob(s), bytes = new Uint8Array(binary.length);
    for (let i=0; i<binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  class LocalBinaryFactory {
    async fetch({kind, filename}) {
      const folder = {cMapUrl:'cmaps', standardFontDataUrl:'standard_fonts', wasmUrl:'wasm', iccUrl:'iccs'}[kind];
      const base64 = globalThis.SpiralPDFAssets?.[folder+'/'+filename];
      if (!base64) throw new Error('Missing PDF rendering resource: '+filename);
      return decode64(base64);
    }
  }
  async function importPdf(file, progress) {
    if (!globalThis.pdfjsLib) throw new Error('The bundled PDF reader is unavailable.');
    const task = pdfjsLib.getDocument({
      data: new Uint8Array(await file.arrayBuffer()), cMapUrl:'cmaps/', cMapPacked:true,
      standardFontDataUrl:'standard_fonts/', wasmUrl:'wasm/', iccUrl:'iccs/',
      useWorkerFetch:false, BinaryDataFactory:LocalBinaryFactory, isEvalSupported:false,
      useWasm:true, enableXfa:false, verbosity:0
    });
    task.onPassword = (submit, reason) => {
      const password = prompt(reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD ? 'Incorrect password. Try again:' : 'Enter the PDF password:');
      if (password === null) task.destroy(); else submit(password);
    };
    const doc = await task.promise;
    try {
      const pages = [];
      for (let i=1;i<=doc.numPages;i++){
        progress(i, doc.numPages);
        const pg = await doc.getPage(i);
        const base = pg.getViewport({scale:1});
        const scale = Math.min(3, 3200/Math.max(base.width,base.height), Math.sqrt(10000000/(base.width*base.height)));
        const view = pg.getViewport({scale});
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height);
        await pg.render({canvas, canvasContext:canvas.getContext('2d',{alpha:false}), viewport:view,background:'#fff'}).promise;
        pages.push({w:base.width,h:base.height,src:canvas.toDataURL('image/jpeg',.98)});
        canvas.width=canvas.height=1; pg.cleanup();
        await new Promise(r=>setTimeout(r,0));
      }
      return pages;
    } finally { await doc.destroy(); }
  }
  /* Embed each rendered JPEG as an image XObject at the exact page dimensions. */
  function makePdf(pages) {
    const parts=[], offsets=[0]; let length=0;
    const push = value => {
      const bytes = typeof value==='string'?encoder.encode(value):value;
      parts.push(bytes); length += bytes.length;
    };
    const obj = (id, content) => {
      offsets[id]=length; push(id+' 0 obj\n'); content(); push('\nendobj\n');
    };
    push('%PDF-1.4\n');
    push(new Uint8Array([37,226,227,207,211,10]));
    obj(1,()=>push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2,()=>push('<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>'));
    pages.forEach((p,i)=>{
      const id=3+i*3, w=p.w.toFixed(4), h=p.h.toFixed(4);
      const jpeg=decode64(p.data.split(',')[1]);
      obj(id,()=>push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h+'] /Resources << /XObject << /Im0 '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>'));
      obj(id+1,()=>{push('<< /Type /XObject /Subtype /Image /Width '+p.pxW+' /Height '+p.pxH+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');push(jpeg);push('\nendstream');});
      const stream='q\n'+w+' 0 0 '+h+' 0 0 cm\n/Im0 Do\nQ\n';
      obj(id+2,()=>{push('<< /Length '+encoder.encode(stream).length+' >>\nstream\n');push(stream);push('endstream');});
    });
    const xref=length;
    push('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for(let i=1;i<offsets.length;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    push('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  window.PaperworkPDF={importPdf,makePdf};
})();
