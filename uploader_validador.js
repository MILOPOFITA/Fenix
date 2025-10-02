// ============================================================================
// uploader_validador.js — v1.3.1 (hardening Firestore ids & data)
// ============================================================================

const FORBIDDEN_DOCID = /[~*/\[\]]/g;     // Prohibidos en docId
const NON_ALNUM = /[^a-z0-9]/g;

// hash corto
function hash6(s = '') {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36).slice(0, 6);
}

// Sanea ID seguro para Firestore
function makeSafeId(opp, raw, fallbackText = '') {
  const oppPrefix = String(opp || 'cadiz').toLowerCase();
  let core = String(raw || '')
    .toLowerCase()
    .replace(FORBIDDEN_DOCID, '')    // quita ~ * / [ ]
    .replace(NON_ALNUM, '_')         // resto → _
    .replace(/^_+|_+$/g, '');

  if (!core) {
    const base = (fallbackText || '').toLowerCase().slice(0, 40);
    const slug = base.replace(NON_ALNUM, '_').replace(/^_+|_+$/g, '');
    core = `${slug}_${hash6(base)}` || hash6(Math.random().toString());
  }
  const id = `${oppPrefix}_${core}`.slice(0, 54) + '_' + hash6(core);
  return id.replace(/__+/g, '_').replace(/^_+|_+$/g, '');
}

// Heurística “aplicación”
function isAplicacion(p) {
  if (p.tipo && String(p.tipo).toLowerCase() === 'aplicacion') return true;
  const txt = String(p.pregunta || '').toLowerCase();
  return /\b(caso|supón|suponga|escenario|aplica|aplicaci[oó]n|situaci[oó]n)\b/.test(txt);
}

// Longitudes de opciones (aviso)
function analyzeOptions(p) {
  const arr = Array.isArray(p.opciones) ? p.opciones : [];
  const lens = arr.map(x => String(x || '').split(/\s+/).filter(Boolean).length);
  const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const maxIdx = lens.indexOf(Math.max(...lens));
  const minIdx = lens.indexOf(Math.min(...lens));
  return { lens, avg, maxIdx, minIdx, correctIsLongest: (p.correcta === maxIdx) };
}

// ---- HARDEN: elimina valores no soportados por Firestore ----
function sanitizeForFirestore(obj) {
  if (obj === undefined) return null; // Firestore no admite undefined
  if (obj === null) return null;
  if (Number.isNaN(obj)) return null;
  if (obj === Infinity || obj === -Infinity) return null;
  if (typeof obj === 'function') return null;

  if (Array.isArray(obj)) {
    return obj.map(v => sanitizeForFirestore(v)).filter(v => v !== undefined);
  }
  if (typeof obj === 'object') {
    const out = {};
    Object.keys(obj).forEach(k => {
      const v = obj[k];
      const sv = sanitizeForFirestore(v);
      if (sv !== undefined) out[k] = sv;
    });
    return out;
  }
  return obj;
}

// Validación principal
function validateQuestions(oppositionId = 'cadiz', rawArray) {
  const issues = [];
  const ok = [];
  const seenIds = new Set();
  const seenQ = new Set();
  let aplicCount = 0;

  if (!Array.isArray(rawArray)) {
    return { ok: [], issues: ['El archivo JSON no es un array.'] };
  }

  for (let i = 0; i < rawArray.length; i++) {
    let p = sanitizeForFirestore({ ...rawArray[i] });
    const idx = i + 1;

    if (!p || typeof p !== 'object') { issues.push(`#${idx}: elemento inválido.`); continue; }
    if (!p.pregunta || !Array.isArray(p.opciones) || typeof p.correcta !== 'number') {
      issues.push(`#${idx}: faltan campos mínimos (pregunta/opciones/correcta).`); continue;
    }

    p.opciones = p.opciones.map(o => String(o ?? '').trim()).filter(s => s.length > 0);
    if (p.opciones.length < 2) { issues.push(`#${idx}: menos de 2 opciones válidas.`); continue; }

    if (p.correcta < 0 || p.correcta >= p.opciones.length) {
      issues.push(`#${idx}: 'correcta' fuera de rango → se ajusta a 0.`); p.correcta = 0;
    }

    p.categoria = String(p.categoria || 'especifico').toLowerCase().trim();
    p.tema = String(p.tema || '').trim();
    p.explicacion = String(p.explicacion || '').trim();
    if (p.referencia && !p.ref) p.ref = p.referencia;
    p.ref = String(p.ref || '').trim();

    const qKey = String(p.pregunta).toLowerCase().replace(/\s+/g, ' ').trim();
    if (seenQ.has(qKey)) { issues.push(`#${idx}: enunciado duplicado (se descarta).`); continue; }
    seenQ.add(qKey);

    const wanted = p.id;
    p.id = makeSafeId(oppositionId, wanted, p.pregunta);
    if (wanted && wanted !== p.id) issues.push(`#${idx}: id "${wanted}" → normalizado a "${p.id}".`);
    if (p.id.includes('/')) { // cinturón y tirantes
      const old = p.id;
      p.id = p.id.replace(/\//g, '_');
      issues.push(`#${idx}: id contenía "/" → "${old}" → "${p.id}"`);
    }
    if (seenIds.has(p.id)) {
      const old = p.id;
      p.id = makeSafeId(oppositionId, `${old}_${idx}`, p.pregunta);
      issues.push(`#${idx}: id duplicado "${old}" → "${p.id}".`);
    }
    seenIds.add(p.id);

    if (isAplicacion(p)) aplicCount++;

    const optInfo = analyzeOptions(p);
    if (optInfo.correctIsLongest && optInfo.lens.length >= 3) {
      issues.push(`#${idx}: aviso — la opción correcta parece ser la más larga.`);
    }

    // último saneo
    p = sanitizeForFirestore(p);
    ok.push(p);
  }

  if (ok.length > 0) {
    const ratio = (aplicCount / ok.length) * 100;
    if (ratio > 10) issues.push(`Aviso: ${aplicCount}/${ok.length} (${ratio.toFixed(1)}%) parecen de aplicación (>10%).`);
  }

  return { ok, issues };
}

window.validateQuestions = validateQuestions;
window.makeSafeId = makeSafeId;
window._uploaderValidatorVersion = '1.3.1';