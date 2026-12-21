import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { LocalAuditAnswers } from "@/lib/local-audit";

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
  const auditsSnapshot = await db.collection("users").doc(uid)
    .collection("auditReports").orderBy("createdAt", "desc").limit(6).get();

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
        businessName: data.businessName,
        profileUrl: data.profileUrl,
        location: data.location,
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
        createdAt: createdAt instanceof Date ? createdAt.toISOString() : null,
      };
    }),
  };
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

export async function createCustomerAudit(uid: string, businessId: string, input: {
  answers: LocalAuditAnswers;
  score: number;
  completed: number;
  total: number;
  recommendations: Array<{
    id: string;
    priority: string;
    title: string;
    action: string;
    status: string;
  }>;
}) {
  const businessRef = getDatabase().collection("users").doc(uid)
    .collection("businesses").doc(businessId);
  const businessSnapshot = await businessRef.get();
  if (!businessSnapshot.exists) return null;
  const business = businessSnapshot.data() ?? {};
  const reportRef = getDatabase().collection("users").doc(uid).collection("auditReports").doc();
  await reportRef.create({
    businessId,
    businessName: business.businessName ?? "Business",
    profileUrl: business.profileUrl ?? "",
    location: business.location ?? "",
    answers: input.answers,
    score: input.score,
    completed: input.completed,
    total: input.total,
    recommendations: input.recommendations,
    dataSource: "customer-self-check",
    createdAt: FieldValue.serverTimestamp(),
  });
  return reportRef.id;
}

export async function createCustomerBusiness(uid: string, input: {
  businessName: string;
  profileUrl: string;
  location: string;
  websiteUrl: string | null;
  targetKeywords: string[];
  serviceArea: string;
}) {
  const businessRef = getDatabase().collection("users").doc(uid).collection("businesses").doc();
  await businessRef.create({
    ...input,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    auditStatus: "integration_required",
  });
  return businessRef.id;
}
