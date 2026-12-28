# Recallly architecture

## Overview

Recallly is a static website. The host only sends files. All logic runs in the browser and all data is in that browser's IndexedDB.

```mermaid
flowchart LR
  Host[Static host, e.g. Vercel] -->|HTML, JS, CSS| App
  subgraph Browser
    App[React app] <--> Core[src/core]
    Core <--> DB[(IndexedDB)]
    SW[Service worker] -->|offline copy of the app| App
  end
  Core -.->|only if turned on| AI[Claude, OpenAI, Gemini or local Ollama]
  DB -->|automatic backup| Folder[Folder you pick, e.g. in OneDrive]
  DB <-->|backup file| Other[Your other devices]
```

| Part | Choice | Why |
|---|---|---|
| Database | IndexedDB through `idb` | Built into every browser, stores images, needs no server |
| App | React, React Router (hash routes), Vite, plain CSS | Runs from any address or subfolder without redirect rules |
| Search | Own code, in memory | No index file or download; works on any types you create |
| AI | `@anthropic-ai/sdk` for Claude; OpenAI, Gemini and Ollama over `fetch` | Optional, downloaded only when used |
| Backups | ZIP files, written by a small module of our own | Open without this app; many photos never have to fit in one string |

## Files

```
index.html, public/     page shell, icons, web app manifest
vite.config.js          build, security policy, generated service worker
src/core/               logic without React or the DOM
  defaults.js           the types and fields a new database starts with
  fields.js             field kinds, value checking, values as text, ids
  db.js                 every read and write, upgrades, backup and merge
  zip.js                reads and writes backup files
  search.js             question -> filters + words -> records
  dates.js              "next week", "in March" -> a test for days
  answer.js             plain-language answers without AI
  tools.js              what the assistant can do: search, list, read, save, delete
  commands.js           offline commands such as "add Maya, investor at Acme"
  ask.js                ties these together; service names, models and AI settings
  ai.js                 prompt, and the tool loop for each AI service
src/
  main.jsx              routes, navigation, service worker registration
  store.jsx             in-memory copy of the database, helpers over records
  ui.jsx                pictures, avatar, cards, dialog, confirm, toast
  Camera.jsx            takes photos and selfies
  backup.js             automatic backup to a folder
  image.js              shrinks photos before saving
  pages/                Home, Browse, RecordView, RecordForm, Ask, Customize, Settings
test/                   core tests, with a fake IndexedDB and mock AI servers
```

## Database

Database `recallly`, version 2. Version 2 added the Event type and the fields "Where you met" and "Event link"; `addEvents` in `db.js` brings version 1 databases and backups up to date.

```mermaid
erDiagram
  types ||--o{ records : "typeId"
  records ||--o{ images : "ids in data"
```

**types**, key `id`: a kind of thing, with its fields inside.

```js
{
  id: 'person', name: 'Person', plural: 'People',
  icon: 'user',        // a key of ICONS in src/ui.jsx
  position: 0,
  fields: [{           // in display order
    id: 'person_invests', label: 'Invests at',
    kind: 'multiselect',                 // fixed after creation
    options: ['Pre-seed', 'Seed'],       // select and multiselect
    target: null,                        // type id that link and history names point to
    showIf: { fieldId: 'person_tags', options: ['Investor'] },  // or null: always shown
    onHome: false,                       // count entries per option on Home
  }],
}
```

**records**, key `id`, index `typeId`: one person, company or other entry.

```js
{
  id: 'k3x9a27fq1', typeId: 'person',
  name: 'Priya Nair',                    // the only required value; not a field, so it can't be deleted
  data: { person_tags: ['Investor'] },   // field id -> value, empty values left out
  extras: [{ label: 'Birthday', value: '4 May' }],  // details on this entry only
  favorite: false, createdAt: '…', updatedAt: '…',  // ISO timestamps
}
```

**images**, key `id`: `{id, blob, addedAt}`. **settings**, by key: `ai` (provider, one key and model per service, Ollama address; read through `readAi`), `lastBackup`, `changedAt`, `backupFolder` (a folder handle), `downloads` (false turns off the default backup to Downloads) and `device` (a short id used in backup file names). Settings never enter a backup.

### Field kinds and stored values

| Kind | Stored as |
|---|---|
| text, longtext, phone, email, url, number, date | String |
| datetime | String, `YYYY-MM-DDTHH:MM`, local time without a zone |
| money | String exactly as typed ("$2M"). `parseAmount` reads it when comparing |
| select | String |
| multiselect | Array of strings |
| images | Array of image ids |
| link | A name. It becomes a hyperlink when an entry of the target type has the same name, ignoring case and accents |
| history | Array of `{company, role}`, linked the same way |

### Rules worth knowing

- Values are keyed by field id, so renaming a field touches no records.
- Renaming an option rewrites it in every record and in `showIf`. Removing an option leaves it on records that have it.
- Deleting a field erases its values. Deleting a field, record or type also deletes its images.
- Images added on a form that was never saved are removed at startup after a day.
- Links are matched by name when shown, not stored as ids. Renaming a company unlinks its people until they are edited.
- Every change is one transaction: it happens completely or not at all.

## How things flow

**Loading and saving.** `store.jsx` reads all types and records once and screens filter them in memory, which suits thousands of entries. Each change goes through `change()`: write to the database, reload, tell other open tabs through a `BroadcastChannel`. Images are read one by one when shown.

**Asking.**

```mermaid
flowchart TD
  Q[Question] --> S[search.js: words, choices, dates, amounts, exclusions, rankings]
  S --> P{Service chosen and key saved?}
  P -->|no| C{Reads as a command?}
  C -->|no| L[answer.js writes the answer]
  C -->|yes| T
  P -->|yes| M[Model gets the 20 best matches, last cited entries, recent chat and the tools]
  M -->|asks for a tool| T[tools.js]
  T -->|search, list, read| M
  T -->|save, delete| O{Owner approves?} -->|yes| DB[(IndexedDB)]
  M --> A[Answer citing entries]
  M -.->|service fails before answering| L
```

`search.js` reads "investors at pre-seed" by comparing word groups with the current choices, types and field labels, so new ones work at once. It also understands "without email", "founders or developers", "not investors", "next week", "top 3", "total raised", "by stage" and "latest". Words match by their beginning; names and rare words score higher. If nothing matches everything, it relaxes step by step and marks the result `loose`.

This is retrieval-augmented generation with keyword and structured retrieval, not embeddings. Offline answers match words rather than meaning: "likes boats" won't find "sailing". The models can work around that by searching again with other words, or by listing and filtering all entries with `list_entries`, which also gives them exact counts.

`ai.js` runs the same loop for every service: stream, run the tools asked for, send the results back, at most 12 times. Within a question the messages are only added to, because each service checks or relies on the reasoning blocks it sent earlier. OpenAI is called with `store: false`.

`tools.js` is the only way the assistant changes anything. It checks the whole request first, shows the owner every change through `confirm`, and writes only after a yes. `commands.js` turns a few fixed wordings into the same tool calls, so approval works the same way offline.

The model cites entries as `[[id]]`, which `Ask.jsx` turns into links. Chat history lives in the tab's `sessionStorage` and is not saved in the database.

**Backup and moving between devices.** `exportBackup` writes a ZIP: `data.json` with `{app, version: 2, exportedAt, types, records, images: [{id, type}]}`, and the pictures in `images/`. Settings are left out. `importBackup` reads and checks the whole file, including checksums, before the first write. Then it either replaces everything or merges: missing types, fields, options and entries are added, and for an entry on both sides the later `updatedAt` wins. Deletions are not recorded, so merging an old file can bring deleted entries back. Version 1 backups (JSON with base64 images) still open.

**Automatic backup.** With no folder chosen, `store.jsx` sends a backup to the browser's Downloads folder once a day if something changed, at startup or a few seconds after a change. A page can't see whether a download arrived, so `lastBackup` then means "sent". On iPhone and iPad downloads need a tap, so Home shows a button (`needsTap`).

In browsers with folder access (Chrome and Edge on computers), the owner picks a folder once. A few seconds after each change, and at startup if one was missed, `store.jsx` writes `recallly-auto-<device>-<day>.zip` there and `backup.js` removes that device's files beyond the newest 14. An empty database is never written, so clearing the browser can't overwrite a good copy. After a restart the browser may want the permission confirmed; Home then shows a button. With automatic backup turned off, Home reminds the owner every 7 days.

**Offline.** The build writes `sw.js` with a list of that build's files. The service worker stores them on install. Pages come from the network when there is one, so a new deployment shows up on the next load.

## Security

- The host never receives entries. There is no account, analytics or third-party script.
- The built page carries a Content Security Policy: it can only connect to its own address, `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com` and `localhost`.
- API keys are stored in IndexedDB, and each is sent from the browser straight to its own service. This is acceptable because each person uses their own key on their own device. Never ship a key in the code.
- Text inside entries could try to instruct a model. The prompt tells it to ignore that, no tool sends data anywhere, and every change needs the owner's approval.
- Not covered: data and key are unencrypted in the browser profile, and backups are plain ZIP files. Anyone using the unlocked device can read them.
- Data belongs to the origin. Other sites on the same origin, such as other projects under one `username.github.io`, could read it. Prefer a domain of its own.

## Common changes

- **New default field:** edit `defaults.js`. It only affects new databases; use Customize for an existing one.
- **New field kind:** `fields.js`; `Value` in `RecordView.jsx`; `FieldInput` in `RecordForm.jsx`; `KINDS` in `Customize.jsx`.
- **New AI service:** a loop and a `testAi` branch in `ai.js`, its name and models in `ask.js`, a description in `Settings.jsx`, and its address in the policy in `vite.config.js`.
- **New model:** add it to `MODELS` in `ask.js`. Owners can also type a model ID in Settings.
- **Automatic sync between devices:** needs a server or hosted database, which this design avoids on purpose.
