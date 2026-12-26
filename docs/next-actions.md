# Remaining verification

- Import each distribution format into a clean, authorized TEST workspace with APEX 26.2.1 and confirm the Supporting Objects install and upgrade paths.
- Check authenticated browser navigation, the source editor on a narrow screen, keyboard access, downloads, file upload, validation failures and access for an explicitly delegated group member.
- Check authenticated HTTP access with and without the required role on an isolated test listener. Verify OpenAPI links with reverse proxies and alternate ORDS context paths.
- Compare additional single-module SQL exports from earlier ORDS versions. Keep unknown syntax rejected and test any new supported constructs with a round trip.

The [feature map](reference.md) describes the product boundaries, including schema scope and the supported import formats.
