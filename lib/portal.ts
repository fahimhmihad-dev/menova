export const STAGES = ["Consultation", "Design", "Development", "Content", "Review", "Live"] as const;
export type Stage = (typeof STAGES)[number];

export type Project = {
  id: string; owner_id: string; title: string; package_name: string | null;
  stage: Stage; stage_dates: Record<string, string> | null; next_step: string | null;
  preview_url: string | null; live_url: string | null; client_admin_url: string | null;
  domain: string | null; domain_expiry: string | null; hosting_expiry: string | null;
  quote_total: number; created_at: string; updated_at: string;
};
export type Payment = { id: string; project_id: string; owner_id: string; amount: number; method: string | null; note: string | null; paid_at: string; created_at: string };
export type Ticket = { id: string; project_id: string | null; owner_id: string; subject: string; status: "open" | "replied" | "resolved"; created_at: string; updated_at: string };
export type TicketMessage = { id: string; ticket_id: string; owner_id: string; sender: "client" | "admin"; body: string; attachment_url: string | null; created_at: string };
export type PortalFile = { id: string; project_id: string | null; owner_id: string; name: string; path: string; size: number | null; mime: string | null; source: "client" | "menova"; created_at: string };
export type PortalNotification = { id: string; owner_id: string; title: string; body: string | null; kind: string; is_read: boolean; created_at: string };
export type Feedback = { id: string; project_id: string; owner_id: string; action: "approved" | "change_requested"; note: string | null; created_at: string };

export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
export const fmtDate = (d?: string | null) => d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
export const daysLeft = (d?: string | null) => d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) : null;
export const stageIndex = (s?: string | null) => Math.max(0, STAGES.indexOf((s || "Consultation") as Stage));
