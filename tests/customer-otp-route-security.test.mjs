import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const verifyRoute = read("../src/app/api/customer/otp/verify/route.ts");
const requestRoute = read("../src/app/api/customer/otp/request/route.ts");
const activityRoute = read("../src/app/api/customer/otp/activity/route.ts");
const adminRoute = read("../src/app/api/admin/customer-otp/route.ts");
const credentialRoute = read("../src/app/api/customer/account/credentials/route.ts");
const paymentRoute = read("../src/app/api/payments/create-order/route.ts");
const productDetail = read("../src/components/product-detail.tsx");
const checkout = read("../src/components/checkout-customer-form.tsx");
const customerAuthUi = read("../src/components/customer-auth.tsx");
const customerAdminPage = read("../src/app/admin/(protected)/customers/page.tsx");
const customerAccountPage = read("../src/app/account/page.tsx");
const checkoutPreview = read("../src/app/api/checkout/preview/route.ts");
const paymentStatus = read("../src/app/api/payments/status/route.ts");
const customerAccountRoute = read("../src/app/api/customer/account/route.ts");
const customerDashboard = read("../src/components/customer-account.tsx");
const recoveryOrderMatcher = read("../src/lib/payments/match-recovery-order.ts");

test("OTP verify requires same-origin input, the runtime feature flag, provider verification, and verified identifier equality", () => {
  assert.match(verifyRoute, /isValidRequestOrigin\(request\)/);
  assert.match(verifyRoute, /customerOtpEnabled\(\)/);
  assert.match(verifyRoute, /verifyMsg91Otp\(widgetId, requestId, otp/);
  assert.match(verifyRoute, /verifyMsg91AccessToken\(accessToken, authKey/);
  assert.match(verifyRoute, /tokenHash: msg91ConsumedTokenHash\(accessToken\)/);
  assert.doesNotMatch(verifyRoute, /body\.verified\s*===?\s*true/);
  assert.match(verifyRoute, /customerOtpAccessToken\.create/);
  assert.match(verifyRoute, /tx\.customerOtpAccessToken\.create/);
  assert.match(verifyRoute, /sessionVersion: \{ increment: 1 \}/);
  const verifiedOwnerLookup = verifyRoute.indexOf("where: { normalizedPhone: phone, mobileVerifiedAt: { not: null } }");
  const legacyLookup = verifyRoute.indexOf("SELECT id FROM Customer");
  assert.ok(verifiedOwnerLookup >= 0 && legacyLookup > verifiedOwnerLookup);
  assert.match(verifyRoute, /ORDER BY \(mobileVerifiedAt IS NOT NULL\) DESC, \(normalizedPhone = \$\{phone\}\) DESC, id ASC/);
});

test("OTP send gate applies server-side number/IP/global counters and cooldowns", () => {
  assert.match(requestRoute, /customerRateAllowed\(`otp-\$\{action\}-phone`/);
  assert.match(requestRoute, /trustedClientIp\(request\)/);
  assert.match(requestRoute, /customerRateCooldownAllowed\("otp-resend-cooldown"/);
  assert.match(requestRoute, /customerOtpEnabled\(\)/);
  assert.match(requestRoute, /sendMsg91Otp|retryMsg91Otp/);
  assert.match(requestRoute, /msg91PendingRequestHash/);
  assert.match(requestRoute, /customerRateAllowed\("otp-global-daily"/);
  assert.match(requestRoute, /`otp-\$\{action\}-aggregate`/);
  assert.ok(requestRoute.indexOf("if (!phoneAllowed || !ipAllowed)") < requestRoute.indexOf("const aggregateAllowed ="));
  assert.ok(requestRoute.indexOf("if (!cooldownAllowed)") < requestRoute.indexOf("const aggregateAllowed ="));
  assert.ok(requestRoute.indexOf("if (!aggregateAllowed)") < requestRoute.indexOf('customerRateAllowed("otp-global-daily"'));
  assert.match(activityRoute, /otp-client-failure-aggregate/);
  assert.match(verifyRoute, /customerRateAllowed\("otp-verify-aggregate", "all", 500/);
  assert.doesNotMatch(requestRoute, /NEXT_PUBLIC_MSG91|loadScript|otp-widget/);
});

test("recovery rate limits use configured trusted IPs and global fallbacks without trusting forwarding headers", () => {
  const forgotPassword = read("../src/app/api/customer/forgot-password/route.ts");
  const resetPassword = read("../src/app/api/customer/reset-password/route.ts");
  const resendVerification = read("../src/app/api/customer/resend-verification/route.ts");
  const adminForgotPassword = read("../src/app/api/admin/forgot-password/route.ts");
  const adminResetPassword = read("../src/app/api/admin/reset-password/route.ts");
  const customerLogin = read("../src/app/api/customer/login/route.ts");
  const customerRegistration = read("../src/app/api/customer/register/route.ts");
  for (const source of [forgotPassword, resetPassword, resendVerification, adminForgotPassword, adminResetPassword]) {
    assert.match(source, /trustedClientIp\(request\)/);
    assert.doesNotMatch(source, /headers\.get\(["']x-forwarded-for/i);
  }
  assert.match(forgotPassword, /reset-request-aggregate/);
  assert.match(resendVerification, /verify-aggregate/);
  assert.match(customerLogin, /login-aggregate/);
  assert.match(customerRegistration, /register-aggregate/);
  assert.doesNotMatch(customerLogin, /trustedClientIp\(request\)\s*\|\|\s*["']unknown/);
  assert.doesNotMatch(customerRegistration, /trustedClientIp\(request\)\s*\|\|\s*["']unknown/);
});

test("OTP-dependent customers receive an admin warning before mobile OTP can be disabled", () => {
  assert.match(adminRoute, /otpDependentCustomers/);
  const settings = read("../src/components/admin/customer-otp-settings.tsx");
  assert.match(settings, /window\.confirm/);
  assert.match(settings, /otpDependentCustomers/);
});

test("mobile-only customers can add credentials through an authenticated session and must verify email", () => {
  assert.match(credentialRoute, /getCurrentCustomer\(\)/);
  assert.match(credentialRoute, /isValidRequestOrigin\(request\)/);
  assert.match(credentialRoute, /customerVerificationToken\.create/);
  assert.match(credentialRoute, /sendVerificationEmail/);
  assert.match(credentialRoute, /strongCustomerPassword/);
  assert.doesNotMatch(credentialRoute, /console\.(?:log|error).*token/i);
});

test("mobile login supports consented name-free OTP signup and email registration offers OTP when mobile is already linked", () => {
  assert.match(customerAuthUi, /setOtpOpen\(true\)/);
  assert.match(customerAuthUi, /"Welcome\."/);
  assert.match(customerAuthUi, /Sign in or create an account with your mobile number\./);
  assert.doesNotMatch(customerAuthUi, /otpName|otpEmail|newLoginCustomer|new customers only/);
  assert.match(customerAuthUi, /termsAccepted: otpTerms/);
  assert.match(customerAuthUi, /Sign in with Mobile OTP/);
  assert.match(customerAuthUi, /Terms of Service/);
  assert.match(customerAuthUi, /Privacy Policy/);
  assert.match(customerAuthUi, /mode === "login" && otpOpen \? null/);
  assert.match(customerAuthUi, /router\.replace\(checkoutReturn \|\| "\/account"\)/);
});

test("new OTP customers remain visible in the Admin Customers account query", () => {
  assert.match(customerAdminPage, /prisma\.customer\.findMany/);
  assert.match(customerAdminPage, /normalizedPhone/);
  assert.match(customerAdminPage, /mobileVerifiedAt/);
});

test("account page allows verified mobile sessions while keeping unverified email-only accounts gated", () => {
  assert.match(customerAccountPage, /if \(!customer\.emailVerifiedAt && !customer\.mobileVerifiedAt\)/);
  assert.match(customerAccountPage, /if \(!customer\) redirect\("\/login\?returnTo=%2Faccount"\)/);
});

test("mobile-only checkout keeps verified identity and saves shipping details without overwriting real names", () => {
  const saveDetails = read("../src/lib/checkout/save-customer-details.ts");
  const orderValidation = read("../src/lib/checkout/order-validation.ts");
  const meRoute = read("../src/app/api/customer/me/route.ts");
  assert.match(verifyRoute, /MOBILE_CUSTOMER_NAME_PLACEHOLDER/);
  assert.match(verifyRoute, /REGEXP_REPLACE/);
  assert.match(saveDetails, /where: \{ id: customerId, name: MOBILE_CUSTOMER_NAME_PLACEHOLDER \}/);
  assert.doesNotMatch(saveDetails, /normalizedPhone|mobileVerifiedAt/);
  assert.match(saveDetails, /data: \{ name: details\.name \}/);
  assert.match(orderValidation, /z\.union\(\[z\.literal\(""\), z\.email\(\)/);
  assert.match(paymentRoute, /saveCheckoutCustomerDetails\(tx, customer\.id/);
  assert.match(paymentRoute, /customerId: customer\.id/);
  assert.match(meRoute, /name: customer\.name === MOBILE_CUSTOMER_NAME_PLACEHOLDER \? ""/);
  assert.match(customerAdminPage, /Name provided at checkout/);
});

test("checkout stores optional contact email without changing account credentials and recovers a verified unpaid attempt", () => {
  assert.match(checkout, /Email Address \(Optional\)/);
  assert.doesNotMatch(checkout, /Email Address \(Optional\)[\s\S]{0,180}required/);
  assert.match(paymentRoute, /customerEmail: parsed\.data\.customer\.email\.trim\(\)\.toLowerCase\(\)/);
  assert.doesNotMatch(checkoutPreview, /Checkout email must match your signed-in account/);
  assert.match(checkout, /sessionStorage\.setItem\(draftStorageKey, JSON\.stringify\(customer\)\)/);
  assert.match(checkout, /pollDelays = \[800, 1600, 3200, 6400, 12000\]/);
  assert.match(checkout, /retryReady \? "Retry Payment"/);
  assert.match(checkout, /Razorpay confirms no payment was captured/);
  assert.match(paymentStatus, /canRetryRazorpayOrder/);
  assert.match(paymentStatus, /subtotalPaise:/);
  assert.match(paymentStatus, /order\.customerId === customer\.id/);
  assert.match(paymentStatus, /razorpay\.orders\.all\(\{ receipt: order\.orderNumber/);
  assert.match(paymentStatus, /matchRecoveryProviderOrder/);
  assert.match(recoveryOrderMatcher, /notes\.checkoutKey === input\.checkoutKey/);
  assert.match(recoveryOrderMatcher, /notes\.internalOrderId === input\.internalOrderId/);
  assert.match(customerAccountRoute, /checkoutKey: true/);
  assert.match(customerDashboard, /fetch\("\/api\/payments\/status"/);
  assert.match(customerDashboard, /Payment unsuccessful\. Razorpay confirms the order is unpaid and retryable/);
});

test("activity endpoint accepts only masked failure metadata and is feature-gated", () => {
  assert.match(activityRoute, /customerOtpEnabled\(\)/);
  assert.match(activityRoute, /recordOtpActivity\(phone, "failure", "client_otp_verification"\)/);
  assert.doesNotMatch(activityRoute, /accessToken|otpCode|authkey|session/i);
});

test("admin OTP API authorizes both operations and emits only configuration booleans and masked activity", () => {
  assert.equal((adminRoute.match(/getCurrentAdmin\(\)/g) ?? []).length, 2);
  assert.match(adminRoute, /isValidRequestOrigin\(request\)/);
  assert.match(adminRoute, /customerOtpEnabled: parsed\.data\.enabled/);
  assert.doesNotMatch(adminRoute, /MSG91_AUTH_KEY\s*[:,}]|NEXT_PUBLIC_MSG91_TOKEN_AUTH\s*[:,}]|accessToken|passwordHash/);
  assert.match(adminRoute, /maskedPhone/);
});

test("payment order endpoint rejects guests before Razorpay/order creation", () => {
  const guard = paymentRoute.indexOf("const customer = await getCurrentCustomer()");
  const razorpay = paymentRoute.indexOf("const razorpay = getRazorpayClient()");
  assert.ok(guard >= 0 && razorpay > guard);
  assert.match(paymentRoute.slice(guard, razorpay), /if \(!customer\).*status: 401/s);
});

test("Buy Now stores product, quantity and selected variant before returning to Buy Now-only checkout", () => {
  const button = productDetail.match(/buyNow\(p\.id,quantity,selectedVariant\?\.id\);router\.push\("\/checkout\?buyNow=1"\)/);
  assert.ok(button);
  assert.match(checkout, /buyNowOnly \? "\/checkout\?buyNow=1" : "\/checkout"/);
  assert.match(checkout, /mode: buyNowOnly \? "buy-now" : "cart"/);
});
