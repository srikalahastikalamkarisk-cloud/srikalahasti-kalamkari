# Customer mobile OTP setup

## Runtime configuration

Configure these privately in the application environment. Never commit a real Authkey.

```text
MSG91_AUTH_KEY=<new server-only Authkey; never expose in browser>
MSG91_WIDGET_ID=366b426d774c353035363034
CUSTOMER_OTP_ENABLED=true
CUSTOMER_OTP_MAX_DAILY_SENDS=100
TRUSTED_PROXY_IP_HEADER=x-real-ip
```

The browser receives no MSG91 credentials. OTP send, retry, and verify requests use MSG91's documented server APIs with the server-only Authkey. `CUSTOMER_OTP_ENABLED=true` is the server master switch. Admins can independently turn mobile OTP and email/password sign-in on or off without a rebuild; at least one method must remain available. Existing signed-in sessions are not invalidated by changing a setting.

Only set `TRUSTED_PROXY_IP_HEADER` after confirming the HostyCare reverse proxy overwrites that header and does not pass through a visitor-supplied value. Allowed values are `x-real-ip` and `x-forwarded-for`. With it unset, phone-based rate limits still apply, while IP-based OTP limits are omitted.

## MSG91 OTP Widget

The backend uses MSG91's documented widget endpoints: `POST https://api.msg91.com/api/v5/widget/sendOtp`, `retryOtp`, `verifyOtp`, and `verifyAccessToken`. Send returns `message` as `reqId`; the app stores only a hash bound to the normalized mobile and attempt. Retry and Verify use that `reqId`; Verify returns a JWT which remains server-side, and Access Token verification must return the same normalized mobile before a session is issued. All four calls use the server Authkey and configured Widget ID. No custom OTP template is needed in this mode. [Widget API overview](https://docs.msg91.com/otp-widget), [Send](https://docs.msg91.com/en/otp-widget/send-otp-1/send-otp), [Retry](https://docs.msg91.com/en/otp-widget/retry-otp), [Verify](https://docs.msg91.com/en/otp-widget/verify-otp), [Access Token verification](https://docs.msg91.com/en/otp-widget/verify-access-token).

The existing `SrikalahastiCustomerLogin` widget settings remain: SMS, six digits, 60-second resend cooldown, two retries, India only, and browser token disabled. MSG91 documents that its server-side Widget APIs do not support Captcha or invisible OTP and says Captcha must be turned off for this API mode. Before turning it off in the dashboard, confirm the app's phone limits, configured trusted-proxy IP limits, and global daily ceiling are active. Production OTP remains unavailable unless `TRUSTED_PROXY_IP_HEADER` names a confirmed proxy-overwritten header. Do not enable Demo Credentials. Keep browser token disabled and the retired exposed Authkeys disabled. No Authkey, OTP, or provider JWT is sent to the browser.

**Provider confirmation required before launch:** MSG91's widget API documents using the widget's configured SMS channel, but its public documentation does not guarantee that this avoids India's DLT requirements for this account or sender. Confirm with MSG91 that this widget's default SMS template and sender configuration are compliant and do not require the separate branded template registration. Do not remove an existing DLT registration based only on this integration.

## Database and local testing

The additive migrations are `20261128120000_customer_mobile_otp`, `20261128130000_customer_otp_management`, `20261128140000_customer_auth_methods`, and `20261126120000_global_media_cleanup`. They were applied and verified only on disposable local MariaDB 11.4 schemas; no business or production database was touched. They add nullable normalized identity fields, OTP activity/replay records, login metadata, optional customer email, customer-owned order links, and runtime authentication settings. Historical email-matched orders are linked to their existing customer IDs by the auth-method migration.

After configuring an isolated development `DATABASE_URL`, run:

```sh
npx prisma migrate deploy
npx prisma generate
npm run dev
```

Visit `/register` to create a mobile-only account using OTP, or `/login` for OTP and existing email/password login. Email is optional for mobile-only registration; no address is invented or marked verified. Email/password-created accounts retain their email verification requirement. Checkout accepts a valid authenticated mobile session, and order ownership is stored against the customer ID. Test My Account mobile linking using an existing customer's password. No demo OTP bypass is available.

For localhost, use a disposable MySQL schema, not the store database. Set `DATABASE_URL` in the shell that runs the commands to a schema-scoped test account and connection, then verify the destination before every Prisma command:

```sh
export DATABASE_URL='mysql://<test-user>:<test-password>@127.0.0.1:3306/skk_otp_local_test'
npx prisma migrate status --config prisma7.config.ts
```

Confirm Prisma prints `skk_otp_local_test` and the expected local host. For the full disposable install, follow `prisma/fresh-install/README.md`: create an empty dedicated schema, apply `prisma/fresh-install/baseline.sql`, mark only the 34 pre-baseline historical migrations as applied, then run `npx prisma migrate deploy` for later forward migrations. The old migration history cannot be replayed from empty because `20261117082146_add_razorpay_payment_fields` alters `Order` before the later `20261117133000_add_orders` creates it. Do not work around that on a business or production database.

The MySQL integration test refuses any target except the dedicated disposable MariaDB 11.4 verification schema. Run it with the isolated database URL exported in both variables (local elevated networking may be required for Prisma):

```sh
export CUSTOMER_OTP_TEST_DATABASE_URL='mysql://<test-user>:<test-password>@127.0.0.1:33318/skk_otp_mariadb114_verified_test'
export DATABASE_URL="$CUSTOMER_OTP_TEST_DATABASE_URL"
NODE_OPTIONS='--conditions=react-server --import tsx' node --test tests/customer-otp.mysql.integration.test.ts
```

For normal unit and regression tests, leave `CUSTOMER_OTP_TEST_DATABASE_URL` unset; the DB integration test is skipped unless the dedicated URL is explicitly set. Never point these setup commands at the business database. Production migration and environment activation are separate release steps requiring an operator-managed backup and deployment window.

## Provider use and spending

The app allows up to three sends and two retries per phone in a rolling 15-minute window, adds a 60-second resend cooldown, applies IP limits only through a configured trusted proxy header, and has a global daily cap of 100 sends by default. These are application controls and do not replace provider controls. Verify proxy overwrite behavior before changing MSG91 Captcha settings. Admin usage reads the Widget analytics SMS total; its documented response does not provide charges or wallet balance, so those values remain labeled unavailable. No card details or auto-recharge are added. [MSG91 Widget analytics](https://docs.msg91.com/en/otp-widget/widget-analytic), [MSG91 wallet recharge instructions](https://msg91.com/help/credits/how-to-add-funds).

## HostyCare proxy and release procedure

`APP_BASE_URL` must be the exact HTTPS storefront origin. `TRUSTED_PROXY_IP_HEADER` must remain empty until HostyCare confirms which header its trusted reverse proxy overwrites. If it confirms `X-Real-IP`, set `TRUSTED_PROXY_IP_HEADER=x-real-ip`; if it confirms `X-Forwarded-For`, set `TRUSTED_PROXY_IP_HEADER=x-forwarded-for`. Confirm by sending test requests with a spoofed inbound header and checking server-side logs/limits show the proxy's canonical client IP, never the supplied value. Do not log raw phone numbers, access tokens, OTP codes or the Authkey while checking. Without an explicitly trusted header, OTP limits still apply per phone; IP limits are omitted.

On release, take and verify a restorable database backup, deploy the application with OTP still disabled, apply the additive migrations through the deployment's database release process, verify Prisma migration status and schema diff against the intended production database, then configure provider values and keep the feature toggle off until a controlled operator smoke check. Enable the server master switch and mobile OTP setting only after the template, trusted proxy behavior, email-login alternative, and checkout continuation have been confirmed. To roll back, first disable OTP in admin and set `CUSTOMER_OTP_ENABLED=false`, redeploy the prior application build if required, and leave the additive columns/tables in place. Do not reverse or drop OTP schema objects while customer records may contain OTP identities; restore a database backup only under the store's recovery procedure.
