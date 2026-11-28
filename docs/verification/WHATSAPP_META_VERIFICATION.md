# WhatsApp / Meta verification

**Status: EXTERNAL ACTION REQUIRED** (no real provider verification performed)

Date: 2026-11-28.

## Local code verification already present

- Signature verification uses HMAC-SHA256 with constant-time comparison over the raw body.
- Outbound delivery uses tenant-specific encrypted `WHATSAPP_CLOUD` credentials when present, with a global-env fallback.
- Unit tests cover tenant-specific credentials, rejection of another tenant's secret, Graph request timeout, status-only manual reconciliation and unconfigured-provider failure.
- Live local tests cover signed inbound webhook processing, replay protection and webhook delivery signatures.

## External checks not performed

No disposable Meta developer/test application credentials were available. The following were **not** executed against Meta:

- Real Graph API send to a test recipient.
- Real Meta webhook subscription/callback delivery.
- Real incoming message handling from Meta.
- Real delivery status reconciliation from provider receipts.
- Invalid live credential behavior.
- Tenant-specific app-secret verification with two Meta apps.

Signature validation was not bypassed at any point. No real customer data or recipient was used.

## Required next action

Create a disposable Meta test app and test phone number, configure credentials in a disposable environment, and run the verification checklist with non-sensitive messages. Record actual provider responses and status reconciliation behavior.
