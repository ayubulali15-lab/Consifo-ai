"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function AuditForm({ business }: { business: { id: string; profileUrl?: string | null } }) {
  const router = useRouter();
  const [profileUrl, setProfileUrl] = useState(business.profileUrl ?? "");
  const [consent, setConsent] = useState(false);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function startAudit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("Audit request start ho raha hai…");
    setRunning(true);
    const auditId = crypto.randomUUID();
    try {
      const response = await fetch(`/api/dashboard/businesses/${encodeURIComponent(business.id)}/audit`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auditId, profileUrl, freeTierAiConsent: consent }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const result = await response.json() as { error?: string; status?: string; auditId?: string };
        if (!response.ok) throw new Error(result.error ?? "Audit start nahi ho paya.");
        router.push(`/dashboard/audits/${encodeURIComponent(result.auditId ?? auditId)}`);
        return;
      }
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? "Audit start nahi ho paya.");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      while (true) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value, { stream: !done });
        const lines = pending.split("\n"); pending = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const item = JSON.parse(line) as { type?: string; stage?: string; message?: string; auditId?: string };
          if (item.message) setMessage(item.message);
          if (item.type === "complete" || item.type === "incomplete") {
            router.push(`/dashboard/audits/${encodeURIComponent(item.auditId ?? auditId)}`);
            return;
          }
          if (item.type === "error") throw new Error(item.message ?? "Audit fail hua.");
        }
        if (done) break;
      }
      router.push(`/dashboard/audits/${encodeURIComponent(auditId)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audit fail hua.");
      setRunning(false);
    }
  }

  return <main className="dashboard-page">
    <header className="dashboard-header"><Link className="auth-brand" href="/">Consifo AI</Link><nav className="customer-nav"><Link href="/dashboard">Dashboard</Link><Link href="/dashboard#audits">Audit history</Link></nav></header>
    <div className="dashboard-content">
      <section className="dashboard-welcome"><div><span className="eyebrow">AUTOMATED GBP AUDIT</span><h1>Google Business Profile check</h1><p>Sirf apna Google Business Profile ya Google Maps share URL paste karein. Hum Google Maps ko scrape nahi karte.</p></div></section>
      <section className="dashboard-section"><form className="business-form" onSubmit={startAudit}>
        <label>Google Business Profile URL<input required type="url" value={profileUrl} onChange={event => setProfileUrl(event.target.value)} placeholder="https://maps.app.goo.gl/…" autoComplete="url"/></label>
        <div className="audit-data-note"><b>GBP data ki seema</b><span>Official GBP API aur aapki Google authorization abhi connected nahi hai. Isliye private profile details, review replies, rankings aur competitor data “Unavailable” dikh sakte hain. Public profile data ko hum scrape nahi karenge.</span></div>
        <div className="audit-data-note"><b>Gemini Free Tier data notice</b><span>Google ke <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Free Tier terms</a> ke mutabik prompts aur responses Google products improve karne ke liye use ho sakte hain aur human reviewers unhe dekh sakte hain. Sensitive customer data submit na karein. Consifo AI sirf generic SEO check labels aur recommendations Gemini ko bhejta hai—business identity, URLs, page content, phone ya email nahi. Paid services aur Search grounding use nahi hote.</span><label className="audit-consent"><input type="checkbox" required checked={consent} onChange={event => setConsent(event.target.checked)}/> Main notice samajh kar Gemini Free Tier analysis ki permission deta/deti hoon.</label></div>
        {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}
        {message && <p className="audit-progress" role="status" aria-live="polite">{running ? "◌ " : ""}{message}</p>}
        <div className="business-form-actions"><button className="button button-primary" type="submit" disabled={running}>{running ? "Audit chal raha hai…" : "Start automatic audit"}</button><a className="button button-outline" href="/dashboard">Cancel</a></div>
      </form></section>
    </div>
  </main>;
}
