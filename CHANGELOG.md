# Changelog

## Unreleased (0.1.0)

First version of the Tassi Delivery app for Shopify.

- Checkout rates: Tassi Express, Standard and Economy shown through Shopify's Carrier Service, with an optional fallback rate when Tassi does not answer in time.
- Paid-order queue: a paid order is queued, then shipped in the background (create and confirm the Tassi shipment), with automatic retries when Tassi is unavailable.
- Cancel: cancelling an order in Shopify cancels the Tassi shipment and releases the funds, as long as the parcel has not left.
- Labels: the shipping label (PDF) can be printed from the Shipments page once a carrier accepts the shipment.
- Tracking webhooks: Tassi status events update the Shipments page, mark the Shopify order fulfilled and publish tracking events.
- GDPR: customer data request, customer redact and shop redact webhooks; no customer name, address, email or phone is stored.
- French translation of the merchant interface.
