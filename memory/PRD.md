# Love Letters – Backend PRD

## Original problem statement
Backend (Render: https://loveletters-backend.onrender.com) serve o frontend Netlify
https://weloveloveletters.netlify.app. Resend para emails, MongoDB Atlas free,
cron-job a manter o Render acordado. Foco actual:
- (Bug) Emails de confirmação de compra (cliente + hello@) NÃO eram disparados.
- (Feature) Outbox: seleccionar/eliminar mensagens, com lixeira intermédia.
- (Feature) Editor de templates dos emails automáticos para o cliente (subject + HTML + texto),
  controlado pela autora a partir do backoffice.

## Tech stack
- FastAPI + Motor (MongoDB Atlas), single-file `server.py`
- Jinja2 para render de templates de email (subject/html/text)
- Stripe Checkout test mode + webhook em `/api/webhook/stripe`
- Resend HTTPS API (Render bloqueia SMTP); Titan SMTP como fallback
- Mail outbox durável em Mongo (`mail_outbox` collection) com worker em background

## Architecture
- `/app/server.py` – aplicação FastAPI completa
- `/app/backend/.env` – clone local das envs Render (apenas dev)
- `/app/tests/` – pytest (19 testes verdes)

## What's been implemented in this iteration (Jun 2026)

### 1) Confirmation email diagnostics — `/admin/orders/{id}/resend-confirmation`
- Adicionado log estruturado em `fulfill_paid_checkout_session`:
  `session_id / order_id / customer_email / already_queued / existing_status`,
  permitindo perceber pelo Render logs onde a chamada falha (webhook não chega?
  payment_status != paid? já queued?).
- **Novo endpoint** `POST /api/admin/orders/{id}/resend-confirmation` –
  força o envio (cliente + hello@) para uma encomenda existente. Útil
  quando o webhook se perdeu ou o admin criou a encomenda manualmente.
- **Novo endpoint** `POST /api/admin/orders/{id}/fulfill-from-stripe` –
  re-executa o fulfillment usando `stripe_session_id` da order; faz
  unset dos `confirmation_email_queued_at` / `admin_notification_queued_at`
  para que os emails voltem a disparar.

### 2) Mail outbox — lixeira (soft delete + restore + empty)
- Novo status `trashed` (worker NUNCA o apanha; `_claim_next_outbox_job` continua
  apenas a olhar para `pending` / stale `processing`).
- Campos novos: `previous_status`, `trashed_at`.
- Endpoints:
  - `POST /api/admin/mail-outbox/{id}/trash` (move para lixeira)
  - `POST /api/admin/mail-outbox/{id}/restore` (devolve ao estado anterior)
  - `POST /api/admin/mail-outbox/bulk-trash` (body: `{ "ids": [...] }`)
  - `POST /api/admin/mail-outbox/bulk-restore`
  - `POST /api/admin/mail-outbox/bulk-delete` (hard delete; só itens na lixeira)
  - `POST /api/admin/mail-outbox/trash/empty` (esvazia toda a lixeira)
  - `DELETE /api/admin/mail-outbox/{id}` (hard delete; só se `status == "trashed"`)
- `GET /api/admin/mail-outbox`: agora aceita `status=trashed` para listar a lixeira
  e `include_trashed=false` (default) para a esconder das listas normais.
- `GET /api/admin/mail-outbox/stats`: campo extra `trashed`.

### 3) Editor de templates de email — DB-backed, Jinja2
- Nova collection `email_templates` (key, subject, html_body, text_body, updated_at).
- 3 chaves editáveis (admins-only):
  - `order_confirmation_customer`  – Confirmação de encomenda paga (cliente)
  - `order_status_update_customer` – Atualização de estado (cliente)
  - `contact_acknowledgement_customer` – Confirmação de receção de contacto
- Defaults bonitos em HTML embutidos no código; servidos como fallback quando
  não existe doc custom.
- Variáveis disponíveis (lista exposta no endpoint para o frontend mostrar):
  - Order: `order_number, customer_name, customer_email, status_label,
    total_formatted, subtotal_formatted, shipping_formatted, items[],
    shipping_address_text, tracking_number, tracking_url, contact_email, webmail_url`
  - Contact: `customer_name, customer_email, message, contact_email`
- Endpoints:
  - `GET /api/admin/email-templates` – lista TODOS (metadata + valores actuais e defaults)
  - `GET /api/admin/email-templates/{key}` – um template
  - `PUT /api/admin/email-templates/{key}` – grava/cria custom; valida Jinja2 antes de gravar (422 com mensagem se inválido)
  - `DELETE /api/admin/email-templates/{key}` – repõe default (remove custom override)
  - `POST /api/admin/email-templates/{key}/preview` – render com sample data (aceita body do editor, para preview de drafts não gravados)
  - `POST /api/admin/email-templates/{key}/send-test` – envia para hello@weloveloveletters.com via outbox para teste real
- `notify_order_customer` agora aceita `template_key` opcional; se passado,
  rendera via template e envia tanto `text` (fallback) como `html`. Os hook
  `on_sent_field` e idempotência mantêm-se.
- `fulfill_paid_checkout_session` passa `template_key="order_confirmation_customer"`.
- `send_and_record_order_update` passa `template_key="order_status_update_customer"`.
- `send_and_record_contact_notification` (ack do cliente) usa
  `contact_acknowledgement_customer`.

### 4) Resend inline images
- `_encode_attachments_for_outbox` e `_decode_attachments_from_outbox` preservam
  `content_id` e `disposition`. `_send_via_resend` envia esses campos à Resend
  → `<img src="cid:foo">` funciona em produção.
- Base64 data URLs em `<img src="data:image/png;base64,...">` também funcionam
  directamente porque vão dentro do `html` enviado à Resend (sem manipulação).

### APP_BUILD: `2026-06-stripe-v15-keyerror-fix`

## Latest iteration (Jun 09 2026 — round 3) — ROOT CAUSE encontrada

### O bug que faltava: `dict(StripeObject)` em stripe>=15
Diagnóstico:
1. Chamei o novo endpoint `POST /api/admin/orders/{id}/fulfill-from-stripe` na
   encomenda pendente do nrodrigues (sessão real paga). Resposta:
   `{"detail":"Stripe fulfill failed: 0"}`.
2. `str(exc) == "0"` → `KeyError(0)`.
3. Reproduzido localmente: na **stripe SDK v15.0.1**, `StripeObject` já **não**
   herda de `dict`. `dict(session)` itera via `__iter__` que devolve índices
   inteiros (0, 1, 2, …) e depois `__getitem__(0)` rebenta com `KeyError: 0`.
4. `fulfill_paid_checkout_session` fazia exactamente `dict(session)` no fallback
   quando `to_dict_recursive` não existia (foi removido em v15) → silenciosamente
   crashava em **toda** a fulfillment paga há ~2 semanas.

Por que ninguém via o erro?
- `get_checkout_status` apanhava-o num `try/except` e devolvia o snapshot local
  da order (que tinha ficado `pending`).
- `stripe_webhook` apanhava-o, registava no outbox como `failed` (a partir da
  iteração anterior — _antes disso swallowing total_) — mas a iteração que fez
  isso só ficou activa ontem.
- O self-heal de `/checkout/status` só dispara se `order.status in {paid, ...}` —
  mas a status nunca era escrita porque o upsert estava antes do crash, na linha
  imediatamente seguinte ao `dict(session)`.

Fix:
- Nova helper `_stripe_to_dict(obj)` que faz `to_dict_recursive` → `to_dict` →
  iteração sobre `.items()`. Sempre normaliza recursivamente para `dict` puro.
- `fulfill_paid_checkout_session`, `line_items_from_stripe` e qualquer ponto
  que tocava num StripeObject passam por esta helper.
- 4 regression tests novos garantem que:
  - `dict(StripeObject)` continua a falhar com `KeyError: 0` (assert do bug
    do SDK — proteção futura);
  - `_stripe_to_dict` normaliza corretamente sessões com line_items, customer
    e shipping_details aninhados;
  - `line_items_from_stripe` aceita StripeObject e devolve plain dicts;
  - `customer_from_stripe_session` funciona sobre o output normalizado.

### Tests
- 38/38 pytest verdes (4 novos `test_stripe_object_normalization.py`).


## Latest iteration (Jun 09 2026) — backend follow-up

### A) Pré-preenchimento do telemóvel no Stripe Checkout
- `create_stripe_customer_for_checkout`: já não exige shipping_address; cria
  customer com email/name/phone se houver pelo menos um deles. Endereço quando existir.
- Nova função `normalize_phone_e164(raw, default_country="PT")`:
  PT 9-dígitos `9xxxxxxxx` → `+351…`; aceita prefixos `00`; recusa números
  ambíguos. Cobertos por 9 unit tests.
- Se a Stripe rejeitar o customer com o phone, retry **sem** phone — nunca
  bloqueia o checkout.
- A Checkout Session já passa `customer=<id>` quando o Customer foi criado;
  caso contrário, fallback para `customer_email`. `phone_number_collection=enabled`
  continua activo (Stripe vai pré-preencher se o Customer trouxer phone).

### C) Bug "Confirmação não dispara" — hardening e auto-cura
- `enqueue_email`: já não devolve silenciosamente `None` quando o provider
  está mal configurado. Escreve uma linha `status="failed"` com
  `last_error="Mail provider is not configured…"` → aparece no Outbox.
- Nova função `record_outbox_failure(to, subject, error, context)`:
  insere uma linha falhada sempre que um caminho de envio crash-a.
- `fulfill_paid_checkout_session`: cada uma das duas notificações (cliente
  + admin) está em `try/except` independente; crashes deixam um marcador
  no outbox e o sibling continua a ser tentado.
- `stripe_webhook`:
  - Aceita agora **ambos** os paths: `/api/webhook/stripe` **e** `/api/webhooks/stripe`
    (para o caso de a URL configurada na Dashboard estar no plural).
  - Trata também `checkout.session.async_payment_succeeded` (Multibanco / SEPA),
    além de `checkout.session.completed`.
  - Log estruturado à entrada: `path, ip, body_size, has_signature`.
  - Log do `event id` + `type`.
  - Exceptions são capturadas, registadas no Outbox como `failed` E re-raised
    (5xx) para que a Stripe retry.
- `get_checkout_status` faz **self-heal**: se a order local está em estado
  pago mas não tem `confirmation_email_queued_at`, dispara o pipeline de
  confirmação a partir dos dados locais (não depende da Stripe). Isto cobre
  o caso em que o webhook falhou + o primeiro `/checkout/status` também
  rebentou antes de chegar ao notify.
- `enqueue_email` agora faz `logger.info("enqueued mail id=%s kind=%s order=%s to=%s subject=%s")`
  em cada insert pending — log explicito em Render para debug futuro.

### Tests
- 34/34 pytest verdes (25 antigos + 9 novos para `normalize_phone_e164`).

### Outras melhorias secundárias
- `_encode_attachments_for_outbox` / `_send_via_resend` preservam `content_id`
  + `disposition` (já entregue na iteração anterior; mantido).


## Tests
- 19/19 pytest verdes (14 antigos + 5 novos: render template, override custom,
  trash round-trip, dupla-trash skip, render seguro com input inválido).

## Pending / Next Action Items
- [ ] **(USER)** Commit/push para Render → confirmar `APP_BUILD` no
      `/api/health` após deploy.
- [ ] **(USER)** Confirmar no painel Stripe que a webhook URL `…/api/webhook/stripe`
      está activa e a entregar `checkout.session.completed` com 200. (Se não,
      novo logging em fulfill mostrará exactamente porque a confirmação não dispara.)
- [ ] **(FRONTEND)** Implementar UI para outbox-trash + editor de templates
      (ver prompt em `/app/memory/FRONTEND_PROMPT.md`).

## P2 / Future
- TTL index no `mail_outbox` para limpar `sent` antigos > 30 dias automaticamente.
- Upload de imagens para storage (Cloudinary/S3) em vez de base64 inline,
  evitando emails de 1MB+ quando a autora cola muitas imagens.
- Variantes A/B dos templates (e.g. cliente PT vs EN).
