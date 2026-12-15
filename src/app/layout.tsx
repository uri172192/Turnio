import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Turnio · Reservas y recordatorios por WhatsApp",
  description: "Tus clientes reservan por WhatsApp y reciben recordatorios automáticos. Menos citas perdidas.",
};
export const viewport: Viewport = { themeColor: "#09393C", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
