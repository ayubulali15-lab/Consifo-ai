"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

type Business = { id: string; businessName: string; websiteUrl: string; location: string };
type ProgressEvent = { type?: string; stage?: string; message?: string; auditId?: string; report?: unknown; code?: string };

export function WebsiteAuditLauncher({ business }: { business: Business }) {
  const [websiteUrl, setWebsiteUrl] = useState(business.websiteUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(0);
  const [freeTierConsent, setFreeTierConsent] = useState(false);
  const auditIdRef = useRef("");
  const router = useRouter();

  async function pollExisting(auditId: string) {
    for (let count = 0; count < 120; count += 1) {
      await new Promise(resolve => setTimeout(resolve, 2_000));
      const response = await fetch(`/api/dashboard/businesses/${encodeURIComponent(business.id)}/seo-audit?auditId=${encodeURIComponent(auditId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Audit status read nahi ho paya.");
      const data = await response.json() as { status?: string; progress?: { attempted?: number } };
      if (data.status === "completed" || data.status === "partial" || data.status === "failed") {
        router.push(`/dashboard/audits/${encodeURIComponent(auditId)}`);
        return;
      }
      setAttempted(data.progress?.attempted ?? 0);
    }
    throw new Error("Audit abhi chal raha hai. Dashboard history se status dobara check karein.");
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setAttempted(0);
    try {
      if (!websiteUrl.trim()) throw new Error("Website URL enter karein.");
      const saveResponse = await fetch("/api/dashboard/businesses", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId: business.id, websiteUrl: websiteUrl.trim() }),
      });
      const saveResult = await saveResponse.json() as { error?: string };
      if (!saveResponse.ok) throw new Error(saveResult.error ?? "Website save nahi hua.");
      if (!auditIdRef.current) auditIdRef.current = crypto.randomUUID();
      const auditId = auditIdRef.current;
      const response = await fetch(`/api/dashboard/businesses/${encodeURIComponent(business.id)}/seo-audit`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ auditId, freeTierAiConsent: freeTierConsent }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const result = await response.json() as { error?: string; status?: string; auditId?: string };
        if (response.status === 202 && result.status === "running") {
          setMessage("Audit pehle se chal raha hai. Progress Firestore se check ho rahi hai.");
          await pollExisting(auditId);
          return;
        }
        if (!response.ok) throw new Error(result.error ?? "Audit start nahi hua.");
        router.push(`/dashboard/audits/${encodeURIComponent(auditId)}`);
        return;
      }
      if (!response.ok || !response.body) throw new Error("Audit response receive nahi hua.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      while (true) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value, { stream: !done });
        const lines = pending.split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const item = JSON.parse(line) as ProgressEvent;
          if (item.type === "progress") {
            setMessage(item.message ?? "Website audit chal raha hai.");
            const progress = item as ProgressEvent & { attempted?: number };
            setAttempted(progress.attempted ?? 0);
          }
          if (item.type === "error") throw new Error(item.message ?? "Audit fail hua.");
          if (item.type === "incomplete") throw new Error(item.message ?? "Audit adhoora raha; usage count nahi badha.");
          if (item.type === "complete") {
            auditIdRef.current = "";
            router.push(`/dashboard/audits/${encodeURIComponent(auditId)}`);
            return;
          }
        }
        if (done) break;
      }
      throw new Error("Audit stream bina completed report ke band ho gaya.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audit start nahi hua. Dobara try karein.");
    } finally { setBusy(false); }
  }

  return <main className="dashboard-page">
    <header className="dashboard-header"><Link className="auth-brand" href="/">Consifo AI</Link><Link className="audit-back-link" href="/dashboard">← Dashboard</Link></header>
    <div className="dashboard-content audit-page-content">
      <section className="audit-intro"><span className="eyebrow">REAL WEBSITE TECHNICAL SEO CHECK</span><h1>{business.businessName}</h1><p>{business.location}</p><p>Up to 20 public same-domain pages. Website HTML and HTTP responses are checked directly. Private/local IP addresses and cross-domain crawl redirects are blocked.</p></section>
      <div className="audit-data-note" role="note"><b>Data aur score ki boundary</b><span>Score sirf tested checks ka pass percentage hai; untested items pass nahi hote. Yeh Google ranking ya Google ka official score nahi. PageSpeed aur Gemini provider unavailable ho sakte hain; missing provider data invent nahi kiya jayega.</span></div>
      <form className="audit-check-form website-audit-form" onSubmit={start}>
        <div className="audit-form-heading"><div><span className="eyebrow">WEBSITE URL</span><h2>Technical SEO audit start karein</h2></div><span>Max 20 pages</span></div>
        <label>Public website URL<input type="url" required value={websiteUrl} onChange={event => setWebsiteUrl(event.target.value)} placeholder="https://yourbusiness.com" maxLength={2048}/></label>
        <p className="seo-form-note">PageSpeed results available hue to source/date ke saath dikhaye jayenge. Gemini <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Free Tier terms</a> ke mutabik prompts/responses Google products improve karne ke liye use ho sakte hain aur human reviewers unhe dekh sakte hain. Consifo sirf generic SEO check labels Gemini ko bhejta hai; website URL, page content, business identity ya contact details nahi bhejta. Sensitive data submit na karein. Paid services aur Search grounding use nahi hote.</p>
        <label className="audit-consent"><input type="checkbox" required checked={freeTierConsent} onChange={event => setFreeTierConsent(event.target.checked)}/> Main Gemini Free Tier data-use notice samajh kar AI analysis ki permission deta/deti hoon.</label>
        {busy && <div className="seo-live-progress" role="status" aria-live="polite"><b>{message || "Audit prepare ho raha hai…"}</b><span>HTML pages checked: {attempted}/20</span><progress max={20} value={attempted}/><small>Wait karein; audit chalne ke dauran page band na karein. Status server par save hota hai.</small></div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="business-form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Audit running…" : "Start SEO audit"}</button><span>Successful audit 1 of 4 monthly audits use karega. Failed/partial scan count nahi hoga.</span></div>
      </form>
    </div>
  </main>;
}
