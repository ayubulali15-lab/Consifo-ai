"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function AutomaticAuditLauncher() {
  const router = useRouter();
  const [profileUrl, setProfileUrl] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("Google Business Profile URL validate ho raha hai…");
    const auditId = crypto.randomUUID();
    try {
      const saved = await fetch("/api/dashboard/businesses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileUrl }),
      });
      const business = await saved.json() as { id?: string; error?: string; reused?: boolean };
      if (!saved.ok || !business.id) throw new Error(business.error ?? "Business profile save nahi hua.");

      setMessage(business.reused ? "Saved profile match mila; wahi business reuse ho raha hai." : "Profile aapke private account mein save hua.");
      const response = await fetch(`/api/dashboard/businesses/${encodeURIComponent(business.id)}/audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auditId, profileUrl, freeTierAiConsent: consent }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const result = await response.json() as { error?: string; auditId?: string };
        if (!response.ok) throw new Error(result.error ?? "Audit start nahi hua.");
        router.push(`/dashboard/audits/${encodeURIComponent(result.auditId ?? auditId)}`);
        return;
      }
      if (!response.ok || !response.body) throw new Error("Audit start nahi hua. Dobara try karein.");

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
          const item = JSON.parse(line) as { type?: string; message?: string; auditId?: string };
          if (item.message) setMessage(item.message);
          if (item.type === "complete" || item.type === "incomplete") {
            router.push(`/dashboard/audits/${encodeURIComponent(item.auditId ?? auditId)}`);
            return;
          }
          if (item.type === "error") throw new Error(item.message ?? "Audit nahi chal paya.");
        }
        if (done) break;
      }
      router.push(`/dashboard/audits/${encodeURIComponent(auditId)}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audit nahi chal paya.");
      setBusy(false);
    }
  }

  return <section className="dashboard-section automatic-audit-launcher">
    <div className="dashboard-section-heading compact"><div><span className="eyebrow">ONE-STEP BUSINESS ANALYSIS</span><h2>Analyze your business</h2><p>Google Business Profile ka link paste karein. Same account mein pehle se saved URL ho to existing business reuse hoga.</p></div></div>
    <form className="business-form" onSubmit={analyze}>
      <label>Google Business Profile URL<input required type="url" value={profileUrl} onChange={event => setProfileUrl(event.target.value)} placeholder="Paste your Google Business Profile link here" maxLength={2048} autoComplete="url"/></label>
      <div className="audit-data-note"><b>GBP access status</b><span>Official GBP API/OAuth connected nahi hai, isliye profile details, reviews, website URL, rankings aur competitors Google Maps ko scrape kiye bina retrieve nahi ho sakte. Unavailable data ko unavailable dikhaya jayega.</span></div>
      <div className="audit-data-note"><b>Gemini Free Tier data notice</b><span>Google Free Tier terms ke mutabik prompts/responses Google products improve karne ke liye use ho sakte hain aur human reviewers unhe dekh sakte hain. Consifo Gemini ko sirf generic SEO check descriptions bhejta hai—business identity, profile URL, website URL ya page content nahi. Sensitive data submit na karein.</span><label className="audit-consent"><input type="checkbox" required checked={consent} onChange={event => setConsent(event.target.checked)}/> Main notice samajh kar Gemini Free Tier analysis ki permission deta/deti hoon.</label></div>
      {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}
      {message && <p className="audit-progress" role="status" aria-live="polite">{busy ? "◌ " : ""}{message}</p>}
      <div className="business-form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Analyzing…" : "Analyze My Business"}</button><span>GBP, website SEO aur AI results sirf verified evidence par dikhte hain.</span></div>
    </form>
  </section>;
}
