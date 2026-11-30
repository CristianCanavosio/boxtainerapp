// ════════════════════════════════════════════════
// QR DEL PROYECTO PARA LA PLANTA (migración 0047, pedido de Cristian 30/11)
// Cuando el presupuesto o la orden de compra quedan aprobados, el administrador o el líder de operaciones
// imprimen un QR. Cualquiera en la planta lo escanea, sin cuenta, y ve el detalle del proyecto en qr.html:
// la nota, los dibujos, la etapa, el supervisor y la entrega. Nunca precios ni costos (lo controla la base:
// la página pública solo llama a qr_ver_proyecto, que devuelve una lista cerrada de campos).
// ════════════════════════════════════════════════
const QR_LIB='https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
let qrLibProm=null;
function qrLib(){
  if(window.qrcode) return Promise.resolve(window.qrcode);
  if(!qrLibProm) qrLibProm=new Promise((ok,mal)=>{const s=document.createElement('script');s.src=QR_LIB;
    s.onload=()=>window.qrcode?ok(window.qrcode):mal(new Error('sin qrcode'));s.onerror=()=>{qrLibProm=null;mal(new Error('No pude cargar el generador de QR'))};document.head.appendChild(s)});
  return qrLibProm;
}
// ¿Ya está aprobado? (la base lo vuelve a controlar al generar el código)
function qrAprobado(p){
  if(!p) return false;
  if(p.aprob==='aprobada'||etapaDe(p)!=='ventas') return true;
  const c=typeof cotDeProy==='function'?cotDeProy(p.id):null;
  return !!(c&&c.aprobacion==='aprobada');
}
function qrPuede(p){return esOp()&&qrAprobado(p)}
function qrBotonHTML(p){
  return qrPuede(p)?`<button class="btn btn-sec btn-sm" onclick="qrAbrir('${esc(p.id)}')">🔳 QR para la planta</button>`:'';
}
const qrUrl=t=>new URL('qr.html?t='+encodeURIComponent(t),location.href).href;
async function qrSVG(texto){const q=(await qrLib())(0,'M');q.addData(texto);q.make();return q.createSvgTag({cellSize:6,margin:2,scalable:true})}

// Hoja para imprimir: QR grande, nombre del proyecto, cliente y un texto para quien lo escanea (sin plata)
function qrHoja(p,svg){
  const n=p.num||'';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>QR ${esc(p.nombre)}</title><style>
    @page{size:A4;margin:14mm}
    body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;margin:0;color:#1E2330;text-align:center}
    .hoja{border:3px solid #E8761A;border-radius:18px;padding:22px 18px}
    h1{font-size:30px;margin:0 0 6px}
    .sub{font-size:18px;color:#5E6675;margin-bottom:14px}
    .qr{width:120mm;height:120mm;margin:0 auto}.qr svg{width:100%;height:100%}
    .pie{font-size:16px;margin-top:12px}
    .marca{font-size:12px;color:#8A919E;margin-top:8px}
  </style></head><body><div class="hoja">
    <h1>${esc(p.nombre)}</h1>
    <div class="sub">${esc([n?'N° '+n:'',p.cli,p.tipo].filter(Boolean).join(' · '))}</div>
    <div class="qr">${svg}</div>
    <div class="pie">📱 Escaneá con la cámara del celular para ver el detalle del proyecto</div>
    <div class="marca">BoxTainer · sin precios ni costos</div>
  </div></body></html>`;
}

async function qrAbrir(id,nuevo){
  const p=todos[id]; if(!p) return;
  if(nuevo&&!await confirmar('¿Generar un QR nuevo? El QR que ya está impreso deja de andar y hay que pegar el nuevo.')) return;
  const r=await sb.rpc('qr_del_proyecto',{p_id:id,p_nuevo:!!nuevo});
  if(r.error){toast(/qr_del_proyecto|schema cache|Could not find/i.test(r.error.message||'')?'⚠️ Falta correr la migración 0047 en Supabase':msgError(r.error));return;}
  p.qr=true; const url=qrUrl(r.data);
  let svg;try{svg=await qrSVG(url)}catch(e){toast('⚠️ '+e.message);return;}
  qrCerrar();
  const ov=document.createElement('div');ov.id='qr-ov';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:8000;display:flex;align-items:center;justify-content:center;padding:16px';
  ov.innerHTML=`<div style="background:#fff;border-radius:18px;max-width:380px;width:100%;padding:18px;text-align:center;max-height:92vh;overflow:auto">
    <div style="font-size:17px;font-weight:800">🔳 QR para la planta</div>
    <div style="font-size:13px;color:var(--gris-m,#5E6675);margin:4px 0 10px">${esc(p.nombre)}${p.cli?' · '+esc(p.cli):''}</div>
    <div style="width:230px;height:230px;margin:0 auto">${svg.replace('<svg ','<svg width="100%" height="100%" ')}</div>
    <div style="font-size:12px;color:var(--gris-m,#5E6675);margin:10px 0">Cualquiera que lo escanee ve la nota, los dibujos, la etapa, el supervisor y la entrega. <b>Nunca precios ni costos.</b></div>
    <button class="btn btn-nar" style="width:100%;margin-bottom:8px" onclick="qrImprimir('${esc(id)}')">🖨️ Imprimir</button>
    <div class="flex-btns" style="justify-content:center">
      <a class="btn btn-sec btn-sm" href="${esc(url)}" target="_blank" rel="noopener">👁️ Ver lo que ve la planta</a>
      <button class="btn btn-sec btn-sm" onclick="qrAbrir('${esc(id)}',true)">🔄 QR nuevo</button>
      <button class="btn btn-sec btn-sm" onclick="qrCerrar()">Cerrar</button></div></div>`;
  ov.addEventListener('click',e=>{if(e.target===ov)qrCerrar()});
  ov.dataset.svg=svg;ov.dataset.id=id;
  document.body.appendChild(ov);
}
function qrCerrar(){const o=document.getElementById('qr-ov');if(o)o.remove()}
// Imprime con un marco oculto (no lo frena el bloqueador de ventanas)
function qrImprimir(id){
  const ov=document.getElementById('qr-ov'),p=todos[id];if(!ov||!p)return;
  const fr=document.createElement('iframe');fr.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(fr);
  const d=fr.contentWindow.document;d.open();d.write(qrHoja(p,ov.dataset.svg));d.close();
  setTimeout(()=>{try{fr.contentWindow.focus();fr.contentWindow.print()}catch(e){toast('⚠️ No pude abrir la impresión')}setTimeout(()=>fr.remove(),60000)},250);
}
