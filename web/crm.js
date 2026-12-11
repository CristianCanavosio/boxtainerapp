// ════════════════════════════════════════════════
// SEGUIMIENTO DE PRESUPUESTOS (reemplaza al CRM, pedido de Cristian 11/12/2026)
// La mayoría de los clientes compra una sola vez: no hay fichas de contacto ni embudo. El cliente es un dato de la
// nota de pedido. Cada presupuesto que se guarda queda solo en esta lista:
//   📤 Enviado → 💬 En seguimiento (ya lo recontactaste) → ✅ Aceptado (pasa a orden de compra) o ❌ Perdido (con el motivo).
// - Al guardar el presupuesto se agendan dos recontactos: a los 3 y a los 7 días (cotizador.js). Le aparecen al
//   vendedor en Hoy y acá en "Para recontactar".
// - Admin y líder de ventas ven la tasa de cierre por vendedor y por qué se pierden (Resultados), y las
//   comisiones, entregado y cobrado de lo aceptado (Comisiones).
// Por dentro usa las mismas tablas del CRM (oportunidades y tareas_crm, migración 0024): no se borró nada.
// Etapas de la base: presupuesto = Enviado, acuerdo = En seguimiento, ganado = Aceptado, perdido = Perdido.
// precalificado / calificado / no_calificado quedaron del CRM anterior (contactos sin presupuesto).
// ════════════════════════════════════════════════
const CRM_ET=[
  {k:'precalificado',t:'Contacto sin presupuesto',i:'📥',c:'b-gris'},
  {k:'calificado',t:'Contacto sin presupuesto',i:'📥',c:'b-gris'},
  {k:'presupuesto',t:'Enviado',i:'📤',c:'b-morado'},
  {k:'acuerdo',t:'En seguimiento',i:'💬',c:'b-azul'},
  {k:'ganado',t:'Aceptado',i:'✅',c:'b-verde'},
  {k:'perdido',t:'Perdido',i:'❌',c:'b-rojo'},
  {k:'no_calificado',t:'Descartado',i:'⛔',c:'b-gris'},
];
const CRM_ABIERTAS=['precalificado','calificado','presupuesto','acuerdo'];
const CRM_CERRADAS=['ganado','perdido','no_calificado'];
const SEG_ABIERTOS=['presupuesto','acuerdo'];
// motivos de pérdida: los dos nuevos (competencia, no_responde) necesitan la migración 0060
const CRM_PERDIDO={precio:'💲 Precio',plazo:'⏱️ Plazo',competencia:'🏃 Se fue con otro',no_responde:'🔇 No respondió',producto:'📦 Producto',otro:'Otro'};
const SEG_MOT_0060=['competencia','no_responde'];
// recontactos que se agendan solos al guardar el presupuesto (días después de enviado)
const SEG_RECONTACTO=[[3,'Recontactar: ¿le llegó el presupuesto? ¿tiene dudas?'],[7,'Segundo recontacto: ¿lo decidió?']];
// compatibilidad con cotizador.js (antes agendaba un solo seguimiento al guardar el presupuesto)
const CRM_AUTO={};

const crm={ops:[],tareas:[],falta:false,tab:'seg',filtro:'',vend:'',busca:'',det:null,modo:'',per:'mes',comFiltro:'cobrar',nota:''};

const rolCRM=()=>perfiles[myId]?.rol||'';
function puedeCRM(){return ['ventas','lider_ventas','admin'].includes(rolCRM())}
function veTodoCRM(){return ['lider_ventas','admin'].includes(rolCRM())}
const crmEt=k=>CRM_ET.find(e=>e.k===k)||CRM_ET[0];
const crmOp=id=>crm.ops.find(o=>o.id===id);
const crmImporte=o=>Number(o.precio_cliente)||Number(o.precio_estandar)||0;
const crmFecha=iso=>iso?iso.slice(0,10).split('-').reverse().join('/'):'';
function crmMas(dias){const f=new Date();f.setDate(f.getDate()+dias);return isoLocal(f);}
const crmNum=n=>Math.round(Number(n)||0).toLocaleString('es-AR');
function crmDiasA(iso){const a=new Date(hoyISO()+'T12:00'),b=new Date(iso+'T12:00');return Math.round((b-a)/864e5);}
function crmCuandoTxt(iso){const d=crmDiasA(iso);return d<-1?`vencido hace ${-d} días`:d===-1?'vencido ayer':d===0?'hoy':d===1?'mañana':`en ${d} días`;}
const segEsPresu=o=>!['precalificado','calificado'].includes(o.etapa)&&!(o.etapa==='no_calificado'&&!o.proyecto_id);
// fecha en que se mandó el presupuesto: la primera vez que llegó a "presupuesto" (o cuando se creó)
function segEnviado(o){const h=(o.historial||[]).find(x=>x.etapa==='presupuesto');return String(h?h.en:o.creado_en||'').slice(0,10);}
function segCerrado(o){const h=(o.historial||[]).filter(x=>x.etapa===o.etapa).pop();return String(h?h.en:o.etapa_en||'').slice(0,10);}
const crmFechaGanado=o=>o.etapa==='ganado'?segCerrado(o):'';

// ── lectura ──
async function cargarCRM(){
  if(!puedeCRM()){crm.ops=[];crm.tareas=[];return;}
  try{
    let [o,t]=await Promise.all([traer('oportunidades'),traer('tareas_crm')]);
    if(rolCRM()==='ventas') o=o.filter(x=>x.vendedor_id===myId);   // la base ya filtra (RLS); esto es por las dudas
    crm.ops=o.sort((a,b)=>String(b.actualizado_en).localeCompare(String(a.actualizado_en)));
    crm.tareas=t; crm.falta=false;
  }catch(e){
    if(/relation|does not exist|schema cache|Could not find/i.test(e.message||'')) crm.falta=true; else console.error(e);
  }
  if(crm.det&&!crmOp(crm.det)){crm.det=null;closeOverlay('m-crm');}
  else if(crm.det&&document.getElementById('m-crm')?.classList.contains('active')&&!crmEscribiendo()) crmPintarDet();
}
function crmEscribiendo(){const a=document.activeElement;return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('#m-crm'));}

// ── escritura ──
async function crmGuardar(id,cambios,callado){
  guardando++;
  try{
    const r=await sb.from('oportunidades').update(cambios).eq('id',id).select().single();
    if(r.error) throw r.error;
    const i=crm.ops.findIndex(o=>o.id===id); if(i>=0) crm.ops[i]=r.data||Object.assign(crm.ops[i],cambios);
    if(!callado) toast('✅ Guardado');
    return true;
  }catch(e){if(!callado||callado!=='sinError') toast(msgError(e));return e;}
  finally{guardando--;}
}
async function crmNuevaTarea(oid,tipo,texto,vence,callado){
  guardando++;
  try{
    const r=await sb.from('tareas_crm').insert({oportunidad_id:oid,tipo,texto:texto||null,vence}).select().single();
    if(r.error) throw r.error;
    crm.tareas.push(r.data||{id:nuevoId(),oportunidad_id:oid,tipo,texto,vence,hecha_en:null});
    if(!callado) toast('📅 Te lo recordamos '+crmCuandoTxt(vence));
    return true;
  }catch(e){toast(msgError(e));return false;}
  finally{guardando--;}
}
// los dos recontactos (3 y 7 días) de un presupuesto recién guardado; los usa cotizador.js
async function segAgendarRecontactos(oid){
  const o=crmOp(oid); if(!o||crmPendientes(oid).length) return;
  const tipo=o.telefono?'whatsapp':o.mail?'mail':'llamar';
  for(const [d,t] of SEG_RECONTACTO) await crmNuevaTarea(oid,tipo,t,crmMas(d),true);
}
async function crmCerrarTareas(ids){
  if(!ids.length) return;
  const en=new Date().toISOString();
  const r=await sb.from('tareas_crm').update({hecha_en:en}).in('id',ids);
  if(!r.error) crm.tareas.forEach(t=>{if(ids.includes(t.id)) t.hecha_en=en;});
}
const crmPendientes=oid=>crm.tareas.filter(t=>t.oportunidad_id===oid&&!t.hecha_en).sort((a,b)=>a.vence.localeCompare(b.vence));
function crmTareasHoy(){const h=hoyISO();return crm.tareas.filter(t=>!t.hecha_en&&t.vence<=h&&crmOp(t.oportunidad_id)&&SEG_ABIERTOS.includes(crmOp(t.oportunidad_id).etapa)).sort((a,b)=>a.vence.localeCompare(b.vence));}
// presupuestos con un recontacto vencido o de hoy (uno por presupuesto)
function segParaHoy(lista){const ids=new Set(crmTareasHoy().map(t=>t.oportunidad_id));return (lista||crm.ops).filter(o=>ids.has(o.id));}
function crmPendHoy(){return puedeCRM()&&!crm.falta?segParaHoy(veTodoCRM()?crm.ops:crm.ops.filter(o=>o.vendedor_id===myId)).length:0;}

// ── contacto directo desde el celular ──
function crmWa(tel){
  let d=String(tel||'').replace(/\D/g,''); if(!d) return '';
  if(d.startsWith('00')) d=d.slice(2);
  if(!d.startsWith('54')){d=d.replace(/^0/,''); d='549'+d;}
  return 'https://wa.me/'+d;
}
function crmBotonesContacto(o,chico){
  const cl=chico?'btn btn-sec btn-sm':'btn btn-sec';
  const b=[];
  if(o.telefono){b.push(`<a class="${cl} crm-ct" href="${esc(crmWa(o.telefono))}" target="_blank" rel="noopener" onclick="event.stopPropagation()" aria-label="WhatsApp">💬${chico?'':' WhatsApp'}</a>`);
    b.push(`<a class="${cl} crm-ct" href="tel:${esc(String(o.telefono).replace(/[^\d+]/g,''))}" onclick="event.stopPropagation()" aria-label="Llamar">📞${chico?'':' Llamar'}</a>`);}
  if(o.mail&&!chico) b.push(`<a class="${cl} crm-ct" href="mailto:${esc(o.mail)}">✉️ Mail</a>`);
  return b.join('');
}

// ════════════════ PANTALLA PRESUPUESTOS ════════════════
function crmRefrescar(){if(vistaActual==='crm') renderCRM(); else if(vistaActual==='dashboard') renderDash(); if(typeof pintarBnav==='function') pintarBnav();}
function crmTab(t){crm.tab=t;renderCRM();}
function renderCRM(){
  const el=document.getElementById('crm-content'); if(!el) return;
  if(crm.falta){el.innerHTML=`<div class="card" style="margin-top:12px"><div class="card-title">📄 Presupuestos</div>
    <p style="font-size:14px">${sinActivarTxt('Falta un paso del administrador: correr la migración 0024 en Supabase.')}</p></div>`;return;}
  const hayCot=typeof cotTabHTML==='function'&&typeof cot!=='undefined'&&!cot.falta;
  const nCot=!hayCot?0:veTodoCRM()?cotPend().length:cot.lista.filter(c=>c.vendedor_id===myId&&(['rechazada','autorizada'].includes(c.estado)||(typeof aprCotEstado==='function'&&aprCotEstado(c)==='devuelta'))).length;
  const tabs=[['seg','📄 Seguimiento',crmPendHoy()]];
  if(hayCot&&(veTodoCRM()||nCot)) tabs.push(['cotiz',veTodoCRM()?'🛂 Precios a autorizar':'📬 Respuestas de precio',nCot]);
  if(veTodoCRM()) tabs.push(['res','📊 Resultados',0],['comisiones','💰 Comisiones',0]);
  if(!tabs.some(t=>t[0]===crm.tab)) crm.tab='seg';
  let h=tabs.length>1?`<div class="chips crm-tabs">${tabs.map(([k,t,n])=>`<button class="chip${crm.tab===k?' active':''}" onclick="crmTab('${k}')">${t}${n?` <span class="chip-n">${n}</span>`:''}</button>`).join('')}</div>`:'';
  if(veTodoCRM()&&crm.tab!=='comisiones') h+=crmSelVendedor();
  h+=crm.tab==='res'?segResultadosHTML():crm.tab==='comisiones'?crmComisionesHTML():crm.tab==='cotiz'?cotTabHTML():segListaHTML();
  el.innerHTML=h;
}
// texto de "falta activar" (sinActivar() de app.js si está)
function sinActivarTxt(t){return typeof sinActivar==='function'?sinActivar(t):esc(t);}
function crmVendedores(){
  const ids=new Set(crm.ops.map(o=>o.vendedor_id));
  Object.entries(perfiles).forEach(([id,x])=>{if(x.rol==='ventas') ids.add(id);});
  return [...ids].filter(Boolean).sort((a,b)=>nombreDe(a).localeCompare(nombreDe(b)));
}
function crmSelVendedor(){
  return `<div class="fg" style="margin-bottom:10px"><select onchange="crm.vend=this.value;renderCRM()" aria-label="Vendedor">
    <option value="">👥 Todos los vendedores</option>${crmVendedores().map(id=>`<option value="${esc(id)}" ${crm.vend===id?'selected':''}>${esc(nombreDe(id))}</option>`).join('')}</select></div>`;
}
function crmMias(){return crm.ops.filter(o=>(veTodoCRM()||o.vendedor_id===myId)&&(!crm.vend||o.vendedor_id===crm.vend));}

// ── Nuevo presupuesto: directo a la nota de pedido (el cliente se carga ahí) ──
function segNuevo(){
  if(!puedeCrear()){toast('El presupuesto lo carga el vendedor');return;}
  const empresa=perfiles[myId]?.empresa||'';
  NotaPedido.abrir({titulo:'Nuevo presupuesto',ficha:{v:2,sol:'Presupuesto',empresa},empresa,enviar:cargoComoVentas(),pideValor:veoPrecio(),
    onGuardar:(f,o)=>crearDesdeNota(f,o)});
}
// compatibilidad: lo que antes abría "Nuevo contacto" ahora abre un presupuesto nuevo
function crmNuevo(){segNuevo();}

// ── Lista ──
const SEG_FILTROS=[['hoy','📞 Para recontactar'],['abiertos','📤 Abiertos'],['ganado','✅ Aceptados'],['perdido','❌ Perdidos'],['todos','Todos']];
function segPasaFiltro(o,f,hoyIds){
  if(f==='hoy') return hoyIds.has(o.id);
  if(f==='abiertos') return SEG_ABIERTOS.includes(o.etapa);
  if(f==='ganado') return o.etapa==='ganado';
  if(f==='perdido') return o.etapa==='perdido'||(o.etapa==='no_calificado'&&segEsPresu(o));
  return true;
}
function segListaHTML(){
  const base=crmMias().filter(segEsPresu), hoyIds=new Set(segParaHoy(base).map(o=>o.id));
  if(!crm.filtro) crm.filtro=hoyIds.size?'hoy':'abiertos';
  const q=normTxt(crm.busca||'');
  const pasa=o=>!q||normTxt([o.cliente,o.telefono,o.producto,o.mail].join(' ')).includes(q);
  const n=f=>base.filter(o=>segPasaFiltro(o,f,hoyIds)).length;
  let l=base.filter(o=>segPasaFiltro(o,crm.filtro,hoyIds)&&pasa(o));
  // lo más urgente arriba: el recontacto más vencido; el resto, lo último que se mandó
  l.sort((a,b)=>{const ta=crmPendientes(a.id)[0]?.vence||'9',tb=crmPendientes(b.id)[0]?.vence||'9';
    return crm.filtro==='hoy'||crm.filtro==='abiertos'?ta.localeCompare(tb)||segEnviado(b).localeCompare(segEnviado(a)):segCerrado(b).localeCompare(segCerrado(a));});
  let h=puedeCrear()?`<button class="btn btn-nar crm-nuevo-btn" onclick="segNuevo()">📝 Nuevo presupuesto</button>`:'';
  h+=`<div class="fg" style="margin-bottom:8px"><input type="search" id="seg-q" placeholder="🔍 Buscar cliente o teléfono" value="${esc(crm.busca)}" oninput="segBuscar(this.value)"></div>
    <div class="chips">${SEG_FILTROS.map(([k,t])=>{const c=n(k);if(k==='hoy'&&!c&&crm.filtro!=='hoy') return '';
      return `<button class="chip${crm.filtro===k?' active':''}" onclick="crm.filtro='${k}';renderCRM()">${t} <span class="chip-n">${c}</span></button>`;}).join('')}</div>`;
  if(crm.filtro==='hoy'&&!l.length&&!q) h+=`<div class="card hoy-ok">✅ <b>Recontactos al día.</b> No hay presupuestos para llamar hoy.</div>`;
  else h+=l.length?l.slice(0,150).map(segCard).join(''):`<div class="empty"><div class="em">📄</div><h3>Nada por acá</h3><p>${base.length?'Probá con otro filtro.':'Cuando guardes un presupuesto aparece acá solo, con los recontactos agendados.'}</p></div>`;
  // contactos que quedaron del CRM anterior, sin presupuesto
  const viejos=crmMias().filter(o=>['precalificado','calificado'].includes(o.etapa));
  if(viejos.length) h+=`<details class="card" style="margin-top:12px"><summary style="cursor:pointer;font-weight:800">📥 Contactos del CRM anterior sin presupuesto (${viejos.length})</summary>
    <p class="crm-ayuda" style="margin-top:6px">Armales el presupuesto o descartalos: ya no se cargan contactos sueltos.</p>
    ${viejos.map(o=>`<div class="fila-click" onclick="crmAbrir('${esc(o.id)}')"><div style="min-width:0"><div class="fh-t">${esc(o.cliente)}</div>
      <div class="fh-s">${esc(o.producto||'Producto a definir')}${veTodoCRM()?' · '+esc(nombreDe(o.vendedor_id)):''} · desde ${crmFecha(o.creado_en)}</div></div></div>`).join('')}</details>`;
  return h;
}
function segBuscar(v){crm.busca=v;renderCRM();const i=document.getElementById('seg-q');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length);}}
function segRecontactoTxt(o){
  if(!SEG_ABIERTOS.includes(o.etapa)) return '';
  const t=crmPendientes(o.id)[0];
  if(!t) return `<span style="color:var(--amarillo)">⚠️ Sin recontacto agendado</span>`;
  return `<span style="color:${t.vence<hoyISO()?'var(--rojo)':t.vence===hoyISO()?'var(--nar)':'var(--gris-m)'}">📞 Recontactar ${crmCuandoTxt(t.vence)}</span>`;
}
function segCard(o){
  const e=crmEt(o.etapa), d=-crmDiasA(segEnviado(o)||hoyISO()), venc=crmPendientes(o.id)[0]?.vence<=hoyISO()&&SEG_ABIERTOS.includes(o.etapa);
  const sub=[(o.producto||'Presupuesto')+(o.unidades>1?' × '+o.unidades:''),veTodoCRM()?'👤 '+nombreDe(o.vendedor_id):''].filter(Boolean).join(' · ');
  return `<div class="card crm-card" onclick="crmAbrir('${esc(o.id)}')">
    <div class="crm-card-top"><div class="crm-cli">${esc(o.cliente)}</div><span class="badge ${e.c}">${e.i} ${e.t}</span></div>
    ${sub?`<div class="crm-sub">${esc(sub)}</div>`:''}
    <div class="crm-card-pie"><b>${crmImporte(o)?usd(crmImporte(o)):''}</b>
      <span>${SEG_ABIERTOS.includes(o.etapa)?`📤 enviado ${d<=0?'hoy':d===1?'ayer':'hace '+d+' días'}`:o.etapa==='ganado'?'aceptado '+crmFecha(segCerrado(o)):o.etapa==='perdido'?esc(CRM_PERDIDO[o.motivo]||o.motivo||''):''}</span>
      ${segRecontactoTxt(o)}</div>
    ${venc?`<div class="crm-acc" style="margin-top:8px">${crmBotonesContacto(o,true)}<button class="btn btn-verde btn-sm" onclick="event.stopPropagation();segContactado('${esc(o.id)}')">✓ Lo contacté</button></div>`:''}</div>`;
}

// ── Resultados (admin y líder de ventas): tasa de cierre por vendedor y por qué se pierden ──
const SEG_PER=[['mes','Este mes'],['3m','Últimos 3 meses'],['anio','Este año'],['todo','Todo']];
function segDesdePer(){const h=hoyISO();return crm.per==='mes'?h.slice(0,7)+'-01':crm.per==='anio'?h.slice(0,4)+'-01-01':crm.per==='3m'?crmMas(-90):'';}
function segTasa(l){const a=l.filter(o=>o.etapa==='ganado').length,p=l.filter(o=>o.etapa==='perdido').length;return a+p?Math.round(a*100/(a+p))+'%':'—';}
function segResultadosHTML(){
  const desde=segDesdePer();
  const l=crmMias().filter(o=>segEsPresu(o)&&o.etapa!=='no_calificado'&&(!desde||segEnviado(o)>=desde));
  const ac=l.filter(o=>o.etapa==='ganado'), pe=l.filter(o=>o.etapa==='perdido'), ab=l.filter(o=>SEG_ABIERTOS.includes(o.etapa));
  const sum=x=>x.reduce((s,o)=>s+crmImporte(o),0);
  let h=`<div class="chips">${SEG_PER.map(([k,t])=>`<button class="chip${crm.per===k?' active':''}" onclick="crm.per='${k}';renderCRM()">${t}</button>`).join('')}</div>
    <p class="crm-ayuda">Presupuestos enviados en el período y cómo terminaron. Tasa de cierre = aceptados ÷ (aceptados + perdidos).</p>
    <div class="stats-4 crm-kpis">
      <div class="stat-box"><div class="stat-num">${l.length}</div><div class="stat-lbl">Enviados</div></div>
      <div class="stat-box verde"><div class="stat-num">${ac.length}</div><div class="stat-lbl">Aceptados${sum(ac)?' · '+usd(sum(ac)):''}</div></div>
      <div class="stat-box rojo"><div class="stat-num">${pe.length}</div><div class="stat-lbl">Perdidos</div></div>
      <div class="stat-box amarillo"><div class="stat-num">${segTasa(l)}</div><div class="stat-lbl">Tasa de cierre · ${ab.length} abiertos</div></div></div>`;
  if(!crm.vend){
    const vs=crmVendedores().filter(id=>l.some(o=>o.vendedor_id===id)||perfiles[id]?.rol==='ventas');
    if(vs.length) h+=`<div class="card"><div class="card-title">👥 Por vendedor</div>
      <table class="crm-tabla"><tr><th>Vendedor</th><th>Enviados</th><th>Aceptados</th><th>Perdidos</th><th>Abiertos</th><th>Cierre</th><th>Recontactos vencidos</th></tr>
      ${vs.map(id=>{const m=l.filter(o=>o.vendedor_id===id), ids=new Set(crm.ops.filter(o=>o.vendedor_id===id&&SEG_ABIERTOS.includes(o.etapa)).map(o=>o.id));
        const atr=crm.tareas.filter(t=>!t.hecha_en&&ids.has(t.oportunidad_id)&&t.vence<hoyISO()).length, a=m.filter(o=>o.etapa==='ganado');
        return `<tr onclick="crm.vend='${esc(id)}';crm.tab='seg';crm.filtro='abiertos';renderCRM()" style="cursor:pointer"><td>${esc(nombreDe(id))}</td><td>${m.length}</td>
          <td>${a.length}${sum(a)?'<div class="crm-n">'+usd(sum(a))+'</div>':''}</td><td>${m.filter(o=>o.etapa==='perdido').length}</td>
          <td>${m.filter(o=>SEG_ABIERTOS.includes(o.etapa)).length}</td><td><b>${segTasa(m)}</b></td><td style="color:${atr?'var(--rojo)':'inherit'}">${atr}</td></tr>`;}).join('')}
      </table><p class="crm-ayuda" style="margin-top:6px">Tocá un vendedor para ver sus presupuestos abiertos.</p></div>`;
  }
  h+=pe.length?`<div class="card"><div class="card-title">❌ Por qué se pierden (${pe.length})</div>
    ${Object.entries(CRM_PERDIDO).map(([k,t])=>{const c=pe.filter(o=>(CRM_PERDIDO[o.motivo]?o.motivo:'otro')===k).length;if(!c) return '';
      return `<div class="crm-barra"><span>${t}</span><div><i style="width:${Math.round(c*100/pe.length)}%"></i></div><b>${c}</b></div>`;}).join('')}
    ${segUltimosMotivos(pe)}</div>`:`<div class="card hoy-ok">Sin presupuestos perdidos en el período.</div>`;
  return h;
}
function segUltimosMotivos(pe){
  const c=pe.filter(o=>String(o.motivo_detalle||'').trim()).sort((a,b)=>segCerrado(b).localeCompare(segCerrado(a))).slice(0,8);
  return c.length?`<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:700">Lo que contaron los vendedores</summary>
    ${c.map(o=>`<div class="crm-n" style="margin-top:6px"><b>${esc(o.cliente)}</b> (${esc(CRM_PERDIDO[o.motivo]||o.motivo||'')}${veTodoCRM()?' · '+esc(nombreDe(o.vendedor_id)):''}): ${esc(o.motivo_detalle)}</div>`).join('')}</details>`:'';
}

// ── Comisiones, entregado y cobrado de lo aceptado (líder de ventas y admin) ──
function crmComisionesHTML(){
  const g=crmMias().filter(o=>o.etapa==='ganado').sort((a,b)=>crmFechaGanado(b).localeCompare(crmFechaGanado(a)));
  const fs=[['cobrar','Por cobrar',o=>!o.cobrado],['entregar','Por entregar',o=>!o.entregado],['comision','Sin comisión',o=>o.comision==null],['todas','Todas',()=>true]];
  const f=fs.find(x=>x[0]===crm.comFiltro)||fs[0];
  const l=g.filter(f[2]);
  const totCom=g.filter(o=>crmFechaGanado(o).slice(0,7)===hoyISO().slice(0,7)).reduce((s,o)=>s+(Number(o.comision)||0),0);
  const porCobrar=g.filter(o=>!o.cobrado).reduce((s,o)=>s+crmImporte(o),0);
  return crmSelVendedor()+`<div class="stats-4 crm-kpis" style="grid-template-columns:1fr 1fr">
      <div class="stat-box amarillo"><div class="stat-num">${usd(porCobrar).replace('USD ','')}</div><div class="stat-lbl">USD aceptado sin cobrar</div></div>
      <div class="stat-box"><div class="stat-num">${usd(totCom).replace('USD ','')}</div><div class="stat-lbl">USD comisiones del mes</div></div></div>
    <div class="chips">${fs.map(([k,t,fn])=>`<button class="chip${crm.comFiltro===k?' active':''}" onclick="crm.comFiltro='${k}';renderCRM()">${t} <span class="chip-n">${g.filter(fn).length}</span></button>`).join('')}</div>
    ${l.length?l.map(o=>`<div class="card crm-com"><div class="crm-card-top" onclick="crmAbrir('${esc(o.id)}')" style="cursor:pointer"><div class="crm-cli">${esc(o.cliente)}</div><span class="crm-n">aceptado ${crmFecha(crmFechaGanado(o))}</span></div>
      <div class="crm-sub">👤 ${esc(nombreDe(o.vendedor_id))} · ${esc(o.producto||'')}${o.unidades>1?' × '+o.unidades:''}</div>
      ${crmLiderHTML(o)}</div>`).join(''):'<div class="empty"><div class="em">💰</div><h3>Nada pendiente</h3></div>'}`;
}
function crmLiderHTML(o){
  const pe=Number(o.precio_estandar)||0, pc=Number(o.precio_cliente)||0, dif=pc-pe;
  return `<div class="crm-precios"><div><span>Precio de lista</span><b>${pe?usd(pe):'—'}</b></div><div><span>Precio al cliente</span><b>${pc?usd(pc):'—'}</b></div>
    <div><span>Diferencia</span><b style="color:${dif<0?'var(--rojo)':'var(--verde)'}">${pe&&pc?(dif<0?'−':'+')+usd(Math.abs(dif))+' ('+(dif<0?'':'+')+Math.round(dif*100/pe)+'%)':'—'}</b></div></div>
    <div class="crm-lider-fila"><label>Comisión del vendedor (USD)</label>
      <input type="number" inputmode="decimal" min="0" step="1" value="${o.comision??''}" placeholder="0" onchange="crmGuardarNum('${esc(o.id)}','comision',this.value)"></div>
    <div class="crm-lider-fila crm-checks">
      <button class="chip${o.entregado?' active':''}" onclick="crmMarcar('${esc(o.id)}','entregado')">${o.entregado?'✅':'⬜'} Entregado${o.entregado_en?' '+crmFecha(o.entregado_en):''}</button>
      <button class="chip${o.cobrado?' active':''}" onclick="crmMarcar('${esc(o.id)}','cobrado')">${o.cobrado?'✅':'⬜'} Cobrado${o.cobrado_en?' '+crmFecha(o.cobrado_en):''}</button></div>`;
}
async function crmMarcar(id,campo){
  const o=crmOp(id); if(!o) return;
  const v=!o[campo];
  if(await crmGuardar(id,{[campo]:v,[campo+'_en']:v?hoyISO():null},true)===true){toast(v?'✅ Marcado '+campo:'Desmarcado '+campo);crmRefrescar();if(crm.det===id)crmPintarDet();}
}
async function crmGuardarNum(id,campo,v){
  const n=v===''?null:Math.max(0,Number(String(v).replace(',','.'))||0);
  if(await crmGuardar(id,{[campo]:n})===true){if(!crmEscribiendo())crmRefrescar();}
}

// ════════════════ DETALLE DE UN PRESUPUESTO ════════════════
function crmModal(id,z){
  let m=document.getElementById(id);
  if(!m){m=document.createElement('div');m.className='overlay';m.id=id;if(z)m.style.zIndex=z;
    m.innerHTML='<div class="modal crm-modal"><div class="modal-handle"></div><div class="crm-body"></div></div>';
    m.addEventListener('click',e=>{if(e.target===m){m.classList.remove('active');if(id==='m-crm')crm.det=null;}});
    document.body.appendChild(m);}
  return m;
}
function crmAbrir(id){
  if(!crmOp(id)) return;
  if(crm.det!==id){crm.modo='';crm.nota='';}
  crm.det=id; crmPintarDet(); openOverlay(crmModal('m-crm').id);
  const b=document.querySelector('#m-crm .modal'); if(b) b.scrollTop=0;
}
function crmCerrar(){closeOverlay('m-crm');crm.det=null;crm.modo='';}
function crmPintarDet(){
  const o=crmOp(crm.det); if(!o) return;
  const m=crmModal('m-crm'), e=crmEt(o.etapa), ab=SEG_ABIERTOS.includes(o.etapa), lider=veTodoCRM(), p=o.proyecto_id&&todos[o.proyecto_id];
  const pid=esc(o.proyecto_id||''), id=esc(o.id);
  let h=`<div class="crm-det-top"><div style="min-width:0"><div class="modal-title" style="margin-bottom:2px">${esc(o.cliente)}</div>
      <div class="crm-sub"><span class="badge ${e.c}">${e.i} ${e.t}</span>${lider?' · 👤 '+esc(nombreDe(o.vendedor_id)):''}</div></div>
      <button class="btn btn-sec btn-sm" onclick="crmCerrar()" aria-label="Cerrar">✕</button></div>
    <div class="card"><b>${esc(o.producto||(p?prodProy(p):'')||'Presupuesto')}${o.unidades>1?' × '+o.unidades:''}</b>
      ${crmImporte(o)?`<div class="cot-grande" style="margin-top:4px">${usd(crmImporte(o))} <small>+ IVA</small></div>`:''}
      ${segEsPresu(o)?`<div class="crm-n">📤 Enviado el ${crmFecha(segEnviado(o))}${CRM_CERRADAS.includes(o.etapa)?' · '+e.t.toLowerCase()+' el '+crmFecha(segCerrado(o)):''}</div>`:`<div class="crm-n">Contacto cargado el ${crmFecha(o.creado_en)} en el CRM anterior, sin presupuesto.</div>`}
      ${o.telefono||o.mail?`<div class="crm-n">${esc([o.telefono,o.mail].filter(Boolean).join(' · '))}</div>`:''}
      <div class="crm-sec-btns" style="margin-top:8px">${crmBotonesContacto(o)}</div>
      ${p?`<div class="crm-sec-btns"><button class="btn btn-sec btn-sm" onclick="crmCerrar();verDetalle('${pid}')">📋 Ver la nota</button>
        <button class="btn btn-sec btn-sm" onclick="pdfNota('${pid}',this)">📄 PDF</button>${typeof correoBotonHTML==='function'?correoBotonHTML(p):''}</div>`:''}</div>`;
  if(crm.modo==='perdido') h+=segPerdidoHTML(o);
  else if(ab) h+=segAbiertoHTML(o,p);
  else if(o.etapa==='ganado') h+=`<div class="card crm-paso" style="border-left:5px solid var(--verde)"><div class="card-title">✅ El cliente aceptó</div>
      ${o.proyecto_id?'<p class="crm-ayuda">La nota pasó a orden de compra.</p>':(puedeCrear()?`<p class="crm-ayuda">Falta cargar la nota de pedido de esta venta.</p><button class="btn btn-nar" style="width:100%" onclick="crmCargarNota('${id}')">📝 Cargar la nota de pedido</button>`:'')}
      ${!lider?`<div class="crm-com-vend">💰 Tu comisión: <b>${o.comision!=null?usd(o.comision):'la carga el líder de ventas'}</b>${o.entregado?' · ✅ Entregado':''}${o.cobrado?' · ✅ Cobrado':''}</div>`:crmLiderHTML(o)}</div>`;
  else if(segEsPresu(o)) h+=`<div class="card crm-paso" style="border-left:5px solid var(--gris-m)"><div class="card-title">${e.i} ${e.t}</div>
      <p class="crm-ayuda">${o.etapa==='perdido'?'<b>'+esc(CRM_PERDIDO[o.motivo]||o.motivo||'')+'</b>'+(o.motivo_detalle?': ':''):''}${esc(o.motivo_detalle||(o.etapa==='perdido'?'':o.motivo||''))}</p>
      <button class="btn btn-sec" style="width:100%" onclick="segReabrir('${id}')">↩️ Volvió: reabrir el seguimiento</button></div>`;
  else h+=`<div class="card crm-paso" style="border-left:5px solid var(--amarillo)"><div class="card-title">📥 Sin presupuesto</div>
      <p class="crm-ayuda">Este contacto quedó del CRM anterior. Armale el presupuesto con la nota de pedido, o descartalo.</p>
      ${puedeCrear()&&typeof cotNotaDesdeOp==='function'?`<button class="btn btn-nar" style="width:100%" onclick="cotNotaDesdeOp('${id}')">📝 Armar el presupuesto</button>`:''}
      <button class="btn btn-sec" style="width:100%;margin-top:6px" onclick="segDescartar('${id}')">⛔ Descartar</button></div>`;
  // lo que se fue hablando con el cliente
  const hechas=crm.tareas.filter(t=>t.oportunidad_id===o.id&&t.hecha_en).sort((a,b)=>String(b.hecha_en).localeCompare(String(a.hecha_en))).slice(0,5);
  if(o.notas||hechas.length) h+=`<div class="dsec crm-sec"><h3>Lo que se habló</h3>
    ${o.notas?`<div style="white-space:pre-wrap;font-size:14px">${esc(o.notas)}</div>`:''}
    ${hechas.length?`<div class="crm-n" style="margin-top:6px">${hechas.map(t=>`✓ ${crmFecha(String(t.hecha_en).slice(0,10))} · ${esc(t.texto||'Contactado')}`).join('<br>')}</div>`:''}</div>`;
  if(lider) h+=`<div class="dsec crm-sec"><div class="fg"><label>Vendedor</label><select onchange="crmSet('vendedor_id',this.value)">${crmVendedores().map(v=>`<option value="${esc(v)}" ${o.vendedor_id===v?'selected':''}>${esc(nombreDe(v))}</option>`).join('')}</select></div></div>`;
  m.querySelector('.crm-body').innerHTML=h;
}
function segAbiertoHTML(o,p){
  const id=esc(o.id), pend=crmPendientes(o.id), prox=pend[0];
  const c=p&&typeof cotDeProy==='function'?cotDeProy(p.id):null;
  const puedeOC=p&&p.ficha?.sol==='Presupuesto'&&typeof cotPasarAOC==='function'&&puedeEditar(p);
  const espera=c&&(c.estado==='pendiente'||(typeof aprCotFrena==='function'&&aprCotFrena(c)));
  return `<div class="card crm-paso" style="border-left:5px solid var(--nar)">
    <div class="card-title">📞 Recontacto</div>
    ${espera?`<div class="cst-aviso amar" style="margin-bottom:8px">⏳ El precio todavía espera la autorización: mandáselo al cliente cuando esté aprobado.</div>`:''}
    <p class="crm-ayuda">${prox?`Próximo: <b style="color:${prox.vence<hoyISO()?'var(--rojo)':'inherit'}">${crmCuandoTxt(prox.vence)}</b> (${crmFecha(prox.vence)})${prox.texto?' · '+esc(prox.texto):''}`:'No hay recontacto agendado.'}</p>
    <div class="fg"><textarea id="seg-nota" rows="2" placeholder="¿Qué te dijo? (opcional)" oninput="crm.nota=this.value">${esc(crm.nota||'')}</textarea></div>
    <button class="btn btn-verde" style="width:100%" onclick="segContactado('${id}')">✓ Lo contacté</button>
    <div class="crm-sec-btns"><span class="crm-n" style="align-self:center">Recordarme:</span>
      ${[[3,'en 3 días'],[7,'en 1 semana'],[15,'en 15 días']].map(([d,t])=>`<button class="btn btn-sec btn-sm" onclick="segRecordar('${id}',${d})">${t}</button>`).join('')}</div></div>
  <div class="card crm-paso"><div class="card-title">¿Cómo terminó?</div>
    ${puedeOC?`<button class="btn btn-verde" style="width:100%" onclick="cotPasarAOC('${esc(p.id)}')">✅ Aceptó: pasar a orden de compra</button>`
      :o.proyecto_id?'':`<p class="crm-ayuda">Este presupuesto no tiene nota de pedido.</p>`}
    <button class="btn btn-sec" style="width:100%;margin-top:6px" onclick="crm.modo='perdido';crmPintarDet()">❌ No lo tomó</button></div>`;
}
function segPerdidoHTML(o){
  return `<div class="card crm-paso" style="border-left:5px solid var(--rojo)"><div class="card-title">❌ ¿Por qué no lo tomó?</div>
    <p class="crm-ayuda">Un toque y listo. Sirve para decidir precios y plazos.</p>
    <div class="crm-ops">${Object.entries(CRM_PERDIDO).map(([k,t])=>`<button type="button" class="chip" onclick="segPerder('${esc(o.id)}','${k}')">${t}</button>`).join('')}</div>
    <div class="fg" style="margin-top:8px"><textarea id="seg-mot" rows="2" placeholder="Algo más que sirva (obligatorio solo con Otro)"></textarea></div>
    <button class="btn btn-sec" style="width:100%" onclick="crm.modo='';crmPintarDet()">Volver</button></div>`;
}
async function crmSet(campo,v,callado){
  const o=crmOp(crm.det); if(!o||o[campo]===v) return;
  if(await crmGuardar(o.id,{[campo]:v},true)===true){if(!callado) crmPintarDet();crmRefrescar();}
}

// ── acciones ──
function segNotaConFecha(o,txt){txt=String(txt||'').trim();if(!txt) return o.notas||null;return (o.notas?o.notas+'\n':'')+crmFecha(hoyISO())+': '+txt;}
// Recontacto hecho: el que estaba vencido (o el próximo) queda hecho y el presupuesto pasa a "En seguimiento"
async function segContactado(id){
  const o=crmOp(id); if(!o) return;
  const nota=crm.det===id?(document.getElementById('seg-nota')?.value||crm.nota||''):'';
  const pend=crmPendientes(id), hoy=hoyISO();
  let cerrar=pend.filter(t=>t.vence<=hoy).map(t=>t.id); if(!cerrar.length&&pend[0]) cerrar=[pend[0].id];
  await crmCerrarTareas(cerrar);
  const cambios={};
  if(o.etapa==='presupuesto') cambios.etapa='acuerdo';
  if(nota.trim()) cambios.notas=segNotaConFecha(o,nota);
  if(Object.keys(cambios).length&&await crmGuardar(id,cambios,true)!==true) return;
  crm.nota='';
  const sig=crmPendientes(id)[0];
  toast('✅ '+o.cliente+': contactado'+(sig?' · próximo recontacto '+crmCuandoTxt(sig.vence):''));
  if(crm.det===id) crmPintarDet();
  crmRefrescar();
  // si ya no queda nada agendado, se ofrece recordar más adelante
  if(!sig&&crm.det!==id) crmAbrir(id);
}
async function segRecordar(id,dias){
  const o=crmOp(id); if(!o) return;
  if(await crmNuevaTarea(id,o.telefono?'whatsapp':'llamar','Recontactar',crmMas(dias))){crmPintarDet();crmRefrescar();}
}
async function crmMover(id,etapa,extra){
  const o=crmOp(id); if(!o) return false;
  const r=await crmGuardar(id,Object.assign({etapa},extra||{}),'sinError');
  if(r!==true) return r;
  crm.modo='';
  if(CRM_CERRADAS.includes(etapa)) await crmCerrarTareas(crmPendientes(id).map(t=>t.id));   // al cerrar, no quedan recontactos
  if(crm.det===id) crmPintarDet();
  crmRefrescar();
  return true;
}
async function segPerder(id,mot){
  const o=crmOp(id); if(!o) return;
  let det=document.getElementById('seg-mot')?.value.trim()||'';
  if(mot==='otro'&&!det){toast('⚠️ Contá en una línea qué pasó');document.getElementById('seg-mot')?.focus();return;}
  let r=await crmMover(id,'perdido',{motivo:mot,motivo_detalle:det||null});
  // sin la migración 0060 la base solo conoce precio/plazo/producto/otro y pide la explicación: se guarda como "Otro"
  if(r!==true&&/perdido_con_razon|check constraint/i.test(r?.message||'')){
    const t=CRM_PERDIDO[mot].replace(/^\S+\s/,'');
    r=SEG_MOT_0060.includes(mot)?await crmMover(id,'perdido',{motivo:'otro',motivo_detalle:t+(det?': '+det:'')})
      :await crmMover(id,'perdido',{motivo:mot,motivo_detalle:det||t});
  }
  if(r!==true){toast(msgError(r));return;}
  toast('❌ '+o.cliente+': perdido ('+CRM_PERDIDO[mot].replace(/^\S+\s/,'')+')');
}
async function segReabrir(id){
  const o=crmOp(id); if(!o) return;
  if(!await confirmar('¿Reabrir el seguimiento de '+o.cliente+'? Vuelve a "En seguimiento" con un recontacto para hoy.')) return;
  if(await crmMover(id,'acuerdo',{motivo:null,motivo_detalle:null})===true) await crmNuevaTarea(id,o.telefono?'whatsapp':'llamar','Recontactar',hoyISO(),true);
  crmPintarDet(); crmRefrescar();
}
async function segDescartar(id){
  const o=crmOp(id); if(!o) return;
  if(!await confirmar('¿Descartar a '+o.cliente+'? Sale de la lista (no se borra).')) return;
  const r=await crmMover(id,'no_calificado',{motivo:'Sin presupuesto (CRM anterior)',motivo_detalle:null});
  if(r!==true){toast(msgError(r));return;}
  crmCerrar(); toast('⛔ Descartado');
}
// para el cotizador por tipología (cotizaciones viejas): ya no hay calificación
function crmFaltaCalificar(){return [];}
// una venta aceptada sin nota (por ejemplo, del CRM anterior): abre la nota de pedido con los datos del cliente
function crmCargarNota(id){
  const o=crmOp(id); if(!o) return;
  if(!puedeCrear()){toast('La nota de pedido la carga el vendedor');return;}
  const prod=NotaPedido.TIPOLOGIAS.includes(o.producto)&&o.producto!=='Contenedor'?o.producto:'';
  const empresa=o.empresa||perfiles[o.vendedor_id]?.empresa||'';
  const ficha={v:2,sol:'Orden de compra confirmada',cli:o.cliente||'',tel:o.telefono||'',mail:o.mail||'',empresa,unidades:o.unidades||1,...(prod?{prod}:{}),obs:o.notas||''};
  crmCerrar();
  NotaPedido.abrir({titulo:'Nota de pedido · '+o.cliente,ficha,cliente:o.cliente,empresa,enviar:rol()==='ventas',pideValor:veoPrecio(),valor:o.precio_cliente??'',
    onGuardar:async(f,opt)=>{
      const pid=await crearDesdeNota(f,opt,{vendId:o.vendedor_id,vend:nombreDe(o.vendedor_id),val:o.precio_cliente??'',oportunidad:id});
      if(!pid) return false;
      await crmGuardar(id,{proyecto_id:pid},true);
      crmRefrescar();
      return true;
    }});
}

// En el detalle de un presupuesto (Proyectos): cómo va el seguimiento y "No lo tomó"
function segBotonProy(p){
  const o=crm.ops.find(x=>x.proyecto_id===p.id); if(!o||!segEsPresu(o)) return '';
  const e=crmEt(o.etapa), t=SEG_ABIERTOS.includes(o.etapa)?crmPendientes(o.id)[0]:null;
  return `<div class="crm-sec-btns" style="margin-top:8px"><button class="btn btn-sec btn-sm" onclick="segAbrirDeProy('${esc(p.id)}')">${e.i} ${e.t}${t?' · recontactar '+crmCuandoTxt(t.vence):''}</button>
    ${SEG_ABIERTOS.includes(o.etapa)?`<button class="btn btn-sec btn-sm" onclick="segAbrirDeProy('${esc(p.id)}','perdido')">❌ No lo tomó</button>`:''}</div>`;
}
function segAbrirDeProy(pid,modo){
  const o=crm.ops.find(x=>x.proyecto_id===pid); if(!o) return;
  closeOverlay('m-det'); crmAbrir(o.id);
  if(modo){crm.modo=modo;crmPintarDet();}
}

// ── "Hoy" del vendedor: los presupuestos para recontactar arriba de todo ──
const _renderDashSinCRM=renderDash;
renderDash=function(){
  _renderDashSinCRM();
  if(rol()!=='ventas'||crm.falta) return;
  const l=segParaHoy(crm.ops.filter(o=>o.vendedor_id===myId)), el=document.getElementById('dash-content'); if(!el||!l.length) return;
  const html=`<div class="card hoy-bloque" style="border-left:5px solid var(--rojo)"><div class="card-title" style="color:var(--rojo)">📞 Presupuestos para recontactar (${l.length})</div>
    ${l.slice(0,6).map(o=>{const t=crmPendientes(o.id)[0];return `<div class="fila-click" onclick="crmAbrir('${esc(o.id)}')">
      <div style="min-width:0;flex:1"><div class="fh-t">${esc(o.cliente)}</div><div class="fh-s">${esc(o.producto||'Presupuesto')}${crmImporte(o)?' · '+usd(crmImporte(o)):''} · <b style="color:${t.vence<hoyISO()?'var(--rojo)':'inherit'}">${crmCuandoTxt(t.vence)}</b></div></div>
      <div class="crm-acc">${crmBotonesContacto(o,true)}<button class="btn btn-verde btn-sm" onclick="event.stopPropagation();segContactado('${esc(o.id)}')" aria-label="Lo contacté">✓</button></div></div>`;}).join('')}
    ${l.length>6?`<button class="btn btn-sec btn-sm" onclick="crm.tab='seg';crm.filtro='hoy';showView('crm')">Ver los ${l.length}</button>`:''}</div>`;
  const sal=el.querySelector('.hoy-saludo');
  if(sal) sal.insertAdjacentHTML('afterend',html); else el.insertAdjacentHTML('afterbegin',html);
  el.querySelector('.hoy-ok')?.remove(); if(typeof pintarBadgeHoy==='function') pintarBadgeHoy((typeof badgeHoy!=='undefined'?badgeHoy:0)+l.length);
};

// Si la app ya cargó los datos antes de que llegara este archivo, se trae el seguimiento y se redibuja
if(myId&&perfiles[myId]&&puedeCRM()) cargarCRM().then(()=>{if(currentUser) rerender();});
