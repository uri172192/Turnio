"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** «Tiempo real» sencillo: refresca los datos del servidor cada pocos segundos si la pestaña está visible. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
