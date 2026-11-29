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
                return r >= 195 && g >= 145 && b <= 115;
            }
        }
        const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
        if (!m) return false;
        const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
        const a = m[4] !== undefined ? Number(m[4]) : 1;
        return a > 0.45 && r >= 195 && g >= 145 && b <= 115;
    };

    const HEX_AMARILLO_RE = /#(face15|f9c8[0-9a-f]{2}|ffce[0-9a-f]{2}|ffd0[0-9a-f]{2}|f5c5[0-9a-f]{2}|facc[0-9a-f]{2}|fec[0-9a-f]{3}|fbd[0-9a-f]{3}|ffb[0-9a-f]{3}|eab3[0-9a-f]{2})/i;

    const tieneAmarillo = (el) => {
        if (!el) return false;
        const stEl = window.getComputedStyle(el);
        if (esColorAmarillo(stEl.backgroundColor) || esColorAmarillo(stEl.color) || esColorAmarillo(stEl.fill)) {
            return true;
        }
        if (HEX_AMARILLO_RE.test(el.outerHTML || "")) return true;
        const nodos = el.querySelectorAll("svg, circle, rect, path, polygon, g, stop, span, div");
        for (const n of nodos) {
            const fillAttr = n.getAttribute ? (n.getAttribute("fill") || "") : "";
            const strokeAttr = n.getAttribute ? (n.getAttribute("stroke") || "") : "";
            const stopAttr = n.getAttribute ? (n.getAttribute("stop-color") || "") : "";
            if (esColorAmarillo(fillAttr) || esColorAmarillo(strokeAttr) || esColorAmarillo(stopAttr)) {
                return true;
            }
            const st = window.getComputedStyle(n);
            if (esColorAmarillo(st.backgroundColor) || esColorAmarillo(st.fill) || esColorAmarillo(st.stroke)) {
                return true;
            }
        }
        return false;
    };

    const obtenerFirmaSvg = (el) => {
        if (!el) return "";
        const svgs = el.tagName.toLowerCase() === "svg" ? [el] : Array.from(el.querySelectorAll("svg"));
        if (svgs.length > 0) return svgs.map((s) => s.innerHTML.replace(/\s+/g, "")).join("|");
        return (el.innerHTML || "").replace(/\s+/g, "");
    };

    const obtenerObjetivoClicable = (nodo) => {
        let actual = nodo;
        let mejor = nodo;
        for (let i = 0; i < 4 && actual && actual.parentElement; i++) {
            const p = actual.parentElement;
            const r = p.getBoundingClientRect();
            if (r.width > 64 || r.height > 64) break;
            const tag = p.tagName.toLowerCase();
            if (tag === "button" || tag === "a" || p.getAttribute("role") === "button" || p.onclick) {
                mejor = p;
                break;
            }
            if (r.width >= 20 && r.height >= 20) mejor = p;
            actual = p;
        }
        return mejor;
    };

    const infoNodoPequeno = (el) => {
        if (!el) return "";
        const partes = [];
        let cur = el;
        for (let i = 0; i < 3 && cur; i++) {
            const r = cur.getBoundingClientRect ? cur.getBoundingClientRect() : null;
            if (r && (r.width > 95 || r.height > 70)) break;
            partes.push(
                cur.getAttribute ? (cur.getAttribute("href") || "") : "",
                cur.getAttribute ? (cur.getAttribute("data-e2e") || "") : "",
                cur.getAttribute ? (cur.getAttribute("aria-label") || "") : "",
                cur.getAttribute ? (cur.getAttribute("title") || "") : "",
                (cur.innerText || "").slice(0, 40)
            );
            cur = cur.parentElement;
        }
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

    const esProhibidoRepost = (el) => {
        const info = infoNodoPequeno(el);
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

    const esProhibidoFavorito = (el) => {
        const info = infoNodoPequeno(el);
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

    const tieneInsigniaCompartido = () => {
        return !!buscarElementoTextoSeguro("span, p, div", [
            "lo compartiste", "you reposted", "reposted by you", "compartido por ti"
        ], 40);
    };

    const obtenerAnclaCopiarEnlace = () => {
        const btn =
            document.querySelector('[data-e2e="browse-copy"]') ||
            buscarElementoTextoSeguro("button, span, div", ["copiar enlace", "copy link"], 25);
        return btn && esVisible(btn) ? btn.getBoundingClientRect() : null;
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

    // ========== CIERRE VERIFICADO DEL MODAL DE VIDEO ==========
    const buscarBotonCerrarModal = () => {
        const porSel = document.querySelector(
            '[data-e2e="browse-close"], button[aria-label="Close" i], button[aria-label="Cerrar" i], button[aria-label*="close" i], button[aria-label*="cerrar" i]'
        );
        if (porSel && esVisible(porSel)) return porSel;

        // Botón circular X en la esquina superior izquierda del visor de TikTok escritorio
        const candidatos = Array.from(document.querySelectorAll('button, div[role="button"], span[role="button"]'));
        for (const el of candidatos) {
            if (!esVisible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.top >= 0 && r.top <= 120 && r.left >= 0 && r.left <= 120 && r.width >= 22 && r.width <= 64 && r.height >= 22 && r.height <= 64) {
                if (el.querySelector("svg") && !normalizar(el.innerText)) {
                    return el;
                }
            }
        }
        return null;
    };

    const estaModalAbierto = () => {
        if (obtenerAnclaCopiarEnlace()) return true;
        if (document.querySelector('[data-e2e="browse-close"]')) return true;
        if (location.href.includes("/video/") || location.href.includes("/photo/")) return true;
        return false;
    };

    const esperarModalAbierto = async (maxMs = 5500) => {
        const inicio = Date.now();
        while (window.__rwRunning && Date.now() - inicio < maxMs) {
            if (estaModalAbierto() && (obtenerAnclaCopiarEnlace() || document.querySelector('[data-e2e="browse-comment-icon"]'))) {
                return true;
            }
            await esperar(350, 450);
        }
        return estaModalAbierto();
    };

    const dispararEscape = () => {
        ["keydown", "keyup"].forEach((tipo) => {
            const ev = new KeyboardEvent(tipo, { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true });
            document.dispatchEvent(ev);
            window.dispatchEvent(ev);
        });
    };

    const cerrarVideoSiAbierto = async () => {
        if (!estaModalAbierto()) return true;

        // 1. Clic directo al botón X
        const btnCerrar = buscarBotonCerrarModal();
        if (btnCerrar) {
            btnCerrar.click();
            await esperar(1000, 1500);
        }

        // 2. Si sigue abierto, tecla Escape
        if (estaModalAbierto()) {
            dispararEscape();
            await esperar(900, 1300);
        }

        // 3. Si sigue abierto, MouseEvent completo al botón X
        if (estaModalAbierto()) {
            const btnCerrar2 = buscarBotonCerrarModal();
            if (btnCerrar2) {
                ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((t) => {
                    btnCerrar2.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
                });
                await esperar(1000, 1400);
            }
        }

        // 4. Último recurso: history.back solo si la URL cambió a /video/ o /photo/
        if (estaModalAbierto() && (location.href.includes("/video/") || location.href.includes("/photo/"))) {
            window.history.back();
            await esperar(1800, 2400);
        }

        return !estaModalAbierto();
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
            await esperar(2400, 3200);

            if (esFavoritos()) {
                const subTab = buscarElementoTextoSeguro("button, span, div, p", ["vídeos", "videos", "publicaciones"], 18);
                if (subTab && subTab !== tab && subTab.getBoundingClientRect().top > tab.getBoundingClientRect().top) {
                    subTab.click();
                    await esperar(1400, 2000);
                }
            }
            return true;
        }
        return estaEnTabObjetivo();
    }

    const hacerScrollAbajo = (ultimoPost) => {
        if (ultimoPost) {
            try { ultimoPost.scrollIntoView({ behavior: "auto", block: "end" }); } catch (_) {}
            let cont = ultimoPost.parentElement;
            for (let i = 0; i < 8 && cont; i++) {
                if (cont.scrollHeight > cont.clientHeight + 80) cont.scrollTop = cont.scrollHeight;
                cont = cont.parentElement;
            }
        }
        window.scrollBy(0, 1000);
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
            await esperar(1800, 2500);

            if (sinNuevos === 2 || sinNuevos === 4) {
                window.scrollBy(0, -350);
                await esperar(450, 700);
                hacerScrollAbajo(null);
                await esperar(1700, 2200);
            }

            const despuesDom = obtenerPostsEnDOM();
            for (const a of despuesDom) {
                const u = normalizarPostUrl(a.href);
                if (u) acumulados.add(u);
            }

            if (acumulados.size > antes) sinNuevos = 0;
            else sinNuevos++;
        }

        sendDetected(acumulados.size);
        return acumulados.size;
    }

    function buscarBotonCompartidoAmarillo() {
        const porTexto = buscarElementoTextoSeguro("button, span, div, p, a", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (porTexto && !esProhibidoRepost(porTexto)) {
            return { el: obtenerObjetivoClicable(porTexto), tipo: "texto" };
        }

        const explicitos = Array.from(document.querySelectorAll(
            '[data-e2e*="repost"], [aria-label*="repost" i], [aria-label*="compartid" i]'
        )).filter((el) => {
            if (!esVisible(el)) return false;
            const e2e = normalizar(el.getAttribute("data-e2e"));
            if (e2e.includes("tab") || e2e.includes("item")) return false;
            const targetEl = obtenerObjetivoClicable(el);
            const r = targetEl.getBoundingClientRect();
            if (r.width > 90 || r.height > 70) return false;
            return !esProhibidoRepost(targetEl);
        });
        if (explicitos.length > 0) {
            return { el: obtenerObjetivoClicable(explicitos[0]), tipo: "attr" };
        }

        const anclaCopy = obtenerAnclaCopiarEnlace();
        const todosSvgs = Array.from(document.querySelectorAll("svg"));
        const candidatos = [];
        const vistos = new Set();

        for (const svg of todosSvgs) {
            if (!esVisible(svg)) continue;
            const sr = svg.getBoundingClientRect();
            if (sr.width < 16 || sr.width > 52 || sr.height < 16 || sr.height > 52) continue;

            const clickEl = obtenerObjetivoClicable(svg);
            if (vistos.has(clickEl)) continue;
            vistos.add(clickEl);

            const r = clickEl.getBoundingClientRect();
            if (r.width < 18 || r.width > 60 || r.height < 18 || r.height > 60) continue;

            const txtPropio = normalizar(clickEl.innerText);
            if (/\d/.test(txtPropio)) continue;
            const btnPadre = clickEl.closest("button");
            if (btnPadre && /\d/.test(normalizar(btnPadre.innerText))) continue;

            if (esProhibidoRepost(clickEl)) continue;
            if (!tieneAmarillo(clickEl)) continue;

            let prioridad = 1;
            if (anclaCopy) {
                const dy = anclaCopy.top - r.bottom;
                if (dy >= -15 && dy <= 130) prioridad = 10;
            }
            candidatos.push({ el: clickEl, prioridad, x: r.left });
        }

        if (candidatos.length > 0) {
            candidatos.sort((a, b) => (b.prioridad - a.prioridad) || (b.x - a.x));
            return { el: candidatos[0].el, tipo: "svg-amarillo" };
        }
        return null;
    }

    function dispararClicUnico(el) {
        try { el.scrollIntoView({ behavior: "auto", block: "center" }); } catch (_) {}
        try { el.focus(); } catch (_) {}
        el.click();
    }

    function dispararMouseEventRespaldo(el) {
        const nodo = el.querySelector("svg") || el;
        ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((tipo) => {
            nodo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, view: window }));
        });
    }

    const huboToastEliminacion = () => {
        return !!buscarElementoTextoSeguro("div, span, p", [
            "eliminado", "se eliminó", "se elimino", "quitado", "removed", "repost removed", "compartida eliminada"
        ], 75);
    };

    async function quitarCompartidoEnVideo() {
        const objetivo = buscarBotonCompartidoAmarillo();
        if (!objetivo) {
            const copyOk = obtenerAnclaCopiarEnlace() ? 1 : 0;
            return { ok: false, debug: "sin botón (copy=" + copyOk + ")" };
        }

        const svgAntes = obtenerFirmaSvg(objetivo.el);
        const insigniaAntes = tieneInsigniaCompartido();
        const tag = objetivo.el.tagName;

        dispararClicUnico(objetivo.el);
        await esperar(1500, 2100);

        const confirmacion = buscarElementoTextoSeguro("button, span, div, p", [
            "eliminar publicación compartida",
            "eliminar publicacion compartida",
            "quitar compartido",
            "remove repost",
            "undo repost"
        ], 45);
        if (confirmacion && !esProhibidoRepost(confirmacion)) {
            dispararClicUnico(confirmacion);
            await esperar(1400, 1900);
            return { ok: true };
        }

        const verificarCambio = () => {
            if (objetivo.tipo === "texto") return true;
            if (insigniaAntes && !tieneInsigniaCompartido()) return true;
            if (huboToastEliminacion()) return true;
            const actual = buscarBotonCompartidoAmarillo();
            if (!actual) return true;
            return obtenerFirmaSvg(actual.el) !== svgAntes;
        };

        if (verificarCambio()) return { ok: true };

        const rebuscado = buscarBotonCompartidoAmarillo();
        if (rebuscado) {
            dispararMouseEventRespaldo(rebuscado.el);
            await esperar(1500, 2000);
            if (verificarCambio()) return { ok: true };
        }

        return { ok: false, debug: "clic sin cambio (" + objetivo.tipo + "/" + tag + ")" };
    }

    function buscarBotonGuardadoSeguro() {
        const explicitos = Array.from(document.querySelectorAll(
            '[data-e2e*="collect"], [data-e2e*="bookmark"], [data-e2e*="favorit"], ' +
            'button[aria-label*="favorit" i], button[aria-label*="guard" i], ' +
            'button[aria-label*="bookmark" i], button[aria-label*="collect" i], button[aria-label*="save" i]'
        )).filter((el) => {
            if (!esVisible(el)) return false;
            const e2e = normalizar(el.getAttribute("data-e2e"));
            if (e2e.includes("tab") || e2e.includes("item")) return false;
            const btn = el.closest('button, [role="button"]') || el;
            return !esProhibidoFavorito(btn);
        });

        if (explicitos.length > 0) {
            return explicitos[0].closest('button, [role="button"]') || explicitos[0];
        }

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
                    if (!esProhibidoFavorito(candidato)) return candidato;
                }
            }
        }
        return null;
    }

    async function quitarGuardadoEnVideo() {
        const btn = buscarBotonGuardadoSeguro();
        if (!btn) return { ok: false, debug: "sin botón guardado" };

        const amarilloAntes = tieneAmarillo(btn);
        const pressedAntes = btn.getAttribute("aria-pressed");
        const svgAntes = obtenerFirmaSvg(btn);
        const textoAntes = normalizar(btn.innerText);

        if (!amarilloAntes && pressedAntes !== "true") {
            return { ok: false, debug: "ya no estaba guardado" };
        }

        dispararClicUnico(btn);
        await esperar(1500, 2100);

        const btnDespues = buscarBotonGuardadoSeguro();
        if (!btnDespues) return { ok: true };

        const amarilloDespues = tieneAmarillo(btnDespues);
        const pressedDespues = btnDespues.getAttribute("aria-pressed");
        const svgDespues = obtenerFirmaSvg(btnDespues);
        const textoDespues = normalizar(btnDespues.innerText);

        if ((amarilloAntes && !amarilloDespues) || pressedAntes !== pressedDespues || svgDespues !== svgAntes || textoAntes !== textoDespues) {
            return { ok: true };
        }
        return { ok: false, debug: "guardado sin cambio" };
    }

    async function ejecutar() {
        const listo = await irAPestanaObjetivo();
        if (!window.__rwRunning) return;

        if (!listo) {
            sendStatus("No veo la pestaña " + nombreObjetivo() + ". Abre tu perfil en la pestaña TikTok.");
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

            // Asegura que no quedó el video anterior abierto ni nos sacó de la pestaña
            if (estaModalAbierto()) {
                await cerrarVideoSiAbierto();
                await esperar(900, 1300);
            }

            if (!estaEnTabObjetivo()) {
                const recuperado = await irAPestanaObjetivo();
                if (!recuperado || !window.__rwRunning) {
                    sendStatus("Detenido: TikTok cerró la pestaña " + nombreObjetivo() + ".");
                    sendFinished(eliminados);
                    break;
                }
                await escanearHastaElMasViejo();
                if (!window.__rwRunning) break;
            }

            let posts = obtenerPostsEnDOM().filter((a) => !procesados.has(normalizarPostUrl(a.href)));
            if (posts.length === 0) {
                window.scrollBy(0, -800);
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

            sendStatus("Abriendo " + (esFavoritos() ? "guardado" : "compartido") + " #" + (eliminados + 1) + "...");
            postMasViejo.click();

            let abierto = await esperarModalAbierto(4000);
            if (!abierto && window.__rwRunning) {
                const contenedor = postMasViejo.closest('[data-e2e*="item"], div') || postMasViejo;
                contenedor.click();
                abierto = await esperarModalAbierto(3500);
            }

            if (!window.__rwRunning) break;

            let resultado;
            if (!abierto) {
                resultado = { ok: false, debug: "no abrió el video" };
            } else {
                await esperar(800, 1200);
                resultado = esFavoritos()
                    ? await quitarGuardadoEnVideo()
                    : await quitarCompartidoEnVideo();
            }

            if (resultado.ok) {
                fallosSeguidos = 0;
                eliminados++;
                sendProgress(eliminados);
                sendStatus("Retirado #" + eliminados + " (" + nombreObjetivo() + ", verificado)");
            } else {
                fallosSeguidos++;
                sendStatus("Fallo " + fallosSeguidos + "/" + MAX_FALLOS_SEGUIDOS + ": " + (resultado.debug || "sin confirmar"));
            }

            const cerrado = await cerrarVideoSiAbierto();
            await esperar(1600, 2600);

            if (!cerrado) {
                sendStatus("Detenido: no se pudo cerrar el video anterior para pasar al siguiente.");
                sendFinished(eliminados);
                break;
            }

            if (fallosSeguidos >= MAX_FALLOS_SEGUIDOS) {
                sendStatus("Detenido (" + (resultado.debug || "revisar") + "). Ningún botón indebido tocado.");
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
