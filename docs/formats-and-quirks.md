# Formats and quirks

## Supported message types

EDIFACT — ORDRSP, DESADV, INVOIC, and ORDERS. An ORDERS runs the other
way (bol → supplier): in Compare, bol's file is the original and the
supplier's file the copy that was delivered. Compare was first left out
on the idea that nothing gets transformed; a question about which dates
the supplier actually receives showed the two copies are worth laying
side by side. Compared per item: ordered quantity (QTY+21), requested
delivery date (line DTM+2, else the header's) and price (net against net,
gross against gross; net on one side and gross on the other is not a
difference). Also the BGM order number and the header dates: a different
value is a difference, a date only one side states (DTM+10 requested
shipment, say) is Good to know. The document date (DTM+137) is left out.
The envelope checks run on bol's side. Built from synthetic pairs only;
re-check against a real pair's raw data.
Quick check runs the line-level checks on it (GS1 check digit, all-zeros
EAN, duplicate `DTM` qualifier) just like ORDRSP/DESADV.

ORDERS' Lines table also shows the price and the requested delivery date.
Real Supplier Bravo ORDERS (one order, two copies): bol's own ORDERS carries
`PRI+AAA` and `DTM+2` on every line and no `DTM+2` in the header; the
supplier-side copy carries only a header `DTM+2` and no price at all.
So the date column reads the line `DTM+2` first and falls back to the
header's (shown dimmed); the overview's "Requested delivery" field shows
the header date, or the line date "on every line" when only the lines
state one. The price is `PRI+AAA` (net); a line with only `PRI+AAB` (gross)
shows it in a separate "Gross price" column, never as the net price. The
parser keeps `PRI+AAB` as `grossPrice` on every LIN group, but Compare
only ever compares the net price.

## bol's own UBL XML (`nl-inv:Invoice` namespace)

Always the "bol output" side for INVOIC. Confirmed traps:

- **VAT rate sits directly in `TaxSubtotal/Percent`**, both in the header
  `TaxTotal` and in each `InvoiceLine/TaxTotal`. Checked on three real bol
  UBL invoices (Supplier Alfa, Supplier India, a credit note); the line-level VAT
  comparison runs on them ("VAT %: 9 → 9"). Several synthetic fixtures put
  `Percent` under `TaxCategory` instead. That's a fixture quirk, not bol's
  format, so don't "fix" the parser for it.

- **Multiple `TaxSubtotal` blocks (one per VAT rate) must be summed** for
  the taxable total. Taking only the first silently under-reports it the
  moment a message has more than one VAT rate (e.g. 9% on goods, 0% on a
  charge). Fixed once in `parseInvoicBolXml`; watch for the same
  first-element-only mistake anywhere else totals get aggregated from a
  repeated element.
- **`LineExtensionAmount` includes line-level allowances/charges**, per
  standard UBL semantics — EDIFACT-style formats state the line amount
  *before* charges. When a "Line amount differs" gap exactly matches a
  matched line-level charge, that's this convention, not a mapping
  problem — reconciled in `compareInvoice`'s Line-amount comparison rather
  than flagged.
- **Non-standard field placement happens.** One real bol export put its
  header order reference under `<cbc:SalesOrderID>` instead of the
  standard `<cbc:ID>`, so ECHO's parser fell through to the line-level
  `OrderLineReference` instead — which was actually the *correct* value to
  compare against once traced through against the supplier's own
  reference fields.
- **`LegalMonetaryTotal/LineExtensionAmount` is sometimes left at 0**, even
  on a plain invoice (not a credit note — see the separate credit-note
  sign-convention entry below, a different mechanism), while every
  `InvoiceLine/LineExtensionAmount` is correctly populated and sums to
  exactly the taxable amount. Confirmed against a real invoice where every
  other total (taxable, VAT, payable) matched the supplier exactly and
  only this one header field read 0 — reported by a user as "this is never
  correct" and confirmed their own downstream INVOIC validation treats the
  message as valid regardless, i.e. it doesn't rely on this field either.
  `parseInvoicBolXml` now falls back to summing the lines when the header
  value is `0` or missing, the same way the EDIFACT supplier-side parser
  already did for a genuinely missing value — only overriding when the
  line sum is non-zero, so a real zero total is never clobbered.

## Six distinct supplier-side XML dialects beyond bol's UBL and EDIFACT

Always check root structure and distinctive fields before assuming a
schema — a root element literally named `<Invoice>` does not mean it's
UBL, or even that it's the same dialect as another `<Invoice>`-rooted
message from a different supplier.

### 1. Generic Transus XML

Wrapped in `<Invoice>`/`<CreditNote>` tags, deep-searched by field name
(`parseInvoicTransusXml`).

### 2. TRANSUSXML

`<Messages><Message>`, self-labelled `MessageStandard=TRANSUSXML`,
`<Article>` lines.

- `ArticleNetPrice` is per `ArticleQuantityPerPriceUnit`, **not** per
  single unit (e.g. "1235.9 per 100 pcs") — divide before treating it as
  a unit price, or every qty×price check produces nonsense.
- Header `VATBaseAmount`/`VATAmount` reflect only **one** VAT-rate group;
  the full taxable base is the sum across every `<InvoiceVATTotals>`
  block.
- **The self-label is `<MessageStandard>` or `<MessageFormat>`** (the
  ORDRSP variant below uses `<MessageFormat>`). Detection and
  `looksLikeTransusMessageXml` only knew `<MessageStandard>`: an invoice
  labelled with `<MessageFormat>` fell through to `detectMsgType`'s bare
  `DespatchAdviceNumber` check and was typed DESADV (Quick check showed a
  despatch advice), and Compare couldn't read it. Both labels are accepted
  now (`TRANSUSXML_LABEL`).
- **Dates can carry a time** (`202601151200`, 12 digits — the DESADV
  variant's `DespatchDate` has it too). The invoice parser only converted an
  exact 8-digit date, so the raw string read as "Invoice date differs"
  against bol's ISO date. It uses the shared `normDate` now, which also
  accepts 14 digits (`CCYYMMDDHHMMSS`) and `DD.MM.YYYY`.
- **Upper-case container variant of the ORDRSP** (`<ORDERRESPONSES>`,
  `<ORDERRESPONSE>`, `<HEADER>`, `<ARTICLE>`; same field names inside): XML
  is case sensitive, so ECHO read zero lines from it, gave no error, and
  Compare called every item "missing from the supplier message".
  `normalizeUpperTransusXml` renames the containers to the known tags before
  parsing. Generic safety net: when a readable file yields no lines while the
  other side has some, Compare stops with a note instead of comparing, and
  Quick check says no lines could be read.
  The same real message put the line total in `<ArticleNetPrice>`
  (quantity × `<PurchasePrice>`) on every line, which bol's output carried as
  the unit price (`PRI+AAA`). Message check `checkNetPriceIsLineTotal` (both
  modes): net price exactly equal to quantity × purchase price, quantity
  above 1.
- **This dialect's ORDRSP variant** (same `<Messages><Message><Article>`
  shape, distinguished from the INVOIC one by `<OrderResponseNumber>`
  and the absence of `<OrderLine>`) has its own confirmed quirks:
  - **`CancelledQuantity` and `RejectedQuantity` are two distinct
    fields, not dialect-variant names for the same concept** — a real
    message carried both, `RejectedQuantity` present as a literal `"0"`
    (a non-empty string) and `CancelledQuantity` holding the real,
    non-zero figure. A plain `g(el,'RejectedQuantity')||g(el,'CancelledQuantity')`
    fallback never reached the second field, since `"0"` is truthy as a
    string — checked for an empty string explicitly now, and
    `CancelledQuantity` preferred (matching what ECHO's own UI already
    calls this quantity, "Cancelled").
  - **A cancelled quantity alongside a delivered one, with no backorder,
    is still action 6 (amendment)** — the action-derivation heuristic
    (there's no reliable action code in this dialect's `<Article>`
    element, only a header/line `<Action>` string like `"CHA"` with an
    unconfirmed full value set) had no branch for this; it silently fell
    through to action 5 (fully accepted). Confirmed against a real
    message where bol's own EDIFACT output correctly used 6 for exactly
    this pattern. `validateOrdrspLine`'s action-6 rule was also missing
    this: it only recognized a backorder quantity as valid grounds for
    an amendment, not a cancelled one, so even a *correctly* derived
    action 6 with a cancelled (not backordered) quantity still produced
    a "worth confirming these weren't meant to be action 5" Message
    check.
  - **`ArticleNetPrice` wasn't read into `netPrice` at all** for this
    ORDRSP variant (unlike the INVOIC one above) — every comparison
    against this dialect showed a "Net price is missing on the supplier
    side" finding regardless of the actual data. No basis-quantity
    division needed here (no `ArticleQuantityPerPriceUnit` in this
    flavour) — confirmed against a real message where `ArticleNetPrice`
    matched bol's own `PRI+AAA` exactly, 1:1.
  - All three together, on the same real line, made a message bol/Transus
    had mapped correctly look like it had a quantity difference, an
    action mismatch, *and* a missing price — three ECHO-side reading
    gaps stacked on one line, not three real mapping problems.
- **This dialect's DESADV variant** (`MessageType` 6, `<DespatchUnit>`
  boxes/pallets with an `<SSCC>`, `<Article>` lines) has its own confirmed
  quirks:
  - **No `<?xml` declaration** — the file starts straight at `<Messages>`.
    `parseFactsList` used to route only `<?xml`/`<Order(s)>`
    starts to the XML parser, so this went to the EDIFACT parser and
    produced zero supplier lines (every item "missing from the supplier
    message", every SSCC "only in bol's output"). Any leading `<` now means
    XML.
  - **`<Article>` links to its unit by the unit's own
    `<DespatchUnitReference>`** (e.g. `85871`), not by the unit's
    `<LineNumber>`. Both are indexed now.
  - **Party GLNs are flat header fields** (`<SupplierGLN>`, `<BuyerGLN>`,
    `<DeliveryPartyGLN>`), and `<PackingSlipNumber>` is the packing
    reference (bol's `RFF+BM`).
  - **One `<DespatchUnit>` per article, many sharing one SSCC.** A real Supplier
    Charlie DESADV had 117 units over 8 SSCCs, each `<Article>` nested
    inside its own unit, and bol's output mirrored it as one CPS per line.
    ECHO kept only the first group per SSCC (`palletsBySSCC`) and flagged
    every pallet as a mapping difference, although each SSCC held the same
    items on both sides. Groups sharing an SSCC are now merged before
    comparing, and a nested `<Article>` links to its own parent unit.
  - **`PackingSlipNumber` vs `DespatchAdviceNumber` near-miss** (PKS100200
    vs PKS100200A, same message): Transus mapped `PackingSlipNumber` to
    `RFF+BM` faithfully, so this isn't a transformation difference. The
    near-miss is flagged as a Message check, in both modes, so someone
    confirms which value is on the physical packing slip. The real symptom
    was a "duplicate reference" error in bol's own system, while the Transus
    portal showed the correct packing slip number (it displays the document
    number), so judged from the Transus portal alone the case looked solved.
    bol's own system, reading `RFF+BM`, is what counts.
  - **Header vs line fields must be told apart by position, not by name.**
    The same tag names occur at both levels (`<OrderNumberBuyer>`,
    `<DeliveryDate>`, `<LineNumber>`, `<SSCC>`), and the XML facts reader (`factsFromXmlDoc`)
    used `querySelector`, which returns the first match anywhere. Three
    effects: a header-only `<OrderNumberBuyer>` wasn't applied to Articles
    without their own (and the first Article's order became the "header"
    order when the header had none), so every line read "supplier [—] vs bol
    [order]" against bol's per-`LIN` `RFF+ON`, a false Transformation
    difference; an Article's own `<DeliveryDate>` stood in for a missing
    header date, giving a false "Expected delivery date changed"; and a
    `<DespatchUnit>` took its nested Article's `<LineNumber>` (or a nested
    unit's `<SSCC>`) when its own came later or was absent. Lookups now
    take the direct child first, then a descendant that isn't inside another
    line element, and a header order applies to every Article without one
    (the same inheritance as EDIFACT's header `RFF+ON`).
  - **Several `<Message>` elements in one `<Messages>` file** were read as
    one message: every Article pooled under the first message's header, and
    because `DespatchUnitReference` values are only unique within a message,
    a later message's Article linked to the first message's unit (wrong
    SSCC). `parseFactsTransusXmlList` now returns one facts object per
    `<Message>`, so Compare pairs them by document number exactly like a
    multi-`UNH` EDIFACT interchange, and Quick check shows one message at a
    time with a picker. Quick check used to merge a multi-`UNH` EDIFACT
    interchange too; same picker now. While fixing this,
    `splitEdifactMessages` turned out to copy a 10-character `UNA` prefix
    (it's 9), swallowing the next segment's first letter whenever no newline
    followed: every split message started `UUNH`, lost its message type, and
    Compare silently skipped all DESADV/ORDRSP-specific checks.
  - **No PAC concept** — a `<DespatchUnit>` *is* the packaging unit, so the
    EDIFACT "SSCC present but no PAC segment" check must never fire on it.
  - **`<OrderNumberBuyer>` appears twice per `<Article>`** (before and after
    `<DespatchUnitReference>`). In one real message, bol's EDIFACT output
    carried each line's order number one line late (line *n* got line
    *n−1*'s order) on every line where the order changed. The duplicate
    element is the likely trigger in Transus's mapping, unconfirmed. Once
    the dialect was parsed, ECHO's ordinary per-item order-number comparison
    surfaced this; in the same message bol's output also put every `LIN`
    under the last box and nested the other boxes under the first one.
    A second real message (Supplier Delta, same dialect) showed the same
    one-line-late shift on 14 lines, reported as 13 unrelated per-item
    "order numbers differ" warnings. `findOrderShiftRuns` (modelled on
    `findCascadingPriceShiftRuns`) now pairs lines by position — only when
    both messages have the same number of lines and every pair is the same
    item — and reports a run where bol's order equals the supplier's order
    of the previous line, with at least 3 lines whose own order changed, as
    one grouped Transformation difference ("supplier → bol" per line). Those
    items are left out of the per-item list. An order-number mismatch is
    now a Difference (err), not a "Check": bol matches the delivery to a
    purchase order on it.

### 3. Exact Online raw export

`<Invoice type="object">`, `<SalesInvoiceLines><SalesInvoiceLine>`,
Exact-specific fields like `<SupplierTID>`.

- `NetPrice` is already per single unit here (no basis-quantity wrinkle).
- **Must be detected and routed before the generic `<Invoice>`-wrapped
  Transus XML parser**, or that parser matches the same root element,
  assumes the wrong field names, and silently extracts zero lines — which
  then looks exactly like "every one of bol's lines is missing from the
  supplier," a misleading symptom of a parsing gap, not a real mapping
  issue.

### 4. SAP DeliveryRequest XML (DESADV)

Root `DeliveryRequest` in namespace `http://sap.com/xi/EDI` (prefixed, e.g.
`ns1:`), children `MessageHeader` and `Delivery`, the whole file on one
line. Detected by root local name + namespace URI (`isSapDeliveryRequestRoot`
in the parser, `looksLikeSapDeliveryRequest` in `detectMsgType`), before
any other XML test. Read by `factsFromSapDeliveryRequest`, shown as "SAP
DeliveryRequest XML". Field meanings, checked against a real message and
bol's EDIFACT output for the same delivery:

- `Delivery/DeliveryDocument` is the supplier's delivery number. Transus
  puts it in `BGM` and `RFF+BM`, so it is both the document number and the
  packing reference.
- `DeliveryDateTime` is the expected delivery (`DTM+132`); `DocumentDate`
  the document date. `GoodsIssueDateTime` / `ActualGoodsMovementDateTime`
  exist too, but which one becomes `DTM+11` isn't confirmed, so no despatch
  date is read (a guessed one could show a false "Despatch date changed").
- `SalesOrganization` holds the supplier GLN (`NAD+SU`, and the UNB sender
  in bol's output). `Party PartyType="AG"` is the buyer, `"WE"` the
  delivery party; `YY1_GLN_AG` / `YY1_GLN_WE` repeat those GLNs.
- `DeliveryItem`: one per delivery line. `DeliveryDocumentItem` (10, 20,
  …), `Material/GlobalTradeItemNumber` (EAN), `Material/SupplierProductID`
  (article code), `ActualDeliveryQuantity` (total for the line),
  `UnderlyingPurchaseOrder` (the bol order number, `RFF+ON`).
- `HandlingUnit`: `ID` + `ID_Type`. `H` is an 18-digit SSCC; `F` is a
  supplier-internal number (9 digits in the real file), **not** an SSCC.
  `LoadCarrier/Product` is the packaging (a pallet, `CT` carton), sometimes
  with a packaging GTIN that is not a trade item. `Load` is what is
  physically in the unit: `BusinessTransactionDocumentReference/ID`
  (= `DeliveryDocument`) + `ItemID` (= `DeliveryDocumentItem`) +
  `Quantity`. One line can be split over several units (17 in one SSCC,
  19 in a nested box: 36 = its `ActualDeliveryQuantity`).
- **Nesting**: `LowerLevelHandlingUnit/ID` names a unit inside this one. An
  outer unit with an SSCC can hold an internal (`F`) unit whose `Load`s
  carry the contents. ECHO gives those contents to the nearest enclosing
  unit with an SSCC, one pallet per SSCC (the same idea as EDIFACT's
  fold-up of SSCC-less nested `CPS` groups). The internal number never
  becomes an SSCC; there's no PAC concept (`hasPac` is always true).
- **The same `DeliveryDocumentItem` can appear twice** in the
  `DeliveryItem` list (real file: same EAN, same quantity). Lines,
  quantities per EAN and per SSCC are therefore built from the `Load`s
  (one ECHO line per pallet + delivery line), never by summing
  `DeliveryItem`s; a `DeliveryItem` no unit carries keeps its own quantity,
  unlinked to a pallet. The repeat itself is an info Message check in both
  modes (`checkRepeatedDeliveryItem`, "Same delivery line listed more than
  once").
- **The real failure in bol's output**: Transus wrote every `DeliveryItem`,
  the repeated one included, with its full quantity under every SSCC, and
  put the 9-digit internal unit number in `GIN+BJ` at `CPS+1`, so bol's
  quantities came out roughly doubled. Before this dialect was read, that
  showed as items "missing from the supplier message". Now it shows as
  Transformation differences: quantity per EAN and per SSCC ("Pallet mapping
  differs"), and "1 SSCC only in the bol output" with an effect line naming
  the value as the supplier's internal handling-unit number.

### 5. EDIFACT as XML, one element per segment (INVOIC)

A real supplier invoice (D01B, EAN010) arrived as
`<Envelope><Header>…</Header><Body><INVOIC><UNA>…<UNB><cmp01><e01_0001>…`:
every segment an element named after its tag, segment groups as `<g001>`,
composites as `cmpNN` (NN = which composite in the segment) and simple
elements as `eNN_<data element tag>`. ECHO said "Couldn't read an invoice
from the supplier file". It's now turned back into EDIFACT text
(`segmentXmlToEdifact`) before any parser sees it, so the EDIFACT parser
and every EDIFACT check apply unchanged. Signal: a `<UNH>` whose first
composite holds `e01_0065`, which no other dialect has.
- The NN of a simple element can't be used as its position: the
  composites and simple elements have separate counters, and the names
  don't say how they interleave. A simple element is placed by its data
  element tag, a composite by its number, using `SEGXML_LAYOUT` per
  segment. An unknown segment or element keeps document order. Check the
  layout when a new segment matters: `TAX` has the simple `5286` between
  `C533` and `C243` (`TAX+7+VAT+++:::9+S`).
- The same invoice put `MOA+176` both at summary level and inside each
  summary `TAX` group (248.49, then 248.49 under 9% and 0.00 under the
  exempt group). The last one used to win: a false "VAT amount differs"
  0.00 vs 248.49. Now the message-level `MOA+176` wins; with only group
  amounts, they're added up. Not specific to this dialect.
- Its exempt summary `TAX+7+VAT++++E` (no rate) is shown by bol as a 0%
  subtotal. "VAT rates differ [9] vs [9, 0]" was structural: a summary
  TAX with an exempt/zero category (E, Z, AE, K, G, O) and no rate now
  counts as 0% when bol's output has 0%. The missing rate itself stays the
  existing Message check.
- `MOA+131:0.00` with only line-level charges: some suppliers mean only
  the message-level ALCs. That counts as a match now (rule 7).
- The `UNB` carried the test indicator (`0035` = 1) and Transus still
  processed it.

### 6. Supplier ERP export (`<DOCUMENTS>`, INVOIC)

One real supplier sends its own ERP export as XML: root `<DOCUMENTS>`
with `<DOCUMENT-VERSION>` and `<DECIMAL-SEPARATOR>`, then one
`<DOCUMENT TYPE="IN" DESCRIPTION="Invoice">` per invoice. Tags are upper
case with hyphens (`INVOICE-NR`, `SUB-TOTAL-AMOUNT`, `VAT-AMOUNT`,
`GRANT-TOTAL-AMOUNT`). Orders are `<SUB-DOCUMENT>` blocks, each with its
own lines as `<PARTS><PART>`.

ECHO used to stop at "Couldn't read an invoice from the supplier file":
nothing in it matched an invoice dialect. Checked field by field against
bol's UBL for the same invoice (all amounts agreed):

- `CUSTOMER-REF` (per `SUB-DOCUMENT`) is bol's line `OrderLineReference`;
  `ERP-ORDER-NR` is the supplier's own order (bol's `SalesOrderID`, which
  ECHO does not read).
- `DISPATCHNOTE` is bol's line despatch document reference, not
  `PACKING-LIST-NR`.
- `EAN` is bol's `SellersItemIdentification`; `CUSTOMER-SKU` its
  `BuyersItemIdentification`; `SKU` the supplier's article code.
- `QTY-DELIVERED` is the invoiced quantity; `PRICE` is per `PRICE-UNIT`.
- No header delivery date: the lines' `EXPECTED-DELIVERY-DATE` is bol's
  `ActualDeliveryDate`, used when every line has the same one.
- Parties from `ONETRAIL`: `SELLER-EAN`, `TRADING-PARTNER-EAN` (buyer),
  `BILL-TO-EAN`, `SHIP-TO-EAN`.
- No separate taxable base: `SUB-TOTAL-AMOUNT` serves as both.
- Only `INVOICE-TYPE` `NOR` seen: credit notes fall back to the sign of
  the total, like the other non-EDIFACT dialects.

The TRANSUSXML, Exact Online and this dialect's parsers kept no source
text, so "Show original messages" said "No source text available" on the
supplier side. Every XML invoice now keeps its own file for that view.

Detection needs all three: the `<DOCUMENTS>` root, `<DOCUMENT-VERSION>`
and a `<DOCUMENT … TYPE="IN">`. Other `TYPE` values have not been seen
and stay unrecognised.

## A flat quoted-CSV dialect, neither XML nor EDIFACT segment syntax

At least one real supplier (Supplier Hotel) sends ORDRSP and DESADV as a flat,
quoted-CSV record format instead — records like `"ENV",...`, `"HDR",...`,
`"PAC",...`, `"LIN",...`, `"CNT",...`, one per line, comma-separated with
double-quoted string fields. No `UNA`/`UNB`/`UNH` segments, no `'`
terminators at all.

- **Confirmed against a real message**: before this dialect was detected,
  `splitSegments` found zero `'` characters anywhere in the file, so the
  entire content became one unterminated "segment" that never matched any
  known tag — `parseFactsEdifact` silently produced zero lines. The
  Compare result showed every single item in bol's output as "missing from
  the supplier message" (96 items, in the real case), which reads exactly
  like a systemic mapping failure but was actually a parsing gap with
  nothing wrong in either message — the same misleading symptom the Exact
  Online / generic-Transus-XML routing trap above produces, just for a
  format outside EDIFACT and XML entirely.
- Detected before the generic EDIFACT parser by its distinctive first
  record — the file's very first token is the literal quoted string
  `"ENV"` — a signal specific enough it can't collide with EDIFACT (always
  starts `UNA`/`UNB`/`UNH`) or any XML dialect (always starts with `<`).
  Parsed by `parseFactsCsvDesadv`; field positions were reverse-engineered
  from the one real message available, cross-checked field by field
  against bol's own EDIFACT output for the same shipment (matching GLNs,
  dates, order number, item lines, even the interchange reference) since
  no published spec for this dialect exists.
- Once parsed correctly, this real message showed no actual line/quantity
  differences at all (52/52 matched) — but it did surface a genuine,
  separate transformation difference that the parsing failure had been
  hiding: the supplier's own file declares 9 separate pallets, each with
  its own SSCC, while bol's EDIFACT output flattens everything into a
  single `CPS` group with no SSCC at all. Worth raising with Transus as
  its own question, distinct from the parsing gap.
- **ORDRSP turned up in the same dialect too**, confirmed against a second
  real message (also Supplier Hotel). Both message types share the `"ENV"` first
  record, so that signal alone can't tell them apart — `parseFactsCsv`
  peeks at the `HDR` record's own document-type field (`231` for ORDRSP,
  `351` for DESADV, mirroring EDIFACT's own `BGM` codes for the same two
  types) and dispatches to `parseFactsCsvOrdrsp` or `parseFactsCsvDesadv`
  accordingly — `detectMsgType` does the same peek so Quick check and the
  Compare type badge agree with the actual parser used. Before this, every
  `"ENV"`-prefixed file was routed straight to the DESADV parser regardless
  of its real type: on this ORDRSP message that meant the type badge showed
  "DESADV", every action code read as the literal string `"(none)"`, and
  the EAN column showed the qualifier string `"EAN"` instead of the GTIN —
  the same "looks broken, isn't" symptom as the original DESADV gap above.
  Field positions for the ORDRSP variant were reverse-engineered the same
  way: cross-checked against bol's own EDIFACT output for the same message
  (GLNs, order number, confirmed quantities, price, article code, delivery
  date all matched exactly). The one real ORDRSP message available had no
  backorder or cancellation on any line, so the field positions for
  `QTY+83`/`QTY+182` couldn't be confirmed and are deliberately left
  unparsed rather than guessed — revisit once a message with one turns up.
  This same real message is also one of the two behind the "ORDRSP action
  6 used purely to signal a changed delivery date" entry further below
  (every line sent as action 6 with no backorder, remapped to action 5 in
  bol's output).
- **The DESADV `HDR` arrival date (field 6, right after the despatch date in
  field 5) wasn't read**, so the Header fields table showed the expected
  delivery date on bol's side only. On the real Supplier Hotel DESADV it matches
  bol's `DTM+132` exactly; read as `arrivalDate` now. Same caveat as the
  other positions: reverse-engineered from one message.
- If a third message type turns up in this dialect, detect it the same way
  — a signal from the `HDR` record's own type field, checked before the
  generic `"ENV"` routing — per the same principle as the invoice-dialect
  detection order above. The open question at the top of `CLAUDE.md` about
  new dialect detection applies here too.

- **INVOIC in the same dialect** (`HDR` field 1 = `DEB`; `CRE` assumed
  for a credit note, not seen yet, with the sign of the total as backup).
  A real invoice stopped at "Couldn't read an invoice from the supplier
  file": `detectMsgType` sent every `"ENV"` file to DESADV/ORDRSP and
  `parseInvoices` had no CSV route. Now `detectMsgType` says INVOIC on
  `DEB`/`CRE`, and `parseInvoicCsv` (behind `looksLikeCsvInvoice`) reads
  it. Positions are in the comment above `parseInvoicCsv`, reverse-
  engineered from that one invoice against bol's UBL of it: every amount,
  GLN and date lined up. Worth knowing from the same file:
  - `TOT` field 6 is an invoice-level allowance: line total − allowance +
    VAT = payable. bol's UBL has no `AllowanceTotalAmount` for it, only a
    `TaxExclusiveAmount` that already has it taken off; `TOT` field 5
    ("taxable") is the line total before the allowance, and bol carries
    that same value as `TaxableAmount`.
  - `LIN` field 17 held the brand, and bol carried it as each line's
    `DocumentReference` of type "DespatchDocumentReference nummer". The
    supplier's packing slip number (`HDR` field 5) is nowhere in bol's
    output, so ECHO shows "Packing reference differs". That is a real
    difference, not a parsing artefact: whether field 17 is meant for the
    packing slip in Transus's layout is not confirmed.
  - `LIN` field 15 is a per-unit amount whose meaning is unknown; bol
    carries it as the line's `TaxAmount`. The real line VAT is field 16
    (line amount × rate). ECHO doesn't compare line tax amounts, so this
    only shows in the raw data.

## A tab-separated record dialect (ORSHDR / ORSPOS / ORSSUM)

A supplier sends its ORDRSP as plain tab-separated records, one per line,
each starting with a record name: `ORSHDR` (header), `ORSPOS` (one per
line item), `ORSSUM` (totals). No quotes, no `UNB`/`UNH`, no `'`.

- **Same symptom as the quoted-CSV dialect before it was known**: the
  EDIFACT parser found no terminator, read nothing, and Compare showed
  every item of bol's output as missing from the supplier message, with
  nothing wrong in either message.
- Detected by the first token being `ORSHDR` followed by a tab
  (`isTabRecords`), before the EDIFACT parser. Parsed by
  `parseFactsTabOrdrsp`; shown as format "Tab-separated".
- Field positions come from the one real message seen (a single accepted
  line), checked field by field against bol's EDIFACT output for it:
  document number, date, order number, the three GLNs, EAN, article code,
  net price, confirmed quantity, delivery date and description all
  matched. No spec was available.
- **Not read, on purpose**, because one message can't settle them: a code
  on the line that is not the same number as bol's action code; a second
  quantity equal to the confirmed one (presumably the ordered quantity);
  two zeros where bol wrote `QTY+83:0` and `QTY+182:0` (which is which is
  unknown); a second date per line. Revisit with a message that has a
  backorder, a cancellation or a changed quantity.
- **No readable action code** (`noActionField`). So the line rule "No
  action code on the line" stays silent for this format, actions are not
  compared in Compare (no "action codes differ", no Actions tile), and
  one Good-to-know note says so. Without this, a message that matched on
  every value read as a transformation difference on every line.

## ANSI X12 855 (read as an ORDRSP)

A supplier sent its order confirmations as ANSI X12, the US EDI standard:
`ISA`/`GS`/`ST` envelopes, `*` between elements, `~` after each segment.
ECHO used to say "No lines could be read from the supplier file". Only the
855 (Purchase Order Acknowledgment) is read (`parseFactsX12`); an 856 or
810 is not, so a file with one is still shown as text only.

- **Delimiters** come from the fixed-width `ISA` segment: element
  separator at position 3, component separator at 104, segment terminator
  at 105 (`x12Delims`). `detectDelims` uses them, so the original-message
  view splits X12 the same way.
- **One interchange, several orders.** The real file held two 855s (two
  `ST`…`SE` sets) for two orders. Transus made one ORDRSP per order, and
  each package carried the whole supplier file. Each set is its own facts
  object, so Compare pairs bol's ORDRSP with the right one on document
  number, as for a multi-UNH EDIFACT file.
- **Confirmed field by field** against bol's ORDRSP for all 18 lines of
  that order: `BAK03` = `RFF+ON` (and BGM), `BAK04` = `DTM+137` (YYMMDD in
  version 003060), `PO1` qualifier `EN` = the EAN, `PO104` = `PRI+AAA`,
  `ACK02` = `QTY+12`, `PO102` = the ordered quantity. `BAK02` `AC` came out
  as BGM function 4 and `ACK01` `AC` as LIN action 5. bol numbered its
  LINs 1, 2, 3 in `PO1` order; `PO101` is an assigned id, not the position.
  ECHO shows `PO101` as the line number and matches lines on EAN.
- **Left unread on purpose**: other `ACK01` status codes (a line with one
  marks the message as one whose actions are not compared), the header
  `DTM*175` (bol's `DTM+67` and `DTM+506` did not come from it), and ACK
  dates other than `067` (current schedule delivery, read as `DTM+67`).
- The `ISA` sender is an id under qualifier `ZZ`, not a GLN, so the GLN
  checks leave it alone. bol's own `NAD` parties come from Transus, so a
  GLN only on bol's side is "one side only" in the header table.

## `detectMsgType` bare-substring trap

Matching on a literal tag-name substring without a tag-boundary anchor
causes real misclassification:

- `OrderLine` (no anchor) matched inside UBL's ordinary
  `<cac:OrderLineReference>`.
- `DespatchAdviceNumber` (no anchor) matched inside an otherwise normal
  INVOIC field.

Both routed whole messages to the wrong parser entirely. Any new detection
regex needs a tag boundary (`<Foo[\s>]`), not a bare `Foo`.

## Concatenated XML documents

A real bol export contained two full XML documents glued together with a
stray text line between them (traced to a Transus retry/regeneration
artifact — the two documents differed in exactly one field, an earlier
attempt with it blank and a later one with it correctly filled in).

Handling:
- Detected generically (more than one `<?xml` declaration in one file),
  not by matching the specific stray text. Only `<?xml` followed by
  whitespace counts: a plain substring match also hit an ordinary
  `<?xml-stylesheet …?>` instruction and put the "concatenated documents /
  delivery failed" banner on a perfectly readable invoice.
- Each fragment is trimmed back to its own well-formed closing tag before
  parsing — otherwise the *earlier* fragment also fails to parse, since
  the stray text sits inside its own slice, right after its real content
  but before the next `<?xml`.
- The last parseable document is used for the actual comparison.
- A prominent, hard-to-miss banner (not quiet status text) explains what
  happened, because the underlying delivery to Transus genuinely failed
  and that needs a real fix upstream, not just a smoother read here. The
  banner also shows a field-level diff between the two documents, which
  is often the fastest way to see what the retry actually changed.

## Reading XML safely (every dialect)

All XML paths, ORDRSP/DESADV (`parseFactsTransusXmlList`) as well as INVOIC
(`parseInvoices`), go through the same preparation (`prepareXmlText`)
before `DOMParser` sees the text:

- **Whitespace before `<?xml`** is a hard parse error ("XML declaration
  allowed only at the start of the document"). A file starting with a blank
  line used to parse as nothing: zero DESADV/ORDRSP lines (every bol line
  "missing from the supplier message"), or "Couldn't read an invoice". It
  is now skipped silently. Many strict readers (.NET, Xerces) refuse it
  too, but it's also what a paste into Quick check produces, so no banner.
- **Text before the declaration** (a stray log line, like the one in the
  concatenated-documents case below) is skipped when nothing before it looks
  like an EDIFACT envelope, with a warn-level banner. It's not a confirmed
  delivery failure yet, but XML allows nothing there.
- **Illegal control characters and concatenated documents** (both below)
  used to be recovered for INVOIC only. In a DESADV/ORDRSP XML the same
  byte made the whole file parse as nothing. Same recovery and banners now.
- **Malformed XML** (cut off, a missing closing tag): `DOMParser` doesn't
  throw, it returns a `<parsererror>` document, which every parser turned
  into an empty result without a word. `parseXmlDoc` returns the reader's
  line/column/message instead. Compare stops with a banner per unreadable
  side (`#compareBanner`) rather than comparing an empty message, and Quick
  check shows the same banner above the raw text.

## File encoding

Files are decoded from their raw bytes (`decodeFileBytes`), never with
`File.text()` or JSZip's `'string'` output, which both assume UTF-8.

- **A real supplier XML declares `encoding="utf-16"`.** Chromium's
  `File.text()` happens to honour a UTF-16 BOM, but without one every
  character came out with a NUL next to it: the file parsed as nothing, and
  every bol line showed as "missing from the supplier message". JSZip's
  `'string'` ignores the BOM entirely, so the same file inside a ZIP broke
  even with one (and was routed to the EDIFACT parser).
- **Windows-1252 / latin-1 bytes** (EDIFACT `UNOC` is latin-1; descriptions
  like "BOUCLÉ", "Ø") became U+FFFD replacement characters.
- Detection order: BOM (UTF-8, UTF-16LE/BE), then the NUL-byte pattern of
  BOM-less UTF-16, then strict UTF-8, then the XML declaration's own
  `encoding`, then windows-1252. The declaration is never trusted over the
  bytes: a file that says `utf-16` but is really UTF-8 (common after a
  re-save) decodes as UTF-8, and `DOMParser` ignores the declaration once
  the text is a string.

## EUDR references in DESADV (RFF+DDR / RFF+DDV)

Transus added two optional RFF qualifiers under each LIN to bol's DESADV
data sources: `RFF+DDR` (EUDR due diligence reference number) and
`RFF+DDV` (due diligence verification number). bol's own EUDR supplier
manual (October 2026, on leveranciers.bol.com) confirms it: in the DESADV
"at item level using RFF segments", only for EUDR-relevant items, only
from a supplier that is the upstream operator (the first to place the
product on the EU market), with each delivery. Suppliers on the Supply
Chain Portal fill in the same two numbers per shipment line there. Not
yet seen in a real message.
ECHO reads them per line from EDIFACT only (`eudrRefs`), shows them as a
Good to know note in both modes (`checkEudrRefs`), and in Compare lists
values the supplier sends that bol's EDIFACT output doesn't carry on any
line (`compareEudrLoss`, a Transformation difference: it needs both
messages). The XML dialects' field for them isn't known yet; check the
raw XML when a real one arrives.

## Order change (ORDCHG) and the backorder flag

bol's EDIFACT spec V5.0 (December 2026) has an ORDCHG: `BGM+230`, the
order in `RFF+ON`, and per line `LIN+n+3` (changed) or `LIN+n+4`
(unchanged), with `QTY+18` the original quantity, `QTY+21` the new one
and `QTY+182` the cancelled part (a fully cancelled line: 21 = 0, 182 =
18). Very few suppliers receive it, so ECHO keeps it small: it is read as
an ORDERS (`orderChange` set, the LIN code kept as `changeInd`, not read as
an ORDRSP action), so it works as "the order" when checking an ORDRSP,
DESADV or invoice, with the new quantities. Quick check shows ORDCHG, how
many lines changed, and a Message check (both modes) when 18 isn't
21 + 182 on a line. ORDERS V5.0 adds `RFF+ADE:BACKORDER-Y` (header):
shown as "Backorder allowed".

## Order number on only some lines

With no `RFF+ON` in the header, a line without its own `RFF+ON` can't be
linked to an order. When some lines carry one and others don't,
`checkOrderSomeLines` lists the lines without, as one Message check
(ORDRSP and DESADV, both modes). Built from a synthetic case; no real
message has shown it yet.

## EANs with an unusual number of digits

A real DESADV carried 11-digit EANs (a leading digit lost) and Transus
refused it: "is not a valid GTIN. The value must have a length of 8, 12,
13 of 14 digits." The GS1 check-digit check skips such lengths, so ECHO
said nothing. `eanLengthFinding` now flags numeric codes of 6 or more
digits that aren't 8, 12, 13 or 14 long (all zeros skipped), as one
grouped Message check in both modes, worded as observed ("N digits"),
never as invalid.

## Negative quantity on a line

A supplier sent a partial cancellation as `QTY+182:-50` next to
`QTY+12:50` (action 6). Transus rejected the order response with
"Quantity is negative", and ECHO had no check that pointed at it: the
error card said it saw nothing in the message. `checkNegativeQuantity`
now names any line quantity below zero (any QTY qualifier) as a Message
check, in Quick check and per side in Compare, and the Transus error
"Quantity not accepted or negative" links to it (`qty-negative`). A
cancelled or backorder quantity is the number of pieces itself, without a
minus.

## Confirmed EDIFACT / qualifier-code quirks (real production data)

- **An all-zeros EAN (`LIN+1++0000000000000:EN`) in bol's DESADV output**
  while the supplier sent a valid, check-digit-correct EAN on every line.
  Confirmed in a real message where all 5 lines were zeroed; Transus
  confirmed it was a setting error on their side for that supplier (Supplier
  Bravo), so a real Transformation difference, not structural. Because the identifier cascade
  (`docs/matching.md`) still paired the lines via SSCC, ECHO used to show a
  clean "Match" here. It's now flagged: as a Transformation difference when
  only bol's output is zeroed (paired by line number), and as a per-side
  Message check (both modes) otherwise. Seen again on a Supplier Alfa DESADV
  (2 lines, same pallet), also confirmed and fixed by Transus in that
  supplier's DESADV data source. The same fix corrected `DespatchDate` and
  `RequestedDeliveryDate`: bol's `DTM+11`/`DTM+132` showed 8/9 Oct while the
  supplier sent 12 Oct. ECHO now compares both (`compareDesadvDates`,
  Compare-only since it needs two messages) when both sides state them. The
  arrival date prefers `DTM+132` (bol's documented expected-arrival
  qualifier) over `17`/`2`. Both
  suppliers happened to send a batch number per line. Transus fixed each
  case in that supplier's own data source and didn't say whether the batch
  number played a role.
- **The all-zeros EAN check ran for ORDRSP/DESADV only** — a parity gap, not
  a choice. Every INVOIC parser normalized a zeroed EAN to `''` and said
  nothing, and bol's UBL parser had two more holes: an all-zeros
  `SellersItemIdentification` stayed behind as the line's article code (so
  every zeroed line shared one phantom match key), and an all-zeros
  `BuyersItemIdentification` was put back as the EAN after the zeroed
  Sellers ID was cleared. The TRANSUSXML and Exact Online invoice parsers
  didn't clear zeros at all. `invoiceGtin` now picks the first real EAN
  among a line's candidates and sets `gtinZeroed` (the flag the facts
  parsers already set) when only zeros were there. INVOIC now runs the same
  check: Quick check, per side in Compare, a Transformation difference when
  only bol's output is zeroed (`invoiceZeroPairs`, see `docs/matching.md`),
  and reported once as "passed on unchanged to bol" when both sides carry
  the same number of zeroed lines. No real INVOIC with a zeroed EAN has
  turned up yet; the fixtures are synthetic.
- **Order number with its leading digit missing** (real Supplier Foxtrot DESADV):
  `RFF+ON:310467` on two lines, next to `9310467` elsewhere in the same
  message. Transus passed it on unchanged, and bol rejected the delivery
  with "Purchase Order not found". Flagged as a Message check (`orderNearMisses`):
  an order number that is another one in the same message minus 1-2 leading
  characters. The Header fields table also compares header and line order
  numbers together, since one side may state the order only in the header.
  INVOIC runs the same check (parity rule), in Quick check and per side in
  Compare, reported once when bol's output carries the same. Invoice lines
  are passed to the shared check through `invoiceAsFacts`; Exact Online and
  TRANSUSXML only state the order at header level, so their orders count as
  header orders there.
- **Order number with extra text next to it** (real ORDRSP from a supplier):
  every line had `RFF+ON:<bol order number> <own reference> <own reference>`.
  Transus passed it on unchanged, and bol rejected the message with "Could
  not parse file: Cannot parse purchase order number for line <EAN>:
  '<value>' is not numeric". Compare showed a clean match, because both sides
  carried the same value. Flagged as a Message check (`orderRefsWithExtraText`,
  `checkOrderNotNumeric`): an order value that has a run of 7+ digits plus
  anything else. Short placeholders such as `PO0001` don't trip it. Same
  parity as the near-miss check: ORDRSP, DESADV and INVOIC, both modes,
  reported once when bol's output carries the same. Credit notes are skipped,
  because bol's INVOIC spec puts RMA, claim or repair numbers in `RFF+ON` there.
  The error picklist has an entry for the error text (`po-not-numeric`).
- **Order number that is only text** (real DESADV from a supplier): the
  line's `RFF+ON` held a description of a promotional shipment instead of a
  bol order number (no digits at all), and delivery failed with "Packing list
  file <n> has 1 line(s) with non-numeric poNumber, blocking downstream
  publish". The 7-digit rule above missed it. `orderRefsWithExtraText` now
  also flags a value with letters and no digits; the headline then reads
  "Order number is text, not a number". Placeholders with a few digits
  (`PO0001`) still stay quiet. The `po-not-numeric` picklist entry matches
  the "non-numeric poNumber" text too.
- **Delivery location equal to the buyer** (real test DESADV and a DESADV
  for a promotional shipment): `NAD+DP` carried the same GLN as `NAD+BY`
  (bol's company GLN) instead of a warehouse. Message check in DESADV,
  ORDRSP and INVOIC, both modes (`checkDeliveryPartyIsBuyer`, key
  `dp-is-buyer`). It compares DP with BY in the same message, so no GLN is
  hardcoded.
- **Expected arrival before the message date** (same test DESADV):
  `DTM+132` ten days before `DTM+137`. Transus's output carried a different
  arrival date (the day after the message); why is not yet confirmed.
  Message check on DESADV, both modes (`checkArrivalBeforeDocDate`, key
  `arrival-before-doc`).
- **Expected arrival on the despatch day** (`DTM+132` = `DTM+11`): a large
  supplier passed the test phase, then was taken off EDI because its ORDRSP
  sent the pick date instead of the delivery date and its DESADV couldn't
  give the real arrival day. A single message can't show which date is
  meant; arrival on the despatch day is the one visible hint. Same-day
  delivery happens, so info only, Message check on DESADV, both modes
  (`checkArrivalIsDespatchDay`, key `arrival-is-despatch`). In a sweep of
  real DESADVs it fired on 3 of 8, so it is common: keep it info. Lesson
  for testing: ask the supplier which day `DTM+67` / `DTM+132` mean.
- **Against the order** (optional ORDERS file next to an ORDRSP or DESADV,
  both modes; `checkAgainstOrder`): the supplier's message checked against
  the bol order it answers. Real cases behind it: a supplier sending the
  EAN of another packaging level than the ordered unit, and a supplier that
  confirmed its pick date instead of the delivery date (invisible in one
  message). Findings, all Message checks (Compare runs them on the supplier
  side only): a different order number (then nothing else runs, key
  `order-ref-other`); EAN not in the order, with a "?" hint towards an
  ordered EAN that isn't in the message and has the same 7-digit prefix
  and/or a quantity that is a whole multiple or divisor (`ean-not-in-order`);
  ORDRSP only, ordered items not answered (`ordered-not-answered`); more
  than ordered, ORDRSP `QTY+12`+`QTY+83` or DESADV `QTY+12` vs order
  `QTY+21` (`more-than-ordered`); and, info, `DTM+67` / `DTM+132` before the
  order's `DTM+2` (`date-before-requested`). A DESADV not containing every
  ordered item is a partial delivery, not flagged. Lines naming only other
  orders (multi-order DESADV) are left out. INVOIC isn't checked against the
  order yet.
- **Expected delivery replaced by "message date + 1"** (confirmed by
  Transus in a ticket): when Transus's mapping for a supplier doesn't read
  the supplier's DTM+132 (a supplier on its own EDIFACT format, where the
  segment wasn't expected), bol's process uses the message date + 1. Seen
  twice: a future date (15-03-2027) and a past one (26-10) both became the
  day after the message. The same mapping also dropped the line-level
  `RFF+ON` value. `compareDesadvDates` now says so when bol's arrival date
  is exactly DTM+137 + 1 and differs from the supplier's: "(message date +
  1)" plus a More info pointing at the supplier's mapping in Transus.
- **Supplier GLN equal to the buyer** (real test ORDRSP): `NAD+SU` carried
  bol's GLN, while UNB carried the supplier's own. Message check in ORDRSP,
  DESADV and INVOIC, both modes (`checkSupplierIsBuyer`, key `su-is-buyer`).
- **GLN that isn't a number**: a party GLN holding text (a placeholder such
  as `UNKNOWN`). Message check in ORDRSP, DESADV and INVOIC, both modes
  (`checkGlnNotNumeric`, key `gln-not-numeric`). Only a value with a
  non-digit counts; a number of another length is left alone (rule 7).
- **GLN check digit that doesn't match** (real ORDRSP that Transus listed
  as type "Unknown", "does not have the expected format"): a complete,
  ordinary message whose `NAD+SU` GLN was one digit off from its UNB
  sender, and only the `NAD+SU` one failed the GS1 check digit. Message
  check in ORDRSP, DESADV and INVOIC, both modes (`checkGlnCheckDigit`,
  key `gln-check-digit`). Covers 13-digit party GLNs and the UNB sender
  and recipient under qualifier 14 (or none); a ZZ/ZZZ id is not a GS1
  number. A failing GLN one digit away from a passing one names that one
  as the likely intended value, and the "Sent from a different GLN" note
  stays away for that pair. Whether this was Transus's reason is not
  something ECHO can see (rule 6).
- **Transus type "Unknown"**: the package holds `Unknown/attachment.txt`,
  the file as it came. With the reason "does not have the expected format"
  the Transus status block adds that ECHO could read the message (as which
  type) and that GLN and envelope findings are worth a look first
  (`txUnreadableHtml`). It never states Transus's reason.
- **No action code in LIN** (real ORDRSP, `LIN+1++<EAN>` on every line):
  Transus wrote 5 (accepted) on every line of bol's output. The line rule
  now reads "No action code on the line" with that explanation, in place
  of "Action code (none) isn't one bol/Transus maps".
- **Same item twice, once with quantity 0** (same ORDRSP): every EAN came
  back on a second line with `QTY+12:0`. One grouped Message check, both
  modes (`checkRepeatedItemZero`, key `item-repeated-zero`). Only when one
  line of the item confirms more than 0 and another says exactly 0.
- **Expected arrival far after the message date** (real DESADV, `DTM+132`
  four months ahead; bol's output carried another date): Message check,
  both modes (`checkArrivalFarAhead`, key `arrival-far-ahead`). Generous:
  more than 90 days.
- **UNB test indicator** (`UNB` element 11 = 1, seen on a real invoice):
  Good to know in all three types, Quick check and the supplier side in
  Compare (`checkTestFlag`, key `unb-test`).
- **Header field in the supplier message, not in bol's output** (ORDRSP,
  DESADV): the header table showed only a "·" and Compare said "all
  compared values match" with a packing reference, an arrival date or a
  GLN gone. Now one grouped Transformation difference (`lostHeaderFields`,
  key `header-lost`) for packing reference, document number and date,
  despatch date, expected delivery and the SU/BY/DP GLNs. The order number
  keeps its own finding; "Sent by" (UNB) is left out. Swept over the real
  ORDRSP/DESADV pairs at hand: no hits, so Transus carries these normally.
  INVOIC needs nothing new: its header rows already count a one-sided
  value as a difference, except the ones UBL has no place for.
- **Confirmed delivery date far ahead** (ORDRSP): `DTM+67` more than a
  year after `DTM+137` is a grouped Message check, both modes
  (`checkConfirmedDateFarAhead`, key `confirmed-date-far`). A year, not
  the DESADV's 90 days: a response can confirm a delivery months out.
- **Placeholder or test value** (order number `12345` on a real invoice,
  `012345` on a real DESADV and ORDRSP): `TEST`/`DUMMY`-like words, a run
  of one digit, or a counting sequence, at least 4 characters, in the
  document number, order number or packing reference. One Message check,
  all types, both modes (`checkTestValues`, key `test-value`). A text
  order number and a text GLN keep their own checks.
- **bol's "No order number" next to the grouped difference**: when the
  supplier has an order number and bol's output has none, Compare said it
  twice. The grouped Transformation difference stays; bol's own Message
  check is left out in that case.
- **DESADV against the order response**: the optional order slot also
  takes an ORDRSP when the message is a DESADV (`checkAgainstResponse`).
  Reported: a despatched item not in the response, despatched while the
  response confirmed 0, more despatched than confirmed (QTY+12 + QTY+83),
  and (info) an arrival after the confirmed date. Order numbers that don't
  overlap stop the comparison with one note. A side whose DESADV has no
  order number is told when the response names one
  (`responseOrderHint`): a real DESADV lost its order number in bol's
  output while the ORDRSP of the same order carried it through. Built on
  synthetic fixtures.
- **Empty envelope references** (same test ORDRSP): `UNB` without an
  interchange reference, `UNH++…`, `UNT+47'` and `UNZ+1'`. Message check on
  EDIFACT messages (`checkEnvelopeRefs`, key `envelope-ref`); in Compare the
  supplier side only, because Transus writes bol's envelope.
- **Counts that differ from the message** (`checkControlCounts`, key
  `control-count`, both modes, all EDIFACT types). UNT element 1 is the
  number of segments from UNH to UNT, both included; CNT+2 the number of
  LIN lines. A real hand-edited test ORDERS said `UNT+17` with 25 segments
  and `CNT+2:1` with 3 LIN; the version the sending system wrote had both
  right. A receiver that checks them can refuse the file. Same sides as
  the envelope check: supplier in Compare, bol for ORDERS. Many synthetic
  fixtures had a UNT count off by a few; those were corrected when the
  check came in.
- **Lines and VAT summary split the total differently** (`lineVatSplitFinding`,
  key `line-vat-split`, INVOIC, both modes). A real supplier invoice had a
  9% line whose amount held a 0% deposit (about 0.15 per can), with no ALC,
  while the summary split the same total into a 9% group and a 0% group
  (category E, no rate). Totals agree, the split per rate does not, so the
  VAT worked out from the lines differs from the stated VAT. Only checked
  when it can be done cleanly: every line has an amount and a known rate
  (a zero category counts as 0%), every group a taxable amount, no
  charges or allowances anywhere (they may sit in or outside a line
  amount), and lines and groups add up to the same total. Tolerance per
  rate: the larger of 1.00 and 0.5% of the total. Line TAX categories are
  now kept on the line (`vatCat`) for this.
- **VAT group without a taxable amount** (`vatGroupNoTaxableFinding`,
  key `vat-group-no-taxable`, INVOIC, both modes). A real supplier invoice
  had its 21% group in the summary as `TAX+7` with only the VAT amount; bol
  wanted `MOA+125` directly after the `TAX+7`. When `MOA+125` is nowhere in
  the summary it is a Message check (warn). When the message states it once
  above the groups (before the first `TAX+7` after `UNS+S`), the base is
  there, just not per group: Good to know only (rule 7). In UBL the same
  applies to a `TaxSubtotal` without `TaxableAmount`.
- **Confirmed delivery date before the message date** (same test ORDRSP):
  `DTM+67` 28-10 in a message created 09-11. Grouped Message check on
  ORDRSP, both modes (`checkConfirmedDateBeforeDocDate`, key
  `confirmed-date-past`).
- **Action 6 without QTY+12** is deliberately *not* flagged: a real message
  with only a cancelled quantity under action 6 was correct (see
  `validateOrdrspLine`).
- **Article moved to another pallet by the transformation** (real Supplier Alfa
  DESADV, after Transus adjusted that supplier's data source for EANs/dates):
  the supplier puts each article in its own sub-CPS under its pallet
  (`CPS+3+2`, `CPS+5+4` …). bol's output listed both pallets first and every
  `LIN` after the last one, so pallet 1 came out empty and its article sat
  under pallet 2. Quantities and EANs still matched; only the per-SSCC
  comparison (`comparePalletMapping`) showed it. The same message's delivery
  error, "Ean not known: 8700000012345", was unrelated. That EAN came through
  unchanged, so it's a master-data/order question, not a mapping one.
- **Empty pallets and zeroed EANs in the pallet overview** (real Supplier
  Delta DESADV: bol's output left three of four SSCC pallets empty and
  put every `LIN` under the fourth; Supplier Bravo/Supplier Alfa: zeroed EANs). The
  findings caught the mapping difference, but `palletOverviewHtml` showed
  an empty group as "1 item" (its placeholder row was counted), "— — No
  items" and a "Match" badge, even though the other side had items for
  that SSCC. A real line whose EAN was zeroed also showed as "No items".
  The line table and pallet pill also said Match for lines whose EAN bol's
  output had zeroed; both now show the zeroed EAN as a Difference.
  An empty SSCC is now a Difference when the other side has items for it
  ("no items here; N on the other side"), the item count only counts real
  lines, and a line without an EAN is labelled "EAN zeroed"/"EAN missing".
  The quantity next to the Match/Difference pill is the item's SSCC total
  on both sides; it used to put this line's quantity next to the other
  side's total ("Match (1 → 2)").
- **GS1 check digits**: a real Supplier Bravo DESADV carried SSCC
  `371234560000012345`, whose check digit doesn't match. ECHO now checks
  the GS1 mod-10 check digit on every EAN/GTIN (8/12/13/14 digits) and SSCC
  (18 digits) as a Message check (`gs1CheckDigitIssues`).
- **A top-level `CPS` with a summary `PAC`** (`CPS+1'PAC+5++201'` = "5
  pallets in this shipment", then `CPS+2+1` … each pallet with its own
  SSCC) is EANCOM's consignment level, not a pallet missing its SSCC. The
  "No SSCC at pallet level" check used to fire on it (real Supplier Bravo and
  Supplier Alfa messages); it now only considers a `CPS` that has a parent.

- **MOA qualifiers for "payable"**: `9` (Amount due) is common; `77`
  (Invoice amount) is a real, valid alternative some suppliers use for the
  identical concept — recognized as a fallback (never overriding `9` if
  both appear in the same message).
- **MOA `25`** ("Charge/allowance basis" per the official EDIFACT 5025
  code list) is what bol's own INVOIC spec prescribes for the amount of a
  line-level allowance, so it isn't a supplier quirk: suppliers following
  bol's spec send `ALC+A…'MOA+25:<amount>'`. ECHO reads it as that
  charge/allowance's amount (an explicit 8/23/204 arriving later in the same
  ALC group still replaces it), since the alternative (treating it as "no
  amount sent," defaulting to 0) is worse.
- **`MOA+203` right after `ALC` is the charge amount** (real Supplier Juliett credit
  note): `LIN+5…'MOA+203:10.94'PRI+AAA:10.94…'ALC+C++++ATR'MOA+203:0.4'`.
  `parseInvoicEdifact` only took `MOA` 8/204/23/131/52/25 as an ALC amount,
  so this `MOA+203` fell through to the line amount and overwrote 10.94 with
  0.40. On the real message that gave 6 false "Line amount differs", 7 false
  charge differences, false qty×price notes and an error verdict, although
  bol's UBL had mapped every line and charge correctly. Now the first `MOA`
  after an `ALC` (any qualifier) is that charge/allowance's amount, an
  explicit amount qualifier (8/23/204) arriving later replaces a first
  non-explicit one such as 25, and an `MOA+203` inside an ALC group never
  overwrites the line amount. After the fix the real Supplier Juliett pair compares
  clean.
- **An `ALC` segment with no following `MOA` at all** means "no amount was
  sent," which must render as `—`, never as `0.00` — a `0.00` display
  looks like a real, business-meaningful zero rather than "nothing was
  stated."
- **When several/most lines flagged by the qty×price-vs-line-amount check
  share almost exactly the same ratio, it's one uniform pattern, not N
  separate arithmetic mistakes** — confirmed against a real 25-line
  invoice: every single line sat at exactly ~90.0% of quantity × net
  price, with no `ALC`/`PCD` segment anywhere explaining a discount. The
  per-line finding is genuinely correct (the numbers really don't
  reconcile at face value) but a wall of 25 near-identical "worth a second
  look" notes (capped at 5, "20 more" hidden) completely buried that it
  was one pattern. `groupUniformArithmeticGap` now groups lines within 0.1
  percentage point of each other's ratio (needs ≥3 to call it a pattern)
  into one finding — grouped, or listing every affected item as a tag;
  any line at a genuinely different ratio stays its own individual
  finding, so a real one-off issue is never swept in. Deliberately never
  says which side is "wrong" (per CLAUDE.md's neutral-framing rule): it
  states what's observed and that this is a property of the message's own
  numbers, not something bol's transformation introduced or could fix —
  worth reporting to whoever generates the feed, not to Transus.
- **The qty × net price check runs per line, per side, in one helper**
  (`invoiceArithmeticEntries`/`invoiceArithmeticFindings`, shared by Quick
  check and Compare). Compare used to run it on the supplier side only and
  on per-EAN sums, so an EAN on two lines added its two unit prices together
  and showed a gap that isn't there; the "Net price" cell summed prices the
  same way (it now compares the set of distinct prices). The bol side was
  never checked in Compare while Quick check on bol's file was. In Compare
  the gaps are reported per side ("Supplier — ", "Bol — "), or once as
  "Sent by the supplier, not changed by Transus" when bol's output carries exactly
  the same gaps. A gap equal to the line's own charges minus allowances is
  skipped (UBL `LineExtensionAmount` may include them).
- **INVOIC findings about one side's own message are Message checks.**
  "N line(s) without an EAN or item number" and "the Order/Packing reference
  is ambiguous" (several header references, none on the line) were
  Transformation differences and so reached "Copy for Transus", though each
  describes one side's message. They are now `cat:'message'` with a
  "Supplier — " / "Bol — " label (CLAUDE.md taxonomy). Ambiguous references
  are one finding per side and field with the EANs as tags, and the per-EAN
  "differs"/"missing" findings are capped at 5 per kind
  (`docs/ui-conventions.md`).
- **`PRI+INV` as net-price fallback**: a real Supplier India credit note sent
  `PRI+AAB:16.709:::1:CS` and `PRI+INV:16.49`, no `PRI+AAA`, and bol's UBL
  `PriceAmount` carried 16.49. Compare said "net price is only present in
  the bol output" and was silent, while Quick check on bol's file flagged
  100 × 16.49 ≠ 1670.90. `PRI+INV` now stands in for a missing `PRI+AAA`,
  so the prices compare as a match and the gap shows once, as passed on
  unchanged. The line amount there is quantity × gross price (100 × 16.709),
  which the finding's "More info" now says when it holds. Whether
  that line is worth the supplier's attention is for the reader to judge;
  the finding only states the numbers.
- **Line-level allowances (discounts) are deliberately dropped by bol's
  invoice process** — confirmed via a real Transus support ticket: bol's
  documented process (since 2015) only forwards article-level *charges*,
  never article-level *allowances*. A line-level allowance present only in
  the supplier message is therefore expected, not a mapping gap — shown
  in the Charges & Allowances table as "Not forwarded (expected)", not
  flagged as a Transformation difference. Line-level *charges* are still
  expected to be forwarded and are compared normally.
- **Discount in ALC+A with PRI+AAA as the price before discount** (real
  invoice from a supplier, every line): `PRI+AAA` was the gross price, the
  discount sat in `ALC+A++++TD'MOA+8`, and `MOA+203` was the net line
  amount. Because bol drops line-level allowances, bol's output had a line
  amount of about 65% of quantity × price on every line (already flagged on
  bol's side). The supplier's own message gave no hint in Quick check. Now a
  Message check in both modes (`checkLineAllowances`, key `line-allowance`):
  "Discount sent as a line-level allowance (ALC+A)", neutral, with the
  affected items as tags. Credit notes are skipped.
- **Discount in ALC+A with PRI+AAA already after discount** (real invoice
  from another supplier, every line): `MOA+203` = quantity × `PRI+AAA` +
  a deposit charge (`ALC+C++++RAD'MOA+8`, VAT 0% E), and the `ALC+A++++TD`
  discount was only listed (gross − discount = `PRI+AAA` × quantity). ECHO
  warned "Discount sent as a line-level allowance" and grouped the lines as
  "about 114.8% of quantity × net price", but the totals reconciled and bol's
  output carried every amount. Now the line arithmetic also accepts a gap
  equal to the line's charges alone, or its allowances alone (not only
  charges − allowances), and when every line with an allowance already
  reconciles without deducting it, the Message check is info
  (`line-allowance-in-price`): "Discount listed as a line-level allowance,
  already in the net price".
  A later real invoice had the same pattern with `PRI+AAA` rounded to 2
  decimals (`ALC+A++1++RAA'MOA+23`, gross `PRI+AAB` × quantity − allowance =
  `MOA+203` exactly, quantity × `PRI+AAA` nine cents off), and still got the
  warning, which read as if the discount was missing from the price. The
  check now allows quantity × half a cent, but only when the allowance is
  clearly larger than that margin. The actual gap in that case was the
  invoice price against the order price: a price agreement, not EDI.
- **Deposit (statiegeld)**: a refundable deposit on cans, bottles or crates,
  sent as a line charge (`ALC+C++++RAD'MOA+8`, own `TAX` at 0% E, or no TAX
  at all). Colleagues and the matching & valuation team kept asking "is the
  deposit right?", and ECHO only showed it as a row in the charges table.
  Now a card inside "Charges & allowances" in both modes
  (`depositCardHtml`): a headline with a verdict pill ("Adds up", or "N
  points worth a look"), a row per line (quantity, per unit, deposit, VAT)
  with a total, and what's observed: VAT on the deposit, whether the 0%
  summary VAT group equals the deposit total, whether the line amount
  includes it, and in Compare whether bol's output carries each one. It
  first lived in the Findings, where even a deposit that reconciled read
  as a problem. Only a point worth a look (VAT above 0%, no amount, a 0%
  group lower than the deposit) becomes a Message check (`checkDeposit`,
  key `deposit`), pointing at the card. "Copy deposit summary" gives a
  short EN/NL text to
  pass on. Traps:
  - Recognised by code `RAD` or a description naming a deposit. At least one
    supplier uses `RAD` for a packaging levy too (and `AEO` for it with
    other customers), so the block describes, it doesn't judge the code.
  - No `TAX` after the deposit ALC is common: the deposit is then left out
    of the VAT groups. Noted, never a warning (rule 7).
  - The per-item amount is only shown when the description names a pack
    size (`12x250ml`). When it equals the Dutch deposit (0.15 or 0.25) the
    block says so; any other amount is shown without comment.
  - A packaging levy (`ALC+C AEO`, or a description naming it) is a
    different charge. The card names it in its own note with its own total
    and keeps it out of the deposit total (`isPackagingLevy`). When it sits
    in the line amount together with the deposit, the "included in the
    line amount" note still holds.
- **Deposit as its own invoice line**: a real invoice sent the article on
  LIN 1 and "Statiegeld CAN" on LIN 2, with the same EAN and article code,
  the same quantity, 0% E, instead of `ALC+C++++RAD` on the article line.
  Amounts and VAT added up, so ECHO said nothing; but anything that
  matches on EAN sees the article twice (quantity double, a second price).
  Now a Message check in both modes (`checkDepositAsLine`, key
  `deposit-as-line`): a line whose description names a deposit
  (`DEPOSIT_DESC`), with a note when its EAN is also on an article line.
- **Empty amount field in bol's output**: a real bol UBL had
  `<cbc:TaxableAmount currencyID="EUR"></cbc:TaxableAmount>` on every
  invoice line and bol's invoice process answered "Couldn't parse XML
  content"; reprocessing gave the same output and the same error. Checked
  against four real invoices: the field is empty exactly on lines with a
  second `TAX` segment (the VAT of a line charge, here the deposit); lines
  with one `TAX` get the line amount (`MOA+203`), also when the charge has
  no `TAX` of its own. A missing line `MOA+125` is **not** the cause: none
  of those invoices sends it and most lines are filled. An older invoice
  of the same supplier already had it on the same three lines. Every amount, VAT figure and line matched, so ECHO said "all
  compared values match". Now a Transformation difference in Compare and a
  Message check in Quick check (`emptyAmountText`, key `empty-amount`, also
  linked from the "Couldn't parse XML content" error card). An empty header
  `TaxInclusiveAmount` is in almost every bol output, processed ones too,
  and is not listed. Cause not yet confirmed by bol's invoice team: the
  wording says "likely".
- **Empty ALC segment only on the supplier side**: the same invoice sent an
  `ALC+C++++TD'` with no amount after each discount. That showed up as 38
  "charge only present in the supplier message" Transformation differences.
  A supplier-only ALC without an amount (or 0) has nothing to forward: it
  stays in the Charges & allowances table as "No amount, not forwarded" and
  is no longer a difference.
- **A `TAX` segment with a category but no rate** (e.g. `TAX+7+VAT++++E'`
  instead of `TAX+7+VAT+++:::0+E'`) is a real, confirmed cause of Transus
  rejecting a message outright ("Couldn't parse XML content" / validation
  failure tickets). Flagged as a Message check, grouped by (type,
  category) pair so a supplier tripping it on every line gets one note,
  not one per line.
- **A raw ASCII control character (e.g. `0x16`) inside an `IMD` item
  description** is a third, distinct confirmed cause of the exact same
  "Couldn't parse XML content of the file" delivery failure — perfectly
  legal in EDIFACT free text (EDIFACT places no restriction on which
  bytes a free-text field can contain), but XML 1.0 forbids any control
  character below `0x20` other than tab/LF/CR anywhere in text content.
  A strict XML parser (including whatever converts this into bol's UBL
  invoice) refuses to parse the *entire* document over a single such byte
  in one field — confirmed against a real message where it broke a
  perfectly normal, otherwise-correct invoice. Two related pieces:
  (1) `findIllegalXmlChar` flags it proactively on the EDIFACT side, as a
  Message check, before it ever reaches XML — the earliest point it can
  be caught, and where reporting it back to the supplier does the most
  good; (2) `stripIllegalXmlChars` runs unconditionally at the top of
  `parseInvoices` on any *already-XML* file — including bol's own
  generated output re-uploaded for inspection — stripping every such byte
  so ECHO can still show the comparison (same "recover the file, but flag
  loudly" approach as the pre-existing concatenated-XML-documents case),
  rather than silently falling through to a bare "no invoice could be
  extracted" with no explanation of why. Never claims which side is at
  fault beyond stating where the byte originated (usually the supplier's
  own export/PIM feed) — it's a data-quality issue in that field, not a
  mapping question, so it's kept out of the Transus report either way.
  The EDIFACT scan used to look at `IMD` only, but the XML conversion fails
  just the same on such a byte in a `NAD` name or address, an `FTX` text or
  any other field. `parseInvoicEdifact` now checks every element of every
  segment (after splitting on the delimiters, so a delimiter is never
  mistaken for one) into `illegalTextChars`, one entry per segment;
  `illegalTextCharFindings` groups them into one finding with a tag per
  segment (`NAD+SU`, `FTX+AAI`, `IMD+F · line 2`), in both modes.
- **A `TAX` segment inside an `ALC` group is that charge's VAT rate**, not
  the line's (EANCOM puts an optional `TAX` in the ALC segment group, e.g.
  a 21% freight charge on a 9% food line). `parseInvoicEdifact` assigned
  every `TAX` after `LIN` to the line, so the charge's rate overwrote the
  line's VAT % and Compare showed a false "VAT % differs". It's now kept on
  the ALC (`vatPct`, shown in Quick check's charge chip). A message-level
  ALC's rate still counts as one of the message's VAT rates, as before.
- **Summary `MOA+131` (total charges/allowances) not matching the ALC
  amounts** (real Supplier Juliett credit note): `MOA+131:3.38`, while its seven
  line-level `ALC` amounts add up to 3.41. The 0.03 gap is exactly one
  `ALC+C++++BAT'MOA+203:0.03` on a line whose net price (4.50 = gross 4.33
  + the other 0.17 charge) doesn't include it either. Payable (`MOA+77`),
  taxable and line amounts all reconcile; only this total doesn't. Flagged
  as a Message check (`invoiceChargeTotalIssue`, warn), per side in Compare,
  once when bol's output carries the same, and in Quick check. Generous on
  purpose (rule 7): EDIFACT only (bol's UBL has no equivalent of a total
  that includes line-level charges; UBL's `ChargeTotalAmount` is
  message-level charges only), only when at least one ALC states an amount
  and none lacks one, compared by magnitude, charges − allowances or
  charges + allowances both accepted, and a gap of a cent ignored. bol's own
  INVOIC spec lists `MOA+259` (total charges, UNCL 5025) rather than 131
  (total charges/allowances). ECHO reads 259 too: it is shown as "Total
  charges" (preferred over 131 there) and checked by the same
  `invoiceChargeTotalIssue`, where the charges alone also fit (plus the
  131 combinations, generously). When both are stated and off, one finding
  names both ("Total charges/allowances (MOA+131, MOA+259)"), never two. No
  real message with 259 has been seen yet; the fixtures are synthetic.
  `MOA_LABEL` had 131 and 259 the wrong way round (unused, fixed).
- **`RFF+CO` as the only order reference** (same real Supplier Juliett credit note):
  the header carried `RFF+CO:<value>` (UNCL 1153 CO = buyer's/customer
  order number) and no `RFF+ON`. `parseInvoicEdifact` only read `ON`, so
  Compare and Quick check said "no order number anywhere". bol's UBL for
  that credit has no `OrderReference` and the value appears nowhere in it.
  `RFF+CO` is now an order reference like `ON` (header or line), with the
  qualifier kept per value in `inv.orderQuals` (`ON` wins when both state
  the same value). Quick check labels such a value "RFF+CO". In Compare,
  when the supplier's orders all come from `RFF+CO` and bol's output has no
  order reference at all, the Order(s) row is Info and a Good-to-know note
  says so: whether bol's output is expected to carry an `RFF+CO` reference
  isn't known. Any other order mismatch is still a difference. bol's output
  still gets its own "no order number" Message check, which is true there.
- **A `TAX` segment stating the VAT rate at a different position than the
  rest of the message's own `TAX` segments** is a separate, real, confirmed
  cause of Transus rejecting a message ("VAT percentage/amount is
  missing"): the three line-level segments correctly carried the rate in
  C243 (element 5, 4th sub-component: `TAX+7+VAT+++:::21+S'`), but the
  summary-level segment
  left that element empty and appended the rate to the category code
  instead (`TAX+7+VAT+++21.000:S'`). ECHO's own defensive scan (which
  checks several positions and falls back to the first numeric part it
  finds) reads the rate correctly either way, so this never affects a
  comparison — but the inconsistency itself is exactly what trips a
  stricter validator. Detected by comparing, per invoice, whether the
  line-level and summary-level `TAX` segments resolved their rate via the
  same position or not (`taxRateEncodingMismatch` in `parseInvoicEdifact`)
  — flagged only when the two scopes are cleanly disjoint (all lines one
  way, the summary the other), not for a message that's merely
  inconsistent within one scope. Message check, both Quick check and
  Compare, never sent to Transus (it's a question about how the supplier's
  own message is built, not a mapping question). Independently
  reconfirmed in a second, later real case: Transus support gave the exact
  same diagnosis and the exact same fix shape for a different supplier's
  summary-level segment (`TAX+7+VAT+++21:S'` → `TAX+7+VAT+++:::21:S'` —
  same missing-colons pattern, category glued to the composite instead of
  the rate sitting in its own 4th sub-component). ECHO's defensive scan
  reads that variant correctly too (category as the composite's 5th
  sub-component or as a separate element both resolve the rate the same
  way), and the mismatch check still fires on it. The finding text now
  includes this corrected-segment shape directly, since generic phrasing
  alone had already led to more than one failed supplier-side fix attempt
  before the exact expected format was spelled out.
- **A completely blank `LIN'` segment** (no EAN, action, or line number at
  all) appearing right before a real `LIN` is a confirmed, real cause of
  "blank item line" complaints from suppliers receiving Transus-generated
  test orders. Not stored as a phantom line (would otherwise inflate the
  line count with empty rows) — counted separately and flagged plainly.
  INVOIC's EDIFACT parser had no such guard: a blank `LIN'` became a
  phantom invoice line (an extra unmatched row). It's now counted
  (`blankLinCount`) and flagged with the same wording, per side in Compare
  and in Quick check (parity rule). The same commit added INVOIC's "no order
  number anywhere" check (header or any line, `invoiceHasOrder`; one
  "Neither message…" finding when both sides lack it), and stopped counting
  an all-zeros-EAN line again as "without an EAN or item number".
- **Quantity/amount fields present but explicitly `0`** are a different,
  milder situation than the field being genuinely absent — e.g. action 5
  (fully accepted) with `QTY+12:0` reads as "worth being aware of, reads
  more like a cancellation" (soft warning), not the harder "no confirmed
  quantity is present" error reserved for the field being missing
  entirely. Conflating "explicitly zero" with "absent" was a real,
  reported point of confusion.
- **An ORDRSP message where NONE of its accepted (action 5) lines carry a
  net price (`PRI+AAA`) at all** is a distinct, simpler pattern from the
  split-item gap below — not one item's price lost somewhere, but the
  whole message never stating a price for anything it confirms. Confirmed
  against a real message (226 accepted lines, zero with `PRI+AAA` on
  either the supplier or the bol side) that triggered a "Unit price is
  unknown; item EAN: ..." delivery failure, repeated once per affected
  EAN — but quantities and actions matched perfectly on both sides, so
  ECHO read it as a clean "Loud and clear" match beforehand, with nothing
  about the missing price surfaced anywhere. `checkNoPriceAnywhere` fires
  only when the gap is total across every accepted line — a partial gap
  is already the split-item check's territory, and a genuinely
  price-free ORDRSP flow (if one exists) shouldn't be flagged for a few
  isolated lines. Message check, both Quick check and per-side in Compare
  (CLAUDE.md's parity rule) — never sent to Transus, since bol's own
  output showed the identical gap, meaning it originates in the
  supplier's own message, not something the transformation introduced.
- **An item split across multiple ORDRSP lines with different actions can
  lose its net price (`PRI+AAA`) on only one of those lines**: an EAN appeared
  twice in the same message, once accepted (action 5) and once cancelled
  (action 2, likely a later addendum), and bol's output carried the price
  on the accepted line but dropped it on the cancelled one for that exact
  EAN. A *different*, non-split cancelled item elsewhere in the same
  message had no such issue — so this is specifically about the split,
  not "cancelled lines never get a price". ORDRSP previously compared no
  price field at all, so this was invisible; comparing purely aggregated
  by EAN (summing/merging across actions, as the rest of ORDRSP's
  comparison does) would also hide it again, since one bucket's price
  would mask the other's gap. Compared per (item, action) bucket instead
  (`parseFactsEdifact` now reads `PRI+AAA` into `netPrice`; the bucketing
  lives in `compare()`). Two distinct findings: a plain price mismatch is
  worded as "differs" (`cat:'diff'`, capped like other per-item diffs); a
  price present on only one side is worded distinctly ("Net price is
  missing on the \<side\> side ... — present on the \<other side\>",
  `cat:'diff'`, grouped by which side is missing it — `priceMissingFindings`)
  so it never reads like an ordinary rounding-style mismatch. Both reach
  "Copy for Transus" — this is a mapping question, not a message-quality
  one. A related, single-message observation (the same split-with-a-price-
  gap pattern, visible without any second message) also runs standalone
  in Quick check and per-side in Compare as a Message check
  (`checkSplitItemPriceGap`), per CLAUDE.md's parity rule.
  The confirmed delivery date (`DTM+67`) had the same blind spot: never
  compared, so a changed date still read "Loud and clear". It's now taken
  per (item, action) bucket next to the price and a difference is one
  grouped Transformation difference (only when both sides state a date;
  missing on one side is structural). Compare-only, since it needs both
  messages; Quick check's Lines table shows the date and price per line.
- **A `DTM` qualifier code (e.g. `67` delivery date, `69` despatch date)
  appearing more than once within the same `LIN` group, with genuinely
  different dates, can cause a downstream EDI processor to silently drop
  other fields on that line** (confirmed case: the price, `PRI+AAA`).
  Some systems only accept one `DTM+67` and one `DTM+69` per article
  line; a real affected line carried both twice, with different dates:
  ```
  LIN+<line>+2+<EAN>:EN'
  PIA+1+<article>:SA'
  QTY+182:<qty>'
  DTM+67:<date1>:102'
  DTM+69:<date1>:102'
  DTM+67:<date2>:102'
  DTM+69:<date2>:102'
  PRI+AAA:<price>:CT:NTP'
  ```
  (quantity, dates and price shown as placeholders here — the exact
  values aren't relevant to the pattern, only the duplicated qualifiers)
  A different, unaffected line in the same message had only one `DTM+67`
  and one `DTM+69` — confirming the trigger is the duplication itself, not
  something about that particular item or action. Worth reporting back to
  whoever generates the feed, since the duplication originates in the
  supplier's own message. Detected by tracking every raw `DTM` occurrence
  per line during parsing (not just the last value, which is all
  `cur.dtm` itself keeps) and flagging when a qualifier's distinct values
  within one line number more than one (`cur.dtmConflicts`,
  `checkDtmDuplicateQualifier`). Message check (`cat:'message'`) — never
  sent to Transus, since it's a property of the supplier's own message,
  not a mapping question. `parseFactsEdifact` is shared by ORDRSP and
  DESADV, so this check runs for both, in both Quick check and Compare
  (per side), per CLAUDE.md's parity rule — confirmed to actually fire
  for DESADV too, not just assumed from the shared code path.
- **One broken ORDRSP line (e.g. the duplicate-`DTM` case just above,
  closing the line early before its price is set) can shift the net
  price on every line after it in bol's output** — each subsequent line
  ends up carrying the price that belonged to the line before it, all the
  way to the end of the message, and the very last line loses its own
  price entirely (there's no further line to shift it onto). Confirmed
  against a real 11-line cascade, all traced back to exactly one earlier
  line: Transus support's own support ticket confirmed the duplicate-`DTM`
  line as the origin, but only addressed that one line's own missing
  price — the ten lines after it, each silently carrying the wrong
  (previous line's) price, went unmentioned until traced by hand against
  the supplier's own per-line prices. Without this check, ECHO reported
  these as ten unrelated "net price differs" findings, which reads as ten
  separate mapping problems rather than one systemic one — exactly the
  kind of wall of near-identical findings `docs/ui-conventions.md`'s
  grouping rule exists to prevent, just not textually identical the way
  the other grouped checks are. Detected by walking the item+action keys
  in the *supplier's own* line order (never bol's — a corrupted bol
  sequence can't be trusted as the reference order) and looking for a run
  of at least 3 consecutive lines where bol's price for line *i* exactly
  equals the supplier's own price for line *i−1*, while genuinely
  differing from line *i*'s own supplier price
  (`findCascadingPriceShiftRuns`). The 3-line minimum is deliberate: a
  1- or 2-line match can be an honest coincidence (this exact message had
  two unrelated articles independently priced at 18.00), and shouldn't be
  read as a shift on that alone. Rendered as one finding per detected run
  (`cascadePriceShiftFindings`) — every affected line still listed as its
  own clickable tag, and the run's *last* line called out by name, since
  losing its own price outright is the most consequential part. The
  matching individual lines are excluded from the ordinary per-item "net
  price differs" list so they're never reported twice. `cat:'diff'` (like
  the ordinary price-differs findings it replaces) — reaches "Copy for
  Transus", since this is exactly the kind of pattern worth reporting to
  Transus as one systemic question rather than N separate ones. Compare-only:
  genuinely needs both sides to detect (there's nothing to observe from
  either message alone), so no Quick check parity applies here, unlike
  most checks in this list. When the line immediately before a detected
  run also tripped the duplicate-`DTM`-qualifier Message check above, the
  finding says so explicitly ("This starts right after `<article>`, which
  is flagged above for a duplicate DTM qualifier...") instead of leaving
  the reader to notice the two findings share an origin line themselves —
  added after Transus support's own ticket reply independently confirmed
  the duplicate `DTM` as the mechanism ("de dubbele DTM segmenten...
  triggert... een incorrect en incomplete artikelregel"), so the link is
  stated as their own diagnosis, not ECHO's inference. Still two separate
  findings (one Message check, one Transformation difference) — this only
  adds a cross-reference sentence, never merges them, since the
  duplicate-DTM check is about the supplier's own message on its own
  merits regardless of whether it happens to cascade.
- **ORDRSP action 6 (accepted with amendment) used purely to signal a
  changed delivery date, with no backorder or cancellation, is a
  recognized pattern — not evidence the supplier meant action 5.**
  Confirmed against two independent real messages (different suppliers):
  one line sent as `LIN+1+6+...` with only `QTY+12` (fully confirmed) and
  `DTM+67` (the new date) — no `QTY+83`, no `QTY+182`, no `DTM+506` — and
  bol's own EDIFACT output simply added `QTY+83:0`, `DTM+506` (copied from
  `DTM+67`) and `QTY+182:0`, with nothing lost. A second message went
  further: every line on the order used action 6 the same way, under a
  `BGM+29` header (which bol's own ORDRSP documentation says should only
  ever pair with action 5) — and Transus's own mapping remapped every
  line's action from 6 to 5 in the bol-facing output, keeping `BGM+29`
  internally consistent. Both cases show Transus's mapping treating this
  as a known, gracefully-handled pattern, not something it stumbles on.
  **Compare follows that remapping (Transus maps 6 → 5).** On the real
  Quoted CSV ORDRSP (66 lines, all action 6 with confirmed = ordered, no
  backorder/cancel; bol's output action 5 with the same `QTY+12`, `PRI`
  and `DTM+67`) Compare reported 66 "action codes differ" errors while its
  own Message check called the pattern recognised. An item whose supplier
  side is only action 6 with no `QTY+83`/`QTY+182`, and whose bol side is
  only action 5 with the same non-zero `QTY+12` and the same `DTM+67`, is
  no longer an action difference (`dateOnlyRemap` in `compare()`); it gets
  one grouped Good-to-know note instead. That note is the only place these
  lines are mentioned in Compare: the supplier's "delivery-date-only
  amendment" Message check, the Amendment details rows and a badge suffix
  used to repeat the same fact (four places for one pattern); the badge now
  reads "Actions match (see Good to know)". Quick check, with no bol side to
  compare, still shows the Message check. A changed `DTM+67` or quantity
  still counts.
  bol's own documentation only partially reflects this: the "Betekenis"
  column for action 6 already names two distinct sub-cases ("in backorder
  geplaatst *of* voorzien van een nieuwe leverdatum"), but the "Verplichte
  segmenten"/"Niet toegestaan" columns list `QTY+83 groter dan 0` and
  `DTM+506` as required regardless of which sub-case applies — which only
  actually fits the backorder sub-case. ECHO's own finding text used to
  read "worth confirming these weren't meant to be action 5 instead",
  which reads as an accusation for a pattern that's demonstrably fine in
  practice; reworded to describe the pattern neutrally instead
  (`action6-no-backorder-has-confirmed` in `ACTION_RULE_EXPLAIN`), and it
  is shown at info level. Every rule there carries its own level; a group
  used to take the worst level of its first line, so this rule could show
  as an error next to an unrelated err rule on the same line. Per
  CLAUDE.md rule 7: a finding that reads as "you did something wrong"
  needs either a generous tolerance or shouldn't exist — this is a case
  where real evidence turned up proving the tolerance was warranted. Since
  this was found via a real supplier integration question (not a visible
  ECHO bug), there's no fixture-worthy "before" state to test against —
  the test suite only asserts the current, corrected wording.
- **Action 3 (EDIFACT "changed") is carried as action 6.** A real ORDRSP
  (`BGM+4`, 78 lines) sent `LIN+…+3` on every line, all fully confirmed
  (`QTY+83:0`, `QTY+182:0`, one `DTM+67`). bol's guidelines only list 2, 5
  and 6, and ECHO called 3 "not one bol/Transus maps" (warn) plus 78
  "action codes differ" diffs. The raw bol output shows Transus mapped every
  line to action 6 with the same `QTY+12`, `DTM+67` and price: nothing lost.
  Now an item whose supplier side is only action 3 and bol side only action
  6, with no quantity difference and the same `DTM+67`, is not an action
  difference (`code3Remap` in `compare()`): one grouped Good-to-know note,
  counted as amendment in the action overview, left out of Amendment
  details. On its own (Quick check, or a line that isn't remapped) action 3
  is the info rule `action3-changed`, not the unknown-code warning. A
  changed quantity or date still counts as a difference.
- **ORDRSP single-message checks taken from bol's ORDRSP guidelines**
  (Message checks, `cat:'message'`, Quick check and per side in Compare).
  All of them sit in `validateOrdrspLine` / `ACTION_RULE_EXPLAIN`, so they
  group per rule with a tag per line and get `perSideOnce`'s "passed on
  unchanged" treatment, except the partial price, which sits next to its
  siblings (`checkSomeLinesWithoutPrice`).
  - **Header function vs line actions.** `BGM+29` (accepted without
    amendment) goes with action 5 only, `BGM+27` (not accepted) with action
    2 only. `BGM+29` with an action 2 line ("Header says 'accepted' but some
    lines are cancelled"), `BGM+29` with an action 6 line that has a
    backorder or cancelled quantity ("… some lines are backordered or partly
    cancelled") and `BGM+27` with an action 5/6 line ("Header says 'not
    accepted' but some lines are accepted") are warn. `BGM+4` and other
    codes: nothing. A date-only action 6 under `BGM+29` is the recognised
    pattern above (Transus converts it to 5): it stays the existing info
    rule, keyed `action6-date-only-bgm29` so its More info names the header,
    and in Compare the Good-to-know remap note names `BGM+29` too. No
    second finding for the same line.
  - **`QTY+83` above 0 on action 6 without `DTM+506`** (and no header
    `DTM+506`): warn. Only action 6: on action 5 the backorder quantity
    already has its own err rule, on action 2 the next one, so its date
    isn't asked for as well. `QTY+83:0` (bol's output adds it to every line)
    never counts.
  - **`QTY+83` above 0 on an action 2 line**: warn.
  - **Accepted line (action 5/6, `QTY+12` above 0) without `DTM+67`**:
    warn, but only when the header has no delivery date either (`DTM+2`,
    `17`, `63`, `64`, `67`, `69`, `76`, `132`). This replaces the older
    `action5-missing-date`, which only fired when the line carried some other
    `DTM`, and adds `action6-missing-date`.
  - **Net price missing on some accepted lines** while others carry one:
    warn, one grouped finding. Silent when no accepted line has a price
    (`checkNoPriceAnywhere`'s case, or a price-free flow), for lines of an
    item split across lines (`checkSplitItemPriceGap`), and in Compare for a
    line whose (item, action) bucket the other side prices (the "Net price is
    missing on the … side" Transformation difference).
  - **Dialects.** `ordrspRuleCtx` says what a dialect carries. The header
    function is read from EDIFACT `BGM` element 3 and the quoted-CSV `HDR`
    field 3 (`29` on the real message, matching bol's own `BGM+29`). Transus
    XML's `<HeaderStatus>` isn't confirmed to use the same code list and
    the `<Article>` dialect derives its actions from quantities, so the
    header rules stay silent for XML. The XML parsers read no line dates,
    so the two date rules stay silent there too. The CSV `HDR` fields 6-8
    hold further dates (all equal to the line delivery date on the real
    message); any of them counts as a header delivery date, so the
    `DTM+67` rule stays quiet unless they're empty. `parseFactsEdifact`
    used to fall back to the BGM's last element when element 3 was absent,
    reading the document number as the function code; it's element 3 or
    nothing now.
  - **Fixture fallout.** `order-lost-in-bol`, `order-only-on-bol` and
    `amendment-details-collapse` have no `DTM` at all and now also get the
    `DTM+67` (and, for the collapse fixture, `DTM+506`) finding. Correct
    for those messages; their tests are about other things and are
    unchanged.
- **DESADV's `RFF+BM` (Bill of lading number), when present, is the
  leading/authoritative source for what ECHO shows as "Packing
  reference"** — confirmed against bol's own data sources, overriding an
  earlier assumption (based only on bol's implementation guide wording)
  that `RFF+BM` and the BGM document number were two distinct fields
  worth showing separately. They aren't: `RFF+BM` is parsed as
  `billOfLadingRef` (header-level, first occurrence) and takes priority
  over `docNumber` wherever the packing reference is shown — in both
  Quick check and Compare (parity rule) — falling back to the BGM
  document number, then an RFF-based despatch note reference, only when
  `RFF+BM` is absent. The "No packing reference found" note uses the same
  sources (`hasPackingRef`); it used to skip `RFF+BM`, so a message with
  only `RFF+BM` and an empty BGM number was told it had none. Not compared
  cross-side as a finding, matching how
  the packing reference itself has always been display-only, not a
  flagged check. The original trigger was real: a "Packing List Reference
  Invalid" delivery error couldn't be diagnosed from ECHO's output because
  `RFF+BM` was parsed but silently dropped into the generic `extras.rff`
  bucket alongside every other unhandled RFF qualifier, with no dedicated
  label at all — that gap is what's fixed, not by adding a second field,
  but by making the existing one point at the right source.
- **`RFF+BM` has a hard 15-character limit** — confirmed by a second,
  different real delivery error ("Packing List Reference must not exceed 15
  characters"), traced to an 18-character value. bol's own DESADV spec
  states the same limit: `RFF+BM` is `an..15` there (next to "uniek en
  zichtbaar op de fysieke zending"). An earlier version of this note said
  bol's documentation gave no length; that was wrong, it's in the segment
  table. Transus's own mapping doesn't truncate or reject it either — the value
  passes through unchanged into bol's own EDIFACT output — it's bol's
  downstream delivery pipeline that rejects the message outright, and
  confirmed via `checkPackingReferenceLength`. A hard limit on the
  supplier's own value, not a mapping question, so kept as a Message check
  (`cat:'message'`), never sent to Transus — same parity treatment (both
  Quick check and per-side in Compare) as every other check in this list.
- **An empty `PAC'` counts as no PAC** (real test DESADV, supplier side):
  each pallet had `CPS+n'PAC'PCI+33E'GIN+BJ+…'`. Transus dropped both
  SSCCs and put every line under one `CPS+1` without SSCC, exactly as with
  no PAC at all. `hasPac` still marks the CPS as a packaging unit (for the
  grouping-root logic); `pacUsable` (present and not empty) decides the
  `pac-missing` finding, which then says "an empty PAC segment". The same
  message had RFF+BM `test bol EDI`: Transus answered "Packing List
  Reference must not contain whitespace", now its own Message check
  (`packref-space`, next to `packref-length`). An EAN for the same order on
  two pallets (50 + 50) is a split, not a repeat: the DESADV "appears a
  different number of times" pattern counts per order and pallet.
- **A CPS group with an SSCC (`GIN+BJ`) but no `PAC` segment loses more than
  just the SSCC** — Transus support's own ticket reply confirmed the
  mechanism: without `PAC`, the whole packaging unit isn't recognized, so
  the SSCC (and the pallet structure around it) never reaches bol at all.
  bol's own DESADV spec lists `PAC` as optional; ECHO is deliberately
  stricter here, because of that confirmed loss, not because of the spec.
  Confirmed against a real message: 9 `CPS` groups on the supplier side,
  each with its own `GIN+BJ` but no `PAC` anywhere — bol's output collapsed
  to one flat `CPS` with zero SSCCs, not 9 missing ones among others intact.
  `checkMissingPacWithSscc` flags this as `cat:'message'` (the supplier's
  own message construction, not a mapping question bol/Transus can fix on
  their end) — `err` level, since this isn't a "might be worth a look"
  observation, it's a confirmed cause of real data loss. A second real
  Supplier Golf DESADV showed the knock-on: "9 SSCC(s) only in the supplier
  message" was also reported as an err Transformation difference (and so
  went to "Copy for Transus"), for the very SSCCs the PAC check explains.
  When every SSCC only on the supplier side sits in a PAC-less CPS group,
  that is now an effect line of the PAC finding ("None of these SSCCs is in
  bol's output, which has no SSCC at all"), not a finding of its own, and
  bol's own "No SSCC anywhere" check is folded into the same line when
  every supplier SSCC is PAC-less. The SSCC-length observation on the same
  values is a line of that finding too ("Each value is 20 characters ("00" +
  a valid 18-digit SSCC), not 18."), in both modes. Before, one real
  message listed the same 9 SSCCs in three findings plus a pallet summary.
  One PAC-carrying pallet among them keeps it a Transformation difference, and
  the Quoted CSV flattening (pallets with SSCCs, bol output with none) is
  unaffected, since that dialect has no PAC concept.
- **The same real message also had a 20-character SSCC** (`GIN+BJ`'s value
  started with `00`) where bol's own documentation specifies exactly 18
  digits with no Application Identifier prefix. Flagged by
  `checkSsccLength`. Started at `info`, since Transus's own diagnosis for
  this message named only the missing `PAC` as the cause, and that issue
  alone already blocks the SSCC from arriving — no way to isolate from this
  one message whether the 20-character value independently causes a
  problem too. Raised to `warn` once a second, dedicated bol page ("SSCC
  voor EDI leveranciers") turned up stating the same rule explicitly and
  firmly on its own ("SSCC-codes dienen zonder AI... De AI is geen
  onderdeel van de SSCC-code") — not just a checklist bullet on a different
  page about something else. Still not `err`: no message has confirmed a
  downstream failure caused by the length alone, independent of the
  missing-PAC issue. A later Supplier Golf DESADV had nine such values, each "00"
  + a check-digit-valid SSCC-18; the finding now says so per value (and,
  for a 17-digit value, when it is valid with a leading 0), which points at
  the likely difference without claiming a fix.
- **A DESADV with many pallets and no SSCC anywhere** produced one "No SSCC
  found" finding per `CPS` group — a real message with 51 pallets on each
  side meant 102 near-identical lines, exactly what
  `docs/ui-conventions.md`'s grouping rule exists to prevent.
  `checkPalletStructure` now collects every SSCC-less pallet into one
  finding per side, with each `CPS` as a clickable tag (`checkDtmDuplicateQualifier`'s
  `wc-affected` tag-list style) — and past ~20 tags, wrapped in a collapsed
  `<details>` per the same doc's "large lists collapse past roughly 20
  items" rule, so the finding list stays scannable regardless of pallet
  count. The same function's "Pallet EAN repeated as item" and "Item not
  linked to a pallet" checks still emitted one finding per item/line; both
  are grouped the same way now. In Compare, when neither message has any
  SSCC, one fact still gave three findings (real Supplier Golf DESADV: "Neither
  message contains an SSCC" plus a "No SSCC found" per side). It's one
  finding now, listing each side's SSCC-less pallet groups as tags. Quick
  check still showed two for the same fact ("doesn't contain an SSCC
  anywhere" plus "No SSCC found on 9 pallet groups", real Supplier Golf files). A
  message without any SSCC now gets one finding, `checkNoSsccAnywhere`,
  listing its SSCC-less pallet groups, in Quick check and per side in
  Compare when only that side lacks SSCCs (see "One side without any order
  number or SSCC" below).
- **One side without any order number or SSCC** (parity gap): when exactly
  one side had no `RFF+ON` anywhere, or no SSCC anywhere, Compare's only
  signal was cross-side — "order numbers differ: supplier [—] vs bol [X]"
  per item, or "N SSCCs only in the bol output" — while Quick check on the
  same file said it plainly. The side that lacks it now gets the same
  Message check as Quick check (`checkNoOrderAnywhere`,
  `checkNoSsccAnywhere`). Which way round matters (rule 3): a supplier
  message without an order number or SSCC, where bol's output has one,
  isn't a value the transformation lost, so it's named in the supplier's
  Message check and never reaches Copy for Transus (the Line comparison
  still shows "— → X", but not as a Difference). The supplier stating one
  and bol's output having none is still a Transformation difference; for
  order numbers that's one grouped "No order number in bol's output"
  finding instead of one per item, next to bol's own Message check. The
  synthetic fixtures model the pattern; no real pair with only the
  supplier lacking `RFF+ON` has been seen yet.
- **`PRI` with a unit price basis**: `PRI+INV:3544.72:::100:PCE` is a
  price for 100 pieces (C509 element 5284), seen in a real food-sector
  invoice. ECHO read it as a price per piece, so quantity x price came out
  100 times the line amount and a false arithmetic note followed. Prices
  are now divided by the basis (`priBasis`) in the invoice and the
  ORDRSP/DESADV parsers. UBL's `cac:Price/cbc:BaseQuantity` is read the
  same way in the UBL invoice parser (built from a synthetic case; no real
  message has used it yet). Other XML dialects: not handled.
- **Quantity in kilograms (`QTY+12:100:KGM`)**: a real ORDRSP answered an
  order in pieces with a quantity in KGM. ECHO converts nothing; it notes
  the unit (`checkQuantityUnit`, Message check, both modes, `info` level).
  Pieces in any usual code (PCE, EA, C62, NAR, …) or no unit are silent.
- **Same LIN number twice / BGM without a number**: Message checks in both
  modes (`checkDuplicateLineNo`, `checkEmptyDocNumber`), EDIFACT only. A
  DESADV that restarts numbering per CPS isn't flagged, and an empty BGM
  next to an `RFF+BM` packing reference is a known shape and stays quiet.
- **Packing reference from `RFF+DQ`/`RFF+AAS` only**: the Header fields
  table read the packing reference from `RFF+BM` alone and showed "—" for
  a supplier that only sends a despatch note reference. It falls back to
  that reference now and labels the source (`RFF+DQ`/`RFF+AAS`), like the
  Packing reference stat already did.
- **A `CPS` group nested under a pallet `CPS` (`CPS+<own>+<parent>'`) can
  legitimately carry its own SSCC** — a real, confirmed two-level GS1
  packing hierarchy (e.g. cartons each with their own SSCC, packed onto
  one pallet SSCC), not a mistake, and distinct from the existing fold-up
  case just above `parseFactsEdifact`'s pallet parsing (that one only
  merges a nested `CPS` group that has *no* SSCC of its own up into its
  nearest SSCC-bearing ancestor). Left flat and unmarked, though,
  `palletOverviewHtml` listed every SSCC-bearing `CPS` — true top-level
  pallets and nested children alike — as an equal, independent "pallet",
  with nothing distinguishing the two. On a real 268-entry message this
  read as "an SSCC generated per unit instead of per pallet" even though
  the structure itself was plausibly fine — CLAUDE.md rule 2/6/7 (never
  claim valid/invalid, verify before agreeing, neutral framing) meant the
  fix couldn't just confirm or deny that impression; it had to stop the
  rendering from erasing the hierarchy that would let a reader judge it
  themselves. Each nested-child entry now shows "↳ nested under `<parent
  SSCC>`"; each parent with nested children shows "+N nested units with
  own SSCC"; and the section intro states the true top-level-vs-nested
  split (e.g. "30 entries here — 28 top-level pallets, 2 nested units...,
  not 30 independent pallets") so the real pallet count is visible without
  opening a single entry. Same fix also closed a separate, plainer gap:
  Quick check's pallet/SSCC overview had no collapsing at all above ~20
  entries (only Compare's separate panel did) — past the same threshold,
  it now defaults to "Only show flagged" (self-contained toggle per
  `docs/ui-conventions.md`'s "large lists collapse... with a way to still
  see everything" rule), independent of Compare's own existing toggle so
  the two never both appear at once.
- **A pallet `CPS` group that wraps nested package `CPS` groups instead of
  carrying items directly can itself lack an SSCC, even though every
  package nested inside it has its own.** Confirmed as a real, distinct
  concern (not just a rendering question): bol's own system only ever
  reads the SSCC stated at pallet level — never one on a package nested
  underneath — so a pallet like this has no usable SSCC from bol's side at
  all, regardless of how many nested SSCCs it contains. This was
  completely invisible before: `checkPalletStructure`'s existing "No SSCC
  found" check only ever looked at a `CPS` group with items *directly* on
  it (`p.items.length>0`), and a wrapper with zero items of its own (all
  its cargo living one level down, under nested packages) doesn't just
  pass that check — it's filtered out of `facts.pallets`' visible set
  before the check even runs, and out of the pallet/SSCC overview table
  too, so nothing about it showed up anywhere. Now flagged as a distinct
  "No SSCC at pallet level" finding, worded specifically to say a nested
  package's SSCC doesn't substitute. Getting this right required telling
  a genuine pallet wrapper apart from a bare shipment-root `CPS` segment
  (e.g. a `CPS+1'` with no `PAC`/`GIN` at all, just there to group several
  independent pallets under one shipment) — the root should never itself
  be flagged just because real pallets happen to be nested under it. The
  fix: `parseFactsEdifact` now also tracks whether a `CPS` group ever saw
  its own `PAC` segment (`hasPac`) — a bare grouping root never does — and
  the new check only fires on a `CPS` that (a) declared itself a real
  packaging unit via `PAC`, (b) has genuine cargo somewhere beneath it,
  (c) has at least one directly-nested child carrying its own SSCC, and
  (d) isn't itself nested under a further SSCC-bearing ancestor. Message
  check, both Quick check and per-side in Compare (parity rule) — never
  sent to Transus, since this is about how the supplier's own message is
  built, not a mapping question.
- **The VAT number (`RFF+VA` / UBL `PartyTaxScheme/CompanyID`) was parsed
  correctly but only ever shown in the "Show invoice overview" detail
  panel, never in the top-level "Invoice details" side-by-side table**
  where GLNs already are — real, stated workflow need: checking the VAT
  number is part of the normal invoice-verification routine, not an
  occasional detail lookup. Now a row per party (`Supplier (VAT)`,
  `Buyer (VAT)`, etc.), shown only when at least one side has one,
  clickable like the GLN rows already were.
- **Interchange sender (`UNB`) other than the supplier** (`NAD+SU`): ECHO
  didn't read `UNB` at all. The sender id and qualifier (element 2) and the
  recipient (element 3) are now kept as `unb` on the facts and invoice
  objects; a multi-`UNH` interchange gives its `UNB` to every split message
  (`interchangeUnb`), and `parseInvoicEdifact` to every invoice in it. The
  Header fields table and Quick check show it as "Sent by (UNB)".
  `checkUnbSender` notes, at info level (Message check), a 13-digit UNB
  sender that differs from a 13-digit `NAD+SU` GLN: often a service
  provider or parent company sending on the supplier's behalf, worth
  knowing when a message seems to arrive "from someone else". An ORDERS is
  sent by the buyer, so there it is compared with `NAD+BY`. A sender that
  is another party named in the message (bol as `NAD+BY` on its own
  outbound message) never counts. Quick check, and only the supplier side
  in Compare: in the fixtures bol's output repeats the supplier's UNB
  sender, but that UNB is written by the transformation and says nothing
  about who sent the supplier's file. Not an Invoice details row in INVOIC
  Compare, since bol's UBL has no UNB (it would be a one-sided row on every
  invoice).
- **Consignment PAC count vs pallet SSCCs** (DESADV): a parentless `CPS`
  without its own SSCC, with a `PAC` and pallets under it (`CPS+1'PAC+3++201'`)
  states how many packages the shipment has. `checkConsignmentPalletCount`
  compares that with the distinct SSCCs on the `CPS` groups directly under
  it (nested units with their own SSCC are not pallets, `palletIsNested`;
  several groups sharing an SSCC are one pallet). Info, Message check, per
  side in Compare and in Quick check. Generous: only when every pallet group
  directly under the consignment has an SSCC (the "No SSCC" findings cover
  the rest), and silent when any PAC quantity there, or their sum, equals the
  pallet SSCCs, all SSCCs in the message (a PAC counting every package), or
  the number of pallet groups. EDIFACT only (the PAC quantity and package
  type are now kept per CPS as `pacs`).
- **No expected delivery date** (DESADV): `DTM+132` is bol's documented
  expected-delivery qualifier and bol's output carries it. A message with no
  `DTM+132` and no other delivery date (header or line: `17`, `2`, which ECHO
  already reads as the expected delivery, or `35`/`63`/`64`/`69`/`76`) gets an
  info Message check (`checkNoExpectedDelivery`), per side in Compare and in
  Quick check. EDIFACT only. Most synthetic fixtures are minimal and carry no
  date, so they show this note; the real cases documented here (Supplier
  Alfa's `RequestedDeliveryDate`, Supplier Hotel's `HDR` arrival date) each
  carried one, so it isn't expected to fire on a normal message.
- **Credit note without a reference to the original invoice**: EDIFACT
  `BGM+381` or bol's UBL `InvoiceTypeCode` 2 with no `RFF+IV` (`OI`/`ACW`
  accepted too) or UBL `BillingReference` (header or line). Info, Message
  check (`creditNoteWithoutInvoiceRef`), in Quick check and in Compare. In
  Compare bol's side is only named together with the supplier's ("passed on
  unchanged"). The other XML dialects have no explicit credit-note flag and
  aren't checked.
- **The supplier's `RFF+IV` not reaching bol's UBL** (real Supplier Kilo
  credit notes for returns): the supplier moved its return reference from
  `RFF+CO` to `RFF+IV` on request, the test credit notes (sent as
  attachments, so only the supplier's file was checked) looked fine, but in
  production bol's UBL carried no `BillingReference` at all and the line
  `DocumentReference` only held the `RFF+DQ` packing slip. A returns team
  ended up re-entering the reference by hand for months. Earlier this was
  only the "Original invoice" row (One side only); it is now a warn
  Transformation difference in Compare (`checkInvoiceRefDropped`, key
  `invoice-ref-dropped`), only when bol's side is UBL and has no
  `BillingReference` anywhere. Lesson: a test file sent outside the EDI
  route proves the supplier's mapping, not what reaches bol.
- **Credit notes**: the supplier's EDIFACT BGM function code (381/384)
  and bol's UBL `InvoiceTypeCode` both say which document it is. bol uses
  **`1` = invoice, `2` = credit note**, checked on three real bol UBL files:
  a Supplier Alfa invoice (`1`), a Supplier Juliett credit note (`2`, supplier `BGM+381`) and
  a Supplier India credit note (`2`, supplier `BGM+381`). An earlier note here
  said bol's `InvoiceTypeCode` "looks constant regardless of document type";
  that was wrong. ECHO only knew the standard UBL codes `381`/`83`, so the
  Supplier India credit read as an invoice and Compare showed "Document type
  differs — Credit note vs Invoice". `parseInvoicBolXml` now reads `2` as a
  credit note too (`381`/`83` kept).
- **The sign of the amounts doesn't say whether it's a credit note.** The
  Supplier Juliett credit note had negative quantities and amounts in bol's UBL; the
  Supplier India one had positive amounts, the same as the supplier sent.
  Suppliers usually send credits as positive amounts with `BGM+381`. So
  once both sides say credit note, quantities and amounts are compared by
  absolute value, and positive amounts on a credit note are not a
  difference in themselves. Whether positive amounts on a credit note are
  worth a finding of their own is an open question, deliberately not
  flagged. Bol's negative-totals signal is still used as a fallback for
  the document type, but only once the supplier's BGM has already said
  "credit note," never as the sole trigger — otherwise a normal invoice
  with one negative/return line would be misread as a credit note.

## Transus validation report (PDF)

Made by Microsoft Reporting Services. Each page's content is one
Flate-compressed stream; text is plain WinAnsi strings drawn with `Tj`,
every field in its own clipped cell (`q x y w h re W n … Q`), and a long
value wraps over several `Tj` lines in one cell. Labels ("Error number:",
"Error message:", "Error details:", "Status:") sit in a left cell, their
value in a cell to the right at the same height, so ECHO pairs them by
height and reads errors top to bottom. The header values come last in the
stream, after the errors, so stream order alone would mix them in. The
report's "Message ID" read 0 in the one real example; the details name the
record and the line number in the supplier's file. Transus writes "8, 12,
13 of 14 digits" (Dutch "of"); shown as it came.
