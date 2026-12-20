# 0.1.0-beta.2

The sidebar now contains only Overview and Building map. Removed the static Tools example. Live production history and building alerts are unchanged.

## Compatibility and limitations

| Environment | Evidence |
| --- | --- |
| Windows, Steam 26185246, UE4SS 4.0.0 | Development exporter passed 13 mine checks across three control saves |
| Node 24, Chrome | Offline dashboard regression suite |
| Other game builds and loaders | Unverified |

The diagnostic summary does not certify game versions. Live task ordering, individual worker matches and third-party mod combinations need further testing. Save migrations can interrupt history. Use [the rollback procedure](SETUP.md#disable-and-remove) on the same build. No installer is included.
