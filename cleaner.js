(function () {
    if (window.__rwRunning) return;
    window.__rwRunning = true;

    const mode = window.__rwMode || "clean";
    const maxQuota = typeof window.__rwMaxQuota === "number" ? window.__rwMaxQuota : 250;

    let eliminados = 0;
    const LIMITE_LOTE = 25;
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

    const buscarPorTexto = (selector, textos) => {
        const els = Array.from(document.querySelectorAll(selector));
        return els.find((el) => {
            if (!el.innerText) return false;
            const txt = el.innerText.trim().toLowerCase();
            return textos.some((t) => txt === t.toLowerCase() || txt.includes(t.toLowerCase()));
        });
    };

    const cerrarVideoSiAbierto = async () => {
        const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
        if (btnCerrar) {
            btnCerrar.click();
            await esperar(1200, 1800);
        }
    };

    const obtenerVideos = () => {
        let links = Array.from(document.querySelectorAll('[data-e2e="user-repost-item"] a'));
        if (links.length === 0) {
            links = Array.from(document.querySelectorAll('div[class*="DivItemContainer"] a'));
        }
        const vistos = new Set();
        return links.filter((a) => {
            if (!a.href || !a.href.includes("/video/")) return false;
            if (vistos.has(a.href)) return false;
            vistos.add(a.href);
            return true;
        });
    };

    async function irACompartidos() {
        await cerrarVideoSiAbierto();

        let tabReposts =
            document.querySelector('[data-e2e="repost-tab"]') ||
            buscarPorTexto("p, span, div, button", ["Compartidos", "Reposts"]);

        // Si no está en el perfil, intenta navegar automáticamente al perfil
        if (!tabReposts) {
            sendStatus("Navegando automáticamente a tu perfil...");
            const btnPerfil =
                document.querySelector('[data-e2e="nav-profile"]') ||
                document.querySelector('a[data-e2e="nav-profile"]') ||
                buscarPorTexto("a, button, span", ["Perfil", "Profile"]);

            if (btnPerfil) {
                btnPerfil.click();
                await esperar(2600, 3600);
            }
        }

        if (!window.__rwRunning) return false;

        tabReposts =
            document.querySelector('[data-e2e="repost-tab"]') ||
            buscarPorTexto("p, span, div, button", ["Compartidos", "Reposts"]);

        if (tabReposts) {
            sendStatus("Abriendo pestaña Compartidos...");
            tabReposts.click();
            await esperar(2200, 3200);
            return true;
        }

        return obtenerVideos().length > 0;
    }

    async function bajarHastaElMasViejo() {
        let cantidadAnterior = 0;
        let intentosSinNuevos = 0;

        while (window.__rwRunning && intentosSinNuevos < 3) {
            const actual = obtenerVideos().length;
            sendDetected(actual);
            sendStatus(
                mode === "scan"
                    ? "Contando compartidos (" + actual + " encontrados)..."
                    : "Bajando al más viejo (" + actual + " cargados)..."
            );

            const scrollHeight = Math.max(
                document.body ? document.body.scrollHeight : 0,
                document.documentElement ? document.documentElement.scrollHeight : 0
            );
            window.scrollTo(0, scrollHeight);
            await esperar(1800, 2600);

            const nuevaCantidad = obtenerVideos().length;
            if (nuevaCantidad > cantidadAnterior) {
                cantidadAnterior = nuevaCantidad;
                intentosSinNuevos = 0;
            } else {
                intentosSinNuevos++;
            }
        }

        const totalFinal = obtenerVideos().length;
        sendDetected(totalFinal);
        return totalFinal;
    }

    function buscarBotonQuitarCompartido() {
        // 1. Por texto directo en español o inglés
        const porTexto = buscarPorTexto("button, span, div, p", [
            "Eliminar publicación compartida",
            "Quitar compartido",
            "Remove repost",
            "Undo repost"
        ]);
        if (porTexto) return porTexto;

        // 2. Por atributos conocidos de TikTok Web escritorio
        const porSelector =
            document.querySelector('[data-e2e="browse-repost"]') ||
            document.querySelector('[data-e2e="repost-btn"]') ||
            document.querySelector('button[aria-label*="repost" i]') ||
            document.querySelector('button[aria-label*="compartid" i]');
        if (porSelector) return porSelector;

        // 3. Botón circular amarillo de compartido en el panel derecho de escritorio
        const textoCompartido = buscarPorTexto("span, p, div", ["Lo compartiste", "You reposted"]);
        if (textoCompartido) {
            const candidatos = Array.from(document.querySelectorAll("button, a, div[role='button']"));
            const btnAmarillo = candidatos.find((el) => {
                const html = (el.innerHTML || "").toLowerCase();
                return (
                    html.includes("face15") ||
                    html.includes("f9c846") ||
                    html.includes("ffce00") ||
                    html.includes("f5c518")
                );
            });
            if (btnAmarillo) return btnAmarillo;
        }

        return null;
    }

    async function ejecutar() {
        const listo = await irACompartidos();
        if (!window.__rwRunning) return;

        if (!listo) {
            sendStatus("No se vio la pestaña Compartidos. Abre tu perfil en la pestaña TikTok.");
            if (mode === "scan") sendScanFinished(0);
            else sendFinished(0);
            return;
        }

        const totalDetectados = await bajarHastaElMasViejo();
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

            const videos = obtenerVideos().filter((a) => !procesados.has(a.href));
            if (videos.length === 0) {
                sendFinished(eliminados);
                break;
            }

            const videoMasViejo = videos[videos.length - 1];
            procesados.add(videoMasViejo.href);

            videoMasViejo.scrollIntoView({ behavior: "smooth", block: "center" });
            await esperar(600, 1000);

            sendStatus("Abriendo video más viejo...");
            videoMasViejo.click();
            await esperar(2200, 3200);

            if (!window.__rwRunning) break;

            let btnQuitar = buscarBotonQuitarCompartido();

            if (!btnQuitar) {
                const btnCompartir =
                    document.querySelector('[data-e2e="browse-share"]') ||
                    document.querySelector('[data-e2e="share-btn"]');

                if (btnCompartir) {
                    btnCompartir.click();
                    await esperar(1200, 1800);
                    btnQuitar = buscarBotonQuitarCompartido();
                }
            }

            if (btnQuitar) {
                btnQuitar.click();
                eliminados++;
                sendProgress(eliminados);
                sendStatus("Eliminado #" + eliminados + " (más viejo)");
                await esperar(1200, 1800);
            } else {
                sendStatus("No se halló el botón de quitar en este video, pasando al siguiente...");
                await esperar(900, 1400);
            }

            const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
            if (btnCerrar) {
                btnCerrar.click();
            } else {
                window.history.back();
            }

            await esperar(2200, 3800);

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
