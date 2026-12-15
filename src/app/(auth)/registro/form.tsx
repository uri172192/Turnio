"use client";
import { useActionState } from "react";
import { register } from "../actions";

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, undefined);
  return (
    <form action={action} className="stack">
      {state?.error ? <div className="flash err" role="alert">{state.error}</div> : null}
      <label className="field">Nombre del negocio<input type="text" name="business" required placeholder="Peluquería Marta" /></label>
      <label className="field">Tu nombre<input type="text" name="name" required autoComplete="name" /></label>
      <label className="field">Email<input type="email" name="email" required autoComplete="email" /></label>
      <label className="field">Contraseña<span className="hint">Mínimo 8 caracteres</span><input type="password" name="password" required minLength={8} autoComplete="new-password" /></label>
      <label className="check"><input type="checkbox" name="terms" /> Acepto las condiciones y el contrato de encargado del tratamiento (RGPD).</label>
      <button className="btn" disabled={pending}>{pending ? "Creando…" : "Crear cuenta"}</button>
    </form>
  );
}
