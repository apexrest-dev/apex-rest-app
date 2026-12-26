# REST Workshop for Oracle APEX

Manage Oracle REST Data Services (ORDS) in a standalone APEX application. Open a module, follow its URI templates to an HTTP handler, edit the source and bind parameters, then review its privileges before publishing.

**Application 10001** · **Alias REST-WORKSHOP** · **Home page 100** · **APEX 26.2**

[Install the SQL export](install/f10001.sql) · [APEXlang ZIP](install/rest-workshop-10001.zip) · [Feature map](docs/reference.md) · [Verification](docs/implementation-status.md)

## Install

1. Choose a development or test workspace and the parsing schema that owns your ORDS definitions. Check that ID **10001**, the alias and the two package names are available, or back up your existing REST Workshop installation before upgrading.
2. In App Builder, select **Import** and upload [f10001.sql](install/f10001.sql) as an application. Select the intended parsing schema and use ID **10001**. The SQL export includes defaults from the test installation. Review the destination in the wizard.
3. Choose **Install Supporting Objects** or **Upgrade Supporting Objects**. This creates or replaces `REST_WORKSHOP_API` and `REST_WORKSHOP_IMPORT` in the parsing schema. No application tables are required. The schema needs `CREATE PROCEDURE`, access to the `USER_ORDS_*` views, and execution rights on the public ORDS and APEX APIs.
4. Sign in with an **APEX Developer** or **Workspace Administrator** account in that workspace using its [Oracle APEX Accounts](https://docs.oracle.com/en/database/oracle/apex/26.2/apxdc/authenticating-access-apex-accounts.html) credentials. The account must be unlocked. Use a single-schema workspace or a developer with access to all schemas mapped to the workspace. The APEX view exposes the number of available schemas, so the app denies access when the mapping is ambiguous. No application group is needed. End users cannot administer REST services. Keep the application on a protected network. A developer can define code that later runs with the schema's privileges.
5. In **Schema**, check the ORDS alias and the catalog access policy. Register the schema only if needed. Review endpoint privileges separately.

The alternative [APEXlang archive](install/rest-workshop-10001.zip) includes the same pages and supporting objects. Oracle documents the [App Builder prerequisites](https://docs.oracle.com/en/database/oracle/apex/26.2/htmdb/importing-export-files.html), including ORDS 26.3 or later for APEXlang import. Use one format per installation.

## First service

1. Select **Install Sample** on Overview. The app creates an unpublished module named `workshop.sample` with the template `greeting/:name`.
2. Expand **Modules → workshop.sample → greeting/:name → GET**. Inspect the query and return to the module.
3. Create a role and a privilege. Select the role and module in their respective shuttles. A URI pattern can protect additional resources.
4. Check the module base path and access rules. When ready, switch publication to **Published** and save. **Open API documentation** opens the ORDS catalog for the module. Catalog access may require separate authentication.

A module update can recreate child definitions through ORDS. Export a backup first and reload other open editors after changes. Source and comments may contain sensitive data. Protect downloads accordingly.

## Transfer existing services

- **Export** downloads a module or schema as an ORDS SQL script. You can include privileges and schema settings. OAuth client export is disabled.
- For an in-app round trip, select one module, then use JSON or an ORDS SQL export **without privileges or schema settings**. Upload one UTF-8 file of up to 10 MiB on **Import**. The name and base path must be unused.
- Imports are unpublished. Review handler source, restore any required privileges and check CORS settings before publishing. The importer accepts a restricted set of literal ORDS calls. It never evaluates uploaded SQL. See [supported syntax and differences from APEX 26.1](docs/reference.md).

## Development

The source project is under [app/](app/). APEXlang lives in [src/apex/rest-workshop](app/src/apex/rest-workshop/), with PL/SQL in [src/database/packages](app/src/database/packages/). Use Python 3 and SQLcl `26.3.0.260.1620`. From the repository root, build before validating or shipping.

```sh
python3 scripts/package.py
python3 tests/check.py
printf 'apex validate -input install/rest-workshop-10001.zip\nexit\n' | sql -S /nolog
```

The build generates ignored installation and upgrade files from the package sources, then writes the portable ZIP. The SQL export is generated separately from an imported APEX application. See [verification and refresh instructions](docs/implementation-status.md).

[apexrest.json](app/apexrest.json) describes the local TEST workspace and uses a saved connection reference. It contains no credentials. Check the environment mapping and database identity before any deployment. The existing local installation is available at [REST Workshop](http://127.0.0.1:8080/ords/f?p=10001) when its ORDS service is running.
