const firebaseConfig = {
  apiKey: "AIzaSyD9upjL3TbsQoE--wAiTtdW7ztssZGgE9w",
  authDomain: "halligantest.firebaseapp.com",
  projectId: "halligantest",
  storageBucket: "halligantest.firebasestorage.app",
  messagingSenderId: "852038922281",
  appId: "1:852038922281:web:06e297c951e74d9cad2c38"
};
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

const $ = (id) => document.getElementById(id);
function log(msg, cls) {
  const el = $("log");
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.textContent = msg;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}

function expectedOptions(oppositionId) {
  if (oppositionId === "madrid") return 3;
  return 4; // Cádiz/Albacete
}

// hash determinista sencillo (para fallback de id si faltase)
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h) + str.charCodeAt(i);
    h = h & h;
  }
  // convertir a hex positivo
  return (h >>> 0).toString(16).padStart(8,'0');
}

async function ensureLogin() {
  return new Promise((resolve) => {
    auth.onAuthStateChanged(async (user) => {
      if (user) return resolve(user);
      const email = prompt("Email (admin):");
      const pass = prompt("Contraseña:");
      try {
        await auth.signInWithEmailAndPassword(email, pass);
        resolve(auth.currentUser);
      } catch (e) {
        log("Error al iniciar sesión: " + e.message, "err");
      }
    });
  });
}

function validateQuestions(oppositionId, arr) {
  const issues = [];
  const ok = [];
  const exp = expectedOptions(oppositionId);
  arr.forEach((q, i) => {
    if (!q || typeof q !== "object") { issues.push(`Fila ${i}: no es objeto`); return; }
    const enun = (q.pregunta || "").trim();
    const ops = Array.isArray(q.opciones) ? q.opciones : [];
    const cor = q.correcta;
    if (!enun) { issues.push(`Fila ${i}: 'pregunta' vacío`); return; }
    if (ops.length !== exp) { issues.push(`Fila ${i}: opciones=${ops.length} (esperado ${exp})`); return; }
    if (typeof cor !== "number" || cor < 0 || cor >= ops.length) { issues.push(`Fila ${i}: 'correcta' fuera de rango`); return; }
    // id fallback si falta
    if (!q.id) {
      const base = enun.toLowerCase().slice(0, 40).replace(/\s+/g, "_");
      q.id = `${oppositionId}_${hashString(base)}`;
    }
    ok.push(q);
  });
  return { ok, issues };
}

async function ensureOppositionDoc(oppositionId) {
  const defaultNames = {
    cadiz: "Consorcio de Bomberos de Cádiz",
    madrid: "Ayuntamiento de Madrid",
    albacete: "Ayuntamiento de Albacete"
  };
  const ref = db.collection("oppositions").doc(oppositionId);
  const snap = await ref.get();
  if (!snap.exists) {
    const name = prompt(`Nombre visible para ${oppositionId}:`, defaultNames[oppositionId] || oppositionId);
    await ref.set({ name: name || oppositionId }, { merge: true });
    log(`Creado documento /oppositions/${oppositionId}`, "ok");
  }
}

async function uploadQuestions(oppositionId, questions) {
  const col = db.collection("oppositions").doc(oppositionId).collection("questions");

  // --- Preflight: filtra ids inválidos y limpia datos problemáticos
  const bad = [];
  const good = [];
  for (const q of questions) {
    const id = String(q.id || '');
    if (!id || id.includes('/') || /[~*\[\]]/.test(id)) {
      bad.push(id || '(vacío)');
      continue;
    }
    // Limpieza básica: elimina undefined/NaN/Infinity/funciones
    const clean = (v) => {
      if (v === undefined) return null;
      if (v === null) return null;
      if (Number.isNaN(v)) return null;
      if (v === Infinity || v === -Infinity) return null;
      if (typeof v === 'function') return null;
      if (Array.isArray(v)) return v.map(clean).filter(x => x !== undefined);
      if (typeof v === 'object') {
        const o = {};
        for (const k of Object.keys(v)) {
          const sv = clean(v[k]);
          if (sv !== undefined) o[k] = sv;
        }
        return o;
      }
      return v;
    };
    good.push(clean(q));
  }

  if (bad.length) {
    log(`Se descartan ${bad.length} preguntas por docId inválido (ej: ${bad.slice(0,3).join(', ')})`, "warn");
  }
  if (!good.length) {
    throw new Error("No quedan preguntas con id válido para subir.");
  }

  const chunkSize = 400;
  let total = 0;

  for (let i = 0; i < good.length; i += chunkSize) {
    const slice = good.slice(i, i + chunkSize);
    const batch = db.batch();

    slice.forEach((q) => {
      try {
        batch.set(col.doc(String(q.id)), q, { merge: true });
      } catch (e) {
        log(`DocId inválido al preparar batch: ${q.id} → ${e.message}`, "err");
      }
    });

    try {
      await batch.commit();
      total += slice.length;
      log(`Subidas ${total}/${good.length}`, "ok");
    } catch (e) {
      // Fallback: localizar el/los culpables subiendo uno a uno
      log(`Batch falló: ${e.message}. Probando subida individual…`, "warn");
      for (const q of slice) {
        try {
          await col.doc(String(q.id)).set(q, { merge: true });
          total++;
        } catch (ie) {
          log(`❌ Falló doc "${q.id}": ${ie.message}`, "err");
        }
      }
      log(`Continuamos. Progreso: ${total}/${good.length}`, "ok");
    }
  }
  return total;
}

document.addEventListener("DOMContentLoaded", () => {
  $("upload-btn").addEventListener("click", async () => {
    try {
      $("log").innerHTML = "";
      const opp = $("opp").value;
      log(`Oposición: ${opp}`);

      const user = await ensureLogin();
      if (!user) { log("No se pudo autenticar.", "err"); return; }
      log(`Autenticado como ${user.email}`, "ok");

      // leer JSON local
      const path = `preguntas_${opp}.json`;
      log(`Leyendo ${path}...`);
      const resp = await fetch(path);
      if (!resp.ok) throw new Error(`No se pudo leer ${path}`);
      const arr = await resp.json();
      if (!Array.isArray(arr) || arr.length === 0) {
        log(`El archivo ${path} está vacío o no es un array.`, "err");
        return;
      }
      log(`Leídas ${arr.length} preguntas.`);

      // Validar usando el nuevo validador
      const { clean, issues } = validateBatch(arr, { oppositionId: opp });

      if (issues.length) {
        log(`⚠️ Se encontraron ${issues.length} incidencias:`, "warn");
        issues.slice(0, 20).forEach(x => log(" - " + x, "warn"));
        if (issues.length > 20) log(`...y ${issues.length - 20} más`, "warn");

        // Si quieres que se pare cuando hay errores, descomenta la siguiente línea:
        // return;
      }

      if (clean.length === 0) {
        log("No hay preguntas válidas para subir.", "err");
        return;
      }
      log(`✅ Preguntas válidas: ${clean.length}`);

      // crear doc raíz de oposición si falta
      await ensureOppositionDoc(opp);

      // subir en lotes usando id como docId
      const total = await uploadQuestions(opp, clean);
      log(`¡Listo! Subidas ${total} preguntas a oppositions/${opp}/questions`, "ok");

    } catch (e) {
      console.error(e);
      log("Error: " + (e.message || e), "err");
    }
  });
});