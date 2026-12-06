/* ============ CONFIG SUPABASE ============ */
const { url: SUPABASE_URL, publishableKey: SUPABASE_PUBLISHABLE_KEY } = window.omniTradeSupabaseConfig;
const sb = window.omniTradeSupabase;
const FEATURES = Object.freeze({ flowScore: false, marketplace: false, integrations: false });
window.omniTradeFeatures = FEATURES;
const AREA_BY_VIEW = Object.freeze({
    dashboardHome: 'oggi',
    regime: 'oggi',
    'market-analysis': 'mercato',
    volumetrica: 'mercato',
    news: 'mercato',
    builder: 'strategie',
    dashboard: 'strategie',
    portafoglio: 'diario',
    diario: 'diario',
    papertrading: 'diario',
    account: 'account',
    integrations: 'account'
});
const UI_COLORS = Object.freeze({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    text: getComputedStyle(document.documentElement).getPropertyValue('--text').trim(),
    text2: getComputedStyle(document.documentElement).getPropertyValue('--text-2').trim(),
    text3: getComputedStyle(document.documentElement).getPropertyValue('--text-3').trim(),
    up: getComputedStyle(document.documentElement).getPropertyValue('--up').trim(),
    down: getComputedStyle(document.documentElement).getPropertyValue('--down').trim(),
    warn: getComputedStyle(document.documentElement).getPropertyValue('--warn').trim()
});

let chartJsPromise = null;
let marketBarInterval = null;
const compactMarketBarQuery = window.matchMedia('(max-width: 420px)');
function configuraChartJs() {
    Chart.defaults.font.family = getComputedStyle(document.documentElement).getPropertyValue('--font').trim();
    Chart.defaults.color = UI_COLORS.text3;
    Chart.defaults.animation = false;
    Chart.defaults.elements.point.radius = 0;
}

function caricaChartJs() {
    if (typeof Chart !== 'undefined') {
        configuraChartJs();
        return Promise.resolve();
    }
    if (chartJsPromise) return chartJsPromise;
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.6.2/dist/chart.umd.min.js';
    script.integrity = 'sha384-wFIO1nJgUOP2XDesMi2Xqyej8+jLnzOfBrJbdvz7Pp+UI88xOiL08fKFupi2KqR0';
    script.crossOrigin = 'anonymous';
    chartJsPromise = new Promise((resolve, reject) => {
        script.addEventListener('load', () => {
            if (typeof Chart === 'undefined') {
                reject(new Error('Chart.js è stato caricato senza inizializzare la libreria.'));
                return;
            }
            configuraChartJs();
            resolve();
        }, { once: true });
        script.addEventListener('error', () => reject(new Error('Impossibile caricare Chart.js.')), { once: true });
        document.head.appendChild(script);
    }).catch(error => {
        chartJsPromise = null;
        throw error;
    });
    return chartJsPromise;
}

/* ============ PROXY CORS & FETCH HELPER ============ */
// Trasporto centralizzato: niente proxy CORS pubblici, timeout espliciti.
async function fetchConFallback(tipo, params, urlDiretto) {
    const query = new URLSearchParams({ tipo, ...params });
    const edgeUrl = `${SUPABASE_URL}/functions/v1/external-data-rebuild?${query}`;
    const {data:{session}}=await sb.auth.getSession();
    if(!session?.access_token)throw Error('Sessione non disponibile per dati di mercato');
    const attempts = [{ url: edgeUrl, headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + session.access_token } }];
    if (tipo === 'yahoo' && params.ticker) attempts.push({ url: urlDiretto.replace('query1.finance.yahoo.com', 'query2.finance.yahoo.com') });
    let failure = '';
    for (const attempt of attempts) {
        try {
            const response = await fetch(attempt.url, { headers: attempt.headers, cache: 'no-store', signal: AbortSignal.timeout(7000) });
            if (response.ok) return response;
            const detail = response.status === 502 && tipo.endsWith('-calendar')
                ? (await response.json().catch(() => null))?.errore
                : null;
            failure = detail || 'HTTP ' + response.status;
        } catch (error) { console.warn('[Market Data]', tipo, error.message); }
    }
    throw new Error('Fonte non disponibile: ' + tipo + (failure ? ' (' + failure + ')' : ''));
}

/* ============ AUTENTICAZIONE: LOGIN / REGISTRAZIONE REALE ============
   Sostituisce le sessioni anonime con un vero account email+password
   tramite Supabase Auth. Ogni riga di wallet_movimenti/wallet_posizioni/
   diario_trading resta legata al tuo user_id (= auth.uid()) grazie alle
   stesse policy RLS già impostate — nessuna modifica al database serve,
   funzionano identiche sia con utenti anonimi che con account veri.
   Nota: Supabase-js salva la sessione in localStorage del browser, così
   restando loggato anche dopo un refresh o la chiusura della pagina.
   Questo è normale e sicuro su un sito pubblicato (es. GitHub Pages) o
   in un browser reale; nell'anteprima integrata di Claude.ai potrebbe
   invece non persistere tra un ricaricamento e l'altro. */
let modalitaAuth = 'login';

function mostraTabAuth(tab, el) {
    modalitaAuth = tab;
    document.querySelectorAll('.auth-tab-btn').forEach(button => {
        const selected = button === el;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
    });
    const btnText = document.getElementById('authBtnText');
    if (btnText) btnText.innerText = tab === 'login' ? 'Accedi al Workspace' : 'Crea Account';
    const msg = document.getElementById('authMessaggio');
    msg.className = 'auth-msg';
    msg.innerText = '';
    // Mostra/nascondi campo password su registrazione
    const pwWrap = document.getElementById('authPasswordWrap');
    if (pwWrap) pwWrap.style.display = 'block';
    // Aggiorna autocomplete
    const pwInput = document.getElementById('authPassword');
    if (pwInput) pwInput.autocomplete = tab === 'login' ? 'current-password' : 'new-password';
    const levelWrap = document.getElementById('authExperienceWrap');
    if (levelWrap) levelWrap.style.display = tab === 'registrati' ? 'block' : 'none';
}

function togglePasswordVisibility() {
    const input = document.getElementById('authPassword');
    const btn = document.getElementById('togglePwBtn');
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    const visible = input.type === 'text';
    if (btn) {
        const icon = btn.querySelector('[aria-hidden="true"]');
        if (icon) icon.innerHTML = window.omniTradeIcon(visible ? 'eye-off' : 'eye', 16);
        btn.setAttribute('aria-label', visible ? 'Nascondi password' : 'Mostra password');
        btn.setAttribute('aria-pressed', String(visible));
    }
}

function impostaMessaggioAuth(testo, tipo) {
    const msg = document.getElementById('authMessaggio');
    if (!msg) return;
    msg.className = 'auth-msg' + (tipo ? ' ' + tipo : '');
    msg.innerText = testo;
}

function traduciErroreAuth(msg) {
    if (/already registered|already exists/i.test(msg)) return 'Questa email è già registrata: prova ad accedere invece.';
    if (/invalid login credentials/i.test(msg)) return 'Email o password errati.';
    if (/password should be at least/i.test(msg)) return 'La password deve avere almeno 8 caratteri.';
    if (/anonymous sign/i.test(msg)) return 'Sessioni anonime disabilitate — usa Accedi/Registrati con email e password.';
    if (/email not confirmed/i.test(msg)) return 'Devi prima confermare la tua email: controlla la posta (anche lo spam).';
    if (/rate limit/i.test(msg)) return 'Troppi tentativi, riprova tra qualche minuto.';
    return msg;
}

async function eseguiAuth(event) {
    event?.preventDefault();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const btn = document.getElementById('authSubmitBtn');
    if (!email || !password) {
        impostaMessaggioAuth('Inserisci email e password.', 'error');
        return;
    }
    if (password.length < 8) {
        impostaMessaggioAuth('La password deve avere almeno 8 caratteri.', 'error');
        return;
    }
    // Spinner on
    btn.disabled = true;
    btn.classList.add('loading');
    impostaMessaggioAuth('', '');

    try {
        if (modalitaAuth === 'login') {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
            impostaMessaggioAuth('Accesso effettuato.', 'ok');
        } else {
            const experienceLevel = document.getElementById('authExperienceLevel')?.value || 'beginner';
            const { data, error } = await sb.auth.signUp({
                email,
                password,
                options: {
                    data: { experience_level: experienceLevel },
                    emailRedirectTo: new URL(window.location.pathname, window.location.origin).href
                }
            });
            if (error) throw error;
            if (data.session) {
                impostaMessaggioAuth('Account creato con successo.', 'ok');
            } else {
                impostaMessaggioAuth('Registrazione avvenuta! Controlla la tua email per confermare l\'account (anche nello spam).', 'ok');
            }
        }
    } catch (e) {
        impostaMessaggioAuth(traduciErroreAuth(e.message), 'error');
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
}

async function richiediResetPassword() {
    const email = document.getElementById('authEmail').value.trim();
    if (!email) {
        impostaMessaggioAuth('Scrivi la tua email nel campo sopra, poi premi di nuovo "Recupera accesso".', 'error');
        return;
    }
    try {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.href });
        if (error) throw error;
        impostaMessaggioAuth('Email per reimpostare la password inviata! Controlla la posta.', 'ok');
    } catch (e) {
        impostaMessaggioAuth(traduciErroreAuth(e.message), 'error');
    }
}

async function effettuaLogout() {
    await sb.auth.signOut();
    toast('Disconnesso.', 'info');
}

let appGiaAvviata = false;
function gestisciCambioSessione(session) {
    const gate = document.getElementById('authGate');
    if (session && session.user) {
        gate.style.display = 'none';
        document.body.classList.remove('app-hidden');
        const livelloProfilo = session.user.user_metadata?.experience_level;
        const livello = ['beginner', 'intermediate', 'advanced'].includes(livelloProfilo) ? livelloProfilo : 'advanced';
        localStorage.setItem('omnitrade_experience_level', livello);
        const accountEmail = document.getElementById('accountEmail');
        if (accountEmail) accountEmail.textContent = session.user.is_anonymous ? 'Utente anonimo' : (session.user.email || 'Utente');
        const accountLevel = document.getElementById('accountExperienceLevel');
        if (accountLevel) accountLevel.value = livello;
        if (!appGiaAvviata) {
            appGiaAvviata = true;
            avviaApp();
        }
    } else {
        gate.style.display = 'flex';
        document.body.classList.add('app-hidden');
        appGiaAvviata = false;
        // FIX 2: pulizia intervalli al logout per evitare memory leak e chiamate fantasma
        pulisciIntervalli();
    }
}

function pulisciIntervalli() {
    if (typeof orderBookInterval !== 'undefined' && orderBookInterval) { clearInterval(orderBookInterval); orderBookInterval = null; }
    if (typeof newsRefreshInterval !== 'undefined' && newsRefreshInterval) { clearInterval(newsRefreshInterval); newsRefreshInterval = null; }
    if (typeof newsPollingInterval !== 'undefined' && newsPollingInterval) { clearInterval(newsPollingInterval); newsPollingInterval = null; }
}

async function aggiornaAccountCenter() {
    const { data, error } = await sb.auth.getUser();
    if (error) {
        toast(`Impossibile caricare il profilo: ${error.message}`, 'error');
        return;
    }
    const user = data.user;
    if (!user) return;
    const email = document.getElementById('accountEmail');
    if (email) email.textContent = user.email || 'Utente anonimo';
    const level = ['beginner', 'intermediate', 'advanced'].includes(user.user_metadata?.experience_level)
        ? user.user_metadata.experience_level
        : 'advanced';
    localStorage.setItem('omnitrade_experience_level', level);
    const selector = document.getElementById('accountExperienceLevel');
    if (selector) selector.value = level;
    const hint = document.getElementById('accountLevelHint');
    if (hint) hint.textContent = 'Il livello guida i suggerimenti e il focus giornaliero; tutte le funzioni restano disponibili.';
}

async function salvaLivelloEsperienza() {
    const level = document.getElementById('accountExperienceLevel')?.value;
    if (!['beginner', 'intermediate', 'advanced'].includes(level)) {
        toast('Seleziona un livello valido.', 'error');
        return;
    }
    const { error } = await sb.auth.updateUser({ data: { experience_level: level } });
    if (error) {
        toast(`Preferenza non salvata: ${error.message}`, 'error');
        return;
    }
    localStorage.setItem('omnitrade_experience_level', level);
    const activeView = document.querySelector('.view-content.active')?.id.replace('view-', '');
    setWorkspace(workspaceCorrente, activeView || null);
    const hint = document.getElementById('accountLevelHint');
    if (hint) hint.textContent = 'Livello aggiornato: i suggerimenti si adatteranno al profilo. Tutte le funzioni restano disponibili.';
    toast('Livello di esperienza aggiornato.', 'success');
}

async function aggiornaPasswordAccount() {
    const input = document.getElementById('accountNewPassword');
    const password = input?.value || '';
    if (password.length < 8) {
        toast('La nuova password deve contenere almeno 8 caratteri.', 'error');
        return;
    }
    const { error } = await sb.auth.updateUser({ password });
    if (error) {
        toast(`Password non aggiornata: ${error.message}`, 'error');
        return;
    }
    input.value = '';
    toast('Password aggiornata.', 'success');
}

sb.auth.onAuthStateChange((_evento, session) => {
    gestisciCambioSessione(session);
});

/* ============ UTILITY: ESCAPE HTML ============ */
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
}

/* ============ TOAST NOTIFICATIONS ============ */
function toast(messaggio, tipo) {
    tipo = tipo || 'success';
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast ' + tipo;
    el.textContent = messaggio;
    container.appendChild(el);
    setTimeout(() => {
        el.classList.add('fadeout');
        setTimeout(() => el.remove(), 260);
    }, 4200);
}

/* ============ MODAL DIALOG GENERICO ============ */
function apriModale(cfg) {
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const box = document.createElement('div');
    box.className = 'modal-box';
    const campiHtml = (cfg.campi || []).map(c => {
        if (c.tipo === 'select') {
            const opts = c.opzioni.map(o => `<option value="${escapeHtml(o)}" ${o === c.valore ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('');
            return `<div class="form-group"><label for="modale_${escapeHtml(c.id)}">${escapeHtml(c.label)}</label><select id="modale_${escapeHtml(c.id)}">${opts}</select></div>`;
        }
        return `<div class="form-group"><label for="modale_${escapeHtml(c.id)}">${escapeHtml(c.label)}</label><input type="${escapeHtml(c.tipo || 'text')}" id="modale_${escapeHtml(c.id)}" value="${c.valore != null ? escapeHtml(c.valore) : ''}" placeholder="${escapeHtml(c.placeholder || '')}" ${c.step ? 'step="' + escapeHtml(c.step) + '"' : ''}></div>`;
    }).join('');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'modaleTitolo');
    box.innerHTML = `<h3 id="modaleTitolo">${escapeHtml(cfg.titolo)}</h3>${cfg.messaggio ? `<p>${escapeHtml(cfg.messaggio)}</p>` : ''}${campiHtml}<div class="modal-actions"><button type="button" class="btn-sec" id="modaleAnnulla">${escapeHtml(cfg.testoAnnulla || 'Annulla')}</button><button type="button" class="btn-main" id="modaleConferma">${escapeHtml(cfg.testoConferma || 'Conferma')}</button></div>`;
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    const chiudi = () => {
        document.removeEventListener('keydown', handleEscape);
        overlay.remove();
        if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
    box.querySelector('#modaleAnnulla').onclick = chiudi;
    overlay.onclick = (e) => { if (e.target === overlay) chiudi(); };
    const handleEscape = event => {
        if (event.key === 'Escape') {
            chiudi();
            return;
        }
        if (event.key === 'Tab') {
            const focusable = Array.from(box.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        }
    };
    document.addEventListener('keydown', handleEscape);
    box.querySelector('#modaleConferma').onclick = () => {
        const valori = {};
        (cfg.campi || []).forEach(c => { valori[c.id] = document.getElementById('modale_' + c.id).value; });
        document.removeEventListener('keydown', handleEscape);
        chiudi();
        cfg.onConferma(valori);
    };
    box.querySelector('input, select, button')?.focus();
}

/* ============ CONTATORE ANIMATO ============ */
function animaContatore(id, valoreFinale, opts) {
    opts = opts || {};
    const el = document.getElementById(id);
    if (!el) return;
    const prefisso = opts.prefisso || '';
    const suffisso = opts.suffisso || '';
    const decimali = opts.decimali != null ? opts.decimali : 0;
    const durata = 700;
    const t0 = performance.now();
    if (el._rafId) cancelAnimationFrame(el._rafId);
    function step(t) {
        const p = Math.min(1, (t - t0) / durata);
        const eased = 1 - Math.pow(1 - p, 3);
        const valore = valoreFinale * eased;
        el.innerText = prefisso + valore.toLocaleString('en-US', { minimumFractionDigits: decimali, maximumFractionDigits: decimali }) + suffisso;
        if (p < 1) el._rafId = requestAnimationFrame(step);
    }
    el._rafId = requestAnimationFrame(step);
}

/* ============ SFONDO A PARTICELLE ============ */
function initParticles() {
    const canvas = document.getElementById('particleCanvas');
    if (!canvas) return;
    // Se lo schermo è mobile o ridotto, evita particelle per azzerare il carico GPU/CPU
    if (window.innerWidth <= 768) {
        canvas.style.display = 'none';
        return;
    }
    const ctx = canvas.getContext('2d');
    const motionRidotto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w, h, punti;
    function ridimensiona() { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }
    function creaPunti() {
        const n = motionRidotto ? 0 : Math.min(25, Math.floor((w * h) / 45000));
        punti = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25 }));
    }
    ridimensiona(); creaPunti();
    window.addEventListener('resize', () => { ridimensiona(); creaPunti(); });
    let lastTime = 0;
    function disegnaFrame(time) {
        if (!motionRidotto) requestAnimationFrame(disegnaFrame);
        // Limita a ~30 fps per non affaticare GPU/CPU
        if (time - lastTime < 32) return;
        lastTime = time;

        ctx.clearRect(0, 0, w, h);
        punti.forEach(p => { p.x += p.vx; p.y += p.vy; if (p.x < 0 || p.x > w) p.vx *= -1; if (p.y < 0 || p.y > h) p.vy *= -1; });
        ctx.fillStyle = 'rgba(110,155,216,0.4)';
        punti.forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 1.4, 0, Math.PI * 2); ctx.fill(); });
        ctx.strokeStyle = 'rgba(110,155,216,0.06)';
        for (let i = 0; i < punti.length; i++) {
            for (let j = i + 1; j < punti.length; j++) {
                const dx = punti[i].x - punti[j].x, dy = punti[i].y - punti[j].y;
                const dist2 = dx * dx + dy * dy;
                if (dist2 < 10000) { // 100px raggio
                    ctx.beginPath(); ctx.moveTo(punti[i].x, punti[i].y); ctx.lineTo(punti[j].x, punti[j].y); ctx.stroke();
                }
            }
        }
    }
    if (!motionRidotto) requestAnimationFrame(disegnaFrame);
}

/* ============ NAVIGAZIONE SPA ============ */
const WORKSPACE_DEFAULT_VIEW = {
    dashboard: 'dashboardHome',
    macro: 'news',
    analysis: 'market-analysis',
    backtest: 'builder',
    performance: 'portafoglio',
    learning: 'glossario',
    account: 'account'
};
const DATA_SOURCE_DISCLOSURES = Object.freeze({
    yahoo: 'Fonte: Yahoo Finance. Dati richiesti all’apertura/aggiornamento; i grafici VWAP si aggiornano ogni 60 secondi mentre la vista è aperta. Non è un feed streaming: ritardi, copertura e profondità storica variano per ticker e disponibilità del provider.',
    'investing-rss': 'Fonte: RSS Investing.com. Polling ogni 60 secondi mentre Macro & News è aperto; mostra titolo e link, non il testo integrale. Disponibilità, copertura e timestamp dipendono dal feed.',
    binance: 'Fonte: API pubblica Binance. Snapshot ogni 4 secondi su desktop / 8 secondi su mobile all’avvio del polling, solo per coppie crypto quotate su Binance; book limitato e specifico dell’exchange, non è un feed di esecuzione.',
    'portfolio-prices': 'Prezzi indicativi (inserimento e P&L latente): Binance per coppie crypto riconosciute, Yahoo Finance per gli altri ticker; richiesti su azione o quando il portfolio viene ricalcolato, non in streaming. Copertura e ritardi dipendono dal provider.',
    'manual-macro': 'Promemoria macro inseriti manualmente (se configurati). I promemoria ripetono i dati e l’orario salvati; verifica fonte primaria e fuso orario.'
});
const DAILY_FOCUS_ACTIONS = {
    analyze: [
        { title: 'Market Analysis', detail: 'Apri i dati di flusso e il contesto di mercato.', workspace: 'analysis', view: 'market-analysis' },
        { title: 'Macro & News', detail: 'Controlla calendario e notizie disponibili.', workspace: 'macro', view: 'news' },
        { title: 'Market Regime', detail: 'Rivedi le fonti e le variazioni macro.', workspace: 'macro', view: 'regime' }
    ],
    validate: [
        { title: 'Strategy Builder', detail: 'Definisci le regole della tua ipotesi.', workspace: 'backtest', view: 'builder' },
        { title: 'Backtest Lab', detail: 'Valida la strategia sui dati storici disponibili.', workspace: 'backtest', view: 'dashboard' },
        { title: 'Paper Trading', detail: 'Esplora la simulazione, non l’esecuzione reale.', workspace: 'backtest', view: 'papertrading' }
    ],
    improve: [
        { title: 'Portfolio', detail: 'Rivedi saldo e metriche registrate.', workspace: 'performance', view: 'portafoglio' },
        { title: 'Journal & Trader Memory', detail: 'Registra contesto, disciplina e trade.', workspace: 'performance', view: 'diario' },
        { title: 'Daily Debrief', detail: 'Rivedi trade, risultati ed errori del giorno.', workspace: 'performance', view: 'diario' }
    ],
    learn: [
        { title: 'Academy & Glossario', detail: 'Approfondisci concetti, pattern e strategie.', workspace: 'learning', view: 'glossario' },
        { title: 'Market Regime', detail: 'Impara a leggere il contesto macro disponibile.', workspace: 'macro', view: 'regime' },
        { title: 'Strategy Builder', detail: 'Trasforma un’idea in regole verificabili.', workspace: 'backtest', view: 'builder' }
    ]
};
let workspaceCorrente = 'dashboard';

function aggiornaDisclosureFonti() {
    document.querySelectorAll('[data-source-disclosure]').forEach(element => {
        const source = DATA_SOURCE_DISCLOSURES[element.dataset.sourceDisclosure];
        if (source) element.textContent = source;
    });
}

function aggiornaFocusGiornaliero(persist = false) {
    const select = document.getElementById('homeFocusGoal');
    const container = document.getElementById('homeFocusActions');
    if (!select || !container) return;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (persist) {
        localStorage.setItem('omnitrade_focus_date', today);
        localStorage.setItem('omnitrade_focus_goal', select.value);
    } else if (localStorage.getItem('omnitrade_focus_date') === today) {
        const savedGoal = localStorage.getItem('omnitrade_focus_goal');
        if (Object.prototype.hasOwnProperty.call(DAILY_FOCUS_ACTIONS, savedGoal)) select.value = savedGoal;
    } else {
        select.value = 'analyze';
    }

    const actions = DAILY_FOCUS_ACTIONS[select.value] || DAILY_FOCUS_ACTIONS.analyze;
    container.innerHTML = actions.map(action => `
        <button class="home-action" type="button" onclick="apriWorkspace('${action.workspace}','${action.view}')">
            <strong>${escapeHtml(action.title)}</strong>${escapeHtml(action.detail)}
        </button>`).join('');
    const level = localStorage.getItem('omnitrade_experience_level') || 'advanced';
    const nextSteps = document.getElementById('homeNextSteps');
    if (nextSteps) nextSteps.hidden = level !== 'beginner';
    const hints = {
        beginner: 'Suggerimento: procedi per piccoli passi e verifica sempre le fonti. Tutte le funzioni restano disponibili.',
        intermediate: 'Suggerimento: registra le ipotesi e confrontale con i dati. Tutte le funzioni restano disponibili.',
        advanced: 'Suggerimento: controlla copertura, costi e limiti del campione. Tutte le funzioni restano disponibili.'
    };
    const hint = document.getElementById('homeFocusProfileHint');
    if (hint) hint.textContent = hints[level] || hints.advanced;
}

function aggiornaTitoloOggi() {
    const heading = document.getElementById('todayHeading');
    if (!heading) return;
    const date = new Intl.DateTimeFormat('it-IT', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'Europe/Rome'
    }).format(new Date());
    heading.textContent = `Oggi ${date}`;
}

function aggiornaNavigazioneWorkspace(workspaceId) {
    workspaceCorrente = workspaceId;
    localStorage.setItem('omnitrade_workspace', workspaceId);
    document.querySelectorAll('.workspace-tab').forEach(button => {
        const selected = button.dataset.workspace === workspaceId;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    document.querySelectorAll('.menu-item[data-workspaces]').forEach(item => {
        const inWorkspace = item.dataset.workspaces.split(/\s+/).includes(workspaceId);
        item.hidden = !inWorkspace;
    });
}

function setWorkspace(workspaceId, requestedView = null) {
    if (!Object.prototype.hasOwnProperty.call(WORKSPACE_DEFAULT_VIEW, workspaceId)) return;
    aggiornaNavigazioneWorkspace(workspaceId);
    const defaultView = requestedView || WORKSPACE_DEFAULT_VIEW[workspaceId];
    const defaultItem = Array.from(document.querySelectorAll('.menu-item')).find(item =>
        !item.hidden && item.getAttribute('onclick')?.includes(`switchView('${defaultView}'`)
    );
    if (defaultItem) switchView(defaultView, defaultItem);
}

function apriWorkspace(workspaceId, viewId) {
    setWorkspace(workspaceId, viewId);
}

function apriSessionAnalysis(element = null) {
    const sessionMenuItem = element || Array.from(document.querySelectorAll('.menu-item[data-workspaces]'))
        .find(item => item.dataset.workspaces.split(/\s+/).includes('backtest') && item.textContent.includes('Session Analysis'));
    if (sessionMenuItem) switchView('dashboard', sessionMenuItem);
    else setWorkspace('backtest', 'dashboard');
    aggiornaStepperStrategie('results');
    window.setTimeout(() => {
        const target = document.getElementById('sessionAnalysisResults') || document.getElementById('outputConsole');
        target?.scrollIntoView({ block: 'start' });
    }, 150);
}

function aggiornaStepperStrategie(passo) {
    if (!['rules', 'test', 'results'].includes(passo)) return;
    document.querySelectorAll('[data-strategy-step]').forEach(button => {
        if (button.dataset.strategyStep === passo) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
    });
}

function apriPassoStrategia(passo) {
    switch (passo) {
        case 'rules':
            apriWorkspace('backtest', 'builder');
            break;
        case 'test':
            apriWorkspace('backtest', 'dashboard');
            break;
        case 'results':
            apriSessionAnalysis();
            break;
    }
}

function applicaFeatureFlags() {
    const targets = {
        flowScore: ['flowScorePanel'],
        marketplace: ['navMarketplace', 'view-marketplace', 'marketplaceShareOption'],
        integrations: ['navIntegrations', 'view-integrations']
    };
    Object.entries(targets).forEach(([feature, ids]) => {
        ids.forEach(id => {
            const element = document.getElementById(id);
            if (element) element.hidden = !FEATURES[feature];
        });
    });
}

function switchView(viewId, element) {
    if ((viewId === 'marketplace' && !FEATURES.marketplace)
        || (viewId === 'integrations' && !FEATURES.integrations)) return;
    const view = document.getElementById('view-' + viewId);
    if (!view) return;
    if (!element) {
        element = Array.from(document.querySelectorAll('.menu-item')).find(item =>
            !item.hidden && item.getAttribute('onclick')?.includes(`switchView('${viewId}'`)
        );
    }
    if (element?.dataset.workspaces) {
        const workspace = element.dataset.workspaces.split(/\s+/).find(id => id === workspaceCorrente)
            || element.dataset.workspaces.split(/\s+/)[0];
        if (workspace !== workspaceCorrente) {
            aggiornaNavigazioneWorkspace(workspace);
        }
    }
    // Sospende intervalli pesanti se si esce dalla rispettiva pagina
    if (viewId !== 'volumetrica' && typeof orderBookInterval !== 'undefined' && orderBookInterval) {
        clearInterval(orderBookInterval);
        orderBookInterval = null;
    }
    if (viewId !== 'news' && typeof newsRefreshInterval !== 'undefined' && newsRefreshInterval) {
        clearInterval(newsRefreshInterval);
        newsRefreshInterval = null;
    }
    if (viewId !== 'dashboard' && vwapRealtimeInterval) {
        clearInterval(vwapRealtimeInterval);
        vwapRealtimeInterval = null;
    }

    document.querySelectorAll('.view-content').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.menu-item').forEach(item => {
        const active = item === element;
        item.classList.toggle('active', active);
        if (active) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });
    const activeArea = AREA_BY_VIEW[viewId];
    if (activeArea) {
        document.querySelectorAll('[data-area]').forEach(item => {
            const active = item.dataset.area === activeArea;
            item.classList.toggle('active', active);
            if (active) item.setAttribute('aria-current', 'page');
            else item.removeAttribute('aria-current');
        });
    }
    view.classList.add('active');
    if (viewId === 'builder') aggiornaStepperStrategie('rules');
    if (viewId === 'dashboard') aggiornaStepperStrategie('test');
    if (viewId === 'diario') schedaDiarioCorrente = 'journal';
    if (viewId === 'portafoglio') schedaDiarioCorrente = 'positions';
    if (viewId === 'portafoglio' || viewId === 'diario') aggiornaSchedeDiario();
    if (viewId === 'diario') { inizializzaModuloDiario(); caricaDiario(); }
    if (viewId === 'regime') calcolaMarketRegime();
    if (viewId === 'builder') inizializzaBuilderView();
    if (viewId === 'papertrading') aggiornaPrezziPaper();
    if (viewId === 'marketplace') caricaMarketplaceEEncyclopedia();
    if (viewId === 'glossario') caricaGlossario();
    if (viewId === 'glossario') renderStrategieAcademy();
    if (viewId === 'portafoglio') ricalcolaPortafoglio();
    if (viewId === 'dashboard') avviaMonitorVWAP();
    if (viewId === 'volumetrica') caricaVolumetrica();
    if (viewId === 'news') { caricaNewsECalendario(); controllaStatoPushNotifiche(); }
    if (viewId === 'account') aggiornaAccountCenter();
    if (viewId === 'dashboardHome') {
        aggiornaFocusGiornaliero();
        Promise.allSettled([ricalcolaPortafoglio(), calcolaMarketRegime(true)])
            .then(() => generaBriefingGiornaliero());
    }
    if (viewId === 'market-analysis') {
        calcolaMarketRegime(true);
        if (FEATURES.flowScore) aggiornaFlowScore({ refreshOrderBook: true });
    }
    if (window.innerWidth <= 768) toggleSidebar(false);
}

/* ============ MENU MOBILE (HAMBURGER) ============ */
function toggleSidebar(forza) {
    const sidebar = document.getElementById('sidebarEl');
    const overlay = document.getElementById('sidebarOverlay');
    const apri = forza !== undefined ? forza : !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', apri);
    overlay.classList.toggle('open', apri);
}

const GLOSSARIO_FALLBACK = [
    {
        termine: "FVG (Fair Value Gap)",
        categoria: "Smart Money & Price Action",
        definizione: "Sbilanciamento di liquidità (Imbalance) creato da una candela estesa a forte volatilità in cui l'ombra della candela precedente e successiva non si sovrappongono. Rappresenta un'area di inefficienza che il mercato tende a riempire.",
        formula: "Gap Bullish = Low(Bar n+2) - High(Bar n) > 0 | Gap Bearish = Low(Bar n) - High(Bar n+2) > 0",
        configBacktest: { ticker: "BTC-USD", tf: "15m", soglia: 1.0, rr: 2.0, sessione: "LONDON" }
    },
    {
        termine: "Liquidity Sweep",
        categoria: "Smart Money & Price Action",
        definizione: "Presa rapida della liquidità (stop hunt) sopra massimi o sotto minimi chiave precedenti (Buy/Sell Side Liquidity), seguita da un repentino rifiuto del prezzo e assorbimento volumetrico.",
        formula: "Sweep = High > KeyHigh AND Close < KeyHigh (con picco Volume Tick)",
        configBacktest: { ticker: "BTC-USD", tf: "15m", soglia: 1.5, rr: 2.5, sessione: "NEW_YORK" }
    },
    {
        termine: "Order Block",
        categoria: "Smart Money & Price Action",
        definizione: "Ultima candela contraria prima di un movimento impulsivo che rompe la struttura. Identifica l'area esatta di accumulazione o distribuzione istituzionale.",
        formula: "OB Bullish = Ultima candela Bearish prima di un BOS rialzista",
        configBacktest: { ticker: "ETH-USD", tf: "1h", soglia: 1.5, rr: 2.0, sessione: "LONDON" }
    },
    {
        termine: "BOS (Break of Structure)",
        categoria: "Struttura di Mercato",
        definizione: "Rottura decisa e chiusura del prezzo oltre l'ultimo Swing High o Swing Low rilevante, che conferma la continuazione del trend dominante in corso.",
        formula: "BOS Bullish = Close > SwingHighPrecedente (Trend Following)",
        configBacktest: { ticker: "^GSPC", tf: "1h", soglia: 1.0, rr: 2.0, sessione: "NEW_YORK" }
    },
    {
        termine: "MSS (Market Structure Shift)",
        categoria: "Struttura di Mercato",
        definizione: "Prima inversione strutturale significativa: rottura dell'ultimo minimo/massimo che ha generato il massimo/minimo assoluto, indicando un cambio di controllo tra acquirenti e venditori.",
        formula: "MSS Bearish = Close < SwingLow in un trend primario rialzista",
        configBacktest: { ticker: "BTC-USD", tf: "15m", soglia: 2.0, rr: 2.5, sessione: "LONDON_NY_OVERLAP" }
    },
    {
        termine: "VCP (Volatility Contraction Pattern)",
        categoria: "Pattern Volumetrici",
        definizione: "Pattern di Minervini che mostra una progressiva riduzione della volatilità e del volume su contrazioni successive prima di un breakout istituzionale.",
        formula: "Ampiezza Contrazione T1 > T2 > T3 AND Volume T3 < Volume Medio 20gg",
        configBacktest: { ticker: "^GSPC", tf: "1d", soglia: 1.0, rr: 3.0, sessione: "NEW_YORK" }
    },
    {
        termine: "CANSLIM",
        categoria: "Fattori Fondamentali & Momentum",
        definizione: "Metodologia di William O'Neil per selezionare asset leader con forti utili correnti (C), crescita annuale (A), nuovi massimi/prodotti (N), flottante ridotto (S), leadership settoriale (L), supporto istituzionale (I) e direzione di mercato favorevole (M).",
        formula: "Score = EPS_Growth(Q) > 25% AND RS_Rating > 80 AND Market = Risk-On",
        configBacktest: { ticker: "^GSPC", tf: "1d", soglia: 0.5, rr: 2.5, sessione: "NEW_YORK" }
    },
    {
        termine: "Profit Factor",
        categoria: "Metriche & Statistica",
        definizione: "Rapporto tra il totale dei profitti lordi e il totale delle perdite lorde. È una misura diretta dell'efficienza quantitativa del sistema (> 1.5 indica un ottimo edge).",
        formula: "Profit Factor = Somma Vincite (€) / Somma Perdite (€) [Assoluto]",
        configBacktest: { ticker: "BTC-USD", tf: "1h", soglia: 1.5, rr: 2.0, sessione: "ALL" }
    },
    {
        termine: "Win Rate",
        categoria: "Metriche & Statistica",
        definizione: "Percentuale di operazioni chiuse in profitto sul totale delle operazioni eseguite nel periodo di backtest o trading reale.",
        formula: "Win Rate (%) = (Trade Vincenti / Trade Totali) * 100",
        configBacktest: { ticker: "ETH-USD", tf: "1h", soglia: 1.0, rr: 1.5, sessione: "ALL" }
    },
    {
        termine: "Drawdown",
        categoria: "Gestione del Rischio",
        definizione: "Flessione percentuale dal picco di equity più alto fino al punto di minimo successivo prima che venga raggiunto un nuovo massimo (misura il dolore psicologico e la tenuta del capitale).",
        formula: "Drawdown (%) = ((EquityPeak - EquityTrough) / EquityPeak) * 100",
        configBacktest: { ticker: "BTC-USD", tf: "1h", soglia: 2.0, rr: 1.5, sessione: "ALL" }
    },
    {
        termine: "Expectancy",
        categoria: "Metriche & Statistica",
        definizione: "Il valore atteso medio guadagnato (o perso) per ogni unità di rischio (R) investita su ogni singola operazione nel lungo termine.",
        formula: "Expectancy (R) = (WinRate * AvgWin) - (LossRate * AvgLoss)",
        configBacktest: { ticker: "BTC-USD", tf: "1h", soglia: 1.5, rr: 2.0, sessione: "LONDON" }
    },
    {
        termine: "Sharpe Ratio",
        categoria: "Metriche & Statistica",
        definizione: "Rapporto che misura il rendimento in eccesso rispetto al tasso privo di rischio per unità di volatilità totale dell'equity curve.",
        formula: "Sharpe = (Rendimento Medio - Risk Free Rate) / Deviazione Standard Rendimenti",
        configBacktest: { ticker: "^GSPC", tf: "1d", soglia: 0.5, rr: 2.0, sessione: "NEW_YORK" }
    },
    {
        termine: "Risk Reward",
        categoria: "Gestione del Rischio",
        definizione: "Rapporto tra il profitto potenziale (Take Profit) e la perdita massima pianificata (Stop Loss) impostati prima di aprire la posizione.",
        formula: "R/R = |Take Profit - Entry Price| / |Entry Price - Stop Loss|",
        configBacktest: { ticker: "ETH-USD", tf: "1h", soglia: 1.5, rr: 2.5, sessione: "ALL" }
    },
    {
        termine: "Risk of Ruin",
        categoria: "Gestione del Rischio",
        definizione: "La probabilità statistica di azzerare o intaccare irrimediabilmente il capitale operativo in base al win rate, al payoff ratio e al rischio per trade.",
        formula: "RoR (%) = ((1 - Edge) / (1 + Edge)) ^ (Capitale / RischioPerTrade)",
        configBacktest: { ticker: "BTC-USD", tf: "1h", soglia: 2.0, rr: 2.0, sessione: "ALL" }
    },
    {
        termine: "Session Filter",
        categoria: "Session Engine & Microstruttura",
        definizione: "Filtro temporale che vincola l'apertura dei trade esclusivamente durante le finestre di massima liquidità istituzionale (es. Londra o New York), evitando le fasi di rumore a basso volume.",
        formula: "Trade permesso nella sovrapposizione delle sessioni Londra e New York; i fusi e l'ora legale vengono calcolati automaticamente.",
        configBacktest: { ticker: "BTC-USD", tf: "15m", soglia: 1.5, rr: 2.0, sessione: "LONDON_NY_OVERLAP" }
    }
];

let ultimaAnalisi = null;

/* ============ DASHBOARD: ANALISI / BACKTEST / SALVATAGGIO ============ */
function leggiParametri() {
    const tickerRaw = document.getElementById('ticker').value.trim().toUpperCase();
    const tf = document.getElementById('timeframe').value.trim().toLowerCase();
    const soglia = parseFloat(document.getElementById('soglia').value);
    const rr = parseFloat(document.getElementById('rr').value);
    const sessione = document.getElementById('sessionFilter') ? document.getElementById('sessionFilter').value : 'ALL';
    const commissione = document.getElementById('costiOperativi') ? parseFloat(document.getElementById('costiOperativi').value) : 0.05;
    const sessionePersonalizzata = {
        start: document.getElementById('customSessionStart')?.value || '',
        end: document.getElementById('customSessionEnd')?.value || '',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    };
    const rischioPerTrade = parseFloat(document.getElementById('backtestRiskPerTrade')?.value || '1');
    const orizzonteMonteCarlo = parseInt(document.getElementById('backtestHorizon')?.value || '250', 10);
    return {
        ticker: tickerRaw,
        tf,
        soglia: isNaN(soglia) ? 0 : soglia,
        rr: isNaN(rr) ? 1 : rr,
        sessione,
        commissione: isNaN(commissione) ? 0 : commissione,
        sessionePersonalizzata,
        rischioPerTrade,
        orizzonteMonteCarlo
    };
}

function toggleCustomBacktestSession() {
    const fields = document.getElementById('customSessionFields');
    if (fields) fields.hidden = document.getElementById('sessionFilter')?.value !== 'CUSTOM';
}

function rangePerTimeframe(tf) {
    const mappa = { "1m":"1d","2m":"5d","5m":"5d","15m":"5d","30m":"1mo","60m":"3mo","1h":"3mo","90m":"1mo","1d":"6mo","5d":"1y","1wk":"2y","1mo":"5y","3mo":"5y" };
    return mappa[tf] || "1mo";
}

// Quote normalizzate. Il timestamp del trade non è l'ora del download.
const marketQuoteCache = new Map();
const marketQuotePending = new Map();
const cryptoSpotProducts = new Set(['BTC-USD', 'ETH-USD', 'XRP-USD', 'SOL-USD', 'ADA-USD', 'DOGE-USD', 'LTC-USD']);

function spreadValido(bid, ask) {
    return Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid;
}

function normalizzaQuota({
    price, quotedAt, source, currency, kind, bid, ask, fetchedAt, symbol, instrumentType, declaredDelayMinutes, marketState, priceBasis
}, now = Date.now()) {
    price = Number(price);
    quotedAt = Number(quotedAt);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(quotedAt) || quotedAt <= 0 || quotedAt > now + 5000) {
        throw new Error('Prezzo o timestamp non valido');
    }
    const ageMs = Math.max(0, now - quotedAt);
    const freshness = kind === 'spot' ? (ageMs <= 60000 ? 'fresh' : 'stale') : (ageMs <= 900000 ? 'indicative' : 'stale');
    const delay = Number.isFinite(declaredDelayMinutes) && declaredDelayMinutes >= 0 ? declaredDelayMinutes : null;
    const dataStatus = freshness === 'stale' ? 'STALE'
        : marketState === 'CLOSED' ? 'MARKET_CLOSED'
            : delay > 0 ? 'DELAYED' : kind === 'spot' ? 'SNAPSHOT' : 'INDICATIVE';
    const quote = {
        price, quotedAt, source, currency, kind, freshness, dataStatus, symbol, instrumentType,
        marketState, priceBasis, declaredDelayMinutes: delay,
        fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : now
    };
    if (kind === 'spot' && spreadValido(Number(bid), Number(ask))) {
        quote.bid = Number(bid);
        quote.ask = Number(ask);
    }
    return quote;
}

function quotaYahoo(json) {
    const result = json?.chart?.result?.[0];
    if (!result) throw new Error('Ticker non disponibile');
    const meta = result.meta || {};
    // Le candele giornaliere non sono quotazioni eseguibili.
    return normalizzaQuota({ price: meta.regularMarketPrice, quotedAt: Number(meta.regularMarketTime) * 1000,
        source: 'Yahoo Finance', currency: meta.currency || 'N/D', kind: 'indicative',
        symbol: meta.symbol, instrumentType: meta.instrumentType, marketState: meta.marketState,
        declaredDelayMinutes: meta.exchangeDataDelayedBy });
}

function quotaCoinbase(json, ticker) {
    return normalizzaQuota({ price: json?.price, quotedAt: Date.parse(json?.time), source: 'Coinbase Exchange',
        currency: 'USD', kind: 'spot', symbol: ticker, instrumentType: 'spot', priceBasis: json?.priceBasis, bid: json?.bid, ask: json?.ask });
}

async function caricaQuotaMercato(ticker) {
    if (cryptoSpotProducts.has(ticker)) {
        try {
            const response = await fetchConFallback('coinbase-quote',{ticker},'');
            if (!response.ok) throw new Error('Coinbase HTTP ' + response.status);
            const quote = quotaCoinbase(await response.json(), ticker);
            if (quote.freshness === 'fresh') return quote;
        } catch (error) { console.warn('[Coinbase]', error.message); }
    }
    return quotaYahoo(await fetchYahooChart(ticker, '1d', '5d'));
}

async function ottieniQuotaMercato(ticker) {
    ticker = String(ticker).trim().toUpperCase();
    if (!ticker || ticker.length > 40) throw new Error('Ticker non valido');
    const cached = marketQuoteCache.get(ticker);
    if (cached && Date.now() - cached.fetchedAt < 10000) return normalizzaQuota(cached);
    if (marketQuotePending.has(ticker)) return marketQuotePending.get(ticker);
    const pending = caricaQuotaMercato(ticker).then(quote => {
        if (marketQuoteCache.size >= 200) marketQuoteCache.delete(marketQuoteCache.keys().next().value);
        marketQuoteCache.set(ticker, quote);
        return quote;
    }).finally(() => marketQuotePending.delete(ticker));
    marketQuotePending.set(ticker, pending);
    return pending;
}

async function ottieniUltimoPrezzo(ticker) {
    const quote = await ottieniQuotaMercato(ticker);
    if (quote.freshness === 'stale') throw new Error('Quotazione non recente');
    return quote.price;
}

function quotaUtilizzabilePaper(quote, now = Date.now()) {
    return quote.kind === 'spot' && quote.currency === 'USD' && spreadValido(quote.bid, quote.ask) &&
        quote.quotedAt <= now + 5000 && now - quote.quotedAt <= 60000;
}

let vwapRealtimeInterval = null;
let vwapRequestSequence = 0;
let vwapListenersAttached = false;
let vwapSeriesCache = null;
let vwapCurrentSeries = null;
let vwapBacktestConfigKey = null;
const vwapChartInstances = {};

function chiaveGiornoSessione(timestamp, timezone) {
    const date = new Date(timestamp * 1000);
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(date);
        const campi = Object.fromEntries(parts.map(part => [part.type, part.value]));
        return `${campi.year}-${campi.month}-${campi.day}`;
    } catch (_) {
        return date.toISOString().slice(0, 10);
    }
}

function formattaOraMercato(timestamp, timezone) {
    try {
        return new Intl.DateTimeFormat('it-IT', {
            timeZone: timezone, dateStyle: 'short', timeStyle: 'medium'
        }).format(new Date(timestamp * 1000));
    } catch (_) {
        return new Date(timestamp * 1000).toLocaleString('it-IT');
    }
}

function aggiungiVWAPDiSessione(candles, timezone, timeframe) {
    let giornoCorrente = null;
    let sommaPrezzoVolume = 0;
    let sommaVolume = 0;
    const vwapSuInteroRange = ['5d', '1wk', '1mo', '3mo'].includes(timeframe);
    return candles.map(candle => {
        const giorno = chiaveGiornoSessione(candle.time, timezone);
        const ancora = vwapSuInteroRange ? 'range' : giorno;
        if (ancora !== giornoCorrente) {
            giornoCorrente = ancora;
            sommaPrezzoVolume = 0;
            sommaVolume = 0;
        }
        if (candle.volume > 0) {
            sommaPrezzoVolume += ((candle.high + candle.low + candle.close) / 3) * candle.volume;
            sommaVolume += candle.volume;
        }
        return { ...candle, session: giorno, vwap: sommaVolume > 0 ? sommaPrezzoVolume / sommaVolume : null };
    });
}

const historicalChartCache = new Map();
const historicalChartPending = new Map();

async function fetchYahooChart(ticker, interval, range, { force = false } = {}) {
    const key = JSON.stringify(['Yahoo Finance', ticker, interval, range]);
    const old = historicalChartCache.get(key);
    if (!force && old && Date.now() - old.receivedAt < 10000) return old.data;
    const underway = historicalChartPending.get(key);
    if (underway) return underway;

    const pending = requestYahooChart(ticker, interval, range).then(data => {
        if (data?.chart?.result?.length) {
            if (historicalChartCache.size >= 48) historicalChartCache.delete(historicalChartCache.keys().next().value);
            historicalChartCache.set(key, { receivedAt: Date.now(), data });
        }
        return data;
    }).finally(() => historicalChartPending.delete(key));
    historicalChartPending.set(key, pending);
    return pending;
}

function yahooMarketSymbol(ticker) {
    const symbol = String(ticker).trim().toUpperCase();
    if (['GOLD-USD', 'XAUUSD', 'XAU/USD', 'XAU-USD'].includes(symbol)) {
        throw new Error('Oro spot non disponibile su questa fonte. Se intendi il future COMEX, scegli GC=F. Per l’ETF scegli GLD.');
    }
    if (!/^[A-Z0-9.^=-]{1,40}$/.test(symbol)) throw new Error('Inserisci un simbolo Yahoo Finance valido.');
    return symbol;
}

function verifyYahooChart(body, symbol, interval) {
    const result = body?.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta || meta.symbol?.toUpperCase() !== symbol) {
        throw new Error('Simbolo restituito da Yahoo diverso da ' + symbol + ' o non verificabile.');
    }
    const canonical = value => value === '60m' ? '1h' : value;
    if (canonical(meta.dataGranularity) !== canonical(interval)) {
        throw new Error('Timeframe restituito da Yahoo diverso da ' + interval + ' o non verificabile.');
    }
    return body;
}

async function requestYahooChart(ticker, interval, range) {
    ticker = yahooMarketSymbol(ticker);
    const params = new URLSearchParams({ tipo: 'yahoo', ticker, interval, range });
    const edgeUrl = `${SUPABASE_URL}/functions/v1/external-data-rebuild?${params}`;
    let erroreEdge;
    try {
        const {data:{session}}=await sb.auth.getSession();
        if(!session?.access_token)throw Error('Sessione non disponibile');
        const response = await fetch(edgeUrl, {
            signal: AbortSignal.timeout(7000),
            cache: 'no-store',
            headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}` }
        });
        if (!response.ok) throw new Error(`Edge Function HTTP ${response.status}`);
        return verifyYahooChart(await response.json(), ticker, interval);
    } catch (error) {
        erroreEdge = error;
    }

    const directUrl = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
    try {
        const response = await fetch(directUrl, { mode: 'cors', cache: 'no-store', signal: AbortSignal.timeout(7000) });
        if (!response.ok) throw new Error(`Yahoo Finance HTTP ${response.status}`);
        return verifyYahooChart(await response.json(), ticker, interval);
    } catch (erroreDiretto) {
        console.warn('[Yahoo Finance] Recupero storico fallito:', erroreEdge?.message, erroreDiretto.message);
        throw new Error('Storico ' + ticker + ' (' + interval + ') non disponibile. external-data-rebuild: ' + erroreEdge.message + '. Yahoo diretto: ' + erroreDiretto.message + '.');
    }
}

function normalizzaCandeleStoriche(timestamps, quote, now=Date.now()) {
    const byTime=new Map();
    let discarded=0;
    for(let i=0;i<timestamps.length;i++){
        const time=timestamps[i],open=quote.open?.[i],high=quote.high?.[i],low=quote.low?.[i],close=quote.close?.[i],volume=quote.volume?.[i];
        if(!Number.isInteger(time)||time<=0||time*1000>now||![open,high,low,close].every(v=>Number.isFinite(v)&&v>0)||high<Math.max(open,close,low)||low>Math.min(open,close)||!(volume==null||Number.isFinite(volume)&&volume>=0)||byTime.has(time)){discarded++;continue;}
        byTime.set(time,{time,open,high,low,close,volume:volume??0,hasVolume:volume!=null});
    }
    return {candles:[...byTime.values()].sort((a,b)=>a.time-b.time),discarded};
}

function historicalInterval(tf) {
    const native = ['1m', '2m', '5m', '15m', '30m', '60m', '1h', '90m', '1d', '5d', '1wk', '1mo', '3mo'];
    if (native.includes(tf)) return { interval: tf, sourceSeconds: 0 };
    const seconds = intervalloBacktestSecondi(tf);
    if (!seconds) throw new Error('Timeframe non supportato. Usa minuti o ore, da 1m a 4h, oppure un intervallo standard.');
    const sourceMinutes = [60, 30, 15, 5, 2, 1].find(minutes => minutes * 60 < seconds && seconds % (minutes * 60) === 0);
    return { interval: sourceMinutes === 60 ? '1h' : sourceMinutes + 'm', sourceSeconds: sourceMinutes * 60 };
}

function aggregateCryptoCandles(candles, sourceSeconds, targetSeconds, observedThrough) {
    const expected = targetSeconds / sourceSeconds;
    const groups = new Map();
    for (const candle of candles) {
        const midnight = Math.floor(candle.time / 86400) * 86400;
        const start = midnight + Math.floor((candle.time - midnight) / targetSeconds) * targetSeconds;
        if (start + targetSeconds > Math.min(observedThrough, midnight + 86400)) continue;
        const rows = groups.get(start) || [];
        rows.push(candle);
        groups.set(start, rows);
    }
    const result = [];
    for (const [time, rows] of groups) {
        if (rows.length !== expected || !rows.every((row, i) => row.time === time + i * sourceSeconds && row.hasVolume)) continue;
        result.push({
            time, open: rows[0].open, close: rows.at(-1).close,
            high: Math.max(...rows.map(row => row.high)),
            low: Math.min(...rows.map(row => row.low)),
            volume: rows.reduce((sum, row) => sum + row.volume, 0)
        });
    }
    return result;
}

async function ottieniSerieMercato(ticker, tf, { force = false } = {}) {
    ticker = yahooMarketSymbol(ticker);
    tf = String(tf).trim().toLowerCase();
    const { interval, sourceSeconds } = historicalInterval(tf);
    const range = rangePerTimeframe(interval);
    const cacheKey = `Yahoo Finance|${ticker}|${tf}|${range}`;
    if (!force && vwapSeriesCache && vwapSeriesCache.key === cacheKey && Date.now() - vwapSeriesCache.fetchedAt < 45000) {
        return vwapSeriesCache.data;
    }

    const json = await fetchYahooChart(ticker, interval, range, { force });
    const result = json?.chart?.result?.[0];
    if (!result) throw new Error(json?.chart?.error?.description || 'Ticker o timeframe non disponibile su Yahoo Finance.');

    const quote = result.indicators?.quote?.[0];
    if (!quote || !Array.isArray(result.timestamp)) throw new Error('La fonte non ha restituito candele OHLCV valide.');
    const timezone = result.meta?.exchangeTimezoneName || 'UTC';
    const normalized = normalizzaCandeleStoriche(result.timestamp, quote);
    let { candles } = normalized;
    const { discarded } = normalized;
    const receivedAt = Date.now();
    const observedThrough = Number.isFinite(result.meta?.regularMarketTime) ? result.meta.regularMarketTime : null;
    if (sourceSeconds) {
        if (result.meta?.instrumentType !== 'CRYPTOCURRENCY') {
            throw new Error('Aggregazione intraday personalizzata disponibile solo per criptovalute 24/7. Scegli un intervallo nativo per gli altri asset.');
        }
        const cutoff = Math.min(receivedAt / 1000, Math.max(observedThrough || 0, candles.at(-1)?.time || 0));
        candles = aggregateCryptoCandles(candles, sourceSeconds, intervalloBacktestSecondi(tf), cutoff);
        if (!candles.length) throw new Error('Granularità, volumi o copertura insufficienti per costruire candele complete a ' + tf + '.');
    }
    if (!candles.length) throw new Error('Yahoo Finance non ha restituito candele valide per questo ticker e timeframe.');

    const ritardoDichiarato = result.meta?.exchangeDataDelayedBy;
    const data = {
        ticker,
        timeframe: tf,
        candles: aggiungiVWAPDiSessione(candles, sourceSeconds ? 'UTC' : timezone, tf),
        meta: {
            timezone: sourceSeconds ? 'UTC' : timezone,
            discarded,
            sourceInterval: sourceSeconds ? interval : null,
            observedThrough,
            currency: result.meta?.currency || '',
            exchange: result.meta?.exchangeName || result.meta?.fullExchangeName || '',
            delaySeconds: ritardoDichiarato != null && Number.isFinite(Number(ritardoDichiarato))
                ? Number(ritardoDichiarato) : null
        },
        fetchedAt: receivedAt
    };
    vwapSeriesCache = { key: cacheKey, fetchedAt: data.fetchedAt, data };
    return data;
}

function formattaNumeroMercato(value, options = {}) {
    return Number(value).toLocaleString('it-IT', { maximumFractionDigits: 2, ...options });
}

const vwapChartUpdates = new Map();

function renderVwapChart(id, type, labels, datasets, yTickFormatter) {
    const canvas = document.getElementById(id);
    if (!canvas) return;
    const update = Symbol();
    vwapChartUpdates.set(id, update);
    if (typeof Chart === 'undefined') {
        caricaChartJs()
            .then(() => {
                if (canvas.isConnected && vwapChartUpdates.get(id) === update) {
                    renderVwapChart(id, type, labels, datasets, yTickFormatter);
                }
            })
            .catch(error => {
                if (vwapChartUpdates.get(id) !== update) return;
                console.error('[Grafici VWAP] Caricamento Chart.js fallito:', error);
                const status = document.getElementById('vwapDataStatus');
                if (status) status.textContent += ` · Grafico non disponibile: ${error.message}`;
            });
        return;
    }
    const options = {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
            legend: { position: 'top', align: 'start', labels: { color: UI_COLORS.text3 } },
            tooltip: {
                callbacks: {
                    label: context => `${context.dataset.label}: ${context.parsed.y == null ? 'N/D' : formattaNumeroMercato(context.parsed.y)}`
                }
            }
        },
        scales: {
            x: { ticks: { color: UI_COLORS.text3, maxTicksLimit: 6, maxRotation: 0 }, grid: { color: 'rgba(163,173,187,0.12)' } },
            y: {
                ticks: { color: UI_COLORS.text3, callback: yTickFormatter || (value => formattaNumeroMercato(value)) },
                grid: { color: 'rgba(163,173,187,0.12)' }
            }
        }
    };
    if (vwapChartInstances[id]) {
        vwapChartInstances[id].data = { labels, datasets };
        vwapChartInstances[id].update('none');
        return;
    }
    vwapChartInstances[id] = new Chart(canvas.getContext('2d'), { type, data: { labels, datasets }, options });
}

function chiaveConfigurazioneBacktest() {
    const { ticker, tf, soglia, rr, sessione, commissione } = leggiParametri();
    return [ticker, tf, soglia, rr, sessione, commissione].join('|');
}

function svuotaGraficiBacktest() {
    ['vwapEquityChart', 'vwapDrawdownChart'].forEach(id => {
        vwapChartUpdates.delete(id);
        const chart = vwapChartInstances[id];
        if (chart) {
            chart.data.labels = [];
            chart.data.datasets.forEach(dataset => { dataset.data = []; });
            chart.update('none');
        }
    });
    vwapBacktestConfigKey = null;
}

function svuotaGraficoMercato() {
    for (const id of ['kpiPrezzo', 'kpiDeviazione', 'kpiVolume']) {
        const value = document.getElementById(id);
        if (value) value.textContent = 'N/D';
    }

    ['vwapPriceChart', 'vwapVolumeChart'].forEach(id => {
        vwapChartUpdates.delete(id);
        const chart = vwapChartInstances[id];
        if (chart) {
            chart.data.labels = [];
            chart.data.datasets.forEach(dataset => { dataset.data = []; });
            chart.update('none');
        }
    });
}

function renderVwapMarketData(series) {
    const { candles, ticker, timeframe, meta } = series;
    if (vwapCurrentSeries && (vwapCurrentSeries.ticker !== ticker || vwapCurrentSeries.timeframe !== timeframe)) {
        svuotaGraficoMercato();
        svuotaGraficiBacktest();
    }
    vwapCurrentSeries = series;
    const labels = candles.map(candle => formattaOraMercato(candle.time, meta.timezone));
    renderVwapChart('vwapPriceChart', 'line', labels, [
        { label: 'Prezzo close', data: candles.map(candle => candle.close), borderColor: UI_COLORS.text, backgroundColor: 'rgba(232,236,242,0.08)', borderWidth: 1.5, pointRadius: 0, tension: 0 },
        { label: ['5d', '1wk', '1mo', '3mo'].includes(timeframe) ? 'VWAP cumulativo stimato (HLC3)' : 'VWAP di sessione stimato (HLC3)', data: candles.map(candle => candle.vwap), borderColor: UI_COLORS.warn, borderWidth: 1.5, pointRadius: 0, tension: 0, spanGaps: false }
    ]);
    renderVwapChart('vwapVolumeChart', 'bar', labels, [{
        label: 'Volume',
        data: candles.map(candle => candle.volume || null),
        backgroundColor: 'rgba(134,145,161,0.4)',
        borderWidth: 0
    }], value => Number(value).toLocaleString('it-IT', { notation: 'compact', maximumFractionDigits: 1 }));

    const last = candles[candles.length - 1];
    const priceElement = document.getElementById('kpiPrezzo');
    try {
        priceElement.innerText = meta.currency
            ? new Intl.NumberFormat('it-IT', { style: 'currency', currency: meta.currency }).format(last.close)
            : formattaNumeroMercato(last.close);
    } catch (_) {
        priceElement.innerText = formattaNumeroMercato(last.close);
    }
    const deviationElement = document.getElementById('kpiDeviazione');
    if (last.vwap != null && Number.isFinite(last.vwap)) {
        const deviation = ((last.close - last.vwap) / last.vwap) * 100;
        deviationElement.innerText = `${deviation >= 0 ? '+' : ''}${deviation.toFixed(2)}%`;
        deviationElement.style.color = deviation < 0 ? UI_COLORS.down : UI_COLORS.up;
    } else {
        deviationElement.innerText = 'N/D';
        deviationElement.style.color = 'var(--text-2)';
    }
    document.getElementById('kpiVolume').innerText = last.volume > 0
        ? last.volume.toLocaleString('it-IT', { notation: 'compact', maximumFractionDigits: 2 })
        : 'N/D';

    const delay = meta.delaySeconds == null ? 'ritardo non comunicato' : `ritardo riportato da Yahoo ${meta.delaySeconds}s`;
    const status = document.getElementById('vwapDataStatus');
    status.innerText = `Fonte: Yahoo Finance · ${ticker} ${timeframe}${meta.sourceInterval ? ' (aggregato da ' + meta.sourceInterval + ')' : ''}${meta.exchange ? ` · ${meta.exchange}` : ''} · ultima candela ${formattaOraMercato(last.time, meta.timezone)} · ricevuta ${new Date(series.fetchedAt).toLocaleTimeString('it-IT')} · ${delay}. VWAP OHLCV stimato; feed non streaming e non garantito in tempo reale.`;
    if (vwapBacktestConfigKey && vwapBacktestConfigKey !== chiaveConfigurazioneBacktest()) svuotaGraficiBacktest();
}

async function aggiornaGraficiVWAP({ force = false } = {}) {
    const requestId = ++vwapRequestSequence;
    const { ticker, tf } = leggiParametri();
    const status = document.getElementById('vwapDataStatus');
    if (vwapCurrentSeries && (vwapCurrentSeries.ticker !== ticker || vwapCurrentSeries.timeframe !== tf)) {
        svuotaGraficoMercato();
        svuotaGraficiBacktest();
        vwapCurrentSeries = null;
    }
    status.innerText = `Caricamento delle candele OHLCV per ${ticker} (${tf})...`;
    try {
        const series = await ottieniSerieMercato(ticker, tf, { force });
        if (requestId !== vwapRequestSequence || !document.getElementById('view-dashboard').classList.contains('active')) return;
        renderVwapMarketData(series);
    } catch (error) {
        if (requestId === vwapRequestSequence) {
            svuotaGraficoMercato();
            svuotaGraficiBacktest();
            vwapCurrentSeries = null;
            status.innerText = `Aggiornamento dati non riuscito: ${error.message}`;
            console.error('[VWAP] Aggiornamento grafici fallito:', error);
        }
    }
}

function avviaMonitorVWAP() {
    if (vwapRealtimeInterval) clearInterval(vwapRealtimeInterval);
    if (!vwapListenersAttached) {
        for (const id of ['ticker', 'timeframe']) {
            document.getElementById(id).addEventListener('input', () => {
                vwapRequestSequence++;
                svuotaGraficoMercato();
                svuotaGraficiBacktest();
                vwapCurrentSeries = null;
                document.getElementById('vwapDataStatus').textContent = 'Parametri in modifica.';
                document.getElementById('outputConsole').textContent = 'Parametri aggiornati. Esegui di nuovo analisi o backtest.';
            });
        }
        ['ticker', 'timeframe', 'sessionFilter', 'costiOperativi', 'soglia', 'rr'].forEach(id => {
            document.getElementById(id).addEventListener('change', () => {
                const report = document.getElementById('outputConsole');
                if (report) report.textContent = 'Parametri aggiornati. Esegui di nuovo analisi o backtest.';
                if (vwapBacktestConfigKey && vwapBacktestConfigKey !== chiaveConfigurazioneBacktest()) svuotaGraficiBacktest();
                aggiornaGraficiVWAP({ force: true });
            });
        });
        vwapListenersAttached = true;
    }
    aggiornaGraficiVWAP({ force: true });
    vwapRealtimeInterval = setInterval(() => {
        if (!document.hidden) aggiornaGraficiVWAP({ force: true });
    }, 60000);
}

async function tentaDatiLive(ticker, tf) {
    const serie = await ottieniSerieMercato(ticker, tf);
    const ultimaCandela = serie.candles[serie.candles.length - 1];
    if (ultimaCandela.vwap == null || !Number.isFinite(ultimaCandela.vwap)) {
        throw new Error('La fonte non fornisce volume sufficiente per calcolare il VWAP di questo asset.');
    }
    return {
        prezzo: ultimaCandela.close,
        vwap: ultimaCandela.vwap,
        volume: ultimaCandela.volume,
        fonte: `Yahoo Finance · ultima candela ${formattaOraMercato(ultimaCandela.time, serie.meta.timezone)} (ritardo variabile)`,
        serie
    };
}

function minutiNelFuso(timestamp, timezone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(timestamp * 1000));
    const campi = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return Number(campi.hour) * 60 + Number(campi.minute);
}

function minutiDaOrario(orario) {
    if (!/^\d{2}:\d{2}$/.test(orario || '')) return NaN;
    const [ore, minuti] = orario.split(':').map(Number);
    return ore < 24 && minuti < 60 ? ore * 60 + minuti : NaN;
}

const FINESTRE_SESSIONI = Object.freeze({
    TOKYO: { timezone: 'Asia/Tokyo', start: 9 * 60, end: 15 * 60 + 30 },
    LONDON: { timezone: 'Europe/London', start: 8 * 60, end: 16 * 60 + 30 },
    NEW_YORK: { timezone: 'America/New_York', start: 9 * 60 + 30, end: 16 * 60 }
});

function candelaNellaSessione(timestamp, sessione, sessionePersonalizzata) {
    if (sessione === 'ALL') return true;
    if (sessione === 'CUSTOM') {
        const start = minutiDaOrario(sessionePersonalizzata?.start);
        const end = minutiDaOrario(sessionePersonalizzata?.end);
        const localTimezone = sessionePersonalizzata?.timezone || 'UTC';
        if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return false;
        try {
            const minuti = minutiNelFuso(timestamp, localTimezone);
            return start < end ? minuti >= start && minuti < end : minuti >= start || minuti < end;
        } catch (_) {
            return false;
        }
    }
    if (sessione === 'LONDON_NY_OVERLAP') {
        return candelaNellaSessione(timestamp, 'LONDON') && candelaNellaSessione(timestamp, 'NEW_YORK');
    }
    const finestra = FINESTRE_SESSIONI[sessione];
    if (!finestra) return true;
    try {
        const minuti = minutiNelFuso(timestamp, finestra.timezone);
        return minuti >= finestra.start && minuti < finestra.end;
    } catch (_) {
        return false;
    }
}

function validateBuilderStrategy(strategy){
    if(!strategy||!Array.isArray(strategy.regole_if)||!strategy.regole_if.length||strategy.regole_if.length>20)throw Error('Inserisci da 1 a 20 condizioni.');
    if (strategy.schema_version !== undefined && strategy.schema_version !== 1) throw Error('Versione della strategia non supportata.');
    const mode = strategy.condition_mode ?? 'AND';
    if (!['AND', 'OR', 'SEQUENCE'].includes(mode)) throw Error('Combinazione delle condizioni non supportata.');
    if (mode === 'SEQUENCE' && (strategy.regole_if.length < 2 || !Number.isInteger(strategy.sequence_bars) ||
        strategy.sequence_bars < strategy.regole_if.length || strategy.sequence_bars > 100)) {
        throw Error('Una sequenza richiede almeno due condizioni e una finestra intera da almeno pari alle condizioni fino a 100 candele.');
    }
    const g=strategy.gestione_then;
    if(!g||!['contrarian','trend','long','short'].includes(g.direzione)||!['VWAP','RR_2','RR_3'].includes(g.take_profit)||!['1R','SWING'].includes(g.stop_loss))throw Error('Gestione strategia non valida.');
    if(g.direzione==='trend'&&g.take_profit==='VWAP')throw Error('Trend following richiede target R/R: il VWAP può essere dalla parte opposta.');
    for(const r of strategy.regole_if){
        if(!r||!['VWAP_DEV','VOLUME_TICK','LIQUIDITY_SWEEP'].includes(r.indicatore)||!['GREATER','LESS','CROSSES'].includes(r.operatore)||!Number.isFinite(r.valore)||r.valore<0||!['ALL','TOKYO','LONDON','NEW_YORK','LONDON_NY_OVERLAP'].includes(r.sessione))throw Error('Condizione non supportata o soglia non valida.');
    }
}
function gapIntraday(previous, current, intervalSeconds) {
    return intervalSeconds > 0 && previous && previous.session === current.session &&
        current.time - previous.time !== intervalSeconds;
}
function builderSignals(candles, intervalSeconds=0){
    let segmentStart=0;
    return candles.map((c,i)=>{
        if(gapIntraday(candles[i-1], c, intervalSeconds))segmentStart=i;
        const prior=candles.slice(Math.max(segmentStart,i-20),i);
        const swing=prior.slice(-10);
        const hi=swing.length===10?Math.max(...swing.map(x=>x.high)):null;
        const lo=swing.length===10?Math.min(...swing.map(x=>x.low)):null;
        const avg=prior.length===20&&prior.every(x=>x.volume>0)?prior.reduce((sum,x)=>sum+x.volume,0)/20:null;
        const dev=Number.isFinite(c.vwap)&&c.vwap>0?(c.close/c.vwap-1)*100:null;
        const sweep=hi===null?null:Math.max(c.high>hi&&c.close<hi?(c.high/hi-1)*100:0,c.low<lo&&c.close>lo?(1-c.low/lo)*100:0);
        return {VWAP_DEV:dev===null?null:Math.abs(dev),VOLUME_TICK:avg&&c.volume>0?c.volume/avg:null,LIQUIDITY_SWEEP:sweep,dev,hi,lo};
    });
}
function matchesBuilderRule(rule,current,previous){
    const v=current?.[rule.indicatore],p=previous?.[rule.indicatore];
    if(!Number.isFinite(v))return false;
    if(rule.operatore==='GREATER')return v>rule.valore;
    if(rule.operatore==='LESS')return v<rule.valore;
    return Number.isFinite(p)&&((p<=rule.valore&&v>rule.valore)||(p>=rule.valore&&v<rule.valore));
}
function builderEntryEvaluator(strategy, signals) {
    const rules = strategy.regole_if;
    const mode = strategy.condition_mode ?? 'AND';
    let next = 0;
    let start = 0;
    return (candle, index, reset) => {
        if (reset) next = 0;
        const matches = rule => candelaNellaSessione(candle.time, rule.sessione) &&
            matchesBuilderRule(rule, signals[index], reset ? null : signals[index - 1]);
        if (mode === 'AND') return rules.every(matches);
        if (mode === 'OR') return rules.some(matches);
        if (next && index - start >= strategy.sequence_bars) next = 0;
        if (!matches(rules[next])) return false;
        if (next === 0) start = index;
        next++;
        if (next < rules.length) return false;
        next = 0;
        return true;
    };
}

function calcolaBacktestVWAP(candles, { soglia, rr, sessione, commissione, sessionePersonalizzata, strategy=null, intervalSeconds=0 }) {
    if (!Number.isFinite(soglia)||!(soglia>0)||!Number.isFinite(rr)||!(rr>0)||!Number.isFinite(commissione)||commissione<0||commissione>10) throw new Error('Soglia, R/R e commissioni non validi.');
    if(!Number.isInteger(intervalSeconds)||intervalSeconds<0||
        !candles.every((c,i)=>Number.isInteger(c.time)&&c.time>0&&(!i||c.time>candles[i-1].time)&&
            [c.open,c.high,c.low,c.close].every(p=>Number.isFinite(p)&&p>0)&&
            c.high>=Math.max(c.open,c.close,c.low)&&c.low<=Math.min(c.open,c.close))){
        throw new Error('Serie storica non valida: ordine temporale o prezzi OHLC incoerenti.');
    }
    if(strategy)validateBuilderStrategy(strategy);
    if(sessione==='CUSTOM'){
        const start=minutiDaOrario(sessionePersonalizzata?.start),end=minutiDaOrario(sessionePersonalizzata?.end);
        if(!Number.isFinite(start)||!Number.isFinite(end)||start===end)throw new Error('Sessione personalizzata non valida.');
    }
    if(!candles.some(c=>c.volume>0&&Number.isFinite(c.vwap)))throw new Error('Volumi validi non disponibili.');
    const signals=strategy?builderSignals(candles, intervalSeconds):null;
    const entrySignal = strategy ? builderEntryEvaluator(strategy, signals) : null;
    const inBuilderSession = candle => !strategy || ((strategy.condition_mode ?? 'AND') === 'AND'
        ? strategy.regole_if.every(rule => candelaNellaSessione(candle.time, rule.sessione))
        : strategy.regole_if.some(rule => candelaNellaSessione(candle.time, rule.sessione)));
    const trades=[];
    let posizione=null,pending=null,gapCount=0;
    const inSession=c=>candelaNellaSessione(c.time,sessione,sessionePersonalizzata);
    const chiudiPosizione=(c,exit,reason)=>{
        const p=posizione;
        const netR=(p.direzione*(exit-p.ingresso)-(commissione/100)*(p.ingresso+exit))/p.rischioPrezzo;
        trades.push({entryTime:p.entryTime,exitTime:c.time,entry:p.ingresso,exit,direction:p.direzione,stop:p.stop,target:p.target,netR,reason});
        posizione=null;
    };
    for(let i=0;i<candles.length;i++){
        const c=candles[i],inside=inSession(c);
        const gap=gapIntraday(candles[i-1],c,intervalSeconds);
        const entryAllowed = entrySignal?.(c, i, gap || Boolean(i && candles[i-1].session !== c.session));
        if(gap){
            gapCount++;
            pending=null;
        }
        if(posizione){
            const p=posizione;
            // L'apertura è il primo prezzo osservato: precede gli estremi OHLC.
            if(p.direzione*(c.open-p.stop)<=0)chiudiPosizione(c,c.open,'stop in apertura');
            else if(p.direzione*(c.open-p.target)>=0)chiudiPosizione(c,p.target,'target in apertura');
            else if(gap)chiudiPosizione(c,c.open,'uscita alla prima apertura dopo un buco nei dati');
            else if(c.session!==p.session||!inside||!inBuilderSession(c)){
                chiudiPosizione(c,c.open,'uscita alla prima apertura fuori sessione');
            }
        }
        if(pending){
            const p=pending;pending=null;
            if(!posizione&&inside&&c.session===p.session&&inBuilderSession(c)){
                const entry=c.open;
                let risk,target,stop;
                const g=strategy?.gestione_then;
                if(g?.stop_loss==='SWING'){
                    stop=p.direzione===1?p.lo:p.hi;
                    risk=p.direzione*(entry-stop);
                }else if(!g||g.take_profit==='VWAP'){
                    risk=p.direzione*(p.vwap-entry)/(g?2:rr);
                }else risk=p.range;
                if(Number.isFinite(risk)&&risk>0){
                    stop=entry-p.direzione*risk;
                    target=(!g||g.take_profit==='VWAP')?p.vwap:entry+p.direzione*risk*(g.take_profit==='RR_3'?3:2);
                    if(stop>0&&target>0&&p.direzione*(target-entry)>0)posizione={direzione:p.direzione,ingresso:entry,target,stop,rischioPrezzo:risk,entryTime:c.time,session:c.session};
                }
            }
        }
        if(posizione){
            const p=posizione;
            const stop=p.direzione===1?c.low<=p.stop:c.high>=p.stop;
            const target=p.direzione===1?c.high>=p.target:c.low<=p.target;
            if(stop)chiudiPosizione(c,p.direzione===1?Math.min(c.open,p.stop):Math.max(c.open,p.stop),target?'stop conservativo (entrambi toccati)':'stop');
            else if(target)chiudiPosizione(c,p.target,'target');
            continue;
        }
        if(i===candles.length-1||!inside||!Number.isFinite(c.vwap)||!(c.vwap>0)||!(c.volume>0))continue;
        const dev=(c.close/c.vwap-1)*100;
        let dir=0;
        const sig=signals?.[i];
        if(strategy){
            if (!entryAllowed) continue;
            const direction = strategy.gestione_then.direzione;
            dir=direction==='long'?1:direction==='short'?-1:direction==='trend'?(sig.hi!==null&&c.close>sig.hi?1:sig.lo!==null&&c.close<sig.lo?-1:0):dev<0?1:dev>0?-1:0;
        }else dir=dev<=-soglia?1:dev>=soglia?-1:0;
        if(dir)pending={direzione:dir,vwap:c.vwap,session:c.session,range:c.high-c.low,hi:sig?.hi,lo:sig?.lo};
    }
    if(posizione&&candles.length){const last=candles.at(-1);chiudiPosizione(last,last.close,'fine storico');}

    let equityR = 0;
    let piccoR = 0;
    let maxDrawdownR = 0;
    const curva = candles.length ? [{ time: candles[0].time, equityR: 0, drawdownR: 0 }] : [];
    for (const trade of trades) {
        equityR += trade.netR;
        piccoR = Math.max(piccoR, equityR);
        const drawdownR = equityR - piccoR;
        maxDrawdownR = Math.min(maxDrawdownR, drawdownR);
        curva.push({ time: trade.exitTime, equityR, drawdownR });
    }
    const vincite = trades.filter(trade => trade.netR > 0);
    const perdite = trades.filter(trade => trade.netR < 0);
    const profittiR = vincite.reduce((sum, trade) => sum + trade.netR, 0);
    const perditeR = Math.abs(perdite.reduce((sum, trade) => sum + trade.netR, 0));
    return {
        trades,
        curva,
        gapCount,
        winRate: trades.length ? vincite.length / trades.length * 100 : 0,
        profitFactor: perditeR ? profittiR / perditeR : (profittiR ? Infinity : 0),
        expectancyR: trades.length ? trades.reduce((sum, trade) => sum + trade.netR, 0) / trades.length : 0,
        maxDrawdownR
    };
}

function calcolaMetricheBacktest(trades, maxDrawdownR) {
    const netProfitR = trades.reduce((sum, trade) => sum + trade.netR, 0);
    const expectancyR = trades.length ? netProfitR / trades.length : 0;
    const variance = trades.length >= 20
        ? trades.reduce((sum, trade) => sum + (trade.netR - expectancyR) ** 2, 0) / (trades.length - 1)
        : 0;
    const downsideDeviation = trades.length >= 20
        ? Math.sqrt(trades.reduce((sum, trade) => sum + Math.min(0, trade.netR) ** 2, 0) / trades.length)
        : 0;
    const deviation = Math.sqrt(variance);
    return {
        netProfitR,
        expectancyR,
        sharpe: deviation > 0 ? expectancyR / deviation : null,
        sortino: downsideDeviation > 0 ? expectancyR / downsideDeviation : null,
        recoveryFactor: maxDrawdownR < 0 ? netProfitR / Math.abs(maxDrawdownR) : null
    };
}

function confrontoBenchmarkBacktest(candles, trades, riskPercent, feePercent) {
    const open = candles[0]?.open;
    const close = candles.at(-1)?.close;
    if (!(open > 0) || !(close > 0)) return null;
    const fee = feePercent / 100;
    const risk = riskPercent / 100;
    const benchmark = close * (1 - fee) / (open * (1 + fee));
    const equity = trades.reduce((value, trade) => value * Math.max(0, 1 + trade.netR * risk), 1);
    if (!Number.isFinite(benchmark) || !Number.isFinite(equity)) return null;
    return { benchmark: (benchmark - 1) * 100, strategy: (equity - 1) * 100 };
}

function stimaRiskOfRuin(trades, rischioPerTrade, orizzonte) {
    if (trades.length < 20) return null;
    const simulations = 2000;
    const riskFraction = rischioPerTrade / 100;
    let ruinCount = 0;
    for (let simulation = 0; simulation < simulations; simulation++) {
        let equity = 1;
        for (let trade = 0; trade < orizzonte; trade++) {
            const outcome = trades[Math.floor(Math.random() * trades.length)].netR;
            equity *= Math.max(0, 1 + outcome * riskFraction);
            if (equity <= 0.5) {
                ruinCount++;
                break;
            }
        }
    }
    return ruinCount / simulations * 100;
}

function analizzaSessioniBacktest(candles, parameters) {
    const sessions = [
        ['TOKYO', 'Tokyo'],
        ['LONDON', 'Londra'],
        ['NEW_YORK', 'New York'],
        ['LONDON_NY_OVERLAP', 'Overlap Londra / New York']
    ];
    return sessions.map(([sessione, label]) => {
        const result = calcolaBacktestVWAP(candles, { ...parameters, sessione });
        return { label, ...result, ...calcolaMetricheBacktest(result.trades, result.maxDrawdownR) };
    });
}

function analizzaOreBacktest(trades, timezone) {
    const ore = new Map();
    trades.forEach(trade => {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone, hour: '2-digit', hourCycle: 'h23'
        }).formatToParts(new Date(trade.entryTime * 1000));
        const hour = parts.find(part => part.type === 'hour')?.value;
        if (hour == null) return;
        if (!ore.has(hour)) ore.set(hour, []);
        ore.get(hour).push(trade.netR);
    });
    return Array.from(ore, ([hour, values]) => ({
        hour,
        count: values.length,
        expectancy: values.reduce((sum, value) => sum + value, 0) / values.length
    })).sort((a, b) => b.expectancy - a.expectancy);
}

function renderGraficiBacktest(series, backtest) {
    const labels = backtest.curva.map(point => formattaOraMercato(point.time, series.meta.timezone));
    renderVwapChart('vwapEquityChart', 'line', labels, [{
        label: 'Equity cumulata (R)',
        data: backtest.curva.map(point => point.equityR),
        borderColor: UI_COLORS.accent, backgroundColor: 'rgba(110,155,216,0.12)',
        fill: true, borderWidth: 1.5, pointRadius: 0, tension: 0
    }]);
    renderVwapChart('vwapDrawdownChart', 'line', labels, [{
        label: 'Drawdown (R)',
        data: backtest.curva.map(point => point.drawdownR),
        borderColor: UI_COLORS.down, backgroundColor: 'rgba(236,107,107,0.2)',
        fill: true, borderWidth: 1.5, pointRadius: 0, tension: 0
    }]);
}

function intervalloBacktestSecondi(tf) {
    const match = /^(\d{1,3})(m|h)$/.exec(String(tf).trim().toLowerCase());
    if (!match) return 0;
    const minutes = Number(match[1]) * (match[2] === 'h' ? 60 : 1);
    return minutes >= 1 && minutes <= 240 ? minutes * 60 : 0;
}

function candeleCompletateBacktest(series, intervalSeconds) {
    if(!Number.isFinite(series.fetchedAt)||!(intervalSeconds>0))return [];
    const latestOpen=series.candles.at(-1)?.time;
    const providerTime=series.meta?.observedThrough;
    // Un'apertura successiva prova che l'intervallo precedente è trascorso.
    // Per l'ultima candela, non usare l'orologio locale come prova se il feed è in ritardo.
    const observedThrough=Math.min(series.fetchedAt / 1000,
        Number.isFinite(providerTime)&&providerTime>0 ? Math.max(latestOpen,providerTime) : latestOpen);
    return series.candles.filter(c=>c.time+intervalSeconds<=observedThrough);
}

async function eseguiBacktestDaDati(ticker, tf, soglia, rr, strategy = null) {
    const parameters = leggiParametri();
    const stillCurrent = () => {
        const current = leggiParametri();
        return current.ticker === parameters.ticker && current.tf === parameters.tf;
    };
    if(strategy) parameters.sessione='ALL';
    const intervalSeconds = intervalloBacktestSecondi(tf);
    if (!intervalSeconds) { document.getElementById('outputConsole').textContent='Backtest VWAP disponibile solo su timeframe intraday: una candela giornaliera non rappresenta il VWAP di sessione.'; return; }
    const consoleBox = document.getElementById('outputConsole');
    consoleBox.innerHTML = `<p class="placeholder-text">Recupero candele storiche reali per ${escapeHtml(ticker)}...</p>`;
    let series;
    try {
        series = await ottieniSerieMercato(ticker, tf);
        if (!stillCurrent()) return;
        renderVwapMarketData(series);
    } catch (error) {
        if (!stillCurrent()) return;
        svuotaGraficoMercato();
        svuotaGraficiBacktest();
        vwapCurrentSeries = null;
        consoleBox.innerHTML = `<div class="report-item danger">Backtest non eseguito: ${escapeHtml(error.message)}</div>`;
        return;
    }

    const { sessione, commissione } = parameters;
    if (!Number.isFinite(parameters.rischioPerTrade) || parameters.rischioPerTrade < 0.1 || parameters.rischioPerTrade > 10) {
        consoleBox.innerHTML = '<div class="report-item danger">Il rischio simulato per trade deve essere compreso tra 0,1% e 10%.</div>';
        return;
    }
    if (!Number.isInteger(parameters.orizzonteMonteCarlo) || parameters.orizzonteMonteCarlo < 25 || parameters.orizzonteMonteCarlo > 2000) {
        consoleBox.innerHTML = '<div class="report-item danger">L’orizzonte Monte Carlo deve essere compreso tra 25 e 2000 trade.</div>';
        return;
    }
    let backtest;
    parameters.intervalSeconds=intervalSeconds;
    const candeleBacktest = candeleCompletateBacktest(series, intervalSeconds);
    if (candeleBacktest.length < 2) {
        consoleBox.innerHTML = '<div class="report-item danger">Backtest non eseguito: servono almeno due candele storiche completate.</div>';
        return;
    }
    try {
        backtest = calcolaBacktestVWAP(candeleBacktest, { ...parameters, soglia, rr, strategy });
    } catch (error) {
        consoleBox.innerHTML = `<div class="report-item danger">Backtest non eseguito: ${escapeHtml(error.message)}</div>`;
        return;
    }
    vwapCurrentSeries = series;
    vwapBacktestConfigKey = chiaveConfigurazioneBacktest();
    renderGraficiBacktest(series, backtest);

    const tradeCount = backtest.trades.length;
    const profitFactor = Number.isFinite(backtest.profitFactor) ? backtest.profitFactor.toFixed(2) : '∞';
    const metriche = calcolaMetricheBacktest(backtest.trades, backtest.maxDrawdownR);
    const rischioRovina = stimaRiskOfRuin(backtest.trades, parameters.rischioPerTrade, parameters.orizzonteMonteCarlo);
    const confronto = confrontoBenchmarkBacktest(candeleBacktest, backtest.trades, parameters.rischioPerTrade, commissione);
    const intraday = ['1m', '2m', '5m', '15m', '30m', '60m', '1h', '90m'].includes(tf);
    const sessionLabel = strategy ? 'Condizioni Builder (' + (strategy.condition_mode ?? 'AND') + ')' : {
        ALL: 'Tutte le sessioni',
        TOKYO: 'Tokyo 09:00–15:30 (Asia/Tokyo)',
        LONDON: 'Londra 08:00–16:30 (Europe/London)',
        NEW_YORK: 'New York 09:30–16:00 (America/New_York)',
        LONDON_NY_OVERLAP: 'Overlap Londra–New York (intersezione automatica)',
        CUSTOM: `Personalizzata ${parameters.sessionePersonalizzata.start}–${parameters.sessionePersonalizzata.end} (${parameters.sessionePersonalizzata.timezone})`
    }[sessione] || 'Tutte le sessioni';
    const first = candeleBacktest[0];
    const last = candeleBacktest[candeleBacktest.length - 1];
    const sourceInfo = `${candeleBacktest.length} candele considerate chiuse · ${formattaOraMercato(first.time, series.meta.timezone)} - ${formattaOraMercato(last.time, series.meta.timezone)}`;
    const sessions = intraday && !strategy ? analizzaSessioniBacktest(candeleBacktest, parameters) : [];
    const sessioniConTrade = sessions.filter(item => item.trades.length >= 3).sort((a, b) => b.expectancyR - a.expectancyR);
    const hourly = intraday ? analizzaOreBacktest(backtest.trades, series.meta.timezone).filter(item => item.count >= 2) : [];
    const numberOrDash = (value, decimals = 2) => Number.isFinite(value) ? value.toFixed(decimals) : 'N/D';
    const sessionTable = sessions.length ? `
        <h3>Session Based Backtesting</h3>
        <div class="table-scroll"><table><thead><tr><th>Sessione</th><th>Trade</th><th>Win rate</th><th>Profit factor</th><th>Expectancy</th><th>Drawdown</th></tr></thead><tbody>
            ${sessions.map(item => `<tr><td>${escapeHtml(item.label)}</td><td>${item.trades.length}</td><td>${item.trades.length ? item.winRate.toFixed(1) + '%' : '—'}</td><td>${item.trades.length ? (Number.isFinite(item.profitFactor) ? item.profitFactor.toFixed(2) : '∞') : '—'}</td><td>${item.trades.length ? (item.expectancyR >= 0 ? '+' : '') + item.expectancyR.toFixed(2) + 'R' : '—'}</td><td>${item.trades.length ? item.maxDrawdownR.toFixed(2) + 'R' : '—'}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="placeholder-text">${sessioniConTrade.length >= 2
            ? `Migliore nel campione: ${escapeHtml(sessioniConTrade[0].label)} · peggiore: ${escapeHtml(sessioniConTrade[sessioniConTrade.length - 1].label)} (ordinamento per expectancy; almeno 3 trade per sessione).`
            : 'Confronto sessioni non conclusivo: servono almeno 3 trade in due o più sessioni.'}</p>` : '<p class="placeholder-text">Confronto sessioni indipendente non disponibile per questa configurazione.</p>';
    const hourSummary = hourly.length >= 2
        ? `<p class="placeholder-text">Ore migliori: ${hourly.slice(0, 3).map(item => `${item.hour}:00 (${item.expectancy >= 0 ? '+' : ''}${item.expectancy.toFixed(2)}R, ${item.count} trade)`).join(' · ')}<br>Ore peggiori: ${hourly.slice(-3).reverse().map(item => `${item.hour}:00 (${item.expectancy >= 0 ? '+' : ''}${item.expectancy.toFixed(2)}R, ${item.count} trade)`).join(' · ')}. Fuso: ${escapeHtml(series.meta.timezone)}; minimo 2 trade per ora.</p>`
        : '<p class="placeholder-text">Campione insufficiente per confrontare le ore (servono almeno due trade per ora).</p>';

    aggiornaStepperStrategie('results');
    consoleBox.innerHTML = `
        <div class="report-section">
            <div class="report-title">${strategy ? 'Backtest Strategy Builder: '+escapeHtml(strategy.nome) : 'Backtest VWAP su candele storiche'}</div>
            <div class="report-item" style="border-left-color:${UI_COLORS.accent};">
                Fonte: Yahoo Finance · ${series.meta.discarded || 0} candele scartate · ${escapeHtml(sourceInfo)} · sessione: ${escapeHtml(sessionLabel)} · costi stimati: ${commissione}% per lato · interruzioni intraday: ${backtest.gapCount}.
            </div>
            ${tradeCount ? `
                <div class="dashboard-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:10px; margin:12px 0;">
                    <div class="kpi-card"><div class="kpi-label">Trade chiusi</div><div class="kpi-value">${tradeCount}</div></div>
                    <div class="kpi-card"><div class="kpi-label">Win rate osservato</div><div class="kpi-value">${backtest.winRate.toFixed(1)}%</div></div>
                    <div class="kpi-card"><div class="kpi-label">Profit factor netto</div><div class="kpi-value">${profitFactor}</div></div>
                    <div class="kpi-card"><div class="kpi-label">Expectancy netta</div><div class="kpi-value">${backtest.expectancyR >= 0 ? '+' : ''}${backtest.expectancyR.toFixed(2)}R</div></div>
                    <div class="kpi-card"><div class="kpi-label">Max drawdown osservato</div><div class="kpi-value">${backtest.maxDrawdownR.toFixed(2)}R</div></div>
                    <div class="kpi-card"><div class="kpi-label">Net profit</div><div class="kpi-value">${metriche.netProfitR >= 0 ? '+' : ''}${metriche.netProfitR.toFixed(2)}R</div></div>
                    <div class="kpi-card"><div class="kpi-label">Recovery factor</div><div class="kpi-value">${numberOrDash(metriche.recoveryFactor)}</div></div>
                    <div class="kpi-card"><div class="kpi-label">Sharpe per trade</div><div class="kpi-value">${numberOrDash(metriche.sharpe)}</div></div>
                    <div class="kpi-card"><div class="kpi-label">Sortino per trade</div><div class="kpi-value">${numberOrDash(metriche.sortino)}</div></div>
                    <div class="kpi-card"><div class="kpi-label">Risk of Ruin stimato</div><div class="kpi-value">${rischioRovina == null ? 'N/D (<20 trade)' : rischioRovina.toFixed(1) + '%'}</div></div>
                </div>` : `<div class="report-item">Nessun trade chiuso con questi parametri nel periodo disponibile. Prova un timeframe o una soglia diversa.</div>`}
            ${confronto ? `<div class="report-item">Sul periodo delle candele completate, strategia simulata: ${confronto.strategy.toFixed(2)}% con rischio del ${parameters.rischioPerTrade}% del capitale residuo per trade. Buy and hold sullo stesso strumento: ${confronto.benchmark.toFixed(2)}% tra prima apertura e ultima chiusura, con i costi indicati per lato.</div>` : ''}
            <h3>Sessioni e fasce orarie</h3>
            ${sessionTable}
            ${hourSummary}
            <div class="report-item">
                ${strategy ? 'Regole: VWAP = deviazione assoluta %, volume = rapporto rispetto alle 20 candele precedenti, sweep = escursione % oltre il massimo/minimo delle 10 precedenti con rientro in chiusura (proxy OHLC, non order flow). Trend = chiusura oltre estremi delle 10 precedenti. Stop SWING = estremo precedente; stop 1R con target fisso = range della candela segnale; target VWAP usa R/R 2 se stop 1R. ' : ''}Simulazione: candele non ancora terminate al momento dello scaricamento escluse; VWAP stimato con HLC3 e volume per candela; ingresso all’apertura della candela successiva al segnale; target e stop definiti dalla strategia. Per VWAP standard il target è il VWAP del segnale e lo stop deriva dal R/R. L’apertura ha priorità; se entrambi i livelli vengono toccati dopo l’apertura, viene conteggiato prima lo stop. Dopo un buco nello storico, gli ingressi in attesa sono annullati e le posizioni ancora aperte sono chiuse al primo prezzo osservato secondo le regole del modello. L’ultima posizione residua è valorizzata alla chiusura del campione. I costi stimati sono applicati a entrata e uscita.
            </div>
            <div class="report-item warning">
                Dati Yahoo Finance con ritardo e copertura variabili; spread storico, slippage variabile, liquidità e survivorship bias non sono modellati. Gli esiti fra candele mancanti non sono osservabili. Sharpe e Sortino sono rapporti per trade, non annualizzati, mostrati da 20 operazioni chiuse. Risk of Ruin è una simulazione bootstrap (2.000 percorsi, rischio ${parameters.rischioPerTrade}% per trade, orizzonte ${parameters.orizzonteMonteCarlo} trade, soglia di rovina al 50% del capitale iniziale); con meno di 20 trade non viene stimato. Tutti i risultati sono campionari, non previsioni.
            </div>
        </div>`;
}

async function lanciaAzione(tipo) {
    const { ticker, tf, soglia, rr } = leggiParametri();
    const consoleBox = document.getElementById('outputConsole');

    if (tipo === 'analisi') {
        consoleBox.innerHTML = '<p class="placeholder-text">Sincronizzazione dati in corso per ' + escapeHtml(ticker) + ' [' + escapeHtml(tf) + ']...</p>';

        let campione;
        try {
            campione = await tentaDatiLive(ticker, tf);
            const current = leggiParametri();
            if (current.ticker !== ticker || current.tf !== tf) return;
        } catch (e) {
            const current = leggiParametri();
            if (current.ticker !== ticker || current.tf !== tf) return;
            svuotaGraficoMercato();
            svuotaGraficiBacktest();
            vwapCurrentSeries = null;
            consoleBox.innerHTML = `
                <div class="report-section">
                    <div class="report-title">Recupero dati non riuscito</div>
                    <div class="report-item danger">
                        Non è stato possibile recuperare dati OHLCV per <strong>${escapeHtml(ticker)}</strong>.
                        Dettaglio: <code>${escapeHtml(e.message)}</code>
                    </div>
                    <div class="report-item">
                        Verifica il ticker, la disponibilità dei volumi e la connessione alla fonte dati, quindi riprova.
                    </div>
                </div>`;
            return;
        }

        const prezzo = campione.prezzo, vwap = campione.vwap, volume = campione.volume, fonte = campione.fonte;
        renderVwapMarketData(campione.serie);
        const deviazione = ((prezzo - vwap) / vwap) * 100;
        const volumePrecedente = campione.serie.candles.slice(-21, -1).map(c => c.volume).filter(v => v > 0);
        const mediaVolume = volumePrecedente.length
            ? volumePrecedente.reduce((sum, value) => sum + value, 0) / volumePrecedente.length : 0;
        const confrontoVolume = mediaVolume > 0
            ? `${(volume / mediaVolume).toFixed(2)}x la media delle ${volumePrecedente.length} candele precedenti`
            : 'media non disponibile per questo intervallo';

        const direzione = deviazione < 0 ? "sotto" : "sopra";

        consoleBox.innerHTML = `
            <div class="report-section">
                <div class="report-title">Analisi tecnica VWAP</div>
                <div class="report-item" style="border-left-color:var(--line-strong);"><strong>Fonte dati:</strong> ${escapeHtml(fonte)}</div>
                <div class="report-item ${Math.abs(deviazione) > soglia ? 'danger' : ''}">
                    <strong>Estensione:</strong> Il prezzo di ${escapeHtml(ticker)} si trova ${direzione} il VWAP del timeframe [${escapeHtml(tf)}].
                    Deviazione ${deviazione.toFixed(2)}%; ${Math.abs(deviazione) > soglia ? 'supera la soglia configurata' : 'resta entro la soglia configurata'} (${soglia}%).
                </div>
                <div class="report-item success">
                    <strong>Volume ultima candela:</strong> ${volume.toLocaleString('it-IT')} (${confrontoVolume}). Il volume delle candele non identifica da solo aggressore, assorbimento o flussi istituzionali.
                </div>
            </div>
            <div class="report-section">
                <div class="report-title">ℹ️ CONTESTO</div>
                <div class="report-item">Osservazione descrittiva, non una previsione né una conferma di edge. R/R configurato per il backtest: 1:${rr}. Il feed può essere ritardato; verifica i dati presso il tuo broker prima di qualsiasi decisione.</div>
            </div>`;

        ultimaAnalisi = { ticker, timeframe: tf, prezzo, deviazione, volume };
        document.getElementById('btnSalva').disabled = false;

        let esameAttivo = document.getElementById('esameCoscienza').checked;
        if (esameAttivo) {
            const idEsame = 'esame-' + Date.now();
            consoleBox.innerHTML += `
                <div class="report-section" id="${idEsame}">
                    <div class="report-title">Analisi macro AI (facoltativa)</div>
                    <div class="report-item" style="border-left-color: var(--accent); background: var(--accent-soft);">
                        <em>Generazione dialogo interiore dell'AI... Rilevamento notizie macro in corso...</em>
                    </div>
                </div>`;
            
            setTimeout(async () => {
                try {
                    let notizieTesto = "Nessuna notizia recente caricata.";
                    const newsWrap = document.getElementById('investingNewsWrap');
                    if (newsWrap && newsWrap.innerText && !newsWrap.innerText.includes("non disponibili")) {
                        notizieTesto = newsWrap.innerText.split('\n').slice(0, 15).join(' | ');
                    }

                    const promptEsame = `Fai un "esame di coscienza" dialettico e dettagliato per il ticker ${ticker} sul timeframe ${tf}.
Dati correnti:
- Prezzo: $${prezzo.toLocaleString('en-US')}
- Deviazione dal VWAP: ${deviazione.toFixed(2)}%
- Soglia impostata: ${soglia}%
- Volume attuale: ${volume.toLocaleString('en-US')}
- Fonte e timestamp: ${fonte}
- Notizie macro economiche recenti: ${notizieTesto}

Istruzioni per l'auto-dialogo dell'AI:
1. Distingui sempre i dati osservati dalle interpretazioni e ricorda che il feed può essere ritardato.
2. Confronta le notizie macroeconomiche con il movimento, senza attribuire loro causalità non dimostrata.
3. Non dedurre aggressore, assorbimento istituzionale o order flow dal solo volume OHLCV; il VWAP mostrato è una stima su candele, non tick-by-tick.
4. Non assegnare probabilità, dichiarare un edge o presentare la soglia come anomalia statistica senza un test adeguato. Concludi indicando i limiti e i rischi di interpretazione.
IMPORTANTE: Sii analitica ma ben dosata nel volume di testo (componi esattamente 3 scambi D/R completi). Assicurati assolutamente di concludere ogni frase, chiudere i periodi e non lasciare mai frasi a metà o risposte incomplete.`;

                    const risposta = await inviaRichiestaAICopilot(promptEsame, {
                        level: 'deep',
                        format: 'free'
                    });
                    
                    const divEsame = document.getElementById(idEsame);
                    if (divEsame) {
                        divEsame.innerHTML = `
                            <div class="report-title">Analisi macro AI (facoltativa)</div>
                            <div class="report-item success" style="white-space: pre-wrap; font-family: inherit; font-size: 13px; line-height: 1.6; max-height: 380px; overflow-y: auto; overflow-x: auto; padding-right: 12px;">${escapeHtml(risposta)}</div>`;
                    }
                } catch (err) {
                    const divEsame = document.getElementById(idEsame);
                    if (divEsame) {
                        divEsame.innerHTML = `
                            <div class="report-title">Analisi macro AI (facoltativa)</div>
                            <div class="report-item danger">
                                Impossibile completare l'esame di coscienza dell'AI: <code>${escapeHtml(err.message)}</code>. <br>
                                <span class="placeholder-text" style="font-size:12px;">Verifica che le chiavi Supabase siano configurate come Secrets nelle Edge Functions del tuo progetto Supabase.</span>
                            </div>`;
                    }
                }
            }, 100);
        }

    } else if (tipo === 'backtest') {
        await eseguiBacktestDaDati(ticker, tf, soglia, rr);
    } else if (tipo === 'salva') {
        salvaNelDiario();
    }
}

function salvaNelDiario() {
    if (!ultimaAnalisi) { toast("Genera prima un'Analisi Completa.", 'error'); return; }
    apriModale({
        titolo: 'Come ti senti rispetto a questo mercato?',
        campi: [{ id: 'stato', label: 'Stato Emotivo', tipo: 'select', valore: 'Non Specificato', opzioni: ['Disciplinato', 'Calmo', 'Ansioso', 'FOMO', 'Euforico', 'Frustrato', 'Non Specificato'] }],
        testoConferma: 'Archivia',
        onConferma: (v) => eseguiSalvataggioDiario(v.stato)
    });
}

async function eseguiSalvataggioDiario(statoEmotivo) {
    const consoleBox = document.getElementById('outputConsole');
    try {
        const { error } = await sb.from('diario_trading').insert({
            ticker: ultimaAnalisi.ticker, timeframe: ultimaAnalisi.timeframe,
            prezzo_ingresso: ultimaAnalisi.prezzo, distanza_vwap: ultimaAnalisi.deviazione,
            volume_tick: ultimaAnalisi.volume, stato_emotivo: statoEmotivo, report_ai: consoleBox.innerText
        });
        if (error) throw error;
        toast('Report per ' + ultimaAnalisi.ticker + ' archiviato su Supabase!', 'success');
    } catch (e) {
        toast('Impossibile salvare su Supabase: ' + e.message, 'error');
    }
}

/* ============ TRADING JOURNAL ============ */
function inizializzaModuloDiario() {
    const form = document.getElementById('journalTradeForm');
    const timeInput = document.getElementById('journalEntryTime');
    if (timeInput && !timeInput.value) {
        const localNow = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
        timeInput.value = localNow.toISOString().slice(0, 16);
    }
    if (form && form.dataset.listenersReady !== 'true') {
        ['journalEntryPrice', 'journalStopLoss', 'journalTakeProfit', 'journalDirection'].forEach(id => {
            document.getElementById(id)?.addEventListener('input', aggiornaRRPianificato);
            document.getElementById(id)?.addEventListener('change', aggiornaRRPianificato);
        });
        form.dataset.listenersReady = 'true';
    }
    aggiornaCampiEsitoDiario();
    aggiornaRRPianificato();
}

function aggiornaCampiEsitoDiario() {
    const isClosed = document.getElementById('journalResult')?.value !== 'open';
    const exitInput = document.getElementById('journalExitPrice');
    const pnlInput = document.getElementById('journalPnl');
    if (exitInput) {
        exitInput.disabled = !isClosed;
        exitInput.required = isClosed;
    }
    if (pnlInput) {
        pnlInput.disabled = !isClosed;
        pnlInput.required = isClosed;
    }
}

function calcolaRRPianificato(direction, entry, stop, target) {
    if (![entry, stop, target].every(Number.isFinite) || entry <= 0 || stop <= 0 || target <= 0) return null;
    const risk = direction === 'long' ? entry - stop : stop - entry;
    const reward = direction === 'long' ? target - entry : entry - target;
    if (risk <= 0 || reward <= 0) return null;
    return reward / risk;
}

function aggiornaRRPianificato() {
    const direction = document.getElementById('journalDirection')?.value;
    const entry = Number(document.getElementById('journalEntryPrice')?.value);
    const stop = Number(document.getElementById('journalStopLoss')?.value);
    const target = Number(document.getElementById('journalTakeProfit')?.value);
    const rr = calcolaRRPianificato(direction, entry, stop, target);
    const output = document.getElementById('journalRiskReward');
    if (output) output.textContent = `R/R pianificato: ${rr == null ? '— (controlla entry, stop e target)' : `1:${rr.toFixed(2)}`}`;
}

function formatJournalPrice(value) {
    return value == null || !Number.isFinite(Number(value))
        ? '—'
        : Number(value).toLocaleString('it-IT', { maximumFractionDigits: 8 });
}

function formatJournalPnl(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    const amount = Number(value);
    return `${amount > 0 ? '+' : ''}${amount.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function salvaTradeJournal(event) {
    event.preventDefault();
    const form = document.getElementById('journalTradeForm');
    const button = document.getElementById('journalSaveButton');
    if (button.disabled) return;
    const fields = new FormData(form);
    const ticker = String(fields.get('ticker') || '').trim().toUpperCase();
    const direction = String(fields.get('direction') || '');
    const entry = Number(fields.get('entry_price'));
    const stopRaw = String(fields.get('stop_loss') || '').trim();
    const targetRaw = String(fields.get('take_profit') || '').trim();
    const stop = stopRaw ? Number(stopRaw) : null;
    const target = targetRaw ? Number(targetRaw) : null;
    const result = String(fields.get('result') || 'open');
    const exitRaw = String(fields.get('exit_price') || '').trim();
    const pnlRaw = String(fields.get('pnl') || '').trim();
    const exitPrice = exitRaw ? Number(exitRaw) : null;
    const pnl = pnlRaw ? Number(pnlRaw) : null;
    const entryTime = new Date(String(fields.get('entry_time') || ''));
    const rr = calcolaRRPianificato(direction, entry, stop, target);

    if (!['long', 'short'].includes(direction) || !['open', 'win', 'loss', 'breakeven'].includes(result)) {
        toast('Direzione o esito del trade non validi.', 'error');
        return;
    }
    if (!/^[A-Z0-9][A-Z0-9.^=_-]{0,23}$/.test(ticker)) {
        toast('Inserisci un ticker valido (lettere, numeri, punto, trattino o underscore).', 'error');
        return;
    }
    if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(entryTime.getTime()) || entryTime.getTime() > Date.now()) {
        toast('Inserisci un prezzo di ingresso e una data validi.', 'error');
        return;
    }
    if ((stop !== null && (!Number.isFinite(stop) || stop <= 0))
        || (target !== null && (!Number.isFinite(target) || target <= 0))) {
        toast('Stop loss e target devono essere prezzi positivi.', 'error');
        return;
    }
    if (stop !== null && (direction === 'long' ? stop >= entry : stop <= entry)) {
        toast('Lo stop loss deve essere sotto l’entry per un long e sopra per uno short.', 'error');
        return;
    }
    if (target !== null && (direction === 'long' ? target <= entry : target >= entry)) {
        toast('Il target deve essere sopra l’entry per un long e sotto per uno short.', 'error');
        return;
    }
    if (result !== 'open') {
        if (!Number.isFinite(exitPrice) || exitPrice <= 0 || !Number.isFinite(pnl)) {
            toast('Per un trade chiuso inserisci prezzo di uscita e P&L realizzato.', 'error');
            return;
        }
        if ((result === 'win' && pnl <= 0) || (result === 'loss' && pnl >= 0) || (result === 'breakeven' && pnl !== 0)) {
            toast('L’esito selezionato non coincide con il segno del P&L inserito.', 'error');
            return;
        }
    }
    if (result === 'open' && (exitPrice !== null || pnl !== null)) {
        toast('Per registrare prezzo di uscita o P&L, seleziona un esito chiuso.', 'error');
        return;
    }

    const screenshotUrl = String(fields.get('screenshot_url') || '').trim();
    if (screenshotUrl) {
        try {
            if (new URL(screenshotUrl).protocol !== 'https:') throw new Error();
        } catch {
            toast('Il link allo screenshot deve usare HTTPS.', 'error');
            return;
        }
    }
    button.disabled = true;
    try {
        const { data: { session } = {}, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw Error(`Sessione non verificabile: ${sessionError.message}`);
        if (!session?.user) throw Error('Accedi per salvare un trade nel Journal.');
        const { data: savedTrade, error } = await sb.from('journals').insert({
            user_id: session.user.id,
            ticker,
            direction,
            timeframe: fields.get('timeframe') || '',
            strategy_name: String(fields.get('strategy_name') || '').trim(),
            entry_time: entryTime.toISOString(),
            entry_price: entry,
            stop_loss: stop,
            take_profit: target,
            risk_reward: rr,
            session_tag: fields.get('session_tag') || null,
            emotional_state: fields.get('emotional_state') || 'Non Specificato',
            result,
            exit_price: exitPrice,
            pnl,
            mistake_tag: String(fields.get('mistake_tag') || '').trim() || null,
            screenshot_url: screenshotUrl || null,
            notes: String(fields.get('notes') || '').trim() || null
        }).select('id').single();
        if (error) throw error;
        form.reset();
        inizializzaModuloDiario();
        toast('Trade salvato nel Journal.', 'success');
        await caricaDiario({ refreshDebrief: true });
        await notificaPersonale(
            'journal',
            `Trade registrato: ${ticker}`,
            `${direction.toUpperCase()} · apri OmniTrade per consultare i dettagli.`,
            'journal',
            savedTrade.id
        );
    } catch (error) {
        toast(`Trade non salvato: ${error.message}`, 'error');
    } finally {
        button.disabled = false;
    }
}

async function notificaPersonale(category, title, body, resourceType, resourceId) {
    try {
        const deviceId = getPushDeviceId();
        const { data: { session }, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) return;
        const { data: devices, error: deviceError } = await sb.from('push_subscriptions')
            .select('device_id')
            .eq('user_id', session.user.id)
            .eq('enabled', true)
            .contains('categories', [category])
            .neq('device_id', deviceId)
            .limit(1);
        if (deviceError) throw deviceError;
        if (!devices?.length) return;
        const { data, error } = await sb.functions.invoke('push-notifications', {
            body: {
                category,
                title,
                body,
                resourceType,
                resourceId,
                excludeDeviceId: deviceId
            }
        });
        if (error) throw error;
        if (data?.failed && !data.delivered) {
            toast('Dati salvati, ma l’invio Push agli altri dispositivi non è riuscito.', 'error');
        }
    } catch (error) {
        console.error('[Web Push] Notifica personale non inviata:', error);
        toast(`Dati salvati; notifica Push non inviata: ${error.message}`, 'error');
    }
}

async function caricaDiario({ refreshDebrief = false } = {}) {
    await Promise.all([caricaTradeJournal({ refreshDebrief }), caricaReportAnalisi()]);
}

function journalHasRealizedPnl(trade) {
    return ['win', 'loss', 'breakeven'].includes(trade.result) && Number.isFinite(recordedNumber(trade.pnl));
}

async function loadJournalRows() {
    const fields = 'id,ticker,direction,timeframe,strategy_name,entry_time,entry_price,stop_loss,take_profit,risk_reward,exit_price,pnl,result,session_tag,emotional_state,mistake_tag,notes,screenshot_url';
    const rows = [];
    for (let offset = 0; offset <= 20000; offset += 500) {
        const { data, error } = await sb.from('journals').select(fields)
            .order('entry_time', { ascending: false }).order('id').range(offset, offset + 499);
        if (error) throw error;
        if (!Array.isArray(data)) throw Error('Risposta Journal non valida.');
        rows.push(...data);
        if (rows.length > 20000) throw Error('Archivio Journal oltre 20.000 righe.');
        if (data.length < 500) return rows;
    }
}

let journalRequestId = 0;
async function caricaTradeJournal({ refreshDebrief = false } = {}) {
    const requestId = ++journalRequestId;
    const wrap = document.getElementById('diarioWrap');
    const elDisc = document.getElementById('kpiDisciplina');
    const elEmotion = document.getElementById('kpiErroreFrequente');
    const elDisciplinedPnl = document.getElementById('kpiPnlDisciplinato');
    const elBiasPnl = document.getElementById('kpiPnlPersoErrori');
    if (!wrap) return;
    if (elDisc) elDisc.textContent = '—';
    if (elEmotion) elEmotion.textContent = '—';
    if (elDisciplinedPnl) elDisciplinedPnl.textContent = '—';
    if (elBiasPnl) elBiasPnl.textContent = '—';
    wrap.innerHTML = '<div class="skeleton" style="height:140px;"></div>';
    try {
        const trades = await loadJournalRows();
        if (requestId !== journalRequestId) return;
        const journalSnapshot = costruisciTraderMemory(trades);
        journalSnapshot.loadedAt = Date.now();
        window.omnitradeJournalSnapshot = journalSnapshot;
        delete window.omnitradeJournalContextError;
        renderTraderMemory(journalSnapshot);
        const recordedEmotions = trades.map(trade => trade.emotional_state)
            .filter(state => state && state !== 'Non Specificato');
        if (recordedEmotions.length) {
            const calmCount = recordedEmotions.filter(state => state === 'Disciplinato' || state === 'Calmo').length;
            if (elDisc) elDisc.textContent = `${Math.round(calmCount / recordedEmotions.length * 100)}%`;
            const frequencies = new Map();
            recordedEmotions.forEach(state => frequencies.set(state, (frequencies.get(state) || 0) + 1));
            const [mostFrequent, count] = [...frequencies.entries()].sort((a, b) => b[1] - a[1])[0];
            if (elEmotion) elEmotion.textContent = `${mostFrequent} (${count})`;
        } else {
            if (elDisc) elDisc.textContent = 'N/D';
            if (elEmotion) elEmotion.textContent = 'Nessun dato';
        }
        const closedWithPnl = trades.filter(journalHasRealizedPnl);
        const pnlSum = group => closedWithPnl
            .filter(group)
            .reduce((sum, trade) => sum + Number(trade.pnl), 0);
        const disciplinedPnl = pnlSum(trade => ['Disciplinato', 'Calmo'].includes(trade.emotional_state));
        const biasPnl = pnlSum(trade => ['Ansioso', 'FOMO', 'Euforico', 'Frustrato'].includes(trade.emotional_state));
        if (elDisciplinedPnl) elDisciplinedPnl.textContent = closedWithPnl.some(trade => ['Disciplinato', 'Calmo'].includes(trade.emotional_state)) ? formatJournalPnl(disciplinedPnl) : 'N/D';
        if (elBiasPnl) elBiasPnl.textContent = closedWithPnl.some(trade => ['Ansioso', 'FOMO', 'Euforico', 'Frustrato'].includes(trade.emotional_state)) ? formatJournalPnl(biasPnl) : 'N/D';

        if (!trades.length) {
            wrap.innerHTML = '<p class="placeholder-text">Nessun trade registrato. Aggiungi la prima operazione per iniziare a costruire statistiche basate sui tuoi dati.</p>';
            await generaDailyDebrief({ automatic: true, trades, force: refreshDebrief });
            return;
        }
        // Keep older open trades actionable; constrain only the completed history.
        let closedShown = 0;
        const rows = trades.filter(trade => trade.result === 'open' || closedShown++ < 100).map(trade => {
            const date = trade.entry_time ? new Date(trade.entry_time).toLocaleString('it-IT') : '—';
            let screenshot = '';
            try {
                const url = new URL(trade.screenshot_url);
                if (url.protocol === 'https:') screenshot = `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">Screenshot</a>`;
            } catch {}
            const notes = trade.notes ? `<details><summary>Note</summary><span>${escapeHtml(trade.notes)}</span></details>` : '—';
            return `<tr>
                <td>${escapeHtml(date)}</td>
                <td><strong>${escapeHtml(trade.ticker || '—')}</strong><br>${escapeHtml(trade.direction || '')}</td>
                <td>${escapeHtml(trade.strategy_name || '—')}<br>${escapeHtml(trade.timeframe || '')}</td>
                <td>${formatJournalPrice(trade.entry_price)}<br><small>SL ${formatJournalPrice(trade.stop_loss)} · TP ${formatJournalPrice(trade.take_profit)}</small></td>
                <td>${formatJournalPrice(trade.exit_price)}</td>
                <td>${trade.risk_reward == null ? '—' : `1:${formatJournalPrice(trade.risk_reward)}`}</td>
                <td>${escapeHtml(formatJournalPnl(trade.pnl))}<br>${escapeHtml(trade.result || 'open')}</td>
                <td>${escapeHtml(trade.emotional_state || 'Non Specificato')}<br><small>${escapeHtml(trade.mistake_tag || '')}</small></td>
                <td>${escapeHtml(trade.session_tag || '—')}</td>
                <td>${notes}<br>${screenshot}${trade.result==='open'?'<br><button class="btn-sec" data-journal-close="'+escapeHtml(trade.id)+'">Chiudi trade</button>':''}</td>
            </tr>`;
        }).join('');
        wrap.innerHTML = `<div class="table-scroll"><table><thead><tr><th>Ingresso</th><th>Asset / direzione</th><th>Strategia / TF</th><th>Entry / rischio</th><th>Uscita</th><th>R/R piano</th><th>P&amp;L / esito</th><th>Stato / pattern</th><th>Sessione</th><th>Revisione</th></tr></thead><tbody>${rows}</tbody></table></div>`;
        wrap.querySelectorAll('[data-journal-close]').forEach(button=>button.addEventListener('click',()=>chiudiTradeJournal(button.dataset.journalClose)));
        await generaDailyDebrief({ automatic: true, trades, force: refreshDebrief });
    } catch (error) {
        if (requestId !== journalRequestId) return;
        window.omnitradeJournalSnapshot = null;
        window.omnitradeJournalContextError = error.message;
        const memoryOutput = document.getElementById('traderMemoryOutput');
        if (memoryOutput) memoryOutput.innerHTML = `<p class="placeholder-text">Trader Memory non disponibile: ${escapeHtml(error.message)}.</p>`;
        wrap.innerHTML = `<p class="placeholder-text">Impossibile caricare il Journal (${escapeHtml(error.message)}). Verifica che la migration del diario sia stata applicata e che le policy RLS consentano l’accesso al proprietario.</p>`;
    }
}

function journalClosingValues(exit,pnl){
    if(!Number.isFinite(exit)||exit<=0||!Number.isFinite(pnl))throw Error('Inserisci prezzo di uscita e P&L netto validi.');
    return {exit_price:exit,pnl,result:pnl>0?'win':pnl<0?'loss':'breakeven'};
}
function chiudiTradeJournal(id){
    apriModale({titolo:'Chiudi trade nel Journal',campi:[
        {id:'exit',label:'Prezzo di uscita',tipo:'number',valore:''},
        {id:'pnl',label:'P&L netto USD (inserito dal broker)',tipo:'number',valore:''}
    ],testoConferma:'Registra chiusura',onConferma:async v=>{
        try{
            if(String(v.exit??'').trim()===''||String(v.pnl??'').trim()==='')throw Error('Compila entrambi i campi.');
            const values=journalClosingValues(Number(v.exit),Number(v.pnl));
            const {data,error}=await sb.from('journals').update(values).eq('id',id).eq('result','open').select('id').maybeSingle();
            if(error)throw error;
            if(!data)throw Error('Trade già chiuso o non disponibile.');
            window.omnitradeJournalSnapshot=null;
            await caricaDiario({refreshDebrief:true});
            toast('Chiusura registrata.','success');
        }catch(error){toast(error.message,'error');}
    }});
}
function costruisciTraderMemory(trades) {
    const closedTrades = trades.filter(journalHasRealizedPnl);
    const groupBy = key => {
        const groups = new Map();
        closedTrades.forEach(trade => {
            const value = String(trade[key] || '').trim();
            if (!value) return;
            const group = groups.get(value) || { name: value, count: 0, wins: 0, pnl: 0 };
            group.count += 1;
            group.wins += Number(trade.pnl) > 0 ? 1 : 0;
            group.pnl += Number(trade.pnl);
            groups.set(value, group);
        });
        return [...groups.values()].map(group => ({
            ...group,
            averagePnl: group.pnl / group.count,
            winRate: group.wins / group.count * 100
        }));
    };
    const strategies = groupBy('strategy_name');
    const sessions = groupBy('session_tag');
    const strategySessionGroups = new Map();
    closedTrades.forEach(trade => {
        if (!trade.strategy_name || !trade.session_tag) return;
        const name = `${trade.strategy_name} · ${trade.session_tag}`;
        const group = strategySessionGroups.get(name) || { name, count: 0, wins: 0, pnl: 0 };
        group.count += 1;
        group.wins += Number(trade.pnl) > 0 ? 1 : 0;
        group.pnl += Number(trade.pnl);
        strategySessionGroups.set(name, group);
    });
    const strategySessions = [...strategySessionGroups.values()].map(group => ({
        ...group,
        averagePnl: group.pnl / group.count,
        winRate: group.wins / group.count * 100
    }));
    const mistakes = new Map();
    trades.forEach(trade => {
        const mistake = String(trade.mistake_tag || '').trim();
        if (!mistake) return;
        const item = mistakes.get(mistake) || { name: mistake, count: 0, closedCount: 0, pnl: 0 };
        item.count += 1;
        if (journalHasRealizedPnl(trade)) {
            item.closedCount += 1;
            item.pnl += Number(trade.pnl);
        }
        mistakes.set(mistake, item);
    });
    const comparable = groups => groups.filter(group => group.count >= 3);
    const bestOf = groups => comparable(groups).sort((a, b) => b.averagePnl - a.averagePnl)[0] || null;
    const worstOf = groups => comparable(groups).sort((a, b) => a.averagePnl - b.averagePnl)[0] || null;
    return {
        sampleSize: trades.length,
        closedCount: closedTrades.length,
        winRate: closedTrades.length
            ? closedTrades.filter(trade => Number(trade.pnl) > 0).length / closedTrades.length * 100
            : null,
        realizedPnl: closedTrades.reduce((sum, trade) => sum + Number(trade.pnl), 0),
        bestStrategy: bestOf(strategies),
        worstStrategy: worstOf(strategies),
        bestSession: bestOf(sessions),
        worstSession: worstOf(sessions),
        bestPattern: bestOf(strategySessions),
        worstPattern: worstOf(strategySessions),
        recurringMistakes: [...mistakes.values()].sort((a, b) => b.count - a.count).slice(0, 3),
        todayTrades: trades.filter(trade => dataLocaleIso(trade.entry_time) === dataLocaleIso()).map(trade => ({
            date: trade.entry_time,
            ticker: trade.ticker,
            direction: trade.direction,
            strategy: trade.strategy_name,
            session: trade.session_tag,
            result: trade.result,
            pnl: trade.pnl == null ? null : Number(trade.pnl),
            emotionalState: trade.emotional_state,
            mistake: trade.mistake_tag,
            notes: String(trade.notes || '').slice(0, 180)
        })),
        recentTrades: trades.slice(0, 12).map(trade => ({
            date: trade.entry_time,
            ticker: trade.ticker,
            direction: trade.direction,
            strategy: trade.strategy_name,
            session: trade.session_tag,
            result: trade.result,
            pnl: trade.pnl == null ? null : Number(trade.pnl),
            emotionalState: trade.emotional_state,
            mistake: trade.mistake_tag,
            notes: String(trade.notes || '').slice(0, 240)
        }))
    };
}

function renderTraderMemory(memory) {
    const output = document.getElementById('traderMemoryOutput');
    if (!output) return;
    if (!memory?.sampleSize) {
        output.innerHTML = '<p class="placeholder-text">La memoria si popolerà con le operazioni registrate nel Journal.</p>';
        return;
    }
    const formatGroup = group => group
        ? `${escapeHtml(group.name)} · ${group.count} trade · P&amp;L medio ${escapeHtml(formatJournalPnl(group.averagePnl))}`
        : 'Servono almeno 3 trade chiusi per gruppo.';
    const mistakes = memory.recurringMistakes.length
        ? memory.recurringMistakes.map(item => `<li>${escapeHtml(item.name)} · ${item.count} occorrenze</li>`).join('')
        : '<li>Nessun errore/pattern registrato.</li>';
    output.innerHTML = `
        <div class="trader-memory-grid">
            <div class="trader-memory-card"><span class="kpi-label">Campione caricato</span><strong>${memory.sampleSize} trade · ${memory.closedCount} chiusi</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">P&amp;L realizzato / Win rate</span><strong>${escapeHtml(formatJournalPnl(memory.realizedPnl))} · ${memory.winRate == null ? 'N/D' : `${memory.winRate.toFixed(1)}%`}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Strategia con media migliore</span><strong>${formatGroup(memory.bestStrategy)}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Strategia con media peggiore</span><strong>${formatGroup(memory.worstStrategy)}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Sessione con media migliore</span><strong>${formatGroup(memory.bestSession)}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Sessione con media peggiore</span><strong>${formatGroup(memory.worstSession)}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Pattern strategia/sessione migliore</span><strong>${formatGroup(memory.bestPattern)}</strong></div>
            <div class="trader-memory-card"><span class="kpi-label">Pattern/errori più registrati</span><ul>${mistakes}</ul></div>
        </div>
        <p class="placeholder-text">Statistiche sugli ultimi ${memory.sampleSize} trade caricati; confronti per gruppo mostrati solo con almeno 3 trade. Correlazioni descrittive, non prova di causalità o vantaggio futuro.</p>`;
}

async function caricaReportAnalisi() {
    const wrap = document.getElementById('analysisJournalWrap');
    if (!wrap) return;
    try {
        const { data, error } = await sb.from('diario_trading')
            .select('data_ora,ticker,timeframe,prezzo_ingresso,distanza_vwap,stato_emotivo,report_ai')
            .order('data_ora', { ascending: false })
            .limit(40);
        if (error) throw error;
        if (!data?.length) {
            wrap.innerHTML = '<p class="placeholder-text">Non ci sono report di analisi archiviati.</p>';
            return;
        }
        const rows = data.map(report => {
            const rawDeviation = report.distanza_vwap == null ? null : Number(report.distanza_vwap);
            const deviation = rawDeviation == null || !Number.isFinite(rawDeviation)
                ? '—'
                : `${rawDeviation >= 0 ? '+' : ''}${rawDeviation.toFixed(2)}%`;
            return `<tr>
                <td>${escapeHtml(report.data_ora || '—')}</td><td>${escapeHtml(report.ticker || '—')}</td>
                <td>${escapeHtml(report.timeframe || '—')}</td><td>${formatJournalPrice(report.prezzo_ingresso)}</td>
                <td>${escapeHtml(deviation)}</td><td>${escapeHtml(report.stato_emotivo || 'Non Specificato')}</td>
                <td><details><summary>Apri report</summary><pre style="white-space:pre-wrap; max-width:700px;">${escapeHtml(report.report_ai || 'Report non disponibile')}</pre></details></td>
            </tr>`;
        }).join('');
        wrap.innerHTML = `<div class="table-scroll"><table><thead><tr><th>Data</th><th>Asset</th><th>TF</th><th>Prezzo analizzato</th><th>Dev. VWAP</th><th>Stato</th><th>Contenuto</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    } catch (error) {
        wrap.innerHTML = `<p class="placeholder-text">Report di analisi non disponibili: ${escapeHtml(error.message)}.</p>`;
    }
}

/* ============ GLOSSARIO ============ */
function caricaGlossario() {
    const grid = document.getElementById('glossarioGrid');
    grid.innerHTML = '<div class="skeleton" style="height:200px; grid-column:1/-1;"></div>';
    grid.innerHTML = GLOSSARIO_FALLBACK.map((t, index) => `
        <div class="card" style="display:flex; flex-direction:column; justify-content:space-between;">
            <div>
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
                    <div class="card-title" style="margin-bottom:0;">${escapeHtml(t.termine)}</div>
                    <span class="badge-emotion" style="background:var(--bg-raised); color:var(--accent); font-size:12px; border:1px solid var(--line);">${escapeHtml(t.categoria)}</span>
                </div>
                <div class="card-def" style="margin-bottom:12px; font-size:13px; line-height:1.5;">${escapeHtml(t.definizione)}</div>
                ${t.formula ? `
                    <div style="background:rgba(0,0,0,0.3); border:1px solid var(--line); border-radius:6px; padding:8px 10px; margin-bottom:14px;">
                        <span style="font-size:12px; color:var(--text-2); font-weight:500;">Formula / Regola:</span>
                        <div style="font-size:13px; color:var(--text); margin-top:2px;"><code>${escapeHtml(t.formula)}</code></div>
                    </div>` : ''}
            </div>
            ${t.configBacktest ? `
                <button class="btn-sec" style="width:100%; padding:9px 12px; font-size:14px; font-weight:600; display:flex; align-items:center; justify-content:center; gap:6px;" onclick="lanciaBacktestRapidoGlossario(${index})">
                    ${window.omniTradeIcon('zap', 16)} Avvia backtest strategia (${t.configBacktest.ticker})
                </button>` : ''}
        </div>`).join('');
}

function lanciaBacktestRapidoGlossario(index) {
    const t = GLOSSARIO_FALLBACK[index];
    if (!t || !t.configBacktest) return;
    const cfg = t.configBacktest;

    // Imposta parametri nella Dashboard
    const elTicker = document.getElementById('ticker');
    const elTf = document.getElementById('timeframe');
    const elSoglia = document.getElementById('soglia');
    const elRr = document.getElementById('rr');
    const elSession = document.getElementById('sessionFilter');

    if (elTicker) elTicker.value = cfg.ticker;
    if (elTf) elTf.value = cfg.tf;
    if (elSoglia) elSoglia.value = cfg.soglia;
    if (elRr) elRr.value = cfg.rr;
    if (elSession) elSession.value = cfg.sessione || 'ALL';

    // Passa alla view dashboard ed esegue il backtest
    const menuDashboard = document.querySelector('.menu-item[onclick*="dashboard"]');
    switchView('dashboard', menuDashboard);
    toast(`Caricata strategia "${t.termine}" [${cfg.ticker}] — Esecuzione backtest in corso...`, 'info');
    setTimeout(() => {
        lanciaAzione('backtest');
    }, 200);
}

/* ============ STRATEGY BUILDER (VISUAL & AI GENERATOR) ============ */
let strategiaCorrenteId = null;
let strategiePersonali = [];

function inizializzaBuilderView() {
    caricaStrategiePersonali();
}

function aggiungiCondizioneVisuale() {
    const container = document.getElementById('visualRulesContainer');
    if (!container) return;
    const div = document.createElement('div');
    div.className = 'rule-card';
    div.style.cssText = 'background:rgba(255,255,255,0.02); border:1px solid var(--line); border-radius:8px; padding:12px; display:flex; gap:12px; align-items:center; flex-wrap:wrap;';
    div.innerHTML = `
        <span style="font-weight:600; color:var(--accent); font-size:12px;">AND (Filtro):</span>
        <select class="rule-indicator" aria-label="Indicatore della condizione" style="width:auto; padding:8px 10px; font-size:14px;">
            <option value="VOLUME_TICK" selected>Volume candela / media 20</option>
            <option value="VWAP_DEV">Deviazione VWAP assoluta (%)</option>
            <option value="LIQUIDITY_SWEEP">Sweep OHLC (10 candele, %)</option>
        </select>
        <select class="rule-operator" aria-label="Operatore della condizione" style="width:auto; padding:8px 10px; font-size:14px;">
            <option value="GREATER" selected>&gt; Maggiore di</option>
            <option value="LESS">&lt; Minore di</option>
            <option value="CROSSES">Incrocia soglia</option>
        </select>
        <input type="number" class="rule-value" aria-label="Valore soglia della condizione" value="2.0" step="0.1" style="width:90px; padding:8px 10px; font-size:14px;">
        <select class="rule-session" aria-label="Sessione"><option value="ALL">Tutte</option><option value="TOKYO">Tokyo</option><option value="LONDON">Londra</option><option value="NEW_YORK">New York</option><option value="LONDON_NY_OVERLAP">Overlap</option></select>
        <button class="btn-sec" style="padding:6px 10px; font-size:14px; color:var(--down); border-color:var(--line-strong);" onclick="this.parentElement.remove()">${window.omniTradeIcon('x', 16)} Rimuovi</button>
    `;
    container.appendChild(div);
}

function raccogliStrategiaCorrente() {
    const nome = document.getElementById('stratNome').value.trim() || 'Strategia Quantitativa';
    const categoria = document.getElementById('stratCategoria').value;
    const asset = document.getElementById('stratAsset').value.trim() || 'BTC-USD';
    const timeframe = document.getElementById('stratTimeframe').value.trim().toLowerCase();
    const direzione = document.getElementById('thenDirezione').value;
    const tp = document.getElementById('thenTakeProfit').value;
    const sl = document.getElementById('thenStopLoss').value;

    const regoleIF = [];
    document.querySelectorAll('#visualRulesContainer .rule-card').forEach(card => {
        const ind = card.querySelector('.rule-indicator')?.value;
        const op = card.querySelector('.rule-operator')?.value;
        const val = parseFloat(card.querySelector('.rule-value')?.value || '0');
        const sess = card.querySelector('.rule-session')?.value || 'ALL';
        regoleIF.push({ indicatore: ind, operatore: op, valore: val, sessione: sess });
    });

    return {
        schema_version: 1,
        condition_mode: document.getElementById('stratConditionMode').value,
        sequence_bars: Number(document.getElementById('stratSequenceBars').value),
        nome,
        categoria,
        descrizione: document.getElementById('stratDescrizione')?.value.trim() || '',
        is_public: document.getElementById('stratPublic')?.checked || false,
        asset,
        timeframe,
        regole_if: regoleIF,
        gestione_then: { direzione, take_profit: tp, stop_loss: sl },
        creato_il: new Date().toISOString()
    };
}

function parseStrategyDocument(text) {
    if (typeof text !== 'string' || text.length > 65536) throw Error('Il documento supera il limite di 64 KiB.');
    const config = JSON.parse(text);
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('Atteso un oggetto JSON di strategia.');
    const allowed = ['schema_version','condition_mode','sequence_bars','nome','categoria','descrizione','asset','timeframe',
        'regole_if','gestione_then','creato_il','is_public'];
    const extra = Object.keys(config).find(key => !allowed.includes(key));
    if (extra) throw Error('Campo non supportato: ' + extra);
    for (const [field, max] of Object.entries({nome:120, categoria:100, asset:40, timeframe:8})) {
        if (typeof config[field] !== 'string' || !config[field].trim() || config[field].length > max) {
            throw Error('Campo non valido: ' + field);
        }
    }
    if (config.descrizione !== undefined && (typeof config.descrizione !== 'string' || config.descrizione.length > 8000)) {
        throw Error('Campo non valido: descrizione');
    }
    yahooMarketSymbol(config.asset);
    config.timeframe = config.timeframe.trim().toLowerCase();
    if (!intervalloBacktestSecondi(config.timeframe)) throw Error('Il Builder richiede un timeframe intraday da 1m a 4h.');
    validateBuilderStrategy(config);
    if (config.regole_if.some(rule => Object.keys(rule).some(key => !['indicatore','operatore','valore','sessione'].includes(key))) ||
        Object.keys(config.gestione_then).some(key => !['direzione','take_profit','stop_loss'].includes(key))) {
        throw Error('Il documento contiene parametri di esecuzione non supportati.');
    }
    return { ...config, schema_version: 1, condition_mode: config.condition_mode ?? 'AND', is_public: false };
}

async function caricaFileStrategia(input) {
    const file = input.files?.[0];
    try {
        if (!file) return;
        if (file.size > 65536) throw Error('Il file supera il limite di 64 KiB.');
        document.getElementById('strategyJsonInput').value = await file.text();
    } catch (error) {
        toast(error.message, 'error');
    } finally {
        input.value = '';
    }
}

function importaStrategiaJSON() {
    try {
        const strategy = parseStrategyDocument(document.getElementById('strategyJsonInput').value);
        applicaStrategiaNelBuilder(strategy);
        toast('Bozza privata caricata nel Builder.', 'success');
    } catch (error) {
        toast('Importazione: ' + error.message, 'error');
    }
}

function esportaStrategiaJSON() {
    const strat = raccogliStrategiaCorrente();
    try { parseStrategyDocument(JSON.stringify(strat)); }
    catch (error) { toast(error.message, 'error'); return; }
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(strat, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute("href", dataStr);
    dlAnchor.setAttribute("download", `${strat.nome.toLowerCase().replace(/\s+/g, '_')}_omnitrade.json`);
    dlAnchor.click();
    toast('Configurazione JSON esportata con successo!', 'success');
}

function applicaStrategiaNelBuilder(data, { id = null, nomeOverride = null, pubblica = false } = {}) {
    const config = data?.rules_json && typeof data.rules_json === 'object' ? data.rules_json : data;
    if (!config || typeof config !== 'object') throw new Error('La strategia selezionata non contiene un JSON valido.');
    document.getElementById('stratNome').value = nomeOverride || config.nome || data.name || 'Strategia importata';
    document.getElementById('stratCategoria').value = config.categoria || data.category || 'Mean Reversion';
    document.getElementById('stratDescrizione').value = config.descrizione || data.description || '';
    document.getElementById('stratPublic').checked = pubblica || config.is_public === true;
    document.getElementById('stratAsset').value = config.asset || 'BTC-USD';
    document.getElementById('stratTimeframe').value = config.timeframe || '15m';
    document.getElementById('stratConditionMode').value = config.condition_mode ?? 'AND';
    document.getElementById('stratSequenceBars').value = config.sequence_bars ?? 10;
    document.getElementById('thenDirezione').value = config.gestione_then?.direzione || 'contrarian';
    document.getElementById('thenTakeProfit').value = config.gestione_then?.take_profit || 'VWAP';
    document.getElementById('thenStopLoss').value = config.gestione_then?.stop_loss || '1R';
    const rules = Array.isArray(config.regole_if) && config.regole_if.length
        ? config.regole_if
        : [{ indicatore: 'VWAP_DEV', operatore: 'GREATER', valore: 1.5, sessione: 'ALL' }];
    const container = document.getElementById('visualRulesContainer');
    container.replaceChildren();
    rules.forEach((rule, index) => {
        aggiungiCondizioneVisuale();
        const card = container.lastElementChild;
        const label = card.querySelector('span');
        if (label) label.textContent = 'Condizione ' + (index + 1) + ':';
        const indicator = card.querySelector('.rule-indicator');
        const operator = card.querySelector('.rule-operator');
        const value = card.querySelector('.rule-value');
        if (indicator && Array.from(indicator.options).some(option => option.value === rule.indicatore)) indicator.value = rule.indicatore;
        if (operator && Array.from(operator.options).some(option => option.value === rule.operatore)) operator.value = rule.operatore;
        if (value) value.value = Number.isFinite(Number(rule.valore)) ? Number(rule.valore) : 1.5;
        const session = card.querySelector('.rule-session');
        if (session && Array.from(session.options).some(option => option.value === rule.sessione)) session.value = rule.sessione;
    });
    document.getElementById('stratChangelog').value = '';
    strategiaCorrenteId = id;
}

async function caricaStrategiePersonali() {
    const select = document.getElementById('savedStrategiesSelect');
    if (!select) return;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
        const list = document.getElementById('savedStrategiesList');
        if (list) list.replaceChildren(Object.assign(document.createElement('li'), {
            className: 'placeholder-text',
            textContent: 'Accedi per caricare le strategie salvate.'
        }));
        return;
    }
    const fields = 'id,name,category,description,is_public,rules_json,updated_at';
    const loadOwn = columns => sb.from('strategies').select(columns)
        .eq('user_id', session.user.id).order('updated_at', { ascending: false });
    let { data, error } = await loadOwn(fields + ',archived_at');
    if (error?.code === '42703' || error?.code === 'PGRST204') ({ data, error } = await loadOwn(fields));
    if (error) {
        select.replaceChildren(new Option('Archivio non disponibile', ''));
        const list = document.getElementById('savedStrategiesList');
        if (list) list.replaceChildren(Object.assign(document.createElement('li'), {
            className: 'placeholder-text',
            textContent: `Impossibile caricare le strategie: ${error.message}`
        }));
        const status = document.getElementById('builderLibraryStatus');
        if (status) status.textContent = `Impossibile caricare le strategie: ${error.message}`;
        return;
    }
    strategiePersonali = data || [];
    select.replaceChildren(new Option(strategiePersonali.length ? 'Seleziona una strategia…' : 'Nessuna strategia salvata', ''));
    strategiePersonali.forEach(strategy => select.add(new Option(`${strategy.name}${strategy.archived_at ? ' · archiviata' : strategy.is_public ? ' · pubblica' : ''}`, strategy.id)));
    const list = document.getElementById('savedStrategiesList');
    if (list) {
        list.replaceChildren();
        if (strategiePersonali.length === 0) {
            list.append(Object.assign(document.createElement('li'), {
                className: 'placeholder-text',
                textContent: 'Nessuna strategia salvata.'
            }));
        } else {
            strategiePersonali.forEach(strategy => {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'strategy-library-item';
                button.dataset.strategyId = strategy.id;
                button.textContent = strategy.name + (strategy.archived_at ? ' · archiviata' : '');
                button.setAttribute('aria-pressed', 'false');
                button.addEventListener('click', () => {
                    select.value = strategy.id;
                    aggiornaStrategieSelezionate();
                    caricaVersioniStrategia();
                });
                item.append(button);
                list.append(item);
            });
        }
    }
    await caricaVersioniStrategia();
}

function aggiornaStrategieSelezionate() {
    const selectedId = document.getElementById('savedStrategiesSelect')?.value;
    document.querySelectorAll('#savedStrategiesList [data-strategy-id]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.strategyId === selectedId));
    });
}

async function caricaVersioniStrategia() {
    const select = document.getElementById('savedStrategyVersionSelect');
    const strategyId = document.getElementById('savedStrategiesSelect')?.value;
    if (!select) return;
    if (!strategyId) {
        select.replaceChildren(new Option('Seleziona prima una strategia', ''));
        return;
    }
    const { data, error } = await sb.from('strategy_versions')
        .select('id,version_number,changelog,created_at')
        .eq('strategy_id', strategyId)
        .order('version_number', { ascending: false });
    if (error) {
        select.replaceChildren(new Option('Cronologia non disponibile', ''));
        const status = document.getElementById('builderLibraryStatus');
        if (status) status.textContent = 'Per versioni immutabili applica la migration supabase/migrations/20261124193000_strategy_marketplace.sql.';
        return;
    }
    select.replaceChildren(new Option(data?.length ? 'Seleziona una versione…' : 'Nessuna versione archiviata', ''));
    (data || []).forEach(version => {
        const note = version.changelog ? ` · ${version.changelog}` : '';
        select.add(new Option(`v${version.version_number} · ${new Date(version.created_at).toLocaleDateString('it-IT')}${note}`, version.id));
    });
}

function caricaStrategiaSelezionata() {
    const strategy = strategiePersonali.find(item => item.id === document.getElementById('savedStrategiesSelect')?.value);
    if (!strategy) {
        toast('Seleziona una strategia del tuo archivio.', 'info');
        return;
    }
    try {
        applicaStrategiaNelBuilder(strategy, { id: strategy.id, pubblica: strategy.is_public });
        toast(`Strategia "${strategy.name}" caricata nel Builder.`, 'success');
    } catch (error) {
        toast(`Impossibile caricare la strategia: ${error.message}`, 'error');
    }
}

function duplicaStrategiaSelezionata() {
    const strategy = strategiePersonali.find(item => item.id === document.getElementById('savedStrategiesSelect').value);
    if (!strategy) { toast('Seleziona una strategia da duplicare.', 'info'); return; }
    try {
        const draft = parseStrategyDocument(JSON.stringify(strategy.rules_json));
        applicaStrategiaNelBuilder(draft, { nomeOverride: strategy.name.slice(0, 110) + ' (copia)' });
        toast('Copia privata nel Builder. Salvala per aggiungerla all’archivio.', 'success');
    } catch (error) { toast(error.message, 'error'); }
}

async function modificaArchivioStrategia(action) {
    const strategy = strategiePersonali.find(item => item.id === document.getElementById('savedStrategiesSelect').value);
    if (!strategy) { toast('Seleziona una strategia del tuo archivio.', 'info'); return; }
    const change = async () => {
        try {
            const session = await getCopilotSession();
            let query = sb.from('strategies');
            if (action === 'delete') query = query.delete();
            else query = query.update({ archived_at: strategy.archived_at ? null : new Date().toISOString(), is_public: false });
            const { data, error } = await query.eq('id', strategy.id).eq('user_id', session.user.id).select('id').maybeSingle();
            if (error) throw error;
            if (!data) throw Error('Strategia non trovata o non di tua proprietà.');
            if (strategiaCorrenteId === strategy.id && action === 'delete') strategiaCorrenteId = null;
            if (strategiaCorrenteId === strategy.id && action !== 'delete') document.getElementById('stratPublic').checked = false;
            await caricaStrategiePersonali();
        } catch (error) { toast(error.message, 'error'); }
    };
    if (action === 'delete') {
        apriModale({
            titolo: 'Eliminare la strategia?',
            messaggio: 'Le revisioni della strategia saranno eliminate. I backtest esistenti conservano i risultati e perdono il collegamento alla strategia. Per conservare le revisioni usa Archivia.',
            testoConferma: 'Elimina strategia',
            onConferma: change
        });
    } else await change();
}

async function caricaVersioneStrategiaSelezionata() {
    const versionId = document.getElementById('savedStrategyVersionSelect')?.value;
    const strategy = strategiePersonali.find(item => item.id === document.getElementById('savedStrategiesSelect')?.value);
    if (!versionId || !strategy) {
        toast('Seleziona una strategia e una versione.', 'info');
        return;
    }
    const { data, error } = await sb.from('strategy_versions')
        .select('id,version_number,changelog,rules_json')
        .eq('id', versionId).eq('strategy_id', strategy.id)
        .single();
    if (error) {
        toast(`Impossibile caricare la versione: ${error.message}`, 'error');
        return;
    }
    try {
        applicaStrategiaNelBuilder({ ...strategy, rules_json: data.rules_json }, { id: strategy.id, pubblica: strategy.is_public });
        toast(`Caricata la versione ${data.version_number}. Il prossimo salvataggio creerà una nuova revisione.`, 'success');
    } catch (loadError) {
        toast(`Versione non valida: ${loadError.message}`, 'error');
    }
}

async function salvaOAggiornaStrategia() {
    const strat = raccogliStrategiaCorrente();
    try {
        parseStrategyDocument(JSON.stringify(strat));
        const { data: { session } } = await sb.auth.getSession();
        if (!session) {
            toast('Accedi per salvare la strategia nel cloud Supabase.', 'error');
            return;
        }

        const payload = {
            user_id: session.user.id,
            name: strat.nome,
            description: strat.descrizione,
            category: strat.categoria,
            rules_json: strat,
            is_public: strat.is_public
        };
        let strategyId = strategiaCorrenteId;
        if (strategyId) {
            const { data, error } = await sb.from('strategies').update(payload)
                .eq('id', strategyId).eq('user_id', session.user.id).select('id').maybeSingle();
            if (error) throw error;
            if (!data) throw new Error('Strategia non trovata o non di tua proprietà.');
            strategyId = data.id;
        } else {
            const { data, error } = await sb.from('strategies').insert(payload).select('id').single();
            if (error) throw error;
            strategyId = data.id;
            strategiaCorrenteId = strategyId;
        }
        const { data: versions, error: versionReadError } = await sb.from('strategy_versions')
            .select('version_number').eq('strategy_id', strategyId)
            .order('version_number', { ascending: false }).limit(1);
        if (versionReadError) {
            await caricaStrategiePersonali();
            toast(`Strategia salvata, ma versionamento non disponibile: applica la migration strategy_marketplace.sql (${versionReadError.message}).`, 'error');
            return;
        }
        const versionNumber = (versions?.[0]?.version_number || 0) + 1;
        const { error: versionError } = await sb.from('strategy_versions').insert({
            strategy_id: strategyId,
            version_number: versionNumber,
            changelog: document.getElementById('stratChangelog').value.trim() || (versionNumber === 1 ? 'Versione iniziale' : 'Aggiornamento strategia'),
            rules_json: strat
        });
        if (versionError) {
            await caricaStrategiePersonali();
            toast(`Strategia salvata, ma la versione ${versionNumber} non è stata archiviata: ${versionError.message}`, 'error');
            return;
        }
        await caricaStrategiePersonali();
        toast(`Strategia "${strat.nome}" salvata come versione ${versionNumber}.`, 'success');
    } catch (e) {
        toast(`Salvataggio cloud: ${e.message}`, 'error');
    }
}

async function testaStrategiaVisuale() {
    const strategy=raccogliStrategiaCorrente();
    try{parseStrategyDocument(JSON.stringify(strategy));}catch(error){toast(error.message,'error');return;}
    document.getElementById('ticker').value=strategy.asset;
    document.getElementById('timeframe').value=strategy.timeframe;
    document.getElementById('sessionFilter').value='ALL';
    const menuDashboard=document.querySelector('.menu-item[onclick*="dashboard"]');
    switchView('dashboard',menuDashboard);
    await eseguiBacktestDaDati(strategy.asset,strategy.timeframe,1,2,strategy);
}

async function generaStrategiaConAI() {
    const promptInput = document.getElementById('aiBuilderPrompt');
    const btn = document.getElementById('btnGeneraStrategiaAI');
    const testoPrompt = promptInput.value.trim();
    if (!testoPrompt) {
        toast('Inserisci una descrizione per la tua strategia.', 'error');
        return;
    }

    btn.disabled = true;
    btn.innerText = 'L’AI sta elaborando la strategia quantitativa…';

    const promptSistema = `Converti la descrizione in un oggetto JSON OmniTrade, oppure restituisci {"chiarimento":"domanda precisa"} se manca una regola quantificabile o la funzione non è supportata.
Usa schema_version=1, nome, categoria, asset Yahoo, timeframe intraday, condition_mode AND/OR/SEQUENCE, sequence_bars (2–100), regole_if e gestione_then.
Ogni regola contiene indicatore VWAP_DEV/VOLUME_TICK/LIQUIDITY_SWEEP, operatore GREATER/LESS/CROSSES, valore numerico e sessione ALL/TOKYO/LONDON/NEW_YORK/LONDON_NY_OVERLAP.
gestione_then contiene direzione contrarian/trend/long/short, take_profit VWAP/RR_2/RR_3, stop_loss 1R/SWING. Non inventare regole o parametri.
Descrizione utente: ${JSON.stringify(testoPrompt)}`;

    try {
        const response = await inviaRichiestaAICopilot(promptSistema, { level: 'trading', format: 'json', context: '' });
        const draft = JSON.parse(response);
        if (typeof draft?.chiarimento === 'string') {
            toast(draft.chiarimento, 'info');
            return;
        }
        const strategy = parseStrategyDocument(response);
        document.getElementById('strategyJsonInput').value = JSON.stringify(strategy, null, 2);
        toast('Bozza generata. Rivedi il JSON, poi scegli Carica nel Builder.', 'success');
    } catch (e) {
        toast(`Errore generazione AI: ${e.message}`, 'error');
    } finally {
        btn.disabled = false;
        btn.innerText = 'Genera strategia strutturata';
    }
}

/* ============ FASE 3: MARKET REGIME ENGINE ============ */
function aggiornaMarketBar(snapshot) {
    if (!snapshot) return;
    const formatNumber = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });
    const compactMarketBar = compactMarketBarQuery.matches;
    const formatIndex = new Intl.NumberFormat('it-IT', {
        maximumFractionDigits: compactMarketBar ? 0 : 1
    });
    const formatBtc = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });
    const formatPercent = value => {
        const digits = Math.abs(value) >= 10 ? 0 : 1;
        return `${new Intl.NumberFormat('it-IT', {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits
        }).format(Math.abs(value))}%`;
    };
    const formatBasisPoints = value => new Intl.NumberFormat('it-IT', {
        maximumFractionDigits: 0
    }).format(Math.abs(value));
    const setValue = (id, value, formatter = value => formatNumber.format(value)) => {
        const element = document.getElementById(id);
        if (element) element.textContent = Number.isFinite(value) ? formatter(value) : '—';
    };
    const setChange = (id, value, formatter, accessibleFormatter = formatter) => {
        const element = document.getElementById(id);
        if (!element) return;
        const direction = !Number.isFinite(value) || value === 0 ? 'flat' : value > 0 ? 'up' : 'down';
        element.dataset.direction = direction;
        element.replaceChildren();
        if (!Number.isFinite(value)) {
            element.removeAttribute('aria-label');
            element.textContent = '—';
            return;
        }
        const accessibleDirection = direction === 'up' ? 'In aumento'
            : direction === 'down' ? 'In calo' : 'Stabile';
        element.setAttribute('aria-label', `${accessibleDirection}: ${accessibleFormatter(Math.abs(value))}`);
        if (direction !== 'flat') {
            const arrow = document.createElement('span');
            arrow.className = 'market-bar-direction';
            arrow.setAttribute('aria-hidden', 'true');
            arrow.textContent = direction === 'up' ? '▲' : '▼';
            element.append(arrow);
        }
        element.append(document.createTextNode(formatter(Math.abs(value))));
    };

    const regime = document.getElementById('marketBarRegime');
    if (regime) {
        regime.textContent = snapshot.score;
    }
    const regimeStatus = document.getElementById('marketBarRegimeStatus');
    if (regimeStatus) {
        regimeStatus.textContent = snapshot.label;
        regimeStatus.style.color = snapshot.color;
    }
    setValue('marketBarVix', snapshot.vix, value => formatIndex.format(value));
    setChange('marketBarVixChange', snapshot.vixChange, formatPercent);
    setValue('marketBarDxy', snapshot.dxy, value => formatIndex.format(value));
    setChange('marketBarDxyChange', snapshot.dxyChange, formatPercent);
    setValue('marketBarYield', snapshot.yieldPercent, value =>
        `${(compactMarketBar
            ? new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 })
            : formatNumber).format(value)}%`);
    setChange('marketBarYieldChange', snapshot.yieldChangeBps, formatBasisPoints,
        value => `${formatBasisPoints(value)} basis points`);
    setValue('marketBarBtc', snapshot.btc, value => `$${formatBtc.format(value / 1000)}k`);
    setChange('marketBarBtcChange', snapshot.btcChange, formatPercent);
    const time = document.getElementById('marketBarTime');
    if (time) {
        const updatedAt = new Date(snapshot.fetchedAt);
        time.dateTime = updatedAt.toISOString();
        time.textContent = new Intl.DateTimeFormat('it-IT', {
            timeZone: 'Europe/Rome',
            hour: '2-digit',
            minute: '2-digit'
        }).format(updatedAt);
    }
}

function aggiornaPollingMarketBar() {
    if (document.visibilityState === 'hidden') {
        if (marketBarInterval) clearInterval(marketBarInterval);
        marketBarInterval = null;
        return;
    }
    if (marketBarInterval) return;
    if (window.omnitradeMarketBarSnapshot) calcolaMarketRegime(true);
    marketBarInterval = window.setInterval(() => {
        if (document.visibilityState === 'visible') calcolaMarketRegime(true);
    }, 60000);
}

compactMarketBarQuery.addEventListener('change', () => {
    aggiornaMarketBar(window.omnitradeMarketBarSnapshot);
});

async function calcolaMarketRegime(quiet = false) {
    const banner = document.getElementById('marketRegimeBanner');
    const elTitolo = document.getElementById('regimeTitolo');
    const elDesc = document.getElementById('regimeDescrizione');
    const elAzione = document.getElementById('regimeAzione');
    const elVix = document.getElementById('regimeVix');
    const elDxy = document.getElementById('regimeDxy');
    const elYield = document.getElementById('regimeYield');
    const elAlloc = document.getElementById('regimeAllocazione');
    let fontiDisponibili = 0;

    try {
        const strumenti = [
            { key: 'sp500', ticker: '^GSPC' },
            { key: 'dxy', ticker: 'DX-Y.NYB' },
            { key: 'vix', ticker: '^VIX' },
            { key: 'yield', ticker: '^TNX' },
            { key: 'btc', ticker: 'BTC-USD' }
        ];
        const results = await Promise.allSettled(strumenti.map(async ({ key, ticker }) => {
            const data = await fetchYahooChart(ticker, '1d', '3mo');
            const result = data?.chart?.result?.[0];
            const quote = quotaYahoo(data);
            const observations = (result.timestamp || []).map((time, index) => ({
                time: Number(time) * 1000, close: result.indicators?.quote?.[0]?.close?.[index]
            })).filter(point => Number.isFinite(point.time) && point.time > 0 && point.time <= quote.quotedAt && Number.isFinite(point.close) && point.close > 0)
                .sort((a, b) => a.time - b.time);
            // Weekend incluso: oltre quattro giorni non è un contesto utilizzabile.
            if (Date.now() - quote.quotedAt > 4 * 86400000 || observations.length < 6) throw new Error(`${ticker}: storico insufficiente o obsoleto`);
            return [key, { current: quote.price, previous: observations.at(-6).close, quotedAt: quote.quotedAt, source: quote.source, freshness: quote.freshness }];
        }));
        const values = Object.fromEntries(results
            .filter(result => result.status === 'fulfilled')
            .map(result => result.value));
        const availableSources = Object.keys(values);
        const observations = Object.fromEntries(availableSources.map(key => [key, { quotedAt: values[key].quotedAt, source: values[key].source, freshness: values[key].freshness }]));
        const oldestObservation = Math.min(...availableSources.map(key => values[key].quotedAt));
        fontiDisponibili = availableSources.length;
        if (availableSources.length < 3) {
            const missing = strumenti.map(item => item.key).filter(key => !values[key]);
            throw new Error(`Fonti insufficienti (${availableSources.length}/5). Servono almeno 3 fonti; mancanti: ${missing.join(', ')}`);
        }
        const percentChange = ({ current, previous }) => ((current / previous) - 1) * 100;
        const clamp = value => Math.max(0, Math.min(100, value));
        const sp500Change = values.sp500 ? percentChange(values.sp500) : null;
        const dxyChange = values.dxy ? percentChange(values.dxy) : null;
        const btcChange = values.btc ? percentChange(values.btc) : null;
        const yieldPercent = values.yield ? values.yield.current : null;
        const yieldChangeBps = values.yield ? (values.yield.current - values.yield.previous) * 100 : null;
        const components = [
            values.sp500 ? clamp(50 + (sp500Change / 2.5) * 50) : null,
            values.dxy ? clamp(50 - (dxyChange / 1) * 50) : null,
            values.vix ? clamp(100 - (values.vix.current / 35) * 100) : null,
            values.yield ? clamp(50 - (yieldChangeBps / 40) * 50) : null,
            values.btc ? clamp(50 + (btcChange / 10) * 50) : null
        ].filter(Number.isFinite);
        const score = Math.round(components.reduce((sum, component) => sum + component, 0) / components.length);
        const regime = score >= 60 ? { label: 'Risk on', color: 'var(--accent)' }
            : score <= 40 ? { label: 'Risk off', color: 'var(--down)' }
                : { label: 'Neutrale', color: UI_COLORS.warn };
        const updatedAt = new Intl.DateTimeFormat('it-IT', {
            timeZone: 'Europe/Rome',
            hour: '2-digit',
            minute: '2-digit'
        }).format(new Date());
        const changeLabel = value => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;

        if (elVix) elVix.textContent = values.vix ? values.vix.current.toFixed(2) : '—';
        if (elDxy) elDxy.textContent = values.dxy ? values.dxy.current.toFixed(2) : '—';
        if (elYield) elYield.textContent = yieldPercent == null ? '—' : `${yieldPercent.toFixed(2)}%`;
        const sp500 = document.getElementById('regimeSp500');
        const btc = document.getElementById('regimeBtc');
        if (sp500) sp500.textContent = sp500Change == null ? '—' : changeLabel(sp500Change);
        if (btc) btc.textContent = btcChange == null ? '—' : changeLabel(btcChange);
        if (elAlloc) elAlloc.textContent = `${availableSources.length} / 5`;
        if (elAzione) {
            elAzione.textContent = `${score} / 100`;
            elAzione.style.color = regime.color;
        }
        if (elTitolo) {
            elTitolo.textContent = regime.label;
            elTitolo.style.color = regime.color;
        }
        if (elDesc) elDesc.textContent = `Stima descrittiva con ${availableSources.length}/5 fonti disponibili; le fonti mancanti sono escluse dal punteggio. Soglie: Risk off ≤40, neutrale 41–59, Risk on ≥60. Calcolato alle ${updatedAt}; dato più vecchio: ${new Date(oldestObservation).toLocaleString('it-IT')}.`;
        if (banner) banner.style.borderLeftColor = regime.color;
        const homeScore = document.getElementById('homeRegimeScore');
        const homeTitle = document.getElementById('homeRegimeTitle');
        const homeStatus = document.getElementById('homeRegimeStatus');
        if (homeScore) homeScore.textContent = String(score);
        if (homeTitle) {
            homeTitle.textContent = regime.label;
            homeTitle.style.color = regime.color;
        }
        if (homeStatus) homeStatus.textContent = `Fonti ${availableSources.length}/5 · le fonti mancanti sono escluse · calcolato alle ${updatedAt}; dato più vecchio: ${new Date(oldestObservation).toLocaleString('it-IT')}.`;
        const marketBarSnapshot = {
            score,
            label: regime.label,
            color: regime.color,
            vix: values.vix?.current ?? null,
            vixChange: values.vix ? percentChange(values.vix) : null,
            dxy: values.dxy?.current ?? null,
            dxyChange,
            yieldPercent,
            yieldChangeBps,
            btc: values.btc?.current ?? null,
            btcChange,
            fetchedAt: Date.now()
        };
        window.omnitradeMarketBarSnapshot = marketBarSnapshot;
        aggiornaMarketBar(marketBarSnapshot);
        window.omnitradeRegimeSnapshot = {
            label: regime.label,
            score,
            updatedAt,
            fetchedAt: Date.now(),
            changes: `S&P 500 ${sp500Change == null ? 'n/d' : changeLabel(sp500Change)}, DXY ${dxyChange == null ? 'n/d' : changeLabel(dxyChange)}, BTC ${btcChange == null ? 'n/d' : changeLabel(btcChange)}, US 10Y ${yieldChangeBps == null ? 'n/d' : `${yieldChangeBps.toFixed(0)} bp`}`,
            availableSources,
            observations,
            assetChanges: [
                { asset: 'S&P 500', change: sp500Change },
                { asset: 'Bitcoin', change: btcChange }
            ],
            components: {
                vix: values.vix?.current ?? null,
                dxyChange,
                yieldPercent,
                yieldChangeBps,
                sp500Change,
                btcChange
            }
        };
        window.omnitradeRegimeCheckedAt = Date.now();
        delete window.omnitradeRegimeContextError;
        if (!quiet) toast(`Market Regime aggiornato con ${availableSources.length}/5 fonti.`, 'success');
    } catch (e) {
        window.omnitradeRegimeCheckedAt = Date.now();
        window.omnitradeRegimeContextError = e.message;
        if (banner) banner.style.borderLeftColor = 'var(--line)';
        if (elTitolo) {
            elTitolo.textContent = 'Dati non disponibili';
            elTitolo.style.color = 'var(--text-2)';
        }
        if (elDesc) elDesc.textContent = `Risultato non calcolato: ${e.message}`;
        if (elAzione) elAzione.textContent = '— / 100';
        if (elVix) elVix.textContent = '—';
        if (elDxy) elDxy.textContent = '—';
        if (elYield) elYield.textContent = '—';
        if (elAlloc) elAlloc.textContent = `${fontiDisponibili} / 5`;
        ['regimeSp500', 'regimeBtc'].forEach(id => {
            const element = document.getElementById(id);
            if (element) element.textContent = '—';
        });
        const homeScore = document.getElementById('homeRegimeScore');
        const homeTitle = document.getElementById('homeRegimeTitle');
        const homeStatus = document.getElementById('homeRegimeStatus');
        if (homeScore) homeScore.textContent = '—';
        if (homeTitle) homeTitle.textContent = 'Non disponibile';
        if (homeStatus) homeStatus.textContent = `Fonti disponibili: ${fontiDisponibili}/5; ne servono almeno 3 per una stima.`;
        delete window.omnitradeRegimeSnapshot;
        if (!quiet) toast(`Market Regime non disponibile: ${e.message}`, 'error');
    }
}

/* ============ FASE 3: STRATEGY ENCYCLOPEDIA & MARKETPLACE ============ */
const STRATEGIE_ENCICLOPEDIA = [
    {
        titolo: "VWAP Institutional Mean Reversion",
        autore: "Andrea Cimi (Liquidity Auction)",
        categoria: "Mean Reversion",
        descrizione: "Sfrutta l'eccesso di estensione statistica del prezzo rispetto al VWAP della sessione istituzionale (Londra/NY) con riassorbimento del volume tick.",
        asset: "BTC-USD",
        tf: "1h",
        soglia: 2.0,
        rr: 2.0,
        sessione: "LONDON"
    },
    {
        titolo: "London Breakout Liquidity Sweep",
        autore: "Quant Team OmniTrade",
        categoria: "Liquidity Sweep",
        descrizione: "Identifica la caccia agli stop sopra l'Asian Range durante la prima ora di Londra e cavalca l'inversione rapida verso il Fair Value opposto.",
        asset: "ETH-USD",
        tf: "15m",
        soglia: 1.5,
        rr: 2.5,
        sessione: "LONDON"
    },
    {
        titolo: "S&P 500 NY Overlap Volatility Pulse",
        autore: "Wall St. Algo Research",
        categoria: "Trend Following",
        descrizione: "Cavalca i massicci flussi istituzionali dell'overlap Londra-New York quando la volatilità si espande dopo la pubblicazione dei dati macro USA.",
        asset: "^GSPC",
        tf: "15m",
        soglia: 1.0,
        rr: 2.0,
        sessione: "LONDON_NY_OVERLAP"
    },
    {
        titolo: "Order Block Absorption Scalper",
        autore: "Smart Money Lab",
        categoria: "Order Block",
        descrizione: "Rileva il posizionamento di ordini limite passivi istituzionali (Order Block) e genera ingressi ad alta precisione con rischio asimmetrico.",
        asset: "BTC-USD",
        tf: "5m",
        soglia: 1.5,
        rr: 3.0,
        sessione: "NEW_YORK"
    }
];

function mostraTabAcademy(tabId, button) {
    document.querySelectorAll('#segAcademy button').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    document.getElementById('academyGlossary').hidden = tabId !== 'glossary';
    document.getElementById('academyStrategies').hidden = tabId !== 'strategies';
    if (tabId === 'strategies') renderStrategieAcademy();
}

function renderStrategieAcademy() {
    const container = document.getElementById('academyStrategiesGrid');
    if (!container) return;
    container.innerHTML = STRATEGIE_ENCICLOPEDIA.map((strategy, index) => `
        <article class="card" style="display:flex; flex-direction:column; justify-content:space-between;">
            <div>
                <div class="card-title">${escapeHtml(strategy.titolo)}</div>
                <span class="badge-emotion">${escapeHtml(strategy.categoria)}</span>
                <p class="card-def">${escapeHtml(strategy.descrizione)}</p>
                <p class="placeholder-text">Esempio didattico · nessuna performance storica verificata.</p>
            </div>
            <div class="account-actions">
                <button class="btn-sec" type="button" onclick="clonaStrategiaNelBuilder(${index})">Apri nel Builder</button>
                <button class="btn-main" type="button" onclick="eseguiBacktestDaEnciclopedia(${index})">Prova un backtest</button>
            </div>
        </article>`).join('');
}

let strategieMarketplace = [];

async function caricaMarketplaceEEncyclopedia() {
    const container = document.getElementById('marketplaceListWrap');
    if (!container) return;
    container.textContent = 'Caricamento strategie pubbliche…';
    try {
        const { data: strategies, error } = await sb.from('strategies')
            .select('id,name,description,category,rules_json,created_at')
            .eq('is_public', true)
            .order('updated_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        strategieMarketplace = strategies || [];
        if (!strategieMarketplace.length) {
            container.textContent = 'Nessuna strategia pubblica al momento. Puoi condividere una tua strategia dal Builder.';
            return;
        }
        const ids = strategieMarketplace.map(strategy => strategy.id);
        const { data: { session } } = await sb.auth.getSession();
        const [ratingsResult, ownRatingsResult] = await Promise.all([
            sb.from('strategy_ratings').select('strategy_id,rating').in('strategy_id', ids),
            session
                ? sb.from('strategy_ratings').select('strategy_id,rating').eq('user_id', session.user.id).in('strategy_id', ids)
                : Promise.resolve({ data: [], error: null })
        ]);
        const { data: ratings, error: ratingsError } = ratingsResult;
        if (ratingsError) throw ratingsError;
        if (ownRatingsResult.error) throw ownRatingsResult.error;
        const { data: ownStrategies, error: ownStrategiesError } = session
            ? await sb.from('strategies').select('id').eq('user_id', session.user.id).in('id', ids)
            : { data: [], error: null };
        if (ownStrategiesError) throw ownStrategiesError;
        const ownStrategyIds = new Set((ownStrategies || []).map(strategy => strategy.id));
        const groupedRatings = new Map();
        (ratings || []).forEach(item => {
            if (!groupedRatings.has(item.strategy_id)) groupedRatings.set(item.strategy_id, []);
            groupedRatings.get(item.strategy_id).push(item);
        });
        const ownRatingByStrategy = new Map((ownRatingsResult.data || []).map(item => [item.strategy_id, item.rating]));
        container.innerHTML = `<div class="glossary-grid">${strategieMarketplace.map(strategy => {
            const strategyRatings = groupedRatings.get(strategy.id) || [];
            const average = strategyRatings.length
                ? (strategyRatings.reduce((sum, item) => sum + Number(item.rating), 0) / strategyRatings.length).toFixed(1)
                : 'Nessun voto';
            const ownRating = ownRatingByStrategy.get(strategy.id) || '';
            const ratingControl = ownStrategyIds.has(strategy.id)
                ? '<p class="placeholder-text">Questa è una tua strategia pubblica.</p>'
                : `<label>La tua valutazione
                <select aria-label="Valuta ${escapeHtml(strategy.name)}" onchange="salvaValutazioneStrategia('${escapeHtml(strategy.id)}', this.value)">
                    <option value="">Scegli stelle…</option>
                    ${[5, 4, 3, 2, 1].map(value => `<option value="${value}" ${ownRating === value ? 'selected' : ''}>${value} / 5</option>`).join('')}
                </select>
            </label>`;
            return `<article class="card" style="display:flex; flex-direction:column; justify-content:space-between;">
                <div>
                    <div class="card-title">${escapeHtml(strategy.name)}</div>
                    <span class="badge-emotion">${escapeHtml(strategy.category || 'Strategia')}</span>
                    <p class="card-def">${escapeHtml(strategy.description || 'Nessuna descrizione fornita.')}</p>
                    <p class="placeholder-text">Valutazione media: ${average}${strategyRatings.length ? ` (${strategyRatings.length})` : ''}</p>
                    ${ratingControl}
                </div>
                <div class="account-actions" style="margin-top:12px;">
                    <button class="btn-main" type="button" onclick="clonaStrategiaCondivisa('${escapeHtml(strategy.id)}')">Importa nel Builder</button>
                    <button class="btn-sec" type="button" onclick="scaricaStrategiaCondivisa('${escapeHtml(strategy.id)}')">Scarica JSON</button>
                </div>
            </article>`;
        }).join('')}</div>`;
    } catch (error) {
        container.textContent = `Marketplace non disponibile: ${error.message}. Verifica che la migration strategy_marketplace.sql sia stata applicata in Supabase.`;
    }
}

async function salvaValutazioneStrategia(strategyId, ratingValue) {
    const rating = Number(ratingValue);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
        toast('Accedi per valutare una strategia.', 'error');
        return;
    }
    const { error } = await sb.from('strategy_ratings').upsert({
        strategy_id: strategyId,
        user_id: session.user.id,
        rating
    }, { onConflict: 'strategy_id,user_id' });
    if (error) {
        toast(`Valutazione non salvata: ${error.message}`, 'error');
        return;
    }
    toast('Valutazione salvata.', 'success');
    await caricaMarketplaceEEncyclopedia();
}

function clonaStrategiaCondivisa(strategyId) {
    const strategy = strategieMarketplace.find(item => item.id === strategyId);
    if (!strategy) {
        toast('La strategia condivisa non è più disponibile. Aggiorna il Marketplace.', 'error');
        return;
    }
    try {
        applicaStrategiaNelBuilder(strategy, {
            nomeOverride: `${strategy.name} (Copia)`,
            pubblica: false
        });
        apriWorkspace('backtest', 'builder');
        toast('Strategia importata nel Builder come copia privata.', 'success');
    } catch (error) {
        toast(`Strategia non importabile: ${error.message}`, 'error');
    }
}

function scaricaStrategiaCondivisa(strategyId) {
    const strategy = strategieMarketplace.find(item => item.id === strategyId);
    if (!strategy) {
        toast('La strategia condivisa non è più disponibile. Aggiorna il Marketplace.', 'error');
        return;
    }
    const filename = (strategy.name || 'strategia')
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'strategia';
    const blob = new Blob([JSON.stringify(strategy.rules_json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function eseguiBacktestDaEnciclopedia(index) {
    const s = STRATEGIE_ENCICLOPEDIA[index];
    if (!s) return;

    document.getElementById('ticker').value = s.asset;
    document.getElementById('timeframe').value = s.tf;
    document.getElementById('soglia').value = s.soglia;
    document.getElementById('rr').value = s.rr;
    if (document.getElementById('sessionFilter')) document.getElementById('sessionFilter').value = s.sessione;

    const menuDashboard = document.querySelector('.menu-item[onclick*="dashboard"]');
    switchView('dashboard', menuDashboard);
    toast(`Caricata strategia "${s.titolo}" [${s.asset}] — Esecuzione backtest...`, 'info');
    setTimeout(() => {
        lanciaAzione('backtest');
    }, 250);
}

function clonaStrategiaNelBuilder(index) {
    const s = STRATEGIE_ENCICLOPEDIA[index];
    if (!s) return;
    applicaStrategiaNelBuilder({
        nome: s.titolo,
        categoria: s.categoria,
        asset: s.asset,
        timeframe: s.tf,
        regole_if: [{ indicatore: 'VWAP_DEV', operatore: 'GREATER', valore: s.soglia, sessione: s.sessione }]
    }, { nomeOverride: `${s.titolo} (Copia Personale)` });
    apriWorkspace('backtest', 'builder');
    toast(`Strategia "${s.titolo}" clonata nel tuo Builder! Puoi modificarne le regole.`, 'success');
}

/* ============ FASE 4: PAPER TRADING SIMULATOR ============ */
const PAPER_FEE = 0.0005;
const PAPER_SLIPPAGE = 0.0002;
function newPaperState() { return {saldo:100000,pnlRealizzato:0,posizioni:[],storico:[]}; }
function paperMargin(p) { return p.prezzoIngresso*p.quantita; }
function paperFill(quote, direction, closing = false) {
    const buy = (direction === 'long') !== closing;
    return buy ? quote.ask * (1 + PAPER_SLIPPAGE) : quote.bid * (1 - PAPER_SLIPPAGE);
}
function paperCloseCalc(p, quote) {
    const exit=paperFill(quote,p.direzione,true);
    const gross=(exit-p.prezzoIngresso)*(p.direzione==='long'?1:-1)*p.quantita*p.leva;
    const exitFee=exit*p.quantita*p.leva*PAPER_FEE;
    return {exit,gross,exitFee,net:gross-p.commissione-exitFee};
}
function paperFunds(state, marks) {
    let unrealized=0, margin=0, complete=true;
    for(const p of state.posizioni) {
        margin+=paperMargin(p);
        const quote=marks.get(p.ticker);
        if(!quote || !quotaUtilizzabilePaper(quote)) {complete=false;continue;}
        const closing=paperCloseCalc(p,quote);
        unrealized+=closing.gross-closing.exitFee;
    }
    return {margin,unrealized:complete?unrealized:null,equity:complete?state.saldo+unrealized:null,
        available:complete?state.saldo+unrealized-margin:null};
}
let paperState=newPaperState();
let paperStorageKey=null, paperBusy=false;
const paperMarks=new Map();
async function ensurePaperAccount() {
    const {data,error}=await sb.auth.getSession();
    if(error || !data?.session?.user?.id) throw new Error('Sessione non disponibile');
    const key='omnitrade_paper_v2_'+data.session.user.id;
    if(key===paperStorageKey) return;
    const saved=localStorage.getItem(key);
    paperState=saved?JSON.parse(saved):newPaperState();
    if(!Number.isFinite(paperState.saldo)||!Number.isFinite(paperState.pnlRealizzato)||!Array.isArray(paperState.posizioni)||!Array.isArray(paperState.storico)) throw new Error('Conto demo non leggibile');
    paperStorageKey=key;
    paperMarks.clear();
}
function salvaPaperState(next=paperState) {
    if(!paperStorageKey) throw new Error('Conto demo non inizializzato');
    localStorage.setItem(paperStorageKey,JSON.stringify(next));
    paperState=next;
    aggiornaTabellaPaperTrading();
}
function resetContoDemo() {
    if(paperBusy) return;
    apriModale({
        titolo:'Azzerare il conto demo?',
        messaggio:'Saldo, posizioni e storico di questo conto simulato verranno cancellati.',
        testoAnnulla:'Mantieni conto',testoConferma:'Azzera conto',
        onConferma:async()=>{
            if(paperBusy)return;
            paperBusy=true;
            try { await ensurePaperAccount(); salvaPaperState(newPaperState()); paperMarks.clear(); toast('Conto demo resettato.','success'); }
            catch(error){toast(error.message,'error');}
            finally{paperBusy=false;}
        }
    });
}
async function refreshPaperMarks() {
    const symbols=[...new Set(paperState.posizioni.map(p=>p.ticker))];
    await Promise.all(symbols.map(async ticker=>{
        try {
            const q=await ottieniQuotaMercato(ticker);
            if(quotaUtilizzabilePaper(q)) paperMarks.set(ticker,q); else paperMarks.delete(ticker);
        } catch (_) {paperMarks.delete(ticker);}
    }));
}
async function aggiornaPrezziPaper() {
    if(paperBusy)return;
    paperBusy=true;
    try {await ensurePaperAccount(); await refreshPaperMarks(); aggiornaTabellaPaperTrading();}
    catch(error){toast(error.message,'error');}
    finally{paperBusy=false;}
}
async function eseguiOrdinePaper(direzione) {
    if(paperBusy)return;
    const ticker=document.getElementById('paperTicker').value.trim().toUpperCase();
    const qty=Number(document.getElementById('paperQty').value);
    const leva=Number(document.getElementById('paperLeverage').value);
    if(!['long','short'].includes(direzione)||!cryptoSpotProducts.has(ticker)||!Number.isFinite(qty)||qty<=0||![1,2,5,10].includes(leva)){
        toast('Usa un ticker spot USD supportato (BTC-USD, ETH-USD, XRP-USD, SOL-USD, ADA-USD, DOGE-USD, LTC-USD), quantità positiva e leva valida.','error');return;
    }
    paperBusy=true;
    try {
        await ensurePaperAccount();
        const [quota]=await Promise.all([ottieniQuotaMercato(ticker),refreshPaperMarks()]);
        aggiornaStatoQuotaPaper(quota,ticker);
        if(!quotaUtilizzabilePaper(quota))throw new Error('Quotazione spot USD recente con bid e ask non disponibile');
        paperMarks.set(ticker,quota);
        const price=paperFill(quota,direzione);
        const fee=price*qty*leva*PAPER_FEE;
        const margin=price*qty;
        const funds=paperFunds(paperState,paperMarks);
        if(!Number.isFinite(fee+margin)||funds.available===null||funds.available<margin+fee)throw new Error('Margine disponibile insufficiente o quotazioni aperte non verificabili');
        const p={id:crypto.randomUUID(),ticker,direzione,quantita:qty,leva,prezzoIngresso:price,commissione:fee,apertaIl:new Date().toISOString(),source:quota.source,quotedAt:quota.quotedAt,entryBid:quota.bid,entryAsk:quota.ask};
        salvaPaperState({...paperState,saldo:paperState.saldo-fee,posizioni:[...paperState.posizioni,p]});
        toast('Ordine simulato eseguito su '+ticker,'success');
    }catch(error){toast('Ordine non eseguito: '+error.message,'error');}
    finally{paperBusy=false;}
}
async function chiudiPosizionePaper(id) {
    if(paperBusy)return;
    paperBusy=true;
    try{
        await ensurePaperAccount();
        const p=paperState.posizioni.find(p=>p.id===id);
        if(!p)return;
        const quota=await ottieniQuotaMercato(p.ticker);
        aggiornaStatoQuotaPaper(quota,p.ticker);
        if(!quotaUtilizzabilePaper(quota))throw new Error('Quotazione spot recente con bid e ask non disponibile');
        const c=paperCloseCalc(p,quota);
        if(!Number.isFinite(c.net))throw new Error('P&L non valido');
        paperMarks.set(p.ticker,quota);
        salvaPaperState({...paperState,saldo:paperState.saldo+c.gross-c.exitFee,pnlRealizzato:paperState.pnlRealizzato+c.net,
            posizioni:paperState.posizioni.filter(x=>x.id!==id),
            storico:[...paperState.storico,{...p,prezzoUscita:c.exit,commissioneUscita:c.exitFee,pnlNetto:c.net,chiusaIl:new Date().toISOString(),exitSource:quota.source,exitQuotedAt:quota.quotedAt,exitBid:quota.bid,exitAsk:quota.ask}]});
        toast('Posizione chiusa. P&L netto: '+c.net.toFixed(2)+' USD','success');
    }catch(error){toast('Posizione non chiusa: '+error.message,'error');}
    finally{paperBusy=false;}
}
function aggiornaStatoQuotaPaper(quota,ticker) {
    const status=document.getElementById('paperQuoteStatus');
    if(!status)return;
    status.textContent=ticker+' · '+quota.price+' '+quota.currency+' · '+quota.source+(quota.priceBasis==='midpoint'?' (medio bid/ask)':'')+' · '+briefingTime(quota.quotedAt)
        +(spreadValido(quota.bid,quota.ask)?' · Bid '+quota.bid+' / Ask '+quota.ask:' · Spread non disponibile');
    status.classList.toggle('is-stale',!quotaUtilizzabilePaper(quota));
}
function aggiornaTabellaPaperTrading() {
    const elSaldo=document.getElementById('paperSaldo'),elPnl=document.getElementById('paperPnlRealizzato'),elCount=document.getElementById('paperAperteCount'),wrap=document.getElementById('paperPosizioniWrap');
    if(!wrap)return;
    if(!paperStorageKey){wrap.textContent='Caricamento conto demo…';return;}
    const money=n=>Number.isFinite(n)?n.toLocaleString('en-US',{style:'currency',currency:'USD'}):'N/D';
    if(elSaldo)elSaldo.innerText=money(paperState.saldo);
    if(elPnl){elPnl.innerText=money(paperState.pnlRealizzato);elPnl.style.color=paperState.pnlRealizzato>=0?UI_COLORS.up:UI_COLORS.down;}
    if(elCount)elCount.innerText=paperState.posizioni.length;
    const funds=paperFunds(paperState,paperMarks);
    const rows=paperState.posizioni.map(p=>{
        const q=paperMarks.get(p.ticker),live=q&&quotaUtilizzabilePaper(q);
        const pnl=live?paperCloseCalc(p,q).net:null;
        return '<tr><td>'+escapeHtml(p.ticker)+'</td><td>'+escapeHtml(p.direzione)+' '+p.leva+'x</td><td>'+p.quantita+'</td><td>'+money(p.prezzoIngresso)+'</td><td>'+money(live?q.price:null)+'</td><td>'+money(pnl)+'</td><td>'+ (live?escapeHtml(briefingTime(q.quotedAt)):'N/D')+'</td><td><button class="btn-sec" data-paper-close="'+escapeHtml(p.id)+'">Chiudi</button></td></tr>';
    }).join('');
    const history=paperState.storico.slice(-100).reverse().map(p=>'<tr><td>'+escapeHtml(p.ticker)+'</td><td>'+escapeHtml(p.direzione)+'</td><td>'+money(p.prezzoIngresso)+'</td><td>'+money(p.prezzoUscita)+'</td><td>'+money(p.pnlNetto)+'</td><td>'+escapeHtml(briefingTime(p.chiusaIl))+'</td></tr>').join('');
    wrap.innerHTML='<p>Equity: '+money(funds.equity)+' · Margine impegnato: '+money(funds.margin)+' · Disponibile: '+money(funds.available)+' · P&L non realizzato (al netto del costo di uscita): '+money(funds.unrealized)+'</p>'+
      '<p>Simulazione locale crypto spot USD; leva sintetica, non replica un broker. Prezzi simulati sul bid o ask Coinbase con slippage fisso dello 0,02% e commissione dello 0,05% per lato. Profondità, liquidazione e funding non simulati. Quantità indica unità base prima della leva.</p>'+
      '<button class="btn-sec" id="paperRefreshQuotes">Aggiorna quotazioni</button>'+
      '<div class="table-scroll"><table><thead><tr><th>Ticker</th><th>Direzione</th><th>Qtà</th><th>Ingresso</th><th>Prezzo</th><th>P&L netto</th><th>Dato del</th><th>Azione</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
      '<h3>Operazioni chiuse (ultime 100)</h3><div class="table-scroll"><table><thead><tr><th>Ticker</th><th>Direzione</th><th>Ingresso</th><th>Uscita</th><th>P&L netto</th><th>Chiusura</th></tr></thead><tbody>'+history+'</tbody></table></div>';
    wrap.querySelector('#paperRefreshQuotes').addEventListener('click',aggiornaPrezziPaper);
    wrap.querySelectorAll('[data-paper-close]').forEach(button=>button.addEventListener('click',()=>chiudiPosizionePaper(button.dataset.paperClose)));
}

/* ============ COPILOT CONTESTUALE E REPORT GIORNALIERI ============ */
function dataLocaleIso(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function getCopilotSession() {
    const { data, error } = await sb.auth.getSession();
    if (error) throw error;
    if (!data?.session?.user) throw new Error('Accedi per usare il Copilot e salvare i report giornalieri.');
    return data.session;
}

async function leggiReportGiornaliero(session, reportType, reportDate) {
    const { data, error } = await sb.from('copilot_daily_reports')
        .select('content,created_at')
        .eq('user_id', session.user.id)
        .eq('report_date', reportDate)
        .eq('report_type', reportType)
        .maybeSingle();
    if (error) throw error;
    return data;
}

async function salvaReportGiornaliero(session, reportType, reportDate, content) {
    const { error } = await sb.from('copilot_daily_reports').upsert({
        user_id: session.user.id,
        report_date: reportDate,
        report_type: reportType,
        content
    }, { onConflict: 'user_id,report_date,report_type' });
    if (error) throw error;
}

async function inviaRichiestaAICopilot(promptText, { level = 'trading', context = null, format = 'compact' } = {}) {
    const { data: { session }, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) throw new Error('Sessione non attiva. Effettua l\'accesso per usare l\'AI Copilot.');
    const contextText = context == null ? await preparaContestoCopilot() : context;

    const resp = await fetch(`${SUPABASE_URL}/functions/v1/chat-ai-rebuild`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_PUBLISHABLE_KEY,
            'Authorization': 'Bearer ' + session.access_token
        },
        signal: AbortSignal.timeout(38000),
        body: JSON.stringify({ messaggio: promptText, livello: level, contesto: String(contextText).slice(0, 15000), formato: format })
    });
    const dati = await resp.json().catch(() => ({}));
    if (!resp.ok || dati.errore) throw new Error(dati.errore || ('HTTP ' + resp.status));
    return dati.risposta;
}

async function preparaContestoCopilot() {
    const now = Date.now();
    const tasks = [];
    if (!window.omnitradePortfolioSnapshot || now - Number(window.omnitradePortfolioSnapshot.updatedAt || 0) > 60000) {
        tasks.push(ricalcolaPortafoglio({ quiet: true }).catch(error => {
            window.omnitradePortfolioContextError = error.message;
        }));
    }
    const regimeCheckedAt = Number(window.omnitradeRegimeSnapshot?.fetchedAt || window.omnitradeRegimeCheckedAt || 0);
    if (!window.omnitradeRegimeSnapshot || now - regimeCheckedAt > 180000) {
        tasks.push(calcolaMarketRegime(true));
    }
    if (!window.omnitradeJournalSnapshot || now - Number(window.omnitradeJournalSnapshot.loadedAt || 0) > 120000) {
        tasks.push((async () => {
            try {
                const { data, error } = await sb.from('journals')
                    .select('id,ticker,direction,timeframe,strategy_name,entry_time,entry_price,stop_loss,take_profit,risk_reward,exit_price,pnl,result,session_tag,emotional_state,mistake_tag,notes')
                    .order('entry_time', { ascending: false })
                    .limit(500);
                if (error) throw error;
                window.omnitradeJournalSnapshot = costruisciTraderMemory(data || []);
                window.omnitradeJournalSnapshot.loadedAt = Date.now();
                delete window.omnitradeJournalContextError;
            } catch (error) {
                window.omnitradeJournalSnapshot = null;
                window.omnitradeJournalContextError = error.message;
            }
        })());
    }
    const reportDate = dataLocaleIso();
    tasks.push(loadMarketIntelligence().catch(()=>null));
    await Promise.allSettled(tasks);
    return costruisciContestoCopilot();
}

function costruisciContestoCopilot() {
    const activeView = document.querySelector('.view-content.active');
    const viewTitles = {
        dashboardHome: 'Dashboard', portafoglio: 'Portfolio', 'market-analysis': 'Analisi Mercato',
        volumetrica: 'Analisi volumetrica', news: 'Macro & News', regime: 'Market Regime',
        dashboard: 'VWAP / Backtest Lab', builder: 'Strategy Builder', papertrading: 'Paper Trading', diario: 'Trading Journal',
        marketplace: 'Marketplace', integrations: 'Integrazioni',
        glossario: 'Academy', account: 'Account'
    };
    const getValue = id => document.getElementById(id)?.value?.trim() || '';
    const getText = id => document.getElementById(id)?.innerText?.trim() || '';
    const asset = activeView?.id === 'view-market-analysis'
        ? (getValue('marketAnalysisAsset') || getValue('volTicker') || getValue('ticker'))
        : activeView?.id === 'view-volumetrica'
        ? (getValue('volTicker') || getValue('ticker'))
        : (getValue('ticker') || getValue('volTicker'));
    const strategy = [
        getValue('stratNome'),
        getValue('stratCategoria'),
        getValue('stratAsset'),
        getValue('stratTimeframe'),
        getValue('thenDirezione')
    ].filter(Boolean).join(' · ');
    const portfolio = window.omnitradePortfolioSnapshot || null;
    const regime = window.omnitradeRegimeContextError ? null : window.omnitradeRegimeSnapshot || null;
    const flow = window.omnitradeFlowSnapshot || null;
    const journal = window.omnitradeJournalSnapshot || null;
    const sessionFilter = getValue('sessionFilter');
    const timeframe = getValue('timeframe');
    const orderBook = window.omnitradeOrderBookSnapshot || null;
    const context = [
        intelligenceCache ? buildMarketBriefing(intelligenceCache, window.omnitradeRegimeContextError ? null : regime) : 'Intelligence pubblica non disponibile.',
        `Pagina: ${viewTitles[activeView?.id?.replace('view-', '')] || 'OmniTrade AI'}`,
        asset ? `Asset selezionato: ${asset}` : '',
        strategy ? `Strategia corrente: ${strategy}` : '',
        timeframe ? `Timeframe: ${timeframe}` : '',
        sessionFilter ? `Sessione backtest: ${sessionFilter}` : '',
        getText('outputConsole') ? `Risultati/analisi backtest visibili: ${getText('outputConsole').slice(0, 1800)}` : '',
        portfolio ? `Portfolio: saldo ${portfolio.balance}; P&L realizzato ${portfolio.pnl}; win rate ${portfolio.winRate}; profit factor ${portfolio.profitFactor}; max drawdown realizzato ${portfolio.drawdown}.` : '',
        window.omnitradePortfolioContextError ? `Portfolio non disponibile: ${window.omnitradePortfolioContextError}` : '',
        regime ? `Market Regime: ${regime.label}, score ${regime.score}/100, aggiornato ${regime.updatedAt}; variazioni osservate: ${regime.changes}; variazioni dei soli proxy tracciati: ${regime.assetChanges.map(item => `${item.asset} ${item.change >= 0 ? '+' : ''}${Number.isFinite(item.change) ? item.change.toFixed(2)+'%' : 'N/D'}`).join(', ')}.` : 'Market Regime: non disponibile.',
        window.omnitradeRegimeContextError ? `Errore Market Regime: ${window.omnitradeRegimeContextError}` : '',
        flow ? `Flow Score: ${flow.bias} ${flow.score}/100 per ${flow.asset}; copertura ${flow.coverage}; componenti ${flow.components.map(item => `${item.name} ${item.score}/100`).join(', ')}.` : '',
        orderBook ? `Order book: snapshot ${orderBook.symbol} delle ${new Date(orderBook.updatedAt).toLocaleTimeString('it-IT')}; limitato alle prime 8 fasce Binance.` : '',
        journal ? `Trader Memory basata sugli ultimi ${journal.sampleSize} trade caricati: ${journal.closedCount} chiusi, P&L realizzato ${formatJournalPnl(journal.realizedPnl)}, win rate ${journal.winRate == null ? 'N/D' : `${journal.winRate.toFixed(1)}%`}; gruppi migliori/peggiori: ${JSON.stringify({ bestStrategy: journal.bestStrategy, worstStrategy: journal.worstStrategy, bestSession: journal.bestSession, worstSession: journal.worstSession, bestPattern: journal.bestPattern, recurringMistakes: journal.recurringMistakes })}; trade recenti: ${JSON.stringify(journal.recentTrades).slice(0, 5200)}.` : 'Trader Memory: Journal non caricato o non disponibile.',
        window.omnitradeJournalContextError ? `Errore Journal/Trader Memory: ${window.omnitradeJournalContextError}` : '',
        activeView?.id === 'view-diario' && getText('analysisJournalWrap')
            ? `Report di analisi archiviati visibili: ${getText('analysisJournalWrap').slice(0, 800)}`
            : ''
    ].filter(Boolean);
    return context.join('\n').slice(0, 15000);
}

let copilotLastFocus = null;
let copilotPreviousOverflow = '';
function apriCopilot(promptPrefill = '') {
    const dialog = document.getElementById('copilotDialog');
    if (!dialog) return;
    if (dialog.hidden) {
        copilotLastFocus = document.activeElement;
        copilotPreviousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
    }
    dialog.hidden = false;
    dialog.setAttribute('aria-hidden', 'false');
    const input = document.getElementById('chatInput');
    if (input) {
        if (promptPrefill && !input.value.trim()) input.value = promptPrefill;
        window.requestAnimationFrame(() => input.focus());
    }
}

function chiudiCopilot() {
    const dialog = document.getElementById('copilotDialog');
    if (!dialog || dialog.hidden) return;
    dialog.hidden = true;
    dialog.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = copilotPreviousOverflow;
    copilotPreviousOverflow = '';
    if (copilotLastFocus instanceof HTMLElement) copilotLastFocus.focus();
    copilotLastFocus = null;
}

document.addEventListener('keydown', event => {
    const dialog = document.getElementById('copilotDialog');
    if (!dialog || dialog.hidden) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        chiudiCopilot();
        return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter(element => !element.hidden);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});

// MARKET INTELLIGENCE: fonti esterne trattate esclusivamente come dati.
const briefingWatchlist = [
    ['SPX','^GSPC'], ['NDX','^NDX'], ['DJI','^DJI'], ['BTCUSD','BTC-USD'],
    ['XRPUSD','XRP-USD'], ['XAUUSD (future proxy)','GC=F'], ['DXY','DX-Y.NYB'],
    ['EURUSD','EURUSD=X'], ['WTI (future proxy)','CL=F'], ['Rame (future proxy)','HG=F'], ['Nvidia','NVDA'], ['Tecnologia (ETF XLK)','XLK']
];
const briefingTime = value => new Date(value).toLocaleString('it-IT', {timeZone:'Europe/Rome', dateStyle:'short', timeStyle:'short'});
function parseBlsCalendar(raw, now = Date.now(), source = 'BLS') {
    if (!/^BEGIN:VCALENDAR/m.test(raw)) throw new Error('Calendario '+source+' non valido');
    const events = [];
    let parsed = 0;
    const effectiveSource = source === 'BLS' && /^X-OMNITRADE-SOURCE:BLS-MONTHLY-LIST\r?$/m.test(raw) ? 'BLS, calendario mensile' : source;
    const chunks = raw.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1);
    if (!chunks.length) throw new Error('Calendario senza eventi leggibili');
    const eastern = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric',hourCycle:'h23'});
    for (const chunk of chunks) {
        const title = chunk.match(/^SUMMARY(?:;[^:\r\n]*)?:(.+)$/m)?.[1]?.trim().replace(/\\([,;])/g,'$1');
        const date = chunk.match(/^DTSTART([^:\r\n]*):(\d{8}T\d{6}Z?)\s*$/m);
        if (!title || !date) continue;
        const v = date[2];
        const target = Date.UTC(+v.slice(0,4), +v.slice(4,6)-1, +v.slice(6,8), +v.slice(9,11), +v.slice(11,13), +v.slice(13,15));
        const canonical = new Date(target).toISOString().slice(0, 19).replace(/[-:]/g, '');
        if (canonical !== v.slice(0, 15)) continue;
        let time = target;
        if (!v.endsWith('Z')) {
            // BLS pubblica gli orari in Eastern Time. Gestione DST via Intl.
            if (date[1] && !/(?:^|;)TZID="?(?:America\/New_York|US[-\/]Eastern|Eastern Standard Time)"?(?:;|$)/i.test(date[1])) continue;
            for (let i=0;i<2;i++) {
                const p = Object.fromEntries(eastern.formatToParts(new Date(time)).map(x=>[x.type,x.value]));
                const local = Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
                time += target-local;
            }
        }
        parsed++;
        if (/^STATUS:CANCELLED\s*$/im.test(chunk)) continue;
        if (time>=now && time<=now+72*3600000) events.push({title:title.slice(0,200), time, source:effectiveSource});
    }
    if (!parsed) throw new Error('Calendario '+source+' senza date leggibili');
    return events.sort((a,b)=>a.time-b.time);
}
// Calendari ufficiali: date senza orario quando la fonte non lo pubblica.
const calendarSources = ['BLS','BEA','FOMC','BCE riunioni'];
function filterUpcomingCalendar(items, now) {
    const end = now + 72 * 3600000;
    const day = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit'
    });
    const first = day.format(now);
    const last = day.format(end);
    return items.filter(item => item.dateOnly
        ? item.dateOnly >= first && item.dateOnly <= last
        : item.time >= now && item.time <= end);
}

function previousCalendarSnapshot(storage, key, now = Date.now()) {
    try {
        const saved = JSON.parse(storage.getItem(key));
        if (!saved || !Number.isFinite(saved.verifiedAt) || saved.verifiedAt > now ||
            now - saved.verifiedAt > 24 * 3600000 || !Array.isArray(saved.items)) return null;
        const items = filterUpcomingCalendar(saved.items.filter(item => item &&
            typeof item.title === 'string' && typeof item.source === 'string' && Number.isFinite(item.time)), now);
        return items.length ? { verifiedAt: saved.verifiedAt, items } : null;
    } catch (_) {
        return null;
    }
}

function parseCentralBankCalendar(raw, source, now = Date.now()) {
    const rows = [];
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    if(source==='FOMC') {
        const sections=raw.split(/(\d{4}) FOMC Meetings/);
        for(let i=1;i<sections.length;i+=2) {
            const year=+sections[i];
            const matches=sections[i+1].matchAll(/fomc-meeting__month[^>]*>\s*(?:<strong>)?\s*([A-Za-z]+)\s*(?:<\/strong>)?\s*<\/div>\s*<div[^>]*fomc-meeting__date[^>]*>\s*(\d{1,2})\s*[-–]\s*(\d{1,2})/g);
            for(const m of matches) {
                const month=months.indexOf(m[1]);
                if(month<0 || +m[3]<+m[2]) continue;
                rows.push({year,month,day:+m[3],title:'FOMC — ultimo giorno della riunione'});
            }
        }
    } else if(source==='BCE riunioni') {
        for(const m of raw.matchAll(/<dt[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
            if(/monetary policy meeting/i.test(m[4]) && !/non-monetary/i.test(m[4]) && /Day 2/i.test(m[4])) rows.push({year:+m[3],month:+m[2]-1,day:+m[1],title:'BCE — riunione di politica monetaria e conferenza stampa'});
        }
    }
    if(!rows.length) throw new Error('Calendario '+source+' non leggibile');
    const localDay=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
    const today=localDay(now), limit=localDay(now+72*3600000);
    return rows.map(r=>{const date=new Date(Date.UTC(r.year,r.month,r.day));return {title:r.title,source,time:date.getTime(),dateOnly:date.toISOString().slice(0,10)};})
        .filter(r=>r.dateOnly>=today&&r.dateOnly<=limit);
}
function parseOfficialNews(raw, source, now = Date.now()) {
    const doc = new DOMParser().parseFromString(raw,'application/xml');
    if (doc.querySelector('parsererror') || !doc.querySelector('rss, feed, RDF')) throw new Error('Feed non valido');
    return [...doc.querySelectorAll('item, entry')].map(item => {
        const title = item.querySelector('title')?.textContent?.trim();
        const time = Date.parse(item.querySelector('pubDate, published, updated, date')?.textContent || '');
        return { title: title?.slice(0,220), time, source };
    }).filter(item=>item.title && Number.isFinite(item.time) && item.time<=now && item.time>=now-72*3600000)
        .sort((a,b)=>b.time-a.time).slice(0,5);
}
function parseNvidiaFilings(raw, now = Date.now()) {
    const recent = JSON.parse(raw)?.filings?.recent;
    if (!Array.isArray(recent?.form) || !Array.isArray(recent.acceptanceDateTime) || !Array.isArray(recent.accessionNumber)) {
        throw new Error('Dati SEC non leggibili');
    }
    const forms = new Set(['8-K', '8-K/A', '10-Q', '10-Q/A', '10-K', '10-K/A']);
    const seen = new Set();
    const filings = [];
    for (const [index, form] of recent.form.entries()) {
        const accession = recent.accessionNumber[index];
        const accepted = recent.acceptanceDateTime[index];
        if (!forms.has(form) || !/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/(Z|[+-]\d{2}:\d{2})$/.test(accepted)) continue;
        const time = Date.parse(accepted);
        if (!Number.isFinite(time) || time > now || time < now - 72 * 3600000 || seen.has(accession)) continue;
        seen.add(accession);
        filings.push({
            title: 'Nvidia — deposito SEC ' + form,
            time,
            source: 'SEC / Nvidia',
            url: 'https://www.sec.gov/Archives/edgar/data/1045810/' + accession.replace(/-/g, '') + '/' + accession + '-index.htm'
        });
    }
    return filings.sort((a, b) => b.time - a.time).slice(0, 5);
}

function briefingMarketObservation(json, label, now = Date.now()) {
    const result = json?.chart?.result?.[0];
    const quote = quotaYahoo(json);
    const zone = result.meta.exchangeTimezoneName || 'UTC';
    const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    const lastDay = formatter.format(quote.quotedAt);
    const sessions = new Map();
    const closes = result.indicators?.quote?.[0]?.close || [];
    for (const [index, timestamp] of (result.timestamp || []).entries()) {
        const time = timestamp * 1000;
        const close = closes[index];
        if (!Number.isFinite(time) || time <= 0 || time >= quote.quotedAt || !Number.isFinite(close) || close <= 0) continue;
        const day = formatter.format(time);
        if (day >= lastDay || time <= (sessions.get(day)?.time || 0)) continue;
        sessions.set(day, { day, time, close });
    }
    const daily = [...sessions.values()].sort((a, b) => a.time - b.time);
    const previous = daily.at(-1);
    return {
        label,
        ...quote,
        daily,
        change: previous && now - quote.quotedAt <= 4 * 86400000 ? (quote.price / previous.close - 1) * 100 : null
    };
}

function briefingDailyMetrics(daily = [], now = Date.now()) {
    const sessions = daily.slice(-21);
    if (sessions.length < 21 || now - sessions.at(-1).time > 7 * 86400000) return null;
    const returns = new Map();
    for (let index = 1; index < sessions.length; index++) {
        const previous = sessions[index - 1];
        const current = sessions[index];
        returns.set(previous.day + '/' + current.day, current.close / previous.close - 1);
    }
    const values = [...returns.values()];
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
    return {
        returns,
        volatility: Math.sqrt(variance) * 100,
        momentum: (sessions.at(-1).close / sessions[0].close - 1) * 100
    };
}

function briefingCorrelation(first, second) {
    const pairs = [...first].filter(([interval]) => second.has(interval))
        .map(([interval, value]) => [value, second.get(interval)]);
    if (pairs.length < 10) return null;
    const [sumX, sumY] = pairs.reduce(([x, y], pair) => [x + pair[0], y + pair[1]], [0, 0]);
    const meanX = sumX / pairs.length;
    const meanY = sumY / pairs.length;
    let covariance = 0;
    let varianceX = 0;
    let varianceY = 0;
    for (const [x, y] of pairs) {
        const dx = x - meanX;
        const dy = y - meanY;
        covariance += dx * dy;
        varianceX += dx ** 2;
        varianceY += dy ** 2;
    }
    if (varianceX === 0 || varianceY === 0) return null;
    return { value: Math.max(-1, Math.min(1, covariance / Math.sqrt(varianceX * varianceY))), count: pairs.length };
}
let intelligenceCache = null;
let briefingInterpretationCache = null;
let intelligencePending = null;
async function loadMarketIntelligence(force = false) {
    if (!force && intelligenceCache && Date.now()-intelligenceCache.fetchedAt<300000) return intelligenceCache;
    if (intelligencePending) return intelligencePending;
    intelligencePending = (async()=>{
        const feeds = [
            ['BLS','bls-calendar',parseBlsCalendar],
            ['BEA','bea-calendar',raw=>parseBlsCalendar(raw,Date.now(),'BEA')],
            ['FOMC','fed-calendar',raw=>parseCentralBankCalendar(raw,'FOMC')],
            ['BCE riunioni','ecb-calendar',raw=>parseCentralBankCalendar(raw,'BCE riunioni')],
            ['Federal Reserve','fed-news',raw=>parseOfficialNews(raw,'Federal Reserve')],
            ['BCE','ecb-news',raw=>parseOfficialNews(raw,'BCE')],
            ['SEC / Nvidia','nvidia-filings',parseNvidiaFilings]
        ];
        const official = Promise.all(feeds.map(async ([source, type, parse]) => {
            const isCalendar = calendarSources.includes(source);
            const key = 'omnitrade_calendar_v1_' + type;
            try {
                const response = await fetchConFallback(type, {}, '');
                const items = parse(await response.text());
                const verifiedAt = Date.now();
                if (isCalendar) {
                    try { localStorage.setItem(key, JSON.stringify({ verifiedAt, items })); }
                    catch (_) { /* A fresh response remains valid when storage is disabled. */ }
                }
                return { source, ok: true, items, verifiedAt };
            } catch (error) {
                if (isCalendar) {
                    try {
                        const saved = previousCalendarSnapshot(localStorage, key);
                        if (saved) return { source, ok: true, cached: true, error: error.message, ...saved };
                    } catch (_) { /* Storage may be unavailable in the browser. */ }
                }
                return { source, ok: false, items: [], error: error.message };
            }
        }));
        const assets = [];
        for(let i=0;i<briefingWatchlist.length;i+=5) {
            assets.push(...await Promise.all(briefingWatchlist.slice(i,i+5).map(async ([label,ticker])=>{
                try {
                    const data = await fetchYahooChart(ticker,'1d','3mo');
                    return briefingMarketObservation(data,label);
                } catch (_) {return {label, unavailable:true};}
            })));
        }
        const results = await official;
        intelligenceCache = {fetchedAt:Date.now(), assets, results};
        return intelligenceCache;
    })().finally(()=>{intelligencePending=null;});
    return intelligencePending;
}
function buildMarketBriefing(snapshot, regime, now = Date.now()) {
    const lines = ['BRIEFING MERCATI — '+briefingTime(now),'','MARKET REGIME'];
    lines.push(regime ? regime.label+' — '+regime.score+'/100. '+regime.changes+' (variazioni su circa 5 sedute; fonti indicative).' : 'Non disponibile: fonti insufficienti.');
    if(regime?.observations) lines.push('Osservazioni regime: '+Object.entries(regime.observations).map(([key,v])=>key+' '+briefingTime(v.quotedAt)).join('; '));
    lines.push('', 'WATCHLIST — VARIAZIONE DALLA SEDUTA PRECEDENTE');
    for(const asset of snapshot.assets) {
        if(asset.unavailable) { lines.push(asset.label+': dato non disponibile'); continue; }
        const change = asset.change == null ? 'variazione N/D' : (asset.change>=0?'+':'')+asset.change.toFixed(2)+'%';
        const instrument = [asset.symbol, asset.instrumentType].filter(Boolean).join(' · ');
        const delay = asset.declaredDelayMinutes > 0 ? ' | ritardo dichiarato ' + asset.declaredDelayMinutes + ' min' : '';
        lines.push(asset.label + (instrument ? ' (' + instrument + ')' : '') + ': '
            + asset.price.toLocaleString('it-IT', { maximumFractionDigits: 4 }) + ' ' + asset.currency
            + ' | ' + change + ' | ' + asset.source + ' (indicativo)' + delay
            + ' | rilevazione ' + briefingTime(asset.quotedAt) + (now - asset.quotedAt > 900000 ? ' | non recente' : ''));
    }
    lines.push('', 'EVENTI CRITICI — PROSSIME 72 ORE (ORA ITALIANA)');
    for(const source of calendarSources){
        const calendar=snapshot.results.find(x=>x.source===source);
        if(!calendar?.ok)lines.push('Calendario '+source+' non disponibile.'+(calendar?.error ? ' '+calendar.error : ''));
        else if (calendar.cached) lines.push('Calendario ' + source + ': fonte al momento non raggiungibile. Eventi conservati dalla verifica del ' + briefingTime(calendar.verifiedAt) + '.');
        else if (!filterUpcomingCalendar(calendar.items, now).length) lines.push('Nessuna pubblicazione ' + source + ' rilevata nell’intervallo.');
    }
    const upcoming = filterUpcomingCalendar(snapshot.results.filter(feed => calendarSources.includes(feed.source) && feed.ok).flatMap(feed => feed.items), now).sort((a, b) => a.time - b.time);
    for(const e of upcoming)lines.push((e.dateOnly ? e.dateOnly.split('-').reverse().join('/')+' (orario non pubblicato)' : briefingTime(e.time))+' — '+e.title+' ['+e.source+']');
    lines.push('Copertura calendario: BLS, BEA, FOMC e BCE. Le date dei prossimi risultati societari non sono coperte.');
    lines.push('', 'COMUNICATI UFFICIALI — ULTIME 72 ORE');
    for(const feed of snapshot.results.filter(x=>!calendarSources.includes(x.source))) {
        if(!feed.ok) lines.push(feed.source+': fonte non disponibile.');
        else if(!feed.items.length) lines.push(feed.source+': nessun comunicato recente rilevato.');
        else for(const item of feed.items) lines.push(briefingTime(item.time)+' — '+item.title+' ['+feed.source+']'+(item.url ? ' '+item.url : ''));
    }
    lines.push('', 'RISCHI E FORZA RELATIVA');
    const comparable = snapshot.assets.filter(x=>!x.unavailable&&now-x.quotedAt<=900000&&Number.isFinite(x.change)).sort((a,b)=>b.change-a.change);
    lines.push(comparable.length>=2 ? 'Tra le quotazioni indicative recenti: maggiore variazione '+comparable[0].label+', minore '+comparable.at(-1).label+'. Orari e mercati possono differire.' : 'Confronto non affidabile: dati recenti insufficienti.');
    lines.push('VIX, DXY e Treasury: consultare il regime sopra. Nessuna causalità verificata; dati indicativi, non feed di esecuzione.');
    lines.push('', 'MOMENTUM, VOLATILITÀ E CORRELAZIONI');
    const metrics = new Map(snapshot.assets.map(asset => [asset.label, briefingDailyMetrics(asset.daily, now)]));
    for (const [label, metric] of metrics) {
        if (metric) lines.push(label + ': momentum ' + metric.momentum.toFixed(2) + '% | volatilità giornaliera ' + metric.volatility.toFixed(2) + '% (20 rendimenti).');
    }
    if (![...metrics.values()].some(Boolean)) lines.push('Serie giornaliere recenti insufficienti per le metriche.');
    for (const label of ['NDX', 'DXY', 'BTCUSD', 'Nvidia']) {
        const base = metrics.get('SPX');
        const other = metrics.get(label);
        const correlation = base && other && briefingCorrelation(base.returns, other.returns);
        lines.push('SPX / ' + label + ': ' + (correlation
            ? correlation.value.toFixed(2) + ' (' + correlation.count + ' intervalli comuni)'
            : 'correlazione non disponibile'));
    }
    lines.push('Chiusure Yahoo Finance per data della sede di negoziazione. Gli orari di chiusura possono differire.');
    lines.push('', 'SCENARI CONDIZIONALI');
    const quotes = new Map(comparable.map(asset => [asset.label, asset.change]));
    const [spx, ndx, dxy] = ['SPX', 'NDX', 'DXY'].map(label => quotes.get(label));
    if ([spx, ndx, dxy].every(Number.isFinite)) {
        const aligned = (spx > 0 && ndx > 0 && dxy <= 0) ? 'rialzista'
            : (spx < 0 && ndx < 0 && dxy >= 0) ? 'ribassista' : 'neutrale';
        lines.push('Lo snapshot è coerente con lo scenario ' + aligned + ' secondo le condizioni sotto.');
    } else {
        lines.push('Scenario corrente non classificabile: servono variazioni indicative recenti di SPX, NDX e DXY.');
    }
    lines.push(
        'Rialzista: SPX e NDX sopra la chiusura precedente, con DXY stabile o in calo. La conferma sui due indici viene meno se uno torna alla chiusura precedente o se DXY sale. NDX e Nvidia aiutano a distinguere la partecipazione della tecnologia.',
        'Ribassista: SPX e NDX sotto la chiusura precedente, con DXY stabile o in rialzo. La conferma viene meno se uno dei due indici recupera la chiusura precedente o se DXY scende. Il movimento di EURUSD può confermare o divergere dal segnale del dollaro.',
        'Neutrale: indici o dollaro divergenti. Lo scenario decade quando indici e dollaro soddisfano insieme uno dei due criteri direzionali. Oro, rame e WTI possono seguire catalizzatori propri.'
    );
    if (upcoming.length) lines.push('Dopo il prossimo evento in elenco, confronta le quotazioni prima e dopo il rilascio. Una variazione concomitante non stabilisce la causa.');
    return lines.join('\n');
}

async function generaBriefingGiornaliero({ force = false } = {}) {
    const button = document.getElementById('btnTodayBriefing');
    const output = document.getElementById('todayBriefingOutput');
    if (!button || !output || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Generazione…';
    output.textContent = 'Sto verificando prezzi, eventi e comunicati ufficiali…';
    try {
        const [snapshot] = await Promise.all([loadMarketIntelligence(force), calcolaMarketRegime(true)]);
        const regime = window.omnitradeRegimeContextError ? null : window.omnitradeRegimeSnapshot;
        const base = buildMarketBriefing(snapshot, regime);
        // Il report fattuale è completo anche con AI irraggiungibile.
        output.textContent = base;
        let report = base;
        try {
            if (!snapshot.assets.some(asset=>!asset.unavailable) && !snapshot.results.some(feed=>feed.ok)) throw new Error('Nessuna fonte disponibile');
            const interpretation = !force && briefingInterpretationCache?.snapshot === snapshot ? briefingInterpretationCache.text : await inviaRichiestaAICopilot(
                'Commenta in massimo 4 frasi i rischi e le possibili interpretazioni dei dati forniti. Distingui fatti e ipotesi. Non inventare eventi, prezzi o cause. Non dare indicazioni di acquisto/vendita. Non ripetere il briefing.',
                {level:'quick',format:'free',context:base});
            if(typeof interpretation!=='string' || !interpretation.trim()) throw new Error('Risposta vuota');
            briefingInterpretationCache = {snapshot,text:interpretation};
            if(typeof interpretation==='string' && interpretation.trim()) report += '\n\nINTERPRETAZIONE AI (NON VERIFICATA)\n'+formatBriefingForDisplay(interpretation);
        } catch (_) {
            report += '\n\nInterpretazione AI non disponibile; il briefing fattuale resta consultabile.';
        }
        output.textContent = report;
        try {
            const session = await getCopilotSession();
            await salvaReportGiornaliero(session,'briefing',dataLocaleIso(),report);
        } catch (_) { /* Salvataggio facoltativo: il report rimane visibile. */ }
    } catch(error) {
        output.textContent = 'Briefing non disponibile: '+error.message;
    } finally {
        button.disabled = false;
        button.textContent = 'Rigenera briefing';
    }
}

function formatBriefingForDisplay(content) {
    return String(content || '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
        .replace(/^\s{0,3}#{1,6}\s*/gm, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\*/g, '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

async function generaDailyDebrief({ automatic = false, force = false, trades = null } = {}) {
    const output = document.getElementById('dailyDebriefOutput');
    const button = document.getElementById('btnDailyDebrief');
    if (!output || button?.disabled) return;
    if (button) {
        button.disabled = true;
        if (force) button.textContent = 'Generazione…';
    }
    if (automatic) output.innerHTML = '<p class="placeholder-text">Preparazione del debrief giornaliero…</p>';
    try {
        const session = await getCopilotSession();
        const reportDate = dataLocaleIso();
        if (!force) {
            const existing = await leggiReportGiornaliero(session, 'debrief', reportDate);
            if (existing?.content) {
                output.textContent = existing.content;
                return;
            }
        }
        const journalTrades = trades || window.omnitradeJournalSnapshot?.todayTrades || window.omnitradeJournalSnapshot?.recentTrades || [];
        const todayTrades = journalTrades.filter(trade => dataLocaleIso(trade.entry_time || trade.date) === reportDate);
        const closedTrades = todayTrades.filter(trade =>
            trade.result !== 'open' && trade.pnl != null && Number.isFinite(Number(trade.pnl))
        );
        if (!todayTrades.length) {
            output.innerHTML = '<p class="placeholder-text">Nessun trade registrato oggi. Il debrief si aggiornerà automaticamente dopo il primo inserimento nel Journal.</p>';
            return;
        }
        const wins = closedTrades.filter(trade => Number(trade.pnl) > 0);
        const netPnl = closedTrades.reduce((sum, trade) => sum + Number(trade.pnl), 0);
        const bestTrade = [...closedTrades].sort((a, b) => Number(b.pnl) - Number(a.pnl))[0];
        const mistakeCounts = new Map();
        todayTrades.map(trade => String(trade.mistake_tag || trade.mistake || '').trim())
            .filter(Boolean)
            .forEach(mistake => mistakeCounts.set(mistake, (mistakeCounts.get(mistake) || 0) + 1));
        const mostFrequentMistake = [...mistakeCounts.entries()].sort((a, b) => b[1] - a[1])[0];
        const debriefContext = [
            `Data locale: ${reportDate}`,
            `Trade registrati oggi: ${todayTrades.length}`,
            `Trade chiusi con P&L: ${closedTrades.length}`,
            `Win rate sui soli trade chiusi: ${closedTrades.length ? `${(wins.length / closedTrades.length * 100).toFixed(1)}%` : 'N/D'}`,
            `P&L realizzato: ${closedTrades.length ? formatJournalPnl(netPnl) : 'N/D'}`,
            `Errore/pattern più frequente registrato: ${mostFrequentMistake ? `${mostFrequentMistake[0]} (${mostFrequentMistake[1]})` : 'nessuno registrato'}`,
            `Miglior trade chiuso: ${bestTrade ? `${bestTrade.ticker || 'asset non specificato'} ${bestTrade.direction || ''}, P&L ${formatJournalPnl(bestTrade.pnl)}` : 'N/D: nessun trade chiuso con P&L'}`,
            `Trade del giorno: ${JSON.stringify(todayTrades.slice(0, 20).map(trade => ({
                ticker: trade.ticker,
                direction: trade.direction,
                strategy: trade.strategy_name || trade.strategy,
                session: trade.session_tag || trade.session,
                result: trade.result,
                pnl: trade.pnl == null ? null : Number(trade.pnl),
                emotion: trade.emotional_state || trade.emotionalState,
                mistake: trade.mistake_tag || trade.mistake,
                notes: String(trade.notes || '').slice(0, 180)
            })))}`
        ].join('\n');
        const accountContext = await preparaContestoCopilot();
        const memory = window.omnitradeJournalSnapshot;
        const context = `${accountContext.slice(0, 6500)}\n\nDati verificati per il Daily Debrief:\n${debriefContext}\n\nTrader Memory: ${memory ? JSON.stringify({ sampleSize: memory.sampleSize, bestStrategy: memory.bestStrategy, worstStrategy: memory.worstStrategy, bestSession: memory.bestSession, worstSession: memory.worstSession, bestPattern: memory.bestPattern, worstPattern: memory.worstPattern, recurringMistakes: memory.recurringMistakes }) : 'non disponibile'}`;
        const prompt = `Scrivi un Daily Debrief conciso per la data indicata, usando solo il contesto. Riporta trade eseguiti, win rate sui soli trade chiusi, P&L, errore principale, miglior trade e valutazione della giornata. Non inferire errori o prestazioni non presenti nei campi; se il campione è insufficiente, dichiaralo e non attribuire causalità. Nessuna consulenza finanziaria. Mantieni il formato OmniTrade standard.`;
        const debrief = await inviaRichiestaAICopilot(prompt, { level: 'deep', context });
        await salvaReportGiornaliero(session, 'debrief', reportDate, debrief);
        output.textContent = debrief;
    } catch (error) {
        output.textContent = `Daily Debrief non disponibile: ${error.message}. Verifica accesso, configurazione AI e migration copilot_daily_reports su Supabase.`;
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = 'Rigenera debrief';
        }
    }
}

function rispostaRapidaDaGlossario(query) {
    const normalized = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!/(cos['’`]?e|che cos|cosa significa|definizion|definisci|spiegami|formula)/i.test(normalized)) return null;
    const terms = [
        { names: ['vwap'], definition: 'Prezzo medio ponderato per i volumi: somma(prezzo × volume) / somma(volume). Nei grafici OmniTrade è una stima OHLCV per candela, non un calcolo tick-by-tick.' },
        { names: ['profit factor'], definition: 'Profitti lordi divisi per il valore assoluto delle perdite lorde, calcolati sul campione selezionato. Se non ci sono perdite, il rapporto può non essere definito.' },
        { names: ['win rate', 'tasso di vincita'], definition: 'Percentuale di trade chiusi in profitto sul totale dei trade chiusi considerati; i trade aperti non dovrebbero entrare nel denominatore.' },
        { names: ['drawdown'], definition: 'Riduzione dell’equity da un picco precedente al successivo minimo, prima di un nuovo massimo. Specifica sempre se la misura è assoluta o percentuale.' },
        { names: ['expectancy', 'valore atteso'], definition: 'P&L medio per trade nel campione. Una stima storica dipende dalla qualità dei dati e non garantisce risultati futuri.' },
        { names: ['risk reward', 'risk/reward', 'r/r'], definition: 'Rapporto tra ricompensa potenziale e rischio pianificato, misurati rispetto a entry, target e stop; non è una probabilità di successo.' },
        { names: ['market regime'], definition: 'Sintesi del contesto di mercato basata su indicatori e proxy scelti. In OmniTrade è descrittiva e non determina operazioni o allocazioni.' },
        { names: ['order book', 'book ordini'], definition: 'Snapshot degli ordini limite bid e ask presenti su uno specifico exchange; può cambiare rapidamente e non rappresenta tutti i mercati né garantisce esecuzioni.' },
        { names: ['flow score'], definition: 'Punteggio composito descrittivo di OmniTrade, ponderato sulle componenti disponibili (VWAP, volume OHLCV, order book e Market Regime). La copertura può variare e non è un segnale predittivo.' }
    ];
    const match = terms.find(term => term.names.some(name => normalized.includes(name)));
    if (!match) return null;
    return `Analisi\n${match.definition}\n\nRischi\nÈ una definizione didattica, non una previsione né una raccomandazione.\n\nAzione consigliata\nControlla formula, timeframe e campione prima di interpretare la metrica.\n\nMotivazione\nRisposta locale dal glossario: pronta senza chiamate al provider AI.`;
}

function riepilogoForzaRelativa(snapshot, now = Date.now()) {
    const ranked = snapshot.assets.filter(asset => !asset.unavailable &&
        Number.isFinite(asset.change) && Number.isFinite(asset.quotedAt) &&
        asset.quotedAt > 0 && asset.quotedAt <= now + 5000 && now - asset.quotedAt <= 900000)
        .sort((left, right) => right.change - left.change);
    if (ranked.length < 2) {
        return 'Forza relativa non disponibile: servono almeno due variazioni indicative confrontabili rilevate negli ultimi 15 minuti.';
    }

    const lines = ranked.map(asset =>
        `${asset.label}: ${asset.change >= 0 ? '+' : ''}${asset.change.toFixed(2)}% · ${asset.source} · ${briefingTime(asset.quotedAt)}`);
    return ['Variazioni indicative dalla seduta precedente, ordinate dalla maggiore alla minore.',
        ...lines, 'Le rilevazioni e le chiusure di riferimento possono avere orari diversi.'].join('\n');
}

async function inviaInChat() {
    const input = document.getElementById('chatInput');
    if (input.value.trim() === "") return;
    const chatBox = document.getElementById('chatBox');
    const userText = input.value;
    chatBox.innerHTML += `<div class="msg user">${escapeHtml(userText)}</div>`;
    input.value = "";
    chatBox.scrollTop = chatBox.scrollHeight;

    const idAttesa = 'attesa-' + Date.now();
    chatBox.innerHTML += `<div class="msg ai" id="${idAttesa}"><em>Sto pensando...</em></div>`;
    chatBox.scrollTop = chatBox.scrollHeight;

    try {
        const level = document.getElementById('copilotResponseLevel')?.value || 'trading';
        const localGlossary = level === 'quick' ? rispostaRapidaDaGlossario(userText) : null;
        const asksRelativeStrength = /^quali asset mostrano (?:la )?maggiore forza relativa[?.]?$/i.test(userText.trim());
        const risposta = localGlossary || (asksRelativeStrength
            ? riepilogoForzaRelativa(await loadMarketIntelligence())
            : await inviaRichiestaAICopilot(userText, { level }));
        document.getElementById(idAttesa).innerHTML = escapeHtml(risposta).replace(/\n/g, '<br>');
    } catch (e) {
        const elAttesa = document.getElementById(idAttesa);
        elAttesa.textContent = `AI Copilot non disponibile: ${e.message}. Nessuna risposta dimostrativa viene mostrata.`;
    }
    chatBox.scrollTop = chatBox.scrollHeight;
}

/* ============ PORTAFOGLIO: STATO E AZIONI ============ */
let modalitaCorrente = 'reale';
let schedaDiarioCorrente = 'positions';
let equityChart = null;

function aggiornaSchedeDiario() {
    document.querySelectorAll('[data-diary-tab]').forEach(tab => {
        const selected = tab.dataset.diaryTab === schedaDiarioCorrente;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('[data-diary-panel]').forEach(panel => {
        panel.hidden = panel.dataset.diaryPanel !== schedaDiarioCorrente;
    });
    const demoBanner = document.getElementById('diaryDemoBanner');
    if (demoBanner) demoBanner.hidden = modalitaCorrente !== 'demo';
}

function selezionaSchedaDiario(scheda) {
    if (!['positions', 'history', 'journal', 'statistics'].includes(scheda)) return;
    setWorkspace('performance', scheda === 'journal' ? 'diario' : 'portafoglio');
    schedaDiarioCorrente = scheda;
    aggiornaSchedeDiario();
}

function apriFormNuovaPosizione() {
    selezionaSchedaDiario('positions');
    const form = document.getElementById('positionEntryDetails');
    if (!form) return;
    form.open = true;
    form.scrollIntoView({ block: 'start' });
    document.getElementById('posTicker')?.focus({ preventScroll: true });
}

document.addEventListener('keydown', event => {
    const tab = event.target instanceof Element ? event.target.closest('[data-diary-tab]') : null;
    if (!tab) return;
    const tablist = tab.closest('[role="tablist"]');
    if (!tablist) return;
    const tabs = Array.from(tablist.querySelectorAll('[data-diary-tab]'));
    const currentIndex = tabs.indexOf(tab);
    if (currentIndex < 0) return;

    let nextIndex;
    switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
            nextIndex = (currentIndex + 1) % tabs.length;
            break;
        case 'ArrowLeft':
        case 'ArrowUp':
            nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            break;
        case 'Home':
            nextIndex = 0;
            break;
        case 'End':
            nextIndex = tabs.length - 1;
            break;
        default:
            return;
    }

    event.preventDefault();
    tabs[nextIndex].click();
    const selectedTab = Array.from(document.querySelectorAll('[data-diary-tab]'))
        .find(candidate => candidate.dataset.diaryTab === tabs[nextIndex].dataset.diaryTab
            && candidate.getClientRects().length > 0);
    selectedTab?.focus();
});

function recordedNumber(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return NaN;
    return Number(value);
}

function portfolioPnl(direction, entry, exit, quantity) {
    const [opening, closing, size] = [entry, exit, quantity].map(recordedNumber);
    if (!['long', 'short'].includes(direction)
        || ![opening, closing, size].every(value => Number.isFinite(value) && value > 0)) {
        throw Error('Direzione, prezzi o quantità della posizione non validi.');
    }
    const pnl = (direction === 'long' ? closing - opening : opening - closing) * size;
    if (!Number.isFinite(pnl)) throw Error('P&L fuori intervallo.');
    return pnl === 0 ? 0 : pnl;
}

function portfolioUsdQuote(quote) {
    return ['fresh', 'indicative'].includes(quote?.freshness)
        && quote.currency === 'USD' && Number.isFinite(quote.price) && quote.price > 0;
}

function aggiornaDashboardPortfolio(snapshot) {
    snapshot.updatedAt = Date.now();
    window.omnitradePortfolioSnapshot = snapshot;
    const values = {
        homeKpiSaldo: snapshot.balance,
        homeKpiPnl: snapshot.pnl,
        homeKpiOpenPositions: Number.isFinite(snapshot.openPositions) ? String(snapshot.openPositions) : '—',
        homeKpiWinrate: snapshot.winRate,
        homeKpiProfitFactor: snapshot.profitFactor,
        homeKpiDrawdown: snapshot.drawdown
    };
    Object.entries(values).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
    });
    const pnlElement = document.getElementById('homeKpiPnl');
    if (pnlElement) {
        if (Number.isFinite(snapshot.pnlValue)) {
            pnlElement.style.color = snapshot.pnlValue < 0 ? UI_COLORS.down : UI_COLORS.up;
        } else {
            pnlElement.style.removeProperty('color');
        }
    }
    const status = document.getElementById('homePortfolioStatus');
    if (status) status.textContent = '';
}

function impostaModalita(m) {
    if (!['reale', 'demo'].includes(m)) return;
    modalitaCorrente = m;
    document.querySelectorAll('.segmented-modalita button').forEach(button => {
        const selected = button.dataset.mode === m;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    aggiornaSchedeDiario();
    ricalcolaPortafoglio();
}

async function prendiPrezzoLive(inputId, tickerSourceId) {
    const source = document.getElementById(tickerSourceId);
    const ticker = source.value.trim().toUpperCase();
    if (!ticker) { toast('Scrivi prima un ticker.', 'error'); return; }
    try {
        const quote = await ottieniQuotaMercato(ticker);
        if (!portfolioUsdQuote(quote)) throw Error('Quota USD recente non disponibile');
        if (source.value.trim().toUpperCase() !== ticker) return;
        document.getElementById(inputId).value = quote.price;
        toast('Quota indicativa USD recuperata per ' + ticker + '.', 'success');
    } catch (e) {
        toast('Live non disponibile (' + e.message + '). Inseriscilo manualmente.', 'error');
    }
}

async function registraMovimento() {
    const tipo = document.getElementById('movTipo').value;
    const importo = recordedNumber(document.getElementById('movImporto').value);
    const nota = document.getElementById('movNota').value.trim();
    if (!['deposito','prelievo'].includes(tipo)||!Number.isFinite(importo)||importo <= 0) { toast('Inserisci un importo valido.', 'error'); return; }
    try {
        const { data: movimento, error } = await sb.from('wallet_movimenti')
            .insert({ modalita: modalitaCorrente, tipo, importo, nota: nota || null })
            .select('id').single();
        if (error) throw error;
        toast((tipo === 'deposito' ? 'Deposito' : 'Prelievo') + ' registrato con successo.', 'success');
        document.getElementById('movImporto').value = '';
        document.getElementById('movNota').value = '';
        ricalcolaPortafoglio();
        await notificaPersonale('portfolio', 'Portfolio aggiornato', 'È stato registrato un movimento nel tuo portfolio.', 'portfolio', movimento.id);
    } catch (e) {
        toast('Errore nel salvataggio: ' + e.message + ' — hai eseguito schema_wallet_supabase.sql su Supabase?', 'error');
    }
}

async function registraApertura() {
    const ticker = document.getElementById('posTicker').value.trim().toUpperCase();
    const direzione = document.getElementById('posDirezione').value;
    const quantita = recordedNumber(document.getElementById('posQuantita').value);
    const prezzo = recordedNumber(document.getElementById('posPrezzo').value);
    const rrValRaw = document.getElementById('posRR').value.trim();
    const rr = rrValRaw ? recordedNumber(rrValRaw) : null;
    const nota = document.getElementById('posNota').value.trim();
    if (!/^[A-Z0-9.^=-]{1,40}$/.test(ticker) || !['long', 'short'].includes(direzione)
        || ![quantita, prezzo].every(value => Number.isFinite(value) && value > 0)
        || (rr != null && (!Number.isFinite(rr) || rr <= 0))) {
        toast("Controlla ticker, direzione, quantità, prezzo d'ingresso e R/R.", 'error');
        return;
    }
    try {
        const { data: posizione, error } = await sb.from('wallet_posizioni')
            .insert({ modalita: modalitaCorrente, ticker, direzione, quantita, prezzo_ingresso: prezzo, rr_pianificato: rr, stato: 'aperta', nota: nota || null })
            .select('id').single();
        if (error) throw error;
        toast('Posizione ' + ticker + ' aperta.', 'success');
        ['posQuantita', 'posPrezzo', 'posRR', 'posNota'].forEach(id => document.getElementById(id).value = '');
        ricalcolaPortafoglio();
        await notificaPersonale('portfolio', 'Posizione aperta', `Posizione ${ticker} registrata nel portfolio.`, 'portfolio', posizione.id);
    } catch (e) {
        toast('Errore apertura posizione: ' + e.message + ' — hai eseguito schema_wallet_supabase.sql su Supabase?', 'error');
    }
}

async function chiediChiusura(id, ticker) {
    let suggerito = '';
    try {
        const quote = await ottieniQuotaMercato(ticker);
        if (portfolioUsdQuote(quote)) suggerito = String(quote.price);
    } catch { /* Inserimento manuale. */ }
    apriModale({
        titolo: 'Chiudi posizione — ' + ticker,
        campi: [{ id: 'prezzoUscita', label: 'Prezzo di uscita' + (suggerito ? ' (quota indicativa, verifica con il broker)' : ' (inseriscilo manualmente)'), tipo: 'number', valore: suggerito, placeholder: 'Prezzo di chiusura' }],
        testoConferma: 'Chiudi posizione',
        onConferma: (v) => eseguiChiusura(id, recordedNumber(v.prezzoUscita))
    });
}

async function eseguiChiusura(id, prezzoUscita) {
    if (!Number.isFinite(prezzoUscita)||prezzoUscita<=0) { toast('Prezzo di uscita non valido.', 'error'); return; }
    try {
        const { data, error } = await sb.from('wallet_posizioni').select('*').eq('id', id).single();
        if (error) throw error;
        if (data.stato !== 'aperta') throw Error('Posizione non aperta');
        const pnl = portfolioPnl(data.direzione, data.prezzo_ingresso, prezzoUscita, data.quantita);
        const esito = pnl > 0 ? 'vincita' : (pnl < 0 ? 'perdita' : null);
        const { data:closed,error:err2 }=await sb.from('wallet_posizioni').update({prezzo_uscita:prezzoUscita,stato:'chiusa',chiusa_il:new Date().toISOString(),pnl,esito}).eq('id',id).eq('stato','aperta').select('id').maybeSingle();
        if(err2)throw err2;
        if(!closed)throw Error('Posizione già chiusa o non disponibile');
        toast('Posizione chiusa — PnL: ' + (pnl >= 0 ? '+' : '') + pnl.toFixed(2), pnl >= 0 ? 'success' : 'error');
        ricalcolaPortafoglio();
        await notificaPersonale('portfolio', 'Posizione chiusa', `La posizione ${data.ticker} è stata chiusa.`, 'portfolio', id);
    } catch (e) {
        toast('Errore chiusura: ' + e.message, 'error');
    }
}

function disegnaEquity(labels, valori) {
    const canvas = document.getElementById('equityCanvas');
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
        caricaChartJs()
            .then(() => {
                if (canvas.isConnected) disegnaEquity(labels, valori);
            })
            .catch(error => {
                console.error('[Portfolio] Caricamento Chart.js fallito:', error);
                const status = document.getElementById('homePortfolioStatus');
                if (status) status.textContent = `Grafico portfolio non disponibile: ${error.message}`;
            });
        return;
    }
    if (equityChart) equityChart.destroy();
    equityChart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: { labels, datasets: [{ label: 'Equity', data: valori, borderColor: UI_COLORS.accent, backgroundColor: 'rgba(110,155,216,0.12)', borderWidth: 1.5, pointRadius: 0, tension: 0, fill: true }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { ticks: { color: UI_COLORS.text3, maxTicksLimit: 6 }, grid: { color: 'rgba(163,173,187,0.12)' } },
                y: { ticks: { color: UI_COLORS.text3, callback: (v) => '$' + v }, grid: { color: 'rgba(163,173,187,0.12)' } }
            }
        }
    });
}

async function loadPortfolioRows(table,order,mode){
    const rows=[];
    for(let offset=0;offset<=20000;offset+=500){
        const {data,error}=await sb.from(table).select('*').eq('modalita',mode).order(order).order('id').range(offset,offset+499);
        if(error)throw error;
        if(!Array.isArray(data))throw Error('Risposta Portfolio non valida.');
        rows.push(...data);
        if(rows.length>20000)throw Error('Archivio oltre 20.000 righe: impossibile calcolare metriche complete.');
        if(data.length<500)return rows;
    }
}
let portfolioRequestId=0;
async function ricalcolaPortafoglio({ quiet = false } = {}) {
    const requestId=++portfolioRequestId, mode=modalitaCorrente;
    const current=()=>requestId===portfolioRequestId&&mode===modalitaCorrente;
    const wrapAperte = document.getElementById('posizioniAperteWrap');
    const wrapAperteHome = document.getElementById('homeOpenPositionsWrap');
    const wrapStorico = document.getElementById('storicoWrap');
    const aggiornaMarkupPosizioni = markup => {
        wrapAperte.innerHTML = markup;
        if (wrapAperteHome) wrapAperteHome.innerHTML = markup;
    };
    aggiornaMarkupPosizioni('<div class="skeleton" style="height:100px;"></div>');
    wrapStorico.innerHTML = '<div class="skeleton" style="height:140px;"></div>';
    try {
        const [movimenti,posizioni]=await Promise.all([loadPortfolioRows('wallet_movimenti','creato_il',mode),loadPortfolioRows('wallet_posizioni','aperta_il',mode)]);
        if(!current())return;
        const chiuse = posizioni.filter(p => p.stato === 'chiusa');
        const aperte = posizioni.filter(p => p.stato === 'aperta');
        if (chiuse.some(p => !Number.isFinite(recordedNumber(p.pnl)) || !p.chiusa_il || !Number.isFinite(Date.parse(p.chiusa_il)))
            || movimenti.some(m => !['deposito', 'prelievo'].includes(m.tipo) || !Number.isFinite(recordedNumber(m.importo))
                || recordedNumber(m.importo) <= 0 || !m.creato_il || !Number.isFinite(Date.parse(m.creato_il)))) {
            throw Error('Archivio Portfolio incompleto: P&L, importo o data non validi.');
        }

        const depTot = movimenti.filter(m => m.tipo === 'deposito').reduce((s, m) => s + Number(m.importo), 0);
        const prelTot = movimenti.filter(m => m.tipo === 'prelievo').reduce((s, m) => s + Number(m.importo), 0);
        const pnlTot = chiuse.reduce((s, p) => s + Number(p.pnl || 0), 0);
        const saldo = depTot - prelTot + pnlTot;

        const vincite = chiuse.filter(p => Number(p.pnl) > 0);
        const perdite = chiuse.filter(p => Number(p.pnl) < 0);
        const winrate = chiuse.length ? vincite.length / chiuse.length * 100 : null;
        const sommaVincite = vincite.reduce((s, p) => s + Number(p.pnl), 0);
        const sommaPerditeAbs = Math.abs(perdite.reduce((s, p) => s + Number(p.pnl), 0));
        const profitFactor = sommaPerditeAbs > 0 ? (sommaVincite / sommaPerditeAbs) : (sommaVincite > 0 ? Infinity : 0);
        const rrConRR = posizioni.filter(p => Number.isFinite(recordedNumber(p.rr_pianificato)) && recordedNumber(p.rr_pianificato) > 0);
        const rrMedioPianificato = rrConRR.length > 0 ? rrConRR.reduce((s, p) => s + Number(p.rr_pianificato), 0) / rrConRR.length : null;
        const mediaVincita = vincite.length > 0 ? sommaVincite / vincite.length : 0;
        const mediaPerdita = perdite.length > 0 ? sommaPerditeAbs / perdite.length : 0;
        const rrRealizzato = mediaPerdita > 0 ? (mediaVincita / mediaPerdita) : null;
        const chiusePerData = [...chiuse].sort((a, b) => new Date(a.chiusa_il) - new Date(b.chiusa_il));
        let pnlProgressivo = 0, piccoPnl = 0, drawdownMassimo = 0;
        chiusePerData.forEach(posizione => {
            pnlProgressivo += Number(posizione.pnl || 0);
            piccoPnl = Math.max(piccoPnl, pnlProgressivo);
            drawdownMassimo = Math.max(drawdownMassimo, piccoPnl - pnlProgressivo);
        });
        const profitFactorLabel = isFinite(profitFactor) ? profitFactor.toFixed(2) : '∞';
        const expectancyPnl = chiuse.length ? pnlTot / chiuse.length : null;
        const recoveryFactor = drawdownMassimo > 0 ? pnlTot / drawdownMassimo : null;
        document.getElementById('kpiMaxDrawdown').textContent = chiuse.length
            ? '-$' + drawdownMassimo.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : '—';
        document.getElementById('kpiExpectancy').textContent = expectancyPnl == null
            ? '—'
            : (expectancyPnl >= 0 ? '+$' : '-$') + Math.abs(expectancyPnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        document.getElementById('kpiRecoveryFactor').textContent = recoveryFactor == null ? '—' : recoveryFactor.toFixed(2);
        aggiornaDashboardPortfolio({
            mode: modalitaCorrente,
            balance: '$' + saldo.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            pnl: (pnlTot >= 0 ? '+$' : '-$') + Math.abs(pnlTot).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            pnlValue: pnlTot,
            openPositions: aperte.length,
            winRate: winrate == null ? '—' : `${winrate.toFixed(1)}%`,
            profitFactor: chiuse.length ? profitFactorLabel : '—',
            drawdown: chiuse.length ? '-$' + drawdownMassimo.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'
        });
        delete window.omnitradePortfolioContextError;

        animaContatore('kpiSaldo', saldo, { prefisso: '$', decimali: 2 });
        const segnoPnl = pnlTot >= 0 ? '+$' : '-$';
        animaContatore('kpiPnl', Math.abs(pnlTot), { prefisso: segnoPnl, decimali: 2 });
        document.getElementById('kpiPnl').style.color = pnlTot >= 0 ? UI_COLORS.up : UI_COLORS.down;
        if (winrate == null) document.getElementById('kpiWinrate').textContent = '—';
        else animaContatore('kpiWinrate', winrate, { suffisso: '%', decimali: 1 });
        document.getElementById('kpiProfitFactor').innerText = chiuse.length ? profitFactorLabel : '—';
        document.getElementById('kpiRR').innerText = rrRealizzato != null ? ('1:' + rrRealizzato.toFixed(2)) : (rrMedioPianificato != null ? ('~1:' + rrMedioPianificato.toFixed(2) + ' (piano)') : '-');
        animaContatore('kpiAperte', aperte.length, { decimali: 0 });

        if (aperte.length === 0) {
            aggiornaMarkupPosizioni('<p class="placeholder-text">Nessuna posizione aperta in modalità ' + modalitaCorrente + '.</p>');
        } else {
            // Solo quote USD non scadute; non convertire implicitamente da altre valute.
            aggiornaMarkupPosizioni('<div class="skeleton" style="height:80px;"></div>');
            const quotes=new Map();
            const symbols=[...new Set(aperte.map(p=>p.ticker))];
            for(let i=0;i<symbols.length;i+=5) await Promise.allSettled(symbols.slice(i,i+5).map(async ticker=>{
                const quote=await ottieniQuotaMercato(ticker);
                if(portfolioUsdQuote(quote))quotes.set(ticker,quote);
            }));
            if(!current())return;
            const righe = aperte.map(p => {
                const quote=quotes.get(p.ticker);
                const prezzoLive=quote?.price;
                let pnlClass = '', pnlStr = 'N/D';
                try {
                    const pnlLatente = portfolioPnl(p.direzione, p.prezzo_ingresso, prezzoLive, p.quantita);
                    pnlStr = (pnlLatente >= 0 ? '+$' : '-$') + Math.abs(pnlLatente).toFixed(2);
                    pnlClass = pnlLatente >= 0 ? 'dev-pos' : 'dev-neg';
                } catch { /* Una quota o posizione incompleta non produce P&L. */ }
                return `<tr>
                <td>${new Date(p.aperta_il).toLocaleString('it-IT')}</td>
                <td>${escapeHtml(p.ticker)}</td>
                <td><span class="badge-emotion ${p.direzione === 'long' ? 'badge-long' : 'badge-short'}">${escapeHtml(String(p.direzione || '').toUpperCase())}</span></td>
                <td>${Number(p.quantita)}</td>
                <td>$${Number(p.prezzo_ingresso).toLocaleString('en-US')}</td>
                <td>${prezzoLive != null ? '$' + prezzoLive.toLocaleString('en-US', {maximumFractionDigits: 4}) : 'N/D'}${quote ? '<br><small>'+escapeHtml(quote.source)+' · '+escapeHtml(briefingTime(quote.quotedAt))+'</small>' : ''}</td>
                <td class="${pnlClass}">${pnlStr}</td>
                <td>${Number.isFinite(recordedNumber(p.rr_pianificato)) ? '1:' + Number(p.rr_pianificato) : '-'}</td>
                <td><button class="btn-sec" style="width:auto;padding:8px 14px;" data-portfolio-close="${escapeHtml(String(p.id))}" data-ticker="${escapeHtml(p.ticker)}">Chiudi</button></td>
            </tr>`;
            }).join('');
            aggiornaMarkupPosizioni(`<div class="table-scroll"><table><thead><tr><th>Apertura</th><th>Ticker</th><th>Direzione</th><th>Qtà</th><th>Ingresso</th><th>Ultima quota USD</th><th>P&amp;L Latente</th><th>RR Piano</th><th></th></tr></thead><tbody>${righe}</tbody></table></div>`);
            [wrapAperte, wrapAperteHome].filter(Boolean).forEach(wrap => {
                wrap.querySelectorAll('[data-portfolio-close]').forEach(button => button.addEventListener('click',
                    () => chiediChiusura(button.dataset.portfolioClose, button.dataset.ticker)));
            });
        }

        const eventiStorico = movimenti.map(m => ({ data: m.creato_il, tipo: m.tipo === 'deposito' ? 'Deposito' : 'Prelievo', dettaglio: m.nota || '-', valore: (m.tipo === 'deposito' ? 1 : -1) * Number(m.importo) }))
            .concat(chiuse.map(p => ({ data: p.chiusa_il, tipo: 'Posizione Chiusa', dettaglio: p.ticker + ' ' + String(p.direzione || '').toUpperCase(), valore: Number(p.pnl) })))
            .sort((a, b) => new Date(b.data) - new Date(a.data)).slice(0, 40);

        if (eventiStorico.length === 0) {
            wrapStorico.innerHTML = '<p class="placeholder-text">Ancora nessun movimento o posizione chiusa in questa modalità.</p>';
        } else {
            const righeStorico = eventiStorico.map(ev => `<tr>
                <td>${new Date(ev.data).toLocaleString('it-IT')}</td>
                <td>${escapeHtml(ev.tipo)}</td>
                <td>${escapeHtml(ev.dettaglio)}</td>
                <td class="${ev.valore >= 0 ? 'dev-pos' : 'dev-neg'}">${ev.valore >= 0 ? '+' : ''}$${ev.valore.toFixed(2)}</td>
            </tr>`).join('');
            wrapStorico.innerHTML = `<div class="table-scroll"><table><thead><tr><th>Data</th><th>Tipo</th><th>Dettaglio</th><th>Importo</th></tr></thead><tbody>${righeStorico}</tbody></table></div>`;
        }

        const eventiOrdinati = movimenti.map(m => ({ data: new Date(m.creato_il), valore: (m.tipo === 'deposito' ? 1 : -1) * Number(m.importo) }))
            .concat(chiuse.map(p => ({ data: new Date(p.chiusa_il), valore: Number(p.pnl) })))
            .sort((a, b) => a.data - b.data);
        let cum = 0;
        const labels = ['Inizio'];
        const valori = [0];
        eventiOrdinati.forEach(ev => { cum += ev.valore; labels.push(ev.data.toLocaleDateString('it-IT')); valori.push(Number(cum.toFixed(2))); });
        if (eventiOrdinati.length === 0) { labels.push('Oggi'); valori.push(0); }
        disegnaEquity(labels, valori);

    } catch (e) {
        if(!current())return;
        window.omnitradePortfolioContextError = e.message;
        ['kpiSaldo', 'kpiPnl', 'kpiWinrate', 'kpiProfitFactor', 'kpiRR', 'kpiAperte', 'kpiMaxDrawdown', 'kpiExpectancy', 'kpiRecoveryFactor'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = '—';
        });
        if (equityChart) {
            equityChart.destroy();
            equityChart = null;
        }
        aggiornaDashboardPortfolio({
            mode: modalitaCorrente, balance: '—', pnl: '—', winRate: '—', profitFactor: '—', drawdown: '—'
        });
        const status = document.getElementById('homePortfolioStatus');
        if (status) status.textContent = 'Metriche portfolio non disponibili: verifica connessione e schema Supabase.';
        if (!quiet) toast('Errore nel caricamento del portafoglio: ' + e.message, 'error');
        aggiornaMarkupPosizioni('<p class="placeholder-text">Impossibile caricare — hai eseguito schema_wallet_supabase.sql nel SQL Editor di Supabase?</p>');
        wrapStorico.innerHTML = '';
    }
}

/* ============ VOLUMETRICA ============ */
let richiestaVolumetrica = 0;
async function caricaVolumetrica() {
    const ticker = document.getElementById('volTicker').value.trim().toUpperCase() || 'BTC-USD';
    const request = ++richiestaVolumetrica;
    const analysis = document.getElementById('tvTechAnalysis');
    const info = document.getElementById('tvSymbolInfo');
    const chart = document.getElementById('tvVolumeChart');
    analysis.textContent = 'Caricamento serie storica…';
    info.textContent = '';
    vwapChartInstances.volumeStorico?.destroy();
    delete vwapChartInstances.volumeStorico;
    chart.replaceChildren();
    aggiornaOrderBook(ticker);

    try {
        const { candles, meta } = await ottieniSerieMercato(ticker, '1d');
        if (request !== richiestaVolumetrica) return;
        const latest = candles.at(-1);
        const previous = candles.at(-2);
        const variation = previous ? formattaNumeroMercato((latest.close / previous.close - 1) * 100) + '%' : 'N/D';
        analysis.textContent = 'Variazione tra le ultime due candele: ' + variation;
        info.textContent = ticker + ' · ' + formattaNumeroMercato(latest.close) + ' ' + (meta.currency || 'N/D')
            + ' · Yahoo Finance, indicativo · candela ' + briefingTime(latest.time * 1000);

        const volumes = candles.slice(-60);
        if (!volumes.some(candle => candle.volume > 0)) {
            chart.textContent = 'Volume non disponibile per questo simbolo.';
            return;
        }
        try {
            await caricaChartJs();
        } catch (error) {
            if (request === richiestaVolumetrica) chart.textContent = error.message;
            return;
        }
        if (request !== richiestaVolumetrica) return;
        const canvas = document.createElement('canvas');
        canvas.id = 'volumeStorico';
        chart.replaceChildren(canvas);
        const labels = volumes.map(candle => formattaOraMercato(candle.time, meta.timezone));
        renderVwapChart(canvas.id, 'bar', labels, [{
            label: 'Volume giornaliero — Yahoo Finance',
            data: volumes.map(candle => candle.volume > 0 ? candle.volume : null),
            backgroundColor: UI_COLORS.up
        }]);
    } catch (error) {
        if (request === richiestaVolumetrica) analysis.textContent = 'Serie non disponibile: ' + error.message;
    }
}

/* ============ ORDER BOOK LIVE (API pubbliche Binance, solo crypto) ============ */
function tickerVersoSimboloBinance(tickerInput) {
    const t = tickerInput.trim().toUpperCase();
    if (t.endsWith('-USD')) return t.replace('-USD', '') + 'USDT';
    if (t.endsWith('USDT')) return t;
    return null; // non è una coppia crypto riconoscibile: niente order book
}

let orderBookInterval = null;
async function aggiornaOrderBook(tickerInput, { polling = true } = {}) {
    if (orderBookInterval) clearInterval(orderBookInterval);
    const simboloBinance = tickerVersoSimboloBinance(tickerInput);
    const pannello = document.getElementById('orderBookPanel');
    const msgAssente = document.getElementById('orderBookAssenteMsg');
    if (!simboloBinance) {
        delete window.omnitradeOrderBookSnapshot;
        pannello.style.display = 'none';
        msgAssente.style.display = 'block';
        document.getElementById('orderBookAssenteTicker').innerText = tickerInput;
        return;
    }
    msgAssente.style.display = 'none';

    pannello.style.display = 'block';
    document.getElementById('orderBookSymbolLabel').innerText = simboloBinance;

    async function caricaStatistiche24h() {
        const statsWrap = document.getElementById('volumeStatsWrap');
        try {
            const resp = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${simboloBinance}`);
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const d = await resp.json();
            const variazione = parseFloat(d.priceChangePercent);
            statsWrap.innerHTML = `
                <div class="kpi-card"><div class="kpi-label">Volume 24h (${simboloBinance.replace('USDT','')})</div><div class="kpi-value">${parseFloat(d.volume).toLocaleString('en-US', {maximumFractionDigits:2})}</div></div>
                <div class="kpi-card"><div class="kpi-label">Volume 24h (USDT)</div><div class="kpi-value">$${parseFloat(d.quoteVolume).toLocaleString('en-US', {maximumFractionDigits:0})}</div></div>
                <div class="kpi-card"><div class="kpi-label">Massimo 24h</div><div class="kpi-value">$${parseFloat(d.highPrice).toLocaleString('en-US')}</div></div>
                <div class="kpi-card"><div class="kpi-label">Minimo 24h</div><div class="kpi-value">$${parseFloat(d.lowPrice).toLocaleString('en-US')}</div></div>
                <div class="kpi-card"><div class="kpi-label">Variazione 24h</div><div class="kpi-value" style="color:${variazione >= 0 ? UI_COLORS.up : UI_COLORS.down}">${variazione >= 0 ? '+' : ''}${variazione.toFixed(2)}%</div></div>`;
        } catch (e) {
            statsWrap.innerHTML = `<p class="placeholder-text">Statistiche 24h non disponibili (${escapeHtml(e.message)}).</p>`;
        }
    }

    async function caricaSnapshot() {
        const wrap = document.getElementById('orderBookWrap');
        try {
            const resp = await fetch(`https://api.binance.com/api/v3/depth?symbol=${simboloBinance}&limit=8`);
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const data = await resp.json();
            window.omnitradeOrderBookSnapshot = {
                symbol: simboloBinance,
                bids: data.bids.slice(0, 8).map(([price, quantity]) => [Number(price), Number(quantity)]),
                asks: data.asks.slice(0, 8).map(([price, quantity]) => [Number(price), Number(quantity)]),
                updatedAt: new Date().toISOString()
            };
            const righeVendita = data.asks.slice(0, 8).reverse().map(([prezzo, qta]) =>
                `<tr><td class="dev-neg">${parseFloat(prezzo).toLocaleString('en-US', {maximumFractionDigits:2})}</td><td>${parseFloat(qta).toFixed(4)}</td></tr>`).join('');
            const righeAcquisto = data.bids.slice(0, 8).map(([prezzo, qta]) =>
                `<tr><td class="dev-pos">${parseFloat(prezzo).toLocaleString('en-US', {maximumFractionDigits:2})}</td><td>${parseFloat(qta).toFixed(4)}</td></tr>`).join('');
            wrap.innerHTML = `
                <div class="dashboard-grid">
                    <div><h2 style="font-size:16px; color:var(--down); border:none;">Vendita (Ask)</h2><table><thead><tr><th>Prezzo</th><th>Quantità</th></tr></thead><tbody>${righeVendita}</tbody></table></div>
                    <div><h2 style="font-size:16px; color:var(--up); border:none;">Acquisto (Bid)</h2><table><thead><tr><th>Prezzo</th><th>Quantità</th></tr></thead><tbody>${righeAcquisto}</tbody></table></div>
                </div>`;
        } catch (e) {
            delete window.omnitradeOrderBookSnapshot;
            wrap.innerHTML = `<p class="placeholder-text">Order book non disponibile in questo momento (${escapeHtml(e.message)}).</p>`;
        }
    }
    await caricaStatistiche24h();
    await caricaSnapshot();
    // FIX 8: polling più lento su mobile per ridurre consumo batteria e lag
    if (polling) {
        const intervalloOB = window.innerWidth <= 768 ? 8000 : 4000;
        orderBookInterval = setInterval(() => { caricaSnapshot(); caricaStatistiche24h(); }, intervalloOB);
    }
}

let flowScoreRequestSequence = 0;
async function aggiornaFlowScore({ refreshOrderBook = false } = {}) {
    if (!FEATURES.flowScore) return;
    const output = document.getElementById('flowScoreOutput');
    if (!output) return;
    const requestId = ++flowScoreRequestSequence;
    const activeView = document.querySelector('.view-content.active')?.id;
    const assetInput = activeView === 'view-market-analysis'
        ? document.getElementById('marketAnalysisAsset')
        : activeView === 'view-volumetrica'
        ? document.getElementById('volTicker')
        : document.getElementById('ticker');
    const asset = assetInput?.value?.trim().toUpperCase() || 'BTC-USD';
    const timeframe = document.getElementById('timeframe')?.value?.trim().toLowerCase()
        || '1h';
    output.innerHTML = '<p class="placeholder-text">Aggiornamento delle componenti disponibili…</p>';
    try {
        let series = vwapCurrentSeries;
        let seriesError = '';
        if (!series || series.ticker !== asset || series.timeframe !== timeframe) {
            try {
                series = await ottieniSerieMercato(asset, timeframe);
            } catch (error) {
                series = null;
                seriesError = error.message;
            }
        }
        if (refreshOrderBook) await aggiornaOrderBook(asset, { polling: false });
        if (requestId !== flowScoreRequestSequence) return;

        const candles = series?.candles || [];
        const last = candles.at(-1);
        const components = [];
        const unavailable = [];
        const weights = { VWAP: 0.3, Volume: 0.25, 'Order book': 0.25, 'Market Regime': 0.2 };
        if (last && last.vwap != null && Number.isFinite(Number(last.vwap)) && Number(last.vwap) !== 0) {
            const deviation = (Number(last.close) / Number(last.vwap) - 1) * 100;
            components.push({ name: 'VWAP', score: Math.max(0, Math.min(100, 50 + Math.max(-2, Math.min(2, deviation)) * 12.5)), detail: `${deviation >= 0 ? '+' : ''}${deviation.toFixed(2)}% dal VWAP stimato` });
        } else unavailable.push(seriesError ? `VWAP non disponibile: ${seriesError}` : 'VWAP non disponibile');
        if (last && Number.isFinite(Number(last.volume)) && Number(last.volume) > 0) {
            const baselineCandles = candles.slice(-21, -1).filter(candle => Number(candle.volume) > 0);
            const averageVolume = baselineCandles.length
                ? baselineCandles.reduce((sum, candle) => sum + Number(candle.volume), 0) / baselineCandles.length
                : 0;
            if (averageVolume > 0) {
                const direction = Number(last.close) >= Number(last.open) ? 1 : -1;
                const relativeVolume = Number(last.volume) / averageVolume;
                const score = Math.max(0, Math.min(100, 50 + direction * Math.min(relativeVolume, 2) * 12.5));
                components.push({ name: 'Volume', score, detail: `${relativeVolume.toFixed(2)}× la media delle ${baselineCandles.length} candele precedenti` });
            } else unavailable.push('Volume OHLCV senza media di confronto');
        } else if (last) unavailable.push('Volume OHLCV non disponibile');
        const book = window.omnitradeOrderBookSnapshot;
        if (book?.symbol === tickerVersoSimboloBinance(asset) && book.bids?.length && book.asks?.length) {
            const bidNotional = book.bids.reduce((sum, [price, quantity]) => sum + price * quantity, 0);
            const askNotional = book.asks.reduce((sum, [price, quantity]) => sum + price * quantity, 0);
            const totalNotional = bidNotional + askNotional;
            if (totalNotional > 0) {
                const imbalance = (bidNotional - askNotional) / totalNotional;
                components.push({
                    name: 'Order book',
                    score: Math.max(0, Math.min(100, 50 + imbalance * 50)),
                    detail: `sbilanciamento top 8 ${(imbalance * 100).toFixed(1)}% · ${new Date(book.updatedAt).toLocaleTimeString('it-IT')}`
                });
            }
        } else unavailable.push('Order book non disponibile per questo asset o non aggiornato');
        const regime = window.omnitradeRegimeSnapshot;
        if (Number.isFinite(Number(regime?.score))) {
            components.push({ name: 'Market Regime', score: Number(regime.score), detail: `${regime.label} · aggiornato ${regime.updatedAt}` });
        } else unavailable.push('Market Regime non disponibile');
        if (!components.length) throw new Error(unavailable.join('; ') || 'Nessuna componente dati valida al momento.');
        const totalWeight = components.reduce((sum, component) => sum + weights[component.name], 0);
        const score = Math.round(components.reduce((sum, component) => sum + component.score * weights[component.name], 0) / totalWeight);
        const bias = score >= 55 ? 'Bull Score' : score <= 45 ? 'Bear Score' : 'Neutrale';
        const color = score >= 55 ? UI_COLORS.accent : score <= 45 ? UI_COLORS.down : UI_COLORS.warn;
        const coverage = `${components.length}/4 componenti`;
        window.omnitradeFlowSnapshot = {
            asset,
            score,
            bias,
            coverage,
            updatedAt: new Date().toISOString(),
            components: components.map(component => ({ ...component, score: Math.round(component.score) }))
        };
        output.innerHTML = `
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:8px 0 14px;">
                <div class="flow-score-value" style="color:${color}">${bias} ${score}/100</div>
                <span class="placeholder-text">${escapeHtml(asset)} · copertura ${coverage}</span>
            </div>
            <div class="trader-memory-grid">${components.map(component => `
                <div class="trader-memory-card"><span class="kpi-label">${escapeHtml(component.name)} · ${Math.round(component.score)}/100</span>
                <strong>${escapeHtml(component.detail)}</strong></div>`).join('')}</div>
            <p class="placeholder-text">Score composito ponderato solo sulle componenti disponibili. VWAP/volume sono stime OHLCV; il book è uno snapshot Binance limitato e specifico dell’exchange. Non indica aggressori, causalità o direzione futura.${unavailable.length ? ` Componenti assenti: ${escapeHtml(unavailable.join('; '))}.` : ''}</p>`;
    } catch (error) {
        if (requestId === flowScoreRequestSequence) {
            delete window.omnitradeFlowSnapshot;
            output.innerHTML = `<p class="placeholder-text">Flow Score non disponibile: ${escapeHtml(error.message)}. Verifica le fonti e riprova.</p>`;
        }
    }
}

async function generaAIAnalisiMercato() {
    const output = document.getElementById('marketAIAnalysisOutput');
    const button = document.getElementById('btnMarketAIAnalysis');
    if (!output || !button) return;
    button.disabled = true;
    button.textContent = 'Analisi in corso…';
    output.textContent = 'Sto analizzando solo i dati attualmente disponibili…';
    try {
        await aggiornaFlowScore({ refreshOrderBook: true });
        const context = await preparaContestoCopilot();
        const answer = await inviaRichiestaAICopilot(
            'Analizza il contesto di mercato mostrato. Distingui osservazioni, rischi, limiti dei dati e possibili interpretazioni; non presentare una previsione o un ordine operativo.',
            { level: 'trading', context }
        );
        output.textContent = answer;
    } catch (error) {
        output.textContent = `AI Analysis non disponibile: ${error.message}`;
    } finally {
        button.disabled = false;
        button.textContent = 'Analizza contesto';
    }
}

/* ============ NEWS & CALENDARIO ECONOMICO ============ */
let newsRefreshInterval = null;

async function caricaNewsECalendario() {
    if (newsRefreshInterval) clearInterval(newsRefreshInterval);
    newsRefreshInterval = setInterval(() => {
        if (document.getElementById('view-news').classList.contains('active')) caricaNewsECalendario();
    }, 60000);
    caricaHeadlineInvesting();
    const snapshot = await loadMarketIntelligence();
    const container = document.getElementById('tvNewsTimeline');
    const feeds = snapshot.results.filter(feed => !calendarSources.includes(feed.source));
    const messages = feeds.flatMap(feed => {
        if (!feed.ok) return [{ text: feed.source + ': fonte non disponibile.' }];
        if (!feed.items.length) return [{ text: feed.source + ': nessun comunicato recente rilevato.' }];
        return feed.items.map(item => ({
            text: briefingTime(item.time) + ' — ' + item.title + ' [' + feed.source + ']',
            url: item.url
        }));
    });
    container.replaceChildren(...messages.map(({ text, url }) => {
        const paragraph = document.createElement('p');
        if (url) {
            const link = document.createElement('a');
            link.href = url;
            link.textContent = text;
            paragraph.append(link);
        } else {
            paragraph.textContent = text;
        }
        return paragraph;
    }));
    document.getElementById('newsUltimoAggiornamento').textContent = briefingTime(snapshot.fetchedAt);
}

/* ============ TITOLI INVESTING.COM VIA EDGE FUNCTION ============ */
async function caricaHeadlineInvesting() {
    const wrap = document.getElementById('investingNewsWrap');
    const etichetta = document.getElementById('investingUltimoAggiornamento');
    const feedUrl = 'https://www.investing.com/rss/news.rss';
    try {
        const resp = await fetchConFallback('investing-news', { feed: feedUrl }, feedUrl);
        const testoXml = await resp.text();
        const xml = new DOMParser().parseFromString(testoXml, 'text/xml');
        if (xml.querySelector('parsererror')) throw new Error('XML non valido');
        const items = Array.from(xml.querySelectorAll('item')).slice(0, 12);
        if (items.length === 0) throw new Error('Nessuna notizia trovata nel feed');

        const righe = items.map(item => {
            const titolo = item.querySelector('title')?.textContent || 'Senza titolo';
            const linkRaw = item.querySelector('link')?.textContent?.trim() || '';
            let linkSicuro = null;
            try {
                const url = new URL(linkRaw);
                if (url.protocol === 'https:') linkSicuro = url.href;
            } catch {
                // Link RSS non valido: il titolo viene mostrato senza collegamento.
            }
            const dataRaw = item.querySelector('pubDate')?.textContent;
            const data = dataRaw ? new Date(dataRaw).toLocaleString('it-IT') : '';
            const titoloMarkup = linkSicuro
                ? `<a href="${escapeHtml(linkSicuro)}" target="_blank" rel="noopener noreferrer" style="color:var(--text); text-decoration:none; font-weight:500;">${escapeHtml(titolo)}</a>`
                : `<span style="color:var(--text); font-weight:500;">${escapeHtml(titolo)}</span>`;
            return `<div class="report-item" style="border-left-color:var(--line-strong);">
                ${titoloMarkup}
                <div class="placeholder-text" style="margin-top:4px; font-size:12px;">${escapeHtml(data)} · Investing.com</div>
            </div>`;
        }).join('');
        wrap.innerHTML = righe;
        if (etichetta) etichetta.innerText = new Date().toLocaleTimeString('it-IT');
    } catch (e) {
        wrap.innerHTML = `<p class="placeholder-text">Titoli Investing.com non disponibili al momento (${escapeHtml(e.message)}).</p>`;
    }
}

/* ============ WEB PUSH NOTIFICHE MACRO ============ */
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

async function recuperaChiaveVapidServer() {
    const { data, error } = await sb.functions.invoke('push-notifications', { method: 'GET' });
    if (error) throw error;
    if (typeof data?.publicKey !== 'string' || !data.publicKey) {
        throw new Error('Il server non ha restituito la chiave pubblica VAPID.');
    }
    const keyBytes = urlBase64ToUint8Array(data.publicKey);
    if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
        throw new Error('La chiave pubblica VAPID del server non è valida.');
    }
    return keyBytes;
}

function subscriptionUsesVapidKey(subscription, expectedKey) {
    const applicationServerKey = subscription?.options?.applicationServerKey;
    if (!applicationServerKey) return false;
    const currentKey = new Uint8Array(applicationServerKey);
    return currentKey.length === expectedKey.length
        && currentKey.every((value, index) => value === expectedKey[index]);
}

const PUSH_DEVICE_ID_KEY = 'omnitrade_push_device_id';
const PUSH_CATEGORIES = [
    { id: 'news', label: 'News' },
    { id: 'trading_alerts', label: 'Trading Alerts' },
    { id: 'macroeconomy', label: 'Macroeconomia' },
    { id: 'earnings', label: 'Earnings' },
    { id: 'system', label: 'Sistema' },
    { id: 'portfolio', label: 'Portfolio' },
    { id: 'journal', label: 'Journal' },
    { id: 'backtest', label: 'Backtest' }
];
const PUSH_VIEW_BY_RESOURCE = {
    news: 'news',
    analysis: 'market-analysis',
    macro_event: 'news',
    strategy_alert: 'dashboard',
    trading_alerts: 'dashboard',
    earnings: 'news',
    system: 'news',
    portfolio: 'portafoglio',
    journal: 'diario',
    backtest: 'dashboard'
};
let pushDeviceRows = [];
let currentPushSubscription = null;

function getPushDeviceId() {
    let deviceId = localStorage.getItem(PUSH_DEVICE_ID_KEY);
    if (!deviceId) {
        deviceId = crypto.randomUUID();
        localStorage.setItem(PUSH_DEVICE_ID_KEY, deviceId);
    }
    return deviceId;
}

function getPushDeviceInfo() {
    const userAgent = navigator.userAgent || '';
    const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    let platform = 'desktop';
    if (/iPhone|iPad|iPod/i.test(userAgent) || isIPadOS) platform = 'iphone';
    else if (/Android/i.test(userAgent)) platform = 'android';

    let browser = 'Browser';
    if (/Edg\//i.test(userAgent)) browser = 'Edge';
    else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';
    else if (/CriOS|Chrome\//i.test(userAgent)) browser = 'Chrome';
    else if (/Safari\//i.test(userAgent)) browser = 'Safari';

    const platformName = { iphone: 'iPhone / iPad', android: 'Android', desktop: 'Desktop' }[platform];
    return { platform, deviceName: `${platformName} · ${browser}` };
}

async function registraServiceWorkerPush() {
    if (!('serviceWorker' in navigator)) throw new Error('Service Worker non supportato da questo browser.');
    const scriptUrl = new URL('sw.js?v=20261205.1', document.baseURI);
    await navigator.serviceWorker.register(scriptUrl.href, { updateViaCache: 'none' });
    return navigator.serviceWorker.ready;
}

function appendPushCategoryControls(container, row) {
    const wrapper = document.createElement('div');
    wrapper.className = 'push-category-controls';
    wrapper.setAttribute('role', 'group');
    wrapper.setAttribute('aria-label', `Categorie per ${row.device_name}`);
    const selected = new Set(Array.isArray(row.categories) ? row.categories : []);
    const summary = document.createElement('p');
    summary.className = 'push-category-summary';
    summary.setAttribute('role', 'status');
    summary.setAttribute('aria-live', 'polite');
    let saving = false;

    const updateSummary = () => {
        const selectedLabels = PUSH_CATEGORIES
            .filter(category => selected.has(category.id))
            .map(category => category.label);
        summary.classList.toggle('is-empty', selectedLabels.length === 0);
        summary.textContent = selectedLabels.length
            ? `Categorie attive: ${selectedLabels.join(', ')}`
            : 'Nessuna categoria attiva: questo dispositivo non riceverà notifiche.';
    };

    PUSH_CATEGORIES.forEach(category => {
        const label = document.createElement('label');
        label.className = 'push-category-option';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = selected.has(category.id);
        checkbox.setAttribute('aria-label', `Categoria ${category.label}`);
        label.classList.toggle('is-selected', checkbox.checked);
        checkbox.addEventListener('change', async () => {
            if (saving) return;
            const previous = Array.isArray(row.categories) ? [...row.categories] : [];
            const categories = new Set(Array.isArray(row.categories) ? row.categories : []);
            if (checkbox.checked) categories.add(category.id);
            else categories.delete(category.id);
            row.categories = [...categories];
            selected.clear();
            categories.forEach(categoryId => selected.add(categoryId));
            saving = true;
            wrapper.classList.add('is-saving');
            wrapper.querySelectorAll('input').forEach(input => { input.disabled = true; });
            wrapper.querySelectorAll('.push-category-option').forEach(option => option.classList.add('is-saving'));
            label.classList.toggle('is-selected', checkbox.checked);
            summary.textContent = 'Salvataggio delle preferenze…';
            aggiornaPreferenzeDispositivoPush(row, { categories: row.categories }).catch(error => {
                row.categories = previous;
                toast(`Preferenza Push non aggiornata: ${error.message}`, 'error');
                renderPushDevices();
            }).finally(() => {
                saving = false;
            });
        });
        label.append(checkbox, document.createTextNode(category.label));
        wrapper.appendChild(label);
    });
    container.appendChild(wrapper);
    updateSummary();
    container.appendChild(summary);
}

function renderPushDevices() {
    const container = document.getElementById('pushDevicesList');
    if (!container) return;
    container.replaceChildren();

    if (!pushDeviceRows.length) {
        container.textContent = 'Nessun dispositivo registrato. Attiva le notifiche su questo dispositivo per iniziare.';
        container.className = 'placeholder-text';
        return;
    }
    container.className = '';

    const currentDeviceId = getPushDeviceId();
    pushDeviceRows.forEach(row => {
        const card = document.createElement('section');
        card.className = 'panel';
        card.style.cssText = 'padding:14px; margin:0;';

        const header = document.createElement('div');
        header.style.cssText = 'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;';
        const name = document.createElement('strong');
        const isCurrent = row.device_id === currentDeviceId;
        const platformName = { iphone: 'iPhone / iPad', android: 'Android', desktop: 'Desktop' }[row.platform] || row.platform;
        name.textContent = `${row.device_name || platformName} · ${row.device_id.slice(0, 6)}${isCurrent ? ' · Questo dispositivo' : ''}`;

        const enabledLabel = document.createElement('label');
        enabledLabel.style.cssText = 'display:flex; align-items:center; gap:7px; cursor:pointer;';
        const enabled = document.createElement('input');
        enabled.type = 'checkbox';
        enabled.checked = row.enabled === true;
        enabled.style.cssText = 'width:18px; height:18px; margin:0;';
        enabled.setAttribute('aria-label', `Notifiche attive per ${row.device_name || platformName}`);
        enabled.addEventListener('change', () => aggiornaPreferenzeDispositivoPush(row, { enabled: enabled.checked }).catch(error => {
            toast(`Stato Push non aggiornato: ${error.message}`, 'error');
            renderPushDevices();
        }));
        enabledLabel.append(enabled, document.createTextNode(enabled.checked ? 'Attive' : 'In pausa'));
        header.append(name, enabledLabel);
        card.appendChild(header);

        const lastSeen = row.last_seen_at ? new Date(row.last_seen_at).toLocaleString('it-IT') : 'data non disponibile';
        const description = document.createElement('p');
        description.className = 'placeholder-text';
        description.style.margin = '6px 0 0';
        description.textContent = `${platformName} · ultimo aggiornamento ${lastSeen}`;
        card.appendChild(description);
        appendPushCategoryControls(card, row);

        if (isCurrent) {
            const renew = document.createElement('button');
            renew.type = 'button';
            renew.className = 'btn-sec';
            renew.style.cssText = 'width:auto; margin-top:10px; margin-right:8px; padding:7px 12px; font-size:12px;';
            renew.textContent = 'Rinnova Push su questo dispositivo';
            renew.addEventListener('click', () => rinnovaSubscriptionPush(row));
            card.appendChild(renew);
        }

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-sec';
        remove.style.cssText = 'width:auto; margin-top:10px; padding:7px 12px; font-size:12px;';
        remove.textContent = 'Rimuovi dispositivo';
        remove.addEventListener('click', () => rimuoviDispositivoPush(row));
        card.appendChild(remove);
        container.appendChild(card);
    });
}

async function controllaStatoPushNotifiche() {
    const status = document.getElementById('pushPermissionStatus');
    const toggle = document.getElementById('btnPushDeviceToggle');
    const test = document.getElementById('btnPushTest');
    if (!status || !toggle) return;
    toggle.disabled = true;
    const userAgent = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

    if (!supported) {
        status.textContent = isIOS
            ? 'Per ricevere Push su iPhone/iPad, aggiorna a iOS/iPadOS 16.4+ e aggiungi prima la web app alla schermata Home.'
            : 'Questo browser non supporta tutte le API necessarie per Web Push.';
        toggle.disabled = true;
        if (test) test.disabled = true;
        return;
    }

    try {
        const { data: { session }, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) {
            status.textContent = 'Accedi per salvare e gestire le subscription dei tuoi dispositivi.';
            toggle.disabled = true;
            if (test) test.disabled = true;
            return;
        }

        const scope = new URL('./', document.baseURI).href;
        const registration = await navigator.serviceWorker.getRegistration(scope);
        currentPushSubscription = registration ? await registration.pushManager.getSubscription() : null;
        const { data, error } = await sb.from('push_subscriptions')
            .select('device_id,device_name,platform,categories,enabled,last_seen_at')
            .eq('user_id', session.user.id)
            .order('last_seen_at', { ascending: false });
        if (error) throw error;

        pushDeviceRows = data || [];
        const current = pushDeviceRows.find(row => row.device_id === getPushDeviceId());
        const toggleIcon = current?.enabled
            ? 'bell-off'
            : 'bell';
        const toggleLabel = current?.enabled
            ? 'Disattiva su questo dispositivo'
            : current
                ? 'Riattiva su questo dispositivo'
                : currentPushSubscription
                    ? 'Completa registrazione'
                    : 'Attiva su questo dispositivo';
        toggle.innerHTML = `${window.omniTradeIcon(toggleIcon, 16)} ${toggleLabel}`;

        toggle.disabled = Notification.permission === 'denied' && (!current || !current.enabled);
        const hasSystemTarget = pushDeviceRows.some(row => row.enabled && row.categories?.includes('system'));
        if (test) {
            test.disabled = !hasSystemTarget;
            test.title = hasSystemTarget
                ? 'Invia una notifica di prova ai dispositivi attivi per Sistema.'
                : 'Attiva Sistema su almeno un dispositivo attivo per abilitare il test.';
        }
        const permissionLabel = Notification.permission === 'granted'
            ? 'Permesso browser: attivo.'
            : Notification.permission === 'denied'
                ? 'Permesso browser bloccato: abilitalo dalle impostazioni del browser.'
                : 'Il browser chiederà il permesso quando attivi questo dispositivo.';
        const installLabel = isIOS && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches)
            ? ' Su iPhone/iPad installa prima l’app con “Aggiungi alla schermata Home”.'
            : '';
        status.textContent = `${permissionLabel}${installLabel}`;
        renderPushDevices();
    } catch (error) {
        status.textContent = `Impossibile leggere i dispositivi Push: ${error.message}`;
        if (test) test.disabled = true;
        console.error('[Web Push] Lettura dispositivi fallita:', error);
    }
}

async function gestisciToggleNotifichePush() {
    try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
            throw new Error('Questo browser non supporta Web Push.');
        }

        const current = pushDeviceRows.find(row => row.device_id === getPushDeviceId());
        if (current) {
            if (!current.enabled && Notification.permission !== 'granted') {
                throw new Error('Riattiva prima il permesso notifiche dalle impostazioni del browser.');
            }
            const wasEnabled = current.enabled;
            await aggiornaPreferenzeDispositivoPush(current, { enabled: !current.enabled });
            toast(wasEnabled ? 'Notifiche in pausa su questo dispositivo.' : 'Notifiche riattivate su questo dispositivo.', 'success');
            return;
        }

        let permission = Notification.permission;
        if (permission === 'default') permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Permesso notifiche negato o bloccato nel browser.');

        const { data: { session }, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) throw new Error('Accedi per associare la subscription al tuo account.');

        const registration = await registraServiceWorkerPush();
        const applicationServerKey = await recuperaChiaveVapidServer();
        let subscription = await registration.pushManager.getSubscription();
        if (subscription && !subscriptionUsesVapidKey(subscription, applicationServerKey)) {
            const oldEndpoint = subscription.endpoint;
            if (!(await subscription.unsubscribe())) {
                throw new Error('Il browser non ha confermato il rinnovo della subscription.');
            }
            const { error: oldSubscriptionError } = await sb.from('push_subscriptions')
                .delete()
                .eq('user_id', session.user.id)
                .eq('endpoint', oldEndpoint);
            if (oldSubscriptionError) throw oldSubscriptionError;
            subscription = null;
        }
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey
            });
        }

        const subscriptionJson = subscription.toJSON();
        if (!subscriptionJson.keys?.p256dh || !subscriptionJson.keys?.auth) {
            throw new Error('Il browser non ha restituito le chiavi della subscription Push.');
        }
        const deviceId = getPushDeviceId();
        const deviceInfo = getPushDeviceInfo();
        const { error: deleteError } = await sb.from('push_subscriptions')
            .delete()
            .eq('user_id', session.user.id)
            .eq('device_id', deviceId);
        if (deleteError) throw deleteError;
        const { error } = await sb.from('push_subscriptions').upsert({
            endpoint: subscription.endpoint,
            p256dh: subscriptionJson.keys.p256dh,
            auth: subscriptionJson.keys.auth,
            user_id: session.user.id,
            device_id: deviceId,
            device_name: deviceInfo.deviceName,
            platform: deviceInfo.platform,
            categories: PUSH_CATEGORIES.map(category => category.id),
            enabled: true,
            expiration_time: subscription.expirationTime ? new Date(subscription.expirationTime).toISOString() : null,
            last_seen_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }, { onConflict: 'endpoint' });
        if (error) throw error;

        currentPushSubscription = subscription;
        toast('Web Push attivato per questo dispositivo.', 'success');
        await controllaStatoPushNotifiche();
    } catch (err) {
        toast('Attivazione Push non riuscita: ' + err.message, 'error');
        console.error('[Web Push] Attivazione fallita:', err);
        await controllaStatoPushNotifiche();
    }
}

async function rinnovaSubscriptionPush(row) {
    try {
        const { data: { session }, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) throw new Error('Accedi per rinnovare la subscription.');
        if (row.device_id !== getPushDeviceId()) {
            throw new Error('Apri OmniTrade su quel dispositivo per rinnovarne la subscription.');
        }
        if (Notification.permission !== 'granted') {
            throw new Error('Abilita prima le notifiche nelle impostazioni del browser.');
        }

        const registration = await registraServiceWorkerPush();
        const applicationServerKey = await recuperaChiaveVapidServer();
        const previousSubscription = await registration.pushManager.getSubscription();
        if (previousSubscription && !(await previousSubscription.unsubscribe())) {
            throw new Error('Il browser non ha confermato la disiscrizione precedente.');
        }

        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey
        });
        const subscriptionJson = subscription.toJSON();
        if (!subscriptionJson.keys?.p256dh || !subscriptionJson.keys?.auth) {
            throw new Error('Il browser non ha restituito le chiavi della subscription Push.');
        }

        const { data: updatedRows, error } = await sb.from('push_subscriptions')
            .update({
                endpoint: subscription.endpoint,
                p256dh: subscriptionJson.keys.p256dh,
                auth: subscriptionJson.keys.auth,
                expiration_time: subscription.expirationTime ? new Date(subscription.expirationTime).toISOString() : null,
                last_seen_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            })
            .eq('user_id', session.user.id)
            .eq('device_id', row.device_id)
            .select('device_id');
        if (error) throw error;
        if (!updatedRows?.length) throw new Error('Dispositivo non trovato: la nuova subscription non è stata salvata.');

        currentPushSubscription = subscription;
        toast('Subscription rinnovata con la chiave VAPID del server.', 'success');
        await controllaStatoPushNotifiche();
    } catch (error) {
        toast(`Rinnovo Push non riuscito: ${error.message}`, 'error');
        await controllaStatoPushNotifiche();
    }
}

async function aggiornaPreferenzeDispositivoPush(row, changes) {
    const { data: { session }, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.user) throw new Error('Accedi per modificare le preferenze dei dispositivi.');
    const { data, error } = await sb.from('push_subscriptions')
        .update({ ...changes, updated_at: new Date().toISOString() })
        .eq('user_id', session.user.id)
        .eq('device_id', row.device_id)
        .select('device_id');
    if (error) throw error;
    if (!data?.length) throw new Error('Dispositivo non trovato o non autorizzato: la preferenza non è stata salvata.');
    if (changes.enabled !== undefined) row.enabled = changes.enabled;
    if (changes.categories !== undefined) row.categories = changes.categories;
    await controllaStatoPushNotifiche();
}

async function rimuoviDispositivoPush(row) {
    if (!confirm(`Rimuovere ${row.device_name || 'questo dispositivo'} dalle notifiche?`)) return;
    try {
        const { data: { session }, error: sessionError } = await sb.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session?.user) throw new Error('Accedi per rimuovere un dispositivo.');
        const isCurrent = row.device_id === getPushDeviceId();
        if (isCurrent) {
            const { error: disableError } = await sb.from('push_subscriptions')
                .update({ enabled: false, updated_at: new Date().toISOString() })
                .eq('user_id', session.user.id)
                .eq('device_id', row.device_id);
            if (disableError) throw disableError;
            const registration = await navigator.serviceWorker.getRegistration(new URL('./', document.baseURI).href);
            const subscription = registration ? await registration.pushManager.getSubscription() : null;
            if (subscription && !(await subscription.unsubscribe())) {
                throw new Error('Il browser non ha confermato la disiscrizione.');
            }
            currentPushSubscription = null;
        }
        const { error } = await sb.from('push_subscriptions')
            .delete()
            .eq('user_id', session.user.id)
            .eq('device_id', row.device_id);
        if (error) throw error;
        toast('Dispositivo rimosso dalle notifiche Push.', 'success');
        await controllaStatoPushNotifiche();
    } catch (error) {
        toast(`Rimozione dispositivo non riuscita: ${error.message}`, 'error');
        await controllaStatoPushNotifiche();
    }
}

async function inviaNotificaTest() {
    try {
        const { data, error } = await sb.functions.invoke('push-notifications', { body: { test: true } });
        if (error) throw error;
        const delivered = Number(data?.delivered) || 0;
        const failed = Number(data?.failed) || 0;
        const attempted = Number(data?.attempted) || 0;
        const removed = Number(data?.removed) || 0;
        if (delivered > 0) {
            toast(`Push di test accettata per ${delivered} dispositivo/i.`, 'success');
            return;
        }
        if (failed > 0) {
            const failureCodes = data?.failureStatusCodes || {};
            const codes = Object.keys(failureCodes);
            const authCodes = codes.filter(code => code === '401' || code === '403');
            if (authCodes.length) {
                toast(`Il provider ha rifiutato l’autenticazione VAPID (HTTP ${authCodes.join(', ')}). Rinnova la subscription su ogni dispositivo; se persiste, la coppia VAPID pubblica/privata del server non corrisponde.`, 'error');
            } else if (failureCodes.blocked_endpoint) {
                toast(`${failureCodes.blocked_endpoint} subscription usano un provider Push non supportato o non consentito. Rimuovi e riattiva il dispositivo con un browser supportato.`, 'error');
            } else {
                const detail = codes.length ? ` Codici: ${codes.join(', ')}.` : '';
                toast(`Il server ha trovato ${attempted} dispositivo/i, ma ${failed} invii sono falliti.${detail} Verifica configurazione VAPID e provider push.`, 'error');
            }
        } else if (removed > 0) {
            toast('La subscription del browser è scaduta. Rimuovi e riattiva questo dispositivo.', 'error');
        } else if (attempted === 0) {
            toast('Nessuna subscription idonea: attiva Sistema su un dispositivo abilitato e riprova.', 'info');
        } else {
            toast('Il server ha tentato l’invio ma non ha confermato consegne. Aggiorna i dispositivi e riprova.', 'error');
        }
    } catch (error) {
        toast(`Push di test non riuscita: ${error.message}`, 'error');
    }
}

function applicaDeepLinkNotifica() {
    const params = new URLSearchParams(window.location.search);
    const resourceType = params.get('resourceType');
    const resourceId = params.get('resourceId');
    const requestedView = params.get('view');
    const view = resourceType === 'analysis'
        ? 'market-analysis'
        : ((requestedView === 'aicoach' ? 'diario' : requestedView) || PUSH_VIEW_BY_RESOURCE[resourceType]);
    if (!view || !/^(portafoglio|market-analysis|volumetrica|news|regime|dashboard|builder|papertrading|marketplace|integrations|diario|glossario)$/.test(view)) return;

    const menuItem = Array.from(document.querySelectorAll('.menu-item'))
        .find(item => item.getAttribute('onclick') === `switchView('${view}', this)`);
    if (menuItem) switchView(view, menuItem);
    if (resourceId) toast(`Aperta sezione ${view}: ${resourceType || 'risorsa'} ${resourceId}`, 'info');
}

/* ============ SISTEMA DI NOTIFICHE & NEWS POLLING ============ */
let newsPollingInterval = null;
let notizieGiaViste = new Set();

function caricaImpostazioniNotifiche() {
    const keywords = localStorage.getItem('notifiche_keywords') || "FED, BCE, CPI, inflazione, tassi, disoccupazione, FOMC, PIL, tassi d'interesse, tassi di interesse, breaking, shock, crypto, BTC, ETH";
    const suono = localStorage.getItem('notifiche_suono') !== 'false';
    const soloKeywords = localStorage.getItem('notifiche_solokeywords') !== 'false';

    const elKeywords = document.getElementById('notificheKeywords');
    const elSuono = document.getElementById('notificheSuono');
    const elSoloKeywords = document.getElementById('notificheSoloKeywords');

    if (elKeywords) elKeywords.value = keywords;
    if (elSuono) elSuono.checked = suono;
    if (elSoloKeywords) elSoloKeywords.checked = soloKeywords;

}

function salvaImpostazioniNotifiche() {
    const keywords = document.getElementById('notificheKeywords')?.value || "";
    const suono = document.getElementById('notificheSuono')?.checked ?? true;
    const soloKeywords = document.getElementById('notificheSoloKeywords')?.checked ?? true;

    localStorage.setItem('notifiche_keywords', keywords);
    localStorage.setItem('notifiche_suono', suono);
    localStorage.setItem('notifiche_solokeywords', soloKeywords);
    
    toast("Impostazioni notifiche salvate.", "info");
}

function riproduciSuonoNotifica() {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime);
        oscillator.start();
        
        oscillator.frequency.setValueAtTime(880.00, audioCtx.currentTime + 0.12); // A5
        gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime + 0.12);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.4);
        oscillator.stop(audioCtx.currentTime + 0.4);
    } catch (e) {
        console.warn("Audio Context bloccato o non supportato dall'interazione utente:", e);
    }
}

async function avviaPollingNotizieInPagina() {
    try {
        const feedUrl = 'https://www.investing.com/rss/news.rss';
        const resp = await fetchConFallback('investing-news', { feed: feedUrl }, feedUrl);
        const testoXml = await resp.text();
        const xml = new DOMParser().parseFromString(testoXml, 'text/xml');
        const items = xml.querySelectorAll('item');
        items.forEach(item => {
            const link = item.querySelector('link')?.textContent;
            if (link) notizieGiaViste.add(link);
        });
    } catch (e) {
        console.warn("Impossibile popolare cronologia iniziale notizie:", e);
    }

    if (newsPollingInterval) clearInterval(newsPollingInterval);
    
    newsPollingInterval = setInterval(async () => {
        try {
            const feedUrl = 'https://www.investing.com/rss/news.rss';
            const resp = await fetchConFallback('investing-news', { feed: feedUrl }, feedUrl);
            const testoXml = await resp.text();
            const xml = new DOMParser().parseFromString(testoXml, 'text/xml');
            const items = Array.from(xml.querySelectorAll('item')).reverse();

            const keywordsStr = localStorage.getItem('notifiche_keywords') || "";
            const keywords = keywordsStr.split(',').map(k => k.trim().toLowerCase()).filter(k => k !== "");
            const suono = localStorage.getItem('notifiche_suono') !== 'false';
            const soloKeywords = localStorage.getItem('notifiche_solokeywords') !== 'false';

            items.forEach(item => {
                const link = item.querySelector('link')?.textContent;
                const titolo = item.querySelector('title')?.textContent || '';
                
                if (link && !notizieGiaViste.has(link)) {
                    notizieGiaViste.add(link);
                    
                    let matchKeywords = false;
                    let keywordTrovata = "";
                    if (keywords.length > 0) {
                         for (const kw of keywords) {
                             if (titolo.toLowerCase().includes(kw)) {
                                 matchKeywords = true;
                                 keywordTrovata = kw.toUpperCase();
                                 break;
                             }
                         }
                    }

                    if (!soloKeywords || matchKeywords) {
                         const corpoNotifica = matchKeywords ? `[Focus: ${keywordTrovata}] ${titolo}` : titolo;
                         toast(`Notizia: ${corpoNotifica}`, "info");

                         if (suono) riproduciSuonoNotifica();
                    }
                }
            });
        } catch (e) {
            console.warn("Errore durante il background polling notizie:", e);
        }
    }, 120000); // Polling ogni 2 minuti per non saturare la CPU in background
}

/* ============ AVVIO ============ */
function avviaApp() {
    // SICUREZZA: rimuovi eventuali chiavi API salvate in precedenza in localStorage
    // Le chiavi devono risiedere SOLO nei segreti Supabase (server-side).
    ['ai_provider', 'ai_custom_key', 'ai_custom_model'].forEach(k => localStorage.removeItem(k));

    applicaFeatureFlags();
    aggiornaDisclosureFonti();
    aggiornaTitoloOggi();
    aggiornaFocusGiornaliero();
    setWorkspace('dashboard');
    document.addEventListener('visibilitychange', aggiornaPollingMarketBar);
    aggiornaPollingMarketBar();
    caricaImpostazioniNotifiche();
    registraServiceWorkerPush().catch(error => console.error('[Service Worker] Registrazione fallita:', error));
    controllaStatoPushNotifiche();
    applicaDeepLinkNotifica();
    avviaPollingNotizieInPagina();
}

// Controllo iniziale della sessione già esistente (utente già loggato in precedenza)
sb.auth.getSession().then(({ data: { session } }) => {
    gestisciCambioSessione(session);
});

window.omniTradeWorkspaceLoaded = true;
