"use client";

import { useSession, signOut } from "next-auth/react";
import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { translateApiError } from "@/lib/api-errors";
import { request } from "@/lib/client-request";
import type { Session } from "next-auth";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { CategorySortOrder } from "@/components/CategorySortOrder";
import { ShoppingStandards } from "@/components/ShoppingStandards";
import { IngredientMappings } from "@/components/IngredientMappings";
import { PageHelp } from "@/components/PageHelp";
import { AdminUserDeleteControl, type AdminDeleteInfo } from "@/components/AdminUserDeleteControl";

type SiteUser = AdminDeleteInfo & { id: string; name: string; email: string; role: string; createdAt: string };
type SiteInvite = { id: string; email: string; createdAt: string; usedAt: string | null };

function AdminSection() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tErr = useTranslations("apiErrors");
  const { data: session } = useSession();
  const [users, setUsers] = useState<SiteUser[]>([]);
  const [invites, setInvites] = useState<SiteInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteStatus, setInviteStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [inviteError, setInviteError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [revokeError, setRevokeError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);

  const loadData = useCallback(() => {
    Promise.all([
      request<SiteUser[]>("/api/admin/users", "GET"),
      request<SiteInvite[]>("/api/admin/invitations", "GET"),
    ]).then(([usersRes, invitesRes]) => {
      const users = usersRes.ok && Array.isArray(usersRes.data) ? usersRes.data : null;
      const invites = invitesRes.ok && Array.isArray(invitesRes.data) ? invitesRes.data : null;
      if (users) setUsers(users);
      if (invites) setInvites(invites);
      setLoadFailed(!users || !invites);
    });
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteStatus("loading");
    setInviteError("");
    const res = await request("/api/admin/invitations", "POST", { email: inviteEmail });
    if (res.ok) {
      setInviteStatus("done");
      setInviteEmail("");
      loadData();
    } else {
      setInviteError(translateApiError(tErr, res.code, t("adminError")));
      setInviteStatus("error");
    }
  }

  async function revokeInvite(id: string) {
    setRevokeError("");
    const res = await request(`/api/admin/invitations/${id}`, "DELETE");
    if (res.ok) setInvites((prev) => prev.filter((i) => i.id !== id));
    else setRevokeError(translateApiError(tErr, res.code, tCommon("deleteFailed")));
  }

  async function deleteUser(id: string) {
    setDeletingId(id);
    setDeleteError("");
    try {
      const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
      if (res.ok) {
        setUsers((prev) => prev.filter((u) => u.id !== id));
      } else {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setDeleteError(translateApiError(tErr, data.error, t("adminDeleteFailed")));
      }
    } catch {
      setDeleteError(t("adminDeleteFailed"));
    }
    setDeletingId(null);
  }

  return (
    <div className="bg-white rounded-xl border border-amber-200 p-6 space-y-5">
      <h2 className="font-semibold text-stone-900">{t("adminTitle")}</h2>
      {loadFailed && <p role="alert" className="text-xs text-red-600">{tCommon("loadFailed")}</p>}

      {/* Users */}
      <div className="space-y-2">
        <h3 className="text-sm font-medium text-stone-500">{t("adminUsers", { count: users.length })}</h3>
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
                <span className="text-[10px] font-semibold px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-full flex-shrink-0">{t("adminBadge")}</span>
              )}
              {u.id !== session?.user?.id && (
                <AdminUserDeleteControl
                  user={u}
                  busy={deletingId === u.id}
                  onDelete={() => deleteUser(u.id)}
                />
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Invites */}
      <div className="space-y-2 pt-3 border-t">
        <h3 className="text-sm font-medium text-stone-500">{t("adminInvitations")}</h3>
        <form onSubmit={sendInvite} className="flex gap-2">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => { setInviteEmail(e.target.value); setInviteStatus("idle"); }}
            placeholder={t("adminInvitePlaceholder")}
            required
            className="flex-1 border border-stone-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={inviteStatus === "loading"}
            className="bg-stone-900 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-stone-800 disabled:opacity-50 transition-colors"
          >
            {t("adminInviteButton")}
          </button>
        </form>
        {inviteStatus === "done" && <p className="text-green-600 text-xs">{t("adminInviteSaved")}</p>}
        {inviteStatus === "error" && <p className="text-red-500 text-xs">{inviteError}</p>}

        {invites.length > 0 && (
          <ul className="space-y-1 mt-2">
            {invites.map((inv) => (
              <li key={inv.id} className="flex items-center gap-2 text-sm">
                <span className={`flex-1 truncate ${inv.usedAt ? "text-stone-400 line-through" : "text-stone-700"}`}>
                  {inv.email}
                </span>
                {inv.usedAt
                  ? <span className="text-[10px] text-stone-400">{t("adminInviteUsed")}</span>
                  : <button onClick={() => revokeInvite(inv.id)} className="text-xs text-stone-300 hover:text-red-500 transition-colors flex-shrink-0">{t("adminInviteRemove")}</button>
                }
              </li>
            ))}
          </ul>
        )}
        {revokeError && <p role="alert" className="text-red-500 text-xs">{revokeError}</p>}
      </div>
    </div>
  );
}

function ProfileSection({
  session,
  t,
  tCommon,
  tErr,
}: {
  session: Session | null;
  t: ReturnType<typeof useTranslations>;
  tCommon: ReturnType<typeof useTranslations>;
  tErr: ReturnType<typeof useTranslations>;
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
      const res = await request("/api/user/email-change", "POST", { email: trimmed });
      setSaving(false);
      if (res.ok) {
        setPendingEmail(trimmed);
        setCode("");
        setEditingField(null);
      } else {
        setError(translateApiError(tErr, res.code, t("emailCodeSendFailed")));
      }
      return;
    }

    const res = await request("/api/user", "PUT", { [editingField]: trimmed });
    setSaving(false);

    if (res.ok) {
      await update(); // refresh NextAuth session
      setEditingField(null);
    } else {
      setError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }

  async function confirmEmail(value: string) {
    if (!pendingEmail || value.length !== 6) return;
    setSaving(true);
    setError(null);
    const res = await request("/api/user", "PUT", { email: pendingEmail, code: value });
    setSaving(false);
    if (res.ok) {
      await update(); // refresh NextAuth session
      setPendingEmail(null);
      setCode("");
    } else {
      // Ohne Antwort oder bei einem Serverfehler ist über den Code nichts gesagt.
      setError(res.status === 0 || res.status >= 500 ? tCommon("saveFailed") : t("emailCodeInvalid"));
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
  tErr,
}: {
  name: string;
  onSaved: (name: string) => void;
  tCommon: ReturnType<typeof useTranslations>;
  tErr: ReturnType<typeof useTranslations>;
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
    const res = await request("/api/family", "PUT", { name: trimmed });
    setSaving(false);
    if (res.ok) {
      onSaved(trimmed);
      setEditing(false);
    } else {
      setError(translateApiError(tErr, res.code, tCommon("saveFailed")));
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
  const tErr = useTranslations("apiErrors");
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
  const [removeMemberError, setRemoveMemberError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [invitationError, setInvitationError] = useState("");
  const [cancelError, setCancelError] = useState("");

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
    setInvitationError("");
    const res = await request("/api/family/invite/respond", "POST", { invitationId, action });
    setRespondingId(null);
    if (res.ok) {
      setPendingInvitations((prev) => prev.filter((i) => i.id !== invitationId));
      if (action === "accept") {
        await fetchFamily();
        updateSession();
      }
    } else {
      setInvitationError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }, [fetchFamily, updateSession, tCommon, tErr]);

  const cancelInvitation = useCallback(async (id: string) => {
    setCancelingId(id);
    setCancelError("");
    const res = await request(`/api/family/invite/${id}`, "DELETE");
    setCancelingId(null);
    if (res.ok) {
      setSentInvitations((prev) => prev.filter((i) => i.id !== id));
    } else {
      setCancelError(translateApiError(tErr, res.code, tCommon("saveFailed")));
    }
  }, [tCommon, tErr]);

  const removeMember = useCallback(async (id: string) => {
    setConfirmRemoveId(null);
    setRemovingId(id);
    setRemoveMemberError("");
    try {
      const res = await fetch(`/api/family/members/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setRemoveMemberError(translateApiError(tErr, data.error, t("removeMemberError")));
      }
    } catch {
      setRemoveMemberError(t("removeMemberError"));
    }
    // Immer neu laden, damit die Liste dem Stand auf dem Server entspricht, auch nach einem Fehler.
    await fetchFamily();
    setRemovingId(null);
  }, [fetchFamily, t, tErr]);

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
        setInviteError(translateApiError(tErr, data.error, t("inviteError")));
        setInviteStatus("error");
      }
    } catch {
      setInviteError(t("inviteError"));
      setInviteStatus("error");
    }
  }, [inviteEmail, fetchFamily, t, tErr]);

  return (
    <div className="max-w-lg space-y-6">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <PageHelp pageKey="settings" />
      </div>

      {/* Profile */}
      <ProfileSection session={session} t={t} tCommon={tCommon} tErr={tErr} />

      {/* Language */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("language")}</h2>
        <LanguageSwitcher />
      </div>

      {/* Family */}
      <div className="bg-white rounded-xl border p-6 space-y-4">
        <h2 className="font-semibold">{t("family")}</h2>
        {family && (
          <EditableFamilyName name={family.name} onSaved={(name) => setFamily((f) => f ? { ...f, name } : f)} tCommon={tCommon} tErr={tErr} />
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
        {invitationError && <p role="alert" className="text-red-500 text-xs">{invitationError}</p>}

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
                      <span className="text-xs text-stone-500">{t("removeMemberConfirm")}</span>
                      <button
                        onClick={() => removeMember(member.id)}
                        disabled={removingId === member.id}
                        className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
                      >
                        {tCommon("yes")}
                      </button>
                      <button
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
                      >
                        {tCommon("no")}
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
          {removeMemberError && <p role="alert" className="text-red-500 text-xs mt-2">{removeMemberError}</p>}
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
                      <span className="text-xs text-stone-500">{t("cancelInvitationAsk")}</span>
                      <button
                        onClick={() => { setCancelingId(inv.id); cancelInvitation(inv.id); setConfirmCancelId(null); }}
                        disabled={cancelingId === inv.id}
                        className="px-2 py-0.5 text-xs font-medium bg-red-500 text-white rounded-md hover:bg-red-600 disabled:opacity-50 transition-colors"
                      >
                        {tCommon("yes")}
                      </button>
                      <button
                        onClick={() => setConfirmCancelId(null)}
                        className="px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 transition-colors"
                      >
                        {tCommon("no")}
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
            {cancelError && <p role="alert" className="text-red-500 text-xs">{cancelError}</p>}
          </div>
        )}
      </div>
      {/* Shopping Standards */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("shoppingStandards")}</h2>
        <p className="text-sm text-stone-500">{t("shoppingStandardsHint")}</p>
        {family && <ShoppingStandards initialStandards={family.shoppingStandards} />}
      </div>

      {/* Shopping names: raw ingredient name -> name on the list (#370) */}
      <div className="bg-white rounded-xl border p-6 space-y-3">
        <h2 className="font-semibold">{t("mappingsTitle")}</h2>
        <p className="text-sm text-stone-500">{t("mappingsHint")}</p>
        {family && <IngredientMappings />}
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
