"use client";
import { useActionState } from "react";
import { login } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action} className="stack">
      {state?.error ? <div className="flash err" role="alert">{state.error}</div> : null}
      <label className="field">Email<input type="email" name="email" required autoComplete="email" /></label>
      <label className="field">Contraseña<input type="password" name="password" required autoComplete="current-password" /></label>
      <button className="btn" disabled={pending}>{pending ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
