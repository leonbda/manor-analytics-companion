# 0.1.0-beta.1 · Public prerelease

Local dashboard, region comparisons, production history, building alerts and diagnostics. The exporter now reads mine worker task queues and omits ambiguous assignments.

| Environment | Evidence |
| --- | --- |
| Windows, Steam 26185246, UE4SS 4.0.0 | Development exporter passed 13 mine checks across three control saves |
| Node 24, Chrome | Offline dashboard regression suite |
| Other game builds and loaders | Unverified |

The diagnostic summary does not certify game versions. Live task ordering, individual worker matches and third-party mod combinations need further testing. Save migrations can interrupt history. Use [the rollback procedure](SETUP.md#disable-and-remove) on the same build. No installer is included.
