# Australian family law workflows

Open BPMN Studio and choose New diagram, then a workflow under Family law workflows. Each selection creates a separate editable copy in My diagrams. The nine `.bpmn` files in this directory can also be imported into BPMN Studio or another BPMN 2.0 editor.

| File     | Process                                   |
| -------- | ----------------------------------------- |
| B00.bpmn | Matter overview                           |
| B01.bpmn | Enquiry, engagement and instructions      |
| B02.bpmn | Pre-action work and dispute resolution    |
| B03.bpmn | Prepare, approve and execute documents    |
| B04.bpmn | Lodge documents and confirm filing        |
| B05.bpmn | Serve documents and establish proof       |
| B06.bpmn | Obtain disclosure and evidence            |
| B07.bpmn | Court proceedings, resolution and hearing |
| B08.bpmn | Settlement, implementation and closure    |

These are business process drafts for solicitor review. They describe the firm's work on Australian FCFCOA parenting/property matters. They do not prescribe a fixed hearing sequence or calculate court deadlines. Court orders, the applicable rules and the matter's circumstances determine the required steps. They contain no client records or task-tracking reminders.

The workflows preserve the 136 activities/events/gateways and 159 sequence flows from the business process model developed in the accompanying design work. Responsibilities are represented by Solicitor and Legal support swimlanes. Filing branches include pending, rejected/correction requested and accepted/filed outcomes. Document, service, disclosure and court-event review loops remain sequence flows, so the editor can arrange them automatically.

Call activities refer to another workflow using a `familylaw:Bxx` identifier. Their documentation identifies the related template. Open that template through New diagram; these references do not launch another diagram or execute a process. Each file is independently editable and importable. The app regenerates geometry on import and after edits.

The `familylaw` prefix is declared against the document's target namespace and survives editing and export. Pull requests validate every example against the bundled OMG BPMN schemas as well as running the domain, build and browser checks. For a local schema check, install `scripts/schema-requirements.txt` in a Python environment and run `python scripts/validate-bpmn-examples.py`.

`src/domain/family-law-data.json` contains the process definitions; `src/domain/family-law.js` builds standard BPMN XML. The family-law tests compare each node, role, flow endpoint and outcome label with that source, run automatic layout and validation, and reimport the result. To regenerate the files, run the family-law test with the environment variable `EXPORT_FAMILY_LAW=1`.
