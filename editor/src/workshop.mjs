export {pars} from "./pars.mjs";
export {clients} from "./clients.mjs";
export {explorer} from "./explorer.mjs";
export {handler, etag} from "./editor.mjs";
import {codeEditor} from "./editor.mjs";
import {goToNextChunk} from "@codemirror/merge";
import {checkJson, formatJson, MAX_BYTES} from "./json.mjs";
import {byId, el, group, bar, button, toggle, setStatus, download, note} from "./ui.mjs";

export function jsonTools() {
  const panel = byId("rw-json");
  const report = byId("rw-json-report");
  const tools = byId("rw-file-tools");
  const input = el("input");
  input.type = "file";
  input.accept = ".json,application/json,text/plain,.txt";
  input.hidden = true;
  panel.append(input);
  let comparison, diffShown = false;
  const editor = codeEditor(byId("rw-json-editor"), {
    title: "JSON document", lang: "json", jsonActions: true, inspect: true,
    onChange: () => { if (!diffShown) setStatus(report, ""); }
  });
  const insert = text => {
    if (editor.text() && !window.confirm("Replace the current JSON document? You can use Undo to restore it.")) return;
    editor.replace(text);
    editor.view.focus();
  };
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > MAX_BYTES) throw new Error("Open a document of up to 2 MiB.");
      insert(new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer()));
    } catch (e) {
      setStatus(report, file.size > MAX_BYTES ? e.message : "Could not read the file as UTF-8.", "rw-error");
    }
  });
  const example = '{\n  "items": [\n    {"id": 9007199254740993, "name": "Київ", "active": true},\n' +
    '    {"id": 9007199254740994, "name": "Berlin", "active": false}\n  ],\n  "hasMore": false\n}';
  const base = byId("rw-inspector");
  function reset() {
    editor.setComparison(null);
    diffShown = false;
    setStatus(report, "");
  }
  tools.append(button("Open file", () => input.click()),
    button("Example", () => insert(example)),
    toggle("Compare JSON", active => {
      if (!active) {
        if (comparison.text() && !window.confirm("Discard the baseline and close the comparison?")) return false;
        reset();
        comparison.destroy();
        comparison = null;
        base.replaceChildren();
        return;
      }
      const next = button("Next change", () => goToNextChunk(editor.view));
      next.disabled = true;
      const apply = button("Compare", () => {
        for (const [label, instance] of [["Document", editor], ["Baseline", comparison]]) {
          const info = checkJson(instance.text());
          if (!info.ok) {
            setStatus(report, label + " · " + info.message, "rw-error");
            instance.focusAt(info.pos);
            return;
          }
        }
        try {
          const original = formatJson(comparison.text());
          const current = formatJson(editor.text());
          if (editor.text() !== current) editor.replace(current);
          editor.setComparison(original);
          diffShown = true;
          next.disabled = original === current;
          setStatus(report, next.disabled ? "Both documents match after formatting." :
            "The main editor shows additions in green and deletions in red. Key order is significant.", "rw-ok");
          if (!next.disabled) goToNextChunk(editor.view);
        } catch (error) { setStatus(report, error.message, "rw-error"); }
      }, "rw-primary");
      base.append(group("rw-heading",el("h3","","Baseline"),bar(apply,next)),
        note("Paste the earlier document below. Compare formats the main document and ignores whitespace outside strings."));
      comparison = codeEditor(base, {title:"JSON baseline", lang:"json", compact:true, onChange() {
        if (diffShown) { reset(); next.disabled = true; }
      }});
      comparison.view.focus();
    }),
    button("Download", () => {
      const info = checkJson(editor.text());
      if (!info.ok) {
        setStatus(report, info.message, "rw-error");
        editor.focusAt(info.pos);
      } else download("document.json", editor.text(), "application/json");
    }),
    button("Clear", () => {editor.replace(""); editor.view.focus();}));
  panel.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  });
}
