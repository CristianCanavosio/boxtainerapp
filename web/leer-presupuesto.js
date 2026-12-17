// ════════════════════════════════════════════════
// LECTURA DEL PRESUPUESTO EN EL MISMO CELULAR (sin costo) — Compras, Cristian 17/12/2026
// Saca el texto de la foto (Tesseract.js, reconocimiento de letras en español) o del PDF (PDF.js; si el
// PDF es una foto escaneada, se lee la primera página como imagen). Después busca en el texto:
//   - total: la última línea que diga "total" (no "subtotal") y el número que la acompaña
//   - proveedor: la razón social (S.A., S.R.L., SAS…) o la primera línea con nombre
//   - entrega: la línea con "entrega", "plazo" o "validez"
// Nada sale del dispositivo: las librerías se descargan la primera vez (unos 10 MB) y quedan en caché.
// Es una ayuda: completa solo los campos vacíos y la persona revisa antes de guardar.
// ════════════════════════════════════════════════
const LP_TESS='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const LP_PDF='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const LP_PDF_WORKER='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
// nombres de las empresas del grupo: son el cliente del presupuesto, nunca el proveedor
const LP_PROPIAS=/boxtainer|america container|lt1|utilbox|re+fe+r containers|total containers/i;

const lpScripts={};
function lpCargar(src){
  return lpScripts[src]??=new Promise((ok,mal)=>{const s=document.createElement('script');s.src=src;s.onload=ok;
    s.onerror=()=>{delete lpScripts[src];mal(new Error('No se pudo descargar el lector'));};document.head.appendChild(s);});
}

// Texto del archivo
async function lpTextoDe(f,avisar){
  if(/pdf/.test(f.type)){
    await lpCargar(LP_PDF);
    pdfjsLib.GlobalWorkerOptions.workerSrc=LP_PDF_WORKER;
    const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;
    let txt='';
    for(let i=1;i<=Math.min(pdf.numPages,3);i++){
      const tc=await (await pdf.getPage(i)).getTextContent();
      // arma renglones según la altura de cada trozo de texto
      const filas={};
      tc.items.forEach(it=>{const y=Math.round(it.transform[5]);(filas[y]??=[]).push(it);});
      txt+=Object.keys(filas).sort((a,b)=>b-a).map(y=>filas[y].sort((a,b)=>a.transform[4]-b.transform[4]).map(it=>it.str).join(' ')).join('\n')+'\n';
    }
    if(txt.replace(/\s/g,'').length>30) return txt;
    // PDF escaneado: la primera página como imagen
    const pg=await pdf.getPage(1), vp=pg.getViewport({scale:2});
    const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
    await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;
    return lpOcr(c,avisar);
  }
  return lpOcr(f,avisar);
}
async function lpOcr(img,avisar){
  await lpCargar(LP_TESS);
  const r=await Tesseract.recognize(img,'spa',{logger:m=>{if(m.status==='recognizing text'&&avisar) avisar(`🔎 Leyendo el presupuesto… ${Math.round((m.progress||0)*100)}%`);}});
  return r.data.text||'';
}

// "1.234.567,89" → 1234567.89 · "$ 85.000" → 85000 · "85,000.50" → 85000.5
function lpNumero(t){
  let s=String(t).replace(/[^\d.,]/g,'');
  if(!/\d/.test(s)) return null;
  const uc=s.lastIndexOf(','), up=s.lastIndexOf('.');
  if(uc>-1&&up>-1){ if(uc>up) s=s.replace(/\./g,'').replace(',','.'); else s=s.replace(/,/g,''); }
  else if(uc>-1){ s=/,\d{1,2}$/.test(s)&&(s.match(/,/g)||[]).length===1?s.replace(',','.'):s.replace(/,/g,''); }
  else if(up>-1){ if(/\.\d{3}$/.test(s)||(s.match(/\./g)||[]).length>1) s=s.replace(/\./g,''); }
  const n=Number(s); return isFinite(n)?n:null;
}
function lpNumerosDe(linea){
  return (linea.match(/\d[\d.,]*\d|\d/g)||[]).map(lpNumero).filter(n=>n!=null);
}

function lpInterpretar(texto){
  const lineas=String(texto).split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  const out={proveedor:'',total_ars:null,entrega:'',nota:''};
  // total
  for(let i=lineas.length-1;i>=0&&out.total_ars==null;i--){
    const l=lineas[i];
    if(!/\btotal\b/i.test(l)||/sub\s*-?\s*total/i.test(l)) continue;
    let ns=lpNumerosDe(l.replace(/.*?\btotal\b/i,''));
    if(!ns.length&&lineas[i+1]) ns=lpNumerosDe(lineas[i+1]);
    const n=ns.length?ns[ns.length-1]:null;
    if(n!=null&&n>0){out.total_ars=Math.round(n*100)/100; if(/u\$s|usd|d[oó]lar/i.test(l)) out.nota='El total parece estar en dólares: revisalo.';}
  }
  // proveedor
  const soc=/\b(s\.?\s?a\.?\s?s?\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?i\.?\s?c\.?|sociedad an[oó]nima)(\s|$)/i;
  let prov=lineas.find(l=>/raz[oó]n social/i.test(l)&&!LP_PROPIAS.test(l));
  if(prov) prov=prov.replace(/.*raz[oó]n social\s*:?\s*/i,'');
  if(!prov) prov=lineas.slice(0,15).find(l=>soc.test(' '+l+' ')&&!LP_PROPIAS.test(l)&&!/cliente|señor|sr\.|destinatario/i.test(l));
  if(!prov) prov=lineas.slice(0,6).find(l=>/[a-zA-ZÁÉÍÓÚÑáéíóúñ]{4,}/.test(l)&&!LP_PROPIAS.test(l)
    &&!/presupuesto|cotizaci[oó]n|fecha|factura|p[aá]gina|cuit|tel|www|@|n[°º]|^\d/i.test(l));
  out.proveedor=(prov||'').replace(/[|_*]+/g,' ').trim().slice(0,120);
  // entrega
  const ent=lineas.find(l=>/entrega|plazo|validez|v[aá]lido/i.test(l));
  if(ent){const i=ent.indexOf(':'); out.entrega=(i>-1&&ent.slice(i+1).trim()?ent.slice(0,i).replace(/^.*?(entrega|plazo|validez|v[aá]lido)/i,'$1')+': '+ent.slice(i+1).trim():ent).slice(0,80);
    out.entrega=out.entrega.charAt(0).toUpperCase()+out.entrega.slice(1);}
  if(out.total_ars!=null&&!/iva/i.test(texto)) out.nota=(out.nota?out.nota+' ':'')+'No se ve si el total incluye IVA.';
  return out;
}

async function leerPresupuestoLocal(f,avisar){
  const texto=await lpTextoDe(f,avisar);
  return lpInterpretar(texto);
}
if(typeof module!=='undefined') module.exports={lpInterpretar,lpNumero};
