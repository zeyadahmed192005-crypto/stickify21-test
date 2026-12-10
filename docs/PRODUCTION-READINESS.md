# STICKIFY 21 production prerequisites

Stage 6 verifies the local browser demo. Before public launch, implement and verify the following on the production service.

- Authentication and authorization on the server for owner actions, packing slips, exports, and receipts. Use HTTPS, protected sessions, rate limits and administrator audit logs.
- Validate product prices, discounts, shipping rates, availability and order details on the server. Use an atomic order write and idempotency enforcement.
- Keep customer data and uploads in access-controlled storage. Validate files on the server, set retention rules and keep recovery backups that include file bytes.
- Restrict order lookup to authorized customers. Add request limits and monitoring. Verify electronic payments using a trusted source before recording collection.
- Obtain owner approval of actual prices, transfer details, delivery coverage and bilingual operating policies. Publish customer photos only with consent.
- Verify on supported physical devices and browsers with keyboard and assistive technology. Re-run browser and accessibility checks in the production environment.
