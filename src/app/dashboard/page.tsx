import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCustomerDashboardData, verifySessionCookie } from "@/lib/firebase/admin";
import { CustomerDashboard } from "./dashboard-client";

export const instant = false;

export default async function DashboardPage() {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");

  let data: Awaited<ReturnType<typeof getCustomerDashboardData>>;
  try {
    const user = await verifySessionCookie(session);
    data = await getCustomerDashboardData(user.uid);
  } catch {
    redirect("/login?reason=session-expired");
  }

  return <CustomerDashboard profile={data.profile} businesses={data.businesses} auditReports={data.auditReports}/>;
}
