"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from "firebase/auth";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase/client";

type Mode = "login" | "register" | "forgot";

const friendlyError = (error: unknown) => {
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
  if (code.includes("unauthorized-domain")) return "Yeh website domain Firebase Auth mein authorized nahi hai. Firebase Console ke Authorized domains mein current domain add karein.";
  if (code.includes("operation-not-allowed") || code.includes("configuration-not-found")) return "Google ya Email sign-in Firebase Console mein enable nahi hai.";
  if (code.includes("invalid-api-key")) return "Firebase Web config/API key sahi load nahi hui. `.env.local` check karke dev server restart karein.";
  if (code.includes("popup-blocked")) return "Popup block hua. Google login ko redirect mode mein dobara kholiye.";
  if (code.includes("cancelled-popup-request")) return "Google login cancel hua. Jab ready hon, dobara try karein.";
  if (code.includes("invalid-credential") || code.includes("wrong-password")) return "Email ya password sahi nahi hai. Dobara check karein.";
  if (code.includes("email-already-in-use")) return "Is email se account pehle se bana hua hai. Login try karein.";
  if (code.includes("weak-password")) return "Password kam se kam 6 characters ka rakhein.";
  if (code.includes("popup-closed-by-user")) return "Google sign-in window band ho gayi. Dobara try karein.";
  if (code.includes("too-many-requests")) return "Kaafi attempts ho chuke hain. Thodi der baad try karein.";
  if (code.includes("network-request-failed")) return "Network issue hai. Internet check karke dobara try karein.";
  return error instanceof Error ? error.message : "Kuch gadbad hui. Dobara try karein.";
};

async function establishSession(idToken: string) {
  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Secure login abhi available nahi hai.");
}

async function createCustomerProfile(idToken: string) {
  const response = await fetch("/api/auth/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Account profile save nahi hua.");
}

export function AuthForm({ mode }: { mode: Mode }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const redirectHandled = useRef(false);

  const title = mode === "register" ? "Apna account banayein" : mode === "forgot" ? "Password reset karein" : "Welcome back";

  useEffect(() => {
    if (redirectHandled.current || !isFirebaseConfigured) return;
    redirectHandled.current = true;
    const auth = getFirebaseAuth();
    if (!auth) return;

    void getRedirectResult(auth).then(async result => {
      if (!result) return;
      setBusy(true);
      const idToken = await result.user.getIdToken();
      await establishSession(idToken);
      router.replace("/dashboard");
      router.refresh();
    }).catch(caught => setError(friendlyError(caught))).finally(() => setBusy(false));
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase setup pending hai. Neeche diye setup ke baad try karein.");
      if (mode === "forgot") {
        await sendPasswordResetEmail(auth, email);
        setMessage("Password reset link aapke email par bhej diya hai. Inbox aur spam folder check karein.");
      } else if (mode === "register") {
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        if (name.trim()) await updateProfile(credential.user, { displayName: name.trim() });
        await sendEmailVerification(credential.user);
        await createCustomerProfile(await credential.user.getIdToken());
        await signOut(auth);
        setMessage("Account ban gaya. Email verification link check karke phir login karein.");
      } else {
        const credential = await signInWithEmailAndPassword(auth, email, password);
        if (!credential.user.emailVerified) {
          await sendEmailVerification(credential.user);
          await signOut(auth);
          setMessage("Email abhi verify nahi hua tha, isliye naya verification link bheja hai. Inbox aur spam folder check karein.");
          return;
        }
        await establishSession(await credential.user.getIdToken());
        router.push("/dashboard");
        router.refresh();
      }
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function googleSignIn() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase setup pending hai. Neeche diye setup ke baad try karein.");
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        const credential = await signInWithPopup(auth, provider);
        await establishSession(await credential.user.getIdToken());
        router.push("/dashboard");
        router.refresh();
      } catch (popupError) {
        const code = typeof popupError === "object" && popupError && "code" in popupError ? String(popupError.code) : "";
        if (code.includes("popup-blocked") || code.includes("operation-not-supported-in-this-environment")) {
          await signInWithRedirect(auth, provider);
          return;
        }
        throw popupError;
      }
    } catch (caught) {
      setError(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  return <section className="auth-card">
    <Link className="auth-brand" href="/"> <span className="brand-mark">c<span>✦</span></span><span>consifo<span>.ai</span></span></Link>
    <div className="auth-heading"><span className="eyebrow">CONSIFO AI ACCOUNT</span><h1>{title}</h1><p>{mode === "register" ? "Business workspace ke liye apni login details set karein." : mode === "forgot" ? "Hum aapko secure reset link email karenge." : "Apne business workspace mein sign in karein."}</p></div>
    {!isFirebaseConfigured && <div className="auth-notice" role="status">Firebase web configuration abhi set nahi hai. `.env.local` setup ke baad sign-in flows kaam karenge.</div>}
    <form className="auth-form" onSubmit={onSubmit}>
      {mode === "register" && <label>Your name<input autoComplete="name" type="text" value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Your name"/></label>}
      <label>Email address<input autoComplete="email" type="email" value={email} onChange={event => setEmail(event.target.value)} required placeholder="you@business.com"/></label>
      {mode !== "forgot" && <label>Password<input autoComplete={mode === "register" ? "new-password" : "current-password"} type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={6} placeholder="At least 6 characters"/></label>}
      <button className="button auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "register" ? "Create account" : mode === "forgot" ? "Send reset link" : "Login"}<span>→</span></button>
    </form>
    {mode !== "forgot" && <><div className="auth-divider"><span>or</span></div><button className="google-button" type="button" onClick={googleSignIn} disabled={busy}><b>G</b> {mode === "register" ? "Sign up with Google" : "Continue with Google"}</button></>}
    {mode === "login" && <Link className="auth-forgot" href="/forgot-password">Forgot password?</Link>}
    {error && <p className="auth-feedback auth-error" role="alert">{error}</p>}{message && <p className="auth-feedback auth-success" role="status">{message}</p>}
    <p className="auth-switch">{mode === "register" ? <>Already have an account? <Link href="/login">Login</Link></> : mode === "forgot" ? <>Password yaad aa gaya? <Link href="/login">Login</Link></> : <>Naya account chahiye? <Link href="/register">Sign up</Link></>}</p>
  </section>;
}
