"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/(auth)/actions";

const ITEMS = [
  { href: "/hoy", label: "Hoy", icon: "M8 2v3M16 2v3M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z", mobile: true },
  { href: "/agenda", label: "Agenda", icon: "M4 5h16M4 12h16M4 19h16M8 3v4M16 3v4", mobile: true },
  { href: "/conversaciones", label: "Conversaciones", short: "Chats", icon: "M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12Z", mobile: true, badgeKey: "chats" },
  { href: "/espera", label: "Lista de espera", short: "Espera", icon: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", mobile: true },
  { href: "/clientes", label: "Clientes", icon: "M16 19a4 4 0 0 0-8 0M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" },
  { href: "/resultados", label: "Resultados", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/ajustes", label: "Ajustes", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 1.2 14H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 1.2V1a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 22.8 10H23a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" },
  { href: "/simulador", label: "Simulador WhatsApp", icon: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 18h2" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  );
}

export function SideNav({ businessName, badges }: { businessName: string; badges: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav className="side" aria-label="Principal">
      <div className="logo">Turnio</div>
      <div className="biz">{businessName}</div>
      {ITEMS.map((it) => (
        <Link key={it.href} href={it.href} aria-current={path.startsWith(it.href) ? "page" : undefined}>
          <Icon d={it.icon} />{it.label}
          {it.badgeKey && badges[it.badgeKey] ? <span className="badge">{badges[it.badgeKey]}</span> : null}
        </Link>
      ))}
      <div className="spacer" />
      <form action={logout}><button className="btn ghost small" style={{ background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.4)", width: "100%" }}>Cerrar sesión</button></form>
    </nav>
  );
}

export function BottomNav({ badges }: { badges: Record<string, number> }) {
  const path = usePathname();
  const mobile = ITEMS.filter((i) => i.mobile);
  const moreActive = !mobile.some((i) => path.startsWith(i.href));
  return (
    <nav className="bottomnav" aria-label="Principal">
      {mobile.map((it) => (
        <Link key={it.href} href={it.href} aria-current={path.startsWith(it.href) ? "page" : undefined}>
          <Icon d={it.icon} />{it.short ?? it.label}
          {it.badgeKey && badges[it.badgeKey] ? <span className="dot" aria-label={`${badges[it.badgeKey]} pendientes`} /> : null}
        </Link>
      ))}
      <Link href="/mas" aria-current={moreActive ? "page" : undefined}>
        <Icon d="M5 12h.01M12 12h.01M19 12h.01" />Más
      </Link>
    </nav>
  );
}

export const MORE_ITEMS = ITEMS.filter((i) => !i.mobile);
