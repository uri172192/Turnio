import { requireUser } from "@/lib/auth";
import { Wizard } from "./wizard";

export default async function OnboardingPage() {
  const { business, user } = await requireUser({ allowNotOnboarded: true });
  return (
    <main className="landing" style={{ maxWidth: 760 }}>
      <nav><div className="logo">Turnio</div><span className="small muted">{user.email}</span></nav>
      <Wizard initialName={business.name} />
    </main>
  );
}
