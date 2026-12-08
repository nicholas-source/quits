// The qrcode package ships no types for its core encoder; this is the part Quits uses
// (node_modules/qrcode/lib/core/qrcode.js `create`, which returns a BitMatrix of modules).
declare module 'qrcode/lib/core/qrcode' {
  const QRCodeCore: {
    create(
      text: string,
      options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
    ): { version: number; modules: { size: number; data: Uint8Array } }
  }
  export default QRCodeCore
}
