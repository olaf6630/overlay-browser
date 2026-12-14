# Predefined site lists

When the overlay is opened over an application that has no site list yet,
the app looks for a predefined list here and loads it automatically, the
first time only (`presetsApplied` in the preferences): if that list is
removed later, it is just offered on the Bookmarks page. The folder is packaged with
the app (the JSON files only).

**Disabled for now**: `PRESETS_ENABLED` in `main.js` is false, so no list
of this folder is loaded or offered (their UI tests are skipped meanwhile).

## `index.json`

Maps executables to list files:

```json
{
  "lists": [
    { "file": "star-citizen.json", "exe": ["starcitizen"] }
  ]
}
```

- `file`: name of the list file in this folder (letters, digits, `_`, `-`, ending in `.json`).
- `exe`: executable names that identify the game: lowercase, without the
  `.exe` extension (`StarCitizen.exe` → `starcitizen`). List every name
  the game may have, e.g. the Windows executable and the native Linux one.
  The overlay shows the detected executable on its Bookmarks page. Applications run
  by Java have the key given by `platform/hosted.js` instead of `javaw`
  (`minecraft` for Minecraft Java Edition).

## List file

```json
{
  "name": "Star Citizen",
  "sites": [
    { "url": "https://scmdb.net/" },
    { "url": "https://starcitizen.tools", "title": "Star Citizen Wiki" }
  ]
}
```

- `name`: name given to the list.
- `sites`: `http`/`https` addresses; `title` is optional (if missing,
  the page title is used).
