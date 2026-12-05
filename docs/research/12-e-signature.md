# 12 — Engineer approval with an electronic signature

Status: built in the prototype (`web/src/lib/approvals/`, `/workflows/approvals`). Not legal advice. Read the primary sources before relying on any of this.

## Why

The dispatch run proposes delegations (job → crew → dates). Nothing in it is authorised until the responsible engineer signs it off. Safety actions (closures, load postings, special inspections, critical-finding notifications) need an engineer's signature as well. The app records that sign-off as an electronic signature on a fixed snapshot of what was approved.

## What makes an electronic signature valid in the US

**ESIGN Act (15 U.S.C. §7001 ff.).** A signature, contract or record in interstate commerce "may not be denied legal effect, validity, or enforceability solely because it is in electronic form" (§7001(a)). An electronic signature is an electronic sound, symbol or process attached to or logically associated with a record and executed or adopted by a person with the intent to sign it (§7006(5)). Consumer disclosures and affirmative consent apply only when a law requires written notice to a consumer (§7001(c)). Electronic retention satisfies a records law if the record accurately reflects the information and stays accessible and reproducible for the required period (§7001(d)).

**UETA, adopted in Massachusetts as M.G.L. c. 110G.**
- §5: the Act applies only where the parties agree to conduct the transaction electronically, judged from context. Inside an agency this is usually a policy decision, but asking for an explicit tick is the safe pattern.
- §7: a record or signature may not be denied effect only because it is electronic; an electronic signature satisfies a law that requires a signature.
- §9: a signature is attributable to a person if it was that person's act, which can be shown "in any manner", including by the efficacy of a security procedure.
- §12: retention is met by an electronic record that accurately reflects the information and stays accessible for later reference.

**Elements the app has to show, and how it does:**

| Element | Prototype |
|---|---|
| Intent to sign | Exact attestation text shown in the dialog and stored with the record (`intent_text`); a drawn or typed signature is a deliberate act. |
| Consent to do business electronically | Required checkbox; stored as `consent_given`. The API refuses a record without it. |
| Association with the record | `subject_hash` = SHA-256 of a canonical JSON snapshot of exactly what was approved (job, bridge, crew, dates, closure, run parameters and seed, run id, sources), recomputed on the server from ids. |
| Integrity and retention | Separate append-only SQLite file; no UPDATE/DELETE in code; each row carries `prev_hash` and `record_hash` so an edited or removed row breaks the chain (`/api/approvals/verify`). CSV export. |
| Attribution (UETA §9) | **Not provided.** There is no login, so the signer's name, title and PE number are self-asserted. |

## Massachusetts PE rules (250 CMR)

250 CMR 5.03 covers the professional seal: Board-approved design with "Commonwealth of Massachusetts", the registrant's name, number and "Professional Engineer". A sealed, dated document must carry either a handwritten signature beside the seal or an encrypted digital signature that complies with the regulation, and a registrant may not let anyone else use their seal or encryption key. MassDOT's electronic title-sheet directive asks for an electronic MA PE stamp plus a digital signature with an authentication process uniquely tied to the document.

The prototype does **not** produce a PE seal or a cryptographic (PKI) digital signature. It records a PE licence number as text. Approving a delegated maintenance job is an agency authorisation, not sealing an engineering instrument of service, so a seal is usually not needed for it; a sealed design or load rating would need a real PKI signature.

## Who signs what at FHWA / MassDOT

- 23 CFR 650.313 (NBIS, 2022 rule): states must keep documented procedures for critical findings and QC/QA, and document the qualifications of the Program Manager, Team Leader and Load Rater.
- MassDOT Bridge Inspection Handbook, ch. 5: the District Bridge Inspection Engineer (DBIE) is the QC engineer who reviews inspection reports; the DBIE or ADBIE signs every report they review.
- MassDOT Engineering Directive E-25-006 (critical findings): the Team Leader notifies the DBIE; after verification the DBIE notifies the District Bridge Engineer (DBE), the State Bridge Engineer and the FHWA Division; the report records the date and time of notification and the actions taken.
- So in the app: crew delegations, closures, postings and the quarter plan are signed by the District Bridge Engineer (or the engineer named on the workflow step); critical-finding and special-inspection steps carry "Engineer signature required".

## Audit-trail practice (ideas from 21 CFR Part 11)

Part 11 is FDA's rule, not a bridge rule, but it is the clearest checklist for signed electronic records:
- §11.10(e): secure, computer-generated, time-stamped audit trail; changes must not obscure earlier entries. → append-only table, server time, revocation as a new row.
- §11.50: the signed record shows the printed name, date and time, and the meaning of the signature (approval, rejection). → badge and popover show name, date, decision; the print view has a signature block.
- §11.70: signatures are linked to their records so they cannot be cut, copied or moved to another record. → the signature is inside the hashed row along with `subject_hash`.
- §11.100/§11.200: each signature is unique to one person and non-biometric signatures use two identification components (ID and password). → not met: no accounts.

## What this prototype cannot provide

- Identity: no login, so anyone at the browser can sign as anyone. Attribution under UETA §9 would need SSO (e.g. MassDOT Entra ID) plus a re-authentication step at signing.
- Non-repudiation: the hash chain detects edits but anyone with file access could rebuild the whole chain. A real system would anchor the chain head externally (timestamp authority, write-once storage) or sign rows with a per-user key.
- PE seal and PKI digital signatures per 250 CMR 5.03.
- Retention schedule and records-officer custody under the Massachusetts Statewide Records Retention Schedule.

## Sources

- 15 U.S.C. §7001 and §7006 (ESIGN): https://www.law.cornell.edu/uscode/text/15/7001 · https://www.law.cornell.edu/uscode/text/15/7006
- M.G.L. c. 110G (UETA): https://malegislature.gov/Laws/GeneralLaws/PartII/TitleI/Chapter110G
- 250 CMR 5.00 Professional practice: https://www.mass.gov/regulations/250-CMR-500-professional-practice · 5.03 text: https://regulations.justia.com/states/massachusetts/250-cmr/title-250-cmr-5-00/section-5-03
- MassDOT, Electronic submission and approval of title sheets: https://www.mass.gov/doc/electronic-submission-and-approval-of-title-sheets/download
- 23 CFR 650.313: https://www.ecfr.gov/current/title-23/chapter-I/subchapter-G/part-650/subpart-C/section-650.313
- MassDOT BIH ch. 5 (report review): https://www.mass.gov/files/documents/2018/05/14/bih-chapter5.pdf
- MassDOT E-25-006 critical finding procedures: https://www.mass.gov/doc/e-25-006-massdot-critical-finding-procedures-to-comply-with-fhwa-nbis-regulation-requirements/download
- 21 CFR Part 11: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11
