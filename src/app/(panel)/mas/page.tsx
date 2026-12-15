import Link from "next/link";
import { MORE_ITEMS } from "@/components/Nav";
import { logout } from "@/app/(auth)/actions";
import { requireUser } from "@/lib/auth";

export default async function MorePage() {
  const { user } = await requireUser();
  return (
    <>
      <div className="page-head"><div><h1>Más</h1><p>{user.email}</p></div></div>
      <div className="card" style={{ padding: "4px 16px" }}>
        <ul className="lines">{MORE_ITEMS.map((i) => <li key={i.href}><Link href={i.href} style={{ fontWeight: 600 }}>{i.label}</Link></li>)}</ul>
      </div>
      <form action={logout} style={{ marginTop: 16 }}><button className="btn ghost">Cerrar sesión</button></form>
    </>
  );
}
