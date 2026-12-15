import "server-only";

import Razorpay from "razorpay";

export type RazorpayMode = "test" | "live";

export function getRazorpayMode(): RazorpayMode {
  const mode = process.env.RAZORPAY_MODE;

  if (mode !== "test" && mode !== "live") {
    throw new Error("Razorpay mode must be test or live.");
  }

  if (mode === "test") {
    let hostname = "";

    try {
      hostname = new URL(process.env.APP_BASE_URL || "").hostname;
    } catch {
      throw new Error("Test mode requires a valid local APP_BASE_URL.");
    }

    if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname)) {
      throw new Error("Razorpay test mode is restricted to localhost.");
    }
  }

  return mode;
}

function getRazorpayCredentials() {
  const mode = getRazorpayMode();
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const expectedPrefix = mode === "test" ? "rzp_test_" : "rzp_live_";

  if (!keyId?.startsWith(expectedPrefix) || !keySecret) {
    throw new Error(`Razorpay ${mode.toUpperCase()} credentials are missing or invalid.`);
  }

  return { keyId, keySecret };
}

export function getRazorpayClient() {
  const { keyId, keySecret } = getRazorpayCredentials();

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

export function getRazorpayPublicKey() {
  return getRazorpayCredentials().keyId;
}
