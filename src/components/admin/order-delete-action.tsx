"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

export default function OrderDeleteAction({
  orderId,
  orderNumber,
  eligible,
}: {
  orderId: string;
  orderNumber: string;
  eligible: boolean;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function removeOrder() {
    if (!eligible || deleting) return;

    const confirmed = window.confirm(
      `Permanently delete order ${orderNumber}?\n\nThis removes the order, its items and payment-attempt records. This action cannot be undone.`
    );
    if (!confirmed) return;

    setDeleting(true);
    setError("");

    try {
      const response = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}`,
        { method: "DELETE", credentials: "same-origin" }
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Unable to delete order");
      }

      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 5, justifyItems: "start" }}>
      <button
        type="button"
        onClick={removeOrder}
        disabled={!eligible || deleting}
        title={
          eligible
            ? "Permanently delete this order"
            : "Available after 10 days from order placement"
        }
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "9px 12px",
          borderRadius: 9,
          border: "1px solid rgba(176,65,65,.28)",
          background: eligible ? "#fff4f1" : "#f3f1ed",
          color: eligible ? "#a33d35" : "#aaa49a",
          fontSize: 12,
          fontWeight: 750,
          cursor: eligible && !deleting ? "pointer" : "not-allowed",
          opacity: eligible ? 1 : .65,
        }}
      >
        <Trash2 size={14} />
        {deleting ? "Deleting..." : "Delete"}
      </button>
      {error && (
        <small role="alert" style={{ color: "#a33d35", maxWidth: 180 }}>
          {error}
        </small>
      )}
    </div>
  );
}
