import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCustomerDashboardData, verifySessionCookie } from "@/lib/firebase/admin";
import { AuditForm } from "./audit-form";

export const instant = false;

export default async function BusinessAuditPage({ params }: { params: Promise<{ businessId: string }> }) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");

  let uid: string;
  try {
    uid = (await verifySessionCookie(session)).uid;
  } catch {
    redirect("/login?reason=session-expired");
  }

  const { businessId } = await params;
  const data = await getCustomerDashboardData(uid);
  const business = data.businesses.find(item => item.id === businessId);
  if (!business) redirect("/dashboard");
  return <AuditForm business={business}/>;
}
