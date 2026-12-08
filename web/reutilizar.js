// ════════════════════════════════════════════════
// USAR UN PEDIDO ANTERIOR COMO BASE (pedido de Cristian 3/12)
// El vendedor busca un presupuesto o una orden de compra suya (aunque ya esté en producción o entregada),
// la copia como un presupuesto NUEVO, cambia lo que haga falta (hasta el cliente) y lo pasa a orden de compra.
// - El original no se toca: la copia es otro proyecto, con otra cotización y otro contacto del CRM si es otro cliente.
// - El precio se calcula de nuevo con los insumos de hoy (el aceptado del original queda como estaba).
// - La copia pasa por la aprobación del administrador igual que cualquier presupuesto u orden de compra.
// - Van los croquis del cliente (se pueden quitar). Los planos de arquitectura no: son de ese proyecto.
// ════════════════════════════════════════════════
const REUSO_OC='Orden de compra confirmada';
const reuso={id:null,otro:false,oc:false};
// datos del cliente que se borran si la copia es para otro cliente
const REUSO_CLI=['cli','tel','mail','cuit','loc','maps','mapsOk'];

function puedeReusar(p){return !!(p&&esNota(p)&&puedeCrear()&&puedeVer(p));}

function reusarAbrir(id){
  const p=todos[id]; if(!puedeReusar(p)) return;
  reuso.id=id; reuso.otro=false; reuso.oc=false;
  reusarPintar(); openOverlay(crmModal('m-reusar',250).id);
}
function reusarPintar(){
  const p=todos[reuso.id]; if(!p) return;
  const m=crmModal('m-reusar',250), c=typeof cotDeProy==='function'?cotDeProy(p.id):null;
  // cada opción es una tarjeta que se toca entera (más fácil en el celular que un botón de radio)
  const op=(v,campo,t,s)=>{const on=reuso[campo]===v;
    return `<div class="fila-click" role="radio" aria-checked="${on}" onclick="reuso.${campo}=${v};reusarPintar()" style="border:2px solid ${on?'var(--nar,#E8731A)':'var(--borde)'};border-radius:12px;margin-bottom:6px;padding:10px 12px">
      <div style="min-width:0"><div class="fh-t">${on?'🔘':'⚪'} ${t}</div><div class="fh-s">${s}</div></div></div>`;};
  m.querySelector('.crm-body').innerHTML=`<div class="modal-title">♻️ Usar como base</div>
    <p class="crm-ayuda"><b>${esc(p.nombre||'')}</b>${c?' · presupuesto N° '+esc(c.numero):''}. Se arma un <b>presupuesto nuevo</b> con todo lo que llevaba: lo revisás y cambiás lo que quieras. El original no cambia. El precio se calcula de nuevo con los costos de hoy.</p>
    <div class="fg"><label>¿Para quién?</label>
      ${op(false,'otro','Para el mismo cliente',esc(p.cli||'')+': quedan sus datos (los podés cambiar)')}
      ${op(true,'otro','Para otro cliente','Se borran nombre, teléfono, correo, CUIT y lugar de entrega para cargar los del nuevo')}</div>
    <div class="fg"><label>¿El cliente ya lo confirmó?</label>
      ${op(false,'oc','Todavía no','Queda como presupuesto para mandárselo')}
      ${op(true,'oc','Sí, ya me lo compró','Al guardarlo se abre enseguida como orden de compra confirmada, con el precio nuevo')}</div>
    <div class="flex-btns"><button class="btn btn-sec" onclick="closeOverlay('m-reusar')">Cancelar</button>
      <button class="btn btn-nar" id="reuso-ok" onclick="reusarSeguir()">Seguir →</button></div>`;
}
// Croquis del cliente del pedido original, como archivos nuevos que se suben al guardar la copia
async function reusarCroquis(p){
  const out=[];
  for(const x of (p.planos||[]).filter(x=>(x.nombre||'').startsWith(PREF_CROQUIS)&&x.archivo).slice(0,3)){
    try{const {data,error}=await sb.storage.from('planos').download(x.archivo);
      if(!error&&data) out.push(new File([data],x.nombre.slice(PREF_CROQUIS.length)||'croquis',{type:data.type||'application/octet-stream'}));}
    catch(e){console.error(e);}
  }
  return out;
}
async function reusarSeguir(){
  const p=todos[reuso.id]; if(!p) return;
  const b=document.getElementById('reuso-ok'); if(b){b.disabled=true;b.textContent='Preparando…';}
  const otro=reuso.otro, oc=reuso.oc;
  const ficha=JSON.parse(JSON.stringify(p.ficha));
  // lo que es de ese pedido en particular no se copia: tipo, confirmación del cliente, fecha de entrega y archivos
  Object.assign(ficha,{sol:'Presupuesto',confirmado:false,confirmada:false,fecha:'',archivos:[]});
  if(otro) REUSO_CLI.forEach(k=>ficha[k]=k==='mapsOk'?false:'');
  const archivos=await reusarCroquis(p);
  closeOverlay('m-reusar'); closeOverlay('m-det');
  if(document.getElementById('m-cot')?.classList.contains('active')&&typeof cotCerrar==='function') cotCerrar();
  if(document.getElementById('m-crm')?.classList.contains('active')&&typeof crmCerrar==='function') crmCerrar();
  const c=typeof cotDeProy==='function'?cotDeProy(p.id):null;
  NotaPedido.abrir({titulo:'Presupuesto nuevo',ficha,archivos,cliente:otro?'':p.cli,
    empresa:ficha.empresa||perfiles[myId]?.empresa||'',enviar:cargoComoVentas(),pideValor:veoPrecio(),
    aviso:`♻️ <b>Copia de ${esc(p.nombre||'un pedido anterior')}${c?' (presupuesto N° '+esc(c.numero)+')':''}.</b> El original no cambia. `
      +(otro?'Cargá los datos del cliente nuevo. ':'')+'Revisá todo, poné la fecha de entrega'
      +(archivos.length?' y fijate si los croquis del cliente siguen sirviendo (los podés quitar)':'')+'.'
      +(oc?' Al guardarlo se abre como orden de compra confirmada.':''),
    onGuardar:async(f,o)=>{
      const id=await crearDesdeNota(f,o);
      if(!id) return false;
      // ya lo compró: después de cerrar esta nota, se abre la copia como orden de compra
      if(oc&&!o.borrador&&f.sol==='Presupuesto') setTimeout(()=>reusarAOC(id),400);
      return true;
    }});
}
function reusarAOC(id){
  if(!todos[id]) return;
  if(typeof cotPasarAOC==='function'&&puedeCRM()) cotPasarAOC(id,true);
  else editarNota(id,{sol:REUSO_OC,paso:6});
}
