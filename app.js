import { createStore, configured } from "./store.js";

const DIAS = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
const DIAS_C = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
const TIPOS = ["Sugerencia","Platillo que me gustaría","Queja","Felicitación"];
const $app = document.getElementById("app");

// Modo demo (sin Firebase o con ?demo en la dirección): empieza vacío. Los datos reales
// NUNCA van en este archivo porque es público; se importan desde el Excel en la app.
const SEED = { ajustes: { general: { negocio: "Control de Comidas", precio: 12 } } };
const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";

// ---------- utilidades ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2,"0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parse = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate()+n); return iso(d); };
const monday = s => { const d = parse(s); const wd = (d.getDay()+6)%7; d.setDate(d.getDate()-wd); return iso(d); };
const hoy = () => iso(new Date());
const corta = s => { const d = parse(s); return `${d.getDate()} ${MESES[d.getMonth()]}`; };
const money = n => "$" + (Math.round(n*100)/100).toLocaleString("es-MX", {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2});
const uid = () => Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4);
const fechaSug = f => { if (!f) return "ahora"; const d = f.toDate ? f.toDate() : new Date(f); return isNaN(d) ? "" : `${d.getDate()} ${MESES[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fechaMs = f => !f ? Date.now() : f.toMillis ? f.toMillis() : new Date(f).getTime();
let toastT;
function toast(msg){ const t = document.getElementById("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(()=>t.hidden = true, 2800); }

// ---------- estado ----------
const S = {
  store:null, user:null, admin:false, denied:false, loginErr:"", loginBusy:false,
  ajustes:{precio:12, negocio:"Control de Comidas"},
  clientes:{}, entregas:{}, abonos:[], menus:{}, plantillas:{}, sugerencias:[],
  semana: monday(hoy()), semanaMenu: monday(hoy()), dia: hoy(),
  editCliente:null, confirm:null, sugFiltro:"nuevas", sentOk:false, importPreview:null, fotos:{},
};

const queues = {};
function write(path, fn){
  const next = (queues[path] || Promise.resolve()).then(fn).catch(e => {
    console.error(e);
    toast(e?.code === "permission-denied" ? "No tienes permiso para guardar esto." : "No se pudo guardar. Revisa tu conexión e inténtalo otra vez.");
    throw e;
  });
  queues[path] = next.catch(()=>{}); return next;
}

// ---------- cálculos (misma lógica que el Excel) ----------
function marcasDe(cid){
  const out = [];
  for (const doc of Object.values(S.entregas)) {
    const m = (doc.marcas || {})[cid]; if (!m) continue;
    for (const [f, p] of Object.entries(m)) if (p) out.push({fecha:f, precio:Number(p)||S.ajustes.precio});
  }
  return out;
}
function cuenta(c){
  const t = hoy(), marcas = marcasDe(c.id);
  const consumo = marcas.reduce((a,m)=>a+m.precio,0);
  let pagado = (c.inicio && c.inicio <= t) ? (Number(c.pagoInicial)||0) : 0;
  for (const a of S.abonos) if (a.clienteId === c.id && a.fecha && a.fecha <= t) pagado += Number(a.importe)||0;
  const neto = Math.round((pagado - consumo)*100)/100;
  const saldo = Math.max(0, neto), deuda = Math.max(0, -neto);
  return {comidas:marcas.length, consumo, pagado, saldo, deuda, alcanza: c.modalidad === "Pago" ? Math.floor(saldo / S.ajustes.precio) : null};
}
const clientesActivos = () => Object.values(S.clientes).filter(c=>c.activo!==false).sort((a,b)=>(a.orden??0)-(b.orden??0) || a.nombre.localeCompare(b.nombre));
const marcado = (cid, f) => !!((S.entregas[monday(f)]?.marcas || {})[cid] || {})[f];

// ---------- navegación ----------
const VISTAS_ADMIN = [["semana","Entregas"],["clientes","Clientes"],["abonos","Abonos"],["menu","Menú"],["buzon","Buzón"]];
const VISTAS_PUB = [["menu","Menú de la semana"],["buzon","Buzón de sugerencias"]];
const vistas = () => S.admin ? VISTAS_ADMIN : VISTAS_PUB;
function vista(){
  const h = location.hash.slice(1);
  if (h === "admin" && !S.admin) return "admin";
  return vistas().some(x=>x[0]===h) ? h : vistas()[0][0];
}
const svg = p => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  semana: svg('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8.5 15l2.5 2.5 4.5-5"/>'),
  clientes: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.3-5.5 6.5-5.5s5.9 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .8 3.2 2.6 3.5 5.2"/>'),
  abonos: svg('<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>'),
  menu: svg('<path d="M3 12h18a9 9 0 0 1-18 0z"/><path d="M8 3.5c-.8 1 .8 2-.1 3.2M12 2.5c-.8 1 .8 2.2-.1 3.6M16 3.5c-.8 1 .8 2-.1 3.2"/>'),
  buzon: svg('<path d="M3 13l2.5-8h13L21 13v6a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/>'),
};
function renderTabs(){
  const v = vista(), nuevas = S.sugerencias.filter(s=>!s.leida).length;
  const badge = k => k==="buzon"&&S.admin&&nuevas?`<span class="badge">${nuevas}</span>`:"";
  const tabs = vistas().map(([k,l]) => `<a class="vt" href="#${k}" ${k===v?'aria-current="page"':""}>${esc(l)}${badge(k)}</a>`).join("");
  const extra = S.user ? `<button class="topbtn" data-act="logout">Salir</button>` : `<a href="#admin" ${v==="admin"?'aria-current="page"':""}>Administrar</a>`;
  document.getElementById("tabs").innerHTML = tabs + extra;
  // barra inferior para celular: todas las secciones a la vista, sin deslizar
  const corto = {semana:"Entregas", clientes:"Clientes", abonos:"Abonos", menu:"Menú", buzon:"Buzón"};
  document.getElementById("bottomnav").innerHTML = vistas().map(([k]) =>
    `<a href="#${k}" ${k===v?'aria-current="page"':""}>${ICON[k]}<span>${corto[k]}</span>${badge(k)}</a>`).join("");
  document.getElementById("bizName").textContent = S.ajustes.negocio || "Control de Comidas";
  document.getElementById("who").textContent = S.admin ? "Administración" : "";
}
addEventListener("hashchange", ()=>{ S.confirm=null; render(); scrollTo(0,0); });

function render(){
  renderTabs();
  if (!S.store) { $app.innerHTML = `<p class="muted">Cargando…</p>`; return; }
  const v = vista();
  const html = ({admin:vLogin, semana:vSemana, clientes:vClientes, abonos:vAbonos, menu:S.admin?vMenu:vMenuPublico, buzon:vBuzon})[v]();
  const dirty = [...$app.querySelectorAll("input[id],textarea[id]")].filter(el =>
    el.type === "checkbox" ? el.checked !== el.defaultChecked : el.type !== "password" && el.value !== el.defaultValue)
    .map(el => [el.id, el.type === "checkbox" ? el.checked : el.value]);
  const selVals = [...$app.querySelectorAll("select[id]")].map(el => [el.id, el.value]);
  const act = document.activeElement && $app.contains(document.activeElement) ? document.activeElement : null;
  const focusId = act?.id, sel = act && "selectionStart" in act ? [act.selectionStart, act.selectionEnd] : null;
  $app.innerHTML = html;
  for (const [id, val] of dirty) { const el = document.getElementById(id); if (el && !el.disabled) { if (el.type === "checkbox") el.checked = val; else el.value = val; } }
  for (const [id, val] of selVals) { const el = document.getElementById(id); if (el && [...el.options].some(o=>o.value===val)) el.value = val; }
  if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); try { if (sel) el.setSelectionRange(sel[0], sel[1]); } catch {} } }
  validarSug();
}

// ---------- Vista: Login ----------
function vLogin(){
  return `<div class="login panel stack">
    <div><h1>Administrar</h1><p class="lede">Entra con la cuenta de administrador para ver entregas, clientes, abonos y sugerencias.</p></div>
    ${S.store.demo?`<p class="notice" style="margin:0">Modo demo: escribe cualquier correo y contraseña para ver cómo se ve.</p>`:""}
    <form id="fLogin">
      <label class="f">Correo<input id="lEmail" type="email" autocomplete="username" required></label>
      <label class="f">Contraseña<input id="lPass" type="password" autocomplete="current-password" required></label>
      ${S.loginErr?`<p class="err" style="margin:0">${esc(S.loginErr)}</p>`:""}
      <button class="primary" type="submit" ${S.loginBusy?"disabled":""}>${S.loginBusy?"Entrando…":"Entrar"}</button>
      ${S.store.demo?"":`<button class="link" type="button" data-act="reset">Olvidé mi contraseña</button>`}
    </form>
  </div>`;
}

// ---------- Vista: Semana de entregas ----------
function vSemana(){
  const P = S.ajustes.precio, t = hoy(), wk = S.semana;
  const fechas = [...Array(7)].map((_,i)=>addDays(wk,i));
  const cs = clientesActivos();
  const menu = S.menus[wk]?.dias || [];
  const cubiertos = {};
  for (const c of cs) if (c.modalidad === "Pago") {
    let n = cuenta(c).alcanza, f = t > wk ? t : wk; const set = new Set();
    for (let i=0; i<60 && n>0; i++, f = addDays(f,1)) { if (c.inicio && f < c.inicio) continue; if (!marcado(c.id,f)) { set.add(f); n--; } }
    cubiertos[c.id] = set;
  }
  const totDia = fechas.map(f => cs.filter(c=>marcado(c.id,f)).length);
  const totSem = totDia.reduce((a,b)=>a+b,0);
  const porCobrar = cs.reduce((a,c)=>a+cuenta(c).deuda,0);
  const hoyN = cs.filter(c=>marcado(c.id,t)).length;
  const rows = cs.map(c => {
    const k = cuenta(c);
    const cells = fechas.map((f,i) => {
      if (c.inicio && f < c.inicio) return `<td class="cell"><span class="tick na" aria-hidden="true"></span></td>`;
      const on = marcado(c.id,f);
      const blocked = !on && c.modalidad === "Pago" && k.saldo < P;
      const cov = !on && cubiertos[c.id]?.has(f);
      const lbl = `${c.nombre}, ${DIAS[i]} ${corta(f)}: ${on?"entregado":blocked?"sin saldo":"sin entrega"}`;
      return `<td class="cell"><button class="tick ${on?"on":blocked?"blocked":cov?"covered":""}" data-tick="${esc(c.id)}|${f}" aria-pressed="${on}" aria-label="${esc(lbl)}" title="${blocked?"Saldo insuficiente: registra un abono":""}">${on?"✓":""}</button></td>`;
    }).join("");
    const estado = c.modalidad==="Pago"
      ? (k.saldo>0?`<span class="pill saldo num">${money(k.saldo)} · ${k.alcanza} com.</span>`:`<span class="pill cero">Sin saldo</span>`)
      : (k.deuda>0?`<span class="pill deuda num">Debe ${money(k.deuda)}</span>`:`<span class="pill cero">Al corriente</span>`);
    return `<tr><td class="name">${esc(c.nombre)}<span class="pill ${c.modalidad==="Pago"?"pago":"credito"}">${esc(c.modalidad)}</span></td>${cells}<td class="r">${estado}</td></tr>`;
  }).join("");
  return `<div class="stack">
    ${panelImport()}
    <div><h1>Entregas de la semana</h1><p class="lede">Toca la casilla del día en que entregaste la comida. Cada ✓ vale <b class="num">${money(P)}</b>; vuelve a tocar para deshacer.</p></div>
    <div class="kpis">
      <div class="kpi"><div class="l">Entregas hoy</div><div class="v num">${hoyN}</div></div>
      <div class="kpi"><div class="l">Esta semana</div><div class="v num">${totSem} · ${money(totSem*P)}</div></div>
      <div class="kpi"><div class="l">Por cobrar (crédito)</div><div class="v num ${porCobrar>0?"bad":""}">${money(porCobrar)}</div></div>
      <div class="kpi"><div class="l">Clientes activos</div><div class="v num">${cs.length}</div></div>
    </div>
    <div class="row between">
      <div class="row"><button data-wk="-1" aria-label="Semana anterior">←</button><b class="num">${corta(wk)} – ${corta(addDays(wk,6))} ${parse(addDays(wk,6)).getFullYear()}</b><button data-wk="1" aria-label="Semana siguiente">→</button>${wk!==monday(t)?`<button class="link" data-wk="0">Ir a hoy</button>`:""}</div>
      <div class="legend"><span><i class="on"></i>Entregado</span><span><i class="cov"></i>Cubierto por saldo</span><span><i class="blk"></i>Sin saldo</span></div>
    </div>
    ${cs.length ? vSemanaMovil(cs, fechas, menu, cubiertos, totDia) : ""}
    ${cs.length ? `<div class="scroll desk"><table class="grid">
      <thead><tr><th>Cliente</th>${fechas.map((f,i)=>`<th class="day ${f===t?"today":""}"><b>${DIAS_C[i]} ${parse(f).getDate()}</b>${menu[i]?.plato?`<span class="dish" title="${esc(menu[i].plato)}">${esc(menu[i].plato)}</span>`:""}</th>`).join("")}<th class="r">Estado</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td style="text-align:left">Total del día</td>${totDia.map(n=>`<td class="num">${n||"–"}</td>`).join("")}<td class="r num">${money(totSem*P)}</td></tr></tfoot>
    </table></div>` : `<div class="empty stack" style="align-items:center">Aún no hay clientes.
        <div class="row" style="justify-content:center"><a href="#clientes">Agregar el primero</a>${botonExcel()}</div></div>`}
  </div>`;
}

// Celular: se elige el día con botones (los 7 caben en pantalla) y se marca cliente por cliente
function vSemanaMovil(cs, fechas, menu, cubiertos, totDia){
  const P = S.ajustes.precio, t = hoy();
  const dia = fechas.includes(S.dia) ? S.dia : (fechas.includes(t) ? t : fechas[0]);
  const i = fechas.indexOf(dia), plato = menu[i];
  const chips = fechas.map((f,j) => `<button class="daychip ${f===dia?"sel":""} ${f===t?"today":""}" data-dia="${f}" aria-pressed="${f===dia}">
      <span>${DIAS_C[j]}</span><b class="num">${parse(f).getDate()}</b><small class="num">${totDia[j]||"·"}</small></button>`).join("");
  const filas = cs.map(c => {
    const k = cuenta(c);
    if (c.inicio && dia < c.inicio) return "";
    const on = marcado(c.id, dia), blocked = !on && c.modalidad === "Pago" && k.saldo < P, cov = !on && cubiertos[c.id]?.has(dia);
    const estado = c.modalidad==="Pago"
      ? (k.saldo>0?`<span class="pill saldo num">${money(k.saldo)} · ${k.alcanza} com.</span>`:`<span class="pill cero">Sin saldo</span>`)
      : (k.deuda>0?`<span class="pill deuda num">Debe ${money(k.deuda)}</span>`:`<span class="pill cero">Al corriente</span>`);
    return `<div class="mrow">
      <div class="who"><b>${esc(c.nombre)}</b><div class="row" style="gap:6px"><span class="pill ${c.modalidad==="Pago"?"pago":"credito"}">${esc(c.modalidad)}</span>${estado}</div></div>
      <button class="mtick ${on?"on":blocked?"blocked":cov?"covered":""}" data-tick="${esc(c.id)}|${dia}" aria-pressed="${on}"
        aria-label="${esc(`${c.nombre}, ${DIAS[i]}: ${on?"entregado":blocked?"sin saldo":"sin entrega"}`)}">${on?"✓ Entregado":blocked?"Sin saldo":"Marcar"}</button>
    </div>`;
  }).join("");
  return `<div class="mob stack" style="gap:10px">
    <div class="daychips">${chips}</div>
    <div class="row between"><b>${DIAS[i]} ${corta(dia)}</b><span class="muted num">${totDia[i]} entregas · ${money(totDia[i]*P)}</span></div>
    ${plato?.plato?`<div class="muted" style="margin-top:-6px">🍲 ${esc(plato.plato)}</div>`:""}
    <div class="mlist">${filas || `<div class="empty">Ningún cliente había empezado este día.</div>`}</div>
  </div>`;
}

// ---------- Vista: Clientes ----------
function vClientes(){
  const cs = Object.values(S.clientes).sort((a,b)=>(a.activo===false)-(b.activo===false) || (a.orden??0)-(b.orden??0));
  const e = S.editCliente;
  const form = e ? `<form class="panel stack" id="fCliente">
      <h2>${e.id?"Editar cliente":"Nuevo cliente"}</h2>
      <div class="formgrid">
        <label class="f">Nombre<input id="cNombre" required maxlength="60" value="${esc(e.nombre||"")}"></label>
        <label class="f">Modalidad<select id="cModo"><option ${e.modalidad!=="Crédito"?"selected":""}>Pago</option><option ${e.modalidad==="Crédito"?"selected":""}>Crédito</option></select></label>
        <label class="f">Fecha de inicio<input id="cInicio" type="date" required value="${esc(e.inicio||hoy())}"></label>
        <label class="f">Pago inicial<input id="cPago" type="number" min="0" step="0.5" value="${esc(e.pagoInicial??"")}" placeholder="0"></label>
        <label class="f">Teléfono (opcional)<input id="cTel" maxlength="20" value="${esc(e.telefono||"")}"></label>
      </div>
      <p class="muted" style="margin:0">Pago: paga por adelantado y se descuenta ${money(S.ajustes.precio)} por comida. Crédito: se le entrega y paga después.</p>
      <div class="row"><button class="primary" type="submit">Guardar</button><button type="button" data-act="cancelCliente">Cancelar</button></div>
    </form>` : "";
  const rows = cs.map(c => { const k = cuenta(c); const off = c.activo===false;
    return `<tr style="${off?"opacity:.55":""}">
      <td class="c-name"><b>${esc(c.nombre)}</b>${c.telefono?`<div class="muted" style="font-size:.8rem">${esc(c.telefono)}</div>`:""}</td>
      <td class="c-meta"><span class="pill ${c.modalidad==="Pago"?"pago":"credito"}">${esc(c.modalidad)}</span></td>
      <td class="num c-meta" data-l="Inicio">${c.inicio?corta(c.inicio):"–"}</td>
      <td class="r num c-meta" data-l="Comidas">${k.comidas}</td>
      <td class="r num c-meta" data-l="Pagado">${money(k.pagado)}</td>
      <td class="r c-big">${k.saldo>0?`<span class="pill saldo num">${money(k.saldo)}</span>`:k.deuda>0?`<span class="pill deuda num">Debe ${money(k.deuda)}</span>`:`<span class="pill cero">$0</span>`}</td>
      <td class="r c-act" style="white-space:nowrap">
        ${S.confirm==="del:"+c.id ? `<span class="confirm">¿Borrar? <button class="danger" data-act="delCliente" data-id="${esc(c.id)}">Sí</button><button data-act="noConfirm">No</button></span>` :
        `<button class="link" data-act="editCliente" data-id="${esc(c.id)}">Editar</button><button class="link" data-act="toggleActivo" data-id="${esc(c.id)}">${off?"Reactivar":"Archivar"}</button>${k.comidas===0?`<button class="link" style="color:var(--chile)" data-act="askDel" data-id="${esc(c.id)}">Borrar</button>`:""}`}
      </td></tr>`; }).join("");
  return `<div class="stack">
    ${panelImport()}
    <div class="row between"><div><h1>Clientes</h1><p class="lede">Una ficha por persona. El saldo y la deuda se calculan solos con las entregas y los abonos.</p></div>
      ${e?"":`<div class="row">${botonExcel()}<button class="primary" data-act="newCliente">+ Nuevo cliente</button></div>`}</div>
    ${form}
    ${cs.length?`<div class="scroll resp"><table><thead><tr><th>Cliente</th><th>Modalidad</th><th>Inicio</th><th class="r">Comidas ✓</th><th class="r">Pagado</th><th class="r">Saldo / deuda</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`:`<div class="empty">Agrega tu primer cliente con el botón “Nuevo cliente”.</div>`}
    <form class="panel" id="fAjustes"><h2 style="margin-bottom:10px">Ajustes</h2>
      <div class="formgrid"><label class="f">Nombre del negocio<input id="aNeg" maxlength="40" value="${esc(S.ajustes.negocio||"")}"></label>
      <label class="f">Precio por comida<input id="aPrecio" type="number" min="1" step="0.5" required value="${esc(S.ajustes.precio)}"></label>
      <button class="primary" type="submit">Guardar ajustes</button></div>
      <p class="muted" style="margin:8px 0 0;font-size:.85rem">Un cambio de precio aplica a las entregas nuevas; las ya marcadas conservan su precio.</p></form>
  </div>`;
}

// ---------- Vista: Abonos ----------
function vAbonos(){
  const cs = clientesActivos();
  const list = [...S.abonos].sort((a,b)=>b.fecha.localeCompare(a.fecha));
  const total = list.reduce((a,x)=>a+(Number(x.importe)||0),0);
  return `<div class="stack">
    <div><h1>Abonos</h1><p class="lede">Cuando te vuelvan a pagar, regístralo aquí. Recarga el saldo de clientes de Pago o liquida la deuda de Crédito.</p></div>
    ${cs.length?`<form class="panel" id="fAbono"><div class="formgrid">
      <label class="f">Fecha<input id="abFecha" type="date" required value="${hoy()}"></label>
      <label class="f">Cliente<select id="abCliente" required>${cs.map(c=>{const k=cuenta(c);return `<option value="${esc(c.id)}">${esc(c.nombre)}${k.deuda?` (debe ${money(k.deuda)})`:""}</option>`}).join("")}</select></label>
      <label class="f">Importe<input id="abImporte" type="number" min="0.5" step="0.5" required placeholder="0"></label>
      <label class="f">Nota (opcional)<input id="abNota" maxlength="80"></label>
      <button class="primary" type="submit">Registrar abono</button></div></form>`:`<div class="empty">Primero agrega clientes.</div>`}
    ${list.length?`<div class="scroll resp"><table><thead><tr><th>Fecha</th><th>Cliente</th><th class="r">Importe</th><th>Nota</th><th></th></tr></thead><tbody>
      ${list.map(a=>`<tr><td class="num c-meta">${corta(a.fecha)} ${parse(a.fecha).getFullYear()}</td><td class="c-name"><b>${esc(S.clientes[a.clienteId]?.nombre||"(cliente borrado)")}</b></td><td class="r num c-big">${money(Number(a.importe)||0)}</td><td class="muted c-meta">${esc(a.nota||"")}</td>
      <td class="r c-act">${S.confirm==="ab:"+a.id?`<span class="confirm">¿Borrar? <button class="danger" data-act="delAbono" data-id="${esc(a.id)}">Sí</button><button data-act="noConfirm">No</button></span>`:`<button class="link" style="color:var(--chile)" data-act="askAb" data-id="${esc(a.id)}">Borrar</button>`}</td></tr>`).join("")}
      </tbody><tfoot><tr><td colspan="2"><b>Total</b></td><td class="r num"><b>${money(total)}</b></td><td colspan="2"></td></tr></tfoot></table></div>`:`<p class="muted">Todavía no hay abonos registrados.</p>`}
  </div>`;
}

// ---------- Vista: Menú (admin) ----------
function vMenu(){
  const wk = S.semanaMenu, t = hoy();
  const dias = S.menus[wk]?.dias || [];
  const pls = Object.values(S.plantillas).sort((a,b)=>a.nombre.localeCompare(b.nombre));
  const prevHas = !!S.menus[addDays(wk,-7)]?.dias?.some(d=>d?.plato);
  return `<div class="stack">
    <div><h1>Menú semanal</h1><p class="lede">Planea qué cocinas cada día. Se guarda solo al salir de cada campo, aparece en la hoja de entregas y lo ve cualquier persona que abra la página.</p></div>
    <div class="row between">
      <div class="row"><button data-wkm="-1" aria-label="Semana anterior">←</button><b class="num">${corta(wk)} – ${corta(addDays(wk,6))}</b><button data-wkm="1" aria-label="Semana siguiente">→</button>${wk!==monday(t)?`<button class="link" data-wkm="0">Esta semana</button>`:""}</div>
      <div class="row"><button data-act="copyPrev" ${prevHas?"":"disabled"}>Copiar semana anterior</button><button data-act="copyText">Copiar como texto</button></div>
    </div>
    <div class="days">${[...Array(7)].map((_,i)=>{const f=addDays(wk,i), d=dias[i]||{};
      return `<div class="daycard ${f===t?"today":""} ${d.cerrado?"off":""}"><header><b>${DIAS[i]}</b><span class="num">${corta(f)}</span></header>
        <input id="m-plato-${i}" data-menu="${i}" data-k="plato" placeholder="${d.cerrado?"No hay servicio":"Platillo principal"}" maxlength="80" value="${esc(d.plato||"")}" aria-label="Platillo del ${DIAS[i]}" ${d.cerrado?"disabled":""}>
        <input id="m-extra-${i}" data-menu="${i}" data-k="extra" placeholder="Acompañamiento, agua, postre…" maxlength="120" value="${esc(d.extra||"")}" aria-label="Acompañamiento del ${DIAS[i]}" ${d.cerrado?"disabled":""}>
        ${d.cerrado?"":(()=>{ const fid = fotoId(wk,i), src = S.fotos[fid];
          return src ? `<div class="foto"><img src="${esc(src)}" alt="Foto del platillo del ${DIAS[i]}"><button class="link" style="color:var(--chile)" data-act="delFoto" data-id="${esc(fid)}">Quitar foto</button></div>`
            : `<label class="btn fotobtn" for="m-foto-${i}">📷 Agregar foto<input type="file" id="m-foto-${i}" data-foto="${i}" accept="image/*" hidden></label>`; })()}
        <label class="row muted" style="font-size:.82rem;gap:6px"><input type="checkbox" id="m-cerr-${i}" data-cerrado="${i}" ${d.cerrado?"checked":""}> No hay servicio</label>
      </div>`}).join("")}</div>
    <div class="panel stack">
      <h2>Plantillas de menú</h2>
      <p class="muted" style="margin:0">Guarda una semana que te funcione y reúsala cuando quieras rotar el menú.</p>
      <form class="row" id="fPlantilla"><input id="plNombre" placeholder="Nombre, p. ej. Semana A" maxlength="40" required style="flex:1 1 200px"><button type="submit">Guardar esta semana como plantilla</button></form>
      ${pls.length?`<div class="scroll"><table><thead><tr><th>Plantilla</th><th>Platillos</th><th></th></tr></thead><tbody>${pls.map(p=>`<tr><td><b>${esc(p.nombre)}</b></td><td class="muted" style="font-size:.85rem">${esc((p.dias||[]).map((d,i)=>d?.plato?`${DIAS_C[i]}: ${d.plato}`:"").filter(Boolean).join(" · ")||"—")}</td>
        <td class="r" style="white-space:nowrap">${S.confirm==="pl:"+p.id?`<span class="confirm">¿Reemplazar el menú de esta semana? <button class="primary" data-act="applyPl" data-id="${esc(p.id)}">Sí</button><button data-act="noConfirm">No</button></span>`:S.confirm==="pld:"+p.id?`<span class="confirm">¿Borrar plantilla? <button class="danger" data-act="delPl" data-id="${esc(p.id)}">Sí</button><button data-act="noConfirm">No</button></span>`:`<button class="link" data-act="askPl" data-id="${esc(p.id)}">Aplicar a esta semana</button><button class="link" style="color:var(--chile)" data-act="askPld" data-id="${esc(p.id)}">Borrar</button>`}</td></tr>`).join("")}</tbody></table></div>`:`<p class="muted" style="margin:0">Aún no tienes plantillas.</p>`}
    </div>
  </div>`;
}

// ---------- Vista: Menú público ----------
function vMenuPublico(){
  const t = hoy(), wk = S.semanaMenu, dias = S.menus[wk]?.dias || [];
  const hay = dias.some(d=>d?.plato||d?.cerrado) || Object.keys(S.fotos).some(k=>k.startsWith(wk));
  return `<div class="stack">
    <div><h1>Menú de la semana</h1><p class="lede num">${corta(wk)} – ${corta(addDays(wk,6))} · ${money(S.ajustes.precio)} por comida</p></div>
    <div class="row"><button data-wkm="-1" aria-label="Semana anterior">←</button>${wk!==monday(t)?`<button class="link" data-wkm="0">Esta semana</button>`:""}<button data-wkm="1" aria-label="Semana siguiente">→</button></div>
    ${hay?`<div class="menu-public">${[...Array(7)].map((_,i)=>{const f=addDays(wk,i),d=dias[i]||{};
      return `<div class="d ${f===t?"today":""}"><div class="when"><b>${DIAS[i]}</b><span class="num">${corta(f)}${f===t?" · hoy":""}</span></div><div>${d.cerrado?`<span class="muted">No hay servicio</span>`:d.plato?`<div class="plato">${esc(d.plato)}</div>${d.extra?`<div class="extra">${esc(d.extra)}</div>`:""}`:`<span class="muted">Por anunciar</span>`}${!d.cerrado&&S.fotos[fotoId(wk,i)]?`<img class="pubfoto" src="${esc(S.fotos[fotoId(wk,i)])}" alt="Foto de ${esc(d.plato||"el platillo")}" loading="lazy">`:""}</div></div>`}).join("")}</div>`
      :`<div class="empty">El menú de esta semana todavía no se publica.</div>`}
    <p><a href="#buzon">¿Se te antoja algo? Déjanos una sugerencia →</a></p>
  </div>`;
}

// ---------- Vista: Buzón ----------
function vBuzon(){
  const form = `<form class="panel stack" id="fSug" novalidate>
      <h2>Deja tu sugerencia</h2>
      <label class="f">Tu nombre <span class="req">(obligatorio)</span><input id="sNombre" maxlength="40" required autocomplete="name" placeholder="¿Quién la envía?"></label>
      <label class="f">Tipo<select id="sTipo">${TIPOS.map(x=>`<option>${esc(x)}</option>`).join("")}</select></label>
      <label class="f">Mensaje<textarea id="sTexto" required maxlength="800" placeholder="Ej.: ¿Podrían hacer enchiladas verdes el viernes?"></textarea></label>
      <p id="sHint" class="muted" style="margin:0;font-size:.85rem">Escribe tu nombre y tu mensaje para poder enviar.</p>
      <div class="row"><button class="primary" type="submit" id="sBtn" disabled>Enviar sugerencia</button>${S.sentOk?`<span class="ok">¡Gracias! Recibimos tu mensaje.</span>`:""}</div>
    </form>`;
  if (!S.admin) return `<div class="stack" style="max-width:640px"><div><h1>Buzón de sugerencias</h1><p class="lede">Cuéntanos qué platillo quieres ver en el menú o cómo podemos mejorar. Solo el negocio lee los mensajes.</p></div>${form}</div>`;
  const all = [...S.sugerencias].sort((a,b)=>fechaMs(b.fecha)-fechaMs(a.fecha));
  const nuevas = all.filter(s=>!s.leida);
  const shown = S.sugFiltro==="nuevas" ? nuevas : all;
  const porTipo = TIPOS.map(tp=>[tp, all.filter(s=>s.tipo===tp).length]).filter(x=>x[1]);
  return `<div class="stack">
    <div><h1>Buzón de sugerencias</h1><p class="lede">Lo que tus clientes te piden. Cualquier persona con el enlace puede escribir (con su nombre); solo tú lees los mensajes.</p></div>
    <div class="two">
      ${form}
      <div class="stack">
        <div class="row between"><div class="row"><button class="${S.sugFiltro==="nuevas"?"primary":""}" data-filtro="nuevas">Nuevas (${nuevas.length})</button><button class="${S.sugFiltro==="todas"?"primary":""}" data-filtro="todas">Todas (${all.length})</button></div>
        <span class="muted" style="font-size:.82rem">${porTipo.map(([tp,n])=>`${esc(tp)}: ${n}`).join(" · ")}</span></div>
        ${shown.length?shown.map(s=>`<article class="sug ${s.leida?"":"nueva"}">
          <div class="meta"><span class="pill ${s.tipo==="Queja"?"deuda":s.tipo==="Felicitación"?"saldo":"credito"}">${esc(s.tipo||"Sugerencia")}</span><b>${esc(s.nombre)}</b><span class="num">${fechaSug(s.fecha)}</span></div>
          <p>${esc(s.texto)}</p>
          <div class="row"><button class="link" data-sug="leida" data-id="${esc(s.id)}">${s.leida?"Marcar como nueva":"Marcar como leída"}</button>
          ${s.tipo==="Platillo que me gustaría"?`<button class="link" data-sug="menu" data-id="${esc(s.id)}">Llevar al menú</button>`:""}
          ${S.confirm==="sug:"+s.id?`<span class="confirm">¿Borrar? <button class="danger" data-sug="del" data-id="${esc(s.id)}">Sí</button><button data-act="noConfirm">No</button></span>`:`<button class="link" style="color:var(--chile)" data-sug="ask" data-id="${esc(s.id)}">Borrar</button>`}</div>
        </article>`).join(""):`<div class="empty">${S.sugFiltro==="nuevas"?"No hay sugerencias nuevas.":"Todavía no llegan sugerencias. Comparte el enlace con tus clientes."}</div>`}
      </div>
    </div>
  </div>`;
}
function validarSug(){
  const n = document.getElementById("sNombre"), t = document.getElementById("sTexto"), b = document.getElementById("sBtn"), h = document.getElementById("sHint");
  if (!n || !b) return;
  const okN = n.value.trim().length >= 2, okT = t.value.trim().length >= 3;
  b.disabled = !(okN && okT);
  h.textContent = !okN ? "Escribe tu nombre (mínimo 2 letras) para poder enviar." : !okT ? "Escribe tu mensaje para poder enviar." : "Listo para enviar.";
}

// ---------- acciones ----------
function setEntrega(cid, f){
  const c = S.clientes[cid]; if (!c) return;
  const wk = monday(f), on = marcado(cid, f);
  if (!on && c.modalidad === "Pago" && cuenta(c).saldo < S.ajustes.precio) { toast(`${c.nombre} no tiene saldo. Registra un abono o cámbialo a Crédito.`); return; }
  const doc = structuredClone(S.entregas[wk] || {marcas:{}});
  doc.marcas ??= {}; doc.marcas[cid] ??= {};
  if (on) delete doc.marcas[cid][f]; else doc.marcas[cid][f] = S.ajustes.precio;
  if (!Object.keys(doc.marcas[cid]).length) delete doc.marcas[cid];
  S.entregas[wk] = doc; render();
  write("entregas/"+wk, () => S.store.set("entregas/"+wk, doc));
}
function menuDoc(wk, dias){ return {semana:wk, dias:[...Array(7)].map((_,j)=>({...(dias?.[j]||{})}))}; }
function saveMenuDay(i, patch){
  const wk = S.semanaMenu, doc = menuDoc(wk, S.menus[wk]?.dias);
  Object.assign(doc.dias[i], patch); S.menus[wk] = doc;
  return write("menu/"+wk, () => S.store.set("menu/"+wk, doc));
}
function setMenuWeek(dias){
  const wk = S.semanaMenu, doc = menuDoc(wk, dias);
  S.menus[wk] = doc; render();
  return write("menu/"+wk, () => S.store.set("menu/"+wk, doc));
}
const stripId = o => { const {id, ...r} = o; return r; };

// ---------- Importar desde el archivo Excel (se lee en el dispositivo; no se sube el archivo) ----------
const botonExcel = () => `<label class="btn" for="xlsxFile">Importar desde Excel<input type="file" id="xlsxFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>`;
function panelImport(){
  const p = S.importPreview; if (!p) return "";
  if (p.error) return `<div class="notice row between"><span class="err">${esc(p.error)}</span><button data-act="cancelImport">Cerrar</button></div>`;
  return `<div class="panel stack" style="border-color:var(--accent)">
    <h2>Importar “${esc(p.archivo)}”</h2>
    <p style="margin:0">Se van a guardar <b>${p.nClientes} clientes</b> (${esc(Object.values(p.clientes).map(c=>c.nombre).join(", "))}), <b>${p.nEntregas} entregas ✓</b> y <b>${p.nAbonos} abonos</b>, con precio de <b>${money(p.precio)}</b> por comida.</p>
    <p class="muted" style="margin:0;font-size:.85rem">Si un cliente ya existe con el mismo nombre, se actualiza en lugar de duplicarse.</p>
    <div class="row"><button class="primary" data-act="doImport" ${p.busy?"disabled":""}>${p.busy?"Guardando…":"Importar"}</button><button data-act="cancelImport" ${p.busy?"disabled":""}>Cancelar</button></div>
  </div>`;
}
const slug = s => s.normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40) || "cliente";
async function leerExcel(file){
  const XLSX = await import(XLSX_URL);
  const wb = XLSX.read(await file.arrayBuffer());
  const reg = wb.Sheets["Registro"], cal = wb.Sheets["Calendario"];
  if (!reg || !cal) throw new Error("Este archivo no tiene las hojas “Registro” y “Calendario” del control de ventas.");
  const v = (ws, a) => ws[a]?.v;
  const toISO = x => {
    if (x == null || x === "") return null;
    if (typeof x === "number") { const d = XLSX.SSF.parse_date_code(x); return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : null; }
    if (x instanceof Date) return iso(x);
    const s = String(x).slice(0,10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  };
  const precio = Number((String(v(reg,"A4") ?? "").match(/\$\s*(\d+(?:\.\d+)?)/) || [])[1]) || S.ajustes.precio;
  const semana0 = toISO(v(reg,"G3"));
  if (!semana0) throw new Error("No encontré la “Semana inicial (lunes)” en la hoja Registro (celda G3).");
  const existentes = Object.fromEntries(Object.values(S.clientes).map(c=>[c.nombre.trim().toLowerCase(), c]));
  const usados = new Set(Object.keys(S.clientes));
  const clientes = {}, filaId = {}, porNombre = {};
  for (let r = 6; r <= 29; r++) {
    const nombre = String(v(reg,"A"+r) ?? "").trim(); if (!nombre) continue;
    const prev = existentes[nombre.toLowerCase()];
    let id = prev?.id;
    if (!id) { id = slug(nombre); let n = 2; while (usados.has(id)) id = slug(nombre)+"-"+n++; }
    usados.add(id);
    clientes[id] = { nombre, modalidad: /cr[eé]d/i.test(String(v(reg,"B"+r) ?? "")) ? "Crédito" : "Pago",
      inicio: toISO(v(reg,"C"+r)) || semana0, pagoInicial: Number(v(reg,"D"+r)) || 0,
      telefono: prev?.telefono || "", activo: prev?.activo ?? true, orden: prev?.orden ?? (r-6) };
    filaId[r-6] = id; porNombre[nombre.toLowerCase()] = id;
  }
  const maxRow = XLSX.utils.decode_range(cal["!ref"] || "A1").e.r + 1;
  const entregas = {}; let nEntregas = 0;
  for (let base = 5, k = 0; base <= maxRow; base += 25, k++) {
    for (let i = 0; i < 24; i++) {
      const id = filaId[i]; if (!id) continue;
      for (let d = 0; d < 7; d++) {
        if (!String(v(cal, "BDFHJLN"[d] + (base+1+i)) ?? "").includes("✓")) continue;
        const f = addDays(semana0, 7*k + d), wk = monday(f);
        ((entregas[wk] ??= {})[id] ??= {})[f] = precio; nEntregas++;
      }
    }
  }
  const abonos = {};
  for (let r = 35; r <= 2034; r++) {
    const fecha = toISO(v(reg,"A"+r)), id = porNombre[String(v(reg,"B"+r) ?? "").trim().toLowerCase()], importe = Number(v(reg,"C"+r));
    if (!fecha || !id || !importe) continue;
    abonos[`xl-${r}`] = { fecha, clienteId: id, importe, nota: "Importado del Excel" };
  }
  return { archivo: file.name, precio, clientes, entregas, abonos,
    nClientes: Object.keys(clientes).length, nEntregas, nAbonos: Object.keys(abonos).length };
}
async function guardarImport(p){
  const w = [];
  w.push(S.store.set("ajustes/general", { ...S.ajustes, precio: p.precio }));
  for (const [id, c] of Object.entries(p.clientes)) w.push(S.store.set("clientes/"+id, c));
  for (const [wk, porCliente] of Object.entries(p.entregas)) {
    const doc = structuredClone(S.entregas[wk] || { marcas: {} }); doc.marcas ??= {};
    for (const [id, m] of Object.entries(porCliente)) doc.marcas[id] = m;
    w.push(S.store.set("entregas/"+wk, doc));
  }
  for (const [id, a] of Object.entries(p.abonos)) w.push(S.store.set("abonos/"+id, a));
  await Promise.all(w);
}

// ---------- Fotos del menú (se comprimen en el celular antes de guardarse) ----------
async function comprimirFoto(file){
  const bmp = await createImageBitmap(file);
  const max = 1000, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width*k); c.height = Math.round(bmp.height*k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  for (const q of [0.75, 0.6, 0.45, 0.3]) { const url = c.toDataURL("image/jpeg", q); if (url.length < 700000) return url; }
  throw new Error("La foto es demasiado grande.");
}
const fotoId = (wk, i) => `${wk}_${i}`;

document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b || b.disabled) return;
  if (b.dataset.tick) { const [cid,f] = b.dataset.tick.split("|"); setEntrega(cid,f); return; }
  if (b.dataset.dia) { S.dia = b.dataset.dia; render(); return; }
  if (b.dataset.wk) { const n = +b.dataset.wk; S.semana = n ? addDays(S.semana, 7*n) : monday(hoy()); S.dia = n ? S.semana : hoy(); render(); return; }
  if (b.dataset.wkm) { const n = +b.dataset.wkm; S.semanaMenu = n ? addDays(S.semanaMenu, 7*n) : monday(hoy()); subscribeFotos(); render(); return; }
  if (b.dataset.filtro) { S.sugFiltro = b.dataset.filtro; render(); return; }
  if (b.dataset.sug) {
    const {sug, id} = b.dataset, s = S.sugerencias.find(x=>x.id===id);
    if (sug === "ask") { S.confirm = "sug:"+id; render(); return; }
    if (sug === "del") { S.confirm = null; write("sugerencias/"+id, ()=>S.store.del("sugerencias/"+id)).then(()=>toast("Sugerencia borrada")); return; }
    if (sug === "leida" && s) { write("sugerencias/"+id, ()=>S.store.update("sugerencias/"+id, {leida: !s.leida})); return; }
    if (sug === "menu" && s) { navigator.clipboard?.writeText(s.texto).catch(()=>{}); toast("Copiado. Pégalo en el día que quieras del menú."); location.hash = "menu"; return; }
  }
  const act = b.dataset.act, id = b.dataset.id;
  switch (act) {
    case "logout": S.store.logout(); location.hash = "menu"; break;
    case "reset": {
      const email = document.getElementById("lEmail")?.value.trim();
      if (!email) { S.loginErr = "Escribe tu correo arriba y vuelve a tocar “Olvidé mi contraseña”."; render(); break; }
      S.store.resetPassword(email).then(()=>toast("Te enviamos un correo para cambiar la contraseña.")).catch(()=>toast("No se pudo enviar el correo."));
      break;
    }
    case "cancelImport": S.importPreview = null; render(); break;
    case "doImport": {
      const p = S.importPreview; if (!p || p.busy) break;
      p.busy = true; render();
      guardarImport(p).then(() => { S.importPreview = null; render(); toast(`Listo: ${p.nClientes} clientes, ${p.nEntregas} entregas y ${p.nAbonos} abonos importados`); })
        .catch(err => { console.error(err); p.busy = false; render(); toast("No se pudo guardar. ¿Ya está creada la base de datos en Firebase?"); });
      break;
    }
    case "delFoto": { const fid = b.dataset.id; delete S.fotos[fid]; render(); write("fotos/"+fid, ()=>S.store.del("fotos/"+fid)).then(()=>toast("Foto quitada")); break; }
    case "newCliente": S.editCliente = {}; render(); document.getElementById("cNombre")?.focus(); break;
    case "editCliente": S.editCliente = {...S.clientes[id]}; render(); scrollTo(0,0); break;
    case "cancelCliente": S.editCliente = null; render(); break;
    case "toggleActivo": { const c = {...S.clientes[id], activo: S.clientes[id].activo===false}; S.clientes[id] = c; render(); write("clientes/"+id, ()=>S.store.set("clientes/"+id, stripId(c))); break; }
    case "askDel": S.confirm = "del:"+id; render(); break;
    case "delCliente": S.confirm = null; delete S.clientes[id]; render(); write("clientes/"+id, ()=>S.store.del("clientes/"+id)).then(()=>toast("Cliente borrado")); break;
    case "askAb": S.confirm = "ab:"+id; render(); break;
    case "delAbono": S.confirm = null; S.abonos = S.abonos.filter(a=>a.id!==id); render(); write("abonos/"+id, ()=>S.store.del("abonos/"+id)).then(()=>toast("Abono borrado")); break;
    case "noConfirm": S.confirm = null; render(); break;
    case "copyPrev": setMenuWeek(S.menus[addDays(S.semanaMenu,-7)]?.dias || []).then(()=>toast("Menú copiado de la semana anterior")); break;
    case "askPl": S.confirm = "pl:"+id; render(); break;
    case "askPld": S.confirm = "pld:"+id; render(); break;
    case "applyPl": S.confirm = null; setMenuWeek(S.plantillas[id]?.dias || []).then(()=>toast("Plantilla aplicada")); break;
    case "delPl": S.confirm = null; delete S.plantillas[id]; render(); write("plantillas/"+id, ()=>S.store.del("plantillas/"+id)); break;
    case "copyText": {
      const wk = S.semanaMenu, dias = S.menus[wk]?.dias || [];
      const txt = `${S.ajustes.negocio || "Menú"} · semana del ${corta(wk)} al ${corta(addDays(wk,6))}\n` + DIAS.map((n,i)=>{const d=dias[i]||{}; return d.cerrado?null:`${n}: ${d.plato||"por anunciar"}${d.extra?" ("+d.extra+")":""}`}).filter(Boolean).join("\n") + `\n${money(S.ajustes.precio)} por comida`;
      navigator.clipboard.writeText(txt).then(()=>toast("Menú copiado. Pégalo en WhatsApp.")).catch(()=>toast("Tu navegador no dejó copiar."));
      break;
    }
  }
});

document.addEventListener("input", e => { if (e.target.id === "sNombre" || e.target.id === "sTexto") validarSug(); });
document.addEventListener("change", async e => {
  const el = e.target;
  if (el.id === "xlsxFile" && el.files?.[0]) {
    const file = el.files[0]; el.value = "";
    toast("Leyendo el Excel…");
    try { S.importPreview = await leerExcel(file); }
    catch (err) { console.error(err); S.importPreview = { error: err?.message?.startsWith("Este") || err?.message?.startsWith("No encontré") ? err.message : "No pude leer ese archivo. Asegúrate de que sea el Excel de control de ventas (.xlsx)." }; }
    render(); scrollTo(0,0); return;
  }
  if (el.dataset.foto !== undefined && el.files?.[0]) {
    const i = +el.dataset.foto, wk = S.semanaMenu, fid = fotoId(wk, i), file = el.files[0];
    el.value = ""; toast("Subiendo foto…");
    try {
      const data = await comprimirFoto(file);
      S.fotos[fid] = data; render();
      await write("fotos/"+fid, ()=>S.store.set("fotos/"+fid, { semana: wk, dia: i, data }));
      toast("Foto guardada");
    } catch (err) { console.error(err); if (err?.message?.includes("grande")) toast(err.message); }
    return;
  }
  if (el.dataset.menu !== undefined) saveMenuDay(+el.dataset.menu, {[el.dataset.k]: el.value.trim()}).then(()=>toast("Menú guardado"));
  if (el.dataset.cerrado !== undefined) { saveMenuDay(+el.dataset.cerrado, {cerrado: el.checked}); render(); }
});

document.addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, q = s => f.querySelector(s);
  if (f.id === "fLogin") {
    S.loginErr = ""; S.loginBusy = true; render();
    try { await S.store.login(q("#lEmail").value.trim(), q("#lPass").value); location.hash = "semana"; }
    catch (err) { S.loginErr = /invalid|wrong|not-found|credential/.test(err?.code||"") ? "Correo o contraseña incorrectos." : err?.code === "auth/too-many-requests" ? "Demasiados intentos. Espera unos minutos." : "No se pudo entrar. Revisa tu conexión."; }
    S.loginBusy = false; render();
  }
  if (f.id === "fCliente") {
    const ed = S.editCliente, id = ed.id || uid();
    const c = { nombre: q("#cNombre").value.trim(), modalidad: q("#cModo").value, inicio: q("#cInicio").value,
      pagoInicial: Number(q("#cPago").value)||0, telefono: q("#cTel").value.trim(),
      activo: ed.activo !== false, orden: ed.orden ?? Object.keys(S.clientes).length };
    if (!c.nombre) return;
    S.clientes[id] = {id, ...c}; S.editCliente = null; render();
    write("clientes/"+id, ()=>S.store.set("clientes/"+id, c)).then(()=>toast("Cliente guardado"));
  }
  if (f.id === "fAjustes") {
    const a = { negocio: q("#aNeg").value.trim() || "Control de Comidas", precio: Number(q("#aPrecio").value) || 12 };
    S.ajustes = a; render();
    write("ajustes/general", ()=>S.store.set("ajustes/general", a)).then(()=>toast("Ajustes guardados"));
  }
  if (f.id === "fAbono") {
    const id = uid();
    const a = { fecha: q("#abFecha").value, clienteId: q("#abCliente").value, importe: Number(q("#abImporte").value)||0, nota: q("#abNota").value.trim() };
    if (!a.importe) return;
    S.abonos.push({id, ...a}); render();
    write("abonos/"+id, ()=>S.store.set("abonos/"+id, a)).then(()=>toast(`Abono de ${money(a.importe)} registrado`));
  }
  if (f.id === "fPlantilla") {
    const id = uid(), nombre = q("#plNombre").value.trim();
    const dias = menuDoc(S.semanaMenu, S.menus[S.semanaMenu]?.dias).dias;
    if (!dias.some(d=>d.plato)) { toast("Primero escribe al menos un platillo esta semana."); return; }
    S.plantillas[id] = {id, nombre, dias}; render();
    write("plantillas/"+id, ()=>S.store.set("plantillas/"+id, {nombre, dias})).then(()=>toast(`Plantilla “${nombre}” guardada`));
  }
  if (f.id === "fSug") {
    const nombre = q("#sNombre").value.trim(), texto = q("#sTexto").value.trim();
    if (nombre.length < 2) { toast("Escribe tu nombre para enviar la sugerencia."); q("#sNombre").focus(); return; }
    if (texto.length < 3) { toast("Escribe tu mensaje."); q("#sTexto").focus(); return; }
    document.getElementById("sBtn").disabled = true;
    try {
      await S.store.addSugerencia({ tipo: q("#sTipo").value, texto, nombre, leida: false });
      const ta = document.getElementById("sTexto"); if (ta) ta.value = "";
      S.sentOk = true; render(); setTimeout(()=>{ S.sentOk = false; render(); }, 5000);
    } catch (err) { console.error(err); toast("No se pudo enviar. Inténtalo de nuevo."); validarSug(); }
  }
});

// ---------- suscripciones ----------
function subscribePublic(){
  const st = S.store;
  st.listenDoc("ajustes/general", d => { if (d) S.ajustes = {...S.ajustes, ...d}; render(); }, console.error);
  st.listenCol("menu", docs => { S.menus = Object.fromEntries(docs.map(d=>[d.id, d])); render(); }, console.error);
  subscribeFotos();
}
let fotoUnsubs = [];
function subscribeFotos(){
  fotoUnsubs.forEach(u => u?.()); fotoUnsubs = [];
  const wk = S.semanaMenu;
  for (let i = 0; i < 7; i++) {
    const fid = fotoId(wk, i);
    fotoUnsubs.push(S.store.listenDoc("fotos/"+fid, d => { if (typeof d?.data === "string" && d.data.startsWith("data:image/")) S.fotos[fid] = d.data; else delete S.fotos[fid]; render(); }, console.error));
  }
}
function subscribeAdmin(){
  const st = S.store;
  const denied = e => { console.error(e); if (e?.code === "permission-denied" && !S.denied) { S.denied = true; S.admin = false; toast("Esta cuenta no tiene permiso de administrador."); st.logout(); } };
  st.listenCol("clientes", docs => { S.clientes = Object.fromEntries(docs.map(d=>[d.id, d])); render(); }, denied);
  st.listenCol("entregas", docs => { S.entregas = Object.fromEntries(docs.map(d=>[d.id, d])); render(); }, denied);
  st.listenCol("abonos", docs => { S.abonos = docs; render(); }, denied);
  st.listenCol("plantillas", docs => { S.plantillas = Object.fromEntries(docs.map(d=>[d.id, d])); render(); }, denied);
  st.listenCol("sugerencias", docs => { S.sugerencias = docs; render(); }, denied);
}

async function start(){
  try { S.store = await createStore(SEED); }
  catch (e) { console.error(e); $app.innerHTML = `<div class="empty">No se pudo conectar. Revisa tu conexión y recarga la página.</div>`; return; }
  if (S.store.demo) {
    const bar = document.getElementById("demoBar");
    bar.querySelector(".wrap").textContent = "Modo demo: los cambios no se guardan.";
    bar.hidden = false;
  }
  subscribePublic();
  S.store.onAuth(u => {
    S.user = u; S.denied = false;
    S.store.stopAll(); subscribePublic();
    S.admin = !!u;
    if (u) subscribeAdmin(); else { S.clientes = {}; S.entregas = {}; S.abonos = []; S.plantillas = {}; S.sugerencias = []; }
    render();
  });
  render();
}
start();
