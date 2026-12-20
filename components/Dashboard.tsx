"use client";
import { useCallback, useEffect, useState } from "react";
import { BrandSpinner } from "./BrandLoader";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { optimizeImageToWebP } from "@/lib/image";
import { ensureProfileStore } from "./AuthForm";

type Store = { id: string; name: string; phone: string | null; address: string | null; plan: string };
type Product = { id: string; name: string; price: number; stock: number; image_url: string | null };
const TABS = ["Dashboard", "Products", "Orders", "Customers", "Analytics", "Settings"] as const;
type Tab = (typeof TABS)[number];

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState("");
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [msg, setMsg] = useState("");
  // product form
  const [pName, setPName] = useState(""); const [pPrice, setPPrice] = useState("");
  const [pStock, setPStock] = useState("0"); const [pImage, setPImage] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  // settings form
  const [sName, setSName] = useState(""); const [sPhone, setSPhone] = useState(""); const [sAddress, setSAddress] = useState("");

  const load = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) { setSetupError("Dashboard is not set up yet. Please contact Menova support."); setLoading(false); return; }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { window.location.href = "/login"; return; }
    const user = session.user;
    setUserId(user.id); setEmail(user.email || "");
    const meta = user.user_metadata || {};
    await ensureProfileStore(sb, user.id, meta.name || "", meta.store_name || "", user.email || "");
    const { data: stores, error } = await sb.from("stores").select("*").eq("owner_id", user.id).limit(1);
    if (error) {
      setSetupError("Your store space is being prepared. Please try again in a little while, or contact Menova support.");
      setLoading(false); return;
    }
    const st = (stores?.[0] as Store) || null;
    setStore(st);
    if (st) { setSName(st.name); setSPhone(st.phone || ""); setSAddress(st.address || ""); }
    const { data: prods } = await sb.from("products").select("*").eq("owner_id", user.id).order("created_at", { ascending: false });
    setProducts((prods as Product[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const sb = getBrowserSupabase();
    const { data: sub } = sb?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") window.location.href = "/login";
    }) || { data: null };
    return () => sub?.subscription.unsubscribe();
  }, [load]);

  async function logout() {
    await getBrowserSupabase()?.auth.signOut();
    window.location.href = "/";
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    const sb = getBrowserSupabase(); if (!sb || !store) return;
    setSaving(true); setMsg("");
    try {
      let imageUrl: string | null = null;
      if (pImage) {
        const optimized = await optimizeImageToWebP(pImage, { maxDimension: 1200 });
        const path = `${userId}/${Date.now()}-${optimized.file.name}`;
        const { error: upErr } = await sb.storage.from("menova-images").upload(path, optimized.file, { contentType: "image/webp" });
        if (upErr) throw new Error("Image upload failed: " + upErr.message);
        imageUrl = sb.storage.from("menova-images").getPublicUrl(path).data.publicUrl;
      }
      const { data, error } = await sb.from("products").insert({
        store_id: store.id, owner_id: userId, name: pName.trim(),
        price: Number(pPrice) || 0, stock: Number(pStock) || 0, image_url: imageUrl,
      }).select().single();
      if (error) throw error;
      setProducts([data as Product, ...products]);
      setPName(""); setPPrice(""); setPStock("0"); setPImage(null);
      setMsg("Product added ✓");
    } catch (err) { setMsg(err instanceof Error ? err.message : "Could not add product."); }
    finally { setSaving(false); }
  }

  async function deleteProduct(id: string) {
    const sb = getBrowserSupabase(); if (!sb) return;
    const { error } = await sb.from("products").delete().eq("id", id);
    if (!error) setProducts(products.filter((p) => p.id !== id));
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const sb = getBrowserSupabase(); if (!sb || !store) return;
    setSaving(true); setMsg("");
    const { error } = await sb.from("stores").update({ name: sName.trim(), phone: sPhone.trim() || null, address: sAddress.trim() || null }).eq("id", store.id);
    setSaving(false);
    if (error) setMsg("Could not save: " + error.message);
    else { setStore({ ...store, name: sName.trim(), phone: sPhone, address: sAddress }); setMsg("Saved ✓"); }
  }

  if (loading) return <main className="dashLoading"><BrandSpinner size={42} /><p>Loading your dashboard…</p></main>;
  if (setupError) return (
    <main className="dashLoading">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="logoImg" src="/brand/logo.webp" alt="Menova" />
      <p>{setupError}</p><button className="btn btnAccent" onClick={logout}>Logout</button>
    </main>
  );

  const checklist: [string, boolean, Tab][] = [
    ["Create store profile", Boolean(store?.phone || store?.address), "Settings"],
    ["Add your first product", products.length > 0, "Products"],
    ["Connect payment (bKash / Nagad / EPS)", false, "Settings"],
    ["Connect courier (Pathao / Steadfast)", false, "Settings"],
  ];

  return (
    <main className="dashShell">
      <aside className="dashSide">
        <a href="/" aria-label="Menova home">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImgDark" src="/brand/logo-dark.webp" alt="Menova — Born To Build" /></a>
        <nav>{TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <div className="dashSideFoot">
          <span className="planBadge">{!store?.plan || store.plan === "trial" ? "Custom project" : `${store.plan} package`}</span>
          <small>{email}</small>
          <button className="btn btnOutline" onClick={logout}>Logout</button>
        </div>
      </aside>
      <section className="dashBody">
        <header className="dashTop">
          <div><h1>{store?.name || "My Store"}</h1><p>{tab}</p></div>
          <span className="planBadge">{!store?.plan || store.plan === "trial" ? "Custom project" : `${store.plan} package`}</span>
        </header>
        {msg && <p className="authNotice" role="status">{msg}</p>}

        {tab === "Dashboard" && <>
          <div className="kpis">
            {[["Total sales", "৳0"], ["Orders", "0"], ["Products", String(products.length)], ["Visitors", "0"]].map(([k, v]) =>
              <div key={k}><small>{k}</small><strong>{v}</strong></div>)}
          </div>
          <article className="card dashCard">
            <h3>Setup checklist</h3>
            <ul className="checkList">
              {checklist.map(([label, done, go]) => (
                <li key={label}><span className={done ? "checkDone" : "checkTodo"}>{done ? "✓" : "○"}</span>
                  <span style={{ flex: 1 }}>{label}</span>
                  {!done && <button className="textLink" style={{ margin: 0 }} onClick={() => setTab(go)}>Start →</button>}
                </li>))}
            </ul>
            <p className="sub left" style={{ margin: "14px 0 0" }}>Payment and courier connection will open here soon — Menova team will help you set them up.</p>
          </article>
        </>}

        {tab === "Products" && <>
          <article className="card dashCard">
            <h3>Add product</h3>
            <form onSubmit={addProduct} className="authForm dashForm">
              <label>Product name<input required value={pName} onChange={(e) => setPName(e.target.value)} placeholder="e.g. Premium Panjabi" /></label>
              <div className="formRow">
                <label>Price (৳)<input required type="number" min="0" value={pPrice} onChange={(e) => setPPrice(e.target.value)} placeholder="1450" /></label>
                <label>Stock<input type="number" min="0" value={pStock} onChange={(e) => setPStock(e.target.value)} /></label>
              </div>
              <label>Image (auto WebP)<input type="file" accept="image/*" onChange={(e) => setPImage(e.target.files?.[0] || null)} /></label>
              <button className="btn btnAccent" disabled={saving}>{saving ? <><BrandSpinner /> Saving…</> : "Add product"}</button>
            </form>
          </article>
          {products.length === 0
            ? <article className="card dashCard emptyState"><h3>No products yet</h3><p>Add your first product above — it will show here.</p></article>
            : <div className="productGrid">{products.map((p) => (
                <article className="card productCard" key={p.id}>
                  {p.image_url
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={p.image_url} alt={p.name} />
                    : <div className="productNoImg">Menova</div>}
                  <h4>{p.name}</h4><p>৳{Number(p.price).toLocaleString()} · Stock {p.stock}</p>
                  <button className="textLink" style={{ margin: 0, color: "#b3261e" }} onClick={() => deleteProduct(p.id)}>Delete</button>
                </article>))}</div>}
        </>}

        {tab === "Orders" && <article className="card dashCard emptyState"><h3>No orders yet</h3><p>When customers order from your store, orders will appear here.</p></article>}
        {tab === "Customers" && <article className="card dashCard emptyState"><h3>No customers yet</h3><p>Your customers will appear here after their first order.</p></article>}
        {tab === "Analytics" && <article className="card dashCard emptyState"><h3>No data yet</h3><p>Sales and visitor analytics will show here once your store gets traffic.</p></article>}

        {tab === "Settings" && (
          <article className="card dashCard">
            <h3>Store settings</h3>
            <form onSubmit={saveSettings} className="authForm dashForm">
              <label>Store name<input required value={sName} onChange={(e) => setSName(e.target.value)} /></label>
              <label>Phone<input value={sPhone} onChange={(e) => setSPhone(e.target.value)} placeholder="01XXXXXXXXX" /></label>
              <label>Address<input value={sAddress} onChange={(e) => setSAddress(e.target.value)} placeholder="Shop address" /></label>
              <button className="btn btnAccent" disabled={saving}>{saving ? <><BrandSpinner /> Saving…</> : "Save"}</button>
            </form>
            <p className="sub left" style={{ margin: "16px 0 0" }}>Payment (bKash/Nagad/EPS) and courier (Pathao/Steadfast) connection coming soon.</p>
          </article>
        )}
      </section>
    </main>
  );
}
