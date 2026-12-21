"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Item = { description: string; price: string; qty: string };
type Invoice = {
  id: string;
  clientName: string; clientAddress: string; clientPhone: string;
  date: string; invoiceNo: string; currency: "৳" | "$";
  items: Item[]; taxPct: string; discount: string; paid: string;
  bankName: string; accountName: string; accountNumber: string; notes: string;
};

const LS_KEY = "menova-invoices";

function today() { return new Date().toISOString().slice(0, 10); }
function autoNo() {
  const d = new Date();
  return `INV-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(Math.floor(1000 + Math.random() * 9000))}`;
}
function blank(): Invoice {
  return {
    id: "", clientName: "", clientAddress: "", clientPhone: "",
    date: today(), invoiceNo: autoNo(), currency: "৳",
    items: [{ description: "", price: "", qty: "1" }],
    taxPct: "0", discount: "", paid: "",
    bankName: "", accountName: "", accountNumber: "", notes: "",
  };
}
const num = (v: string) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const fmt = (cur: string, n: number) =>
  `${cur}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function fmtDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "long", day: "2-digit", year: "numeric" });
}

type PaymentInfo = { bankName: string; accountName: string; accountNumber: string };

export default function AdminInvoice() {
  const [inv, setInv] = useState<Invoice>(blank);
  const [saved, setSaved] = useState<Invoice[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [localPending, setLocalPending] = useState<Invoice[]>([]);
  const paymentDefault = useRef<PaymentInfo>({ bankName: "", accountName: "", accountNumber: "" });
  const previewRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);

  async function api(body?: Record<string, unknown>) {
    const res = await fetch("/api/admin/invoices", body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : undefined);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Invoice request failed");
    return data;
  }

  useEffect(() => {
    (async () => {
      let local: Invoice[] = [];
      try { local = JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch { local = []; }
      try {
        const data = await api();
        if (data.paymentInfo) {
          paymentDefault.current = data.paymentInfo;
          setInv((p) => (p.bankName || p.accountName || p.accountNumber ? p : { ...p, ...data.paymentInfo }));
        }
        let list: Invoice[] = data.invoices ?? [];
        if (Array.isArray(local) && local.length) {
          // One-time import of browser-saved invoices, then clear local copy.
          const imported = await api({ action: "import", invoices: local });
          list = [...(imported.invoices ?? []), ...list];
          localStorage.removeItem(LS_KEY);
          setMsg(`Imported ${local.length} browser-saved invoice(s) to Supabase ✓`);
        }
        setSaved(list);
      } catch (e) {
        if (Array.isArray(local) && local.length) setLocalPending(local);
        setMsg(e instanceof Error ? e.message : "Could not load saved invoices");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function newInvoice() {
    setInv({ ...blank(), ...paymentDefault.current });
    setMsg("");
  }

  useEffect(() => {
    const el = previewRef.current; if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / 794));
    update();
    const ro = new ResizeObserver(update); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const set = (patch: Partial<Invoice>) => setInv((p) => ({ ...p, ...patch }));
  const setItem = (i: number, patch: Partial<Item>) =>
    setInv((p) => ({ ...p, items: p.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));

  const totals = useMemo(() => {
    const subtotal = inv.items.reduce((s, it) => s + num(it.price) * num(it.qty), 0);
    const discount = Math.min(num(inv.discount), subtotal);
    const tax = (subtotal - discount) * (num(inv.taxPct) / 100);
    const total = subtotal - discount + tax;
    const paid = num(inv.paid);
    return { subtotal, discount, tax, total, paid, due: total - paid };
  }, [inv]);

  async function saveInvoice() {
    setBusy(true);
    try {
      const data = await api({ action: "save", invoice: inv });
      const record = data.invoice as Invoice;
      setSaved((list) => list.some((s) => s.id === record.id)
        ? list.map((s) => (s.id === record.id ? record : s))
        : [record, ...list]);
      paymentDefault.current = { bankName: record.bankName, accountName: record.accountName, accountNumber: record.accountNumber };
      setInv(record); setMsg(`Saved to Supabase ✓ ${record.invoiceNo}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Save failed");
    } finally { setBusy(false); }
  }
  async function deleteInvoice(id: string) {
    if (!window.confirm("Delete this saved invoice?")) return;
    setBusy(true);
    try {
      await api({ action: "delete", id });
      setSaved((list) => list.filter((s) => s.id !== id));
      if (inv.id === id) newInvoice();
      setMsg("Deleted ✓");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Delete failed");
    } finally { setBusy(false); }
  }
  async function importLocal() {
    setBusy(true);
    try {
      const data = await api({ action: "import", invoices: localPending });
      setSaved((list) => [...(data.invoices ?? []), ...list]);
      localStorage.removeItem(LS_KEY);
      setMsg(`Imported ${localPending.length} browser-saved invoice(s) to Supabase ✓`);
      setLocalPending([]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Import failed");
    } finally { setBusy(false); }
  }

  const cur = inv.currency;
  const payLines = [
    inv.bankName && `Bank: ${inv.bankName}`,
    inv.accountName && `Account Name: ${inv.accountName}`,
    inv.accountNumber && `Account Number : ${inv.accountNumber}`,
  ].filter(Boolean) as string[];

  return (
    <div className="invWrap">
      <style>{INV_CSS}</style>

      <div className="adminCard invForm">
        <h2>Invoice Generator</h2>
        <p style={{ color: "var(--gray)" }}>Fill the form, preview updates live. Print / Download PDF gives an exact A4 invoice. Saved invoices are stored in Supabase — available on any device.</p>
        {msg && <p className="formMsg">{msg}</p>}
        {localPending.length > 0 && (
          <p className="formMsg">{localPending.length} invoice(s) saved in this browser are not in Supabase yet.{" "}
            <button type="button" className="btn btnOutline" disabled={busy} onClick={importLocal}>Import to Supabase</button>
          </p>
        )}

        <div className="row2">
          <label>Client name<input value={inv.clientName} placeholder="Client / business name" onChange={(e) => set({ clientName: e.target.value })} /></label>
          <label>Client phone<input value={inv.clientPhone} placeholder="+8801XXXXXXXXX" onChange={(e) => set({ clientPhone: e.target.value })} /></label>
        </div>
        <label>Client address<textarea rows={2} value={inv.clientAddress} placeholder="Address" onChange={(e) => set({ clientAddress: e.target.value })} /></label>
        <div className="row2">
          <label>Date<input type="date" value={inv.date} onChange={(e) => set({ date: e.target.value })} /></label>
          <label>Invoice no.<input value={inv.invoiceNo} onChange={(e) => set({ invoiceNo: e.target.value })} /></label>
        </div>
        <label>Currency
          <select value={inv.currency} onChange={(e) => set({ currency: e.target.value as Invoice["currency"] })}>
            <option value="৳">৳ Taka (BDT)</option>
            <option value="$">$ Dollar (USD)</option>
          </select>
        </label>

        <h2>Items</h2>
        {inv.items.map((it, i) => (
          <div key={i} className="invItemRow">
            <label>Description<input value={it.description} placeholder="e.g. eCommerce website development" onChange={(e) => setItem(i, { description: e.target.value })} /></label>
            <label>Price<input type="number" min="0" step="any" value={it.price} placeholder="0.00" onChange={(e) => setItem(i, { price: e.target.value })} /></label>
            <label>Qty<input type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></label>
            <button type="button" className="btn btnOutline invDel" disabled={inv.items.length <= 1}
              onClick={() => setInv((p) => ({ ...p, items: p.items.filter((_, j) => j !== i) }))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn btnOutline" onClick={() => setInv((p) => ({ ...p, items: [...p.items, { description: "", price: "", qty: "1" }] }))}>+ Add item</button>

        <div className="row2">
          <label>Tax %<input type="number" min="0" step="any" value={inv.taxPct} onChange={(e) => set({ taxPct: e.target.value })} /></label>
          <label>Discount ({cur})<input type="number" min="0" step="any" value={inv.discount} placeholder="0.00" onChange={(e) => set({ discount: e.target.value })} /></label>
        </div>
        <label>Paid amount ({cur}) — due is calculated automatically<input type="number" min="0" step="any" value={inv.paid} placeholder="0.00" onChange={(e) => set({ paid: e.target.value })} /></label>

        <h2>Payment information</h2>
        <label>Bank / method<input value={inv.bankName} placeholder="e.g. bKash / Nagad / bank name" onChange={(e) => set({ bankName: e.target.value })} /></label>
        <div className="row2">
          <label>Account name<input value={inv.accountName} onChange={(e) => set({ accountName: e.target.value })} /></label>
          <label>Account number<input value={inv.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} /></label>
        </div>
        <label>Notes<textarea rows={2} value={inv.notes} placeholder="Optional note shown on the invoice" onChange={(e) => set({ notes: e.target.value })} /></label>

        <div className="invActions">
          <button type="button" className="btn btnAccent" onClick={() => window.print()}>🖨 Print / Download PDF</button>
          <button type="button" className="btn btnOutline" disabled={busy} onClick={saveInvoice}>{busy ? "Saving…" : "Save invoice"}</button>
          <button type="button" className="btn btnOutline" onClick={newInvoice}>+ New invoice</button>
        </div>

        {saved.length > 0 && <>
          <h2>Saved invoices</h2>
          {saved.map((s) => (
            <div key={s.id} className="invSavedRow">
              <span><b>{s.invoiceNo}</b> · {s.clientName || "—"} · {fmtDate(s.date)}</span>
              <span className="invSavedBtns">
                <button type="button" className="btn btnOutline" onClick={() => { setInv(s); setMsg(""); }}>Load</button>
                <button type="button" className="btn btnOutline" onClick={() => deleteInvoice(s.id)}>Delete</button>
              </span>
            </div>
          ))}
        </>}
      </div>

      <div className="invPreviewCol" ref={previewRef}>
        <div className="invScaleBox" style={{ height: 1123 * scale }}>
          <div className="invSheet" style={{ transform: `scale(${scale})` }}>
            <div className="invStripeGrey" /><div className="invStripeBlue" />
            <div className="invVertical">INVOICE</div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="invWatermark" src="/brand/icon.webp" alt="" />
            <div className="invContent">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="invLogo" src="/brand/logo.webp" alt="Menova — Born To Build" />
              <div className="invMeta">
                <div>
                  <div className="invBilledLabel">BILLED TO</div>
                  <div className="invClient">{inv.clientName || "Client Name"}</div>
                  {inv.clientAddress && <div className="invClientSub">{inv.clientAddress}</div>}
                  {inv.clientPhone && <div className="invClientSub">{inv.clientPhone}</div>}
                </div>
                <div className="invMetaRight">
                  <div>{fmtDate(inv.date)}</div>
                  <div className="invNo">INVOICE NO. {inv.invoiceNo}</div>
                </div>
              </div>

              <table className="invTable">
                <thead><tr><th>DESCRIPTION</th><th className="r">PRICE</th><th className="c">QTY</th><th className="r">TOTAL</th></tr></thead>
                <tbody>
                  {inv.items.map((it, i) => (
                    <tr key={i}>
                      <td>{it.description || "—"}</td>
                      <td className="r">{fmt(cur, num(it.price))}</td>
                      <td className="c">{it.qty || "0"}</td>
                      <td className="r">{fmt(cur, num(it.price) * num(it.qty))}</td>
                    </tr>
                  ))}
                  <tr className="invSum"><td colSpan={3} className="r">Subtotal</td><td className="r">{fmt(cur, totals.subtotal)}</td></tr>
                  {totals.discount > 0 && <tr className="invSum"><td colSpan={3} className="r">Discount</td><td className="r">−{fmt(cur, totals.discount)}</td></tr>}
                  {num(inv.taxPct) > 0 && <tr className="invSum"><td colSpan={3} className="r">Tax ({num(inv.taxPct)}%)</td><td className="r">{fmt(cur, totals.tax)}</td></tr>}
                  <tr className="invSum invGrand"><td colSpan={3} className="r">Total</td><td className="r">{fmt(cur, totals.total)}</td></tr>
                  {totals.paid > 0 && <>
                    <tr className="invSum"><td colSpan={3} className="r">Paid</td><td className="r">{fmt(cur, totals.paid)}</td></tr>
                    <tr className="invSum invGrand"><td colSpan={3} className="r">Due</td><td className="r">{fmt(cur, totals.due)}</td></tr>
                  </>}
                </tbody>
              </table>

              {inv.notes && <p className="invNotes">{inv.notes}</p>}
              <div className="invThanks">THANK YOU</div>

              <div className="invFooter">
                <div>
                  <div className="invFootLabel">MENOVA</div>
                  <div>Monipur, Gazipur</div>
                  <div>+8809678932287</div>
                  <div>contact@menovabuilds.com</div>
                </div>
                <div className="invPay">
                  <div className="invFootLabel">PAYMENT INFORMATION</div>
                  {payLines.length ? payLines.map((l, i) => <div key={i}>{l}</div>) : <div>—</div>}
                </div>
              </div>
            </div>
            <div className="invBottomBar" />
          </div>
        </div>
      </div>
    </div>
  );
}

const INV_CSS = `
.adminMain:has(.invWrap){max-width:1440px}
.invWrap{display:grid;grid-template-columns:minmax(330px,440px) 1fr;gap:22px;align-items:start}
@media(max-width:1020px){.invWrap{grid-template-columns:1fr}}
.invForm select{padding:11px 12px;border:1px solid var(--line);border-radius:10px;font:inherit;background:#fff;color:var(--ink)}
html[data-theme="dark"] .invForm select{background:#102a42;color:#eef4fa;border-color:#1f415e}
.invItemRow{display:grid;grid-template-columns:1fr 110px 70px 40px;gap:10px;align-items:end}
.invDel{width:40px;height:42px;padding:0}
.invActions{display:grid;gap:10px}
.invActions .btn{width:100%}
.invSavedRow{display:flex;justify-content:space-between;gap:10px;align-items:center;border:1px solid var(--line);border-radius:12px;padding:10px 14px;flex-wrap:wrap}
.invSavedBtns{display:flex;gap:8px}
.invSavedBtns .btn{width:auto;padding:7px 14px}
.invPreviewCol{position:sticky;top:20px;min-width:0}
@media(max-width:1020px){.invPreviewCol{position:static}}
.invScaleBox{position:relative;overflow:hidden;border-radius:6px;box-shadow:0 18px 50px rgba(15,47,74,.18)}
.invSheet{position:absolute;top:0;left:0;width:794px;height:1123px;background:#fff;color:#111;transform-origin:top left;overflow:hidden;font-family:Inter,"Hind Siliguri",system-ui,sans-serif}
.invStripeBlue{position:absolute;top:0;right:0;width:430px;height:96px;background:#1c73a4;clip-path:polygon(38% 0,100% 0,100% 72%,72% 72%,52% 38%,0 38%)}
.invStripeGrey{position:absolute;top:0;right:0;width:520px;height:130px;background:#d8d8d8;clip-path:polygon(46% 0,62% 0,82% 46%,100% 46%,100% 100%,88% 100%,62% 58%,18% 58%)}
.invVertical{position:absolute;left:-58px;top:50%;transform:translateY(-50%) rotate(180deg);writing-mode:vertical-rl;font-size:168px;font-weight:800;letter-spacing:.04em;color:#f4c0ae;line-height:1;user-select:none}
.invWatermark{position:absolute;left:50%;top:52%;transform:translate(-50%,-50%);width:560px;opacity:.055;pointer-events:none}
.invContent{position:relative;padding:118px 64px 0 150px;display:flex;flex-direction:column;height:100%;box-sizing:border-box}
.invLogo{height:66px;width:auto;align-self:flex-start}
.invMeta{display:flex;justify-content:space-between;gap:30px;margin-top:34px}
.invBilledLabel{font-weight:800;font-size:15px;letter-spacing:.02em}
.invClient{font-size:17px;margin-top:4px}
.invClientSub{font-size:15px;color:#222;white-space:pre-line}
.invMetaRight{font-size:16px;padding-top:26px;text-align:left;white-space:nowrap}
.invNo{font-weight:800;margin-top:6px}
.invTable{width:100%;border-collapse:collapse;margin-top:52px;font-size:16px}
.invTable th{background:#000;color:#fff;text-align:left;font-size:17px;letter-spacing:.02em;padding:22px 18px}
.invTable td{padding:26px 18px;border-bottom:1.5px solid #9a9a9a;vertical-align:top}
.invTable .r{text-align:right}.invTable .c{text-align:center}
.invTable .invSum td{padding:20px 18px}
.invGrand td{font-weight:700}
.invNotes{margin-top:26px;font-size:14.5px;color:#333;white-space:pre-line}
.invThanks{margin-top:auto;text-align:right;font-size:46px;font-weight:800;letter-spacing:.01em;padding-bottom:34px}
.invFooter{display:flex;justify-content:space-between;gap:30px;font-size:15.5px;padding-bottom:64px}
.invFootLabel{font-weight:800;margin-bottom:5px}
.invPay{text-align:right}
.invBottomBar{position:absolute;bottom:0;right:64px;width:250px;height:16px;background:#1c73a4}
@media print{
  @page{size:A4;margin:0}
  body *{visibility:hidden!important}
  .invSheet,.invSheet *{visibility:visible!important}
  .invSheet{position:fixed!important;top:0;left:0;width:210mm;height:297mm;transform:none!important;box-shadow:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .invScaleBox{box-shadow:none;overflow:visible;height:auto!important}
}
`;
