"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sendError, setSendError] = useState("");
  const searchParams = useSearchParams();
  const isNotInvited = searchParams.get("error") === "NotInvited";

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setSendError("");
    const result = await signIn("resend", { email, redirect: false, callbackUrl: "/" });
    setLoading(false);
    if (result?.error) {
      setSendError("Diese E-Mail ist nicht eingeladen. Bitte wende dich an einen Admin.");
      return;
    }
    setSent(true);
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
          <h1 className="text-2xl font-bold text-stone-900" style={{fontFamily: "var(--font-display)"}}>Mise en Place</h1>
          <p className="text-stone-400 text-sm mt-1">Familienrezepte einfach verwalten</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-8 space-y-4">
          {(isNotInvited || sendError) && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 text-center">
              {sendError || "Dieses Konto ist nicht eingeladen. Bitte wende dich an einen Admin."}
            </div>
          )}
          {sent ? (
            <div className="text-center space-y-2 py-2">
              <p className="text-stone-700 font-medium">Link verschickt!</p>
              <p className="text-stone-400 text-sm">Schau in dein Postfach — der Link ist 24 Stunden gültig.</p>
            </div>
          ) : (
            <form onSubmit={handleMagicLink} className="space-y-3">
              <input
                type="email"
                name="email"
                aria-label="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="deine@email.de"
                required
                className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm text-stone-700 placeholder-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-amber-600 text-white rounded-xl px-4 py-3 text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-50"
              >
                {loading ? "Wird gesendet…" : "Magic Link senden"}
              </button>
            </form>
          )}

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-stone-100" />
            </div>
            <div className="relative flex justify-center text-xs text-stone-300 bg-white px-3">oder</div>
          </div>

          <button
            onClick={() => signIn("google", { callbackUrl: "/" })}
            className="w-full flex items-center justify-center gap-3 border border-stone-200 rounded-xl px-4 py-3 text-sm font-medium text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <GoogleIcon />
            Mit Google anmelden
          </button>
        </div>
      </div>
    </div>
  );
}
