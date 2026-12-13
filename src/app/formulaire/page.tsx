import type { Metadata } from "next";
import Image from "next/image";

import { FamilyForm } from "@/components/formulaire/family-form";

export const metadata: Metadata = {
  title: "Paiement de la licence — AAS Sarcelles Football",
  description: "Préparez votre paiement de licence avant de passer au bureau.",
};

export default function FormulairePage() {
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-6">
      <header className="mb-6 flex items-center gap-3">
        <Image src="/logo.png" alt="Logo du club" width={40} height={48} />
        <div>
          <h1 className="text-xl font-semibold">Paiement de la licence</h1>
          <p className="text-sm text-muted-foreground">
            AAS Sarcelles Football
          </p>
        </div>
      </header>
      <FamilyForm />
    </main>
  );
}
