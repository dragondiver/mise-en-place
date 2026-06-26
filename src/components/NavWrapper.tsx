"use client";

import { usePathname } from "next/navigation";
import { NavBar } from "./NavBar";
import { BottomNav } from "./BottomNav";

export function NavWrapper() {
  const pathname = usePathname();
  const isAuth = /\/(login|register|demo)$/.test(pathname);
  if (isAuth) return null;
  return (
    <>
      <NavBar />
      <BottomNav />
    </>
  );
}
