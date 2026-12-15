/** Plantillas de servicios por sector para el alta del negocio. Precios orientativos. */
export const SECTORS = {
  peluqueria: {
    label: "Peluquería",
    services: [
      { name: "Corte mujer", durationMin: 45, price: 28 },
      { name: "Corte hombre", durationMin: 30, price: 16 },
      { name: "Corte y peinado", durationMin: 60, price: 35 },
      { name: "Tinte", durationMin: 90, price: 45 },
      { name: "Mechas", durationMin: 120, price: 65 },
      { name: "Peinado", durationMin: 30, price: 20 },
    ],
  },
  barberia: {
    label: "Barbería",
    services: [
      { name: "Corte", durationMin: 30, price: 15 },
      { name: "Corte y barba", durationMin: 45, price: 22 },
      { name: "Arreglo de barba", durationMin: 20, price: 10 },
      { name: "Afeitado clásico", durationMin: 30, price: 15 },
    ],
  },
  estetica: {
    label: "Centro de estética",
    services: [
      { name: "Manicura", durationMin: 45, price: 20 },
      { name: "Pedicura", durationMin: 60, price: 28 },
      { name: "Limpieza facial", durationMin: 60, price: 40 },
      { name: "Depilación piernas", durationMin: 45, price: 25 },
      { name: "Diseño de cejas", durationMin: 20, price: 12 },
    ],
  },
  fisioterapia: {
    label: "Fisioterapia",
    services: [
      { name: "Primera visita", durationMin: 60, price: 50 },
      { name: "Sesión de fisioterapia", durationMin: 45, price: 40 },
      { name: "Masaje descontracturante", durationMin: 45, price: 40 },
      { name: "Punción seca", durationMin: 30, price: 35 },
    ],
  },
  osteopatia: {
    label: "Osteopatía",
    services: [
      { name: "Primera visita", durationMin: 60, price: 60 },
      { name: "Sesión de osteopatía", durationMin: 50, price: 50 },
    ],
  },
  podologia: {
    label: "Podología",
    services: [
      { name: "Quiropodia", durationMin: 30, price: 30 },
      { name: "Estudio de la pisada", durationMin: 60, price: 70 },
      { name: "Revisión", durationMin: 20, price: 20 },
    ],
  },
  otro: { label: "Otro", services: [{ name: "Cita", durationMin: 30, price: 0 }] },
} as const;

export type SectorKey = keyof typeof SECTORS;

export const STAFF_COLORS = ["#0E5A5F", "#E8603C", "#5B4BB7", "#2F7D32", "#B4411F"];
