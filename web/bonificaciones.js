// ════════════════════════════════════════════════
// SOLICITAR BONIFICACIÓN (pedido de Cristian 8/12/2026)
// En un presupuesto (de la nota de pedido o del cotizador por tipología) el vendedor toca "🎁 Solicitar bonificación",
// pone el % (o el precio que quiere dejar) y el motivo. La solicitud le llega al administrador a "🛂 Para aprobar"
// (y a "Hoy"), que la aprueba (puede cambiar el %) o la rechaza con un comentario.
// Usa el mismo camino que el "precio más bajo que el de lista" (cotizaciones.precio_pedido / motivo_pedido,
// estado 'pendiente', cot_autorizar): no necesita migración. Cuando el administrador la aprueba, el presupuesto
// queda aprobado de una (la base lo marca aprobado porque lo autorizó él), sin un segundo paso.
// ════════════════════════════════════════════════
const bon={id:null,pct:'',precio:'',motivo:'',adm:{}};
const bonPctDe=(precio,lista)=>lista>0?Math.round((1-Number(precio)/Number(lista))*1000)/10:0;
const bonPrecioDe=(pct,lista)=>Math.round(Number(lista)*(1-Number(pct)/100));
const bonPctTxt=n=>String(n).replace('.',',');

// ¿Puede el vendedor pedir una bonificación sobre este presupuesto?
// El líder de ventas y el administrador no la piden: ponen el precio y queda autorizado al guardar.
function bonPuede(c){
  if(!c||typeof veTodoCRM!=='function'||veTodoCRM()||rolCRM()!=='ventas') return false;
  if(!['lista','autorizada','rechazada'].includes(c.estado)||c.sin_costo||!(Number(c.precio_lista)>0)) return false;
  if(c.origen==='nota'){
    const p=c.proyecto_id?todos[c.proyecto_id]:null;
    return !!(p&&esNota(p)&&p.ficha.sol==='Presupuesto'&&!esBorrador(p)&&puedeEditar(p));
  }
  return c.vendedor_id===myId;
}
// Botón (o aviso de que ya está pedida) para el presupuesto del vendedor
function bonBotonHTML(c,estilo){
  if(!c) return '';
  if(c.estado==='pendiente'&&rolCRM()==='ventas'&&Number(c.precio_pedido)>0){
    return `<div class="cst-aviso amar" style="margin-top:8px">🎁 <b>Pediste una bonificación del ${bonPctTxt(bonPctDe(c.precio_pedido,c.precio_lista))}%</b> (queda en ${usd(c.precio_pedido)} + IVA).
      Le llegó al administrador: cuando la apruebe vas a poder mandar el presupuesto.</div>`;
  }
  if(!bonPuede(c)) return '';
  return `<button class="btn btn-sec" style="width:100%;margin-top:8px;${estilo||''}" onclick="bonAbrir('${esc(c.id)}')">🎁 Solicitar bonificación</button>`;
}
function bonAbrir(id){
  const c=cotOp(id); if(!c) return;
  if(!bonPuede(c)){toast('⚠️ Este presupuesto ya no admite pedir bonificación');return;}
  const ya=Number(c.precio_final)>0&&Number(c.precio_final)<Number(c.precio_lista)?c.precio_final:null;
  Object.assign(bon,{id,pct:ya?String(bonPctDe(ya,c.precio_lista)):'',precio:ya?String(Math.round(ya)):'',motivo:''});
  bonPintar(); openOverlay(crmModal('m-bon',260).id);
  setTimeout(()=>document.getElementById('bon-pct')?.focus(),50);
}
function bonPintar(){
  const c=cotOp(bon.id); if(!c) return;
  const m=crmModal('m-bon',260), lista=Number(c.precio_lista), u=Number(c.unidades)||1;
  m.querySelector('.crm-body').innerHTML=`<div class="crm-det-top"><div style="min-width:0"><div class="modal-title" style="margin-bottom:2px">🎁 Solicitar bonificación</div>
      <div class="crm-sub">Presupuesto N° ${esc(c.numero)} · ${esc(c.cliente||'')}</div></div>
      <button class="btn btn-sec btn-sm" onclick="closeOverlay('m-bon')" aria-label="Cerrar">✕</button></div>
    <div class="drow"><span class="lbl">Precio de lista</span><span class="val"><b>${usd(lista)}</b> + IVA${u>1?` (las ${u} unidades)`:''}</span></div>
    ${c.estado==='rechazada'&&c.respuesta?`<div class="cst-aviso">❌ La última vez no se autorizó: ${esc(c.respuesta)}</div>`:''}
    <div class="crm-2" style="margin-top:8px">
      <div class="fg"><label>Bonificación (%)</label><input id="bon-pct" type="number" inputmode="decimal" min="0" max="99" step="0.5" value="${esc(bon.pct)}" oninput="bonCambio('pct',this.value)"></div>
      <div class="fg"><label>Queda en (USD sin IVA)</label><input id="bon-precio" type="number" inputmode="decimal" min="0" value="${esc(bon.precio)}" oninput="bonCambio('precio',this.value)"></div></div>
    <div id="bon-res" class="crm-n">${bonResumen(c)}</div>
    <div class="fg" style="margin-top:8px"><label>¿Por qué? <small>(lo lee el administrador)</small></label>
      <textarea rows="3" placeholder="Ej.: compra 3 módulos, paga de contado, la competencia le pasó menos…" oninput="bon.motivo=this.value">${esc(bon.motivo)}</textarea></div>
    <p class="crm-ayuda">Le llega al administrador para aprobar. Mientras tanto el presupuesto sale con "precio a confirmar".</p>
    <div class="flex-btns"><button class="btn btn-sec" onclick="closeOverlay('m-bon')">Cancelar</button>
      <button class="btn btn-nar" id="bon-ok" onclick="bonEnviar()">🎁 Enviar solicitud</button></div>`;
}
function bonResumen(c){
  const p=Number(bon.precio)||0, lista=Number(c.precio_lista);
  if(!p) return '';
  if(p>=lista) return '<span style="color:var(--rojo)">⚠️ Tiene que ser más bajo que el precio de lista.</span>';
  return `Bonificación de <b>${usd(lista-p)}</b> · el cliente paga <b>${usd(p)}</b> + IVA${c.unidades>1?` (${usd(p/c.unidades)} cada una)`:''}.`;
}
function bonCambio(k,v){
  const c=cotOp(bon.id); if(!c) return;
  const lista=Number(c.precio_lista), n=Number(String(v).replace(',','.'));
  if(k==='pct'){bon.pct=v;bon.precio=v===''||!isFinite(n)?'':String(bonPrecioDe(n,lista));const i=document.getElementById('bon-precio');if(i) i.value=bon.precio;}
  else{bon.precio=v;bon.pct=v===''||!isFinite(n)?'':String(bonPctDe(n,lista));const i=document.getElementById('bon-pct');if(i) i.value=bon.pct;}
  const r=document.getElementById('bon-res'); if(r) r.innerHTML=bonResumen(c);
}
async function bonEnviar(){
  const c=cotOp(bon.id); if(!c) return;
  const precio=Math.round(Number(bon.precio)||0), motivo=String(bon.motivo||'').trim();
  if(!(precio>0)){toast('⚠️ Poné el % de bonificación o el precio que querés dejar');return;}
  if(precio>=Number(c.precio_lista)){toast('⚠️ El precio tiene que ser más bajo que el de lista');return;}
  if(!motivo){toast('⚠️ Contale al administrador por qué pedís la bonificación');return;}
  const b=document.getElementById('bon-ok'); if(b){if(b.disabled) return; b.disabled=true;}
  guardando++;
  try{
    let r;
    if(c.origen==='nota'){
      const p=todos[c.proyecto_id]; if(!p) throw new Error('No encontré la nota de pedido');
      await verDesglose();
      const dat=cotNotaDatos(p.ficha);
      r=await sb.rpc('cot_guardar_nota',{p_oportunidad:c.oportunidad_id,p_proyecto:p.id,p_lineas:dat.lineas,p_prod:dat.prod,p_tam:dat.tam,
        p_unidades:dat.uni,p_nombre:NotaPedido.nombreSugerido(p.ficha),p_precio_pedido:precio,p_motivo:'🎁 Bonificación: '+motivo});
    }else{
      r=await sb.rpc('cot_guardar',{p_id:c.id,p_oportunidad:c.oportunidad_id,p_tipologia:c.tipologia,p_cambios:c.cambios||{},
        p_unidades:c.unidades,p_notas:c.notas||null,p_precio_pedido:precio,p_motivo:'🎁 Bonificación: '+motivo});
    }
    if(r.error) throw r.error;
    if(cot.nota&&cot.nota.pid===c.proyecto_id) cot.nota=null;   // la nota abierta vuelve a leer el precio pedido
    await cargarCotizaciones();
    closeOverlay('m-bon');
    const n=cotOp(c.id);
    toast(n&&n.estado==='pendiente'?'🎁 Solicitud enviada: le llegó al administrador para aprobar':'✅ Guardado');
    bonRefrescar(c);
  }catch(e){console.error(e);toast(msgError(e));if(b) b.disabled=false;}
  finally{guardando--;}
}
function bonRefrescar(c){
  if(c.origen==='nota'){
    if(c.proyecto_id&&detalleId===c.proyecto_id&&document.getElementById('m-det')?.classList.contains('active')) verDetalle(c.proyecto_id);
    if(document.getElementById('m-cot')?.classList.contains('active')) cotAbrir(c.id);
  }else if(cot.ver===c.id&&document.getElementById('m-cot')?.classList.contains('active')) cotAbrir(c.id);
  if(typeof crmRefrescar==='function') crmRefrescar();
  rerender();
}

// ════════════════ ADMINISTRADOR: BANDEJA "PARA APROBAR" ════════════════
// Todo precio más bajo que el de lista que espera autorización (la bonificación y el "cambiar el precio" de siempre)
function bonPend(){
  if(rol()!=='admin'||typeof cot==='undefined') return [];
  return cot.lista.filter(c=>c.estado==='pendiente'&&!(c.proyecto_id&&todos[c.proyecto_id]&&esBorrador(todos[c.proyecto_id])))
    .sort((a,b)=>String(a.actualizado_en||'').localeCompare(String(b.actualizado_en||'')));
}
const bonMotivo=c=>String(c.motivo_pedido||'').replace(/^🎁 Bonificación: /,'');
// pedida con el botón 🎁 o con el "Cambiar el precio" de siempre (para el título de la tarjeta)
const bonEsBon=c=>/^🎁 Bonificación: /.test(String(c.motivo_pedido||''));
function bonCardHTML(c){
  const id=esc(c.id), k=cot.costos[c.id], lista=Number(c.precio_lista);
  const a=bon.adm[c.id]||(bon.adm[c.id]={precio:String(Math.round(c.precio_pedido)),pct:String(bonPctDe(c.precio_pedido,lista)),resp:''});
  const p=Number(a.precio)||0, pid=c.origen==='nota'&&c.proyecto_id&&todos[c.proyecto_id]?c.proyecto_id:null;
  return `<div class="card" style="border-left:5px solid var(--amarillo)">
    <div class="card-title">${bonEsBon(c)?'🎁 Bonificación':'💲 Precio más bajo que el de lista'} · ${c.origen==='nota'&&c.proyecto_id&&todos[c.proyecto_id]&&todos[c.proyecto_id].ficha.sol!=='Presupuesto'?'Orden de compra':'Presupuesto'} N° ${esc(c.numero)} · ${esc(c.cliente||'')}</div>
    <div class="crm-n">${esc(c.tipologia_nombre||'Nota de pedido')}${c.unidades>1?' × '+c.unidades:''} · ${c.origen==='nota'?'nota de pedido':'cotizador'} · ${esc(nombreDe(c.vendedor_id))}${typeof aprHace==='function'?aprHace(c.actualizado_en):''}</div>
    ${pid&&typeof aprResumenHTML==='function'?aprResumenHTML(todos[pid].ficha,pid):''}
    <div class="drow"><span class="lbl">Precio de lista</span><span class="val">${usd(lista)} + IVA</span></div>
    <div class="drow"><span class="lbl">Pide</span><span class="val"><b>${bonPctTxt(bonPctDe(c.precio_pedido,lista))}% de bonificación</b> · queda en <b>${usd(c.precio_pedido)}</b></span></div>
    ${bonMotivo(c)?`<div class="crm-n" style="margin:6px 0">💬 ${esc(bonMotivo(c))}</div>`:''}
    <div id="bon-g-${id}">${bonGananciaHTML(c,p)}</div>
    ${pid&&typeof aprM2HTML==='function'?aprM2HTML(todos[pid].ficha,c.precio_pedido):''}
    ${typeof aprDetalleHTML==='function'?aprDetalleHTML(aprFilasCot(c)):''}
    <div class="crm-2" style="margin-top:8px">
      <div class="fg"><label>Bonificación que aprobás (%)</label><input id="bon-apct-${id}" type="number" inputmode="decimal" min="0" step="0.5" value="${esc(a.pct)}" oninput="bonAdmCambio('${id}','pct',this.value)"></div>
      <div class="fg"><label>Queda en (USD)</label><input id="bon-aprecio-${id}" type="number" inputmode="decimal" min="0" value="${esc(a.precio)}" oninput="bonAdmCambio('${id}','precio',this.value)"></div></div>
    <div class="fg"><input type="text" placeholder="Comentario para el vendedor (obligatorio para rechazar)" value="${esc(a.resp)}" oninput="bon.adm['${id}'].resp=this.value"></div>
    <div class="flex-btns">${pid?`<button class="btn btn-sec" onclick="verDetalle('${esc(pid)}')">👁️ Ver</button>`:`<button class="btn btn-sec" onclick="cotAbrir('${id}')">👁️ Ver</button>`}
      <button class="btn btn-sec" onclick="bonResponder('${id}',false)">❌ Rechazar</button>
      <button class="btn btn-verde" onclick="bonResponder('${id}',true)">✅ Aprobar</button></div></div>`;
}
function bonGananciaHTML(c,p){
  const k=cot.costos[c.id]; if(!k||!(p>0)) return '';
  const g=p-k.costo;
  return `<div class="drow"><span class="lbl">🔒 Costo</span><span class="val">${usd(k.costo)}</span></div>
    <div class="drow"><span class="lbl">Ganancia con ese precio</span><span class="val" style="color:${g<0?'var(--rojo)':'var(--verde)'}"><b>${usd(g)}</b> (${Math.round(g/p*100)}% del precio)</span></div>
    <div class="crm-n">Con el precio de lista: ${usd(Number(c.precio_lista)-k.costo)} de ganancia.</div>`;
}
function bonAdmCambio(id,k,v){
  const c=cotOp(id), a=bon.adm[id]; if(!c||!a) return;
  const lista=Number(c.precio_lista), n=Number(String(v).replace(',','.'));
  if(k==='pct'){a.pct=v;a.precio=v===''||!isFinite(n)?'':String(bonPrecioDe(n,lista));const i=document.getElementById('bon-aprecio-'+id);if(i) i.value=a.precio;}
  else{a.precio=v;a.pct=v===''||!isFinite(n)?'':String(bonPctDe(n,lista));const i=document.getElementById('bon-apct-'+id);if(i) i.value=a.pct;}
  const g=document.getElementById('bon-g-'+id); if(g) g.innerHTML=bonGananciaHTML(c,Number(a.precio)||0);
}
async function bonResponder(id,ok){
  const c=cotOp(id), a=bon.adm[id]; if(!c||!a) return;
  const precio=Math.round(Number(a.precio)||0);
  if(ok&&!(precio>0)){toast('⚠️ Poné el % o el precio que aprobás');return;}
  cot.aut[id]={precio:ok?precio:null,resp:a.resp||''};
  await cotAutorizar(id,ok);
  if(!cotOp(id)||cotOp(id).estado!=='pendiente') delete bon.adm[id];
  if(typeof renderAprobar==='function') renderAprobar();
  if(typeof pintarBnav==='function') pintarBnav();
}
