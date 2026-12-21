"use client";

import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase/client";

export function LogoutButton() {
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/session", { method: "DELETE" });
    const auth = getFirebaseAuth();
    if (auth) await signOut(auth);
    router.replace("/");
    router.refresh();
  }

  return <button onClick={logout}>Logout</button>;
}
