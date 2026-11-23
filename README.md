# Tassi Livraison pour Shopify

Une app Shopify qui expédie les commandes d'une boutique avec [Tassi](https://tassi.pro) :

1. **Tarifs au paiement.** Un Carrier Service demande les prix à Tassi en direct et affiche chaque option Tassi (express, standard, économique) comme un mode de livraison.
2. **Expédition au paiement.** Quand une commande payée avec un tarif Tassi arrive (`orders/paid`), l'app crée l'expédition Tassi et confirme l'option payée par le client.
3. **Suivi.** Tassi appelle le webhook de l'app à chaque changement de statut d'un colis. L'app marque la commande Shopify comme expédiée avec le numéro de suivi, puis ajoute chaque étape (pris en charge, en transit, livré…) pour que le client suive son colis.
4. **Étiquettes.** Depuis la page Expéditions, le marchand ouvre l'étiquette PDF dès qu'un transporteur a accepté l'expédition.
5. **Annulation.** Quand une commande est annulée dans Shopify (`orders/cancelled`), l'app annule l'expédition Tassi tant que le colis n'est pas parti, ce qui libère l'argent bloqué sur le wallet Tassi.
6. **Page Expéditions.** Le marchand voit toutes ses expéditions, leur statut Tassi, et la raison quand Tassi a refusé une expédition ou son annulation. Une fois la commande corrigée (adresse, téléphone, code SH…), le bouton **Réessayer** relance l'expédition.
7. **Frais de secours.** Si Tassi ne répond pas à temps au paiement, l'app affiche « Livraison Tassi » au prix choisi par le marchand, au lieu de ne proposer aucune option Tassi. La commande part ensuite en Tassi Standard.
8. **International.** Le code SH (code douanier) saisi dans Shopify sur chaque produit est transmis à Tassi. Un envoi international sans code SH est refusé avec la liste des produits à compléter.

Le marchand saisit sa clé API secrète Tassi, son point de collecte et ses frais de secours dans la page **Réglages**. La clé est vérifiée auprès de Tassi, puis enregistrée chiffrée. La page explique aussi comment rendre le téléphone obligatoire au paiement : sans téléphone, Tassi refuse l'expédition.

Construite sur le [modèle d'app Shopify React Router](https://github.com/Shopify/shopify-app-template-react-router), avec Prisma sur PostgreSQL.

## Prérequis

- Node.js 22.12 ou plus récent
- pnpm (version fixée dans `package.json`, à activer avec `corepack enable`)
- [Shopify CLI](https://shopify.dev/docs/apps/tools/cli) et un compte Shopify Partner avec une boutique de développement
- Docker, pour la base PostgreSQL locale
- Un compte Tassi avec une clé API secrète (`tassi_sec_…`) et un point de collecte qui a des coordonnées GPS

Le Carrier Service (tarifs au paiement) demande le forfait Shopify **Grow** ou supérieur, ou l'option Carrier Service. Les boutiques de développement l'ont.

## Développement local

```bash
pnpm install
cp .env.example .env          # puis remplir TASSI_ENCRYPTION_KEY (openssl rand -base64 32)
docker compose up -d          # PostgreSQL sur localhost:5433
pnpm prisma migrate deploy
pnpm dev                      # shopify app dev : tunnel, variables d'environnement, installation
```

Appuyez sur **P** dans le terminal pour ouvrir l'app sur la boutique de développement, puis remplissez la page **Réglages**.

Chaque `shopify app dev` crée une nouvelle adresse de tunnel. Ouvrir l'app envoie la nouvelle adresse à Shopify (Carrier Service) et à Tassi (webhook). Après un redémarrage du serveur de dev, ouvrez l'app une fois avant de tester le paiement ou le suivi.

### Variables d'environnement

[`.env.example`](.env.example) les liste toutes, avec le rôle de chacune. En développement, Shopify CLI fournit lui-même `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL` et `SCOPES`.

Gardez `TASSI_ENCRYPTION_KEY` en lieu sûr et ne la changez pas. Si elle change, les clés API et les secrets de webhook enregistrés deviennent illisibles, et chaque marchand doit ressaisir sa clé.

### Tester le suivi sans vrai transporteur

[`scripts/fake-tassi-event.mjs`](scripts/fake-tassi-event.mjs) envoie un événement `package.<statut>` correctement signé, pour une expédition que l'app connaît déjà :

```bash
node --env-file=.env scripts/fake-tassi-event.mjs <id-expédition-tassi> in_transit
```

Par défaut, il l'envoie à l'adresse de webhook enregistrée chez Tassi. `WEBHOOK_URL` permet de viser directement le serveur de dev, par exemple `http://localhost:<port>/webhooks/tassi/<boutique>.myshopify.com`.

## Commandes

| Commande                  | Rôle                                                  |
| ------------------------- | ----------------------------------------------------- |
| `pnpm dev`                | Lance l'app avec Shopify CLI                          |
| `pnpm test`               | Tests unitaires (Vitest), sans réseau                 |
| `pnpm test:integration`   | Tests d'intégration contre la sandbox Tassi           |
| `pnpm typecheck`          | Génère les types des routes et lance TypeScript       |
| `pnpm lint`               | ESLint                                                |
| `pnpm format`             | Prettier (lancé aussi à chaque commit par Husky)      |
| `pnpm build`              | Build de production                                   |
| `pnpm prisma migrate dev` | Crée une migration après une modification du schéma   |
| `pnpm deploy`             | Publie la configuration de l'app (`shopify.app.toml`) |

## Architecture

Le code de `app/` suit une architecture propre (clean architecture). Les dépendances vont uniquement vers l'intérieur : les routes appellent la couche application, qui utilise le domaine et l'infrastructure.

```
app/
├── routes/           Routes React Router fines : lisent la requête, appellent un cas d'usage, affichent ou répondent
├── application/      Cas d'usage, un par action du marchand ou par webhook
│   ├── checkout-rates/      Tarifs affichés au paiement
│   ├── carrier-service/     Déclaration du Carrier Service à Shopify
│   ├── orders/              Commande payée → expédition Tassi, commande annulée → annulation
│   ├── tassi-webhook/       Enregistrement du webhook Tassi, traitement de ses événements
│   ├── fulfillment/         Statut Tassi → livraison Shopify et étapes de suivi
│   ├── shipments/           Page Expéditions, étiquettes
│   ├── shop-settings/       Page Réglages, client Tassi de chaque boutique
│   └── app-lifecycle/       Désinstallation et webhooks RGPD
├── domain/           Règles métier pures, sans E/S : montants, poids, téléphone, options de livraison, statuts de colis
└── infrastructure/   Tout ce qui parle à l'extérieur
    ├── tassi/               Client de l'API Tassi, erreurs, signatures des webhooks
    ├── shopify/             Appels GraphQL Admin Shopify et types des données reçues
    ├── persistence/         Repositories Prisma, un par table
    ├── crypto/              Chiffrement AES-256-GCM des secrets enregistrés
    ├── cache/               Cache en mémoire des tarifs du paiement
    ├── config/              Le seul endroit qui lit process.env
    └── logging/             Logger console préfixé
```

Les tests unitaires sont à côté du fichier qu'ils testent (`*.test.ts`). Les tests d'intégration sont dans `tests/integration/`.

### Tests d'intégration

Ils appellent la vraie sandbox Tassi et vérifient que l'API répond comme l'app l'attend : authentification, tarifs, refus hors zone, refus d'un envoi international sans code SH, idempotence, montant bloqué égal au prix affiché, annulation. Ils lisent la clé dans `TASSI_API_KEY` et sont ignorés sans elle :

```bash
TASSI_API_KEY=tassi_sec_… pnpm test:integration
```

Utilisez uniquement une clé sandbox : les tests créent une expédition, puis l'annulent. Le compte doit avoir un point de collecte avec des coordonnées GPS.

## Routes

| Route                                     | Appelée par              | Rôle                                                                     |
| ----------------------------------------- | ------------------------ | ------------------------------------------------------------------------ |
| `/app`, `/app/settings`, `/app/shipments` | Marchand (admin Shopify) | Accueil, réglages, liste des expéditions                                 |
| `/app/shipments/:id/label`                | Marchand                 | Étiquette (lien PDF relu à chaque fois, valable 2 h)                     |
| `/carrier-service`                        | Shopify                  | Tarifs au paiement (signés HMAC)                                         |
| `/webhooks/orders/paid`                   | Shopify                  | Crée et confirme l'expédition Tassi                                      |
| `/webhooks/orders/cancelled`              | Shopify                  | Annule l'expédition Tassi et libère l'argent                             |
| `/webhooks/app/uninstalled`               | Shopify                  | Supprime le webhook Tassi, oublie le Carrier Service et les sessions     |
| `/webhooks/app/scopes_update`             | Shopify                  | Tient à jour les permissions enregistrées                                |
| `/webhooks/compliance`                    | Shopify                  | RGPD : demande de données client, effacement client, effacement boutique |
| `/webhooks/tassi/:shop`                   | Tassi                    | Changements de statut des colis (signés avec le secret de la boutique)   |

Le code de réponse des webhooks décide des nouvelles tentatives :

- `orders/paid` et `orders/cancelled` répondent 500 quand Tassi a une panne passagère, et Shopify renvoie l'événement. Les clés d'idempotence empêchent les doublons.
- Le webhook Tassi répond 500 quand Shopify n'a pas pu être mis à jour, et Tassi renvoie l'événement. Les événements déjà traités sont ignorés.

## Permissions Shopify

Déclarées dans [`shopify.app.toml`](shopify.app.toml) :

- `write_shipping` : le Carrier Service au paiement
- `read_orders` : savoir quand une commande est payée ou annulée
- `read_/write_merchant_managed_fulfillment_orders` : marquer les commandes comme expédiées
- `write_fulfillments` : publier les étapes de suivi
- `read_products` : relire le poids et le code SH des produits (réessai, envoi international)

Après une modification des permissions, lancez `pnpm deploy` (ou relancez `pnpm dev`) pour que les boutiques déjà installées soient invitées à les accepter.

## Données et confidentialité

Pour chaque boutique, l'app enregistre :

- la clé API Tassi et le secret du webhook, chiffrés ;
- le point de collecte et l'identifiant du Carrier Service ;
- pour chaque expédition : l'identifiant et le numéro de la commande Shopify, l'option de livraison, les identifiants Tassi, le statut et le numéro de suivi.

Les noms, adresses, e-mails et téléphones des clients sont transmis à Tassi à la création de l'expédition, mais jamais enregistrés.

À la désinstallation, les réglages et les expéditions sont gardés 48 heures, au cas où le marchand réinstalle. Le webhook Shopify `shop/redact` efface ensuite tout ce qui concerne la boutique.

## Déploiement

Le [`Dockerfile`](Dockerfile) construit une image de production. Au démarrage, elle applique les migrations Prisma en attente, puis sert l'app sur le port 3000.

```bash
docker build -t tassi-delivery .
docker run -p 3000:3000 --env-file .env.production tassi-delivery
```

En production, définissez toutes les variables de `.env.example`, y compris celles de Shopify : `SHOPIFY_APP_URL` doit être l'adresse HTTPS publique de l'app, avec `NODE_ENV=production`. Mettez ensuite à jour `application_url` et `redirect_urls` dans `shopify.app.toml`, puis lancez `pnpm deploy`.

## Dépannage

- **« Le numéro de téléphone du client est manquant ».** Rendez le téléphone obligatoire au paiement (Réglages de l'app, section Téléphone du client), corrigez la commande, puis cliquez sur Réessayer.
- **« Le code SH manque ».** Renseignez-le sur la fiche produit Shopify (Informations douanières), puis cliquez sur Réessayer.
- **Pas de tarifs Tassi au paiement.** Vérifiez que le forfait de la boutique autorise un Carrier Service : la page Réglages le signale après l'enregistrement. Vérifiez ensuite que la zone d'expédition couvre l'adresse du client.
- **Le suivi n'arrive plus dans Shopify après un redémarrage du serveur de dev.** L'adresse du tunnel a changé. Ouvrez l'app une fois pour la réenregistrer chez Tassi.
- **`ACCESS_DENIED` sur `fulfillmentEventCreate`.** La boutique n'a pas encore accepté la permission `write_fulfillments`. Ouvrez l'app et acceptez les nouvelles permissions.
- **Les appels à Shopify ou à Tassi échouent avec `ETIMEDOUT`.** Sur un réseau où l'IPv6 ne marche pas, Node abandonne trop tôt chaque adresse. [`app/entry.server.tsx`](app/entry.server.tsx) porte le délai de connexion à une seconde par adresse.

## Licence

[MIT](LICENSE)
