"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, Save, Printer, MessageCircle, History, FilePlus2 } from "lucide-react";
import "./billing-manager.css";

type Item = { name: string; sku: string; hsn: string; quantity: number; price: number };
type Invoice = {
  id: string; invoiceNumber: string; customerName?: string | null;
  customerPhone?: string | null; subtotal: string; discountAmount: string;
  gstAmount: string; totalAmount: string; createdAt: string;
  shopName: string; shopPhone?: string | null; shopAddress?: string | null;
  shopGstin?: string | null; discountType?: string; discountValue?: string; gstRate?: string; paymentMethod?: string; paymentStatus?: string; notes?: string | null; items: Array<{ productName: string; productSku?: string | null; quantity: string; unitPrice: string; totalPrice: string }>;
};

const blankItem = (): Item => ({ name: "", sku: "", hsn: "", quantity: 1, price: 0 });

type DropdownOption = { value: string; label: string };

function BillingDropdown({ value, onChange, options }: {
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 200 });

  function toggleMenu() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const menuHeight = Math.min(options.length * 48 + 12, 220);
    const spaceBelow = window.innerHeight - rect.bottom;
    const showAbove = spaceBelow < menuHeight + 12 && rect.top > spaceBelow;
    const width = Math.min(rect.width, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));

    setPosition({
      top: showAbove ? Math.max(12, rect.top - menuHeight - 8) : rect.bottom + 8,
      left,
      width
    });
    setOpen(true);
  }

  const selected = options.find(option => option.value === value);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="skad-premium-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <span>{selected?.label || "Select option"}</span>
        <span className="skad-premium-select-arrow">⌄</span>
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <>
          <button
            type="button"
            className="skad-premium-select-backdrop"
            aria-label="Close dropdown"
            onClick={() => setOpen(false)}
          />
          <div
            className="skad-premium-select-menu"
            role="listbox"
            style={{
              top: position.top,
              left: position.left,
              width: position.width
            }}
          >
            {options.map(option => (
              <button
                type="button"
                role="option"
                aria-selected={value === option.value}
                key={option.value}
                className={`skad-premium-select-option ${value === option.value ? "active" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{option.label}</span>
                {value === option.value && <span>✓</span>}
              </button>
            ))}
          </div>
        </>,
        document.body
      )}
    </>
  );
}



export default function BillingManager() {
  const [items, setItems] = useState<Item[]>([blankItem()]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [shopName, setShopName] = useState("Srikalahasti Kalamkari");
  const [shopPhone, setShopPhone] = useState("");
  const [shopAddress, setShopAddress] = useState("");
  const [shopGstin, setShopGstin] = useState("");
  const [discountType, setDiscountType] = useState("PERCENT");
  const [discountValue, setDiscountValue] = useState(0);
  const [gstRate, setGstRate] = useState(0);
  const [gstInclusive, setGstInclusive] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentStatus, setPaymentStatus] = useState("PAID");
  const [notes, setNotes] = useState("");
  const [format, setFormat] = useState<"A4" | "THERMAL">("A4");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const subtotal = useMemo(() => items.reduce((s, i) => s + Math.max(0, i.quantity) * Math.max(0, i.price), 0), [items]);
  const discount = Math.min(subtotal, discountType === "PERCENT" ? subtotal * Math.min(100, Math.max(0, discountValue)) / 100 : Math.max(0, discountValue));
  const taxable = subtotal - discount;
  const gst = gstInclusive ? (gstRate ? taxable - taxable / (1 + gstRate / 100) : 0) : taxable * gstRate / 100;
  const total = gstInclusive ? taxable : taxable + gst;

  async function loadHistory() {
    try {
      const res = await fetch("/api/admin/billing", { credentials: "same-origin" });
      if (res.ok) {
        const data = await res.json();
        setInvoices(data.invoices || []);
      }
    } catch { /* history is optional until the connection is restored */ }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadHistory(); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function updateItem(index: number, key: keyof Item, value: string) {
    setItems(current => current.map((item, i) => i === index ? {
      ...item,
      [key]: key === "name" || key === "sku" || key === "hsn" ? value : Math.max(0, Number(value) || 0),
    } : item));
  }

  function resetForm() {
    setItems([blankItem()]);
    setCustomerName("");
    setCustomerPhone("");
    setDiscountType("PERCENT");
    setDiscountValue(0);
    setGstRate(0);
    setGstInclusive(false);
    setPaymentMethod("CASH");
    setPaymentStatus("PAID");
    setNotes("");
    setSavedInvoice(null);
    setEditingId(null);
    setMessage("");
  }

  async function saveInvoice() {
    if (!items.some(i => i.name.trim() && i.quantity > 0)) {
      setMessage("Please enter at least one product name, quantity and price.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(editingId ? `/api/admin/billing/${editingId}` : "/api/admin/billing", {
        method: editingId ? "PUT" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.filter(i => i.name.trim()),
          customerName, customerPhone, discountType, discountValue,
          gstRate, gstInclusive, paymentMethod, paymentStatus, amountPaid: total,
          notes, shopName, shopPhone, shopAddress, shopGstin,
          themeId: document.documentElement.dataset.theme || "default",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to save invoice");
      setSavedInvoice(data.invoice);
      setEditingId(null);
      setMessage(editingId ? "Invoice updated successfully." : "Invoice saved successfully.");
      await loadHistory();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save invoice");
    } finally {
      setBusy(false);
    }
  }

  function editInvoice(invoice: Invoice) {
    setEditingId(invoice.id);
    setItems(invoice.items.map(i => ({
      name: i.productName,
      sku: i.productSku || "",
      hsn: "",
      quantity: Number(i.quantity),
      price: Number(i.unitPrice),
    })));
    setCustomerName(invoice.customerName || "");
    setCustomerPhone(invoice.customerPhone || "");
    setShopName(invoice.shopName || "");
    setShopPhone(invoice.shopPhone || "");
    setShopAddress(invoice.shopAddress || "");
    setShopGstin(invoice.shopGstin || "");
    setDiscountType(invoice.discountType || "PERCENT");
    setDiscountValue(Number(invoice.discountValue || 0));
    setGstRate(Number(invoice.gstRate || 0));
    setPaymentMethod(invoice.paymentMethod || "CASH");
    setPaymentStatus(invoice.paymentStatus || "PAID");
    setNotes(invoice.notes || "");
    setSavedInvoice(null);
    setMessage(`Editing ${invoice.invoiceNumber}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteInvoice(invoice: Invoice) {
    if (!window.confirm(`Delete invoice ${invoice.invoiceNumber}? This cannot be undone.`)) return;
    try {
      const res = await fetch(`/api/admin/billing/${invoice.id}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to delete invoice");
      if (savedInvoice?.id === invoice.id) setSavedInvoice(null);
      if (editingId === invoice.id) resetForm();
      setMessage("Invoice deleted successfully.");
      await loadHistory();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to delete invoice");
    }
  }

  function printBill(invoice?: Invoice) {
    if (invoice) setSavedInvoice(invoice);
    window.setTimeout(() => window.print(), 100);
  }

  function shareWhatsApp(invoice: Invoice) {
    const lines = [
      `Invoice: ${invoice.invoiceNumber}`,
      `Shop: ${invoice.shopName}`,
      `Customer: ${invoice.customerName || "Customer"}`,
      ...invoice.items.map(i => `${i.productName} x ${i.quantity} = ₹${Number(i.totalPrice).toFixed(2)}`),
      `Total: ₹${Number(invoice.totalAmount).toFixed(2)}`,
      "Thank you for shopping with us!",
    ];
    const phone = (invoice.customerPhone || "").replace(/\D/g, "");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`, "_blank", "noopener,noreferrer");
  }

  const displayedItems = savedInvoice ? savedInvoice.items.map(i => ({
    name: i.productName, sku: i.productSku || "", quantity: Number(i.quantity),
    price: Number(i.unitPrice), lineTotal: Number(i.totalPrice),
  })) : items.map(i => ({ ...i, lineTotal: i.quantity * i.price }));

  return (
    <div className="skad-billing">
      <div className="skad-billing-heading no-print">
        <div>
          <p className="skad-billing-eyebrow">SALES & INVOICES</p>
          <h1>Manual Billing</h1>
          <p>Create customer bills without changing website products or inventory.</p>
        </div>
        <button className="skad-billing-secondary" onClick={resetForm}><FilePlus2 size={17}/> New bill</button>
      </div>

      <div className="skad-billing-layout no-print">
        <section className="skad-billing-form">
          <div className="skad-billing-card">
            <h2>Shop details</h2>
            <div className="skad-billing-fields">
              <label>Shop name<input value={shopName} onChange={e => setShopName(e.target.value)} /></label>
              <label>GSTIN<input value={shopGstin} onChange={e => setShopGstin(e.target.value)} placeholder="Optional" /></label>
              <label>Shop phone<input value={shopPhone} onChange={e => setShopPhone(e.target.value)} /></label>
              <label className="wide">Shop address<textarea value={shopAddress} onChange={e => setShopAddress(e.target.value)} rows={2} /></label>
            </div>
          </div>

          <div className="skad-billing-card">
            <h2>Customer details</h2>
            <div className="skad-billing-fields">
              <label>Customer name<input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Customer name" /></label>
              <label>WhatsApp / phone<input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="10-digit mobile number" inputMode="tel" /></label>
            </div>
          </div>

          <div className="skad-billing-card">
            <div className="skad-billing-card-title"><h2>Bill items</h2><button className="skad-billing-secondary small" onClick={() => setItems(v => [...v, blankItem()])}><Plus size={16}/> Add item</button></div>
            {items.map((item, index) => (
              <div className="skad-billing-item" key={index}>
                <label className="item-name">Product / description<input value={item.name} onChange={e => updateItem(index, "name", e.target.value)} placeholder="Product name or service" /></label>
                <label>SKU<input value={item.sku} onChange={e => updateItem(index, "sku", e.target.value)} placeholder="Optional" /></label>
                <label>HSN<input value={item.hsn} onChange={e => updateItem(index, "hsn", e.target.value)} placeholder="Optional" /></label>
                <label>Qty<input type="number" min="0.001" step="0.001" value={item.quantity} onChange={e => updateItem(index, "quantity", e.target.value)} /></label>
                <label>Rate (₹)<input type="number" min="0" step="0.01" value={item.price} onChange={e => updateItem(index, "price", e.target.value)} /></label>
                <div className="skad-billing-line-total"><small>Amount</small><strong>₹{(item.quantity * item.price).toFixed(2)}</strong></div>
                <button className="skad-billing-remove" aria-label="Remove item" onClick={() => setItems(v => v.length > 1 ? v.filter((_, i) => i !== index) : [blankItem()])}><Trash2 size={17}/></button>
              </div>
            ))}
          </div>

          <div className="skad-billing-card">
            <h2>Discount, GST & payment</h2>
            <div className="skad-billing-fields">
              <label>Discount type<BillingDropdown value={discountType} onChange={setDiscountType} options={[{value:"PERCENT",label:"Percentage (%)"},{value:"AMOUNT",label:"Fixed amount (₹)"}]} /></label>
              <label>Discount value<input type="number" min="0" value={discountValue} onChange={e => setDiscountValue(Math.max(0, Number(e.target.value) || 0))} /></label>
              <label>GST rate (%)<input type="number" min="0" max="100" value={gstRate} onChange={e => setGstRate(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} /></label>
              <label>GST calculation<BillingDropdown value={gstInclusive ? "inclusive" : "exclusive"} onChange={value => setGstInclusive(value === "inclusive")} options={[{value:"exclusive",label:"Add GST on top"},{value:"inclusive",label:"Price includes GST"}]} /></label>
              <label>Payment method<BillingDropdown value={paymentMethod} onChange={setPaymentMethod} options={[{value:"CASH",label:"Cash"},{value:"UPI",label:"UPI"},{value:"CARD",label:"Card"},{value:"BANK_TRANSFER",label:"Bank transfer"},{value:"OTHER",label:"Other"}]} /></label>
              <label>Payment status<BillingDropdown value={paymentStatus} onChange={setPaymentStatus} options={[{value:"PAID",label:"Paid"},{value:"PENDING",label:"Pending"},{value:"PARTIAL",label:"Partially paid"}]} /></label>
              <label className="wide">Notes<textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional notes" /></label>
            </div>
          </div>

          <div className="skad-billing-card skad-billing-total-card">
            <div className="skad-billing-total-row"><span>Subtotal</span><strong>₹{subtotal.toFixed(2)}</strong></div>
            <div className="skad-billing-total-row"><span>Discount</span><strong>− ₹{discount.toFixed(2)}</strong></div>
            <div className="skad-billing-total-row"><span>GST {gstInclusive ? "(included)" : ""}</span><strong>₹{gst.toFixed(2)}</strong></div>
            <div className="skad-billing-grand-total"><span>Grand total</span><strong>₹{total.toFixed(2)}</strong></div>
            {message && <p className="skad-billing-message" role="status">{message}</p>}
            <button className="skad-billing-primary" onClick={saveInvoice} disabled={busy}><Save size={17}/>{busy ? "Saving..." : editingId ? "Update invoice" : "Save invoice"}</button>
            {editingId && <button className="skad-billing-secondary" onClick={resetForm}>Cancel edit</button>}
          </div>
        </section>

        <aside className="skad-billing-history">
          <div className="skad-billing-card">
            <h2><History size={18}/> Recent invoices</h2>
            {invoices.length === 0 && <p className="skad-billing-muted">Saved invoices will appear here.</p>}
            {invoices.map(invoice => (
              <div className="skad-billing-history-row" key={invoice.id}>
                <button className="skad-billing-history-open" onClick={() => setSavedInvoice(invoice)}>
                  <strong>{invoice.invoiceNumber}</strong>
                  <small>{invoice.customerName || "Walk-in customer"} · {new Date(invoice.createdAt).toLocaleDateString("en-IN")}</small>
                  <b>₹{Number(invoice.totalAmount).toFixed(2)}</b>
                </button>
                <button className="skad-billing-icon-button" aria-label="Edit invoice" title="Edit invoice" onClick={() => editInvoice(invoice)}>Edit</button>
                <button className="skad-billing-icon-button" aria-label="Print invoice" title="Print invoice" onClick={() => printBill(invoice)}><Printer size={16}/></button>
                <button className="skad-billing-icon-button" aria-label="Delete invoice" title="Delete invoice" onClick={() => deleteInvoice(invoice)}><Trash2 size={16}/></button>
              </div>
            ))}
          </div>
        </aside>
      </div>

      {savedInvoice && (
        <div className="skad-billing-preview">
          <div className="skad-billing-preview-actions no-print">
            <div><strong>Invoice {savedInvoice.invoiceNumber}</strong><span>Saved invoice preview</span></div>
            <label>Print format<select value={format} onChange={e => setFormat(e.target.value as "A4" | "THERMAL")}><option value="A4">A4 invoice</option><option value="THERMAL">80mm thermal</option></select></label>
            <button className="skad-billing-primary" onClick={() => printBill()}><Printer size={17}/> Print / PDF</button>
            <button className="skad-billing-whatsapp" onClick={() => shareWhatsApp(savedInvoice)}><MessageCircle size={17}/> WhatsApp</button>
          </div>
          <article className={`skad-invoice-paper ${format === "THERMAL" ? "thermal" : ""}`} id="skad-invoice-paper">
            <header className="skad-pdf-header">
              <div className="skad-pdf-brand">
                <span className="skad-pdf-overline">HANDCRAFTED • AUTHENTIC • ELEGANT</span>
                <h1>{savedInvoice.shopName}</h1>
                {savedInvoice.shopAddress && <p>{savedInvoice.shopAddress}</p>}
                {savedInvoice.shopPhone && <p>Phone: {savedInvoice.shopPhone}</p>}
                {savedInvoice.shopGstin && <p>GSTIN: {savedInvoice.shopGstin}</p>}
              </div>
              <div className="skad-pdf-invoice-meta">
                <span className="skad-pdf-tax-label">TAX INVOICE</span>
                <strong>{savedInvoice.invoiceNumber}</strong>
                <span>Invoice date</span>
                <b>{new Date(savedInvoice.createdAt).toLocaleDateString("en-IN")}</b>
              </div>
            </header>

            <div className="skad-pdf-gold-rule" />

            <section className="skad-pdf-billto">
              <div>
                <span className="skad-pdf-section-label">BILLED TO</span>
                <h3>{savedInvoice.customerName || "Walk-in Customer"}</h3>
                {savedInvoice.customerPhone && <p>{savedInvoice.customerPhone}</p>}
              </div>
              <div className="skad-pdf-copy-label">CUSTOMER COPY</div>
            </section>

            <div className="skad-pdf-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Description</th>
                    <th>Qty</th>
                    <th>Rate</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedItems.map((item, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td className="skad-pdf-product">{item.name}</td>
                      <td>{item.quantity}</td>
                      <td>₹{item.price.toFixed(2)}</td>
                      <td className="skad-pdf-amount">₹{item.lineTotal.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <section className="skad-pdf-bottom">
              <div className="skad-pdf-payment">
                <span className="skad-pdf-section-label">PAYMENT DETAILS</span>
                <p><span>Method</span><strong>{(savedInvoice.paymentMethod || "CASH").replace("_", " ")}</strong></p>
                <p><span>Status</span><strong className="skad-pdf-payment-status">{savedInvoice.paymentStatus || "PAID"}</strong></p>
                {savedInvoice.notes && (
                  <div className="skad-pdf-notes">
                    <span>Notes</span>
                    <p>{savedInvoice.notes}</p>
                  </div>
                )}
              </div>

              <div className="skad-pdf-totals">
                <div><span>Subtotal</span><b>₹{Number(savedInvoice.subtotal).toFixed(2)}</b></div>
                <div><span>Discount</span><b>− ₹{Number(savedInvoice.discountAmount).toFixed(2)}</b></div>
                <div><span>GST</span><b>₹{Number(savedInvoice.gstAmount).toFixed(2)}</b></div>
                <div className="skad-pdf-grand">
                  <span>Grand Total</span>
                  <strong>₹{Number(savedInvoice.totalAmount).toFixed(2)}</strong>
                </div>
              </div>
            </section>

            <footer className="skad-pdf-footer">
              <div>
                <strong>Thank you for choosing us!</strong>
                <p>We appreciate your support for authentic handloom craftsmanship.</p>
              </div>
              <div className="skad-pdf-signature">
                <span>For {savedInvoice.shopName}</span>
                <div />
                <small>Authorised Signature</small>
              </div>
            </footer>
            <div className="skad-pdf-bottom-line">THANK YOU • VISIT AGAIN</div>
          </article>
        </div>
      )}
    </div>
  );
}
