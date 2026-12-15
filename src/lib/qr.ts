import QRCode from "qrcode";
export async function qrSvg(text: string) {
  return QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#09393C", light: "#FFFFFF" } });
}
