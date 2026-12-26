import {byId, el, group, bar, button, link} from "./ui.mjs";

function icon(name) {
  const span = el("span", "fa fa-" + name);
  span.setAttribute("aria-hidden", "true");
  return span;
}

function action(title, url, symbol, primary = false) {
  const a = link(title, url, primary ? "rw-btn rw-primary" : "rw-btn");
  a.prepend(icon(symbol));
  return a;
}

function shortcut(title, hint, url, symbol) {
  const a = link("", url, "rw-panel rw-shortcut");
  const arrow = el("span", "rw-arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  a.append(icon(symbol), group("rw-hint", el("strong", "", title), el("span", "", hint)), arrow);
  return a;
}

function example(install, result) {
  const preview = el("pre", "rw-sql-example");
  const code = el("code");
  code.append(el("b", "", "select"), " ", el("span", "", "'Hello, '"), " || ",
    el("i", "", ":name"), "\n       ", el("b", "", "as"), " greeting\n", el("b", "", "from"), " dual");
  preview.append(code);
  const title = group("rw-example-head", el("span", "rw-method rw-get", "GET"),
    el("code", "", "/workshop-sample/greeting/:name"));
  const footer = group("rw-sample-actions", el("span", "", "Unpublished sample"),
    install || link("View modules", result.modulesUrl));
  return group("rw-example", title, preview, footer);
}

function welcome(result, sample) {
  const ready = result.schemaStatus === "ENABLED";
  const first = ready ? action("Create Module", result.createUrl, "plus", true)
    : action("Configure Schema", result.schemaUrl, "database", true);
  const steps = group("rw-first",
    el("span", "rw-kicker", ready ? "Getting started" : "Schema setup"),
    el("h2", "", ready ? "Create your first endpoint" : "Connect this schema to ORDS"),
    el("p", "", ready ?
      "Start with a module, add a URI template and define a handler. Your endpoints will appear here for testing." :
      "Check the REST settings for this schema before publishing or testing endpoints."),
    bar(first, action("Import", result.importUrl, "upload")));
  const panel = group("rw-panel rw-start-panel", steps, example(sample, result));
  return [panel, group("rw-shortcuts",
    shortcut("Modules", "Manage templates and handlers", result.modulesUrl, "plug"),
    shortcut("JSON Tools", "Format and compare payloads", result.jsonUrl, "code"),
    shortcut("Overview", "Review routes and privileges", result.overviewUrl, "list-alt"))];
}

// Keep APEX's native submit, confirmation dialog and button conditions for the sample.
export function home() {
  const loading = byId("rw-loading");
  const context = byId("rw-context");
  const actions = byId("rw-actions");
  const start = byId("rw-start");
  const explorer = byId("rw-explorer");
  const install = byId("rw-install-sample");
  let previous;
  return {
    show(result, noEndpoints, refresh) {
      loading.hidden = true;
      start.hidden = !noEndpoints;
      explorer.hidden = noEndpoints;
      const ready = result.schemaStatus === "ENABLED";
      const schema = link(result.schemaName, result.schemaUrl, "rw-schema");
      schema.prepend(icon("database"));
      const alias = ready && result.schemaType === "BASE_PATH" ? " /" + result.alias + "/" : "";
      const state = ready ? "Enabled" : result.schemaStatus ? "Disabled" : "Not registered";
      const version = el("span", "", "ORDS " + result.version.split(".r")[0]);
      version.title = "ORDS " + result.version;
      context.replaceChildren(schema, version,
        el("span", ready ? "rw-enabled" : "rw-disabled", state + alias));
      // Do not move focus away from the toolbar on every filter response.
      if (previous !== noEndpoints) {
        actions.replaceChildren(...(noEndpoints
          ? [button("Refresh", refresh, "rw-refresh")]
          : [action("JSON Tools", result.jsonUrl, "code"), action("Import", result.importUrl, "upload"),
            action("Create Module", result.createUrl, "plus", true)]));
        if (noEndpoints) actions.firstChild.prepend(icon("refresh"));
        previous = noEndpoints;
      }
      if (noEndpoints) start.replaceChildren(...welcome(result, install));
      else start.replaceChildren();
    },
    failed(refresh) {
      if (loading.hidden && start.hidden) return;
      loading.hidden = false;
      start.hidden = true;
      loading.replaceChildren("Could not load the endpoint list. ", button("Retry", refresh));
    }
  };
}
