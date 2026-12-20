# Manor Analytics

A local Windows dashboard for Manor Lords. Compare stocks across towns, inspect building alerts and follow production over time. You make all changes in the game. This independent project is unaffiliated with the game’s developers or publisher.

**0.1.0-beta.2 for Windows** · [Download the beta](https://github.com/leonbda/manor-analytics-companion/releases/tag/v0.1.0-beta.2)

Single-player only. The optional live integration loads Lua through UE4SS inside the game and reads local saves. Publisher permission for this method has not been confirmed. Check applicable game and platform terms before use. No game files, saves or UE4SS binaries are included.

![Atlantis save with resources and buildings across four settlements](docs/overview.png)

## Try the dashboard

Open prototype/index.html for a synthetic preview. For live data follow [Setup and removal](SETUP.md). The tested combination is Windows, Steam build 26185246, UE4SS 4.0.0, Node.js 24 and schema 2. Other builds need a new test.

Press F5 after loading a game. Open Diagnostics before relying on alerts. History is stored locally. The Tools diagram is a fixed example. Map outlines are estimates.

## Using a local assistant

> Read SETUP.md. Check the build and existing mods, explain the changes and verify backups before installation. Help me test live data, review diagnostics privately and remove only the files this setup added.

See [known limitations](CHANGELOG.md), [contributing](CONTRIBUTING.md) and [dependency notices](NOTICES.md).

## License

Copyright 2026 leonbda. Except for third-party material and the [MIT exporter](ManorAnalytics/LICENSE) under ManorAnalytics/, this project is free software under the [GNU GPL](LICENSE), version 3 or any later version (GPL-3.0-or-later), without warranty. These licenses cover our code only.
