import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

function getFirebaseAdminApp() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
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
  };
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
