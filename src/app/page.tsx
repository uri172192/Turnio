import Link from "next/link";

export default function Landing() {
  return (
    <div className="landing">
      <nav>
        <div className="logo">Turnio</div>
        <div className="row"><Link className="btn ghost" href="/login">Entrar</Link><Link className="btn" href="/registro">Probar gratis</Link></div>
      </nav>
      <section className="hero">
        <div className="stack" style={{ gap: 18 }}>
          <h1>Tus clientes reservan por WhatsApp. Tú dejas de perder citas.</h1>
          <p>Turnio responde por ti, recuerda cada cita 24 h antes con un botón para confirmar y ofrece los huecos que deja una cancelación a tu lista de espera. Sin apps, sin registro para tus clientes.</p>
          <div className="row"><Link className="btn" href="/registro">Empieza 14 días gratis</Link><span className="muted small">Sin tarjeta · alta en 10 minutos</span></div>
        </div>
        <div className="phone-frame" aria-hidden="true">
          <div className="wa-head"><div className="av">PM</div><div><b>Peluquería Marta</b><div className="small" style={{ opacity: .8 }}>Cuenta de empresa</div></div></div>
          <div className="chat" style={{ minHeight: 300 }}>
            <div className="bubble in">Hola Laura 👋 Te recordamos tu cita en Peluquería Marta mañana, jueves 17, a las 17:30 (Corte y peinado con Marta). ¿Vienes?
              <div className="wa-btns"><button disabled>✅ Confirmo</button><button disabled>🔁 Cambiar hora</button><button disabled>❌ Cancelar</button></div>
            </div>
            <div className="bubble out">✅ Confirmo</div>
            <div className="bubble in">¡Perfecto, te esperamos mañana! 😊</div>
          </div>
        </div>
      </section>
      <section className="grid cols-3" style={{ marginBottom: 40 }}>
        <div className="card"><h2>Reserva en 5 toques</h2><p className="muted">Servicio, profesional, día y hora con botones de WhatsApp. Menos de un minuto.</p></div>
        <div className="card"><h2>Recordatorios que funcionan</h2><p className="muted">Aviso 24 h antes y otro 2 h antes solo si no ha confirmado. El objetivo: menos del 5 % de no-shows.</p></div>
        <div className="card"><h2>Huecos que se rellenan solos</h2><p className="muted">Si alguien cancela, el hueco se ofrece por orden a tu lista de espera. El primero que acepta, se lo queda.</p></div>
      </section>
      <section className="grid cols-2" style={{ marginBottom: 60 }}>
        <div className="card stack"><h2>Solo</h2><div className="price">19 €<span className="small muted">/mes + IVA</span></div><p className="muted">1 profesional · 300 recordatorios al mes. Para autónomos: barberos, fisios por su cuenta.</p></div>
        <div className="card stack"><h2>Equipo</h2><div className="price">29 €<span className="small muted">/mes + IVA</span></div><p className="muted">Hasta 5 profesionales · 1.000 recordatorios al mes. Para peluquerías y centros pequeños.</p></div>
      </section>
      <p className="small muted">Pasado el cupo, 3 € por cada 100 recordatorios extra. Datos alojados en la UE.</p>
    </div>
  );
}
