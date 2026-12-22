"use client";

import Link from "next/link";
import { LogoutButton } from "@/app/dashboard/logout-button";
import type { PageSpeedAudit } from "@/lib/seo/pagespeed";
import type { WebsiteAuditResult } from "@/lib/seo/types";
import type { AIAnalysis } from "@/lib/seo/ai";

type ReportData = {
  id: string;
  status?: string;
  businessId?: string;
  businessName?: string;
  websiteUrl?: string;
  auditType?: string;
  createdAt?: string | null;
  completedAt?: string | null;
  seo?: WebsiteAuditResult | null;
  pageSpeed?: PageSpeedAudit | null;
  ai?: AIAnalysis | null;
  score?: number | null;
};

function PageSpeedPanel({ result, title }: { result: PageSpeedAudit["mobile"]; title: string }) {
  return <article className="seo-provider-card">
    <h3>{title}</h3>
    {result.status !== "available" ? <p className="dashboard-pending-copy">Data unavailable — {result.error ?? "PageSpeed ne result nahi diya."}</p> : <>
      <p className="seo-provider-source">Source: {result.source} · {new Date(result.checkedAt).toLocaleString("en-IN")}</p>
      <div className="seo-provider-scores">{(["performance", "accessibility", "bestPractices", "seo"] as const).map(key => <div key={key}><span>{key === "bestPractices" ? "Best practices" : key}</span><b>{result.scores[key] === null ? "Unavailable" : `${result.scores[key]}/100`}</b></div>)}</div>
      {result.fieldDataAvailable ? <p className="seo-provider-source">Field data aur Lighthouse lab metrics alag labels ke saath dikhaye gaye hain.</p> : <p className="seo-provider-source">CrUX field data is URL ke liye available nahi tha; neeche sirf Lighthouse lab metrics hain.</p>}
      <dl className="seo-metrics">{Object.entries(result.metrics).map(([name, metric]) => <div key={name}><dt>{name}</dt><dd>{metric.value} {metric.unit} · {metric.source === "field" ? "Field" : "Lab"}</dd></div>)}</dl>
    </>}
  </article>;
}

export function SeoReportClient({ report }: { report: ReportData }) {
  const seo = report.seo;
  const pageSpeed = report.pageSpeed;
  const ai = report.ai;
  const findings = seo?.findings ?? [];
  const checks = seo?.checks ?? [];
  const priorities = ["critical", "high", "medium", "low"] as const;
  return <main className="dashboard-page">
    <header className="dashboard-header no-print"><Link className="auth-brand" href="/">Consifo AI</Link><nav className="customer-nav"><Link href="/dashboard#audits">Audit history</Link><Link href="/dashboard#businesses">Businesses</Link></nav><div className="dashboard-header-actions"><LogoutButton/></div></header>
    <div className="dashboard-content seo-report-content">
      <div className="seo-report-toolbar no-print"><Link href="/dashboard#audits">← Dashboard reports</Link><button className="button button-outline" onClick={() => window.print()}>Save as PDF</button></div>
      <section className="dashboard-welcome seo-report-hero"><div><span className="eyebrow">{report.auditType === "website-seo" ? "WEBSITE SEO AUDIT" : "BUSINESS AUDIT"}</span><h1>{report.businessName ?? "Audit report"}</h1><p>{report.websiteUrl && <a href={report.websiteUrl} target="_blank" rel="noreferrer">{report.websiteUrl}</a>}</p><span className="seo-report-date">{report.completedAt ? new Date(report.completedAt).toLocaleString("en-IN") : report.createdAt ? new Date(report.createdAt).toLocaleString("en-IN") : "Date unavailable"} · Status: {report.status ?? "completed"}</span></div><div className="seo-report-score"><strong>{seo?.score === null || seo?.score === undefined ? "—" : seo.score}</strong><span>{seo?.score === null || seo?.score === undefined ? "No score" : "Consifo check / 100"}</span></div></section>
      {!seo ? <section className="dashboard-section"><h2>Audit details unavailable</h2><p>Report status: {report.status ?? "unknown"}. Report data is missing or could not be read.</p></section> : <>
        {seo.status !== "completed" && <section className="dashboard-section"><h2>Audit incomplete</h2><p>Report status: {seo.status}. Yeh partial evidence dikh raha hai; incomplete audit monthly usage mein count nahi hota.</p></section>}
        <section className="dashboard-section seo-score-note"><b>Score ka matlab</b><p>{seo.scoreExplanation} Yeh Google ka score ya search ranking nahi hai. Scan limit: maximum {seo.maxPages} same-domain pages. Successfully scanned: {seo.pagesScanned}.</p></section>
        <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">FINDINGS BASED ON SCANNED PAGES</span><h2>Issues aur passed checks</h2></div><span>{findings.length} finding(s)</span></div>
          <div className="seo-priority-grid">{priorities.map(priority => <article key={priority}><b>{priority === "critical" ? "Critical" : priority === "high" ? "High" : priority === "medium" ? "Medium" : "Low"}</b><span>{findings.filter(item => item.priority === priority).length}</span></article>)}</div>
          {findings.length ? <div className="seo-findings">{findings.map(finding => <article className="seo-finding" key={finding.id}><div className="seo-finding-heading"><span className={`seo-priority-pill ${finding.priority}`}>{finding.priority}</span><h3>{finding.title}</h3></div><p><b>Why:</b> {finding.whyItMatters}</p><p><b>Fix:</b> {finding.recommendation}</p>{finding.evidence.length > 0 && <details><summary>Evidence ({finding.evidence.length})</summary><ul>{finding.evidence.map((evidence, index) => <li key={index}>{evidence}</li>)}</ul></details>}<p className="seo-finding-urls"><b>Affected pages:</b> {finding.affectedUrls.map((url, index) => <span key={`${url}-${index}`}><a href={url} target="_blank" rel="noreferrer">{url}</a>{index < finding.affectedUrls.length - 1 ? ", " : ""}</span>)}</p></article>)}</div> : <p className="seo-empty-state">Scanned checks mein koi issue report nahi hua. Yeh audit Google ranking ya guaranteed index inclusion ka proof nahi hai.</p>}
          <h3 className="seo-checks-title">Checks</h3><div className="seo-check-table">{checks.map(check => <div key={check.id}><span className={`seo-check-state ${check.status}`}>{check.status.replace("_", " ")}</span><b>{check.label}</b><small>{check.evidence}</small></div>)}</div>
        </section>
        <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">GOOGLE PAGESPEED INSIGHTS</span><h2>Mobile aur desktop speed</h2></div></div>{pageSpeed ? <div className="seo-provider-grid"><PageSpeedPanel title="Mobile" result={pageSpeed.mobile}/><PageSpeedPanel title="Desktop" result={pageSpeed.desktop}/></div> : <p className="seo-empty-state">PageSpeed result is audit record mein nahi hai; koi number assume nahi kiya gaya.</p>}</section>
        <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">AI EXPLANATIONS</span><h2>Prioritized improvement steps</h2></div></div>{ai?.status === "available" ? <><p className="seo-provider-source">Provider: {ai.provider} · {ai.model} · {ai.usage?.totalTokens ?? 0} tokens · Estimated model cost: {ai.usage?.estimatedCostUsd === null || ai.usage?.estimatedCostUsd === undefined ? "not available" : `$${ai.usage.estimatedCostUsd.toFixed(6)} USD`}</p>{ai.recommendations.map((item, index) => <article className="seo-ai-recommendation" key={`${item.findingId}-${index}`}><span className={`seo-priority-pill ${item.priority}`}>{item.priority}</span><div><h3>{item.title}</h3><p>{item.explanation}</p><ol>{item.steps.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ol></div></article>)}{!ai.recommendations.length && <p className="seo-empty-state">AI ne koi extra recommendation nahi di. Technical findings upar available hain.</p>}</> : <p className="seo-empty-state">AI recommendations unavailable — {ai?.message ?? "AI provider response saved nahi hua."} Technical findings aur evidence available hain.</p>}</section>
        <section className="dashboard-section"><div className="dashboard-section-heading compact"><div><span className="eyebrow">SCAN DETAILS</span><h2>Pages checked</h2></div></div><div className="seo-page-list">{seo.pages.map((page, index) => <article key={`${page.url}-${index}`}><span className={page.scanned ? "seo-page-ok" : "seo-page-error"}>{page.scanned ? "Scanned" : "Not scanned"}</span><a href={page.url} target="_blank" rel="noreferrer">{page.url}</a><small>{page.statusCode === null ? "HTTP unavailable" : `HTTP ${page.statusCode}`}{page.error ? ` · ${page.error}` : ""}</small></article>)}</div>{seo.crawlErrors.length > 0 && <p className="seo-provider-source">Crawl errors: {seo.crawlErrors.join(" · ")}</p>}</section>
      </>}
    </div>
  </main>;
}
