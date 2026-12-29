// Nota de pedido: asistente de carga para ventas (portado del prototipo aprobado por comercial)
(function(){
const PASOS=['Cliente y pedido','Producto','Distribución','Terminaciones','Aberturas','Instalaciones','Confirmar'];
const MED={'20 DV':[606,244,259],'40 ST':[1219,244,259],'40 HC':[1219,244,290]};
// Productos que son un módulo armado sobre contenedor (llevan distribución de espacios).
// 'Módulo habitacional' es el nombre viejo de 'Módulo habitable': las notas guardadas se pasan solas.
// Razones sociales del grupo (la misma lista está en la migración 0011)
const EMPRESAS=['LT1 SAS','Boxtainers Argentina SAS','Refeer Containers SA','Total Containers SA','Utilbox SAS'];
let revisandoGuardada=false; // true al revisar notas ya guardadas: las viejas no tienen empresa
// Pintura: se controla en tachos de 20 l. Rendimiento supuesto: 100 m² por tacho (dos manos).
const PINT_UNI='tacho 20 l', PINT_M2=100;
const PINT_M2_ITEM='Pintura por m²';   // ítem de costo (migración 0042)
// Plazo mínimo de entrega desde que se carga la nota (días corridos): productos Company 5, el resto 15
const PLAZO_COMPANY=5, PLAZO_RESTO=15;
const esPresu=()=>d.sol==='Presupuesto';
let fecha0='';               // fecha de entrega con la que se abrió la nota
// Una nota que ya salió de ventas (la corrige el líder) no vuelve a exigir el plazo si no se cambia la fecha
const sinCambioFecha=()=>!opts.enviar&&!!fecha0&&d.fecha===fecha0;
// Matera Company y Garita de seguridad Company (Cristian 3/12): productos Company como los otros (plazo, Supervisor Company, receta)
const PROD_MOD=['Módulo habitable','Módulo habitable Company','Oficina','Oficina Company','Matera Company','Garita de seguridad Company','Sanitario','Pañol','Showroom'];
// Productos que se arman sobre un contenedor cortado (Cristian 3/12): la garita va en un 20' cortado a unos 3 m
const PROD_CORTE={'Garita de seguridad Company':{tam:'20 DV',corte:300}};
const conCorte=()=>d.prod==='Contenedor cortado'||!!PROD_CORTE[d.prod];
const esModulo=p=>PROD_MOD.includes(p)||p==='Módulo habitacional';
// Contenedores (paso 2): cada opción fija el producto y, si corresponde, el tamaño, el lado que se conserva y si es open top.
// 'Contenedor' es la venta del contenedor tal cual: distribución, terminaciones, aberturas e instalaciones quedan opcionales.
const CONT={
  'Cortado 20 DV parte trasera':{prod:'Contenedor cortado',tam:'20 DV',lado:'Parte trasera'},
  'Cortado 20 DV puerta original':{prod:'Contenedor cortado',tam:'20 DV',lado:'Puertas originales'},
  'Cortado 40 HC parte trasera':{prod:'Contenedor cortado',tam:'40 HC',lado:'Parte trasera'},
  'Cortado 40 HC puerta original':{prod:'Contenedor cortado',tam:'40 HC',lado:'Puertas originales'},
  'Cortado 20 (3mts)':{prod:'Contenedor cortado',tam:'20 DV',corte:300},
  'Cortado 40 DV PT':{prod:'Contenedor cortado',tam:'40 ST',lado:'Parte trasera'},
  'Cortado 40 DV PO':{prod:'Contenedor cortado',tam:'40 ST',lado:'Puertas originales'},
  'Contenedor 20 DV':{prod:'Contenedor',tam:'20 DV',ot:false},
  'Contenedor 20 DV OT':{prod:'Contenedor',tam:'20 DV',ot:true},
  'Contenedor 40 HC':{prod:'Contenedor',tam:'40 HC',ot:false},
  'Contenedor 40 HC OT':{prod:'Contenedor',tam:'40 HC',ot:true},
  'Contenedor reefers':{prod:'Reefer'}};
const CORTINA='Cortina roller'; // opcional por ventana (Cristian 30/11); se costea con el ítem "Cortina roller" (INS-033)
// Dos caminos al empezar la nota (pedido de Cristian 14/12): construcción modular o contenedor marítimo.
// Contenedor marítimo = se vende tal cual, del stock (enteros, cortados y reefers, identificados por N° de serie):
// no tiene distribución, terminaciones, aberturas ni instalaciones. Con cualquier modificación, aunque sea mínima, es construcción modular.
// Única excepción (pedido de Cristian 16/12): se puede entregar pintado, por fuera, por dentro o las dos caras. El costo es el de
// siempre, "Pintura por m²" × los m² de cada cara que se pinta (m2Cara). Si lleva una puerta o cualquier otra cosa, es construcción modular.
const CAMINOS={modular:'Construcción modular',contenedor:'Venta de contenedor marítimo'};
const soloCont=()=>d.camino==='contenedor';
// en construcción modular también se puede cortar un contenedor (Cristian 14/12)
const CORTADOS=Object.keys(CONT).filter(k=>CONT[k].prod==='Contenedor cortado');
// pasos que el camino contenedor marítimo no muestra
const salta=i=>soloCont()&&i>=2&&i<=5;
const esSolo=p=>p==='Contenedor'||soloCont(); // venta del contenedor sin transformar
const DONDE_PINT=['Exterior','Interior','Exterior e interior'];
const pintaExt=()=>d.pintado==='Sí'&&/^Exterior/.test(d.pDonde||''), pintaInt=()=>d.pintado==='Sí'&&/nterior$/.test(d.pDonde||'')&&d.pDonde!=='Exterior';
// el contenedor marítimo guarda la pintura en los mismos campos que la construcción modular (pExt / pInt), así el costeo es uno solo
function aplicarPintado(){
  if(pintaExt()){if(!d.pExt||d.pExt===SIN_PINT)d.pExt=''}else{d.pExt=SIN_PINT;d.pExtOtro=''}
  if(pintaInt()){if(!d.pInt||d.pInt==='Sin pintura')d.pInt=''}else{d.pInt='Sin pintura';d.pIntOtro=''}
  d.pExtP=false}
// texto de la pintura del contenedor marítimo para el resumen, el PDF y la breve descripción
function pintTxt(){if(!soloCont()||d.pintado!=='Sí')return '';const c=[];
  if(pintaExt())c.push('exterior '+((d.pExt==='Otro'?d.pExtOtro:d.pExt)||'?'));if(pintaInt())c.push('interior '+((d.pInt==='Otro'?d.pIntOtro:d.pInt)||'?'));
  return 'Se entrega pintado: '+c.join(', ')}
// Notas guardadas antes de los dos caminos: un contenedor tal cual sin nada agregado es contenedor marítimo; el resto, construcción modular
function caminoDe(x){if(!x.prod)return '';if(x.prod!=='Contenedor')return 'modular';
  const agregado=(x.espacios||[]).length||(x.ventanas||[]).length||(x.puertas||[]).some(p=>p&&p.tipo);return agregado?'modular':'contenedor'}
// Notas guardadas antes de las opciones de contenedor: se les asigna la opción que corresponde
function contDe(x){if(x.cont&&CONT[x.cont])return x.cont;return Object.keys(CONT).find(k=>{const c=CONT[k];return c.prod===x.prod&&(!c.tam||c.tam===x.tam)&&(!c.lado||c.lado===x.lado)&&(c.corte==null||Number(x.corte)===c.corte)&&(c.ot==null||c.ot===!!x.ot)})||''}
const normProd=x=>{if(x.prod==='Módulo habitacional')x.prod='Módulo habitable';if(!x.camino&&x.prod)x.camino=caminoDe(x);(x.espacios||[]).forEach(banoFijo);normLibre(x);if(x.prod&&!PROD_MOD.includes(x.prod))x.cont=contDe(x);else x.cont='';normAbert(x);return x};
// ---- Tipologías de aberturas y sus limitaciones técnicas ----
// La lista y los máximos los edita el líder o el admin (Materiales → "Limitaciones de aberturas", migración 0022).
// Si la migración no se corrió, se usan estos valores (tabla de Cristian, 24/11). Medidas máximas en mm.
const LIM_DEF=[
  {tipologia:'Puerta ingreso',clase:'puerta',ancho_max_mm:1000,alto_max_mm:null},
  {tipologia:'Puerta ventana corrediza',clase:'puerta',ancho_max_mm:null,alto_max_mm:2300},
  {tipologia:'Ventana corrediza',clase:'ventana'},{tipologia:'Raja',clase:'ventana'},{tipologia:'Ventiluz',clase:'ventana'},
  {tipologia:'Desplazable',clase:'ventana'},{tipologia:'Banderola',clase:'ventana'},{tipologia:'Oscilobatiente',clase:'ventana'}];
let LIM=LIM_DEF;
const PUERTA_ORIG='Original del contenedor';
const tiposPuerta=()=>[...LIM.filter(x=>x.clase==='puerta').map(x=>x.tipologia),PUERTA_ORIG];
const tiposVentana=()=>LIM.filter(x=>x.clase==='ventana').map(x=>x.tipologia);
// Notas cargadas antes: los tipos viejos pasan al nombre de la tabla
const PUERTA_VIEJA={'De abrir':'Puerta ingreso','Corrediza':'Puerta ventana corrediza'};
const VENTANA_VIEJA={'Corrediza':'Ventana corrediza'};
function normAbert(x){(x.puertas||[]).forEach(p=>{if(p&&PUERTA_VIEJA[p.tipo])p.tipo=PUERTA_VIEJA[p.tipo]});(x.ventanas||[]).forEach(v=>{if(v&&VENTANA_VIEJA[v.tipo])v.tipo=VENTANA_VIEJA[v.tipo]})}
// En la lista de materiales (y en Costos) las puertas conservan el nombre de siempre, para no perder los costos cargados
// Líneas y vidrios de ventanas (pedido de Cristian 26/11): Herrero y DVH dejan de ser línea; el DVH pasa a ser tipo de vidrio.
// Las notas viejas con línea Herrero/DVH se siguen mostrando como estaban (listaCon), y una línea DVH vieja cuenta como vidrio DVH.
const LINEAS=['Módena','A30','A40'], VIDRIOS=['Simple','DVH (3+3 / Cam 9)'];
const esDVH=()=>/^DVH/.test(d.vidrio||'')||d.linea==='DVH';
const VENT_M2='Aberturas: ventanas por m² (MO+MAT)', DVH_M2='Aberturas: adicional vidrio DVH por m²';
// Si el cliente no quiere que coloquemos las ventanas pero sí que dejemos los huecos (pedido de Cristian 30/11):
// se cobra solo el bastidor y el corte por m², sin ventana ni vidrio, y no va pedido a la carpintería.
const VENT_INST=['Colocamos las ventanas','Solo el hueco (bastidor y corte)'], HUECO_M2='Aberturas: hueco de ventana por m² (bastidor y corte)';
const soloHueco=()=>d.ventInst===VENT_INST[1];
// toda la melamina (paredes, techo de baño/cocina y revestimiento interior) es un solo concepto, en m² (pedido de Cristian 27/11)
const MELAMINA='Revestimiento melamina 5.5';
const PUERTA_MAT={'Puerta ingreso':'De abrir','Puerta ventana corrediza':'Corrediza'};
const mmTxt=mm=>Number(mm).toLocaleString('es-AR')+' mm';
function limTxt(t){const L=LIM.find(x=>x.tipologia===t);if(!L)return '';const a=[];if(L.ancho_max_mm)a.push('ancho hasta '+mmTxt(L.ancho_max_mm));if(L.alto_max_mm)a.push('alto hasta '+mmTxt(L.alto_max_mm));return a.join(' y ')}
// Medidas que pasan el máximo de su tipología (las medidas de la nota están en cm)
function excesos(o,esPuerta){const L=LIM.find(x=>x.tipologia===o.tipo);if(!L)return [];
  const an=Number(esPuerta?(o.med==='Otra'?o.ancho:o.med):o.ancho)||0, al=Number(esPuerta?(o.med==='Otra'?o.alto:0):o.alto)||0, out=[];
  if(L.ancho_max_mm&&an*10>L.ancho_max_mm)out.push(`el ancho máximo es ${mmTxt(L.ancho_max_mm)} (${L.ancho_max_mm/10} cm) y tiene ${an} cm`);
  if(L.alto_max_mm&&al*10>L.alto_max_mm)out.push(`el alto máximo es ${mmTxt(L.alto_max_mm)} (${L.alto_max_mm/10} cm) y tiene ${al} cm`);
  return out}
const msgExceso=(o,esPuerta,nom)=>{const x=excesos(o,esPuerta);return x.length?`${nom} (${o.tipo.toLowerCase()}): ${x.join(' y ')}`:''};
// Opciones de tipo: si una nota vieja tiene un tipo que ya no está en la lista, se sigue mostrando
const listaCon=(l,v)=>v&&!l.includes(v)?[...l,v]:l;
function avisoLim(o,esPuerta,i,nom){const m=msgExceso(o,esPuerta,nom),t=limTxt(o.tipo);
  return `<div class="err" data-lim="${esPuerta?'p':'v'}${i}" style="${m?'':'display:none'}">⚠️ ${esc(m)}</div>${t?`<div class="auto" style="margin-top:6px">📏 ${esc(o.tipo)}: ${esc(t)}</div>`:''}`}
const nomProd=()=>d.cont||d.prod;
const ESP={bano:'Baño',cocina:'Cocina',habitacion:'Habitación',oficina:'Oficina',libre:'Planta libre'};
const UBI=['Extremo izquierdo','Centro','Extremo derecho'];
// Planta libre (redefinida por Cristian 10/12): no es un espacio como el baño o la cocina. Es la decisión del vendedor de no
// definir ningún espacio: ocupa toda la superficie del contenedor (20, 40 o el largo que tenga) y no se combina con otros.
// Se guarda como un solo espacio {tipo:'libre', ubi:TODO}. No lleva muros ni puertas interiores.
// Las notas viejas que mezclaban planta libre con otros espacios se siguen viendo como antes.
const TODO='Todo el contenedor', LIBRE='libre';
const ESP_DEF=['bano','cocina','habitacion','oficina'];   // los espacios que se ubican en el dibujo
const plantaLibre=()=>d.espacios.length>0&&d.espacios.every(x=>x.tipo===LIBRE);
// Con espacios, las partes que quedan sin ninguno son el resto abierto del contenedor (por ejemplo la matera: cocina y el
// resto abierto, Cristian 10/12): sus ventanas, luces y tomas se cargan en "Resto del contenedor".
const RESTO='Resto del contenedor';
const hayResto=()=>!plantaLibre()&&d.espacios.length>0&&[0,1,2].some(z=>!zonaEsp(z).length);
// Una nota con solo planta libre (una o varias, de antes del 10/12) queda con una sola que ocupa todo el contenedor;
// lo que tenían cargado las partes (luces, tomas, ventanas) pasa a "Planta libre".
function normLibre(f){const e=f.espacios||[];if(!e.length||!e.every(x=>x&&x.tipo===LIBRE))return f;
  const x=e[0];x.ubi=TODO;delete x.pi;f.espacios=[x];f.tab=null;
  if(e.length>1){const el=f.elec||{},suma={};Object.keys(el).filter(k=>/^Planta libre/.test(k)).forEach(k=>{const v=el[k];delete el[k];
      if(!suma.tomas)Object.assign(suma,v,{tomas:0,luces:0});suma.tomas+=Number(v.tomas)||0;suma.luces+=Number(v.luces)||0});
    if(suma.tipo)el['Planta libre']=suma;
    (f.ventanas||[]).forEach(v=>{if(/^Planta libre/.test(v.esp||''))v.esp='Planta libre'})}
  return f}
const PAREDES=['Lateral A','Lateral B','Lado puertas','Lado opuesto'];
const REV_HUM=['Símil mármol','PVC','Melamina','Cerámico'];
const REV_INT=['PVC','Durlock','Fenólico','Melamina','WPC Varillado','Solo pintura','Sin revestimiento'];
const REV_EXT=['Sin revestimiento','Megacold','Chapa prepintada negra','Chapa prepintada blanca','PVC','Siding','WPC Varillado'];
const nuevaPuerta=()=>({tipo:'',med:'',ancho:'',alto:'',pared:'',pos:'',mano:'',prot:''});
const ITEMS={bano:['Inodoro','Bacha','Mueble','Lavamatic','Espejo','Ducha','Mampara','Termotanque','Bidet','Mingitorio'],cocina:['Bacha monocomando','Bajo mesada','Alacena','Cocina eléctrica']};
// Lo mínimo que lleva cada ambiente, ya marcado al agregarlo (pedido de Cristian 27/11): el vendedor suma o saca lo demás.
// Baño: inodoro, lavamatic y vanitory (bacha con grifería + mueble), más tabique y puerta interior.
// La ventana del baño no se agrega sola: el vendedor carga la que quiera en Aberturas (Cristian 15/12).
// Si lleva bidet no va el lavamatic. Cocina: bacha con grifería, bajo mesada y alacena (por metro). Habitación: ventana, tabique y puerta.
// Baño (pedido de Cristian 30/11): en todos los casos lleva inodoro, vanitory (bacha con grifería + mueble), lavamatic y espejo,
// con revestimiento símil mármol. Eso es un solo ítem "Baño" en el costo (su desglose está en Materiales y costos → Ítems de proyectos).
// Opcionales: ducha, mampara y termotanque (más bidet y mingitorio, que ya estaban).
const BANO_FIJO=['Inodoro','Bacha','Mueble','Lavamatic','Espejo'], BANO='Baño', REV_BANO='Símil mármol';
// Baño y cocina: las paredes llevan siempre símil mármol, no es una opción (Cristian 28/12). Los Company siguen con lo de
// su configuración estándar. Las notas que el cliente ya confirmó no cambian solas.
// La cocina lleva siempre bacha con grifería, bajo mesada y alacena: el vendedor solo elige la cocina eléctrica.
const COCINA_FIJO=['Bacha monocomando','Bajo mesada','Alacena'];
const revFijo=()=>!/Company$/.test(d.prod||'');
function fijarHumedos(){if(revFijo()&&!d.confirmado)(d.espacios||[]).forEach(x=>{if(ITEMS[x.tipo])x.rev=REV_BANO;
  if(x.tipo==='cocina'){x.items=Array.isArray(x.items)?x.items:[];COCINA_FIJO.forEach(i=>{if(!x.items.includes(i))x.items.push(i)})}})}
const DEF_ITEMS={bano:BANO_FIJO,cocina:COCINA_FIJO};
// las notas cargadas antes también pasan a tener lo fijo del baño
const banoFijo=x=>{if(x&&x.tipo==='bano'){x.items=Array.isArray(x.items)?x.items:[];BANO_FIJO.forEach(i=>{if(!x.items.includes(i))x.items.push(i)})}return x};
const ITEM_TXT={'Lavamatic':'Lavamatic (ducha higiénica)','Bacha':'Bacha con grifería','Mueble':'Mueble de vanitory','Bacha monocomando':'Bacha con grifería'};
const itemTxt=o=>ITEM_TXT[o]||o;
const ML_COCINA=1.4;   // metros de mesada por defecto (bajo mesada 1,40 × 0,60 y alacena 1,40 × 0,40 de la planilla)
const mlDe=x=>Number(x&&x.ml)>0?Number(x.ml):ML_COCINA;
const cerrados=()=>d.espacios.filter(x=>x.tipo==='bano'||x.tipo==='habitacion').length;   // cada uno lleva tabique y puerta sí o sí
// puertas interiores: una entre cada espacio que no es planta libre, y siempre una por baño y habitación.
// La planta libre no lleva puerta interior (corrección de Cristian 3/12).
const nPuertasInt=()=>{const n=d.espacios.filter(x=>x.tipo!=='libre').length;return Math.max(n>1?n-1:0,cerrados())};
// Revestimientos (interior y exterior): paredes + techo + 10% de desperdicio (pedido de Cristian 27/11: 20' ≈ 66 m², 40' ≈ 125 m²)
const REV_DESP=1.10;
// m² de revestimiento y pintura por cara, interior o exterior (pedido de Cristian 30/11): 10 pies 40 m², 20 pies 65 m², 40 pies 115 m².
// Otra medida: proporcional al de 10 pies, 4 m² por pie de largo (40 m² ÷ 10 pies). Supuesto a confirmar.
const M2_CARA={10:40,20:65,40:115}, M2_POR_PIE=4, PIE_CM=30.48;
const M2_MEL_COMPANY={20:70,40:140,porPie:3.5};   // melamina de paredes en los Company, sin techo (Cristian 3/12)
// Paredes del baño de los Company, tomadas del plano (Cristian 16/12): baño en L de 1,40 × 1,42 + 0,80 × 0,80, contorno 7,24 m × 2,40 m
// de alto, menos puerta y ventiluz, con el 10 % de desperdicio. Va encima de la melamina de los 140 / 70 m².
const M2_BANO_COMPANY=17.3;
const MOB_COMPANY='Mobiliario Company', MOB_INCLUIDO=['Cocina · Bajo mesada','Cocina · Alacena','Sanitario · Mueble'];
function m2Cara(){const pies=largoTot()/PIE_CM;if(!(pies>0))return 0;
  const p=[10,20,40].find(x=>Math.abs(pies-x)/x<=0.06);return p?M2_CARA[p]:Math.round(pies*M2_POR_PIE*100)/100}
// Muros internos del croquis (pedido de Cristian 30/11): cada uno suma USD 120 (insumo "MURO INTERIOR" en Materiales y costos).
// Se cuentan las líneas divisorias que quedan (las borradas no) y los tabiques entre espacios que comparten una parte.
// Cada baño y cada habitación lleva sí o sí el suyo.
// Un muro del croquis cuenta solo si separa espacios: tiene que haber espacios de los dos lados.
// Planta libre (un solo espacio, o todos en la misma zona sin baño ni habitación) no suma muros (Cristian 30/11).
function murosInternos(){if(!d.espacios.length)return 0;const T=tabs();
  // un muro entre cada par de zonas ocupadas seguidas (si una zona del medio está vacía, es parte del espacio de al lado)
  // la planta libre no levanta muros: solo cuentan los otros espacios (si linda con un baño o habitación, ese lleva el suyo)
  const zE=z=>zonaEsp(z).filter(x=>x.tipo!=='libre');
  const occ=[0,1,2].filter(z=>zE(z).length);let n=0;
  for(let i=1;i<occ.length;i++){const ks=[];for(let k=occ[i-1];k<occ[i];k++)ks.push(k);if(ks.some(k=>!T.off[k]))n++}
  [0,1,2].forEach(z=>{const c=zE(z).length;if(c>1)n+=c-1});
  return Math.max(n,cerrados())}
const MURO='Muro interior';
const COLORES=['Blanco','Gris claro','Gris grafito','Negro','Azul','Verde inglés','Otro'];
const SIN_PINT='No lleva'; // pintura exterior: el contenedor queda sin pintar por fuera
// "No lleva" en todas las configuraciones de la nota, también en los Company (pedido de Cristian 8/12).
// Donde ya había una opción equivalente ('Sin revestimiento', 'Sin pintura', 'No') se guarda el valor de siempre
// y solo se muestra como "No lleva"; piso, puertas interiores, línea y revestimientos de baño/cocina guardan 'No lleva'.
// Puertas exteriores, ventanas e instalación eléctrica tienen su tilde: d.sinPuertas, d.sinVentanas, d.sinElec.
const NO='No lleva', SIN_REV='Sin revestimiento';
const lleva=v=>!!v&&v!==NO;
// lo que se sacó al tildar "No lleva" (para devolverlo si se destilda sin salir de la nota)
let guardadoNo={};
let paso=0, intento=false, opts={}, archivos=[], ocupado=false;
// valor de venta de una orden de compra sin presupuesto: obligatorio (pedido de Cristian 27/11). No va en la ficha: la plata no la ven todos
let valVenta='';
// Croquis táctil: qué se va a ubicar al tocar el dibujo ({pon:'bano'|'puerta'|...} o {sel:id|'p0'|'v1'})
let herr={};
const MAX_CROQUIS=3; // archivos del cliente por nota (croquis, planos, fotos)
const cupoCroquis=()=>Math.max(0,MAX_CROQUIS-(opts.croquisPrevios||0));
// Hay un plano o croquis para seguir: el que se sube ahora, uno ya subido (del cliente o de arquitectura)
const hayPlano=()=>!!(archivos.length||opts.croquisPrevios||opts.planosPrevios||d.segunPlano);
// Correo del cliente obligatorio (pedido de ventas 27/11) en las notas nuevas y en las que siguen en ventas.
// Las que ya pasaron de ventas no se frenan por esto (se cargaron cuando era opcional).
const mailObligatorio=()=>!revisandoGuardada&&(!opts.proyectoId||opts.enviar!==false);
// El cliente trajo su propio plano o croquis (archivos de la nota): en el PDF se elige qué dibujo va
const PREF_CLI='Croquis del cliente: ';
const hayPlanoCliente=()=>!!(archivos.length||opts.croquisPrevios);
const PDF_DIB={plano:'El plano del cliente',croquis:'El croquis de la app',ambos:'Los dos'};
// Con "seguir tal cual plano adjunto" las aberturas no son obligatorias: solo se revisan las que se empezaron a cargar
const empezada=p=>!!(p.tipo||p.pared||p.mano||p.med);
const puertasVal=()=>d.segunPlano?d.puertas.filter(empezada):d.puertas;
// Equipos de aire por unidad: lo que cargó ventas o, si no, lo de la planilla de cotización:
// Módulo habitable Company 3, Oficina Company 2, el resto 1 (Cristian 19/11)
function aaPorDefecto(){return d.prod==='Módulo habitable Company'?3:d.prod==='Oficina Company'?2:1}
function aaCant(){const n=Math.floor(Number(d.aaCant));return n>0?n:aaPorDefecto()}
function plazoMin(prod){return /Company$/.test(prod||'')?PLAZO_COMPANY:PLAZO_RESTO}
function fechaMin(dias){const f=new Date();f.setDate(f.getDate()+dias);return f.getFullYear()+'-'+String(f.getMonth()+1).padStart(2,'0')+'-'+String(f.getDate()).padStart(2,'0')}
// Error si la fecha de entrega no respeta el plazo mínimo del producto (solo al cargar o cambiar la fecha)
function errPlazo(){if(revisandoGuardada||!d.fecha||!d.prod||sinCambioFecha())return null;const n=plazoMin(d.prod);
  return d.fecha<fechaMin(n)?`Para ${nomProd()} la entrega es como mínimo a ${n} días: poné la fecha desde el ${fechaMin(n).split('-').reverse().join('/')} (paso 1)`:null}
function nuevo(){return {camino:'',serie:'',pintado:'',pDonde:'',empresa:'',arq:'Sí',sol:'',cli:'',tel:'',mail:'',cuit:'',loc:'',maps:'',mapsOk:false,fecha:'',modelo:'',
  unidades:1,prod:'',cont:'',ot:false,tam:'',motor:'',corte:'',lado:'',largo:'',ancho:'',alto:'',
  espacios:[],tab:null,
  pExt:'',pExtOtro:'',pExtP:false,pInt:'',pIntOtro:'',piso:'',rev:[],revAsig:{},revExt:'',pInterior:'',
  linea:'',vidrio:'',puertas:[nuevaPuerta()],puertaP:false,ventanas:[],segunPlano:false,sinPuertas:false,sinVentanas:false,
  ventInst:'',elec:{},sinElec:false,aa:'',aaFrig:'',aaEsp:'',aaCant:'',termo:'',termoL:'',termoTipo:'',tanque:'',tanqueL:'',
  obs:'',archivos:[],confirmado:false}}
let d=nuevo();
const raiz=()=>document.getElementById('nota');
const $=s=>raiz().querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function ops(key,lista,val,extra=''){return `<div class="ops">${lista.map(o=>`<div class="op ${val===o?'sel':''}" data-k="${key}" data-v="${esc(o)}" ${extra}>${esc(o)}</div>`).join('')}</div>`}
// Opciones con un "No lleva" al principio: noV es el valor que se guarda (el de siempre, si ya existía)
function opsNo(key,lista,val,noV=NO){return `<div class="ops"><div class="op no ${val===noV?'sel':''}" data-k="${key}" data-v="${esc(noV)}">${NO}</div>`+ops(key,lista.filter(o=>o!==noV),val).slice('<div class="ops">'.length)}
// Varias opciones con un "No lleva" que excluye a las demás
function multiNo(key,lista,vals,noV){return `<div class="ops"><div class="op no ${vals.includes(noV)?'sel':''}" data-m="${key}" data-v="${esc(noV)}">${NO}</div>`+multi(key,lista.filter(o=>o!==noV),vals).slice('<div class="ops">'.length)}
function multi(key,lista,vals,lab){return `<div class="ops">${lista.map(o=>`<div class="op ${vals.includes(o)?'sel':''}" data-m="${key}" data-v="${esc(o)}">${esc(lab?lab(o):o)}</div>`).join('')}</div>`}
function noBox(key,lab){return `<label class="chk" style="margin-bottom:8px"><input type="checkbox" data-c="${key}" ${d[key]?'checked':''}> <b>${esc(lab)}</b></label>`}
function confBox(key,val){return `<label class="conf"><input type="checkbox" data-c="${key}" ${val?'checked':''}> A confirmar</label>`}
function setPath(path,v){const ks=path.split('.');let o=d;ks.slice(0,-1).forEach(k=>o=o[k]);o[ks.at(-1)]=v}
const total=()=>d.espacios.length;
const MAX_U=200;
const unidades=()=>Math.max(1,Math.floor(Number(d.unidades))||1);
const cuenta=k=>d.espacios.filter(x=>x.tipo===k).length;
function etiqueta(x){const n=d.espacios.filter(y=>y.tipo===x.tipo);return ESP[x.tipo]+(n.length>1?' '+(n.indexOf(x)+1):'')}
const nid=()=>Math.random().toString(36).slice(2,8);
// Agrega un espacio con lo que lleva por defecto. La habitación trae su ventana (falta elegir pared y medida); el baño no trae ventana.
function nuevoEsp(tipo,ubi){
  if(tipo!==LIBRE&&plantaLibre()){d.espacios=[];d.tab=null;d.ventanas.forEach(v=>{if(v.esp==='Planta libre')v.esp=''});toast('Se sacó la planta libre: ahora el contenedor tiene espacios definidos')}
  const x={id:nid(),tipo,ubi:ubi||'',items:(DEF_ITEMS[tipo]||[]).slice()};if(tipo==='cocina')x.ml=ML_COCINA;if(tipo==='bano'||(tipo==='cocina'&&revFijo()))x.rev=REV_BANO;
  d.espacios.push(x);
  if(tipo==='habitacion'&&!d.sinVentanas)d.ventanas.push({esp:etiqueta(x),med:'',ancho:'',alto:'',tipo:'',pared:'',pos:x.ubi||'',prot:'',auto:x.id});
  return x}
// las ventanas que trajo un espacio siguen su nombre (Baño → Baño 1 cuando se agrega otro)
function syncAuto(){d.ventanas.forEach(v=>{if(!v.auto)return;const x=d.espacios.find(y=>y.id===v.auto);if(x)v.esp=etiqueta(x)})}
const largoTot=()=>Number(d.corte)||Number(d.largo)||0;
const esLateral=p=>p==='Lateral A'||p==='Lateral B';
const anchoPuerta=p=>Number(p.med==='Otra'?p.ancho:p.med)||90;
function revDestinos(){return d.espacios.length?d.espacios.filter(x=>!ITEMS[x.tipo]).map(x=>({k:x.id,n:etiqueta(x)})):UBI.map(u=>({k:u,n:u}))}
function revTexto(){if(!d.rev.length)return '?';if(d.rev.length===1)return d.rev[0].toLowerCase();return revDestinos().map(x=>`${(d.revAsig[x.k]||'?').toLowerCase()} en ${x.n.toLowerCase()}`).join(', ')}
function nomPared(p){return p==='Lado puertas'&&d.prod==='Contenedor cortado'&&d.lado==='Parte trasera'?'lado del corte':esLateral(p)?p:p.toLowerCase()}
function dondeTxt(o){return o.pared?nomPared(o.pared)+(esLateral(o.pared)&&o.pos?', '+o.pos.toLowerCase():'')+distTxt(o):'?'}

function errores(){
  const e=[];
  if(paso===0){if(!d.camino&&!revisandoGuardada)e.push('Elegí qué se vende: construcción modular o contenedor marítimo');if(!d.empresa&&!revisandoGuardada)e.push('Elegí la empresa que vende');if(!d.sol)e.push('Elegí el tipo de solicitud');if(!d.cli.trim())e.push('Falta el cliente');if(!d.tel.trim())e.push('Falta el teléfono');if(!(d.mail||'').trim()){if(mailObligatorio())e.push('Falta el correo del cliente')}else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.mail.trim()))e.push('Revisá el correo del cliente');if(!d.loc.trim())e.push('Falta la dirección de entrega');if(!d.fecha)e.push('Falta la fecha de entrega');else if(!revisandoGuardada&&!d.prod&&!sinCambioFecha()&&d.fecha<fechaMin(PLAZO_COMPANY))e.push(`La entrega es como mínimo a ${PLAZO_COMPANY} días (productos Company) o ${PLAZO_RESTO} días (el resto)`);else{const ep=errPlazo();if(ep)e.push(ep)}}
  if(paso===1){if(!d.prod)e.push('Elegí el producto');{const ep=errPlazo();if(ep)e.push(ep)}if(!d.tam)e.push('Elegí el tamaño');
    if(conCorte()){const c=Number(d.corte);if(!c)e.push('Poné el largo final del corte');else if(c>=Number(d.largo))e.push(`El corte (${c} cm) tiene que ser menor que el largo del contenedor (${d.largo} cm)`)}
    if(d.prod==='Contenedor cortado'){if(!d.lado)e.push('Elegí qué lado se conserva')}
    if(d.prod==='Reefer'&&!d.motor)e.push('Indicá si es con o sin motor');
    if(soloCont()){if(!d.pintado){if(!revisandoGuardada)e.push('Indicá si el contenedor se entrega pintado')}
      else if(d.pintado==='Sí'){if(!d.pDonde)e.push('Elegí qué se pinta: exterior, interior o las dos caras');
        if(pintaExt()){if(!d.pExt)e.push('Elegí el color de la pintura exterior');else if(d.pExt==='Otro'&&!d.pExtOtro.trim())e.push('Escribí el color o código exterior')}
        if(pintaInt()){if(!d.pInt)e.push('Elegí el color de la pintura interior');else if(d.pInt==='Otro'&&!d.pIntOtro.trim())e.push('Escribí el color o código interior')}}}
    const u=Number(d.unidades);if(!Number.isInteger(u)||u<1)e.push('La cantidad de unidades tiene que ser un número entero, 1 o más');else if(u>MAX_U)e.push(`Máximo ${MAX_U} unidades por nota`)}
  if(esSolo(d.prod)&&paso>=2&&paso<=5)return e;
  if(paso===2){d.espacios.forEach(x=>{if(!x.ubi)e.push(`Elegí dónde va ${etiqueta(x).toLowerCase()}`);});if(!revisandoGuardada)e.push(...cortos())}
  if(paso===3){if(!d.pExt&&!d.pExtP)e.push('Elegí la pintura exterior o marcala a confirmar');if(d.pExt==='Otro'&&!d.pExtOtro.trim()&&!d.pExtP)e.push('Escribí el color o código exterior');if(d.pInt==='Otro'&&!d.pIntOtro.trim())e.push('Escribí el color o código interior');if(!d.revExt)e.push('Elegí el revestimiento exterior');if(!d.piso)e.push('Elegí el piso');if(!d.rev.length)e.push('Elegí el revestimiento interior o marcá que no lleva');if(d.rev.length>1)revDestinos().forEach(x=>{if(!d.rev.includes(d.revAsig[x.k]))e.push(`Elegí qué revestimiento va en ${x.n.toLowerCase()}`)});if(nPuertasInt()&&!d.pInterior)e.push('Elegí las puertas interiores o marcá que no lleva')}
  if(paso===4){if(!d.linea&&!d.segunPlano)e.push('Elegí la línea de aberturas o marcá que no lleva');if(d.linea===NO&&d.ventanas.length&&!soloHueco())e.push('Hay ventanas cargadas: elegí la línea o tildá que no lleva ventanas');if(d.ventanas.length&&!soloHueco()&&!d.vidrio&&!esDVH()&&!revisandoGuardada)e.push('Elegí el tipo de vidrio de las ventanas');
    if(!d.puertaP)puertasVal().forEach((p,i)=>{const n=d.puertas.length>1?' '+(i+1):'';if(!p.tipo||!p.pared||!p.mano)e.push(`Completá tipo, pared y apertura de la puerta${n} (o marcá las puertas a confirmar)`);else if(esLateral(p.pared)&&!p.pos)e.push(`Elegí en qué parte del ${p.pared.toLowerCase()} va la puerta${n}`);if(p.med==='Otra'&&(!p.ancho||!p.alto))e.push(`Poné ancho y alto de la puerta${n}`);if(!revisandoGuardada){const m=msgExceso(p,true,'Puerta'+n);if(m)e.push(m)}});
    d.ventanas.forEach((v,i)=>{if(!v.esp||!v.ancho||!v.alto||!v.tipo||!v.pared)e.push(`Completá la ventana ${i+1}`);else if(esLateral(v.pared)&&!v.pos)e.push(`Elegí en qué parte del ${v.pared.toLowerCase()} va la ventana ${i+1}`);if(!revisandoGuardada){const m=msgExceso(v,false,'Ventana '+(i+1));if(m)e.push(m)}});
    const L=largoTot(),A=Number(d.ancho)||244;
    PAREDES.forEach(pa=>{const suma=d.ventanas.filter(v=>v.pared===pa).reduce((s,v)=>s+(Number(v.ancho)||0),0)+d.puertas.filter(p=>p.pared===pa).reduce((s,p)=>s+anchoPuerta(p),0);const max=esLateral(pa)?L-60:A-40;
      if(L&&suma>max)e.push(`Las aberturas del ${nomPared(pa)} suman ${suma} cm y no entran en ${esLateral(pa)?L:A} cm de pared`)})
    if(!revisandoGuardada)e.push(...choquesAb())}
  if(paso===5){if(!d.aa)e.push('Indicá aire acondicionado');if(!d.termo)e.push('Indicá termotanque');if(!d.tanque)e.push('Indicá tanque de agua');if(d.termo==='Sí'&&!d.termoL)e.push('Poné los litros del termotanque');if(d.tanque==='Sí'&&!d.tanqueL)e.push('Poné los litros del tanque')}
  // un presupuesto todavía no lo confirmó el cliente: eso se pide al pasarlo a orden de compra
  if(paso===6&&!esPresu()){if(!d.confirmado)e.push('Marcá que el cliente revisó el pedido');if(opts.pideValor&&!revisandoGuardada&&!(Number(valVenta)>0))e.push('Poné el valor de venta (USD sin IVA): sin precio no se puede revisar la orden de compra')}
  return e;
}
function pendientes(){const p=[];if(d.pExtP)p.push('Pintura exterior');if(d.puertaP)p.push('Puertas exteriores');return p}

function render(){fijarHumedos();agProgramar();
  libreSiVacio();syncAuto();
  if(salta(paso))paso=6;
  const vis=PASOS.map((_,i)=>i).filter(i=>!salta(i));
  $('#np-prog').innerHTML=vis.map(i=>`<span class="${i<=paso?'on':''}"></span>`).join('');
  $('#np-h-sub').textContent=`Paso ${vis.indexOf(paso)+1} de ${vis.length} · ${PASOS[paso]}`;
  $('#np-b-atras').textContent=paso?'← Atrás':'Cancelar';
  $('#np-b-sig').textContent=paso===6?(esPresu()?'Guardar presupuesto ✓':opts.enviar?(d.arq==='No'?'Enviar al líder ✓':'Enviar a arquitectura ✓'):'Guardar nota ✓'):'Siguiente →';
  const errs=intento?errores():[];
  const errHTML=errs.length?`<div class="card" style="border-color:var(--err)">${errs.map(x=>`<div class="err">⚠️ ${esc(x)}</div>`).join('')}</div>`:'';
  let h='';
  if(paso===0){
    if(!d.camino)h=`<div class="paso-t">¿Qué vendés?</div><div class="paso-s">Elegí el camino. Lo podés cambiar después.</div>
    <div class="caminos">
      <button class="camino" data-camino="modular"><span>🏗️</span><b>Construcción modular</b><small>Módulos, oficinas, sanitarios, pañoles, showrooms: todo lo que lleva alguna modificación, aunque sea mínima</small></button>
      <button class="camino" data-camino="contenedor"><span>🚢</span><b>Venta de contenedor marítimo</b><small>El contenedor solo, tal cual está en stock: entero, cortado o reefer, sin modificaciones. Lo único que se puede agregar es entregarlo pintado</small></button>
    </div>`;
    else h=`<div class="paso-t">Cliente y pedido</div><div class="paso-s">El vendedor se completa solo con tu usuario.</div>
    <div class="card camino-elegido"><span>${soloCont()?'🚢':'🏗️'} <b>${esc(CAMINOS[d.camino])}</b></span><button class="x" data-camino="cambiar">Cambiar</button></div>
    ${soloCont()?'':`<div class="card"><div class="lbl">Atajo: empezar desde un modelo <small>opcional</small></div><div class="modelos">
      <div class="modelo ${d.modelo==='oficina'?'sel':''}" data-modelo="oficina"><b>Oficina</b></div>
      <div class="modelo ${d.modelo==='vivienda'?'sel':''}" data-modelo="vivienda"><b>Vivienda</b></div>
      <div class="modelo ${d.modelo==='sanitario'?'sel':''}" data-modelo="sanitario"><b>Sanitario</b></div>
      <div class="modelo ${d.modelo==='otro'?'sel':''}" data-modelo="otro"><b>Otro</b></div></div></div>`}
    <div class="card"><div class="lbl">Empresa que vende</div>${ops('empresa',EMPRESAS,d.empresa)}</div>
    <div class="card"><div class="lbl">Tipo de solicitud</div>${ops('sol',['Presupuesto','Orden de compra confirmada'],d.sol)}</div>
    <div class="card"><div class="lbl">Cliente</div><input type="text" data-i="cli" placeholder="Nombre o razón social *" value="${esc(d.cli)}">
      <div class="fila"><input type="tel" data-i="tel" placeholder="Teléfono *" value="${esc(d.tel)}"></div>
      <div class="fila"><input type="email" data-i="mail" placeholder="Correo electrónico (obligatorio: se le manda el PDF)" autocomplete="off" value="${esc(d.mail||'')}"></div>
      <div class="fila"><input type="text" data-i="cuit" placeholder="CUIT (opcional)" value="${esc(d.cuit)}"></div></div>
    <div class="card"><div class="lbl">Entrega</div><input type="text" data-i="loc" id="np-loc" placeholder="Calle, número, localidad, provincia *" value="${esc(d.loc)}">
      <a class="maps" id="np-maps-a" href="${mapsUrl()}" target="_blank" rel="noopener">📍 Ver en Google Maps</a>
      <div class="fila"><input type="text" data-i="maps" placeholder="Enlace de Google Maps del punto exacto (opcional, ayuda a logística)" value="${esc(d.maps)}"></div>
      <div class="fila"><div><div class="lbl" style="margin:4px 0">Fecha comprometida</div><input type="date" data-i="fecha" min="${sinCambioFecha()?'':fechaMin(d.prod?plazoMin(d.prod):PLAZO_COMPANY)}" value="${esc(d.fecha)}">
        <div style="font-size:12px;color:var(--gris-m,#777);margin-top:4px">Mínimo ${PLAZO_COMPANY} días para productos Company y ${PLAZO_RESTO} días para el resto.</div></div></div></div>`;
  }
  if(paso===1){
    h=`<div class="paso-t">Producto</div><div class="paso-s">Elegí el tipo y el tamaño: las medidas se completan solas.</div>
    ${soloCont()?`<div class="card"><div class="lbl">¿Qué contenedor?</div>${ops('cont',Object.keys(CONT),d.cont)}
      <div class="auto">🚢 Se vende <b>tal cual, sin modificaciones</b>: lo único que se le puede agregar es la pintura. Después de este paso vas directo a revisar con el cliente. Si quiere una puerta, una ventana o cualquier otra modificación, tocá <b>Cambiar</b> en el paso 1 y elegí construcción modular.</div>
      <div class="lbl" style="margin-top:12px">N° de serie <small>opcional · si son varias unidades, separalos con coma</small></div>
      <input type="text" data-i="serie" placeholder="Ej: ABCU 123456-7" autocomplete="off" value="${esc(d.serie||'')}"></div>
    <div class="card"><div class="lbl">¿Se entrega pintado?</div>${ops('pintado',['No','Sí'],d.pintado)}
      ${d.pintado==='Sí'?`<div class="lbl" style="margin-top:12px">¿Qué se pinta?</div>${ops('pDonde',DONDE_PINT,d.pDonde)}
      ${pintaExt()?`<div class="lbl" style="margin-top:12px">Color exterior</div>${ops('pExt',COLORES,d.pExt)}
        ${d.pExt==='Otro'?`<div class="fila"><input type="text" data-i="pExtOtro" placeholder="Color o código (ej: RAL 5010)" value="${esc(d.pExtOtro)}"></div>`:''}`:''}
      ${pintaInt()?`<div class="lbl" style="margin-top:12px">Color interior</div>${ops('pInt',['Blanco','Gris claro','Otro'],d.pInt)}
        ${d.pInt==='Otro'?`<div class="fila"><input type="text" data-i="pIntOtro" placeholder="Color o código (ej: RAL 9002)" value="${esc(d.pIntOtro)}"></div>`:''}`:''}
      ${d.pDonde?`<div class="auto">🎨 Se suma al precio la pintura de ${pintaExt()&&pintaInt()?'las dos caras':pintaExt()?'la cara exterior':'la cara interior'}: ${(m2Cara()*((pintaExt()?1:0)+(pintaInt()?1:0))).toLocaleString('es-AR')} m²${unidades()>1?' por unidad':''}.</div>`:''}`:''}</div>`:`
    <div class="card"><div class="lbl">¿Qué se fabrica?</div>${ops('prod',PROD_MOD,d.cont?'':d.prod)}
      <div class="lbl" style="margin-top:12px">Cortar un contenedor</div>${ops('cont',CORTADOS,d.cont)}
      ${d.cont&&!CORTADOS.includes(d.cont)?`<div class="lbl" style="margin-top:12px">Contenedor de una nota anterior</div>${ops('cont',[d.cont],d.cont)}`:''}
      ${hayEstandar(d.prod)?`<div class="auto">⭐ ${d.estandar===d.prod?'Tiene cargada la <b>configuración estándar Company</b>: revisá los pasos siguientes y cambiá lo que haga falta.':'Este producto tiene <b>configuración estándar Company</b>.'}</div><button class="add" id="np-std" style="margin-top:6px">${d.estandar===d.prod?'↺ Volver a la configuración estándar':'⭐ Cargar la configuración estándar'}</button>`:''}
      ${esSolo(d.prod)?`<div class="auto">Contenedor entero: cargá en los pasos siguientes las modificaciones que lleva (los que no apliquen son opcionales).</div>`:''}</div>`}
    <div class="card"><div class="lbl">Tamaño de contenedor</div>${PROD_CORTE[d.prod]?`<div class="auto">${esc(d.prod)}: contenedor <b>${esc(PROD_CORTE[d.prod].tam)} cortado</b> a unos ${PROD_CORTE[d.prod].corte/100} m.</div>
      <div class="lbl" style="margin-top:10px">Largo final del corte</div><div class="unidad"><input type="number" inputmode="numeric" data-i="corte" placeholder="Largo final" value="${esc(d.corte)}"><b>cm</b></div>`:CONT[d.cont]&&CONT[d.cont].tam?`<div class="auto">Tamaño <b>${esc(d.tam==='40 ST'?'40 DV':d.tam)}</b>${d.ot?' open top':''}, según el contenedor elegido.</div>`:ops('tam',['20 DV','40 ST','40 HC'],d.tam)}
      ${d.tam?`<div class="auto">📏 Medidas exteriores: <b>${d.largo} × ${d.ancho} × ${d.alto} cm</b> (largo × ancho × alto)</div>`:''}</div>
    <div class="card"><div class="lbl">¿Cuántas unidades iguales? <small>si el cliente lleva varias idénticas, cargala una sola vez</small></div>
      <div class="cnt"><button data-um="1" aria-label="Una menos">−</button><input type="number" inputmode="numeric" min="1" max="${MAX_U}" data-i="unidades" value="${esc(d.unidades)}" style="width:80px;text-align:center;font-weight:800"><button data-up="1" aria-label="Una más">+</button></div>
      ${unidades()>1?`<div class="auto">📦 Se fabrican <b>${unidades()} unidades iguales</b>. Todo lo que cargues en los pasos siguientes es para <b>cada una</b>; materiales y costos se multiplican solos.</div>`:''}</div>
    ${d.prod==='Reefer'?`<div class="card"><div class="lbl">Motor</div>${ops('motor',['Con motor','Sin motor'],d.motor)}</div>`:''}
    ${d.prod==='Contenedor cortado'?`<div class="card"><div class="lbl">Corte</div>
      <div class="unidad"><input type="number" inputmode="numeric" data-i="corte" placeholder="Largo final" value="${esc(d.corte)}"><b>cm</b></div>
      ${CONT[d.cont]&&CONT[d.cont].lado?`<div class="auto" style="margin-top:12px">Se conserva: <b>${esc(d.lado.toLowerCase())}</b>.</div>`:`<div class="lbl" style="margin-top:12px">¿Qué parte se conserva?</div>${ops('lado',['Puertas originales','Parte trasera'],d.lado)}`}</div>`:''}`;
  }
  if(paso===2){
    h=`<div class="paso-t">Distribución</div><div class="paso-s">Cada espacio se personaliza por separado. Elegí qué querés poner y tocá en el dibujo dónde va.</div><div class="card">${libreHTML()}</div><div class="card" id="np-croq">${croquisEsp()}</div><div class="card">
    ${ESP_DEF.concat(cuenta(LIBRE)&&!plantaLibre()?[LIBRE]:[]).map(k=>`<div class="esp"><div class="esp-h"><b>${ESP[k]}</b><div class="cnt"><button data-menos="${k}">−</button><span>${cuenta(k)}</span><button data-mas="${k}">+</button></div></div>
      ${d.espacios.filter(x=>x.tipo===k).map(x=>`<div class="sub"><div class="lbl">${esc(etiqueta(x))}: ¿dónde va?</div>${ops('ubi.'+x.id,UBI,x.ubi||'')}${puertaOps(x)}${k==='habitacion'?`<div class="auto" style="margin-top:6px">Ya trae su ventana (elegí medida y pared en Aberturas), tabique y puerta.</div>`:''}
      ${ITEMS[k]?`${k==='bano'?`<div class="auto" style="margin-top:10px">🚽 El baño lleva siempre <b>inodoro, vanitory con grifería, lavamatic (ducha higiénica) y espejo</b>. También tabique y puerta. La ventana del baño, si lleva, se carga en Aberturas.</div><div class="lbl" style="margin-top:10px">Opcionales <small>tocá lo que lleve</small></div>${multi('it.'+x.id,ITEMS.bano.filter(i=>!BANO_FIJO.includes(i)),x.items,itemTxt)}${(x.items||[]).includes('Termotanque')?`<div class="auto" style="margin-top:6px">Los litros y el tipo del termotanque se eligen en Instalaciones.</div>`:''}`:k==='cocina'&&revFijo()&&COCINA_FIJO.every(i=>(x.items||[]).includes(i))?`<div class="auto" style="margin-top:10px">🍳 La cocina lleva siempre <b>bacha con grifería, bajo mesada y alacena</b>.</div><div class="lbl" style="margin-top:10px">Opcional <small>tocalo si lo lleva</small></div>${multi('it.'+x.id,ITEMS.cocina.filter(i=>!COCINA_FIJO.includes(i)),x.items,itemTxt)}`:`<div class="lbl" style="margin-top:10px">¿Qué lleva ${esc(etiqueta(x).toLowerCase())}? <small>tocá todo lo que aplique</small></div>${multi('it.'+x.id,ITEMS[k],x.items,itemTxt)}`}${k==='cocina'?`<div class="lbl" style="margin-top:10px">Metros de mesada <small>bajo mesada y alacena se cotizan por metro</small></div><div class="unidad"><input type="number" inputmode="decimal" step="0.1" min="0.5" data-esml="${esc(x.id)}" value="${esc(x.ml??ML_COCINA)}"><b>m</b></div>`:''}${revFijo()&&x.rev===REV_BANO?`<div class="auto" style="margin-top:10px">${k==='cocina'?'🍳 La cocina':'🚽 El baño'} lleva siempre <b>revestimiento símil mármol</b> en las paredes.</div>`:`<div class="lbl" style="margin-top:10px">Revestimiento de paredes</div>${opsNo('rh.'+x.id,REV_HUM,x.rev||NO)}`}<div class="lbl" style="margin-top:10px">Revestimiento de techo</div>${opsNo('rt.'+x.id,REV_HUM,x.revT||NO)}`:''}</div>`).join('')}</div>`).join('')}
    </div><div class="card"><div class="lbl">Croquis o plano del cliente <small>recomendado · hasta ${MAX_CROQUIS} archivos</small></div>
      ${opts.croquisPrevios?`<div class="auto">Ya ${opts.croquisPrevios===1?'hay 1 archivo subido':'hay '+opts.croquisPrevios+' archivos subidos'} en este proyecto.</div>`:''}
      ${archivos.map((f,i)=>`<div class="auto">📎 ${esc(f.name)}: se sube al guardar <button class="x" data-quitaf="${i}">Quitar</button></div>`).join('')}
      ${archivos.length<cupoCroquis()?`<input type="file" accept="image/*,application/pdf" multiple data-f="1">`:`<div class="aviso" style="text-align:left">Llegaste al máximo de ${MAX_CROQUIS} archivos.</div>`}
      <div class="aviso" style="text-align:left">Una foto de un dibujo a mano alcanza.</div></div>`;
  }
  if(paso===3){
    h=`<div class="paso-t">Terminaciones</div><div class="paso-s">&nbsp;</div>
    <div class="card ${d.pExtP?'pend':''}"><div class="lbl">Pintura exterior ${confBox('pExtP',d.pExtP)}</div>${opsNo('pExt',COLORES,d.pExt,SIN_PINT)}
      ${d.pExt==='Otro'?`<div class="fila"><input type="text" data-i="pExtOtro" placeholder="Color o código (ej: RAL 5010)" value="${esc(d.pExtOtro)}"></div>`:''}</div>
    <div class="card"><div class="lbl">Revestimiento exterior</div>${opsNo('revExt',REV_EXT,d.revExt,SIN_REV)}</div>
    <div class="card"><div class="lbl">Pintura interior</div>${opsNo('pInt',['Blanco','Gris claro','Otro'],d.pInt,'Sin pintura')}
      ${d.pInt==='Otro'?`<div class="fila"><input type="text" data-i="pIntOtro" placeholder="Color o código (ej: RAL 9002)" value="${esc(d.pIntOtro)}"></div>`:''}</div>
    <div class="card"><div class="lbl">Piso</div>${opsNo('piso',['Original','Original epoxy alto tránsito','Original laqueado','Flotante madera','Flotante PVC','Goma','Vinílico'],d.piso)}</div>
    <div class="card"><div class="lbl">Revestimiento interior <small>podés elegir más de uno</small></div>${d.espacios.some(x=>ITEMS[x.tipo])?'<div class="aviso" style="text-align:left;margin:-4px 0 8px">Baños y cocina ya tienen su revestimiento elegido en Distribución.</div>':''}${multiNo('rev',REV_INT,d.rev,SIN_REV)}
      ${d.rev.length>1?`<div class="auto" style="margin-top:12px"><b>Elegiste ${d.rev.length} revestimientos.</b> Indicá cuál va en cada ${d.espacios.length?'espacio':'parte del contenedor'}:</div>${revDestinos().map(x=>`<div class="sub"><div class="lbl">${esc(x.n)}</div>${ops('ra.'+x.k,d.rev,d.revAsig[x.k]||'')}</div>`).join('')}`:''}</div>
    ${nPuertasInt()?`<div class="card"><div class="lbl">Puertas interiores${cerrados()?' <small>cada baño y habitación lleva la suya</small>':''}</div>${opsNo('pInterior',['Aluminio','Chapa contenedor','Madera'],d.pInterior)}</div>`:''}`;
  }
  if(paso===4){
    const espOps=d.espacios.map(etiqueta).concat(hayResto()?[RESTO]:[]);
    h=`<div class="paso-t">Aberturas</div><div class="paso-s">Las puertas son lo que más consultas genera en obra: pared, ubicación y apertura son obligatorias. El dibujo se actualiza con cada abertura.</div>
    ${hayPlano()?`<div class="card ${d.segunPlano?'pend':''}"><label class="chk"><input type="checkbox" data-c="segunPlano" ${d.segunPlano?'checked':''}> <b>Seguir tal cual plano adjunto</b></label>
      <div class="aviso" style="text-align:left">${d.segunPlano?'Puertas y ventanas van como en el plano. Podés avanzar sin cargarlas, o cargar alguna igual si querés dejarla aclarada.':'Si el cliente o arquitectura ya mandaron un plano con las aberturas, tildalo y avanzá sin cargarlas una por una.'}</div></div>`
      :`<div class="aviso" style="text-align:left;margin-bottom:8px">¿Hay un plano con las aberturas? Subilo en Distribución y vas a poder seguirlo tal cual.</div>`}
    <div class="card"><div class="lbl">Línea de aberturas${d.segunPlano?' <small>opcional</small>':''}</div>${opsNo('linea',listaCon(LINEAS,d.linea),d.linea)}</div>
    ${soloHueco()||d.sinVentanas?'':`<div class="card"><div class="lbl">Tipo de vidrio de las ventanas${d.ventanas.length?'':' <small>si hay ventanas</small>'}</div>${ops('vidrio',listaCon(VIDRIOS,d.vidrio),d.vidrio)}</div>`}
    <div class="card" id="np-croqa">${barraAbert()}<div id="np-croqa-d">${abertSVG(true)}</div></div>
    <div class="card ${d.puertaP?'pend':''}"><div class="lbl">Puertas exteriores ${d.sinPuertas?'':`<small>${d.puertas.length} cargada${d.puertas.length>1?'s':''}</small> ${confBox('puertaP',d.puertaP)}`}</div>
      ${noBox('sinPuertas','No lleva puertas exteriores')}
      ${d.sinPuertas?'<div class="aviso" style="text-align:left">No se agrega ninguna puerta exterior.</div>':d.puertas.map((p,i)=>`<div class="abert"><div class="abert-h">Puerta ${i+1} <span style="color:var(--nar)">(P${i+1})</span>${d.puertas.length>1?`<button class="x" data-quitarp="${i}">Quitar</button>`:''}</div>
      <div class="lbl" style="font-weight:600">Tipo</div>${ops('pu.'+i+'.tipo',listaCon(tiposPuerta(),p.tipo),p.tipo)}
      <div class="lbl" style="font-weight:600;margin-top:10px">Medida (ancho)</div>${ops('pu.'+i+'.med',['80','90','Otra'],p.med)}
      ${p.med==='Otra'?`<div class="fila"><div class="unidad"><input type="number" data-pui="${i}.ancho" placeholder="Ancho" value="${esc(p.ancho)}"><b>cm</b></div><div class="unidad"><input type="number" data-pui="${i}.alto" placeholder="Alto" value="${esc(p.alto)}"><b>cm</b></div></div>`:''}
      ${avisoLim(p,true,i,'Puerta'+(d.puertas.length>1?' '+(i+1):''))}
      <div class="lbl" style="font-weight:600;margin-top:10px">Pared <small>mirá el dibujo</small></div>${ops('pu.'+i+'.pared',PAREDES,p.pared)}
      ${esLateral(p.pared)?`<div class="lbl" style="font-weight:600;margin-top:10px">¿En qué parte del ${p.pared.toLowerCase()}?</div>${ops('pu.'+i+'.pos',UBI,p.pos)}`:''}
      <div class="lbl" style="font-weight:600;margin-top:10px">Apertura</div>${ops('pu.'+i+'.mano',['Hacia afuera, bisagra izquierda','Hacia afuera, bisagra derecha','Hacia adentro, bisagra izquierda','Hacia adentro, bisagra derecha'],p.mano)}
      <div class="lbl" style="font-weight:600;margin-top:10px">Protección</div>${ops('pu.'+i+'.prot',['Reja','Postigón','Sin protección'],p.prot)}</div>`).join('')}
      ${d.sinPuertas?'':'<button class="add" id="np-add-p">+ Agregar puerta</button>'}</div>
    <div class="card"><div class="lbl">Ventanas ${d.sinVentanas?'':`<small>${d.ventanas.length} cargadas</small>`}</div>
      ${noBox('sinVentanas','No lleva ventanas')}
      ${d.sinVentanas?'<div class="aviso" style="text-align:left">No se agrega ninguna ventana (tampoco la ventana de las habitaciones).</div>':''}
      ${d.ventanas.length?`<div class="lbl" style="font-weight:600">¿Colocamos las ventanas?</div>${ops('ventInst',VENT_INST,soloHueco()?VENT_INST[1]:VENT_INST[0])}${soloHueco()?'<div class="auto" style="margin-top:6px">Dejamos los huecos con su bastidor, sin ventana ni vidrio. Igual cargá medida y pared de cada una.</div>':''}`:''}
      ${d.ventanas.map((v,i)=>`<div class="abert"><div class="abert-h">Ventana ${i+1} <span style="color:var(--azul)">(V${i+1})</span><button class="x" data-quitar="${i}">Quitar</button></div>
        <div class="lbl" style="font-weight:600">Espacio</div>${ops('v.'+i+'.esp',espOps.length?espOps:['General'],v.esp)}
        <div class="lbl" style="font-weight:600;margin-top:8px">Medida</div>${ops('v.'+i+'.med',['100 × 100','100 × 60','60 × 40 (baño)','Otra'],v.med)}
        ${v.med==='Otra'?`<div class="fila"><div class="unidad"><input type="number" data-vi="${i}.ancho" placeholder="Ancho" value="${esc(v.ancho)}"><b>cm</b></div><div class="unidad"><input type="number" data-vi="${i}.alto" placeholder="Alto" value="${esc(v.alto)}"><b>cm</b></div></div>`:''}
        <div class="lbl" style="font-weight:600;margin-top:8px">Tipo</div>${ops('v.'+i+'.tipo',listaCon(tiposVentana(),v.tipo),v.tipo)}
        ${avisoLim(v,false,i,'Ventana '+(i+1))}
        <div class="lbl" style="font-weight:600;margin-top:8px">Pared <small>mirá el dibujo</small></div>${ops('v.'+i+'.pared',PAREDES,v.pared)}
        ${esLateral(v.pared)?`<div class="lbl" style="font-weight:600;margin-top:8px">¿En qué parte del ${v.pared.toLowerCase()}?</div>${ops('v.'+i+'.pos',UBI,v.pos)}`:''}
        <div class="lbl" style="font-weight:600;margin-top:8px">Protección</div>${ops('v.'+i+'.prot',['Reja','Mosquitero','Sin protección'],v.prot)}
        ${soloHueco()?'':`<div class="lbl" style="font-weight:600;margin-top:8px">Cortina</div>${ops('v.'+i+'.cortina',[CORTINA,'Sin cortina'],v.cortina||'Sin cortina')}`}</div>`).join('')}
      ${d.sinVentanas?'':'<button class="add" id="np-add-v">+ Agregar ventana</button>'}</div>`;
  }
  if(paso===5){
    const esps=d.sinElec?[]:d.espacios.map(etiqueta).concat(hayResto()?[RESTO]:[]);if(!esps.length&&!d.sinElec)esps.push('General');Object.keys(d.elec).forEach(k=>{if(!esps.includes(k))delete d.elec[k]});
    h=`<div class="paso-t">Instalaciones</div><div class="paso-s">${d.sinElec?'Sin instalación eléctrica.':'Tablero y disyuntor van incluidos.'}</div>
    <div class="card"><div class="lbl">Electricidad por espacio</div>${noBox('sinElec','No lleva instalación eléctrica')}${esps.map(e=>{const x=d.elec[e]||(d.elec[e]={tomas:2,luces:1,tipo:'Plafón',luz:'Fría'});return `<div class="esp"><div class="esp-h"><b>${esc(e)}</b></div>
      <div class="fila"><div><div class="lbl" style="font-weight:600">Tomas</div><div class="cnt"><button data-em="${esc(e)}|tomas">−</button><span>${x.tomas}</span><button data-ep="${esc(e)}|tomas">+</button></div></div>
      <div><div class="lbl" style="font-weight:600">Luces</div><div class="cnt"><button data-em="${esc(e)}|luces">−</button><span>${x.luces}</span><button data-ep="${esc(e)}|luces">+</button></div></div></div>
      <div class="fila">${ops('elec.'+e+'.tipo',['Plafón','Tubo LED'],x.tipo)}</div><div class="fila">${ops('elec.'+e+'.luz',['Fría','Cálida'],x.luz)}</div></div>`}).join('')}</div>
    <div class="card"><div class="lbl">Aire acondicionado</div>${opsNo('aa',['Solo pre-instalación','Sí, con equipo'],d.aa,'No')}
      ${d.aa==='Sí, con equipo'?`<div class="fila">${ops('aaFrig',['2.250 fg','3.000 fg','4.500 fg'],d.aaFrig)}</div>`:''}
      ${d.aa&&d.aa!=='No'?`<div class="fila"><div class="lbl" style="margin:4px 0">Cantidad de equipos por unidad${/Company$/.test(d.prod||'')?` <small>(${esc(d.prod)} lleva ${aaPorDefecto()})</small>`:''}</div>
        <input type="number" inputmode="numeric" min="1" max="10" step="1" data-i="aaCant" placeholder="${aaPorDefecto()}" value="${esc(d.aaCant||'')}" style="max-width:120px"></div>`:''}</div>
    <div class="card"><div class="lbl">Termotanque</div>${opsNo('termo',['Sí'],d.termo,'No')}
      ${d.termo==='Sí'?`<div class="fila"><div class="unidad"><input type="number" data-i="termoL" placeholder="Capacidad" value="${esc(d.termoL)}"><b>litros</b></div></div><div class="fila">${ops('termoTipo',['Eléctrico','Gas'],d.termoTipo)}</div>`:''}</div>
    <div class="card"><div class="lbl">Tanque de agua</div>${opsNo('tanque',['Sí'],d.tanque,'No')}
      ${d.tanque==='Sí'?`<div class="fila"><div class="unidad"><input type="number" data-i="tanqueL" placeholder="Capacidad" value="${esc(d.tanqueL)}"><b>litros</b></div></div>`:''}</div>`;
  }
  if(paso===6){
    const pend=pendientes();
    h=`<div class="paso-t">Revisá con el cliente</div><div class="paso-s">Así lo va a leer producción.</div>
    <div class="card res">
      ${resumenCuerpo()}
      ${pend.length?`<p style="margin-top:10px"><span class="tag">A confirmar: ${esc(pend.join(', '))}</span><br><small style="color:var(--tx2)">Se puede enviar a arquitectura, pero no pasa a producción hasta completarlo.</small></p>`:''}
    </div>
    <div id="np-precio"></div>
    ${opts.pideValor&&!esPresu()?`<div class="card"><div class="lbl">💲 Valor de venta <small>obligatorio · USD sin IVA${unidades()>1?', las '+unidades()+' unidades':''}</small></div><input type="number" inputmode="decimal" min="0" id="np-val" placeholder="USD" value="${esc(valVenta)}"></div>`:''}
    <div class="card"><div class="lbl">Observaciones <small>opcional</small></div><textarea data-i="obs" placeholder="Algo que producción tenga que saber">${esc(d.obs)}</textarea></div>
    <div class="card"><div class="lbl">Enviar al cliente para que ${esPresu()?'lo vea':'apruebe'}</div>
      ${hayPlanoCliente()?`<div class="lbl" style="margin-top:2px">¿Qué dibujo va en el PDF? <small>el cliente trajo su plano</small></div>${ops('pdfDibujo',Object.keys(PDF_DIB),d.pdfDibujo||'plano').replace(/>(plano|croquis|ambos)</g,(m,k)=>'>'+PDF_DIB[k]+'<')}`:''}
      <button class="add" id="np-b-pdf" style="border-style:solid">📄 Descargar PDF del ${esPresu()?'presupuesto':'resumen'}</button>
      ${correoBtnHTML()}
      <div class="aviso" style="text-align:left">${esPresu()?'Incluye todo el pedido, los dibujos, los planos o croquis adjuntos y el precio. Mandalo por WhatsApp. Cuando el cliente acepte, desde la nota la pasás a orden de compra confirmada sin volver a cargar nada.':'Incluye todo el pedido, los dos dibujos y los planos o croquis adjuntos. Mandalo por WhatsApp y, cuando el cliente responda que está bien, tildá la confirmación de abajo.'}</div></div>
    ${esPresu()?'':`<div class="card"><label class="chk"><input type="checkbox" id="np-confirmado" ${d.confirmado?'checked':''}> El cliente revisó y confirmó este pedido</label></div>
    <div class="card"><div class="lbl">¿Necesita plano de arquitectura?</div>${ops('arq',['Sí','No'],d.arq||'Sí')}
      <div class="aviso" style="text-align:left">${d.arq==='No'?'La nota va directo al líder de operaciones, sin pasar por arquitectura.':'La nota va a arquitectura para que haga el plano.'}</div></div>`}`;
  }
  $('#np-app').innerHTML=(opts.aviso?`<div class="card pend" style="font-size:13px">${opts.aviso}</div>`:'')+errHTML+h;
  // precio al cliente (lo pinta el cotizador de la app: acá no hay costos)
  if(paso===6&&window.notaPrecio){try{window.notaPrecio.pintar($('#np-precio'),limpio(d),opts)}catch(e){console.error(e)}}
}
// Planta libre o con espacios: la planta libre es una decisión aparte, no un espacio más (Cristian 10/12)
let pideLibre=false;   // hay espacios cargados y el vendedor tocó Planta libre: se le pregunta antes de borrarlos
function libreHTML(){const pl=plantaLibre(),hay=d.espacios.filter(x=>x.tipo!==LIBRE);
  return `<div class="lbl">¿Cómo va el interior?</div>
  <div class="ops"><div class="op ${d.espacios.length&&!pl?'sel':''}" data-libre="no">Con espacios</div><div class="op ${pl?'sel':''}" data-libre="si">Planta libre</div></div>
  <div class="aviso" style="text-align:left;margin-top:6px">Si no elegís ningún espacio, queda en planta libre: el cliente no quiere ningún espacio definido. Ocupa todo el contenedor${d.largo?` (${mTxt(largoInt())} × ${mTxt(anchoInt())} útiles)`:''}, sin muros ni puertas interiores.</div>
  ${pideLibre&&hay.length?`<div class="err" style="margin-top:8px;text-align:left">Con planta libre se sacan los espacios cargados (${esc(hay.map(etiqueta).join(', ').toLowerCase())}) y lo que llevan. ¿Seguís?
    <div class="ops" style="margin-top:8px"><div class="op" data-libre="ok">Sí, planta libre</div><div class="op" data-libre="cancelar">No, dejar los espacios</div></div></div>`:''}`}
// Regla de Cristian 10/12: si no se elige baño, cocina, habitación ni oficina, el módulo es planta libre por defecto
// y se sigue con terminaciones, aberturas, etc. sin frenar. Lo cargado como "General" pasa a la planta libre.
function libreSiVacio(){
  // la que se puso sola se va si el producto deja de ser un módulo (por ejemplo un contenedor tal cual)
  if(!esModulo(d.prod)){if(d.espacios.length===1&&d.espacios[0].porDefecto)d.espacios=[];return}
  if(d.espacios.length)return;
  nuevoEsp(LIBRE,TODO).porDefecto=true;d.tab=null;
  d.ventanas.forEach(v=>{if(!v.esp||v.esp==='General')v.esp='Planta libre'});
  if(d.elec&&d.elec.General&&!d.elec['Planta libre']){d.elec['Planta libre']=d.elec.General;delete d.elec.General}}
function ponerLibre(){const ids=d.espacios.map(x=>x.id);d.espacios=[];d.tab=null;
  d.ventanas=d.ventanas.filter(v=>!ids.includes(v.auto));d.ventanas.forEach(v=>{v.esp='Planta libre'});
  nuevoEsp(LIBRE,TODO);herr={};pideLibre=false}
// el dibujo queda arriba y quieto; lo que se elige va debajo
function croquisEsp(){const c=cortos();return planoSVG(true)+(c.length?`<div class="err" style="margin-top:6px">⚠️ ${esc(c.join('. '))}</div>`:'')+barraEsp()}
// Texto de un espacio para el resumen y el PDF: parte, medidas, puerta interior y sanitarios ubicados a mano
function espDesc(x){const g=geoEsp(x);if(x.ubi===TODO)return `Planta libre: todo el contenedor sin espacios definidos${g?' ('+mTxt(g.largo)+' × '+mTxt(g.ancho)+')':''}`;return `${etiqueta(x)} (${(x.ubi||'?').toLowerCase()}${g?', '+mTxt(g.largo)+' × '+mTxt(g.ancho):''})`}
function puertaTxt(x){const g=geoEsp(x),pu=g&&puertaDe(x,g.i,g.j,g.n);if(!pu)return '';const q=posTxt(pu.pared,pu.pos);return ', puerta interior hacia '+haciaTxt(x,g,pu.pared).toLowerCase()+' '+q[0].toLowerCase()+q.slice(1)}
function sinTabTxt(){const T=tabs();return [0,1].filter(k=>T.off[k]&&tabUsada(k)).map(k=>`. Sin tabique entre ${(nomZona(k)||'el espacio libre').toLowerCase()} y ${(nomZona(k+1)||'el espacio libre').toLowerCase()}`).join('')}
function resumenCuerpo(){
  const espTxt=(d.espacios.map(x=>`${espDesc(x)}${x.items&&x.items.length?' con '+x.items.join(', ').toLowerCase():''}${x.rev?(lleva(x.rev)?', revestimiento '+x.rev.toLowerCase():', sin revestimiento'):''}${x.revT?(lleva(x.revT)?', techo '+x.revT.toLowerCase():', techo sin revestimiento'):''}${x.art&&Object.keys(x.art).length?', sanitarios ubicados como en el dibujo':''}${puertaTxt(x)}`).join('; ')||'sin divisiones')+(hayResto()?'; resto del contenedor abierto':'')+sinTabTxt();
  return `      <h4>Pedido</h4><p>${d.empresa?`Vende <b>${esc(d.empresa)}</b>. `:''}<b>${esc(d.sol||'?')}</b> para <b>${esc(d.cli||'?')}</b>${d.tel||d.mail?` (${esc([d.tel,d.mail].filter(Boolean).join(' · '))})`:''}, entrega en ${esc(d.loc||'?')}${d.maps?' (<a href="'+esc(d.maps)+'" target="_blank" rel="noopener">ubicación</a>)':''} el ${esc(d.fecha?d.fecha.split('-').reverse().join('/'):'?')}.</p>
      <h4>Producto</h4><p>${soloCont()?'Contenedor marítimo, <b>tal cual, sin modificaciones</b>: ':''}${unidades()>1?`<b>${unidades()} unidades iguales</b>, cada una: `:''}${esc(d.cont||((d.prod||'?')+' '+d.tam))}${d.prod==='Contenedor cortado'?`, cortado a ${esc(d.corte)} cm conservando ${esc(d.lado.toLowerCase())}`:PROD_CORTE[d.prod]?`, cortado a ${esc(d.corte)} cm`:''}${d.prod==='Reefer'&&d.cont?' '+esc(d.tam):''}${d.motor?', '+esc(d.motor.toLowerCase()):''}. Medidas exteriores ${esc(d.largo)} × ${esc(d.ancho)} × ${esc(d.alto)} cm.${(d.serie||'').trim()?` N° de serie: <b>${esc(d.serie.trim())}</b>.`:''}${pintTxt()?` <b>${esc(pintTxt())}</b>.`:soloCont()&&d.pintado==='No'?' Sin pintar.':''}</p>${soloCont()?'':`
      <h4>Distribución</h4><p>${esc(espTxt)}.</p>
      <h4>Terminaciones</h4><p>Pintura exterior ${d.pExtP?'<span class="tag">a confirmar</span>':(d.pExt===SIN_PINT?'no lleva':esc((d.pExt==='Otro'?d.pExtOtro:d.pExt)||'?'))}, revestimiento exterior ${d.revExt===SIN_REV?'no lleva':esc((d.revExt||'?').toLowerCase())}, pintura interior ${d.pInt==='Sin pintura'?'no lleva':esc((d.pInt==='Otro'?d.pIntOtro:d.pInt)||'—')}. Piso ${d.piso===NO?'no lleva':esc(d.piso.toLowerCase()||'?')}, revestimiento interior ${d.rev.length===1&&d.rev[0]===SIN_REV?'no lleva':esc(revTexto())}.${nPuertasInt()&&d.pInterior?` Puertas interiores: ${d.pInterior===NO?'no lleva':esc(d.pInterior.toLowerCase())}.`:''}</p>
      <h4>Aberturas</h4><p>${d.segunPlano?'<b>Tal cual plano adjunto.</b> ':''}${d.linea===NO?'Línea de aberturas: no lleva. ':d.linea||!d.segunPlano?`Línea ${esc(d.linea||'?')}. `:''}${soloHueco()&&d.ventanas.length?'<b>Ventanas: solo el hueco con bastidor, sin ventana ni vidrio.</b> ':d.vidrio&&(d.ventanas.length||d.segunPlano)?`Vidrio ${esc(d.vidrio)}. `:''}${d.sinPuertas?'Puertas exteriores: no lleva.':d.puertaP?'Puertas exteriores <span class="tag">a confirmar</span>.':puertasVal().map((p,i)=>`Puerta ${i+1} (P${i+1}): ${esc(p.tipo.toLowerCase())} de ${p.med==='Otra'?esc(p.ancho)+' × '+esc(p.alto):esc(p.med||'?')} cm en ${esc(dondeTxt(p))}, ${esc(p.mano.toLowerCase())}${p.prot?', '+esc(p.prot.toLowerCase()):''}.`).join(' ')}
        ${d.ventanas.length?d.ventanas.map((v,i)=>` Ventana ${i+1} (V${i+1}): ${esc(v.esp)}, ${esc(v.ancho)} × ${esc(v.alto)} cm en ${esc(dondeTxt(v))}, ${esc([(v.tipo||''),(v.prot||''),(!soloHueco()&&v.cortina===CORTINA?CORTINA:'')].filter(Boolean).join(', ').toLowerCase())}.`).join(''):d.segunPlano&&!d.sinVentanas?'':' Ventanas: no lleva.'}</p>
      <h4>Instalaciones</h4><p>${d.sinElec?'Instalación eléctrica: no lleva':Object.entries(d.elec).map(([e,x])=>`${esc(e)}: ${x.tomas} tomas, ${x.luces} luces ${esc(x.tipo.toLowerCase())} ${esc(x.luz.toLowerCase())}`).join(' · ')||'—'}. Aire: ${d.aa==='No'?'no lleva':esc(d.aa||'?')}${d.aa&&d.aa!=='No'?' × '+aaCant():''}${d.aaFrig&&d.aa==='Sí, con equipo'?' '+esc(d.aaFrig):''}. Termotanque: ${d.termo==='No'?'no lleva':esc(d.termo||'?')}${d.termoL?' '+esc(d.termoL)+' l '+esc(d.termoTipo.toLowerCase()):''}. Tanque: ${d.tanque==='No'?'no lleva':esc(d.tanque||'?')}${d.tanqueL?' '+esc(d.tanqueL)+' l':''}.</p>`}`;
}
// Íconos de lo que lleva cada baño o cocina, con la pared en y=0 y hacia y positivo
function icono(n,t,sz){const h=sz,a=sz*.5;switch(n){ // íconos con la pared en y=0, hacia y positivo
    case 'Inodoro':return `<rect x="${-a*.8}" y="1" width="${a*1.6}" height="${h*.28}" rx="1"/><ellipse cx="0" cy="${h*.66}" rx="${a*.7}" ry="${h*.38}"/>`;
    case 'Bidet':return `<ellipse cx="0" cy="${h*.52}" rx="${a*.62}" ry="${h*.44}"/><circle cx="0" cy="${h*.35}" r="${sz*.06}"/>`;
    case 'Mingitorio':return `<rect x="${-a*.6}" y="1" width="${a*1.2}" height="${h*.55}" rx="${a*.5}"/>`;
    case 'Ducha':return `<rect x="${-a}" y="1" width="${sz}" height="${sz}"/><path d="M${-a} 1L${a} ${sz+1}M${a} 1L${-a} ${sz+1}"/>`;
    case 'Lavamatic':return `<rect x="${-a*.9}" y="1" width="${a*1.8}" height="${a*1.8}" rx="1"/><circle cx="0" cy="${a*.9+1}" r="${a*.55}"/>`;
    case 'Vanitory':return `<rect x="${-a*1.1}" y="1" width="${a*2.2}" height="${h*.6}" rx="1" fill="var(--azul-l)"/><ellipse cx="0" cy="${h*.32}" rx="${a*.6}" ry="${h*.18}"/>`;
    case 'Bacha':return `<rect x="${-a}" y="1" width="${sz}" height="${h*.55}" rx="1"/><ellipse cx="0" cy="${h*.3}" rx="${a*.6}" ry="${h*.17}"/>`;
    case 'Mueble':return `<rect x="${-a}" y="1" width="${sz}" height="${h*.5}" rx="1" fill="var(--azul-l)"/>`;
    case 'Espejo':return `<line x1="${-a}" y1="1.5" x2="${a}" y2="1.5" stroke-width="2.4"/>`;
    case 'Bacha monocomando':return `<rect x="${-a*.8}" y="${h*.08}" width="${a*1.6}" height="${h*.42}" rx="1"/>`;
    case 'Cocina eléctrica':return [[-1,-1],[1,-1],[-1,1],[1,1]].map(([i,j])=>`<circle cx="${i*a*.42}" cy="${h*.3+j*a*.42}" r="${a*.28}"/>`).join('');
    default:return `<rect x="${-a}" y="1" width="${sz}" height="${h*.5}" rx="1"/>`}}
// Referencias de los íconos que aparecen en el dibujo (solo los usados)
function leyendaAmb(){const usados=[];d.espacios.forEach(x=>{const it=x.items||[];
    if(x.tipo==='bano'){['Ducha','Inodoro','Bidet','Mingitorio'].forEach(k=>it.includes(k)&&usados.push(k));if(it.includes('Bacha'))usados.push(it.includes('Mueble')?'Vanitory':'Bacha');else if(it.includes('Mueble'))usados.push('Mueble');if(it.includes('Espejo'))usados.push('Espejo')}
    if(x.tipo==='cocina'){['Bacha monocomando','Cocina eléctrica'].forEach(k=>it.includes(k)&&usados.push(k));if(it.includes('Bajo mesada')||it.some(k=>k!=='Alacena'))usados.push('Mesada');if(it.includes('Alacena'))usados.push('Alacena')}});
  const u=[...new Set(usados)];if(!u.length)return '';
  const nom={'Bacha monocomando':'bacha cocina','Cocina eléctrica':'anafe','Vanitory':'vanitory (bacha con mueble)'};
  return `<div class="aviso" style="text-align:left;margin-top:6px;display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center">${u.map(k=>{
    const g=k==='Mesada'?`<rect x="-8" y="1" width="16" height="9" fill="var(--azul-l)" stroke="var(--azul)" stroke-width=".8"/>`:k==='Alacena'?`<rect x="-8" y="1" width="16" height="6" fill="none" stroke="var(--azul)" stroke-width=".8" stroke-dasharray="2 1.5"/>`:`<g fill="none" stroke="var(--azul)" stroke-width="1"${k==='Espejo'?'':''}>${icono(k,'',14)}</g>`;
    return `<span style="display:inline-flex;align-items:center;gap:4px"><svg viewBox="-9 0 18 17" width="18" height="17" data-w="18">${g}</svg>${esc(nom[k]||k.toLowerCase())}</span>`}).join('')}</div>`}
// ---- Medidas del croquis: líneas divisorias movibles ----
// Hay dos líneas divisorias posibles: la 0 (entre extremo izquierdo y centro) y la 1 (entre centro y extremo derecho).
// Se guardan en d.tab = {L: largo interior, p: [cm desde el lado puertas], off: [borrada?]}; sin d.tab quedan en tercios.
// Largo y ancho interior: el exterior menos las paredes (supuesto: 8 cm por pared, con aislación y revestimiento).
// La línea se mueve de a 10 cm y ningún espacio puede quedar más corto que su mínimo (MIN_ESP).
const PARED_CM=8, PASO_TAB=10;
const MIN_ESP={bano:120,cocina:120,habitacion:180,oficina:120,libre:120}, MIN_LIBRE=30;
const largoInt=()=>Math.max(100,(largoTot()||606)-2*PARED_CM);
const anchoInt=()=>Math.max(100,(Number(d.ancho)||244)-2*PARED_CM);
const zonaEsp=i=>d.espacios.filter(e=>e.ubi===UBI[i]);   // la planta libre (ubi TODO) no está en ninguna parte: ocupa todas
const minZona=i=>Math.max(MIN_LIBRE,...zonaEsp(i).map(x=>MIN_ESP[x.tipo]||MIN_LIBRE));
// una línea divisoria existe si separa algún espacio (si los dos lados están libres no hay tabique)
const tabUsada=k=>!plantaLibre()&&!!(zonaEsp(k).length||zonaEsp(k+1).length);
const mTxt=cm=>(Math.round(cm)/100).toFixed(2).replace('.',',')+' m';
const rnd=v=>Math.round(v/PASO_TAB)*PASO_TAB;
function tabs(){const Li=largoInt(),t=d.tab;
  let p=[rnd(Li/3),rnd(2*Li/3)],off=[false,false];
  if(t&&Array.isArray(t.p)){const k=t.L&&t.L!==Li?Li/t.L:1;p=t.p.map(v=>k===1?Number(v)||0:rnd(Number(v)*k));off=[0,1].map(j=>!!(t.off||[])[j])}
  p[0]=Math.max(MIN_LIBRE,Math.min(Li-2*MIN_LIBRE,p[0]));p[1]=Math.max(p[0]+MIN_LIBRE,Math.min(Li-MIN_LIBRE,p[1]));
  return {Li,p,off}}
const largoZona=(T,i)=>[T.p[0],T.p[1]-T.p[0],T.Li-T.p[1]][i];
// Mueve la línea k a v cm (de a 10 cm), sin achicar ningún espacio por debajo de su mínimo. Devuelve si topó.
function moverTab(k,v){const T=tabs();
  let lo=0;for(let z=k;z>=0;z--){lo+=minZona(z);if(z>0&&tabUsada(z-1)){lo+=T.p[z-1];break}}
  let s=0,base=T.Li;for(let z=k+1;z<=2;z++){s+=minZona(z);if(z<2&&tabUsada(z)){base=T.p[z];break}}
  const hi=base-s,pide=rnd(v);let nv=Math.max(lo,Math.min(hi,pide));if(lo>hi)nv=rnd((lo+hi)/2);
  T.p[k]=nv;const j=1-k;
  if(!tabUsada(j)){if(j<k)T.p[j]=Math.max(minZona(0),Math.min(T.p[j],T.p[k]-minZona(1)));else T.p[j]=Math.min(T.Li-minZona(2),Math.max(T.p[j],T.p[k]+minZona(1)))}
  d.tab={L:T.Li,p:T.p,off:T.off};return {tope:nv!==pide}}
const MIN_TXT=()=>`baño y cocina ${mTxt(MIN_ESP.bano)}, oficina ${mTxt(MIN_ESP.oficina)}, habitación ${mTxt(MIN_ESP.habitacion)}`;
// Cortes de las líneas que existen: [0, línea..., largo interior]
function cortesTab(T){return [0,...[0,1].filter(tabUsada).map(k=>T.p[k]),T.Li]}
function nomZona(z){const e=zonaEsp(z);return e.length?e.map(etiqueta).join(' / '):''}
function nomTramo(T,a,b){const n=[0,1,2].filter(z=>{const z0=z?T.p[z-1]:0,z1=z<2?T.p[z]:T.Li;return z0>=a-1&&z1<=b+1}).map(nomZona).filter(Boolean);return n.length?n.join(' + '):'Libre'}
// Geometría del dibujo: bordes de cada parte (zona) y rectángulo de cada espacio (si hay varios en una parte, en franjas)
function geo(X0,X1,Y0,Y1){const T=tabs(),sx=(X1-X0)/T.Li,xb=[X0,X0+T.p[0]*sx,X0+T.p[1]*sx,X1];
  // planta libre: un solo espacio de punta a punta (xb sigue en tercios: es la parte de la pared donde va cada abertura)
  if(plantaLibre()){const x=d.espacios[0],hh=Y1-Y0;
    return {T,xb,libre:true,zonas:UBI.map((u,i)=>i?{i,x:X1,w:0,esp:[],n:0,hh,rects:[]}:{i,x:X0,w:X1-X0,esp:[x],n:1,hh,rects:[{x,j:0,x0:X0,x1:X1,y0:Y0,y1:Y1}]})}}
  const zonas=UBI.map((u,i)=>{const esp=zonaEsp(i),n=esp.length,hh=(Y1-Y0)/(n||1);
    return {i,x:xb[i],w:xb[i+1]-xb[i],esp,n,hh,rects:esp.map((x,j)=>({x,j,x0:xb[i],x1:xb[i+1],y0:Y0+j*hh,y1:Y0+(j+1)*hh}))}});
  return {T,xb,zonas}}
// Medidas de un espacio: largo de su parte × ancho interior (repartido si comparte la parte)
function geoEsp(x){if(x.ubi===TODO)return {i:0,j:0,n:1,largo:largoInt(),ancho:anchoInt()};
  const i=UBI.indexOf(x.ubi);if(i<0)return null;const T=tabs(),esp=zonaEsp(i),n=esp.length;
  return {i,j:esp.indexOf(x),n,largo:largoZona(T,i),ancho:anchoInt()/n}}
function cortos(){const T=tabs();return d.espacios.filter(x=>{const i=UBI.indexOf(x.ubi);return i>=0&&largoZona(T,i)<(MIN_ESP[x.tipo]||0)})
  .map(x=>`${etiqueta(x)} queda de ${mTxt(largoZona(T,UBI.indexOf(x.ubi)))} de largo y el mínimo es ${mTxt(MIN_ESP[x.tipo])}: tocá la línea divisoria y correla`)}
// ---- Puertas interiores ----
// Cada espacio puede llevar una puerta interior en un tabique: 'izq'/'der' (las líneas divisorias, hacia el lado puertas
// o el lado opuesto) o 'arr'/'abj' (el tabique con el espacio de al lado en la misma parte). pos: 'a' cerca del lateral A
// (o del lado puertas), 'c' al centro, 'b' cerca del lateral B (o del lado opuesto). x.pi={pared,pos}; {pared:'no'} sin puerta.
// Si el vendedor no la elige, va donde la ponía el croquis: baños y habitaciones abren a un espacio abierto.
const cerrado=x=>x.tipo==='bano'||x.tipo==='habitacion';
function paredesPuerta(i,j,n){const T=tabs(),o=[];if(i>0&&!T.off[i-1])o.push('izq');if(i<2&&!T.off[i])o.push('der');if(j>0)o.push('arr');if(j<n-1)o.push('abj');return o}
function puertaAuto(x,i,j,esp){if(!cerrado(x))return null;const n=esp.length,abierta=z=>{const e=zonaEsp(z);return !e.length||e.some(y=>!cerrado(y))};let p=null;
  if(j>0&&!cerrado(esp[j-1]))p={pared:'arr',pos:'b'};else if(j<n-1&&!cerrado(esp[j+1]))p={pared:'abj',pos:'b'};
  else if(i===0&&abierta(1))p={pared:'der',pos:'c'};else if(i===2&&abierta(1))p={pared:'izq',pos:'c'};
  else if(i===1)p=abierta(0)?{pared:'izq',pos:'c'}:abierta(2)?{pared:'der',pos:'c'}:null;
  return p&&paredesPuerta(i,j,n).includes(p.pared)?p:null}
function puertaDe(x,i,j,n){if(x.pi){if(x.pi.pared==='no')return null;if(paredesPuerta(i,j,n).includes(x.pi.pared))return {pared:x.pi.pared,pos:x.pi.pos||'c'}}
  return puertaAuto(x,i,j,zonaEsp(i))}
function haciaTxt(x,g,pared){const esp=zonaEsp(g.i);
  const n=pared==='izq'?nomZona(g.i-1):pared==='der'?nomZona(g.i+1):pared==='arr'?etiqueta(esp[g.j-1]):etiqueta(esp[g.j+1]);return n||'el espacio libre'}
function posTxt(pared,pos){const v=pared==='izq'||pared==='der';
  return pos==='a'?(v?'Cerca del lateral A':'Cerca del '+(d.prod==='Contenedor cortado'&&d.lado==='Parte trasera'?'lado del corte':'lado puertas')):pos==='b'?(v?'Cerca del lateral B':'Cerca del lado opuesto'):'Al centro'}
function puertaOps(x){if(x.tipo==='libre')return '';const g=geoEsp(x);if(!g)return '';const ps=paredesPuerta(g.i,g.j,g.n);if(!ps.length)return '';const act=puertaDe(x,g.i,g.j,g.n);
  return `<div class="lbl" style="margin-top:10px">Puerta interior de ${esc(etiqueta(x).toLowerCase())}</div><div class="ops">${ps.map(p=>`<div class="op ${act&&act.pared===p?'sel':''}" data-croq="pi" data-id="${x.id}" data-v="${p}">Hacia ${esc(haciaTxt(x,g,p))}</div>`).join('')}<div class="op ${act?'':'sel'}" data-croq="pi" data-id="${x.id}" data-v="no">Sin puerta</div></div>
  ${act?`<div class="ops" style="margin-top:6px">${['a','c','b'].map(q=>`<div class="op ${act.pos===q?'sel':''}" data-croq="pip" data-id="${x.id}" data-v="${q}">${esc(posTxt(act.pared,q))}</div>`).join('')}</div>`:''}`}
// ---- Artefactos del baño movibles ----
// x.art = {Inodoro:{pared:'arr'|'abj'|'izq'|'der', f:0..1 a lo largo de esa pared}}. Bacha, vanitory y mueble son 'Lavatorio'.
const artKey=k=>k==='Bacha'||k==='Vanitory'||k==='Mueble'?'Lavatorio':k;
const artDe=(x,k)=>x.art&&x.art[artKey(k)];
function piezasBano(x){const it=x.items||[],hay=k=>it.includes(k);const p=['Ducha','Inodoro','Bidet','Mingitorio'].filter(hay);
  if(hay('Bacha'))p.push(hay('Mueble')?'Vanitory':'Bacha');else if(hay('Mueble'))p.push('Mueble');return p}   // el Lavamatic es la ducha higiénica del inodoro: no se dibuja aparte
function artTf(a,x0,x1,y0,y1,sz){const m=sz*.6+2,cl=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  if(a.pared==='arr'||a.pared==='abj'){const cx=cl(x0+a.f*(x1-x0),x0+m,x1-m);return a.pared==='arr'?`translate(${cx} ${y0})`:`translate(${cx} ${y1}) rotate(180)`}
  const cy=cl(y0+a.f*(y1-y0),y0+m,y1-m);return a.pared==='izq'?`translate(${x0} ${cy}) rotate(-90)`:`translate(${x1} ${cy}) rotate(90)`}
// Dibuja cada espacio dentro del contenedor visto desde arriba: tabiques (en la posición de las líneas divisorias),
// puertas interiores y lo que lleva cada baño o cocina (inodoro, vanitory, ducha, mesada...). Cada espacio ocupa su zona (UBI);
// si hay varios en la misma zona se reparten en franjas. Es un esquema: el largo de cada parte es proporcional, el ancho no.
// Los artefactos que el vendedor no movió van contra la pared exterior, empezando lejos de la puerta.
function ambientesSVG(X0,X1,Y0,Y1,fs,tactil){
  const G=geo(X0,X1,Y0,Y1),T=G.T,ln='var(--tx2)',az='var(--azul)';let s='';
  const ic=icono;
  const huecos={1:[],2:[]}; // puertas en los tabiques entre zonas (x = xb[i])
  const hh_={}; // puertas en los tabiques entre franjas de una misma zona ('zona|franja' de abajo)
  G.zonas.forEach(Z=>{const {i,esp,n,hh}=Z,zx=Z.x,w=Z.w;if(!n)return;
    esp.forEach((x,j)=>{const y0=Y0+j*hh,y1=y0+hh;
      const pu=puertaDe(x,i,j,n);
      const lado=pu&&pu.pared==='der'?1:pu&&pu.pared==='izq'?-1:0;
      if(lado){const bx=zx+(lado>0?w:0),adentro=-lado,g=Math.min(hh*.62,20,w*.8),ga=pu.pos==='a'?y0+3:pu.pos==='b'?y1-3-g:(y0+y1)/2-g/2;huecos[lado>0?i+1:i].push([ga,ga+g]);
        s+=`<path d="M${bx} ${ga}L${bx+adentro*g} ${ga}" stroke="${ln}" stroke-width="1.5"/><path d="M${bx+adentro*g} ${ga}A${g} ${g} 0 0 ${adentro>0?1:0} ${bx} ${ga+g}" fill="none" stroke="${ln}" stroke-dasharray="2 2"/>`}
      if(pu&&!lado){const arr=pu.pared==='arr',g=Math.min(hh*.8,w*.3,20),by=arr?y0:y1,dn=arr?1:-1,ga=pu.pos==='a'?zx+3:pu.pos==='c'?zx+w/2-g/2:zx+w-g-3;hh_[i+'|'+(arr?j:j+1)]=[ga,ga+g];
        s+=`<path d="M${ga} ${by}L${ga} ${by+dn*g}" stroke="${ln}" stroke-width="1.5"/><path d="M${ga} ${by+dn*g}A${g} ${g} 0 0 ${dn>0?0:1} ${ga+g} ${by}" fill="none" stroke="${ln}" stroke-dasharray="2 2"/>`}
      const it=x.items||[];let pzs=[];
      if(x.tipo==='bano')pzs=piezasBano(x);
      else if(x.tipo==='cocina')pzs=['Bacha monocomando','Cocina eléctrica'].filter(k=>it.includes(k));
      const abajo=n>1&&j===n-1, wy=abajo?y1:y0, dy=abajo?-1:1;
      const conMesada=x.tipo==='cocina'&&(it.includes('Bajo mesada')||pzs.length), conAlacena=x.tipo==='cocina'&&it.includes('Alacena');
      const libres=pzs.filter(k=>!artDe(x,k)),nSlots=Math.max(libres.length,conMesada||conAlacena?1:0),nTot=Math.max(pzs.length,nSlots,1);
      const sz=Math.max(5,Math.min(16,hh*.42,(w-12-(lado?8:0))/(nTot*1.3))),paso=sz*1.3;
      const pieza=(tf,k)=>{s+=`<g transform="${tf}" fill="none" stroke="${az}" stroke-width="1"><title>${esc(etiqueta(x))}: ${esc(k.toLowerCase())}</title>${ic(k,x.tipo,sz)}</g>`;
        if((k==='Vanitory'||k==='Bacha')&&it.includes('Espejo'))s+=`<g transform="${tf}" stroke="${az}"><title>espejo</title>${ic('Espejo',x.tipo,sz)}</g>`};
      let ty=(y0+y1)/2+fs*.35;
      if(nSlots){const largo=nSlots*paso;
        // si la puerta está a la derecha, se arranca desde la izquierda y al revés
        const x0=lado>0?zx+5:zx+w-5-largo;
        if(conMesada)s+=`<rect x="${x0}" y="${abajo?wy-sz*.62:wy}" width="${largo}" height="${sz*.62}" fill="var(--azul-l)" stroke="${az}" stroke-width=".8"><title>${esc(etiqueta(x))}: mesada</title></rect>`;
        if(conAlacena)s+=`<rect x="${x0}" y="${abajo?wy-sz*.35:wy}" width="${largo}" height="${sz*.35}" fill="none" stroke="${az}" stroke-width=".8" stroke-dasharray="2 1.5"><title>${esc(etiqueta(x))}: alacena</title></rect>`;
        libres.forEach((k,q)=>pieza(`translate(${x0+paso*(q+.5)} ${wy}) scale(1 ${dy})`,k));
        ty=abajo?y0+Math.min(hh*.42,fs+3):Math.max(y0+sz+fs*.9,y1-hh*.25)}
      // los que el vendedor ubicó a mano, contra la pared que eligió
      pzs.filter(k=>artDe(x,k)).forEach(k=>pieza(artTf(artDe(x,k),zx,zx+w,y0,y1,sz),k));
      const nom=etiqueta(x),f2=Math.max(5,Math.min(fs,hh*.34,(w-4)/(nom.length*.62))),tx=zx+w/2+(lado?-lado*4:0);
      // medidas del espacio debajo del nombre (si entra)
      const g=geoEsp(x),med=g?(g.largo/100).toFixed(2).replace('.',',')+' × '+(g.ancho/100).toFixed(2).replace('.',','):'';
      const f3=Math.min(f2*.85,(w-4)/((med.length+2)*.56));let ty2=ty+f2*.95;
      if(med&&hh>=44&&f3>=5){if(ty2>y1-2){ty-=ty2-(y1-2);ty2=y1-2}}
      s+=`<text x="${tx}" y="${ty}" text-anchor="middle" font-size="${f2}" font-weight="700" fill="var(--tx)">${esc(nom)}</text>`;
      if(med&&hh>=44&&f3>=5)s+=`<text x="${tx}" y="${ty2}" text-anchor="middle" font-size="${f3}" fill="var(--tx2)">${med} m</text>`});
    // tabiques entre franjas de la misma zona, con el hueco de la puerta si hay
    for(let j=1;j<n;j++){const y=Y0+j*hh,gp=hh_[i+'|'+j];
      s+=gp?`<line x1="${zx}" y1="${y}" x2="${gp[0]}" y2="${y}" stroke="${ln}" stroke-width="1.5"/><line x1="${gp[1]}" y1="${y}" x2="${zx+w}" y2="${y}" stroke="${ln}" stroke-width="1.5"/>`
        :`<line x1="${zx}" y1="${y}" x2="${zx+w}" y2="${y}" stroke="${ln}" stroke-width="1.5"/>`}});
  // tabiques entre zonas: llenos si separan algún espacio (con el hueco de las puertas), punteados si no.
  // Una línea borrada no lleva tabique: queda punteada suave (naranja en pantalla, para poder volver a ponerla).
  if(!G.libre)[1,2].forEach(i=>{const x=G.xb[i],k=i-1;
    if(!tabUsada(k)){s+=`<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" stroke="${ln}" stroke-dasharray="4 4" opacity=".6"/>`;return}
    if(T.off[k]){s+=`<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" stroke="${tactil?'var(--nar)':ln}" stroke-dasharray="2 4" opacity="${tactil?.8:.35}"/>`;return}
    let y=Y0;huecos[i].sort((a,b)=>a[0]-b[0]).forEach(([a,b])=>{if(a>y)s+=`<line x1="${x}" y1="${y}" x2="${x}" y2="${a}" stroke="${ln}" stroke-width="1.5"/>`;y=Math.max(y,b)});
    if(y<Y1)s+=`<line x1="${x}" y1="${y}" x2="${x}" y2="${Y1}" stroke="${ln}" stroke-width="1.5"/>`});
  return s;
}
// Nombres de las partes debajo del dibujo, centrados en cada parte (abreviados si la parte es angosta)
function nombresZonas(G,y,fs,sub){const L=[['Extremo izquierdo','Ext. izq.'],['Centro','Centro'],['Extremo derecho','Ext. der.']];
  if(G.libre){const a=G.xb[0],b=G.xb[3];return `<text x="${(a+b)/2}" y="${y}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="var(--tx)">Planta libre: todo el contenedor</text>`+
    (sub?[[a,sub[0]],[b,sub[2]]].map(([x,t],q)=>t?`<text x="${x}" y="${y+15}" text-anchor="${q?'end':'start'}" font-size="${fs*.875}" fill="var(--tx2)">${t}</text>`:'').join(''):'')}
  return G.zonas.map(Z=>{const cx=Z.x+Z.w/2,t=Z.w>=fs*8.4?L[Z.i][0]:Z.w>=fs*4.4?L[Z.i][1]:'';if(!t)return '';
    return `<text x="${cx}" y="${y}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="var(--tx)">${t}</text>`+(sub&&sub[Z.i]&&Z.w>=fs*6?`<text x="${cx}" y="${y+15}" text-anchor="middle" font-size="${fs*.875}" fill="var(--tx2)">${sub[Z.i]}</text>`:'')}).join('')}
function planoSVG(tactil){
  const X0=24,X1=336,Y0=46,Y1=118,G=geo(X0,X1,Y0,Y1),T=G.T;
  const linea='var(--tx2)';
  const puertas=d.prod==='Contenedor cortado'&&d.lado==='Parte trasera'?false:true;
  // cota: metros de cada tramo entre las líneas divisorias que existen
  const c=cortesTab(T),px=cm=>X0+cm/T.Li*(X1-X0),yc=Y1+11;let cota='';
  for(let q=0;q<c.length-1;q++){const a=px(c[q]),b=px(c[q+1]),f=Math.min(10.5,(b-a)/3.4);
    cota+=`<line x1="${a}" y1="${yc}" x2="${b}" y2="${yc}" stroke="${linea}" stroke-width=".8"/><line x1="${a}" y1="${yc-4}" x2="${a}" y2="${yc+4}" stroke="${linea}" stroke-width=".8"/><line x1="${b}" y1="${yc-4}" x2="${b}" y2="${yc+4}" stroke="${linea}" stroke-width=".8"/>`+
      (f>=5?`<text x="${(a+b)/2}" y="${yc+12}" text-anchor="middle" font-size="${f}" font-weight="700" fill="var(--nar)">${mTxt(c[q+1]-c[q])}</text>`:'')}
  return `<div class="lbl">Ubicación de los espacios <small>vista desde arriba · medidas interiores</small></div>
  <svg viewBox="0 0 360 200" width="100%" role="img" aria-label="Contenedor visto desde arriba con lado puertas a la izquierda" style="display:block;font-family:inherit">
    <text x="180" y="18" text-anchor="middle" font-size="11" fill="var(--tx2)">${d.tam?esc(d.tam==='40 ST'?'40 DV':d.tam)+' · ':''}${d.largo?esc(d.corte||d.largo)+' cm de largo · '+mTxt(T.Li)+' útiles adentro':'contenedor'}</text>
    ${G.zonas.map(Z=>`<rect x="${Z.x}" y="${Y0}" width="${Z.w}" height="${Y1-Y0}" fill="${Z.n?'var(--nar-l)':'none'}"/>`).join('')}
    <rect x="${X0}" y="${Y0}" width="${X1-X0}" height="${Y1-Y0}" fill="none" stroke="${linea}" stroke-width="2" rx="2"/>
    ${ambientesSVG(X0,X1,Y0,Y1,11.5,tactil)}
    ${puertas?`<rect x="${X0-6}" y="${Y0+4}" width="6" height="${(Y1-Y0)/2-6}" fill="var(--nar)"/><rect x="${X0-6}" y="${(Y0+Y1)/2+2}" width="6" height="${(Y1-Y0)/2-6}" fill="var(--nar)"/>
    <text x="10" y="${(Y0+Y1)/2}" transform="rotate(-90 10 ${(Y0+Y1)/2})" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--nar)">PUERTAS</text>`:''}
    ${cota}
    ${nombresZonas(G,Y1+44,12,[puertas?'lado puertas':'lado del corte','','lado opuesto'])}
    ${tactil?capaEsp(G,X0,X1,Y0,Y1):''}
  </svg>${leyendaAmb()}`;
}
function abertSVG(tactil){
  const X0=44,X1=316,Y0=58,Y1=128,G=geo(X0,X1,Y0,Y1),L=largoTot()||606,A=Number(d.ancho)||244,esc2=(X1-X0)/L,ln='var(--tx2)';
  const cortado=d.prod==='Contenedor cortado'&&d.lado==='Parte trasera';
  const todas=tramosAb().map(x=>{const esP=x.ref[0]==='p';return {...x,cod:(esP?'P':'V')+(+x.ref.slice(1)+1),col:esP?'var(--nar)':'var(--azul)'}});
  let marcas='';
  todas.forEach(o=>{const pa=o.pa,ex=tieneCm(o.o);
    // mientras se arrastra: la distancia al comienzo de la pared, al lado de la abertura
    if(tactil&&herr.arr===o.ref&&ex){const lat=esLateral(pa),t=mTxt(o.ini),cx=lat?X0+(o.ini+o.an/2)*esc2:(pa==='Lado puertas'?X0+34:X1-34),cy=lat?(pa==='Lateral A'?Y0+20:Y1-12):Y0+(o.ini+o.an/2)*(Y1-Y0)/A+4;
      marcas+=`<rect x="${cx-27}" y="${cy-12}" width="54" height="17" rx="8" fill="#fff" stroke="${o.ref[0]==='p'?'var(--nar)':'var(--azul)'}"/><text x="${cx}" y="${cy+1}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--tx)">${t}</text>`}
    if(esLateral(pa)){const cx=X0+(o.ini+o.an/2)*esc2;const lw=ex?Math.max(14,o.an*esc2):Math.max(14,Math.min(o.zw*esc2-4,o.an*esc2));const y=pa==='Lateral A'?Y0:Y1;
      o.cx=cx;o.cy=y;marcas+=`<rect x="${cx-lw/2}" y="${y-4}" width="${lw}" height="8" rx="2" fill="${o.col}"/><text x="${cx}" y="${pa==='Lateral A'?y-9:y+18}" text-anchor="middle" font-size="11" font-weight="700" fill="${o.col}">${o.cod}</text>`}
    else{const sy=(Y1-Y0)/A,cy=Y0+(o.ini+o.an/2)*sy;const lh=ex?Math.max(12,o.an*sy):Math.max(12,Math.min(o.zw*sy-4,o.an*sy));const x=pa==='Lado puertas'?X0:X1;
      o.cx=x;o.cy=cy;marcas+=`<rect x="${x-4}" y="${cy-lh/2}" width="8" height="${lh}" rx="2" fill="${o.col}"/><text x="${pa==='Lado puertas'?x-7:x+7}" y="${cy+4}" text-anchor="${pa==='Lado puertas'?'end':'start'}" font-size="11" font-weight="700" fill="${o.col}">${o.cod}</text>`}});
  return `<div class="lbl">Dónde va cada abertura <small>vista desde arriba</small></div>
  <svg viewBox="0 0 360 196" width="100%" role="img" aria-label="Contenedor visto desde arriba con sus cuatro paredes y las aberturas cargadas" style="display:block;font-family:inherit">
    <text x="180" y="22" text-anchor="middle" font-size="12" font-weight="700" fill="var(--tx)">Lateral A</text>
    <rect x="${X0}" y="${Y0}" width="${X1-X0}" height="${Y1-Y0}" fill="none" stroke="${ln}" stroke-width="2" rx="2"/>
    ${ambientesSVG(X0,X1,Y0,Y1,10.5)}
    ${marcas}
    <text x="16" y="${(Y0+Y1)/2}" transform="rotate(-90 16 ${(Y0+Y1)/2})" text-anchor="middle" font-size="11" font-weight="700" fill="var(--nar)">${cortado?'Lado del corte':'Lado puertas'}</text>
    <text x="344" y="${(Y0+Y1)/2}" transform="rotate(90 344 ${(Y0+Y1)/2})" text-anchor="middle" font-size="11" font-weight="700" fill="var(--tx)">Lado opuesto</text>
    <text x="180" y="${Y1+40}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--tx)">Lateral B</text>
    ${[0,1,2].map(i=>{const w=G.xb[i+1]-G.xb[i],t=w>=52?['extremo izq.','centro','extremo der.'][i]:w>=30?['ext. izq.','centro','ext. der.'][i]:'';return t?`<text x="${G.xb[i]+w/2}" y="${Y1+58}" text-anchor="middle" font-size="9.5" fill="var(--tx2)">${t}</text>`:''}).join('')}
    ${tactil?capaAbert(todas,X0,X1,Y0,Y1):''}
  </svg>
  <div class="aviso" style="text-align:left;margin-top:4px"><b style="color:var(--nar)">P</b> puertas · <b style="color:var(--azul)">V</b> ventanas. Lateral A es el que queda a la izquierda parado en el lado puertas mirando hacia adentro.</div>`+leyendaAmb();
}
// ---- Croquis táctil: ubicar espacios y aberturas tocando el dibujo con el dedo ----
// Las capas son rectángulos transparentes encima del dibujo; solo se agregan en pantalla (no en el PDF).
function barraTab(){const k=herr.tab,T=tabs(),c=cortesTab(T),q=c.indexOf(T.p[k]);
  const izq=c[q]-c[q-1],der=c[q+1]-c[q],nI=nomTramo(T,c[q-1],c[q]),nD=nomTramo(T,c[q],c[q+1]);
  const conBano=zonaEsp(k).concat(zonaEsp(k+1)).some(x=>x.tipo==='bano');
  return `<div class="croq-bar sel"><div class="croq-t"><b>Línea divisoria${T.off[k]?' (borrada: no lleva tabique)':''}</b><br>${esc(nI)}: <b>${mTxt(izq)}</b> · ${esc(nD)}: <b>${mTxt(der)}</b><br><small>Arrastrala con el dedo o usá los botones. Se mueve de a 10 cm. Mínimos: ${MIN_TXT()}.</small></div>
    <div class="ops"><div class="op" data-croq="tabm" data-v="-10">◀ 10 cm</div><div class="op" data-croq="tabm" data-v="10">10 cm ▶</div></div>
    <div class="fila" style="align-items:center"><div class="lbl" style="margin:0;flex:1">${esc(nI)} mide</div><div class="unidad" style="flex:1"><input type="number" inputmode="numeric" step="10" data-tabcm="${k}" value="${izq}"><b>cm</b></div></div>
    <div class="ops" style="margin-top:8px">${conBano&&!T.off[k]?'':`<div class="op" data-croq="taboff">${T.off[k]?'Volver a poner la línea':'Borrar la línea'}</div>`}<div class="op" data-croq="listo">Listo</div></div>
    ${conBano&&!T.off[k]?'<div class="aviso" style="text-align:left;margin-top:6px">Esta línea es tabique de un baño: no se puede borrar.</div>':''}</div>`}
function artNom(x,k){return k==='Lavatorio'?((x.items||[]).includes('Bacha')?((x.items||[]).includes('Mueble')?'Vanitory':'Bacha'):'Mueble'):k}
function barraEsp(){
  if(herr.tab!=null)return barraTab();
  const sel=herr.sel&&d.espacios.find(x=>x.id===herr.sel);
  if(sel){const g=geoEsp(sel),keys=sel.tipo==='bano'?[...new Set(piezasBano(sel).map(artKey))]:[];
    const txt=herr.mov?`Tocá dentro de ${esc(etiqueta(sel).toLowerCase())} dónde va <b>${esc(artNom(sel,herr.mov).toLowerCase())}</b>: se pega a la pared más cercana.`
      :`Tocá otra parte del dibujo para moverlo. Para cambiar sus medidas, tocá o arrastrá la línea divisoria (⇆).`;
    if(sel.ubi===TODO)return `<div class="croq-bar sel"><div class="croq-t"><b>Planta libre</b>${g?` · ${mTxt(g.largo)} × ${mTxt(g.ancho)}`:''}<br>Ocupa todo el contenedor: no lleva muros ni puertas interiores.</div>
    <div class="ops" style="margin-top:10px"><div class="op" data-croq="listo">Listo</div></div></div>`;
    return `<div class="croq-bar sel"><div class="croq-t"><b>${esc(etiqueta(sel))}</b>${g?` · ${mTxt(g.largo)} × ${mTxt(g.ancho)}`:''}<br>${txt}</div>
    ${puertaOps(sel)}
    ${keys.length?`<div class="lbl" style="margin-top:10px">Mover sanitarios <small>elegí uno y tocá dónde va</small></div><div class="ops">${keys.map(k=>`<div class="op ${herr.mov===k?'sel':''}" data-croq="mov" data-v="${k}">${esc(artNom(sel,k))}</div>`).join('')}${sel.art&&Object.keys(sel.art).length?'<div class="op" data-croq="auto">Acomodar solos</div>':''}</div>`:''}
    <div class="ops" style="margin-top:10px"><div class="op" data-croq="quitar">Quitar ${esc(etiqueta(sel).toLowerCase())}</div><div class="op" data-croq="listo">Listo</div></div></div>`}
  const sinUbi=d.espacios.filter(x=>!x.ubi).length;
  return `<div class="croq-bar"><div class="croq-t">${herr.pon?`Tocá en el dibujo dónde va ${ESP[herr.pon]==='Baño'?'el':'la'} <b>${esc(ESP[herr.pon].toLowerCase())}</b>. Podés tocar varias veces.${plantaLibre()?' Se saca la planta libre.':''}`:plantaLibre()?'<b>Planta libre:</b> todo el contenedor, sin espacios definidos. Si el cliente quiere algún espacio, elegilo y tocá en el dibujo dónde va (se saca la planta libre).':'Elegí qué querés poner y tocá en el dibujo dónde va. Tocá un espacio para moverlo, elegir su puerta o mover sus sanitarios. Para cambiar medidas, tocá o arrastrá la línea divisoria (⇆).'}</div>
    <div class="ops">${ESP_DEF.map(k=>`<div class="op ${herr.pon===k?'sel':''}" data-croq="pon" data-v="${k}">+ ${ESP[k]}</div>`).join('')}</div>
    ${sinUbi?`<div class="aviso" style="text-align:left;margin-top:6px">${sinUbi===1?'Hay 1 espacio':'Hay '+sinUbi+' espacios'} sin ubicar: tocá una parte del dibujo y se ubica${sinUbi===1?'':' el primero'}.</div>`:''}</div>`;
}
function capaEsp(G,X0,X1,Y0,Y1){
  // una zona tocable por parte del contenedor; el espacio seleccionado se marca con su rectángulo.
  // Encima, una manija por línea divisoria que existe: se toca para elegirla o se arrastra para moverla.
  const sel=herr.sel&&d.espacios.find(x=>x.id===herr.sel),gg=`${X0},${X1},${Y0},${Y1}`;let h='';
  G.zonas.forEach(Z=>{Z.rects.forEach(r=>{if(sel&&r.x===sel)h+=`<rect x="${r.x0+2}" y="${r.y0+2}" width="${Math.max(2,r.x1-r.x0-4)}" height="${r.y1-r.y0-4}" rx="4" fill="none" stroke="var(--nar)" stroke-width="3"${herr.mov?' stroke-dasharray="6 4"':''}/>`});
    h+=`<rect class="croq-z" x="${Z.x}" y="${Y0-6}" width="${Z.w}" height="${Y1-Y0+62}" fill="transparent" data-croq="zona" data-v="${G.libre?TODO:UBI[Z.i]}" data-g="${gg}"/>`});
  // mientras se ubica un sanitario no hay manijas, para que el toque caiga en el baño
  if(!herr.mov)[0,1].filter(tabUsada).forEach(k=>{const x=G.xb[k+1],on=herr.tab===k,yh=Y0-13;
    h+=(on?`<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" stroke="var(--nar)" stroke-width="4" opacity=".5"/>`:'')+
      `<g pointer-events="none"><line x1="${x}" y1="${yh+8}" x2="${x}" y2="${Y0}" stroke="var(--nar)" stroke-width="1.5"/><circle cx="${x}" cy="${yh}" r="9" fill="${on?'var(--nar)':'#fff'}" stroke="var(--nar)" stroke-width="2"/><text x="${x}" y="${yh+4}" text-anchor="middle" font-size="11" font-weight="800" fill="${on?'#fff':'var(--nar)'}">⇆</text></g>`+
       `<rect class="croq-tab" x="${x-10}" y="${yh-11}" width="20" height="${Y1-yh+11}" fill="transparent" data-croq="tab" data-v="${k}" data-g="${gg}"/>`});
  return h;
}
function barraAbert(){
  const o=herr.sel&&abertDe(herr.sel);
  if(o){const lat=esLateral(o.pared),dt=distTxt(o);
    return `<div class="croq-bar sel"><div class="croq-t"><b>${herr.sel[0]==='p'?'Puerta':'Ventana'} ${+herr.sel.slice(1)+1}</b>${o.pared?' · '+esc(nomPared(o.pared)):''}${dt?`<br>Queda <b>${esc(dt.slice(2))}</b>`:''}<br><small>Arrastrala con el mouse o el dedo hasta donde la pide el cliente, o tocá otra pared. Se mueve de a 10 cm. Tipo y medida se completan abajo.</small></div>
    ${o.pared?`<div class="ops"><div class="op" data-croq="abm" data-v="-10">${lat?'◀':'▲'} 10 cm</div><div class="op" data-croq="abm" data-v="10">10 cm ${lat?'▶':'▼'}</div></div>`:''}
    <div class="ops" style="margin-top:8px"><div class="op" data-croq="quitar">Quitar</div><div class="op" data-croq="listo">Listo</div></div></div>`}
  return `<div class="croq-bar"><div class="croq-t">${herr.pon?`Tocá la pared justo donde va la <b>${herr.pon}</b>. Después la podés arrastrar para acomodarla.`:'Elegí qué querés poner y tocá la pared en el dibujo. Para moverla, arrastrá la P o la V con el mouse o el dedo (o tocala y usá las flechas).'}</div>
    <div class="ops"><div class="op ${herr.pon==='puerta'?'sel':''}" data-croq="pon" data-v="puerta">+ Puerta</div><div class="op ${herr.pon==='ventana'?'sel':''}" data-croq="pon" data-v="ventana">+ Ventana</div></div></div>`;
}
function capaAbert(todas,X0,X1,Y0,Y1){
  // toda el área del dibujo es tocable; la pared se calcula por cercanía
  let h=`<rect x="0" y="0" width="360" height="196" fill="transparent" data-croq="pared" data-g="${X0},${X1},${Y0},${Y1}"/>`;
  todas.forEach(o=>{if(o.cx==null)return;
    if(herr.sel===o.ref)h+=`<circle cx="${o.cx}" cy="${o.cy}" r="13" fill="none" stroke="${o.col}" stroke-width="2.5"/>`;
    h+=`<circle cx="${o.cx}" cy="${o.cy}" r="15" fill="transparent" data-croq="ab" data-v="${o.ref}"/>`});
  return h;
}
const abertDe=r=>r&&(r[0]==='p'?d.puertas:d.ventanas)[+r.slice(1)];
// ---- Ubicación exacta de puertas y ventanas (arrastrar con el mouse o el dedo) ----
// o.cm: distancia en cm desde el comienzo de la pared hasta el borde de la abertura.
// En los laterales se mide desde el lado puertas; en lado puertas y lado opuesto, desde el lateral A.
// Sin o.cm la abertura se reparte sola en su parte de la pared, como siempre (notas viejas no cambian).
const GAP_AB=10;   // separación mínima entre dos aberturas de la misma pared
const tieneCm=o=>o&&o.cm!=null&&o.cm!==''&&isFinite(o.cm);
const largoPared=pa=>esLateral(pa)?(largoTot()||606):(Number(d.ancho)||244);
const margenPared=pa=>esLateral(pa)?30:20;   // igual que el control de "no entran en la pared" (largo − 60 / ancho − 40)
const anchoAb=ref=>{const o=abertDe(ref);return ref[0]==='p'?anchoPuerta(o):(Number(o.ancho)||100)};
function distTxt(o){if(!o||!o.pared||!tieneCm(o))return '';return `, a ${mTxt(Number(o.cm))} del ${esLateral(o.pared)?nomPared('Lado puertas'):'lateral A'}`}
// Dónde queda cada abertura cargada, en cm a lo largo de su pared: {ref,o,pa,an,ini,zw}
function tramosAb(){const L=largoTot()||606,xb=geo(0,L,0,1).xb,grupos={};
  const todas=[...d.puertas.map((o,i)=>({o,ref:'p'+i})),...d.ventanas.map((o,i)=>({o,ref:'v'+i}))].filter(x=>x.o&&x.o.pared&&(!esLateral(x.o.pared)||x.o.pos||tieneCm(x.o)));
  todas.forEach(x=>{const pa=x.o.pared,W=largoPared(pa);x.pa=pa;x.an=anchoAb(x.ref);
    if(tieneCm(x.o)){x.ini=Math.max(0,Math.min(W-x.an,Number(x.o.cm)));return}
    const g=pa+'|'+(esLateral(pa)?x.o.pos:'');(grupos[g]=grupos[g]||[]).push(x)});
  Object.entries(grupos).forEach(([g,arr])=>{const [pa,pos]=g.split('|');let a=0,b=largoPared(pa);if(esLateral(pa)){const zi=UBI.indexOf(pos);a=xb[zi];b=xb[zi+1]}
    arr.forEach((x,j)=>{x.ini=a+(b-a)*(j+1)/(arr.length+1)-x.an/2;x.zw=(b-a)/arr.length})});
  return todas}
// Pone la abertura ref en la pared pa con su centro lo más cerca posible de "centro" (cm), de a 10 cm,
// dentro de la pared y sin pisar otra abertura (si cae encima, salta al hueco libre más cercano).
function ubicarAb(ref,pa,centro){const o=abertDe(ref);if(!o)return {};
  const T=tramosAb();
  // las demás de esa pared quedan fijas donde se ven, para que no se corran solas
  T.forEach(x=>{if(x.ref!==ref&&x.pa===pa&&!tieneCm(x.o))x.o.cm=Math.round(x.ini)});
  const W=largoPared(pa),m=margenPared(pa),an=anchoAb(ref),lo=m,hi=Math.max(m,W-m-an);
  const cl=v=>Math.max(lo,Math.min(hi,v)),otras=T.filter(x=>x.ref!==ref&&x.pa===pa).map(x=>[x.ini,x.ini+x.an]);
  const choca=s=>otras.some(([a,b])=>s<b+GAP_AB&&s+an>a-GAP_AB);
  let s=cl(Math.round((centro-an/2)/10)*10),lleno=false;
  if(choca(s)){const c=otras.flatMap(([a,b])=>[Math.ceil((b+GAP_AB)/10)*10,Math.floor((a-GAP_AB-an)/10)*10]).filter(v=>v>=lo&&v<=hi&&!choca(v)).sort((a,b)=>Math.abs(a-s)-Math.abs(b-s));
    if(c.length)s=c[0];else lleno=true}
  o.pared=pa;o.cm=s;
  if(esLateral(pa)){const xb=geo(0,W,0,1).xb,cx=s+an/2;o.pos=UBI[cx<xb[1]?0:cx<xb[2]?1:2]}else o.pos='';
  return {lleno}}
// Centro (cm a lo largo de la pared) del punto del dibujo p
function centroEn(p,g,pa){const [X0,X1,Y0,Y1]=g.split(',').map(Number);
  return esLateral(pa)?(p.x-X0)/(X1-X0)*largoPared(pa):(p.y-Y0)/(Y1-Y0)*largoPared(pa)}
// Aberturas que se pisan o se salen de la pared (solo las que tienen ubicación exacta)
function choquesAb(){const T=tramosAb(),out=[],nom=r=>(r[0]==='p'?'la puerta ':'la ventana ')+(+r.slice(1)+1);
  T.forEach(x=>{if(tieneCm(x.o)&&Number(x.o.cm)+x.an>largoPared(x.pa))out.push(`${nom(x.ref)[0].toUpperCase()+nom(x.ref).slice(1)} no entra donde está en ${nomPared(x.pa)}: movela en el dibujo`)});
  T.forEach((x,i)=>T.slice(i+1).forEach(y=>{if(x.pa===y.pa&&(tieneCm(x.o)||tieneCm(y.o))&&x.ini<y.ini+y.an&&y.ini<x.ini+x.an)out.push(`${nom(x.ref)[0].toUpperCase()+nom(x.ref).slice(1)} y ${nom(y.ref)} se pisan en ${nomPared(x.pa)}: separalas en el dibujo`)}));
  return out}
// Punto del toque en coordenadas del dibujo
function puntoSVG(e,el){const sv=el.ownerSVGElement||el;const m=sv.getScreenCTM();if(!m)return null;const pt=sv.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;return pt.matrixTransform(m.inverse())}
// Pared y parte de la pared más cercanas al toque
function paredDe(p,g){const [X0,X1,Y0,Y1]=g.split(',').map(Number);
  const dist={'Lateral A':Math.abs(p.y-Y0),'Lateral B':Math.abs(p.y-Y1),'Lado puertas':Math.abs(p.x-X0),'Lado opuesto':Math.abs(p.x-X1)};
  // dentro de los extremos del contenedor pesan más los laterales (son las paredes largas)
  if(p.x>X0+12&&p.x<X1-12){dist['Lado puertas']+=30;dist['Lado opuesto']+=30}
  const pared=Object.keys(dist).sort((a,b)=>dist[a]-dist[b])[0];
  const xb=geo(X0,X1,Y0,Y1).xb,zi=p.x<xb[1]?0:p.x<xb[2]?1:2;
  return {pared,pos:esLateral(pared)?UBI[zi]:''};
}
function espEn(ubi){if(plantaLibre())return etiqueta(d.espacios[0]);const x=d.espacios.find(y=>y.ubi===ubi);return x?etiqueta(x):hayResto()&&!zonaEsp(UBI.indexOf(ubi)).length?RESTO:''}
function tocarCroquis(e){
  const t=e.target.closest('[data-croq]');if(!t)return false;
  const c=t.dataset.croq,v=t.dataset.v;
  if(c==='pon'){herr=herr.pon===v?{}:{pon:v};render();return true}
  if(c==='listo'){herr={};render();return true}
  if(c==='quitar'){
    if(paso===2){const i=d.espacios.findIndex(x=>x.id===herr.sel);if(i>=0)d.espacios.splice(i,1)}
    else if(herr.sel){const arr=herr.sel[0]==='p'?d.puertas:d.ventanas;arr.splice(+herr.sel.slice(1),1);if(!d.puertas.length)d.puertas.push(nuevaPuerta())}
    herr={};render();return true}
  if(c==='ab'){herr=herr.sel===v?{}:{sel:v};render();return true}
  if(c==='abm'){const x=tramosAb().find(y=>y.ref===herr.sel);if(!x)return true;const r=ubicarAb(x.ref,x.pa,x.ini+x.an/2+Number(v));render();if(r.lleno)toast('⚠️ No hay lugar libre en esa pared');return true}
  // líneas divisorias: elegir, mover de a 10 cm, borrar o volver a poner
  if(c==='tab'){const k=+v;herr=herr.tab===k?{}:{tab:k};render();return true}
  if(c==='tabm'&&herr.tab!=null){const T=tabs(),r=moverTab(herr.tab,T.p[herr.tab]+Number(v));render();if(r.tope)toast(`⚠️ Hasta ahí: mínimos ${MIN_TXT()}`);return true}
  if(c==='taboff'&&herr.tab!=null){const T=tabs(),k=herr.tab;
    if(!T.off[k]&&zonaEsp(k).concat(zonaEsp(k+1)).some(x=>x.tipo==='bano')){toast('⚠️ El baño necesita su tabique: esta línea no se puede borrar');return true}
    T.off[k]=!T.off[k];d.tab={L:T.Li,p:T.p,off:T.off};render();toast(T.off[k]?'Línea borrada: los dos lados quedan como un solo ambiente':'Línea puesta de nuevo');return true}
  // puerta interior de un espacio: hacia qué tabique y en qué parte
  if(c==='pi'||c==='pip'){const x=d.espacios.find(y=>y.id===t.dataset.id);if(!x)return true;const g=geoEsp(x);
    if(c==='pi')x.pi=v==='no'?{pared:'no'}:{pared:v,pos:(x.pi&&x.pi.pos)||(g&&(puertaDe(x,g.i,g.j,g.n)||{}).pos)||'c'};
    else{const act=g&&puertaDe(x,g.i,g.j,g.n);if(act)x.pi={pared:act.pared,pos:v}}
    render();return true}
  // sanitarios: elegir cuál mover (después se toca dónde va) o volver a acomodarlos solos
  if(c==='mov'){herr=herr.mov===v?{sel:herr.sel}:{sel:herr.sel,mov:v};render();return true}
  if(c==='auto'){const x=d.espacios.find(y=>y.id===herr.sel);if(x)delete x.art;herr={sel:herr.sel};render();return true}
  if(c==='zona'){
    // con planta libre, poner un espacio la saca y el espacio va a la parte tocada
    if(v===TODO&&herr.pon&&herr.pon!==LIBRE){const p=puntoSVG(e,t),xb=geo(...t.dataset.g.split(',').map(Number)).xb,z=p?(p.x<xb[1]?0:p.x<xb[2]?1:2):0;
      const x=nuevoEsp(herr.pon,UBI[z]);render();toast(`Se sacó la planta libre. ${etiqueta(x)} en ${UBI[z].toLowerCase()}: completá abajo qué lleva.`);return true}
    const sel=herr.sel&&d.espacios.find(x=>x.id===herr.sel);
    const aqui=d.espacios.filter(x=>x.ubi===v);
    // el espacio tocado: si hay varios en la misma parte, el de la franja tocada
    const p=puntoSVG(e,t),G=t.dataset.g?geo(...t.dataset.g.split(',').map(Number)):null,Z=G&&G.zonas[UBI.indexOf(v)];
    const r=p&&Z?Z.rects.find(q=>p.y>=q.y0&&p.y<q.y1)||(p.y<Z.rects[0]?.y0?Z.rects[0]:Z.rects.at(-1)):null,tocado=r?r.x:aqui[0];
    if(sel&&herr.mov){const q=p&&G&&G.zonas.flatMap(z=>z.rects).find(z=>z.x===sel);
      if(!q||p.x<q.x0||p.x>q.x1||p.y<q.y0||p.y>q.y1){toast(`Tocá dentro de ${etiqueta(sel).toLowerCase()}`);return true}
      const dist={arr:p.y-q.y0,abj:q.y1-p.y,izq:p.x-q.x0,der:q.x1-p.x},pared=Object.keys(dist).sort((a,b)=>dist[a]-dist[b])[0];
      const f=pared==='arr'||pared==='abj'?(p.x-q.x0)/(q.x1-q.x0):(p.y-q.y0)/(q.y1-q.y0);
      sel.art=Object.assign(sel.art||{},{[herr.mov]:{pared,f:Math.round(f*1000)/1000}});herr={sel:sel.id};render();return true}
    // tocar el seleccionado lo suelta; otro espacio de la misma parte lo elige; otra parte lo mueve
    if(sel&&sel.ubi===v){herr=tocado&&tocado!==sel?{sel:tocado.id}:{};render();return true}
    if(sel){sel.ubi=v;herr={};render();toast(`${etiqueta(sel)} movido a ${v.toLowerCase()}`);return true}
    if(herr.pon){const x=nuevoEsp(herr.pon,v);render();toast(`${etiqueta(x)} en ${v.toLowerCase()}. Completá abajo qué lleva.`);return true}
    const libre=d.espacios.find(x=>!x.ubi);if(libre){libre.ubi=v;render();return true}
    if(tocado){herr={sel:tocado.id};render();return true}
    toast('Primero elegí arriba qué querés poner (baño, cocina, habitación u oficina)');return true}
  if(c==='pared'){const p=puntoSVG(e,t);if(!p)return true;const {pared,pos}=paredDe(p,t.dataset.g);
    const o=abertDe(herr.sel),cen=centroEn(p,t.dataset.g,pared);
    if(o){const r=ubicarAb(herr.sel,pared,cen);render();if(r.lleno)toast('⚠️ No hay lugar libre en esa pared: quedó encima de otra abertura');return true}
    if(herr.pon==='puerta'){if(d.sinPuertas)noLleva('sinPuertas',false);let i=d.puertas.findIndex(x=>!x.pared);if(i<0){d.puertas.push(nuevaPuerta());i=d.puertas.length-1}
      Object.assign(d.puertas[i],{pared,pos});ubicarAb('p'+i,pared,cen);d.puertaP=false;render();toast(`Puerta ${i+1} en ${dondeTxt(d.puertas[i])}. Completá tipo, medida y apertura abajo.`);return true}
    if(herr.pon==='ventana'){if(d.sinVentanas)noLleva('sinVentanas',false);let i=d.ventanas.findIndex(x=>!x.pared);if(i<0){d.ventanas.push({esp:'',med:'',ancho:'',alto:'',tipo:'',pared:'',pos:'',prot:''});i=d.ventanas.length-1}
      const w=d.ventanas[i];Object.assign(w,{pared,pos});ubicarAb('v'+i,pared,cen);if(!w.esp)w.esp=(w.pos&&espEn(w.pos))||(d.espacios.length?'':'General');
      render();toast(`Ventana ${i+1} en ${dondeTxt(w)}. Completá medida y tipo abajo.`);return true}
    toast('Primero elegí arriba si es una puerta o una ventana');return true}
  return false;
}
const COL={'--nar':'#E8650A','--nar-l':'#FDF0E6','--tx':'#1E2330','--tx2':'#5E6675','--azul':'#2563C9','--azul-l':'#E6EEFB','--warn':'#C98A00','--warn-l':'#FFF6DB','--borde':'#DDE1E7'};
const sinVars=t=>t.replace(/var\((--[a-z0-9-]+)\)/g,(m,k)=>COL[k]||'#1E2330');
function cargarJS(src){return new Promise((ok,mal)=>{if(document.querySelector(`script[src="${src}"]`)){ok();return}const sc=document.createElement('script');sc.src=src;sc.onload=ok;sc.onerror=()=>mal(new Error('no cargó '+src));document.head.appendChild(sc)})}
// PDF de revisión del administrador (Para aprobar, pedido de Cristian 29/12): la nota completa + bloques extra
// (precio, costo, ganancia, qué lleva). pdfRev = {bloques:[html…]} mientras se arma; null para el PDF del cliente.
let pdfRev=null;
async function generarPDF(adj=[],pid,sinDib=false){
  await cargarJS('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
  await cargarJS('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  const hoy=new Date().toLocaleDateString('es-AR');const pend=pendientes();
  const box=document.createElement('div');
  box.style.cssText='position:fixed;left:-10000px;top:0;width:720px;background:#fff;color:#1E2330;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.45';
  const blq=(html,css='')=>`<div class="pb" style="padding:0 32px;background:#fff;${css}">${html}</div>`;
  const pl=!sinDib&&(d.espacios.length||esModulo(d.prod))?planoSVG():'';
  box.innerHTML=[
    blq(`<div style="background:#E8650A;color:#fff;padding:18px 20px;border-radius:0 0 10px 10px"><div style="font-size:20px;font-weight:800">${pdfRev?'Presupuesto para revisar':'Nota de pedido'}</div>${pdfRev?'<div style="font-size:12px;font-weight:700">Uso interno · solo administrador · no mandar al cliente</div>':''}${d.empresa?`<div style="font-size:14px;font-weight:700">${esc(d.empresa)}</div>`:''}<div style="font-size:13px;opacity:.9">${esc(d.sol||'Pedido')}${unidades()>1?' · '+unidades()+' unidades iguales':''} · emitida el ${esc(hoy)}</div></div>`,'padding-top:0'),
    ...sinVars(resumenCuerpo()).split('<h4>').filter(x=>x.trim()).map(x=>blq('<h4 style="font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5E6675;margin:14px 0 4px">'+x.replace('</h4>','</h4><div>').replace(/<p>/g,'<p style="margin:0 0 6px">')+'</div>')),
    pend.length?blq(`<p style="margin-top:10px;color:#C98A00;font-weight:700">A confirmar: ${esc(pend.join(', '))}</p>`):'',
    d.obs.trim()?blq(`<h4 style="font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5E6675;margin:14px 0 4px">Observaciones</h4><p>${esc(d.obs)}</p>`):'',
    pl?blq(`<div style="border:1px solid #DDE1E7;border-radius:10px;padding:12px;margin-top:14px">${sinVars(pl)}</div>`):'',
    sinDib?'':blq(`<div style="border:1px solid #DDE1E7;border-radius:10px;padding:12px;margin-top:14px">${sinVars(abertSVG())}</div>`),
    adj.length?blq(`<h4 style="font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5E6675;margin:14px 0 4px">Planos adjuntos</h4><p style="margin:0 0 6px">${adj.some(a=>a.blob)?'Forman parte de este pedido y van en las páginas siguientes:':'Forman parte de este pedido:'}</p>${adj.map(a=>`<div>📐 ${esc(a.nombre)}${a.blob?'':a.url?` · <a href="${esc(a.url)}">${esc(a.url)}</a>`:' (no se pudo adjuntar)'}</div>`).join('')}`):'',
    precioPDF(pid),
    ...(pdfRev?pdfRev.bloques.map(h=>blq(h)):[]),
    pdfRev?'':blq(`<div style="margin-top:28px;padding-top:14px;border-top:1px solid #DDE1E7;font-size:13px;color:#5E6675">Revisá que todo esté correcto. Si estás de acuerdo, respondé <b style="color:#1E2330">"Apruebo"</b> por WhatsApp o firmá abajo.</div>
      <div style="display:flex;gap:24px;margin-top:40px;padding-bottom:24px">${['Firma del cliente','Aclaración','Fecha'].map(t=>`<div style="flex:1;border-top:1px solid #1E2330;padding-top:4px;font-size:12px;color:#5E6675">${t}</div>`).join('')}</div>`)
  ].join('');
  for(const sv of [...box.querySelectorAll('svg')]){const vb=sv.getAttribute('viewBox').split(' ').map(Number);const dw=Number(sv.dataset.w)||430,W2=dw*2,H2=Math.round(W2*vb[3]/vb[2]);
    sv.setAttribute('xmlns','http://www.w3.org/2000/svg');sv.setAttribute('width',W2);sv.setAttribute('height',H2);sv.setAttribute('style','font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif');
    const im=new Image();await new Promise((ok,mal)=>{im.onload=ok;im.onerror=mal;im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(sv))});
    const cv=document.createElement('canvas');cv.width=W2;cv.height=H2;cv.getContext('2d').drawImage(im,0,0);
    const img=document.createElement('img');img.src=cv.toDataURL('image/png');img.style.cssText=(sv.dataset.w?'display:inline-block;':'display:block;margin:0 auto;')+'width:'+dw+'px;height:'+Math.round(dw*vb[3]/vb[2])+'px';sv.replaceWith(img)}
  box.querySelectorAll('a').forEach(x=>x.style.color='#2563C9');
  document.body.appendChild(box);
  try{
    const {jsPDF}=window.jspdf;const pdf=new jsPDF({unit:'mm',format:'a4'});const W=210,H=297,M=10;let y=M;
    for(const el of box.querySelectorAll('.pb')){
      const c=await html2canvas(el,{scale:2,backgroundColor:'#ffffff',logging:false});
      if(!c.width||!c.height)continue;const h=c.height*(W-2*M)/c.width;
      if(y+h>H-M&&y>M){pdf.addPage();y=M}
      pdf.addImage(c.toDataURL('image/jpeg',0.92),'JPEG',M,y,W-2*M,h);y+=h;
    }
    return pdf.output('blob');
  }finally{box.remove()}
}
// Planos y croquis que van al final del PDF que firma el cliente: los del proyecto (arquitectura y cliente,
// los trae la app con opts.adjuntos) y los que se eligieron recién en la nota y todavía no se subieron.
async function adjuntosPDF(extra){
  let ya=[];try{ya=extra?await extra():[]}catch(e){console.error(e)}
  return [...(ya||[]),...archivos.map(f=>({nombre:'Croquis del cliente: '+f.name,blob:f}))];
}
const latin=t=>String(t).replace(/[^\x20-\x7E\xA0-\xFF]/g,'?');
// Pasa cualquier imagen que el navegador sepa abrir (jpg, png, webp, heic en iPhone...) a JPEG por un canvas:
// respeta la rotación de la foto del celular y la achica a 2400 px como máximo para que el PDF no pese de más.
function aJPG(blob,max=2400){return new Promise((ok,mal)=>{const im=new Image(),u=URL.createObjectURL(blob);
  im.onload=()=>{const k=Math.min(1,max/Math.max(im.naturalWidth,im.naturalHeight));const c=document.createElement('canvas');c.width=Math.round(im.naturalWidth*k);c.height=Math.round(im.naturalHeight*k);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
    c.toBlob(b=>b?b.arrayBuffer().then(ok,mal):mal(new Error('imagen')),'image/jpeg',0.85)};
  im.onerror=()=>{URL.revokeObjectURL(u);mal(new Error('formato de imagen no soportado'))};im.src=u})}
// PDF que no se puede copiar tal cual (protegido o dañado): se dibuja cada hoja como imagen con pdf.js
async function pdfAImagenes(buf){
  await cargarJS('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  const lib=window.pdfjsLib;lib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const pdf=await lib.getDocument({data:new Uint8Array(buf)}).promise;const out=[];
  for(let n=1;n<=Math.min(pdf.numPages,10);n++){const pg=await pdf.getPage(n);const v0=pg.getViewport({scale:1});const vp=pg.getViewport({scale:Math.min(3,2400/Math.max(v0.width,v0.height))});
    const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
    await pg.render({canvasContext:g,viewport:vp}).promise;out.push(await new Promise((ok,mal)=>c.toBlob(b=>b?b.arrayBuffer().then(ok,mal):mal(new Error('pdf')),'image/jpeg',0.85)))}
  return out;
}
let faltaronPDF=[]; // planos que no se pudieron sumar en el último PDF
// Suma al PDF de la nota las páginas de cada plano: los PDF se copian tal cual (sin perder calidad) y las imágenes van una por hoja.
// Si alguno no entra, queda una hoja que lo dice (para que no pase desapercibido) y se avisa al terminar.
async function sumarPlanos(blob,adj){
  faltaronPDF=[];
  const conArchivo=adj.filter(a=>a.blob);if(!conArchivo.length)return blob;
  await cargarJS('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js');
  const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const doc=await PDFDocument.load(await blob.arrayBuffer());const font=await doc.embedFont(StandardFonts.HelveticaBold);
  const hoja=(nom,img)=>{const hor=img.width>img.height,W=hor?841.89:595.28,H=hor?595.28:841.89,M=28,T=22;
    const pg=doc.addPage([W,H]);pg.drawText(latin(nom).slice(0,110),{x:M,y:H-M-10,size:11,font,color:rgb(.12,.14,.19)});
    const k=Math.min((W-2*M)/img.width,(H-2*M-T)/img.height);
    pg.drawImage(img,{x:(W-img.width*k)/2,y:M+(H-2*M-T-img.height*k)/2,width:img.width*k,height:img.height*k})};
  for(const a of conArchivo){const tipo=a.blob.type||'',nom=a.nombre||'';
    try{const buf=await a.blob.arrayBuffer();
      if(tipo==='application/pdf'||/\.pdf$/i.test(nom)){
        let copiado=false;
        try{const src=await PDFDocument.load(buf);(await doc.copyPages(src,src.getPageIndices())).forEach(pg=>doc.addPage(pg));copiado=true}catch(e){console.warn('PDF no copiable, se pasa a imagen',e)}
        if(!copiado){const imgs=await pdfAImagenes(buf);if(!imgs.length)throw new Error('PDF vacío');for(const b of imgs)hoja(nom,await doc.embedJpg(b))}
        continue}
      hoja(nom,await doc.embedJpg(await aJPG(a.blob)));
    }catch(e){console.error(e);faltaronPDF.push(nom);
      const pg=doc.addPage([595.28,841.89]);
      pg.drawText(latin('No se pudo incluir este archivo en el PDF:'),{x:40,y:780,size:13,font,color:rgb(.83,.23,.17)});
      pg.drawText(latin(nom).slice(0,90),{x:40,y:758,size:11,font,color:rgb(.12,.14,.19)});
      pg.drawText(latin('Se manda aparte al cliente.'),{x:40,y:738,size:11,font,color:rgb(.37,.4,.46)})}
  }
  return new Blob([await doc.save()],{type:'application/pdf'});
}
// Precio del presupuesto en el PDF (lo arma el cotizador de la app; si no hay precio autorizado, no va)
function precioPDF(pid){let h='';try{h=window.notaPrecio?window.notaPrecio.pdfHTML(limpio(d),pid):''}catch(e){console.error(e)}
  return h?`<div class="pb" style="padding:0 32px;background:#fff">${h}</div>`:''}
// Qué dibujo va cuando el cliente trajo su plano (pedido de ventas 27/11): por defecto, el plano del cliente.
// Los planos de arquitectura van siempre.
function elegirDibujo(adj){
  const cli=adj.filter(a=>String(a.nombre||'').startsWith(PREF_CLI));
  const modo=cli.length?(PDF_DIB[d.pdfDibujo]?d.pdfDibujo:'plano'):'croquis';
  return {adj:modo==='croquis'?adj.filter(a=>!cli.includes(a)):adj,sinDib:modo==='plano'};
}
// Arma el PDF que va al cliente: {blob,nombre}, o null si todavía no puede salir (aprobación del administrador)
async function armarPDF(extra,pid){
  // el precio de la nota abierta tiene que estar calculado antes de armar el PDF
  if(esPresu()&&window.notaPrecio&&window.notaPrecio.preparar){
    try{await window.notaPrecio.preparar(limpio(d),pid===undefined?opts.proyectoId:pid)}catch(e){console.error(e)}
  }
  // aprobación del administrador (migración 0033): el presupuesto sale con precio solo cuando él lo aprueba
  if(esPresu()&&window.notaPrecio&&window.notaPrecio.bloqueoPDF){
    let bloq='';try{bloq=window.notaPrecio.bloqueoPDF(limpio(d),pid===undefined?opts.proyectoId:pid)}catch(e){console.error(e)}
    if(bloq){toast(bloq);return null;}
  }
  const el=elegirDibujo(await adjuntosPDF(extra||opts.adjuntos));
  let blob=await generarPDF(el.adj,pid===undefined?opts.proyectoId:pid,el.sinDib);
  blob=await sumarPlanos(blob,el.adj);
  return {blob,nombre:`${pdfRev?'Revisión - ':''}${esPresu()?'Presupuesto':'Nota de pedido'} - ${(d.cli||'cliente').trim()}.pdf`,faltaron:faltaronPDF.slice()};
}
async function descargarPDF(btn,extra,pid){
  const txt=btn.textContent;btn.textContent='Armando el PDF…';btn.disabled=true;
  try{
    const r=await armarPDF(extra,pid);if(!r)return;
    const url=URL.createObjectURL(r.blob),a=document.createElement('a');a.href=url;a.download=r.nombre;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    toast(r.faltaron.length?'⚠️ PDF listo, pero no se pudo sumar: '+r.faltaron.join(', ')+'. Mandalo aparte.':(pdfRev?'📄 PDF para revisar listo (uso interno, no lo mandes al cliente)':'PDF listo: mandalo al cliente por WhatsApp o por correo'));
  }catch(e){toast('No se pudo armar el PDF: '+e.message)}
  finally{btn.textContent=txt;btn.disabled=false}
}
// Mandar por correo desde el último paso: solo con la nota guardada y sin cambios pendientes,
// así el cliente recibe lo mismo que quedó en la app (lo manda app.js con window.correoNota).
const sinCambios=()=>JSON.stringify(d)===inicial&&!archivos.length;
function correoBtnHTML(){
  if(typeof window.correoNota!=='function')return '';
  if(!opts.proyectoId)return `<div class="aviso" style="text-align:left">✉️ Para mandarlo por correo, guardá la nota: después lo mandás desde el proyecto.</div>`;
  if(!sinCambios())return `<div class="aviso" style="text-align:left">✉️ Guardá los cambios para poder mandarlo por correo.</div>`;
  return `<button class="add" id="np-b-mail" style="border-style:solid;margin-top:6px">✉️ Mandar por correo${d.mail?' a '+esc(d.mail):''}</button>`;
}
function mapsUrl(){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(d.loc||'')}
// Elegir o cambiar el camino (construcción modular / contenedor marítimo). Al cambiar se borra lo que se cargó del producto
// en adelante (no aplica al otro camino); cliente, entrega, unidades y observaciones quedan.
function elegirCamino(v){
  if(v==='cambiar'){v=soloCont()?'modular':'contenedor'}
  if(d.camino===v){render();return}
  const habia=!!(d.camino&&d.prod);
  const keep={};['empresa','sol','cli','tel','mail','cuit','loc','maps','mapsOk','fecha','unidades','obs','archivos','confirmado'].forEach(k=>keep[k]=d[k]);
  d=Object.assign(nuevo(),keep,{camino:v,arq:v==='contenedor'?'No':'Sí'});herr={};
  render();arriba();if(habia)toast(`Cambiaste a ${CAMINOS[v].toLowerCase()}: elegí de nuevo el producto en el paso 2`)}
function modelo(m){
  const E=(tipo,ubi,items)=>({id:nid(),tipo,ubi,items:items||[]});
  const base={oficina:{prod:'Oficina',tam:'20 DV',espacios:[E('oficina','Extremo izquierdo'),E('bano','Extremo derecho',['Inodoro','Bacha'])],piso:'Flotante PVC',rev:['PVC'],pInterior:'Aluminio',linea:'Módena',vidrio:'Simple'},
    sanitario:{prod:'Sanitario',tam:'20 DV',espacios:[E('bano','Extremo izquierdo',['Inodoro','Mingitorio','Bacha']),E('bano','Centro',['Inodoro','Bacha']),E('bano','Extremo derecho',['Ducha','Bacha'])],piso:'Original epoxy alto tránsito',rev:['PVC'],pInterior:'Aluminio',linea:'Módena',vidrio:'Simple'},
    vivienda:{prod:'Módulo habitable',tam:'40 HC',espacios:[E('habitacion','Extremo izquierdo'),E('habitacion','Extremo derecho'),E('cocina','Centro',['Bacha monocomando','Bajo mesada','Alacena']),E('bano','Centro',['Inodoro','Bidet','Bacha','Ducha','Espejo'])],piso:'Flotante madera',rev:['Durlock'],pInterior:'Madera',linea:'Módena',vidrio:'DVH (3+3 / Cam 9)'},
    otro:{}}[m];
  d.modelo=m;if(m==='otro'){render();toast('Empezás de cero: cargá todo en los pasos siguientes');return}
  Object.assign(d,limpio(base));d.espacios=base.espacios;d.tab=null;d.revAsig={};d.elec={};d.sinElec=false;const [l,a,h]=MED[d.tam];d.largo=l;d.ancho=a;d.alto=h;
  render();toast('Modelo cargado: revisá y cambiá lo que haga falta');
}
// ---- Configuración estándar de los productos Company (Cristian 3/12) ----
// Al elegir un producto Company se carga todo lo de su presupuesto modelo y el vendedor cambia solo lo que haga falta.
// Salen de los presupuestos modelo que armó Cristian en la app (RAG, 3/12), con sus correcciones: ventanas de paño fijo
// en la vivienda, techo de chapa trapezoidal cincada (la garita, techo pintado), paredes de melamina y techo de PVC.
const PANO_FIJO='Paño fijo';
const STD_OBS_TECHO='Techo exterior de chapa trapezoidal cincada. Revestimiento interior: paredes de melamina 5,5 y techo de PVC.';
function stdVent(esp,ancho,alto,tipo,pared,pos,cm){return {esp,med:ancho==100&&alto==100?'100 × 100':ancho==60&&alto==40?'60 × 40 (baño)':'Otra',ancho:String(ancho),alto:String(alto),tipo,pared,pos,prot:'Sin protección',cortina:CORTINA,cm}}
function stdPuerta(pared,pos,cm){return Object.assign(nuevaPuerta(),{tipo:'Puerta ingreso',med:'90',pared,pos,cm,mano:'Hacia afuera, bisagra izquierda',prot:'Sin protección'})}
const STD_TERM={pExt:SIN_PINT,pExtOtro:'',pExtP:false,revExt:'Megacold',pInt:'Sin pintura',pIntOtro:'',piso:'Flotante PVC',rev:['Melamina'],revAsig:{},
  pInterior:'Madera',linea:'Módena',vidrio:'DVH (3+3 / Cam 9)',puertaP:false,segunPlano:false,ventInst:'',aa:'Sí, con equipo',aaFrig:'3.000 fg',termo:'Sí',termoL:'40',termoTipo:'Eléctrico',tanque:'No',tanqueL:'',sinPuertas:false,sinVentanas:false,sinElec:false};
const stdElec=(t,l)=>({tomas:t,luces:l,tipo:'Plafón',luz:'Fría'});
const STD_COMPANY={
  // Vivienda: replica el plano de Cristian (COMPANY MEDIDAS INTERIOR / ABERTURAS): habitaciones de 2,65 m en los extremos,
  // baño y cocina al centro, puerta exterior de 1,00 m al centro del lateral B, ventiluz 60 × 40 sobre el baño (lateral A)
  // y cuatro ventanas de 1,20 × 1,00 de paño fijo. Ubicaciones medidas sobre el plano, desde el lado puertas.
  'Módulo habitable Company':()=>{
    const b={id:nid(),tipo:'bano',ubi:'Centro',items:['Inodoro','Bacha','Mueble','Lavamatic','Espejo','Ducha','Termotanque'],rev:REV_BANO,revT:'PVC',pi:{pared:'abj',pos:'a'},
      art:{Ducha:{pared:'arr',f:0.05},Inodoro:{pared:'arr',f:0.16},Lavatorio:{pared:'arr',f:0.26}}};
    const c={id:nid(),tipo:'cocina',ubi:'Centro',items:['Bacha monocomando','Bajo mesada','Alacena','Cocina eléctrica'],ml:ML_COCINA,rev:'Melamina',revT:'PVC'};
    return {tam:'40 ST',tabP:[270,940],espacios:[b,c,{id:nid(),tipo:'habitacion',ubi:'Extremo derecho',items:[],pi:{pared:'izq',pos:'b'}},{id:nid(),tipo:'habitacion',ubi:'Extremo izquierdo',items:[],pi:{pared:'der',pos:'b'}}],
      puertas:[Object.assign(stdPuerta('Lateral B','Centro',716),{med:'Otra',ancho:'100',alto:'200'})],
      ventanas:[stdVent('Habitación 2',120,100,PANO_FIJO,'Lateral A','Extremo izquierdo',86),Object.assign(stdVent('Baño',60,40,'Ventiluz','Lateral A','Centro',349),{auto:b.id,cortina:'Sin cortina'}),
        stdVent('Cocina',120,100,PANO_FIJO,'Lateral A','Centro',770),stdVent('Habitación 1',120,100,PANO_FIJO,'Lateral A','Extremo derecho',1012),
        stdVent('Habitación 1',120,100,PANO_FIJO,'Lateral B','Extremo derecho',1012)],
      elec:{'Baño':stdElec(2,1),'Cocina':stdElec(7,4),'Habitación 1':stdElec(6,2),'Habitación 2':stdElec(6,2)},aaCant:'3',
      obs:'Estándar Company: muebles Company (vanitory y roperos). Ventanas de paño fijo. '+STD_OBS_TECHO+' En los vértices del techo, 3 placas de chapa semilla de melón.'}},
  'Oficina Company':()=>{
    const b={id:nid(),tipo:'bano',ubi:'Centro',items:['Inodoro','Bacha','Mueble','Lavamatic','Espejo','Termotanque'],rev:'Melamina',revT:'PVC',pi:{pared:'izq',pos:'c'}};
    const c={id:nid(),tipo:'cocina',ubi:'Extremo izquierdo',items:['Bacha monocomando','Bajo mesada','Alacena','Cocina eléctrica'],ml:ML_COCINA,rev:'Melamina',revT:'PVC'};
    return {tam:'40 ST',tabP:[360,600],espacios:[b,c,{id:nid(),tipo:'oficina',ubi:'Extremo derecho',items:[]}],
      puertas:[stdPuerta('Lateral B','Centro',400),stdPuerta('Lateral B','Extremo derecho',670)],
      ventanas:[stdVent('Oficina',120,100,'Ventana corrediza','Lateral B','Extremo derecho',920),stdVent('Oficina',120,100,'Ventana corrediza','Lateral B','Extremo derecho',1070),
        stdVent('Oficina',120,100,'Ventana corrediza','Lateral B','Extremo derecho',770),stdVent('Cocina',120,100,'Banderola','Lateral A','Extremo izquierdo',60),
        Object.assign(stdVent('Baño',80,60,'Oscilobatiente','Lateral A','Centro',440),{auto:b.id}),stdVent('Cocina',120,100,'Banderola','Lateral B','Extremo izquierdo',122)],
      elec:{'Baño':stdElec(1,1),'Cocina':stdElec(9,2),'Oficina':stdElec(18,3)},aaCant:'2',obs:'Estándar Company. '+STD_OBS_TECHO}},
  'Matera Company':()=>({tam:'40 ST',tabP:[400,800],
      // cocina en el extremo y el resto del contenedor abierto (Cristian 10/12: planta libre es solo todo el contenedor)
      espacios:[{id:nid(),tipo:'cocina',ubi:'Extremo derecho',items:['Bacha monocomando','Bajo mesada','Alacena'],ml:ML_COCINA}],
      puertas:[stdPuerta('Lateral B','Extremo derecho',1090),stdPuerta('Lateral B','Extremo izquierdo',130)],
      ventanas:[stdVent(RESTO,120,100,'Banderola','Lateral B','Centro',480),stdVent(RESTO,120,100,'Banderola','Lateral B','Centro',620)],
      elec:{'Cocina':stdElec(2,1),[RESTO]:stdElec(10,4)},aaCant:'2',
      term:{termo:'No',termoL:'',termoTipo:''},   // sin termotanque (Cristian 3/12)
      obs:'Estándar Company. '+STD_OBS_TECHO}),
  'Garita de seguridad Company':()=>({tam:'20 DV',corte:'300',tabP:[224,254],
      espacios:[{id:nid(),tipo:'libre',ubi:TODO,items:[]}],
      puertas:[stdPuerta('Lado puertas','',60)],
      ventanas:[stdVent('Planta libre',120,100,'Banderola','Lateral A','Extremo izquierdo',60),stdVent('Planta libre',120,100,'Banderola','Lateral B','Extremo izquierdo',80)],
      elec:{'Planta libre':stdElec(5,1)},aaCant:'1',term:{piso:'Flotante madera',termo:'No',termoL:'',termoTipo:''},
      obs:'Estándar Company. Techo exterior pintado. Revestimiento interior: paredes de melamina 5,5 y techo de PVC.'})};
const hayEstandar=p=>!!STD_COMPANY[p];
// Carga la configuración estándar del producto elegido: pisa producto, distribución, terminaciones, aberturas e instalaciones
// (no toca cliente, entrega ni unidades; de las observaciones solo cambia el texto del estándar).
function cargarEstandar(){
  const f=STD_COMPANY[d.prod];if(!f)return;const s=f();
  d.cont='';d.ot=false;d.tam=s.tam;const [l,a,h]=MED[s.tam];d.largo=l;d.ancho=a;d.alto=h;d.corte=s.corte||'';d.lado='';
  Object.assign(d,limpio(STD_TERM),s.term||{});
  d.espacios=s.espacios;d.puertas=s.puertas;d.ventanas=s.ventanas;d.elec=s.elec;d.aaCant=s.aaCant;
  d.tab={L:largoInt(),p:s.tabP,off:[false,false]};
  const viejas=Object.values(STD_COMPANY).map(g=>g().obs);let o=(d.obs||'').trim();viejas.forEach(v=>{o=o.replace(v,'').trim()});
  d.obs=(o?o+'\n':'')+s.obs;d.estandar=d.prod;herr={};
  toast('Configuración estándar cargada: revisá y cambiá lo que haga falta');
}
// Aviso de medida fuera de límite mientras se escribe (sin redibujar, para no perder el foco)
function pintarLim(k,i){const el=$(`[data-lim="${k}${i}"]`);if(!el)return;const esP=k==='p',o=(esP?d.puertas:d.ventanas)[i];
  const m=msgExceso(o,esP,esP?'Puerta'+(d.puertas.length>1?' '+(i+1):''):'Ventana '+(i+1));el.textContent=m?'⚠️ '+m:'';el.style.display=m?'':'none'}
function limpio(o){return JSON.parse(JSON.stringify(o))}
// Tildar "No lleva" en puertas exteriores, ventanas o electricidad vacía esa lista; destildarlo la devuelve
// (si se tildó en esta misma carga) o deja una puerta en blanco para completar.
function noLleva(k,si){const campo={sinPuertas:'puertas',sinVentanas:'ventanas',sinElec:'elec'}[k];d[k]=si;
  if(si){guardadoNo[k]=limpio(d[campo]);d[campo]=k==='sinElec'?{}:[];if(k==='sinPuertas')d.puertaP=false;if(k==='sinVentanas')d.ventInst='';herr={};return}
  const g=guardadoNo[k];delete guardadoNo[k];
  if(k==='sinPuertas')d.puertas=g&&g.length?g:[nuevaPuerta()];
  else if(k==='sinVentanas')d.ventanas=g||[];
  else d.elec=g||{}}
function toast(t){if(typeof sinTecnico==='function')t=sinTecnico(t);let el=document.getElementById('np-tt');if(!el){el=document.createElement('div');el.id='np-tt';document.body.appendChild(el)}el.textContent=t;el.style.opacity=1;clearTimeout(toast.t);toast.t=setTimeout(()=>el.style.opacity=0,/^⚠️/.test(t)?7000:2400)}
function conectar(R0){
R0.addEventListener('click',e=>{
  const bp=e.target.closest('#np-b-pdf');if(bp){descargarPDF(bp);return}
  if(e.target.closest('#np-b-mail')){window.correoNota(opts.proyectoId);return}
  if(tocarCroquis(e))return;
  const tl=e.target.closest('[data-libre]');if(tl){const v=tl.dataset.libre;
    if(v==='si'){if(plantaLibre())return;if(d.espacios.some(x=>x.tipo!==LIBRE))pideLibre=true;else ponerLibre()}
    else if(v==='ok')ponerLibre();
    else if(v==='cancelar')pideLibre=false;
    else if(v==='no'&&plantaLibre()){herr={};toast('Elegí abajo del dibujo qué espacio lleva y tocá dónde va: la planta libre se saca sola')}
    render();return}
  const t=e.target.closest('[data-k],[data-m],[data-mas],[data-menos],[data-em],[data-ep],[data-quitar],[data-quitarp],[data-quitaf],[data-modelo],[data-camino],[data-up],[data-um],#np-add-v,#np-add-p,#np-std');if(!t)return;
  if(t.dataset.modelo){modelo(t.dataset.modelo);return}
  if(t.dataset.camino){elegirCamino(t.dataset.camino);return}
  if(t.id==='np-std'){cargarEstandar();render();return}
  if(t.dataset.up||t.dataset.um){d.unidades=Math.min(MAX_U,Math.max(1,unidades()+(t.dataset.up?1:-1)));render();return}
  if(t.id==='np-add-v'){d.ventanas.push({esp:'',med:'',ancho:'',alto:'',tipo:'',pared:'',pos:'',prot:''});render();return}
  if(t.id==='np-add-p'){d.puertas.push(nuevaPuerta());render();return}
  if(t.dataset.quitaf!=null){archivos.splice(+t.dataset.quitaf,1);render();return}
  if(t.dataset.quitarp!=null){d.puertas.splice(+t.dataset.quitarp,1);render();return}
  if(t.dataset.quitar!=null){d.ventanas.splice(+t.dataset.quitar,1);render();return}
  if(t.dataset.mas){nuevoEsp(t.dataset.mas,'');render();return}
  if(t.dataset.menos){const k=t.dataset.menos;const i=d.espacios.map(x=>x.tipo).lastIndexOf(k);if(i>=0){const [x]=d.espacios.splice(i,1);d.ventanas=d.ventanas.filter(v=>v.auto!==x.id)}render();return}
  if(t.dataset.ep||t.dataset.em){const [esp,c]=(t.dataset.ep||t.dataset.em).split('|');d.elec[esp][c]=Math.max(0,d.elec[esp][c]+(t.dataset.ep?1:-1));render();return}
  if(t.dataset.m&&t.dataset.m.startsWith('it.')){const x=d.espacios.find(y=>y.id===t.dataset.m.slice(3));const v=t.dataset.v;
    if(x.tipo==='bano'&&BANO_FIJO.includes(v)){render();return}   // lo fijo del baño no se saca
    const i=x.items.indexOf(v);i>=0?x.items.splice(i,1):x.items.push(v);
    // el termotanque del baño es el de Instalaciones (uno solo por unidad): marcarlo acá lo pone en "Sí"; sacarlo de todos los baños, en "No"
    if(v==='Termotanque'){const hay=d.espacios.some(y=>y.tipo==='bano'&&(y.items||[]).includes('Termotanque'));
      if(hay){d.termo='Sí';if(!d.termoTipo)d.termoTipo='Eléctrico'}else if(d.termo==='Sí'){d.termo='No';d.termoL=''}}
    render();return}
  if(t.dataset.m){const arr=d[t.dataset.m],v=t.dataset.v,i=arr.indexOf(v);i>=0?arr.splice(i,1):arr.push(v);
    // "No lleva" (Sin revestimiento) va solo: elegirlo saca los otros y elegir otro lo saca a él
    if(t.dataset.m==='rev'&&i<0){if(v===SIN_REV)arr.splice(0,arr.length,v);else{const j=arr.indexOf(SIN_REV);if(j>=0)arr.splice(j,1)}}if(t.dataset.m==='rev'){Object.keys(d.revAsig).forEach(k=>{if(!d.rev.includes(d.revAsig[k]))delete d.revAsig[k]})}render();return}
  const k=t.dataset.k,v=t.dataset.v;
  if(k.startsWith('v.')){const [,i,c]=k.split('.');const w=d.ventanas[+i];w[c]=v;if(c==='pared'||c==='pos')delete w.cm;if(c==='med'&&v!=='Otra'){const m=v.match(/(\d+) × (\d+)/);w.ancho=m[1];w.alto=m[2]}if(c==='med'&&v==='Otra'){w.ancho='';w.alto=''}if(c==='esp'&&!w.pos){const x=d.espacios.find(y=>etiqueta(y)===v);if(x&&x.ubi)w.pos=x.ubi}render();return}
  if(k.startsWith('pu.')){const [,i,c]=k.split('.');const p=d.puertas[+i];p[c]=v;if(c==='pared'||c==='pos')delete p.cm;if(c==='med'&&v==='Otra'){p.ancho='';p.alto=''}render();return}
  // revestimientos de baño/cocina (paredes y techo): son opcionales, tocar de nuevo la opción elegida la saca
  if(k.startsWith('rh.')){const y=d.espacios.find(z=>z.id===k.slice(3));y.rev=y.rev===v?'':v;render();return}
  if(k.startsWith('rt.')){const y=d.espacios.find(z=>z.id===k.slice(3));y.revT=y.revT===v?'':v;render();return}
  if(k.startsWith('ra.')){d.revAsig[k.slice(3)]=v;render();return}
  if(k.startsWith('elec.')){const p=k.slice(5).split('.');const c=p.pop();d.elec[p.join('.')][c]=v;render();return}
  if(k.startsWith('ubi.')){d.espacios.find(y=>y.id===k.slice(4)).ubi=v;render();return}
  if(k==='cont'){const c=CONT[v];d.cont=v;d.prod=c.prod;d.ot=!!c.ot;d.lado=c.lado||'';if(c.corte)d.corte=String(c.corte);if(c.tam){const [l,a,h]=MED[c.tam];d.tam=c.tam;d.largo=l;d.ancho=a;d.alto=h}render();return}
  if(k==='prod'){d.cont='';d.ot=false;const fx=PROD_CORTE[v];
    if(fx){d.tam=fx.tam;const [l,a,h]=MED[fx.tam];d.largo=l;d.ancho=a;d.alto=h;d.corte=String(fx.corte)}
    else if(PROD_CORTE[d.prod])d.corte='';}
  if(k==='pintado'||k==='pDonde'){d[k]=v;if(k==='pintado'&&v==='No')d.pDonde='';aplicarPintado();render();return}
  setPath(k,v);
  // producto Company: si la nota todavía no tiene distribución, se carga su configuración estándar
  if(k==='prod'&&hayEstandar(v)&&(!d.espacios.length||plantaLibre())){cargarEstandar();render();return}
  if(k==='tam'){const [l,a,h]=MED[v];d.largo=l;d.ancho=a;d.alto=h}
  // sin termotanque en Instalaciones, los baños tampoco lo llevan
  if(k==='termo'&&v==='No')d.espacios.forEach(y=>{const i=(y.items||[]).indexOf('Termotanque');if(i>=0)y.items.splice(i,1)});
  render();
});
// arrastrar una línea divisoria con el dedo o el mouse: se redibuja solo el croquis mientras se mueve
let arrastre=null;
R0.addEventListener('pointerdown',e=>{const t=e.target.closest('[data-croq="tab"]');if(!t||paso!==2)return;
  const k=+t.dataset.v,[X0,X1]=t.dataset.g.split(',').map(Number);e.preventDefault();
  arrastre={k,x0:e.clientX,mov:false};
  const mover=ev=>{if(!arrastre)return;if(!arrastre.mov&&Math.abs(ev.clientX-arrastre.x0)<4)return;arrastre.mov=true;ev.preventDefault();
    const sv=$('#np-croq svg');const p=sv&&puntoSVG(ev,sv);if(!p)return;herr={tab:k};moverTab(k,(p.x-X0)/(X1-X0)*tabs().Li);const c=$('#np-croq');if(c)c.innerHTML=croquisEsp()};
  const fin=()=>{document.removeEventListener('pointermove',mover);document.removeEventListener('pointerup',fin);document.removeEventListener('pointercancel',fin);
    if(arrastre&&arrastre.mov){arrastre.fin=true;herr={tab:k};render();setTimeout(()=>{arrastre=null},0)}else arrastre=null};
  document.addEventListener('pointermove',mover,{passive:false});document.addEventListener('pointerup',fin);document.addEventListener('pointercancel',fin)});
// arrastrar una puerta o ventana con el mouse (mantener apretado y mover) o con el dedo
R0.addEventListener('pointerdown',e=>{const t=e.target.closest('[data-croq="ab"]');if(!t||paso!==4||(e.pointerType==='mouse'&&e.button!==0))return;
  const ref=t.dataset.v,cap=R0.querySelector('#np-croqa [data-croq="pared"]');if(!cap||!abertDe(ref))return;const g=cap.dataset.g;e.preventDefault();
  arrastre={x0:e.clientX,y0:e.clientY,mov:false};let lleno=false;
  const mover=ev=>{if(!arrastre)return;if(!arrastre.mov&&Math.hypot(ev.clientX-arrastre.x0,ev.clientY-arrastre.y0)<4)return;arrastre.mov=true;ev.preventDefault();
    const sv=$('#np-croqa svg');const p=sv&&puntoSVG(ev,sv);if(!p)return;const {pared}=paredDe(p,g);
    lleno=!!ubicarAb(ref,pared,centroEn(p,g,pared)).lleno;herr={sel:ref,arr:ref};const c=$('#np-croqa-d');if(c)c.innerHTML=abertSVG(true)};
  const fin=()=>{document.removeEventListener('pointermove',mover);document.removeEventListener('pointerup',fin);document.removeEventListener('pointercancel',fin);
    if(arrastre&&arrastre.mov){arrastre.fin=true;herr={sel:ref};render();if(lleno)toast('⚠️ No hay lugar libre en esa pared: quedó encima de otra abertura');setTimeout(()=>{arrastre=null},0)}else arrastre=null};
  document.addEventListener('pointermove',mover,{passive:false});document.addEventListener('pointerup',fin);document.addEventListener('pointercancel',fin)});
// el click que sigue a un arrastre no cuenta como toque
R0.addEventListener('click',e=>{if(arrastre&&arrastre.fin){arrastre=null;e.stopImmediatePropagation();e.preventDefault()}},true);
R0.addEventListener('input',()=>agProgramar(),true);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')agGuardar()});
R0.addEventListener('input',e=>{const t=e.target;
  if(t.dataset.i==='unidades'){d.unidades=t.value===''?'':Number(t.value);return}
  if(t.dataset.i){d[t.dataset.i]=t.value;if(t.dataset.i==='loc'){const a=$('#np-maps-a');if(a)a.href=mapsUrl()}}
  if(t.dataset.pui){const [i,c]=t.dataset.pui.split('.');d.puertas[+i][c]=t.value;pintarLim('p',+i)}
  if(t.dataset.vi){const [i,c]=t.dataset.vi.split('.');d.ventanas[+i][c]=t.value;pintarLim('v',+i)}
  if(t.dataset.esml){const x=d.espacios.find(y=>y.id===t.dataset.esml);if(x)x.ml=t.value}
  if(t.id==='np-val'){valVenta=t.value}
});
R0.addEventListener('change',e=>{const t=e.target;
  if(t.dataset.tabcm!=null){const k=+t.dataset.tabcm,T=tabs(),c=cortesTab(T),q=c.indexOf(T.p[k]);const r=moverTab(k,c[q-1]+(Number(t.value)||0));render();if(r.tope)toast(`⚠️ Hasta ahí: mínimos ${MIN_TXT()}`);return}
  if(t.dataset.c==='sinPuertas'||t.dataset.c==='sinVentanas'||t.dataset.c==='sinElec'){noLleva(t.dataset.c,t.checked);render();return}
  if(t.dataset.c){d[t.dataset.c]=t.checked;render()}
  if(t.dataset.i==='unidades'){if(t.value!=='')d.unidades=Math.min(MAX_U,Math.max(1,Math.floor(Number(t.value))||1));render()}
  if(t.id==='np-confirmado'){d.confirmado=t.checked}
  if(t.dataset.f&&t.files.length){const lugar=cupoCroquis()-archivos.length,nuevos=[...t.files];
    archivos.push(...nuevos.slice(0,lugar));
    toast(nuevos.length>lugar?`⚠️ Máximo ${MAX_CROQUIS} archivos: se agregaron ${Math.max(0,lugar)}`:'📎 '+(nuevos.length>1?nuevos.length+' archivos':nuevos[0].name)+' se sube'+(nuevos.length>1?'n':'')+' al guardar');render()}
});
$('#np-b-sig').onclick=siguiente;
$('#np-b-atras').onclick=()=>{if(paso){paso--;while(salta(paso))paso--;intento=false;herr={};render();arriba()}else salir()};
$('#np-x').onclick=salir;
$('#np-borr').onclick=()=>guardar(false,true);
}
const arriba=()=>{const m=$('#np-app');if(m)m.scrollTop=0};
// UX 10/12: además de la lista de arriba, se marca en rojo cada campo que falta y se lleva la pantalla al primero
const CAMPO_ERR=[[/^Falta el cliente/,'input[data-i="cli"]'],[/^Falta el teléfono/,'input[data-i="tel"]'],[/correo del cliente/,'input[data-i="mail"]'],
  [/^Falta la dirección/,'input[data-i="loc"]'],[/^Falta la fecha|^La entrega es como mínimo/,'input[data-i="fecha"]'],
  [/^Elegí la empresa/,'.op[data-k="empresa"]'],[/^Elegí el tipo de solicitud/,'.op[data-k="sol"]'],[/^Elegí el producto/,'.op[data-k="prod"]'],
  [/^Elegí el tamaño/,'.op[data-k="tam"]'],[/^Poné el largo final|^El corte/,'input[data-i="corte"]'],[/^Elegí qué lado/,'.op[data-k="lado"]'],
  [/con o sin motor/,'.op[data-k="motor"]'],[/unidades/,'input[data-i="unidades"]'],[/se entrega pintado/,'.op[data-k="pintado"]'],[/qué se pinta/,'.op[data-k="pDonde"]'],[/pintura exterior/,'.op[data-k="pExt"]'],[/pintura interior/,'.op[data-k="pInt"]'],
  [/color o código exterior/,'input[data-i="pExtOtro"]'],[/color o código interior/,'input[data-i="pIntOtro"]'],[/línea de aberturas/,'.op[data-k="linea"]'],
  [/^Indicá aire/,'.op[data-k="aa"]'],[/^Indicá termotanque/,'.op[data-k="termo"]'],[/^Indicá tanque/,'.op[data-k="tanque"]'],
  [/litros del termotanque/,'input[data-i="termoL"]'],[/litros del tanque/,'input[data-i="tanqueL"]'],[/cliente revisó el pedido/,'#np-confirmado']];
function marcarCampos(errs){
  const app=$('#np-app');if(!app)return false;let primero=null;
  errs.forEach(m=>{const c=CAMPO_ERR.find(([re])=>re.test(m));if(!c)return;const el=app.querySelector(c[1]);if(!el)return;
    const blanco=el.matches('input:not([type=checkbox]),select,textarea')?el:(el.closest('.card')||el.parentElement);
    blanco.classList.add('campo-mal');if(!primero)primero=blanco;
    const quitar=()=>blanco.classList.remove('campo-mal');blanco.addEventListener('input',quitar,{once:true});blanco.addEventListener('click',quitar,{once:true});});
  if(primero){primero.scrollIntoView({block:'center',behavior:'smooth'});if(primero.matches('input,select,textarea'))try{primero.focus({preventScroll:true})}catch(e){}}
  return !!primero;
}
async function siguiente(){
  if(ocupado)return;
  intento=true;const errs=errores();
  if(errs.length){render();if(!marcarCampos(errs))arriba();return}
  intento=false;
  // un presupuesto se guarda en ventas: pasa a arquitectura cuando el cliente lo acepta (orden de compra)
  if(paso===6){await guardar(!!opts.enviar&&!esPresu(),false);return}
  paso++;while(salta(paso))paso++;herr={};render();arriba();
}
async function guardar(enviar,borrador){
  if(ocupado||!opts.onGuardar)return;
  ocupado=true;['#np-b-sig','#np-borr'].forEach(s=>{const b=$(s);if(b)b.disabled=true});
  try{const ok=await opts.onGuardar(limpio(d),{enviar,borrador,archivos:archivos.slice(),valor:opts.pideValor&&Number(valVenta)>0?Number(valVenta):null});if(ok!==false)cerrar(true)}
  finally{ocupado=false;['#np-b-sig','#np-borr'].forEach(s=>{const b=$(s);if(b)b.disabled=false})}
}
function montar(){
  let R0=document.getElementById('nota');if(R0)return R0;
  R0=document.createElement('div');R0.id='nota';
  R0.innerHTML=`<header><div class="np-top"><h1 id="np-tit">Nota de pedido</h1><div><button class="np-hb" id="np-borr">Guardar borrador</button> <button class="np-hb" id="np-x" aria-label="Cerrar">✕</button></div></div>
    <p id="np-h-sub"></p><div class="prog" id="np-prog"></div></header><main id="np-app"></main>
    <footer><button class="b2" id="np-b-atras">← Atrás</button><button class="b1" id="np-b-sig">Siguiente →</button></footer>`;
  document.body.appendChild(R0);conectar(R0);return R0;
}
let inicial='';
async function salir(){if(JSON.stringify(d)!==inicial&&typeof window.confirmar==='function'&&!(await window.confirmar('¿Salir sin guardar la nota de pedido?')))return;agActivo=false;agBorrar();cerrar()}
// ── Autoguardado en el teléfono (UX 10/12) ──
// Si el vendedor sale sin querer (una llamada, el navegador se cierra), la nota queda guardada en este equipo
// y al volver a abrirla se ofrece seguir donde quedó. Los croquis adjuntos no se guardan (son archivos).
const AG_DIAS=7;
const agKey=()=>'bt-nota:'+(typeof myId!=='undefined'&&myId?myId:'')+':'+(opts.proyectoId||(opts.oportunidad?'op-'+opts.oportunidad:'nueva'));
let agTimer=null, agActivo=false;
function agGuardar(){if(!agActivo||raiz()?.querySelector('#np-recup'))return;try{const j=JSON.stringify(d);if(j===inicial)return;
  localStorage.setItem(agKey(),JSON.stringify({d:JSON.parse(j),paso,valVenta,ts:Date.now(),cli:d.cli||''}))}catch(e){}}
function agProgramar(){clearTimeout(agTimer);agTimer=setTimeout(agGuardar,600)}
function agBorrar(){try{localStorage.removeItem(agKey())}catch(e){}}
function agLeer(){try{const g=JSON.parse(localStorage.getItem(agKey())||'null');if(!g||!g.d||Date.now()-g.ts>AG_DIAS*864e5)return null;
  return JSON.stringify(g.d)===inicial?null:g}catch(e){return null}}
function agOfrecer(){
  const g=agLeer(),R0=raiz();let b=R0.querySelector('#np-recup');if(b)b.remove();if(!g)return;
  const min=Math.round((Date.now()-g.ts)/6e4),hace=min<60?`hace ${Math.max(1,min)} min`:min<1440?`hace ${Math.round(min/60)} h`:`hace ${Math.round(min/1440)} d`;
  b=document.createElement('div');b.id='np-recup';
  b.innerHTML=`<span>📝 Tenés una nota sin terminar${g.cli?' de <b>'+esc(g.cli)+'</b>':''} (${hace}).</span><span class="np-recup-b"><button type="button" class="np-rb on">Seguir</button><button type="button" class="np-rb">Descartar</button></span>`;
  const [seguir,desc]=b.querySelectorAll('button');
  seguir.onclick=()=>{d=normProd(Object.assign(nuevo(),g.d));fijarHumedos();paso=Math.min(6,Math.max(0,Number(g.paso)||0));if(g.valVenta!=null)valVenta=String(g.valVenta);
    if(window.notaPrecio){try{window.notaPrecio.abrir(opts,d)}catch(e){console.error(e)}}b.remove();render();arriba();toast('✅ Seguís donde habías quedado')};
  desc.onclick=()=>{agBorrar();b.remove()};
  R0.querySelector('header').after(b);
}
function cerrar(guardado){clearTimeout(agTimer);if(guardado)agBorrar();else agGuardar();agActivo=false;const R0=document.getElementById('nota');if(R0)R0.classList.remove('on');document.body.style.overflow='';if(!guardado&&opts.onCerrar)opts.onCerrar()}
function abrir(o){
  opts=o||{};archivos=Array.isArray(opts.archivos)?opts.archivos.slice(0,MAX_CROQUIS):[];intento=false;  // archivos: croquis que ya vienen (copia de un pedido anterior)
  valVenta=opts.valor==null?'':String(opts.valor);paso=Math.min(6,Math.max(0,Number(opts.paso)||0));herr={};
  d=normProd(Object.assign(nuevo(),o&&o.ficha&&o.ficha.v===2?limpio(o.ficha):{}));fijarHumedos();
  if((!d.puertas||!d.puertas.length)&&!d.sinPuertas)d.puertas=[nuevaPuerta()];
  if(d.sinPuertas)d.puertas=[];if(d.sinVentanas)d.ventanas=[];guardadoNo={};
  fecha0=d.fecha||'';
  if(!d.cli&&o&&o.cliente)d.cli=o.cliente;
  if(!d.empresa&&o&&o.empresa)d.empresa=o.empresa;
  if(window.notaPrecio){try{window.notaPrecio.abrir(opts,d)}catch(e){console.error(e)}}
  const R0=montar();$('#np-tit').textContent=opts.titulo||'Nueva nota de pedido';$('#np-borr').style.display=opts.borrador===false?'none':'';
  // la planta libre por defecto y los nombres de las ventanas automáticas se ponen antes de la foto inicial:
  // si no, una nota sin espacios (por ejemplo la del asistente) preguntaba "¿Salir sin guardar?" sin haber tocado nada
  libreSiVacio();syncAuto();
  inicial=JSON.stringify(d);R0.classList.add('on');document.body.style.overflow='hidden';render();arriba();
  agActivo=true;agOfrecer();
}
// Funciones para mostrar una nota guardada fuera del asistente
function conD(f,fn){const pd=d,pp=paso;d=normProd(Object.assign(nuevo(),limpio(f||{})));try{return fn()}finally{d=pd;paso=pp}}
function faltantes(f){return conD(f,()=>{const out=[];revisandoGuardada=true;try{for(paso=0;paso<6;paso++)out.push(...errores())}finally{revisandoGuardada=false}if(!d.confirmado)out.push('Falta la confirmación del cliente');return out})}
// Agrega las claves que la base ya exige para pasar a arquitectura (largo/ancho/alto, puerta, elec, sani, confirmada).
// largo, ancho, alto y elec ya vienen de la nota (en cm y por espacio); solo se suman las que faltan.
function compat(f){return conD(f,()=>({v:2,...limpio(d),
    // la base exige 'puerta' para pasar de ventas: la venta del contenedor sin aberturas y "tal cual plano" también cuentan
    puerta:d.sinPuertas?'No lleva':d.puertaP?'A confirmar':(d.puertas.map(p=>p.tipo).filter(Boolean).join(' + ')||(d.segunPlano?'Según plano':esSolo(d.prod)?'Sin puertas nuevas':'')),
    sani:d.espacios.some(x=>ITEMS[x.tipo])?'Sí':'No',confirmada:!!d.confirmado}))}
function nombreSugerido(f){const M={oficina:'Oficina',vivienda:'Vivienda',sanitario:'Sanitario'};const u=Math.floor(Number(f.unidades))||1;const pr=normProd({prod:f.prod}).prod;const c=normProd(limpio(f)).cont;if(c)return (u>1?u+' × ':'')+c+(c==='Contenedor reefers'&&f.tam?' '+f.tam:'')+(f.cli?' — '+f.cli:'');return (u>1?u+' × ':'')+[(pr&&pr!=='Módulo habitable'?pr:(M[f.modelo]||pr||'Pedido')),f.tam].filter(Boolean).join(' ')+(f.cli?' — '+f.cli:'')}
function tipoTrabajo(f){if(f.prod==='Contenedor')return 'Contenedor '+(/^40/.test(f.tam||'')?'40':'20')+' pies';if(f.prod==='Reefer')return 'Reefer';if(f.prod==='Contenedor cortado')return 'Modificación contenedor';const pr=normProd({prod:f.prod}).prod;if(pr&&pr!=='Módulo habitable')return pr;return f.modelo==='oficina'?'Oficina':'Módulo habitable'}

// ── Cómputo para el costeo (solo lo usa el administrador) ──
// Devuelve una línea por cada cosa a costear: clave (nombre en la lista de costos), rubro, unidad y cantidad.
// Las superficies son aproximadas a partir de las medidas del contenedor; el administrador puede corregirlas.
function lineasCosteo(){
  const out=[];const r2=x=>Math.round(x*100)/100;
  const add=(clave,rubro,unidad,cant,det='',pend=false)=>{if(!(cant>0))return;const ya=out.find(x=>x.clave===clave&&x.det===det);if(ya)ya.cant=r2(ya.cant+cant);else out.push({clave,rubro,unidad,cant:r2(cant),det,pend})};
  // A qué espacio pertenece cada ítem (pedido de Cristian 15/12: el costeo agrupa lo que suma cada baño, cocina, habitación…).
  // Solo marca: no cambia ninguna cantidad. Un ítem compartido (muros, puertas interiores, ventanas por m²) se reparte por espacio;
  // lo que no se marca queda en "Resto del módulo".
  const marcas={},marca=(clave,det,esp,cant)=>{if(!esp||!(cant>0))return;const k=clave+'|'+(det||''),m=marcas[k]||(marcas[k]={});m[esp]=(m[esp]||0)+cant};
  const espDeVentana=v=>{const x=d.espacios.find(y=>y.tipo!==LIBRE&&etiqueta(y)===v.esp);return x?ESP[x.tipo]:''};
  const L=largoTot()/100,A=(Number(d.ancho)||0)/100,H=(Number(d.alto)||0)/100;
  const paredes=2*(L+A)*H, techo=L*A, piso=L*A;
  if(d.tam)add('Contenedor '+d.tam+(d.ot?' OT':'')+(d.prod==='Reefer'?' reefer '+(d.motor||'').toLowerCase():''),'mat','c/u',1);
  if(conCorte())add('Corte de contenedor','mo','c/u',1,d.corte?d.corte+' cm':'');
  // espacios
  const esp=d.espacios, humedos=esp.filter(x=>ITEMS[x.tipo]);
  // sin costos de armado (decisión de Cristian 26/11): la mano de obra va por m²
  esp.forEach(x=>{
    // el baño es un solo ítem con lo fijo (inodoro, vanitory, lavamatic y espejo, pedido de Cristian 30/11). Cada pieza sigue
    // en la lista para el taller, con costo 0 (queda incluida en "Baño"). El termotanque es el de Instalaciones.
    if(x.tipo==='bano'){add(BANO,'mat','c/u',1);marca(BANO,'','Baño',1)}
    // bajo mesada y alacena van por metro de mesada (pedido de Cristian 27/11)
    (x.items||[]).forEach(it=>{if(x.tipo==='bano'&&it==='Termotanque')return;
      if(x.tipo==='cocina'&&(it==='Bajo mesada'||it==='Alacena')){add('Cocina · '+it,'mat','ml',mlDe(x));marca('Cocina · '+it,'',ESP.cocina,mlDe(x));return}
      const k=(x.tipo==='bano'?'Sanitario · ':'Cocina · ')+it;add(k,'mat','c/u',1);marca(k,'',ESP[x.tipo],1)})});
  // Módulo habitable Company: todos los muebles de cocina, baño y habitaciones van en un solo ítem "Mobiliario Company"
  // (USD 2.500, Cristian 16/12, migración 0062). Bajo mesada, alacena y mueble del baño siguen para el taller, con costo 0.
  if(d.prod==='Módulo habitable Company')add(MOB_COMPANY,'mat','c/u',1);
  // cada baño y cada habitación llevan sí o sí tabique y puerta (pedido de Cristian 27/11)
  const T=tabs(),nCerr=cerrados();
  const nPInt=nPuertasInt();   // la planta libre no lleva puerta propia
  add(MURO,'mat','c/u',murosInternos());
  if(humedos.length)add('Instalación sanitaria por ambiente','mat','c/u',humedos.length);
  humedos.forEach(x=>marca('Instalación sanitaria por ambiente','',ESP[x.tipo],1));
  // muros y puertas interiores: uno por baño y habitación primero (los llevan sí o sí), lo que sobra a los demás espacios
  const reparto=(clave,n)=>{const orden=esp.filter(x=>x.tipo!==LIBRE).sort((a,b)=>(/^(bano|habitacion)$/.test(b.tipo)?1:0)-(/^(bano|habitacion)$/.test(a.tipo)?1:0));
    orden.forEach(x=>{if(n>0){marca(clave,'',ESP[x.tipo],1);n--}})};
  reparto(MURO,murosInternos());
  const enZona=u=>Math.max(1,esp.filter(x=>x.ubi===u).length);
  const Lz=u=>{const i=UBI.indexOf(u);return d.tab&&i>=0?largoZona(T,i)/T.Li*L:L/3};
  let humedo=0;
  let humedoT=0;
  // Company con interior de melamina: los 140 / 70 m² ya incluyen las paredes de baño y cocina, y el techo de PVC va entero
  const companyMel=/Company$/.test(d.prod||'')&&(d.rev||[]).length===1&&d.rev[0]==='Melamina';
  humedos.forEach(x=>{const m=/Company$/.test(d.prod||'')&&x.tipo==='bano'?M2_BANO_COMPANY:2*(Lz(x.ubi)+A)*H/enZona(x.ubi)*REV_DESP;humedo+=m;
    // Company con melamina: las paredes ya están en los 140 / 70 m²; el techo se cotiza igual (antes el return lo salteaba)
    if(lleva(x.rev)&&!(companyMel&&x.rev==='Melamina')){if(x.rev==='Melamina'){add(MELAMINA,'mat','m²',m);marca(MELAMINA,'',ESP[x.tipo],m)}else add('Revestimiento '+x.rev.toLowerCase()+' (baño/cocina)','mat','m²',m,etiqueta(x))}
    const mT=Lz(x.ubi)*A/enZona(x.ubi)*REV_DESP;if(companyMel&&x.revT==='PVC')return;if(lleva(x.revT))humedoT+=mT;
    if(lleva(x.revT)){if(x.revT==='Melamina'){add(MELAMINA,'mat','m²',mT);marca(MELAMINA,'',ESP[x.tipo],mT)}else add('Revestimiento de techo '+x.revT.toLowerCase()+' (baño/cocina)','mat','m²',mT,etiqueta(x))}});
  // terminaciones
  // pintura: un solo ítem (exterior + interior), en tachos de 20 l. Se redondea para arriba al final.
  // Los m² de cada cara salen de la medida del módulo (m2Cara, pedido de Cristian 30/11).
  const cara=m2Cara();
  const m2Pint=cara*((d.pExt===SIN_PINT?0:1)+((d.pInt&&d.pInt!=='Sin pintura')?1:0));
  // el costo va por m² (pedido de Cristian 30/11): "Pintura por m²". Los tachos siguen para el taller, con costo 0.
  if(!esSolo(d.prod)||d.pExt||d.pExtP){add(PINT_M2_ITEM,'mat','m²',m2Pint,'',d.pExtP);add('Pintura','mat',PINT_UNI,m2Pint/PINT_M2,'',d.pExtP)}
  // Company: el techo exterior es de chapa trapezoidal (la garita, pintado), así que el revestimiento exterior
  // no lo cubre: se descuenta el techo (largo × ancho) de la cara (Cristian 4/12).
  const compExt=/Company$/.test(d.prod||'');
  if(d.revExt&&d.revExt!=='Sin revestimiento')add('Revestimiento exterior · '+d.revExt,'mat','m²',compExt?Math.max(cara-techo,0):cara);
  // aislación de paredes y techo en los módulos armados
  if(esModulo(d.prod))add('Aislación térmica','mat','m²',paredes+techo);
  if(lleva(d.piso))add('Piso · '+d.piso,'mat','m²',piso);
  // la cara entera, sin descontar lo que ocupa el baño o la cocina (Cristian 30/11)
  const resto=cara, dest=revDestinos();
  // si todos los espacios cargados son baño o cocina, el resto del módulo (lo que no es baño ni cocina) igual lleva el revestimiento interior
  const revs=(d.rev||[]).filter(v=>v!=='Sin revestimiento'&&v!=='Solo pintura');
  // Company con interior de melamina (Cristian 3/12, datos de planta): las paredes consumen 140 m² en 40' y 70 m² en 20'
  // (otra medida, proporcional: 3,5 m² por pie) y el techo va de PVC (largo × ancho). Techo exterior: chapa trapezoidal
  // cincada; la garita lleva el techo pintado.
  const company=/Company$/.test(d.prod||'');
  if(company){if(d.prod==='Garita de seguridad Company')add(PINT_M2_ITEM,'mat','m²',techo,'techo');else add('Chapa trapezoidal','mat','m²',techo,'techo')}
  if(company&&revs.length===1&&revs[0]==='Melamina'){const pies=largoTot()/PIE_CM,p=[20,40].find(x=>Math.abs(pies-x)/x<=0.06);
    add(MELAMINA,'mat','m²',p?M2_MEL_COMPANY[p]:pies*M2_MEL_COMPANY.porPie,'paredes');add('Revestimiento interior · PVC','mat','m²',techo,'techo');revs.length=0}
  revs.forEach(v=>{
    if(!dest.length){add(v==='Melamina'?MELAMINA:'Revestimiento interior · '+v,'mat','m²',resto/d.rev.length);return}
    const n=d.rev.length>1?dest.filter(x=>d.revAsig[x.k]===v).length:dest.length;
    if(n)add(v==='Melamina'?MELAMINA:'Revestimiento interior · '+v,'mat','m²',resto*n/dest.length)});
  if(nPInt&&d.pInterior!==NO){const k=d.pInterior?'Puerta interior · '+d.pInterior:'Puerta interior';add(k,'mat','c/u',nPInt);reparto(k,nPInt)}
  // aberturas
  if(d.puertaP)add('Puerta exterior (a confirmar)','mat','c/u',d.puertas.length||1,'',true);
  else if(d.segunPlano&&!d.sinPuertas&&!d.puertas.some(p=>p.tipo))add('Puerta exterior (según plano)','mat','c/u',1,'',true);
  else d.puertas.forEach(p=>{if(!p.tipo)return;add('Puerta exterior · '+(PUERTA_MAT[p.tipo]||p.tipo)+(p.tipo===PUERTA_ORIG?'':' '+(p.med==='Otra'?'medida especial':(p.med||'90')+' cm')),'mat','c/u',1,p.med==='Otra'?p.ancho+' × '+p.alto+' cm':'');
    if(p.prot==='Reja')add('Reja de puerta','mat','c/u',1);if(p.prot==='Postigón')add('Postigón','mat','c/u',1)});
  // ventanas: el costo es uno solo por m² (MO+MAT) y el DVH suma un adicional por m² (pedido de Cristian 26/11).
  // Cada ventana sigue como ítem para el taller y la carpintería, con costo 0 (queda incluida en el m²).
  const m2V=d.ventanas.reduce((s,v)=>{const m=String(v.med||'').match(/(\d+) × (\d+)/);const an=Number(v.ancho)||(m?+m[1]:0),al=Number(v.alto)||(m?+m[2]:0);return s+an*al/10000},0);
  // solo el hueco: bastidor y corte por m², sin ventana, vidrio ni mosquitero
  const hueco=soloHueco();
  // rubros (decisión de Cristian 30/11): la mano de obra del taller va toda en los USD 80 por m²; las ventanas son de la
  // carpintería (Terceros) y el hueco suma como material
  const m2De=v=>{const m=String(v.med||'').match(/(\d+) × (\d+)/);return (Number(v.ancho)||(m?+m[1]:0))*(Number(v.alto)||(m?+m[2]:0))/10000};
  if(hueco)add(HUECO_M2,'mat','m²',m2V);
  // Company: cada ventana se cobra con el insumo "Ventana Company" (precio por unidad), no por m² (Cristian 4/12, 0051)
  else if(/Company$/.test(d.prod||''))add('Ventana Company','ter','c/u',d.ventanas.length);
  else{add(VENT_M2,'ter','m²',m2V);if(esDVH())add(DVH_M2,'ter','m²',m2V)}
  d.ventanas.forEach(v=>{const e=espDeVentana(v),mk=(k,c,det='')=>marca(k,det,e,c);
    if(hueco){mk(HUECO_M2,m2De(v));if(v.prot==='Reja'){add('Reja de ventana','mat','c/u',1);mk('Reja de ventana',1)}return}
    if(/Company$/.test(d.prod||''))mk('Ventana Company',1);else{mk(VENT_M2,m2De(v));if(esDVH())mk(DVH_M2,m2De(v))}
    const kv='Ventana '+(lleva(d.linea)?d.linea:'')+(esDVH()&&d.linea!=='DVH'?' DVH':'')+' · '+(v.med==='Otra'?'medida especial':(v.med||'').replace(' (baño)','')),dv=v.med==='Otra'?v.ancho+' × '+v.alto+' cm':'';
    add(kv,'mat','c/u',1,dv);mk(kv,1,dv);
    if(v.prot==='Reja'){add('Reja de ventana','mat','c/u',1);mk('Reja de ventana',1)}if(v.prot==='Mosquitero'){add('Mosquitero','mat','c/u',1);mk('Mosquitero',1)}
    // cortina opcional por ventana (decisión de Cristian 30/11): una por ventana marcada, insumo de "Cortina roller"
    if(v.cortina===CORTINA){add(CORTINA,'mat','c/u',1);mk(CORTINA,1)}});
  // instalaciones
  const el=Object.values(d.elec||{});
  if(!esSolo(d.prod)&&!d.sinElec)add('Tablero y disyuntor','mat','c/u',1);
  add('Toma','mat','c/u',el.reduce((s,x)=>s+(x.tomas||0),0));
  ['Plafón','Tubo LED'].forEach(t=>add('Luz · '+t,'mat','c/u',el.filter(x=>x.tipo===t).reduce((s,x)=>s+(x.luces||0),0)));
  if(d.aa==='Solo pre-instalación')add('Pre-instalación de aire','mat','c/u',aaCant());
  if(d.aa==='Sí, con equipo')add('Aire acondicionado '+(d.aaFrig||''),'mat','c/u',aaCant());
  // Company (Cristian 16/12, migración 0063): cada puerta exterior suma brazo hidráulico y antipánico (USD 200)
  // y cada aire con equipo, su ménsula (USD 100)
  if(/Company$/.test(d.prod||'')){
    if(!d.sinPuertas&&!d.puertaP)add('Brazo hidráulico y antipánico','mat','c/u',d.puertas.filter(p=>p.tipo).length);
    if(d.aa==='Sí, con equipo')add('Ménsula de aire acondicionado','mat','c/u',aaCant())}
  if(d.termo==='Sí')add('Termotanque '+(d.termoTipo||'').toLowerCase(),'mat','c/u',1,d.termoL?d.termoL+' l':'');
  if(d.tanque==='Sí')add('Tanque de agua','mat','c/u',1,d.tanqueL?d.tanqueL+' l':'');
  // generales
  // toda la mano de obra del taller: m² de piso × USD 80 (decisión de Cristian 30/11, incluye la eléctrica).
  // Baño, sanitaria y pintura suman solo como materiales.
  if(!esSolo(d.prod))add('Mano de obra general','mo','m²',piso);
  // todo lo eléctrico se costea por m² (pedido de Cristian 26/11): los ítems de arriba quedan para el taller con costo 0
  if(!esSolo(d.prod)&&!d.sinElec)add('Instalación eléctrica','mo','m²',piso);
  // sin instalación eléctrica: va en 0 para que la base no la calcule sola desde los m² de la mano de obra (regla de la 0030)
  if(!esSolo(d.prod)&&d.sinElec)out.push({clave:'Instalación eléctrica',rubro:'mo',unidad:'m²',cant:0,det:'no lleva',pend:false});
  // los Company no suman flete (Cristian 16/12)
  if(!/Company$/.test(d.prod||''))add('Flete','ter','c/u',1,d.loc||'');
  // van en todos los pedidos, sea cual sea el producto (pedido de Cristian 19/11): el administrador carga en Costos cuánto es por unidad
  add('Comisión de venta','otr','c/u',1);
  add('Amortización de planta y máquinas','otr','c/u',1);
  // varias unidades iguales: todo se multiplica por la cantidad
  const u=unidades();if(u>1)out.forEach(x=>x.cant=r2(x.cant*u));
  out.forEach(x=>{if(x.unidad===PINT_UNI)x.cant=Math.ceil(x.cant-1e-9)});
  // espacio de cada ítem (también por la cantidad de unidades); los revestimientos de baño/cocina ya traen el espacio en el detalle
  out.forEach(x=>{const m=marcas[x.clave+'|'+(x.det||'')];if(m){x.esp={};Object.keys(m).forEach(k=>x.esp[k]=r2(m[k]*u))}
    else{const e=d.espacios.find(y=>ITEMS[y.tipo]&&/\(baño\/cocina\)$/.test(x.clave)&&etiqueta(y)===x.det);if(e)x.esp={[ESP[e.tipo]]:x.cant}}});
  return out;
}
// Cocina y habitación como un solo ítem con su desglose, igual que el baño (Cristian 28/12). lineasCosteo no cambia (la usan el
// taller y las carpinterías); acá, para costear, lo que va dentro del ítem se separa en líneas incl:true (costo 0).
//   · Cocina: bacha, bajo mesada y alacena (hasta 1,40 m de mesada; lo que pase se cobra por metro) e instalación sanitaria.
//   · Habitación: un muro y una puerta interior. La ventana sigue por m².
// act: qué ítems ya tienen desglose cargado en la base. Los Company, y las cocinas o habitaciones que no llevan todo, siguen como antes.
function lineasPrecio(act){
  let out=lineasCosteo();if(!act||/Company$/.test(d.prod||''))return out;
  const u=unidades(),r2=x=>Math.round(x*100)/100;
  const saca=(re,n,esp)=>{if(!(n>0))return;const i=out.findIndex(x=>!x.incl&&re.test(x.clave));if(i<0)return;const x=out[i],q=r2(Math.min(x.cant,n));
    const parte={...x,cant:q,det:[x.det,'incluido en '+esp].filter(Boolean).join(' · '),incl:true,esp:{[esp]:q}};
    const queda=r2(x.cant-q),e={...(x.esp||{})};if(e[esp]){e[esp]=r2(e[esp]-q);if(!(e[esp]>0))delete e[esp]}
    out.splice(i,1,...(queda>0?[{...x,cant:queda,esp:e}]:[]),parte)};
  const item=(esp,n)=>out.push({clave:esp+' completa',rubro:'mat',unidad:'c/u',cant:n,det:'',pend:false,esp:{[esp]:n}});
  const coc=d.espacios.filter(x=>x.tipo==='cocina'&&COCINA_FIJO.every(i=>(x.items||[]).includes(i))),nc=coc.length*u;
  if(act['Cocina completa']&&nc){const ml=coc.reduce((s,x)=>s+Math.min(mlDe(x),ML_COCINA),0)*u;
    saca(/^Cocina · Bacha monocomando$/,nc,'Cocina');saca(/^Cocina · Bajo mesada$/,ml,'Cocina');saca(/^Cocina · Alacena$/,ml,'Cocina');
    saca(/^Instalación sanitaria por ambiente$/,nc,'Cocina');item('Cocina',nc)}
  const nh=d.pInterior===NO?0:cuenta('habitacion')*u;
  if(act['Habitación completa']&&nh){saca(/^Muro interior$/,nh,'Habitación');saca(/^Puerta interior/,nh,'Habitación');item('Habitación',nh)}
  return out}
// ── Breve descripción para quien aprueba (pedido de Cristian 27/11): 6 a 8 renglones con lo que se pidió ──
function breve(){
  const out=[],lc=t=>String(t||'').toLowerCase().replace(/\b(pvc|wpc|dvh|led|osb)\b/g,m=>m.toUpperCase()),L=largoTot()/100,A=(Number(d.ancho)||0)/100,m2=L*A,u=unidades();
  const n2=x=>(Math.round(x*10)/10).toLocaleString('es-AR');
  out.push(`${u>1?u+' × ':''}${nomProd()||'?'}${d.tam&&!d.cont?' '+d.tam:''}${m2?` · ${n2(L)} × ${n2(A)} m (${n2(m2)} m²)`:''}${d.sol?' · '+lc(d.sol):''}`);
  if(soloCont())out.push('Contenedor marítimo tal cual, sin modificaciones'+((d.serie||'').trim()?' · N° de serie '+d.serie.trim():'')+'.'+(pintTxt()?' '+pintTxt()+'.':''));
  if(plantaLibre())out.push('Planta libre: todo el contenedor, sin espacios definidos.');
  else if(d.espacios.length){const c={};d.espacios.forEach(x=>c[x.tipo]=(c[x.tipo]||0)+1);
    out.push('Ambientes: '+Object.keys(ESP).filter(k=>c[k]).map(k=>(c[k]>1?c[k]+' ':'')+(c[k]>1&&k==='habitacion'?'habitaciones':c[k]>1&&k==='libre'?'plantas libres':lc(ESP[k])+(c[k]>1?'s':''))).join(', ')+'.');
    d.espacios.filter(x=>ITEMS[x.tipo]).forEach(x=>{const it=(x.items||[]).map(itemTxt);out.push(`${etiqueta(x)}: ${it.length?lc(it.join(', ')):'sin artefactos marcados'}${x.tipo==='cocina'&&(x.items||[]).some(i=>i==='Bajo mesada'||i==='Alacena')?' ('+n2(mlDe(x))+' m de mesada)':''}${lleva(x.rev)?', revestimiento '+lc(x.rev):''}.`)})}
  else if(!esSolo(d.prod))out.push('Sin divisiones.');
  const term=[];if(esModulo(d.prod))term.push('aislado');
  const ri=(d.rev||[]).filter(v=>v!=='Sin revestimiento');if(ri.length)term.push('interior '+lc(ri.join(' y ')));
  if(d.revExt&&d.revExt!=='Sin revestimiento')term.push('exterior '+lc(d.revExt));
  if(lleva(d.piso))term.push('piso '+lc(d.piso));
  if(term.length)out.push('Terminaciones: '+term.join(', ')+'.');
  const pu=d.puertaP?['puertas a confirmar']:puertasVal().filter(p=>p.tipo).map(p=>lc(p.tipo)+(p.tipo===PUERTA_ORIG?'':' '+(p.med==='Otra'?p.ancho+' × '+p.alto:(p.med||'?'))+' cm'));
  const ve=d.ventanas.map(v=>(v.ancho&&v.alto?v.ancho+' × '+v.alto:'medida a elegir')+(v.esp?' en '+lc(v.esp):''));
  if(d.sinPuertas&&d.sinVentanas&&!d.segunPlano)out.push('Aberturas: no lleva.');
  else if(pu.length||ve.length||d.segunPlano)out.push(`Aberturas: ${d.segunPlano?'tal cual plano. ':''}${pu.length?pu.length+' puerta'+(pu.length>1?'s':'')+' ('+pu.join(', ')+')':'sin puertas nuevas'}${ve.length?', '+ve.length+' ventana'+(ve.length>1?'s':'')+' ('+ve.join('; ')+')':''}${lleva(d.linea)?', línea '+d.linea:''}${soloHueco()&&ve.length?', ventanas: solo el hueco con bastidor':esDVH()?', vidrio DVH':''}.`);
  const ins=[];if(d.aa&&d.aa!=='No')ins.push(aaCant()+' aire'+(aaCant()>1?'s':'')+(d.aa==='Solo pre-instalación'?' (solo pre-instalación)':d.aaFrig?' de '+d.aaFrig:''));
  if(d.termo==='Sí')ins.push('termotanque'+(d.termoL?' '+d.termoL+' l':''));if(d.tanque==='Sí')ins.push('tanque de agua'+(d.tanqueL?' '+d.tanqueL+' l':''));
  if(d.sinElec)ins.push('sin instalación eléctrica');
  if(ins.length)out.push('Instalaciones: '+ins.join(', ')+'.');
  if(d.obs&&d.obs.trim())out.push('Observaciones: '+d.obs.trim().slice(0,160)+(d.obs.trim().length>160?'…':''));
  return out}
// Datos para comparar el precio por m² con los valores de referencia: m² de piso por unidad, 20 o 40 pies y si lleva baño o cocina
function datosM2(){const L=largoTot()/100,A=(Number(d.ancho)||0)/100;
  return {aplica:esModulo(d.prod)&&!/Company$/.test(d.prod||'')&&L*A>0,m2:L*A,pies:/^40/.test(d.tam||'')?40:20,conBano:d.espacios.some(x=>ITEMS[x.tipo]),unidades:unidades(),nombre:nomProd()}}
window.NotaPedido={abrir,cerrar,MOB_COMPANY,MOB_INCLUIDO,
  breve:f=>conD(f,()=>breve()),datosM2:f=>conD(f,()=>datosM2()),
  lineasCosteo:f=>conD(f,()=>lineasCosteo()),lineasPrecio:(f,act)=>conD(f,()=>lineasPrecio(act)),
  resumen:f=>conD(f,()=>resumenCuerpo()),
  dibujos:f=>conD(f,()=>(d.espacios.length?planoSVG():'')+abertSVG()),
  pendientes:f=>conD(f,()=>pendientes()),
  // venta de contenedor marítimo tal cual (sin modificaciones): no ocupa posición en planta (Cristian 29/12, migración 0066)
  esContenedor:f=>conD(f,()=>soloCont()),
  faltantes,compat,nombreSugerido,tipoTrabajo,EMPRESAS,
  // limitaciones de aberturas: la app las trae de la base (migración 0022) y las pasa acá
  LIM_DEF,limites:()=>LIM,setLimites:l=>{LIM=Array.isArray(l)&&l.length?l:LIM_DEF},
  // tipología del proyecto, para la receta de materiales: producto, tamaño y cantidad de unidades
  TIPOLOGIAS:[...PROD_MOD,'Contenedor cortado','Reefer','Contenedor'],TAMS:Object.keys(MED),
  tipologia:f=>conD(f,()=>({prod:d.prod,tam:d.tam,unidades:unidades()})),
  // adj: función que devuelve los planos del proyecto [{nombre,blob}] o [{nombre,url}] para sumarlos al PDF
  // pid: el proyecto, para sumar el precio del presupuesto
  armar:(f,adj,pid)=>{const pd=d,pa=archivos;d=normProd(Object.assign(nuevo(),limpio(f)));archivos=[];return armarPDF(adj||(()=>[]),pid||null).finally(()=>{d=pd;archivos=pa})},
  PDF_DIB,
  // PDF de revisión del administrador: bloques = html extra (precio, costo, ítems) después de la nota, sin la firma
  pdfRevision:(f,btn,adj,pid,bloques)=>{const pd=d,pa=archivos;d=normProd(Object.assign(nuevo(),limpio(f)));archivos=[];pdfRev={bloques:bloques||[]};
    return descargarPDF(btn||{textContent:'',disabled:false},adj||(()=>[]),pid||null).finally(()=>{d=pd;archivos=pa;pdfRev=null})},
  pdf:(f,btn,adj,pid)=>{const pd=d,pa=archivos;d=normProd(Object.assign(nuevo(),limpio(f)));archivos=[];return descargarPDF(btn||{textContent:'',disabled:false},adj||(()=>[]),pid||null).finally(()=>{d=pd;archivos=pa})}};
})();
