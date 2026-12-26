import {Compartment, EditorState} from "@codemirror/state";
import {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
        drawSelection, highlightSpecialChars, rectangularSelection} from "@codemirror/view";
import {defaultKeymap, history, historyKeymap, indentMore, indentLess, undo, redo} from "@codemirror/commands";
import {syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter, foldKeymap,
        foldAll, unfoldAll, indentOnInput, indentUnit, syntaxTree} from "@codemirror/language";
import {tags} from "@lezer/highlight";
import {search, openSearchPanel, searchKeymap, highlightSelectionMatches, gotoLine} from "@codemirror/search";
import {autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap} from "@codemirror/autocomplete";
import {linter, lintGutter} from "@codemirror/lint";
import {json, jsonParseLinter} from "@codemirror/lang-json";
import {javascript} from "@codemirror/lang-javascript";
import {PLSQL, sql} from "@codemirror/lang-sql";
import {unifiedMergeView, goToNextChunk} from "@codemirror/merge";
import {el, group, byId, bar, button, toggle, select, copyButton, setStatus} from "./ui.mjs";
import {implicit, scanBinds} from "./binds.mjs";
import {checkJson, formatJson, selectedJson} from "./json.mjs";

const colours = HighlightStyle.define([
  {tag: tags.keyword, color: "#6336b2", fontWeight: "600"},
  {tag: [tags.propertyName, tags.attributeName], color: "#075985"},
  {tag: [tags.string, tags.regexp], color: "#04724e"},
  {tag: [tags.bool, tags.number, tags.null], color: "#b53c07"},
  {tag: [tags.typeName, tags.className, tags.standard(tags.name)], color: "#1252a2"},
  {tag: [tags.operator, tags.punctuation], color: "#485568"},
  {tag: tags.comment, color: "#657181", fontStyle: "italic"},
  {tag: tags.invalid, color: "#b91c1c", textDecoration: "underline wavy"}
]);

const langName = {json: "JSON", sql: "SQL", plsql: "PL/SQL", js: "JavaScript", text: "Text"};
export const sourceLang = type => type === "mle/javascript" ? "js" : type === "plsql/block" ? "plsql" : "sql";

function languages(kind, readOnly) {
  if (kind === "json") {
    return readOnly ? json() : [json(), lintGutter(), linter(jsonParseLinter(), {delay: 450})];
  }
  if (kind === "js") return javascript();
  if (kind === "sql" || kind === "plsql") {
    const dialect = sql({dialect: PLSQL});
    const names = implicit.filter(k => !k.startsWith("page_")).map(k => ":" + k);
    const binds = dialect.language.data.of({autocomplete(ctx) {
      const match = ctx.matchBefore(/:[a-z_]*$/i);
      if (!match) return null;
      return {from: match.from, options: names.map(label => ({label, type: "variable", detail: "ORDS"}))};
    }});
    return [dialect, binds];
  }
  return [];
}

function changeComparison(baseline) {
  return unifiedMergeView({original: baseline, mergeControls: false, highlightChanges: true,
    syntaxHighlightDeletions: true, diffConfig: {scanLimit: 500, timeout: 500}});
}

export function codeEditor(parent, {value = "", title, lang, readOnly = false, compact = false,
    onChange, onSave, onPick, compare = false, jsonActions = false, inspect = false, wrap = false} = {}) {
  const language = new Compartment(), wrapping = new Compartment(), comparison = new Compartment();
  const badge = el("span", "rw-lang", langName[lang]);
  const head = bar(badge);
  const position = el("span", "rw-position");
  const hint = el("span", "rw-position");
  const frame = group("rw-frame");
  const foot = group("rw-editor-foot", position, hint);
  const report = el("div", "rw-report");
  report.setAttribute("role", "status");
  const path = el("code", "rw-pointer");
  const pointer = group("rw-pointer-row");
  pointer.hidden = true;
  const container = group("rw-editor" + (compact ? " rw-compact" : ""), head, frame, foot, report, pointer);
  parent.append(container);
  let picked, timer, isJson = lang === "json";
  const keys = [
    ...(onSave ? [{key: "Mod-s", preventDefault: true, run: () => {onSave(); return true;}}] : []),
    ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap
  ];
  const view = new EditorView({
    parent: frame,
    doc: value,
    extensions: [
      EditorView.contentAttributes.of({"aria-label": title, "aria-multiline": "true", spellcheck: "false",
        autocapitalize: "off", autocorrect: "off", ...(readOnly ? {tabindex: "0", "aria-readonly": "true"} : {})}),
      EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly),
      lineNumbers(), foldGutter(), highlightSpecialChars(), drawSelection(),
      bracketMatching(), highlightSelectionMatches(), rectangularSelection(),
      language.of(languages(lang, readOnly)), syntaxHighlighting(colours), comparison.of([]),
      wrapping.of(wrap ? EditorView.lineWrapping : []), search({top: true}),
      ...(readOnly ? [] : [history(), indentOnInput(), indentUnit.of("  "), highlightActiveLine(),
        highlightActiveLineGutter(), closeBrackets(), autocompletion()]),
      keymap.of(keys),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          setStatus(report, "");
          onChange?.(update.state.doc.toString());
        }
        if (update.docChanged || update.selectionSet) refresh(update.state);
      })
    ]
  });
  const text = () => view.state.doc.toString();
  function replace(next, jump = true) {
    view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: next},
      ...(jump ? {selection: {anchor: 0}, scrollIntoView: true} : {})});
  }
  function focusAt(i) {
    view.dispatch({selection: {anchor: Math.min(i,view.state.doc.length)}, scrollIntoView: true});
    view.focus();
  }
  function refresh(state) {
    const selection = state.selection.main;
    const line = state.doc.lineAt(selection.head);
    position.textContent = "Ln " + line.number + ", Col " + (selection.head - line.from + 1) +
      (selection.empty ? "" : " · " + (selection.to - selection.from) + " selected");
    hint.textContent = state.doc.lines.toLocaleString() + (state.doc.lines === 1 ? " line" : " lines") +
      " · " + state.doc.length.toLocaleString() + " chars";
    if (!inspect) return;
    clearTimeout(timer);
    pointer.hidden = true;
    picked = null;
    if (!isJson || !state.doc.length) return;
    timer = setTimeout(() => {
      const doc = state.doc.toString();
      if (!checkJson(doc).ok) return;
      const tree = syntaxTree(view.state);
      picked = selectedJson(doc, selection.head, tree.length === doc.length ? tree : undefined);
      if (picked) {
        path.textContent = picked.jsonPath;
        pointer.hidden = false;
      }
    }, 140);
  }
  function format(compactJson) {
    try {
      const next = formatJson(text(), compactJson);
      if (next !== text()) replace(next);
      setStatus(report, compactJson ? "Minified." : "Formatted.", "rw-ok");
    } catch (error) {
      const result = checkJson(text());
      if (!result.ok) focusAt(result.pos);
      setStatus(report, error.message, "rw-error");
    }
  }
  let jsonButtons = [];
  if (jsonActions) {
    jsonButtons = [button("Format", () => format(false), "rw-primary"),
      button("Minify", () => format(true)),
      button("Validate", () => {
        const info = checkJson(text());
        if (!info.ok) focusAt(info.pos);
        setStatus(report, info.ok ? "Valid JSON · " + info.kind + (info.count === null ? "" :
          " · " + info.count + (info.kind === "object" ? " top-level keys" : " elements")) : info.message,
          info.ok ? "rw-ok" : "rw-error");
      })];
    head.append(...jsonButtons);
    jsonButtons.forEach(b => {b.hidden = !isJson;});
  }
  if (!readOnly) {
    head.append(button("Undo", () => undo(view)), button("Redo", () => redo(view)));
    if (!compact && !jsonActions) head.append(button("Indent", () => indentMore(view)),
      button("Outdent", () => indentLess(view)));
  }
  head.append(button("Find", () => openSearchPanel(view), "", "Find or replace · Ctrl/⌘ F"),
    button("Go to", () => gotoLine(view), "", "Go to line"),
    toggle("Wrap", next => view.dispatch({effects: wrapping.reconfigure(next ? EditorView.lineWrapping : [])}), wrap));
  if (jsonActions || inspect) {
    head.append(button("Fold", () => foldAll(view)), button("Unfold", () => unfoldAll(view)));
  }
  head.append(copyButton("Copy", text, "Copy all text"));
  if (compare) {
    const next = button("Next change", () => goToNextChunk(view));
    next.hidden = true;
    head.append(toggle("Show changes", active => {
      view.dispatch({effects: comparison.reconfigure(active ? changeComparison(value) : [])});
      next.hidden = !active;
      setStatus(report, active ? (value.replaceAll("\r\n","\n") === text() ?
        "No changes since this editor opened." : "Compared with the source loaded when this editor opened.") : "");
    }), next);
  }
  const expand = toggle("Expand", active => {
    container.classList.toggle("rw-expanded", active);
    expand.textContent = active ? "Restore height" : "Expand";
    view.requestMeasure();
    head.scrollIntoView({block: "nearest"});
  });
  head.append(expand);
  if (inspect) pointer.append(path, copyButton("Copy path", () => picked?.jsonPath),
    copyButton("Copy value", () => picked && text().slice(picked.from, picked.to)));
  if (inspect && onPick) pointer.append(button("Use as check", () => {
    if (picked) onPick(picked.jsonPath, text().slice(picked.from,picked.to));
  }, "", "Check this path and value on the next request"));
  refresh(view.state);
  return {
    container, view, text, replace, head, focusAt, report,
    destroy() { clearTimeout(timer); view.destroy(); container.remove(); },
    setLang(kind) {
      if (kind === lang) return;
      lang = kind;
      isJson = lang === "json";
      jsonButtons.forEach(b => {b.hidden = !isJson;});
      badge.textContent = langName[lang];
      view.dispatch({effects: language.reconfigure(languages(lang, readOnly))});
      refresh(view.state);
    },
    setComparison(original) {
      view.dispatch({effects: comparison.reconfigure(original === null ? [] : changeComparison(original))});
    }
  };
}

const snippets = [
  ["Collection query", "sql", "select level as id, 'Item ' || level as label\n  from dual\nconnect by level <= 5"],
  ["Single item", "sql", "select :id as id, systimestamp as generated_at\n  from dual"],
  ["JSON request", "plsql", [
    "declare", "  l_body clob := :body_text;", "  l_data json_object_t := json_object_t.parse(l_body);",
    "begin", "  :status_code := 200;", "  owa_util.mime_header('application/json', true);",
    "  htp.prn(json_object('received' value l_data.get_string('name')));", "end;"
  ].join("\n")],
  ["JSON response", "plsql", [
    "begin", "  :status_code := 200;", "  owa_util.mime_header('application/json', true);",
    "  apex_json.open_object;", "  apex_json.write('message', 'Hello');", "  apex_json.close_object;", "end;"
  ].join("\n")],
  ["Exception block", "plsql", [
    "exception", "  when no_data_found then", "    :status_code := 404;", "  when value_error then", "    :status_code := 400;"
  ].join("\n")],
  ["JSON media", "sql", "select 'application/json' as content_type,\n       json_object('id' value :id returning blob) as content\n  from dual"]
];

function apexEditor(id, handler) {
  const native = byId(id);
  if (!native) return;
  const type = byId("P140_TYPE");
  const kind = () => handler ? sourceLang(type.value) : "sql";
  const host = group("rw-app rw-native-editor");
  const wrap = native.closest(".apex-item-group--textarea") || native;
  wrap.before(host);
  const saveButton = byId("rw-save-native");
  const save = () => { if (saveButton && !saveButton.disabled) saveButton.click(); };
  const jumps = bar();
  jumps.classList.add("rw-jumps");
  let scanTimer;
  function showBinds() {
    clearTimeout(scanTimer);
    jumps.hidden = true;
    if (!handler || kind() === "js" || native.value.length > 512000 || editor.container.hidden) return;
    scanTimer = setTimeout(() => {
      if (editor.container.hidden) return;
      const binds = scanBinds(native.value);
      jumps.replaceChildren(el("span","rw-subtle","Jump to bind"));
      for (const bind of binds.slice(0, 40)) {
        const link = button(":" + bind.label, () => {
          if (editor.container.hidden) alternate.click();
          editor.focusAt(bind.at);
        }, bind.implicit ? "rw-implicit" : "", bind.implicit ? "ORDS implicit bind" : "First occurrence");
        jumps.append(link);
      }
      for (const bind of binds.filter(b => b.caseMismatch).slice(0, 5)) {
        jumps.append(el("span","rw-report rw-warn","Use :" + bind.key + " for the ORDS implicit variable. Names are case-sensitive."));
      }
      if (binds.length > 40) jumps.append(el("span","rw-subtle","Showing the first 40"));
      jumps.hidden = !binds.length;
    },220);
  }
  const editor = codeEditor(host, {
    value: native.value, title: handler ? "Handler source" : "ETag query", lang: kind(),
    compact: !handler, compare: true, onSave: saveButton ? save : null, onChange(text) {
      if (text !== native.value) {
        native.value = text;
        showBinds();
        native.dispatchEvent(new Event("input", {bubbles: true}));
      }
    }
  });
  const alternate = toggle("Plain text", active => {
    wrap.classList.toggle("rw-native-hidden", !active);
    editor.container.hidden = active;
    native.setAttribute("aria-hidden",String(!active));
    native.tabIndex = active ? 0 : -1;
    jumps.hidden = true;
    if (active) native.focus();
    else {
      if (native.value !== editor.text()) editor.replace(native.value);
      showBinds();
      editor.view.requestMeasure();
      editor.view.focus();
    }
  });
  const tools = bar(alternate);
  wrap.classList.add("rw-native-hidden");
  native.addEventListener("focus", () => {
    if (!editor.container.hidden) editor.view.focus();
  });
  native.tabIndex = -1;
  native.setAttribute("aria-hidden","true");
  if (handler) {
    type.addEventListener("change", () => { editor.setLang(kind()); showBinds(); });
    const options = [["","Insert snippet…"], ...snippets.map(([label,lang],i) =>
      [String(i), langName[lang] + " · " + label])];
    const menu = select("Insert snippet at the cursor", options);
    menu.addEventListener("change", () => {
      if (!menu.value) return;
      const [, language, code] = snippets[Number(menu.value)];
      menu.value = "";
      if (editor.container.hidden) alternate.click();
      const state = editor.view.state;
      editor.view.dispatch({...state.replaceSelection(code), scrollIntoView: true});
      if (language === "plsql" && kind() !== language) {
        setStatus(editor.report, "Choose PL/SQL as the source type for this snippet.", "rw-warn");
      } else if (language === "sql" && kind() !== language) {
        setStatus(editor.report, "Choose the matching query type for this snippet.", "rw-warn");
      }
      editor.view.focus();
    });
    tools.prepend(menu);
    const bind = select("Insert ORDS bind", [["","Insert bind…"],
      ...implicit.filter(k => !k.startsWith("page_")).map(k => [k, ":" + k])]);
    bind.addEventListener("change", () => {
      if (!bind.value) return;
      if (editor.container.hidden) alternate.click();
      editor.view.dispatch({...editor.view.state.replaceSelection(":" + bind.value),scrollIntoView: true});
      bind.value = "";
      editor.view.focus();
    });
    tools.insertBefore(bind, alternate);
  }
  if (saveButton) {
    tools.append(button("Save", save, "rw-primary", "Save changes · Ctrl/⌘ S"));
  }
  host.prepend(tools);
  if (handler) {host.append(jumps); showBinds();}
  return editor;
}

export const handler = () => apexEditor("P140_SOURCE", true);
export function etag() {
  const etagType = apex.item("P130_ETAG");
  const item = apex.item("P130_QUERY");
  let editor;
  function sync() {
    if (etagType.getValue() === "QUERY") {
      item.show();
      editor ??= apexEditor("P130_QUERY", false);
      editor?.view.requestMeasure();
    } else item.hide();
  }
  byId("P130_ETAG").addEventListener("change",sync);
  sync();
}
