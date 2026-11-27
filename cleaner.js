(function () {
    if (window.__rwRunning) return;
    window.__rwRunning = true;

    const mode = window.__rwMode || "clean";
    const maxQuota = typeof window.__rwMaxQuota === "number" ? window.__rwMaxQuota : 250;

    let eliminados = 0;
    let fallosSeguidos = 0;
    const LIMITE_LOTE = 25;
    const MAX_FALLOS_SEGUIDOS = 3;
    const procesados = new Set();

    const bridge = () => window.AndroidBridge || null;
    const sendStatus = (msg) => { if (bridge()) bridge().onStatus(msg); };
    const sendProgress = (count) => { if (bridge()) bridge().onProgress(count); };
    const sendDetected = (total) => { if (bridge() && bridge().onDetected) bridge().onDetected(total); };
    const sendScanFinished = (total) => {
        window.__rwRunning = false;
        if (bridge() && bridge().onScanFinished) bridge().onScanFinished(total);
    };
    const sendQuotaReached = (total) => {
        window.__rwRunning = false;
        if (bridge() && bridge().onQuotaReached) bridge().onQuotaReached(total);
        else if (bridge()) bridge().onFinished(total);
    };
    const sendFinished = (total) => {
        window.__rwRunning = false;
        if (bridge()) bridge().onFinished(total);
    };

    window.stopCleaner = () => {
        window.__rwRunning = false;
        sendStatus("Detenido");
    };

    const esperar = (min, max) => {
        const ms = Math.floor(Math.random() * (max - min + 1)) + min;
        return new Promise((r) => setTimeout(r, ms));
    };

    const normalizar = (str) => (str || "").replace(/\s+/g, " ").trim().toLowerCase();

    const esVisible = (el) => {
        if (!el || !el.getBoundingClientRect) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return false;
        const st = window.getComputedStyle(el);
        return st.display !== "none" && st.visibility !== "hidden" && parseFloat(st.opacity || "1") > 0.1;
    };

    // Busca el elemento más pequeño/específico (nunca un contenedor gigante)
    const buscarElementoTextoSeguro = (selector, textos, maxLen = 45) => {
        const candidatos = Array.from(document.querySelectorAll(selector)).filter((el) => {
            if (!esVisible(el)) return false;
            const txt = normalizar(el.innerText);
            if (!txt || txt.length > maxLen) return false;
            return textos.some((t) => txt === t.toLowerCase() || txt.includes(t.toLowerCase()));
        });
        if (candidatos.length === 0) return null;
        candidatos.sort((a, b) => normalizar(a.innerText).length - normalizar(b.innerText).length);
        return candidatos[0];
    };

    // Lista negra estricta: bloquea cualquier botón de like, favorito, comentar, enviar o redes
    const PALABRAS_PROHIBIDAS = [
        "like", "me gusta", "digg",
        "comment", "comentar",
        "collect", "favorite", "favorito", "bookmark", "guardar", "save",
        "follow", "seguir",
        "send", "enviar", "message", "mensaje", "direct", "dm",
        "whatsapp", "facebook", "twitter", "telegram", "linkedin", "reddit", "pinterest", "email", "mailto",
        "embed", "insertar", "copy", "copiar", "report", "denunciar", "music", "sonido", "sound"
    ];

    const esElementoProhibido = (el) => {
        if (!el) return true;
        let nodo = el;
        for (let i = 0; i < 4 && nodo; i++) {
            const href = normalizar(nodo.getAttribute ? nodo.getAttribute("href") : "");
            const e2e = normalizar(nodo.getAttribute ? nodo.getAttribute("data-e2e") : "");
            const aria = normalizar(nodo.getAttribute ? nodo.getAttribute("aria-label") : "");
            const title = normalizar(nodo.getAttribute ? nodo.getAttribute("title") : "");
            const txt = normalizar(nodo.innerText);
            const combinado = [href, e2e, aria, title, txt].join(" ");

            if (href && !href.includes("tiktok.com") && !href.startsWith("#") && !href.startsWith("javascript")) {
                return true;
            }
            if (PALABRAS_PROHIBIDAS.some((p) => combinado.includes(p))) {
                return true;
            }
            nodo = nodo.parentElement;
        }
        return false;
    };

    const esColorAmarillo = (color) => {
        if (!color || color === "none" || color === "transparent") return false;
        const c = color.trim().toLowerCase();
        if (c.startsWith("#")) {
            let hex = c.slice(1);
            if (hex.length === 3) hex = hex.split("").map((x) => x + x).join("");
            if (hex.length >= 6) {
                const r = parseInt(hex.slice(0, 2), 16);
                const g = parseInt(hex.slice(2, 4), 16);
                const b = parseInt(hex.slice(4, 6), 16);
                return r >= 205 && g >= 165 && b <= 95;
            }
        }
        const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (!m) return false;
        const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
        const a = m[4] !== undefined ? Number(m[4]) : 1;
        return a > 0.5 && r >= 205 && g >= 165 && b <= 95;
    };

    const tieneInsigniaCompartido = () => {
        return !!buscarElementoTextoSeguro("span, p, div", [
            "lo compartiste",
            "you reposted",
            "reposted by you",
            "compartido por ti"
        ], 40);
    };

    const buscarTabCompartidos = () => {
        const directo = document.querySelector('[data-e2e="repost-tab"]');
        if (directo && esVisible(directo)) return directo;

        const tabs = Array.from(document.querySelectorAll('p, span, button, [role="tab"]')).filter((el) => {
            if (!esVisible(el)) return false;
            const limpio = normalizar(el.innerText).replace(/[0-9.,km\s]/g, "");
            return limpio === "compartidos" || limpio === "reposts";
        });
        if (tabs.length === 0) return null;
        return tabs[0].closest('[role="tab"], button, p, div') || tabs[0];
    };

    const estaEnTabCompartidos = () => {
        if (document.querySelector('[data-e2e="user-repost-item-list"], [data-e2e="user-repost-item"]')) {
            return true;
        }
        const tab = buscarTabCompartidos();
        if (!tab) return false;
        if (tab.getAttribute("aria-selected") === "true") return true;
        const st = window.getComputedStyle(tab);
        return parseInt(st.fontWeight || "400", 10) >= 600;
    };

    const normalizarVideoUrl = (href) => {
        if (!href || !href.includes("/video/")) return null;
        return href.split("?")[0].split("#")[0];
    };

    const obtenerVideosEnDOM = () => {
        let links = Array.from(
            document.querySelectorAll('[data-e2e="user-repost-item"] a[href*="/video/"], [data-e2e="user-repost-item-list"] a[href*="/video/"]')
        );

        // Solo usar respaldo genérico si estamos confirmadamente en la pestaña Compartidos
        // y excluyendo videos propios o me gusta
        if (links.length === 0 && estaEnTabCompartidos()) {
            links = Array.from(document.querySelectorAll('div[class*="DivItemContainer"] a[href*="/video/"]'))
                .filter((a) => !a.closest('[data-e2e="user-post-item"], [data-e2e="user-liked-item"], [data-e2e="favorites-item"]'));
        }

        const vistos = new Set();
        return links.filter((a) => {
            const url = normalizarVideoUrl(a.href);
            if (!url || vistos.has(url)) return false;
            vistos.add(url);
            return true;
        });
    };

    const cerrarVideoSiAbierto = async () => {
        const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
        if (btnCerrar && esVisible(btnCerrar)) {
            btnCerrar.click();
            await esperar(1200, 1800);
        }
    };

    async function irACompartidos() {
        await cerrarVideoSiAbierto();

        let tab = buscarTabCompartidos();

        if (!tab) {
            sendStatus("Navegando a tu perfil...");
            const btnPerfil =
                document.querySelector('[data-e2e="nav-profile"]') ||
                document.querySelector('a[data-e2e="nav-profile"]') ||
                buscarElementoTextoSeguro("a, button, span", ["perfil", "profile"], 15);

            if (btnPerfil) {
                btnPerfil.click();
                await esperar(2800, 3800);
            }
        }

        if (!window.__rwRunning) return false;

        tab = buscarTabCompartidos();
        if (tab) {
            sendStatus("Abriendo pestaña Compartidos...");
            tab.click();
            await esperar(2500, 3500);
            return true;
        }

        return estaEnTabCompartidos();
    }

    async function escanearHastaElMasViejo() {
        const acumulados = new Set();
        let sinNuevos = 0;

        while (window.__rwRunning && sinNuevos < 5) {
            const enDom = obtenerVideosEnDOM();
            const antes = acumulados.size;

            for (const a of enDom) {
                const u = normalizarVideoUrl(a.href);
                if (u) acumulados.add(u);
            }

            sendDetected(acumulados.size);
            sendStatus(
                mode === "scan"
                    ? "Contando compartidos (" + acumulados.size + " únicos)..."
                    : "Bajando al más viejo (" + acumulados.size + " encontrados)..."
            );

            if (enDom.length > 0) {
                enDom[enDom.length - 1].scrollIntoView({ behavior: "auto", block: "end" });
            }
            const h = Math.max(
                document.body ? document.body.scrollHeight : 0,
                document.documentElement ? document.documentElement.scrollHeight : 0
            );
            window.scrollTo(0, h);

            await esperar(2000, 2700);

            const despuesDom = obtenerVideosEnDOM();
            for (const a of despuesDom) {
                const u = normalizarVideoUrl(a.href);
                if (u) acumulados.add(u);
            }

            if (acumulados.size > antes) {
                sinNuevos = 0;
            } else {
                sinNuevos++;
            }
        }

        sendDetected(acumulados.size);
        return acumulados.size;
    }

    // Detecta ÚNICAMENTE el botón seguro de quitar compartido
    function buscarBotonQuitarCompartidoSeguro() {
        // 1. Texto explícito de eliminar compartido (100% seguro)
        const porTexto = buscarElementoTextoSeguro("button, span, div, p, a", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (porTexto && !esElementoProhibido(porTexto)) {
            return { el: porTexto.closest("button, a, [role='button']") || porTexto, tipo: "texto" };
        }

        // Si NO dice "Lo compartiste", jamás tocamos botones de ícono (evita volver a compartir o tocar otro botón)
        if (!tieneInsigniaCompartido()) {
            return null;
        }

        // 2. Atributo data-e2e o aria-label explícito de repost (excluyendo pestaña e ítems)
        const explicitos = Array.from(document.querySelectorAll(
            '[data-e2e*="repost"], button[aria-label*="repost" i], button[aria-label*="compartid" i], a[aria-label*="repost" i]'
        )).filter((el) => {
            if (!esVisible(el) || esElementoProhibido(el)) return false;
            const e2e = normalizar(el.getAttribute("data-e2e"));
            if (e2e.includes("tab") || e2e.includes("item")) return false;
            return true;
        });
        if (explicitos.length > 0) {
            return { el: explicitos[0], tipo: "repost-attr" };
        }

        // 3. Botón circular amarillo de TikTok Web escritorio (sin números, tamaño 20-52px, fuera de la lista negra)
        const candidatos = Array.from(document.querySelectorAll('button, a, div[role="button"], span[role="button"]'));
        for (const el of candidatos) {
            if (!esVisible(el) || esElementoProhibido(el)) continue;

            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.width > 54 || r.height < 20 || r.height > 54) continue;
            if (Math.abs(r.width - r.height) > 12) continue;

            // Los botones de Like/Comentar/Favorito tienen números cerca o dentro; el círculo amarillo de compartir NO
            const txt = normalizar(el.innerText);
            if (/\d/.test(txt)) continue;

            const bg = window.getComputedStyle(el).backgroundColor;
            let tieneFondoAmarillo = esColorAmarillo(bg);

            if (!tieneFondoAmarillo) {
                const formas = el.querySelectorAll("circle, rect, path, svg");
                for (const f of formas) {
                    const fillAttr = f.getAttribute("fill") || "";
                    const fillCss = window.getComputedStyle(f).fill || "";
                    if (esColorAmarillo(fillAttr) || esColorAmarillo(fillCss)) {
                        // Asegura que sea un círculo/badge grande y no un ícono pequeño de favorito
                        const fr = f.getBoundingClientRect();
                        if (fr.width >= 18 && fr.height >= 18) {
                            tieneFondoAmarillo = true;
                            break;
                        }
                    }
                }
            }

            if (tieneFondoAmarillo) {
                return { el, tipo: "circulo-amarillo" };
            }
        }

        return null;
    }

    async function intentarQuitarCompartidoEnVideo() {
        let objetivo = buscarBotonQuitarCompartidoSeguro();

        // Si no apareció directo, solo abrimos el menú de "Compartir" para buscar el texto exacto "Eliminar publicación compartida"
        if (!objetivo && tieneInsigniaCompartido()) {
            const btnMenuCompartir = document.querySelector('[data-e2e="browse-share"], [data-e2e="share-btn"]');
            if (btnMenuCompartir && esVisible(btnMenuCompartir)) {
                btnMenuCompartir.click();
                await esperar(1200, 1700);
                const soloTexto = buscarElementoTextoSeguro("button, span, div, p, a", [
                    "eliminar publicación compartida",
                    "eliminar publicacion compartida",
                    "quitar compartido",
                    "remove repost",
                    "undo repost"
                ], 45);
                if (soloTexto && !esElementoProhibido(soloTexto)) {
                    objetivo = { el: soloTexto.closest("button, a, [role='button']") || soloTexto, tipo: "texto" };
                }
            }
        }

        if (!objetivo) {
            return { ok: false, motivo: "no-encontrado" };
        }

        const teniaInsigniaAntes = tieneInsigniaCompartido();
        objetivo.el.click();
        await esperar(1400, 2000);

        // Si el clic abrió un submenú de confirmación, tocamos el texto exacto
        const confirmacion = buscarElementoTextoSeguro("button, span, div, p", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (confirmacion && !esElementoProhibido(confirmacion)) {
            confirmacion.click();
            await esperar(1400, 2000);
            return { ok: true };
        }

        // Confirmación real: verificar que "Lo compartiste" desapareció
        if (objetivo.tipo === "texto") {
            return { ok: true };
        }
        if (teniaInsigniaAntes && !tieneInsigniaCompartido()) {
            return { ok: true };
        }

        return { ok: false, motivo: "sin-confirmar" };
    }

    async function ejecutar() {
        const listo = await irACompartidos();
        if (!window.__rwRunning) return;

        if (!listo) {
            sendStatus("No veo la pestaña Compartidos. Abre tu perfil en la pestaña TikTok y vuelve a intentar.");
            if (mode === "scan") sendScanFinished(0);
            else sendFinished(0);
            return;
        }

        const totalDetectados = await escanearHastaElMasViejo();
        if (!window.__rwRunning) return;

        if (mode === "scan") {
            sendScanFinished(totalDetectados);
            return;
        }

        if (totalDetectados === 0) {
            sendFinished(0);
            return;
        }

        while (window.__rwRunning) {
            if (eliminados >= maxQuota) {
                sendQuotaReached(eliminados);
                break;
            }

            let videos = obtenerVideosEnDOM().filter((a) => !procesados.has(normalizarVideoUrl(a.href)));

            // Si ya procesamos los del fondo, subimos un poco para revelar los siguientes más antiguos
            if (videos.length === 0) {
                window.scrollBy(0, -700);
                await esperar(1200, 1700);
                videos = obtenerVideosEnDOM().filter((a) => !procesados.has(normalizarVideoUrl(a.href)));
            }

            if (videos.length === 0) {
                sendFinished(eliminados);
                break;
            }

            const videoMasViejo = videos[videos.length - 1];
            const videoUrl = normalizarVideoUrl(videoMasViejo.href);
            procesados.add(videoUrl);

            videoMasViejo.scrollIntoView({ behavior: "smooth", block: "center" });
            await esperar(600, 1000);

            sendStatus("Abriendo video más viejo...");
            videoMasViejo.click();
            await esperar(2400, 3400);

            if (!window.__rwRunning) break;

            const resultado = await intentarQuitarCompartidoEnVideo();

            if (resultado.ok) {
                fallosSeguidos = 0;
                eliminados++;
                sendProgress(eliminados);
                sendStatus("Eliminado #" + eliminados + " (verificado)");
            } else {
                fallosSeguidos++;
                sendStatus("Botón seguro no confirmado (" + fallosSeguidos + "/" + MAX_FALLOS_SEGUIDOS + "). Sin clics extra.");
            }

            const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
            if (btnCerrar && esVisible(btnCerrar)) {
                btnCerrar.click();
            } else {
                window.history.back();
            }

            await esperar(2200, 3600);

            if (fallosSeguidos >= MAX_FALLOS_SEGUIDOS) {
                sendStatus("Detenido por seguridad: TikTok cambió el botón de quitar compartido. No se tocó nada indebido.");
                sendFinished(eliminados);
                break;
            }

            if (eliminados >= maxQuota) {
                sendQuotaReached(eliminados);
                break;
            }

            if (eliminados > 0 && eliminados % LIMITE_LOTE === 0 && window.__rwRunning) {
                sendStatus("Pausa corta preventiva (15s)...");
                await esperar(15000, 18000);
            }
        }
    }

    ejecutar();
})();
