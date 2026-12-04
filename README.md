# Tassi Delivery for Shopify

A Shopify app that ships a shop's orders with [Tassi](https://tassi.pro). It shows live Tassi rates at checkout,
creates and confirms the Tassi shipment when an order is paid, and syncs tracking, labels and cancellations back to Shopify.

The merchant UI is English, with a French translation (see `app/i18n/`) picked from Shopify's `locale` parameter.

## Requirements

- Node.js 22.12+ and pnpm (`corepack enable`)
- PostgreSQL (`docker compose up -d` starts one on `localhost:5433`)
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli) and a Shopify Partner development store
- A Tassi account with a secret API key (`tassi_sec_…`) and a pickup point that has GPS coordinates

## Local setup

```bash
pnpm install
cp .env.example .env     # then fill in the variables below
docker compose up -d
pnpm prisma migrate deploy
pnpm dev                 # Shopify CLI: tunnel, env vars, install on the dev store
```

Press **P** in the terminal to open the app, then fill in the **Settings** page. After each dev server restart, open
the app once so the new tunnel URL is registered with Shopify and Tassi.

| Variable               | Description                                                                |
| ---------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`         | PostgreSQL connection string                                               |
| `TASSI_ENCRYPTION_KEY` | 32 bytes in base64 (`openssl rand -base64 32`). Never change it once used. |
| `SHOPIFY_API_KEY`      | Provided by Shopify CLI in development, required in production             |
| `SHOPIFY_API_SECRET`   | Same as above                                                              |
| `SHOPIFY_APP_URL`      | Public HTTPS URL of the app, same as above                                 |

[`.env.example`](.env.example) lists every variable, including the optional ones.

## Commands

| Command                   | Purpose                                                       |
| ------------------------- | ------------------------------------------------------------- |
| `pnpm dev`                | Run the app with Shopify CLI                                  |
| `pnpm test`               | Unit tests (Vitest, no network)                               |
| `pnpm test:integration`   | Tests against the Tassi sandbox (`TASSI_API_KEY=tassi_sec_…`) |
| `pnpm typecheck`          | Generate route types and run TypeScript                       |
| `pnpm lint`               | ESLint                                                        |
| `pnpm format`             | Prettier                                                      |
| `pnpm build`              | Production build                                              |
| `pnpm prisma migrate dev` | Create a migration after a schema change                      |
| `pnpm deploy`             | Publish the app configuration (`shopify.app.toml`)            |

## Deploy

The [`Dockerfile`](Dockerfile) builds a production image that applies pending Prisma migrations, then serves the app on
port 3000.

```bash
docker build -t tassi-delivery .
docker run -p 3000:3000 --env-file .env.production tassi-delivery
```

Set every variable from `.env.example`, with `NODE_ENV=production` and `SHOPIFY_APP_URL` pointing to the public HTTPS
URL. Then update `application_url` and `redirect_urls` in `shopify.app.toml` and run `pnpm deploy`.

## License

[MIT](LICENSE)
