// =================================================================
// 1) Firebase: inicialización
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

// =================================================================
// 2) Listener global de sesión (login/logout/expiración)
// =================================================================
auth.onAuthStateChanged((user) => {
  // Actualiza email en cabecera si existe
  const emailEl = document.getElementById('user-email');
  if (emailEl) emailEl.textContent = user ? (user.email || '') : '';

  if (user) return; // si hay sesión, no forzamos nada

  // SIN sesión: limpiar estado y volver a login / index
  sessionStorage.removeItem('currentOpposition');
  sessionStorage.removeItem('currentOppositionName');

  const main = document.getElementById('main-container');
  if (main) {
    // SPA (index.html)
    renderAuthUI();
  } else {
    // páginas sueltas (menu.html, banco.html, etc.)
    if (!location.pathname.endsWith('index.html')) {
      window.location.href = 'index.html';
    }
  }
});

// =================================================================
// 3) Utilidades simples
// =================================================================
const $ = (id) => document.getElementById(id);
const qs = (sel, ctx=document) => ctx.querySelector(sel);
const qsa = (sel, ctx=document) => Array.from(ctx.querySelectorAll(sel));

function waitAuthReady() {
  return new Promise(res => {
    const unsub = auth.onAuthStateChanged(()=>{unsub();res();});
  });
}
function cap(s){ return (s||'').charAt(0).toUpperCase() + (s||'').slice(1); }
function shuffle(arr){ return arr.map(v=>({v,r:Math.random()})).sort((a,b)=>a.r-b.r).map(x=>x.v); }

// =================================================================
// 4) Datos: Firestore -> fallback JSON
// =================================================================
async function getOppositions() {
  try {
    const snap = await db.collection('oppositions').get();
    if (!snap.empty) { const res=[]; snap.forEach(d=>res.push({id:d.id,...d.data()})); return res; }
  } catch(e){ console.warn("Firestore oppositions:", e); }
  return [
    { id:'cadiz', name:'Consorcio de Bomberos de Cádiz' },
    { id:'madrid', name:'Ayuntamiento de Madrid' },
    { id:'albacete', name:'Ayuntamiento de Albacete' }
  ];
}

async function getQuestions(oppositionId) {
  try {
    const snap = await db.collection('oppositions').doc(oppositionId).collection('questions').get();
    if (!snap.empty) {
      const arr = []; snap.forEach(doc => arr.push(doc.data())); return arr;
    }
  } catch (e) { console.warn("Firestore preguntas:", e); }
  const file = `preguntas_${oppositionId}.json`;
  const resp = await fetch(file);
  if (!resp.ok) throw new Error(`No se pudo cargar ${file}`);
  return await resp.json();
}

async function getQuestionsCount(oppositionId) {
  try {
    const snap = await db.collection('oppositions').doc(oppositionId).collection('questions').get();
    return snap.size || 0;
  } catch(e){ /* ignore */ }
  try {
    const file = `preguntas_${oppositionId}.json`; const r = await fetch(file);
    if (r.ok) { const a = await r.json(); return Array.isArray(a)?a.length:0; }
  } catch(e){}
  return 0;
}

// =================================================================
// 5) SPA: cargar contenido HTML y setear la página
// =================================================================
async function loadContent(pageName){
  try{
    const res = await fetch(`${pageName}.html`);
    if(!res.ok) throw new Error(`No se pudo cargar ${pageName}.html`);
    const html = await res.text();
    const cont = $('main-container');
    if(cont) cont.innerHTML = html;
    setupPage(pageName);
  }catch(e){
    console.error("Error al cargar la página:", e);
    const cont = $('main-container');
    if(cont) cont.innerHTML = `<h1>Error al cargar la página.</h1>`;
  }
}

// =================================================================
// 6) Logout con confirmación
// =================================================================
function bindLogout(){
  async function doLogout(e){
    if (e) e.preventDefault();

    // Confirmación antes de cerrar sesión
    const seguro = confirm("¿Seguro que quieres cerrar sesión?");
    if (!seguro) return;

    try { 
      await auth.signOut(); 
    }
    finally {
      sessionStorage.removeItem('currentOpposition');
      sessionStorage.removeItem('currentOppositionName');
      const main = $('main-container');
      if (main) renderAuthUI(); else window.location.href = 'index.html';
    }
  }
  qsa('#logout-btn').forEach(btn => { btn.onclick = doLogout; });
}

function updateHeader(){
  const userEmailEl = $('user-email');
  if(userEmailEl && auth.currentUser) userEmailEl.textContent = auth.currentUser.email || '';
}

// =================================================================
// 7) UI de Login/Registro (como antes, embebido en index.html)
// =================================================================
function renderAuthUI(){
  const main = $('main-container');
  if (!main) return;
  main.innerHTML = `
    <div class="auth-wrapper">
      <div id="auth-box">
        <div id="login-form">
          <h1>Iniciar sesión</h1>
          <input type="email" id="login-email" placeholder="Correo" required>
          <input type="password" id="login-password" placeholder="Contraseña" required>
          <button id="login-btn">Acceder</button>
          <p id="login-error" class="error-message"></p>
          <a href="#" id="show-register">¿No tienes cuenta? Regístrate</a>
        </div>
        <div id="register-form" class="hidden">
          <h1>Registro</h1>
          <input type="email" id="register-email" placeholder="Correo" required>
          <input type="password" id="register-password" placeholder="Contraseña" required>
          <button id="register-btn">Crear cuenta</button>
          <p id="register-error" class="error-message"></p>
          <a href="#" id="show-login">¿Ya tienes cuenta? Inicia sesión</a>
        </div>
      </div>
    </div>
  `;

  const loginErr = $('login-error');
  const registerErr = $('register-error');

  $('show-register').onclick = (e) => {
    e.preventDefault();
    $('login-form').classList.add('hidden');
    $('register-form').classList.remove('hidden');
  };
  $('show-login').onclick = (e) => {
    e.preventDefault();
    $('register-form').classList.add('hidden');
    $('login-form').classList.remove('hidden');
  };

  $('login-btn').onclick = async () => {
    loginErr.textContent = '';
    const email = $('login-email').value.trim();
    const pass  = $('login-password').value.trim();
    if (!email || !pass) { loginErr.textContent = 'Completa ambos campos.'; return; }
    try {
      await auth.signInWithEmailAndPassword(email, pass);
      await loadContent('home');
    } catch (err) {
      console.error(err);
      loginErr.textContent = 'Credenciales incorrectas o usuario no autorizado.';
    }
  };

  $('register-btn').onclick = async () => {
    registerErr.textContent = '';
    const email = $('register-email').value.trim();
    const pass  = $('register-password').value.trim();
    if (!email || !pass) { registerErr.textContent = 'Completa ambos campos.'; return; }
    try {
      await auth.createUserWithEmailAndPassword(email, pass);
      await loadContent('home');
    } catch (err) {
      console.error(err);
      registerErr.textContent = 'No se pudo registrar. Revisa correo/contraseña o dominios autorizados.';
    }
  };
}

// =================================================================
// 8) Setup por página (Home, Menú, Banco, Test Options, Simulacro)
// =================================================================
function setupPage(pageName){
  bindLogout();
  updateHeader();

  switch(pageName){

    // HOME: lista de oposiciones
    case 'home': (async ()=>{
      const appContent = $('app-content');
      if(!appContent) return;
      appContent.innerHTML = '<h1>Elige tu oposición</h1>';
      const opos = await getOppositions();
      opos.forEach(o=>{
        const btn = document.createElement('button');
        btn.className = 'opposition-btn';
        btn.textContent = o.name || o.id;
        btn.onclick = () => {
          sessionStorage.setItem('currentOpposition', o.id);
          sessionStorage.setItem('currentOppositionName', o.name || cap(o.id));
          loadContent('menu');
        };
        appContent.appendChild(btn);
      });
    })();
    break;

    // MENÚ de la oposición
    case 'menu': (async ()=>{
      const backBtn = $('back-btn'); if (backBtn) backBtn.onclick = () => loadContent('home');

      const oppositionId = sessionStorage.getItem('currentOpposition') || 'cadiz';
      const oppositionName = sessionStorage.getItem('currentOppositionName') || cap(oppositionId);
      const titleEl = $('opposition-title'); if (titleEl) titleEl.textContent = oppositionName;

      // progreso por usuario
      async function mostrarProgreso(){
        const user = auth.currentUser;
        const progressBarFill = $('progress-bar-fill');
        const progressText = $('progress-text');
        if (!user || !progressBarFill || !progressText) return;
        try {
          const progressRef = db.collection('users').doc(user.uid).collection('progress').doc(oppositionId);
          const progressDoc = await progressRef.get();
          const acertadas = (progressDoc.exists && progressDoc.data().preguntasAcertadasUnicas) ? progressDoc.data().preguntasAcertadasUnicas.length : 0;
          const total = await getQuestionsCount(oppositionId);
          const pct = total>0 ? (acertadas/total)*100 : 0;
          progressBarFill.style.width = `${pct}%`;
          progressText.textContent = `${Math.round(pct)}% (${acertadas}/${total})`;
        } catch(e){ console.warn(e); }
      }
      await mostrarProgreso();

      // botones del menú
      qsa('.menu-btn').forEach(btn=>{
        btn.onclick = (e)=>{
          const opt = e.currentTarget.dataset.option;
          if(opt==='test') loadContent('test_options');
          else if(opt==='banco') loadContent('banco');
          else if(opt==='simulacro') loadContent('simulacro');
          else if(opt==='temario') alert('Temario todavía no implementado.');
        };
      });
    })();
    break;

    // BANCO
    case 'banco': (async ()=>{
      const backBtn = $('back-btn'); if (backBtn) backBtn.onclick = () => loadContent('menu');

      const oppositionId = sessionStorage.getItem('currentOpposition') || 'cadiz';
      const oppositionName = sessionStorage.getItem('currentOppositionName') || cap(oppositionId);
      const title = $('opposition-title'); if (title) title.textContent = `Banco de Preguntas — ${oppositionName}`;

      const temaFilterEl = $('tema-filter');
      const searchInputEl = $('search-input');
      const bancoListEl = $('banco-preguntas-list');

      let todas = [];
      try{
        todas = await getQuestions(oppositionId);
        const temas = Array.from(new Set(todas.map(p=>p.tema).filter(Boolean))).sort();
        if (temaFilterEl) {
          temaFilterEl.innerHTML = `<option value="todos">Todos los temas</option>` + temas.map(t=>`<option value="${t}">${t}</option>`).join('');
        }
        render(todas);
      }catch(e){
        console.error(e); if (bancoListEl) bancoListEl.innerHTML = '<p>Error al cargar las preguntas.</p>';
      }

      function render(list){
        if (!bancoListEl) return;
        bancoListEl.innerHTML = '';
        list.forEach(p=>{
          const card = document.createElement('div');
          card.className = 'question-card';
          card.innerHTML = `
            <h4>${p.pregunta}</h4>
            <ul class="options-list">
              ${(p.opciones || []).map((o, idx) => `
                <li class="option-item ${idx === p.correcta ? 'correct' : ''}">
                  <span class='opt-letter'>${['a','b','c','d'][idx] || String.fromCharCode(97+idx)}</span>
                  <span class='opt-text'>${o}</span>
                </li>
              `).join('')}
            </ul>
            <div class="question-meta">
              <span><b>Tema:</b> ${p.tema || ''}</span> ·
              <span><b>Categoría:</b> ${p.categoria || ''}</span>
            </div>
            <details>
              <summary>Explicación</summary>
              <div>${p.explicacion || ''}</div>
            </details>
          `;
          bancoListEl.appendChild(card);
        });
      }

      function aplicar(){
        const temaSel = temaFilterEl ? temaFilterEl.value : 'todos';
        const texto = (searchInputEl ? searchInputEl.value : '').toLowerCase().trim();
        let lista = todas.slice();
        if (temaSel !== 'todos') lista = lista.filter(p=>p.tema===temaSel);
        if (texto) lista = lista.filter(p => (p.pregunta||'').toLowerCase().includes(texto) || (p.explicacion||'').toLowerCase().includes(texto));
        render(lista);
      }
      if (temaFilterEl) temaFilterEl.addEventListener('change', aplicar);
      if (searchInputEl) searchInputEl.addEventListener('input', aplicar);
    })();
    break;

    // TEST OPTIONS
    case 'test_options': (async ()=>{
      const backBtn = $('back-btn'); if (backBtn) backBtn.onclick = () => loadContent('menu');

      const form = $('test-options-form'); if (!form) return;
      const oppositionId = sessionStorage.getItem('currentOpposition') || 'cadiz';
      const defaultCfg = { opposition: oppositionId, numQuestions: 20, time: 30, mode: 'examen' };

      const numEl = $('num-questions'); if (numEl) numEl.value = defaultCfg.numQuestions;
      const timeEl = $('test-time'); if (timeEl) timeEl.value = defaultCfg.time;

      form.addEventListener('submit', (e)=>{
        e.preventDefault();
        const mode = (qs('input[name="mode"]:checked') || {value:'examen'}).value;
        const cfg = {
          opposition: oppositionId,
          numQuestions: Number(($('num-questions')||{}).value || 20),
          time: Number(($('test-time')||{}).value || 30),
          mode
        };
        localStorage.setItem('testConfig', JSON.stringify(cfg));
        window.location.href = 'test.html';
      });
    })();
    break;

    // SIMULACRO
      // SIMULACRO (con reglas: 100 preguntas; primeras 90 con 1 por tema y 20% legislación)
      case 'simulacro': (async ()=>{
        const backBtn = $('back-btn'); if (backBtn) backBtn.onclick = () => loadContent('menu');

        const oppositionId = sessionStorage.getItem('currentOpposition') || 'cadiz';
        const oppositionName = sessionStorage.getItem('currentOppositionName') || cap(oppositionId);
        const title = $('opposition-title'); if (title) title.textContent = `Simulacro — ${oppositionName}`;

        const btnGen = $('generate-simulacro-btn');
        const listEl = $('simulacro-questions-list');
        const btnPdf = $('download-pdf-btn');
        const answerKeyEl = $('answer-key');

        let simulacro = [];        // preguntas finales en orden
        let answerKey = [];        // [{n, id, correcta, letra}...]

        // helpers
        const toLetter = (i)=> String.fromCharCode(65 + (i||0)); // 0->A, 1->B...
        const by = (arr, fn) => arr.reduce((m, x)=>{const k=fn(x)||'—';(m[k]=m[k]||[]).push(x);return m;}, {});
        const pickOne = (arr)=> arr[Math.floor(Math.random()*arr.length)];
        const uniqById = (arr)=> {
          const seen=new Set(); const out=[];
          for(const q of arr){ if(!seen.has(q.id)){ seen.add(q.id); out.push(q);} }
          return out;
        };
        const shuffleQ = (q) => {
          // barajar opciones manteniendo correcta
          const opts = (q.opciones||[]).slice();
          const textoCorrecto = opts[q.correcta];
          const bar = shuffle(opts.slice());
          const nuevaCorrecta = bar.findIndex(t=>t===textoCorrecto);
          return { ...q, opciones: bar, correcta: nuevaCorrecta };
        };

        async function generar(){
          try{
            listEl.innerHTML = '<p>Generando simulacro...</p>';
            if (answerKeyEl) answerKeyEl.classList.add('hidden');
            const todas = await getQuestions(oppositionId);
            if (!todas.length) throw new Error('No hay preguntas en la oposición seleccionada.');

            // Normalizar campos por si vienen con tildes/variantes
            const norm = todas.map(p=>{
              const explicacion = p.explicacion ?? p['explicación'] ?? '';
              const categoria = (p.categoria ?? p['categoría'] ?? '').toString().toLowerCase();
              const tema = p.tema ?? p['Tema'] ?? 'Sin tema';
              return { ...p, explicacion, categoria, tema };
            });

            // Agrupar por tema y detectar legislación
            const porTema = by(norm, q=>q.tema);
            const temas = Object.keys(porTema);
            const esLegis = q => q.categoria === 'legislacion' || q.categoria === 'legislación';
            const temasLegis = temas.filter(t => (porTema[t]||[]).some(esLegis));

            // Reglas: 100 en total
            const TOTAL = 100;
            const BLOQUE = 90;               // primeras 90 con cobertura de temas
            const MIN_LEGIS = 18;            // 20% de 90

            // 1) Cobertura: al menos 1 por cada tema (entra en las primeras 90)
            let bloque = temas.map(t => pickOne(porTema[t]));
            // 2) Cobertura de legislación: al menos 1 por tema de legislación
            let legisSel = temasLegis.map(t => pickOne(porTema[t].filter(esLegis)));

            // Combinar y quitar duplicados
            bloque = uniqById([...bloque, ...legisSel]);

            // 3) Asegurar mínimo de legislación dentro de las 90: >= 18
            const yaLegis = bloque.filter(esLegis).length;
            const faltanLegis = Math.max(0, MIN_LEGIS - yaLegis);
            if (faltanLegis > 0) {
              // pool de legislación sobrante
              const poolLegis = norm.filter(esLegis).filter(q => !bloque.find(b=>b.id===q.id));
              if (poolLegis.length < faltanLegis) {
                throw new Error(`No hay suficientes preguntas de legislación para alcanzar ${MIN_LEGIS}. Disponibles: ${poolLegis.length + yaLegis}.`);
              }
              // añadir legislación aleatoria hasta llegar a 18
              shuffle(poolLegis).slice(0, faltanLegis).forEach(q => bloque.push(q));
            }

            // 4) Rellenar hasta 90 con cualquier tema (prioridad: que no repita pregunta)
            if (bloque.length > BLOQUE) {
              // si por número de temas/legis se pasó de 90 (poco probable), recorta aleatorio
              bloque = shuffle(bloque).slice(0, BLOQUE);
            } else if (bloque.length < BLOQUE) {
              const restoPool = norm.filter(q => !bloque.find(b=>b.id===q.id));
              if (restoPool.length < (BLOQUE - bloque.length)) {
                throw new Error(`No hay suficientes preguntas para completar las primeras ${BLOQUE}. Faltan ${BLOQUE - bloque.length}.`);
              }
              shuffle(restoPool).slice(0, BLOQUE - bloque.length).forEach(q => bloque.push(q));
            }

            // 5) Últimas 10 preguntas: libres
            const usados = new Set(bloque.map(q=>q.id));
            const poolFinal = norm.filter(q => !usados.has(q.id));
            if (poolFinal.length < (TOTAL - BLOQUE)) {
              // si no hay suficientes, permitimos repetir del total
              shuffle(norm).forEach(q => { if (bloque.length < TOTAL) bloque.push(q); });
            } else {
              shuffle(poolFinal).slice(0, TOTAL - BLOQUE).forEach(q => bloque.push(q));
            }

            // 6) Barajar opciones por pregunta y fijar orden final: primeras 90 (regla), luego 10
            const primeras90 = bloque.slice(0, BLOQUE).map(shuffleQ);
            const ultimas10  = bloque.slice(BLOQUE).map(shuffleQ);
            simulacro = [...primeras90, ...ultimas10];

            // 7) Pintar en pantalla
            pintar();

            // 8) Construir hoja de soluciones
            buildAnswerKey();

            if (btnPdf) btnPdf.classList.remove('hidden');
            listEl.scrollIntoView({behavior:'smooth'});
          } catch(e){
            console.error(e);
            listEl.innerHTML = `<p>${e.message || 'Error generando simulacro.'}</p>`;
            if (btnPdf) btnPdf.classList.add('hidden');
          }
        }

        function pintar(){
          if (!listEl) return;
          listEl.innerHTML='';

          // Contenedor tipo cuadernillo: numeración continua y opciones A) B) C) D)
          simulacro.forEach((p,i)=>{
            const item = document.createElement('div');
            item.className = 'question-card exam-style';
            const letras = ['A','B','C','D'];

            item.innerHTML = `
              <h4 class="q-title">${i+1}. ${p.pregunta}</h4>
              <ul class="exam-options">
                ${(p.opciones||[]).map((o,idx)=>`
                  <li>
                    <span class="letter">${letras[idx]})</span>
                    <span class="opt-text">${o}</span>
                  </li>
                `).join('')}
              </ul>
            `;
            listEl.appendChild(item);
          });
        }

        function buildAnswerKey(){
          answerKey = simulacro.map((q, i)=>({
            n: i+1,
            id: q.id || `q_${i+1}`,
            correcta: q.correcta,
            letra: toLetter(q.correcta)
          }));

          if (!answerKeyEl) return;

          answerKeyEl.innerHTML = `
            <h2>Soluciones — Simulacro (${oppositionName})</h2>
            <ol>
              ${answerKey.map(a=>`<li><b>${a.n}.</b> ${a.letra}</li>`).join('')}
            </ol>
          `;

          // Lo dejamos oculto en pantalla, solo se mostrará para el PDF
          answerKeyEl.style.display = 'none';
        }

        if (btnGen) btnGen.onclick = generar;

        if (btnPdf) btnPdf.onclick = () => {
          const listArea = document.getElementById('simulacro-questions-list');
          const keyArea  = document.getElementById('answer-key');
          if (!listArea || !listArea.children.length) {
            alert('Genera el simulacro antes de descargar.');
            return;
          }

          // Clones del contenido
          const listHTML = listArea.innerHTML;                       // preguntas
          const keyHTML  = keyArea ? keyArea.innerHTML : '';         // hoja soluciones (ya construida)

          // Ventana/Tab temporal para imprimir (fiable en iPad)
          const w = window.open('', '_blank');
          if (!w) { alert('El navegador bloqueó la ventana. Permite pop‑ups e inténtalo de nuevo.'); return; }

          // CSS básico para impresión (evita cortes feos)
          const styles = `
            <style>
              body { font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; color:#111; }
              h1,h2,h3,h4 { margin: 0 0 8px 0; }
              .question-card { margin: 0 0 14px 0; page-break-inside: avoid; }
              .options-list { list-style: none; padding-left: 0; margin: 6px 0 0; }
              .options-list li { margin: 4px 0; padding: 6px 8px; border: 1px solid #e5e7eb; border-radius: 8px; }
              .options-list li.correct { background: #ecfdf5; border-color: #10b98166; font-weight: 600; }
              .question-meta { color:#6b7280; font-size: 12px; margin-top:6px; }
              details { margin-top: 6px; }
              details > summary { cursor: pointer; }
              .small { font-size: 12px; color:#6b7280; }
              @page { margin: 12mm; }
              @media print {
                #page-header { display: block; }
                #solutions { page-break-before: always; }
                a { color: inherit; text-decoration: none; }
              }
            </style>
          `;

          // HTML del documento de impresión
          const docHTML = `
            <!doctype html>
            <html>
            <head><meta charset="utf-8"><title>Simulacro</title>${styles}</head>
            <body>
              <div id="page-header" style="margin-bottom:12px;">
                <h2 style="margin:0 0 4px 0;">Simulacro — ${oppositionName}</h2>
                <div class="small">${new Date().toLocaleString()}</div>
                <hr style="margin-top:8px;">
              </div>

              <div id="questions">
                ${listHTML}
              </div>

              <div id="solutions">
                ${keyHTML ? `<h2 style="margin:18px 0 8px 0;">Hoja de Respuestas</h2>${keyHTML}` : ''}
              </div>

              <script>
                // Espera a pintar y lanza el diálogo nativo de impresión (en iPad permite “Guardar en PDF”)
                setTimeout(function(){
                  window.focus();
                  window.print();
                  // Cierra la pestaña tras imprimir (algunos navegadores lo respetan)
                  setTimeout(function(){ window.close(); }, 300);
                }, 100);
              <\/script>
            </body>
            </html>
          `;

          w.document.open();
          w.document.write(docHTML);
          w.document.close();
        };
      })();
      break;

    default: break;
  }
}

// =================================================================
// 9) Detección de página suelta (si abres menu.html directamente)
// =================================================================
function detectStandalonePage(){
  if ($('simulacro-questions-list')) return 'simulacro';
  if ($('banco-preguntas-list')) return 'banco';
  if ($('test-options-form')) return 'test_options';
  if ($('opposition-title') && qs('.menu-grid')) return 'menu';
  if ($('app-content') && !qs('.menu-grid')) return 'home';
  return null;
}

// =================================================================
// 10) Arranque (como antes): si no logueado → login; si logueado → HOME
// =================================================================
document.addEventListener('DOMContentLoaded', async ()=>{
  bindLogout();
  await waitAuthReady();

  const main = $('main-container');
  if (main) {
    if (auth.currentUser) {
      await loadContent('home'); // Menú de oposiciones
    } else {
      renderAuthUI(); // Pantalla de login/registro
    }
  } else {
    const page = detectStandalonePage();
    if (page) setupPage(page);
  }
});