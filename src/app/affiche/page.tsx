import type { Metadata } from "next";
import Image from "next/image";
import { headers } from "next/headers";
import QRCode from "qrcode";

import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Affiche — paiement de la licence" };

/** Affiche à imprimer pour le bureau : QR code vers le formulaire des familles. */
export default async function AffichePage() {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "www.gestionclubaass.fr";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
  const url = `${protocol}://${host}/formulaire`;
  const svg = await QRCode.toString(url, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col items-center gap-6 bg-white px-6 py-10 text-center text-black">
      <Image src="/logo.png" alt="Logo du club" width={90} height={108} />
      <div>
        <p className="text-lg font-medium">AAS Sarcelles Football</p>
        <h1 className="mt-1 text-3xl font-semibold">
          Paiement de la licence
        </h1>
      </div>
      <p className="text-lg">
        Scannez avec votre téléphone et remplissez le formulaire{" "}
        <strong>avant de passer au bureau</strong>.
      </p>
      <div
        className="w-72 max-w-full [&_svg]:h-auto [&_svg]:w-full"
        aria-label={`QR code vers ${url}`}
        role="img"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="text-sm break-all">{url}</p>
      <PrintButton />
    </main>
  );
}
