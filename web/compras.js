// ════════════════════════════════════════════════
// COMPRAS — etapa 1: pedido de compra, presupuestos y orden de compra (migración 0064)
// Pedido de Cristian 11/12 y 17/12/2026: que las compras dejen de pasar por WhatsApp.
//   1. El pañol arma el pedido: insumos del maestro (o escritos a mano), cantidades, para qué proyecto
//      (o stock general) y para cuándo.
//   2. Quien va a los proveedores carga cada presupuesto: proveedor, total en pesos, entrega y foto o PDF.
//   3. Administración (rol administracion) o el administrador elige uno y aprueba: sale la OC numerada,
//      para imprimir o mandar por WhatsApp. Más de $50.000 (parámetro) → hacen falta 3 presupuestos.
// Etapa 2 (migración 0065, Cristian 17/12: "que la gente de planta solo use la app"):
//   4. Llega el proveedor: el pañol abre la OC, toca Recibir, pone cuánto llegó, el N° de remito y una foto.
//      Se puede recibir en partes. Si llega algo sin OC, lo registra igual y Administración lo regulariza.
//   5. Administración baja la OC y el remito en el formato que importa Flexxus (el de la planilla
//      "Asistente de compras"), con el código de Flexxus de cada insumo.
// Todavía no mueve stock ni cambia costos de la app (etapas 3 y 4).
// ════════════════════════════════════════════════
const CMP_EST={pedido:{l:'🕐 Esperando aprobación',c:'b-amar'},aprobado:{l:'✅ OC emitida · por recibir',c:'b-azul'},
  parcial:{l:'📦 Recibida en parte',c:'b-amar'},recibido:{l:'📥 Recibida',c:'b-verde'},
  rechazado:{l:'⛔ Rechazado',c:'b-gris'},anulado:{l:'🗑️ Anulado',c:'b-gris'}};
const cmp={pedidos:[],items:{},presup:{},rec:{},recIt:{},sinoc:null,recibir:null,insumos:[],proyectos:[],minimo:50000,listo:false,falta:false,
  filtro:'abiertos',abierto:null,nuevo:null,cargando:false,subiendo:false};

const pideCompras=()=>['admin','administracion','lider','panol'].includes(rol());
const apruebaCompras=()=>['admin','administracion'].includes(rol());
const pesos=n=>'$ '+(Number(n)||0).toLocaleString('es-AR',{minimumFractionDigits:0,maximumFractionDigits:2});
const cmpFecha=x=>x?new Date(x).toLocaleDateString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric'}):'';

async function cargarCompras(){
  if(!pideCompras()&&rol()!=='lectura') return;
  try{
    const [ps,its,prs]=await Promise.all([traerSinOrden('compras_pedidos'),traerSinOrden('compras_items'),traerSinOrden('compras_presupuestos')]);
    // recepciones (0065): si la migración todavía no corrió, Compras sigue andando sin esta parte
    let rcs=[],rci=[]; try{[rcs,rci]=await Promise.all([traerSinOrden('compras_recepciones'),traerSinOrden('compras_recepcion_items')]);cmp.sinRecep=false;}catch(e){cmp.sinRecep=true;}
    cmp.rec={}; rcs.sort((a,b)=>new Date(a.recibido_en)-new Date(b.recibido_en)).forEach(r=>(cmp.rec[r.pedido_id]??=[]).push(r));
    cmp.recIt={}; rci.forEach(r=>(cmp.recIt[r.recepcion_id]??=[]).push(r));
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
  const porRecibir=cmp.pedidos.filter(p=>['aprobado','parcial'].includes(p.estado));
  const sinOC=cmp.pedidos.filter(p=>p.sin_oc&&!p.oc_numero);
  const lista=cmp.filtro==='abiertos'?abiertos:cmp.filtro==='recibir'?porRecibir:cmp.filtro==='sinoc'?sinOC:cmp.pedidos;
  el.innerHTML=`
    <details class="card ayuda-pleg" style="border-left:5px solid var(--azul)">
      <summary class="card-title">ℹ️ Cómo funciona</summary>
      <div style="font-size:13px;color:var(--gris);line-height:1.5;margin-top:6px">
        1️⃣ <b>Pañol</b>: tocá <b>+ Nuevo pedido</b>, elegí los insumos y para qué proyecto.<br>
        2️⃣ <b>Quien va al proveedor</b>: en el pedido, <b>+ Presupuesto</b> con el total y una foto, el PDF o el Excel.
        Si la compra pasa de <b>${pesos(cmp.minimo)}</b> se piden <b>3 presupuestos</b> (si es urgente, se aprueba con menos dejando el motivo).<br>
        3️⃣ <b>Administración</b>: elige el presupuesto y aprueba. Sale la <b>OC</b> para imprimir o mandar por WhatsApp.<br>
        4️⃣ <b>Pañol</b>: cuando llega, abrí la OC en <b>📦 Por recibir</b> y tocá <b>Recibir</b>: cuánto llegó, N° de remito y foto.
        Si llegó algo sin OC, usá <b>📥 Recibí algo sin OC</b>.<br>
        5️⃣ <b>Administración</b>: en cada OC baja los archivos para importar en Flexxus.<br>
        Sin OC aprobada no se compra.
      </div>
    </details>
    ${pideCompras()?(cmp.nuevo?cmpFormNuevo():cmp.sinoc?cmpFormSinOC():`<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
      <button class="btn btn-nar" style="flex:2;min-width:180px" onclick="cmpNuevo()">+ Nuevo pedido de compra</button>
      ${cmp.sinRecep?'':`<button class="btn btn-sec" style="flex:1;min-width:150px" onclick="cmpNuevoSinOC()">📥 Recibí algo sin OC</button>`}</div>`):''}
    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap">
      ${[['abiertos',`🕐 Esperando aprobación (${abiertos.length})`],['recibir',`📦 Por recibir (${porRecibir.length})`],
        ...(sinOC.length||cmp.filtro==='sinoc'?[['sinoc',`⚠️ Llegó sin OC (${sinOC.length})`]]:[]),['todos','Todos']].map(([k,t])=>
        `<button class="btn btn-sm ${cmp.filtro===k?'btn-nar':'btn-sec'}" onclick="cmp.filtro='${k}';renderCompras()">${t}</button>`).join('')}
    </div>
    ${lista.length?lista.map(cmpTarjeta).join(''):`<div class="card" style="font-size:13px;color:var(--gris-m)">No hay pedidos ${{abiertos:'esperando aprobación',recibir:'por recibir',sinoc:'sin OC'}[cmp.filtro]||''}.</div>`}`;
}

// ── Pedido nuevo ──
function cmpNuevo(){cmp.sinoc=null;cmp.nuevo={items:[],proy:'',para:'',nota:''};renderCompras();}
function cmpFormNuevo(){
  const n=cmp.nuevo;
  return `<div class="card" style="border-left:5px solid var(--nar)">
    <div class="card-title">🛒 Nuevo pedido de compra</div>
    ${cmpSelectorItems(n)}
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
// Buscador de insumos + lista de lo agregado (pedido nuevo y "recibí algo sin OC")
function cmpSelectorItems(n){
  return `<div class="fg"><label>Insumo</label>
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
      <button class="btn btn-sec btn-sm" onclick="(cmp.nuevo||cmp.sinoc).items.splice(${i},1);renderCompras()">✕</button></div>`).join('')}</div>`
      :'<div style="font-size:12px;color:var(--gris-m);margin-bottom:10px">Todavía no agregaste insumos.</div>'}`;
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
  (cmp.nuevo||cmp.sinoc).items.push({insumo_codigo:m?m.codigo:null,descripcion:m?m.nombre:txt,cantidad:cant,unidad:uni,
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
  const its=cmp.items[p.id]||[], prs=cmp.presup[p.id]||[], ab=cmp.abierto===p.id;
  const est=p.sin_oc&&!p.oc_numero?{l:'⚠️ Llegó sin OC',c:'b-rojo'}:(CMP_EST[p.estado]||CMP_EST.pedido);
  const eleg=prs.find(x=>x.id===p.presupuesto_elegido);
  const resumen=its.slice(0,2).map(i=>i.descripcion).join(', ')+(its.length>2?` y ${its.length-2} más`:'');
  return `<div class="card" style="${p.estado==='pedido'||p.estado==='parcial'?'border-left:5px solid var(--amar)':p.sin_oc&&!p.oc_numero?'border-left:5px solid var(--rojo)':''}">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;cursor:pointer" onclick="cmp.abierto=${ab?'null':`'${p.id}'`};renderCompras()">
      <div><div class="card-title" style="margin-bottom:2px">Pedido N° ${p.numero}${p.oc_numero?` · <span style="color:var(--verde)">OC N° ${p.oc_numero}</span>`:''}</div>
        <div style="font-size:13px">${esc(resumen)||'—'}</div>
        <div style="font-size:12px;color:var(--gris-m)">${p.sin_oc?'📥 '+esc(p.proveedor||'')+' · ':''}${esc(p.proyecto_nombre||'📦 Stock general')} · ${esc(nombreDe(p.creado_por))} · ${cmpFecha(p.creado_en)}${p.necesita_para?' · para el '+esc(fechaCorta(p.necesita_para)):''}</div></div>
      <div style="text-align:right"><span class="badge ${est.c}">${est.l}</span>
        ${p.sin_oc?'':`<div style="font-size:12px;color:var(--gris-m);margin-top:4px">${prs.length} presupuesto${prs.length===1?'':'s'}</div>`}</div>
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
    ${p.sin_oc&&!prs.length?`<div style="font-size:13px;margin-top:8px">📥 Llegó sin OC de <b>${esc(p.proveedor||'')}</b>, lo registró ${esc(nombreDe(p.creado_por))}.</div>
      ${apruebaCompras()&&!p.oc_numero?`<button class="btn btn-nar btn-sm" style="margin-top:8px" onclick="cmpRegularizar('${p.id}')">🧾 Emitir la OC con el total de la factura</button>`:''}`:`
    <div class="sec-title">Presupuestos</div>
    ${prs.length?prs.map(x=>`<div class="persona-item" style="padding:6px 0;${x.id===p.presupuesto_elegido?'background:#e9f7ef;border-radius:8px;padding:6px':''}">
      <div class="persona-info"><div class="persona-nombre" style="font-size:13px">${esc(x.proveedor)} · <b>${pesos(x.total_ars)}</b>${x.id===p.presupuesto_elegido?' ✅':''}</div>
        <div class="persona-rol">${x.entrega?'Entrega: '+esc(x.entrega)+' · ':''}cargó ${esc(nombreDe(x.cargado_por))}${x.nota?' · '+esc(x.nota):''}</div>
        <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap">
          ${x.archivo?`<button class="btn btn-sec btn-sm" onclick="cmpVerArchivo('${esc(x.archivo)}')">📎 Ver presupuesto</button>`:''}
          ${abierto&&apruebaCompras()?`<button class="btn btn-verde btn-sm" onclick="cmpAprobar('${p.id}','${x.id}')">✅ Aprobar este</button>`:''}
          ${abierto&&(x.cargado_por===myId||apruebaCompras())?`<button class="btn btn-sec btn-sm" onclick="cmpBorrarPresup('${x.id}')">✕</button>`:''}
        </div></div></div>`).join(''):'<div style="font-size:12px;color:var(--gris-m)">Todavía no hay presupuestos.</div>'}
`}
    ${abierto&&necesita3?`<div style="font-size:12px;color:var(--rojo);margin-top:6px">Más de ${pesos(cmp.minimo)}: se piden 3 presupuestos (faltan ${3-prs.length}). Si es urgente, se puede aprobar igual escribiendo el motivo.</div>`:''}
    ${abierto&&pideCompras()?cmpFormPresup(p.id):''}
    ${abierto&&apruebaCompras()?`<div style="margin-top:10px"><button class="btn btn-rojo btn-sm" onclick="cmpRechazar('${p.id}')">⛔ Rechazar pedido</button></div>`:''}
    ${abierto&&p.creado_por===myId&&!apruebaCompras()?`<div style="margin-top:10px"><button class="btn btn-sec btn-sm" onclick="cmpAnular('${p.id}')">🗑️ Anular mi pedido</button></div>`:''}
    ${['aprobado','parcial','recibido'].includes(p.estado)&&eleg?`<div style="margin-top:10px;font-size:13px">OC N° <b>${p.oc_numero}</b> a <b>${esc(eleg.proveedor)}</b> por <b>${pesos(eleg.total_ars)}</b>. Aprobó ${esc(nombreDe(p.aprobado_por))} el ${cmpFecha(p.aprobado_en)}.</div>
      <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
        <button class="btn btn-sec btn-sm" onclick="cmpImprimirOC('${p.id}')">🖨️ Ver / imprimir OC</button>
        <button class="btn btn-sec btn-sm" onclick="cmpWhatsappOC('${p.id}')">💬 Mandar por WhatsApp</button></div>`:''}
    ${p.motivo?`<div style="font-size:13px;margin-top:8px">${['aprobado','parcial','recibido'].includes(p.estado)?'⚠️ ':'Motivo: '}${esc(p.motivo)} (${esc(nombreDe(p.aprobado_por||p.creado_por))})</div>`:''}
    ${['aprobado','parcial','recibido'].includes(p.estado)&&!cmp.sinRecep?cmpRecepcion(p,its):''}
    ${p.oc_numero&&apruebaCompras()&&!cmp.sinRecep?cmpFlexxus(p,its,eleg):''}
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

// ════════════════ ETAPA 2: RECEPCIÓN (0065) ════════════════
// Cuánto llegó de cada renglón, sumando todas las recepciones
function cmpRecibido(its){
  const r={}; its.forEach(i=>r[i.id]=0);
  Object.values(cmp.recIt).flat().forEach(x=>{if(x.item_id in r) r[x.item_id]+=Number(x.cantidad)||0;});
  return r;
}
const cmpNum=n=>(Math.round((Number(n)||0)*1000)/1000).toLocaleString('es-AR');
function cmpRecepcion(p,its){
  const rec=cmpRecibido(its), recs=cmp.rec[p.id]||[];
  const puede=['aprobado','parcial'].includes(p.estado)&&pideCompras();
  const form=cmp.recibir?.pid===p.id;
  return `<div class="sec-title">📦 Recepción</div>
    ${its.map(i=>{const r=rec[i.id]||0,c=Number(i.cantidad);const ok=r>=c;
      return `<div style="font-size:13px;padding:3px 0">${ok?'✅':r>0?'🟡':'⬜'} ${esc(i.descripcion)}: llegó <b>${cmpNum(r)}</b> de ${cmpNum(c)} ${esc(i.unidad||'')}${r>c?' <span style="color:var(--rojo)">(llegó de más)</span>':''}</div>`;}).join('')}
    ${recs.length?`<div style="margin-top:6px">${recs.map(r=>`<div style="font-size:12px;color:var(--gris);padding:3px 0">
      🧾 ${r.remito?'Remito '+esc(r.remito):'Sin N° de remito'} · ${esc(nombreDe(r.recibido_por))} · ${cmpFecha(r.recibido_en)}
      · ${(cmp.recIt[r.id]||[]).length} renglón${(cmp.recIt[r.id]||[]).length===1?'':'es'}${r.nota?' · '+esc(r.nota):''}
      ${r.archivo?` · <a href="#" onclick="cmpVerArchivo('${esc(r.archivo)}');return false">📷 ver remito</a>`:''}
      ${apruebaCompras()?(r.exportado_en?` · <span style="color:var(--verde)">en Flexxus ${cmpFecha(r.exportado_en)}</span>`:' · <span style="color:var(--amarillo)">falta pasar a Flexxus</span>'):''}</div>`).join('')}</div>`:''}
    ${puede&&!form?`<button class="btn btn-verde" style="width:100%;margin-top:8px" onclick="cmpAbrirRecibir('${p.id}')">📦 Recibir</button>`:''}
    ${form?cmpFormRecibir(p,its,rec):''}
    ${p.estado==='parcial'&&apruebaCompras()?`<button class="btn btn-sec btn-sm" style="margin-top:8px" onclick="cmpCerrarRecepcion('${p.id}')">Cerrar sin recibir el resto</button>`:''}`;
}
function cmpAbrirRecibir(pid){cmp.recibir={pid,archivo:null};renderCompras();}
function cmpFormRecibir(p,its,rec){
  return `<div style="margin-top:8px;padding:10px;border:1px solid var(--borde);border-radius:10px">
    <div style="font-size:12px;color:var(--gris-m);margin-bottom:6px">Sacale una foto al remito y la app completa el N° y las cantidades que pueda leer.</div>
    <div style="font-size:13px;margin-bottom:6px">¿Cuánto llegó? <small style="color:var(--gris-m)">(viene puesto lo que falta; corregilo si llegó otra cosa, 0 si no llegó)</small></div>
    ${its.map(i=>{const falta=Math.max(0,Number(i.cantidad)-(rec[i.id]||0));
      return `<div style="display:grid;grid-template-columns:minmax(0,1fr) 90px;gap:8px;align-items:center;padding:3px 0">
        <label for="crc-${i.id}" style="font-size:13px">${esc(i.descripcion)} <small style="color:var(--gris-m)">${esc(i.unidad||'')}</small></label>
        <input id="crc-${i.id}" type="number" min="0" step="any" inputmode="decimal" value="${falta?cmpNumIn(falta):'0'}"></div>`;}).join('')}
    ${cmpBotonesFoto('crc','cmpFotoRemito(this)',cmp.recibir.archivo)}
    <div class="fg"><label for="crc-remito">N° de remito</label><input id="crc-remito" maxlength="60" placeholder="Ej.: 0001-00012345"></div>
    <div class="fg"><label for="crc-nota">Nota <small>(opcional)</small></label><input id="crc-nota" maxlength="300" placeholder="Ej.: vino un rollo dañado"></div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-sec" style="flex:1" onclick="cmp.recibir=null;renderCompras()">Cancelar</button>
      <button class="btn btn-verde" style="flex:2" onclick="cmpGuardarRecepcion('${p.id}')">✅ Confirmar recepción</button></div>
  </div>`;
}
const cmpNumIn=n=>String(Math.round(n*1000)/1000);
function cmpBotonesFoto(pre,fn,f){
  return `<div class="fg"><label>Foto del remito</label>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <label class="btn btn-sec btn-sm" style="cursor:pointer;flex:1;text-align:center">📷 Sacar foto
        <input type="file" accept="image/*" capture="environment" style="display:none" onchange="${fn}"></label>
      <label class="btn btn-sec btn-sm" style="cursor:pointer;flex:1;text-align:center">📎 Subir archivo
        <input type="file" accept="image/*,application/pdf,.pdf" style="display:none" onchange="${fn}"></label></div>
    <div id="${pre}-arch" style="font-size:12px;color:var(--gris-m);margin-top:6px">${f?'📎 '+esc(f.name||'foto'):'Todavía no adjuntaste la foto.'}</div></div>`;
}
function cmpTomarFoto(input,dest,pre){
  const f=input.files[0]; input.value=''; if(!f) return;
  if(f.size>25*1024*1024){toast('⚠️ El archivo pesa más de 25 MB');return;}
  dest.archivo=f; const el=document.getElementById(pre+'-arch'); if(el) el.textContent='📎 '+(f.name||'foto');
}
// Foto del remito al recibir una OC: lee N° de remito y cantidades (web/leer-presupuesto.js, en el celular, sin costo)
function cmpFotoRemito(input){
  if(!cmp.recibir) return;
  const f=input.files[0]; cmpTomarFoto(input,cmp.recibir,'crc'); if(!f||!cmpSeLee(f)) return;
  const pid=cmp.recibir.pid, its=cmp.items[pid]||[];
  cmpLeerRemito(f,'crc',d=>{
    const msg=[];
    const r=document.getElementById('crc-remito'); if(r&&!r.value.trim()&&d.remito){r.value=d.remito; msg.push('N° de remito');}
    const cant=lpEmparejar(d.lineas,its.map(i=>({id:i.id,descripcion:i.descripcion,codigo:i.codigo_flexxus||''})));
    const n=Object.keys(cant).length;
    if(n){its.forEach(i=>{const inp=document.getElementById('crc-'+i.id); if(inp) inp.value=i.id in cant?cmpNumIn(cant[i.id]):'0';});
      msg.push(`cantidades de ${n} de ${its.length} insumo${its.length===1?'':'s'}${n<its.length?' (los que no encontré quedaron en 0)':''}`);}
    return msg;
  });
}
const cmpSeLee=f=>/^image\//.test(f.type)||/pdf/.test(f.type);
async function cmpLeerRemito(f,pre,aplicar){
  const aviso=t=>{const e=document.getElementById(pre+'-arch'); if(e) e.innerHTML=`📎 ${esc(f.name||'foto')}<br>${t}`;};
  aviso('🔎 Leyendo el remito… (la primera vez tarda un poco más)');
  try{
    const d=await leerRemitoLocal(f,aviso);
    const msg=aplicar(d)||[];
    aviso(msg.length?'✅ Tomé del remito: '+msg.join(', ')+'. Revisalo antes de confirmar.':'⚠️ No pude leer los datos del remito: completalos a mano.');
  }catch(e){console.warn(e);aviso('⚠️ No se pudo leer solo: completá los datos a mano.');}
}
// Foto del remito de algo que llegó sin OC: proveedor, N° de remito y renglones (si todavía no cargó ninguno)
function cmpFotoSinOC(input){
  const n=cmp.sinoc; if(!n) return;
  const f=input.files[0]; cmpTomarFoto(input,n,'cso'); if(!f||!cmpSeLee(f)) return;
  cmpLeerRemito(f,'cso',d=>{
    const msg=[];
    if(!n.prov.trim()&&d.proveedor){n.prov=d.proveedor; msg.push('proveedor');}
    if(!(n.remito||'').trim()&&d.remito){n.remito=d.remito; msg.push('N° de remito');}
    if(!n.items.length&&d.lineas.length){
      d.lineas.forEach(l=>{
        let m=null,best=0;
        cmp.insumos.forEach(i=>{const s=(l.codigo&&i.codigo_externo&&l.codigo.toLowerCase()===String(i.codigo_externo).toLowerCase())?1:lpParecido(i.nombre,l.descripcion); if(s>best){best=s;m=i;}});
        if(best<0.6) m=null;
        n.items.push({insumo_codigo:m?m.codigo:null,descripcion:m?m.nombre:l.descripcion,cantidad:l.cantidad,
          unidad:m?(m.unidad_compra||m.unidad||''):'',factor:null,unidad_costo:m?m.unidad||null:null});
      });
      msg.push(`${d.lineas.length} renglón${d.lineas.length===1?'':'es'}`);
    }
    if(msg.length){renderCompras(); setTimeout(()=>{const e=document.getElementById('cso-arch'); if(e) e.innerHTML=`📎 ${esc(f.name||'foto')}<br>✅ Tomé del remito: ${msg.join(', ')}. Revisalo antes de registrar.`;},0);}
    return msg;
  });
}
async function cmpSubirFoto(carpeta,f){
  if(!f) return null;
  const img=/^image\//.test(f.type);
  let blob=f; if(img&&typeof sugAchicar==='function') blob=await sugAchicar(f);
  const ext=img?'jpg':((f.name.match(/\.([a-z0-9]{2,5})$/i)||[])[1]||'pdf').toLowerCase();
  const ruta=`${carpeta}/remito-${Date.now()}.${ext}`;
  const {error}=await sb.storage.from('compras').upload(ruta,blob,{contentType:img?'image/jpeg':(f.type||'application/octet-stream')});
  if(error) throw error; return ruta;
}
async function cmpGuardarRecepcion(pid){
  if(cmp.subiendo) return;
  const its=cmp.items[pid]||[];
  const items=its.map(i=>({item:i.id,cantidad:Number(document.getElementById('crc-'+i.id)?.value)||0})).filter(x=>x.cantidad>0);
  const remito=(document.getElementById('crc-remito')?.value||'').trim(), nota=(document.getElementById('crc-nota')?.value||'').trim();
  if(!items.length){toast('⚠️ Poné cuánto llegó de al menos un insumo');return;}
  if(!remito&&!cmp.recibir?.archivo){toast('⚠️ Poné el N° de remito o sacale una foto');return;}
  cmp.subiendo=true;
  try{
    const archivo=await cmpSubirFoto(pid,cmp.recibir?.archivo);
    const {error}=await sb.rpc('compras_recibir',{p_pedido:pid,p_remito:remito,p_archivo:archivo,p_nota:nota,p_items:items});
    if(error) throw error;
    cmp.recibir=null; toast('✅ Recepción registrada'); renderCompras();
  }catch(e){toast(msgError(e));}
  finally{cmp.subiendo=false;}
}
async function cmpCerrarRecepcion(pid){
  const m=prompt('¿Por qué se cierra la OC sin recibir todo? (ej.: el proveedor no tenía el resto)'); if(m==null) return;
  if(!m.trim()){toast('⚠️ Escribí el motivo');return;}
  const {error}=await sb.rpc('compras_cerrar_recepcion',{p_pedido:pid,p_motivo:m});
  if(error){toast(msgError(error));return;} toast('OC cerrada'); renderCompras();
}

// ── Llegó algo sin OC ──
function cmpNuevoSinOC(){cmp.nuevo=null;cmp.sinoc={items:[],prov:'',proy:'',remito:'',nota:'',archivo:null};renderCompras();}
function cmpFormSinOC(){
  const n=cmp.sinoc;
  return `<div class="card" style="border-left:5px solid var(--rojo)">
    <div class="card-title">📥 Recibí algo sin OC</div>
    <div style="font-size:12px;color:var(--gris-m);margin-bottom:8px">Registralo igual: Administración después emite la OC con el total de la factura.
      Empezá por la foto del remito: la app lee el proveedor, el N° y los renglones.</div>
    ${cmpBotonesFoto('cso','cmpFotoSinOC(this)',n.archivo)}
    <div class="fg"><label for="cso-prov">Proveedor</label><input id="cso-prov" maxlength="120" list="cpr-provs" value="${esc(n.prov)}" oninput="cmp.sinoc.prov=this.value"></div>
    <datalist id="cpr-provs">${[...new Set(Object.values(cmp.presup).flat().map(x=>x.proveedor).concat(cmp.pedidos.map(p=>p.proveedor).filter(Boolean)))].map(v=>`<option value="${esc(v)}">`).join('')}</datalist>
    ${cmpSelectorItems(n)}
    <div class="fg"><label>Para</label><select onchange="cmp.sinoc.proy=this.value">
      <option value="">📦 Stock general del pañol</option>
      ${cmp.proyectos.map(p=>`<option value="${esc(p.id)}" ${n.proy===p.id?'selected':''}>${esc(p.nombre)} · ${esc(p.cliente)}</option>`).join('')}</select></div>
    <div class="fg"><label for="cso-remito">N° de remito</label><input id="cso-remito" maxlength="60" value="${esc(n.remito||'')}" oninput="cmp.sinoc.remito=this.value"></div>
    <div class="fg"><label for="cso-nota">Nota <small>(opcional)</small></label><input id="cso-nota" maxlength="300" value="${esc(n.nota||'')}" oninput="cmp.sinoc.nota=this.value" placeholder="Quién lo pidió, por qué no había OC…"></div>
    <div style="display:flex;gap:8px">
      <button class="btn btn-sec" style="flex:1" onclick="cmp.sinoc=null;renderCompras()">Cancelar</button>
      <button class="btn btn-verde" style="flex:2" onclick="cmpGuardarSinOC()">✅ Registrar recepción</button></div></div>`;
}
async function cmpGuardarSinOC(){
  if(cmp.subiendo) return;
  const n=cmp.sinoc, prov=(n.prov||'').trim();
  const remito=(n.remito||'').trim(), nota=(n.nota||'').trim();
  if(!prov){toast('⚠️ Falta el proveedor');return;}
  if(!n.items.length){toast('⚠️ Agregá al menos un insumo');return;}
  if(!remito&&!n.archivo){toast('⚠️ Poné el N° de remito o sacale una foto');return;}
  const pr=cmp.proyectos.find(p=>p.id===n.proy);
  cmp.subiendo=true;
  try{
    const archivo=await cmpSubirFoto('sin-oc',n.archivo);
    const {data,error}=await sb.rpc('compras_recibir_sin_oc',{p_proveedor:prov,p_remito:remito,p_archivo:archivo,p_nota:nota,
      p_proyecto:pr?pr.id:null,p_proyecto_nombre:pr?`${pr.nombre} · ${pr.cliente}`:null,
      p_items:n.items.map(i=>({insumo_codigo:i.insumo_codigo,descripcion:i.descripcion,cantidad:i.cantidad,unidad:i.unidad}))});
    if(error) throw error;
    cmp.sinoc=null; cmp.abierto=data; cmp.filtro=apruebaCompras()?'sinoc':'todos';
    toast('✅ Recepción registrada. Administración va a emitir la OC.'); renderCompras();
  }catch(e){toast(msgError(e));}
  finally{cmp.subiendo=false;}
}

// ── Administración: datos y archivos para Flexxus ──
// Formato de la planilla "Asistente de compras" que hoy importa Flexxus:
//   OC (.xls, hoja DETALLES): CodigoArticulo, Descripcion, Cantidad, PrecioUnitario, PrecioTotal, %Bonificacion, Act, Lote/Talle
//   REMITOS: Codigo, Descripcion, Cantidad
function cmpPrecioUnit(i,its,eleg){
  if(i.precio_unit!=null) return Number(i.precio_unit);
  return its.length===1&&eleg&&Number(i.cantidad)>0?Math.round(Number(eleg.total_ars)/Number(i.cantidad)*100)/100:null;
}
function cmpFlexxus(p,its,eleg){
  const pend=(cmp.rec[p.id]||[]).filter(r=>!r.exportado_en);
  const sinCod=its.filter(i=>!i.codigo_flexxus).length;
  return `<details style="margin-top:12px" ${cmp.flxAbierto===p.id?'open':''} ontoggle="if(this.open)cmp.flxAbierto='${p.id}'">
    <summary class="sec-title" style="cursor:pointer">🧾 Para Flexxus ${sinCod?`<span class="badge b-amar">${sinCod} sin código</span>`:''}${pend.length?` <span class="badge b-azul">${pend.length} remito${pend.length===1?'':'s'} por pasar</span>`:''}</summary>
    <div style="font-size:12px;color:var(--gris-m);margin:4px 0 6px">Código de Flexxus y precio unitario (sin IVA) de cada renglón. Sin código, el artículo sale vacío para darlo de alta.</div>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 100px 90px 56px;gap:6px;font-size:11px;color:var(--gris-m)"><span></span><span>Código Flexxus</span><span>$ unitario</span><span>% bonif.</span></div>
    ${its.map(i=>{const pu=cmpPrecioUnit(i,its,eleg);return `<div style="display:grid;grid-template-columns:minmax(0,1fr) 100px 90px 56px;gap:6px;align-items:center;padding:3px 0">
      <div style="font-size:12px">${esc(i.cantidad)} ${esc(i.unidad||'')} ${esc(i.descripcion)}</div>
      <input style="padding:4px 6px;font-size:12px" placeholder="Código" value="${esc(i.codigo_flexxus||'')}" aria-label="Código de Flexxus de ${esc(i.descripcion)}" onchange="cmpSetFlexxus('${i.id}',{cod:this.value})">
      <input style="padding:4px 6px;font-size:12px" type="number" min="0" step="any" placeholder="$" value="${pu??''}" aria-label="Precio unitario de ${esc(i.descripcion)}" onchange="cmpSetFlexxus('${i.id}',{precio:this.value})">
      <input style="padding:4px 6px;font-size:12px" type="number" min="0" max="100" step="any" placeholder="0" value="${i.bonif_pct??''}" aria-label="Bonificación de ${esc(i.descripcion)}" onchange="cmpSetFlexxus('${i.id}',{bonif:this.value})">
    </div>`;}).join('')}
    <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
      <button class="btn btn-sec btn-sm" onclick="cmpBajarOC('${p.id}')">⬇️ OC para Flexxus</button>
      <button class="btn btn-sec btn-sm" ${(cmp.rec[p.id]||[]).length?'':'disabled'} onclick="cmpBajarRemito('${p.id}')">⬇️ Remito para Flexxus${pend.length?'':' (otra vez)'}</button>
    </div></details>
`;
}
async function cmpSetFlexxus(iid,cambio){
  const it=Object.values(cmp.items).flat().find(x=>x.id===iid); if(!it) return;
  const {its,e}=cmpDatosOC(it.pedido_id);
  const c='cod' in cambio?cambio.cod.trim():(it.codigo_flexxus||'');
  const pr='precio' in cambio?(cambio.precio===''?null:Number(cambio.precio)):cmpPrecioUnit(it,its,e);
  const bo='bonif' in cambio?(cambio.bonif===''?null:Number(cambio.bonif)):(it.bonif_pct??null);
  const {error}=await sb.rpc('compras_item_flexxus',{p_item:iid,p_codigo:c,p_precio:pr,p_bonif:bo});
  if(error){toast(msgError(error));return;}
  it.codigo_flexxus=c||null; it.precio_unit=pr; it.bonif_pct=bo; toast('✅ Guardado');
}
async function cmpXlsx(nombre,hoja,filas,anchos,formato){
  await cargarLib(LIB_XLSX);
  const wb=XLSX.utils.book_new(), sh=XLSX.utils.aoa_to_sheet(filas);
  sh['!cols']=anchos.map(w=>({wch:w})); XLSX.utils.book_append_sheet(wb,sh,hoja);
  XLSX.writeFile(wb,nombre,formato?{bookType:formato}:undefined);
}
// Renglones de la OC con el formato exacto que importa Flexxus (modelo "OrdenCompra (43).xls", Cristian 18/12):
// Excel 97 (.xls), hoja DETALLES; PrecioTotal = cantidad × precio unitario × (1 − %bonificación); códigos como texto.
function cmpFilasOCFlexxus(its,e){
  return [['CodigoArticulo','Descripcion','Cantidad','PrecioUnitario','PrecioTotal','%Bonificacion','Act','Lote/Talle'],
    ...its.map(i=>{const pu=cmpPrecioUnit(i,its,e), bo=Number(i.bonif_pct)||0;
      return [String(i.codigo_flexxus||''),i.descripcion,Number(i.cantidad),pu??'',
        pu!=null?Math.round(pu*Number(i.cantidad)*(1-bo/100)*100)/100:'',bo,'',''];})];
}
async function cmpBajarOC(pid){
  const {p,its,e}=cmpDatosOC(pid); if(!p) return;
  try{
    await cmpXlsx(`OrdenCompra (${p.oc_numero}).xls`,'DETALLES',cmpFilasOCFlexxus(its,e),[16,50,10,14,14,12,6,10],'biff8');
  }catch(err){toast(msgError(err));}
}
async function cmpBajarRemito(pid){
  const {p,its}=cmpDatosOC(pid); if(!p) return;
  const recs=cmp.rec[pid]||[], pend=recs.filter(r=>!r.exportado_en), usar=pend.length?pend:recs;
  const tot={}; usar.forEach(r=>(cmp.recIt[r.id]||[]).forEach(x=>tot[x.item_id]=(tot[x.item_id]||0)+Number(x.cantidad)));
  const filas=its.filter(i=>tot[i.id]).map(i=>[i.codigo_flexxus||'',i.descripcion,tot[i.id]]);
  const rem=usar.map(r=>r.remito).filter(Boolean).join('-').replace(/[^\w-]/g,'').slice(0,40);
  try{
    await cmpXlsx(`Remito-OC-${p.oc_numero||'sin-OC-'+p.numero}${rem?'-'+rem:''}.xlsx`,'REMITOS',[['Codigo','Descripcion','Cantidad'],...filas],[16,50,10]);
    if(pend.length){
      const {error}=await sb.rpc('compras_marcar_exportado',{p_recepciones:pend.map(r=>r.id)});
      if(error) throw error; renderCompras();
    }
  }catch(err){toast(msgError(err));}
}
async function cmpRegularizar(pid){
  const t=prompt('Total de la compra en pesos (de la factura o el presupuesto). Se emite la OC:'); if(t==null) return;
  const n=Number(String(t).replace(/\./g,'').replace(',','.'));
  if(!(n>=0)||t.trim()===''){toast('⚠️ Poné el total');return;}
  const {data,error}=await sb.rpc('compras_regularizar',{p_pedido:pid,p_total:n});
  if(error){toast(msgError(error));return;} toast(`✅ OC N° ${data} emitida`); renderCompras();
}
