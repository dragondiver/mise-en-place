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
      setError("Registrierung erfolgreich, aber Anmeldung fehlgeschlagen. Bitte melde dich manuell an.");
      setLoading(false);
      router.push("/login");
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <form
        onSubmit={handleSubmit}
        className="bg-white p-8 rounded-xl shadow-md w-full max-w-md space-y-4"
      >
        <h1 className="text-2xl font-bold text-center">Registrieren</h1>
        {error && (
          <p className="text-red-500 text-sm text-center">{error}</p>
        )}
        <input
          name="name"
          type="text"
          placeholder="Dein Name"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="familyName"
          type="text"
          placeholder="Familien-Name"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="email"
          type="email"
          placeholder="Email"
          required
          className="w-full border rounded-lg px-4 py-2"
        />
        <input
          name="password"
          type="password"
          placeholder="Passwort (min. 12 Zeichen)"
          required
          minLength={12}
          className="w-full border rounded-lg px-4 py-2"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-indigo-600 text-white py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? "..." : "Registrieren"}
        </button>
        <p className="text-center text-sm text-gray-500">
          Schon ein Konto?{" "}
          <Link href="/login" className="text-indigo-600 hover:underline">
            Anmelden
          </Link>
        </p>
      </form>
    </div>
  );
}
