// =================================================================
// 1) Firebase
// =================================================================
const firebaseConfig = {
  apiKey: "AIzaSyD9upjL3TbsQoE--wAiTtdW7ztssZGgE9w",
  authDomain: "halligantest.firebaseapp.com",
  projectId: "halligantest",
  storageBucket: "halligantest.firebasestorage.app",
  messagingSenderId: "852038922281",
  appId: "1:852038922281:web:06e297c951e74d9cad2c38"
};
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

const DEBUG_TEST = false; // poner en true para logs de depuración

// =================================================================
// 2) Utilidades de datos (Firestore -> JSON fallback)
// =================================================================
async function fetchQuestionsFirestore(oppositionId) {
  try {
    const snap = await db.collection('oppositions').doc(oppositionId).collection('questions').get();
    if (snap.empty) return null;
    const arr = [];
    snap.forEach(doc => arr.push(doc.data()));
    return arr;
  } catch (e) {
    console.warn("Firestore no disponible:", e);
    return null;
  }
}

async function fetchQuestionsWithFallback(oppositionId) {
  const fromFS = await fetchQuestionsFirestore(oppositionId);
  if (fromFS && fromFS.length) return fromFS;

  const nombreArchivo = `preguntas_${oppositionId}.json`;
  const resp = await fetch(nombreArchivo);
  if (!resp.ok) throw new Error(`No se pudo encontrar el archivo ${nombreArchivo}.`);
  return await resp.json();
}

function shuffleArray(arr) {
  return arr.map(v => ({ v, r: Math.random() }))
            .sort((a,b)=>a.r-b.r)
            .map(x=>x.v);
}

function normalizeQuestion(q) {
  // Asegurar nombres consistentes
  if (q.explicación && !q.explicacion) q.explicacion = q.explicación;
  if (q.respuesta_correcta !== undefined && q.correcta === undefined) q.correcta = q.respuesta_correcta;
  return q;
}

// =================================================================
// 3) Lógica del test
// =================================================================
function isStudyMode(){
  try {
    const cfg = JSON.parse(localStorage.getItem('testConfig') || '{}');
    return (cfg && cfg.mode === 'estudio');
  } catch(_) { return false; }
}

function renderExplanationBox(q, container){
  if (!q) return;
  const old = container.querySelector('.explanation-box');
  if (old) old.remove();

  const box = document.createElement('div');
  box.className = 'explanation-box';
  const ref = q.referencia || q.fuente || q.ref || '';
  box.innerHTML = `
    <h5>Explicación</h5>
    <div>${q.explicacion ? q.explicacion : '—'}</div>
    ${ref ? `<div class="ref"><b>Referencia:</b> ${ref}</div>` : ''}
  `;
  container.appendChild(box);

  if (DEBUG_TEST) console.log("[TEST] renderExplanationBox()", q);
}

document.addEventListener('DOMContentLoaded', () => {
  const timerEl = document.getElementById('timer');
  const oposicionTituloEl = document.getElementById('oposicion-titulo');
  const preguntaNumeroEl = document.getElementById('pregunta-numero');
  const preguntaTextoEl = document.getElementById('pregunta-texto');
  const opcionesContainerEl = document.getElementById('opciones-container');
  const feedbackContainerEl = document.getElementById('feedback-container');
  const feedbackTemaEl = document.getElementById('feedback-tema');
  const feedbackCategoriaEl = document.getElementById('feedback-categoria');
  const feedbackExplicacionEl = document.getElementById('feedback-explicacion');
  const siguientePreguntaBtn = document.getElementById('siguiente-pregunta-btn');
  const endTestBtn = document.getElementById('end-test-btn');

  let config = {};
  let testQuestions = [];
  let userAnswers = [];
  let currentQuestionIndex = 0;
  let timerInterval;

  async function iniciarTest() {
    await new Promise(res => {
      const unsub = auth.onAuthStateChanged(()=>{unsub();res();});
    });

    const savedConfig = localStorage.getItem('testConfig');
    if (!savedConfig) {
      document.body.innerHTML = '<h1>Error: No se encontró configuración. Vuelve al menú.</h1>';
      return;
    }
    config = JSON.parse(savedConfig);

    config.opposition = config.opposition || 'cadiz';
    config.numQuestions = Number(config.numQuestions || 20);
    config.time = Number(config.time || 30);
    config.mode = config.mode || 'examen';

    if (DEBUG_TEST) console.log("[TEST] Config:", config);

    await cargarPreguntas();

    if (!testQuestions.length) {
      document.body.innerHTML = `<h1>No se encontraron preguntas para "${config.opposition}".</h1>`;
      return;
    }

    userAnswers = new Array(testQuestions.length).fill(null);
    mostrarPregunta();
    startTimer(config.time);
  }

  async function cargarPreguntas() {
    oposicionTituloEl.textContent = `Test de ${config.opposition.charAt(0).toUpperCase() + config.opposition.slice(1)}`;

    let todas = await fetchQuestionsWithFallback(config.opposition);
    todas = todas.map(normalizeQuestion);

    const user = auth.currentUser;
    let acertadasIds = [];
    if (user) {
      const progressRef = db.collection('users').doc(user.uid).collection('progress').doc(config.opposition);
      const progressDoc = await progressRef.get();
      acertadasIds = (progressDoc.exists && progressDoc.data().preguntasAcertadasUnicas) ? progressDoc.data().preguntasAcertadasUnicas : [];
    }

    let pool = todas.filter(p => !acertadasIds.includes(p.id));
    if (pool.length < config.numQuestions) {
      pool = todas;
      if (user) {
        await db.collection('users').doc(user.uid).collection('progress').doc(config.opposition)
          .set({ preguntasAcertadasUnicas: [] }, { merge: true });
      }
    }

    pool = shuffleArray(pool);
    const seleccion = pool.slice(0, config.numQuestions);

    testQuestions = seleccion.map(q => {
      const ops = Array.isArray(q.opciones) ? q.opciones.slice() : [];
      const textoCorrecto = ops[q.correcta];
      const bar = shuffleArray(ops.slice());
      const nuevaCorrecta = bar.findIndex(t => t === textoCorrecto);
      return { ...q, opciones: bar, correcta: nuevaCorrecta };
    });

    if (DEBUG_TEST) console.log("[TEST] Loaded questions:", testQuestions);
  }

  const OPTION_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];
  
function mostrarPregunta() {
  if (feedbackContainerEl) feedbackContainerEl.classList.add('oculto');
  if (siguientePreguntaBtn) siguientePreguntaBtn.classList.add('oculto');

  opcionesContainerEl.innerHTML = '';

  const q = testQuestions[currentQuestionIndex];

  if (preguntaNumeroEl) {
    preguntaNumeroEl.textContent = `Pregunta ${currentQuestionIndex + 1} de ${testQuestions.length}`;
  }
  if (preguntaTextoEl) {
    preguntaTextoEl.textContent = q.pregunta;
  }

  // Limpiar contenedor de explicación anterior
  let expLive = document.getElementById('exp-live');
  if (expLive) expLive.remove();

  // En modo estudio, pre-creamos el contenedor de explicación (se muestra tras responder)
  if (config.mode === 'estudio') {
    expLive = document.createElement('div');
    expLive.id = 'exp-live';
    expLive.style.display = 'none';
    expLive.className = 'explanation-inline';

    if (preguntaTextoEl && preguntaTextoEl.parentElement) {
      preguntaTextoEl.parentElement.insertAdjacentElement('afterend', expLive);
    } else {
      opcionesContainerEl.insertAdjacentElement('beforebegin', expLive);
    }
  }

  // Pintar opciones (botones) con letras a, b, c, d...
  const OPTION_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'];
  q.opciones.forEach((texto, idx) => {
    const btn = document.createElement('button');
    btn.className = 'opcion-btn';
    btn.dataset.index = idx;
    btn.innerHTML = `<span class="opt-letter">${OPTION_LETTERS[idx] || String.fromCharCode(97+idx)}</span>
                     <span class="opt-text">${texto}</span>`;
    btn.addEventListener('click', revisarRespuesta);
    opcionesContainerEl.appendChild(btn);
  });
}


  
function revisarRespuesta(e) {
  const btnSel = e.currentTarget;
  const idx = parseInt(btnSel.dataset.index, 10);
  userAnswers[currentQuestionIndex] = idx;

  // Deshabilitar todas las opciones
  opcionesContainerEl.querySelectorAll('.opcion-btn').forEach(b => b.disabled = true);

  const q = testQuestions[currentQuestionIndex];

  // Marcar correcta / incorrecta
  if (idx === q.correcta) {
    btnSel.classList.add('correcta');
  } else {
    btnSel.classList.add('incorrecta');
    const btnOk = opcionesContainerEl.querySelector(`.opcion-btn[data-index="${q.correcta}"]`);
    if (btnOk) btnOk.classList.add('correcta');
  }

  // Modo estudio: mostrar explicación en el contenedor fijo (si existe)
  if (config.mode === 'estudio') {
    const exp = (q.explicacion !== undefined ? q.explicacion : q['explicación']) || '';
    const ref = q.referencia || q.fuente || q.ref || '';

    const live = document.getElementById('exp-live');
    if (live) {
      live.innerHTML = '';

      const h = document.createElement('div');
      h.className = 'explanation-title';
      h.textContent = 'Explicación';
      live.appendChild(h);

      const body = document.createElement('div');
      body.className = 'explanation-body';
      body.innerHTML = (exp && String(exp).trim() !== '') ? exp : '(Sin explicación disponible)';
      live.appendChild(body);

      if (ref) {
        const r = document.createElement('div');
        r.className = 'explanation-ref';
        const b = document.createElement('b');
        b.textContent = 'Referencia:';
        r.appendChild(b);
        r.appendChild(document.createTextNode(' ' + ref));
        live.appendChild(r);
      }

      live.style.display = 'block';
    } else {
      // Fallback
      if (exp && String(exp).trim() !== '') alert(exp);
    }
  }

  // Mostrar botón "Siguiente" en cualquier modo (por si se usa)
  if (siguientePreguntaBtn) siguientePreguntaBtn.classList.remove('oculto');

  // Auto-avance en modo examen
  if (config.mode === 'examen') {
    setTimeout(() => { siguientePregunta(); }, 600);
  }
}

  function siguientePregunta() {
    currentQuestionIndex++;
    if (currentQuestionIndex < testQuestions.length) {
      mostrarPregunta();
    } else {
      endTest();
    }
  }

  function startTimer(minutes) {
    clearInterval(timerInterval);
    let total = minutes * 60;
    timerInterval = setInterval(() => {
      const m = Math.floor(total / 60);
      const s = total % 60;
      timerEl.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
      if (total <= 0) endTest();
      total--;
    }, 1000);
  }

  async function endTest() {
    clearInterval(timerInterval);
    let aciertos = 0, fallos = 0;
    testQuestions.forEach((q, i) => {
      if (userAnswers[i] === q.correcta) aciertos++;
      else if (userAnswers[i] !== null) fallos++;
    });
    const sinContestar = testQuestions.length - aciertos - fallos;
    const nota = Math.max(0, ((aciertos - fallos * 0.33) / testQuestions.length) * 10);

    const resultsData = {
      nota, aciertos, fallos, sinContestar,
      testQuestions, userAnswers,
      questionIds: testQuestions.map(q => q.id)
    };

    const user = auth.currentUser;
    if (user) {
      const acertadas = testQuestions
        .map((q, i) => (userAnswers[i] === q.correcta ? q.id : null))
        .filter(Boolean);

      if (acertadas.length) {
        const progressRef = db.collection('users').doc(user.uid).collection('progress').doc(config.opposition);
        await progressRef.set({
          preguntasAcertadasUnicas: firebase.firestore.FieldValue.arrayUnion(...acertadas)
        }, { merge: true });
      }
    }

    sessionStorage.setItem('testResults', JSON.stringify(resultsData));
    window.location.href = 'results.html';
  }

  siguientePreguntaBtn.addEventListener('click', siguientePregunta);
  endTestBtn.addEventListener('click', endTest);

  iniciarTest();
});