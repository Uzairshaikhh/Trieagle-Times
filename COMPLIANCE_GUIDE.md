# Compliance guide

> Compliance checks are an aid; the publisher/editor remains legally responsible. Verify the current rules on the Press Registrar General (prgi.gov.in) and with a legal advisor.

## Principles
* Legal requirements outrank visual design.
* Obligations are kept in separate categories: **statutory**, **government rule/advisory**, **Press Council norm**, **advertising standard**, **data protection**, **publisher design spec**, **printer requirement**, **editorial recommendation**.
* Templates are original, publisher-designed work. They are **not** government-approved or government-supplied. No layout, page count, margin, colour or trim size is described as government-mandated.
* Automated checks flag material for human review and never make legal determinations.

## Reference sources
PRGI https://prgi.gov.in/ · MIB https://mib.gov.in/ · Press Council of India https://presscouncil.nic.in/ · ASCI https://www.ascionline.in/ · MeitY (DPDP) https://www.meity.gov.in/

Frameworks to review: Press and Registration of Periodicals Act 2023 and Rules 2024; PRGI notifications and advisories; PCI Norms of Journalistic Conduct; ASCI Code; Digital Personal Data Protection Act 2023 and Rules.

## Seeded rule framework (20 rules, all `PENDING_LEGAL_REVIEW`)
Imprint present · imprint particulars complete · registration verified · registration authority wording · masthead on front page · protected zones intact · ads distinguishable · sponsored content labelled · seven editorial-risk flags (sexual-offence victim identity, juvenile identity, communal/hate content, defamation/unverified allegations, sub judice, privacy, misleading headline) · corrections visible · applicant consent recorded · bleed · image resolution · no overset text.

## Items requiring publisher/legal action
1. **Registration details** (`MHBIL/26/A8510`) are publisher-provided and stored as *unverified*. An authorised user must confirm them against the certificate.
2. The supplied masthead names the "Registrar of Newspapers for India (RNI)". Under the PRP Act 2023 the authority is the Press Registrar General of India (PRGI). Have counsel confirm the correct statement.
3. Supply the **imprint wording** (`imprint_template`) and particulars, confirmed against current PRGI guidance. The platform deliberately does not hardcode statutory wording.
4. Hindi section and category labels are draft translations awaiting sign-off.
