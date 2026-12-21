import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { buildLocalProfileAudit, localProfileCriteria, type LocalAuditAnswer, type LocalAuditAnswers } from "@/lib/local-audit";
import { createCustomerAudit, verifySessionCookie } from "@/lib/firebase/admin";

const validAnswers = new Set<LocalAuditAnswer>(["done", "missing", "unsure"]);

export async function POST(request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const session = (await cookies()).get("__session")?.value;
  if (!session) return NextResponse.json({ error: "Login required." }, { status: 401 });

  let user;
  try {
    user = await verifySessionCookie(session);
  } catch {
    return NextResponse.json({ error: "Session expired. Please login again." }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as { answers?: Record<string, unknown> } | null;
  if (!body?.answers || typeof body.answers !== "object" || Array.isArray(body.answers)) {
    return NextResponse.json({ error: "Audit answers missing hain." }, { status: 400 });
  }

  const answerEntries = localProfileCriteria.map(item => [item.id, body.answers?.[item.id]] as const);
  if (answerEntries.some(([, value]) => typeof value !== "string" || !validAnswers.has(value as LocalAuditAnswer))) {
    return NextResponse.json({ error: "Har profile check ke liye valid status select karein." }, { status: 400 });
  }

  const answers = Object.fromEntries(answerEntries) as LocalAuditAnswers;
  const audit = buildLocalProfileAudit(answers);
  const { businessId } = await params;
  try {
    const id = await createCustomerAudit(user.uid, businessId, {
      answers,
      score: audit.score,
      completed: audit.completed,
      total: audit.total,
      recommendations: audit.recommendations,
    });
    if (!id) return NextResponse.json({ error: "Yeh business aapke account mein nahi mila." }, { status: 404 });
    return NextResponse.json({ id, ...audit }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Audit report save nahi hui. Firebase connection check karke dobara try karein." }, { status: 503 });
  }
}
