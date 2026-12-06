(() => {
    const supabaseConfig = Object.freeze({
        url: 'https://qtwidsfqzfjapwiiuywq.supabase.co',
        publishableKey: 'sb_publishable_EXi4j7TrnPMKeAmiMduYpw_LHMgwzcz',
        storageKey: 'sb-qtwidsfqzfjapwiiuywq-auth-token'
    });
    window.omniTradeSupabaseConfig = supabaseConfig;
    const { url: supabaseUrl, publishableKey: supabasePublishableKey, storageKey: authStorageKey } = supabaseConfig;
    let authMode = 'login';
    let clientPromise = null;
    let workspaceScriptPromise = null;

    function caricaClientSupabase() {
        if (window.omniTradeSupabase) return Promise.resolve(window.omniTradeSupabase);
        if (clientPromise) return clientPromise;
        const library = window.supabase
            ? Promise.resolve()
            : new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2';
                script.integrity = 'sha384-7i/4BYWz4Mn+lJfg2HWfEPfZQ7tmFKF3CTSKlXBpxWjNlLjcg+T6smpHG4gLmU1u';
                script.crossOrigin = 'anonymous';
                script.addEventListener('load', resolve, { once: true });
                script.addEventListener('error', () => reject(new Error('Impossibile caricare il servizio di autenticazione. Controlla la connessione e riprova.')), { once: true });
                document.head.appendChild(script);
            });
        clientPromise = library.then(() => {
            const client = window.supabase.createClient(supabaseUrl, supabasePublishableKey, {
                auth: { storageKey: authStorageKey }
            });
            window.omniTradeSupabase = client;
            client.auth.onAuthStateChange((_event, session) => avviaWorkspaceSeAutenticato(session));
            return client;
        }).catch(error => {
            clientPromise = null;
            throw error;
        });
        return clientPromise;
    }

    function impostaMessaggioAuth(testo, tipo) {
        const message = document.getElementById('authMessaggio');
        if (!message) return;
        message.className = 'auth-msg' + (tipo ? ` ${tipo}` : '');
        message.textContent = testo;
    }

    function traduciErroreAuth(message) {
        if (/already registered|already exists/i.test(message)) return 'Questa email è già registrata: prova ad accedere invece.';
        if (/invalid login credentials/i.test(message)) return 'Email o password errati.';
        if (/password should be at least/i.test(message)) return 'La password deve avere almeno 8 caratteri.';
        if (/anonymous sign/i.test(message)) return 'Sessioni anonime disabilitate — usa Accedi/Registrati con email e password.';
        if (/email not confirmed/i.test(message)) return 'Devi prima confermare la tua email: controlla la posta (anche lo spam).';
        if (/rate limit/i.test(message)) return 'Troppi tentativi, riprova tra qualche minuto.';
        return message;
    }

    function caricaWorkspace() {
        if (window.omniTradeWorkspaceLoaded) return Promise.resolve();
        if (workspaceScriptPromise) return workspaceScriptPromise;
        const script = document.createElement('script');
        script.src = new URL('./app.js?v=rebuild-backtest-identity-1', document.baseURI).href;
        workspaceScriptPromise = new Promise((resolve, reject) => {
            script.addEventListener('load', () => {
                if (!window.omniTradeWorkspaceLoaded) {
                    reject(new Error('Il workspace non è riuscito ad avviarsi. Ricarica la pagina e riprova.'));
                    return;
                }
                resolve();
            }, { once: true });
            script.addEventListener('error', () => reject(new Error('Impossibile caricare il workspace. Ricarica la pagina e riprova.')), { once: true });
            document.body.appendChild(script);
        }).catch(error => {
            workspaceScriptPromise = null;
            impostaMessaggioAuth(error.message, 'error');
            throw error;
        });
        return workspaceScriptPromise;
    }

    function avviaWorkspaceSeAutenticato(session) {
        if (!session?.user) return;
        queueMicrotask(() => {
            caricaWorkspace().catch(error => console.error('[Workspace] Avvio fallito:', error));
        });
    }

    let richiedeAuthClient = false;
    try {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const queryParams = new URLSearchParams(window.location.search);
        richiedeAuthClient = Boolean(
            localStorage.getItem(authStorageKey)
            || hashParams.has('access_token')
            || hashParams.has('code')
            || hashParams.has('error')
            || queryParams.has('code')
            || queryParams.has('error')
        );
    } catch (error) {
        console.error('[Auth] Verifica sessione locale fallita:', error);
    }
    if (richiedeAuthClient) {
        caricaClientSupabase()
            .then(async client => {
                const { data, error } = await client.auth.getSession();
                if (error) throw error;
                avviaWorkspaceSeAutenticato(data.session);
            })
            .catch(error => {
                console.error('[Auth] Verifica sessione fallita:', error);
                impostaMessaggioAuth('Impossibile verificare la sessione. Controlla la connessione e riprova.', 'error');
            });
    }

    window.mostraTabAuth = (tab, element) => {
        if (!['login', 'registrati'].includes(tab) || !element) return;
        authMode = tab;
        document.querySelectorAll('.auth-tab-btn').forEach(button => {
            const selected = button === element;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
        });
        element.classList.add('active');
        const buttonText = document.getElementById('authBtnText');
        if (buttonText) buttonText.textContent = tab === 'login' ? 'Accedi al Workspace' : 'Crea Account';
        const message = document.getElementById('authMessaggio');
        if (message) {
            message.className = 'auth-msg';
            message.textContent = '';
        }
        const passwordInput = document.getElementById('authPassword');
        if (passwordInput) passwordInput.autocomplete = tab === 'login' ? 'current-password' : 'new-password';
        const levelWrap = document.getElementById('authExperienceWrap');
        if (levelWrap) levelWrap.style.display = tab === 'registrati' ? 'block' : 'none';
    };

    window.togglePasswordVisibility = () => {
        const input = document.getElementById('authPassword');
        const button = document.getElementById('togglePwBtn');
        if (!input) return;
        input.type = input.type === 'password' ? 'text' : 'password';
        const visible = input.type === 'text';
        if (button) {
            const icon = button.querySelector('[aria-hidden="true"]');
            if (icon) icon.innerHTML = window.omniTradeIcon(visible ? 'eye-off' : 'eye', 16);
            button.setAttribute('aria-label', visible ? 'Nascondi password' : 'Mostra password');
            button.setAttribute('aria-pressed', String(visible));
        }
    };

    window.eseguiAuth = async event => {
        event?.preventDefault();
        const email = document.getElementById('authEmail').value.trim();
        const password = document.getElementById('authPassword').value;
        const button = document.getElementById('authSubmitBtn');
        if (!email || !password) {
            impostaMessaggioAuth('Inserisci email e password.', 'error');
            return;
        }
        if (password.length < 8) {
            impostaMessaggioAuth('La password deve avere almeno 8 caratteri.', 'error');
            return;
        }
        if (button) {
            button.disabled = true;
            button.classList.add('loading');
        }
        impostaMessaggioAuth('', '');
        try {
            const client = await caricaClientSupabase();
            if (authMode === 'login') {
                const { data, error } = await client.auth.signInWithPassword({ email, password });
                if (error) throw error;
                impostaMessaggioAuth('Accesso effettuato.', 'ok');
                if (data.session) await caricaWorkspace();
            } else {
                const experienceLevel = document.getElementById('authExperienceLevel')?.value || 'beginner';
                const { data, error } = await client.auth.signUp({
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
                    await caricaWorkspace();
                } else {
                    impostaMessaggioAuth('Registrazione avvenuta! Controlla la tua email per confermare l\'account (anche nello spam).', 'ok');
                }
            }
        } catch (error) {
            impostaMessaggioAuth(traduciErroreAuth(error.message), 'error');
        } finally {
            if (button) {
                button.disabled = false;
                button.classList.remove('loading');
            }
        }
    };

    window.richiediResetPassword = async () => {
        const email = document.getElementById('authEmail').value.trim();
        if (!email) {
            impostaMessaggioAuth('Scrivi la tua email nel campo sopra, poi premi di nuovo "Recupera accesso".', 'error');
            return;
        }
        try {
            const client = await caricaClientSupabase();
            const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: window.location.href });
            if (error) throw error;
            impostaMessaggioAuth('Email per reimpostare la password inviata! Controlla la posta.', 'ok');
        } catch (error) {
            impostaMessaggioAuth(traduciErroreAuth(error.message), 'error');
        }
    };

    document.getElementById('authTabs')?.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = Array.from(document.querySelectorAll('#authTabs [role="tab"]'));
        const currentIndex = tabs.indexOf(document.activeElement);
        const nextIndex = event.key === 'Home' ? 0
            : event.key === 'End' ? tabs.length - 1
                : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        const nextTab = tabs[nextIndex];
        if (!nextTab) return;
        event.preventDefault();
        nextTab.focus();
        window.mostraTabAuth(nextTab.id === 'tabRegistrati' ? 'registrati' : 'login', nextTab);
    });
})();
