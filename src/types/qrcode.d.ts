/** Déclaration minimale de la partie de « qrcode » utilisée ici. */
declare module "qrcode" {
  const QRCode: {
    toString(
      text: string,
      options?: {
        type?: "svg";
        margin?: number;
        errorCorrectionLevel?: "L" | "M" | "Q" | "H";
      }
    ): Promise<string>;
  };
  export default QRCode;
}
