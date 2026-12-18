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
// Prepara la foto: las chicas se agrandan a ~1600 px de ancho, las muy grandes se achican a 2600, y la pasa a
// gris con más contraste. Sin esto Tesseract no lee las tablas con bordes de los remitos (probado 17/12).
async function lpPreparar(img){
  try{
    const src=img instanceof HTMLCanvasElement?img:await createImageBitmap(img);
    const k=src.width<1600?Math.min(2,1600/src.width):src.width>2600?2600/src.width:1, c=document.createElement('canvas');
    c.width=Math.round(src.width*k); c.height=Math.round(src.height*k);
    const x=c.getContext('2d',{willReadFrequently:true}); x.imageSmoothingQuality='high'; x.drawImage(src,0,0,c.width,c.height);
    const d=x.getImageData(0,0,c.width,c.height), p=d.data;
    for(let i=0;i<p.length;i+=4){let g=0.299*p[i]+0.587*p[i+1]+0.114*p[i+2]; g=(g-128)*1.4+128; g=g<0?0:g>255?255:g; p[i]=p[i+1]=p[i+2]=g;}
    x.putImageData(d,0,0); return c;
  }catch(e){console.warn('No se pudo preparar la imagen',e); return img;}
}
// Tesseract.js usa por defecto "un solo bloque de texto" (modo 6), que con tablas con bordes devuelve basura.
// El modo 3 (que detecte solo columnas y renglones) lee bien presupuestos y remitos (probado 17/12).
let lpAvisar=null, lpWorker=null;
async function lpOcr(img,avisar){
  await lpCargar(LP_TESS);
  img=await lpPreparar(img);
  lpAvisar=avisar;
  lpWorker??=(async()=>{const w=await Tesseract.createWorker('spa',1,{logger:m=>{if(m.status==='recognizing text'&&lpAvisar) lpAvisar(`🔎 Leyendo… ${Math.round((m.progress||0)*100)}%`);}});
    await w.setParameters({tessedit_pageseg_mode:'3'}); return w;})().catch(e=>{lpWorker=null;throw e;});
  const w=await lpWorker;
  let r=await w.recognize(img);
  // si las letras quedaron muy grandes o muy chicas (foto de cerca o de lejos), se ajusta a ~26 px de alto y se lee otra vez
  const al=(r.data.words||[]).map(x=>x.bbox.y1-x.bbox.y0).filter(h=>h>4).sort((a,b)=>a-b), med=al[Math.floor(al.length/2)];
  if(med&&(med>34||med<16)&&img instanceof HTMLCanvasElement){
    const k=26/med, c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
    if(c.width>=300&&c.width<=6000){const x=c.getContext('2d'); x.imageSmoothingQuality='high'; x.drawImage(img,0,0,c.width,c.height);
      const r2=await w.recognize(c); if((r2.data.text||'').replace(/\s/g,'').length>=(r.data.text||'').replace(/\s/g,'').length*0.8) r=r2;}
  }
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
  out.proveedor=lpProveedor(lineas);
  // entrega
  const ent=lineas.find(l=>/entrega|plazo|validez|v[aá]lido/i.test(l));
  if(ent){const i=ent.indexOf(':'); out.entrega=(i>-1&&ent.slice(i+1).trim()?ent.slice(0,i).replace(/^.*?(entrega|plazo|validez|v[aá]lido)/i,'$1')+': '+ent.slice(i+1).trim():ent).slice(0,80);
    out.entrega=out.entrega.charAt(0).toUpperCase()+out.entrega.slice(1);}
  if(out.total_ars!=null&&!/iva/i.test(texto)) out.nota=(out.nota?out.nota+' ':'')+'No se ve si el total incluye IVA.';
  return out;
}

// proveedor: la razón social (S.A., S.R.L., SAS…) que no sea una empresa del grupo, o la primera línea con nombre
function lpProveedor(lineas){
  const soc=/\b(s\.?\s?a\.?\s?s?\.?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?i\.?\s?c\.?|sociedad an[oó]nima)(\s|$)/i;
  let prov=lineas.find(l=>/raz[oó]n social/i.test(l)&&!LP_PROPIAS.test(l));
  if(prov) prov=prov.replace(/.*raz[oó]n social\s*:?\s*/i,'');
  if(!prov) prov=lineas.slice(0,15).find(l=>soc.test(' '+l+' ')&&!LP_PROPIAS.test(l)&&!/cliente|señor|sr\.|destinatario/i.test(l));
  if(!prov) prov=lineas.slice(0,6).find(l=>/[a-zA-ZÁÉÍÓÚÑáéíóúñ]{4,}/.test(l)&&!LP_PROPIAS.test(l)
    &&!/presupuesto|cotizaci[oó]n|remito|fecha|factura|p[aá]gina|cuit|tel|www|@|n[°º]|^\d/i.test(l));
  return (prov||'').replace(/[|_*]+/g,' ').trim().slice(0,120);
}

// ── Remito (Cristian 17/12: "en todos los casos tiene que poder sacar una foto y que la app escanee los datos") ──
// Busca el N° de remito (0001-00012345), el proveedor y los renglones: cantidad + descripción (+ código si hay).
const LP_NO_RENGLON=/cuit|i\.?v\.?a|ingresos brutos|inicio de act|domicilio|direcci[oó]n|tel[eé]?f?|fecha|cliente|señor|se[ñn]or|destinatario|transport|p[aá]gina|c\.?a\.?i\.?|vencim|total|subtotal|firma|aclaraci|recib[ií]|condici[oó]n|www|@|^remito|^r\s|original|duplicado|documento no v|c[oó]digo\s+(de\s+)?barra|cantidad\s+(c[oó]d|desc|art)|^cant\b|descripci[oó]n\s+cant/i;
function lpInterpretarRemito(texto){
  const lineas=String(texto).split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').replace(/[|]/g,' ').trim()).filter(Boolean);
  const out={remito:'',proveedor:lpProveedor(lineas),lineas:[]};
  const pv=/\b(\d{4,5})\s?[-–]\s?(\d{6,8})\b/;
  const lr=lineas.find(l=>/remito/i.test(l)&&pv.test(l))||lineas.find(l=>pv.test(l)&&!/cuit|cai|tel/i.test(l));
  if(lr){const m=lr.match(pv); out.remito=m[1]+'-'+m[2];}
  else{const l=lineas.find(l=>/remito/i.test(l)&&/n[°ºro.]*\s*:?\s*\d{3,}/i.test(l)); if(l) out.remito=(l.match(/n[°ºro.]*\s*:?\s*(\d[\d-]{2,})/i)||[])[1]||'';}
  for(const l of lineas){
    if(out.lineas.length>=40) break;
    if(LP_NO_RENGLON.test(l)||pv.test(l)) continue;
    if(!/[a-zA-ZÁÉÍÓÚÑáéíóúñ]{3,}.*[a-zA-ZÁÉÍÓÚÑáéíóúñ]{2,}/.test(l)) continue;
    let cant=null, codigo='', resto=l;
    // "10 CHAPA …" · "10,5 m Cable…" · "ABC123 Chapa … 10" · "Chapa … 10,00 UN"
    let m=resto.match(/^(\d+(?:[.,]\d+)?)\s+(?:u\.?|un\.?|uni\.?|unid\.?|m2?|mts?\.?|kg|lts?\.?|rollos?)?\s*(.*)$/i);
    if(m&&/[a-zA-Z]{3,}/.test(m[2])){cant=lpNumero(m[1]); resto=m[2];
      const mc=resto.match(/^([A-Z0-9][A-Z0-9.\-\/]{2,})\s+(.*)$/i); if(mc&&/\d/.test(mc[1])&&/[a-zA-Z]{3,}/.test(mc[2])){codigo=mc[1]; resto=mc[2];}}
    else{
      const mc=resto.match(/^([A-Z0-9][A-Z0-9.\-\/]{2,})\s+(.*)$/i);
      if(mc&&/\d/.test(mc[1])&&/[a-zA-Z]{3,}/.test(mc[2])){codigo=mc[1]; resto=mc[2];}
      const mf=resto.match(/^(.*?[a-zA-ZÁÉÍÓÚÑáéíóúñ)"].*?)\s+(\d+(?:[.,]\d+)?)\s*(?:u\.?|un\.?|uni\.?|unid\.?|m2?|mts?\.?|kg|lts?\.?|rollos?)?\.?$/i);
      if(mf){resto=mf[1]; cant=lpNumero(mf[2]);}
      else if(m){cant=lpNumero(m[1]); resto=m[2];}
    }
    if(cant==null||!(cant>0)||cant>100000) continue;
    const desc=resto.replace(/^[\s.:\-\[\]{}()|_—]+|[\s.:\-\[\]{}|_—]+$/g,'').slice(0,160);
    if(desc.replace(/[^a-zA-Z]/g,'').length<3) continue;
    out.lineas.push({cantidad:Math.round(cant*1000)/1000,descripcion:desc,codigo});
  }
  return out;
}
// Empareja renglones leídos con los de la OC por palabras en común (sin tildes; números y medidas cuentan)
function lpPalabras(t){
  return new Set(String(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/(\d),(\d)/g,'$1.$2')
    .split(/[^a-z0-9.]+/).map(w=>w.replace(/^\.+|\.+$/g,'')).filter(w=>w.length>=3||/\d/.test(w))
    .filter(w=>!['con','para','por','los','las','del','una','uno'].includes(w)));
}
function lpParecido(a,b){
  const A=lpPalabras(a),B=lpPalabras(b); if(!A.size||!B.size) return 0;
  let n=0; A.forEach(w=>{if(B.has(w)) n++;}); return n/Math.min(A.size,B.size);
}
// items: [{id, descripcion, codigo}] → {id: cantidad} con lo que se pudo emparejar (cada renglón leído se usa una vez)
function lpEmparejar(lineas,items){
  const pares=[];
  items.forEach(it=>lineas.forEach((l,j)=>{
    const s=(it.codigo&&l.codigo&&it.codigo.toLowerCase()===l.codigo.toLowerCase())?1:lpParecido(it.descripcion,l.descripcion);
    if(s>=0.5) pares.push({id:it.id,j,s});}));
  pares.sort((a,b)=>b.s-a.s);
  const out={},usadas=new Set();
  pares.forEach(p=>{if(!(p.id in out)&&!usadas.has(p.j)){out[p.id]=lineas[p.j].cantidad; usadas.add(p.j);}});
  return out;
}
async function leerRemitoLocal(f,avisar){
  return lpInterpretarRemito(await lpTextoDe(f,avisar));
}

async function leerPresupuestoLocal(f,avisar){
  const texto=await lpTextoDe(f,avisar);
  return lpInterpretar(texto);
}
if(typeof module!=='undefined') module.exports={lpInterpretar,lpNumero,lpInterpretarRemito,lpEmparejar,lpParecido};
