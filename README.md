<img src="app/src/apex/rest-workshop/shared-components/static-files/brand/apexrest-logo.svg" alt="APEXREST" width="184">

# REST Workshop for Oracle APEX

Manage Oracle REST Data Services (ORDS) in your APEX workspace. Find a route, edit SQL or PL/SQL, test responses, issue time-limited links and manage OAuth 2.0 clients in one application.

Oracle [removed the RESTful Services editor from SQL Workshop in APEX 26.2](https://docs.oracle.com/en/database/oracle/apex/26.2/htmrn/desupported-features.html). REST Workshop brings that workflow back as a standalone, open-source APEX application. It works with the ORDS definitions already in your parsing schema.

[**Release 2.0.0**](https://github.com/apexrest-dev/apex-rest-app/releases/tag/v2.0.0) · **Application 10001** · **APEX 26.2** · **REST-WORKSHOP** · [Apache-2.0](LICENSE)

[Download SQL](https://github.com/apexrest-dev/apex-rest-app/releases/download/v2.0.0/f10001.sql) · [Download APEXlang ZIP](https://github.com/apexrest-dev/apex-rest-app/releases/download/v2.0.0/rest-workshop-10001.zip) · [Install](#install) · [Developer guide](docs/developer-tools.md) · [Feature map](docs/reference.md)

> [!TIP]
> **New in 2.0.0** · [Generate and verify a PAR](#generate-and-verify-a-par) · [Manage OAuth 2.0 clients](#register-and-verify-an-oauth-20-client) · [See the eight live checks](#access-test-results)

![API Explorer home with the current schema, an unpublished GET example and shortcuts to modules, JSON Tools and Overview](docs/screenshots/home-grid.jpg)

## New in 2.0.0

REST Workshop can now issue **pre-authenticated requests (PARs)** and manage **OAuth 2.0 clients**. We tested both on the same protected `GET /catalog/products/APX-42`. Without credentials, ORDS returned `401`.

### Generate and verify a PAR

In **API Explorer**, choose **Generate PAR**, set the lifetime and confirm. Copy the URL before closing the dialog. We replaced `:sku` with `APX-42` and called the URL without cookies or a bearer token. The live link returned `200` with the requested SKU. Both the expired link and the revoked link returned `401`.

| 1 · Copy the generated link | 2 · Check expiry and revoke access |
| --- | --- |
| [![PAR generated for a protected GET. The URL stays hidden until the developer chooses Show.](docs/screenshots/par-generated.jpg)](docs/screenshots/par-generated.jpg) | [![PAR Links shows one active link with a countdown and Revoke, plus an expired link with Remove.](docs/screenshots/par-links.jpg)](docs/screenshots/par-links.jpg) |

A PAR authorizes the handler, including other values of its path parameters. Treat the URL like a password. [Follow the PAR walkthrough](docs/developer-tools.md#generate-and-revoke-par-links).

### Register and verify an OAuth 2.0 client

In **OAuth Clients**, register a client, assign its roles and privileges, then choose **Issue secret**. Exchange the client credentials at the ORDS token endpoint. Enter the access token under **API Explorer → Authentication** and send the same GET. Both response checks passed for HTTP `200` and `$.sku` equal to `"APX-42"`.

| 1 · Assign the role and privilege | 2 · Check the response with a bearer token |
| --- | --- |
| [![Registering catalog.sync with the catalog.reader role and catalog.read privilege.](docs/screenshots/oauth-clients.jpg)](docs/screenshots/oauth-clients.jpg) | [![API Explorer shows a bearer token is set and both HTTP 200 and the JSON value passed. Open the full response.](docs/screenshots/oauth-checks.jpg)](docs/screenshots/oauth-verified.jpg) |

You can also configure authorization code clients, including public clients with PKCE. Use HTTPS outside loopback and store credentials securely. Previously issued access tokens can keep working briefly after secret rotation. [Follow the OAuth walkthrough](docs/developer-tools.md#manage-oauth-20-clients).

### Access test results

All eight checks passed against local ORDS 26.3.2. After rotation, the token endpoint rejected the old secret with `401`. Once we removed the client’s grants, ORDS still issued a fresh token, but the protected GET returned `401`.

[![Playwright report for eight live PAR and OAuth checks, including expiry, revocation, secret rotation and removal of client grants.](docs/screenshots/access-verification.png)](docs/screenshots/access-verification.png)

## Install

**Upgrading from 1.0?** Choose **Upgrade Supporting Objects** to install the new `REST_WORKSHOP_ACCESS` package. Check that the target ORDS installation exposes `ORDS_PAR` and `ORDS_SECURITY`.

1. Choose a development or test workspace and the parsing schema that owns your ORDS definitions. Check that ID **10001**, alias **REST-WORKSHOP** and the package names below are available. Back up an existing installation before upgrading.
2. In **App Builder → Import**, upload [f10001.sql](install/f10001.sql) as an application. Review the target workspace and parsing schema in the wizard. Keep application ID **10001**.
3. Select **Install Supporting Objects** or **Upgrade Supporting Objects**. This creates or replaces `REST_WORKSHOP_API`, `REST_WORKSHOP_IMPORT` and `REST_WORKSHOP_ACCESS`. The schema needs `CREATE PROCEDURE`, access to the `USER_ORDS_*` views and execution rights on the public ORDS and APEX APIs, including `ORDS_PAR` and `ORDS_SECURITY`. The [access features](docs/reference.md#access-management) were verified with ORDS 26.3.2. The application creates no tables.
4. Sign in with an unlocked [APEX Accounts](https://docs.oracle.com/en/database/oracle/apex/26.2/apxdc/authenticating-access-apex-accounts.html) **developer** or **workspace administrator** account. In **Schema**, check the ORDS alias and catalog access settings.

The [APEXlang ZIP](install/rest-workshop-10001.zip) is an alternative to the SQL export. It contains the same application and supporting objects. APEXlang import requires [ORDS 26.3 or later](https://docs.oracle.com/en/database/oracle/apex/26.2/htmdb/importing-export-files.html). Install one format.

> [!IMPORTANT]
> Keep the workshop on a protected network. A developer can define code that runs with the parsing schema's privileges. Access requires all schemas mapped to this workspace because the public APEX view exposes only the number available to an account. A single-schema workspace is the simplest arrangement. End users cannot administer services.

## Try a service

1. On a new installation with no endpoints, choose **Install Sample** in **API Explorer**. You can also find it on **Overview**. Confirm to create the unpublished module `workshop.sample`.
2. Choose **Explore APIs**. Select `GET /workshop-sample/greeting/:name` and enter a name to preview the encoded URL. Review the query under **Source** and the bindings under **Details**.
3. Open **Edit handler** to change the source. Save, then use **Test Handler** to reopen the saved definition. The APEXREST logo returns to all endpoints.
4. Before publishing, review the base path, CORS origins and endpoint privileges. Create a role and assign it to a privilege covering your module or URI pattern. Catalog authentication alone does not protect an endpoint.

The screenshot below shows the protected catalog endpoint used for the access checks. The built-in greeting sample stays unpublished.

![API Explorer with the published catalog GET, a SKU path variable and the Generate PAR action](docs/screenshots/explorer-request.jpg)

### Test a published endpoint

Enter path variables, query parameters, headers and a request body. Set an expected HTTP status or select a JSON value in the response and choose **Use as check**. For example, check `$.items[0].id` against `9007199254740993`. Compare the next response with the previous one, inspect headers or copy a cURL command.

**Send** calls the live endpoint on the same origin. POST, PUT and DELETE require confirmation. An unpublished module supports preview only. The tester omits cookies and blocks redirects. A copied command masks custom header values and tokens but includes the URL, query and body. See [request limits and authentication](docs/developer-tools.md#test-a-published-endpoint).

### Read source and inspect JSON

| Saved handler source | JSON Tools |
| --- | --- |
| [![Highlighted SQL for the protected catalog GET handler](docs/screenshots/explorer-source.jpg)](docs/screenshots/explorer-source.jpg) | [![Formatted JSON with Ukrainian text and large integer identifiers](docs/screenshots/json-tools.jpg)](docs/screenshots/json-tools.jpg) |
| Use the embedded editor for SQL, PL/SQL and JavaScript. Insert snippets, navigate binds, review changes and save with **Ctrl/⌘ S**. | Open UTF-8 files, validate, format, minify and compare documents in the browser. Copy paths and values without rounding large Oracle numbers. |

### Workspace and mobile views

Sign in with your workspace credentials. **Grid** switches between plain paper and a light notebook background without losing edits. The choice stays in this browser. The desktop layout puts the endpoint list next to the request. Narrow screens stack them.

<p>
  <a href="docs/screenshots/login-grid.jpg"><img src="docs/screenshots/login-grid.jpg" height="320" alt="APEXREST sign-in page for a workspace developer"></a>
  <a href="docs/screenshots/home-mobile.jpg"><img src="docs/screenshots/home-mobile.jpg" height="320" alt="Mobile API Explorer home with Create Module, Import and Install Sample"></a>
</p>

The application screenshots come from Chrome running REST Workshop 2.0.0 on local APEX 26.2 with a temporary developer and sample data. The test report comes from Playwright. The test accounts, links, clients and routes were removed afterwards.

## Manage and move definitions

- **Modules** opens the module → URI template → handler → parameter tree. Manage publication, pagination, ETags, MIME types and CORS. Use **Open API documentation** for the ORDS catalog.
- **Privileges**, **Roles** and **Enabled Objects** manage module assignments, URI patterns and AutoREST mappings. **Overview** includes a searchable route report and direct links to each section.
- **Export** downloads ORDS SQL for one module or the schema. SQL can include privileges and schema settings. OAuth client export is disabled.
- **Import** accepts one UTF-8 module file up to 10 MiB. Use Workshop JSON or a single-module ORDS SQL export without privileges or schema settings. Choose an unused name and base path. The importer reads a [restricted set of literal calls](docs/reference.md#boundaries) and leaves imports unpublished.

Back up definitions before editing. ORDS can recreate child definitions during a module change. Reload other open editors afterwards. Protect downloaded code and payloads.

## Develop and verify

The [APEXlang project](app/src/apex/rest-workshop/), [PL/SQL packages](app/src/database/packages/) and [browser tools](editor/src/) are versioned together. The compiled JavaScript, local fonts and installation files are included. Installing the application requires no Node.js or CDN.

For changes to the browser tools, use Node.js 22 or later and run these commands from the repository root.

```sh
npm --prefix editor ci --ignore-scripts --no-audit --no-fund
npm --prefix editor test
npm --prefix editor run build
```

Build the archive with Python 3 and validate it with SQLcl `26.3.0.260.1620`.

```sh
python3 scripts/package.py
printf 'apex validate -input install/rest-workshop-10001.zip\nexit\n' | sql -S /nolog
python3 tests/check.py
```

Packaging generates install and upgrade scripts from the package sources. The standard SQL export comes from the installed application. Refresh it before checking changes that affect the exported files. Review [the TEST mapping](app/apexrest.json) before any deployment.

[Verification and export procedure](docs/implementation-status.md) · [Remaining checks](docs/next-actions.md) · [Local test entry point](http://localhost:8080/ords/f?p=10001)


## License and credits

The original REST Workshop source is available under the [Apache License 2.0](LICENSE). You can inspect, modify and redistribute it under those terms. See [NOTICE](NOTICE) for bundled libraries, fonts and other attributions.

Codex built the application with the [APEXREST plugin](https://github.com/apexrest-dev/apexrest). The application runs independently in Oracle APEX.
