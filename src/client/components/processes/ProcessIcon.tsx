import type { CSSProperties } from "react";

/** Emoji on a tile tinted with the process's color. */
export default function ProcessIcon({ icon, color, size = 52 }: { icon: string; color: string; size?: number }) {
  const style = { "--tile": color, width: size, height: size, fontSize: size * 0.5 } as CSSProperties;
  return (
    <span className="process-icon" style={style}>
      {icon}
    </span>
  );
}
