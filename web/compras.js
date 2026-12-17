// ════════════════════════════════════════════════
// COMPRAS — etapa 1: pedido de compra, presupuestos y orden de compra (migración 0064)
// Pedido de Cristian 11/12 y 17/12/2026: que las compras dejen de pasar por WhatsApp.
//   1. El pañol arma el pedido: insumos del maestro (o escritos a mano), cantidades, para qué proyecto
//      (o stock general) y para cuándo.
//   2. Quien va a los proveedores carga cada presupuesto: proveedor, total en pesos, entrega y foto o PDF.
//   3. Administración (rol administracion) o el administrador elige uno y aprueba: sale la OC numerada,
//      para imprimir o mandar por WhatsApp. Más de $50.000 (parámetro) → hacen falta 3 presupuestos.
// Esta etapa no mueve stock ni cambia costos (eso viene en las etapas 2 a 4).
// ════════════════════════════════════════════════
const CMP_EST={pedido:{l:'🕐 Esperando aprobación',c:'b-amar'},aprobado:{l:'✅ OC emitida',c:'b-verde'},
  rechazado:{l:'⛔ Rechazado',c:'b-gris'},anulado:{l:'🗑️ Anulado',c:'b-gris'}};
const cmp={pedidos:[],items:{},presup:{},insumos:[],proyectos:[],minimo:50000,listo:false,falta:false,
  filtro:'abiertos',abierto:null,nuevo:null,cargando:false,subiendo:false};

const pideCompras=()=>['admin','administracion','lider','panol'].includes(rol());
const apruebaCompras=()=>['admin','administracion'].includes(rol());
const pesos=n=>'$ '+(Number(n)||0).toLocaleString('es-AR',{minimumFractionDigits:0,maximumFractionDigits:2});
const cmpFecha=x=>x?new Date(x).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric'}):'';

async function cargarCompras(){
  if(!pideCompras()&&rol()!=='lectura') return;
  try{
    const [ps,its,prs]=await Promise.all([traerSinOrden('compras_pedidos'),traerSinOrden('compras_items'),traerSinOrden('compras_presupuestos')]);
    cmp.pedidos=ps.sort((a,b)=>b.numero-a.numero);
    cmp.items={}; its.sort((a,b)=>a.orden-b.orden).forEach(i=>(cmp.items[i.pedido_id]??=[]).push(i));
    cmp.presup={}; prs.sort((a,b)=>new Date(a.creado_en)-new Date(b.creado_en)).forEach(p=>(cmp.presup[p.pedido_id]??=[]).push(p));
    if(!cmp.listo&&pideCompras()){
      const [ins,pro]=await Promise.all([sb.rpc('compras_insumos'),sb.rpc('compras_proyectos')]);
      cmp.insumos=ins.data||[]; cmp.proyectos=pro.data||[];
    }
    const par=await sb.rpc('compras_monto_3_presupuestos');
    if(!par.error&&par.data!=null) cmp.minimo=Number(par.data)||cmp.minimo;
    cmp.listo=true; cmp.falta=false;
  }catch(e){console.warn('Compras no disponible (¿falta la migración 0064?)',e); cmp.falta=true;}
}

async function renderCompras(){
  const el=document.getElementById('compras-content'); if(!el) return;
  if(!cmp.cargando){cmp.cargando=true; await cargarCompras(); cmp.cargando=false;}
  if(cmp.falta){el.innerHTML=`<div class="card" style="font-size:13px;color:var(--gris-m)">Compras todavía no está disponible: falta correr la migración 0064 en Supabase.</div>`;return;}
  const abiertos=cmp.pedidos.filter(p=>p.estado==='pedido');
  const lista=cmp.filtro==='abiertos'?abiertos:cmp.filtro==='oc'?cmp.pedidos.filter(p=>p.estado==='aprobado'):cmp.pedidos;
  el.innerHTML=`
    <details class="card ayuda-pleg" style="border-left:5px solid var(--azul)">
      <summary class="card-title">ℹ️ Cómo funciona</summary>
      <div style="font-size:13px;color:var(--gris);line-height:1.5;margin-top:6px">
        1️⃣ <b>Pañol</b>: tocá <b>+ Nuevo pedido</b>, elegí los insumos y para qué proyecto.<br>
        2️⃣ <b>Quien va al proveedor</b>: en el pedido, <b>+ Presupuesto</b> con el total y una foto, el PDF o el Excel.
        Si la compra pasa de <b>${pesos(cmp.minimo)}</b> se piden <b>3 presupuestos</b> (si es urgente, se aprueba con menos dejando el motivo).<br>
        3️⃣ <b>Administración</b>: elige el presupuesto y aprueba. Sale la <b>OC</b> para imprimir o mandar por WhatsApp.<br>
        Sin OC aprobada no se compra.
      </div>
    </details>
    ${pideCompras()?(cmp.nuevo?cmpFormNuevo():`<button class="btn btn-nar" style="width:100%;margin-bottom:12px" onclick="cmpNuevo()">+ Nuevo pedido de compra</button>`):''}
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap">
      ${[['abiertos',`🕐 Esperando aprobación (${abiertos.length})`],['oc','✅ Con OC'],['todos','Todos']].map(([k,t])=>
        `<button class="btn btn-sm ${cmp.filtro===k?'btn-nar':'btn-sec'}" onclick="cmp.filtro='${k}';renderCompras()">${t}</button>`).join('')}
    </div>
    ${lista.length?lista.map(cmpTarjeta).join(''):`<div class="card" style="font-size:13px;color:var(--gris-m)">No hay pedidos ${cmp.filtro==='abiertos'?'esperando aprobación':''}.</div>`}`;
}

// ── Pedido nuevo ──
function cmpNuevo(){cmp.nuevo={items:[],proy:'',para:'',nota:''};renderCompras();}
function cmpFormNuevo(){
  const n=cmp.nuevo;
  return `<div class="card" style="border-left:5px solid var(--nar)">
    <div class="card-title">🛒 Nuevo pedido de compra</div>
    <div class="fg"><label>Insumo</label>
      <input id="cmp-ins" list="cmp-ins-lista" placeholder="Buscá en el maestro o escribilo" autocomplete="off">
      <datalist id="cmp-ins-lista">${cmp.insumos.map(i=>`<option value="${esc(i.nombre)}">${esc(i.codigo)}${i.unidad_compra||i.unidad?' · se pide por '+esc(i.unidad_compra||i.unidad):''}</option>`).join('')}</datalist></div>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px">
      <div class="fg"><label for="cmp-cant">Cantidad</label><input id="cmp-cant" type="number" min="0" step="any" inputmode="decimal"></div>
      <div class="fg"><label for="cmp-uni">Unidad</label><input id="cmp-uni" placeholder="u, m², chapa…"></div>
    </div>
    <button class="btn btn-sec" style="width:100%;margin-bottom:12px" onclick="cmpAgregarItem()">+ Agregar insumo</button>
    ${n.items.length?`<div style="margin-bottom:10px">${n.items.map((it,i)=>`<div class="persona-item" style="padding:6px 0">
      <div class="persona-info"><div class="persona-nombre" style="font-size:13px">${esc(it.descripcion)}</div>
      <div class="persona-rol">${esc(it.cantidad)} ${esc(it.unidad||'')}${cmpEquiv(it)}${it.insumo_codigo?' · '+esc(it.insumo_codigo):' · fuera del maestro'}</div></div>
      <button class="btn btn-sec btn-sm" onclick="cmp.nuevo.items.splice(${i},1);renderCompras()">✕</button></div>`).join('')}</div>`
      :'<div style="font-size:12px;color:var(--gris-m);margin-bottom:10px">Todavía no agregaste insumos.</div>'}
    <div class="fg"><label>Para</label><select id="cmp-proy" onchange="cmp.nuevo.proy=this.value">
      <option value="">📦 Stock general del pañol</option>
      ${cmp.proyectos.map(p=>`<option value="${esc(p.id)}" ${n.proy===p.id?'selected':''}>${esc(p.nombre)} · ${esc(p.cliente)}</option>`).join('')}</select></div>
    <div class="fg"><label>Lo necesito para</label><input id="cmp-para" type="date" value="${esc(n.para)}" onchange="cmp.nuevo.para=this.value"></div>
    <div class="fg"><label>Nota <small>(opcional)</small></label><textarea id="cmp-nota" rows="2" maxlength="1000" oninput="cmp.nuevo.nota=this.value" placeholder="Marca, medida, proveedor sugerido…">${esc(n.nota)}</textarea></div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-sec" style="flex:1" onclick="cmp.nuevo=null;renderCompras()">Cancelar</button>
      <button class="btn btn-verde" style="flex:2" onclick="cmpGuardarPedido()">📨 Enviar pedido</button>
    </div></div>`;
}
function cmpAgregarItem(){
  const txt=(document.getElementById('cmp-ins').value||'').trim();
  const cant=Number(document.getElementById('cmp-cant').value);
  let uni=(document.getElementById('cmp-uni').value||'').trim();
  if(!txt){toast('⚠️ Escribí o elegí el insumo');return;}
  if(!(cant>0)){toast('⚠️ Poné la cantidad');return;}
  const m=cmp.insumos.find(i=>i.nombre.toLowerCase()===txt.toLowerCase()||i.codigo.toLowerCase()===txt.toLowerCase());
  // se pide en la unidad de compra del maestro (rollo) si la tiene; el costo sigue en su unidad (m²)
  const uc=m?(m.unidad_compra||m.unidad||''):'';
  if(m&&!uni) uni=uc;
  const enCompra=m&&m.unidad_compra&&uni.toLowerCase()===m.unidad_compra.toLowerCase();
  cmp.nuevo.items.push({insumo_codigo:m?m.codigo:null,descripcion:m?m.nombre:txt,cantidad:cant,unidad:uni,
    factor:enCompra&&m.compra_factor?Number(m.compra_factor):null,unidad_costo:m?m.unidad||null:null});
  renderCompras();
  setTimeout(()=>document.getElementById('cmp-ins')?.focus(),50);
}
async function cmpGuardarPedido(){
  const n=cmp.nuevo; if(!n.items.length){toast('⚠️ Agregá al menos un insumo');return;}
  const pr=cmp.proyectos.find(p=>p.id===n.proy);
  try{
    const {data,error}=await sb.from('compras_pedidos').insert({creado_por:myId,proyecto_id:pr?pr.id:null,
      proyecto_nombre:pr?`${pr.nombre} · ${pr.cliente}`:null,necesita_para:n.para||null,nota:(n.nota||'').trim()||null}).select('id').single();
    if(error) throw error;
    const {error:e2}=await sb.from('compras_items').insert(n.items.map((it,i)=>({...it,pedido_id:data.id,orden:i})));
    if(e2) throw e2;
    cmp.nuevo=null; cmp.abierto=data.id; cmp.filtro='abiertos';
    toast('✅ Pedido enviado'); renderCompras();
  }catch(e){toast(msgError(e));}
}

// "10 rollo (≈ 180 M2)": la cantidad pedida y su equivalente en la unidad del costo
function cmpEquiv(i){
  const f=Number(i.factor);
  return f>0&&i.unidad_costo?` <span style="color:var(--gris-m);font-size:12px">(≈ ${(Math.round(Number(i.cantidad)*f*100)/100).toLocaleString('es-AR')} ${esc(i.unidad_costo)})</span>`:'';
}
// ── Tarjeta de un pedido ──
function cmpTarjeta(p){
  const its=cmp.items[p.id]||[], prs=cmp.presup[p.id]||[], ab=cmp.abierto===p.id, est=CMP_EST[p.estado]||CMP_EST.pedido;
  const eleg=prs.find(x=>x.id===p.presupuesto_elegido);
  const resumen=its.slice(0,2).map(i=>i.descripcion).join(', ')+(its.length>2?` y ${its.length-2} más`:'');
  return `<div class="card" style="${p.estado==='pedido'?'border-left:5px solid var(--amar)':''}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;cursor:pointer" onclick="cmp.abierto=${ab?'null':`'${p.id}'`};renderCompras()">
      <div><div class="card-title" style="margin-bottom:2px">Pedido N° ${p.numero}${p.oc_numero?` · <span style="color:var(--verde)">OC N° ${p.oc_numero}</span>`:''}</div>
        <div style="font-size:13px">${esc(resumen)||'—'}</div>
        <div style="font-size:12px;color:var(--gris-m)">${esc(p.proyecto_nombre||'📦 Stock general')} · ${esc(nombreDe(p.creado_por))} · ${cmpFecha(p.creado_en)}${p.necesita_para?' · para el '+esc(fechaCorta(p.necesita_para)):''}</div></div>
      <div style="text-align:right"><span class="badge ${est.c}">${est.l}</span>
        <div style="font-size:12px;color:var(--gris-m);margin-top:4px">${prs.length} presupuesto${prs.length===1?'':'s'}</div></div>
    </div>
    ${ab?cmpDetalle(p,its,prs,eleg):''}
  </div>`;
}
function cmpDetalle(p,its,prs,eleg){
  const max=prs.reduce((m,x)=>Math.max(m,Number(x.total_ars)||0),0);
  const necesita3=prs.length<3&&prs.some(x=>Number(x.total_ars)>cmp.minimo);
  const abierto=p.estado==='pedido';
  return `<div style="margin-top:10px;border-top:1px solid var(--borde);padding-top:10px">
    <div class="sec-title" style="margin-top:0">Insumos</div>
    ${its.map(i=>`<div style="font-size:13px;padding:3px 0">• <b>${esc(i.cantidad)} ${esc(i.unidad||'')}</b>${cmpEquiv(i)} ${esc(i.descripcion)}${i.insumo_codigo?` <span style="color:var(--gris-m);font-size:11px">${esc(i.insumo_codigo)}</span>`:''}</div>`).join('')}
    ${p.nota?`<div style="font-size:12px;color:var(--gris);margin-top:6px">📝 ${esc(p.nota)}</div>`:''}
    <div class="sec-title">Presupuestos</div>
    ${prs.length?prs.map(x=>`<div class="persona-item" style="padding:6px 0;${x.id===p.presupuesto_elegido?'background:#e9f7ef;border-radius:8px;padding:6px':''}">
      <div class="persona-info"><div class="persona-nombre" style="font-size:13px">${esc(x.proveedor)} · <b>${pesos(x.total_ars)}</b>${x.id===p.presupuesto_elegido?' ✅':''}</div>
        <div class="persona-rol">${x.entrega?'Entrega: '+esc(x.entrega)+' · ':''}cargó ${esc(nombreDe(x.cargado_por))}${x.nota?' · '+esc(x.nota):''}</div>
        <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap">
          ${x.archivo?`<button class="btn btn-sec btn-sm" onclick="cmpVerArchivo('${esc(x.archivo)}')">📎 Ver presupuesto</button>`:''}
          ${abierto&&apruebaCompras()?`<button class="btn btn-verde btn-sm" onclick="cmpAprobar('${p.id}','${x.id}')">✅ Aprobar este</button>`:''}
          ${abierto&&(x.cargado_por===myId||apruebaCompras())?`<button class="btn btn-sec btn-sm" onclick="cmpBorrarPresup('${x.id}')">✕</button>`:''}
        </div></div></div>`).join(''):'<div style="font-size:12px;color:var(--gris-m)">Todavía no hay presupuestos.</div>'}
    ${abierto&&necesita3?`<div style="font-size:12px;color:var(--rojo);margin-top:6px">Más de ${pesos(cmp.minimo)}: se piden 3 presupuestos (faltan ${3-prs.length}). Si es urgente, se puede aprobar igual escribiendo el motivo.</div>`:''}
    ${abierto&&pideCompras()?cmpFormPresup(p.id):''}
    ${abierto&&apruebaCompras()?`<div style="margin-top:10px"><button class="btn btn-rojo btn-sm" onclick="cmpRechazar('${p.id}')">⛔ Rechazar pedido</button></div>`:''}
    ${abierto&&p.creado_por===myId&&!apruebaCompras()?`<div style="margin-top:10px"><button class="btn btn-sec btn-sm" onclick="cmpAnular('${p.id}')">🗑️ Anular mi pedido</button></div>`:''}
    ${p.estado==='aprobado'&&eleg?`<div style="margin-top:10px;font-size:13px">OC N° <b>${p.oc_numero}</b> a <b>${esc(eleg.proveedor)}</b> por <b>${pesos(eleg.total_ars)}</b>. Aprobó ${esc(nombreDe(p.aprobado_por))} el ${cmpFecha(p.aprobado_en)}.</div>
      <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
        <button class="btn btn-sec btn-sm" onclick="cmpImprimirOC('${p.id}')">🖨️ Ver / imprimir OC</button>
        <button class="btn btn-sec btn-sm" onclick="cmpWhatsappOC('${p.id}')">💬 Mandar por WhatsApp</button></div>`:''}
    ${p.motivo?`<div style="font-size:13px;margin-top:8px">${p.estado==='aprobado'?'⚠️ ':'Motivo: '}${esc(p.motivo)} (${esc(nombreDe(p.aprobado_por||p.creado_por))})</div>`:''}
  </div>`;
}
function cmpFormPresup(pid){
  return `<details style="margin-top:10px" ${cmp.presAbierto===pid?'open':''} ontoggle="if(this.open)cmp.presAbierto='${pid}'">
    <summary class="btn btn-sec btn-sm" style="display:inline-block">+ Presupuesto</summary>
    <div style="margin-top:8px">
      <div class="fg"><label>Proveedor</label><input id="cpr-prov-${pid}" maxlength="120" list="cpr-provs"></div>
      <datalist id="cpr-provs">${[...new Set(Object.values(cmp.presup).flat().map(x=>x.proveedor))].map(v=>`<option value="${esc(v)}">`).join('')}</datalist>
      <div class="fg"><label>Total en pesos</label><input id="cpr-tot-${pid}" type="number" min="0" step="any" inputmode="decimal"></div>
      <div class="fg"><label>Entrega <small>(opcional)</small></label><input id="cpr-ent-${pid}" maxlength="80" placeholder="Ej.: en 3 días, retira planta"></div>
      <div class="fg"><label>Nota <small>(opcional)</small></label><input id="cpr-nota-${pid}" maxlength="300"></div>
      <div class="fg"><label>Presupuesto del proveedor <small>(foto, PDF o Excel)</small></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label class="btn btn-sec btn-sm" style="cursor:pointer;flex:1;text-align:center">📷 Sacar foto
            <input type="file" accept="image/*" capture="environment" style="display:none" onchange="cmpElegirArchivo('${pid}',this)"></label>
          <label class="btn btn-sec btn-sm" style="cursor:pointer;flex:1;text-align:center">📎 Subir archivo
            <input type="file" accept="image/*,application/pdf,.pdf,.xls,.xlsx,.csv" style="display:none" onchange="cmpElegirArchivo('${pid}',this)"></label>
        </div>
        <div id="cpr-arch-${pid}" style="font-size:12px;color:var(--gris-m);margin-top:6px">${cmp.archivo?.[pid]?'📎 '+esc(cmp.archivo[pid].name):'Todavía no adjuntaste nada.'}</div></div>
      <button class="btn btn-verde btn-sm" onclick="cmpGuardarPresup('${pid}')">Guardar presupuesto</button>
    </div></details>`;
}
async function cmpGuardarPresup(pid){
  if(cmp.subiendo) return;
  const v=id=>(document.getElementById(id+'-'+pid)?.value||'').trim();
  const prov=v('cpr-prov'), tot=Number(v('cpr-tot'));
  if(!prov){toast('⚠️ Falta el proveedor');return;}
  if(!(tot>=0)||v('cpr-tot')===''){toast('⚠️ Falta el total');return;}
  const f=cmp.archivo?.[pid];
  cmp.subiendo=true;
  try{
    let archivo=null;
    if(f){
      const img=/^image\//.test(f.type);
      let blob=f; if(img&&typeof sugAchicar==='function') blob=await sugAchicar(f);
      const ext=img?'jpg':((f.name.match(/\.([a-z0-9]{2,5})$/i)||[])[1]||'pdf').toLowerCase();
      archivo=`${pid}/${Date.now()}.${ext}`;
      const {error}=await sb.storage.from('compras').upload(archivo,blob,{contentType:img?'image/jpeg':(f.type||'application/octet-stream')});
      if(error) throw error;
    }
    const {error}=await sb.from('compras_presupuestos').insert({pedido_id:pid,proveedor:prov,total_ars:tot,
      entrega:v('cpr-ent')||null,nota:v('cpr-nota')||null,archivo,cargado_por:myId});
    if(error) throw error;
    cmp.presAbierto=null; delete cmp.archivo[pid]; toast('✅ Presupuesto cargado'); renderCompras();
  }catch(e){toast(msgError(e));}
  finally{cmp.subiendo=false;}
}
function cmpElegirArchivo(pid,input){
  const f=input.files[0]; input.value=''; if(!f) return;
  if(f.size>25*1024*1024){toast('⚠️ El archivo pesa más de 25 MB');return;}
  (cmp.archivo??={})[pid]=f;
  const el=document.getElementById('cpr-arch-'+pid); if(el) el.textContent='📎 '+(f.name||'foto');
  if(/^image\//.test(f.type)||/pdf/.test(f.type)) cmpLeerPresupuesto(pid,f);
}
// Lectura automática en el mismo celular, sin costo (web/leer-presupuesto.js): completa proveedor, total, entrega
// y nota. Solo llena lo vacío y la persona revisa antes de guardar. Si falla, se completa a mano como siempre.
async function cmpLeerPresupuesto(pid,f){
  const aviso=t=>{const e=document.getElementById('cpr-arch-'+pid); if(e) e.innerHTML=`📎 ${esc(f.name||'foto')}<br>${t}`;};
  aviso('🔎 Leyendo el presupuesto… (la primera vez tarda un poco más)');
  try{
    const d=await leerPresupuestoLocal(f,aviso);
    const poner=(id,v)=>{const i=document.getElementById(id+'-'+pid); if(i&&v!=null&&v!==''&&!i.value.trim()){i.value=v;return true;}return false;};
    const n=[poner('cpr-prov',d.proveedor),poner('cpr-tot',d.total_ars),poner('cpr-ent',d.entrega),poner('cpr-nota',d.nota)].filter(Boolean).length;
    aviso(n?'✅ Completé lo que pude leer: revisalo antes de guardar.'+(d.total_ars==null?' No encontré el total.':'')
      :'⚠️ No pude leer los datos: completalos a mano.');
  }catch(e){console.warn(e);aviso('⚠️ No se pudo leer solo: completá los datos a mano.');}
}
async function cmpBorrarPresup(id){
  if(!await confirmar('¿Borrar este presupuesto?')) return;
  const {error}=await sb.from('compras_presupuestos').delete().eq('id',id);
  if(error){toast(msgError(error));return;} renderCompras();
}
async function cmpVerArchivo(ruta){
  const w=window.open('','_blank');
  const {data,error}=await sb.storage.from('compras').createSignedUrl(ruta,600);
  if(error||!data){if(w)w.close();toast('⚠️ No se pudo abrir el archivo');return;}
  if(w) w.location=data.signedUrl; else location.href=data.signedUrl;
}
async function cmpAprobar(pid,prid){
  const x=(cmp.presup[pid]||[]).find(y=>y.id===prid);
  const cant=(cmp.presup[pid]||[]).length;
  let motivo=null;
  if(Number(x?.total_ars)>cmp.minimo&&cant<3){
    motivo=prompt(`Esta compra pasa de ${pesos(cmp.minimo)} y tiene ${cant} presupuesto${cant===1?'':'s'}. ¿Por qué se aprueba sin 3? (queda anotado en el pedido)`);
    if(motivo==null) return; if(!motivo.trim()){toast('⚠️ Escribí el motivo');return;}
  }else if(!await confirmar(`¿Aprobar la compra a ${x?.proveedor} por ${pesos(x?.total_ars)}? Se emite la OC.`)) return;
  const {data,error}=await sb.rpc('compras_aprobar',{p_pedido:pid,p_presupuesto:prid,p_motivo:motivo});
  if(error){toast(msgError(error));return;}
  toast(`✅ OC N° ${data} emitida`); renderCompras();
}
async function cmpRechazar(pid){
  const m=prompt('¿Por qué se rechaza el pedido?'); if(m==null) return;
  if(!m.trim()){toast('⚠️ Escribí el motivo');return;}
  const {error}=await sb.rpc('compras_rechazar',{p_pedido:pid,p_motivo:m});
  if(error){toast(msgError(error));return;} toast('Pedido rechazado'); renderCompras();
}
async function cmpAnular(pid){
  if(!await confirmar('¿Anular este pedido?')) return;
  const {error}=await sb.from('compras_pedidos').update({estado:'anulado',motivo:'Anulado por quien lo pidió'}).eq('id',pid);
  if(error){toast(msgError(error));return;} renderCompras();
}

// ── OC para imprimir o mandar ──
function cmpDatosOC(pid){
  const p=cmp.pedidos.find(x=>x.id===pid), its=cmp.items[pid]||[], e=(cmp.presup[pid]||[]).find(x=>x.id===p?.presupuesto_elegido);
  return {p,its,e};
}
function cmpImprimirOC(pid){
  const {p,its,e}=cmpDatosOC(pid); if(!p||!e) return;
  const w=window.open('','_blank'); if(!w){toast('⚠️ El navegador bloqueó la ventana');return;}
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>OC ${p.oc_numero}</title>
    <style>body{font-family:system-ui,sans-serif;margin:32px;color:#222}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}
    td,th{border:1px solid #ccc;padding:6px 8px;text-align:left;font-size:14px}.m{color:#666;font-size:13px}</style></head><body>
    <h1>Orden de compra N° ${p.oc_numero}</h1>
    <div class="m">Fecha: ${cmpFecha(p.aprobado_en)} · Pedido N° ${p.numero} · Aprobó: ${esc(nombreDe(p.aprobado_por))}</div>
    <p><b>Proveedor:</b> ${esc(e.proveedor)}<br><b>Total presupuestado:</b> ${pesos(e.total_ars)}${e.entrega?`<br><b>Entrega:</b> ${esc(e.entrega)}`:''}
    <br><b>Destino:</b> ${esc(p.proyecto_nombre||'Stock general del pañol')}${p.necesita_para?`<br><b>Se necesita para:</b> ${esc(fechaCorta(p.necesita_para))}`:''}</p>
    <table><tr><th>Cantidad</th><th>Unidad</th><th>Descripción</th><th>Código</th></tr>
    ${its.map(i=>`<tr><td>${esc(i.cantidad)}</td><td>${esc(i.unidad||'')}</td><td>${esc(i.descripcion)}</td><td>${esc(i.insumo_codigo||'')}</td></tr>`).join('')}</table>
    ${p.nota?`<p class="m">Nota: ${esc(p.nota)}</p>`:''}
    <p class="m" style="margin-top:32px">Al entregar, presentar el remito con el N° de OC.</p>
    <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}
function cmpWhatsappOC(pid){
  const {p,its,e}=cmpDatosOC(pid); if(!p||!e) return;
  const txt=`Orden de compra N° ${p.oc_numero}\nProveedor: ${e.proveedor}\nTotal presupuestado: ${pesos(e.total_ars)}\n\n`
    +its.map(i=>`• ${i.cantidad} ${i.unidad||''} ${i.descripcion}`).join('\n')
    +(e.entrega?`\n\nEntrega: ${e.entrega}`:'')+`\n\nAl entregar, presentar el remito con el N° de OC.`;
  window.open('https://wa.me/?text='+encodeURIComponent(txt),'_blank');
}
