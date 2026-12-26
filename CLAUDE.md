# ECHO

ECHO is a self-contained HTML file (`index.html`) that reads and compares
EDIFACT and XML messages in the browser. No server, and no data leaves the
machine.

The files here are built from a separate source, without comments. Change
the source and build again: an edit made here is lost at the next build.

## Files

- `index.html`: the whole app. It must also work on its own, opened as a
  local file.
- `manifest.webmanifest`, `sw.js`, `icons/`: only add install, offline use
  and opening files with ECHO. A new file needed offline goes into `FILES`
  in `sw.js`.
- `echo-transus.user.js`: the optional Transus helper.

## Rules for the code

1. Understand, normalize, then compare. Never a raw structural diff.
2. Never call a message valid or invalid. Report what is observed, in
   neutral words.
3. A check on one side's own message exists in both Compare and Quick
   check. Side by side only shows messages.
4. No hardcoded EANs, SSCCs, order numbers or quantities in the logic.
5. Nothing from a real message in this repo: no supplier or person names,
   and no real numbers or file names. bol's own public GLNs are the only
   exception.
6. The helper makes requests only to the portal page it runs on. Raise its
   `@version` with every change, and set `HELPER_LATEST` in `index.html` to
   the same number.
7. The helper only reads the portal. The one exception, Reprocess, stays
   behind a setting that is off by default and a confirmation.
