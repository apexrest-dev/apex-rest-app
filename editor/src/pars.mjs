import {el, group, bar, button, field, input, select, note, link} from "./ui.mjs";
import {workspace, action, confirmChange, empty, numeric, showOnce} from "./access.mjs";
import {parLink, remaining, timeLeft, canIssue} from "./access-model.mjs";

function routeTitle(handler) {
  const title = group("rw-route-line",el("span","rw-method rw-" + handler.method.toLowerCase(),handler.method),
    el("code","",handler.path));
  return group("rw-par-route", title, note(handler.module));
}

export function pars() {
  let selectedId = apex.item("P220_ID").getValue();
  let duration = "3600", customSeconds = "3600";
  let filter = "", scope = "all";
  workspace("LIST_PARS", ({data, host, context, selected, report, write}) => {
    const started = Date.now();
    const secure = canIssue(window.location.origin);
    const routes = new Map(data.handlers.map(row => [row.id,row]));
    const count = el("span","rw-enabled");
    context.append(count,el("span","",data.handlers.length + (data.handlers.length === 1 ? " handler" : " handlers")));
    const generate = group("rw-panel rw-pad rw-access-form");
    const list = group("rw-panel rw-pad rw-link-list");
    host.append(group("rw-par-grid",generate,list));
    const find = input("Find a handler","","Method, module or path","search");
    const route = select("Handler",[]);
    const details = group("rw-par-choice");
    const preset = select("Expires after",[
      ["300","5 minutes"],["900","15 minutes"],["3600","1 hour"],["86400","24 hours"],
      ["604800","7 days"],["custom","Custom duration"]
    ]);
    preset.value = duration;
    const custom = numeric("Duration in seconds",customSeconds);
    custom.required = true;
    const customField = field("Duration in seconds",custom);
    customField.hidden = duration !== "custom";
    preset.addEventListener("change",() => {
      duration = preset.value;
      customField.hidden = duration !== "custom";
      if (!customField.hidden) custom.focus();
    });
    custom.addEventListener("input",() => {customSeconds = custom.value;});
    const issue = action("Generate PAR","link",async () => {
      const row = routes.get(route.value);
      if (!secure || !row?.enabled || !row.published) return;
      if (preset.value === "custom" && !custom.reportValidity()) return;
      const seconds = preset.value === "custom" ? String(custom.valueAsNumber) : preset.value;
      const caution = row.method === "GET" ? "" : " This method can change data.";
      const confirm = "Anyone with the URL can use " + row.method + " " + row.path +
        " for " + seconds + " seconds, including other values of path parameters." + caution;
      if (!await confirmChange("Generate a pre-authenticated link?",confirm,"Generate link")) return;
      await write("GENERATE_PAR",{id:row.id,rev:row.rev,seconds},result => {
        let absolute;
        try {
          absolute = parLink(data.gateway,result.uri,window.location.origin);
        } catch {
          // A proxy can present a different gateway. Never guess a host for a credential.
          if (!result.uri) {
            report("The URL was not returned. Revoke the new link before generating another.","rw-error");
            return result.id;
          }
        }
        const note = (absolute ? "" : "Relative ORDS URI. Verify the gateway before use. ") +
          row.method + " · " + row.path + ". Replace any path placeholders before use. " +
          "The link grants access to the entire handler.";
        showOnce("Your PAR link",note,absolute || result.uri,"Copy link");
        filter = "";
        scope = "all";
        return result.id;
      },"PAR generated. Revoke it here when access is no longer needed.");
    },"rw-primary");
    function choose() {
      const row = routes.get(route.value);
      selectedId = row?.id || "";
      issue.disabled = !secure || !row?.enabled || !row?.published;
      details.replaceChildren();
      if (!row) {
        details.append(note("No handlers match your search."));
        return;
      }
      const state = !secure ? "Use HTTPS or a loopback host to generate a link." : !row.enabled ? "Enable REST access using a base-path schema." :
        !row.published ? "Publish the module before generating a link." :
          "Anyone with this link can call the handler without signing in.";
      details.append(routeTitle(row),group("rw-heading",
        el("span","rw-state " + (issue.disabled ? "" : "rw-success"),row.published ? "Published" : "Unpublished"),
        link("API Explorer",row.url)),note(state));
    }
    function fill() {
      const term = find.value.toLowerCase().trim();
      route.replaceChildren();
      for (const row of data.handlers) {
        const name = row.method + " " + row.path + " · " + row.module;
        if (name.toLowerCase().includes(term)) route.add(new Option(name,row.id));
      }
      if ([...route.options].some(o => o.value === selectedId)) route.value = selectedId;
      choose();
    }
    const missing = selectedId && !routes.has(selectedId);
    find.addEventListener("input",fill);
    route.addEventListener("change",choose);
    generate.append(el("h2","","Generate a link"));
    if (routes.size) {
      generate.append(field("Find a handler",find),field("Handler",route),details,
        field("Expires after",preset),customField,bar(issue));
      fill();
      if (missing) {
        route.selectedIndex = -1;
        issue.disabled = true;
        details.replaceChildren(note("The requested handler is unavailable. Select another handler."));
      }
    } else {
      generate.append(empty("No handlers yet","Create a module, template and handler first.","plug"),
        link("Open modules",data.modulesUrl,"rw-btn"));
    }

    const search = input("Search links",filter,"Module, path or link ID","search");
    const state = select("Link status",[["all","All links"],["active","Active"],["expired","Expired"]]);
    state.value = scope;
    const items = group("rw-access-items");
    const heading = el("h2","","Issued links");
    list.append(group("rw-heading",heading),group("rw-link-filters",field("Search links",search),
      field("Link status",state)),items);
    const seconds = row => remaining(row.seconds,Date.now()-started);
    let clocks = [], activeCount;
    function drawLinks() {
      clocks = [];
      items.replaceChildren();
      filter = search.value;
      scope = state.value;
      const term = filter.trim().toLowerCase();
      for (const row of data.links) {
        const h = routes.get(row.handler);
        const title = h ? h.method + " " + h.path + " " + h.module : row.object || "ORDS resource";
        if (term && !(title+" "+row.id).toLowerCase().includes(term)) continue;
        const active = seconds(row)>0;
        if (scope !== "all" && active !== (scope === "active")) continue;
        const clock = el("span","rw-state " + (active ? "rw-success" : ""));
        const label = active ? "Revoke" : "Remove";
        const revoke = button(label,async () => {
          if (!await confirmChange(label+" PAR link?", title + " · #" + row.id +
            ". " + (active ? "Anyone using this URL will lose access." : "This removes the expired record."),label)) return;
          await write("REVOKE_PAR",{id:row.id,rev:row.rev},() => null,active ? "Link revoked." : "Expired link removed.");
        },"rw-danger");
        const expiry = new Date(started+row.seconds*1000).toLocaleString();
        const meta = group("rw-link-info",el("span","","#" + row.id),
          el("span","",active ? "Expires " + expiry : "Created " + row.created + " (server time)"));
        const main = h ? routeTitle(h) : el("strong","",title);
        const entry = group("rw-par-record",group("rw-par-content",main,meta),bar(clock,revoke));
        if (row.id === selected) entry.classList.add("rw-fresh");
        clocks.push({row,clock});
        items.append(entry);
      }
      if (!clocks.length) items.append(data.links.length
        ? empty("No matching links","Try a different search or status.","search")
        : empty("No links issued","Links you create appear here with their remaining lifetime.","clock-o"));
      heading.textContent = "Issued links · " + clocks.length;
      activeCount = data.links.filter(r => seconds(r)>0).length;
      tick();
    }
    function tick() {
      if (activeCount !== data.links.filter(r => seconds(r)>0).length) return drawLinks();
      count.className = activeCount ? "rw-enabled" : "";
      count.textContent = activeCount + " active";
      for (const {row,clock} of clocks) {
        clock.textContent = timeLeft(seconds(row));
        clock.title = "Expires " + new Date(started+row.seconds*1000).toLocaleString();
      }
    }
    search.addEventListener("input",drawLinks);
    state.addEventListener("change",drawLinks);
    drawLinks();
    const timer = setInterval(tick,1000);
    return () => clearInterval(timer);
  });
}
