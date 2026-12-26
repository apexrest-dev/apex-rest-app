import {el, group, bar, button, field, input, select, note, link, copyButton} from "./ui.mjs";
import {workspace, action, confirmChange, empty, numeric, showOnce} from "./access.mjs";
import {profiles, profileOf, clientChange, canIssue, tokenEndpoint} from "./access-model.mjs";

function assignments(title, description, manage, choices, assigned, changed) {
  const count = el("strong");
  const heading = group("rw-heading",el("h3","",title),count);
  const items = group("rw-grant-list");
  const box = group("rw-grants",heading,note(description));
  const checked = new Set(assigned || []);
  const rows = [];
  const update = () => { count.textContent = checked.size + " selected"; };
  for (const row of choices) {
    const check = el("input");
    check.type = "checkbox";
    check.checked = checked.has(row.id);
    const label = el("label","rw-grant");
    label.append(check,el("span","",row.name));
    check.addEventListener("change",() => {
      if (check.checked) checked.add(row.id);
      else checked.delete(row.id);
      update();
      changed();
    });
    rows.push({label,term:row.name.toLowerCase()});
    items.append(label);
  }
  update();
  if (rows.length>6) {
    const search = input("Filter " + title.toLowerCase(),"","Filter " + title.toLowerCase(),"search");
    const noMatches = note("No matches.");
    noMatches.hidden = true;
    search.addEventListener("input",() => {
      const term = search.value.toLowerCase().trim();
      for (const row of rows) row.label.hidden = !row.term.includes(term);
      noMatches.hidden = rows.some(r => !r.label.hidden);
    });
    box.append(search,noMatches);
  }
  if (!choices.length) items.append(note("No local " + title.toLowerCase() + " defined."));
  box.append(items,link("Manage " + title.toLowerCase(),manage));
  return {box,values:() => [...checked]};
}

function credentialState(c) {
  return !c.editable ? "Read-only" : c.auth === "NONE" ? "PKCE" : c.hasSecret ? "Secret issued" : "No secret";
}

export function clients() {
  let chosen, query = "";
  workspace("LIST_CLIENTS", ({data, host, tools, context, selected, report, setDirty, discard, write}) => {
    const clients = data.clients;
    const tokenUrl = tokenEndpoint(data.gateway,data.alias,window.location.origin);
    chosen = selected ?? chosen;
    const search = input("Find client", query, "Name or client ID","search");
    const rows = group("rw-list");
    const total = el("span","rw-state");
    const side = group("rw-panel rw-client-index",
      group("rw-pad",group("rw-heading",el("h2","","Clients"),total),field("Find client",search)),rows);
    const pane = group("rw-detail");
    pane.tabIndex = -1;
    const newClient = action("New client","plus",() => open(null,true),"rw-primary");
    context.append(el("span","",clients.length+" registered"));
    tools.append(newClient);
    host.append(group("rw-explorer rw-client-desk",side,pane));
    function paintList() {
      query = search.value;
      const term = query.toLowerCase().trim();
      rows.replaceChildren();
      for (const row of clients) {
        if (!(row.name+" "+row.clientId).toLowerCase().includes(term)) continue;
        const btn = button("", () => open(row,true), "rw-route rw-client-row");
        if (row.id === chosen) btn.setAttribute("aria-current","true");
        const profile = profileOf(row);
        btn.append(el("strong","",row.name),el("span","rw-route-meta",profile?.[1] || row.flow),
          bar(el("span","rw-state " + (row.hasSecret && row.editable ? "rw-success" : ""),credentialState(row)),
            note(row.roles.length + (row.roles.length===1 ? " role" : " roles"))));
        rows.append(btn);
      }
      total.textContent = String(rows.childElementCount);
      if (!rows.childElementCount) rows.append(clients.length
        ? empty("No matches","Try a different client name or ID.","search")
        : empty("No clients yet","Register an application to give it access to protected services.","key"));
    }
    function open(c,focus=false) {
      if (focus && !discard()) return;
      if (focus) report();
      setDirty(false);
      chosen = c?.id || "";
      paintList();
      newClient.disabled = !c;
      const panel = group("rw-panel rw-pad rw-client-form");
      const heading = el("h2","",c ? c.name : "Register a client");
      const state = el("span","rw-state",c ? credentialState(c) : "New");
      panel.append(group("rw-heading",heading,state));
      pane.replaceChildren(panel);
      if (focus) {
        pane.focus({preventScroll:true});
        pane.scrollIntoView({block:"nearest"});
      }
      const main = group("rw-client-fields");
      let dirty = false, changeSecret, remove;
      function changed() {
        dirty = true;
        setDirty(true);
        if (changeSecret) changeSecret.disabled = true;
        if (remove) remove.disabled = true;
        state.textContent = "Unsaved changes";
      }
      if (c) {
        const id = group("rw-client-id",el("strong","","Client ID"),el("code","",c.clientId),
          copyButton("Copy ID", () => c.clientId));
        panel.append(id);
        if (tokenUrl) panel.append(group("rw-client-id",el("strong","","Token endpoint"),
          el("code","",tokenUrl),copyButton("Copy URL",() => tokenUrl)));
        if (!c.editable) {
          panel.append(note("This client uses a reserved grant or a flow managed outside REST Workshop. Manage it in ORDS."));
          return;
        }
        if (c.auth !== "NONE") {
          const label = c.hasSecret ? "Rotate secret" : "Issue secret";
          const explanation = c.hasSecret
            ? "Replace all current secrets and request session revocation. Existing access tokens may still work briefly. Update every consumer with the new secret."
            : "You can copy the new secret once. Have your secret manager ready.";
          changeSecret = action(label,"key",async () => {
            if (dirty || !await confirmChange(label+" for "+c.name+"?",
              explanation,label)) return;
            await write("ISSUE_SECRET",{id:c.id,rev:c.rev},result => {
              if (result.secret) showOnce("Your client secret","Issued for "+c.name+". Copy this value into your secret manager.",
                result.secret,"Copy secret");
              return c.id;
            },c.hasSecret ? "Secret rotated. Previously issued access tokens may still work briefly." : "Secret issued.");
          });
          changeSecret.disabled = !canIssue(window.location.origin);
          panel.append(group("rw-credentials",note(changeSecret.disabled
            ? "Use HTTPS or a loopback host to issue credentials." : c.hasSecret
            ? "Secrets cannot be retrieved. Rotate to replace the current credentials."
            : "Issue a secret before this client can authenticate."),changeSecret));
        } else {
          panel.append(note("Public client. Authorization code with PKCE uses a code verifier instead of a client secret."));
        }
      } else {
        panel.append(note("Register an application in this schema. Confidential clients can issue a secret after registration."));
      }
      const fields = {
        name: input("Client name",c?.name,"Integration name"),
        email: input("Support email",c?.email,"team@example.com","email"),
        profile: select("Grant type",profiles.map(([key,label]) => [key,label])),
        redirect: input("Redirect URI",c?.redirect,"https://example.com/callback","url"),
        description: el("textarea","rw-input"),
        support: input("Support URL",c?.support,"https://example.com/help","url"),
        origins: input("Allowed origins",c?.origins,"https://example.com"),
        tokenDuration: numeric("Access token (seconds)",c?.tokenDuration),
        refreshDuration: numeric("Refresh token (seconds)",c?.refreshDuration),
        codeDuration: numeric("Authorization code (seconds)",c?.codeDuration)
      };
      fields.description.value = c?.description || "";
      fields.description.rows = 2;
      fields.description.maxLength = fields.origins.maxLength = 4000;
      fields.name.maxLength = fields.email.maxLength = 255;
      fields.support.maxLength = fields.redirect.maxLength = 2000;
      fields.name.required = fields.email.required = true;
      fields.profile.value = c ? profileOf(c)[0] : "machine";
      fields.profile.disabled = Boolean(c);
      const help = note("");
      const redirect = field("Redirect URI *",fields.redirect);
      const refresh = field("Refresh token (seconds)",fields.refreshDuration);
      const code = field("Authorization code (seconds)",fields.codeDuration);
      function setProfile() {
        const machine = fields.profile.value === "machine";
        redirect.hidden = refresh.hidden = code.hidden = machine;
        fields.redirect.required = !machine;
        fields.redirect.disabled = fields.refreshDuration.disabled = fields.codeDuration.disabled = machine;
        help.textContent = machine ? "Server to server · confidential" : fields.profile.value === "public"
          ? "Public app · PKCE required" : "Web app · confidential";
      }
      fields.profile.addEventListener("change",setProfile);
      setProfile();
      for (const element of Object.values(fields)) {
        element.addEventListener("input",changed);
        element.addEventListener("change",changed);
      }
      main.append(group("rw-form-grid",field("Client name *",fields.name),field("Support email *",fields.email),
        group("rw-profile",field("Grant type",fields.profile),help),redirect),field("Description",fields.description));
      const roles = assignments("Roles","Direct grants to this client.",data.rolesUrl,data.roles,c?.roles,changed);
      const privileges = assignments("Privileges","Privileges available as OAuth scopes.",data.privilegesUrl,
        data.privileges,c?.privileges,changed);
      const more = el("details","rw-more");
      more.append(el("summary","","URLs and token lifetimes"),
        group("rw-form-grid",field("Support URL",fields.support),
          group("rw-profile",field("Allowed origins",fields.origins),note("Separate origins with commas."))),
        group("rw-token-grid",field("Access token (seconds)",fields.tokenDuration),refresh,code));
      main.append(group("rw-form-grid",roles.box,privileges.box),more);
      if (c) remove = button("Delete client",async () => {
        if (dirty || !await confirmChange("Delete "+c.name+"?",
          "Remove the registration and its assignments. Existing tokens may still work briefly.","Delete client")) return;
        await write("DELETE_CLIENT",{id:c.id,rev:c.rev},() => {
          chosen = undefined;
          query = "";
        },"Client deleted.");
      },"rw-danger");
      const save = button(c ? "Save changes" : "Register client",async () => {
        const values = {};
        for (const [key,control] of Object.entries(fields)) {
          if (!control.checkValidity()) {
            if (more.contains(control)) more.open = true;
            control.reportValidity();
            return;
          }
          values[key] = control.value;
        }
        const payload = clientChange(c,values,roles.values(),privileges.values());
        if (!await confirmChange(c ? "Save changes to "+c.name+"?" : "Register "+payload.name+"?",
          "Apply " + payload.roles.length + " direct role" + (payload.roles.length === 1 ? "" : "s") +
          " and " + payload.privileges.length + " privilege" + (payload.privileges.length === 1 ? "" : "s") +
          ". Review the selections before granting access.",c ? "Save changes" : "Register client")) return;
        await write("SAVE_CLIENT",payload,result => {
          query = "";
          return result.id;
        },c ? "Client updated." : "Client registered.");
      },"rw-primary");
      const buttons = bar(save);
      if (c || clients.length) buttons.prepend(button(c ? "Reset" : "Cancel", () => open(c || clients[0],true)));
      panel.append(main,group("rw-client-actions",remove || note("* Required fields"),buttons));
      if (focus && !c) fields.name.focus();
    }
    search.addEventListener("input",paintList);
    open(clients.find(c => c.id===chosen) || (chosen==="" ? null : clients[0]));
  });
}
