# Tassi Delivery for Shopify

A Shopify app that ships a store's orders with [Tassi](https://tassi.pro):

1. **Rates at checkout.** A Carrier Service asks Tassi for live prices and shows each Tassi option (express, standard, economy) as a shipping rate.
2. **Shipment on payment.** When an order paid with a Tassi rate arrives (`orders/paid`), the app creates the Tassi shipment and confirms the option the customer paid for.
3. **Tracking.** Tassi calls the app's webhook whenever a package changes status. The app marks the Shopify order as shipped with the tracking number, then adds each tracking event (picked up, in transit, delivered…) so the customer can follow it.
4. **Shipments page.** The merchant sees every shipment, its Tassi status, and the reason when Tassi refused one.

Merchants enter their Tassi secret API key and pickup point on the **Réglages** page. The key is checked with Tassi, then stored encrypted.

Built on the [Shopify React Router app template](https://github.com/Shopify/shopify-app-template-react-router), with Prisma on PostgreSQL. The app's interface is in French.

## Requirements

- Node.js 22.12 or newer
- pnpm (version pinned in `package.json`, enable it with `corepack enable`)
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli) and a Shopify Partner account with a development store
- Docker, for the local PostgreSQL database
- A Tassi account with a secret API key (`tassi_sec_…`) and a pickup point that has GPS coordinates

The Carrier Service (rates at checkout) requires the Shopify **Grow** plan or higher, or the Carrier Service add-on. Development stores have it.

## Local development

```bash
pnpm install
cp .env.example .env          # then fill in TASSI_ENCRYPTION_KEY (openssl rand -base64 32)
docker compose up -d          # PostgreSQL on localhost:5433
pnpm prisma migrate deploy
pnpm dev                      # shopify app dev: tunnel, env variables, app install
```

Press **P** in the terminal to open the app on the development store, then fill in the **Réglages** page.

Every `shopify app dev` run creates a new tunnel URL. Opening the app pushes the new URL to Shopify (Carrier Service) and Tassi (webhook endpoint). After restarting the dev server, open the app once before testing checkout or tracking.

### Environment variables

[`.env.example`](.env.example) lists them all, with what each one does. In development the Shopify CLI provides `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL` and `SCOPES` itself.

Keep `TASSI_ENCRYPTION_KEY` safe and stable. If it changes, the stored API keys and webhook secrets can no longer be read, and every merchant has to enter their key again.

### Testing tracking without a real carrier

[`scripts/fake-tassi-event.mjs`](scripts/fake-tassi-event.mjs) sends a correctly signed `package.<status>` event for a shipment the app already knows:

```bash
node --env-file=.env scripts/fake-tassi-event.mjs <tassi-shipment-id> in_transit
```

By default it posts to the webhook URL registered on Tassi. Set `WEBHOOK_URL` to target the dev server directly, for example `http://localhost:<port>/webhooks/tassi/<shop>.myshopify.com`.

## Commands

| Command                   | What it does                                    |
| ------------------------- | ----------------------------------------------- |
| `pnpm dev`                | Start the app with the Shopify CLI              |
| `pnpm test`               | Unit tests (Vitest)                             |
| `pnpm typecheck`          | Generate route types and run TypeScript         |
| `pnpm lint`               | ESLint                                          |
| `pnpm format`             | Prettier (also run on commit by Husky)          |
| `pnpm build`              | Production build                                |
| `pnpm prisma migrate dev` | Create a migration after changing the schema    |
| `pnpm deploy`             | Push the app configuration (`shopify.app.toml`) |

## Architecture

The code under `app/` follows a clean architecture. Dependencies point inwards only: routes call the application layer, which uses the domain and the infrastructure.

```
app/
├── routes/           Thin React Router routes: read the request, call one use case, render or answer
├── application/      Use cases, one per user or webhook action
│   ├── checkout-rates/      Rates shown at checkout
│   ├── carrier-service/     Declare the Carrier Service to Shopify
│   ├── orders/              Paid order → Tassi shipment
│   ├── tassi-webhook/       Register the Tassi webhook, handle its events
│   ├── fulfillment/         Tassi status → Shopify fulfillment and tracking events
│   ├── shipments/           Shipments page
│   ├── shop-settings/       Settings page, per-shop Tassi client
│   └── app-lifecycle/       Uninstall and GDPR webhooks
├── domain/           Pure business rules, no I/O: money, weight, phone, delivery options, package statuses
└── infrastructure/   Everything that talks to the outside
    ├── tassi/               Tassi API client, errors, webhook signatures
    ├── shopify/             Shopify Admin GraphQL gateways and payload types
    ├── persistence/         Prisma repositories, one per table
    ├── crypto/              AES-256-GCM encryption of stored secrets
    ├── cache/               In-memory cache of checkout rates
    ├── config/              The only place that reads process.env
    └── logging/             Scoped console logger
```

Tests sit next to the file they test (`*.test.ts`).

## Endpoints

| Route                                     | Called by                | Purpose                                                           |
| ----------------------------------------- | ------------------------ | ----------------------------------------------------------------- |
| `/app`, `/app/settings`, `/app/shipments` | Merchant (Shopify admin) | Home, settings, shipments list                                    |
| `/carrier-service`                        | Shopify                  | Checkout rates (HMAC-signed)                                      |
| `/webhooks/orders/paid`                   | Shopify                  | Create and confirm the Tassi shipment                             |
| `/webhooks/app/uninstalled`               | Shopify                  | Remove the Tassi webhook, forget the Carrier Service and sessions |
| `/webhooks/app/scopes_update`             | Shopify                  | Keep the stored scopes up to date                                 |
| `/webhooks/compliance`                    | Shopify                  | GDPR: customer data request, customer redact, shop redact         |
| `/webhooks/tassi/:shop`                   | Tassi                    | Package status changes (signed with the shop's webhook secret)    |

Webhook answers drive retries. `orders/paid` answers 500 on a temporary Tassi failure, so Shopify resends it; idempotency keys prevent duplicate shipments. The Tassi webhook answers 500 when Shopify could not be updated, so Tassi resends the event; already handled events are ignored.

## Shopify access scopes

Declared in [`shopify.app.toml`](shopify.app.toml):

- `write_shipping`: the Carrier Service at checkout
- `read_orders`: know when an order is paid
- `read_/write_merchant_managed_fulfillment_orders`: mark orders as shipped
- `write_fulfillments`: publish tracking events

After changing the scopes, run `pnpm deploy` (or restart `pnpm dev`) so existing installs are asked to accept them.

## Data and privacy

The app stores, per shop: the encrypted Tassi API key and webhook secret, the pickup point, the Carrier Service ID, and for each shipment the Shopify order ID and number, the delivery option, the Tassi IDs, status and tracking number. Customer names, addresses, emails and phone numbers are sent to Tassi when the shipment is created, but never stored.

On uninstall, settings and shipments are kept for 48 hours in case the merchant reinstalls. Shopify's `shop/redact` webhook then erases everything about the shop.

## Deployment

The [`Dockerfile`](Dockerfile) builds a production image. It applies pending Prisma migrations at startup, then serves the app on port 3000.

```bash
docker build -t tassi-delivery .
docker run -p 3000:3000 --env-file .env.production tassi-delivery
```

In production, set every variable from `.env.example`, including the Shopify ones: `SHOPIFY_APP_URL` must be the public HTTPS URL of the app, and `NODE_ENV=production`. Then update `application_url` and `redirect_urls` in `shopify.app.toml` and run `pnpm deploy`.

## Troubleshooting

- **No Tassi rates at checkout.** Check that the store's plan allows a Carrier Service; the Réglages page says so after saving. Then check that the shipping zone includes the customer's address.
- **Tracking does not reach Shopify after a dev server restart.** The tunnel URL changed. Open the app once to re-register it with Tassi.
- **`ACCESS_DENIED` on `fulfillmentEventCreate`.** The store has not accepted the `write_fulfillments` scope yet. Open the app and accept the new permissions.
- **Calls to Shopify or Tassi fail with `ETIMEDOUT`.** On networks with broken IPv6, Node gives up too early on each address. [`app/entry.server.tsx`](app/entry.server.tsx) raises the per-address connection timeout to one second.
