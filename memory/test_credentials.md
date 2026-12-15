# Test credentials – Love Letters backend

## Admin (backoffice — produção Render)
- **URL backoffice**: https://weloveloveletters.netlify.app/admin
- **API base**: https://loveletters-backend.onrender.com/api
- **Username**: `tmargaridarodrigues`
- **Password**: `weloveloveletters2026!admin`
- Login endpoint: `POST /api/admin/login` → devolve `{ access_token, token_type }`.
- Todos os endpoints `/api/admin/*` exigem `Authorization: Bearer <token>`.

## Stripe (test mode)
- Cartão teste: `4242 4242 4242 4242`, qualquer data futura, qualquer CVC, qualquer ZIP.

## Resend
- Provider activo (Render bloqueia SMTP). `mail_provider=resend` em `/api/health`.
- API key vive na env `RESEND_API_KEY` no Render.

## SMTP (fallback Titan — actualmente sem credenciais válidas)
- Host: `smtp.titan.email`
- Port: `587` (STARTTLS)
- User: `hello@weloveloveletters.com`
- Password: inválida — Titan responde `535 5.7.8 authentication failed`. Caso queira
  reactivar o fallback, repor no painel Titan e actualizar `SMTP_PASSWORD` no Render.

## MongoDB
- Configurado via `MONGO_URL` (Atlas cluster `loveletters`).
- DB: `loveletters`.

## Endpoints novos relevantes (Jun 2026)
Outbox lixeira:
- `POST /api/admin/mail-outbox/{id}/trash`
- `POST /api/admin/mail-outbox/{id}/restore`
- `POST /api/admin/mail-outbox/bulk-trash` body `{ "ids": [...] }`
- `POST /api/admin/mail-outbox/bulk-restore` body `{ "ids": [...] }`
- `POST /api/admin/mail-outbox/bulk-delete` body `{ "ids": [...] }`
- `POST /api/admin/mail-outbox/trash/empty`
- `DELETE /api/admin/mail-outbox/{id}` (só itens em lixeira)
- `GET /api/admin/mail-outbox?status=trashed` listar lixeira
- `GET /api/admin/mail-outbox/stats` — campo extra `trashed`

Email templates:
- `GET /api/admin/email-templates`
- `GET /api/admin/email-templates/{key}`
- `PUT /api/admin/email-templates/{key}` body `{ subject, html_body, text_body }`
- `DELETE /api/admin/email-templates/{key}` (repor default)
- `POST /api/admin/email-templates/{key}/preview` body `{ subject?, html_body?, text_body?, context? }`
- `POST /api/admin/email-templates/{key}/send-test`
- Chaves disponíveis: `order_confirmation_customer`, `order_status_update_customer`, `contact_acknowledgement_customer`

Diagnóstico de encomendas:
- `POST /api/admin/orders/{id}/resend-confirmation`
- `POST /api/admin/orders/{id}/fulfill-from-stripe`
