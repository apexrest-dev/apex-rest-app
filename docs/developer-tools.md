# Developer tools

Open the application with your workspace developer account. **API Explorer** is page 200. The schema name opens the REST settings for the parsing schema. The status shows whether REST is enabled. Hover over the ORDS version for the full build identifier.

## Find a handler

With no endpoints, use **Create Module**, **Import** or **Install Sample**. Installing the sample creates an unpublished `workshop.sample` module after confirmation. The GET handler reads from `dual`.

With endpoints, search by module, method, route, source type, handler comments or a literal fragment of source. Search ignores case. Use the method and publication filters to narrow the results. Lists page through 40 matches at a time. Filtering leaves the open handler in place. If the selection falls outside the results, a message explains how to switch.

- **Explore APIs** on a module starts with that module selected. **Show all modules** clears the scope.
- **Test Handler** opens a saved handler. Save edits first if you want to test new code.
- **Source** shows the stored CLOB and can download a copy. **Details** lists the ETag policy, accepted MIME types, page size, parameter bindings and direct privileges. Pattern-based privileges can also apply.
- The APEXREST logo resets the view to the full Explorer. **Overview** retains the route report and direct links to schema management, transfer and sample actions.

## Preview a request

1. Select a handler and open **Request**. For the sample, enter `Київ QA` as the value of `name`. The URL preview shows the encoded path.
2. Enter query parameters or headers. Declared inputs are prefilled by name. GET handlers can also suggest keys from SQL binds. Omit unused suggestions by leaving the values empty.
3. For POST, PUT or DELETE, enter a body when needed and set the MIME type. The editor checks JSON and `+json` bodies before sending. Use a UTF-8 request body of up to 2 MiB.
4. Review the URL. **Copy cURL** creates a POSIX shell command. It substitutes placeholders for bearer tokens and custom header values. The URL, query, body, Accept and Content-Type values are included. Inspect them before sharing the command.

The tester accepts named path variables, optional and multi-segment parameters, a wildcard and simple brace parameters. It reports unsupported patterns. Unpublished modules support previews. To send a request, use a published handler in an enabled ORDS schema with a base-path alias on the application's own origin. Sending occurs in the browser. The application has no server-side URL proxy.

## Test a published endpoint

**Send** calls the live handler. Inspect the code and privileges first. POST, PUT and DELETE require confirmation. Cancellation and the 30-second timeout stop the browser from waiting. The server may already have applied a change. Check the result before retrying.

Requests omit ambient credentials and the referrer, disable the browser cache and reject redirects. APEX authentication covers the workshop. If an endpoint requires a bearer token, supply it under **Authentication** using HTTPS or a loopback host. Use **Clear token** after testing. The tester does not persist the token or request history to browser storage. URLs and payloads can still reach server logs.

The response shows the HTTP status, elapsed time, bytes and browser-visible headers. Inspect JSON in formatted or raw form. Compare with the last complete formatted JSON response for the same open handler. The response reader stops at 2 MiB. A truncated document cannot be used for JSON checks or a file download. **Recent results** retains up to ten status, timing, size and check summaries while this handler stays open.

### Check the result

Under **Response checks**, set any of the following.

| Field | Example | Rule |
| --- | --- | --- |
| Expected status | `200` | HTTP status from 100 through 599 |
| JSON path | `$.items[0].id` | A path without an expected value checks for existence, including a JSON null |
| Expected JSON value | `9007199254740993` | Provide a JSON literal. Use double quotes around strings |

Select a value in the response editor and choose **Use as check** to prepare the next request. The check supports `$`, dot names, array indices and quoted keys such as `$["order-id"]`. Duplicate keys at the selected step are ambiguous and fail. Expressions and wildcards are unsupported. Matching ignores whitespace outside strings and preserves number spellings, escapes and key order.

## Generate and revoke PAR links

A pre-authenticated request (PAR) gives the holder of a URL access to an ORDS handler using its HTTP method. It can reach protected resources without the recipient signing in. Check the handler's source and choose the shortest useful lifetime, especially for methods that change data.

1. Choose **Generate PAR** from **API Explorer** or a saved **Resource Handler**. You can also open **PAR Links** (page 220) and search by module, method or path. The module must be published in a REST-enabled base-path schema.
2. Select a preset or enter a positive number of seconds. Check the HTTP method and path in the confirmation. The workshop uses [ORDS_PAR.DEFINE_FOR_HANDLER](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/26.3/orddg/developing-REST-applications.html) and reads the remaining lifetime from ORDS.
3. Copy the URL before closing the dialog. For a route such as `products/:sku`, substitute an actual SKU when making a request. **Changing a parameter does not narrow the permission.** Anyone with the URL can use other parameter values. Avoid placing these URLs in tickets, screenshots or logs. If a reverse proxy changes the gateway, verify the displayed address before sharing.
4. Search the issued links by module, path or record ID. **Revoke** invalidates an active link. **Remove** clears an expired record. The countdown is an estimate based on the last server read. Select **Refresh** to pick up revocations or changes in another session.

If the one-time value is lost, revoke that record and generate a new link. Remove dependent PARs before rebuilding a handler or deleting its parent module.

### Verify a generated link

Use a harmless protected GET on a test system. The catalog shown here was a temporary example. Substitute your own route and path parameter.

1. In API Explorer, send the ordinary request with no token. Our protected `GET /catalog/products/APX-42` returned `401`.
2. Generate a 15-minute link. Use **Copy link** and replace `:sku` with `APX-42` in the copied URL. Call that URL from an HTTP client with cookies, bearer authentication and request logging disabled. The response was `200` with `"sku": "APX-42"`.
3. Revoke the link and repeat the same request. ORDS returned `401`. To check expiry independently, generate a second link with a short custom lifetime, use it once, wait for **Expired** and retry it. That request also returned `401`.

[![The generated link stays hidden in the PAR dialog until explicitly revealed.](screenshots/par-generated.jpg)](screenshots/par-generated.jpg)

[![PAR Links with a 15-minute link and an expired link for the same catalog handler.](screenshots/par-links.jpg)](screenshots/par-links.jpg)

## Manage OAuth 2.0 clients

Open **OAuth Clients** (page 230) and choose **New client**. The first registration form opens automatically. Choose a unique name and support email.

| Profile | Intended use | Authentication |
| --- | --- | --- |
| Client credentials | A service calling another service | Confidential client with a secret |
| Authorization code | Web app with a server-side component | HTTPS redirect URI and a client secret |
| Authorization code · Public (PKCE) | App unable to keep a secret | Redirect URI and PKCE. Secret issuance is unavailable |

The workshop accepts HTTP callback URLs only for loopback development. **URLs and token lifetimes** holds optional support and origin settings and durations in seconds. Leave durations blank for ORDS defaults. Review both assignment lists. **Roles** grants roles directly to the client. **Privileges** configures privilege-backed scopes. Saving replaces the selected sets. Register a separate client to change grant type or authentication method.

For a confidential client, save first and choose **Issue secret**. Copy the client ID, token endpoint and one-time secret to the consuming application's secure configuration. Use **Rotate secret** to replace existing secrets. [ORDS_SECURITY](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/26.3/orddg/ords_security-pl-sql-package-reference.html) also receives a request to revoke sessions. Previously issued tokens can remain usable briefly. Verify the replacement with the actual protected endpoint before relying on the change. **Delete client** removes the registration and assignments.

The workshop displays each new PAR URL or secret in a one-time dialog. Neither value appears in the list or in workshop exports. The UI allows issuance over HTTPS or loopback. Explicitly copying a value places it on the device clipboard. Protect the clipboard and any downstream logs. On a connection failure, refresh before retrying. An interrupted rotation may already have taken effect.

### Verify client credentials in API Explorer

1. Register a **Client credentials** client for a protected test route. Our `catalog.sync` example has the `catalog.reader` role and `catalog.read` privilege. Choose **Issue secret** after registration.
2. In your HTTP client, send a `POST` to the displayed token endpoint. Use HTTP Basic with the client ID and secret. Set the content type to `application/x-www-form-urlencoded` and the body to `grant_type=client_credentials`. The ORDS response should contain an `access_token`. Keep both the secret and the token out of logs.
3. In **API Explorer → Authentication**, paste only the access token into **Bearer token**. Under **Response checks**, set the expected status to `200`, the path to `$.sku` and the expected value to `"APX-42"`, including the quotes. Send the GET and look for two **PASS** messages. Choose **Clear token** afterwards.
4. On a disposable client, rotate the secret. In our run the token endpoint rejected the old secret with `401` and accepted the replacement with `200`. After removing both grants, ORDS still issued a fresh token, but the same GET returned `401`. This checks endpoint authorization separately from client authentication.

[![Client credentials registration with the catalog role and privilege selected.](screenshots/oauth-clients.jpg)](screenshots/oauth-clients.jpg)

[![API Explorer verifies HTTP 200 and the SKU against the protected JSON response.](screenshots/oauth-verified.jpg)](screenshots/oauth-verified.jpg)

[See all eight checks in the Playwright report](screenshots/access-verification.png). The release test used a loopback listener with a temporary APEX developer. The eight checks covered PARs and the client credentials exchange. Authorization code registration was checked separately. A full third-party authorization code exchange remains unverified.

## Edit SQL and PL/SQL

The handler editor follows the selected source type. The template editor displays SQL for a query-based ETag. CodeMirror supports line numbers, matching brackets, folding, search, replacement, line navigation, wrapping and a larger view. **Show changes** compares the current buffer with the loaded version. **Plain text** switches back to the native APEX item. Press **Ctrl/⌘ F** to find and **Ctrl/⌘ S** to use the page's normal save action.

**Insert snippet** adds a SQL or PL/SQL example at the selection. Match its source type to the handler. **Insert bind** offers common [ORDS implicit parameters](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/26.3/orddg/implicit-parameters.html). Bind shortcuts jump to the first occurrence and flag case differences in implicit names. The scanner skips comments and quoted literals. Suggestions are hints. Saving a handler does not compile or run its contents.

## Inspect JSON locally

On **JSON Tools** (page 210), paste a payload, open a UTF-8 file of up to 2 MiB or choose **Example**. Validate, format, minify, fold and select a value to copy its path or original text. Formatting retains long Oracle number literals. **Compare JSON** takes a baseline and marks changes in the main editor. **Next change** moves between differences.

The standalone tool runs in the tab. Download documents you need to keep before leaving. Switching handlers, refreshing or leaving the page can clear request data. The **Grid** button changes the background without reloading. The only preference the paper control writes to browser storage is `apexrest.rest-workshop.grid` with value `on` or `off`. With storage blocked, the control works for the open page.

## Assets

The application bundles CodeMirror and dependencies with their MIT notices. The APEXREST logo and icons, Manrope, IBM Plex Mono and their font licenses live in [the application files](../app/src/apex/rest-workshop/shared-components/static-files/). The login and developer tools load their assets from the APEX installation. There is no runtime dependency on npm or an external font service.
