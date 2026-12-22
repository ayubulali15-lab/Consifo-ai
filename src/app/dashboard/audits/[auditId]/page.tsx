import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getCustomerAuditReport, verifySessionCookie } from "@/lib/firebase/admin";
import { SeoReportClient } from "./seo-report-client";
import { GbpReportClient } from "./gbp-report-client";

export const instant = false;

export default async function AuditReportPage({ params }: { params: Promise<{ auditId: string }> }) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");
  let uid: string;
  try { uid = (await verifySessionCookie(session)).uid; }
  catch { redirect("/login?reason=session-expired"); }
  const { auditId } = await params;
  const report = await getCustomerAuditReport(uid, auditId);
  if (!report) notFound();
  if (report.auditType === "google-business-profile") return <GbpReportClient report={report as unknown as React.ComponentProps<typeof GbpReportClient>["report"]}/>;
  return <SeoReportClient report={report}/>;
}
