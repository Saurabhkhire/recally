# Recallly

A private memory for the people, companies and events you want to remember. Write down who they are, then find them again by browsing, searching or asking.

It is a static website with no server and no account. What you save stays in your browser, on your device.

## Put it online

You don't need GitHub.

**Drag and drop:** run `npm run build`, then drop the `dist` folder on [vercel.com/drop](https://vercel.com/drop) or [app.netlify.com/drop](https://app.netlify.com/drop). To update, build again and drop the new `dist` on the same project, so the address stays the same.

**One command:** `npx vercel --prod` here.

**GitHub, for automatic updates:** push this folder to a repository, choose "Add New Project" on vercel.com and pick it. Vercel recognises Vite, so the default settings are right.

**Anywhere else** (Netlify, Cloudflare Pages, GitHub Pages, any web host): the build command is `npm run build` and the folder to publish is `dist`. It works in a subfolder and needs no redirect rules. Use HTTPS, which these hosts give you; offline use needs it.

Anyone can open the address, but they get their own empty Recallly. They can't see your entries.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer, only to build or develop.

```
npm install
npm run dev
```

## What you can do

- **Add** a person, company or event. Only the name is required. Take photos and selfies with the camera, or pick them from your gallery. "+ Add" next to any set of choices makes a new one on the spot. "Add more information" puts an extra detail on that one entry.
- **Where you met** links to the event when you have saved one with that name, and the event lists everyone you met there.
- **Home** shows how many people you have in each group. Tap a group to see who is in it.
- **Ask** answers questions such as "investors at pre-seed", "who did I meet at Demo Day", "people without email", "top 3 companies by money raised" or "events next week". It also makes changes, which you approve first.
- **Customize** adds, renames, reorders and deletes fields, and creates new types next to Person, Company and Event.

## Keep your data safe

- **Backups go to your Downloads folder by default**, once a day if something changed. Allow downloads if the browser asks. On iPhone and iPad, tap "Save today's backup" on Home instead. Move or delete old files yourself.
- **Better, in Chrome or Edge on a computer:** Settings → Choose a folder. Every change is then saved within moments. Pick one that OneDrive, Google Drive or iCloud syncs. Recallly keeps one file per day there, for the last 14 days you used it.
- Clearing the site's data in your browser erases everything in it. Backup files stay.
- A backup is a ZIP file with your entries and photos. It isn't encrypted.
- **On iPhone and iPad, add it to your Home Screen** and use it from there. Safari may erase a website's data after about a week without a visit. The Home Screen app keeps its own data, separate from Safari's.
- **Keep the same address.** Data belongs to the exact web address. If you move to a new domain, save a backup first and open it on the new one.

## Use it on your phone and computer

Each device has its own copy, and they don't sync by themselves. Save a backup on one and open it on the other with **Merge**: new entries are added, and the latest edit wins. Deletions don't carry over.

## Choose who answers

**Offline** is the default and needs nothing. It matches words, not meaning, and understands a fixed set of commands:

- `add investor Maya Chen, partner at Acme, met at Demo Day, maya@acme.com`
- `add event Demo Day, 2027-01-12 18:00, venue: Harbour Hall`
- `change Maya's email to new@acme.com`
- `tag Maya as Founder`
- `add a note to Maya: owes me a coffee`
- `delete Maya Chen`

**Claude, OpenAI or Gemini** understand any wording. Add an API key for one or more in Settings and switch between them in Ask. Your question, recent chat and the entries they look up are sent to that service; they can look up any entry, but not images. Keys are kept unencrypted in your browser, and the services bill you for use. Claude Opus 5.6 requires 30-day data retention at Anthropic. If a service can't be reached, you get the offline answer instead.

**Ollama** runs a model on the same computer as the browser. Set `OLLAMA_ORIGINS` to your site's address and restart Ollama so that it accepts the site.

## For developers and AI agents

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
# recally
