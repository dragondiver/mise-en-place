"use client";

import { useState } from "react";
import { signIn, getProviders } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { request } from "@/lib/client-request";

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

type Step = "email" | "code";

export default function LoginPage() {
  const t = useTranslations("auth");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<Step>("email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const searchParams = useSearchParams();
  const isNotInvited = searchParams.get("error") === "NotInvited";
  const callbackUrl = searchParams.get("callbackUrl") || "/";

  async function handleRequestCode(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError("");
    const res = await request("/api/auth/send-code", "POST", { email: email.trim() });
    setLoading(false);
    if (res.status === 429) {
      setError(t("tooManyRequests"));
      return;
    }
    if (!res.ok) {
      setError(t("sendCodeFailedRetry"));
      return;
    }
    setStep("code");
  }

  async function submitCode(value: string) {
    setLoading(true);
    setError("");
    let result;
    try {
      // Without a connection signIn() does not throw at its first request, it
      // leaves for the error page. Asking first keeps the typed code on screen.
      if (!(await getProviders())) throw new Error("auth_unreachable");
      result = await signIn("email-otp", {
        email: email.trim().toLowerCase(),
        code: value,
        redirect: false,
        callbackUrl,
      });
    } catch {
      setError(t("signInFailed"));
      setLoading(false);
      return;
    }
    setLoading(false);
    // Anything but a refused code (no CSRF token, server trouble) says nothing
    // about it: keep what was typed.
    if (result?.error === "MissingCSRF" || result?.error === "Configuration") {
      setError(t("signInFailed"));
      return;
    }
    if (result?.error) {
      setError(
        result.code === "NotInvited"
          ? t("notInvited")
          : t("invalidCode"),
      );
      setCode("");
      return;
    }
    window.location.href = result?.url ?? callbackUrl;
  }

  function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    setError("");
    if (digits.length === 6) {
      submitCode(digits);
    }
  }

  async function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    submitCode(code);
  }

  async function handleResend() {
    setLoading(true);
    setError("");
    const res = await request("/api/auth/send-code", "POST", { email: email.trim() });
    setLoading(false);
    if (res.status === 429) {
      setError(t("tooManyRequests"));
      return;
    }
    if (!res.ok) {
      setError(t("sendCodeFailed"));
    }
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
          <p className="text-stone-400 text-sm mt-1">{t("subtitle")}</p>
          <Link href="/demo" className="inline-block text-amber-700 text-sm mt-2 hover:text-amber-800">
            {t("demoLink")}
          </Link>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-stone-200 p-8 space-y-4">
          {(isNotInvited || error) && (
            <div role="alert" className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 text-center">
              {error || t("notInvited")}
            </div>
          )}

          {step === "email" ? (
            <form onSubmit={handleRequestCode} className="space-y-3">
              <input
                type="email"
                name="email"
                aria-label={t("email")}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("emailPlaceholder")}
                required
                className="w-full border border-stone-200 rounded-xl px-4 py-3 text-sm text-stone-700 placeholder-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-amber-600 text-white rounded-xl px-4 py-3 text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-50"
              >
                {loading ? t("sending") : t("requestCode")}
              </button>
            </form>
          ) : (
            <form onSubmit={handleCodeSubmit} className="space-y-3">
              <p className="text-stone-700 text-sm text-center">
                {t.rich("codeSentTo", {
                  email,
                  strong: (chunks) => <span className="font-medium">{chunks}</span>,
                })}
              </p>
              <input
                type="text"
                name="code"
                aria-label={t("codeLabel")}
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={code}
                onChange={handleCodeChange}
                placeholder="000000"
                autoFocus
                required
                className="w-full border border-stone-200 rounded-xl px-4 py-3 text-center text-2xl font-mono tracking-[0.5em] text-stone-700 placeholder-stone-200 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                style={{ fontVariantNumeric: "tabular-nums" }}
              />
              <button
                type="submit"
                disabled={loading || code.length !== 6}
                className="w-full bg-amber-600 text-white rounded-xl px-4 py-3 text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-50"
              >
                {loading ? t("verifying") : t("login")}
              </button>
              <div className="flex justify-between text-xs text-stone-400 pt-1">
                <button
                  type="button"
                  onClick={() => { setStep("email"); setCode(""); setError(""); }}
                  className="hover:text-stone-600"
                >
                  {t("otherEmail")}
                </button>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="hover:text-stone-600 disabled:opacity-50"
                >
                  {t("resendCode")}
                </button>
              </div>
            </form>
          )}

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-stone-100" />
            </div>
            <div className="relative flex justify-center text-xs text-stone-300 bg-white px-3">{t("or")}</div>
          </div>

          <button
            onClick={() => signIn("google", { callbackUrl })}
            className="w-full flex items-center justify-center gap-3 border border-stone-200 rounded-xl px-4 py-3 text-sm font-medium text-stone-700 hover:bg-stone-50 transition-colors"
          >
            <GoogleIcon />
            {t("signInWithGoogle")}
          </button>
        </div>
      </div>
    </div>
  );
}
