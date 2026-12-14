# Testing methodology

Non-negotiable, no exceptions:

1. **Never** conclude a fix works from theory. Test against the actual
   uploaded production message (or a synthetic file built to reproduce its
   exact structure) every time.
2. Keep a running regression suite and re-run **all** of it after every
   change, not just the scenario just touched.
3. Use a headless browser (Playwright) to functionally test the actual
   tool — open the file, set both sides, click Compare / run Quick check,
   read the rendered result — not just code review.
4. `node --check` on the extracted `<script>` block after every edit,
   before functional testing.
5. When a test's own assertion fails, check whether the assertion is
   stale before assuming the application regressed. This happened
   several times: a test asserting old wording after a deliberate
   rewrite, a case-sensitivity mismatch against CSS-transformed
   (uppercased) text, an incomplete synthetic fixture missing a field the
   check actually needed.
6. Reading rendered text back with `.innerText` can silently miss content
   that's present in the DOM but not laid out the way Playwright expects
   — if a check "isn't showing up" in a test but you're confident the code
   path runs, check `.innerHTML` before assuming the feature is broken.

## Suggested harness

A `/tests` folder with Playwright, loading the built `index.html` directly
via `file://`, is enough — no dev server needed, matching the product's
own zero-dependency philosophy. Keep fixture files (the synthetic
EDIFACT/XML snippets below) as actual files in the repo, not inlined in
the test script, so they're easy to extend and diff.

## Regression scenarios worth a permanent fixture

Each of these caught a real, otherwise-invisible bug. Recreate them as
actual test fixtures, don't just keep this list as prose:

- **ORDRSP**: action-6-without-backorder findings grouped into one block,
  not repeated per line, and described neutrally as a recognized
  delivery-date-only amendment rather than a suspected mistake.
- **ORDRSP**: a message where none of its accepted lines carry a net price
  anywhere is flagged (both Quick check and per-side in Compare), rather
  than read as a clean match just because quantities and actions agree.
- **ORDRSP**: a net price (`PRI+AAA`) missing on only one of two lines for
  the same item split across different actions is flagged as a
  Transformation difference (never lost by aggregating purely per EAN),
  plus a standalone single-message observation in both Quick check and
  Compare.
- **ORDRSP** (and **DESADV**, same shared parser): a `DTM` qualifier
  (e.g. `67`, `69`) repeated within one `LIN` group with different dates
  is flagged as a Message check (never sent to Transus). Grouped by
  qualifier code; runs standalone in Quick check and per side in Compare
  for both message types.
- **ORDRSP**: a run of ≥3 consecutive lines where bol's net price for
  line *i* exactly matches the supplier's own price for line *i−1* is
  flagged as one grouped "price shift" finding, not N independent
  "net price differs" findings — the last line in the run explicitly
  called out as having lost its own price entirely. Compare-only (needs
  both sides). When the line right before the run also tripped the
  duplicate-`DTM`-qualifier Message check, the finding names that line as
  the likely trigger instead of leaving the two findings unlinked.
- **ORDRSP (TRANSUSXML `<Article>` dialect)**: a cancelled quantity
  (`CancelledQuantity`, distinct from `RejectedQuantity` even when the
  latter is present as a literal `"0"`) is read correctly, correctly
  derives action 6 when paired with a delivered quantity and no
  backorder, doesn't trip the "action 6 without backorder" Message check,
  and `ArticleNetPrice` is read into the net-price comparison.
- **DESADV**: GTIN-12/13 leading-zero padding normalized across sides.
- **DESADV**: bol's GTIN blanked entirely, falls back to article code.
- **DESADV**: bol's GTIN blanked *and* no article code anywhere — resolved
  via single-item-per-pallet SSCC pairing, not left as "missing".
- **DESADV**: pallet-weight sum vs. shipment-total mismatch detected.
- **DESADV**: blank `LIN'` segments detected and excluded from the line
  count.
- **DESADV**: `RFF+BM` (bill of lading number), when present, is shown as
  the "Packing reference" instead of the BGM document number — leading
  source, not a second field — in both Quick check and Compare.
- **DESADV**: a Packing List Reference (`RFF+BM`) over 15 characters is
  flagged, per side, in both Quick check and Compare — never sent to
  Transus.
- **DESADV**: a CPS group with an SSCC but no `PAC` segment is flagged as a
  confirmed (per Transus support) cause of the SSCC not reaching bol, in
  both Quick check and per-side in Compare. A 20-character SSCC (an
  Application Identifier prefix bol's docs say not to send) is flagged too,
  separately, at info level.
- **DESADV**: many pallets missing an SSCC are grouped into one finding per
  side with a collapsed tag list, not one finding per pallet. In Compare,
  when neither side has any SSCC, that is one "Neither message contains an
  SSCC" finding listing both sides' pallets (not three findings).
- **ORDRSP/DESADV**: Worth checking's "EANs appear a different number of
  times" counts per EAN + order (a multi-order message isn't flagged just
  for repeating an EAN once per order) and labels by EAN, not article code;
  an order list past ~20 collapses in the Compare strip and header table.
- **DESADV**: the SSCC length finding says when a value is "00" + a valid
  SSCC-18, or a 17-digit value valid with a leading 0, in both modes.
- **DESADV**: the Header fields table's Packing reference falls back to
  `RFF+DQ`/`RFF+AAS` (source labelled) when there's no `RFF+BM`.
- **DESADV**: a nested `CPS` group that carries its own SSCC is marked as
  "nested under" its parent pallet's SSCC, not shown as an independent
  pallet; a pallet overview past ~20 entries in Quick check defaults to
  "Only show flagged" with a toggle to see everything.
- **ORDRSP/DESADV**: a single search box, positioned just above the tables
  it filters (not at the very top of the results), filters Amendment
  details, the line table, and the pallet/SSCC overview together, live, by
  EAN, order number, SSCC or article code, in both Compare and Quick check
  — and a search match overrides the "only show differences"/"only show
  flagged" filter and Amendment details' collapsed state, rather than
  being hidden by either.
- **ORDRSP/DESADV**: Amendment details (backorder/amendment lines)
  collapses past 5 rows behind a "Show all N amendment lines" button, in
  both Compare and Quick check.
- **DESADV**: a pallet `CPS` group that wraps nested package `CPS` groups
  (instead of carrying items directly) but has no SSCC of its own is
  flagged, even though the packages nested inside it each carry their own
  — bol's system never reads an SSCC below pallet level, so this pallet
  has no usable SSCC at all. A bare shipment-root `CPS` (no `PAC`/`GIN`,
  just grouping several independent pallets) is never itself flagged for
  this, even when real pallets are nested under it.
- **DESADV**: a supplier's flat, quoted-CSV DESADV dialect (`"ENV"`,
  `"HDR"`, `"PAC"`, `"LIN"`, `"CNT"` records, no EDIFACT segment syntax at
  all) is read correctly — items, quantities, order number and pallets
  with their SSCCs — rather than silently producing zero supplier lines
  and showing every item as "missing," in both Compare and Quick check.
- **DESADV**: the CSV dialect's `HDR` arrival date is read (Header fields
  table and Quick check), matching bol's `DTM+132`.
- **ORDRSP**: the same supplier's CSV dialect, ORDRSP variant, is routed to
  its own parser (not the DESADV one) based on the `HDR` record's own
  document-type field, in both Compare and Quick check — rather than
  reading every action code as "(none)" and every item as the literal
  string "EAN".
- **DESADV (TRANSUSXML `<Messages>` dialect)**: a file with no `<?xml`
  declaration is routed to the XML parser, not the EDIFACT one. Lines,
  SSCCs and the `<DespatchUnitReference>` box link are read, no false
  "no PAC segment" finding appears, and bol's order numbers shifted by one
  line show up as per-item order-number differences. Covered in both Compare
  and Quick check.
- **ORDRSP/DESADV**: an all-zeros EAN is flagged. In Compare it is a
  Transformation difference when only bol's output is zeroed, and that
  line isn't repeated as a Bol message check. In Quick check it is a
  standalone Message check. Several zeroed lines on one pallet are paired
  by line number, so there is no knock-on "Item ?" difference.
- **DESADV**: a changed despatch date (`DTM+11`) or expected delivery date
  (`DTM+132`) between supplier and bol is a Transformation difference.
  Identical dates are never flagged. This check is Compare-only.
- **DESADV**: several CPS groups / XML units sharing one SSCC are compared as
  one pallet (no false "Pallet mapping differs"). A packing reference that
  almost matches the despatch advice number (only a suffix of up to 3 characters differs, or only the case)
  is a Message check in both modes.
- **ORDRSP/DESADV/INVOIC**: an EAN/GTIN (8/12/13/14 digits) or SSCC (18
  digits) whose GS1 check digit doesn't match is a Message check, per side,
  in both modes. Synthetic fixtures must use valid check digits, or this
  check adds findings that unrelated tests then count.
- **DESADV**: the SSCC stat and overview count distinct SSCCs, not CPS
  groups ("117 groups, 8 SSCCs").
- **ORDRSP/DESADV**: the "Header fields" table in Compare shows supplier vs
  bol per header field, with the source field (RFF+BM, PackingSlipNumber,
  DTM+11, …). It is collapsed; the summary says how many fields differ.
- **UI**: long explanations sit behind a collapsed "More info" toggle, and
  "Copy for Transus" contains the headline (never truncated) plus the tags
  / per-pallet differences as sub-items, not the More info text. Its intro
  and Copy report name the message ID (ZIP name), supplier (name, GLN) and
  document; Copy report never runs text together ("(1 difference) item").
- **ORDRSP/DESADV**: an order number that is another order number in the
  same message minus 1-2 leading characters is a Message check in both
  modes, reported once if bol's output carries the same. The header table
  doesn't show a false ≠ for header-only vs line-only orders.
- **DESADV**: an article placed on another pallet in bol's output (supplier
  sub-CPS per article, bol lists every LIN after the last pallet) is flagged
  per SSCC as a pallet mapping difference.
- **DESADV**: a top-level consignment `CPS` with a summary `PAC` (followed
  by pallets that each carry an SSCC) is never flagged as "No SSCC at
  pallet level", in either mode.
- **ORDRSP/DESADV**: the "Distinct items" stat is labeled and explained via
  tooltip, not a bare "Items" count that reads as a total-units figure.
- **ORDRSP/DESADV**: the Compare verdict headline is driven by
  Transformation differences only. A Message check alone, even at err level
  (RFF+BM too long, no PAC, an ORDRSP action rule), gives the calm "The
  mapping looks right; … has something worth a look" headline, never "lost
  in translation", though its icon shows ⚠; a DESADV with a Transformation
  difference at warn level never says the output matches.
- **ORDRSP**: each action rule keeps its own level (a warn rule never shows
  as err because another rule on the same line is err); the action-6
  date-only amendment is info. Short headline + "More info", in Compare and
  Quick check.
- **DESADV**: order numbers shifted one line down in bol's output (bol line
  i = supplier line i−1, run ≥ 3 changed lines) are one grouped
  Transformation difference, not N per-item findings; an unrelated
  order-number mismatch is its own finding at Difference level (row status
  Difference, not Check). Compare-only.
- **UI**: Copy for Transus' "…and N more" counts the items behind a capped
  "N more item(s)" summary, not the number of left-out findings.
- **DESADV**: pallet overview — an SSCC with no items on one side while
  the other side has items for it is a Difference ("0 items", not "1 item"
  and "Match"); a line with a zeroed EAN reads "EAN zeroed", not "No
  items"; the quantities next to the pill are SSCC totals on both sides.
  Quick check shows the same labels.
- **DESADV**: SSCCs only in the supplier message that all sit in CPS
  groups without PAC are a Message check pointing at the PAC finding, not
  a Transformation difference sent to Transus; with PAC present they stay
  a Transformation difference.
- **DESADV**: SSCCs only on one side are listed as clickable tags,
  collapsed past ~20, not one long inline list; "Pallet mapping differs"
  is headed by its SSCC and difference count, the per-item differences in
  More info.
- **DESADV**: "Pallet EAN repeated as item" and "Item not linked to a
  pallet" are one grouped finding each (tags per item), not one per line;
  the shipment-weight and "No SSCC found" findings have a short headline +
  More info; warn-level pallet pills use "!" (⚠ is for errors), in both
  modes.
- **DESADV**: a message with only `RFF+BM` (empty BGM number) is not
  flagged "no packing reference", in either mode. The near-miss finding is
  headed "Packing reference almost matches the document number" with both
  values visible and the advice in More info; the header table row is
  "Packing reference".
- **ORDRSP**: a changed confirmed delivery date (`DTM+67`) is a grouped
  Transformation difference, compared per (item, action) bucket like the
  net price, only when both sides state it (Compare-only). Quick check's
  Lines table shows the delivery date and net price per line.
- **ORDRSP**: supplier action 6 used as a date-only amendment that bol's
  output carries as action 5 (same `QTY+12`, same `DTM+67`, no
  backorder/cancel) is one grouped Good-to-know note, not N "action codes
  differ" errors; a line whose `DTM+67` changed is still an action
  difference. Compare-only (needs both sides).
- **ORDRSP**: header function vs line actions — `BGM+29` with a cancelled
  line and `BGM+27` with an accepted line are grouped warn Message checks
  (never Copy for Transus); a date-only action 6 under `BGM+29` stays the
  info rule, its More info naming the header (and the Compare remap note
  naming `BGM+29`). `QTY+83` on action 6 without `DTM+506`, and `QTY+83` on
  action 2, are warn; an accepted line without `DTM+67` is warn only when the
  header has no delivery date; a net price missing on some (not all)
  accepted lines is warn, never doubled with the all-lines finding or the
  cross-side "Net price is missing" difference. A normal message, a
  header-only `DTM+2` and an XML dialect without a BGM function or line
  dates stay quiet. Compare and Quick check.
- **ORDRSP**: "Worth checking" counts any of QTY+12/83/182 as a quantity,
  so a cancelled line (action 2, QTY+182 only) isn't "Quantity missing".
- **ORDRSP/DESADV**: message values in Compare findings (article code,
  quantity, action, order number) are HTML-escaped — `ART<b>1` shows as
  text, never as markup.
- **UI**: "Copy report" marks each finding by section — `[DIFFERENCE]`,
  `[MESSAGE CHECK]` (Message checks), `[INFO]`, `[OK]` — never `[ERROR]`, which read
  as "you did something wrong" on a supplier's own message check.
- **INVOIC**: multiple VAT-rate groups summed correctly for the taxable
  total (both the TRANSUSXML-style and bol's-own-UBL-style aggregation).
- **INVOIC**: TAX segment missing rate detected and grouped.
- **INVOIC**: qty×price vs. line-amount gap flagged only outside a
  rounding tolerance, and never sent to Transus.
- **INVOIC**: a uniform percentage gap shared by several/most lines is
  grouped into one finding, not repeated once per line — while a
  genuinely different, one-off gap stays its own individual finding.
- **INVOIC**: line-level allowance correctly shown as "not forwarded
  (expected)", not as a difference.
- **INVOIC**: a UBL line-amount gap that exactly matches a charge is
  treated as a match, not a difference.
- **INVOIC**: the same for a line-level allowance
  (`ubl-line-amount-after-allowance.*`): one side's line amount before the
  discount, the other's after it, reconciling exactly, is a match.
- **INVOIC**: a VAT-rate position mismatch between line-level and
  summary-level TAX segments is flagged (in both Quick check and Compare),
  and never sent to Transus.
- **INVOIC**: the VAT number is shown per party in the top-level "Invoice
  details" table, not just buried in the detail panel.
- **INVOIC**: a line-level charge (e.g. `RAD`) matches across sides despite
  a GTIN-12/13 leading-zero difference on that line, instead of showing up
  as two contradictory findings ("only on the supplier" and "only on bol"
  at once).
- **INVOIC**: an illegal XML control character (e.g. `0x16`) in an `IMD`
  item description is flagged as a Message check on the supplier side
  (both Quick check and Compare), and when it's already inside an XML
  file (e.g. bol's own generated invoice), ECHO strips it and shows a
  loud banner explaining why delivery genuinely failed rather than
  silently showing an empty result.
- **INVOIC**: when bol's own `LegalMonetaryTotal/LineExtensionAmount` is
  stuck at 0 but every `InvoiceLine`'s own line amount is correctly
  populated, the parser falls back to summing the lines instead of
  reporting a false "Total line amounts differs" against a header field
  bol's own downstream system doesn't rely on either.
- **DESADV (TRANSUSXML)**: header and line fields are told apart by position:
  a header-only `<OrderNumberBuyer>` applies to every Article (no false
  "order numbers differ"), an Article's own `<DeliveryDate>` never stands in
  for the header date, and a unit keeps its own `<LineNumber>` even when its
  nested Article comes first.
- **DESADV (TRANSUSXML)**: several `<Message>` elements in one file are
  split and paired by document number in Compare (not pooled into one), and
  shown one at a time with a picker in Quick check. A multi-`UNH` EDIFACT
  interchange gets the same picker in Quick check and keeps its message type
  per split message in Compare (the `UNA`-prefix bug).
- **Encoding**: a UTF-16 XML without a BOM is decoded and compared
  normally (not every line "missing"); windows-1252 characters (É, Ø, È)
  survive in Quick check; a UTF-16 XML inside a ZIP is decoded too.
- **INVOIC (TRANSUSXML)**: a date with a time part (`202601151200`) is
  normalized, not reported as "Invoice date differs"; an invoice labelled
  `<MessageFormat>TRANSUSXML` (instead of `<MessageStandard>`) is detected as
  INVOIC, not DESADV, in both modes.
- **INVOIC**: an `<?xml-stylesheet?>` instruction in bol's UBL is not
  mistaken for a second concatenated document (no false banner).
- **INVOIC**: bol's UBL `InvoiceTypeCode` `2` is read as a credit note
  (`1` stays an invoice), in Compare and Quick check. A supplier `BGM+381`
  credit against a bol credit with positive amounts shows matching document
  types and no amount differences.
- **INVOIC**: an all-zeros EAN only in bol's UBL output (supplier lines
  10/20/30, bol lines 1/2/3) is a Transformation difference, paired by
  position, with no knock-on "missing" or "without an EAN" findings; Quick
  check on bol's output shows it standalone.
- **INVOIC**: an all-zeros EAN and an order number missing its leading
  digit, both passed on unchanged to bol, are each reported once as the
  supplier's Message check in Compare, and show in Quick check for either
  file.
- **INVOIC**: an `MOA+203` right after a line-level `ALC` is read as the
  charge amount and doesn't overwrite the line amount (no false line-amount,
  charge, total or arithmetic findings).
- **INVOIC**: qty × net price vs. line amount runs per line (an EAN on two
  lines with different prices shows no gap and no summed price), per side in
  Compare, reported once when bol carries the same gap; `PRI+INV` stands in
  for a missing `PRI+AAA`. Same result in Quick check for either file.
- **INVOIC**: lines without an identifier and ambiguous references are
  per-side Message checks; info notes (credit note, soft header rows, "not
  compared") sit under Good to know, not Transformation differences; a header
  field absent on both sides shows "Not applicable".
- **INVOIC**: blank `LIN'` segments are counted and flagged, not read as
  lines; no order number anywhere is flagged (once when neither side has
  one); both in Compare and Quick check. An all-zeros-EAN line isn't also
  counted as "without an EAN or item number".
- **INVOIC**: per-EAN differences are capped at 5 per kind with an "N more"
  line; the credit-note note is a short headline with More info.
- **INVOIC**: a `TAX` segment inside a line's `ALC` group is the charge's
  VAT rate (kept on the ALC, shown in Quick check's charge chip), never the
  line's: no false "VAT % differs" for a 21% charge on a 9% line.
- **INVOIC**: Quick check shows a Findings list (Message checks / Good to
  know) like ORDRSP/DESADV, `!` for warnings and `⚠` only for errors, and
  the ECHO signal reacts to the worst level instead of always "all good".
- **INVOIC**: an illegal XML control character in any EDIFACT field (NAD
  name/address, FTX, IMD, …) is one grouped Message check with a tag per
  segment, in both modes.
- **INVOIC**: summary `MOA+131` (total charges/allowances) that doesn't equal
  the sum of the message's ALC amounts (beyond a cent) is a Message check,
  per side in Compare and once when passed on unchanged, and in Quick
  check; a matching `MOA+131` is silent.
- **INVOIC**: `RFF+CO` (buyer's order number) counts as an order reference,
  so a message carrying only `RFF+CO` isn't "no order number" (either
  mode); bol's output carrying no order reference at all is a Good-to-know
  note naming `RFF+CO`, not a Transformation difference.
- **XML reading**: whitespace before `<?xml` doesn't empty the message
  (DESADV XML, bol UBL invoice); text before the declaration is skipped with
  a banner; an illegal control character in a DESADV XML is stripped with
  the same banner INVOIC already had; malformed XML (DESADV, truncated UBL
  invoice) stops Compare with a plain-language banner naming the line and
  column, and shows the same banner in Quick check, rather than an empty
  result or a wall of "missing" findings.
- **ORDERS**: readable in Quick check. In Compare an identical pair
  matches (no missing-order-number note); a copy with another quantity,
  requested delivery date and price reports each, and a header date on
  one side only is Good to know.
- **ORDERS**: Quick check runs the line-level checks too (GS1 check digit,
  all-zeros EAN, duplicate `DTM` qualifier), not only for ORDRSP/DESADV.
- **ORDERS**: Quick check's Lines table shows the requested delivery date
  (line `DTM+2`, else the header `DTM+2`, dimmed) and the price: net
  (`PRI+AAA`) and gross (`PRI+AAB`) each in its own labelled column. The
  overview fields show the header's requested delivery date, or the line
  date "on every line" when only the lines carry one.
- **ORDRSP/DESADV**: when only one side has no order number (`RFF+ON`)
  anywhere, that side gets the same Message check Quick check runs. Only
  the supplier lacking it (bol's output has one) is never a difference and
  never reaches Copy for Transus; the line rows aren't Differences. bol's
  output lacking it is one grouped Transformation difference ("No order
  number in bol's output"), not one per item.
- **DESADV**: a side with no SSCC anywhere gets one finding that lists its
  SSCC-less pallet groups (no separate per-pallet "No SSCC found"), per side
  in Compare and in Quick check. SSCCs only in bol's output while the
  supplier message has none are named in the supplier's Message check, not
  a Transformation difference; the reverse stays a difference.
- **UI**: the Compare verdict (ORDRSP/DESADV and INVOIC) has a descriptive
  headline, the playful line as subtitle and a "Where to look" line derived
  from the findings' `cat`; its icon is the worst err/warn level of any cat
  (an err Message check shows ⚠ with the calm "mapping looks right"
  headline). Layout: verdict → stats tiles → Findings (Worth checking
  inside, "!" icon) → Header fields / Invoice details (collapsed,
  "N differ") → search → tables → raw messages.
- **UI (Quick check)**: a summary line above the Findings says "Nothing
  unusual found" or "N things to look at" (ORDRSP/DESADV/ORDERS and INVOIC);
  long order lists and Lines tables collapse past 20 with "Show all N
  lines", a search match still shows; the status line says the overview is
  below; one-line XML is pretty-printed for display and jump-to-source lands
  on the value; Quick check starts with a drop zone and shows the
  original message only once there is one. The import block folds to one
  line while a Compare result is shown.
- **ORDRSP/DESADV/INVOIC**: one finding per cause — a per-side Message
  check carried unchanged by bol's output is reported once as "Sent by the
  supplier, not changed by Transus"; an SSCC without PAC is one finding whose
  effect lines say the SSCCs aren't in bol's output and that the values are
  20 characters (no separate "only in the supplier message", bol "No SSCC"
  or SSCC-length finding, in either mode); ORDRSP's date-only action 6
  carried as 5 is only the Good-to-know note (no Message check, no
  Amendment details rows, badge "Actions match (see Good to know)"); INVOIC
  rounding gaps on several lines are one finding with EAN tags, and
  one-sided header rows / totals are table rows only.
- **UI**: tables never contradict findings — a zeroed bol EAN shows as
  `supplier EAN → 0000000000000` and Difference in the line table (DESADV
  and INVOIC), its SSCC is a Difference in the pallet overview; an SSCC
  with a Message check (e.g. a wrong check digit) never shows OK/Match, in
  Quick check and Compare; the Quantities tile reads "Quantities (per
  EAN)" with a tooltip.
- **UI**: one glossary — DESADV QTY+12 "Despatched", DTM+132 "Expected
  delivery", "Packing reference" in Quick check too; "Check" split into
  "Look at this first" (⚠ legend), "Minor difference" (pill) and
  `[MESSAGE CHECK]` (Copy report); a one-sided INVOIC total is "One side
  only" (neutral), Not applicable is neutral too; the Compare line table's
  search/filter counts say "items"; `--text-faint` and "More info" ≥ 4.5:1
  on panels; the Compare button stands out; no horizontal scroll at 390px.
- **ORDRSP/DESADV/INVOIC**: an order number with extra text next to the
  digits (`RFF+ON:8123456 REF27 ABCDEF`) is one Message check, reported once
  as passed on unchanged in Compare and also in Quick check; the pasted
  "Cannot parse purchase order number … is not numeric" error picks the
  matching picklist entry and links it; a plain order number stays quiet
  (`tests/fixtures/ordrsp/order-number-extra-text.edi`).
- **DESADV**: an order number that is only text (`RFF+ON:Promo action …`)
  is one Message check, "Order number is text, not a number", in Quick check
  and once in Compare; the pasted "non-numeric poNumber" delivery error picks
  `po-not-numeric` (`tests/fixtures/desadv/order-number-text.edi`).
- **INVOIC**: a discount as a line-level `ALC+A` with an amount is one
  Message check ("Discount sent as a line-level allowance") in Quick check
  and on the supplier side in Compare; an empty supplier-only `ALC+C` is
  "No amount, not forwarded" in the table, not a difference
  (`tests/fixtures/invoic/line-allowance.sup.edi` / `.bol.ubl.xml`).
- **INVOIC**: an allowance already in a net price rounded to 2 decimals
  (`allowance-in-rounded-net-price.sup.edi`) is the info variant, not the
  warning.
- **INVOIC (deposit block)**: a deposit gets one block in Quick check
  (supplier and bol file) and Compare, with VAT, the 0% group, per-item
  amount and the EN/NL copy text; an empty `TaxableAmount` on bol's lines
  is a Transformation difference, an empty header `TaxInclusiveAmount` is
  not; VAT on a deposit is noted in neutral words
  (`deposit-vat.sup.edi` / `.bol.ubl.xml`, `deposit-taxed.sup.edi`).
- **INVOIC**: a packaging levy (`ALC+C AEO`) next to a deposit
  (`deposit-levy.sup.edi`) gets its own note in the deposit card and stays
  out of the deposit total; the card still says "Adds up".
- **ORDRSP**: `repeated-item-zero-no-action.edi`: lines without an action
  code read "No action code on the line"; two items repeated with quantity
  0 give one grouped Message check in both modes; a normal ORDRSP stays
  quiet.
- **DESADV**: `arrival-far-ahead-test-flag.edi`: arrival 115 days after
  the message date is one Message check; the UNB test indicator is Good to
  know; a normal DESADV shows neither.
- **DESADV**: `header-fields-lost.*`: packing reference, expected
  delivery and delivery GLN missing from bol's output are one grouped
  Transformation difference, without "all compared values match"; the same
  file on both sides stays quiet.
- **ORDRSP**: `far-date-test-value.edi`: a confirmed date over a year
  ahead and order number `012345` are each one Message check in both
  modes; a normal ORDRSP shows neither.
- **Against the order response** (`specs/against-order.spec.js`,
  `ordrsp/response-for-desadv.edi` with `desadv/against-response*.edi`):
  the four DESADV-vs-response findings in Quick check; in Compare on the
  supplier side, plus the order-number hint on a bol side without one.
- **ORDRSP**: `order-lost-in-bol.*` gives the grouped difference only, no
  second "Bol — No order number" Message check.
- **All types**: a party GLN that isn't a number
  (`tests/fixtures/ordrsp/gln-not-numeric.edi`, `NAD+DP+UNKNOWN`) is one
  Message check in both modes; a normal message stays quiet.
- **All types**: a GLN with a check digit that doesn't match
  (`tests/fixtures/ordrsp/gln-check-digit.edi`, `NAD+SU` one digit off a
  passing UNB sender) is one Message check in both modes that names the
  UNB value, without the "Sent from a different GLN" note. Every other
  fixture's GLNs carry a matching check digit, so they stay quiet.
- **ORDRSP, X12**: `x12-855.sup.x12` (two 855s in one interchange, one
  line with `ACK*IR`) against `x12-855.bol.edi` (bol's ORDRSP for the
  second order) pairs on document number with no difference; Quick check
  shows both messages and the X12 segments.
- **Transus "Unknown"**: `tests/fixtures/zip/unknown-type.zip`
  (`Unknown/attachment.txt`) with the reason "does not have the expected
  format" shows the note that ECHO could read it, as an ORDRSP.
- **INVOIC**: EDIFACT as segment-per-element XML is read like EDIFACT;
  `MOA+176` per summary TAX group, an exempt summary TAX without rate (bol
  0%) and `MOA+131:0.00` with only line charges give no difference
  (`segment-xml.sup.xml` / `.bol.ubl.xml`).
- **INVOIC**: an `ALC+A` already in the net price plus an `ALC+C` charge in
  `MOA+203` is the info "already in the net price" and no arithmetic gap
  (`tests/fixtures/invoic/allowance-in-net-price.sup.edi`).
- **DESADV**: `NAD+DP` equal to `NAD+BY` and a `DTM+132` before `DTM+137`
  are each one Message check, in Quick check and once in Compare; a normal
  DESADV stays quiet (`tests/fixtures/desadv/dp-buyer-past-arrival.edi`).
- **ORDRSP**: empty envelope references, `NAD+SU` equal to `NAD+BY` and a
  `DTM+67` before `DTM+137` are each one Message check, in Quick check and
  once in Compare; a normal ORDRSP stays quiet
  (`tests/fixtures/ordrsp/envelope-su-past-date.edi`).
- **ORDRSP (TRANSUSXML, upper-case containers)**: `<ORDERRESPONSES>` /
  `<ARTICLE>` is read like the `<Messages>` variant; a net price equal to
  quantity × purchase price is one Message check in both modes; a readable
  file with no recognisable lines stops Compare with a note
  (`tests/fixtures/ordrsp/upper-transusxml-line-total.*`,
  `unknown-xml-format.sup.xml`).
- **INVOIC (deposit / statiegeld)**: `ALC+C++++RAD` with the amount in
  `MOA+8`, included in the line amount but outside the taxable amount and
  VAT, is read as a line charge; Quick check finds nothing unusual and Compare
  matches (`tests/fixtures/invoic/deposit-rad.*`).
- **UI (error picklist)**: "Got an error message?" in Compare (under the
  verdict, ORDRSP/DESADV and INVOIC) and Quick check: a dropdown pick and
  pasted text with noise around it (IDs, numbers, quotes) both open the
  card; the related finding is linked by its `fkey` key and flashes on
  click (order near-miss in Compare, packing reference length and no
  price in Quick check, missing VAT rate in INVOIC Compare); a clean
  message says "ECHO sees nothing in this message that explains it";
  unknown text says so and offers the list; Copy report gets one "Error
  reported:" line, Copy for Transus none; every catalogue label matches
  its own entry (`tests/specs/error-picklist.spec.js`).
- **ORDRSP/DESADV/INVOIC/ORDERS**: a UNB sender (13-digit GLN) other than
  `NAD+SU` (`NAD+BY` for ORDERS) is an info Message check in Quick check and
  on the supplier side in Compare, never on bol's side; a sender equal to
  another party in the message (bol's own ORDERS) is silent. The Header
  fields table and Quick check show "Sent by (UNB)", also for each message
  of a multi-`UNH` interchange.
- **DESADV**: a consignment `PAC` count that differs from the pallet SSCCs
  under it is an info Message check in both modes; nested units with their
  own SSCC aren't counted, and a matching count is silent.
- **Against the order** (`specs/against-order.spec.js`,
  `orders/against-order.edi` with `ordrsp/` and `desadv/against-order.edi`):
  unknown EAN with hint, unanswered item (ORDRSP only), more than ordered,
  date before requested; a different order skips the rest; a non-ORDERS
  file isn't accepted as the order. The order can also be added as a ZIP
  (`zip/order-pair.zip`, the same order in a bol and a supplier folder):
  the first ORDERS in it is used, the bol folder first.
- **Order change** (`specs/ordchg.spec.js`, `orders/order-change.edi`):
  ORDCHG with one line unchanged, one cancelled and one whose QTY+18 isn't
  QTY+21 + QTY+182; the backorder flag; used as the order for
  `ordrsp/against-order.edi`, the new quantity (0) counts.
- **An order per package** (`specs/zip.spec.js`, `orders/for-package.edi`
  with `zip/Message_ID_100000001.zip` and `zip/utf16-pair.zip`): the order
  lands on the package with its order number and on the open one, a
  removed order only leaves the open one, opening a package without an
  order empties the slot, and the first single ZIP keeps its order once
  the list starts.
- **Report all** (`specs/zip.spec.js`, the four `zip/` packages): two from
  the open package's supplier are in the report, two from other suppliers
  are only counted, their names only in the status line. Each package
  carries its "Created — supplier: … · bol: …" line from the UNB.
- **Quoted CSV invoice** (`specs/invoic.spec.js`, `invoic/csv-invoice.sup.csv`
  with `invoic/csv-invoice.bol.ubl.xml`): read in Compare and Quick check,
  totals with the `TOT` allowance match bol, and the brand that bol carries
  as packing reference shows as a Packing reference difference.
- **Control counts** (`specs/orders.spec.js`,
  `orders/control-count-off.edi`): UNT and CNT+2 that differ from the
  message are a Message check in Quick check and (bol side) in Compare; a
  file with correct counts says nothing. Fixtures need a correct UNT count
  (UNH to UNT, both included), or this check shows up in their results.
- **Lines and VAT summary split differently** (`specs/invoic.spec.js`,
  `invoic/line-vat-split.sup.edi`): a 9% line of 120.00 and a 0% line of
  0.00 against a summary of 100.00 at 9% and 20.00 at 0%. A message check
  in Compare and Quick check, with the VAT worked out from the lines in
  More info; `multi-vat.sup.transusxml.xml` stays quiet.
- **VAT group without a taxable amount** (`specs/invoic.spec.js`,
  `invoic/vat-group-no-taxable.sup.edi`): a 21% group with only MOA+124 is
  a Message check in Compare and Quick check; `finding-categories.sup.edi`
  (MOA+125 once in the summary, one group) only gets the Good to know note.
- **Several invoices in one file** (`specs/invoic.spec.js`,
  `invoic/multi-invoice-file.sup.edi`): Quick check starts with one table,
  a row per invoice with its own result; the invoices are closed until a
  row is clicked.
- **CR LF package in Quick check** (`specs/helper.spec.js`,
  `zip/Message_ID_100000004.zip`): a package whose file has Windows line
  endings keeps its Transus status and validation block. The Quick check
  box turns CR LF into LF, so the package check compares without them.
- **Empty PAC** (`specs/desadv.spec.js`, `desadv/empty-pac.sup.edi` with
  `desadv/empty-pac.bol.edi`): a bare `PAC'` with an SSCC is the
  `pac-missing` finding ("an empty PAC segment"), a space in RFF+BM is
  `packref-space`, both modes; an EAN split over two pallets is not a
  repeat on the supplier side.
- **ERP-export invoice** (`specs/invoic.spec.js`,
  `invoic/documents-export.sup.xml` with
  `invoic/documents-export.bol.ubl.xml`): the `<DOCUMENTS>` dialect is read
  in Compare and Quick check, lines match on EAN, order per line matches,
  no transformation differences.
- **Invoice against the order** (`specs/against-order.spec.js`,
  `orders/for-invoice.edi` with `invoic/against-order.sup.edi`): net price
  differs from the order, invoiced more than ordered, invoiced EAN not in
  the order; a different order gives one note and skips the rest. Both
  modes; Compare runs it on the supplier's invoice. Real case behind it: an
  invoice that reconciled in itself but was priced above the order. Less
  than ordered is not mentioned (partial delivery), a cent per unit is
  tolerated, credit notes are skipped (RFF+ON holds an RMA number).
- **ORDRSP, tab-separated dialect** (`tab-dialect.sup.txt` /
  `tab-dialect.bol.edi`): read and compared (2/2 lines, all values match),
  no "No action code" and no "action codes differ", one Good-to-know note
  that actions are not compared; also read in Quick check.
- **Side by side** (`specs/side.spec.js`): the tab opens on the pair from
  Compare, a second package joins as one column, a column flips between
  original and bol output on its own and all together, a value is marked
  in every column, a pasted and an opened message join as plain columns,
  the fifth column is refused, and Compare's own result is untouched.
- **Package list, download and remove** (`specs/zip.spec.js`): one package
  downloads under its own name, several as `echo-packages.zip`; removing
  the open package clears its result; Remove all hides the list.
- **ORDRSP**: supplier action 3 carried as bol action 6 with the same
  quantity and date is one Good-to-know note; a line whose quantity changed
  still shows the action difference; Quick check shows the info rule, not
  the unknown-code warning (`action3-remapped-to-6.sup/bol.edi`).
- **DESADV**: `DTM+132` on the same day as `DTM+11` is an info Message
  check in both modes (`arrival-despatch-same-day.edi`).
- **DESADV**: no `DTM+132` and no other delivery date is an info Message
  check in both modes; `DTM+17` alone is enough to stay silent.
- **INVOIC**: a credit note (`BGM+381`, UBL type 2) without `RFF+IV` /
  `BillingReference` is an info Message check in both modes; the supplier's
  `RFF+IV` without a bol `BillingReference` is a warn Transformation
  difference in Compare (`credit-type-code-2` fixtures), plus the "Original
  invoice" Invoice details row.
- **INVOIC**: summary `MOA+259` (total charges) is read, shown as Total
  charges and checked against the charge ALC amounts like `MOA+131`; both
  stated and off is one finding.
- **DESADV (SAP DeliveryRequest XML)**: the `sap-delivery-request.*`
  fixtures. Quantities per EAN and per SSCC come from the HandlingUnit
  `Load`s (an item split over an SSCC and an internal box nested in the
  other SSCC), not the `DeliveryItem` list, which repeats one line. bol's
  output with every item at full quantity under every SSCC and the internal
  unit number in `GIN+BJ` gives quantity, pallet-mapping and "SSCC only in
  the bol output" Transformation differences, never "missing from the
  supplier message"; a correct bol output matches. The repeated
  `DeliveryDocumentItem` is an info Message check in Compare (supplier side)
  and Quick check, silent without a repeat.
- A ZIP with only one usable file switches to Quick check with a clear,
  readable (not instant/jarring) explanation, rather than failing.

When a new bug is found and fixed, add its scenario to this list and to
the actual test suite in the same commit as the fix.

- Package list (`zip.spec.js`): two ZIPs selected together give two list
  buttons, the first open, a click opens the other; a single ZIP shows
  no list. The watched folder is tested with a stubbed directory handle
  (the real picker can't be driven headless): packages listed newest
  first, non-ZIP files ignored, a package that appears later is picked
  up and opened. An opened package carries the level of its verdict
  card; "Check all" marks all four fixture ZIPs (a level for the pairs,
  the ORDERS pair included, `1` for the single message) and leaves the
  view on Compare. ZIPs arriving one at a time build the list from
  the second one on; the same ZIP twice does not.
- Transus helper (`helper.spec.js`): `echo-transus.user.js` is loaded
  into ECHO and into invented portal pages (only the ids the helper
  looks for), with a stand-in for Tampermonkey's storage that passes
  values between the two tabs. Covered: "To ECHO" on a message page
  ends in a compared package with the portal's status, reason and link;
  with ECHO closed the package is downloaded after the one short
  question, not after the long wait; the list page gets tick boxes, the
  send bar and a BigQuery button on invoice rows only; the file header
  carries a version and the update address, and the file makes no
  request but the portal's own download. Not covered: sending ticked
  rows (it runs through a hidden frame) and the order lookup, and
  nothing here says the real portal still has these ids. A change to
  the helper needs a try in the real portal before its `@version` goes
  up.
- `ordrsp/test-message-repeated-zero.edi` — UNB test indicator set, order
  number a placeholder, two items repeated with action 2 and all quantities
  0. Summary carries the "Test message" tag, the placeholder is a note, and
  the 0 lines are one finding (no separate "Action 2 with cancelled
  quantity 0"), in both modes.
- `desadv/eudr-references.sup.edi` / `.bol.edi` — RFF+DDR and RFF+DDV
  (EUDR due diligence references) on two lines; bol's output drops one
  line's pair. One Transformation difference listing only the dropped
  values, plus a Good to know note (shown once when both sides match),
  and the same note in Quick check.
- `ordrsp/order-some-lines.edi` — no header RFF+ON, two of three lines
  carry one. One "No order number on some lines" (1 of 3) in both modes;
  `normal-accepted.edi` (header order number) stays quiet.
- `side.spec.js`: dragging a column head before another swaps them;
  dragging a tab changes the tab order and a reload keeps it.
- `helper.spec.js`: a Transus reason repeated per item reads as one line
  with its EANs as tags, and the auto-filled error bar doesn't list them
  again. `ordrsp.spec.js`: `cancelled-line-quantity.edi` against itself
  shows its Worth checking observation once, as passed on unchanged.
- **Order of the matched document** (`specs/zip.spec.js`,
  `desadv/two-messages.edi` against only its second message): the order
  button carries 9800002, not the first document's 9800001.
- **Reprocess** (`specs/helper.spec.js`, invented portal pages): no button
  with the setting off; with it on only the ticked row with an error
  counts; Cancel or a wrong number on the typed confirmation posts
  nothing; the right number gives exactly row, Reprocess, Yes; a different
  portal question never gets a Yes. The switch sits in the closed
  Experimental block and stays off when its question is cancelled.
- **Helper behind** (`specs/helper.spec.js`): `HELPER_LATEST` equals the
  file's `@version`; an older running helper shows the bar and the
  "Update available" pill, "Later" hides it for that version only; the
  Settings line carries its own Update link, and coming back with work on
  screen turns the bar into "Reload ECHO".
- **Progress on Transus buttons** (`specs/helper.spec.js`): "Get the order
  from Transus" shows a spinner and seconds, says "No Transus tab answered"
  within 8 s with no portal tab, and follows a portal tab's step ("Opening
  the Outbox") past 5 s; the ticket's "To ECHO" shows "Searching the Outbox
  for message …" with a spinner.
- `helper.spec.js` also covers "⇉ Side by side" (both messages as columns,
  sent twice still one pair) and "Tick the N with an error" in the Inbox.
  And a support ticket: "Open message" finds the exact message ID in the
  Outbox and opens it in a new tab; "To ECHO" finds it in the Inbox after
  the Outbox (the subject says "sent to") and sends it from a hidden
  frame. The test's Tampermonkey stand-in stores in localStorage, so a
  new tab or frame on the portal sees what is already stored.
- `zip/Message_ID_100000003.zip` — `ordrsp/no-price-anywhere.*` as a
  package. `helper.spec.js`: with a View process button on the message
  page the helper reads an invented data source tree; the only requests
  are Download message and View process; ECHO shows "Field settings in
  Transus" with Transus's legend words, and the "no net price" finding
  gets the line for Article net price.
- `desadv/ean-eleven-digits.edi` — an 11-digit EAN on a line. One
  "EAN with an unusual number of digits" finding in Quick check.
- `transus/validation-report.pdf` (made by `make-validation-report.py`
  next to it, all values invented) — a validation report built like the
  real one: two errors, one wrapped over two lines, header fields last in
  the stream. `helper.spec.js`: a "validation errors" message page sends
  the report along with the package and ECHO lists both errors under the
  Transus status; the only requests are the two download buttons. Also
  dropping the PDF next to an open package.
- `zip/Message_ID_100000002.zip` — the supplier file of
  `Message_ID_100000001.zip` alone, as a package for a message stopped at
  validation (no bol version). `helper.spec.js`: it opens in Quick check
  with the "Stopped at Transus's validation" note and both errors.
- `zip/invoice-stopped.zip` — `invoic/against-order.sup.edi` alone in a
  package, for an invoice stopped at validation. `zip.spec.js`: it opens
  in Quick check, "Get the order from Transus" shows there with the
  invoice's order number, and the order the helper hands to Compare's
  input lands in Quick check and is checked. `against-order.spec.js`: an
  invoice in Compare shows the button too.
- `invoic/price-basis.bol.ubl.xml`: the same price for 100 pieces as UBL
  `Price/BaseQuantity` (same test).
- `ordrsp/lin-bgm-unit.edi` (`specs/ordrsp.spec.js`): an empty BGM
  number, LIN 2 used twice and a line in KGM next to one in PCE; Quick
  check and Compare both show the three Message checks.
- `invoic/deposit-as-line.sup.edi` (`specs/invoic.spec.js`): the deposit
  as its own LIN with the article's EAN; Quick check and Compare show
  "Deposit sent as its own invoice line".
- `invoic/price-basis.sup.edi` — `PRI+AAA:250.00:::100:PCE` on 20 pieces,
  line amount 50.00. `invoic.spec.js`: the net price shows as 2.50 and no
  quantity x price note appears.
- No fixture — `pwa.spec.js`: a file handed over through `launchQueue`
  while the page is still loading opens in Quick check, and a file the
  browser won't let ECHO read ends in a status line, not in silence. The
  real file-handling path (an installed app, a file opened from the
  system) can't run in the headless suite; it was checked by hand with a
  headed Chromium (`PWA.install` and `PWA.launchFilesInApp` over the
  DevTools protocol), with the app open and with it closed.
- No fixture — `layout.spec.js`: the marker behind the active tab sits
  exactly on that tab, follows a click and a narrower window, and has no
  transition under reduced motion.
