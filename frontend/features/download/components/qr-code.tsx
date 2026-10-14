import qrcode from "qrcode-generator";

/**
 * A QR code drawn as one SVG path (rendered on the server; no QR library reaches the browser).
 * Dark modules on white with a 4-module quiet zone, so phone cameras read it reliably.
 */
export function QrCode({
  value,
  label,
  size = 176,
}: {
  value: string;
  label: string;
  size?: number;
}) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  const box = count + quiet * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${box} ${box}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="rounded-lg border bg-white"
    >
      <rect width={box} height={box} fill="#ffffff" />
      <path d={path} fill="#0d1f4f" />
    </svg>
  );
}
