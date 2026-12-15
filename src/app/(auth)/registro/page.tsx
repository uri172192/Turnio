import Link from "next/link";
import { RegisterForm } from "./form";

export default function RegisterPage() {
  return (
    <main className="auth">
      <div className="card stack" style={{ gap: 16, padding: 28 }}>
        <div className="logo">Turnio</div>
        <div>
          <h1 style={{ fontSize: 22 }}>Crea tu cuenta</h1>
          <p className="muted small" style={{ margin: "6px 0 0" }}>14 días gratis, sin tarjeta y sin permanencia. Lo dejas listo en 10 minutos.</p>
        </div>
        <RegisterForm />
        <p className="small muted">¿Ya tienes cuenta? <Link href="/login">Entra</Link></p>
      </div>
    </main>
  );
}
