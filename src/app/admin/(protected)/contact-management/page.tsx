"use client";

import { useEffect, useState } from "react";
import type { ContactConfiguration } from "@/lib/contact-configuration";
import "./contact-management.css";

type Form = {
  contactPhone: string;
  whatsappNumber: string;
  contactEmail: string;
  configuration: ContactConfiguration;
};

export default function ContactManagementPage() {
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const dirty = !!form && JSON.stringify(form) !== saved;

  async function load() {
    setError("");
    try {
      const response = await fetch(
        "/api/admin/contact-management",
        { cache: "no-store" }
      );
      if (!response.ok) throw new Error("Unable to load contact settings.");
      const data = await response.json() as Form;
      setForm(data);
      setSaved(JSON.stringify(data));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Loading failed.");
    }
  }

  useEffect(() => {
    let active = true;

    async function initialLoad() {
      setError("");
      try {
        const response = await fetch(
          "/api/admin/contact-management",
          { cache: "no-store" }
        );
        if (!response.ok) throw new Error("Unable to load contact settings.");
        const data = await response.json() as Form;
        if (!active) return;
        setForm(data);
        setSaved(JSON.stringify(data));
      } catch (e) {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Loading failed.");
      }
    }

    void initialLoad();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  function update<K extends keyof Form>(key: K, value: Form[K]) {
    setForm(previous => previous ? {
      ...previous, [key]: value
    } : previous);
    setMessage("");
  }

  function configure(
    change: (value: ContactConfiguration) => void
  ) {
    setForm(previous => {
      if (!previous) return previous;
      const next = structuredClone(previous);
      change(next.configuration);
      return next;
    });
    setMessage("");
  }

  async function save() {
    if (!form || saving || !dirty) return;
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        "/api/admin/contact-management",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.issues?.map(
            (issue: { field: string; message: string }) =>
              `${issue.field}: ${issue.message}`
          ).join(" | ") || data.error || "Save failed."
        );
      }
      setSaved(JSON.stringify(form));
      setMessage("Contact settings saved successfully.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  if (!form) return (
    <main className="skcm">
      <h1>Contact Management</h1>
      <p>{error || "Loading contact settings..."}</p>
      {error && <button onClick={load}>Retry</button>}
    </main>
  );

  const c = form.configuration;

  return (
    <main className="skcm">
      <header className="skcm-heading">
        <small>ADMINISTRATION / BUSINESS PROFILE</small>
        <h1>Contact Management</h1>
        <p>Manage contact numbers, stores, social links and business registration.</p>
      </header>

      <fieldset disabled={saving} className="skcm-fieldset">

        <section className="skcm-card">
          <h2>Primary Contact</h2>
          <div className="skcm-grid">
            <label>Call Our Team
              <input type="tel" value={form.contactPhone}
                onChange={e => update("contactPhone", e.target.value)} />
            </label>
            <label>WhatsApp Number
              <input type="tel" value={form.whatsappNumber}
                onChange={e => update("whatsappNumber", e.target.value)} />
            </label>
            <label>Contact Email
              <input type="email" value={form.contactEmail}
                onChange={e => update("contactEmail", e.target.value)} />
            </label>
            <label>General Business Hours
              <input value={c.hours}
                onChange={e => configure(v => { v.hours = e.target.value; })} />
            </label>
          </div>
        </section>

        <section className="skcm-card">
          <div className="skcm-row">
            <h2>Contact Numbers</h2>
            <button onClick={() => configure(v => v.phones.push(""))}>
              + Add Number
            </button>
          </div>
          {c.phones.map((number, i) => (
            <div className="skcm-row" key={i}>
              <input type="tel" aria-label={`Contact number ${i + 1}`}
                value={number}
                onChange={e => configure(v => { v.phones[i] = e.target.value; })} />
              <button className="skcm-danger"
                onClick={() => configure(v => v.phones.splice(i, 1))}>
                Remove
              </button>
            </div>
          ))}
        </section>

        <section className="skcm-card">
          <div className="skcm-row">
            <h2>Store Locations ({c.stores.length})</h2>
            <button onClick={() => configure(v => v.stores.push({
              id: crypto.randomUUID(),
              name: "New Store",
              address: "",
              phones: [],
              map: "",
              hours: v.hours,
              visible: false,
            }))}>+ Add Store</button>
          </div>

          {c.stores.map((store, i) => (
            <article className="skcm-item" key={store.id}>
              <div className="skcm-row">
                <h3>{store.name || "New Store"}</h3>
                <label className="skcm-toggle">
                  <input type="checkbox" checked={store.visible}
                    onChange={e => configure(v => {
                      v.stores[i].visible = e.target.checked;
                    })} />
                  {store.visible ? "Visible" : "Hidden"}
                </label>
              </div>

              <div className="skcm-grid">
                <label>Store Name
                  <input value={store.name}
                    onChange={e => configure(v => {
                      v.stores[i].name = e.target.value;
                    })} />
                </label>
                <label>Working Days & Timings
                  <input value={store.hours}
                    placeholder="Mon–Sat, 10 AM–8 PM"
                    onChange={e => configure(v => {
                      v.stores[i].hours = e.target.value;
                    })} />
                </label>
                <label>Store Address
                  <textarea rows={3} value={store.address}
                    onChange={e => configure(v => {
                      v.stores[i].address = e.target.value;
                    })} />
                </label>
                <label>Google Maps URL
                  <input type="url" value={store.map}
                    onChange={e => configure(v => {
                      v.stores[i].map = e.target.value;
                    })} />
                </label>
              </div>

              <div className="skcm-row">
                <h4>Store Phone Numbers</h4>
                <button onClick={() => configure(v => {
                  v.stores[i].phones.push("");
                })}>+ Add Number</button>
              </div>

              {store.phones.map((number, j) => (
                <div className="skcm-row" key={j}>
                  <input type="tel" value={number}
                    aria-label={`Store phone ${j + 1}`}
                    onChange={e => configure(v => {
                      v.stores[i].phones[j] = e.target.value;
                    })} />
                  <button className="skcm-danger"
                    onClick={() => configure(v => {
                      v.stores[i].phones.splice(j, 1);
                    })}>Remove</button>
                </div>
              ))}

              <button className="skcm-danger"
                onClick={() => {
                  if (window.confirm(`Delete ${store.name}?`)) {
                    configure(v => v.stores.splice(i, 1));
                  }
                }}>Delete Store</button>
            </article>
          ))}
        </section>

        <section className="skcm-card">
          <div className="skcm-row">
            <h2>Social Media Links</h2>
            <button onClick={() => configure(v => v.socials.push({
              id: crypto.randomUUID(),
              name: "New Platform",
              url: "",
              visible: false,
            }))}>+ Add Platform</button>
          </div>

          {c.socials.map((social, i) => (
            <article className="skcm-item" key={social.id}>
              <div className="skcm-grid">
                <label>Platform Name
                  <input value={social.name}
                    onChange={e => configure(v => {
                      v.socials[i].name = e.target.value;
                    })} />
                </label>
                <label>Profile URL
                  <input type="url" value={social.url}
                    onChange={e => configure(v => {
                      v.socials[i].url = e.target.value;
                    })} />
                </label>
              </div>
              <div className="skcm-row">
                <label className="skcm-toggle">
                  <input type="checkbox" checked={social.visible}
                    onChange={e => configure(v => {
                      v.socials[i].visible = e.target.checked;
                    })} />
                  Show on website
                </label>
                <button className="skcm-danger"
                  onClick={() => configure(v => v.socials.splice(i, 1))}>
                  Remove Platform
                </button>
              </div>
            </article>
          ))}
        </section>

        <section className="skcm-card">
          <h2>Business Registration</h2>
          <div className="skcm-grid">
            <label>GSTIN
              <input value={c.gstin}
                onChange={e => configure(v => { v.gstin = e.target.value; })} />
            </label>
            <label>GI Registration
              <input value={c.gi}
                onChange={e => configure(v => { v.gi = e.target.value; })} />
            </label>
            <label className="skcm-toggle">
              <input type="checkbox" checked={c.showGstin}
                onChange={e => configure(v => { v.showGstin = e.target.checked; })} />
              Show GSTIN
            </label>
            <label className="skcm-toggle">
              <input type="checkbox" checked={c.showGi}
                onChange={e => configure(v => { v.showGi = e.target.checked; })} />
              Show GI Registration
            </label>
          </div>
        </section>

        {error && <p className="skcm-error" role="alert">{error}</p>}
        {message && <p className="skcm-success" role="status">{message}</p>}

        <div className="skcm-save">
          <span>{dirty ? "Unsaved changes" : "All changes saved"}</span>
          <button disabled={!dirty || saving}
            onClick={() => {
              setForm(JSON.parse(saved));
              setError("");
              setMessage("");
            }}>Discard Changes</button>
          <button className="skcm-primary"
            disabled={!dirty || saving}
            onClick={save}>
            {saving ? "Saving..." : "Save Contact Settings"}
          </button>
        </div>

      </fieldset>
    </main>
  );
}
