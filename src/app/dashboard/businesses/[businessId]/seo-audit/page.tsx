import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCustomerBusiness, verifySessionCookie } from "@/lib/firebase/admin";
import { WebsiteAuditLauncher } from "./website-audit-launcher";

export const instant = false;

export default async function WebsiteAuditPage({ params }: { params: Promise<{ businessId: string }> }) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");
  let uid: string;
  try { uid = (await verifySessionCookie(session)).uid; }
  catch { redirect("/login?reason=session-expired"); }
  const { businessId } = await params;
  const business = await getCustomerBusiness(uid, businessId);
  if (!business) redirect("/dashboard");
  return <WebsiteAuditLauncher business={business}/>;
}
