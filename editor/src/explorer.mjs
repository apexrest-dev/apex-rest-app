import {home} from "./home.mjs";
import {byId, el, group, bar, button, toggle, copyButton, link, input, field,
        note, details, tabs, setStatus, download} from "./ui.mjs";
import {codeEditor, sourceLang} from "./editor.mjs";
import {checkJson, formatJson} from "./json.mjs";
import {queryHints} from "./binds.mjs";
import {prepareChecks, runChecks} from "./checks.mjs";
import {pathInputs, buildUrl, compileRequest, curlCommand, sendRequest, readBody, canSend} from "./request.mjs";

const methodBadge = method => el("span", "rw-method rw-" + method.toLowerCase(), method);
const pathName = r => r.base.replace(/\/+$/,"") + "/" + (r.pattern || "").replace(/^\/+/,"");
const labelFor = r => r.status === "PUBLISHED" ? "Published" : "Unpublished";
const call = (name, data) => apex.server.process(name, data, {dataType:"json"});
const empty = text => group("rw-panel rw-empty", note(text));

function keyedRows(name, initial, changed) {
  const box = group("rw-rows");
  const rows = new Set();
  const header = name === "header";
  function add(k = "", val = "", hint = "") {
    const key = input(name + " name", k, header ? "X-Trace" : "limit");
    const value = input((k || name) + " value", val, hint || "Value");
    const remove = button("Remove", () => { rows.delete(pair); pair.row.remove(); changed(); });
    remove.setAttribute("aria-label", "Remove " + (k || name));
    const pair = {key, value, preset: k, row: group("rw-row", key, value, remove)};
    rows.add(pair);
    box.append(pair.row);
    return key;
  }
  for (const [k,v,hint] of initial) add(k,v,hint);
  if (!initial.length) add();
  box.addEventListener("input", changed);
  return {
    node: group("rw-data", box, button("+ Add " + name, () => add().focus())),
    values() { return [...rows].filter(({key,value,preset}) => value.value || !preset || key.value !== preset)
      .map(({key,value}) => [key.value, value.value]); }
  };
}

function showResponse(host, response, data, elapsed, results, previous, useCheck) {
  const content = group("rw-result");
  const type = response.headers.get("content-type") || "No content type";
  const status = el("span", response.ok ? "rw-status rw-success" : "rw-status rw-failure",
    response.status + " " + response.statusText);
  const title = bar(status, el("strong", "", elapsed + " ms"),
    el("span", "", data.size.toLocaleString() + (data.truncated ? "+ bytes" : " bytes")), note(type));
  host.replaceChildren(title);
  if (results.length) {
    const feedback = group("rw-checks");
    feedback.setAttribute("role","status");
    for (const {pass,message} of results) {
      feedback.append(el("div", pass ? "rw-report rw-ok" : "rw-report rw-error", (pass ? "PASS · " : "FAIL · ") + message));
    }
    host.append(feedback);
  }
  if (data.truncated) {
    host.append(el("p", "rw-report rw-warn", "Response truncated at 2 MiB. Full-document actions are disabled."));
  }
  let editor, formatted;
  const valid = !data.truncated && data.text != null && data.text.length > 0 && checkJson(data.text).ok;
  const headers = el("pre", "rw-headers", [...response.headers].map(([key,v]) => key + ": " + v).join("\n"));
  if (data.size && data.text !== null) {
    let source = data.text;
    if (valid) {
      try { source = formatJson(source); }
      catch { content.append(note("Showing the original JSON. The formatted version exceeds the editor limit.")); }
    } else if (/\bjson\b/i.test(type) && !data.truncated) {
      content.append(el("p", "rw-report rw-warn", "The response declares JSON but contains invalid JSON."));
    }
    editor = codeEditor(content, {value: source, lang: valid ? "json" : "text",
      title: "Response body", readOnly: true, inspect: valid, wrap: !valid, compact: true,
      onPick: (path,value) => useCheck(response.status,path,value)});
    if (valid) {
      formatted = source;
      let compare;
      const mode = button("Raw", () => {
        const raw = mode.textContent === "Raw";
        editor.replace(raw ? data.text : source);
        mode.textContent = raw ? "Formatted" : "Raw";
        if (compare) compare.disabled = raw;
      });
      editor.head.prepend(mode);
      if (previous != null) {
        compare = toggle("Compare previous", active => {
          editor.setComparison(active ? previous : null);
          mode.disabled = active;
          setStatus(editor.report, !active ? "" : previous === formatted ?
            "The JSON matches the previous response." : "Changes from the previous response to this handler.");
        });
        editor.head.append(compare);
      }
    }
  } else content.append(note(data.size ? "Binary response. Download the file to inspect it." : "No response body."));
  if (!data.truncated && data.size) {
    title.append(button("Download", () => download(valid ? "response.json" :
      data.text === null ? "response.bin" : "response.txt", data.data)));
  }
  host.append(tabs("Response", [
    ["Body",content,() => editor?.view.requestMeasure()],
    ["Headers",group("rw-head-view",copyButton("Copy headers", () => headers.textContent),headers)]
  ]));
  return {formatted, destroy: () => editor?.destroy()};
}

function requestPanel(route) {
  const section = group("rw-request");
  const controls = el("fieldset", "rw-inputs");
  controls.append(el("legend", "u-VisuallyHidden", "Request parameters"));
  const origin = window.location.origin;
  const path = new Map();
  const pathFields = group("rw-path-fields");
  let pathError;
  try {
    for (const {key, optional, multi} of pathInputs(route.pattern)) {
      const box = input("Path " + key, "", optional ? "Optional" : "Required");
      box.maxLength = 2000;
      path.set(key, box);
      pathFields.append(field(key + (multi ? " (multiple segments)" : ""), box));
    }
  } catch (e) { pathError = e.message; }
  const preview = el("code", "rw-url");
  const report = el("div", "rw-report");
  report.setAttribute("role", "status");
  const blocked = canSend(route);
  const parameters = route.params.filter(p => p.access !== "OUT");
  const initial = source => parameters
    .filter(p => p.source === source && !path.has(p.name) &&
      !(source === "HEADER" && /^(authorization|content-type)$/i.test(p.name)))
    .map(p => [p.name, "", (p.type || "Value") + (p.bind ? " · :" + p.bind : "")]);
  const detected = queryHints(route,path);
  const preset = initial("URI").concat(detected.map(key => [key, "", "Suggested from :" + key]));
  const query = keyedRows("query parameter", preset, previewUrl);
  const headers = keyedRows("header", initial("HEADER"), previewUrl);
  const auth = input("Bearer token", "", "Token only", "password");
  auth.autocomplete = "new-password";
  auth.setAttribute("data-1p-ignore","true");
  const authPanel = details("Authentication", field("Bearer token",auth),
    note("Cookies are omitted. The token stays in this tab and is excluded from cURL. Clear it after use."),
    button("Clear token", () => { clearAuth(); auth.focus(); }));
  auth.addEventListener("input", () => {authPanel.querySelector("summary").textContent =
    auth.value ? "Authentication · Bearer set" : "Authentication";});
  const clearAuth = () => {auth.value = ""; auth.dispatchEvent(new Event("input"));};
  const q = details("Query parameters",query.node);
  const h = details("Request headers",headers.node);
  q.open = preset.length > 0;
  if (detected.length) q.append(note("Suggested from SQL binds. Leave unused values blank."));
  h.open = initial("HEADER").length > 0;
  if (path.size) controls.append(el("h3","","Path variables"), pathFields);
  controls.append(q, h, authPanel);
  const contentType = input("Content type", "application/json");
  let body;
  if (route.method !== "GET") {
    const box = group("rw-body");
    const allowed = route.mimes?.split(",").map(s => s.trim()).filter(s => s && !s.includes("*")) || [];
    if (allowed.length) contentType.value = allowed[0];
    const isJson = () => /(?:\/|\+)json$/i.test(contentType.value);
    const top = group("rw-heading",el("h3","","Request body"),field("Content type",contentType));
    box.append(top);
    controls.append(box);
    body = codeEditor(box, {lang: isJson() ? "json" : "text", title:"Request body",
      compact:true, inspect:true, jsonActions:true, onChange: () => setStatus(report,"")});
    const sync = () => body.setLang(isJson() ? "json" : "text");
    contentType.addEventListener("input",sync);
    if (route.mimes) box.append(note("Accepted types · " + route.mimes));
  }
  const expectedStatus = input("Expected status", "", route.method === "GET" ? "200" : "201");
  expectedStatus.inputMode = "numeric";
  expectedStatus.maxLength = 3;
  const jsonPath = input("JSON path", "", "$.items[0].id");
  jsonPath.maxLength = 2000;
  const expectedValue = input("Expected JSON value", "", '42 or "Berlin"');
  expectedValue.maxLength = 8000;
  const checksPanel = details("Response checks",group("rw-assertions",
    field("Expected status", expectedStatus),field("JSON path",jsonPath),field("Expected JSON value",expectedValue)),
    note("Leave the value blank to check that the path exists. Use JSON literals for exact matches. Only whitespace outside strings is ignored."));
  controls.append(checksPanel);
  function useCheck(status, path, value) {
    if (path.length > jsonPath.maxLength) {
      setStatus(report, "The selected path exceeds 2,000 characters.", "rw-error");
      report.scrollIntoView({block:"center"});
      return;
    }
    const compact = value.length <= expectedValue.maxLength ? formatJson(value, true) : "";
    expectedStatus.value = String(status);
    jsonPath.value = path;
    expectedValue.value = compact;
    checksPanel.open = true;
    setStatus(report, compact ? "The next request will check the status, path and value." :
      "This value is too large for an exact match. The next request will check the status and path.");
    checksPanel.scrollIntoView({block:"center"});
    expectedValue.focus({preventScroll:true});
  }
  controls.addEventListener("input", () => setStatus(report, ""));
  const pathValues = () => new Map([...path].map(([k, box]) => [k,box.value]));
  const form = () => ({path: pathValues(),query: query.values(),headers: headers.values(),
    bearer: auth.value.trim(),body: body?.text(),contentType: contentType.value.trim()});
  function previewUrl() {
    setStatus(report, "");
    try {
      preview.textContent = buildUrl(route, pathValues(), query.values(), origin);
      preview.classList.remove("rw-unresolved");
    } catch (e) {
      preview.textContent = pathName(route) + " · " + e.message;
      preview.classList.add("rw-unresolved");
    }
  }
  function safe(getValue) {
    try { setStatus(report,""); return getValue(); }
    catch (e) { setStatus(report,e.message,"rw-error"); return null; }
  }
  pathFields.addEventListener("input",previewUrl);
  previewUrl();
  let active, lastResult, disposed = false;
  const response = group("rw-response",note("Send a request to inspect its status, elapsed time, body and headers."));
  const live = el("span","u-VisuallyHidden");
  live.setAttribute("role","status");
  const cancel = button("Cancel request", () => active?.abort());
  cancel.hidden = true;
  const send = button("Send " + route.method, sendNow, "rw-primary");
  send.disabled = Boolean(blocked || pathError);
  const history = el("ol","rw-history");
  const runs = details("Recent results",history);
  runs.hidden = true;
  async function sendNow() {
    if (blocked || active || disposed) return;
    const values = form();
    const req = safe(() => compileRequest(route,values,origin));
    if (!req) return;
    const checks = safe(() => prepareChecks({status:expectedStatus.value.trim(), path:jsonPath.value.trim(),
      expected:expectedValue.value.trim()}));
    if (!checks) return;
    if (req.method !== "GET" && !window.confirm("Send a real " + req.method + " to " +
      new URL(req.url).pathname + "? This may change data. The workshop cannot roll it back.")) return;
    if (disposed) return;
    const controller = new AbortController();
    active = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); },30000);
    controls.disabled = true;
    if (body) body.container.inert = true;
    send.disabled = true;
    cancel.hidden = false;
    const previous = lastResult?.formatted;
    lastResult?.destroy();
    lastResult = null;
    response.replaceChildren(note("Waiting for ORDS…"));
    setStatus(report,"Sending…");
    const start = performance.now();
    try {
      const result = await sendRequest(route, values, origin, controller.signal);
      const data = await readBody(result);
      if (disposed) return;
      const elapsed = Math.round(performance.now()-start);
      const results = runChecks(checks,result.status,data);
      lastResult = showResponse(response,result,data,elapsed,results,previous,useCheck);
      const verdict = !results.length ? "" : results.every(r => r.pass) ? " · PASS" : " · FAIL";
      live.textContent = "HTTP " + result.status + " in " + elapsed + " milliseconds";
      setStatus(report,"");
      history.prepend(el("li","",new Date().toLocaleTimeString() + " · " + result.status +
        " · " + elapsed + " ms · " + data.size.toLocaleString() + (data.truncated ? "+" : "") + " bytes" + verdict));
      if (history.children.length > 10) history.lastChild.remove();
      runs.hidden = false;
      response.scrollIntoView({block:"start"});
    } catch {
      if (disposed) return;
      const message = timedOut ? "Timed out after 30 seconds." : controller.signal.aborted ?
        "Request cancelled." : "No response available. Check the ORDS listener, URL and permissions. Redirects are blocked.";
      setStatus(report,message + (req.method === "GET" ? "" : " Check server state before retrying."),"rw-error");
      response.replaceChildren();
    } finally {
      clearTimeout(timeout);
      active = null;
      controls.disabled = false;
      if (body) body.container.inert = false;
      send.disabled = false;
      cancel.hidden = true;
    }
  }
  const actions = bar(send, cancel,
    copyButton("Copy URL", () => safe(() => buildUrl(route,pathValues(),query.values(),origin))),
    copyButton("Copy cURL", () => safe(() => curlCommand(compileRequest(route,form(),origin))),
      "Includes URL, query and body. Credentials and custom headers are placeholders."));
  if (blocked || pathError) section.append(el("div","rw-report rw-warn",pathError || blocked));
  section.append(controls, group("rw-preview",preview,actions,
    note("cURL includes the URL, query and body. Custom header values and tokens are masked.")), report,
    group("rw-heading",el("h3","","Response"),live), response,runs);
  return {section, show: () => body?.view.requestMeasure(), busy: () => Boolean(active), destroy() {
    disposed = true;
    active?.abort();
    clearAuth();
    body?.destroy();
    lastResult?.destroy();
    lastResult = null;
  }};
}

function contract(route) {
  const box = group("rw-contract");
  const values = el("dl","rw-props");
  for (const [label, value] of [
    ["Schema",route.alias],["Publication",labelFor(route)],["Source type",route.type],
    ["Items per page",route.pageSize],["Allowed MIME types",route.mimes || "Any"],
    ["ETag",route.etag],["Template priority",route.priority],["Comments",route.comments]
  ]) values.append(el("dt","",label),el("dd","",String(value ?? "—")));
  box.append(values,el("h3","","Direct privileges"));
  if (!route.privileges.length) box.append(note("None assigned to this module. URI patterns may still require authentication."));
  for (const p of route.privileges) box.append(el("p","",p.name + (p.role ? " · " + p.role : "")));
  box.append(el("h3","","Parameter bindings"));
  if (!route.params.length) box.append(note("No explicit bindings. The template can still contain path variables."));
  for (const p of route.params) {
    box.append(group("rw-binding",link(p.name,p.url),el("code","",p.bind ? ":" + p.bind : "—"),
      note([p.source,p.access,p.type].join(" · "))));
  }
  return box;
}

function renderRoute(record) {
  const request = requestPanel(record);
  const source = group("rw-source");
  const title = group("rw-route-header",
    bar(link(record.module,record.moduleUrl),el("span","rw-state",labelFor(record))),
    bar(link("Template",record.templateUrl,"rw-btn"),link("Generate PAR",record.parUrl,"rw-btn"),
      link("Edit handler",record.handlerUrl,"rw-btn rw-primary")));
  const path = group("rw-route-title",methodBadge(record.method), el("code","",pathName(record)));
  let editor;
  const filterNotice = note("This handler is outside the current results. Select a matching endpoint to switch.");
  filterNotice.hidden = true;
  const panel = group("rw-panel rw-pad",filterNotice,title,path,tabs("Endpoint",[
    ["Request",request.section,request.show],
    ["Source",source,() => {
      if (!editor) {
        const lang = sourceLang(record.type);
        editor = codeEditor(source,{title:"Saved handler source",lang,readOnly:true,value:record.source || ""});
        editor.head.append(button("Download", () => download(lang === "js" ? "handler.js" : "handler.sql", editor.text())));
      }
      editor.view.requestMeasure();
    }],
    ["Details",contract(record)]
  ]));
  return {panel,filterNotice,busy:request.busy,destroy() {request.destroy(); editor?.destroy();}};
}

export function explorer() {
  const desk = home();
  const detail = byId("rw-detail");
  const list = byId("rw-list");
  const pager = byId("rw-page");
  const summary = byId("rw-list-info");
  const search = byId("rw-search"), method = byId("rw-method"), status = byId("rw-status");
  const scope = byId("rw-scope");
  let scoped = apex.item("P200_MODULE").getValue();
  let selected = apex.item("P200_ID").getValue();
  let offset = 0, current, listSeq = 0, routeSeq = 0, searchTimer;
  scope.hidden = !scoped;
  function highlight() {
    if (current) current.filterNotice.hidden = [...list.children].some(node => node.dataset.id === selected);
    for (const node of list.children) {
      if (node.dataset.id === selected) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
    }
  }
  async function pick(id, focus = false) {
    if (current?.busy()) {
      summary.textContent = "Cancel the current request before switching endpoints.";
      return;
    }
    const seq = ++routeSeq;
    current?.destroy();
    current = null;
    selected = id;
    highlight();
    detail.replaceChildren(empty("Loading handler…"));
    try {
      const record = await call("GET_ROUTE",{x01: id});
      if (seq !== routeSeq) return;
      if (!record.id) {
        detail.replaceChildren(empty("Handler no longer available. Refresh and select a current endpoint."));
        selected = "";
        return;
      }
      current = renderRoute(record);
      detail.replaceChildren(current.panel);
      highlight();
      if (focus) {
        detail.focus({preventScroll:true});
        detail.scrollIntoView({block:"nearest"});
      }
    } catch {
      if (seq === routeSeq) detail.replaceChildren(empty("Could not load the handler. Refresh the list or sign in again."));
    }
  }
  async function load(refresh = false) {
    const seq = ++listSeq;
    summary.textContent = "Searching…";
    try {
      const result = await call("LIST_ROUTES", {x01: search.value, x02: method.value,
        x03:status.value, x04:scoped, x05:String(offset)});
      if (seq !== listSeq) return;
      list.replaceChildren();
      pager.replaceChildren();
      const count = result.total;
      if (offset > 0 && !count) { offset = 0; return load(); }
      const filtered = search.value || method.value || status.value || scoped;
      const noEndpoints = !count && !filtered && !current?.busy();
      desk.show(result, noEndpoints, () => load(true));
      if (noEndpoints) {
        ++routeSeq;
        selected = "";
        current?.destroy();
        current = null;
        detail.replaceChildren();
        return;
      }
      summary.textContent = count ? (offset+1) + "–" + (offset+result.items.length) + " of " + count : "No matching endpoints";
      if (!count) {
        if (!selected) detail.replaceChildren(empty("Try another search or clear the filters."));
        pager.append(button("Clear filters",() => {
          search.value = method.value = status.value = scoped = "";
          scope.hidden = true;
          resetList();
        }));
      }
      for (const route of result.items) {
        const choose = button("", () => {
          if (selected !== route.id || !current) pick(route.id,true);
          else detail.focus();
        }, "rw-route");
        choose.dataset.id = route.id;
        choose.append(group("rw-route-line",methodBadge(route.method), el("code","", route.path)),
          el("span","rw-route-meta",route.module + " · " + labelFor(route)));
        list.append(choose);
      }
      if (offset) pager.append(button("Previous", () => {offset -= 40; load();}));
      if (offset+result.items.length < count) pager.append(button("Next", () => {offset+=40; load();}));
      highlight();
      if (selected && refresh) pick(selected);
      else if (!selected && count) pick(result.items[0].id);
    } catch {
      if (seq !== listSeq) return;
      desk.failed(() => load(true));
      summary.textContent = "Search failed. Refresh or sign in again.";
      if (!current) detail.replaceChildren(empty("The endpoint list is unavailable."));
    }
  }
  function resetList() { offset = 0; clearTimeout(searchTimer); load(); }
  search.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(resetList,280); });
  method.addEventListener("change",resetList);
  status.addEventListener("change",resetList);
  scope.addEventListener("click",() => {scoped = ""; scope.hidden = true; resetList();});
  byId("rw-reload").addEventListener("click", () => load(true));
  byId("rw-explorer").addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.target.closest(".cm-editor")) {
      event.preventDefault();
      if (event.target === search) resetList();
    }
  });
  window.addEventListener("pagehide", () => current?.destroy());
  window.addEventListener("pageshow", e => { if (e.persisted) load(true); });
  load(true);
}
