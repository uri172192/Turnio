import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { waMeLink } from "@/lib/business";
import { qrSvg } from "@/lib/qr";
import { PrintButton } from "./print";

export default async function ReadyPage() {
  const { business: b } = await requireUser();
  const link = waMeLink(b);
  const qr = link ? await qrSvg(link) : null;
  return (
    <main className="landing" style={{ maxWidth: 760 }}>
      <nav className="noprint"><div className="logo">Turnio</div><Link className="btn" href="/hoy">Ir a mi panel</Link></nav>
      <div className="card stack noprint" style={{ marginBottom: 18 }}>
        <h1 style={{ fontSize: 24 }}>¡Listo! 🎉</h1>
        <p style={{ margin: 0 }}>Comparte este enlace en Instagram, Google Maps y tu web, e imprime el cartel para el mostrador. Antes de conectar WhatsApp puedes probar el bot en el <Link href="/simulador">Simulador</Link>.</p>
        {link ? <a href={link} target="_blank" rel="noreferrer">{link}</a> : <p className="muted">Añade tu número de WhatsApp en Ajustes para generar el enlace y el QR.</p>}
      </div>
      {qr ? (
        <div className="card" style={{ textAlign: "center", padding: 40 }}>
          <h1 style={{ fontSize: 34 }}>{b.name}</h1>
          <p style={{ fontSize: 20, margin: "8px 0 20px" }}>Pide tu cita por WhatsApp</p>
          <div className="qr" style={{ padding: 16 }} dangerouslySetInnerHTML={{ __html: qr.replace("<svg", '<svg style="width:260px;height:260px"') }} />
          <p className="muted" style={{ marginTop: 16 }}>Escanea el código o escribe «Hola» al {b.waDisplayPhone}</p>
        </div>
      ) : null}
      <div className="row noprint" style={{ marginTop: 16 }}><PrintButton /><Link className="btn ghost" href="/ajustes">Ajustes</Link></div>
    </main>
  );
}
