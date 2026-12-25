# Changes

## Version 2.1 — colours and a second check (December 2026)

- Light and dark colours, with a button in the top bar and on the login page. The choice is remembered
- The dark colours are clearer: page, cards and menu are easier to tell apart
- The top bar is red in production and green in a sandbox, not only the label
- Each group of tools has its own colour in the menu, and the dashboard shows all tools in four panels
- "Use last choice" brings back the objects you chose on an earlier page
- The browser tab shows the progress of a job, and a tick when it is finished
- Field usage also finds fields that are used in formulas and dependent picklists of the same object
- Fields and Metadata: columns you did not ask for are left out, and "Unknown" is written when Salesforce did not give the answer
- A clear page for wrong addresses. When one tool breaks, the menu and the other tools still work
- Two more security headers

## Version 2 — all other fixes, new design, six new tools (December 2026)

**Correct results**
- SOQL: all columns are kept, also when the first record has an empty parent. Every query that Salesforce accepts works
- SOQL: export as Excel or CSV always has all rows. Bangla opens correctly in Excel
- Two reports with the same name no longer overwrite each other. CSV is real CSV. Reports that were cut at 2,000 rows are named
- Long file names keep their ending
- Descriptions and Track History are read from the right place
- Custom objects work everywhere: layouts, triggers, workflow rules, field usage
- Apex triggers are switched with a real deployment (the old way does not work at Salesforce)
- Workflow rules show their real state, with a note to move them to flows
- Field usage checks more places and never says "not used"
- Large orgs: every list is read to the end

**Large jobs**
- Jobs run in the browser in small steps, so Vercel's limits for time and size are gone
- Short problems are tried again; the login is renewed by itself
- Restore shows a preview first: missing fields, required fields, records that are still there, links that do not exist here
- Record types and users are found by name in another org
- SF Switch shows the list of changes first, and the last change can be undone

**New tools**
- Permissions, Automation List, Org Health, Setup Changes, package.xml Maker, Compare Orgs
- Fields and Metadata: data sensitivity, compliance, data owner, index, and page setup

**Design**
- New design for every page, made for phone, tablet and computer
- Menu in groups, red or green org label on every page, clear messages for loading, empty and error
- Labels for screen readers, everything works with the keyboard

**For developers**
- `npm test` runs automatic tests with a small pretend Salesforce
- New README

## Batch 1 — safety, phone login, easier reading (December 2026)

**Restore and SF Switch**
- Cancel and Stop end the work on the server, not only on the screen
- A confirm box shows the org and what will happen; in production you type a word
- Work is refused when another tab has switched to a different org
- Parent links inside one object, and between objects that point at each other, are kept
- Results are counted by record, with the first error for each object
- A trigger is reported as changed only after Salesforce shows the new status

**Login and downloads**
- `SESSION_SECRET` is required in production; the example values are refused
- Only real Salesforce addresses are accepted, and each login attempt is checked with `state`
- Disconnect also cancels the token at Salesforce
- A finished file can be downloaded only by the login that made it
- All known package warnings are fixed; the unused `xlsx` package is removed

**Reports**
- Exporting one report that is inside a folder no longer gives an empty file

**Reading and layout**
- New font (Inter), larger text and lighter greys on every page
- The setup guide is rewritten in short, plain steps
- The login page and Backup & Restore work on a phone
