/* RepostWiper engine v2
 * Ejecutar únicamente en la pestaña de compartidos de la cuenta propia.
 * TikTok cambia con frecuencia sus selectores: si no se identifica con certeza
 * la acción de quitar compartido, el motor no pulsa controles alternativos.
 */
(function () {
  if (window.__rwRunning) return;
  window.__rwRunning = true;

  let removed = 0;
  const seen = new Set();
  const BATCH_SIZE = 20;

  const status = (m) => window.AndroidBridge?.onStatus?.(m);
  const progress = () => window.AndroidBridge?.onProgress?.(removed);
  const finished = () => {
    window.__rwRunning = false;
    window.AndroidBridge?.onFinished?.(removed);
  };
  window.stopCleaner = () => {
    window.__rwRunning = false;
    status("Detenido por el usuario");
  };

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const jitter = (a, b) => sleep(a + Math.floor(Math.random() * (b - a + 1)));

  function visible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  }

  function findAction(labels) {
    const nodes = [...document.querySelectorAll('button,[role="button"],[role="menuitem"],[data-e2e]')];
    return nodes.find(el => visible(el) &&
      labels.some(label => ((el.innerText || el.getAttribute("aria-label") || "").trim().toLowerCase() === label)));
  }

  function getVideoLinks() {
    const selectors = [
      '[data-e2e="user-repost-item"] a[href*="/video/"]',
      'a[href*="/video/"]'
    ];
    const found = [];
    for (const selector of selectors) {
      for (const a of document.querySelectorAll(selector)) {
        if (a.href && !found.some(x => x.href === a.href)) found.push(a);
      }
      if (found.length) break;
    }
    return found;
  }

  async function loadOlderItems() {
    let stable = 0, previous = 0;
    while (window.__rwRunning && stable < 4) {
      const n = getVideoLinks().length;
      status("Cargando compartidos… " + n + " visibles");
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
      await jitter(1500, 2200);
      const now = getVideoLinks().length;
      stable = now > previous ? 0 : stable + 1;
      previous = now;
    }
  }

  async function run() {
    const current = location.href;
    if (!current.includes("tiktok.com")) {
      status("Abre TikTok antes de iniciar.");
      finished();
      return;
    }

    status("Buscando la sección de compartidos…");
    const repostTab = [...document.querySelectorAll('a,button,[role="tab"],span,div')]
      .find(el => visible(el) && /^(reposts|compartidos)$/i.test((el.innerText || "").trim()));
    if (repostTab) {
      repostTab.click();
      await jitter(1800, 2600);
    }

    if (!/repost|share|compartid/i.test(location.href) &&
        !document.querySelector('[data-e2e="user-repost-item"]')) {
      status("No se detectó la sección Compartidos. Ábrela manualmente y vuelve a iniciar.");
      finished();
      return;
    }

    await loadOlderItems();
    if (!window.__rwRunning) return;

    while (window.__rwRunning) {
      const links = getVideoLinks().filter(a => !seen.has(a.href));
      if (!links.length) {
        status("No se encontraron más compartidos cargados.");
        finished();
        return;
      }

      // En la cuadrícula habitual de TikTok los elementos se presentan recientes primero.
      // Se recorre el último elemento visible; el orden exacto depende de la interfaz.
      const candidate = links[links.length - 1];
      seen.add(candidate.href);
      status("Revisando un compartido…");
      candidate.scrollIntoView({ behavior: "smooth", block: "center" });
      await jitter(500, 850);
      candidate.click();
      await jitter(1600, 2300);
      if (!window.__rwRunning) break;

      let remove = findAction([
        "eliminar publicación compartida", "quitar compartido", "remove repost", "remove repost from profile"
      ]);
      if (!remove) {
        const share = document.querySelector('[data-e2e="browse-share"],[data-e2e="share-btn"]');
        if (share && visible(share)) {
          share.click();
          await jitter(700, 1100);
          remove = findAction([
            "eliminar publicación compartida", "quitar compartido", "remove repost", "remove repost from profile"
          ]);
        }
      }

      if (remove && window.__rwRunning) {
        remove.click();
        await jitter(900, 1400);
        // Si aparece una confirmación explícita, se acepta únicamente la opción de quitar repost.
        const confirm = findAction(["quitar", "remove", "eliminar"]);
        if (confirm) {
          confirm.click();
          await jitter(900, 1400);
        }
        removed++;
        progress();
        status("Compartido retirado #" + removed);
      } else {
        status("No se identificó con seguridad el botón para quitar. Se omite este elemento.");
      }

      const close = document.querySelector('[data-e2e="browse-close"]');
      if (close && visible(close)) close.click();
      else history.back();
      await jitter(1300, 2100);

      if (removed > 0 && removed % BATCH_SIZE === 0 && window.__rwRunning) {
        status("Pausa de seguridad de 12 segundos…");
        await sleep(12000);
      }
    }
    status("Proceso detenido.");
  }

  run().catch(err => {
    status("El motor se detuvo por un error: " + (err?.message || "desconocido"));
    window.__rwRunning = false;
  });
})();
