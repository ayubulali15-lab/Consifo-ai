"use client";

import { useState } from "react";
import Link from "next/link";
import type { WebsiteAuditResult, SeoFinding } from "@/lib/seo/types";
import type { AIAnalysis } from "@/lib/seo/ai";
import { LogoutButton } from "@/app/dashboard/logout-button";

type ProfileData = { status?: string; source?: string | null; checkedAt?: string; explanation?: string; fields?: Array<{ label: string; key?: string; status: string }> };
type GbpReport = { id: string; auditType?: string; status?: string; businessName?: string; profileUrl?: string; websiteUrl?: string | null; completedAt?: string; startedAt?: string; score?: number | null; quotaCounted?: boolean; profileData?: ProfileData; seo?: WebsiteAuditResult | null; ai?: AIAnalysis | null; error?: string };

const tabs = ["Overview", "GBP Audit", "Website SEO Audit", "Local Rankings", "Competitors", "AI Recommendations"] as const;
type Tab = typeof tabs[number];

function Findings({ findings }: { findings: SeoFinding[] }) {
  if (!findings.length) return <p className="seo-empty-state">Available checks mein report karne layak issue nahi mila.</p>;
  return <div className="seo-findings">{findings.map(item => <article className="seo-finding" key={item.id}>
    <div className="seo-finding-heading"><span className={`seo-priority-pill ${item.priority}`}>{item.priority}</span><h3>{item.title}</h3></div>
    <p><b>Evidence:</b> {item.evidence.join(" ") || "No additional evidence recorded."}</p><p><b>Why:</b> {item.whyItMatters}</p><p><b>Recommended change:</b> {item.recommendation}</p>
    {item.affectedUrls.length > 0 && <details><summary>Affected pages ({item.affectedUrls.length})</summary><ul>{item.affectedUrls.map(url => <li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
  </article>)}</div>;
}

export function GbpReportClient({ report }: { report: GbpReport }) {
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const seo = report.seo;
  const checkedAt = report.profileData?.checkedAt ?? report.completedAt ?? report.startedAt;
  const unavailable = "Unavailable: official GBP authorization or a permitted data source is not connected. No Google Maps content was scraped.";
  return <main className="dashboard-page">
    <header className="dashboard-header no-print"><Link className="auth-brand" href="/">Consifo AI</Link><nav className="customer-nav"><Link href="/dashboard#audits">Audit history</Link><Link href="/dashboard#analyze">New audit</Link></nav><div className="dashboard-header-actions"><LogoutButton/></div></header>
    <div className="dashboard-content seo-report-content">
      <div className="seo-report-toolbar no-print"><Link href="/dashboard#audits">← Dashboard reports</Link><button className="button button-outline" onClick={() => window.print()}>Save as PDF</button></div>
      <section className="dashboard-welcome seo-report-hero"><div><span className="eyebrow">CONSOLIDATED BUSINESS AUDIT</span><h1>{report.businessName ?? "Google Business Profile"}</h1><p>{report.profileUrl ? <a href={report.profileUrl} target="_blank" rel="noreferrer">Submitted Google profile URL</a> : "Profile URL unavailable"}</p><span className="seo-report-date">Checked: {checkedAt ? new Date(checkedAt).toLocaleString("en-IN") : "Date unavailable"} · Status: {report.status ?? "unknown"}</span></div><div className="seo-report-score"><strong>{seo?.score ?? "—"}</strong><span>{seo ? "Website checks / 100" : "No verified score"}</span></div></section>
      <nav className="audit-report-tabs" aria-label="Audit report sections" role="tablist">{tabs.map(tab => <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? "active" : ""} onClick={() => setActiveTab(tab)}>{tab}</button>)}</nav>

      {activeTab === "Overview" && <section className="dashboard-section"><h2>Audit summary</h2><p>This report saves evidence under the signed-in Firebase account. Status is <b>{report.status ?? "unknown"}</b>. {report.quotaCounted ? "A completed audit was counted in monthly usage." : "This incomplete/unavailable report was not counted as a completed audit."}</p><div className="dashboard-data-grid"><div className="dashboard-section data-panel"><h3>GBP profile</h3><p>{report.profileData?.fields?.filter(item => item.status === "verified").length ?? 0} of {report.profileData?.fields?.length ?? 0} profile fields verified.</p></div><div className="dashboard-section data-panel"><h3>Website SEO</h3><p>{seo ? `${seo.pagesScanned} page(s) scanned; ${seo.findings.length} evidence-based findings.` : "No website URL was discovered, so no website scan or score was created."}</p></div></div><p className="seo-provider-source">Local rankings and competitor data are not shown without an authorized, reliable source.</p></section>}

      {activeTab === "GBP Audit" && <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">PROFILE DATA</span><h2>Google Business Profile audit</h2></div></div><p className="dashboard-pending-copy">{report.profileData?.explanation ?? unavailable}</p><div className="gbp-availability-list">{report.profileData?.fields?.map(field => <div key={field.key ?? field.label}><b>{field.label}</b><span>{field.status === "verified" ? "Verified" : "Unavailable"}</span></div>)}</div><p className="seo-provider-source">Source: {report.profileData?.source ?? "No authorized GBP API/OAuth source"} · Last checked: {checkedAt ? new Date(checkedAt).toLocaleString("en-IN") : "Unavailable"}</p><p className="seo-provider-source">Consifo cannot currently read private review responses or make profile edits. Firebase Google Sign-In is not GBP authorization.</p></section>}

      {activeTab === "Website SEO Audit" && <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">WEBSITE CHECKS</span><h2>Technical and on-page SEO</h2></div></div>{seo ? <><p className="seo-provider-source">Website: {report.websiteUrl ?? seo.finalUrl ?? "URL unavailable"} · {seo.pagesScanned} pages scanned · {seo.status}. Score only uses tested checks.</p><Findings findings={seo.findings}/></> : <p className="dashboard-pending-copy">{report.error ?? "Website URL GBP data se discover nahi hui. Official GBP access connected nahi hai; website SEO crawl nahi chala aur score nahi banaya."}</p>}</section>}

      {activeTab === "Local Rankings" && <section className="dashboard-section"><h2>Local keyword rankings</h2><p className="dashboard-pending-copy">Unavailable: authorized ranking data source connected nahi hai. Is report mein keyword positions ya search-area rankings fabricate nahi ki gayi.</p></section>}
      {activeTab === "Competitors" && <section className="dashboard-section"><h2>Competitor comparison</h2><p className="dashboard-pending-copy">Unavailable: compliant competitor data source connected nahi hai. Competitor names, reviews, scores ya comparison guess nahi kiye gaye.</p></section>}
      {activeTab === "AI Recommendations" && <section className="dashboard-section"><h2>Gemini Free Tier recommendations</h2>{report.ai?.status === "available" && report.ai.recommendations.length ? report.ai.recommendations.map((item, index) => <article className="seo-ai-recommendation" key={`${item.findingId}-${index}`}><span className={`seo-priority-pill ${item.priority}`}>{item.priority}</span><div><h3>{item.title}</h3><p>{item.explanation}</p><ol>{item.steps.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ol></div></article>) : <p className="seo-empty-state">{report.ai?.message ?? "AI recommendations unavailable: verified website findings were not available to analyze."}</p>}</section>}
    </div>
  </main>;
}
