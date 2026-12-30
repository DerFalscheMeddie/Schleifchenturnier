// Kleine Helfer für die Oberfläche. Texte laufen immer über textContent, nie über innerHTML.
const { Modal, Toast } = window.bootstrap;

export const $ = (id) => document.getElementById(id);

/** h("div.card", { onclick }, "Text", kind, …) baut ein Element. */
export function h(selector, props = {}, ...children) {
  const [tag, ...classes] = selector.split(".");
  const element = document.createElement(tag);
  if (classes.length) element.className = classes.join(" ");
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith("on")) element.addEventListener(name.slice(2), value);
    else if (name in element && name !== "list") element[name] = value;
    else element.setAttribute(name, value);
  }
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export const icon = (name) => h(`i.bi.bi-${name}`, { ariaHidden: "true" });

export function groupBadge(group) {
  return h(`span.badge.group-badge.group-${group[0].toLowerCase()}`, {}, group);
}

export function toast(message, kind = "danger") {
  const element = h(`div.toast.align-items-center.text-bg-${kind}.border-0`, { role: "alert" },
    h("div.d-flex", {},
      h("div.toast-body.fs-6", {}, message),
      h("button.btn-close.btn-close-white.me-2.m-auto", { type: "button", ariaLabel: "Schließen", "data-bs-dismiss": "toast" })));
  $("toasts").append(element);
  element.addEventListener("hidden.bs.toast", () => element.remove());
  new Toast(element, { delay: 6000 }).show();
}

/** Rückfrage mit Abbrechen/Fortfahren. Liefert true, wenn bestätigt wurde. */
export function confirmDialog(title, text, action = "Fortfahren") {
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  $("confirm-ok").textContent = action;
  const element = $("confirm-modal");
  const modal = Modal.getOrCreateInstance(element);
  return new Promise((resolve) => {
    let confirmed = false;
    const ok = () => { confirmed = true; modal.hide(); };
    $("confirm-ok").addEventListener("click", ok);
    element.addEventListener("hidden.bs.modal", () => {
      $("confirm-ok").removeEventListener("click", ok);
      resolve(confirmed);
    }, { once: true });
    modal.show();
  });
}

export function showView(id) {
  for (const view of document.querySelectorAll("[data-view]")) view.hidden = view.id !== id;
}

/** Führt eine Aktion aus und zeigt Eingabefehler als Hinweis. */
export function attempt(action) {
  try {
    return action();
  } catch (error) {
    toast(error.message);
    return undefined;
  }
}
