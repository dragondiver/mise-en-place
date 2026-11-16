import localFont from "next/font/local";

// Hanken Grotesk, selbst gehostet wie die übrigen Schriften (src/fonts/README.md).
const hanken = localFont({
  src: "../../../fonts/HankenGrotesk-Variable.woff2",
  weight: "100 900",
  variable: "--font-kd",
  display: "swap",
});

export default function KdLayout({ children }: { children: React.ReactNode }) {
  return <div className={hanken.variable}>{children}</div>;
}
