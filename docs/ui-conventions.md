# UI/UX conventions

- Icons: **⚠** errors ("Look at this first"), **!** warnings, **ⓘ** info,
  **✓** ok. Never ✕ or a bare "i".
- Quick check shows its single-message checks as one **Findings** list for
  every message type, and the ECHO signal reacts to the worst level in it.
  INVOIC's list is split into Message checks / Good to know like Compare
  (`quickFindingsHtml`); it used to be loose notes with ⚠ on warnings and a
  signal that always said "all good".
- Glossary — one name per thing, everywhere (Compare, Quick check,
  findings, legend, reports):
  - DESADV `QTY+12` is **"Despatched"**; ORDRSP `QTY+12` is "Confirmed"
    (`qtyName`). `DTM+132` is **"Expected delivery"** (header table, Quick
    check field, finding). The RFF+BM / BGM value is the **"Packing
    reference"** (Quick check field too; bol's own error text "Packing
    List Reference" only appears inside More info); an RFF+DQ/AAS value is
    a "Despatch note reference".
  - "Check" no longer means three things: the ⚠ legend line reads "Look at
    this first", the minor-difference pill reads **"Minor difference"**,
    and Copy report marks Message checks `[MESSAGE CHECK]`.
  - A segment code follows its plain-language label in small grey type
    (`.seg`): "Despatch date (DTM+11) changed", "No SSCC (GIN+BJ)".
- Terminology: **"EAN"** in all visible text (internal variable/field
  names stay `gtin`); **"Packing reference"**, not "Despatch note";
  **"Distinct items"**, not "Items" — a bare "Items" count reads as a
  quantity/pallet count at a glance (real user confusion, ORDRSP/DESADV
  Compare strip); it's actually the number of distinct EAN/article
  matches. Pair a distinct-count stat with a tooltip spelling out what it
  is *not* counting, not just what it is.
- A clickable *value* jumps to the source text. A separate, small **↗**
  icon opens an external tool (Summa for EAN→product page, Purple for
  order→trace). Never combine the two actions into one click target.
- Large lists (pallets, lines, tag lists in findings, order numbers in the
  strip and header table) collapse/filter past roughly 20 items, with
  sensible defaults, but always with a way to still see everything.
- One search box (Compare and Quick check each have their own) filters
  Amendment details, the line table, and the pallet/SSCC overview
  together, live, by EAN, order number, SSCC or article code — not a
  separate box per table. A search match always overrides the "only show
  differences"/"only show flagged" filter and any collapsed-list state
  (e.g. Amendment details' "Show all" button), never gets hidden by
  either — the whole point of searching is to find one specific thing
  regardless of its status. The box sits just above the tables it
  filters, not at the very top of the results, above summary content
  (verdict, stats, action overview) it has nothing to do with.
- Amendment details (backorder/amendment lines) collapses past 5 rows
  behind a "Show all N amendment lines" button, the same treatment as the
  pallet overview — it's meant as a quick highlight list, not a second
  copy of the full Lines/Line-comparison table.
- Status text is always specific ("No SSCC — can't match"), never vague
  ("Not applicable" used as a catch-all for anything unclear).
- The legend block stays in sync with whatever terms are actually in use
  elsewhere in the UI — if wording changes anywhere, check the legend.
- Desktop first (colleagues use it on a laptop/desktop); mobile is not a
  priority beyond no horizontal page scroll. Still keep labels short: this
  is a tool people glance at, not read end to end.

## Verdict

The verdict box at the top of Compare (ORDRSP/DESADV and INVOIC) has three
lines, built by one helper (`verdictModel`):

1. **Headline**, descriptive: "Bol's output differs from the supplier
   message" (any `cat:'diff'` finding at err/warn), "The mapping looks
   right; the supplier message has something worth a look" (only
   `cat:'message'` at err/warn; names bol's output or both messages when
   that's where the checks are), or "Bol's output matches the supplier
   message". INVOIC says "invoice" instead of "message"/"output".
2. **Playful line**, small and italic: "Something got lost in translation."
   (only with a `cat:'diff'` finding at err), "Almost in sync." (any other
   err/warn), "Loud and clear." (none). The rotating quip may follow it.
3. **Where to look**, one line, derived from the findings' `cat`: the
   section to read first with a count and a link that scrolls to it
   (Transformation differences → mapping question, "Copy for Transus";
   Message checks → which message, "Nothing here for Transus"; otherwise
   "Nothing to act on", naming the sections that only hold notes). A
   Worth-checking count is appended when there is one.

Under these, and under the summary line of Quick check, one fixed small
line: "ECHO shows what it sees. Whether a message is right is for you to
decide." A coloured box reads as a ruling to someone who finds EDI hard;
the line says how to read it. For the same reason there is no simpler
"good / not good" view: it was sketched and dropped, because it would
make ECHO the judge that rule 2 says it is not.

The icon and colour are the worst level among the err/warn findings of any
`cat`: an err Message check shows ⚠, never an orange "!". Only the
headline and playful line stay calm for Message checks (rule 7).

## Result layout

Desktop first. Compare (ORDRSP/DESADV): verdict → stats strip (the
tiles: which message is this) → "Got an error message?" → Findings
(Message checks, Transformation differences, Good to know, then a small
**Worth checking** group, Copy buttons, the collapsed EAN list) → Header
fields (collapsed) → action overview (ORDRSP) → search box → Amendment
details → Line comparison → Pallet / SSCC overview → original messages.
INVOIC: verdict → stats strip → Findings → Invoice details (collapsed) →
Line comparison → Charges & allowances → Totals → overviews → original
messages (the error picklist sits under the verdict there too). Quick
check follows the same idea ("Got an error message?" above the Overview,
then summary line, Findings, fields, search, tables).

**Import block folds.** While a result is on screen the import panel is
one line: the two file names, "Change files" and the order button. The
package list stays above it. Compare, Reset and the type badge are not on
that line: the result is already there, and "Change files" brings them
back. Keep it to that; every extra control here pushes the answer down. A ZIP dropped anywhere on the page is still taken, so folding
never costs a step.

**Quick check opens like Compare**: a drop zone first, "or paste the
text" second. The "Original message" block only appears once there is a
message.

**Help follows the screen, and stays short.** One "Help" button top
right, no standing intro text. It holds one row of three step names for
the open tab, the current one highlighted (the sentence behind a step is
its hover text), and the legend. With a result on screen the legend
shows only the marks that are on screen; "Show all" gives the full list.
The legend's sentences are also the hover text of every pill, so there
is one list to maintain: a new status gets a legend entry and nothing
else. Keep the sentences to one short clause.

**Text points the right way.** A status line never says "below" or
"above" for something that sits elsewhere; check this when blocks move.
Quick check's form runs in the same order as Compare's: message, the
optional order, then the buttons. The delimiter choice sits to the right
of the buttons because auto-detect is right almost always. While the
import block is folded its status line is hidden unless it is an error.

## Visual style

One "Visual layer" block at the end of the stylesheet holds the look;
component rules above it hold structure. Keep it that way.

- **Colours carry one meaning each**: green = nothing stood out, orange =
  worth a look, red = look at this first, blue = info and bol; the
  supplier side is the orange role label.
- **Findings** are rows with a coloured left edge, not filled blocks.
  ✓ rows are smaller and dimmer than the rest. "More info" sits on the
  same line when the finding is a single line.
- **Buttons**: primary (filled blue) = the next step, one per block;
  plain = an action on what is shown; ghost = a way out or a side road;
  dashed = picks a file.
- **Icons** are the line icons from the SVG sprite at the top of
  `<body>` (`<svg class="ic"><use href="#i-…"/></svg>`). No emoji for
  new interface icons.
- **Motion** is short and one-off: results rise in top to bottom, the
  verdict icon pops, drop zones react to hover and drag. Everything is
  off under `prefers-reduced-motion`. Entrance animations use
  `animation-fill-mode: backwards`, never `forwards`: a lasting
  transform would break the enlarged raw view.
  One curve for what moves (`--ease-out`, it lands instead of stopping)
  and `--ease-spring` for the few things that may overshoot (verdict
  icon, switch knob, drop icon). The marker behind the active tab is one
  pseudo-element on `.tabs` that slides to the active tab; a small
  script sets `--ind-x` / `--ind-w` from the tab's own box, so it follows
  a new tab order and a narrower window, and steps aside while a tab is
  dragged. Small blocks (More info, Worth checking items, Settings,
  Help) open and close with their height through `::details-content`,
  in browsers that can; the big ones (tables, lists) only fade, their
  height is too much to animate smoothly. The verdict has one ring from
  its icon, once. Nothing loops.
- A class that toggles `.hidden` must not get `display` from a rule more
  specific than one class; `.hidden` is repeated last in the layer for
  that reason.

Quick check opens with a one-line summary above its Findings ("Nothing
unusual found. ECHO ran its checks on this DESADV (12 lines)" or "3 things
to look at … — see Findings below"), so a clean result never reads as "not
checked". Its Order(s) field collapses past ~20 orders and its Lines /
Invoice lines tables show the first 20 rows behind "Show all N lines" (a
search match still shows). The status line under the input says the
overview is *below*. XML on one long line is indented for display only
(Quick check and Compare's original messages), so jump-to-source lands on
the line with the value; Copy keeps the original text. A file comes in through
the drop zone (click to browse).

Worth checking items use the documented **!** icon (warn colour), not an
eye; they never count towards the verdict.

## Error picklist ("Got an error message?")

Colleagues often open ECHO because bol's system or Transus returned an
error for a message. One slim bar, in Compare right under the verdict (ORDRSP/DESADV and
INVOIC) and in Quick check right above the Overview. It is closed until
asked for: a small "Got an error message?" button, which opens one text
field (paste or type) with the known errors as buttons under it. Pasting
a recognised error text anywhere on a result, outside a field, opens it
with that text; unrecognised pasted text is left alone. None of this
needs the Transus helper.

Without anything picked, a finding that a known error can come from says
so itself in a quiet line under it ("Can lead to: …"). That line is drawn
by CSS from a `data-may` attribute, so the finding's own text and
everything copied from it stay unchanged; "can lead to" because ECHO
doesn't know which error bol actually gave. With an error picked, the
related findings are outlined in place and the other findings fade.

The field replaces the former dropdown plus text field. Pasted text is
matched by keywords (`matchErrorText`: lower case, quotes and extra spaces
ignored, so IDs, numbers and quotes around the text don't matter; the
entry whose keywords start earliest in the text wins). The card under it
says:

- **In this message**: links to the related findings in the current
  result (and the XML file banners); a click scrolls to the finding,
  opens a collapsed parent and flashes it. With none: "ECHO sees nothing
  in this message that explains it; check …" plus what to check outside
  ECHO. Never "the message is wrong";
- when the error usually comes with another message type, it says so
  ("this error usually comes with a DESADV, and this is an ORDRSP");
- values from the pasted text with 5+ digits (an EAN, order number,
  SSCC): "is in this message" (click jumps to the source) or "doesn't
  appear in this message";
- what the error usually means (1-2 neutral sentences) and where to look
  (segment / XML field), behind "What it means and where to look"; open
  by itself when no related finding was found;
- no match: "ECHO doesn't recognise this error text yet." and the whole
  list as buttons.

A finding's own label separator reads "Supplier: headline" in the card
(no em-dashes in the card). The selection resets with every new result.

**Copy report** (Compare) gets one line, `Error reported: <text>` (the
pasted text, else the picked label), after the context lines. **Copy for
Transus** leaves it out: it holds mapping questions only, and most of
these errors point at one side's own message, whose Message checks never
go to Transus either.

### The catalogue

`ERROR_CATALOGUE` in `index.html`, one object per error:

| field | |
|---|---|
| `id` | stable id (also the dropdown value) |
| `label` | the known error text, as shown in the dropdown; must match its own `match` |
| `match` | regexes on the normalized text (lower case, no quotes, single spaces) |
| `types` | message types it usually comes with, or `null` for any |
| `meaning`, `where` | HTML, short and neutral, segment codes in `<span class="seg">` |
| `keys` | finding keys of the related findings |
| `elsewhere` | what to check outside ECHO, completing "ECHO sees nothing in this message that explains it; …" |

Findings are tied to errors by a **key**, never by headline text. A check
puts `fkey('some-key')` (an empty, invisible marker element) at the start
of its finding's HTML; it travels through every `add()` wrapper and
`perSideOnce` unchanged, and `stripHtml` drops it. Several keys:
`fkey('a','b')` (the GS1 check-digit finding carries `ean-check-digit`
and/or `sscc-check-digit` depending on what it lists).

- **Add an error**: add one object to `ERROR_CATALOGUE`, and a line to
  the matcher test in `tests/specs/error-picklist.spec.js`.
- **Wire a new check**: give its finding `fkey('<key>')` and add the key
  to the entry's `keys`. A new key needs no other code.

Current entries and keys:

| error | keys |
|---|---|
| Order number not numeric (Cannot parse purchase order number / non-numeric poNumber) | `order-not-numeric` |
| Purchase Order not found | `order-near-miss`, `order-missing`, `order-diff`, `order-co-only`, `order-ambiguous` |
| Ean not known | `ean-zeroed`, `ean-zeroed-in-output`, `ean-check-digit`, `item-one-side`, `blank-lin`, `no-identifier` |
| Unit price is unknown | `price-none`, `price-partial`, `price-some-lines`, `price-line-total`, `price-missing-side`, `price-shift`, `dtm-duplicate` |
| Packing List Reference must not exceed 15 characters | `packref-length` |
| Packing List Reference must not contain whitespace | `packref-space` |
| Duplicate reference (packing slip already received) | `packref-near-match` |
| Couldn't parse XML content | `illegal-char`, `illegal-char-file`, `xml-concatenated`, `xml-unreadable`, `xml-leading-text`, `tax-no-rate` |
| VAT percentage/amount is missing | `tax-no-rate`, `tax-rate-position`, `vat-diff` |
| SSCC not found / pallet without SSCC | `pac-missing`, `pallet-count`, `sscc-length`, `sscc-check-digit`, `sscc-none`, `sscc-pallet-missing`, `sscc-one-side` |
| Document number has been used before | (none: not visible from one message) |
| PO does not match supplier | `order-near-miss`, `order-diff`, `gln-sender` |
| Supplier GLN unknown / Unknown Supplier | `gln-sender` |
| Bol GLN unknown (buyer GLN not recognised) | (none) |
| Message type unknown (BGM type not accepted) | (none) |
| PackingList has no lines | `blank-lin`, `no-identifier`, `format-unknown` |
| EAN code not accepted | `ean-zeroed`, `ean-zeroed-in-output`, `ean-check-digit`, `no-identifier`, `blank-lin` |
| Quantity not accepted or negative | (none) |
| Packing list reference not accepted | `packref-length`, `packref-near-match` |

An entry may have no keys: some rejections can't be explained from the
message alone, and the card then says so and points to `elsewhere`. Labels
stay neutral (no "invalid"/"wrong"); the literal rejection texts are matched
through `match`.

## Header fields table

In Compare (ORDRSP/DESADV), right under the stats: one row per header field,
supplier value and bol value, each with the field it came from in small
type. ✓ = same, ≠ = differs (row highlighted), · = only on one side. Only
on one side is not flagged, because formats differ in what they carry. The
table only shows values; findings come from their own checks. It is always
collapsed (findings come first); its summary line says how many fields
differ ("3 differ") or "all shared fields match". INVOIC's Invoice details
table is collapsed the same way.

## Short findings, details behind "More info"

A finding shows a short headline plus the affected values (tags, old → new),
so the panel reads as a quick overview. The why and what-to-do go inside
`moreInfo(...)`, a collapsed `<details class="f-more">` toggle. "Copy
report" includes that text (without the toggle label), with a space between
every block, so text never runs together. "Copy for Transus" leaves it out:
it sends each finding's headline in full (never cut off mid-sentence), with
its tags — or, for a pallet mapping difference, what differs per item
(`transusDetail`) — as sub-items under it (capped at 30 with "…and N
more"). Its intro names the message ID (from the ZIP, folder or file name,
"Message_ID_…"), the supplier (name from NAD+SU or the ZIP's supplier
folder, plus GLN) and the document; Copy report starts with the same
lines, plus a "Created — supplier: … · bol: …" line: when each side's file
was made, from the UNB date and time (`msgCreated`). On bol's side that is
when Transus made bol's version. Without a UNB it falls back to the
document date, marked "(document date)", and otherwise says "not in the
message". "Copy report" marks each line
by section, never by severity: `[DIFFERENCE]` (Transformation differences),
`[MESSAGE CHECK]` (Message checks), `[INFO]`, `[OK]`. Applied to every finding
whose visible text ran past ~150 characters (ORDRSP, DESADV and INVOIC).
New findings follow the same shape: if the visible part needs more than
one sentence, the rest belongs in `moreInfo`.

## One finding per cause

- A per-side Message check that bol's output carries unchanged (same text
  apart from the side label) is reported once, as "Supplier (passed on
  unchanged to bol) — …", jumping to both sides (`perSideOnce`, used for
  every per-side check in Compare: GS1 check digit, RFF+BM length, pallet
  structure, ORDRSP action rules, DTM duplicates, no price, blank LIN, TAX
  issues, illegal characters, lines without an identifier, …). Only when
  the two sides differ does each get its own.
- Effects of one cause are sub-lines of its finding (`↳`, `.f-effects`),
  not findings of their own: an SSCC in a CPS without PAC lists "None of
  these SSCCs is in bol's output" and the SSCC-length note on the same
  values as lines of the PAC finding.
- One pattern is explained in one place: ORDRSP's date-only action 6 that
  bol carries as action 5 is the Good-to-know note only (not also a Message
  check, Amendment details rows and a badge suffix).
- INVOIC header rows and totals that are only on one side live in their
  table (Invoice details, Totals); a finding only exists when it adds an
  explanation (the RFF+CO order note). Rounding gaps on two or more lines
  are one grouped finding with a tag per EAN.

- ORDRSP: an item confirmed on one line and repeated on another with
  action 2 and every quantity 0 is the "Same item on more than one line"
  finding only. "Action 2 with cancelled quantity 0" is left out for those
  lines (`repeatedZeroItems`, via `ordrspRuleCtx`); it still shows for a
  cancelled line whose item isn't repeated.

## Copy report in Quick check

Quick check has a "Copy report" button under its Findings (only when there
are findings): the same plain-text shape as Compare's report
(`buildReportText`), with message type, document number, the supplier GLN
from NAD+SU, a "Created: …" line (UNB date and time, or the document
date) and "Marked as a test message" when the UNB says so. Built for
pasting into a ticket or e-mail to a supplier.

## A test message reads as a test

A message with the UNB test indicator set looked as alarming as a live one
(a test ORDRSP: four "!" findings, most of them test artefacts). Now:

- Quick check's summary opens with a "Test message" tag and, when there is
  something to look at, adds "Some of it may simply come from testing."
- "Looks like a placeholder or test value" is a note (info), not a "!",
  when the message itself is marked as a test. Without the indicator it
  stays a "!".
- Other findings keep their level: a test is exactly when a supplier wants
  to hear about them. ECHO doesn't decide what is fine in a test.

## Tables never contradict findings

- A line whose EAN bol's output replaced by zeros shows `supplier EAN →
  0000000000000` in the line table (Compare and INVOIC) with status
  Difference; the row used to say Match because the lines were still
  paired.
- The pallet / SSCC overview never shows a plain Match/OK pill for an SSCC
  a finding is about (`ssccFindingFlags`): a "Pallet mapping differs" or a
  zeroed-EAN SSCC is a Difference on both sides with the reason in small
  type; a Message check on the SSCC itself (check digit doesn't match, no
  PAC, not 18 characters, a zeroed EAN in Quick check) gives a "!" pill
  naming it. An SSCC in a PAC-less CPS reads "Not in bol's output (no
  PAC)", and the panel's summary points at the PAC finding instead of
  listing the same SSCCs again.
- The Quantities tile is labelled "Quantities (per EAN)" with a tooltip:
  it compares totals per EAN, nothing about dates, pallets, order numbers
  or zeroed EANs.

## Grouping repeated findings

Repeated findings of the same underlying pattern are grouped into one
block with the affected items listed as clickable tags
(`groupActionFindings`, `taxIssueFindings`) — never repeated once per
line. A supplier that trips one rule on every line should produce one
explanation with N tags, not a wall of near-identical paragraphs.

Where grouping isn't natural (e.g. a list of genuinely distinct charge
differences), cap-and-summarize instead: show the first handful in full,
then `"N more — see [table] below for the full list."` INVOIC's per-EAN
findings (missing on one side, and each "<field> differs" kind) use the same
`addCapped` pattern as ORDRSP/DESADV; they used to print one finding per EAN
uncapped. Ambiguous references are grouped per side and field, EANs as tags.

## Pill / status vocabulary

Keep these six meanings distinct and don't blur them:

- **Match** — compared values are the same.
- **Difference** — compared values differ, worth checking.
- **Minor difference** (was "Check") — a minor difference; the important
  values still match.
- **One side only** — sent on one side only, so it can't be compared; not
  counted as a difference (INVOIC totals and one-sided header rows without
  an explanation of their own). Neutral grey, like Not applicable — never
  a warning colour.
- **Not applicable** — the field isn't sent on either side, so it can't be
  compared at all.
- **Info** — an expected, soft difference, not counted as a mismatch.
- **OK** — no structural issue found (used for single-message checks with
  nothing to compare against).

Pills that aren't a problem (Not applicable, One side only) are neutral
grey; Info is info-blue. Faint text (`--text-faint`) and the "More info"
toggle are at least 4.5:1 on every panel colour; the primary button
(Compare) is a brighter blue than the bol brand blue so it stands out on
the dark panels.

A field absent on both sides is **Not applicable**, never **Match** (INVOIC's
Invoice details table used to show "Match" for, e.g., a packing reference
neither side sent). Info-level findings pass `cat:'info'` explicitly:
`compareInvoice`'s `add()` defaults to `'diff'`, and an info note left there
ended up in "Copy for Transus" (credit-note note, soft header rows, "not
compared", a total sent on one side only).

## Emotional register

The tool has a light, dry sense of humor in its rotating micro-copy (empty
states, easter eggs, loading messages) — this is intentional and adds
warmth to an otherwise dry inspection tool. Keep it dry and self-aware,
never mean, never at the expense of clarity. Findings themselves (the
actual analysis) stay strictly neutral — the personality lives in the
chrome around the findings, not in the findings' own wording.

## Deposit card

A deposit (statiegeld) is described in a card at the top of "Charges &
allowances", not in the Findings: green left border and an "Adds up" pill
when every observation reconciles, amber and "N points worth a look"
otherwise. Observations are one line each with a ✓ or a !. Only the points
worth a look are repeated as one Message check that links to the card.

## Helper status right after installing

A helper installed while ECHO is open only runs on pages loaded after it,
so a colleague saw "Not installed" until they reloaded by hand. After the
install click, coming back to the ECHO tab reloads it by itself when
nothing is loaded (no messages, no packages, nothing pasted), and opens
Settings at the helper block again (`sessionStorage` flag
`echo.openHelper`). With work on screen it never reloads: the note points
at the "Reload ECHO" button in step 4 instead.

The Settings gear turns 90° on hover/open, not 60°: the icon has eight
spokes 45° apart, so 60° left it crooked.

## Ticking the messages with an error (helper)

In the Transus Inbox and Outbox the helper's bar offers "☑ Tick the N with
an error" when rows on the page carry the portal's red cross icon (or an
error status written out). Search a supplier first, tick, and send: each
message brings its Transus status and validation report, and Report all
lists them together. The icon names come from the portal's "Select
message" list; that list itself is not used, because clicking a row there
selects the message for a Test.

## A support ticket's message (helper)

A Transus support ticket names its message only in the subject ("Order-
message with ID … sent to …"); the portal gives no link to it. Next to
"Back" the helper adds "↩ Open message <ID>" (a new tab, the ticket stays
open) and "➜ To ECHO" (a hidden frame, the ticket stays on screen). Both
search the Outbox and Inbox by that message ID (the portal's search box
takes a message ID in both lists), "sent to" the Outbox first, else the
Inbox first, and pick the row whose Message ID is exactly that number.
Not in either list: a calm note (Transus keeps messages 90 days, tickets
a year). Nothing on the ticket page is clicked.

## Field settings from View process (helper)

With each message the helper also reads the field tree Transus shows
under View process: the same request the View process button makes, the
answer only parsed as text (`DOMParser`, no script runs), the page never
shown, nothing on it clicked (no tab, no Test, no Impact analysis, no
"Select message"). Per field: its group (Header / Article /
ArticleInformation), its internal key from the tree's postback argument
(`…\Article;ArticleNetPrice;…`, stabler than the label), its label and
its circle colour. The helper skips it when the page has no View process
button.

ECHO shows it in the Transus status block as "Field settings in Transus",
collapsed, with a count per colour and per colour Transus's own legend
sentence in quotes ("This data is not supported by your trading
partner"). ECHO draws no conclusion from a colour: "you" and "your
trading partner" are Transus's words, as on its page.

A finding gets one dim line naming a field's setting only when its
`fkey` is in `TX_FIELD_FOR`, an explicit finding → field list (price
findings → Article net price, action 5/6 without a date → Delivery date,
…). No matching on names. The tree belongs to the message itself, so
supplier and message type always match. Both modes (the line is added
where `errMayTag` runs). The grouped action findings carry their rule key
as `fkey` for this.

## Package list and watched download folder

Downloading each message package and importing it by hand is the slow
part of the work, so the ZIP drop zone takes more than one package.

- **One ZIP** behaves as before: it opens, no list appears. A second,
  different ZIP arriving later starts the list with the first one kept
  in it, so packages that come in one at a time are not lost.
- **Several ZIPs** (dropped or selected together) land in a list under
  the drop zone, one row per package: mark, kind, name, and what the
  mark means in words. The first opens; a click opens another. The open
  one has an accent edge, ones already seen are dimmed. "Check all" sits
  in the list header, apart from the rows.
- **An order per package**: the order added in Compare goes with the open
  package, and with every other package in the list whose message names
  the same order number (`pkgOrderAttach`). Opening a package brings its
  own order back, or an empty order slot. Before this, one order stayed
  for the whole list, so a second package for another order read "the
  added order is for a different order". A package with an order shows
  "order <number>" in its row. Removing the order only takes it off the
  open package. The first single ZIP keeps its order when the list
  starts.
- **Report all** (list header): one plain-text report with the findings
  of every package from the **same supplier as the open one**, copied to
  the clipboard ("Copy report again" until the list changes). The
  supplier is the GLN in each package's own supplier file (NAD+SU,
  SupplierGLN, AccountingSupplierParty), else the supplier name from the
  Transus helper. Packages from another supplier, or with no supplier
  found, are left out of the text: the report only counts them, the
  status line names them. Safety rule: a report goes to people, so one
  supplier must never get another supplier's data in it.
- **Kind in the list**: every package is peeked at as soon as it is
  listed (only the supplier file, only to name its type), so its button shows
  the message kind in words (Order response, Despatch advice, Invoice,
  Order) in front of the file name, because a row of message IDs says
  nothing about what is in them.
- **Details from where the package came from**: a helper in the browser
  may hand over the supplier's name, the portal's status and a link back
  together with the file (`data-pkg-meta` on the ZIP input, keyed by file
  name). The supplier goes in front of the name in the list. Status,
  the text the portal shows with it (the reason of a delivery error) and
  "Open in Transus" stand in their own block with the result,
  directly above "Got an error message?": labelled "Transus
  status", the text in normal size, quoted as it came. On the folded
  import line it was small grey type that read as a footnote. When the
  text is one ECHO knows, it is put in the error bar by itself (no focus
  taken), so the meaning and the related findings show at once. Not a
  finding of ECHO's and not a verdict. They are shown as they
  came, never used in a check, and a link is only kept when it points at
  the Transus portal. "Get the order from Transus" is only visible when
  such a helper announced itself (`data-pkg-bridge` on `<html>`) and the
  message on screen has an order number and no order added yet.
  With several documents in the supplier file (one interchange with 8
  DESADVs, a real case) the order number comes from the document Compare
  matched to bol's (`matchFactsPair`), not from the first in the file:
  that fetched a different order, which ECHO then rightly reported as
  "The added order is a different order".
- **Reprocess from the list** (helper 3.17, guards tightened in 3.18):
  the one place where the helper changes something in Transus. Three
  guards, all needed:
  1. The switch (`echoReprocess`) is off by default and sits in its own
     closed **Experimental** block in ECHO's Settings (`#expSet`, slot
     `#pkgExpSlot`), apart from the everyday switches. Switching it on
     asks first, in words that say it changes something in Transus;
     Cancel leaves it off.
  2. With it on, the send bar in the **Inbox** gets "↻ Reprocess N" for
     the ticked rows Transus marks with an error; other ticked rows are
     left alone, 25 at most per run. A click lists each message (type ·
     document number · sender) and asks to **type the number of
     messages**. Cancel, Enter on an empty box or another number does
     nothing ("✕ Nothing reprocessed: the number did not match").
  3. Per message in the hidden frame: the portal's own Reprocess button,
     and Yes on the portal's own question only when it is the one about
     receiving the message again; any other question is left unanswered
     and the message counts as failed. Each step is taken once, nothing
     is retried.
  The bar ends with "✓ N asked to reprocess" (Transus needs a few minutes
  to show the result). Never in the Outbox. Anything new that changes
  something in Transus goes into the Experimental block with the same
  guards.
- **A helper that is behind says so**: ECHO knows the newest helper
  (`HELPER_LATEST`, equal to the file's `@version`). When the running
  helper reports an older version, a bar above the tabs says "A new
  version of the Transus helper is ready: X (you have Y)" with "Update
  now" (the install address, Tampermonkey offers the update) and "Later"
  (hidden until the next version, kept per browser). The Settings pill
  reads "Update available · Y → X" in the warning colour. Tampermonkey
  itself only looks about once a day, so without this nobody could tell.
  The update is kept as short as it can be: the Settings line itself has
  an "Update" link next to the pill (no need to open the block), ECHO
  reloads by itself on coming back when nothing is loaded, and with work
  on screen the bar turns into "Reload ECHO". Transus needs no reload:
  it runs the new version on the next page opened. The one click that
  cannot go is Tampermonkey's own Update.
- **A button that waits on Transus never looks stuck**: "Get the order
  from Transus" in ECHO and the helper's own buttons in the portal ("To
  ECHO", "Side by side", the support-ticket buttons, the send bar in the
  Inbox/Outbox) show a spinner, the step they are on ("Searching the
  Outbox for order …", "Downloading the message", "Sending 2 of 5") and
  the seconds so far. Never the faded look of a disabled button. A
  failure starts with ✕ and stays about 15–20 s, a success with ✓. When
  no Transus tab takes the order request within 5 s, ECHO says so at
  once instead of after the 70 s wait. In the portal only a text node
  changes each second, so the helper's page watcher is not woken.
- **Mark on the Transus status**: the status is one pill (a round mark
  and the portal's own words, tinted in the mark's colour) next to the
  small "Transus status" label. A green tick when the
  status says confirmed and no text came with it, a red cross for a
  status that names an error, a neutral dot for anything else (on its
  way, waiting, a wording ECHO has not seen). The mark goes by Transus's
  own words and repeats Transus; it is not ECHO's view of the message.
  With a confirmed status the "Got an error message?" bar is not shown:
  there is no error to paste. Three wordings are known from the portal:
  "Received and confirmed" (green tick there), "Received" (blue tick
  there: taken in, not confirmed yet; ECHO shows a blue tick too and
  keeps the error bar) and "Delivery error" (red cross, with the text
  the receiver gave). Any other wording gets the blue dot.
- **Working through a longer list**: Alt+↑ / Alt+↓ open the previous and
  next package (plain ↑ / ↓ when a row is selected; the plain keys are
  left alone elsewhere because they scroll the page). With more than one
  package the list header has a search field: three characters or more
  leave only the packages whose raw text contains them, so an EAN, SSCC
  or number is found across the whole list.
- **Two messages from one supplier** (a closed line behind Settings,
  there once the list holds two packages): takes
  the supplier's own file from two packages and lists the building blocks
  one has and the other doesn't: segment + qualifier for EDIFACT, element
  path for XML. This is deliberately not a transformation check and not a
  finding: values are never compared, nothing is counted in a verdict,
  and the wording stays "only in the first / second message". It answers
  "what did this supplier start or stop sending", nothing more. Two
  different formats are said to be different, not diffed.
- **Marks in the list**: a package that has been compared carries the
  level of its verdict card (✓, !, ⚠), read from that card so the two
  can't disagree. A pair that gave no comparison shows `·`, a ZIP with
  one message shows `1`. **Check all** runs every unmarked package once
  and then opens the first one with a ⚠, else a !. During that run a
  single-message ZIP is only marked, it does not switch to Quick check.
  Each row has a ↓ (download that package) and a × (take it off the
  list); with more than one package the head has **Download all** (one
  bundled ZIP, so the browser doesn't ask about a row of downloads) and
  **Remove all**. Removing only empties the list, never a file on disk,
  and a watched folder doesn't bring a removed package back.
- **Empty start screen**: with nothing loaded only the drop areas and the
  one status line show. The order row and the buttons (Compare, Reset,
  Analyze, Clear, delimiters) come with the first file or pasted text.
- **Settings reads without knowing ECHO**: one line under the gear says
  these are optional extras. Every option has a plain title that says
  what you get, one sentence under it that stays visible while the
  option is closed, and where it applies a small status pill. No
  option is named after its mechanism: "Open Transus messages here in
  one click", not "Transus helper"; "Pick up downloads by themselves",
  not "Watch a download folder". Order is by how much it saves: the
  Transus button, the BigQuery button, the watched folder (described
  as the route for when you don't use the button).
- **Transus helper block**: the first option behind Settings, always there,
  with a small status pill ("Not installed", or "Active" plus the
  version when the helper announces one). The status follows the mark
  the helper puts on the page (`data-pkg-bridge` and, optionally,
  `data-pkg-bridge-version` on `<html>`). Opened it gives four steps:
  Tampermonkey from the Chrome Web Store or Edge Add-ons, the "Allow
  user scripts" switch, one button that installs the helper, reload.
  The install button is a plain link to `echo-transus.user.js` on the
  Pages site; Tampermonkey takes over a link that ends in `.user.js`
  and keeps the helper up to date from the same address. With the
  helper active the button reads "Get the newest version now". The
  helper file holds no supplier data and no internal query; those stay
  in the browser.
  The helper's own switches (send by itself, show the button, show the
  tick boxes) are put in this block by the helper (`#pkgHelpSlot`), and
  with the helper running the install steps fold away behind "Install
  again or update".
  Seen in practice: with the extension freshly installed and "Allow
  user scripts" and Site access both set right, the button still showed
  a page of code and Tampermonkey's menu said "no access to this page",
  until the browser was closed and opened again. So the restart is part
  of step 2, not a tip at the end. `sw.js` also leaves `.user.js` alone,
  so the file always arrives as a normal page load; whether that
  mattered is not known. The way round stays in the block (Dashboard,
  Utilities, Import from URL).
- **Watch a download folder** sits behind a small collapsed "⚙ Settings"
  line at the very bottom of the page, above the footer, so it is not in view all the time; it opens
  by itself while a folder is being watched. (Chrome and Edge only, the
  button stays hidden elsewhere): pick the folder once, ECHO lists the newest 40
  packages, newest first, and checks every few seconds for new ones. A
  new package gets a dot and, with the checkbox on, opens by itself.
  The folder is only read. Chrome and Edge refuse the Downloads folder
  itself ("contains system files") but accept a subfolder of it, so the
  button's tooltip says to use one. The choice is remembered in the browser, so
  next time it is one click ("Watch … again") plus the browser's own
  permission question.
- Nothing is uploaded: the packages are read from disk in the browser,
  same as a dropped file.

## Small things that hold everywhere

- **Tab switch**: the new view swipes in over 0.22 s from the side its
  tab is on (order Compare, Quick check, Side by side). Off with
  reduced motion, like every other animation.
- **A narrow window is normal** (ECHO next to the portal). Nothing may
  push the page wider than the window: the package list's header wraps
  and its search box takes a row of its own, the three tabs stay on one
  line each (the grey sub-labels go first, then the icons).
- **The result comes first.** With a Quick check result on screen the
  import block steps back: a slim drop zone ("Drop another message here")
  and a short text box. Compare already folds its import block.
- **A note above the result is one slim line** (`.notes-panel`), not a
  panel with the height of a section.
- **Fold-outs look the same everywhere**: same font for every `summary`,
  also in the invoice view.
- **A switch label is a sentence**: normal case, not the capitals of a
  field caption.
- **Back to the top**: far down a long result a round button bottom
  right brings the verdict back.
- The selected tab carries `aria-selected`.

## Tab order

The three tabs (Compare, Quick check, Side by side) can be dragged into
another order with the mouse (the same sliding drag as the Side by side
columns), or moved with Alt+Shift+arrow on a focused
tab. The order is kept in this browser (`localStorage`, `echo.tabOrder`),
the same kind of convenience as the Transus language; the swipe when
switching follows the order on screen.

## Side by side

A third tab next to Compare and Quick check, for looking only: the
messages themselves in columns, nothing checked and nothing concluded
(so the parity rule does not apply; there is no check here to mirror).

- **Dragging columns**: a column's head can be dragged left or right with
  the mouse to change the order (`dragSort`, pointer events). The column
  follows the mouse and the others slide aside as it passes their middle;
  it settles into its place when let go. Each column keeps its scroll
  position (the list follows the page, nothing is redrawn). A drag is not
  a click, so a dragged tab doesn't also open.
- **The whole screen.** On this tab the page drops its 1440px limit and
  uses the full width (`.app.wide`).
- **Up to four columns, more on a wide screen** (`sxMax`: about 380px a
  column, six at most). One more is refused with a plain sentence, it
  does not push another one out.
- **Where a column comes from**: a package from the list (a chip per
  package; a helper that sends ticked messages from the portal fills
  that same list), a pasted text (the "Paste a message" box, or Ctrl+V
  anywhere on the tab outside a field), or opened files.
- **Original or bol output.** A column from a package knows both of its
  messages and has its own "Original | bol output" switch. With two or
  more different packages on screen, one switch above flips them all,
  and new columns start on that side. A package shown as its own pair
  (both messages) is left alone by that switch.
- **Coming from Compare**: opening the tab while empty shows the pair
  that is open in Compare, supplier left, bol right. "Show the pair from
  Compare" brings it back later.
- **Colour says which side**: the supplier colour on top of an original,
  the bol colour on a bol output, grey for a pasted or opened message.
- **From Transus**: the helper's "⇉ Side by side" button (on a message
  page, and in the Inbox/Outbox bar for ticked rows, helper 3.13) sends
  the package with `view: 'side'`. ECHO puts it in the package list and
  its messages straight into columns (`sxAddPkgPair`, each side once),
  without running Compare.
- **Finding a value**: typed in the find box, or selected in one
  message, it is marked in every column, each scrolls to its first hit
  and says how many lines have it, or "not in this message". That is a
  search, not a comparison: no line is ever called different.

## BigQuery query for invoices

Settings has a field for the colleague's own BigQuery query, with
`{invoice}` where the invoice number goes (`{invoices}` gives a quoted
list for `IN (...)`). It is kept in this browser (localStorage) and never
in the repo: table names are internal. With a query set, every invoice
result, in Compare and Quick check, has "Copy BigQuery query": it fills
in the invoice number(s) of the supplier message (one query per invoice
for `{invoice}`) and copies it. ECHO never runs the query. Without a
query there is no button at all, in ECHO or in the portal: this is one
person's tool, and for everyone else it would be one more thing on the
page that means nothing. The Transus helper keeps a copy of the query
for its own buttons in the portal, which follow the same rule.

The same goes for anything else that only some people use: off until
that person switches it on, and invisible while off.

## Installed app

On GitHub Pages Chrome and Edge offer to install ECHO (address bar icon,
or menu > Install). The installed app has its own window, opens without
a network, and is offered under "Open with" for .zip, .xml, .edi,
.edifact, .dat and .txt files. Opened files land as if dropped: packages
in the package list (Compare), one loose message in Quick check. Two
loose files are not compared: which is the supplier's can't be told from
the file alone, so the first opens in Quick check and the status says to
use the Supplier and bol boxes. When the browser hands a file over but
won't let ECHO read it, the Quick check status says so and points at
dropping the file; it never ends in an empty ECHO without a word.

Checked against a really installed app (Chromium's own file-handling
path, app open and app closed): a loose message and a package both
arrive. So when "Open with" does nothing on someone's machine, look at
the machine first (a blocked app launcher, the browser's "open files of
this type" permission for ECHO), not at the page.

The service worker is network first: a new version on Pages is used as
soon as it is reachable, the cached copy only when offline, so there is
no "reload for the new version" step. It caches ECHO's own files only,
never a message. Opened as a local file, none of this runs.


## Transus validation report

A message Transus could not deliver "due to validation errors" has its
errors only in the portal's validation report (a PDF behind "Download
validation report" on the message page) or behind View process and the
data source's Test tab. The helper fetches that PDF with the package, only
for such a message, through the same kind of request as "Download message";
it clicks nothing else there (never View process or Test; Reprocess only
as described under "Reprocess from the list" below). A report can
also be dropped or picked next to an open package. ECHO reads the PDF itself
(`parseValidationReportPdf`) and lists the errors under the Transus status,
labelled "Transus validation", in Transus's own words, apart from what bol
reports. A quoted value jumps to the message only when it is in it.

A message stopped at validation gets no bol version from Transus, so its
package holds only the supplier's file. ECHO opens it in Quick check (as
any one-message package) and says why ("Stopped at Transus's
validation"), with the Transus status and validation errors there too
(`quickPkg`: the package stays linked while the text in the box is
unchanged). A report dropped in Quick check goes with that package. Report
all adds the validation errors under such a package.

Such a message can still be checked against its order there. "Get the
order from Transus" moves to wherever the message is (Compare or Quick
check, `pkgOrderSync`), and works for invoices as well as order
responses and despatch advices (`msgOrderNos`). The helper always hands
the fetched order to Compare's order input; when the button sat in Quick
check, ECHO puts it in Quick check (`orderFetchMode`), so the helper did
not need to change. A package from the list keeps its order in Quick
check too, and an order added there is kept with the package.

When Transus's reason names validation errors but no report came along
(a helper older than 3.11, or a package downloaded by hand), the Transus
validation block says so: where the report is in Transus, that it can be
dropped here, and, for an older helper, that updating it brings the
report along by itself.

The report button didn't hand the PDF to helper 3.11 in the real portal
(cause not seen yet). From 3.12 the helper follows a download link the
answer page names itself (redirect, frame, window.open; portal only), and
when that doesn't work either it passes a short note of what came back
(status, type, size, which download signs the page holds; no message
data). ECHO shows it as "Fetching it didn't work: …".

The first validation error (or Transus reason) that the error catalogue
knows goes into the "Got an error message?" bar by itself (`errAutoPick`),
so the matching finding is tagged without pasting anything.
The bar then says "from the Transus status" and doesn't list the values
again ("From your error text" is for pasted text only).

Transus repeats its reason per item ("Unit price is unknown; item EAN:
…,Unit price is unknown; item EAN: …", cut off at 400 characters). Two or
more of those read as one line per reason, "Unit price is unknown (5
EANs)", with the items as tags, clickable when they are in the message
(`txReasonHtml`). The same text no longer shows three times on one
screen.

Worth checking in Compare follows the same rule as Message checks: an
observation that reads the same on both sides is shown once, labelled
"Sent by the supplier, not changed by Transus" (`worthCheckingBothHtml`). The label
used to read "Supplier (passed on unchanged to bol)", which left a
specialist asking what to do with it. "Supplier, same in the bol version"
was tried next and still needed translating. The label now says plainly
who sent it and that Transus did not touch it, so it is something to
raise with the supplier, not a mapping question. The
"Order reference missing on N lines" observation is gone: with a header
order number it is structural, without one `checkOrderSomeLines` reports
it as a Message check.

## Several messages in one file

A real invoice file held 23 invoices: Quick check showed them as a long
stack of full overviews and nothing said which one needed a look. A file
with more than one invoice now starts with one table (invoice, date,
order, lines, payable, its own Quick check result) and a summary line;
the invoices below stay closed until a row is clicked.
