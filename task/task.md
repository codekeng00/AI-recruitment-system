# Implementation Steps

1. Route all email outreach requests directly to `compose_phone_email`.
2. Remove exam URL validation from the email outreach path.
3. Remove exam URL recovery from the email outreach path.
4. Compose candidate emails with the phone call job briefing template only.
5. Send the email through the configured email mode.
6. Persist the outreach event as `phone_briefing`.
7. Keep file outbox mode available for demo email sends.
8. Show `Email sent: demo outbox record created` when file outbox mode is used.
9. Keep LinkedIn outreach behavior unchanged.
