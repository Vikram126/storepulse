# Dependency advisories

Checked on December 24, 2026 with `pnpm audit`, after the safe updates: 32 advisories remain. None are critical, 6 are high, 20 are moderate and 6 are low. Before the updates there were 51, including 1 critical.

A safe update is one that stays within the versions each package already allows. The rest need a newer AppKit or a forced version, and AppKit stays at the version its setup tool chose. Check them again when AppKit is upgraded.

Whether each one affects the app was judged by reading the code. Nobody tried to exploit them.

| Package | Advisories | Fixed in | Does it affect the running app? |
|---|---|---|---|
| `ws` 8.21.0 | 1 high | 8.23.0 | Only through AppKit's development tunnel, which is turned off. See below |
| `dompurify` 3.4.11 | 1 high, 2 moderate, 5 low | 3.5.0 | No way found. It cleans Genie's answers, but the advisories need options that AppKit does not use |
| `zod` 4.3.6 | 1 high | 4.6.6 | No way found. It needs a list from a user checked against a schema, and no route in use does that |
| `js-yaml` 4.3.1 | 1 high | 4.3.2 | No. AppKit uses it for its command line tools and an agents feature that the portal does not use |
| `systeminformation` 5.31.7 | 1 high, 1 moderate, 1 low | 5.33.16 | No. It is part of telemetry, which is off |
| OpenTelemetry packages | 1 high, 9 moderate | Several versions | No. Telemetry starts only when an export address is set, and `app.yaml` does not set one |
| `echarts` 6.0.0 | 1 moderate | 6.1.0 | No. It needs a chart type called "lines", for routes on a map, which AppKit does not load |
| `qs` 6.15.5 | 2 moderate | 6.16.1 | No way found. Both are about writing query strings, and the server only reads them |
| `semver` 7.7.3 | 1 moderate | 7.8.6 | No way found. It needs a version range typed by a user |
| `yaml` 2.8.2 | 1 moderate | 2.8.3 | No. Used by build tools and telemetry settings |
| `glob` 10.5.0, `minimatch` 9.0.9 | 3 moderate | 13.0.7, 11.0.8 | No. Used by lint tools and telemetry |

## The development tunnel

AppKit can let a developer open their local pages through the deployed app. It turns this on by default in every deployed app. The portal does not use it, so `app.yaml` sets `DISABLE_REMOTE_SERVING` to `true`.

A test in `apps/portal/server/portal.test.ts` checks that the tunnel opens without this setting and stays closed with it. If a new version of AppKit renames the setting, that test fails.
