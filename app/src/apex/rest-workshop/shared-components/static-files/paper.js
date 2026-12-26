/* One local preference per browser origin. No APEX data or credentials. */
(() => {
  "use strict";
  const key = "apexrest.rest-workshop.grid";
  let enabled = true;
  let button;

  function showGrid(value) {
    enabled = value;
    document.documentElement.classList.toggle("rw-plain", !enabled);
    if (!button) return;
    button.setAttribute("aria-pressed", String(enabled));
    button.title = enabled ? "Hide grid background" : "Show grid background";
  }

  function mount() {
    const host = document.querySelector(".t-Header-navBar--center, .t-Login-containerHeader");
    if (!host || host.querySelector(".rw-paper-toggle")) return;
    button = document.createElement("button");
    button.type = "button";
    button.className = "rw-paper-toggle";
    button.setAttribute("aria-label", "Grid background");
    const label = document.createElement("span");
    label.textContent = "Grid";
    button.append(label);
    button.addEventListener("click", () => {
      showGrid(!enabled);
      try { localStorage.setItem(key, enabled ? "on" : "off"); }
      catch { /* Private or restricted storage. Keep the current page usable. */ }
    });
    showGrid(enabled);
    host.prepend(button);
  }

  try { showGrid(localStorage.getItem(key) !== "off"); }
  catch { showGrid(true); }
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) showGrid(event.newValue !== "off");
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, {once:true});
  else mount();
})();
