// ===== IndexedDB (simple helper) =====
const DB_NAME = "logistica_db";
const DB_VER = 1;
const STORE = "state"; // guardamos un solo objeto "appState"

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const st = tx.objectStore(STORE);
    const req = st.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const st = tx.objectStore(STORE);
    const req = st.put(value, key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

async function idbClear() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const st = tx.objectStore(STORE);
    const req = st.clear();
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

// ===== App State =====
let state = {
  productos: [],
  requerimientos: []
};

async function loadInitialJSON() {
  const res = await fetch("./db.json", { cache: "no-store" });
  if (!res.ok) throw new Error("No se pudo cargar db.json");
  return await res.json();
}

// Merge: base (db.json) + overlay (cambios locales)
function mergeState(base, overlay) {
  if (!overlay) return base;

  // productos: tomamos base como fuente
  const productos = base.productos || [];

  // requerimientos: overlay puede tener ediciones
  const baseReq = base.requerimientos || [];
  const overlayReqMap = new Map((overlay.requerimientos || []).map(r => [r.id, r]));

  const mergedReq = baseReq.map(r => overlayReqMap.get(r.id) ?? r);

  // si overlay tiene requerimientos nuevos (no existen en base), los agregamos
  for (const r of (overlay.requerimientos || [])) {
    if (!baseReq.some(b => b.id === r.id)) mergedReq.push(r);
  }

  return { productos, requerimientos: mergedReq };
}

function productName(producto_id) {
  return state.productos.find(p => p.id === producto_id)?.nombre ?? "(sin nombre)";
}

// ===== Render =====
function render() {
  const tbody = document.getElementById("tbody");
  tbody.innerHTML = "";

  const fFecha = document.getElementById("fFecha").value;
  const fArea = document.getElementById("fArea").value.trim().toLowerCase();
  const fEstado = document.getElementById("fEstado").value;

  const rows = state.requerimientos
    .filter(r => (fFecha ? r.fecha_uso === fFecha : true))
    .filter(r => (fArea ? (r.area || "").toLowerCase().includes(fArea) : true))
    .filter(r => (fEstado ? r.estado === fEstado : true))
    .sort((a,b) => (a.area||"").localeCompare(b.area||"") || (a.id||"").localeCompare(b.id||""));

  for (const r of rows) {
    const tr = document.createElement("tr");
    const cls = (r.estado === "Entregado") ? "ok" : (r.estado === "Pendiente" ? "pend" : "");
    tr.className = cls;

    tr.innerHTML = `
      <td>${r.id}</td>
      <td>${r.area ?? ""}</td>
      <td>${productName(r.producto_id)}</td>
      <td>${r.cantidad ?? 0}</td>
      <td>${r.fecha_uso ?? ""}</td>
      <td><span class="pill">${r.prioridad ?? ""}</span></td>
      <td>${r.estado ?? ""}</td>
      <td>
        <button ${r.estado==="Entregado" ? "disabled" : ""} data-id="${r.id}" class="btnEntregar">
          Marcar entregado
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  }

  // bind botones
  document.querySelectorAll(".btnEntregar").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await marcarEntregado(id);
    });
  });
}

// ===== Actions =====
async function saveOverlay() {
  // Guardamos SOLO el estado actual como overlay completo (simple y seguro)
  await idbSet("appState", state);
}

async function marcarEntregado(id) {
  const idx = state.requerimientos.findIndex(r => r.id === id);
  if (idx === -1) return;

  state.requerimientos[idx] = { ...state.requerimientos[idx], estado: "Entregado" };
  await saveOverlay();
  render();
}

async function exportar() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `respaldo-logistica-${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importar(file) {
  const text = await file.text();
  const data = JSON.parse(text);

  // validación mínima
  if (!data || !Array.isArray(data.productos) || !Array.isArray(data.requerimientos)) {
    alert("El archivo no parece un respaldo válido.");
    return;
  }
  state = data;
  await saveOverlay();
  render();
}

async function resetLocal() {
  await idbClear();
  await boot();
}

// ===== Boot =====
async function boot() {
  // fecha por defecto: hoy
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth()+1).padStart(2,"0");
  const dd = String(today.getDate()).padStart(2,"0");
  document.getElementById("fFecha").value = `${yyyy}-${mm}-${dd}`;

  const base = await loadInitialJSON();
  const overlay = await idbGet("appState");
  state = mergeState(base, overlay);
  // guardamos para asegurar que ya queda persistido
  await saveOverlay();
  render();
}

document.getElementById("btnCargar").addEventListener("click", render);
document.getElementById("btnExport").addEventListener("click", exportar);
document.getElementById("btnImport").addEventListener("click", () => document.getElementById("fileImport").click());
document.getElementById("fileImport").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) importar(file);
});
document.getElementById("btnReset").addEventListener("click", () => {
  if (confirm("¿Resetear? Se borran cambios locales y vuelve a db.json")) resetLocal();
});

boot().catch(err => {
  console.error(err);
  alert("Error iniciando la app. Revisa consola.");
});
