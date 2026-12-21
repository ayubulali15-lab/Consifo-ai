"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { localProfileCriteria, type LocalAuditAnswer, type LocalAuditAnswers } from "@/lib/local-audit";

type Business = {
  id: string;
  businessName: string;
  profileUrl: string;
  location: string;
  websiteUrl: string;
};

type AuditReport = {
  id: string;
  score: number;
  completed: number;
  total: number;
  recommendations: Array<{
    id: string;
    priority: string;
    title: string;
    action: string;
    status: string;
  }>;
};

type FormAnswers = Record<(typeof localProfileCriteria)[number]["id"], LocalAuditAnswer | "">;

const emptyAnswers = Object.fromEntries(localProfileCriteria.map(item => [item.id, ""])) as FormAnswers;

export function AuditForm({ business }: { business: Business }) {
  const [answers, setAnswers] = useState<FormAnswers>(emptyAnswers);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function runAudit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setReport(null);
    setBusy(true);
    try {
      const completeAnswers = Object.fromEntries(
        localProfileCriteria.map(item => [item.id, answers[item.id]]),
      ) as LocalAuditAnswers;
      const response = await fetch(`/api/dashboard/businesses/${encodeURIComponent(business.id)}/audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: completeAnswers }),
      });
      const result = await response.json() as AuditReport & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Audit save nahi hua. Dobara try karein.");
      setReport(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Audit save nahi hua. Connection check karein.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="dashboard-page">
    <header className="dashboard-header">
      <Link className="auth-brand" href="/">
        <span className="brand-mark">c<span>✦</span></span><span>consifo<span>.ai</span></span>
      </Link>
      <Link className="audit-back-link" href="/dashboard">← Dashboard</Link>
    </header>

    <div className="dashboard-content audit-page-content">
      <section className="audit-intro">
        <span className="eyebrow">GUIDED GOOGLE BUSINESS PROFILE CHECK</span>
        <h1>{business.businessName} profile audit</h1>
        <p>{business.location}{business.websiteUrl ? ` · ${business.websiteUrl}` : ""}</p>
        <a href={business.profileUrl} target="_blank" rel="noreferrer">Google profile khol kar details compare karein ↗</a>
      </section>

      <div className="audit-data-note" role="note">
        <b>Data source: aapke answers</b>
        <span>Consifo AI abhi aapka Google profile automatically read nahi kar raha. Har item ko profile se check karke mark karein. Yeh checklist coverage hai, Google ka score ya ranking nahi.</span>
      </div>

      <form className="audit-check-form" onSubmit={runAudit}>
        <div className="audit-form-heading">
          <div><span className="eyebrow">PROFILE COMPLETENESS</span><h2>Har item ko verify karein</h2></div>
          <span>{localProfileCriteria.length} checks</span>
        </div>
        <div className="audit-criteria-list">
          {localProfileCriteria.map((item, index) => (
            <label className="audit-criterion" key={item.id}>
              <span className="audit-criterion-number">{String(index + 1).padStart(2, "0")}</span>
              <span className="audit-criterion-copy"><b>{item.title}</b><small>{item.help}</small></span>
              <select
                required
                aria-label={`${item.title} status`}
                value={answers[item.id]}
                onChange={event => setAnswers(current => ({ ...current, [item.id]: event.target.value as LocalAuditAnswer | "" }))}
              >
                <option value="">Select status</option>
                <option value="done">Complete</option>
                <option value="missing">Missing / needs work</option>
                <option value="unsure">Not sure</option>
              </select>
            </label>
          ))}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="audit-submit-row">
          <p>Score sirf complete marked items se calculate hoga. “Not sure” ko missing maana jayega jab tak verify na ho.</p>
          <button className="button" disabled={busy}>{busy ? "Checking…" : "Create my audit report"}</button>
        </div>
      </form>

      {report && <section className="audit-result" aria-live="polite">
        <div className="audit-result-heading">
          <div><span className="eyebrow">SAVED SELF-CHECK REPORT</span><h2>Aapka profile setup checklist</h2></div>
          <div className="audit-result-score"><strong>{report.score}</strong><span>/ 100</span></div>
        </div>
        <p className="audit-result-explainer">{report.completed} of {report.total} profile checks complete. Yeh Consifo checklist result hai; Google ranking, official profile score ya placement guarantee nahi.</p>
        {report.recommendations.length === 0 ? <div className="audit-all-done"><b>Checklist ke sabhi items complete mark hue.</b><span>Profile ko Google mein independently verify karein. Local visibility relevance, distance aur prominence par bhi depend karti hai.</span></div> : <div className="audit-recommendations">
          <h3>Ab kya sudharein</h3>
          {report.recommendations.map(item => <article className="audit-recommendation" key={item.id}><span className={item.priority === "High" ? "audit-priority high" : "audit-priority"}>{item.priority}</span><div><b>{item.title}</b><p>{item.action}</p></div></article>)}
        </div>}
      </section>}

      <section className="audit-organic-guide">
        <span className="eyebrow">ORGANIC WEBSITE SEO · PROFILE SE DATA ALAG</span>
        <h2>Organic SEO ka matlab kya hai?</h2>
        <p>Organic SEO aapki website ko unpaid Google Search results mein samajhne aur dhoondhne layak banane ke kaam ko kehte hain. Yeh Business Profile/Maps performance se alag data hai.</p>
        <div className="audit-guide-grid">
          <article><b>Basic website checks</b><span>Working HTTPS website, clear page title, useful service content, mobile-friendly pages aur crawl/index access check karein.</span></article>
          <article><b>Clicks, impressions, queries</b><span>Yeh actual numbers Google Search Console property authorization ke baad hi milenge. Is report mein koi Search Console number nahi banaya gaya.</span></article>
          <article><b>Local visibility</b><span>Google local results relevance, distance aur prominence jaise factors par depend karte hain. Location badalne se results badal sakte hain.</span></article>
        </div>
        <div className="audit-guide-links">
          <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Google Search Console kholein ↗</a>
          <a href="https://support.google.com/business/answer/7091" target="_blank" rel="noreferrer">Google ke local ranking tips ↗</a>
        </div>
      </section>

      <p className="audit-final-note">Yeh check profile ko genuine/fake declare nahi karta, Google Maps scrape nahi karta, aur “100/100” ko Google ranking guarantee nahi maanta.</p>
    </div>
  </main>;
}
