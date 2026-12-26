import {byId, el, group, bar, button, note, copyButton, setStatus} from "./ui.mjs";

export function icon(name) {
  const glyph = el("span","fa fa-" + name);
  glyph.setAttribute("aria-hidden","true");
  return glyph;
}

export function action(text, name, fn, cls = "") {
  const btn = button(text, fn, "rw-access-btn " + cls);
  btn.prepend(icon(name));
  return btn;
}

export function empty(title, hint, symbol) {
  return group("rw-blank", icon(symbol), el("strong","",title), note(hint));
}

export function numeric(label, value, placeholder = "ORDS default") {
  const box = el("input","rw-input");
  box.type = "number";
  box.setAttribute("aria-label",label);
  box.autocomplete = "off";
  box.min = "1";
  box.max = "2147483647";
  box.step = "1";
  box.placeholder = placeholder;
  box.value = value ?? "";
  return box;
}

function sheet(title, message) {
  const box = el("dialog","rw-access-dialog rw-panel rw-pad");
  const heading = el("h2","",title);
  heading.id = "rw-dialog-heading";
  box.setAttribute("aria-labelledby",heading.id);
  const body = el("p","",message);
  body.id = "rw-dialog-message";
  box.setAttribute("aria-describedby",body.id);
  box.append(heading,body);
  byId("rw-access").append(box);
  const dismiss = () => box.close();
  window.addEventListener("pagehide", dismiss, {once:true});
  box.addEventListener("close", () => {
    window.removeEventListener("pagehide",dismiss);
    box.replaceChildren();
    box.remove();
  }, {once:true});
  return box;
}

export function confirmChange(title, message, label) {
  const box = sheet(title, message);
  const cancel = button("Cancel", () => box.close());
  const accept = button(label, () => box.close("accept"), "rw-primary");
  box.append(bar(cancel,accept));
  return new Promise(resolve => {
    box.addEventListener("close",() => resolve(box.returnValue === "accept"), {once:true});
    box.showModal();
    cancel.focus();
  });
}

// Keep the value out of APEX items, navigation, form submission and browser storage.
export function showOnce(title, message, value, copyLabel) {
  const box = sheet(title,message);
  let privateValue = value;
  const content = el("code","rw-private-value");
  const toggle = button("Show",() => {
    if (content.hidden) {
      content.hidden = false;
      content.textContent = privateValue;
      toggle.textContent = "Hide";
    } else {
      content.hidden = true;
      content.textContent = "";
      toggle.textContent = "Show";
    }
  });
  content.hidden = true;
  const copy = copyButton(copyLabel, () => privateValue);
  copy.classList.add("rw-primary");
  const clear = () => {
    privateValue = "";
    content.textContent = "";
  };
  box.append(content,bar(copy,toggle,button("Done",() => box.close())),
    note("Save it securely now. Closing this window removes the value from view."));
  box.classList.add("rw-once");
  window.addEventListener("pagehide", clear, {once:true});
  box.addEventListener("close",() => {
    clear();
    window.removeEventListener("pagehide",clear);
  }, {once:true});
  box.showModal();
  copy.focus();
}

export function workspace(readName, render) {
  const host = byId("rw-access-content");
  const tools = byId("rw-access-tools");
  const status = byId("rw-access-status");
  const context = byId("rw-access-context");
  let key, busy = false, dirty = false, dispose;
  const setDirty = value => { dirty = value; };
  const discard = () => !dirty || window.confirm("Discard your unsaved changes?");
  function lock(value) {
    busy = tools.inert = host.inert = value;
    host.setAttribute("aria-busy", String(value));
  }
  function report(message = "", cls = "") {
    setStatus(status,message,cls);
    if (message && cls === "rw-error") status.scrollIntoView({block:"nearest"});
  }
  const refresh = action("Refresh","refresh",() => {
    if (discard()) load();
  });
  async function load(selected, message = "") {
    if (busy) return;
    lock(true);
    report("Loading…");
    tools.replaceChildren(refresh);
    dispose?.();
    host.replaceChildren();
    try {
      const data = await apex.server.process(readName, {}, {dataType:"json"});
      if (!data.key) throw new Error();
      key = data.key;
      context.replaceChildren(group("rw-bar",icon("database"),el("span","",data.schema)));
      setDirty(false);
      dispose = render({data, host, tools, context, selected, report, setDirty, discard, write});
      report(message, "rw-ok");
    } catch {
      report((message ? message + " " : "") + "Could not read the latest definitions. Select Refresh.", "rw-error");
    } finally { lock(false); }
  }
  async function write(name, payload, onSaved, success) {
    if (busy) return;
    const body = JSON.stringify(payload);
    if (new TextEncoder().encode(body).length > 32767) {
      report("This change exceeds the 32 KB request limit. Shorten the fields or reduce the number of grants.","rw-error");
      return;
    }
    lock(true);
    report("Saving…");
    let result;
    try {
      result = await apex.server.process(name, {x01:body,x02:key}, {dataType:"json"});
    } catch {
      report("The result is unknown. Refresh and check the definition before trying again.","rw-error");
      return;
    } finally { lock(false); }
    if (result?.problem || !result?.id) {
      report(result?.problem || "Refresh and check whether this change was applied.","rw-error");
      return;
    }
    setDirty(false);
    const next = onSaved(result);
    await load(next,success);
  }
  window.addEventListener("beforeunload", e => {
    if (dirty || busy) { e.preventDefault(); e.returnValue = true; }
  });
  window.addEventListener("pageshow", e => { if (e.persisted) load(); });
  host.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  });
  load();
}
