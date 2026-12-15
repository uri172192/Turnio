export const dynamic = "force-dynamic";
import Link from "next/link";
import { LoginForm } from "./form";

export default function LoginPage() {
  return (
    <main className="auth">
      <div className="card stack" style={{ gap: 16, padding: 28 }}>
        <div className="logo">Turnio</div>
        <h1 style={{ fontSize: 22 }}>Entra en tu panel</h1>
        <LoginForm />
        <p className="small muted">¿Aún no tienes cuenta? <Link href="/registro">Prueba 14 días gratis</Link></p>
        {process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_LOGIN === "true" ? (
          <p className="small muted">Demo: <code>demo@turnio.app</code> / <code>demo1234</code></p>
        ) : null}
      </div>
    </main>
  );
}
