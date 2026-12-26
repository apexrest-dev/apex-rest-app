# REST Workshop feature map

Oracle [removed the RESTful Services authoring interface from SQL Workshop in 26.2](https://docs.oracle.com/en/database/oracle/apex/26.2/htmrn/desupported-features.html). Existing ORDS definitions stay in the database. REST Workshop 10001 manages those definitions in place.

The reference was the page, region, field and button metadata of application 4850 on APEX 26.1.1, read without changes. This project implements the workflows using Universal Theme, APEX Accounts, parsing-schema views and documented APIs. It does not depend on Builder sessions, internal Builder packages, another application's shared components or an imported copy of the Oracle application.

| APEX 26.1 reference | Page in 10001 | Workflow |
| --- | --- | --- |
| 0, service tree and schema | Navigation menu, 200 | Expand module → pattern → HTTP method. Links use APEX session checksums. Scope follows the application's parsing schema. |
| 100, 102, overview and sample | 100, 120, 200 | View schema status, ORDS version, linked counts and searchable routes. Install a greeting sample. Reset is restricted to the marked unpublished sample without a module privilege. |
| 105, schema settings | 105 | Register, configure, enable or disable REST access. Set the base-path alias and catalog authentication. |
| 108, 109, transfer | 108, 109 | SQL export with optional schema settings and privileges, single-module JSON transfer, restricted SQL import. |
| 110, 120, modules | 110, 120 | Search, create, rename, change base path, publish, unpublish, set page size, CORS origins and comments, open OpenAPI, delete, drill into templates. |
| 130, templates | 130 | Edit URI patterns, priority, ETag policy and SQL query, comments and handlers. |
| 140–142, handlers | 140, 145 | Choose method and source type, edit the source as a CLOB, set page size, MIME types and MLE environment, and manage parameter names, bind variables, directions, sources and types. |
| 150, 160, privileges | 150, 160 | Assign roles and modules using shuttles, and add URL patterns one per line. Saving replaces the assignment set. |
| 170, 180, roles | 170, 180 | Create and rename local roles, review privileges and remove unassigned roles. |
| 190–195, enabled objects | 190, 194 | Enable tables, views, procedures, functions and packages. Maintain aliases and authentication. Inspect the endpoint and matching object role. Removing an AutoREST mapping leaves the database object intact. |

## Developer additions

| Page | Workflow |
| --- | --- |
| 200 · API Explorer | Home, schema context, sample, full-text search, module filtering, saved source, parameter and privilege details, HTTP requests, JSON checks and response comparison. |
| 210 · JSON Tools | Browser-only JSON editor, file import and download, validation, formatting, path inspection and comparison. |
| 130, 140 · Editors | SQL, PL/SQL and JavaScript highlighting, ETag query editing, code snippets, bind navigation, change review, search and keyboard save. |

The [developer guide](developer-tools.md) covers the test workflow and the limits of each tool. The APEXREST theme uses local assets, a light workspace and a switchable grid.

## Boundaries

- Sign in through Oracle APEX Accounts as an unlocked developer or administrator in the application workspace. Access requires all mapped schemas, including the parsing schema. End users and developers restricted to a subset of schemas are denied.
- Each installation manages the parsing schema. There is no workspace-wide schema selector or privileged cross-schema proxy. Use separate installations with distinct IDs and aliases to manage more schemas on one instance.
- Disabling REST access preserves the schema's definitions. The global deletion command from page 107 is intentionally absent.
- The handler has an expandable source editor, a plain text fallback and a linked parameter form. Protected URI patterns use one line per entry. Inline help and the sample replace the old six-step tour. The application uses English labels.
- System definitions and Oracle-managed privileges and roles are excluded from local maintenance. Catalog authentication alone does not protect a module. A missing direct privilege does not rule out protection by URI pattern.
- The JSON format carries one module tree, including CORS, source and parameters. Permissions, clients, pre-authenticated requests, pre-hooks, database objects and MLE environments do not travel with it. Validate dependencies on the destination.
- A SQL upload accepts a single literal `ORDS.DEFINE_MODULE` call followed by optional `SET_MODULE_ORIGINS_ALLOWED`, `DEFINE_TEMPLATE`, `DEFINE_HANDLER` and `DEFINE_PARAMETER` calls in parent-first order. The reader accepts the ORDS export wrapper, single-quoted strings with doubled quotes and concatenation, nonnegative integers and NULL. It recognizes the wrapper's transaction statements as text. Arbitrary expressions, DDL, additional statements, security changes and multi-module uploads are rejected. Only the installed ORDS 26.3.2 exporter has been tested with this reader.
- The application only stores definitions through ORDS. A successful save does not test the SQL inside a handler or exercise an HTTP route. Publishing or editing an already published handler can expose schema operations immediately.

## Why the write paths differ

The [ORDS package reference](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/26.3/orddg/ORDS-reference.html) describes replacement behavior for the definition procedures. In the local database, redefining a module removed its templates, redefining a template removed its handlers and redefining a handler removed its parameters.

The package uses rename, publication and origin APIs where possible. Before a required rebuild, it reads the affected descendants, restores them in dependency order, then compares them to the original. Parameter removal rebuilds only its handler and restores siblings. Dependent pre-authenticated requests block the affected rebuild. A revision value detects changes since the editor loaded. This is optimistic checking, so serialize concurrent administrative changes to a module. ORDS can assign new child IDs after a rebuild.

The application owns the transaction. Neither package commits. The SQL reader rolls back to its savepoint on invalid input. Avoid catching a package error and committing a partially completed caller transaction.

See also Oracle's [26.1 module guide](https://docs.oracle.com/en/database/oracle/apex/26.1/aeutl/managing-restful-service-modules.html) and [26.1 Workshop navigation and transfer guide](https://docs.oracle.com/en/database/oracle/apex/26.1/aeutl/accessing-restful-services.html).
