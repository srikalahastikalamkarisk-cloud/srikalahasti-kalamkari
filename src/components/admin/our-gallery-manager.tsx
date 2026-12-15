"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, useSortable, arrayMove, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ImagePlus, Video, Save, Trash2, Pencil, X, RefreshCw,
  GripVertical, Eye, EyeOff, Images, CheckCircle2,
} from "lucide-react";
import "./customer-content-actions.css";

type GalleryItem = {
  id: string;
  mediaType: "image" | "video";
  mediaUrl: string;
  posterImage: string | null;
  title: string;
  description: string | null;
  category: string;
  enabled: boolean;
  sortOrder: number;
};

const emptyForm = {
  mediaType: "image" as "image" | "video",
  mediaUrl: "",
  posterImage: "",
  title: "",
  description: "",
  category: "",
  enabled: true,
  sortOrder: 0,
};

const inputStyle = {
  width: "100%",
  padding: "12px 14px",
  border: "1px solid var(--skad-border)",
  borderRadius: 10,
  background: "var(--skad-surface)",
  color: "var(--skad-ink)",
  outline: "none",
} as const;

const buttonStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
  padding: "10px 15px",
  borderRadius: 10,
  border: "1px solid var(--skad-border)",
  background: "var(--skad-surface)",
  color: "var(--skad-ink)",
  cursor: "pointer",
  fontWeight: 600,
} as const;

function SortableGalleryItem({
  item,
  busy,
  onEdit,
  onToggle,
  onRemove,
}: {
  item: GalleryItem;
  busy: boolean;
  onEdit: (item: GalleryItem) => void;
  onToggle: (item: GalleryItem) => void;
  onRemove: (item: GalleryItem) => void;
}) {
  const {
    attributes, listeners, setNodeRef, transform, transition, isDragging,
  } = useSortable({ id: item.id });

  return (
    <article
      ref={setNodeRef}
      style={{
        background: "var(--sk-theme-card)",
        border: "1px solid var(--skad-border)",
        borderRadius: 16,
        overflow: "hidden",
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.55 : 1,
        boxShadow: isDragging ? "0 16px 40px rgba(0,0,0,.14)" : "none",
      }}
    >
      <div style={{ position: "relative", background: "var(--skad-surface)" }}>
        {item.mediaType === "image" ? (
          <img src={item.mediaUrl} alt={item.title} loading="lazy"
            style={{ width: "100%", height: 210, objectFit: "cover", display: "block" }} />
        ) : (
          <video src={item.mediaUrl} poster={item.posterImage || undefined}
            controls preload="none"
            style={{ width: "100%", height: 210, objectFit: "cover", display: "block" }} />
        )}
        <span style={{
          position: "absolute", top: 10, left: 10, padding: "5px 9px",
          borderRadius: 20, background: "rgba(0,0,0,.72)", color: "white",
          fontSize: 11, fontWeight: 700,
        }}>
          {item.mediaType === "image" ? "IMAGE" : "VIDEO"}
        </span>
        <button type="button" {...attributes} {...listeners}
          aria-label={`Drag to reorder ${item.title}`}
          style={{
            position: "absolute", top: 8, right: 8, width: 38, height: 38,
            border: 0, borderRadius: 10, background: "rgba(0,0,0,.72)",
            color: "white", display: "grid", placeItems: "center",
            cursor: "grab", touchAction: "none",
          }}>
          <GripVertical size={19} />
        </button>
      </div>
      <div style={{ padding: 15 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", overflowWrap: "anywhere" }}>{item.title}</strong>
            <span style={{ display: "block", marginTop: 5, fontSize: 12, color: "var(--skad-muted, #888)" }}>
              {item.category} · Order {item.sortOrder}
            </span>
          </div>
          <span style={{
            flexShrink: 0, fontSize: 11, fontWeight: 700, padding: "5px 8px",
            borderRadius: 20, background: item.enabled ? "#e7f7ed" : "#f1eeee",
            color: item.enabled ? "#18733b" : "#777",
          }}>
            {item.enabled ? "LIVE" : "HIDDEN"}
          </span>
        </div>
        {item.description && (
          <p style={{ fontSize: 13, opacity: .72, margin: "9px 0 0" }}>{item.description}</p>
        )}
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 14 }}>
          <button type="button" disabled={busy} style={buttonStyle} onClick={() => onEdit(item)}>
            <Pencil size={14} /> Edit
          </button>
          <button type="button" disabled={busy} style={buttonStyle} onClick={() => onToggle(item)}>
            {item.enabled ? <><EyeOff size={14} /> Hide</> : <><Eye size={14} /> Publish</>}
          </button>
          <button type="button" disabled={busy} style={{ ...buttonStyle, color: "#b42318" }}
            onClick={() => onRemove(item)}>
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </div>
    </article>
  );
}

export default function OurGalleryManager() {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [masterEnabled, setMasterEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");

  const sensors = useSensors(useSensor(PointerSensor, {
    activationConstraint: { distance: 6 },
  }));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [itemsResponse, settingResponse] = await Promise.all([
        fetch("/api/admin/our-gallery", { cache: "no-store" }),
        fetch("/api/admin/settings/our-gallery", { cache: "no-store" }),
      ]);
      if (!itemsResponse.ok || !settingResponse.ok) {
        throw new Error("Unable to load Our Gallery. Please refresh and try again.");
      }
      const [itemsData, settingData] = await Promise.all([
        itemsResponse.json(), settingResponse.json(),
      ]);
      setItems(itemsData.items ?? []);
      setMasterEnabled(Boolean(settingData.enabled));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to load gallery.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function reset() {
    setEditingId(null);
    setForm({
      ...emptyForm,
      category: "Gallery",
      sortOrder: items.length,
    });
  }

  function edit(item: GalleryItem) {
    setEditingId(item.id);
    setForm({
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl,
      posterImage: item.posterImage ?? "",
      title: item.title,
      description: item.description ?? "",
      category: item.category,
      enabled: item.enabled,
      sortOrder: item.sortOrder,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function upload(file: File) {
    setBusy(true);
    setNotice("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("mediaType", form.mediaType);
      const uploadUrl = form.mediaType === "video"
        ? "/api/admin/our-gallery/upload/video"
        : "/api/admin/our-gallery/upload";
      const response = await fetch(uploadUrl, { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Upload failed.");
      setForm(current => ({ ...current, mediaUrl: data.mediaUrl || data.image }));
      setNotice("Upload complete. Now add a title and save.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form.mediaUrl) {
      setNotice("Please upload an image or video first.");
      return;
    }
    if (!form.title.trim()) {
      setNotice("Please enter a title for this gallery item.");
      return;
    }

    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(
        editingId ? `/api/admin/our-gallery/${editingId}` : "/api/admin/our-gallery",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save item.");
      setNotice(editingId ? "Gallery item updated successfully." : "Gallery item saved successfully.");
      setEditingId(null);
      setForm({ ...emptyForm, category: "Gallery", sortOrder: items.length + 1 });
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleMaster(enabled: boolean) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/admin/settings/our-gallery", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update visibility.");
      setMasterEnabled(Boolean(data.enabled));
      setNotice(enabled ? "Our Gallery is now visible on the storefront." : "Our Gallery is hidden from the storefront.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(item: GalleryItem) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/our-gallery/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !item.enabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update item.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: GalleryItem) {
    if (!window.confirm(`Remove "${item.title}" from Our Gallery?`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/our-gallery/${item.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to delete item.");
      if (editingId === item.id) reset();
      setNotice("Gallery item removed.");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex(item => item.id === active.id);
    const newIndex = items.findIndex(item => item.id === over.id);
    const reordered = arrayMove(items, oldIndex, newIndex).map((item, index) => ({
      ...item, sortOrder: index + 1,
    }));
    setItems(reordered);
    setBusy(true);
    try {
      const response = await fetch("/api/admin/our-gallery/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: reordered.map(item => ({ id: item.id, sortOrder: item.sortOrder })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save item order.");
      setNotice("Gallery order saved.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Reorder failed.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const publishedCount = items.filter(item => item.enabled).length;

  return (
    <section style={{ padding: "clamp(16px, 3vw, 30px)", color: "var(--skad-ink)", maxWidth: 1500, margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "end", flexWrap: "wrap", gap: 16, marginBottom: 24 }}>
        <div>
          <p style={{ color: "var(--skad-accent-text)", fontWeight: 800, letterSpacing: 2, fontSize: 11 }}>STORE CONTENT STUDIO</p>
          <h1 style={{ fontSize: "clamp(27px, 4vw, 36px)", margin: "7px 0", fontFamily: "inherit" }}>Our Gallery</h1>
          <p style={{ opacity: .7, margin: 0 }}>Manage photoshoots, campaigns, collections and videos.</p>
        </div>
        <button type="button" style={buttonStyle} disabled={busy || loading} onClick={() => void load()}>
          <RefreshCw size={15} /> Refresh
        </button>
      </header>

      <div style={{
        display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
        gap: 12, marginBottom: 22,
      }}>
        {[
          { label: "Total media", value: items.length, icon: <Images size={19} /> },
          { label: "Published", value: publishedCount, icon: <Eye size={19} /> },
          { label: "Videos", value: items.filter(item => item.mediaType === "video").length, icon: <Video size={19} /> },
        ].map(stat => (
          <div key={stat.label} style={{
            padding: 17, border: "1px solid var(--skad-border)", borderRadius: 14,
            background: "var(--sk-theme-card)", display: "flex", alignItems: "center", gap: 13,
          }}>
            <span style={{ width: 42, height: 42, borderRadius: 12, display: "grid", placeItems: "center", background: "var(--skad-surface)" }}>
              {stat.icon}
            </span>
            <div>
              <strong style={{ display: "block", fontSize: 23 }}>{stat.value}</strong>
              <span style={{ fontSize: 12, opacity: .7 }}>{stat.label}</span>
            </div>
          </div>
        ))}
      </div>

      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        flexWrap: "wrap", gap: 14, padding: 18, marginBottom: 22,
        border: "1px solid var(--skad-border)", borderRadius: 15,
        background: "var(--sk-theme-card)",
      }}>
        <div>
          <strong style={{ display: "block" }}>Storefront visibility</strong>
          <span style={{ fontSize: 13, opacity: .7 }}>Control the public Our Gallery page and menu link.</span>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 700, cursor: "pointer" }}>
          <input type="checkbox" checked={masterEnabled} disabled={busy}
            onChange={e => void toggleMaster(e.target.checked)}
            style={{ width: 19, height: 19, accentColor: "var(--skad-accent)" }} />
          {masterEnabled ? "Gallery is ON" : "Gallery is OFF"}
        </label>
      </div>

      <div style={{
        display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))",
        gap: 20, alignItems: "start", marginBottom: 28,
      }}>
        <div style={{
          background: "var(--sk-theme-card)", border: "1px solid var(--skad-border)",
          borderRadius: 17, padding: "clamp(16px,2vw,23px)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 18 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 19 }}>{editingId ? "Edit gallery item" : "Add new media"}</h2>
              <p style={{ margin: "5px 0 0", fontSize: 13, opacity: .68 }}>Upload a photo or video and add its details.</p>
            </div>
            {editingId && <button type="button" style={buttonStyle} onClick={reset}><X size={14} /> Cancel</button>}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 15 }}>
            {(["image", "video"] as const).map(type => (
              <button key={type} type="button" disabled={Boolean(editingId) || busy}
                onClick={() => setForm(current => ({ ...current, mediaType: type, mediaUrl: "" }))}
                style={{
                  ...buttonStyle, padding: 13,
                  borderColor: form.mediaType === type ? "var(--skad-success)" : "var(--skad-border)",
                  background: form.mediaType === type ? "var(--skad-success)" : "var(--skad-surface)",
                  color: form.mediaType === type ? "#ffffff" : "var(--skad-ink)",
                }}>
                {type === "image" ? <ImagePlus size={17} /> : <Video size={17} />}
                {type === "image" ? "Image" : "Video"}
              </button>
            ))}
          </div>

          {!editingId && (
            <label style={{
              minHeight: 125, border: "1.5px dashed var(--skad-border)", borderRadius: 14,
              display: "flex", flexDirection: "column", alignItems: "center",
              justifyContent: "center", gap: 8, cursor: busy ? "wait" : "pointer",
              background: "var(--skad-surface)", marginBottom: 17, padding: 15, textAlign: "center",
            }}>
              <span style={{ width: 42, height: 42, display: "grid", placeItems: "center", borderRadius: 50, background: "var(--sk-theme-card)" }}>
                {form.mediaType === "image" ? <ImagePlus size={21} /> : <Video size={21} />}
              </span>
              <strong>{busy ? "Uploading..." : `Choose ${form.mediaType}`}</strong>
              <span style={{ fontSize: 12, opacity: .65 }}>
                {form.mediaType === "image" ? "Select an image file · Maximum 20 MB" : "Select a video file · Maximum 100 MB"}
              </span>
              <input type="file" disabled={busy}
                accept={form.mediaType === "image" ? "image/jpeg,image/png,image/webp" : "video/*"}
                style={{ display: "none" }}
                onChange={e => {
                  const file = e.currentTarget.files?.[0];
                  if (file) void upload(file);
                  e.currentTarget.value = "";
                }} />
            </label>
          )}

          {form.mediaUrl && (
            <div style={{ position: "relative", marginBottom: 17, borderRadius: 13, overflow: "hidden", background: "var(--skad-surface)" }}>
              {form.mediaType === "image" ? (
                <img src={form.mediaUrl} alt="Selected gallery preview"
                  style={{ display: "block", width: "100%", maxHeight: 250, objectFit: "contain" }} />
              ) : (
                <video src={form.mediaUrl} controls preload="metadata"
                  style={{ display: "block", width: "100%", maxHeight: 250 }} />
              )}
              <span style={{ display: "block", padding: "8px 12px", fontSize: 12, color: "#18733b" }}>
                <CheckCircle2 size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                Media uploaded successfully
              </span>
            </div>
          )}

          <div style={{ display: "grid", gap: 13 }}>
            <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 650 }}>
              Title <span style={{ color: "#b42318" }}>*</span>
              <input style={inputStyle} maxLength={191} placeholder="e.g. Bridal Kalamkari Photoshoot"
                value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} />
            </label>

            <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 650 }}>
              Description
              <textarea style={{ ...inputStyle, minHeight: 85, resize: "vertical" }}
                maxLength={2000} placeholder="Write a short description (optional)"
                value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} />
            </label>

            <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={form.enabled}
                onChange={e => setForm(v => ({ ...v, enabled: e.target.checked }))}
                style={{ width: 17, height: 17, accentColor: "var(--skad-accent)" }} />
              Publish this item on the storefront
            </label>

            <button type="button" disabled={busy} onClick={() => void save()}
              style={{
                ...buttonStyle, width: "100%", minHeight: 54, padding: "16px 20px", border: 0,
                borderRadius: 14, background: "var(--skad-success)", color: "#ffffff",
                fontSize: 15, fontWeight: 750, letterSpacing: ".2px",
                boxShadow: "0 6px 16px color-mix(in srgb, var(--skad-success) 24%, transparent)",
                opacity: busy ? .65 : 1,
              }}>
              <Save size={16} /> {busy ? "Please wait..." : editingId ? "Update gallery item" : "Save gallery item"}
            </button>
          </div>
        </div>

      </div>

      {notice && (
        <div role="status" style={{
          padding: "12px 15px", marginBottom: 18, borderRadius: 11,
          border: "1px solid var(--skad-border)", background: "var(--sk-theme-card)",
          fontSize: 13,
        }}>{notice}</div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", flexWrap: "wrap", gap: 12, marginBottom: 15 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 21 }}>Gallery items</h2>
          <p style={{ margin: "5px 0 0", fontSize: 13, opacity: .68 }}>Drag the grip handle to change display order.</p>
        </div>
        <span style={{ fontSize: 13, opacity: .7 }}>{items.length} items · {publishedCount} published</span>
      </div>

      {loading && <p>Loading gallery...</p>}
      {!loading && items.length === 0 && (
        <div style={{ padding: 35, textAlign: "center", border: "1px dashed var(--skad-border)", borderRadius: 16 }}>
          <Images size={32} style={{ opacity: .45, margin: "0 auto 10px" }} />
          <strong>No gallery items yet</strong>
          <p style={{ opacity: .65, fontSize: 13 }}>Upload your first image or video using the form above.</p>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,245px),1fr))", gap: 17 }}>
            {items.map(item => (
              <SortableGalleryItem key={item.id} item={item} busy={busy}
                onEdit={edit} onToggle={toggleItem} onRemove={remove} />
            ))}
          </div>
        </SortableContext>
      </DndContext>

    </section>
  );
}
