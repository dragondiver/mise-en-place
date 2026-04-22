"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const formData = new FormData(e.currentTarget);
    const result = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });
    setLoading(false);
    if (result?.error) {
      setError("Ungültige Anmeldedaten");
    } else {
      router.push("/");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 px-4">
      <div className="w-full max-w-sm">
        {/* Brand */}
        <div className="text-center mb-8">
          <svg viewBox="0 0 64 64" fill="none" className="w-16 h-16 mx-auto mb-3 text-amber-600">
            <circle cx="32" cy="34" r="18" stroke="currentColor" strokeWidth="2" />
            <circle cx="32" cy="34" r="12" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
            <path d="M16 14v20M16 14c2 0 4 2 4 5s-2 5-4 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M48 14v6m0 0v14m0-14h-3m3 0h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h1 className="text-2xl font-bold text-stone-900">Mise en Place</h1>
          <p className="text-stone-400 text-sm mt-1">Familienrezepte einfach verwalten</p>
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
              placeholder="Passwort"
              required
              minLength={12}
              autoComplete="current-password"
              className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm bg-stone-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 text-white py-3 rounded-xl text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {loading ? "Wird angemeldet…" : "Anmelden"}
          </button>
          <p className="text-center text-sm text-stone-400">
            Noch kein Konto?{" "}
            <Link href="/register" className="text-indigo-600 hover:underline font-medium">
              Registrieren
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
