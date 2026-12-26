// Use DOM text nodes for every database value, pasted document and response.
// In particular an HTML error body is always viewed as source.
export const byId = id => document.getElementById(id);
export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function group(cls, ...children) {
  const node = el("div", cls);
  node.append(...children);
  return node;
}
export const bar = (...children) => group("rw-bar", ...children);
export const note = text => el("div", "rw-subtle", text);
export function button(text, fn, variant = "", tip) {
  const btn = el("button", "rw-btn " + variant, text);
  btn.type = "button";
  if (tip) btn.title = tip;
  btn.addEventListener("click", fn);
  return btn;
}
export function toggle(text, fn, active = false) {
  const btn = button(text, () => {
    const next = btn.getAttribute("aria-pressed") !== "true";
    if (fn(next) !== false) btn.setAttribute("aria-pressed", String(next));
  });
  btn.setAttribute("aria-pressed", String(active));
  return btn;
}
export function link(text, url, cls = "rw-link") {
  const a = el("a", cls, text);
  a.href = url;
  return a;
}
export function input(label, value = "", placeholder = "", type = "text") {
  const box = el("input", "rw-input");
  box.type = type;
  box.spellcheck = false;
  box.autocapitalize = "none";
  box.autocomplete = "off";
  box.setAttribute("aria-label", label);
  box.value = value;
  box.placeholder = placeholder;
  return box;
}
export function field(text, control) {
  const label = el("label", "rw-field", text);
  label.append(control);
  return label;
}
export function select(label, options) {
  const menu = el("select", "rw-input");
  menu.setAttribute("aria-label", label);
  for (const [value,name] of options) menu.add(new Option(name,value));
  return menu;
}
export function details(label, ...children) {
  const box = el("details", "rw-details");
  box.append(el("summary", "", label), ...children);
  return box;
}
export function setStatus(node, text, severity = "") {
  node.className = "rw-report " + severity;
  node.textContent = text;
}
export function copyButton(label, getText, tip) {
  const btn = button(label, async () => {
    clearTimeout(btn.timer);
    try {
      const text = getText();
      if (text == null) return;
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied";
    } catch {
      btn.textContent = "Copy unavailable";
    }
    btn.timer = setTimeout(() => { btn.textContent = label; }, 1800);
  }, "", tip);
  return btn;
}
export function download(name, content, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}));
  const anchor = link("", url);
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function tabs(label, entries) {
  const head = group("rw-tabs");
  head.setAttribute("role", "tablist");
  head.setAttribute("aria-label", label);
  const row = group("rw-tabset", head);
  const buttons = [];
  function show(index) {
    entries.forEach(([,panel],i) => {
      panel.hidden = i !== index;
      buttons[i].setAttribute("aria-selected", String(i === index));
      buttons[i].tabIndex = i === index ? 0 : -1;
    });
    entries[index][2]?.();
  }
  entries.forEach(([text, panel], i) => {
    const btn = button(text, () => show(i));
    const key = "rw-" + label.toLowerCase().replaceAll(" ", "-") + i;
    btn.id = key + "-tab";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-controls", key);
    panel.id = key;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", btn.id);
    panel.tabIndex = 0;
    btn.addEventListener("keydown", e => {
      const target = {ArrowLeft: i-1, ArrowRight: i+1, Home: 0, End: entries.length-1}[e.key];
      if (target === undefined) return;
      e.preventDefault();
      const next = (target + entries.length) % entries.length;
      buttons[next].focus();
      show(next);
    });
    buttons.push(btn);
    head.append(btn);
    row.append(panel);
  });
  show(0);
  return row;
}
