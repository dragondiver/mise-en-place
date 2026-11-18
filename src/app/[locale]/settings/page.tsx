"use client";

import { useSession, signOut } from "next-auth/react";
import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import type { Session } from "next-auth";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { CategorySortOrder } from "@/components/CategorySortOrder";
import { ShoppingStandards } from "@/components/ShoppingStandards";
import { PageHelp } from "@/components/PageHelp";

type SiteUser = { id: string; name: string; email: string; role: string; createdAt: string; favoriteCount: number; noteCount: number };
type SiteInvite = { id: string; email: string; createdAt: string; usedAt: string | null };

function AdminSection() {
  const t = useTranslations("settings");
  const { data: session } = useSession();
  const [users, setUsers] = useState<SiteUser[]>([]);
  const [invites, setInvites] = useState<SiteInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteStatus, setInviteStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [inviteError, setInviteError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const loadData = useCallback(() => {
    Promise.all([fetch("/api/admin/users"), fetch("/api/admin/invitations")]).then(
      ([usersRes, invitesRes]) => {
        if (usersRes.ok) usersRes.json().then((data: SiteUser[]) => setUsers(data));
        if (invitesRes.ok) invitesRes.json().then((data: SiteInvite[]) => setInvites(data));
      }
    );
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteStatus("loading");
    setInviteError("");
    const res = await fetch("/api/admin/invitations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail }),
    });
    if (res.ok) {
      setInviteStatus("done");
      setInviteEmail("");
      loadData();
    } else {
      const data = await res.json() as { error?: string };
      setInviteError(data.error ?? "Fehler");
      setInviteStatus("error");
    }
  }

  async function revokeInvite(id: string) {
    await fetch(`/api/admin/invitations/${id}`, { method: "DELETE" });
    setInvites((prev) => prev.filter((i) => i.id !== id));
  }

  async function deleteUser(id: string) {
    setDeletingId(id);
    setConfirmDeleteId(null);
    setDeleteError("");
    try {
      const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
      if (res.ok) {
        setUsers((prev) => prev.filter((u) => u.id !== id));
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setDeleteError(data.error ?? "Nutzer konnte nicht gelöscht werden");
      }
    } catch {
      setDeleteError("Nutzer konnte nicht gelöscht werden");
    }
    setDeletingId(null);
  }

  return (
    <div className="bg-white rounded-xl border border-amber-200 p-6 space-y-5">
      <h2 className="font-semibold text-stone-900">Admin</h2>

      {/* Users */}
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-stone-500">Nutzer ({users.length})</h3>
        {deleteError && (
          <p role="alert" className="text-xs text-red-600">{deleteError}</p>
        )}
        <ul className="divide-y divide-stone-100">
          {users.map((u) => (
            <li key={u.id} className="py-2 flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-stone-100 flex items-center justify-center text-stone-600 text-xs font-bold flex-shrink-0">
                {u.name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-stone-900 truncate">{u.name}</p>
                <p className="text-xs text-stone-400 truncate">{u.email}</p>
              </div>
              {u.role === "admin" && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-full flex-shrink-0">Admin</span>
              )}
              {u.id !== session?.user?.id && (
                confirmDeleteId === u.id ? (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <span className="text-xs text-stone-500">
                      {t("adminDeleteConfirm")}
                      {u.favoriteCount > 0 && ` ${t("adminDeleteFavorites", { count: u.favoriteCount })}`}
                      {u.noteCount > 0 && ` ${t("adminDeleteNotes", { count: u.noteCount })}`}
                    </span>
                    <button
                      onClick={() => deleteUser(u.id)}
                      disabled={deletingId === u.id}
                      className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
                    >
                      Ja
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
                    >
                      Nein
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmDeleteId(u.id)}
                    disabled={deletingId === u.id}
                    className="text-xs text-stone-300 hover:text-red-500 transition-colors flex-shrink-0 disabled:opacity-50"
                  >
                    löschen
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Invites */}
      <div className="space-y-2 pt-3 border-t">
        <h3 className="text-sm font-medium text-stone-500">Einladungen</h3>
        <form onSubmit={sendInvite} className="flex gap-2">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => { setInviteEmail(e.target.value); setInviteStatus("idle"); }}
            placeholder="neue@email.de"
            required
            className="flex-1 border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={inviteStatus === "loading"}
            className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
          >
            Einladen
          </button>
        </form>
        {inviteStatus === "done" && <p className="text-green-600 text-xs">Einladung gespeichert.</p>}
        {inviteStatus === "error" && <p className="text-red-500 text-xs">{inviteError}</p>}

        {invites.length > 0 && (
          <ul className="space-y-1 mt-2">
            {invites.map((inv) => (
              <li key={inv.id} className="flex items-center gap-2 text-sm">
                <span className={`flex-1 truncate ${inv.usedAt ? "text-stone-400 line-through" : "text-stone-700"}`}>
                  {inv.email}
                </span>
                {inv.usedAt
                  ? <span className="text-[10px] text-stone-400">verwendet</span>
                  : <button onClick={() => revokeInvite(inv.id)} className="text-xs text-stone-300 hover:text-red-500 transition-colors flex-shrink-0">entfernen</button>
                }
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ProfileSection({
  session,
  t,
  tCommon,
}: {
  session: Session | null;
  t: ReturnType<typeof useTranslations>;
  tCommon: ReturnType<typeof useTranslations>;
}) {
  const [editingField, setEditingField] = useState<"name" | "email" | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Email changes are two-step: a code goes to the new address first, the
  // change is only stored once that code comes back (see /api/user/email-change).
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const { update } = useSession();

  function startEdit(field: "name" | "email") {
    setEditingField(field);
    setEditValue(field === "name" ? (session?.user?.name ?? "") : (session?.user?.email ?? ""));
    setError(null);
  }

  async function commitEdit() {
    if (!editingField) return;
    const trimmed = editValue.trim();
    if (!trimmed) { setEditingField(null); return; }

    const currentValue = editingField === "name" ? session?.user?.name : session?.user?.email;
    if (trimmed === currentValue) { setEditingField(null); return; }

    setSaving(true);
    setError(null);

    if (editingField === "email") {
      const res = await fetch("/api/user/email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      setSaving(false);
      if (res.ok) {
        setPendingEmail(trimmed);
        setCode("");
        setEditingField(null);
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setError(data.error ?? t("emailCodeSendFailed"));
      }
      return;
    }

    const res = await fetch("/api/user", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [editingField]: trimmed }),
    });
    setSaving(false);

    if (res.ok) {
      await update(); // refresh NextAuth session
      setEditingField(null);
    } else {
      const data = await res.json().catch(() => ({})) as { error?: string };
      setError(data.error ?? tCommon("saveFailed"));
    }
  }

  async function confirmEmail(value: string) {
    if (!pendingEmail || value.length !== 6) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/user", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: pendingEmail, code: value }),
    });
    setSaving(false);
    if (res.ok) {
      await update(); // refresh NextAuth session
      setPendingEmail(null);
      setCode("");
    } else {
      setError(t("emailCodeInvalid"));
      setCode("");
    }
  }

  function handleCodeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6) confirmEmail(digits);
  }

  function cancelEmailChange() {
    setPendingEmail(null);
    setCode("");
    setError(null);
  }

  return (
    <div className="bg-white rounded-xl border p-6 space-y-3">
      <h2 className="font-semibold">{t("profile")}</h2>
      <div>
        <p className="text-sm text-stone-500">{t("name")}</p>
        {editingField === "name" ? (
          <input
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
              if (e.key === "Escape") setEditingField(null);
            }}
            className="border rounded-lg px-3 py-1.5 text-sm w-full"
            autoFocus
            disabled={saving}
          />
        ) : (
          <button type="button" onClick={() => startEdit("name")} className="flex items-center gap-1.5 group text-left">
            <span className="font-medium text-stone-900">{session?.user?.name}</span>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-3.5 h-3.5 text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0">
              <path d="M11.013 2.5a1.5 1.5 0 0 1 2.121 2.121l-7.5 7.5a1 1 0 0 1-.44.261l-3 .75a.5.5 0 0 1-.606-.606l.75-3a1 1 0 0 1 .261-.44l7.5-7.5z" />
            </svg>
          </button>
        )}
      </div>
      <div>
        <p className="text-sm text-stone-500">{t("email")}</p>
        {pendingEmail ? (
          <form
            onSubmit={(e) => { e.preventDefault(); confirmEmail(code); }}
            className="space-y-2"
          >
            <p className="text-sm text-stone-700">
              {t("emailCodeSent", { email: pendingEmail })}
            </p>
            <input
              type="text"
              name="code"
              aria-label={t("emailCodeLabel")}
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={handleCodeChange}
              placeholder="000000"
              autoFocus
              disabled={saving}
              className="border rounded-lg px-3 py-1.5 text-sm w-40 text-center font-mono tracking-[0.4em]"
              style={{ fontVariantNumeric: "tabular-nums" }}
            />
            <div className="flex gap-3 text-xs text-stone-400">
              <button type="submit" disabled={saving || code.length !== 6} className="hover:text-stone-600 disabled:opacity-50">
                {tCommon("confirm")}
              </button>
              <button type="button" onClick={cancelEmailChange} className="hover:text-stone-600">
                {tCommon("cancel")}
              </button>
            </div>
          </form>
        ) : editingField === "email" ? (
          <input
            type="email"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
              if (e.key === "Escape") setEditingField(null);
            }}
            className="border rounded-lg px-3 py-1.5 text-sm w-full"
            autoFocus
            disabled={saving}
          />
        ) : (
          <button type="button" onClick={() => startEdit("email")} className="flex items-center gap-1.5 group text-left">
            <span className="text-stone-700">{session?.user?.email}</span>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-3.5 h-3.5 text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0">
              <path d="M11.013 2.5a1.5 1.5 0 0 1 2.121 2.121l-7.5 7.5a1 1 0 0 1-.44.261l-3 .75a.5.5 0 0 1-.606-.606l.75-3a1 1 0 0 1 .261-.44l7.5-7.5z" />
            </svg>
          </button>
        )}
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function EditableFamilyName({
  name,
  onSaved,
  tCommon,
}: {
  name: string;
  onSaved: (name: string) => void;
  tCommon: ReturnType<typeof useTranslations>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function commit() {
    const trimmed = value.trim();
    if (!trimmed || trimmed === name) { setEditing(false); setValue(name); return; }
    setSaving(true);
    setError(null);
    const res = await fetch("/api/family", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    setSaving(false);
    if (res.ok) {
      onSaved(trimmed);
      setEditing(false);
    } else {
      setError(tCommon("saveFailed"));
    }
  }

  return (
    <div>
      {editing ? (
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            if (e.key === "Escape") { setEditing(false); setValue(name); }
          }}
          className="border rounded-lg px-3 py-1.5 text-sm w-full"
          autoFocus
          disabled={saving}
        />
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="flex items-center gap-1.5 group text-left">
          <span className="text-stone-800 text-sm font-medium">{name}</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-3.5 h-3.5 text-stone-300 group-hover:text-stone-500 transition-colors flex-shrink-0">
            <path d="M11.013 2.5a1.5 1.5 0 0 1 2.121 2.121l-7.5 7.5a1 1 0 0 1-.44.261l-3 .75a.5.5 0 0 1-.606-.606l.75-3a1 1 0 0 1 .261-.44l7.5-7.5z" />
          </svg>
        </button>
      )}
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </div>
  );
}

type FamilyMember = {
  id: string;
  name: string;
  email: string;
};

type FamilyData = {
  id: string;
  name: string;
  members: FamilyMember[];
  categorySortOrder: string[] | null;
  shoppingStandards: string[] | null;
};

type PendingInvitation = {
  id: string;
  familyName: string;
  inviterName: string;
  inviterEmail: string;
};

type SentInvitation = {
  id: string;
  inviteeName: string | null;
  inviteeEmail: string | null;
};

export default function SettingsPage() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tFaq = useTranslations("faq");
  const { data: session, update: updateSession } = useSession();
  const [family, setFamily] = useState<FamilyData | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteStatus, setInviteStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [inviteError, setInviteError] = useState("");
  const [pendingInvitations, setPendingInvitations] = useState<PendingInvitation[]>([]);
  const [sentInvitations, setSentInvitations] = useState<SentInvitation[]>([]);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const fetchFamily = useCallback(() => {
    return fetch("/api/family")
      .then((res) => {
        if (res.ok) return res.json().then((data: FamilyData) => setFamily(data));
        console.error("GET /api/family returned", res.status);
      })
      .catch(() => { /* Family data is non-critical; fail silently */ });
  }, []);

  const fetchInvitations = useCallback(() => {
    return Promise.all([
      fetch("/api/family/invite/pending"),
      fetch("/api/family/invite/sent"),
    ])
      .then(([pendingRes, sentRes]) => {
        if (pendingRes.ok) pendingRes.json().then((data: PendingInvitation[]) => setPendingInvitations(data));
        if (sentRes.ok) sentRes.json().then((data: SentInvitation[]) => setSentInvitations(data));
      })
      .catch(() => { /* non-critical */ });
  }, []);

  useEffect(() => {
    fetchFamily();
    fetchInvitations();
  }, [fetchFamily, fetchInvitations]);

  const respondToInvitation = useCallback(async (invitationId: string, action: "accept" | "decline") => {
    setRespondingId(invitationId);
    const res = await fetch("/api/family/invite/respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invitationId, action }),
    });
    setRespondingId(null);
    if (res.ok) {
      setPendingInvitations((prev) => prev.filter((i) => i.id !== invitationId));
      if (action === "accept") {
        await fetchFamily();
        updateSession();
      }
    }
  }, [fetchFamily, updateSession]);

  const cancelInvitation = useCallback(async (id: string) => {
    setCancelingId(id);
    const res = await fetch(`/api/family/invite/${id}`, { method: "DELETE" });
    setCancelingId(null);
    if (res.ok) {
      setSentInvitations((prev) => prev.filter((i) => i.id !== id));
    }
  }, []);

  const removeMember = useCallback(async (id: string) => {
    setConfirmRemoveId(null);
    setRemovingId(id);
    await fetch(`/api/family/members/${id}`, { method: "DELETE" }).catch(() => { /* non-critical */ });
    await fetchFamily();
    setRemovingId(null);
  }, [fetchFamily]);

  const handleEmailChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setInviteEmail(e.target.value);
  }, []);

  const handleInvite = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteStatus("loading");
    setInviteError("");

    try {
      const res = await fetch("/api/family/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      });
      if (res.ok) {
        setInviteStatus("success");
        setInviteEmail("");
        fetchFamily(); // Refresh member list
      } else {
        const data = await res.json() as { error?: string };
        setInviteError(data.error ?? t("inviteError"));
        setInviteStatus("error");
      }
    } catch {
      setInviteError(t("inviteError"));
      setInviteStatus("error");
    }
  }, [inviteEmail, fetchFamily, t]);

  return (
    <div className="max-w-lg space-y-6">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <PageHelp pageKey="settings" />
      </div>

      {/* Profile */}
      <ProfileSection session={session} t={t} tCommon={tCommon} />

      {/* Language */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("language")}</h2>
        <LanguageSwitcher />
      </div>

      {/* Family */}
      <div className="bg-white rounded-xl border p-6 space-y-4">
        <h2 className="font-semibold">{t("family")}</h2>
        {family && (
          <EditableFamilyName name={family.name} onSaved={(name) => setFamily((f) => f ? { ...f, name } : f)} tCommon={tCommon} />
        )}

        {/* Pending invitations — inline within family card */}
        {pendingInvitations.length > 0 && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-2">
            <p className="text-xs font-medium text-amber-800">{t("pendingInvitations")}</p>
            {pendingInvitations.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-3">
                <p className="text-sm text-stone-700 leading-snug">
                  {t("invitedBy", { name: inv.inviterName, family: inv.familyName })}
                </p>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => respondToInvitation(inv.id, "accept")}
                    disabled={respondingId === inv.id}
                    className="bg-stone-900 text-white px-3 py-1 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
                  >
                    {t("accept")}
                  </button>
                  <button
                    onClick={() => respondToInvitation(inv.id, "decline")}
                    disabled={respondingId === inv.id}
                    className="bg-stone-200 text-stone-600 px-3 py-1 rounded-lg text-sm hover:bg-stone-300 disabled:opacity-50 transition-colors"
                  >
                    {t("decline")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div>
          <h3 className="text-sm font-medium text-stone-500 mb-2">{t("members")}</h3>
          <ul className="space-y-2">
            {family?.members.map((member) => (
              <li key={member.id} className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-amber-100 flex items-center justify-center text-amber-800 text-xs font-bold flex-shrink-0">
                  {(member.name ?? "?").charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium">{member.name}</p>
                  <p className="text-xs text-stone-400">{member.email}</p>
                </div>
                {member.id !== session?.user?.id && (
                  confirmRemoveId === member.id ? (
                    <div className="flex items-center gap-1">
                      <span className="text-xs text-stone-500">Entfernen?</span>
                      <button
                        onClick={() => removeMember(member.id)}
                        disabled={removingId === member.id}
                        className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
                      >
                        Ja
                      </button>
                      <button
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
                      >
                        Nein
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmRemoveId(member.id)}
                      disabled={removingId === member.id}
                      className="text-xs text-stone-400 hover:text-red-500 transition-colors disabled:opacity-50"
                    >
                      {t("removeMember")}
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>

        <form onSubmit={handleInvite} className="space-y-2 pt-2 border-t">
          <h3 className="text-sm font-medium">{t("inviteMember")}</h3>
          <div className="flex gap-2">
            <input
              value={inviteEmail}
              onChange={handleEmailChange}
              type="email"
              placeholder={t("inviteEmailPlaceholder")}
              required
              className="flex-1 border rounded-lg px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={inviteStatus === "loading"}
              className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
            >
              {inviteStatus === "loading" ? tCommon("loading") : t("invite")}
            </button>
          </div>
          {inviteStatus === "success" && (
            <p className="text-green-600 text-sm">{t("inviteSuccess")}</p>
          )}
          {inviteStatus === "error" && (
            <p className="text-red-500 text-sm">{inviteError}</p>
          )}
          <p className="text-xs text-stone-400">{t("inviteHint")}</p>
        </form>

        {sentInvitations.length > 0 && (
          <div className="pt-2 border-t space-y-2">
            <h3 className="text-sm font-medium text-stone-500">{t("sentInvitations")}</h3>
            <ul className="space-y-2">
              {sentInvitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between gap-3">
                  <div>
                    {inv.inviteeName && <p className="text-sm font-medium">{inv.inviteeName}</p>}
                    <p className="text-xs text-stone-400">{inv.inviteeEmail}</p>
                  </div>
                  {confirmCancelId === inv.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-xs text-stone-500">Absagen?</span>
                      <button
                        onClick={() => { setCancelingId(inv.id); cancelInvitation(inv.id); setConfirmCancelId(null); }}
                        disabled={cancelingId === inv.id}
                        className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
                      >
                        Ja
                      </button>
                      <button
                        onClick={() => setConfirmCancelId(null)}
                        className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
                      >
                        Nein
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmCancelId(inv.id)}
                      disabled={cancelingId === inv.id}
                      className="text-xs text-stone-400 hover:text-red-500 disabled:opacity-50 transition-colors shrink-0"
                    >
                      {t("cancelInvitation")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {/* Shopping Standards */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("shoppingStandards")}</h2>
        <p className="text-sm text-stone-500">{t("shoppingStandardsHint")}</p>
        {family && <ShoppingStandards initialStandards={family.shoppingStandards} />}
      </div>

      {/* Category Sort Order */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("categoryOrder")}</h2>
        {family ? (
          <CategorySortOrder initialOrder={family.categorySortOrder} />
        ) : (
          <p className="text-sm text-stone-400">{tCommon("loading")}</p>
        )}
      </div>

      {/* Admin section — only visible to admins */}
      {session?.user?.role === "admin" && <AdminSection />}

      {/* FAQ */}
      <Link
        href="/faq"
        className="block w-full text-center py-3 text-sm text-stone-400 hover:text-stone-700 transition-colors"
      >
        {tFaq("title")}
      </Link>

      {/* Logout */}
      <button
        onClick={() => signOut({ callbackUrl: "/login" })}
        className="w-full py-3 text-sm text-stone-500 hover:text-red-600 transition-colors"
      >
        {t("logout")}
      </button>
    </div>
  );
}
