# SF Meta Exporter

A web app for Salesforce admins and developers. Log in to your org and export, check, back up and compare it from the browser. Built with Next.js 15 and made for Vercel. Version 2 works with Salesforce API 68.0 (Winter '27) and uses the newest version your org has.

## Tools

| Group | Tool | What it does |
|---|---|---|
| Export | **Picklists** | All picklist fields and values, active and inactive, as Excel or CSV |
| | **Fields and Metadata** | All fields of the chosen objects. If you want, also descriptions, Track History, data sensitivity, page setup and where each field is used |
| | **Reports** | Many reports at once, as Excel or CSV |
| | **Permissions** | Object and field permissions of profiles, permission sets and permission set groups |
| Data | **SOQL Runner** | Query editor with suggestions, history, and Excel or CSV export of all rows |
| | **Files** | Salesforce Files as ZIP, with filters and a list of all files |
| | **Attachments** | The older Attachments as ZIP |
| | **Backup and Restore** | Records as ZIP, and back again, with a preview first |
| Automation | **Automation List** | Flows, triggers and rules of each object, in the order they run |
| | **SF Switch** | Turn validation rules, workflow rules, flows and Apex triggers on or off, with undo |
| Org | **Org Health** | Old API versions, test coverage, several triggers on one object, old automation, limits, broken Apex |
| | **Setup Changes** | Who changed what in Setup |
| | **package.xml Maker** | Choose items and get the file for a deployment |
| | **Compare Orgs** | The differences between two orgs |

Each page has a short text "What you get, and the limits".

## Put it on Vercel

1. Push this folder to GitHub and import it in Vercel.
2. In Vercel open **Settings → Environment Variables** and add `SESSION_SECRET`: a random text of at least 32 characters. It encrypts the login cookie. The app does not work without it.
3. Optional: add `NEXT_PUBLIC_APP_URL` with the address of your site, for example `https://my-app.vercel.app`. You only need it when the login goes back to a wrong address.
4. Deploy, open the site and follow the **setup guide** on the login page. It shows how to make the External Client App in Salesforce.

You can make a random text with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Run it on your computer (optional)

Needs Node.js 22.

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # automatic tests, no Salesforce org needed
npm run lint
npm run build
```

## How it works

```
Browser                          Vercel                     Salesforce
lib/tools/*  →  lib/sf/client  →  /api/sf/* (adds token)  →  REST, Tooling, Metadata API
```

- A job runs in the **browser**, in many small steps. Each step is one short call, so large exports do not hit Vercel's limits for time and size, and Cancel works at once. The tab has to stay open until the job is finished.
- The **server** only adds the Salesforce token and passes the answer through. It stores nothing. The tokens are in an encrypted cookie that scripts in the browser cannot read.
- Every call says which org the page was opened with. When another tab has logged in to a different org, the call is refused.
- Short problems are tried again. A change is only sent again when Salesforce clearly refused it, never when the answer got lost.

| Folder | What is in it |
|---|---|
| `app/dashboard` | One page per tool, and the styles in `dashboard.css` |
| `app/api/sf` | The thin routes to Salesforce |
| `app/api/auth` | Login, renewing the login, logout |
| `components/ui` | Shared parts: object list, progress, tables |
| `hooks/useJob.js` | Runs a job and keeps its progress, files and result |
| `lib/menu.js` | The list of all tools with their texts |
| `lib/sf` | The class that talks to the org |
| `lib/tools` | The work of each tool, without any screen code |
| `lib/files` | Excel, CSV and ZIP |
| `app/globals.css` | All colours, as a dark and a light set at the top of the file |
| `tests` | Automatic tests with a small pretend Salesforce |

### Add a tool

1. Write the work in `lib/tools/my-tool.js`. It gets a `job` with `client`, `progress`, `log` and `file`.
2. Add it to `lib/menu.js`.
3. Make the page `app/dashboard/my-tool/page.js`. `app/dashboard/picklist/page.js` is a short example.

## Limits that come from Salesforce

- Reports: at most 2,000 rows per report through the API.
- Setup changes: about the last 180 days.
- "Where each field is used" is a guide. The file lists which places were checked and which were not.
- Apex triggers are changed with a deployment. In production Salesforce runs your tests first.
- You only see what your Salesforce user may see.

## License

See [LICENSE](LICENSE).
