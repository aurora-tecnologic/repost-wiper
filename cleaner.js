(function () {
    if (window.__rwRunning) return;
    window.__rwRunning = true;

    const mode = window.__rwMode || "clean";
    const target = window.__rwTarget || "reposts"; // "reposts" | "favorites"
    const maxQuota = typeof window.__rwMaxQuota === "number" ? window.__rwMaxQuota : 250;

    let eliminados = 0;
    let fallosSeguidos = 0;
    const LIMITE_LOTE = 25;
    const MAX_FALLOS_SEGUIDOS = 3;
    const procesados = new Set();

    const esFavoritos = () => target === "favorites";
    const nombreObjetivo = () => (esFavoritos() ? "guardados" : "compartidos");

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
                return r >= 200 && g >= 155 && b <= 105;
            }
        }
        const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (!m) return false;
        const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
        const a = m[4] !== undefined ? Number(m[4]) : 1;
        return a > 0.5 && r >= 200 && g >= 155 && b <= 105;
    };

    const tieneAmarilloEnElemento = (el, minSize = 10) => {
        if (!el) return false;
        const bg = window.getComputedStyle(el).backgroundColor;
        if (esColorAmarillo(bg)) return true;

        const nodos = [el, ...Array.from(el.querySelectorAll("svg, circle, rect, path, polygon, g, span, div"))];
        for (const n of nodos) {
            const st = window.getComputedStyle(n);
            const fillAttr = n.getAttribute ? (n.getAttribute("fill") || "") : "";
            const strokeAttr = n.getAttribute ? (n.getAttribute("stroke") || "") : "";
            if (
                esColorAmarillo(st.backgroundColor) ||
                esColorAmarillo(st.fill) ||
                esColorAmarillo(st.color) ||
                esColorAmarillo(fillAttr) ||
                esColorAmarillo(strokeAttr)
            ) {
                const r = n.getBoundingClientRect();
                if (r.width >= minSize && r.height >= minSize) return true;
            }
        }
        return false;
    };

    // Inspecciona SOLO el elemento y su botón directo (nunca contenedores padres grandes)
    const infoPropia = (el) => {
        if (!el) return "";
        const clickEl = el.closest ? (el.closest('button, a, [role="button"]') || el) : el;
        const partes = [el, clickEl].map((n) => {
            if (!n) return "";
            const href = n.getAttribute ? (n.getAttribute("href") || "") : "";
            const e2e = n.getAttribute ? (n.getAttribute("data-e2e") || "") : "";
            const aria = n.getAttribute ? (n.getAttribute("aria-label") || "") : "";
            const title = n.getAttribute ? (n.getAttribute("title") || "") : "";
            const txt = (n.innerText || "").slice(0, 60);
            return [href, e2e, aria, title, txt].join(" ");
        });
        return normalizar(partes.join(" "));
    };

    const PROHIBIDAS_COMUNES = [
        "like", "me gusta", "digg",
        "comment", "coment",
        "follow", "seguir",
        "send", "enviar", "message", "mensaje", "direct",
        "whatsapp", "facebook", "twitter", "telegram", "linkedin", "reddit", "pinterest", "email", "mailto",
        "embed", "insertar", "copy", "copiar", "report", "denunciar", "music", "sonido", "sound"
    ];

    const esProhibidoParaRepost = (el) => {
        const info = infoPropia(el);
        const extras = ["collect", "favorite", "favorito", "bookmark", "guardar", "guardado", "save"];
        if (PROHIBIDAS_COMUNES.some((p) => info.includes(p))) return true;
        if (extras.some((p) => info.includes(p))) return true;
        const a = el.closest ? el.closest("a[href]") : null;
        if (a) {
            const href = normalizar(a.getAttribute("href"));
            if (href && !href.includes("tiktok.com") && !href.startsWith("#") && !href.startsWith("javascript")) {
                return true;
            }
        }
        return false;
    };

    const esProhibidoParaFavoritos = (el) => {
        const info = infoPropia(el);
        const extras = ["repost", "compartid", "share"];
        if (PROHIBIDAS_COMUNES.some((p) => info.includes(p))) return true;
        if (extras.some((p) => info.includes(p))) return true;
        return false;
    };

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

    const normalizarPostUrl = (href) => {
        if (!href) return null;
        if (!href.includes("/video/") && !href.includes("/photo/")) return null;
        return href.split("?")[0].split("#")[0];
    };

    const buscarTabObjetivo = () => {
        const selectores = esFavoritos()
            ? ['[data-e2e="favorites-tab"]', '[data-e2e="favorite-tab"]', '[data-e2e="collect-tab"]']
            : ['[data-e2e="repost-tab"]', '[data-e2e="reposts-tab"]'];

        for (const sel of selectores) {
            const el = document.querySelector(sel);
            if (el && esVisible(el)) return el;
        }

        const palabras = esFavoritos()
            ? ["favoritos", "guardados", "favorites", "saved", "bookmarks"]
            : ["compartidos", "publicaciones compartidas", "reposts"];

        const tabs = Array.from(document.querySelectorAll('p, span, button, [role="tab"], div')).filter((el) => {
            if (!esVisible(el)) return false;
            const txt = normalizar(el.innerText);
            if (!txt || txt.length > 35) return false;
            const limpio = txt.replace(/[0-9.,km\s]/g, "");
            return palabras.some((p) => limpio === p.replace(/\s/g, "") || txt === p);
        });

        if (tabs.length === 0) return null;
        tabs.sort((a, b) => normalizar(a.innerText).length - normalizar(b.innerText).length);
        return tabs[0].closest('[role="tab"], button, p, div') || tabs[0];
    };

    const estaEnTabObjetivo = () => {
        if (esFavoritos()) {
            if (document.querySelector('[data-e2e="favorites-item-list"], [data-e2e="favorites-item"], [data-e2e="user-favorite-item"]')) {
                return true;
            }
        } else {
            if (document.querySelector('[data-e2e="user-repost-item-list"], [data-e2e="user-repost-item"]')) {
                return true;
            }
        }
        const tab = buscarTabObjetivo();
        if (!tab) return false;
        if (tab.getAttribute("aria-selected") === "true") return true;
        const st = window.getComputedStyle(tab);
        return parseInt(st.fontWeight || "400", 10) >= 600;
    };

    const obtenerPostsEnDOM = () => {
        const selectorEspecifico = esFavoritos()
            ? '[data-e2e="favorites-item"] a, [data-e2e="favorites-item-list"] a, [data-e2e="user-favorite-item"] a'
            : '[data-e2e="user-repost-item"] a, [data-e2e="user-repost-item-list"] a';

        let links = Array.from(document.querySelectorAll(selectorEspecifico));

        if (links.length === 0 && estaEnTabObjetivo()) {
            const excluir = esFavoritos()
                ? '[data-e2e="user-post-item"], [data-e2e="user-liked-item"], [data-e2e="user-repost-item"]'
                : '[data-e2e="user-post-item"], [data-e2e="user-liked-item"], [data-e2e="favorites-item"]';

            links = Array.from(
                document.querySelectorAll('div[class*="DivItemContainer"] a, main a[href*="/video/"], main a[href*="/photo/"]')
            ).filter((a) => !a.closest(excluir) && !a.closest('nav, [data-e2e="nav-side"]'));
        }

        const vistos = new Set();
        return links.filter((a) => {
            const url = normalizarPostUrl(a.href);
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

    async function irAPestanaObjetivo() {
        await cerrarVideoSiAbierto();

        let tab = buscarTabObjetivo();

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

        tab = buscarTabObjetivo();
        if (tab) {
            sendStatus("Abriendo pestaña " + (esFavoritos() ? "Guardados (Favoritos)" : "Compartidos") + "...");
            tab.click();
            await esperar(2500, 3500);

            // Si estamos en Favoritos y hay sub-pestaña "Videos" / "Publicaciones", asegúrala activa
            if (esFavoritos()) {
                const subTabVideos = buscarElementoTextoSeguro('button, span, div, p', ["vídeos", "videos", "publicaciones"], 18);
                if (subTabVideos && subTabVideos !== tab && subTabVideos.getBoundingClientRect().top > tab.getBoundingClientRect().top) {
                    subTabVideos.click();
                    await esperar(1400, 2000);
                }
            }
            return true;
        }

        return estaEnTabObjetivo();
    }

    const hacerScrollAbajo = (ultimoElemento) => {
        if (ultimoElemento) {
            try {
                ultimoElemento.scrollIntoView({ behavior: "auto", block: "end" });
            } catch (_) {}
        }
        window.scrollBy(0, 950);
        const h = Math.max(
            document.body ? document.body.scrollHeight : 0,
            document.documentElement ? document.documentElement.scrollHeight : 0
        );
        window.scrollTo(0, h);
    };

    async function escanearHastaElMasViejo() {
        const acumulados = new Set();
        let sinNuevos = 0;

        while (window.__rwRunning && sinNuevos < 6) {
            const enDom = obtenerPostsEnDOM();
            const antes = acumulados.size;

            for (const a of enDom) {
                const u = normalizarPostUrl(a.href);
                if (u) acumulados.add(u);
            }

            sendDetected(acumulados.size);
            sendStatus(
                mode === "scan"
                    ? "Contando " + nombreObjetivo() + " (" + acumulados.size + " encontrados)..."
                    : "Bajando al más viejo (" + acumulados.size + " " + nombreObjetivo() + ")..."
            );

            hacerScrollAbajo(enDom.length > 0 ? enDom[enDom.length - 1] : null);
            await esperar(1900, 2600);

            // Si se estanca 2 veces, hace un leve impulso arriba/abajo para disparar la carga infinita
            if (sinNuevos === 2) {
                window.scrollBy(0, -350);
                await esperar(500, 800);
                hacerScrollAbajo(null);
                await esperar(1800, 2400);
            }

            const despuesDom = obtenerPostsEnDOM();
            for (const a of despuesDom) {
                const u = normalizarPostUrl(a.href);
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

    // ========== MODO COMPARTIDOS: BOTÓN CIRCULAR AMARILLO CON CHULITO ==========
    function buscarBotonCompartidoAmarillo() {
        // 1. Texto explícito de eliminar compartido
        const porTexto = buscarElementoTextoSeguro("button, span, div, p, a", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (porTexto && !esProhibidoParaRepost(porTexto)) {
            return { el: porTexto.closest('button, a, [role="button"]') || porTexto, tipo: "texto" };
        }

        // 2. Atributo explícito de repost
        const explicitos = Array.from(document.querySelectorAll(
            '[data-e2e*="repost"], button[aria-label*="repost" i], a[aria-label*="repost" i], button[aria-label*="compartid" i], a[aria-label*="compartid" i]'
        )).filter((el) => {
            if (!esVisible(el) || esProhibidoParaRepost(el)) return false;
            const e2e = normalizar(el.getAttribute("data-e2e"));
            return !e2e.includes("tab") && !e2e.includes("item");
        });
        if (explicitos.length > 0) {
            return { el: explicitos[0], tipo: "attr" };
        }

        // 3. Círculo amarillo en la fila de compartir (sin números, 20-56px, cuadrado/circular)
        const candidatos = Array.from(
            document.querySelectorAll('button, a, div[role="button"], span[role="button"], div[class*="Share"] > *, div[class*="Action"] svg')
        );

        const vistos = new Set();
        for (const nodo of candidatos) {
            const el = nodo.tagName.toLowerCase() === "svg"
                ? (nodo.closest('button, a, [role="button"], div, span') || nodo)
                : nodo;
            if (!el || vistos.has(el)) continue;
            vistos.add(el);

            if (!esVisible(el) || esProhibidoParaRepost(el)) continue;

            const r = el.getBoundingClientRect();
            if (r.width < 20 || r.width > 56 || r.height < 20 || r.height > 56) continue;
            if (Math.abs(r.width - r.height) > 14) continue;

            // Excluye botones con números (Like/Comentar/Guardados tienen contador)
            const txt = normalizar(el.innerText);
            if (/\d/.test(txt)) continue;

            // También excluye si su padre inmediato es un botón con número (caso bookmark amarillo)
            const padreBtn = el.closest("button");
            if (padreBtn && /\d/.test(normalizar(padreBtn.innerText))) continue;

            if (tieneAmarilloEnElemento(el, 16)) {
                return { el, tipo: "circulo-amarillo" };
            }
        }

        return null;
    }

    async function quitarCompartidoEnVideo() {
        const objetivo = buscarBotonCompartidoAmarillo();
        if (!objetivo) return { ok: false };

        const svgAntes = objetivo.el.innerHTML;
        const ariaAntes = infoPropia(objetivo.el);

        objetivo.el.click();
        await esperar(1400, 2100);

        // Si se abrió un menú de confirmación textual, tócalo
        const confirmacion = buscarElementoTextoSeguro("button, span, div, p", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (confirmacion && !esProhibidoParaRepost(confirmacion)) {
            confirmacion.click();
            await esperar(1400, 2000);
            return { ok: true };
        }

        // Verificación real: el chulito del centro desapareció (cambió el SVG o el aria-label)
        if (objetivo.tipo === "texto") return { ok: true };
        if (objetivo.el.innerHTML !== svgAntes) return { ok: true };
        if (infoPropia(objetivo.el) !== ariaAntes) return { ok: true };

        // O apareció un aviso/toast de TikTok confirmando la eliminación
        const toast = buscarElementoTextoSeguro("div, span, p", [
            "elimin", "quitar", "removed", "repost"
        ], 70);
        if (toast) return { ok: true };

        return { ok: false };
    }

    // ========== MODO GUARDADOS: BOTÓN DE MARCADOR (FAVORITOS) ==========
    function buscarBotonGuardadoSeguro() {
        // 1. Por data-e2e o aria-label explícito de favoritos/guardados/bookmark
        const explicitos = Array.from(document.querySelectorAll(
            '[data-e2e*="collect"], [data-e2e*="bookmark"], [data-e2e*="favorit"], ' +
            'button[aria-label*="favorit" i], button[aria-label*="guard" i], ' +
            'button[aria-label*="bookmark" i], button[aria-label*="collect" i], button[aria-label*="save" i]'
        )).filter((el) => {
            if (!esVisible(el)) return false;
            const e2e = normalizar(el.getAttribute("data-e2e"));
            if (e2e.includes("tab") || e2e.includes("item")) return false;
            const btn = el.closest('button, [role="button"]') || el;
            return !esProhibidoParaFavoritos(btn);
        });

        if (explicitos.length > 0) {
            const btn = explicitos[0].closest('button, [role="button"]') || explicitos[0];
            return btn;
        }

        // 2. Respaldo exacto de escritorio: botón justo a la derecha del botón de Comentarios (el 3ro: Like, Comentarios, Guardados)
        const iconoComentarios = document.querySelector(
            '[data-e2e="browse-comment-icon"], [data-e2e="comment-icon"], button[aria-label*="coment" i], button[aria-label*="comment" i]'
        );
        if (iconoComentarios && esVisible(iconoComentarios)) {
            const btnComentarios = iconoComentarios.closest("button") || iconoComentarios;
            const fila = btnComentarios.parentElement;
            if (fila) {
                const botones = Array.from(fila.querySelectorAll("button")).filter((b) => esVisible(b));
                const idx = botones.indexOf(btnComentarios);
                if (idx >= 0 && idx + 1 < botones.length) {
                    const candidato = botones[idx + 1];
                    if (!esProhibidoParaFavoritos(candidato)) {
                        return candidato;
                    }
                }
            }
        }

        return null;
    }

    async function quitarGuardadoEnVideo() {
        const btn = buscarBotonGuardadoSeguro();
        if (!btn) return { ok: false };

        const svgAntes = btn.innerHTML;
        const amarilloAntes = tieneAmarilloEnElemento(btn, 8);
        const pressedAntes = btn.getAttribute("aria-pressed");
        const textoAntes = normalizar(btn.innerText);

        // Si explícitamente dice que NO está guardado (aria-pressed="false" y no está amarillo), no lo tocamos
        if (pressedAntes === "false" && !amarilloAntes) {
            return { ok: false };
        }

        btn.click();
        await esperar(1400, 2100);

        const amarilloDespues = tieneAmarilloEnElemento(btn, 8);
        const pressedDespues = btn.getAttribute("aria-pressed");
        const textoDespues = normalizar(btn.innerText);

        if (amarilloAntes && !amarilloDespues) return { ok: true };
        if (pressedAntes !== pressedDespues) return { ok: true };
        if (btn.innerHTML !== svgAntes) return { ok: true };
        if (textoAntes !== textoDespues) return { ok: true };

        return { ok: false };
    }

    async function ejecutar() {
        const listo = await irAPestanaObjetivo();
        if (!window.__rwRunning) return;

        if (!listo) {
            sendStatus(
                "No veo la pestaña " + (esFavoritos() ? "Guardados/Favoritos" : "Compartidos") +
                ". Abre tu perfil en la pestaña TikTok y vuelve a intentar."
            );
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

            let posts = obtenerPostsEnDOM().filter((a) => !procesados.has(normalizarPostUrl(a.href)));

            if (posts.length === 0) {
                window.scrollBy(0, -750);
                await esperar(1200, 1700);
                posts = obtenerPostsEnDOM().filter((a) => !procesados.has(normalizarPostUrl(a.href)));
            }

            if (posts.length === 0) {
                sendFinished(eliminados);
                break;
            }

            const postMasViejo = posts[posts.length - 1];
            const postUrl = normalizarPostUrl(postMasViejo.href);
            procesados.add(postUrl);

            postMasViejo.scrollIntoView({ behavior: "smooth", block: "center" });
            await esperar(600, 1000);

            sendStatus("Abriendo " + (esFavoritos() ? "guardado" : "compartido") + " más viejo...");
            postMasViejo.click();
            await esperar(2400, 3400);

            if (!window.__rwRunning) break;

            const resultado = esFavoritos()
                ? await quitarGuardadoEnVideo()
                : await quitarCompartidoEnVideo();

            if (resultado.ok) {
                fallosSeguidos = 0;
                eliminados++;
                sendProgress(eliminados);
                sendStatus("Retirado #" + eliminados + " (" + nombreObjetivo() + ", verificado)");
            } else {
                fallosSeguidos++;
                sendStatus("Botón no confirmado (" + fallosSeguidos + "/" + MAX_FALLOS_SEGUIDOS + "). Sin clics extra.");
            }

            const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
            if (btnCerrar && esVisible(btnCerrar)) {
                btnCerrar.click();
            } else {
                window.history.back();
            }

            await esperar(2200, 3600);

            if (fallosSeguidos >= MAX_FALLOS_SEGUIDOS) {
                sendStatus("Detenido por seguridad: no se confirmó el cambio del botón. No se tocó nada indebido.");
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
