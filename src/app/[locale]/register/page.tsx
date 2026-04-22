"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const formData = new FormData(e.currentTarget);
    const body = {
      email: formData.get("email"),
      password: formData.get("password"),
      name: formData.get("name"),
      familyName: formData.get("familyName"),
    };

    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(typeof data.error === "string" ? data.error : "Fehler bei der Registrierung");
      setLoading(false);
      return;
    }

    const signInResult = await signIn("credentials", {
      email: body.email,
      password: body.password,
      redirect: false,
    });
    if (signInResult?.error) {
      setLoading(false);
      router.push("/login");
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <svg viewBox="0 0 64 64" fill="none" className="w-16 h-16 mx-auto mb-3 text-amber-600">
            <circle cx="32" cy="34" r="18" stroke="currentColor" strokeWidth="2" />
            <circle cx="32" cy="34" r="12" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
            <path d="M16 14v20M16 14c2 0 4 2 4 5s-2 5-4 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M48 14v6m0 0v14m0-14h-3m3 0h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h1 className="text-2xl font-bold text-stone-900">Mise en Place</h1>
          <p className="text-stone-400 text-sm mt-1">Konto erstellen</p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl shadow-sm border border-stone-200 p-8 space-y-4"
        >
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3">
              {error}
            </div>
          )}
          <div className="space-y-3">
            <input
              name="name"
              type="text"
              placeholder="Dein Name"
              required
              autoComplete="given-name"
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
            <input
              name="familyName"
              type="text"
              placeholder="Familien-Name"
              required
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
            <input
              name="email"
              type="email"
              placeholder="E-Mail"
              required
              autoComplete="email"
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
            <input
              name="password"
              type="password"
              placeholder="Passwort (min. 12 Zeichen)"
              required
              minLength={12}
              autoComplete="new-password"
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 text-white py-3 rounded-xl text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {loading ? "Wird registriert…" : "Konto erstellen"}
          </button>
          <p className="text-center text-sm text-stone-400">
            Schon ein Konto?{" "}
            <Link href="/login" className="text-indigo-600 hover:underline font-medium">
              Anmelden
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
