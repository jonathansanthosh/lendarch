"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Desk"],
  ["/suite", "Official suite"],
  ["/cases", "Cases"],
  ["/guidelines", "Guidelines"],
  ["/settings", "Settings"],
  ["/webhook", "Webhook"],
  ["/about", "About"],
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <strong>LendArch</strong>
          <span>Underwriting desk</span>
        </div>
        <nav>
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={pathname === href ? "active" : ""}>
              {label}
            </Link>
          ))}
        </nav>
        <footer>Decisions are calculated from the guideline book and the settings on this desk. Nothing here is a recommendation to lend.</footer>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
