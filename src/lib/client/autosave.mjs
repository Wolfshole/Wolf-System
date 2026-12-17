// Gemeinsames Auto-Save-Verhalten für Dashboard-Formulare.
// Speichert Änderungen gebündelt (debounced) über fetch, ohne die Seite neu zu laden.

const DEFAULT_DELAY = 700;

async function defaultSave(form) {
  const action = form.getAttribute("action") || window.location.pathname;
  const method = (form.getAttribute("method") || "post").toUpperCase();
  const response = await fetch(action, {
    method,
    body: new FormData(form),
    headers: {
      Accept: "application/json",
      "X-Wolf-Autosave": "true",
    },
  });
  if (!response.ok) {
    const details = await response.text();
    throw new Error(details || `HTTP ${response.status}`);
  }
}

/**
 * Aktiviert automatisches Speichern für ein Formular.
 *
 * @param {HTMLFormElement} form
 * @param {object} [options]
 * @param {number} [options.delay] Verzögerung in ms (Standard 700).
 * @param {HTMLElement|null} [options.status] Status-Element (Standard: [data-autosave-status]).
 * @param {() => boolean} [options.shouldSave] Prüft, ob gespeichert werden darf.
 * @param {() => Promise<void>} [options.save] Eigene Speicherfunktion. Ohne Angabe wird das
 *   Formular per fetch an `action` gesendet (mit X-Wolf-Autosave-Header).
 * @param {(result: boolean) => void} [options.onSaved] Callback nach dem Speichern.
 */
export function enableAutoSave(form, options = {}) {
  if (!form || form.__autosave) return form?.__autosave;
  const delay = options.delay ?? DEFAULT_DELAY;
  const status = options.status ?? form.querySelector("[data-autosave-status]");
  const shouldSave = options.shouldSave ?? (() => form.checkValidity());
  const customSave = options.save;

  let timer;
  let pendingSave = false;
  let savePromise;

  const setStatus = (state) => {
    if (!status) return;
    status.dataset.state = state;
    status.textContent = status.dataset[state] || "";
  };

  const run = async () => {
    if (savePromise) {
      pendingSave = true;
      return savePromise;
    }

    savePromise = (async () => {
      await Promise.resolve();
      try {
        do {
          pendingSave = false;
          if (!shouldSave()) {
            setStatus("incomplete");
            return false;
          }
          setStatus("saving");
          if (customSave) await customSave();
          else await defaultSave(form);
        } while (pendingSave);

        setStatus("saved");
        document.dispatchEvent(new CustomEvent("wolf:saved"));
        options.onSaved?.(true);
        return true;
      } catch (error) {
        console.error("[Autosave] Speichern fehlgeschlagen:", error);
        setStatus("failed");
        options.onSaved?.(false);
        return false;
      } finally {
        savePromise = undefined;
      }
    })();

    return savePromise;
  };

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void run(), delay);
  };

  form.addEventListener("input", schedule);
  form.addEventListener("change", schedule);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    window.clearTimeout(timer);
    void run();
  });

  const controller = { save: run, schedule, setStatus };
  form.__autosave = controller;
  return controller;
}

/** Aktiviert Auto-Save für alle Formulare mit [data-autosave] im Dokument. */
export function initAutoSave(scope = document) {
  scope.querySelectorAll("form[data-autosave]").forEach((form) => enableAutoSave(form));
}
