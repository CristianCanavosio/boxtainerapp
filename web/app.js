// ════════════════════════════════════════════════
// BoxTainer Gestión Pro — versión Supabase
// Los datos viven en Supabase (PostgreSQL). Los permisos por rol los aplica la base
// (Row Level Security): cada celular solo recibe lo que su rol puede ver.
// ════════════════════════════════════════════════
const sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_KEY);
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
// UX 10/12: los avisos técnicos ("correr la migración 00xx en Supabase") los ve solo el admin; el resto, un mensaje simple
const SIN_ACTIVAR='Esto todavía no está activado. Avisale al administrador.';
const esAdm=()=>{try{return rol()==='admin'}catch(e){return false}};
const sinActivar=t=>esAdm()?t:SIN_ACTIVAR;
const sinTecnico=m=>/migraci[oó]n|supabase/i.test(String(m||''))&&!esAdm()?'⚠️ '+SIN_ACTIVAR:m;
function toast(msg){msg=sinTecnico(msg);const t=document.getElementById('toast');if(!t)return;t.textContent=msg;t.classList.add('show');
  clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),3200)}
function isoLocal(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function hoyISO(){return isoLocal(new Date())}
function nuevoId(){return crypto.randomUUID()}
function limpiar(o){return JSON.parse(JSON.stringify(o))}
function usd(n){return 'USD '+Math.round(Number(n)||0).toLocaleString('es-AR')}

let myId=null, miNombre='', miEmail='';
let todos={};          // id -> proyecto (los que la base deja ver a este usuario)
let ORIG={};           // id -> copia tal como vino de la base (para guardar solo lo que cambió)
let proyectos=[];
let personal=[], contenedores=[], materiales=[];
let ORIGL={personal:{},contenedores:{},materiales:{}};
let perfiles={};       // uid -> {nombre,rol,email,creado_en}
let roles={};          // uid -> {rol,nombre}   (con rol asignado)
let solicitudes={};    // uid -> {nombre,fecha,email} (pendientes)
let currentUser=null;
let filtroEstado='todos';
let vistaActual='dashboard';

// Supervisor Company: para la base es un supervisor (mismos permisos) marcado como company
// (migración 0019). Los productos Company se le asignan a él. Los roles de Utilbox conservan
// su nombre interno (carp_aluminio) para no tocar permisos ni pedidos ya cargados. Desde la migración 0058
// aberturas y muebles son un solo rol: carp_madera ya no se asigna (si quedara, funciona igual).
const ROLES={admin:'👑 Administrador',lider:'🧭 Líder de operaciones',supervisor:'🔨 Supervisor',
  supervisor_company:'🏭 Supervisor Company',
  ventas:'💼 Ventas',lider_ventas:'📈 Líder de ventas',arquitectura:'📐 Arquitectura',lectura:'👁️ Solo lectura',
  carp_aluminio:'🪟 Supervisor Aberturas y Muebles (Utilbox)',carp_madera:'🪑 Supervisor Aberturas y Muebles (Utilbox)',tecnico_aires:'❄️ Técnico aire acondicionado',
  panol:'🧰 Encargado de pañol',administracion:'🧾 Administración (aprueba compras)'};
// rol que se muestra (y se elige en Usuarios): el supervisor marcado como company es "Supervisor Company"
function rolVisible(uid){const x=perfiles[uid];if(!x) return '';return x.rol==='supervisor'&&x.company?'supervisor_company':x.rol;}
const esSupCompany=uid=>!!(perfiles[uid]&&perfiles[uid].rol==='supervisor'&&perfiles[uid].company);
// El Supervisor Company también carga notas de pedido, como un vendedor y sin plata (pedido de Cristian 8/12, migración 0056)
const soySupCompany=()=>rol()==='supervisor'&&esSupCompany(myId);
const cargoComoVentas=()=>rol()==='ventas'||soySupCompany();
// producto Company (Módulo habitable, Oficina, Matera y Garita de seguridad Company): producción estándar
function esCompany(p){return !!(p&&esNota(p)&&/Company$/.test(NotaPedido.tipologia(p.ficha).prod||''));}
// Personal y Contenedores salieron del menú (Cristian 9/12: no se usan). Tablas y código quedan:
// para volver a mostrarlas, agregar 'personal','contenedores' en admin y lider.
const TABS={
  admin:['dashboard','aprobar','proyectos','kanban','alertas','pedidos','materiales','compras','crm','usuarios','reportes','sugerencias','recursos'],
  lider:['dashboard','proyectos','kanban','alertas','pedidos','materiales','compras','reportes','sugerencias','recursos'],
  // sin 'materiales' (Cristian 9/12): su única subsolapa era Compras, que se ocultó
  // sin 'kanban' (UX 10/12): el supervisor ve solo sus proyectos y ya los tiene en Proyectos
  supervisor:['dashboard','proyectos','alertas','pedidos','sugerencias','recursos'],
  ventas:['dashboard','crm','proyectos','reportes','sugerencias','recursos'],
  // líder de ventas: el CRM de todos los vendedores (comisión, entregado y cobrado). Migración 0024.
  lider_ventas:['crm','sugerencias','recursos'],
  arquitectura:['dashboard','proyectos','sugerencias','recursos'],
  lectura:['dashboard','proyectos','kanban','pedidos','reportes','sugerencias','recursos'],
  // las carpinterías ven solo sus pedidos (y los planos de esos proyectos)
  carp_aluminio:['pedidos','stock','alertas','sugerencias','recursos'],
  carp_madera:['pedidos','stock','alertas','sugerencias','recursos'],
  tecnico_aires:['pedidos','alertas','sugerencias','recursos'],
  // Compras etapa 1 (migración 0064): el pañol pide y carga presupuestos; Administración aprueba y emite la OC
  panol:['compras','sugerencias','recursos'],
  administracion:['compras','sugerencias','recursos'],
};
const ETAPA={
  ventas:{label:'💼 En ventas',cls:'b-azul'},
  arquitectura:{label:'📐 En arquitectura',cls:'b-morado'},
  asignacion:{label:'🧭 Por asignar',cls:'b-amar'},
  ejecucion:{label:'🔨 En ejecución',cls:'b-nar'},
};
const RUBROS={mat:'Materiales',mo:'Mano de obra',ter:'Terceros',otr:'Otros'};
function etapaDe(p){return p.etapa||'ejecucion'}
function rol(){return currentUser?.rol||''}
function esOp(){return rol()==='admin'||rol()==='lider'}
// El valor de venta es plata: lo ven el administrador y ventas (que lo carga). El resto no.
function veoPrecio(){return rol()==='admin'||rol()==='ventas'}
function nombreDe(uid){
  if(!uid) return '';
  const x=perfiles[uid];
  return (x&&(x.nombre||x.email)) || (uid===myId?(miNombre||miEmail):'') || 'Usuario';
}
function supNombre(p){return p.supId?nombreDe(p.supId):(p.sup||'')}
// La base ya filtra; esto solo evita mostrar algo de más entre una recarga y otra
function puedeVer(p){
  const r=rol(); if(!r) return false;
  if(r==='admin'||r==='lider'||r==='lectura') return true;
  if(r==='supervisor') return p.supId===myId||(p.creadoPorId===myId&&esSupCompany(myId));   // 0056: sus notas
  if(r==='ventas') return p.creadoPorId===myId||p.vendId===myId;
  // arquitectura: lo que está en su etapa, donde subió un plano o lo que mandó / devolvió (migración 0023)
  if(r==='arquitectura') return etapaDe(p)==='arquitectura'||(p.planos||[]).some(x=>x.autorId===myId)||(p.flujo||[]).some(x=>x.autorId===myId);
  return false;
}
function recalcular(){
  proyectos=Object.values(todos).filter(puedeVer).sort((a,b)=>(b.creadoTs||0)-(a.creadoTs||0));
}

// ════════════════════════════════════════════════
// LECTURA DESDE SUPABASE
// ════════════════════════════════════════════════
function chk(r){if(r&&r.error) throw r.error; return r;}
async function traer(tabla){
  let out=[], i=0;
  for(;;){
    const {data,error}=await sb.from(tabla).select('*').order('creado_en',{ascending:true,nullsFirst:true}).range(i,i+999);
    if(error) throw error;
    out=out.concat(data||[]);
    if(!data||data.length<1000) break;
    i+=1000;
  }
  return out;
}
async function traerSinOrden(tabla){
  let out=[], i=0;
  for(;;){
    const {data,error}=await sb.from(tabla).select('*').range(i,i+999);
    if(error) throw error;
    out=out.concat(data||[]);
    if(!data||data.length<1000) break;
    i+=1000;
  }
  return out;
}
const ts=x=>x?new Date(x).getTime():null;
const fechaDe=x=>x?isoLocal(new Date(x)):'';

async function cargarPerfiles(){
  const ps=await traer('perfiles');
  perfiles={}; roles={}; solicitudes={};
  ps.forEach(x=>{
    perfiles[x.id]={nombre:x.nombre||'',rol:x.rol,email:x.email||'',creado_en:x.creado_en,empresa:x.empresa||'',company:!!x.company};
    if(x.rol==='pendiente') solicitudes[x.id]={nombre:x.nombre||x.email||'',fecha:fechaDe(x.creado_en),email:x.email||''};
    else roles[x.id]={rol:x.rol,nombre:x.nombre||x.email||''};
  });
}
function aApp(r){
  const verif=(por,en)=>por?{fecha:fechaDe(en),autor:nombreDe(por),autorId:por}:null;
  return {id:r.id,nombre:r.nombre,cli:r.cliente,emp:r.empresa||'',tipo:r.tipo||'',etapa:r.etapa,estado:r.estado,avance:r.avance||0,
    val:r.valor_venta??'',creadoTs:ts(r.creado_en),creadoPorId:r.creado_por,creadoPor:nombreDe(r.creado_por),creadoEn:fechaDe(r.creado_en),
    vendId:r.vendedor_id,vend:r.vendedor||(r.vendedor_id?nombreDe(r.vendedor_id):''),
    supId:r.supervisor_id,sup:r.supervisor_id?nombreDe(r.supervisor_id):'',
    inicio:r.inicio||'',entrega:r.entrega||'',pers:r.personas||0,dep:r.deposito||'',pri:r.prioridad||'normal',obs:r.observaciones||'',
    ficha:r.ficha&&Object.keys(r.ficha).length?r.ficha:null,notaArq:r.nota_arquitectura||'',pos:r.posicion||'',num:r.numero_proyecto||'',
    verifArq:verif(r.plano_verificado_por,r.plano_verificado_en),stockVerif:verif(r.stock_verificado_por,r.stock_verificado_en),
    // aprobación del administrador (migración 0033): solo se leen, la app nunca las escribe
    aprob:r.aprob_oc||null,aprobDest:r.aprob_oc_destino||null,aprobCom:r.aprob_oc_comentario||'',aprobEn:ts(r.aprob_oc_pedida_en),
    qr:!!r.qr_token,  // QR para la planta (migración 0047)
    ordAuto:r.ordenes_auto??null,  // órdenes que sugiere la nota, para la asignación automática (0061)
    historial:[],costos:[],planos:[],flujo:[],consultas:[],incidencias:[],faltantes:[]};
}
async function cargarTodo(){
  await cargarPerfiles();
  const r0=perfiles[myId]?.rol;
  if(!r0||r0==='pendiente'){todos={};ORIG={};recalcular();return;}
  const op=['admin','lider','lectura'].includes(r0);
  const [ps,pres,pl,co,ac,cs,inc,fa,rec,pe,ct,ma]=await Promise.all([
    traer('proyectos'),traerSinOrden('presupuestos'),traer('planos'),traer('costos'),traer('actualizaciones'),
    traer('consultas'),traer('incidencias'),traer('faltantes'),traer('recorrido'),
    op?traerSinOrden('personal'):[],op?traerSinOrden('contenedores'):[],traerSinOrden('materiales')]);
  const T={};
  ps.forEach(r=>{T[r.id]=aApp(r)});
  if(ps.length) oaListo='ordenes_auto' in ps[0];
  const en=(pid,fn)=>{const p=T[pid]; if(p) fn(p);};
  pres.forEach(r=>en(r.proyecto_id,p=>{p.presup={mat:Number(r.materiales)||0,mo:Number(r.mano_obra)||0,ter:Number(r.terceros)||0,otr:Number(r.otros)||0}}));
  pl.forEach(r=>en(r.proyecto_id,p=>p.planos.push({id:r.id,nombre:r.nombre,archivo:r.archivo||null,enlace:!r.archivo,url:r.enlace||'',
    fecha:fechaDe(r.creado_en),autorId:r.autor_id,ts:ts(r.creado_en)})));
  co.forEach(r=>en(r.proyecto_id,p=>p.costos.push({id:r.id,rubro:r.rubro,importe:Number(r.importe)||0,desc:r.descripcion,
    fecha:r.fecha,autor:nombreDe(r.autor_id),ts:ts(r.creado_en)})));
  ac.forEach(r=>en(r.proyecto_id,p=>p.historial.push({id:r.id,ts:ts(r.creado_en),fecha:fechaDe(r.creado_en),avance:r.avance,
    texto:r.texto,est:r.estado,autor:nombreDe(r.autor_id),autorId:r.autor_id,pers:r.personas??null,hs:r.horas==null?null:Number(r.horas),hsx:r.horas_extras==null?null:Number(r.horas_extras),fotos:r.fotos||[]})));
  cs.forEach(r=>en(r.proyecto_id,p=>p.consultas.push({id:r.id,texto:r.texto,para:r.para,ts:ts(r.creado_en),deId:r.de_id,
    deNombre:nombreDe(r.de_id),incidencia:!!r.es_error,respuesta:r.respuesta||'',respTs:ts(r.respondida_en),
    respId:r.respondida_por,respNombre:r.respondida_por?nombreDe(r.respondida_por):''})));
  inc.forEach(r=>en(r.proyecto_id,p=>p.incidencias.push({id:r.id,tipo:r.tipo,origen:r.origen,desc:r.descripcion,frena:!!r.frena,
    ts:ts(r.creado_en),fecha:fechaDe(r.creado_en),autorId:r.autor_id,autor:nombreDe(r.autor_id),vend:p.vend||''})));
  fa.forEach(r=>en(r.proyecto_id,p=>p.faltantes.push({id:r.id,mat:r.material,cant:r.cantidad||'',para:r.para_fecha||'',frena:!!r.frena,
    ts:ts(r.creado_en),autor:nombreDe(r.autor_id),resuelto:!!r.resuelto_en,resTs:ts(r.resuelto_en),
    resAutor:r.resuelto_por?nombreDe(r.resuelto_por):''})));
  rec.sort((a,b)=>a.id-b.id).forEach(r=>en(r.proyecto_id,p=>p.flujo.push({fecha:fechaDe(r.creado_en),a:r.a_etapa,
    autor:r.detalle||nombreDe(r.autor_id),autorId:r.autor_id})));
  todos=T; ORIG={}; for(const id in T) ORIG[id]=limpiar(T[id]);
  await cargarVersiones(T);
  await cargarMateriales(T);
  await cargarPedidosCarp(T);
  await cargarRecetas();
  await cargarLimitesAberturas();
  await cargarCosteo();
  if(typeof cargarMaestro==='function') await cargarMaestro();
  await cargarMetas();
  await cargarPosiciones();
  if(typeof cargarAprobaciones==='function') await cargarAprobaciones();
  if(typeof cargarCRM==='function') await cargarCRM();
  personal=pe.map(r=>({id:r.id,nom:r.nombre,rol:r.rol||'',tel:r.telefono||''}));
  contenedores=ct.map(r=>({id:r.id,cod:r.codigo,tipo:r.tipo||'',estado:r.estado||'',proyId:r.proyecto_id,obs:r.observaciones||''}));
  materiales=ma.map(r=>({id:r.id,nom:r.nombre,cant:r.cantidad||'',est:r.estado,proyId:r.proyecto_id}));
  ORIGL={personal:{},contenedores:{},materiales:{}};
  personal.forEach(x=>ORIGL.personal[x.id]=JSON.stringify(x));
  contenedores.forEach(x=>ORIGL.contenedores[x.id]=JSON.stringify(x));
  materiales.forEach(x=>ORIGL.materiales[x.id]=JSON.stringify(x));
  recalcular();
  if(esOp()&&typeof completarAutoAsignados==='function') completarAutoAsignados();
}

// ════════════════════════════════════════════════
// GUARDADO (solo se manda lo que cambió)
// ════════════════════════════════════════════════
function msgError(e){
  console.error(e);
  const m=(e&&e.message)||'';
  if(e&&e.code==='P0001') return '⚠️ '+m;
  if(e&&e.code==='23505'&&/posicion/.test(m)) return '⚠️ Esa posición en planta ya está ocupada por otro proyecto activo. Elegí otra';                       // reglas de negocio de la base
  if(e&&(e.code==='42501'||/row-level security|permission/i.test(m))) return '⚠️ No tenés permiso para guardar esto';
  if(/fetch|network|Failed/i.test(m)) return '⚠️ Sin conexión. Revisá internet y probá de nuevo';
  return '⚠️ No se pudo guardar: '+m;
}
function aFila(p){
  return {nombre:p.nombre,cliente:p.cli,...(p.emp?{empresa:p.emp}:{}),tipo:p.tipo||null,etapa:etapaDe(p),estado:p.estado||'presupuesto',
    avance:Math.min(100,Math.max(0,parseInt(p.avance)||0)),
    valor_venta:(p.val===''||p.val==null)?null:(Number(p.val)||0),
    vendedor_id:p.vendId||null,vendedor:p.vend||null,supervisor_id:p.supId||null,
    inicio:p.inicio||null,entrega:p.entrega||null,deposito:p.dep||null,prioridad:p.pri||'normal',
    personas:parseInt(p.pers)||0,observaciones:p.obs||null,ficha:p.ficha||{},nota_arquitectura:p.notaArq||null,
    ...(posListo?{posicion:p.pos||null}:{}),
    ...(oaListo&&esNota(p)&&escriboFicha(p)&&typeof ordenesAutoDe==='function'?{ordenes_auto:ordenesAutoDe(p)}:{})};
}
// Asignación automática (0061): la app le deja a la base lo que la nota manda a aberturas, muebles y aires,
// así cuando el proyecto llega a "Por asignar" la base genera las órdenes sola. Solo lo manda quien puede cambiar la nota.
let oaListo=false;
function escriboFicha(p){
  if(esOp()) return true;
  const o=ORIG[p.id];
  return (o?etapaDe(o):'ventas')==='ventas'&&cargoComoVentas();
}
const nuevos=(a,b)=>{const ids=new Set((b||[]).map(x=>x.id));return (a||[]).filter(x=>!ids.has(x.id));};
const isoTs=t=>t?new Date(t).toISOString():undefined;
let guardando=0;
async function guardarProyectoOError(p){
  const o=ORIG[p.id]||null;
  todos[p.id]=p; recalcular();
  guardando++;
  try{
    const pid=p.id, ahora=new Date().toISOString();
    if(posListo&&p.estado==='pausado') p.pos=''; // al pausar se libera la posición en planta
    const fila=aFila(p);
    if(p.verifArq&&!(o&&o.verifArq)){fila.plano_verificado_por=myId;fila.plano_verificado_en=ahora;}
    if(!p.verifArq&&o&&o.verifArq){fila.plano_verificado_por=null;fila.plano_verificado_en=null;}
    if(p.stockVerif&&!(o&&o.stockVerif)){fila.stock_verificado_por=myId;fila.stock_verificado_en=ahora;}
    if(!o){
      fila.id=pid; fila.creado_por=myId;
      if(p.creadoTs) fila.creado_en=isoTs(p.creadoTs);
      chk(await sb.from('proyectos').insert(fila));
    }
    const ins=async(tabla,filas)=>{if(filas.length) chk(await sb.from(tabla).insert(filas));};
    await ins('planos',nuevos(p.planos,o&&o.planos).map(x=>({id:x.id,proyecto_id:pid,nombre:x.nombre||'Plano',
      archivo:x.archivo||null,enlace:x.archivo?null:(x.url||null)})));
    await ins('costos',nuevos(p.costos,o&&o.costos).map(x=>({id:x.id,proyecto_id:pid,rubro:RUBROS[x.rubro]?x.rubro:'otr',
      importe:Number(x.importe)||0,descripcion:x.desc||'',fecha:x.fecha||hoyISO(),creado_en:isoTs(x.ts)})));
    await ins('actualizaciones',nuevos(p.historial,o&&o.historial).map(x=>({id:x.id,proyecto_id:pid,avance:parseInt(x.avance)||0,
      estado:x.est||p.estado||'en-curso',texto:x.texto||'',creado_en:isoTs(x.ts),
      ...(x.pers!=null?{personas:x.pers}:{}),...(x.hs!=null?{horas:x.hs}:{}),...(x.hsx?{horas_extras:x.hsx}:{}),...((x.fotos||[]).length?{fotos:x.fotos}:{})})));
    await ins('consultas',nuevos(p.consultas,o&&o.consultas).map(x=>({id:x.id,proyecto_id:pid,para:x.para,texto:x.texto,
      es_error:!!x.incidencia,creado_en:isoTs(x.ts),respuesta:x.respuesta||null,respondida_en:x.respuesta?isoTs(x.respTs||Date.now()):null,
      respondida_por:x.respuesta&&perfiles[x.respId]?x.respId:null})));
    await ins('incidencias',nuevos(p.incidencias,o&&o.incidencias).map(x=>({id:x.id,proyecto_id:pid,tipo:x.tipo,origen:x.origen,
      descripcion:x.desc||'',frena:!!x.frena,creado_en:isoTs(x.ts)})));
    await ins('faltantes',nuevos(p.faltantes,o&&o.faltantes).map(x=>({id:x.id,proyecto_id:pid,material:x.mat,cantidad:x.cant||null,
      para_fecha:x.para||null,frena:!!x.frena,creado_en:isoTs(x.ts),
      resuelto_en:x.resuelto?isoTs(x.resTs||Date.now()):null,resuelto_por:x.resuelto?myId:null})));
    const flujoNuevo=(p.flujo||[]).slice(o?(o.flujo||[]).length:0);
    await ins('recorrido',flujoNuevo.map(x=>({proyecto_id:pid,a_etapa:x.a,
      detalle:(x.autor&&x.autor!==currentUser?.nombre)?x.autor:null})));
    if(o){
      // respuestas a consultas y faltantes resueltos
      const oc={}; (o.consultas||[]).forEach(c=>oc[c.id]=c);
      for(const c of p.consultas||[]) if(oc[c.id]&&!oc[c.id].respuesta&&c.respuesta)
        chk(await sb.from('consultas').update({respuesta:c.respuesta,respondida_por:myId,respondida_en:ahora}).eq('id',c.id));
      const of={}; (o.faltantes||[]).forEach(f=>of[f.id]=f);
      for(const f of p.faltantes||[]) if(of[f.id]&&!of[f.id].resuelto&&f.resuelto)
        chk(await sb.from('faltantes').update({resuelto_por:myId,resuelto_en:ahora}).eq('id',f.id));
      // planos quitados
      const quedan=new Set((p.planos||[]).map(x=>x.id));
      for(const x of o.planos||[]) if(!quedan.has(x.id)){
        chk(await sb.from('planos').delete().eq('id',x.id));
        if(x.archivo) await sb.storage.from('planos').remove([x.archivo]);
      }
      // datos del proyecto: solo columnas que cambiaron
      const antes=aFila(o), cambios={};
      // ordenes_auto se compara con lo que tiene la base (en los proyectos viejos está vacío)
      for(const k in fila) if(JSON.stringify(fila[k])!==JSON.stringify(k==='ordenes_auto'?(o.ordAuto??null):antes[k])) cambios[k]=fila[k];
      if(Object.keys(cambios).length) chk(await sb.from('proyectos').update(cambios).eq('id',pid));
    }
    if(esAdmin()&&p.presup&&JSON.stringify(p.presup)!==JSON.stringify(o&&o.presup||null)){
      const x=p.presup;
      chk(await sb.from('presupuestos').upsert({proyecto_id:pid,materiales:Number(x.mat)||0,mano_obra:Number(x.mo)||0,
        terceros:Number(x.ter)||0,otros:Number(x.otr)||0}));
    }
    if('ordenes_auto' in fila) p.ordAuto=fila.ordenes_auto;
    ORIG[pid]=limpiar(p);
  }catch(e){
    toast(msgError(e));
    programarRecarga(300); // vuelve a mostrar lo que realmente quedó guardado
    throw e;
  }finally{guardando--;}
}
// Las funciones que llaman a guardarProyecto no esperan errores: se informan con un aviso.
// Devuelve true si se guardó, así quien llama no muestra "✅ listo" encima del aviso de error.
function guardarProyecto(p){return guardarProyectoOError(p).then(()=>true,()=>false);}

async function borrarProyecto(id){
  const p=todos[id];
  try{
    const archivos=(p&&p.planos||[]).filter(x=>x.archivo).map(x=>x.archivo);
    chk(await sb.from('proyectos').delete().eq('id',id));
    if(archivos.length) await sb.storage.from('planos').remove(archivos);
    delete todos[id]; delete ORIG[id]; recalcular();
    return true;
  }catch(e){toast(msgError(e));return false;}
}
// Listas generales: personal, contenedores, materiales
const LISTAS={
  personal:{tabla:'personal',fila:x=>({nombre:x.nom,rol:x.rol||null,telefono:x.tel||null})},
  contenedores:{tabla:'contenedores',fila:x=>({codigo:x.cod,tipo:x.tipo||null,estado:x.estado||null,
    proyecto_id:x.proyId&&todos[x.proyId]?x.proyId:null,observaciones:x.obs||null})},
  materiales:{tabla:'materiales',fila:x=>({nombre:x.nom,cantidad:x.cant||null,estado:x.est||'pendiente',
    proyecto_id:x.proyId&&todos[x.proyId]?x.proyId:null})},
};
async function save(){
  const L={personal,contenedores,materiales};
  guardando++;
  try{
    for(const k in L){
      const {tabla,fila}=LISTAS[k], prev=ORIGL[k], vistos=new Set();
      for(const x of L[k]){
        if(!x.id||typeof x.id!=='string') x.id=nuevoId();
        vistos.add(x.id);
        const j=JSON.stringify(x);
        if(!(x.id in prev)) chk(await sb.from(tabla).insert({id:x.id,...fila(x)}));
        else if(prev[x.id]!==j) chk(await sb.from(tabla).update(fila(x)).eq('id',x.id));
        prev[x.id]=j;
      }
      for(const id of Object.keys(prev)) if(!vistos.has(id)){
        chk(await sb.from(tabla).delete().eq('id',id)); delete prev[id];
      }
    }
  }catch(e){toast(msgError(e)); programarRecarga(300);}
  finally{guardando--;}
}

// ════════════════════════════════════════════════
// ACTUALIZACIÓN EN VIVO
// ════════════════════════════════════════════════
let _recarga=null, canal=null;
function programarRecarga(ms){
  clearTimeout(_recarga);
  _recarga=setTimeout(async()=>{
    if(guardando>0){programarRecarga(600);return;}
    try{
      await cargarTodo();
      decidirAcceso();
    }catch(e){console.error(e);}
  },ms??1200);
}
function suscribir(){
  if(canal) return;
  canal=sb.channel('cambios-boxtainer')
    .on('postgres_changes',{event:'*',schema:'public'},()=>programarRecarga())
    .subscribe();
  // al volver a la app (celular bloqueado, otra pestaña) se trae lo último
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&myId) programarRecarga(200);});
}

// ════════════════════════════════════════════════
// INGRESO: CORREO Y CONTRASEÑA
// ════════════════════════════════════════════════
const URL_APP=location.origin+location.pathname;
function pantallaLogin(estado,msg){
  document.getElementById('screen-login').style.display='flex';
  document.getElementById('screen-app').style.display='none';
  const box=document.getElementById('login-box');
  const err=`<div class="login-error" id="login-err"></div>`;
  if(estado==='cargando'){
    box.innerHTML=`<h2>Conectando…</h2><p>Buscando los datos del equipo</p><div class="loader-mini"></div>`;
  } else if(estado==='login'){
    box.innerHTML=`<h2>Iniciar sesión</h2><p>${esc(msg||'Ingresá con tu correo y contraseña')}</p>
      <input class="login-input" type="email" id="li-email" placeholder="Correo" autocomplete="email">
      <input class="login-input" type="password" id="li-pass" placeholder="Contraseña" autocomplete="current-password">
      <button class="login-btn" id="li-btn" onclick="doLogin()">Ingresar →</button>${err}
      <button class="btn btn-sec" style="width:100%;margin-top:10px" onclick="pantallaLogin('registro')">Crear cuenta</button>
      <button class="btn btn-sec" style="width:100%;margin-top:8px" onclick="pantallaLogin('olvido')">Olvidé mi contraseña</button>`;
    document.getElementById('li-pass').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin();});
  } else if(estado==='registro'){
    box.innerHTML=`<h2>Crear cuenta</h2><p>Después de confirmar tu correo, el administrador te asigna un rol.</p>
      <input class="login-input" type="text" id="rg-nombre" placeholder="Nombre y apellido" autocomplete="name">
      <input class="login-input" type="email" id="rg-email" placeholder="Correo" autocomplete="email">
      <input class="login-input" type="password" id="rg-pass" placeholder="Contraseña (mínimo 8 caracteres)" autocomplete="new-password">
      <button class="login-btn" onclick="registrarse()">Crear cuenta →</button>${err}
      <button class="btn btn-sec" style="width:100%;margin-top:10px" onclick="pantallaLogin('login')">↩️ Ya tengo cuenta</button>`;
  } else if(estado==='olvido'){
    box.innerHTML=`<h2>Recuperar contraseña</h2><p>Te mandamos un enlace a tu correo para elegir una nueva.</p>
      <input class="login-input" type="email" id="ol-email" placeholder="Correo" autocomplete="email">
      <button class="login-btn" onclick="recuperarClave()">Enviar enlace →</button>${err}
      <button class="btn btn-sec" style="width:100%;margin-top:10px" onclick="pantallaLogin('login')">↩️ Volver</button>`;
  } else if(estado==='nueva-clave'){
    box.innerHTML=`<h2>Nueva contraseña</h2><p>Elegí tu nueva contraseña.</p>
      <input class="login-input" type="password" id="nc-pass" placeholder="Nueva contraseña (mínimo 8)" autocomplete="new-password">
      <button class="login-btn" onclick="guardarClaveNueva()">Guardar →</button>${err}`;
  } else if(estado==='aviso'){
    box.innerHTML=`<h2>Listo ✅</h2><p>${esc(msg)}</p>
      <button class="login-btn" onclick="pantallaLogin('login')">Ir a iniciar sesión</button>`;
  } else if(estado==='pendiente'){
    box.innerHTML=`<h2>Cuenta creada ✅</h2>
      <p>Hola <b>${esc(miNombre||miEmail)}</b>. El administrador tiene que asignarte un rol (ventas, arquitectura, líder de operaciones, supervisor, carpintería o técnico de aire). Cuando lo haga, esta pantalla se actualiza sola.</p>
      <button class="btn btn-sec" style="width:100%" onclick="programarRecarga(0)">🔄 Revisar de nuevo</button>
      <button class="btn btn-sec" style="width:100%;margin-top:8px" onclick="doLogout()">🚪 Salir</button>`;
  } else if(estado==='error'){
    box.innerHTML=`<h2>Sin conexión con la base</h2><p>${esc(msg||'Revisá la conexión a internet.')}</p>
      <button class="login-btn" onclick="location.reload()">🔄 Reintentar</button>
      <button class="btn btn-sec" style="width:100%;margin-top:8px" onclick="doLogout()">🚪 Salir</button>`;
  }
}
function errLogin(t){const e=document.getElementById('login-err');if(e){e.textContent=t;e.style.display='block';}}
function traducirAuth(e){
  const m=(e&&e.message)||'';
  if(/Invalid login/i.test(m)) return 'Correo o contraseña incorrectos';
  if(/Email not confirmed/i.test(m)) return 'Todavía no confirmaste tu correo. Revisá tu bandeja de entrada (y spam).';
  if(/already registered/i.test(m)) return 'Ese correo ya tiene cuenta. Iniciá sesión o recuperá la contraseña.';
  if(/Password should be/i.test(m)) return 'La contraseña es muy corta (mínimo 8 caracteres)';
  if(/rate limit/i.test(m)) return 'Demasiados intentos. Esperá unos minutos.';
  return m||'No se pudo completar. Probá de nuevo.';
}
async function doLogin(){
  const email=document.getElementById('li-email').value.trim(), password=document.getElementById('li-pass').value;
  if(!email||!password){errLogin('Completá correo y contraseña');return;}
  const b=document.getElementById('li-btn'); b.disabled=true;
  const {error}=await sb.auth.signInWithPassword({email,password});
  b.disabled=false;
  if(error) errLogin(traducirAuth(error));
}
async function registrarse(){
  const nombre=document.getElementById('rg-nombre').value.trim(), email=document.getElementById('rg-email').value.trim(),
    password=document.getElementById('rg-pass').value;
  if(!nombre||!email){errLogin('Completá nombre y correo');return;}
  if(password.length<8){errLogin('La contraseña debe tener al menos 8 caracteres');return;}
  const {data,error}=await sb.auth.signUp({email,password,options:{data:{nombre},emailRedirectTo:URL_APP}});
  if(error){errLogin(traducirAuth(error));return;}
  if(!data.session) pantallaLogin('aviso','Te mandamos un correo a '+email+'. Abrí el enlace para confirmar la cuenta y después iniciá sesión.');
}
async function recuperarClave(){
  const email=document.getElementById('ol-email').value.trim();
  if(!email){errLogin('Escribí tu correo');return;}
  const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:URL_APP});
  if(error){errLogin(traducirAuth(error));return;}
  pantallaLogin('aviso','Si el correo tiene cuenta, te llega un enlace para elegir una contraseña nueva.');
}
let recuperando=false;
async function guardarClaveNueva(){
  const password=document.getElementById('nc-pass').value;
  if(password.length<8){errLogin('Mínimo 8 caracteres');return;}
  const {error}=await sb.auth.updateUser({password});
  if(error){errLogin(traducirAuth(error));return;}
  recuperando=false; toast('✅ Contraseña actualizada');
  const {data:{session}}=await sb.auth.getSession(); if(session) arrancar(session);
}
async function doLogout(){
  try{await sb.auth.signOut();}catch(e){}
  location.href=URL_APP;
}

let arrancado=false;
async function arrancar(session){
  if(arrancado||recuperando) return; arrancado=true;
  myId=session.user.id; miEmail=session.user.email||''; miNombre=session.user.user_metadata?.nombre||'';
  pantallaLogin('cargando');
  try{
    await cargarTodo();
    if(perfiles[myId]) miNombre=perfiles[myId].nombre||miNombre;
    suscribir();
    decidirAcceso();
  }catch(e){
    console.error(e); arrancado=false;
    pantallaLogin('error',/relation|does not exist|schema cache/i.test(e.message||'')
      ?'La base todavía no tiene las tablas. Hay que correr las migraciones en Supabase (ver README).'
      :'No se pudo leer la base del equipo. '+(e.message||''));
  }
}
function decidirAcceso(){
  const r=perfiles[myId]?.rol;
  if(!r||r==='pendiente'){currentUser=null; pantallaLogin('pendiente'); return;}
  const nuevo={id:myId,nombre:perfiles[myId].nombre||miNombre||miEmail,rol:r};
  const cambio=!currentUser||currentUser.rol!==nuevo.rol;
  currentUser=nuevo;
  if(cambio) entrarApp(nuevo); else {recalcular(); pintarHeader(); marcarSolicitudes(); rerenderSinPisar();}
}
// Cuando llega un cambio de otro usuario y esta persona está escribiendo en la pantalla (un precio en Costos,
// una cantidad en Materiales, la búsqueda), no se redibuja para no borrarle lo que escribe: se redibuja al salir del campo.
let rerenderPendiente=false;
function escribiendoEnVista(){
  const a=document.activeElement;
  return !!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.closest('.view.active'));
}
function rerenderSinPisar(){
  if(escribiendoEnVista()){rerenderPendiente=true;return;}
  rerenderPendiente=false; rerender();
}
document.addEventListener('focusout',()=>{if(rerenderPendiente) setTimeout(()=>{if(rerenderPendiente&&!escribiendoEnVista()) rerenderSinPisar();},400);});

function pintarHeader(){
  document.getElementById('header-user-info').textContent=`👤 ${currentUser.nombre} · ${ROLES[rolVisible(myId)]||ROLES[currentUser.rol]||currentUser.rol}`;
  document.getElementById('btn-salir').style.display='';
}
function tabsPermitidas(){return TABS[rol()]||['proyectos'];}
function entrarApp(u){
  currentUser=u; recalcular();
  document.getElementById('screen-login').style.display='none';
  document.getElementById('screen-app').style.display='block';
  pintarHeader();
  const t=tabsPermitidas();
  document.querySelectorAll('.nav-btn').forEach(b=>b.style.display=t.includes(b.dataset.view)?'':'none');
  if(typeof ordenarNav==='function') ordenarNav();
  document.querySelectorAll('.admin-only').forEach(el=>el.style.display=rol()==='admin'?'':'none');
  pintarBurbujaPC();
  document.getElementById('fab-proy').style.display=puedeCrear()?'':'none';
  marcarSolicitudes();
  showView(t.includes(vistaActual)?vistaActual:t[0]);
}
function puedeCrear(){return ['admin','lider','ventas'].includes(rol())||soySupCompany()}
function marcarSolicitudes(){
  const b=document.querySelector('.nav-btn[data-view="usuarios"]'); if(!b) return;
  const n=Object.keys(solicitudes).length;
  b.textContent='👤 Usuarios'+(n?` (${n})`:'');
}

// ════════════════════════════════════════════════
// PLANOS EN EL DEPÓSITO PRIVADO
// ════════════════════════════════════════════════
const MAX_PLANO_MB=50; // límite por archivo del plan gratuito de Supabase (se sube en el plan Pro)
async function subirPlano(id,input){
  const f=input.files[0]; if(!f) return;
  if(f.size>MAX_PLANO_MB*1024*1024){toast(`⚠️ Supera ${MAX_PLANO_MB} MB: subilo a Drive/OneDrive y pegá el enlace abajo`);input.value='';return;}
  toast('⬆️ Subiendo plano…');
  const pid=nuevoId();
  const seguro=f.name.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\w.\-]+/g,'_').slice(-80);
  const ruta=`${id}/${pid}-${seguro}`;
  try{
    chk(await sb.storage.from('planos').upload(ruta,f,{contentType:f.type||'application/octet-stream',upsert:false}));
    const p=limpiar(todos[id]);
    p.planos=(p.planos||[]); p.planos.push({id:pid,archivo:ruta,url:'',nombre:f.name,fecha:hoyISO(),autorId:myId,ts:Date.now()});
    const nota=document.getElementById('det-notaarq'); if(nota) p.notaArq=nota.value.trim();
    if(await guardarProyecto(p)){toast('✅ Plano subido'); verDetalle(id);}
  }catch(e){toast(msgError(e));}
  input.value='';
}
async function abrirPlano(ev,ruta){
  ev.preventDefault();
  const w=window.open('','_blank'); // se abre ya para que el celular no lo bloquee
  const {data,error}=await sb.storage.from('planos').createSignedUrl(ruta,600);
  if(error||!data){if(w)w.close();toast('⚠️ No se pudo abrir el plano');return;}
  if(w) w.location=data.signedUrl; else location.href=data.signedUrl;
}

// ════════════════════════════════════════════════
// USUARIOS Y ROLES (solo administrador)
// ════════════════════════════════════════════════
function selectRol(id,actual){
  return `<select id="${id}" style="padding:7px;border:1.5px solid var(--borde);border-radius:8px;font-size:12px">
    ${['ventas','lider_ventas','arquitectura','lider','supervisor','supervisor_company','carp_aluminio',...(actual==='carp_madera'?['carp_madera']:[]),'tecnico_aires','panol','administracion','admin','lectura'].map(r=>`<option value="${r}" ${r===actual?'selected':''}>${ROLES[r]}</option>`).join('')}</select>`;
}
function renderUsuarios(){
  const lista=document.getElementById('lista-usuarios');
  const pend=Object.entries(solicitudes);
  const miembros=Object.entries(roles).sort((a,b)=>(a[1].nombre||'').localeCompare(b[1].nombre||''));
  lista.innerHTML=`
    <details class="card ayuda-pleg" style="border-left:5px solid var(--azul)">
      <summary class="card-title">ℹ️ Cómo sumar a una persona</summary>
      <div style="font-size:13px;color:var(--gris);line-height:1.5;margin-top:6px">
        1️⃣ Pasale el enlace de la app: <b>${esc(URL_APP)}</b><br>
        2️⃣ Toca <b>Crear cuenta</b>, pone su nombre, correo y contraseña, y confirma el correo.<br>
        3️⃣ Aparece abajo: elegí su rol y tocá <b>Aprobar</b>.
      </div>
    </details>
    <div class="sec-title">Esperando rol (${pend.length})</div>
    ${pend.length?`<div class="card">${pend.map(([id,s],i)=>`<div class="persona-item">
      <div class="avatar">${esc(s.nombre||'?').charAt(0).toUpperCase()}</div>
      <div class="persona-info"><div class="persona-nombre">${esc(s.nombre||nombreDe(id))}</div>
        <div class="persona-rol">${esc(s.email)} · se registró el ${esc(fechaCorta(s.fecha))}</div>
        <div style="display:flex;gap:6px;margin-top:6px">${selectRol('sol-rol-'+i,'supervisor')}
        <button class="btn btn-verde btn-sm" onclick="aprobar('${esc(id)}','sol-rol-${i}')">Aprobar</button></div></div></div>`).join('')}</div>`
      :'<div class="card" style="font-size:13px;color:var(--gris-m)">No hay cuentas esperando rol</div>'}
    <div class="sec-title">Equipo con acceso (${miembros.length})</div>
    <div class="card">
      ${miembros.map(([id,r],i)=>id===myId?`<div class="persona-item"><div class="avatar" style="background:var(--morado)">${esc(nombreDe(id)).charAt(0).toUpperCase()}</div>
        <div class="persona-info"><div class="persona-nombre" id="pn-${esc(id)}">${esc(nombreDe(id))} (vos) ${btnNombre(id)}</div><div class="persona-rol">${ROLES[rolVisible(id)]} · ${esc(perfiles[id]?.email)}</div>
          <div style="margin-top:6px">${selectEmpresa(id)}</div></div></div>`
      :`<div class="persona-item">
        <div class="avatar" style="background:${r.rol==='admin'?'var(--morado)':'var(--nar)'}">${esc(nombreDe(id)).charAt(0).toUpperCase()}</div>
        <div class="persona-info"><div class="persona-nombre" id="pn-${esc(id)}">${esc(nombreDe(id))} ${btnNombre(id)}</div><div class="persona-rol">${esc(perfiles[id]?.email)}</div>
          <div style="margin-top:6px">${selectEmpresa(id)}</div>
          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">${selectRol('mr-rol-'+i,rolVisible(id))}
          <button class="btn btn-sec btn-sm" onclick="cambiarRol('${esc(id)}','mr-rol-${i}')">Guardar</button>
          <button class="btn btn-rojo btn-sm" onclick="quitarAcceso('${esc(id)}')">Quitar</button></div>
          ${pedidosDeVendedor(id).length?`<div style="margin-top:6px"><button class="btn btn-sec btn-sm" onclick="abrirPasarPedidos('${esc(id)}')">↪️ Pasar sus ${pedidosDeVendedor(id).length} pedido${pedidosDeVendedor(id).length>1?'s':''} a otro vendedor</button>
            <div id="pp-${esc(id)}"></div></div>`:''}</div></div>`).join('')}
    </div>`;
  // si llega una recarga mientras se edita, se vuelve a abrir lo que estaba abierto
  if(uEdit.nombre&&perfiles[uEdit.nombre.uid]){const v=uEdit.nombre.valor;editarNombre(uEdit.nombre.uid);document.getElementById('pn-in-'+uEdit.nombre.uid).value=v;}
  if(uEdit.pasar&&perfiles[uEdit.pasar.uid]&&pedidosDeVendedor(uEdit.pasar.uid).length){const v=uEdit.pasar.valor;abrirPasarPedidos(uEdit.pasar.uid);const se=document.getElementById('pp-sel-'+uEdit.pasar.uid);if(se)se.value=v;}
}
const uEdit={nombre:null,pasar:null};

// Empresa de cada persona: se usa como empresa sugerida en sus notas de pedido
function selectEmpresa(uid){
  const a=perfiles[uid]?.empresa||'';
  return `<select onchange="ponerEmpresa('${esc(uid)}',this.value)" style="padding:7px;border:1.5px solid var(--borde);border-radius:8px;font-size:12px">
    <option value="">🏢 Sin empresa</option>${NotaPedido.EMPRESAS.map(x=>`<option ${x===a?'selected':''}>${esc(x)}</option>`).join('')}</select>`;
}
async function ponerEmpresa(uid,v){
  try{
    const {data,error}=await sb.from('perfiles').update({empresa:v||null}).eq('id',uid).select('id');
    if(error) throw error; if(!data||!data.length) throw {code:'42501',message:'permission'};
    perfiles[uid].empresa=v; toast('✅ '+nombreDe(uid)+': '+(v||'sin empresa'));
  }catch(e){toast(/column|schema cache/i.test(e.message||'')?'⚠️ Falta correr la migración 0011 en Supabase':msgError(e)); renderUsuarios();}
}
async function ponerRol(uid,rv){
  // Supervisor Company = rol supervisor + marca company (migración 0019)
  const comp=rv==='supervisor_company', r=comp?'supervisor':rv;
  const cambios={rol:r}; if(comp||perfiles[uid]?.company) cambios.company=comp;
  const {data,error}=await sb.from('perfiles').update(cambios).eq('id',uid).select('id');
  if(error){if(/company/.test(error.message||'')) throw {message:'Para el rol Supervisor Company falta correr la migración 0019 en Supabase'};
    if(r==='lider_ventas'&&/enum|rol_app|invalid input/i.test(error.message||'')) throw {message:'Para el rol Líder de ventas falta correr la migración 0024 en Supabase'};
    if(['panol','administracion'].includes(r)&&/enum|rol_app|invalid input/i.test(error.message||'')) throw {message:'Para este rol falta correr la migración 0064 (Compras) en Supabase'}; throw error;}
  if(!data||!data.length) throw {code:'42501',message:'permission'};
  perfiles[uid].rol=r; perfiles[uid].company=comp;
  if(r==='pendiente'){delete roles[uid]; solicitudes[uid]={nombre:perfiles[uid].nombre,fecha:fechaDe(perfiles[uid].creado_en),email:perfiles[uid].email};}
  else {delete solicitudes[uid]; roles[uid]={rol:r,nombre:perfiles[uid].nombre||perfiles[uid].email};}
}
async function aprobar(uid,selId){
  const r=document.getElementById(selId).value;
  try{await ponerRol(uid,r); toast('✅ '+nombreDe(uid)+' ahora es '+ROLES[r]); marcarSolicitudes(); renderUsuarios();}
  catch(e){toast(msgError(e));}
}
// Proyectos activos a cargo de una persona (como supervisor)
function proyectosACargo(uid){
  return Object.values(todos).filter(p=>p.supId===uid&&etapaDe(p)==='ejecucion'&&p.estado!=='finalizado');
}
async function cambiarRol(uid,selId){
  const r=document.getElementById(selId).value;
  const antes=rolVisible(uid);
  if(r===antes){toast('Ya tiene ese rol');return;}
  if(!['supervisor','supervisor_company','lider','admin'].includes(r)){
    if(!await pedirReasignacion(uid,`Como ${ROLES[r]} ya no va a ver esos proyectos.`)) return;
  }
  try{await ponerRol(uid,r); toast('✅ Rol actualizado: '+ROLES[r]); renderUsuarios();}catch(e){toast(msgError(e));}
}
async function quitarAcceso(uid){
  const ped=pedidosDeVendedor(uid).length;
  if(!await confirmar('¿Quitarle el acceso a '+nombreDe(uid)+'? Su cuenta queda sin rol y no ve nada. Para borrarla del todo, eliminala en Supabase → Authentication.'
    +(ped?` Tiene ${ped} pedido${ped>1?'s':''} sin terminar: antes conviene pasarlos a otro vendedor con "↪️ Pasar sus pedidos".`:''))) return;
  if(!await pedirReasignacion(uid,'Sin acceso no va a poder actualizarlos.')) return;
  try{await ponerRol(uid,'pendiente'); toast('Acceso quitado'); marcarSolicitudes(); renderUsuarios();}catch(e){toast(msgError(e));}
}

// ── Nombre de una persona (lo cambia el administrador) ──
function btnNombre(uid){return `<button class="btn btn-sec btn-sm" style="padding:2px 8px;font-size:11px;margin-left:4px" onclick="editarNombre('${esc(uid)}')">✏️ Nombre</button>`;}
function editarNombre(uid){
  const el=document.getElementById('pn-'+uid); if(!el) return;
  el.innerHTML=`<div style="display:flex;gap:6px;flex-wrap:wrap"><input id="pn-in-${esc(uid)}" value="${esc(perfiles[uid]?.nombre||'')}" maxlength="80" placeholder="Nombre y apellido" style="flex:1;min-width:140px;padding:7px;border:1.5px solid var(--borde);border-radius:8px;font-size:13px">
    <button class="btn btn-verde btn-sm" onclick="guardarNombre('${esc(uid)}')">Guardar</button><button class="btn btn-sec btn-sm" onclick="uEdit.nombre=null;renderUsuarios()">Cancelar</button></div>
    <div style="font-size:11px;font-weight:400;color:var(--gris-m);margin-top:4px">El nombre nuevo aparece también en todo lo que ya cargó esta cuenta. Si es otra persona que usa el mismo correo, conviene una cuenta nueva y pasarle los pedidos.</div>`;
  const inp=document.getElementById('pn-in-'+uid);
  uEdit.nombre={uid,valor:inp.value}; inp.oninput=()=>uEdit.nombre.valor=inp.value; inp.focus();
}
async function guardarNombre(uid){
  const n=document.getElementById('pn-in-'+uid).value.replace(/\s+/g,' ').trim();
  if(n.length<2){toast('⚠️ Escribí el nombre y apellido');return;}
  if(n===perfiles[uid]?.nombre){uEdit.nombre=null;renderUsuarios();return;}
  try{
    const {data,error}=await sb.from('perfiles').update({nombre:n}).eq('id',uid).select('id');
    if(error) throw error; if(!data||!data.length) throw {code:'42501',message:'permission'};
    // los proyectos guardan el nombre del vendedor como texto: se actualiza en los suyos
    const suyos=Object.values(todos).filter(p=>p.vendId===uid).map(p=>p.id);
    for(let i=0;i<suyos.length;i+=100) chk(await sb.from('proyectos').update({vendedor:n}).in('id',suyos.slice(i,i+100)));
    perfiles[uid].nombre=n; if(roles[uid]) roles[uid].nombre=n;
    if(uid===myId){miNombre=n; currentUser.nombre=n; pintarHeader();}
    uEdit.nombre=null; toast('✅ Nombre actualizado: '+n); programarRecarga(300); renderUsuarios();
  }catch(e){toast(msgError(e));}
}
// ── Pasar los pedidos de un vendedor a otro (por ejemplo, cuando alguien se va) ──
function pedidosDeVendedor(uid){
  return Object.values(todos).filter(p=>(p.vendId===uid||p.creadoPorId===uid)&&p.estado!=='finalizado');
}
function abrirPasarPedidos(uid){
  const box=document.getElementById('pp-'+uid); if(!box) return;
  const otros=Object.entries(perfiles).filter(([id,x])=>id!==uid&&(x.rol==='ventas'||x.rol==='admin')).sort((a,b)=>(a[1].nombre||'').localeCompare(b[1].nombre||''));
  if(!otros.length){toast('⚠️ No hay otro vendedor con acceso. Primero creale la cuenta al nuevo y dale el rol Ventas');return;}
  const ls=pedidosDeVendedor(uid);
  uEdit.pasar={uid,valor:''};
  box.innerHTML=`<div class="card" style="margin-top:6px;padding:10px">
    <div style="font-size:12px;margin-bottom:6px">Pedidos sin terminar de <b>${esc(nombreDe(uid))}</b>:</div>
    ${ls.map(p=>`<div class="drow"><span class="lbl">${esc(p.nombre)}</span><span class="val">${ETAPA[etapaDe(p)]?.label||''}</span></div>`).join('')}
    <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><select id="pp-sel-${esc(uid)}" onchange="uEdit.pasar.valor=this.value" style="flex:1;padding:7px;border:1.5px solid var(--borde);border-radius:8px;font-size:12px">
      <option value="">¿A quién se los pasás?</option>${otros.map(([id,x])=>`<option value="${esc(id)}">${esc(x.nombre||x.email)} · ${ROLES[x.rol]}</option>`).join('')}</select>
      <button class="btn btn-verde btn-sm" onclick="pasarPedidos('${esc(uid)}')">Pasar</button></div>
    <button class="btn btn-sec btn-sm" style="margin-top:6px" onclick="uEdit.pasar=null;renderUsuarios()">Cancelar</button>
    <div style="font-size:11px;color:var(--gris-m);margin-top:4px">El nuevo vendedor los ve, los edita y responde sus consultas. En el recorrido de cada proyecto queda anotado el cambio.</div></div>`;
}
async function pasarPedidos(uid){
  const a=document.getElementById('pp-sel-'+uid).value;
  if(!a){toast('⚠️ Elegí a quién pasárselos');return;}
  const de=nombreDe(uid), para=nombreDe(a), ls=pedidosDeVendedor(uid);
  uEdit.pasar=null;
  if(!await confirmar(`¿Pasar ${ls.length} pedido${ls.length>1?'s':''} de ${de} a ${para}?`)) return;
  let ok=0;
  try{
    for(const p of ls){
      chk(await sb.from('proyectos').update({vendedor_id:a,vendedor:para,creado_por:a}).eq('id',p.id));
      chk(await sb.from('recorrido').insert({proyecto_id:p.id,a_etapa:etapaDe(p),detalle:`${currentUser.nombre}: pedido pasado de ${de} a ${para}`}));
      ok++;
    }
    toast(`✅ ${ok} pedido${ok>1?'s':''} pasado${ok>1?'s':''} a ${para}`);
  }catch(e){toast(msgError(e)+(ok?` (se pasaron ${ok})`:''));}
  await cargarTodo(); decidirAcceso(); renderUsuarios();
}

// ════════════════════════════════════════════════
// IMPORTAR EL RESPALDO DE LA APP ANTERIOR (artefacto)
// ════════════════════════════════════════════════
function buscarPerfilPorNombre(n){
  const k=String(n||'').trim().toLowerCase(); if(!k) return null;
  const e=Object.entries(perfiles).find(([,x])=>x.rol!=='pendiente'&&(x.nombre||'').trim().toLowerCase()===k);
  return e?e[0]:null;
}
async function cargarDatos(d){
  if(rol()!=='admin'){toast('⚠️ Solo el administrador importa respaldos');return;}
  const ya=new Set(Object.values(todos).map(p=>(p.nombre+'|'+p.cli).toLowerCase()));
  const mapa={}; let n=0, salt=0, sinSup=[];
  for(const v of d.proyectos||[]){
    const clave=(String(v.nombre||'')+'|'+String(v.cli||'')).toLowerCase();
    if(ya.has(clave)){salt++; continue;}
    const id=nuevoId(); mapa[String(v.id)]=id;
    const supId=v.sup?buscarPerfilPorNombre(v.sup):null; if(v.sup&&!supId) sinSup.push(v.sup);
    const tsDe=f=>f?new Date(String(f).length===10?f+'T12:00:00':f).getTime():Date.now();
    const p={id,nombre:v.nombre||'Sin nombre',cli:v.cli||'Sin cliente',tipo:v.tipo||'',etapa:v.etapa||'ejecucion',
      estado:v.estado||'presupuesto',avance:v.avance||0,val:v.val??'',creadoTs:Number(v.creadoTs)||tsDe(v.creadoEn),
      vendId:buscarPerfilPorNombre(v.vend),vend:v.vend||'',supId,inicio:v.inicio||'',entrega:v.entrega||'',
      pers:v.pers||0,dep:v.dep||'',pri:v.pri||'normal',obs:v.obs||'',ficha:v.ficha||null,notaArq:v.notaArq||'',
      verifArq:v.verifArq||null,stockVerif:v.stockVerif||null,presup:v.presup||null,
      historial:(v.historial||[]).map(h=>({id:nuevoId(),ts:tsDe(h.fecha),avance:h.avance||0,est:h.est||'en-curso',
        texto:(h.texto||'')+(h.autor?' ('+h.autor+')':'')})),
      costos:(v.costos||[]).filter(c=>Number(c.importe)>0).map(c=>({id:nuevoId(),rubro:c.rubro,importe:c.importe,
        desc:(c.desc||'Gasto')+(c.autor?' ('+c.autor+')':''),fecha:c.fecha||hoyISO(),ts:tsDe(c.fecha)})),
      planos:(v.planos||[]).filter(x=>/^https:\/\//i.test(x.url||'')&&x.enlace).map(x=>({id:nuevoId(),nombre:x.nombre,url:x.url})),
      flujo:(v.flujo||[]).filter(x=>ETAPA[x.a]).map(x=>({fecha:x.fecha,a:x.a,autor:(x.autor||'')+' (importado)'})),
      consultas:(v.consultas||[]).filter(c=>AREAS[c.para]).map(c=>({id:nuevoId(),texto:(c.deNombre?c.deNombre+': ':'')+c.texto,
        para:c.para,ts:c.ts||Date.now(),incidencia:!!c.incidencia,respuesta:c.respuesta?(c.respuesta+(c.respNombre?' ('+c.respNombre+')':'')):'',
        respTs:c.respTs,respId:null})),
      incidencias:(v.incidencias||[]).filter(x=>AREAS[x.origen]).map(x=>({id:nuevoId(),tipo:x.tipo||'Otro',origen:x.origen,
        desc:(x.desc||'')+(x.autor?' ('+x.autor+')':''),frena:!!x.frena,ts:x.ts||tsDe(x.fecha)})),
      faltantes:(v.faltantes||[]).map(f=>({id:nuevoId(),mat:f.mat||'Material',cant:f.cant||'',para:f.para||'',frena:!!f.frena,
        ts:f.ts||Date.now(),resuelto:!!f.resuelto,resTs:f.resTs}))};
    if(!p.flujo.length) p.flujo.push({fecha:hoyISO(),a:p.etapa,autor:'Importado de la app anterior'});
    try{await guardarProyectoOError(p); n++;}catch(e){/* ya se avisó */}
  }
  const conv=(arr,f)=>(arr||[]).map(x=>{const y=f(x); y.id=nuevoId(); if(y.proyId!=null) y.proyId=mapa[String(y.proyId)]||null; return y;});
  if(n&&Array.isArray(d.personal)) personal=personal.concat(conv(d.personal,x=>({nom:x.nom||x.nombre||'',rol:x.rol||'',tel:x.tel||''})));
  if(n&&Array.isArray(d.contenedores)) contenedores=contenedores.concat(conv(d.contenedores,x=>({cod:x.cod||'',tipo:x.tipo||'',estado:x.estado||'',proyId:x.proyId,obs:x.obs||''})));
  if(n&&Array.isArray(d.materiales)) materiales=materiales.concat(conv(d.materiales,x=>({nom:x.nom||'',cant:x.cant||'',est:['pendiente','comprado','transito'].includes(x.est)?x.est:'pendiente',proyId:x.proyId})));
  await save();
  refrescar();
  const extra=sinSup.length?` · ${[...new Set(sinSup)].length} supervisor(es) sin cuenta con el mismo nombre: quedaron sin asignar`:'';
  toast(`✅ ${n} proyectos importados${salt?` · ${salt} ya existían`:''}${extra}`);
}
function importBackup(ev){
  const f=ev.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=async()=>{
    try{
      const d=JSON.parse(r.result); if(!Array.isArray(d.proyectos)) throw 0;
      if(!await confirmar(`Se van a agregar ${d.proyectos.length} proyectos del respaldo (los que ya existen con el mismo nombre y cliente se saltean). Los supervisores se asignan buscando una cuenta con el mismo nombre. ¿Continuar?`)){ev.target.value='';return;}
      toast('⏳ Importando…'); await cargarDatos(d);
    }catch(e){toast('⚠️ Archivo de respaldo inválido')}
    ev.target.value='';
  };
  r.readAsText(f);
}

// ════════════════════════════════════════════════
// ARRANQUE
// ════════════════════════════════════════════════
async function iniciarNube(){
  if(!window.supabase||!window.SUPABASE_URL){pantallaLogin('error','Falta la configuración de Supabase (config.js).');return;}
  pantallaLogin('cargando');
  sb.auth.onAuthStateChange((ev,session)=>{
    if(ev==='PASSWORD_RECOVERY'){recuperando=true; pantallaLogin('nueva-clave'); return;}
    if(ev==='SIGNED_IN'&&session&&!recuperando) setTimeout(()=>arrancar(session),0);
    if(ev==='SIGNED_OUT'){arrancado=false; myId=null; currentUser=null; pantallaLogin('login');}
  });
  const {data:{session}}=await sb.auth.getSession();
  if(session){ if(!recuperando) arrancar(session); }
  else if(!recuperando) pantallaLogin('login');
}

// ════════════════════════════════════════════════
// NAV
// ════════════════════════════════════════════════
const RENDERS={
  dashboard:()=>renderDash(), proyectos:()=>renderProyectos(), kanban:()=>renderKanban(),
  alertas:()=>renderAlertas(), personal:()=>renderPersonal(), contenedores:()=>{updContSel();renderContenedores()},
  materiales:()=>renderMaterialesTab(), pedidos:()=>{pintarBurbujaPC();renderPedidosCarp()}, stock:()=>renderStockTaller(), compras:()=>renderCompras(), usuarios:()=>renderUsuarios(), reportes:()=>renderReportes(), sugerencias:()=>renderSugerencias(), recursos:()=>renderRecursos(), crm:()=>renderCRM(), aprobar:()=>renderAprobar()
};
function showView(name){
  const t=tabsPermitidas();
  if(!t.includes(name)) name=t[0];
  vistaActual=name;
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  document.getElementById('view-'+name).classList.add('active');
  RENDERS[name]?.();
}
function refrescar(){showView(vistaActual)}
function rerender(){if(currentUser) RENDERS[vistaActual]?.();}

// ════════════════════════════════════════════════
// HELPERS DE AVANCE Y COSTOS
// ════════════════════════════════════════════════
const EC={
  'presupuesto':{label:'💬 Presupuesto',cls:'b-gris'},
  'en-curso':   {label:'🔨 En curso',   cls:'b-nar'},
  'finalizado': {label:'✅ Finalizado', cls:'b-verde'},
  'pausado':    {label:'⏸️ Pausado',    cls:'b-amar'},
};
const PC={'normal':'','alta':'🔴 Alta','urgente':'🚨 Urgente','baja':'🟢 Baja'};
function badgeEstado(p){
  const e=etapaDe(p);
  if(e!=='ejecucion'){const x=ETAPA[e];return `<span class="badge ${x.cls}">${x.label}</span>`+(e==='ventas'&&typeof aprBadge==='function'?aprBadge(p):'');}
  const ec=EC[p.estado]||EC['presupuesto'];return `<span class="badge ${ec.cls}">${ec.label}</span>`;
}
function diasRestantes(entrega){
  if(!entrega) return null;
  const hoy=new Date(); hoy.setHours(0,0,0,0);
  const ent=new Date(entrega+'T00:00:00');
  return Math.round((ent-hoy)/(1000*60*60*24));
}
function calcAvanceEsperado(p){
  if(!p.inicio||!p.entrega) return 0;
  const ini=new Date(p.inicio+'T00:00:00'), ent=new Date(p.entrega+'T00:00:00');
  const hoy=new Date(); hoy.setHours(0,0,0,0);
  const total=(ent-ini)/(1000*60*60*24), trans=(hoy-ini)/(1000*60*60*24);
  if(total<=0) return 100;
  return Math.min(100,Math.max(0,Math.round((trans/total)*100)));
}
function costoInfo(p){
  // la plata (presupuesto de obra y gastos reales) la ve solo el administrador
  const soloAdmin=!esAdmin();
  // presupuesto: en las notas de pedido sale solo del costeo (nota × lista de costos); en las fichas viejas, el cargado a mano
  const cn=!soloAdmin&&typeof costoNota==='function'?costoNota(p):null;
  const pres=soloAdmin?{}:cn?cn.por:(p.presup||{}), por={};
  let presTot=0, realTot=0;
  for(const k in RUBROS){por[k]={pres:Number(pres[k])||0,real:0};presTot+=por[k].pres;}
  (soloAdmin?[]:(p.costos||[])).forEach(c=>{const k=por[c.rubro]?c.rubro:'otr';por[k].real+=Number(c.importe)||0;realTot+=Number(c.importe)||0;});
  const av=p.avance||0;
  const idx=(presTot>0&&av>0)?realTot/(presTot*av/100):null; // >1 = se gasta más rápido de lo que se avanza
  const proy=(av>0)?realTot/(av/100):null;                     // costo proyectado al cierre
  return {por,presTot,realTot,idx,proy};
}
function costoDesviado(p){
  const c=costoInfo(p);
  if(!c.presTot) return false;
  return c.realTot>c.presTot*1.05 || ((p.avance||0)>=10 && c.idx!==null && c.idx>1.10);
}
function esDesviado(p){
  if(etapaDe(p)!=='ejecucion') return false;
  if(p.estado==='finalizado'||p.estado==='presupuesto') return costoDesviado(p);
  if(costoDesviado(p)) return true;
  const dr=diasRestantes(p.entrega);
  if(dr===null) return false;
  return dr<0||(calcAvanceEsperado(p)-(p.avance||0)>25);
}
function progColor(av,esp){if(av>=esp)return 'prog-verde';if(esp-av>25)return 'prog-rojo';return 'prog-amar';}
function pct(n){return (n>0?'+':'')+Math.round(n)+'%'}

// Nombre corto (UX 10/12): el nombre sugerido es "Producto — Cliente". En tarjetas y listas va el cliente
// como título y el producto abajo, para no repetir el mismo dato dos o tres veces.
function partesProy(p){
  const nom=(p.nombre||'').trim(), cli=(p.cli||'').trim();
  if(cli&&cli!=='Sin nombre'&&cli!=='Sin cliente'&&nom.toLowerCase().includes(cli.toLowerCase())){
    const i=nom.toLowerCase().lastIndexOf(cli.toLowerCase());
    const prod=(nom.slice(0,i)+nom.slice(i+cli.length)).replace(/^\s*[—–-]\s*|\s*[—–-]\s*$/g,'').trim();
    return {tit:cli,prod};
  }
  return {tit:nom||cli,prod:''};
}
const titProy=p=>partesProy(p).tit;
const fechaCorta=iso=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso||''));return m?`${m[3]}/${m[2]}/${m[1]}`:String(iso||'');};
const prodProy=p=>partesProy(p).prod;
// Tarjeta de proyecto (orden 16/12): arriba cliente + estado; una línea de datos en texto gris (sin pastillas);
// pastillas de color solo para lo que pide atención; y la plata (si la ve) en un pie fijo con Venta · Costo · Margen.
function proyCard(p,enGrupo){
  const av=p.avance||0, dr=diasRestantes(p.entrega), desv=esDesviado(p), esperado=calcAvanceEsperado(p);
  const e=etapaDe(p);
  let cardCls='proy-card';
  if(e!=='ejecucion') cardCls+=' previo';
  else if(p.estado==='finalizado') cardCls+=' ok';
  else if(desv) cardCls+=' desviado';
  else if(p.estado==='pausado') cardCls+=' pausado';
  let drLabel='';
  if(dr!==null&&p.estado!=='finalizado'&&e==='ejecucion'){
    if(dr<0) drLabel=`<span class="badge b-rojo">⚠️ ${Math.abs(dr)}d vencido</span>`;
    else if(dr<=3) drLabel=`<span class="badge b-rojo">🔥 ${dr}d restantes</span>`;
    else if(dr<=7) drLabel=`<span class="badge b-amar">⏰ ${dr}d restantes</span>`;
  }
  const sup=supNombre(p), n=unidadesDe(p), prod=prodProy(p);
  const tipoRep=p.tipo&&n<=1&&prod.toLowerCase().includes(String(p.tipo).toLowerCase());
  const dep=(p.dep||'').split('—')[0].trim(), nPl=(p.planos||[]).length;
  // línea de datos: texto corrido, se corta con · y baja de renglón si no entra
  const info=[
    p.num?`#${esc(p.num)}`:'',
    p.tipo&&!tipoRep?`📦 ${esc(p.tipo)}${n>1?' × '+n:''}`:'',
    p.emp?`🏢 ${esc(p.emp)}`:'',
    sup?`👷 ${esc(sup)}`:'',
    ocupaPosicion(p)?`📍 ${esc(p.pos)}`:dep&&e==='ejecucion'?`📍 ${esc(dep)}`:'',
    e==='ejecucion'&&p.pers?`👥 ${p.pers} persona${p.pers>1?'s':''}`:'',
    nPl?`📐 ${nPl} plano${nPl>1?'s':''}`:'',
    e==='ejecucion'&&dr!==null&&p.estado!=='finalizado'&&dr>7?`📅 entrega en ${dr}d`:'',
  ].filter(Boolean).map(x=>`<span>${x}</span>`).join('');
  const cn=typeof costoNota==='function'?costoNota(p):null, falta=cn&&cn.total?cn.sinPrecio.length:0;
  const alertas=[
    drLabel,
    desv?`<span class="badge b-rojo">⚠️ ${costoDesviado(p)?'Desvío de costo':'Desviado'}</span>`:'',
    p.pri&&p.pri!=='normal'?`<span class="badge b-rojo">${PC[p.pri]}</span>`:'',
  ].join('');
  // pie de plata: venta (admin y ventas), costo y margen (solo admin)
  const val=p.val&&veoPrecio()?Number(p.val):0, costo=cn&&cn.total?cn.total:0;
  const m=val&&costo&&!falta?(val-costo)/val*100:null;
  const pie=val||costo?`<div class="pc-fill"></div><div class="pc-plata">
      ${val?`<div><small>Venta</small><b>${usd(val)}</b></div>`:''}
      ${costo?`<div><small>🔒 Costo</small><b>${usd(costo)}</b>${falta?`<em title="Ítems de la nota sin precio en la lista de costos">falta${falta>1?'n':''} ${falta} precio${falta>1?'s':''}</em>`:''}</div>`:''}
      ${costo&&val?`<div><small>Margen</small><b class="${m==null?'':m<0?'m-neg':'m-pos'}">${m==null?'—':m.toFixed(0)+'%'}</b></div>`:''}
    </div>`:'';
  return `<div class="${cardCls}" onclick="verDetalle('${esc(p.id)}')">
    <div class="pc-top">
      <div class="pc-tit">
        <div class="proy-nombre">${esc(titProy(p))}</div>
        ${prod?`<div class="proy-cliente">${esc(prod)}</div>`:''}
      </div>
      ${(()=>{const b=esBorrador(p)?'<span class="badge b-amar">📝 Borrador</span>':enGrupo?(e==='ventas'&&typeof aprBadge==='function'?aprBadge(p):'')+(e==='ejecucion'&&p.estado==='pausado'?badgeEstado(p):''):badgeEstado(p);return b?`<div class="pc-estado">${b}</div>`:'';})()}
    </div>
    ${info?`<div class="pc-info">${info}</div>`:''}
    ${e==='ejecucion'&&p.estado!=='finalizado'?`<div class="pc-avance">
      <div class="pc-av-txt"><span>Avance <b>${av}%</b></span><span>esperado ${esperado}%</span></div>
      <div class="prog-bar"><div class="prog-fill ${progColor(av,esperado)}" style="width:${av}%"></div></div>
    </div>`:''}
    ${alertas?`<div class="proy-meta">${alertas}</div>`:''}
    ${pie}
  </div>`;
}
// En "Todos" la lista va agrupada por etapa, en el orden en que avanza un proyecto, y dentro de cada grupo
// primero lo que necesita atención (desviado, vence antes) y después lo más nuevo.
const GRUPOS_PROY=[
  ['ventas','💼 En ventas',p=>etapaDe(p)==='ventas'],
  ['arquitectura','📐 En arquitectura',p=>etapaDe(p)==='arquitectura'],
  ['asignacion','🧭 Por asignar',p=>etapaDe(p)==='asignacion'],
  ['en-curso','🔨 En curso',p=>etapaDe(p)==='ejecucion'&&p.estado!=='finalizado'&&p.estado!=='pausado'],
  ['pausado','⏸️ Pausados',p=>etapaDe(p)==='ejecucion'&&p.estado==='pausado'],
  ['finalizado','✅ Finalizados',p=>etapaDe(p)==='ejecucion'&&p.estado==='finalizado'],
];
function ordenProy(a,b){
  const da=esDesviado(a)?0:1, db=esDesviado(b)?0:1; if(da!==db) return da-db;
  const ra=diasRestantes(a.entrega), rb=diasRestantes(b.entrega);
  if(etapaDe(a)==='ejecucion'&&ra!==rb) return (ra??1e9)-(rb??1e9);
  return (b.creadoTs||0)-(a.creadoTs||0);
}
function listaAgrupada(lista){
  const grupos=GRUPOS_PROY.map(([k,t,f])=>[k,t,lista.filter(f).sort(ordenProy)]).filter(g=>g[2].length);
  if(grupos.length<2) return lista.slice().sort(ordenProy).map(p=>proyCard(p)).join('');
  return grupos.map(([k,t,ps])=>`<div class="proy-grupo"><span>${t}</span><span class="chip-n">${ps.length}</span></div>`+ps.map(p=>proyCard(p,true)).join('')).join('');
}

// ════════════════════════════════════════════════
// DASHBOARD
// ════════════════════════════════════════════════
function pendientesDeMiArea(){
  const r=rol();
  const etapa=cargoComoVentas()?'ventas':r==='arquitectura'?'arquitectura':(r==='lider'||r==='admin')?'asignacion':null;
  if(!etapa) return {etapa:null,items:[]};
  return {etapa,items:proyectos.filter(p=>etapaDe(p)===etapa)};
}
// "Hoy": cada rol ve primero lo que tiene que hacer, con el botón para hacerlo a un toque.
// Los números generales quedan solo para el líder, el administrador y solo lectura.
function bloqueLista(color,titulo,filas){
  return filas.length?`<div class="card hoy-bloque" style="border-left:5px solid var(--${color})">
    <div class="card-title" style="color:var(--${color})">${titulo} (${filas.length})</div>${filas.join('')}</div>`:'';
}
function filaHoy(pid,tit,sub,der){
  return `<div class="fila-click" onclick="verDetalle('${esc(pid)}')">
    <div style="min-width:0"><div class="fh-t">${tit}</div><div class="fh-s">${sub}</div></div>${der||''}</div>`;
}
// ¿El supervisor ya cargó el parte de hoy en este proyecto?
function parteDeHoy(p){const h=hoyISO();return (p.historial||[]).some(u=>u.fecha===h&&(u.autorId?u.autorId===myId:u.autor===currentUser?.nombre));}
function obraHoy(p){
  const av=p.avance||0, esp=calcAvanceEsperado(p), dr=diasRestantes(p.entrega), hoy=parteDeHoy(p), desv=esDesviado(p);
  const fa=(p.faltantes||[]).filter(f=>!f.resuelto).length;
  return `<div class="obra-hoy${desv?' desviado':''}">
    <div onclick="verDetalle('${esc(p.id)}')" style="cursor:pointer">
      <div class="oh-top"><div><div class="proy-nombre">${esc(titProy(p))}</div>${prodProy(p)?`<div class="proy-cliente">${esc(prodProy(p))}</div>`:''}</div>${desv?'<span class="badge b-rojo">⚠️ Atrasado</span>':''}</div>
      <div class="oh-meta">${dr===null?'':dr<0?`⚠️ Entrega vencida hace ${Math.abs(dr)} d`:`📅 Entrega en ${dr} d`}${fa?` · 📦 ${fa} faltante${fa>1?'s':''}`:''}</div>
      <div class="oh-av"><span>Avance <b>${av}%</b></span><span>Debería ir en ${esp}%</span></div>
      <div class="prog-bar" style="height:12px"><div class="prog-fill ${progColor(av,esp)}" style="width:${av}%"></div></div>
    </div>
    <div class="oh-btns">
      ${hoy?`<button class="btn btn-sec" onclick="abrirUpdate('${esc(p.id)}')">✅ Parte de hoy cargado</button>`
        :`<button class="btn btn-verde" onclick="abrirUpdate('${esc(p.id)}')">📝 Cargar parte de hoy</button>`}
      <button class="btn btn-sec oh-chico" onclick="abrirFaltante('${esc(p.id)}')" aria-label="Avisar falta de material">📦 Falta</button>
    </div></div>`;
}
function renderDash(){
  const r=rol(), op=esOp(), ej=proyectos.filter(p=>etapaDe(p)==='ejecucion');
  const enCurso=ej.filter(p=>p.estado==='en-curso');
  const desv=proyectos.filter(esDesviado);
  const pend=pendientesDeMiArea();
  const txtPend={ventas:'💼 Para enviar (falta mandarlos a arquitectura o al líder)',arquitectura:'📐 Esperando plano',asignacion:'🧭 Por asignar supervisor'};
  const bloques=[];
  // obras del supervisor, con el parte del día a un toque
  if(r==='supervisor'){
    const mias=enCurso.filter(p=>p.supId===myId);
    const sinParte=mias.filter(p=>!parteDeHoy(p)).length;
    bloques.push(mias.length?`<div class="sec-title">Tus obras <span class="sec-sub">${sinParte?sinParte+' sin parte de hoy':'partes de hoy al día ✅'}</span></div>${mias.map(obraHoy).join('')}`
      :`<div class="empty"><div class="em">🔨</div><h3>Sin obras en curso</h3><p>Cuando el líder te asigne un proyecto, aparece acá.</p></div>`);
  }
  const btnNueva=`<button class="btn btn-nar hoy-nueva" onclick="showView('proyectos');abrirNuevoProy()">+ Nueva nota de pedido</button>`;
  if(cargoComoVentas()) bloques.push(btnNueva);
  // lo que espera una respuesta mía
  const cp=consultasPendientesParaMi();
  bloques.push(bloqueLista('amarillo','❓ Consultas para responder',cp.map(({p,c})=>{const h=horasDesde(c.ts);
    return filaHoy(p.id,(c.incidencia?'⚠️ ':'')+esc(c.texto.slice(0,60)),esc(titProy(p))+' · de '+esc(c.deNombre),`<span class="sla ${claseSla(h)}">${fmtHoras(h)}</span>`);})));
  if(typeof aprBloqueHoy==='function') bloques.push(aprBloqueHoy());   // aprobación del administrador (0033)
  if(cargoComoVentas()){
    const cam=proyectos.filter(p=>esNota(p)&&notaPendiente(p)&&(p.creadoPorId===myId||p.vendId===myId));
    bloques.push(bloqueLista('rojo','✋ Cambios que el cliente tiene que aprobar',cam.map(p=>filaHoy(p.id,esc(titProy(p)),[prodProy(p),'mandale la nota nueva y marcá que la aprobó'].filter(Boolean).map(esc).join(' · '),'<span class="badge b-rojo">Abrir</span>'))));
  }
  if(op){const fa=faltantesAbiertos();
    bloques.push(bloqueLista('rojo','📦 Faltantes de material',fa.map(({p,f})=>filaHoy(p.id,(f.frena?'🛑 ':'')+esc(f.mat)+(f.cant?' · '+esc(f.cant):''),esc(titProy(p))+' · pidió '+esc(f.autor)+' · para '+esc(fechaCorta(f.para)),`<span class="badge b-rojo">${fmtHoras(horasDesde(f.ts))}</span>`))));}
  if(pend.items.length) bloques.push(bloqueLista('morado',txtPend[pend.etapa],pend.items.map(p=>filaHoy(p.id,esc(titProy(p)),[prodProy(p),p.entrega?'Entrega '+fechaCorta(p.entrega):''].filter(Boolean).map(esc).join(' · '),'<span class="badge b-morado">Abrir</span>'))));
  // pedidos a carpinterías que piden algo de la obra (atrasados, rechazados, listos para retirar)
  if((r==='supervisor'||op)&&typeof pedidosCarp!=='undefined'){
    const pc=pedidosCarp.filter(x=>PC_ABIERTO.includes(x.estado)&&esObraDe(x)).map(x=>({x,a:avisoPedido(x)})).filter(o=>o.a);
    bloques.push(bloqueLista('azul','🪚 Pedidos a carpinterías y aires',pc.map(({x,a})=>filaHoy(x.pid,`${TALLER[x.taller]?.t||''} · N° ${esc(x.num)}`,esc(todos[x.pid]?titProy(todos[x.pid]):x.proy)+' · '+esc(a.t),`<span class="badge ${a.c==='rojo'?'b-rojo':a.c==='amar'?'b-amar':'b-verde'}">${estPC(x).t||''}</span>`))));
  }
  if(op&&desv.length) bloques.push(bloqueLista('rojo','🚨 Obras desviadas',desv.map(p=>filaHoy(p.id,esc(titProy(p)),`Avance ${p.avance||0}% (debería ${calcAvanceEsperado(p)}%) · Sup: ${esc(supNombre(p))||'—'}${costoDesviado(p)?' · costo excedido':''}`,'<span class="badge b-rojo">⚠️ Desviada</span>'))));
  if(op||r==='lectura'){
    const urg=enCurso.filter(p=>diasRestantes(p.entrega)!==null&&diasRestantes(p.entrega)<=7).sort((a,b)=>diasRestantes(a.entrega)-diasRestantes(b.entrega));
    bloques.push(bloqueLista('amarillo','⏰ Entregas de los próximos 7 días',urg.map(p=>{const dr=diasRestantes(p.entrega);
      return filaHoy(p.id,esc(titProy(p)),esc(prodProy(p)),`<span class="badge ${dr<0?'b-rojo':'b-amar'}">${dr<0?'Vencido':dr+'d'}</span>`);})));
  }
  const nAccion=bloques.join('').split('fila-click').length-1;
  const mc=misConsultasEsperando();
  bloques.push(bloqueLista('azul','⏳ Tus consultas esperando respuesta',mc.map(({p,c})=>{const h=horasDesde(c.ts);
    return filaHoy(p.id,esc(c.texto.slice(0,60)),esc(titProy(p))+' · para '+(AREAS[c.para]||esc(c.para)),`<span class="sla ${claseSla(h)}">${fmtHoras(h)}</span>`);})));
  const hayPend=bloques.some(b=>b.includes('hoy-bloque'));
  if(!hayPend&&r!=='supervisor') bloques.push(`<div class="card hoy-ok">✅ <b>Todo al día.</b> No hay nada esperando por vos.</div>`);
  // números generales, solo para quien mira toda la operación
  if(op||r==='lectura'){
    const pers=enCurso.reduce((s,p)=>s+(parseInt(p.pers)||0),0);
    bloques.push(`<div class="stats-4 hoy-stats">
      <div class="stat-box azul" onclick="irFiltro('en-curso')"><div class="stat-num">${enCurso.length}</div><div class="stat-lbl">En curso</div></div>
      <div class="stat-box ${desv.length?'rojo':'verde'}" onclick="irFiltro('desviado')"><div class="stat-num">${desv.length}</div><div class="stat-lbl">Desviados</div></div>
      <div class="stat-box amarillo" onclick="irFiltro('asignacion')"><div class="stat-num">${proyectos.filter(p=>etapaDe(p)==='asignacion').length}</div><div class="stat-lbl">Por asignar</div></div>
      <div class="stat-box"><div class="stat-num">${pers}</div><div class="stat-lbl">Personas en obra</div></div></div>`);
  }
  if((op||r==='lectura')&&typeof bloquePlantaHoy==='function') bloques.push(bloquePlantaHoy());
  if(op&&puedeCrear()) bloques.push(btnNueva.replace('btn-nar hoy-nueva','btn-sec hoy-nueva-sec'));
  if(r!=='supervisor'){
    const mios=(r==='ventas'?proyectos.filter(p=>p.creadoPorId===myId||p.vendId===myId):proyectos).slice(0,3);
    bloques.push(`<div class="sec-title" style="margin-top:4px">${r==='ventas'?'Tus últimos pedidos':'Últimos proyectos'}</div>
      ${mios.length?mios.map(p=>proyCard(p)).join('')+`<button class="btn btn-sec" onclick="showView('proyectos')">Ver todos los proyectos</button>`
        :`<div class="empty"><div class="em">📋</div><h3>Sin proyectos</h3><p>Todavía no hay proyectos cargados</p></div>`}`);
  }
  const n=(currentUser?.nombre||'').split(' ')[0];
  document.getElementById('dash-content').innerHTML=`<div class="hoy-saludo">Hola${n?', '+esc(n):''} 👋<span>${new Date().toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long'})}</span></div>`+bloques.join('');
  if(typeof pintarBadgeHoy==='function') pintarBadgeHoy(nAccion+(r==='supervisor'?enCurso.filter(p=>p.supId===myId&&!parteDeHoy(p)).length:0));
}

// ════════════════════════════════════════════════
// PROYECTOS
// ════════════════════════════════════════════════
// Filtros de Proyectos: cada rol ve solo los que le sirven, con cuántos hay en cada uno
const FILTROS={todos:'Todos',borradores:'📝 Borradores',ventas:'💼 Ventas',arquitectura:'📐 Arquitectura',asignacion:'🧭 Por asignar',
  'en-curso':'🔨 En curso',pausado:'⏸️ Pausados',desviado:'⚠️ Desviados',finalizado:'✅ Finalizados'};
const FILTROS_ROL={ventas:['todos','borradores','ventas','arquitectura','asignacion','en-curso','finalizado'],
  arquitectura:['todos','arquitectura','asignacion','en-curso','finalizado'],
  supervisor:['todos','en-curso','desviado','pausado','finalizado']};
function setFiltro(e){filtroEstado=e;renderProyectos();}
function irFiltro(e){filtroEstado=e;showView('proyectos');}
function pintarChips(base){
  const el=document.getElementById('chips-proy'); if(!el) return;
  const fs=FILTROS_ROL[rol()]||Object.keys(FILTROS);
  const cuenta=k=>{const g=filtroEstado;filtroEstado=k;const n=base.filter(pasaFiltroEstado).length;filtroEstado=g;return n;};
  el.innerHTML=fs.map(k=>{const n=cuenta(k);if(k!=='todos'&&!n&&k!==filtroEstado) return '';
    return `<button class="chip${k===filtroEstado?' active':''}" onclick="setFiltro('${k}')">${FILTROS[k]} <span class="chip-n">${n}</span></button>`;}).join('');
}
let filtroEmpresa='';
function setFiltroEmpresa(v){filtroEmpresa=v;renderProyectos();}
function pasaFiltroEstado(p){
  const f=filtroEstado, e=etapaDe(p);
  if(f==='todos') return true;
  if(f==='desviado') return esDesviado(p);
  if(f==='borradores') return esBorrador(p);
  if(ETAPA[f]&&f!=='ejecucion') return e===f;
  return e==='ejecucion'&&p.estado===f;
}
function selectorEmpresa(){
  const el=document.getElementById('filtro-emp'); if(!el||el.dataset.listo) return;
  el.innerHTML=`<option value="">🏢 Todas las empresas</option>${NotaPedido.EMPRESAS.map(x=>`<option>${esc(x)}</option>`).join('')}<option value="-">Sin empresa cargada</option>`;
  el.dataset.listo='1';
}
function renderProyectos(){
  selectorEmpresa();
  // el filtro de empresa aparece solo si los proyectos que ve esta persona son de más de una empresa
  const emps=new Set(proyectos.map(p=>p.emp||'-'));
  const fe=document.getElementById('filtro-emp'); if(fe) fe.style.display=emps.size>1||filtroEmpresa?'':'none';
  if(!(FILTROS_ROL[rol()]||Object.keys(FILTROS)).includes(filtroEstado)) filtroEstado='todos';
  const q=(document.getElementById('search-p')?.value||'').toLowerCase();
  const base=proyectos.filter(p=>(!q||(p.nombre||'').toLowerCase().includes(q)||(p.cli||'').toLowerCase().includes(q)||(p.num||'').toLowerCase().includes(q))&&(!filtroEmpresa||(filtroEmpresa==='-'?!p.emp:p.emp===filtroEmpresa)));
  pintarChips(base);
  const filtered=base.filter(pasaFiltroEstado);
  document.getElementById('lista-proyectos').innerHTML=filtered.length?(filtroEstado==='todos'?listaAgrupada(filtered):filtered.slice().sort(ordenProy).map(p=>proyCard(p)).join(''))
    :`<div class="empty"><div class="em">🔍</div><h3>Sin resultados</h3><p>No hay proyectos que coincidan</p></div>`;
}
// tipo 'company': solo Supervisores Company (si hay alguno). tipo 'comun': se esconden los Supervisores Company
// (si hay algún otro supervisor). Sin tipo (editar/reasignar): todos.
function opcionesSupervisores(sel,tipo){
  let lista=Object.entries(roles).filter(([id,r])=>r.rol==='supervisor'||r.rol==='lider')
    .sort((a,b)=>(a[1].nombre||'').localeCompare(b[1].nombre||''));
  if(tipo===true) tipo='company';
  if(tipo==='company'&&lista.some(([id])=>esSupCompany(id))) lista=lista.filter(([id])=>esSupCompany(id)||id===sel);
  if(tipo==='comun'&&lista.some(([id,r])=>r.rol==='supervisor'&&!esSupCompany(id))) lista=lista.filter(([id])=>!esSupCompany(id)||id===sel);
  return '<option value="">Sin asignar</option>'+lista.map(([id,r])=>
    `<option value="${esc(id)}" ${id===sel?'selected':''}>${esc(nombreDe(id))}${r.rol==='lider'?' (líder)':esSupCompany(id)?' (Company)':''}</option>`).join('');
}
// Supervisor que ya viene elegido al asignar (pedido de Cristian 10/12: los Company van siempre al Supervisor Company
// y el resto al otro supervisor). Si tenía uno, ese. Si hay un solo supervisor de ese tipo, ese. Si hay varios,
// el del último proyecto del mismo tipo que se asignó. El líder lo puede cambiar igual.
function supervisoresDeTipo(comp){
  return Object.keys(roles).filter(id=>comp?esSupCompany(id):(roles[id].rol==='supervisor'&&!esSupCompany(id)));
}
function supSugerido(p){
  if(p.supId) return p.supId;
  const comp=esCompany(p), cs=supervisoresDeTipo(comp);
  if(cs.length===1) return cs[0];
  if(!cs.length) return '';
  const ult=proyectos.filter(x=>x.id!==p.id&&x.supId&&cs.includes(x.supId)&&esCompany(x)===comp)
    .sort((a,b)=>String(b.inicio||'').localeCompare(String(a.inicio||'')))[0];
  return ult?ult.supId:'';
}
// ── Número de proyecto (migración 0035): texto libre que carga el Supervisor Company en sus proyectos ──
// El líder y el admin también lo pueden corregir. Se guarda aparte (no va en aFila) para no tocar el resto del proyecto.
function puedeEditarNumero(p){return esOp()||(rol()==='supervisor'&&p.supId===myId&&esSupCompany(myId)&&etapaDe(p)==='ejecucion');}
function numeroProyectoHTML(p){
  if(!puedeEditarNumero(p)) return '';
  return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#f3eefc;border-radius:10px;padding:8px 10px;margin-bottom:12px">
    <label for="det-num" style="font-size:13px;font-weight:700">#️⃣ N° de proyecto</label>
    <input id="det-num" type="text" maxlength="60" value="${esc(p.num)}" placeholder="Ej: C-1234" style="flex:1;min-width:110px;width:auto;padding:8px 10px"
      onkeydown="if(event.key==='Enter'){event.preventDefault();guardarNumeroProyecto('${esc(p.id)}')}">
    <button class="btn btn-nar btn-sm" onclick="guardarNumeroProyecto('${esc(p.id)}')">Guardar</button></div>`;
}
async function guardarNumeroProyecto(id){
  const p=todos[id], el=document.getElementById('det-num'); if(!p||!el) return;
  const v=el.value.trim().slice(0,60);
  if(v===(p.num||'')){el.blur();toast('Sin cambios');return;}
  guardando++;
  try{
    const {data}=chk(await sb.from('proyectos').update({numero_proyecto:v||null}).eq('id',id).select('id'));
    if(!data||!data.length) throw {code:'42501',message:'permission'};
    p.num=v; if(ORIG[id]) ORIG[id].num=v;
    el.blur(); recalcular(); verDetalle(id);
    toast(v?'✅ Número de proyecto guardado':'✅ Número de proyecto borrado');
  }catch(e){
    toast(/numero_proyecto/.test(e&&e.message||'')?'⚠️ Para guardar el número falta correr la migración 0035 en Supabase':msgError(e));
  }finally{guardando--;}
}
function prepararModalProy(){
  const op=esOp();
  document.querySelectorAll('#m-proy .campo-op').forEach(el=>el.style.display=op?'':'none');
  document.getElementById('ep-val').closest('.fg').style.display=veoPrecio()?'':'none';
  if(!esAdmin()) document.getElementById('ep-presup-box').style.display='none';
  // con nota de pedido el presupuesto sale solo del costeo: no se carga a mano
  const pid=document.getElementById('ep-id').value, pe=pid&&todos[pid];
  if(pe&&esNota(pe)) document.getElementById('ep-presup-box').style.display='none';
}
function abrirNuevoProy(){
  if(!puedeCrear()) return;
  const v=cargoComoVentas();
  NotaPedido.abrir({titulo:'Nueva nota de pedido',enviar:v,empresa:perfiles[myId]?.empresa||'',pideValor:veoPrecio(),
    onGuardar:(f,o)=>crearDesdeNota(f,o)});
}
const esNota=p=>!!(p&&p.ficha&&p.ficha.v===2);
const unidadesDe=p=>esNota(p)?Math.max(1,Math.floor(Number(p.ficha.unidades))||1):1;
// Arquitectura es opcional: la nota dice si necesita plano
const destinoNota=f=>f&&f.arq==='No'?'asignacion':'arquitectura';
// Borrador (pedido de Cristian 7/12): nota guardada con "Guardar borrador" o cargada desde el asistente y todavía no
// guardada de nuevo en la app. Se marca en la ficha (ficha.borrador); sin migración. Solo cuenta mientras está en Ventas.
const BORR_ASIST='(borrador cargado desde el asistente)';
function esBorrador(p){
  if(!esNota(p)||etapaDe(p)!=='ventas') return false;
  if(p.ficha.borrador!=null) return !!p.ficha.borrador;
  return (p.flujo||[]).some(x=>String(x.autor||'').includes(BORR_ASIST));
}
const esPresupuesto=p=>esNota(p)&&p.ficha.sol==='Presupuesto';
// el cliente aceptó el presupuesto: con el cotizador, controla el precio; si no, abre la nota como orden de compra
function pasarAOC(id){if(typeof cotPasarAOC==='function'&&puedeCRM()) cotPasarAOC(id); else{closeOverlay('m-det');editarNota(id,{sol:'Orden de compra confirmada',paso:6});}}
const pasoPorArq=p=>(p.flujo||[]).some(x=>x.a==='arquitectura');
// Crea el proyecto con lo que cargó ventas en la nota de pedido
// extra: datos que vienen del CRM (vendedor de la oportunidad y precio del cliente como valor de venta)
async function crearDesdeNota(f,{enviar,archivos,valor,borrador},extra){
  const p={id:nuevoId(),creadoTs:Date.now(),creadoPor:currentUser?.nombre||'',creadoPorId:myId,creadoEn:hoyISO(),
    historial:[],costos:[],planos:[],flujo:[],consultas:[],incidencias:[],faltantes:[],estado:'presupuesto',avance:0,
    vendId:rol()==='ventas'?myId:null,nombre:NotaPedido.nombreSugerido(f),cli:(f.cli||'').trim()||'Sin nombre',emp:f.empresa||'',
    tipo:NotaPedido.tipoTrabajo(f),entrega:f.fecha||'',val:'',vend:currentUser?.nombre||'',dep:'',pri:'normal',obs:'',
    ficha:{...NotaPedido.compat(f),borrador:!!borrador}};
  if(extra){const {oportunidad,...resto}=extra;Object.assign(p,resto);}
  if(valor!=null&&f.sol!=='Presupuesto') p.val=valor;   // valor de venta de la orden de compra (obligatorio en la nota)
  // un presupuesto queda en ventas hasta que el cliente lo acepta. Un borrador también, aunque lo cargue el líder o el
  // admin: sin esto la orden de compra a medio cargar pasaba directo a "Por asignar" (o a Para aprobar) sin la marca de borrador
  p.etapa=cargoComoVentas()||f.sol==='Presupuesto'||borrador?'ventas':'asignacion';
  // con la aprobación del administrador prendida, la orden de compra que carga el líder también espera (0033)
  const esperaAprob=p.etapa!=='ventas'&&typeof aprOCNecesita==='function'&&aprOCNecesita(p)?p.etapa:null;
  if(esperaAprob) p.etapa='ventas';
  p.flujo.push({fecha:hoyISO(),a:p.etapa,autor:currentUser.nombre});
  try{await guardarProyectoOError(p);}catch(e){return false;}
  if(esperaAprob&&await aprOCPedir(p.id,esperaAprob)===false) await moverEtapa(p.id,esperaAprob);
  for(const a of archivos||[]) await subirCroquis(p.id,a);
  // presupuesto: guarda el precio y deja al cliente en el CRM (cotizador.js). Un borrador todavía no: no le llega al administrador
  const msg=borrador?MSG_BORRADOR:window.notaPrecio?await notaPrecio.guardado(p.id,f,extra&&extra.oportunidad):'';
  if(enviar) await moverEtapa(p.id,destinoNota(f));
  else toast(msg||'✅ Nota de pedido guardada');
  refrescar();
  return p.id;
}
const MSG_BORRADOR='📝 Borrador guardado: lo encontrás en Proyectos → 📝 Borradores. El precio se calcula cuando lo termines';
// ajuste: {sol, paso} para abrirla ya cambiada (por ejemplo, un presupuesto que el cliente aceptó pasa a orden de compra)
function editarNota(id,ajuste){
  const p=todos[id]; if(!p||!puedeEditar(p)) return;
  const enVentas=etapaDe(p)==='ventas';
  if(!enVentas&&!esOp()){toast('🔒 La nota ya fue confirmada con el cliente: solo el líder la corrige');return;}
  const confirmada=notaConfirmada(p);
  const ficha=esNota(p)?(ajuste&&ajuste.sol?{...p.ficha,sol:ajuste.sol}:p.ficha):null;
  NotaPedido.abrir({ficha,proyectoId:id,paso:ajuste&&ajuste.paso,cliente:p.cli,empresa:p.emp||perfiles[p.vendId]?.empresa||perfiles[p.creadoPorId]?.empresa||'',croquisPrevios:croquisDe(p),planosPrevios:(p.planos||[]).length,adjuntos:()=>adjuntosPDF(id),titulo:'Nota de pedido · '+p.nombre,enviar:enVentas,
    borrador:enVentas,   // fuera de Ventas no hay borrador: el botón guardaba sin recalcular el precio y avisaba "borrador guardado"
    pideValor:veoPrecio()&&!(typeof cotDeProy==='function'&&cotDeProy(id)),valor:p.val,
    aviso:confirmada?'⚠️ <b>Esta nota ya la confirmó el cliente.</b> Si la cambiás, queda registrado quién y qué cambió, le avisamos a ventas para que se la mande al cliente, y el proyecto no pasa a ejecución hasta que el cliente apruebe el cambio.':'',
    onGuardar:async(f,{enviar:env,archivos,valor,borrador})=>{
      const q=limpiar(todos[id]); if(!q) return false;
      if(valor!=null&&f.sol!=='Presupuesto') q.val=valor;
      const antes=q.ficha;
      q.ficha=NotaPedido.compat(f);
      if((!q.cli||q.cli==='Sin nombre')&&f.cli) q.cli=f.cli.trim();
      if(f.empresa) q.emp=f.empresa;
      if(!q.entrega&&f.fecha) q.entrega=f.fecha;
      const cambio=confirmada?cambiosEntre(antes,q.ficha):[];
      // si no cambió nada que vea el cliente, la nota confirmada queda tal cual
      // (en ventas sí se guarda qué dibujo va en el PDF: no es un cambio que tenga que aprobar el cliente)
      if(confirmada&&!cambio.length) q.ficha=enVentas&&f.pdfDibujo?{...antes,pdfDibujo:f.pdfDibujo}:antes;
      q.ficha={...q.ficha,borrador:!!borrador&&enVentas};   // guardarla completa le saca la marca de borrador
      try{await guardarProyectoOError(q);}catch(e){return false;}
      if(cambio.length) await avisarCambioNota(id,cambio);
      for(const a of archivos||[]) await subirCroquis(id,a);
      const msg=borrador?MSG_BORRADOR:window.notaPrecio?await notaPrecio.guardado(id,f):'';
      if(typeof aprReleerOC==='function') await aprReleerOC(todos[id]);   // si la cambió después de aprobada, vuelve a esperar (0039)
      if(env) await moverEtapa(id,destinoNota(f));
      else if(msg&&!cambio.length) toast(msg);
      else toast(cambio.length?'✏️ Nota cambiada: le avisamos a ventas para que la apruebe el cliente':'✅ Nota de pedido guardada');
      refrescar();
      return true;
    }});
}
async function pdfNota(id,btn){
  const p=todos[id]; if(!p||!esNota(p)) return;
  const f=typeof correoFicha==='function'?correoFicha(p):p.ficha;   // qué dibujo va (plano del cliente, croquis o los dos)
  try{await NotaPedido.pdf(f,btn,()=>adjuntosPDF(id),id);}catch(e){toast('⚠️ No se pudo armar el PDF');}
}
// Planos del proyecto para el PDF que firma el cliente: primero los de arquitectura, después los croquis del cliente.
// Los archivos se bajan del depósito; los enlaces (Drive, etc.) van como link.
async function adjuntosPDF(id){
  const p=todos[id];if(!p)return [];
  const pls=(p.planos||[]).slice().sort((a,b)=>(a.nombre||'').startsWith(PREF_CROQUIS)-(b.nombre||'').startsWith(PREF_CROQUIS));
  const out=[];
  for(const x of pls){
    const nombre=(x.nombre||'').startsWith(PREF_CROQUIS)?x.nombre:'Plano de arquitectura: '+(x.nombre||'Plano');
    if(x.archivo){const {data,error}=await sb.storage.from('planos').download(x.archivo);out.push(error||!data?{nombre}:{nombre,blob:data});}
    else if(x.url) out.push({nombre,url:x.url});
  }
  return out;
}
// El croquis que carga ventas queda con los planos del proyecto
const PREF_CROQUIS='Croquis del cliente: ';
const croquisDe=p=>(p.planos||[]).filter(x=>(x.nombre||'').startsWith(PREF_CROQUIS)).length;
async function subirCroquis(id,f){
  if(f.size>MAX_PLANO_MB*1024*1024){toast(`⚠️ El croquis supera ${MAX_PLANO_MB} MB: pasáselo a arquitectura por una consulta`);return;}
  const pid=nuevoId();
  const seguro=f.name.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\w.\-]+/g,'_').slice(-80);
  const ruta=`${id}/${pid}-${seguro}`;
  try{
    chk(await sb.storage.from('planos').upload(ruta,f,{contentType:f.type||'application/octet-stream',upsert:false}));
    const p=limpiar(todos[id]);
    p.planos=(p.planos||[]); p.planos.push({id:pid,archivo:ruta,url:'',nombre:PREF_CROQUIS+f.name,fecha:hoyISO(),autorId:myId,ts:Date.now()});
    await guardarProyectoOError(p);
  }catch(e){console.error(e);toast('⚠️ No se pudo subir el croquis. Pasáselo a arquitectura por una consulta');}
}
function leerPresup(){
  return {mat:Number(document.getElementById('ep-pmat').value)||0,mo:Number(document.getElementById('ep-pmo').value)||0,
    ter:Number(document.getElementById('ep-pter').value)||0,otr:Number(document.getElementById('ep-potr').value)||0};
}
async function guardarProy(){
  const nom=document.getElementById('ep-nom').value.trim();
  const cli=document.getElementById('ep-cli').value.trim();
  if(!nom||!cli){toast('⚠️ Completá nombre y cliente');return;}
  const id=document.getElementById('ep-id').value;
  const prev=id?todos[id]:null;
  const p=prev?limpiar(prev):{id:nuevoId(),creadoTs:Date.now(),creadoPor:currentUser?.nombre||'',creadoPorId:myId,
    creadoEn:hoyISO(),historial:[],costos:[],planos:[],flujo:[],estado:'presupuesto',avance:0,
    vendId:rol()==='ventas'?myId:null};
  if(!prev){
    p.etapa=rol()==='ventas'?'ventas':'asignacion';
    p.flujo.push({fecha:hoyISO(),a:p.etapa,autor:currentUser.nombre});
  }
  Object.assign(p,{nombre:nom,cli,tipo:document.getElementById('ep-tipo').value,entrega:document.getElementById('ep-ent').value,
    val:document.getElementById('ep-val').value,vend:document.getElementById('ep-vend').value,dep:document.getElementById('ep-dep').value,
    pri:document.getElementById('ep-pri').value,obs:document.getElementById('ep-obs').value});
  if(!esNota(prev)) p.ficha=leerFicha();
  if(esOp()){
    p.inicio=document.getElementById('ep-ini').value;
    p.estado=document.getElementById('ep-est').value;
    p.avance=Math.min(100,Math.max(0,parseInt(document.getElementById('ep-av').value)||0));
    p.pers=parseInt(document.getElementById('ep-pers').value)||0;
    if(esAdmin()) p.presup=leerPresup();
    const s=document.getElementById('ep-supid').value||null; p.supId=s; p.sup=s?nombreDe(s):(p.sup||'');
  }
  if(!await guardarProyecto(p)) return; // queda abierto para no perder lo cargado
  closeOverlay('m-proy'); refrescar(); toast(prev?'✅ Proyecto actualizado':'✅ Proyecto creado');
}
function puedeEditar(p){
  if(esOp()) return true;
  return cargoComoVentas()&&etapaDe(p)==='ventas'&&p.creadoPorId===myId;
}
function esSupDe(p){return p.supId===myId||esOp()}

let detalleId=null;
function verDetalle(id){
  const p=todos[id]; if(!p||!puedeVer(p)) return;
  detalleId=id;
  const av=p.avance||0, dr=diasRestantes(p.entrega), esperado=calcAvanceEsperado(p), desv=esDesviado(p), e=etapaDe(p);
  const mats=materiales.filter(m=>String(m.proyId)===String(id));
  const conts=contenedores.filter(c=>String(c.proyId)===String(id));
  const upds=(p.historial||[]).slice().sort((a,b)=>(b.ts||0)-(a.ts||0));
  const r=rol();
  const c=costoInfo(p);

  // Flujo de etapas
  const pasos=['ventas','arquitectura','asignacion','ejecucion'];
  const iAct=pasos.indexOf(e);
  const flujoHTML=`<div class="flujo">${pasos.map((k,i)=>`<div class="flujo-paso ${i<iAct?'hecho':i===iAct?'actual':''}">${ETAPA[k].label.split(' ')[0]}<span>${['Ventas','Arquitectura','Asignación','Ejecución'][i]}</span></div>`).join('')}</div>`;

  // Acciones según etapa y rol. La principal va en la barra fija de abajo (pie); el resto, en "⋯ Más"
  let acciones='';
  const pie={principal:null,segunda:null,menu:[]};
  { // una acción por etapa
    if(e==='ventas'&&typeof aprOCEsperando==='function'&&aprOCEsperando(p)){
      // aprobación del administrador (0033): la orden de compra espera; el admin la aprueba o la devuelve desde acá
      acciones+=aprOCAccionHTML(p);
      if(r==='admin') pie.principal={t:'✅ Aprobar',f:`aprOCResponder('${esc(id)}',true)`};
    }else if(e==='ventas'&&esBorrador(p)&&puedeEditar(p)){
      // borrador: primero se termina la nota (recién ahí se calcula el precio y le llega al administrador)
      acciones+=`<div class="accion"><p>📝 Es un <b>borrador</b>. Abrí la nota, completá lo que falta y guardala: recién ahí se calcula el precio${esPresupuesto(p)?' y le llega al administrador para aprobar':''}.</p></div>`;
      pie.principal={t:'✏️ Terminar la nota',f:`closeOverlay('m-det');editarNota('${esc(id)}')`};
    }else if(e==='ventas'&&(esOp()||(cargoComoVentas()&&p.creadoPorId===myId))&&esPresupuesto(p)){
      // un presupuesto no va a arquitectura: primero el cliente lo acepta y pasa a orden de compra
      acciones+=`<div class="accion"><p>Es un <b>presupuesto</b>. Cuando el cliente lo acepte, tocá <b>"✅ El cliente aceptó"</b>: con un toque pasa a orden de compra y se envía.</p></div>`;
      pie.principal={t:'✅ El cliente aceptó',f:`pasarAOC('${esc(id)}')`};
    }else if(e==='ventas'&&(esOp()||(cargoComoVentas()&&p.creadoPorId===myId))){
      if(typeof aprOCAccionHTML==='function') acciones+=aprOCAccionHTML(p);   // devuelta por el administrador: su comentario
      acciones+=`<div class="accion"><p>Cuando el pedido del cliente esté completo, envialo a arquitectura para que agregue el plano.</p>
        ${sinPlano(p)?`<button class="btn btn-sec" onclick="moverEtapa('${esc(id)}','arquitectura')">📐 Mejor mandarlo a Arquitectura</button>
          <div style="font-size:12px;color:var(--gris-m);margin-top:6px">La nota dice que no necesita plano: con el botón de abajo va directo al líder de operaciones.</div>`
          :`<button class="btn btn-sec" onclick="moverEtapa('${esc(id)}','asignacion')">🧭 Directo al líder (sin plano)</button>
          <div style="font-size:12px;color:var(--gris-m);margin-top:6px">Si el proyecto no necesita plano, mandalo directo al líder de operaciones.</div>`}</div>`;
      pie.principal=sinPlano(p)?{t:'🧭 Enviar al líder',f:`moverEtapa('${esc(id)}','asignacion')`}:{t:'📐 Enviar a Arquitectura',f:`moverEtapa('${esc(id)}','arquitectura')`};
    }
    if(e==='arquitectura'&&(r==='arquitectura'||esOp())){
      acciones+=`<div class="accion"><p><b>Arquitectura:</b> subí el plano (PDF o imagen) y enviá el proyecto al líder de operaciones.</p>
        <label class="btn btn-sec" style="cursor:pointer;display:block;text-align:center">⬆️ Subir plano
          <input type="file" accept="application/pdf,image/*" style="display:none" onchange="subirPlano('${esc(id)}',this)"></label>
        <div style="font-size:12px;color:var(--gris-m);margin:8px 0 4px">¿Pesa más de 50 MB? Pegá el enlace del archivo en Drive, OneDrive o Dropbox:</div>
        <input type="url" id="det-plano-url" placeholder="https://drive.google.com/...">
        <input type="text" id="det-plano-nom" placeholder="Nombre del plano (ej: Planta y cortes v2)" style="margin-top:6px">
        <button class="btn btn-sec btn-sm" style="margin-top:6px" onclick="agregarPlanoEnlace('${esc(id)}')">🔗 Agregar enlace</button>
        <textarea id="det-notaarq" placeholder="Nota para operaciones (medidas, materiales, observaciones)" style="margin-top:8px">${esc(p.notaArq||'')}</textarea>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="det-verif" ${p.verifArq?'checked':''}> Verifiqué que el plano coincide con la ficha técnica (medidas, puertas, ventanas, instalaciones)</label>
        <div class="flex-btns" style="margin-top:8px">
          <button class="btn btn-sec" onclick="moverEtapa('${esc(id)}','ventas')">↩️ Devolver a Ventas</button>
        </div></div>`;
      pie.principal={t:'🧭 Enviar al líder',f:`moverEtapa('${esc(id)}','asignacion')`};
    }
    if(e==='asignacion'&&esOp()){
      const pr=p.presup||{}, comp=esCompany(p), conMat=mpListo&&esNota(p)&&!comp;
      const sinSupComp=comp&&!Object.keys(roles).some(esSupCompany);
      // Sugerencia UX 5 (9/12): la asignación en pasos ordenados, con tilde en cada uno; el botón dice qué falta
      const supBox=`<div class="fg"><label>Supervisor</label><select id="as-sup" onchange="pasosAsignar('${esc(id)}')">${opcionesSupervisores(supSugerido(p),comp?'company':'comun')}</select>${supSugerido(p)&&!p.supId?`<div style="font-size:12px;color:var(--gris-m);margin-top:4px">Ya viene elegido el supervisor ${comp?'Company':'de proyectos a medida'}. Si hace falta, cambialo.</div>`:''}${sinSupComp?' <div style="font-size:12px;color:var(--rojo);margin-top:4px">Todavía no hay ningún Supervisor Company: el administrador lo asigna en Usuarios.</div>':''}</div>`;
      const sinAuto=oaListo?motivoSinAsignacionAuto(p):'';
      acciones+=`<div class="accion asig">${sinAuto?`<p style="font-size:12px;background:#fff4e5;border-radius:8px;padding:6px 8px">⚙️ No se asignó solo porque ${esc(sinAuto)}. Asignalo a mano.</p>`:''}<p><b>Líder de operaciones:</b> seguí los pasos en orden. ${comp?'Es un producto <b>Company</b> (producción estándar): no hace falta validar el stock.':''}</p>
        <ol class="asig-pasos" id="asig-pasos"></ol>
        <div class="asig-h">1 · Stock de materiales${comp?'':' y 2 · Órdenes de trabajo'}</div>
        ${(()=>{const pm=materiales.filter(m=>String(m.proyId)===String(id)&&m.est!=='comprado');
          return pm.length?`<p style="color:var(--rojo);font-size:12px;margin-bottom:6px">Materiales de este proyecto sin comprar: ${pm.map(m=>esc(m.nom)).join(', ')}</p>`:'';})()}
        ${comp?`<p style="font-size:12px;color:var(--verde);margin-bottom:8px">📦 Company: no hace falta validar el stock.</p><div class="asig-h">2 · Órdenes de trabajo</div><div id="as-stock-ped">${typeof bloquePedidosLider==='function'?bloquePedidosLider(p,true):''}</div>`
          :conMat?`<div id="as-stock-ped">${stockYPedidosHTML(p)}</div>`
          :`<label class="check" style="margin-bottom:10px"><input type="checkbox" id="as-stock" onchange="pasosAsignar('${esc(id)}')"> Verifiqué que hay stock (o compra confirmada) de los materiales críticos para arrancar</label>
            ${typeof bloquePedidosLider==='function'?bloquePedidosLider(p,true):''}`}
        <div class="asig-h">3 · Supervisor, posición y fechas</div>
        ${supBox}
        ${typeof bloquePosicionAsignar==='function'?bloquePosicionAsignar(p):''}
        <div class="form-2"><div class="fg"><label>Inicio</label><input type="date" id="as-ini" value="${esc(p.inicio||hoyISO())}"></div>
          <div class="fg"><label>Entrega</label><input type="date" id="as-ent" value="${esc(p.entrega||'')}" onchange="pasosAsignar('${esc(id)}')"></div></div>
        ${conMat||!esAdmin()?'':`<div class="fg"><label>Presupuesto de costos (USD)</label></div>
        <div class="form-2">
          <div class="fg"><label>Materiales</label><input type="number" id="as-pmat" value="${pr.mat||''}" placeholder="0"></div>
          <div class="fg"><label>Mano de obra</label><input type="number" id="as-pmo" value="${pr.mo||''}" placeholder="0"></div>
          <div class="fg"><label>Terceros</label><input type="number" id="as-pter" value="${pr.ter||''}" placeholder="0"></div>
          <div class="fg"><label>Otros</label><input type="number" id="as-potr" value="${pr.otr||''}" placeholder="0"></div>
        </div>`}
        <div class="asig-h">4 · Asignar y comenzar</div>
        <p style="font-size:12px;color:var(--gris-m);margin-bottom:8px">Con el botón verde de abajo el proyecto pasa a ejecución y arranca la medición de avance${conMat?' y de desvíos de materiales':''}.</p>
        <div class="flex-btns">
          ${pasoPorArq(p)?`<button class="btn btn-sec" onclick="moverEtapa('${esc(id)}','arquitectura')">↩️ Devolver a Arq.</button>`
            :`<button class="btn btn-sec" onclick="moverEtapa('${esc(id)}','ventas')">↩️ Devolver a Ventas</button>`}
        </div></div>`;
      pie.principal={t:'✅ Asignar y comenzar',f:`asignar('${esc(id)}')`,c:'btn-verde'};
    }
  }

  const planos=(p.planos||[]);
  const puedeBorrarPlano=(esOp()||(r==='arquitectura'&&e==='arquitectura'));

  document.getElementById('det-content').innerHTML=`
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px">
      <div style="flex:1;margin-right:8px">
        <div style="font-size:19px;font-weight:800">${esc(p.nombre)}</div>
        <div style="font-size:13px;color:var(--gris-m);margin-top:2px">👤 ${esc(p.cli)}${p.num&&!puedeEditarNumero(p)?` · #️⃣ <b>${esc(p.num)}</b>`:''}</div>
      </div>
      ${badgeEstado(p)}
    </div>
    ${numeroProyectoHTML(p)}
    ${flujoHTML}
    ${acciones}
    ${desv?`<div style="background:#fdf0ef;border-radius:10px;padding:10px;margin-bottom:12px;border-left:4px solid var(--rojo)">
      <div style="font-size:14px;font-weight:800;color:var(--rojo)">⚠️ PROYECTO DESVIADO</div>
      <div style="font-size:12px;color:var(--gris-m);margin-top:3px">Avance real: ${av}% — esperado: ${esperado}%${dr!==null&&dr<0?` — vencido hace ${Math.abs(dr)} días`:''}${costoDesviado(p)?` — costo real ${usd(c.realTot)} vs presupuesto ${usd(c.presTot)}`:''}</div>
    </div>`:''}
    ${e==='ejecucion'?`<div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--gris-m);margin-bottom:5px">
        <span>Avance: <b>${av}%</b></span><span>Esperado: ${esperado}%</span></div>
      <div class="prog-bar" style="height:14px"><div class="prog-fill ${progColor(av,esperado)}" style="width:${av}%"></div></div>
    </div>`:''}
    <div class="dsec"><h3>Información</h3>
      <div class="drow"><span class="lbl">Empresa</span><span class="val">${esc(p.emp)||'—'}</span></div>
      <div class="drow"><span class="lbl">Tipo</span><span class="val">${esc(p.tipo)}</span></div>
      ${unidadesDe(p)>1?`<div class="drow"><span class="lbl">Unidades</span><span class="val">${unidadesDe(p)} iguales</span></div>`:''}
      <div class="drow"><span class="lbl">Depósito</span><span class="val">${esc(p.dep)||'—'}</span></div>
      ${posListo&&(p.pos||(e==='ejecucion'&&!esCompany(p)))?`<div class="drow"><span class="lbl">Posición en planta</span><span class="val">${p.pos?'📍 '+esc(p.pos)+(ocupaPosicion(p)?'':' (liberada)'):'—'}</span></div>`:''}
      <div class="drow"><span class="lbl">Inicio</span><span class="val">${esc(fechaCorta(p.inicio))||'—'}</span></div>
      <div class="drow"><span class="lbl">Entrega</span><span class="val">${esc(fechaCorta(p.entrega))||'—'}${dr!==null&&e==='ejecucion'?' ('+(dr<0?'⚠️ '+Math.abs(dr)+'d vencido':dr+'d restantes')+')':''}</span></div>
      ${typeof ordenesInfoHTML==='function'?ordenesInfoHTML(p):''}
      ${veoPrecio()?`<div class="drow"><span class="lbl">Valor de venta</span><span class="val">${p.val?usd(p.val):'—'}</span></div>`:''}
      <div class="drow"><span class="lbl">Supervisor</span><span class="val">${esc(supNombre(p))||'—'}</span></div>
      <div class="drow"><span class="lbl">Vendedor</span><span class="val">${esc(p.vend)||'—'}</span></div>
      <div class="drow"><span class="lbl">Cargado por</span><span class="val">${esc(p.creadoPor)||'—'} · ${esc(p.creadoEn)||''}</span></div>
      <div class="drow"><span class="lbl">Personas asignadas</span><span class="val">${p.pers||0}</span></div>
      <div class="drow"><span class="lbl">Prioridad</span><span class="val">${PC[p.pri]||'Normal'}</span></div>
      ${p.obs?`<div class="drow"><span class="lbl">Notas</span><span class="val">${esc(p.obs)}</span></div>`:''}
      ${typeof qrBotonHTML==='function'&&qrPuede(p)?`<div class="flex-btns" style="margin-top:8px">${qrBotonHTML(p)}</div>`:''}
    </div>
    <div class="dsec"><h3>Planos (${planos.length})</h3>
      ${planos.length?planos.map(pl=>`<div class="drow"><a class="lbl" href="${esc(pl.url||'#')}" ${pl.archivo?`onclick="abrirPlano(event,'${esc(pl.archivo)}')"`:''} target="_blank" rel="noopener noreferrer">${pl.enlace?'🔗':'📄'} ${esc(pl.nombre)}</a>
        <span class="val">${esc(fechaCorta(pl.fecha))}${puedeBorrarPlano?` <button class="btn btn-rojo btn-sm" onclick="quitarPlano('${esc(id)}','${esc(pl.id)}')">✕</button>`:''}</span></div>`).join('')
        :'<div style="font-size:13px;color:var(--gris-m)">Todavía sin plano</div>'}
      ${p.notaArq&&e!=='arquitectura'?`<div class="drow"><span class="lbl">Nota de arquitectura</span><span class="val">${esc(p.notaArq)}</span></div>`:''}
    </div>
    ${esAdmin()&&(e==='ejecucion'||c.presTot||c.realTot)?`<div class="dsec"><h3>Costos: presupuestado vs real <span style="font-weight:400;color:var(--gris-m);font-size:11px">solo vos lo ves</span></h3>
      <table class="tcost"><tr><th>Rubro</th><th>Presup.</th><th>Real</th><th>Desvío</th></tr>
      ${Object.keys(RUBROS).map(k=>{const x=c.por[k];const d=x.pres?((x.real-x.pres)/x.pres*100):null;
        return `<tr><td>${RUBROS[k]}</td><td>${usd(x.pres)}</td><td>${usd(x.real)}</td><td class="${d===null?'':d>10?'rojo':d>5?'amar':'verde'}">${d===null?'—':pct(d)}</td></tr>`;}).join('')}
      <tr class="tot"><td>Total</td><td>${usd(c.presTot)}</td><td>${usd(c.realTot)}</td><td>${c.presTot?pct((c.realTot-c.presTot)/c.presTot*100):'—'}</td></tr></table>
      <div class="drow"><span class="lbl">Costo vs avance</span><span class="val">${c.idx===null?'—':c.idx.toFixed(2)+(c.idx>1.1?' ⚠️ se gasta más rápido de lo que se avanza':c.idx>1.05?' (atento)':' ✅')}</span></div>
      <div class="drow"><span class="lbl">Costo proyectado al cierre</span><span class="val">${c.proy===null?'—':usd(c.proy)}</span></div>
      ${p.val?`<div class="drow"><span class="lbl">Margen real hasta hoy</span><span class="val">${usd((Number(p.val)||0)-c.realTot)}${c.presTot?' (presup.: '+usd((Number(p.val)||0)-c.presTot)+')':''}</span></div>`:''}
      ${(p.costos||[]).length?`<div style="margin-top:8px;font-size:12px;font-weight:700">Últimos gastos cargados</div>
        ${(p.costos||[]).slice().reverse().slice(0,6).map(x=>`<div class="drow"><span class="lbl">${esc(fechaCorta(x.fecha))} · ${RUBROS[x.rubro]||'Otros'} · ${esc(x.desc)}</span><span class="val">${usd(x.importe)}</span></div>`).join('')}`:''}
      ${e==='ejecucion'&&esSupDe(p)&&r!=='lectura'?`<button class="btn btn-sec btn-sm" style="margin-top:8px" onclick="abrirCosto('${esc(id)}')">💲 Cargar gasto real</button>`:''}
    </div>`:''}
    ${seccionMateriales(p)}
    ${seccionPedidosCarp(p)}
    ${seccionFicha(p)}
    ${seccionCosteo(p)}
    ${seccionConsultas(p)}
    ${seccionIncidencias(p)}
    ${seccionFaltantes(p)}
    ${conts.length?`<div class="dsec"><h3>Contenedores (${conts.length})</h3>
      ${conts.map(x=>`<div class="drow"><span class="lbl">${esc(x.cod)}</span><span class="val">${esc(x.tipo)}</span></div>`).join('')}</div>`:''}
    ${mats.length?`<div class="dsec"><h3>Materiales (${mats.length})</h3>
      ${mats.map(m=>`<div class="mat-item"><div class="mat-dot dot-${esc((m.est||'p').charAt(0))}"></div>
        <div class="mat-info"><div class="mat-nom">${esc(m.nom)}</div><div class="mat-det">Cant: ${esc(m.cant)||'—'} · ${esc(m.est)}</div></div></div>`).join('')}</div>`:''}
    ${e==='ejecucion'?`<div class="dsec"><h3>Historial de actualizaciones</h3>
      ${horasHombre(p)?`<div class="drow"><span class="lbl">👷 Horas-hombre acumuladas</span><span class="val">${horasHombre(p).toLocaleString('es-AR')} h</span></div>`:''}
      ${horasExtrasHombre(p)?`<div class="drow"><span class="lbl">⏱️ De esas, horas extras</span><span class="val">${horasExtrasHombre(p).toLocaleString('es-AR')} h</span></div>`:''}
      ${upds.length?upds.slice(0,5).map(u=>`<div class="update-item">
        <div class="update-fecha">📅 ${esc(fechaCorta(u.fecha))} · Por: ${esc(u.autor)}</div>
        <div class="update-texto">${esc(u.texto)}</div>
        <div class="update-autor">Avance registrado: ${esc(u.avance)}%${u.pers!=null?` · 👷 ${esc(u.pers)} persona${u.pers==1?'':'s'}`:''}${u.hs!=null?` · ${esc(u.hs)} h`:''}${u.hsx?` · ⏱️ ${esc(u.hsx)} h extras`:''}</div>
        ${(u.fotos||[]).length?`<div class="upd-fotos-ver">${u.fotos.map((ruta,i)=>`<a href="#" onclick="abrirPlano(event,'${esc(ruta)}')">📷 Foto ${i+1}</a>`).join('')}</div>`:''}</div>`).join('')
        :'<div style="font-size:13px;color:var(--gris-m)">Sin actualizaciones aún</div>'}</div>`:''}
    ${(p.flujo||[]).length?`<div class="dsec"><h3>Recorrido</h3>
      ${p.flujo.map(f=>`<div class="drow"><span class="lbl">${esc(fechaCorta(f.fecha))} · ${esc(f.autor)}</span><span class="val">${ETAPA[f.a]?.label||esc(f.a)}</span></div>`).join('')}</div>`:''}
  `;
  if(e==='ejecucion'&&esSupDe(p)&&r!=='lectura'){
    const hoy=parteDeHoy(p);
    pie.principal={t:hoy?'✅ Parte de hoy cargado · otro':'📝 Parte de hoy',f:`abrirUpdate('${esc(id)}')`,c:hoy?'btn-sec':'btn-verde'};
    pie.segunda={t:'📦 Falta',f:`abrirFaltante('${esc(id)}')`};
    pie.menu.push({t:'⚠️ Reportar error en medidas o plano',f:`abrirIncidencia('${esc(id)}')`});
  }
  if(esOp()&&posListo&&e==='ejecucion'&&p.estado==='en-curso'&&!esCompany(p))
    pie.menu.push({t:'📍 Posición en planta'+(p.pos?' ('+p.pos+')':''),f:`abrirCambiarPosicion('${esc(id)}')`});
  // usar este pedido como base para un presupuesto nuevo (reutilizar.js): el original no cambia
  if(typeof puedeReusar==='function'&&puedeReusar(p)) pie.menu.push({t:'♻️ Usar como base para un pedido nuevo',f:`reusarAbrir('${esc(id)}')`});
  if(puedeEditar(p)) pie.menu.push({t:'✏️ Editar datos del proyecto',f:`closeOverlay('m-det');editarProy('${esc(id)}')`});
  if(puedeEditar(p)&&(esOp()||e==='ventas')) pie.menu.push({t:'🗑️ Eliminar proyecto',f:`eliminarProy('${esc(id)}')`,c:'rojo'});
  pintarPie(pie);
  if(e==='asignacion'&&esOp()) pasosAsignar(id);
  plegarSecciones(document.getElementById('det-content'),p);
  const ya=document.getElementById('m-det').classList.contains('active');
  openOverlay('m-det');
  if(!ya) document.querySelector('#m-det .modal').scrollTop=0;
}

async function moverEtapa(id,a){
  const p=limpiar(todos[id]); if(!p) return;
  const desde=etapaDe(p);
  if((a==='arquitectura'||a==='asignacion')&&desde==='ventas'){
    if(esPresupuesto(p)){toast('Es un presupuesto: cuando el cliente lo acepte, pasalo a orden de compra');pasarAOC(id);return;}
    const falta=fichaFaltantes(p);
    if(falta.length){
      if(esNota(p)){toast('⚠️ Completá la nota de pedido: '+falta[0]);closeOverlay('m-det');editarNota(id);return;}
      toast('⚠️ Completá la ficha técnica: '+falta.join(', '));closeOverlay('m-det');editarProy(id);return;}
    // sin valor de venta no sale (pedido de Cristian 27/11): el que aprueba tiene que poder ver si el precio está bien
    if(esNota(p)&&veoPrecio()&&rol()!=='admin'&&!(Number(p.val)>0)&&!(typeof cotDeProy==='function'&&cotDeProy(id))){
      toast('⚠️ Poné el valor de venta de la orden de compra (último paso de la nota)');closeOverlay('m-det');editarNota(id,{paso:6});return;}
    // aprobación del administrador (0033): la orden de compra queda esperando y él la manda a la etapa siguiente
    if(typeof aprOCNecesita==='function'&&aprOCNecesita(p)){
      if(aprOCEsperando(p)){toast('🛂 Ya está esperando la aprobación del administrador');return;}
      const r=await aprOCPedir(id,a); if(r!==false) return;
    }
  }
  if(a==='asignacion'&&desde==='arquitectura'){
    const nota=document.getElementById('det-notaarq'); if(nota) p.notaArq=nota.value.trim();
    const ver=document.getElementById('det-verif');
    if(ver&&!ver.checked){toast('⚠️ Confirmá que verificaste el plano contra la ficha técnica');return;}
    p.verifArq={fecha:hoyISO(),autor:currentUser.nombre};
    if(!(p.planos||[]).length&&!await confirmar('El proyecto no tiene plano cargado. ¿Enviarlo igual al líder de operaciones?')) return;
  }
  if(a==='arquitectura'||a==='ventas'){const nota=document.getElementById('det-notaarq'); if(nota) p.notaArq=nota.value.trim();}
  p.etapa=a; p.flujo=(p.flujo||[]); p.flujo.push({fecha:hoyISO(),a,autor:currentUser.nombre,autorId:myId});
  if(!await guardarProyecto(p)) return;
  closeOverlay('m-det'); refrescar();
  if(a==='asignacion'&&oaListo){await avisoAsignacionAuto(id);return;}
  toast({arquitectura:'📐 Enviado a Arquitectura',asignacion:'🧭 Enviado al Líder de Operaciones',ventas:'↩️ Devuelto a Ventas'}[a]||'✅ Listo');
}
// Asignación automática (0061): al llegar a "Por asignar" la base lo asigna sola. Acá se cuenta qué pasó.
async function avisoAsignacionAuto(id){
  let r=null;
  try{r=(await sb.from('proyectos').select('etapa,supervisor_id,numero_proyecto').eq('id',id).maybeSingle()).data;}catch(e){console.error(e);}
  if(r&&r.etapa==='ejecucion'){
    toast('✅ Confirmado y asignado solo a '+(nombreDe(r.supervisor_id)||'el supervisor')+(r.numero_proyecto?' · #️⃣ '+r.numero_proyecto:'')
      +'. Las órdenes de aberturas, muebles y aires salen solas');
  }else toast('🧭 Enviado al Líder de Operaciones: no se pudo asignar solo (revisá que la nota no tenga nada a confirmar con el cliente)');
  programarRecarga(300);
}
// Por qué un proyecto quedó en "Por asignar" con la asignación automática prendida (las mismas reglas que _asignar_auto en la 0061)
function motivoSinAsignacionAuto(p){
  if(!esNota(p)) return 'es un proyecto cargado con la ficha vieja';
  if(notaPendiente(p)) return 'la nota tiene un cambio que el cliente todavía no aprobó';
  const pe=NotaPedido.pendientes(p.ficha); if(pe.length) return 'falta confirmar con el cliente: '+pe.join(', ').toLowerCase();
  if(!(p.supId&&roles[p.supId]?.rol==='supervisor')&&!supervisoresDeTipo(esCompany(p)).length) return 'no hay ningún '+(esCompany(p)?'Supervisor Company':'supervisor de proyectos a medida');
  return 'llegó antes de prender la asignación automática o algo falló';
}
// Pasos de la asignación (sugerencia UX 5): tilde en cada paso hecho y el botón de abajo dice cuántos faltan
function pasosAsignar(id){
  const ol=document.getElementById('asig-pasos'), p=todos[id]; if(!ol||!p) return;
  const comp=esCompany(p), conMat=mpListo&&esNota(p)&&!comp;
  const ps=conMat?problemaStock(p):null, chk=document.getElementById('as-stock');
  const stockOk=comp||(conMat?!ps:!!(chk&&chk.checked));
  const nec=typeof pedidosNecesarios==='function'?pedidosNecesarios(p):[];
  const fp=nec.filter(k=>!pedidoVigente(p,k));
  const sup=(document.getElementById('as-sup')||{}).value, ent=(document.getElementById('as-ent')||{}).value;
  const lleva=typeof llevaPosicion==='function'&&llevaPosicion(p), pos=(document.getElementById('as-pos')||{}).value;
  const falta3=[!sup&&'supervisor',lleva&&!pos&&'posición',!ent&&'entrega'].filter(Boolean);
  const pasos=[
    {ok:stockOk,t:'Stock de materiales',d:comp?'no hace falta (Company)':stockOk?'validado':conMat?ps:'marcá el tilde de abajo'},
    {ok:stockOk,t:'Órdenes de trabajo',d:!nec.length?'la nota no lleva':fp.length?'salen solas al asignar: '+fp.map(k=>NOMBRE_NEC[k].split(' (')[0].toLowerCase()).join(', '):'ya generadas'},
    {ok:!falta3.length,t:'Supervisor, posición y fechas',d:falta3.length?'falta: '+falta3.join(', '):'listo'},
  ];
  ol.innerHTML=pasos.map(x=>`<li class="${x.ok?'ok':''}"><b>${x.t}</b> · ${esc(x.d)}</li>`).join('')+'<li><b>Asignar y comenzar</b> · botón de abajo</li>';
  const n=pasos.filter(x=>!x.ok).length+(stockOk?0:-1); // stock y órdenes se destraban juntos
  const b=document.querySelector('#det-pie button'); if(!b) return;
  b.textContent=n>0?'Falta'+(n>1?'n '+n+' pasos':' 1 paso')+' para asignar':'✅ Asignar y comenzar';
  b.classList.toggle('btn-verde',n<=0); b.classList.toggle('btn-sec',n>0);
}
// Aviso de stock y pedidos del líder. Se vuelve a pintar cada vez que cambia el stock de un material,
// para que el botón "Pedir" se habilite sin cerrar el proyecto.
function stockYPedidosHTML(p){
  const ps=problemaStock(p);
  return `<p style="font-size:12px;margin-bottom:8px;color:${ps?'var(--rojo)':'var(--verde)'}">${ps?'📦 '+esc(ps)+'. Validalo en la <a href="#" onclick="event.preventDefault();pcIrAMateriales()" style="color:inherit;text-decoration:underline">lista de materiales</a>.':'📦 Stock validado de todos los materiales.'}</p>
    ${typeof bloquePedidosLider==='function'?bloquePedidosLider(p,!ps):''}`;
}
function repintarStockYPedidos(pid){
  const el=document.getElementById('as-stock-ped'), p=todos[pid];
  if(el&&p&&etapaDe(p)==='asignacion') el.innerHTML=esCompany(p)?bloquePedidosLider(p,true):stockYPedidosHTML(p);
  pasosAsignar(pid);
}
async function asignar(id){
  const p=limpiar(todos[id]); if(!p) return;
  if(notaPendiente(p)){toast('⚠️ La nota tuvo un cambio que el cliente todavía no aprobó: ventas tiene que reconfirmarlo antes de pasar a ejecución');return;}
  if(esNota(p)){const pe=NotaPedido.pendientes(p.ficha); if(pe.length){toast('⚠️ Falta confirmar con el cliente: '+pe.join(', ')+'. Completalo en la nota antes de pasar a ejecución');return;}}
  const s=document.getElementById('as-sup').value;
  if(!s){toast('⚠️ Elegí un supervisor');return;}
  const ent=document.getElementById('as-ent').value;
  if(!ent){toast('⚠️ Poné la fecha de entrega');return;}
  const pos=typeof posicionElegida==='function'?posicionElegida(p):'';
  if(pos===null) return;
  // Company: producción estándar, sin validar stock. Las órdenes de trabajo que falten salen solas al asignar
  const comp=esCompany(p), conMat=mpListo&&esNota(p);
  const fp=typeof faltaPedir==='function'?faltaPedir(todos[id]):[];
  if(comp){
    if(!esSupCompany(s)&&Object.keys(roles).some(esSupCompany)&&!await confirmar('Es un producto Company y '+nombreDe(s)+' no es Supervisor Company. ¿Asignarlo igual?')) return;
  }
  else if(esSupCompany(s)&&supervisoresDeTipo(false).length&&!await confirmar('No es un producto Company y '+nombreDe(s)+' es Supervisor Company. ¿Asignarlo igual?')) return;
  if(comp){}  // Company: no se valida stock
  else if(conMat){const ps=problemaStock(p); if(ps){toast('⚠️ '+ps+'. Validalo en la lista de materiales');return;}}
  else if(!document.getElementById('as-stock').checked){toast('⚠️ Confirmá el stock de materiales críticos antes de arrancar');return;}
  p.stockVerif={fecha:hoyISO(),autor:currentUser.nombre};
  p.supId=s; p.sup=nombreDe(s);
  if(typeof llevaPosicion==='function'&&llevaPosicion(p)) p.pos=pos; else if(posListo) p.pos='';
  p.inicio=document.getElementById('as-ini').value||hoyISO(); p.entrega=ent;
  if(!conMat&&esAdmin()) p.presup={mat:Number(document.getElementById('as-pmat').value)||0,mo:Number(document.getElementById('as-pmo').value)||0,
    ter:Number(document.getElementById('as-pter').value)||0,otr:Number(document.getElementById('as-potr').value)||0};
  if(conMat){try{await fijarPlanMateriales(todos[id]);p.mats=todos[id].mats;}catch(e){console.error(e);toast('⚠️ No se pudo guardar la lista de materiales: '+(e.message||'error'));return;}}
  p.etapa='ejecucion'; p.estado='en-curso';
  p.flujo=(p.flujo||[]); p.flujo.push({fecha:hoyISO(),a:'ejecucion',autor:currentUser.nombre});
  try{await guardarProyectoOError(p);}catch(e){return;}
  // Pedido de Cristian 10/12: las órdenes de trabajo que sugiere la nota y no se generaron a mano salen solas al asignar
  const auto=fp.length&&typeof generarOrdenesAuto==='function'?await generarOrdenesAuto(p,fp):{ok:[],mal:[]};
  closeOverlay('m-det'); refrescar();
  toast('✅ Asignado a '+p.sup+(p.pos?' · 📍 '+p.pos:'')
    +(auto.ok.length?' · 📨 Órdenes enviadas: '+auto.ok.map(k=>TALLER[k].corto.toLowerCase()).join(', '):'')
    +(auto.mal.length?' · ⚠️ No se pudo enviar la orden de '+auto.mal.map(k=>TALLER[k].corto.toLowerCase()).join(', ')+': generala desde el proyecto':''));
}
async function agregarPlanoEnlace(id){
  const url=document.getElementById('det-plano-url').value.trim();
  const nombre=document.getElementById('det-plano-nom').value.trim()||'Plano (enlace)';
  if(!/^https:\/\/[^\s]+$/i.test(url)){toast('⚠️ Pegá un enlace que empiece con https://');return;}
  const p=limpiar(todos[id]);
  p.planos=(p.planos||[]); p.planos.push({id:nuevoId(),url,nombre,fecha:hoyISO(),autorId:myId,enlace:true});
  const nota=document.getElementById('det-notaarq'); if(nota) p.notaArq=nota.value.trim();
  if(await guardarProyecto(p)){toast('✅ Enlace agregado'); verDetalle(id);}
}
async function quitarPlano(id,planoId){
  if(!await confirmar('¿Quitar este plano del proyecto?')) return;
  const p=limpiar(todos[id]); p.planos=(p.planos||[]).filter(x=>x.id!==planoId);
  if(await guardarProyecto(p)) verDetalle(id);
}

function editarProy(id){
  const p=todos[id]; if(!p) return;
  document.getElementById('ep-id').value=p.id;
  document.getElementById('m-proy-title').textContent='✏️ Editar Proyecto';
  const v=(k,x)=>document.getElementById(k).value=x??'';
  v('ep-nom',p.nombre);v('ep-cli',p.cli);v('ep-tipo',p.tipo);v('ep-ini',p.inicio);v('ep-ent',p.entrega);
  v('ep-est',p.estado||'presupuesto');v('ep-av',p.avance||0);v('ep-val',p.val);v('ep-vend',p.vend);
  v('ep-pers',p.pers||0);v('ep-dep',p.dep);v('ep-pri',p.pri||'normal');v('ep-obs',p.obs);
  const pr=p.presup||{}; v('ep-pmat',pr.mat||'');v('ep-pmo',pr.mo||'');v('ep-pter',pr.ter||'');v('ep-potr',pr.otr||'');
  ponerFicha(esNota(p)?{}:(p.ficha||{}));
  const nueva=esNota(p), editable=etapaDe(p)==='ventas'||esOp();
  document.getElementById('ficha-vieja').style.display=nueva?'none':'';
  document.getElementById('ficha-nueva-txt').textContent=!editable
    ?'🔒 Confirmada con el cliente: solo el líder la corrige.'
    :notaConfirmada(p)?'Confirmada con el cliente. Si la cambiás, el cliente tiene que aprobar el cambio antes de pasar a ejecución.'
    :nueva?(NotaPedido.faltantes(p.ficha).length?'Incompleta: abrila para terminarla.':'Completa.')
    :'Este proyecto tiene la ficha anterior. Podés pasarla a la nota de pedido nueva.';
  const fb=document.getElementById('ficha-nueva-btn');
  fb.style.display=editable?'':'none';
  fb.onclick=()=>{closeOverlay('m-proy');editarNota(id)};
  document.getElementById('ep-supid').innerHTML=opcionesSupervisores(p.supId||'');
  prepararModalProy();
  openOverlay('m-proy');
}
async function eliminarProy(id){
  if(!await confirmar('¿Eliminar este proyecto?')) return;
  if(!await borrarProyecto(id)) return;
  contenedores.forEach(c=>{if(String(c.proyId)===String(id))c.proyId=null});
  materiales.forEach(m=>{if(String(m.proyId)===String(id))m.proyId=null});
  save(); closeOverlay('m-det'); refrescar(); toast('🗑️ Proyecto eliminado');
}

// ════════════════════════════════════════════════
// ACTUALIZACIÓN DIARIA Y GASTOS
// ════════════════════════════════════════════════
function abrirUpdate(id){
  const p=todos[id]; if(!p) return;
  document.getElementById('upd-proy-id').value=id;
  avanceUpd(p.avance||0);
  document.getElementById('upd-av-ant').textContent=p.avance?'(antes '+p.avance+'%)':'';
  document.getElementById('upd-text').value='';
  // personas y horas: se proponen las del último parte (casi siempre se repiten)
  const ult=(p.historial||[]).slice().sort((a,b)=>(b.ts||0)-(a.ts||0))[0];
  document.getElementById('upd-pers').value=ult&&ult.pers!=null?ult.pers:(p.pers||'');
  document.getElementById('upd-hs').value=ult&&ult.hs!=null?ult.hs:'';
  document.getElementById('upd-hsx').value=''; // las horas extras no se repiten: se cargan solo si hubo
  document.getElementById('upd-est').value=['en-curso','finalizado','pausado'].includes(p.estado)?p.estado:'en-curso';
  limpiarFotosUpd();
  closeOverlay('m-det'); openOverlay('m-update');
}
// Horas-hombre: personas × (horas + horas extras) de cada parte diario
function horasParte(u){return u.pers!=null&&u.hs!=null?u.pers*(u.hs+(u.hsx||0)):0}
function horasHombre(p){return Math.round((p.historial||[]).reduce((s,u)=>s+horasParte(u),0)*10)/10}
function horasExtrasHombre(p){return Math.round((p.historial||[]).reduce((s,u)=>s+(u.pers!=null&&u.hsx?u.pers*u.hsx:0),0)*10)/10}
async function guardarUpdate(){
  const id=document.getElementById('upd-proy-id').value;
  const av=Math.min(100,Math.max(0,parseInt(document.getElementById('upd-av').value)||0));
  const texto=document.getElementById('upd-text').value.trim();
  const est=document.getElementById('upd-est').value;
  const pv=document.getElementById('upd-pers').value.trim(), hv=document.getElementById('upd-hs').value.trim().replace(',','.');
  const pers=parseInt(pv), hs=Number(hv);
  if(pv===''||!(pers>=0)||pers>200){toast('⚠️ Poné cuántas personas trabajaron hoy');return;}
  if(hv===''||!(hs>=0)||hs>24){toast('⚠️ Poné las horas de trabajo del día (0 a 24)');return;}
  const xv=document.getElementById('upd-hsx').value.trim().replace(',','.'), hsx=xv===''?0:Number(xv);
  if(!(hsx>=0)||hs+hsx>24){toast('⚠️ Las horas extras van de 0 a '+(24-hs)+' (entre horas y extras no pueden pasar de 24)');return;}
  if(!texto){toast('⚠️ Ingresá un comentario');return;}
  const p=limpiar(todos[id]); if(!p) return;
  p.avance=av; p.estado=est;
  // sin señal: el parte queda en el celular y se manda solo cuando vuelve (movil.js, UX 16)
  const entrada={id:nuevoId(),ts:Date.now(),avance:av,texto,est,pers,hs,hsx,fecha:hoyISO(),autor:currentUser?.nombre||'Sistema',autorId:myId};
  const cola=typeof encolarParte==='function';
  if(cola&&!navigator.onLine){await encolarParte(id,entrada);return;}
  let fotos=[];
  try{fotos=await subirFotosUpd(id);}catch(e){if(cola&&esSinSenal(e)){await encolarParte(id,entrada);return;}toast(msgError(e));return;}
  p.historial=(p.historial||[]); p.historial.push({...entrada,fotos});
  try{await guardarProyectoOError(p);}catch(e){
    if(cola&&esSinSenal(e)){await encolarParte(id,entrada,fotos);return;}
    if(fotos.length&&/fotos/i.test(e.message||'')) toast('⚠️ Para guardar fotos hay que correr la migración 0016 en Supabase');
    else if(hsx&&/horas_extras/i.test(e.message||'')) toast('⚠️ Para guardar horas extras hay que correr la migración 0036 en Supabase');
    return;}
  closeOverlay('m-update'); refrescar(); toast('✅ Parte del día guardado');
}

// ════════════════════════════════════════════════
// FICHA TÉCNICA
// ════════════════════════════════════════════════
function leerFicha(){
  const g=k=>document.getElementById(k).value.trim();
  return {largo:g('fx-largo'),ancho:g('fx-ancho'),alto:g('fx-alto'),puerta:g('fx-puerta'),puertas:g('fx-puertas'),
    ventanas:g('fx-ventanas'),ventmed:g('fx-ventmed'),elec:g('fx-elec'),sani:g('fx-sani'),term:g('fx-term'),extra:g('fx-extra'),
    confirmada:document.getElementById('fx-conf').checked};
}
function ponerFicha(f){
  const m={'fx-largo':'largo','fx-ancho':'ancho','fx-alto':'alto','fx-puerta':'puerta','fx-puertas':'puertas','fx-ventanas':'ventanas',
    'fx-ventmed':'ventmed','fx-elec':'elec','fx-sani':'sani','fx-term':'term','fx-extra':'extra'};
  for(const k in m) document.getElementById(k).value=f[m[k]]??'';
  document.getElementById('fx-conf').checked=!!f.confirmada;
}
function fichaFaltantes(p){
  if(esNota(p)) return NotaPedido.faltantes(p.ficha);
  const f=p.ficha||{}, falta=[];
  if(!(Number(f.largo)>0)||!(Number(f.ancho)>0)||!(Number(f.alto)>0)) falta.push('medidas');
  if(!f.puerta) falta.push('tipo de puerta');
  if(f.puertas===''||f.puertas==null) falta.push('cantidad de puertas');
  if(f.ventanas===''||f.ventanas==null) falta.push('ventanas');
  if(!f.elec) falta.push('instalación eléctrica');
  if(!f.sani) falta.push('instalación sanitaria');
  if(!f.confirmada) falta.push('confirmación con el cliente');
  return falta;
}
function seccionFicha(p){
  const f=p.ficha;
  if(esNota(p)){
    const falta=NotaPedido.faltantes(f), pend=NotaPedido.pendientes(f), id=esc(p.id);
    return `<div class="dsec"><h3>Nota de pedido</h3>
      ${falta.length?`<div style="font-size:12px;color:var(--rojo);margin-bottom:6px">Falta: ${esc(falta.slice(0,3).join(' · '))}${falta.length>3?` y ${falta.length-3} más`:''}</div>`:''}
      ${pend.length?`<div class="nota-pend">⚠️ A confirmar con el cliente: ${esc(pend.join(', '))}. No pasa a ejecución hasta completarlo.</div>`:''}
      <div class="nota-vars nota-res">${NotaPedido.resumen(f)}</div>
      <div class="nota-vars nota-dib">${NotaPedido.dibujos(f)}</div>
      ${typeof correoDibujoHTML==='function'?correoDibujoHTML(p):''}
      <div class="flex-btns" style="margin-top:8px"><button class="btn btn-sec btn-sm" onclick="pdfNota('${id}',this)">📄 PDF para el cliente</button>
        ${typeof correoBotonHTML==='function'&&puedeCorreo(p)?correoBotonHTML(p):''}
        ${puedeEditar(p)&&(etapaDe(p)==='ventas'||esOp())?`<button class="btn btn-nar btn-sm" onclick="closeOverlay('m-det');editarNota('${id}')">✏️ ${notaConfirmada(p)?'Corregir nota':'Editar nota'}</button>`:''}</div>
      ${window.notaPrecio?notaPrecio.seccion(p):''}
      ${typeof correosHTML==='function'&&puedeCorreo(p)?correosHTML(p):''}
      ${seccionVersiones(p)}
      ${p.verifArq?`<div style="font-size:12px;color:var(--verde);margin-top:6px">✅ Plano verificado por ${esc(p.verifArq.autor)} (${esc(fechaCorta(p.verifArq.fecha))})</div>`:''}
    </div>`;
  }
  if(!f) return `<div class="dsec"><h3>Ficha técnica</h3><div style="font-size:13px;color:var(--rojo)">Sin ficha técnica cargada</div></div>`;
  const falta=fichaFaltantes(p);
  const fila=(l,v)=>v?`<div class="drow"><span class="lbl">${l}</span><span class="val">${esc(v)}</span></div>`:'';
  return `<div class="dsec"><h3>Ficha técnica</h3>
    ${falta.length?`<div style="font-size:12px;color:var(--rojo);margin-bottom:6px">Falta: ${falta.join(', ')}</div>`:''}
    ${fila('Medidas (L × A × H)',(f.largo||'?')+' × '+(f.ancho||'?')+' × '+(f.alto||'?')+' m')}
    ${fila('Puertas',(f.puertas||'?')+' · '+(f.puerta||'?'))}
    ${fila('Ventanas',(f.ventanas||'0')+(f.ventmed?' · '+f.ventmed:''))}
    ${fila('Eléctrica',f.elec)}${fila('Sanitaria',f.sani)}
    ${fila('Terminaciones',f.term)}${fila('Detalles',f.extra)}
    ${f.confirmada?'<div style="font-size:12px;color:var(--verde);margin-top:4px">✅ Confirmada con el cliente</div>':''}
    ${p.verifArq?`<div style="font-size:12px;color:var(--verde)">✅ Plano verificado por ${esc(p.verifArq.autor)} (${esc(fechaCorta(p.verifArq.fecha))})</div>`:''}
  </div>`;
}

// ════════════════════════════════════════════════
// CONSULTAS ENTRE ÁREAS (con tiempo de respuesta)
// ════════════════════════════════════════════════
const AREAS={ventas:'💼 Ventas',arquitectura:'📐 Arquitectura',lider:'🧭 Líder de operaciones'};
const SLA_HORAS=4; // más de 4 h sin respuesta: amarillo; más de 24 h: rojo
function horasDesde(ts,hasta){return Math.max(0,((hasta||Date.now())-ts)/36e5)}
function fmtHoras(h){return h<1?Math.round(h*60)+' min':h<48?(Math.round(h*10)/10)+' h':Math.round(h/24)+' días'}
function claseSla(h){return h>24?'rojo':h>SLA_HORAS?'amar':'verde'}
// el Supervisor Company responde lo que es para Ventas en las notas que cargó él (migración 0057)
const respondeComoVentas=(p,c)=>c.para==='ventas'&&soySupCompany()&&p.creadoPorId===myId;
function puedeResponder(p,c){
  if(esOp()) return true;
  return rol()===c.para||respondeComoVentas(p,c);
}
function consultasPendientesParaMi(){
  const out=[];
  proyectos.forEach(p=>(p.consultas||[]).forEach(c=>{
    if(c.respuesta) return;
    const r=rol();
    if(r===c.para||((r==='lider'||r==='admin')&&c.para==='lider')||respondeComoVentas(p,c)) out.push({p,c});
  }));
  return out.sort((a,b)=>a.c.ts-b.c.ts);
}
function misConsultasEsperando(){
  const out=[];
  proyectos.forEach(p=>(p.consultas||[]).forEach(c=>{if(!c.respuesta&&c.deId===myId) out.push({p,c});}));
  return out;
}
function seccionConsultas(p){
  const cs=(p.consultas||[]).slice().sort((a,b)=>b.ts-a.ts);
  const id=esc(p.id);
  return `<div class="dsec"><h3>Consultas (${cs.length})</h3>
    ${cs.map(c=>{const h=horasDesde(c.ts,c.respTs);const abierta=!c.respuesta;
      return `<div class="consulta ${abierta?(h>24?'tarde':'abierta'):''}">
        <div class="cq">${c.incidencia?'⚠️ ':'❓ '}${esc(c.texto)}</div>
        <div class="cm">${esc(c.deNombre)} → ${AREAS[c.para]||esc(c.para)} · ${new Date(c.ts).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</div>
        ${abierta?`<div class="cm">Sin respuesta hace <span class="sla ${claseSla(h)}">${fmtHoras(h)}</span></div>
          ${puedeResponder(p,c)&&rol()!=='lectura'?`<textarea id="resp-${esc(c.id)}" placeholder="Respuesta…"></textarea>
            <button class="btn btn-verde btn-sm" style="margin-top:6px" onclick="responderConsulta('${id}','${esc(c.id)}')">Responder</button>`:''}`
        :`<div class="cr">✅ ${esc(c.respuesta)}<div class="cm">${esc(c.respNombre)} · respondió en <span class="sla ${claseSla(h)}">${fmtHoras(h)}</span></div></div>`}
      </div>`;}).join('')}
    ${rol()!=='lectura'?`<div style="display:flex;gap:6px;align-items:center;margin-top:4px">
      <select id="cq-para" style="flex:1">${Object.entries(AREAS).filter(([k])=>k!==rol()).map(([k,v])=>`<option value="${k}">Para ${v}</option>`).join('')}</select></div>
      <textarea id="cq-texto" placeholder="Ej: ¿la puerta es corrediza o de abrir?"></textarea>
      <button class="btn btn-sec btn-sm" style="margin-top:6px" onclick="enviarConsulta('${id}')">💬 Enviar consulta</button>`:''}
  </div>`;
}
async function enviarConsulta(id,texto,para,incidencia){
  texto=texto||document.getElementById('cq-texto').value.trim();
  para=para||document.getElementById('cq-para').value;
  if(!texto){toast('⚠️ Escribí la consulta');return;}
  const p=limpiar(todos[id]); if(!p) return;
  p.consultas=(p.consultas||[]);
  p.consultas.push({id:nuevoId(),texto,para,ts:Date.now(),deId:myId,deNombre:currentUser.nombre,incidencia:!!incidencia});
  if(!await guardarProyecto(p)) return;
  if(!incidencia){toast('💬 Consulta enviada a '+(AREAS[para]||para)); verDetalle(id);}
}
async function responderConsulta(id,cid){
  const t=document.getElementById('resp-'+cid).value.trim();
  if(!t){toast('⚠️ Escribí la respuesta');return;}
  const p=limpiar(todos[id]); if(!p) return;
  const c=(p.consultas||[]).find(x=>x.id===cid); if(!c) return;
  c.respuesta=t; c.respTs=Date.now(); c.respId=myId; c.respNombre=currentUser.nombre;
  if(await guardarProyecto(p)){toast('✅ Respuesta enviada'); verDetalle(id);}
}

// ════════════════════════════════════════════════
// ERRORES DE INFORMACIÓN (medidas / planos)
// ════════════════════════════════════════════════
function abrirIncidencia(id){
  document.getElementById('inc-proy').value=id; document.getElementById('inc-desc').value='';
  closeOverlay('m-det'); openOverlay('m-inc');
}
async function guardarIncidencia(){
  const id=document.getElementById('inc-proy').value;
  const desc=document.getElementById('inc-desc').value.trim();
  if(!desc){toast('⚠️ Describí el error');return;}
  const tipo=document.getElementById('inc-tipo').value, origen=document.getElementById('inc-origen').value, frena=document.getElementById('inc-frena').value==='si';
  const p=limpiar(todos[id]); if(!p) return;
  p.incidencias=(p.incidencias||[]);
  p.incidencias.push({id:nuevoId(),tipo,origen,desc,frena,ts:Date.now(),fecha:hoyISO(),autorId:myId,autor:currentUser.nombre,vend:p.vend||''});
  p.consultas=(p.consultas||[]);
  p.consultas.push({id:nuevoId(),texto:`[${tipo}${frena?' · FRENA EL TRABAJO':''}] ${desc}`,para:origen,ts:Date.now(),deId:myId,deNombre:currentUser.nombre,incidencia:true});
  if(!await guardarProyecto(p)) return;
  closeOverlay('m-inc'); verDetalle(id); toast('⚠️ Error reportado a '+AREAS[origen]);
}
function seccionIncidencias(p){
  const ins=p.incidencias||[]; if(!ins.length) return '';
  return `<div class="dsec"><h3>⚠️ Errores reportados (${ins.length})</h3>
    ${ins.slice().reverse().map(x=>`<div class="drow"><span class="lbl">${esc(fechaCorta(x.fecha))} · ${esc(x.tipo)} · ${esc(x.desc)}</span><span class="val">${AREAS[x.origen]||esc(x.origen)}${x.frena?' · 🛑':''}</span></div>`).join('')}
  </div>`;
}

// ════════════════════════════════════════════════
// FALTANTES DE MATERIAL
// ════════════════════════════════════════════════
function abrirFaltante(id){
  document.getElementById('fa-proy').value=id;
  ['fa-mat','fa-cant'].forEach(k=>document.getElementById(k).value='');
  document.getElementById('fa-fecha').value=hoyISO();
  closeOverlay('m-det'); openOverlay('m-falt');
}
async function guardarFaltante(){
  const id=document.getElementById('fa-proy').value;
  const mat=document.getElementById('fa-mat').value.trim();
  if(!mat){toast('⚠️ Indicá el material');return;}
  const p=limpiar(todos[id]); if(!p) return;
  p.faltantes=(p.faltantes||[]);
  p.faltantes.push({id:nuevoId(),mat,cant:document.getElementById('fa-cant').value.trim(),para:document.getElementById('fa-fecha').value,
    frena:document.getElementById('fa-frena').value==='si',ts:Date.now(),autor:currentUser.nombre,resuelto:false});
  if(!await guardarProyecto(p)) return;
  closeOverlay('m-falt'); verDetalle(id); toast('📦 Aviso enviado al líder de operaciones');
}
async function resolverFaltante(id,fid){
  const p=limpiar(todos[id]); if(!p) return;
  const f=(p.faltantes||[]).find(x=>x.id===fid); if(!f) return;
  f.resuelto=true; f.resTs=Date.now(); f.resAutor=currentUser.nombre;
  if(await guardarProyecto(p)){verDetalle(id); toast('✅ Material resuelto');}
}
function faltantesAbiertos(){
  const out=[]; proyectos.forEach(p=>(p.faltantes||[]).forEach(f=>{if(!f.resuelto) out.push({p,f});}));
  return out.sort((a,b)=>(b.f.frena-a.f.frena)||(a.f.ts-b.f.ts));
}
function seccionFaltantes(p){
  const fs=p.faltantes||[]; if(!fs.length) return '';
  return `<div class="dsec"><h3>Faltantes de material (${fs.filter(f=>!f.resuelto).length} abiertos)</h3>
    ${fs.slice().reverse().map(f=>`<div class="drow"><span class="lbl">${f.resuelto?'✅':f.frena?'🛑':'⏳'} ${esc(f.mat)}${f.cant?' · '+esc(f.cant):''} · para ${esc(fechaCorta(f.para))}</span>
      <span class="val">${f.resuelto?'resuelto en '+fmtHoras(horasDesde(f.ts,f.resTs)):'hace '+fmtHoras(horasDesde(f.ts))}
      ${!f.resuelto&&esOp()?` <button class="btn btn-verde btn-sm" onclick="resolverFaltante('${esc(p.id)}','${esc(f.id)}')">Resuelto</button>`:''}</span></div>`).join('')}
  </div>`;
}

function abrirCosto(id){
  document.getElementById('co-proy').value=id;
  document.getElementById('co-rubro').value='mat';
  document.getElementById('co-imp').value='';
  document.getElementById('co-desc').value='';
  document.getElementById('co-fecha').value=hoyISO();
  closeOverlay('m-det'); openOverlay('m-costo');
}
async function guardarCosto(){
  const id=document.getElementById('co-proy').value;
  const imp=Number(document.getElementById('co-imp').value);
  const desc=document.getElementById('co-desc').value.trim();
  if(!imp||imp<=0){toast('⚠️ Ingresá el importe');return;}
  if(!desc){toast('⚠️ Describí el gasto');return;}
  const p=limpiar(todos[id]); if(!p) return;
  p.costos=(p.costos||[]); p.costos.push({id:nuevoId(),ts:Date.now(),rubro:document.getElementById('co-rubro').value,importe:imp,desc,
    fecha:document.getElementById('co-fecha').value||hoyISO(),autor:currentUser?.nombre||''});
  if(!await guardarProyecto(p)) return;
  closeOverlay('m-costo'); verDetalle(id); toast('✅ Gasto cargado');
}

// ════════════════════════════════════════════════
// KANBAN
// ════════════════════════════════════════════════
function renderKanban(){
  const cols=[
    {label:'💼 Ventas',color:'var(--azul)',f:p=>etapaDe(p)==='ventas'},
    {label:'📐 Arquitectura',color:'var(--morado)',f:p=>etapaDe(p)==='arquitectura'},
    {label:'🧭 Por asignar',color:'var(--amarillo)',f:p=>etapaDe(p)==='asignacion'},
    {label:'💬 Presupuesto',color:'var(--gris-m)',f:p=>etapaDe(p)==='ejecucion'&&p.estado==='presupuesto'},
    {label:'🔨 En curso',color:'var(--nar)',f:p=>etapaDe(p)==='ejecucion'&&p.estado==='en-curso'},
    {label:'⏸️ Pausado',color:'var(--amarillo)',f:p=>etapaDe(p)==='ejecucion'&&p.estado==='pausado'},
    {label:'✅ Finalizado',color:'var(--verde)',f:p=>etapaDe(p)==='ejecucion'&&p.estado==='finalizado'},
  ];
  document.getElementById('kanban-board').innerHTML=cols.map(col=>{
    const items=proyectos.filter(col.f);
    return `<div class="kanban-col${items.length?'':' vacia'}">
      <h3 style="color:${col.color}">${col.label} <span style="color:var(--gris-m);font-weight:400">(${items.length})</span></h3>
      ${items.length?items.map(p=>{const av=p.avance||0,desv=esDesviado(p);
        return `<div class="kanban-item" style="${desv?'border-left:3px solid var(--rojo)':''}" onclick="verDetalle('${esc(p.id)}')">
          <div class="ki-nom">${esc(titProy(p))}</div>
          ${prodProy(p)?`<div class="ki-cli">${esc(prodProy(p))}</div>`:''}
          ${etapaDe(p)==='ejecucion'?`<div class="ki-av">
            <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px">
              <span>${esc(supNombre(p))||'Sin supervisor'}</span><span>${av}%</span></div>
            <div class="prog-bar" style="height:6px"><div class="prog-fill ${progColor(av,calcAvanceEsperado(p))}" style="width:${av}%"></div></div>
          </div>`:''}
          ${desv?'<div style="font-size:11px;color:var(--rojo);margin-top:4px;font-weight:700">⚠️ Desviado</div>':''}
        </div>`;}).join(''):`<div style="font-size:12px;color:var(--gris-m);text-align:center;padding:16px">Sin proyectos</div>`}
    </div>`;
  }).join('');
}

// ════════════════════════════════════════════════
// ALERTAS
// ════════════════════════════════════════════════
function renderAlertas(){
  const alertas=[];
  proyectos.forEach(p=>{
    const e=etapaDe(p);
    (p.consultas||[]).forEach(c=>{if(c.respuesta) return; const h=horasDesde(c.ts);
      if(h>SLA_HORAS&&(esOp()||rol()===c.para||c.deId===myId))
        alertas.push({tipo:h>24?'error':'warn',icon:'❓',titulo:`Consulta sin respuesta hace ${fmtHoras(h)}: ${esc(p.nombre)}`,
          texto:`${esc(c.deNombre)} → ${AREAS[c.para]||esc(c.para)}: ${esc(c.texto.slice(0,90))}`,id:p.id});});
    (p.faltantes||[]).forEach(f=>{if(!f.resuelto&&(esOp()||p.supId===myId))
      alertas.push({tipo:f.frena?'error':'warn',icon:'📦',titulo:`${f.frena?'TRABAJO FRENADO por falta de':'Falta'} ${esc(f.mat)}: ${esc(p.nombre)}`,
        texto:`Pedido por ${esc(f.autor)} hace ${fmtHoras(horasDesde(f.ts))}. Se necesita para ${esc(fechaCorta(f.para))}.`,id:p.id});});
    if(e==='asignacion'&&esOp())
      alertas.push({tipo:'warn',icon:'🧭',titulo:`Sin asignar: ${esc(p.nombre)}`,texto:`Esperando validar materiales, supervisor y fechas.`,id:p.id});
    if(e!=='ejecucion') return;
    const dr=diasRestantes(p.entrega), esperado=calcAvanceEsperado(p), av=p.avance||0, c=costoInfo(p), sup=esc(supNombre(p))||'—';
    if(c.presTot&&c.realTot>c.presTot*1.05)
      alertas.push({tipo:'error',icon:'💸',titulo:`COSTO EXCEDIDO: ${esc(p.nombre)}`,
        texto:`Real ${usd(c.realTot)} vs presupuesto ${usd(c.presTot)} (${pct((c.realTot-c.presTot)/c.presTot*100)}). Supervisor: ${sup}`,id:p.id});
    else if(c.idx!==null&&av>=10&&c.idx>1.10)
      alertas.push({tipo:'warn',icon:'💲',titulo:`Gasto más rápido que el avance: ${esc(p.nombre)}`,
        texto:`Índice costo/avance ${c.idx.toFixed(2)}. Proyectado al cierre: ${usd(c.proy)} vs presupuesto ${usd(c.presTot)}`,id:p.id});
    if(p.estado==='finalizado'||p.estado==='presupuesto') return;
    if(dr!==null&&dr<0) alertas.push({tipo:'error',icon:'🚨',titulo:`VENCIDO: ${esc(p.nombre)}`,texto:`Entrega vencida hace ${Math.abs(dr)} días. Supervisor: ${sup}. Avance: ${av}%`,id:p.id});
    else if(dr!==null&&dr<=3) alertas.push({tipo:'error',icon:'🔥',titulo:`URGENTE: ${esc(p.nombre)}`,texto:`Solo ${dr} días para la entrega. Avance: ${av}%. Supervisor: ${sup}`,id:p.id});
    else if(dr!==null&&dr<=7) alertas.push({tipo:'warn',icon:'⏰',titulo:`Entrega próxima: ${esc(p.nombre)}`,texto:`${dr} días para la entrega del ${esc(fechaCorta(p.entrega))}. Avance: ${av}%`,id:p.id});
    if(esperado-av>25) alertas.push({tipo:'error',icon:'📉',titulo:`DESVÍO DE AVANCE: ${esc(p.nombre)}`,texto:`Avance real: ${av}% — esperado: ${esperado}%. Desvío: ${esperado-av}%. Supervisor: ${sup}`,id:p.id});
    if(p.pri==='urgente') alertas.push({tipo:'warn',icon:'🚨',titulo:`Prioridad urgente: ${esc(p.nombre)}`,texto:`Este proyecto tiene prioridad URGENTE. Cliente: ${esc(p.cli)}`,id:p.id});
  });
  alertas.push(...alertasPedidosCarp());
  const lista=document.getElementById('lista-alertas');
  if(!alertas.length){lista.innerHTML=`<div class="empty"><div class="em">✅</div><h3>¡Todo en orden!</h3><p>No hay alertas ni desviaciones en este momento</p></div>`;return;}
  lista.innerHTML=alertas.map(a=>`<div class="alerta ${a.tipo==='warn'?'warn':''}" onclick="${a.id?`verDetalle('${esc(a.id)}')`:`showView('pedidos')`}">
      <div class="alerta-icon">${a.icon}</div><div class="alerta-texto"><h4>${a.titulo}</h4><p>${a.texto}</p></div></div>`).join('');
}

// ════════════════════════════════════════════════
// PERSONAL / CONTENEDORES / MATERIALES
// ════════════════════════════════════════════════
function agregarPersona(){
  const nom=document.getElementById('np-nombre').value.trim();
  if(!nom){toast('⚠️ Ingresá el nombre');return;}
  personal.push({id:nuevoId(),nom,rol:document.getElementById('np-rol').value,tel:document.getElementById('np-tel').value});
  save(); document.getElementById('np-nombre').value=''; document.getElementById('np-tel').value=''; renderPersonal();
}
function renderPersonal(){
  const lista=document.getElementById('lista-personal');
  if(!personal.length){lista.innerHTML=`<div class="empty"><div class="em">👷</div><h3>Sin personal</h3><p>Agregá el equipo</p></div>`;return;}
  lista.innerHTML=`<div class="card">${personal.map((pe,i)=>`<div class="persona-item">
      <div class="avatar">${esc(pe.nom).charAt(0).toUpperCase()}</div>
      <div class="persona-info"><div class="persona-nombre">${esc(pe.nom)}</div>
        <div class="persona-rol">${esc(pe.rol)||'Sin rol'}${pe.tel?' · 📱'+esc(pe.tel):''}</div></div>
      <button class="btn btn-rojo btn-sm" onclick="elimPersona(${i})">✕</button></div>`).join('')}</div>`;
}
async function elimPersona(i){if(!await confirmar('¿Eliminar?'))return;personal.splice(i,1);save();renderPersonal();}
function opcionesProy(selId){
  const el=document.getElementById(selId), prev=el.value;
  el.innerHTML='<option value="">Sin proyecto</option>'+proyectos.map(p=>`<option value="${esc(p.id)}">${esc((p.nombre||'').slice(0,28))}</option>`).join('');
  el.value=prev;
}
function nombreProy(pid){const p=pid&&todos[String(pid)];return p?p.nombre:''}
function updContSel(){opcionesProy('nc-proy')}
function agregarContenedor(){
  const cod=document.getElementById('nc-cod').value.trim(), tipo=document.getElementById('nc-tipo').value;
  if(!cod||!tipo){toast('⚠️ Completá código y tipo');return;}
  contenedores.push({id:nuevoId(),cod,tipo,estado:document.getElementById('nc-estado').value,
    proyId:document.getElementById('nc-proy').value||null,obs:document.getElementById('nc-obs').value});
  save(); document.getElementById('nc-cod').value=''; document.getElementById('nc-obs').value=''; renderContenedores();
}
function renderContenedores(){
  const lista=document.getElementById('lista-contenedores');
  if(!contenedores.length){lista.innerHTML=`<div class="empty"><div class="em">📦</div><h3>Sin contenedores</h3></div>`;return;}
  const ic={'20 pies Dry':'📦','40 pies Dry':'📦','40 pies HC':'📦','20 pies Reefer':'❄️','40 pies Reefer':'❄️','Módulo Habitable':'🏠','Construcción Modular':'🔧'};
  lista.innerHTML=contenedores.map((c,i)=>{const pn=nombreProy(c.proyId);
    return `<div class="cont-item"><div class="cont-icon">${ic[c.tipo]||'📦'}</div>
      <div class="cont-info"><div class="cont-cod">${esc(c.cod)} — ${esc(c.tipo)}</div>
        <div class="cont-det">${esc(c.estado)||'—'}${pn?' · 📋 '+esc(pn.slice(0,18)):''}</div>
        ${c.obs?`<div class="cont-det">${esc(c.obs)}</div>`:''}</div>
      <button class="btn btn-rojo btn-sm" onclick="elimCont(${i})">✕</button></div>`;}).join('');
}
async function elimCont(i){if(!await confirmar('¿Eliminar?'))return;contenedores.splice(i,1);save();renderContenedores();}
function updMatSel(){opcionesProy('nm-proy')}
function agregarMaterial(){
  const nom=document.getElementById('nm-nom').value.trim();
  if(!nom){toast('⚠️ Ingresá el material');return;}
  materiales.push({id:nuevoId(),nom,cant:document.getElementById('nm-cant').value,est:document.getElementById('nm-est').value,
    proyId:document.getElementById('nm-proy').value||null});
  save(); document.getElementById('nm-nom').value=''; document.getElementById('nm-cant').value=''; renderMateriales();
}
function renderMateriales(){
  const lista=document.getElementById('lista-materiales'), op=esOp();
  // Agregar y borrar es del líder y el admin (la base no deja a nadie más): al supervisor no se le ofrece
  const form=document.getElementById('nm-form'); if(form) form.style.display=op?'':'none';
  // El supervisor ve solo los materiales de sus proyectos (y los sin proyecto)
  const visibles=materiales.map((m,i)=>({m,i})).filter(({m})=>!m.proyId||esOp()||(todos[String(m.proyId)]&&puedeVer(todos[String(m.proyId)])));
  if(!visibles.length){lista.innerHTML=`<div class="empty"><div class="em">🔧</div><h3>Sin materiales</h3></div>`;return;}
  const eL={pendiente:'⏳ Pendiente',comprado:'✅ Comprado',transito:'🚛 En tránsito'};
  lista.innerHTML=`<div class="card">${visibles.map(({m,i})=>{const pn=nombreProy(m.proyId);
    return `<div class="mat-item"><div class="mat-dot dot-${esc((m.est||'p').charAt(0))}"></div>
      <div class="mat-info"><div class="mat-nom">${esc(m.nom)}</div>
        <div class="mat-det">${m.cant?'Cant: '+esc(m.cant)+' · ':''}${eL[m.est]||esc(m.est)}${pn?' · '+esc(pn.slice(0,18)):''}</div></div>
      ${op||(m.proyId&&todos[String(m.proyId)]?.supId===myId)?`<select onchange="cambEst(${i},this.value)" style="padding:6px;border:1.5px solid var(--borde);border-radius:8px;font-size:12px">
        <option value="pendiente" ${m.est==='pendiente'?'selected':''}>Pendiente</option>
        <option value="comprado" ${m.est==='comprado'?'selected':''}>Comprado</option>
        <option value="transito" ${m.est==='transito'?'selected':''}>Tránsito</option>
      </select>`:''}
      ${op?`<button class="btn btn-rojo btn-sm" onclick="elimMat(${i})">✕</button>`:''}</div>`;}).join('')}</div>`;
}
function cambEst(i,e){materiales[i].est=e;save();renderMateriales();}
async function elimMat(i){if(!await confirmar('¿Eliminar?'))return;materiales.splice(i,1);save();renderMateriales();}

// ════════════════════════════════════════════════
// USUARIOS Y ROLES
// ════════════════════════════════════════════════
// Si la persona deja de poder llevar proyectos, pregunta a quién pasárselos.
// Devuelve false si se canceló.
function pedirReasignacion(uid,motivo){
  const lista=proyectosACargo(uid);
  if(!lista.length) return Promise.resolve(true);
  return new Promise(res=>{
    const nom=nombreDe(uid);
    document.getElementById('ra-msg').textContent=`${nom} tiene ${lista.length} proyecto${lista.length>1?'s':''} en ejecución a su cargo. ${motivo} ¿A quién se los pasás?`;
    document.getElementById('ra-lista').innerHTML=lista.map(p=>`<div class="drow"><span class="lbl">${esc(p.nombre)}</span><span class="val">${p.avance||0}%</span></div>`).join('');
    const sel=document.getElementById('ra-sup');
    sel.innerHTML=opcionesSupervisores('').replace(new RegExp('<option value="'+uid.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'"[^<]*</option>'),'').replace('Sin asignar','Elegí un supervisor…');
    const ov=document.getElementById('m-reasig');
    const fin=v=>{ov.classList.remove('active');res(v)};
    document.getElementById('ra-si').onclick=async()=>{
      const s=sel.value; if(!s){toast('⚠️ Elegí a quién pasárselos');return;}
      for(const p0 of lista){const p=limpiar(p0);p.supId=s;p.sup=nombreDe(s);
        p.flujo=(p.flujo||[]);p.flujo.push({fecha:hoyISO(),a:'ejecucion',autor:currentUser.nombre+' (reasignado de '+nom+' a '+p.sup+')'});
        if(!await guardarProyecto(p)){fin(false);return;}} // si falla, no se cambia el rol
      toast('✅ '+lista.length+' proyecto'+(lista.length>1?'s':'')+' reasignado'+(lista.length>1?'s':'')+' a '+nombreDe(s));
      fin(true);
    };
    document.getElementById('ra-no').onclick=()=>fin(true);
    document.getElementById('ra-cancel').onclick=()=>fin(false);
    ov.onclick=e=>{if(e.target===ov)fin(false)};
    ov.classList.add('active');
  });
}
// ════════════════════════════════════════════════
// REPORTES
// ════════════════════════════════════════════════
function renderReportes(){
  const ind=htmlIndicadores();
  // ventas ve solo sus indicadores (sin montos); el resto del reporte es para operaciones
  const solo=rol()==='ventas';
  document.querySelectorAll('.rep-export').forEach(el=>el.style.display=solo?'none':'');
  if(solo){document.getElementById('reporte-content').innerHTML=ind;return;}
  const ej=proyectos.filter(p=>etapaDe(p)==='ejecucion');
  const total=proyectos.length, enCurso=ej.filter(p=>p.estado==='en-curso');
  const totalVal=proyectos.reduce((s,p)=>s+(parseFloat(p.val)||0),0);
  const desviados=proyectos.filter(esDesviado);
  const avProm=enCurso.length?Math.round(enCurso.reduce((s,p)=>s+(p.avance||0),0)/enCurso.length):0;
  const tiposCount={}; proyectos.forEach(p=>{tiposCount[p.tipo]=(tiposCount[p.tipo]||0)+1;});
  let presT=0,realT=0; const conCosto=ej.filter(p=>{const c=costoInfo(p);presT+=c.presTot;realT+=c.realTot;return c.presTot||c.realTot;});
  const filasEtapa=['ventas','arquitectura','asignacion'].map(k=>({lbl:ETAPA[k].label,cls:ETAPA[k].cls,n:proyectos.filter(p=>etapaDe(p)===k).length}));
  const filasEst=['presupuesto','en-curso','finalizado','pausado'].map(k=>({lbl:EC[k].label,cls:EC[k].cls,n:ej.filter(p=>p.estado===k).length}));
  const sups={}; ej.forEach(p=>{const s=supNombre(p); if(s){sups[s]=sups[s]||{n:0,d:0};sups[s].n++;if(esDesviado(p))sups[s].d++;}});
  const resp={}, abiertas={}, inc={}, incVend={}; let faltT=0,faltA=0,faltH=0,faltR=0,frenados=0;
  proyectos.forEach(p=>{
    (p.consultas||[]).forEach(c=>{const k=c.para; if(c.respuesta){resp[k]=resp[k]||[];resp[k].push(horasDesde(c.ts,c.respTs));} else abiertas[k]=(abiertas[k]||0)+1;});
    (p.incidencias||[]).forEach(x=>{inc[x.origen]=(inc[x.origen]||0)+1; if(x.origen==='ventas'){const v=x.vend||'Sin vendedor';incVend[v]=(incVend[v]||0)+1;} if(x.frena) frenados++;});
    (p.faltantes||[]).forEach(f=>{faltT++; if(f.resuelto){faltR++;faltH+=horasDesde(f.ts,f.resTs);} else faltA++; if(f.frena) frenados++;});
  });
  const prom=a=>a&&a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
  const conInfo=proyectos.filter(p=>etapaDe(p)!=='ventas').length;
  const conErr=proyectos.filter(p=>(p.incidencias||[]).length).length;
  const cardCom=`<div class="card"><div class="card-title" style="margin-bottom:10px">🗣️ Comunicación y calidad de la información</div>
    <table class="tcost"><tr><th>Área</th><th>Respuesta promedio</th><th>Sin responder</th></tr>
    ${Object.keys(AREAS).map(k=>{const pr=prom(resp[k]);return `<tr><td>${AREAS[k]}</td><td class="${pr===null?'':claseSla(pr)}">${pr===null?'—':fmtHoras(pr)}</td><td>${abiertas[k]||0}</td></tr>`;}).join('')}</table>
    <div class="drow"><span class="lbl">Proyectos con errores de medidas o planos</span><span class="val">${conErr} de ${conInfo}${conInfo?' ('+Math.round(conErr/conInfo*100)+'%)':''}</span></div>
    <div class="drow"><span class="lbl">Errores originados en ventas / arquitectura</span><span class="val">${inc.ventas||0} / ${inc.arquitectura||0}</span></div>
    ${Object.keys(incVend).length?`<div class="drow"><span class="lbl">Errores de ventas por vendedor</span><span class="val">${Object.entries(incVend).sort((a,b)=>b[1]-a[1]).map(([v,n])=>esc(v)+': '+n).join(' · ')}</span></div>`:''}
    <div class="drow"><span class="lbl">Faltantes de material (abiertos / total)</span><span class="val">${faltA} / ${faltT}</span></div>
    <div class="drow"><span class="lbl">Tiempo promedio para resolver un faltante</span><span class="val">${faltR?fmtHoras(faltH/faltR):'—'}</span></div>
    <div class="drow"><span class="lbl">Veces que el trabajo se frenó</span><span class="val">${frenados}</span></div>
  </div>`;
  document.getElementById('reporte-content').innerHTML=`
    ${ind}
    ${ind?'<div class="sec-title" style="font-size:16px;margin-top:6px">Más detalle</div>':''}
    ${cardCom}
    <div class="stats-4">
      <div class="stat-box nar"><div class="stat-num">${total}</div><div class="stat-lbl">Total proyectos</div></div>
      <div class="stat-box azul"><div class="stat-num">${enCurso.length}</div><div class="stat-lbl">En curso</div></div>
      ${veoPrecio()?`<div class="stat-box verde"><div class="stat-num" style="font-size:20px">${usd(totalVal)}</div><div class="stat-lbl">Valor total</div></div>`:''}
      <div class="stat-box rojo"><div class="stat-num">${desviados.length}</div><div class="stat-lbl">Desviados</div></div>
    </div>
    <div class="card"><div class="card-title" style="margin-bottom:10px">📊 Por etapa y estado</div>
      ${[...filasEtapa,...filasEst].map(f=>{const pc=total?Math.round(f.n/total*100):0;
        return `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
          <span class="badge ${f.cls}">${f.lbl}</span><span>${f.n} (${pc}%)</span></div>
          <div class="prog-bar"><div class="prog-fill prog-nar" style="width:${pc}%"></div></div></div>`;}).join('')}
    </div>
    ${!esAdmin()?'':`<div class="card"><div class="card-title" style="margin-bottom:10px">💰 Costos: presupuestado vs real</div>
      ${conCosto.length?`<div class="drow"><span class="lbl">Presupuesto total</span><span class="val">${usd(presT)}</span></div>
        <div class="drow"><span class="lbl">Costo real cargado</span><span class="val">${usd(realT)}</span></div>
        <table class="tcost" style="margin-top:8px"><tr><th>Proyecto</th><th>Avance</th><th>Presup.</th><th>Real</th></tr>
        ${conCosto.map(p=>{const c=costoInfo(p);const mal=costoDesviado(p);
          return `<tr onclick="verDetalle('${esc(p.id)}')" style="cursor:pointer"><td>${esc((p.nombre||'').slice(0,20))}</td><td>${p.avance||0}%</td><td>${usd(c.presTot)}</td><td class="${mal?'rojo':''}">${usd(c.realTot)}</td></tr>`;}).join('')}</table>`
        :'<div style="font-size:13px;color:var(--gris-m)">Todavía no hay presupuestos de costos ni gastos cargados.</div>'}
    </div>`}
    <div class="card"><div class="card-title" style="margin-bottom:10px">📦 Por tipo de trabajo</div>
      ${Object.entries(tiposCount).sort((a,b)=>b[1]-a[1]).map(([t,n])=>`<div class="drow"><span class="lbl">${esc(t)}</span><span class="val">${n} proyecto${n>1?'s':''}</span></div>`).join('')||'—'}
    </div>
    <div class="card"><div class="card-title" style="margin-bottom:10px">📈 Avance promedio (en curso)</div>
      <div style="font-size:38px;font-weight:800;color:var(--nar);text-align:center">${avProm}%</div>
      <div class="prog-bar" style="height:16px;margin-top:10px"><div class="prog-fill prog-nar" style="width:${avProm}%"></div></div>
    </div>
    ${desviados.length?`<div class="card" style="border-left:4px solid var(--rojo)">
      <div class="card-title" style="color:var(--rojo);margin-bottom:10px">⚠️ Proyectos desviados (${desviados.length})</div>
      ${desviados.map(p=>`<div class="drow"><span class="lbl">${esc((p.nombre||'').slice(0,22))}</span>
        <span class="val" style="color:var(--rojo)">Real: ${p.avance||0}% / Esp: ${calcAvanceEsperado(p)}%${costoDesviado(p)?' · costo':''}</span></div>`).join('')}
    </div>`:''}
    <div class="card"><div class="card-title" style="margin-bottom:10px">👷 Supervisores y carga</div>
      ${Object.entries(sups).map(([s,x])=>`<div class="drow"><span class="lbl">👷 ${esc(s)}</span>
        <span class="val">${x.n} proyectos${x.d>0?` · <span style="color:var(--rojo)">${x.d} desviados</span>`:''}</span></div>`).join('')||'<div style="font-size:13px;color:var(--gris-m)">Sin supervisores asignados</div>'}
    </div>`;
}

// ════════════════════════════════════════════════
// EXPORTAR / RESPALDO / MIGRACIÓN
// ════════════════════════════════════════════════
function csvq(v){return '"'+String(v??'').replace(/"/g,"'")+'"'}
function exportCSV(){
  let csv='ID,Nombre,Cliente,Tipo,Etapa,Estado,Avance%,AvanceEsperado%,Inicio,Entrega,ValorUSD,PresupuestoCostoUSD,CostoRealUSD,Supervisor,Vendedor,Personas,Deposito,Prioridad,Desviado,Planos,Observaciones\n';
  proyectos.forEach(p=>{const c=costoInfo(p);
    csv+=[csvq(p.id),csvq(p.nombre),csvq(p.cli),csvq(p.tipo),csvq(etapaDe(p)),csvq(p.estado),p.avance||0,calcAvanceEsperado(p),csvq(p.inicio),csvq(p.entrega),
      veoPrecio()?(Number(p.val)||0):'',c.presTot,c.realTot,csvq(supNombre(p)),csvq(p.vend),p.pers||0,csvq(p.dep),csvq(p.pri||'normal'),esDesviado(p)?'SÍ':'NO',(p.planos||[]).length,csvq(p.obs)].join(',')+'\n';});
  downloadFile('﻿'+csv,'BoxTainer_Proyectos_'+hoyISO()+'.csv','text/csv');
}
function exportPersonalCSV(){
  let csv='ID,Nombre,Rol,Telefono\n';
  personal.forEach(pe=>{csv+=`${pe.id},${csvq(pe.nom)},${csvq(pe.rol)},${csvq(pe.tel)}\n`;});
  downloadFile('﻿'+csv,'BoxTainer_Personal_'+hoyISO()+'.csv','text/csv');
}
function downloadFile(content,filename,type){
  // el enlace va al documento y se libera después: algunos navegadores cancelan la descarga si se libera enseguida
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function exportBackup(){
  const data={v:3,fecha:new Date().toISOString(),proyectos:Object.values(todos),personal,contenedores,materiales};
  downloadFile(JSON.stringify(data,null,1),'BoxTainer_Respaldo_'+hoyISO()+'.json','application/json');
  toast('💾 Respaldo descargado');
}
// ════════════════════════════════════════════════
// OVERLAYS
// ════════════════════════════════════════════════
function confirmar(msg){
  return new Promise(res=>{
    document.getElementById('cf-msg').textContent=msg;
    const ov=document.getElementById('m-confirm');
    const fin=v=>{ov.classList.remove('active');res(v)};
    document.getElementById('cf-si').onclick=()=>fin(true);
    document.getElementById('cf-no').onclick=()=>fin(false);
    ov.onclick=e=>{if(e.target===ov)fin(false)};
    ov.classList.add('active');
  });
}
function openOverlay(id){document.getElementById(id).classList.add('active');}
function closeOverlay(id){document.getElementById(id).classList.remove('active');}
document.querySelectorAll('.overlay').forEach(m=>{m.addEventListener('click',e=>{if(e.target===m)m.classList.remove('active');});});

// ════════════════════════════════════════════════
// UN SOLO TOQUE: con mala señal en la obra la gente toca dos veces "Guardar" y se cargaba todo doble
// (dos partes, dos consultas, dos pasos en el recorrido). Mientras una de estas acciones está en curso,
// los toques repetidos se ignoran.
// ════════════════════════════════════════════════
function unaVez(fn){
  let enCurso=false;
  return async function(...a){
    if(enCurso) return;
    enCurso=true;
    try{return await fn.apply(this,a);}finally{enCurso=false;}
  };
}
guardarUpdate=unaVez(guardarUpdate); asignar=unaVez(asignar); moverEtapa=unaVez(moverEtapa);
guardarProy=unaVez(guardarProy); guardarFaltante=unaVez(guardarFaltante); guardarIncidencia=unaVez(guardarIncidencia);
guardarCosto=unaVez(guardarCosto); enviarConsulta=unaVez(enviarConsulta); responderConsulta=unaVez(responderConsulta);
resolverFaltante=unaVez(resolverFaltante); agregarPlanoEnlace=unaVez(agregarPlanoEnlace);

// ════════════════════════════════════════════════
// SPLASH · BANNER IPHONE · INICIO
// ════════════════════════════════════════════════
function hideBanner(){
  try{localStorage.setItem('bxt_installed','1')}catch(e){}
  document.getElementById('install-banner').classList.remove('show');
}
(function init(){
  iniciarNube();
  const ocultarSplash=()=>{
    const s=document.getElementById('pwa-splash'); if(!s) return;
    s.classList.add('hide'); setTimeout(()=>s.remove(),700);
    let ya=null; try{ya=localStorage.getItem('bxt_installed')}catch(e){}
    const standalone=window.navigator.standalone||window.matchMedia('(display-mode: standalone)').matches;
    if(!standalone&&!ya&&/iPhone|iPad|iPod/.test(navigator.userAgent))
      setTimeout(()=>document.getElementById('install-banner').classList.add('show'),3000);
  };
  setTimeout(ocultarSplash,1300);
})();

