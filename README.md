# Campus Loop

**Campus Loop** is a responsive campus waste guide built by **Ansari Sajid**. It runs as a static site on Vercel’s global CDN, with live API routes backed by managed Prisma Postgres.

- Live website: https://campus-loop-azure.vercel.app/
- Portfolio: https://ansarisajid.netlify.app/
- Instagram: https://www.instagram.com/ansari17s/
- LinkedIn: https://www.linkedin.com/in/ansarisajid/
- GitHub: https://github.com/Ansari17sdev

## What the site does

- Loads sorting guides, collection point cards, and activity metrics from Postgres.
- Shows the bundled 54-item guide immediately, then refreshes it from Postgres. Searches return locally without waiting on the server; item IDs are sent asynchronously for aggregate analytics. Raw search phrases are not stored.
- Organizes the guide into 11 product categories and the four disposal streams, with category counts and responsive filters.
- Saves suggestions and rule reports in Postgres and returns a receipt ID.
- Validates report length and type, applies a five-submission-per-hour limit per anonymous browser ID, and ignores bot submissions through a hidden honeypot field.
- Displays the actual API/database service state in the interface and provides a retry action if the service is unavailable.
- Keeps the guide, categories, and item search usable from the bundled catalog when the API or database is unavailable. In this mode, searches stay in the browser and suggestions are saved only in that browser; they are not presented as submitted to campus reviewers.

## Architecture and performance

- Responsive HTML, CSS, and JavaScript are served from Vercel’s global CDN.
- The API runs as a Vercel Node.js Function in Singapore (`sin1`), close to the database region.
- Postgres access uses the standard `pg` client and reads `DATABASE_URL_POOLED` first, so function instances share Prisma’s managed connection pool under concurrent traffic.
- Static files are served from Vercel's CDN. The local catalog makes the main browsing and sorting flow independent of database round-trip time; the API records only the matched item ID after the answer is already shown.
- SQL values are sent as parameters. The function reuses its database pool within a warm instance and initializes its schema and starter rows idempotently.
- The database starts on Prisma Postgres’s free plan. Its current included allowance is 200,000 operations/month and 2 GB storage; monitor usage before sharing broadly, and upgrade only if your real traffic requires it.

## Database notes

The production domain is `campus-loop-azure.vercel.app`. Connect the correct Vercel project to Prisma Postgres and set its pooled connection string as `DATABASE_URL_POOLED` (or the matching prefixed integration variable). Vercel supplies credentials through environment variables; never commit those values or add them to this repository.

The first successful API request creates the tables and inserts the starter guide and collection types. Existing sorting rows are migrated with a category field. If the server/database cannot be reached, the frontend loads the same bundled catalog locally. The general sorting rules are starter guidance, not campus-verified policy. Collection point locations say when they still need configuration. Verify the rules and locations with campus facilities before relying on them locally.

Feedback is stored for campus review. It can include the submitter’s message, so the form asks people not to include personal details. Search phrases and IP addresses are not stored by the application.

To review reports in Prisma Postgres:

```sql
SELECT id, type, item_id, item_name, message, status, created_at
FROM feedback_submissions
ORDER BY created_at DESC;
```

## API routes

- `GET /api/health` — database connection status.
- `GET /api/bootstrap` — database-backed catalog, collection points, and activity metrics.
- `POST /api/lookup` — resolve a query and store the matched item ID or unmatched count.
- `POST /api/feedback` — validate and save a suggestion or rule report; returns a receipt.

## Local development

Install dependencies with `npm install`. For local Vercel functions, connect the project with the Vercel CLI and pull environment values into a local, untracked environment file. Use the pooled connection URL for application requests. Run `vercel dev` to serve the frontend and API together. Do not commit environment files or credentials.

## Portfolio wording

> Built and deployed Campus Loop, a responsive waste-sorting guide with server-side search, pooled Postgres persistence, aggregate usage metrics, and saved feedback. Implemented Vercel Functions, SQL validation, rate limiting, responsive UI states, and a database-backed API.

Do not claim AI classification, verified campus rules, reduced contamination, or measured user adoption unless those features and outcomes are implemented and measured.
