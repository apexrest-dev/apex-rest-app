# Implementation and verification

## Installation

The local TEST deployment is REST Workshop 10001, alias `REST-WORKSHOP`, workspace and schema `APEXREST_262_TEST`, Oracle Free `FREEPDB1`. Its existing ORDS listener is bound to loopback port 8080. The test target runs APEX 26.2.0 and ORDS 26.3.2. The APEXlang profile is 26.2 with MMD `26.2.0+3479` and SQLcl `26.3.0.260.1620`.

The application contains 17 pages including global and login, 47 regions, 76 items, 42 buttons and 32 processes. Two invoker-rights packages implement the write and import paths. No installation action publishes a REST service or creates an APEX user.

## Evidence

| Check | Result |
| --- | --- |
| APEXlang | SQLcl accepted the source directory and ZIP. Compiler errors and warnings were zero. |
| Server | Full import succeeded. Both package specifications and bodies were VALID. A final APEXREST comparison reported zero local or server changes and no conflicts against the import checkpoint. |
| Access | A workspace administrator and an unlocked non-admin developer passed the scheme. An independent APEX session for a synthetic user without workspace membership was denied. Session state protection was enabled. Idle and maximum lifetimes were 1,800 and 28,800 seconds. |
| SQL and PL/SQL | 58 parse checks passed. The check covers page queries, LOVs, process blocks, navigation, authorization and supporting-object detection. |
| APEX session | Executed installed processes using APEX_EXEC for module, template, handler, parameter, role, privilege and sample maintenance. Re-read a 43,029-character handler. Fetched 13 card/report queries and the menu with all three service levels present. |
| ORDS | 17 assertions passed, covering child preservation, stale edits, duplicate definitions, roles, privilege patterns, CORS, SQL and JSON round trips and rollback. A separate disposable view verified AutoREST registration, alias change and removal. The view and test definitions were removed. |
| HTTP | The local entry point redirected to the APEX login form and returned HTTP 200 with a fresh cookie jar. APEX static assets were reachable. |
| Live ORDS route | Published a temporary GET handler on the existing loopback listener. The anonymous request returned 200 with the expected JSON greeting. Its OpenAPI 3.0.0 description returned 200. Assigning a module privilege with a role changed the anonymous response to 401. Removing the test definitions produced 404. The test module, privilege and role were absent on readback. |
| Packaging | The App Builder archive and standard SQL export contain five installation steps and five upgrade steps. The source matches the ZIP. Oracle produced the SQL export from the installed application. All ten decoded scripts, names and execution sequences match the archive. A rebuild from the staged files reproduced the ZIP byte for byte and passed SQLcl validation. |

CodeScan is advisory and separate from the compiler. Page 108 permits repeated downloads without resubmitting a mutation. Write pages disable duplicate submissions. The SQLcl advisory list also contains PL/SQL style and SQL suggestions. Authentication, checksums and substitution defaults have known scanner limitations. Runtime access and session settings were checked independently.

## Browser verification

On the local test installation, a temporary end user was denied access and a non-admin workspace developer could sign in and sign out. The developer opened all 15 functional pages. The sample, navigation tree, report search, repeated saves, duplicate method prevention, ETag validation, parameter validation and role deletion checks were exercised. Testing included a 43,239-character multiline handler, Unicode text, the expanded editor, keyboard navigation and a narrow viewport.

The browser exported an unpublished module to SQL and JSON, rejected a duplicate, and imported renamed copies in both formats. The definitions and parameters matched on readback. The privilege editor showed the highlighted and assigned roles and modules on a narrow screen. The test definitions, sessions and accounts were removed.

Schema and AutoREST browser checks covered their forms without changing access. Publishing with CORS was not exercised in the browser. For other outstanding checks, see [next actions](next-actions.md).

## Repeat checks

From the repository root, build and run the offline checks in the README. On the reference local TEST installation, the following commands issue live Oracle calls. Review the installed code and the saved SQLcl alias before running them. Use a fresh SQLcl process per session check.

```sh
python3 tests/parse.py | sql -S -L -name apexrest-262-test
printf '@tests/denied.sql\nexit\n' | sql -S -L -name apexrest-262-test
printf '@tests/session.sql\nexit\n' | sql -S -L -name apexrest-262-test
printf '@tests/ords.sql\nexit\n' | sql -S -L -name apexrest-262-test
```

When a non-admin developer with full schema access is present, also run `@tests/developer.sql` in a fresh session. The session check uses a local administrator session to run installed APEX processes. Check both the diagnostic output and SQLcl exit status. The write checks rely on ORDS participating in the caller's transaction. Run them only in a test schema.

## Refresh deliverables

1. Edit the native pages and the two package sources. Run `python3 scripts/package.py`. The generated install and upgrade files are ignored. They belong in the ZIP and the deployed application.
2. With the desired TEST identity verified and an authorized change, review the APEXREST plan, then apply it using its backup and drift safeguards. Refresh any Oracle-normalized files before further edits and compare the readback. Repeat the checks above.
3. Export into a new empty directory to avoid SQLcl suffixing an existing filename. Use `apex export -applicationid 10001 -dir dist/export -expType SQL -expSupportingObjects Y` in the same workspace. Verify the app ID, owner, pages, security and supporting scripts. Copy the unchanged Oracle export to `install/f10001.sql`.
4. Rebuild the ZIP and run `python3 tests/check.py` again. The standard export includes test workspace defaults. App Builder maps these when importing into another workspace.
