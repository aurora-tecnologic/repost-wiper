(function () {
    if (window.__rwRunning) return;
    window.__rwRunning = true;

    let eliminados = 0;
    const LIMITE_LOTE = 25;

    const sendStatus = (msg) => {
        if (window.AndroidBridge) window.AndroidBridge.onStatus(msg);
    };
    const sendProgress = (count) => {
        if (window.AndroidBridge) window.AndroidBridge.onProgress(count);
    };
    const sendFinished = (total) => {
        window.__rwRunning = false;
        if (window.AndroidBridge) window.AndroidBridge.onFinished(total);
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
        return els.find((el) =>
            textos.some((t) => el.innerText && el.innerText.toLowerCase().includes(t.toLowerCase()))
        );
    };

    async function ejecutar() {
        sendStatus("Buscando pestaña Compartidos...");

        const tabReposts =
            document.querySelector('[data-e2e="repost-tab"]') ||
            buscarPorTexto("p, span, div", ["Compartidos", "Reposts"]);

        if (tabReposts) {
            tabReposts.click();
            await esperar(2200, 3200);
        }

        let intentosVacios = 0;

        while (window.__rwRunning) {
            const primerVideo =
                document.querySelector('[data-e2e="user-repost-item"] a') ||
                document.querySelector('div[class*="DivItemContainer"] a');

            if (!primerVideo) {
                intentosVacios++;
                if (intentosVacios >= 2) {
                    sendFinished(eliminados);
                    break;
                }
                window.scrollBy(0, 500);
                await esperar(2000, 3000);
                continue;
            }

            intentosVacios = 0;
            sendStatus("Abriendo video...");
            primerVideo.click();
            await esperar(2000, 3000);

            if (!window.__rwRunning) break;

            let btnQuitar = buscarPorTexto("button, span, div, p", [
                "Eliminar publicación compartida",
                "Quitar compartido",
                "Remove repost",
            ]);

            if (!btnQuitar) {
                const btnCompartir =
                    document.querySelector('[data-e2e="browse-share"]') ||
                    document.querySelector('[data-e2e="share-btn"]');

                if (btnCompartir) {
                    btnCompartir.click();
                    await esperar(1200, 1800);
                    btnQuitar = buscarPorTexto("button, span, div, p", [
                        "Eliminar publicación compartida",
                        "Quitar compartido",
                        "Remove repost",
                    ]);
                }
            }

            if (btnQuitar) {
                btnQuitar.click();
                eliminados++;
                sendProgress(eliminados);
                sendStatus("Eliminado #" + eliminados);
                await esperar(1200, 1800);
            }

            const btnCerrar = document.querySelector('[data-e2e="browse-close"]');
            if (btnCerrar) {
                btnCerrar.click();
            } else {
                window.history.back();
            }

            await esperar(2200, 4000);

            if (eliminados > 0 && eliminados % LIMITE_LOTE === 0 && window.__rwRunning) {
                sendStatus("Pausa preventiva (15s)...");
                await esperar(15000, 18000);
            }
        }
    }

    ejecutar();
})();
