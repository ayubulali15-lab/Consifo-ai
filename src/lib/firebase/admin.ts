import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getGoogleBusinessProfileKey, normalizeGoogleBusinessProfileUrl } from "@/lib/gbp/url";
import type { AIAnalysis } from "@/lib/seo/ai";
import type { PageSpeedAudit } from "@/lib/seo/pagespeed";
import type { WebsiteAuditResult } from "@/lib/seo/types";
import { decideAuditCompletion, getRateLimitWindow, getUtcAuditPeriod } from "@/lib/audit-usage";

export class AuditLimitError extends Error {
  readonly used: number;
  readonly limit = 4;
  readonly resetAt: string;
  constructor(used: number, resetAt: string) {
    super("Monthly audit limit reached.");
    this.name = "AuditLimitError";
    this.used = used;
    this.resetAt = resetAt;
  }
}

export async function getCustomerAuditUsage(uid: string) {
  const { periodId, resetAt } = getUtcAuditPeriod();
  const snapshot = await getDatabase().collection("users").doc(uid)
    .collection("auditUsage").doc(periodId).get();
  const used = snapshot.exists && Number.isInteger(snapshot.get("completedCount"))
    ? Math.max(0, Math.min(4, snapshot.get("completedCount") as number)) : 0;
  return { periodId, used, limit: 4, remaining: Math.max(0, 4 - used), resetAt };
}

export async function consumeCustomerRateLimit(uid: string, action: "business-create" | "audit-run", limit: number, windowMs: number) {
  const ref = getDatabase().collection("users").doc(uid).collection("rateLimits").doc(action);
  const now = Date.now();
  return getDatabase().runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const decision = getRateLimitWindow({ storedStart: snapshot.exists ? snapshot.get("windowStartMs") : null, storedCount: snapshot.exists ? snapshot.get("count") : null, now, limit, windowMs });
    if (!decision.allowed) return { allowed: false, retryAfterSeconds: decision.retryAfterSeconds };
    transaction.set(ref, { windowStartMs: decision.windowStartMs, count: decision.count, updatedAt: FieldValue.serverTimestamp() });
    return { allowed: true, retryAfterSeconds: 0 };
  });
}

function getFirebaseAdminApp() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("Firebase project ID is not configured.");

  return getApps()[0] ?? initializeApp({
    credential: applicationDefault(),
    projectId,
  });
}

function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp());
}

function getDatabase() {
  return getFirestore(getFirebaseAdminApp());
}

async function ensureCustomerProfile(decoded: DecodedIdToken) {
  const userRef = getDatabase().collection("users").doc(decoded.uid);
  await getDatabase().runTransaction(async transaction => {
    const snapshot = await transaction.get(userRef);
    const profile: Record<string, unknown> = {
      email: decoded.email ?? null,
      displayName: decoded.name ?? null,
      photoURL: decoded.picture ?? null,
      updatedAt: FieldValue.serverTimestamp(),
      lastLoginAt: FieldValue.serverTimestamp(),
    };

    if (!snapshot.exists) {
      profile.uid = decoded.uid;
      profile.createdAt = FieldValue.serverTimestamp();
      profile.subscription = {
        plan: "Starter",
        trialLengthDays: 5,
        trialStatus: "not_started",
      };
    }

    transaction.set(userRef, profile, { merge: true });
  });
}

export async function createVerifiedSession(idToken: string) {
  const auth = getFirebaseAdminAuth();
  const decoded = await auth.verifyIdToken(idToken, true);
  if (!decoded.email_verified) throw new Error("Please verify your email before signing in.");
  await ensureCustomerProfile(decoded);
  const expiresIn = 5 * 24 * 60 * 60 * 1000;
  const sessionCookie = await auth.createSessionCookie(idToken, { expiresIn });
  return { sessionCookie, expiresIn, uid: decoded.uid };
}

export async function createProfileFromIdToken(idToken: string) {
  const decoded = await getFirebaseAdminAuth().verifyIdToken(idToken, true);
  await ensureCustomerProfile(decoded);
  return decoded.uid;
}

export async function verifySessionCookie(sessionCookie: string) {
  return getFirebaseAdminAuth().verifySessionCookie(sessionCookie, true);
}

export async function getCustomerDashboardData(uid: string) {
  const db = getDatabase();
  const userSnapshot = await db.collection("users").doc(uid).get();
  if (!userSnapshot.exists) throw new Error("Customer profile is not available yet.");
  const profileData = userSnapshot.data() ?? {};
  const businessesSnapshot = await db.collection("users").doc(uid)
    .collection("businesses").orderBy("createdAt", "desc").get();
  const [auditsSnapshot, auditUsage] = await Promise.all([
    db.collection("users").doc(uid).collection("auditReports").orderBy("createdAt", "desc").limit(10).get(),
    getCustomerAuditUsage(uid),
  ]);

  return {
    profile: {
      displayName: profileData.displayName ?? null,
      email: profileData.email ?? null,
      photoURL: profileData.photoURL ?? null,
      subscription: profileData.subscription ?? {
        plan: "Starter",
        trialLengthDays: 5,
        trialStatus: "not_started",
      },
    },
    businesses: businessesSnapshot.docs.map(document => {
      const data = document.data();
      return {
        id: document.id,
        businessName: typeof data.businessName === "string" && data.businessName.trim() ? data.businessName : "Google Business Profile",
        profileUrl: data.profileUrl,
        location: typeof data.location === "string" && data.location.trim() ? data.location : "Profile details unavailable",
        websiteUrl: data.websiteUrl ?? "",
        targetKeywords: data.targetKeywords ?? [],
        serviceArea: data.serviceArea ?? "",
      };
    }),
    auditReports: auditsSnapshot.docs.map(document => {
      const data = document.data();
      const createdAt = data.createdAt?.toDate?.();
      return {
        id: document.id,
        businessId: data.businessId,
        businessName: data.businessName,
        score: data.score,
        auditType: data.auditType ?? "google-business-profile",
        status: data.status ?? "completed",
        createdAt: createdAt instanceof Date ? createdAt.toISOString() : null,
      };
    }),
    auditUsage,
  };
}

export async function getCustomerAuditReport(uid: string, auditId: string): Promise<(Record<string, unknown> & { id: string }) | null> {
  const snapshot = await getDatabase().collection("users").doc(uid).collection("auditReports").doc(auditId).get();
  if (!snapshot.exists) return null;
  const data = snapshot.data() ?? {};
  const serialized: Record<string, unknown> & { id: string } = { id: snapshot.id, ...data };
  for (const key of ["createdAt", "startedAt", "completedAt", "updatedAt"]) {
    const timestamp = data[key] as { toDate?: () => Date } | undefined;
    if (timestamp && typeof timestamp.toDate === "function") serialized[key] = timestamp.toDate().toISOString();
  }
  return serialized;
}

export async function getCustomerBusiness(uid: string, businessId: string) {
  const snapshot = await getDatabase().collection("users").doc(uid)
    .collection("businesses").doc(businessId).get();
  if (!snapshot.exists) return null;
  const data = snapshot.data() ?? {};
  return {
    id: snapshot.id,
    businessName: typeof data.businessName === "string" ? data.businessName : "Business",
    profileUrl: typeof data.profileUrl === "string" ? data.profileUrl : "",
    location: typeof data.location === "string" ? data.location : "",
    websiteUrl: typeof data.websiteUrl === "string" ? data.websiteUrl : "",
  };
}

export async function beginCustomerGbpAudit(uid: string, businessId: string, auditId: string, profileUrl: string) {
  const userRef = getDatabase().collection("users").doc(uid);
  const businessRef = userRef.collection("businesses").doc(businessId);
  const reportRef = userRef.collection("auditReports").doc(auditId);
  const usage = await getCustomerAuditUsage(uid);
  return getDatabase().runTransaction(async transaction => {
    const [businessSnapshot, reportSnapshot, usageSnapshot] = await Promise.all([
      transaction.get(businessRef), transaction.get(reportRef), transaction.get(userRef.collection("auditUsage").doc(usage.periodId)),
    ]);
    if (!businessSnapshot.exists) return { state: "not-found" as const };
    if (reportSnapshot.exists && reportSnapshot.get("status") === "completed") return { state: "completed" as const, report: reportSnapshot.data() };
    if (reportSnapshot.exists && reportSnapshot.get("status") === "running") {
      const started = reportSnapshot.get("startedAtMs");
      if (typeof started === "number" && Date.now() - started < 10 * 60_000) return { state: "running" as const };
    }
    const used = usageSnapshot.exists && typeof usageSnapshot.get("completedCount") === "number" ? usageSnapshot.get("completedCount") as number : 0;
    if (used >= 4) return { state: "limit" as const, used, resetAt: usage.resetAt };
    const business = businessSnapshot.data() ?? {};
    const websiteUrl = typeof business.websiteUrl === "string" ? business.websiteUrl : "";
    const businessName = typeof business.businessName === "string" && business.businessName.trim() ? business.businessName.trim() : "Google Business Profile";
    transaction.set(businessRef, { profileUrl, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(reportRef, {
      businessId, businessName, profileUrl, websiteUrl: websiteUrl || null,
      auditType: "google-business-profile", status: "running", startedAtMs: Date.now(),
      createdAt: FieldValue.serverTimestamp(), startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { state: "started" as const, businessName, websiteUrl };
  });
}

export async function updateCustomerGbpAuditProgress(uid: string, auditId: string, input: { attempted: number; url: string; statusCode: number | null; scanned: boolean }) {
  await getDatabase().collection("users").doc(uid).collection("auditReports").doc(auditId).set({
    status: "running", progress: {
      attempted: Math.max(0, Math.min(20, input.attempted)), limit: 20,
      currentUrl: input.url.slice(0, 2048), statusCode: input.statusCode, currentPageScanned: input.scanned,
    }, updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function finishCustomerGbpAudit(uid: string, auditId: string, input: {
  status: "completed" | "partial" | "failed";
  profileData: Record<string, unknown>;
  seo: WebsiteAuditResult | null;
  ai: AIAnalysis | null;
  error?: string;
}) {
  const userRef = getDatabase().collection("users").doc(uid);
  const reportRef = userRef.collection("auditReports").doc(auditId);
  const usage = getUtcAuditPeriod();
  const usageRef = userRef.collection("auditUsage").doc(usage.periodId);
  return getDatabase().runTransaction(async transaction => {
    const [reportSnapshot, usageSnapshot] = await Promise.all([transaction.get(reportRef), transaction.get(usageRef)]);
    if (!reportSnapshot.exists) return { state: "not-found" as const };
    const used = usageSnapshot.exists && typeof usageSnapshot.get("completedCount") === "number" ? usageSnapshot.get("completedCount") as number : 0;
    if (input.status !== "completed") {
      transaction.set(reportRef, {
        status: input.status, profileData: input.profileData, seo: input.seo, ai: input.ai,
        score: input.seo?.score ?? null, error: input.error?.slice(0, 300) ?? null,
        completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { state: input.status as "partial" | "failed" };
    }
    const decision = decideAuditCompletion(reportSnapshot.get("status"), used);
    if (decision === "duplicate") return { state: "duplicate" as const, report: reportSnapshot.data() };
    if (decision === "limit") {
      transaction.set(reportRef, { status: "quota-exceeded", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { state: "limit" as const, used, resetAt: usage.resetAt };
    }
    transaction.set(reportRef, {
      status: "completed", profileData: input.profileData, seo: input.seo, ai: input.ai,
      score: input.seo?.score ?? null,
      dataSource: input.seo ? "submitted-google-profile-url-and-public-website-crawl" : "submitted-google-profile-url-only",
      completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(usageRef, { completedCount: used + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { state: "completed" as const, used: used + 1, resetAt: usage.resetAt };
  });
}

export async function beginCustomerSeoAudit(uid: string, businessId: string, auditId: string) {
  const userRef = getDatabase().collection("users").doc(uid);
  const businessRef = userRef.collection("businesses").doc(businessId);
  const reportRef = userRef.collection("auditReports").doc(auditId);
  const usage = await getCustomerAuditUsage(uid);
  return getDatabase().runTransaction(async transaction => {
    const [businessSnapshot, reportSnapshot, usageSnapshot] = await Promise.all([
      transaction.get(businessRef), transaction.get(reportRef), transaction.get(userRef.collection("auditUsage").doc(usage.periodId)),
    ]);
    if (!businessSnapshot.exists) return { state: "not-found" as const };
    if (reportSnapshot.exists && reportSnapshot.get("status") === "completed") return { state: "completed" as const, report: reportSnapshot.data() };
    if (reportSnapshot.exists && reportSnapshot.get("status") === "running") {
      const started = reportSnapshot.get("startedAtMs");
      if (typeof started === "number" && Date.now() - started < 10 * 60_000) return { state: "running" as const };
    }
    const used = usageSnapshot.exists && typeof usageSnapshot.get("completedCount") === "number" ? usageSnapshot.get("completedCount") as number : 0;
    if (used >= 4) return { state: "limit" as const, used, resetAt: usage.resetAt };
    const business = businessSnapshot.data() ?? {};
    const websiteUrl = typeof business.websiteUrl === "string" ? business.websiteUrl : "";
    if (!websiteUrl) return { state: "website-required" as const };
    transaction.set(reportRef, {
      businessId, businessName: business.businessName ?? "Business", websiteUrl,
      auditType: "website-seo", status: "running", startedAtMs: Date.now(),
      startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { state: "started" as const, businessName: String(business.businessName ?? "Business"), websiteUrl };
  });
}

export async function finishCustomerSeoAudit(uid: string, auditId: string, input: {
  status: "completed" | "partial" | "failed";
  seo: WebsiteAuditResult | null;
  pageSpeed: PageSpeedAudit | null;
  ai: AIAnalysis | null;
  error?: string;
}) {
  const userRef = getDatabase().collection("users").doc(uid);
  const reportRef = userRef.collection("auditReports").doc(auditId);
  const usage = getUtcAuditPeriod();
  const usageRef = userRef.collection("auditUsage").doc(usage.periodId);
  return getDatabase().runTransaction(async transaction => {
    const [reportSnapshot, usageSnapshot] = await Promise.all([transaction.get(reportRef), transaction.get(usageRef)]);
    if (!reportSnapshot.exists) return { state: "not-found" as const };
    const used = usageSnapshot.exists && typeof usageSnapshot.get("completedCount") === "number" ? usageSnapshot.get("completedCount") as number : 0;
    const decision = decideAuditCompletion(reportSnapshot.get("status"), used);
    if (decision === "duplicate") return { state: "duplicate" as const, report: reportSnapshot.data() };
    if (input.status !== "completed") {
      transaction.set(reportRef, {
        status: input.status, seo: input.seo, pageSpeed: input.pageSpeed, ai: input.ai,
        error: input.error?.slice(0, 300) ?? null, updatedAt: FieldValue.serverTimestamp(), completedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { state: input.status as "partial" | "failed" };
    }
    if (decision === "limit") {
      transaction.set(reportRef, { status: "quota-exceeded", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { state: "limit" as const, used, resetAt: usage.resetAt };
    }
    transaction.set(reportRef, {
      status: "completed", seo: input.seo, pageSpeed: input.pageSpeed, ai: input.ai,
      score: input.seo?.score ?? null, dataSource: "website-crawl-and-google-pagespeed", updatedAt: FieldValue.serverTimestamp(), completedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.set(usageRef, { completedCount: used + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { state: "completed" as const, used: used + 1, resetAt: usage.resetAt };
  });
}

export async function updateCustomerSeoAuditProgress(uid: string, auditId: string, input: { attempted: number; limit: number; url: string; statusCode: number | null; scanned: boolean }) {
  await getDatabase().collection("users").doc(uid).collection("auditReports").doc(auditId).set({
    status: "running", progress: {
      attempted: Math.max(0, Math.min(20, input.attempted)), limit: 20,
      currentUrl: input.url.slice(0, 2048), statusCode: input.statusCode, currentPageScanned: input.scanned,
    }, updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function failCustomerSeoAudit(uid: string, auditId: string, message: string) {
  await getDatabase().collection("users").doc(uid).collection("auditReports").doc(auditId).set({
    status: "failed", error: message.slice(0, 300), updatedAt: FieldValue.serverTimestamp(), completedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function createCustomerBusiness(uid: string, input: {
  profileUrl: string;
}) {
  const db = getDatabase();
  const collection = db.collection("users").doc(uid).collection("businesses");
  const profileUrl = normalizeGoogleBusinessProfileUrl(input.profileUrl);
  // Also recognize legacy records saved before URL canonicalization was added.
  const existing = await collection.get();
  const match = existing.docs.find(document => {
    const savedUrl = document.get("profileUrl");
    if (typeof savedUrl !== "string") return false;
    try { return normalizeGoogleBusinessProfileUrl(savedUrl) === profileUrl; }
    catch { return false; }
  });
  if (match) return { id: match.id, reused: true };

  // Deterministic UID-scoped ID makes concurrent repeats of the same normalized URL idempotent.
  const id = getGoogleBusinessProfileKey(profileUrl);
  const businessRef = collection.doc(id);
  const reused = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(businessRef);
    if (snapshot.exists) return true;
    transaction.create(businessRef, {
      profileUrl,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      auditStatus: "profile_data_unavailable",
    });
    return false;
  });
  return { id, reused };
}

export async function updateCustomerWebsite(uid: string, businessId: string, websiteUrl: string) {
  const ref = getDatabase().collection("users").doc(uid).collection("businesses").doc(businessId);
  const snapshot = await ref.get();
  if (!snapshot.exists) return false;
  await ref.update({ websiteUrl, updatedAt: FieldValue.serverTimestamp() });
  return true;
}
