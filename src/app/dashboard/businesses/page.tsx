import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionCookie } from "@/lib/firebase/admin";

export const instant = false;

export default async function DashboardBusinessesPage() {
  const session = (await cookies()).get("__session")?.value;
  if (!session) redirect("/login");
  try {
    await verifySessionCookie(session);
  } catch {
    redirect("/login?reason=session-expired");
  }
  redirect("/dashboard#businesses");
}
