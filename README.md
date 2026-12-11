# Tassi Delivery for Shopify

A Shopify app that ships a shop's orders with [Tassi](https://tassi.pro): live Tassi rates at checkout, automatic
shipments when an order is paid, labels, tracking and cancellations synced back to Shopify. Docs: <https://docs.tassi.pro>.
The merchant UI is English, with a French translation (`app/i18n/`).

## How it works

- **Checkout**: a Carrier Service offers up to 3 options (Express, Standard, Economy). It needs EUR, product weights and
  a destination country. Rates are cached 5 minutes; after a 4 s timeout, the fallback rate is shown if the merchant set one.
- **Payment**: the `orders/paid` webhook queues the order in Postgres. A worker creates and confirms the shipment within
  seconds, and retries after 1, 5, 15, 60, 180 and 720 minutes, then marks it failed with a Retry button.
- **Cancel**: cancelling the order cancels the Tassi shipment and releases the funds, unless the parcel has left.
- **Labels**: the PDF is on the Shipments page once a carrier accepts the shipment (the link is fetched fresh each time).
- **Tracking**: a Tassi webhook is registered automatically at `/webhooks/tassi/<shop>`; it updates statuses, marks the
  order fulfilled and publishes tracking events.
- **GDPR**: only the order ID and number, delivery option and tracking number are kept (the API key is encrypted).
  Customer details go to Tassi and are not stored. The GDPR webhooks erase this data.

## Merchant prerequisites

A Shopify plan with Carrier Service, the customer phone required at checkout, product weights, HS codes for
international parcels, a Tassi pickup point with GPS coordinates, and a funded Tassi wallet.

## Run it

Requires Node.js 22.12+, pnpm, PostgreSQL (`docker compose up -d`), the [Shopify CLI](https://shopify.dev/docs/apps/tools/cli).

```bash
pnpm install
cp .env.example .env     # fill in the variables
docker compose up -d
pnpm prisma migrate deploy
pnpm config:link         # self-hosters: link your own Shopify app (shopify.app.toml holds the owner's client_id)
pnpm dev
```

Open the app and fill in the **Settings** page. After each dev restart, open the app once so the new tunnel URL reaches
Shopify and Tassi. `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm format:check` check the code;
`pnpm test:integration` calls the Tassi sandbox (`TASSI_API_KEY=tassi_sec_…`).

| Variable                                          | Description                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `DATABASE_URL`                                    | PostgreSQL connection string                                                    |
| `TASSI_ENCRYPTION_KEY`                            | 32 bytes in base64 (`openssl rand -base64 32`). Never change it once used.      |
| `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SCOPES` | From Shopify (the CLI sets them in dev). `SCOPES` must match `shopify.app.toml` |
| `SHOPIFY_APP_URL`                                 | Public HTTPS URL of the app                                                     |
| `TASSI_ALLOW_PRODUCTION`                          | `true` lets merchants choose production (default `false`: sandbox only)         |
| `TASSI_DEFAULT_ENVIRONMENT`                       | Environment of new shops, `sandbox` or `production`                             |
| `TASSI_TRACKING_URL`                              | Optional customer tracking link, with `{tracking_number}`                       |

## Deploy

Run one long-running Node process (the queue worker lives in the process: no serverless). Several instances can share the
same database and queue. The app URL must be reachable by Shopify and by Tassi.

```bash
docker build -t tassi-delivery .
docker run -p 3000:3000 --env-file .env.production tassi-delivery
```

The image applies pending migrations, then serves on port 3000. Set `application_url` and `redirect_urls` in
`shopify.app.toml`, then `pnpm run deploy`. In the Partner dashboard, the `orders/*` webhooks need Protected customer data access.

## Troubleshooting

Logs are prefixed with their scope. No rate at checkout: `[carrier-service]` says why (currency, weight, country, Tassi
error). A shipment not created: `[orders/paid]` and `[orders/queue]`. Statuses not updating: `[tassi-webhook]`.

## License

[MIT](LICENSE)
