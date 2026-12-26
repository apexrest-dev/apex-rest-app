"""Check source, APEXlang archive and standard SQL export without an Oracle connection."""
import json
import re
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
src = root / "app/src/apex/rest-workshop"
install = root / "install"
config = json.loads((root / "app/apexrest.json").read_text())
assert config["toolchain"]["profile"] == "26.2"
assert config["environments"]["test"]["applicationId"] == 10001
assert json.loads((src / "deployments/default.json").read_text())["app"]["id"] == 10001
assert json.loads((src / ".apex/apexlang.json").read_text())["mmdVersion"] == "26.2.0+3479"
expected = {0, 100, 105, 108, 109, 110, 120, 130, 140, 145, 150, 160, 170, 180, 190, 194, 200, 210, 220, 230, 9999}
pages = {int(p.name[1:6]): p.read_text() for p in (src / "pages").glob("*.apx")}
assert set(pages) == expected
app = (src / "application.apx").read_text()
release = re.search(r"^    version: Release (\d+\.\d+\.\d+)$", app, re.M)
assert release, "Set the REST Workshop release in application.apx"
version = release[1]
readme = (root / "README.md").read_text()
release_url = "https://github.com/apexrest-dev/apex-rest-app/releases"
assert f"({release_url}/tag/v{version})" in readme, "Link the current release from README.md"
for filename in ("f10001.sql", "rest-workshop-10001.zip"):
    assert f"({release_url}/download/v{version}/{filename})" in readme, filename
assert "scheme: @administration-rights" in app
assert re.search(r"homeUrl: \{\s*page: 200\s*\}", app)
assert all(f"#APP_FILES#{name}" in app for name in
           ("brand/apexrest-logo.svg", "brand/apexrest-symbol.svg", "fonts/fonts.css", "apexrest.css", "paper.js"))
assert "#APP_FILES#brand/apexrest-logo.svg" in pages[9999]
assert not any("type: chart" in page for page in pages.values())
assert "'API Explorer', 200" in (src / "shared-components/lists/navigation-menu.apx").read_text()
assert "pageNumber: 200" in (src / "shared-components/breadcrumbs/breadcrumb.apx").read_text()
for n in [100, 200]:
    assert f"rest_workshop_api.install_sample(:P{n}_SAMPLE_ID)" in pages[n]
    assert "requiresConfirmation: true" in pages[n]
ids = re.findall(r' id="(rw-[\w-]+)"', pages[200])
assert len(set(ids)) == len(ids) and {"rw-context", "rw-actions", "rw-start", "rw-explorer"} <= set(ids)
assert "scheme: @oracle-apex-accounts" in (src / "application.apx").read_text()
auth = (src / "shared-components/authorizations.apx").read_text()
for rule in ("apex_authentication.is_authenticated", "u.workspace_id = a.workspace_id",
             "u.user_name = :APP_USER", "u.account_locked = 'No'", "u.is_application_developer = 'Yes'",
             "u.is_admin = 'Yes'", "u.available_schemas", "evaluationType: always"):
    assert rule in auth, rule
assert "current_user_in_group" not in auth
assert "authentication: public" in pages[9999]
access_callbacks = {
    220: {"LIST_PARS", "GENERATE_PAR", "REVOKE_PAR"},
    230: {"LIST_CLIENTS", "SAVE_CLIENT", "ISSUE_SECRET", "DELETE_CLIENT"},
}
nav = (src / "shared-components/lists/navigation-menu.apx").read_text()
for number, actions in access_callbacks.items():
    page = pages[number]
    assert f",{number},null," in nav
    assert page.count("point: ajaxCallback") == len(actions)
    for action in actions:
        assert page.count(f"name: {action}\n") == 1
        assert page.count(f"begin rest_workshop_access.ajax('{action}'); end;") == 1
    assert "authentication: public" not in page
assert "P220_ID: &P140_ID." in pages[140]
assert "apex_json.write('parUrl',edit_url(220,r.id))" in pages[200]
assert "sessionStateProtection: checksumRequiredSessionLevel" in pages[220]
assert "storage: request" in pages[220]
mappings = []
counts = Counter()
for number, page in pages.items():
    if number not in (0, 9999):
        assert "authentication: public" not in page
        assert "authorizationScheme: @administration-rights" in page.split("    region ", 1)[0]
        if number != 108:
            assert "enableDuplicatePageSubmissions: false" in page, number
    buttons = re.findall(r"^    button ([\w-]+) \(", page, re.M)
    for button in re.findall(r"whenButtonPressed: @([\w-]+)", page):
        assert button in buttons, (number, button)
        block = page.split(f"    button {button} (", 1)[1].split("\n    )", 1)[0]
        # An unsaved-change prompt after a successful submit can interrupt
        # the redirect and leave the browser holding a spent submission ID.
        assert "warnOnUnsavedChanges: doNotCheck" in block, (number, button)
    for name in re.findall(r"^ +page: (\d+)$", page, re.M):
        assert int(name) in pages, (number, name)
    for key in re.findall(r"^ +(P\d+_\w+): ", page, re.M):
        owner = int(key[1:].split("_")[0])
        assert f"pageItem {key} (" in pages[owner], key
    for process in re.findall(r"^    process .*?^    \)", page, re.M | re.S):
        if number != 9999:
            assert "authorizationScheme: @administration-rights" in process, number
            if "point: ajaxCallback" in process:
                if number in access_callbacks:
                    action = re.search(r"name: (\w+)\n", process)[1]
                    assert action in access_callbacks[number]
                    assert f"plsqlCode: begin rest_workshop_access.ajax('{action}'); end;" in process
                else:
                    assert number == 200 and re.search(r"name: (?:LIST_ROUTES|GET_ROUTE)\n", process)
                    assert "from user_ords_handlers" in process
                    assert not re.search(r"(?i)\b(update|insert|delete|execute|commit|rollback)\b", process)
            elif "point: beforeHeader" not in process:
                assert "whenButtonPressed: @" in process, number
    mappings += re.findall(r"executionMappingIdentifier: (\d+)", page)
    counts.update(re.findall(r"^    (pageItem|process|button|region) ", page, re.M))
assert len(set(mappings)) == len(mappings) == counts["process"]
assert "dataType: clob" in pages[140] and "storage: request" in pages[140]
for number, entry in [(130, "etag"), (140, "handler"), (200, "explorer"), (210, "jsonTools"),
                      (220, "pars"), (230, "clients")]:
    page = pages[number]
    assert page.count("    javaScript {") == page.count("    css {") == 1
    assert "fileUrls: #APP_FILES#workshop.js" in page and "fileUrls: #APP_FILES#workshop.css" in page
    assert f"RestWorkshop.{entry}();" in page
assert pages[200].count("point: ajaxCallback") == 2
# The public home destination must not carry a session checksum. Scope and
# handler selection survive only for the signed request that opened them.
for name in ["P200_ID", "P200_MODULE"]:
    item = pages[200].split(f"pageItem {name} (", 1)[1].split("\n    )", 1)[0]
    assert "storage: request" in item and "sessionStateProtection: checksumRequiredSessionLevel" in item
assert "    process " not in pages[210]
for page in (130,140):
    assert "htmlDomId: rw-save-native" in pages[page]
for script in (root / "app/src/database/packages").glob("*.sql"):
    code = script.read_text().lower()
    assert "authid current_user" in code
    assert not re.search(r"execute\s+immediate|dbms_sql\.|^\s*commit\s*;|ords_metadata\.|wwv_flow_", code, re.M)
access = (root / "app/src/database/packages/0030__rest_workshop_access.sql").read_text().lower()
for rule in ["ords_par.define_for_handler", "ords_par.revoke_par_by_alias", "ords_par.par_expiration_by_alias",
             "ords_security.register_client", "ords_security.update_client", "ords_security.rotate_client_secret",
             "ords_security.grant_client_role", "ords_security.revoke_client_role", "ords_security.delete_client",
             "apex_authorization.is_authorized('administration rights')", "apex_authentication.is_authenticated",
             "p_http_cache=>false", "apex_application.g_x02=request_key", "p_revoke_sessions=>true"]:
    assert rule in access, rule
assert not re.search(r"\bclient_secret(?:_2)?\b|\bdbms_output\b|\bapex_debug\b|set_session_state",access)
for name in ["access", "access-model", "clients", "pars"]:
    js = (root / f"editor/src/{name}.mjs").read_text()
    assert not re.search(r"innerHTML|sessionStorage|localStorage|console\.|document\.cookie|\.insertAdjacentHTML",js)
assert "REST_WORKSHOP_ACCESS" in (src / "supporting-objects/supporting-objects.apx").read_text()
assert "drop package rest_workshop_access;" in (src / "supporting-objects/deinstall-script.sql").read_text()
supporting = {}
with ZipFile(install / "rest-workshop-10001.zip") as archive:
    assert archive.testzip() is None
    paths = {f.relative_to(src).as_posix() for f in src.rglob("*") if f.is_file() and f.name != ".DS_Store"}
    assert paths == set(archive.namelist())
    for name in paths:
        assert archive.read(name) == (src / name).read_bytes(), name
    for operation in ("install", "upgrade"):
        base = f"supporting-objects/{operation}-scripts"
        scripts = re.findall(r'Script "([^"]+)" .*?sequence: (\d+).*?contentFile: (\S+)',
                             archive.read(base + ".apx").decode(), re.S)
        assert sorted(int(seq) for _, seq, _ in scripts) == [10, 20, 30, 40, 50, 60, 70]
        for name, sequence, filename in scripts:
            supporting[operation.upper(), name, sequence] = archive.read(base + "/" + filename).decode()
sql = (install / "f10001.sql").read_text()
assert re.findall(r"^,p_flow_version=>'([^']+)'$", sql, re.M) == [f"Release {version}"], \
    "Export the matching REST Workshop version from APEX"
for expected_sql in ("p_default_application_id=>10001", "p_home_url=>'f?p=&APP_ID.:200:&SESSION.::&DEBUG.'",
                     "#APP_FILES#brand/apexrest-logo.svg", "#APP_FILES#paper.js", "p_release=>'26.2.", "p_data_type=>'CLOB'",
                     "p_page_protection_enabled_y_n=>'Y'", "p_scheme_type=>'NATIVE_APEX_ACCOUNTS'",
                     "p_button_name=>'RESET_SAMPLE'", "rest_workshop_import.read_sql",
                     "u.is_application_developer = ''Yes''", "u.available_schemas", "APEX developer username",
                     "p_process_name=>'GET_ROUTE'", "p_process_name=>'LIST_ROUTES'",
                     "RestWorkshop.handler();", "RestWorkshop.etag();", "RestWorkshop.explorer();",
                     "RestWorkshop.jsonTools();", "p_button_name=>'TEST_HANDLER'",
                     "RestWorkshop.pars();", "RestWorkshop.clients();", "p_button_name=>'CREATE_PAR'",
                     *(f"p_process_name=>'{action}'" for actions in access_callbacks.values() for action in actions)):
    assert expected_sql in sql, expected_sql
# Oracle stores each static file as an indexed hex stream. Compare all
# distributed assets, including JS and CSS, against their authored bytes.
assets = src / "shared-components/static-files"
copied = {}
for block in sql.split("prompt --application/shared_components/files/")[1:]:
    data, properties = block.split("wwv_flow_imp_shared.create_app_static_file(", 1)
    name = re.search(r"p_file_name=>'([^']+)'", properties)[1]
    chunks = re.findall(r"^wwv_flow_imp\.g_varchar2_table\((\d+)\) := '([0-9A-F]+)';$", data, re.M)
    assert [int(i) for i, _ in chunks] == list(range(1, len(chunks) + 1))
    copied[name] = bytes.fromhex("".join(chunk for _, chunk in chunks))
assert copied.keys() == {p.relative_to(assets).as_posix() for p in assets.rglob("*")
                         if p.is_file() and p.name != ".DS_Store"}
for name, data in copied.items():
    assert data == (assets / name).read_bytes(), name
assert b"@codemirror/lang-sql" in copied["workshop.js"] and b"MIT License" in copied["workshop.js"]
for name in re.findall(rb"url\(\./([a-z0-9.-]+\.woff2)\)", copied["fonts/fonts.css"]):
    assert copied["fonts/" + name.decode()].startswith(b"wOF2")
assert len([f for f in copied if f.endswith(".woff2")]) == 16
for name in ("Manrope", "IBM-Plex-Mono"):
    assert b"SIL OPEN FONT LICENSE" in copied[f"fonts/OFL-{name}.txt"]
for size in (32, 144, 192, 256, 512):
    rounded = "-rounded" if size in (144, 256) else ""
    pixels = copied[f"icons/app-icon-{size}{rounded}.png"]
    assert pixels[16:24] == size.to_bytes(4, "big") * 2
assert b"background-image: var(--ar-grid);" in copied["apexrest.css"]
assert b"rw-paper-toggle" in copied["paper.js"]
assert "NATIVE_JET_CHART" not in sql
for block in sql.split("wwv_flow_imp_page.create_page_process(")[1:]:
    definition = block.split("\n);", 1)[0]
    if "p_process_point=>'ON_DEMAND'" in definition:
        assert "p_security_scheme=>wwv_flow_imp.id(" in definition
# SQLcl splits each script across indexed fragments and interleaves line-feed
# expressions. Compare the decoded text, name and order to the APEXlang ZIP.
exported = {}
for block in sql.split("prompt --application/deployment/install/")[1:]:
    source, meta = block.split("wwv_flow_imp_shared.create_install_script(", 1)
    name, sequence, operation = re.search(
        r"p_name=>'([^']+)'\n,p_sequence=>(\d+)\n,p_script_type=>'(INSTALL|UPGRADE)'", meta
    ).groups()
    fragments = re.findall(r"^wwv_flow_imp\.g_varchar2_table\((\d+)\) := (.*?);$", source, re.M | re.S)
    assert [int(index) for index, _ in fragments] == list(range(1, len(fragments) + 1))
    parts = []
    for _, fragment in fragments:
        lines = fragment.split("||wwv_flow.LF||\n")
        assert all(re.fullmatch(r"'(?:''|[^'])*'", line) for line in lines), name
        parts.append("\n".join(line[1:-1].replace("''", "'") for line in lines))
    key = operation, name, sequence
    assert key not in exported
    exported[key] = "".join(parts)
assert exported.keys() == supporting.keys()
for key in supporting:
    assert exported[key] == supporting[key], key
for label, count in (("Pages", len(pages)), ("Items", counts["pageItem"]), ("Regions", counts["region"]),
                     ("Processes", counts["process"]), ("Buttons", counts["button"])):
    assert int(re.search(rf"^-- +{label}: +(\d+)", sql, re.M).group(1)) == count, label
print(f"Verified app 10001 release {version} with {len(pages)} pages, {counts['process']} processes and both import formats.")
