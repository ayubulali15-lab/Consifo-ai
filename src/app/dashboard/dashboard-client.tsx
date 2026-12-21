"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LogoutButton } from "./logout-button";

type Business = {
  id: string;
  businessName: string;
  profileUrl: string;
  location: string;
  websiteUrl: string;
  targetKeywords: string[];
  serviceArea: string;
};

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
  score: number;
  createdAt: string | null;
};

function AddBusinessForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/dashboard/businesses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessName: form.get("businessName"),
        profileUrl: form.get("profileUrl"),
        location: form.get("location"),
        websiteUrl: form.get("websiteUrl"),
        targetKeywords: form.get("targetKeywords"),
        serviceArea: form.get("serviceArea"),
      }),
    }).catch(() => null);
    const result = response ? await response.json().catch(() => ({})) as { error?: string } : null;
    setBusy(false);
    if (!response?.ok) {
      setError(result?.error ?? "Save nahi hua. Connection check karke dobara try karein.");
      return;
    }
    onSaved();
  }

  return <form className="business-form" onSubmit={saveBusiness}>
    <div className="business-form-heading">
      <div><b>Business profile details</b><small>Details sirf aapke signed-in account mein save hongi.</small></div>
      <button className="quiet-button" type="button" onClick={onCancel} aria-label="Close form">×</button>
    </div>
    <label>Google Business Profile URL<input name="profileUrl" type="url" required placeholder="https://maps.google.com/..."/></label>
    <div className="business-form-row">
      <label>Business name<input name="businessName" required minLength={2} maxLength={120} placeholder="Your business name"/></label>
      <label>Business location<input name="location" required minLength={2} maxLength={160} placeholder="City, region"/></label>
    </div>
    <label>Website URL <span className="optional-label">Optional</span><input name="websiteUrl" type="url" placeholder="https://yourbusiness.com"/></label>
    <label>Target keywords <span className="optional-label">Comma separated, up to 20</span><input name="targetKeywords" placeholder="dentist in Pune, dental clinic"/></label>
    <label>Target service area<input name="serviceArea" maxLength={240} placeholder="Areas or neighbourhoods you serve"/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="business-form-actions"><button className="button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save business profile"}</button><span>Guided audit is ready</span></div>
  </form>;
}

function PendingPanel({ title, text }: { title: string; text: string }) {
  return <div className="dashboard-pending"><span className="pending-mark">◌</span><div><b>{title}</b><p>{text}</p></div></div>;
}

export function CustomerDashboard({ profile, businesses, auditReports }: {
  profile: CustomerProfile;
  businesses: Business[];
  auditReports: AuditSummary[];
}) {
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState("");
  const router = useRouter();
  const name = profile.displayName?.trim() || profile.email?.split("@")[0] || "there";

  return <main className="dashboard-page">
    <header className="dashboard-header">
      <Link className="auth-brand" href="/" aria-label="Consifo AI home"><span className="brand-mark">c<span>✦</span></span><span>consifo<span>.ai</span></span></Link>
      <nav className="customer-nav" aria-label="Dashboard"><a href="#businesses">Businesses</a><a href="#audits">Audits</a><a href="#seo">SEO guide</a><a href="#competitors">Competitors</a><Link href="/dashboard/settings">Settings</Link></nav>
      <div className="dashboard-header-actions"><span>{profile.email}</span><LogoutButton/></div>
    </header>

    <div className="dashboard-content">
      <section className="dashboard-welcome">
        <div className="welcome-copy"><span className="eyebrow">YOUR BUSINESS WORKSPACE</span><h1>Welcome, {name}</h1><p>Business profile checklist aur saved audit reports yahan milenge.</p></div>
        <div className="trial-card"><span className="trial-icon">✦</span><div><small>ACCOUNT PLAN</small><b>{profile.subscription.plan} plan</b><span>5-day free trial · {profile.subscription.trialStatus === "not_started" ? "Not started" : profile.subscription.trialStatus}</span></div></div>
      </section>

      <section className="dashboard-section" id="businesses">
        <div className="dashboard-section-heading"><div><span className="eyebrow">BUSINESS PROFILES</span><h2>Your businesses</h2></div><button className="button" onClick={() => { setShowForm(value => !value); setNotice(""); }}>+ Add Google Business Profile</button></div>
        {showForm && <AddBusinessForm onCancel={() => setShowForm(false)} onSaved={() => { setShowForm(false); setNotice("Business details aapke account mein save ho gaye."); router.refresh(); }}/ >}
        {notice && <p className="save-notice" role="status">{notice}</p>}
        {businesses.length === 0 ? <div className="business-empty"><span className="empty-icon">⌖</span><div><h3>Abhi koi Business Profile add nahi hua</h3><p>Profile URL, business name aur location add karke apna guided checklist audit start karein.</p></div><button className="button button-outline" onClick={() => setShowForm(true)}>Add your first profile <span>→</span></button></div> : <div className="business-list">{businesses.map(business => <article className="business-item" key={business.id}><div className="business-item-main"><span className="business-avatar">{business.businessName.slice(0, 1).toUpperCase()}</span><div><h3>{business.businessName}</h3><p>{business.location}{business.serviceArea ? ` · ${business.serviceArea}` : ""}</p><a href={business.profileUrl} target="_blank" rel="noreferrer">Open Google profile ↗</a></div></div><div className="business-actions"><span className="status-tag">Guided profile check</span><Link className="button button-outline" href={`/dashboard/businesses/${encodeURIComponent(business.id)}/audit`}>Start audit</Link></div></article>)}</div>}
      </section>

      <div className="dashboard-data-grid">
        <section className="dashboard-section data-panel" id="audits">
          <div className="dashboard-section-heading compact"><div><span className="eyebrow">AUDIT HISTORY</span><h2>Previous audit reports</h2></div></div>
          {auditReports.length === 0 ? <PendingPanel title="Abhi audit report nahi hai" text="Business ke saamne Start audit dabakar pehla profile checklist complete karein. Report aapke account mein save hogi."/> : <div className="audit-history-list">{auditReports.map(report => <div className="audit-history-item" key={report.id}><span className="audit-history-score">{report.score}%</span><div><b>{report.businessName}</b><small>{report.createdAt ? new Date(report.createdAt).toLocaleDateString("en-IN") : "Saved report"} · Customer self-check</small></div><Link href={`/dashboard/businesses/${encodeURIComponent(report.businessId)}/audit`}>Run again ↗</Link></div>)}</div>}
        </section>

        <section className="dashboard-section data-panel" id="seo"><div className="dashboard-section-heading compact"><div><span className="eyebrow">ORGANIC WEBSITE SEARCH</span><h2>SEO performance</h2></div></div><PendingPanel title="Search data connect nahi hai" text="Clicks, impressions, queries aur average position dikhane ke liye Search Console authorization chahiye. Yeh profile/Maps data se alag hai."/></section>
        <section className="dashboard-section data-panel" id="competitors"><div className="dashboard-section-heading compact"><div><span className="eyebrow">LOCAL MARKET CONTEXT</span><h2>Competitor analysis</h2></div></div><PendingPanel title="Competitor data unavailable" text="Competitors ya local ranking numbers tabhi dikhaye jayenge jab reliable, authorized data source connected ho."/></section>
        <section className="dashboard-section data-panel" id="recommendations"><div className="dashboard-section-heading compact"><div><span className="eyebrow">NEXT BEST ACTIONS</span><h2>Recommendations</h2></div></div><PendingPanel title="Audit ke baad next steps dekhein" text="Guided profile audit aapke answers ke basis par missing items aur practical action list banata hai."/></section>
      </div>
    </div>
  </main>;
}
