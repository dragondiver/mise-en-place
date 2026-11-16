"use client";

import { usePathname } from "next/navigation";
import { NavBar } from "./NavBar";
import { BottomNav } from "./BottomNav";

export function NavWrapper() {
  const pathname = usePathname();
  const isAuth = /\/(login|register|demo)$/.test(pathname);
  // Die Koch-Ansicht fürs Küchen-Display (/kd/...) füllt den Bildschirm selbst.
  const isKd = /^\/[a-z]{2}\/kd(\/|$)/.test(pathname);
  if (isAuth || isKd) return null;
  return (
    <>
      <NavBar />
      <BottomNav />
    </>
  );
}
