import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionCookie } from "@/lib/firebase/admin";
import { LogoutButton } from "../logout-button";

export const instant = false;

export default async function DashboardSettingsPage() {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");
  let user: Awaited<ReturnType<typeof verifySessionCookie>>;
  try {
    user = await verifySessionCookie(session);
  } catch {
    redirect("/login?reason=session-expired");
  }
  return <main className="dashboard-page"><header className="dashboard-header"><Link className="auth-brand" href="/">Consifo AI</Link><div className="dashboard-header-actions"><span>{user.email}</span><LogoutButton/></div></header><section className="dashboard-content"><div className="dashboard-welcome"><Link className="settings-back" href="/dashboard">← Back to dashboard</Link><span className="eyebrow">ACCOUNT SETTINGS</span><h1>Your account</h1><p><b>Email:</b> {user.email}</p><p><b>Email verified:</b> {user.email_verified ? "Yes" : "No"}</p><p>Profile and subscription changes are managed securely by the account service.</p></div></section></main>;
}
