# Implementation and verification

## Installation

The local TEST deployment is REST Workshop 2.0.0, application 10001, alias `REST-WORKSHOP`, workspace and schema `APEXREST_262_TEST`, Oracle Free `FREEPDB1`. Its existing ORDS listener is bound to loopback port 8080. The test target runs APEX 26.2.0 and ORDS 26.3.2. The APEXlang profile is 26.2 with MMD `26.2.0+3479` and SQLcl `26.3.0.260.1620`.

The application contains 21 pages including global and login, 49 regions, 80 items, 47 buttons and 42 processes. Page 200, API Explorer, is the home destination. Page 100, Overview, retains four linked counts and a searchable report. There are no chart regions. Three invoker-rights packages implement definition changes, import and access management. No installation action publishes a REST service or creates an APEX user.

## Evidence

| Check | Result |
| --- | --- |
| APEXlang | SQLcl accepted the source directory and ZIP. Compiler errors and warnings were zero. |
| Server | Full import succeeded. All three package specifications and bodies were VALID. A final APEXREST comparison reported zero local or server changes and no conflicts against the import checkpoint. |
| Access | A workspace administrator and an unlocked non-admin developer passed the scheme. An independent APEX session for a synthetic user without workspace membership was denied. Session state protection was enabled. Idle and maximum lifetimes were 1,800 and 28,800 seconds. |
| SQL and PL/SQL | 63 parse checks passed. The check covers page queries, LOVs, process blocks, navigation, authorization and supporting-object detection. |
| APEX session | Executed installed processes using APEX_EXEC for module, template, handler, parameter, role, privilege and sample maintenance. Re-read a 43,029-character handler. Fetched 13 card/report queries and the menu with all three service levels present. Installed the unpublished sample through both page 100 and page 200 in a rolled-back session. |
| ORDS | 17 assertions passed, covering child preservation, stale edits, duplicate definitions, roles, privilege patterns, CORS, SQL and JSON round trips and rollback. A separate disposable view verified AutoREST registration, alias change and removal. The view and test definitions were removed. |
| HTTP | The local entry point redirected to the APEX login form and returned HTTP 200 with a fresh cookie jar. APEX static assets were reachable. |
| Live ORDS route | Published a temporary GET handler on the existing loopback listener. The anonymous request returned 200 with the expected JSON greeting. Its OpenAPI 3.0.0 description returned 200. Assigning a module privilege with a role changed the anonymous response to 401. Removing the test definitions produced 404. The test module, privilege and role were absent on readback. |
| Access management | 28 Oracle assertions passed for PAR issuance, expiry, revocation, stale changes, assignment replacement, confidential and public client registration, validation, deletion and rollback. Rotation was exercised separately through Chrome. |
| Browser tool unit tests | 26 Node tests cover JSON and path handling, source binds, request construction, redaction, response limits, checks, the grid preference, PAR links, OAuth profiles and credential transport. The tests use local fixtures. |
| Packaging | The App Builder archive and standard SQL export contain seven installation steps and seven upgrade steps. The source matches the ZIP. Oracle produced the SQL export from the installed application. All fourteen decoded scripts, names and execution sequences match the archive. Every static file in the SQL export, including the browser bundle, logo, icons and fonts, matches its source bytes. A rebuild from the staged files reproduced the ZIP byte for byte and passed SQLcl validation. |

CodeScan is advisory and separate from the compiler. Page 108 permits repeated downloads without resubmitting a mutation. Write pages disable duplicate submissions. The SQLcl advisory list also contains PL/SQL style and SQL suggestions. Authentication, checksums and substitution defaults have known scanner limitations. Runtime access and session settings were checked independently.

## Access verification in Chrome

The [2.0.0 Playwright report](screenshots/access-verification.png) covers eight live checks against the same protected `GET /catalog/products/APX-42`. The [PAR walkthrough](developer-tools.md#verify-a-generated-link) and [client credentials walkthrough](developer-tools.md#verify-client-credentials-in-api-explorer) show the steps and responses. The screenshots use a disposable client and sample data. The checks below also include earlier development runs.

A non-admin developer used the installed application on the loopback ORDS listener. An APEX end user was denied. No production service or third-party identity provider was involved.

- The handler editor and API Explorer both opened the selected handler on page 220. Cancelling created no PAR. A protected GET returned 401 without access, 200 through a newly issued URL, and 401 after revocation. A second link expired after two seconds, returned 401 and could be removed. Filtering, searching and cancellation of revocation were exercised.
- Page 230 registered a client with a role and a privilege. The client secret obtained a token at `/oauth/token` and that token returned 200 from the protected GET. After rotation the old secret returned 401, the new secret obtained a token and the new token returned 200. After removing the grants, a freshly issued token returned 401 from the same handler.
- With a 40-second token lifetime, one previously authorized bearer token still returned 200 at 22 seconds after rotation and 401 at 30 seconds. The replacement token returned 200 at the latter check. This observation is specific to the local listener.
- Confidential authorization code registration preserved callback, origins and lifetimes. Public PKCE registration blocked an insecure redirect and offered no secret action. A concurrent rename caused a stale update to be rejected. Client searches, selection, edits and deletion worked.
- The one-time dialogs started masked. Show, hide and close were exercised. New values were absent from the document, URL and browser storage after dismissal. Issuance responses carried `Cache-Control: no-store`. Both pages fit at 375 and 1440 pixels. The OAuth registration form also fit at 320, 720 and 980 pixels.
- The browser checks removed the temporary accounts, routes, PARs, clients, roles and privileges. Registration was verified for both authorization code profiles. A full third-party authorization code exchange was outside these checks.

## Browser verification

The following observations were made in the in-app browser against the installed application during development. The [release screenshots](screenshots/) were captured separately in Chrome on local TEST. No live business data was used.

- An APEX end user was denied access. A non-admin workspace developer could sign in, open the 17 original functional pages and sign out. A fresh entry, repeat sign-in and a login tab reloaded after a full import all opened **API Explorer**. The logo cleared the selected module. The two hidden selectors use request storage and still require session checksums.
- The Explorer showed the schema status, unpublished sample and request preview. Module scope, search, empty search results, reset, source and details were exercised. **Install Sample** created the unpublished greeting definition after confirmation. The new-module, import and schema links worked. **Overview** displayed its report without charts.
- The browser exercised repeated saves, duplicate method prevention, ETag and parameter validation, role deletion checks, the navigation tree, report search, keyboard navigation and a Unicode CLOB of 44,417 characters. Testing included the highlighted source editor, snippet insertion, change review, bind navigation, the plain text fallback and JSON inspection.
- Temporary loopback handlers returned HTTP 200 for GET with a Unicode path, query and header, and HTTP 201 for a confirmed POST with JSON. The tester blocked malformed JSON and honored a cancelled confirmation. Response checks produced both passing and failing results, including a one-unit difference in a 16-digit integer. The browser compared consecutive JSON responses and exercised **Use as check** and cURL redaction. The routes returned 404 after cleanup.
- The browser exported an unpublished module to SQL and JSON, rejected a duplicate, and imported renamed copies in both formats. The definitions and parameters matched on readback. The privilege editor showed the highlighted and assigned roles and modules on a narrow screen.
- The APEXREST login, header, navigation and tool layouts were checked on desktop and narrow screens. The controls wrapped inside the module form. **Grid** changed the background without clearing an entered path value. The preference survived login. The test definitions, sessions and accounts were removed.

Schema and AutoREST browser checks covered their forms without changing access. Publishing with CORS was not exercised in the browser. For other outstanding checks, see [next actions](next-actions.md).

## Repeat checks

From the repository root, build and run the offline checks in the README. On the reference local TEST installation, the following commands issue live Oracle calls. Review the installed code and the saved SQLcl alias before running them. Use a fresh SQLcl process per session check.

```sh
python3 tests/parse.py | sql -S -L -name apexrest-262-test
printf '@tests/denied.sql\nexit\n' | sql -S -L -name apexrest-262-test
printf '@tests/session.sql\nexit\n' | sql -S -L -name apexrest-262-test
printf '@tests/ords.sql\nexit\n' | sql -S -L -name apexrest-262-test
printf '@tests/access.sql\nexit\n' | sql -S -L -name apexrest-262-test
```

When a non-admin developer with full schema access is present, also run `@tests/developer.sql` in a fresh session. The session check uses a local administrator session to run installed APEX processes. Check both the diagnostic output and SQLcl exit status. The SQL checks rely on rollback and omit the committing rotation call. Run them only in a test schema. For rotation use a separate disposable client and remove it after checking both old and new credentials.

## Refresh deliverables

1. Edit the relevant pages, package sources or browser tools. Rebuild the JavaScript if the editor sources changed. Run `python3 scripts/package.py`. The generated install and upgrade files are ignored. They belong in the ZIP and the deployed application.
2. With the desired TEST identity verified and an authorized change, review the APEXREST plan, then apply it using its backup and drift safeguards. Refresh any Oracle-normalized files before further edits and compare the readback. Repeat the checks above.
3. Export into a new empty directory to avoid SQLcl suffixing an existing filename. Use `apex export -applicationid 10001 -dir dist/export -expType SQL -expSupportingObjects Y` in the same workspace. Verify the app ID, owner, pages, security and supporting scripts. Copy the unchanged Oracle export to `install/f10001.sql`.
4. Match the README release and installer links to the version in `application.apx`. Rebuild the ZIP and run `python3 tests/check.py` again. The standard export includes test workspace defaults. App Builder maps these when importing into another workspace.
