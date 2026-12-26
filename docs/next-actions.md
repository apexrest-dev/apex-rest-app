# Remaining verification

- Import each distribution format into a clean, authorized TEST workspace with APEX 26.2.1 and confirm the Supporting Objects install and upgrade paths.
- Check restricted developers in a multi-schema workspace. Exercise schema configuration, CORS changes and AutoREST publishing through the browser on a disposable installation.
- Check authenticated HTTP access with and without the required role on an isolated test listener. Verify authorized PUT and DELETE requests on disposable resources. Verify OpenAPI links with reverse proxies and alternate ORDS context paths.
- Compare additional single-module SQL exports from earlier ORDS versions. Keep unknown syntax rejected and test any new supported constructs with a round trip.
- Repeat the responsive and keyboard checks in Firefox and Safari, including storage restrictions and a screen reader.

The [feature map](reference.md) describes the product boundaries, including schema scope and the supported import formats.
