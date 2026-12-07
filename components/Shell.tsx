"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const LENDING: [string, string][] = [
  ["/", "Loan pipeline"],
  ["/new", "New loan"],
  ["/reader", "Document reader"],
];

const ADMIN: [string, string][] = [
  ["/integration", "Integration demo"],
  ["/suite", "Test cases"],
  ["/cases", "Manage cases"],
  ["/guidelines", "Guidelines"],
  ["/settings", "Settings"],
  ["/webhook", "Webhook"],
  ["/about", "About"],
];

function isCurrent(href: string, pathname: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/loans");
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ links, pathname }: { links: [string, string][]; pathname: string }) {
  return (
    <>
      {links.map(([href, label]) => {
        const current = isCurrent(href, pathname);
        return (
          <Link key={href} href={href} className={current ? "active" : ""} aria-current={current ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const onAdminPage = ADMIN.some(([href]) => isCurrent(href, pathname));
  const [adminOpen, setAdminOpen] = useState(onAdminPage);
  // Opening an admin page from elsewhere (a link in a report, for example) shows where you are.
  useEffect(() => {
    if (onAdminPage) setAdminOpen(true);
  }, [onAdminPage]);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <strong>LendArch</strong>
          <span>Income verification desk</span>
        </div>
        <nav aria-label="Main">
          <div className="nav-group-title" id="nav-lending">Lending</div>
          <div className="nav-group" role="group" aria-labelledby="nav-lending">
            <NavLinks links={LENDING} pathname={pathname} />
          </div>
          <button
            type="button"
            className="nav-toggle"
            aria-expanded={adminOpen}
            aria-controls="nav-admin"
            onClick={() => setAdminOpen((open) => !open)}
          >
            <span>Admin and testing</span>
            <span aria-hidden="true">{adminOpen ? "▾" : "▸"}</span>
          </button>
          <div className="nav-group" id="nav-admin" role="group" aria-label="Admin and testing" hidden={!adminOpen}>
            <NavLinks links={ADMIN} pathname={pathname} />
          </div>
        </nav>
        <footer>Decisions are calculated from the guideline book and the settings on this desk. Nothing here is a recommendation to lend.</footer>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
