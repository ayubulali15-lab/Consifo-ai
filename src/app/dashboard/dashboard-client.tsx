"use client";

import Link from "next/link";
import { LogoutButton } from "./logout-button";
import { AutomaticAuditLauncher } from "./automatic-audit-launcher";

type CustomerProfile = {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  subscription: { plan: string; trialLengthDays: number; trialStatus: string };
};

type AuditSummary = {
  id: string;
  businessId: string;
  businessName: string;
  score: number | null;
  auditType: string;
  status: string;
  createdAt: string | null;
};

type AuditUsage = { used: number; limit: number; remaining: number; resetAt: string };

function PendingPanel({ title, text }: { title: string; text: string }) {
  return <div className="dashboard-pending"><span className="pending-mark">◌</span><div><b>{title}</b><p>{text}</p></div></div>;
}

export function CustomerDashboard({ profile, auditReports, auditUsage }: {
  profile: CustomerProfile;
  auditReports: AuditSummary[];
  auditUsage: AuditUsage;
}) {
  const name = profile.displayName?.trim() || profile.email?.split("@")[0] || "there";

  return <main className="dashboard-page">
    <header className="dashboard-header">
      <Link className="auth-brand" href="/" aria-label="Consifo AI home"><span className="brand-mark">c<span>✦</span></span><span>consifo<span>.ai</span></span></Link>
      <nav className="customer-nav" aria-label="Dashboard"><a href="#analyze">Analyze</a><a href="#audits">Audit history</a><Link href="/dashboard/settings">Settings</Link></nav>
      <div className="dashboard-header-actions"><span>{profile.email}</span><LogoutButton/></div>
    </header>

    <div className="dashboard-content">
      <section className="dashboard-welcome">
        <div className="welcome-copy"><span className="eyebrow">YOUR BUSINESS WORKSPACE</span><h1>Welcome, {name}</h1><p>One Google Business Profile URL se available business aur website evidence ka audit shuru karein.</p><div className="audit-usage-strip"><b>Audits used: {auditUsage.used}/{auditUsage.limit}</b><span>{auditUsage.remaining} remaining · Reset {new Date(auditUsage.resetAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span></div></div>
        <div className="trial-card"><span className="trial-icon">✦</span><div><small>ACCOUNT PLAN</small><b>{profile.subscription.plan} plan</b><span>5-day free trial · {profile.subscription.trialStatus === "not_started" ? "Not started" : profile.subscription.trialStatus}</span></div></div>
      </section>

      <div id="analyze"><AutomaticAuditLauncher/></div>

      <div className="dashboard-data-grid">
        <section className="dashboard-section data-panel" id="audits">
          <div className="dashboard-section-heading compact"><div><span className="eyebrow">AUDIT HISTORY</span><h2>Previous audit reports</h2></div></div>
          {auditReports.length === 0 ? <PendingPanel title="Abhi report nahi hai" text="GBP link analyze karne ke baad saved report yahan dikh jayegi. Report sirf aapke Firebase account mein store hogi."/> : <div className="audit-history-list">{auditReports.map(report => <div className="audit-history-item" key={report.id}><span className="audit-history-score">{report.status === "completed" && typeof report.score === "number" ? `${report.score}%` : "—"}</span><div><b>{report.businessName}</b><small>{report.auditType === "website-seo" ? "Website SEO" : "GBP + SEO audit"} · {report.status} · {report.createdAt ? new Date(report.createdAt).toLocaleDateString("en-IN") : "Saved report"}</small></div><Link href={`/dashboard/audits/${encodeURIComponent(report.id)}`}>Open report →</Link></div>)}</div>}
        </section>
        <section className="dashboard-section data-panel"><div className="dashboard-section-heading compact"><div><span className="eyebrow">GOOGLE BUSINESS PROFILE</span><h2>Authorized profile data</h2></div></div><PendingPanel title="GBP API/OAuth unavailable" text="Official Google Business Profile authorization connected nahi hai. Public/private profile details ko scrape ya guess nahi kiya jayega."/></section>
        <section className="dashboard-section data-panel"><div className="dashboard-section-heading compact"><div><span className="eyebrow">LOCAL RANKINGS & COMPETITORS</span><h2>Local market signals</h2></div></div><PendingPanel title="Ranking provider connected nahi hai" text="Verified keyword positions aur competitor metrics tabhi show honge jab authorized data source available hoga."/></section>
      </div>
    </div>
  </main>;
}
