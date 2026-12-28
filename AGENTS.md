# Working on Recallly

Read `docs/ARCHITECTURE.md` first: it covers the data model, search, backups and security.

- `npm run dev` starts the app. `npm test` runs the tests. `npm run build` writes the site to `dist/`.
- There is no backend. Don't add a server, API routes, accounts or a hosted database unless the owner asks.
- `src/core/` must stay free of React and the DOM, so that tests can run it in Node.
- Types and fields are data, not code. Never hard-code a type or field id outside `src/core/defaults.js`.
- AI stays optional. Every feature must work with the provider set to `off`.
- The page may only contact the AI service the owner chose. The security policy in `vite.config.js` enforces this.
- People have real data in versions 1 and 2 of the database. Changing its shape needs a version bump and an upgrade step in `openStore`, and backups of versions 1 and 2 must still open.
- `recallly-*.zip` and `recallly-*.json` files are private backups. Don't read or commit them.
- The assistant changes data only through `src/core/tools.js`, and only after `confirm`. Don't add a way around it.
- Model names and API formats change often. Check the service's current documentation before editing `src/core/ai.js`.
- Update `docs/ARCHITECTURE.md` when you change the schema, the backup format or the security policy.
