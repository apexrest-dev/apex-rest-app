# Remaining verification

- Import each distribution format into a clean, authorized TEST workspace with APEX 26.2.1 and confirm the Supporting Objects install and upgrade paths.
- Check restricted developers in a multi-schema workspace. Exercise schema configuration, CORS changes and AutoREST publishing through the browser on a disposable installation.
- Complete an OAuth authorization code exchange with a disposable callback and verify PKCE with a public client. Check the behavior of already issued tokens under other ORDS cache settings.
- Verify authorized PUT and DELETE requests on disposable resources. Verify OpenAPI and PAR links with reverse proxies and alternate ORDS context paths.
- Compare additional single-module SQL exports from earlier ORDS versions. Keep unknown syntax rejected and test any new supported constructs with a round trip.
- Repeat the responsive and keyboard checks in Firefox, including storage restrictions and a screen reader.

The [feature map](reference.md) describes the product boundaries, including schema scope and the supported import formats.
