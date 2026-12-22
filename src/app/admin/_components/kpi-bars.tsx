/**
 * Seven-day bars for one KPI. One series, so no legend; the floor is a dashed
 * line. Each bar carries a native tooltip and the list below is the text view.
 */
export function KpiBars({
  days,
}: {
  days: { ymd: string; value: number | null; floor: number | null }[];
}) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.value ?? 0, d.floor ?? 0)));
  const W = 7 * 20;
  const H = 40;
  const barW = 16;
  const label = (ymd: string) =>
    new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "narrow", timeZone: "UTC" });

  return (
    <figure className="w-[132px] shrink-0">
      <svg
        viewBox={`0 0 ${W} ${H + 12}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Last 7 days: ${days.map((d) => `${d.ymd} ${d.value ?? "no entry"}`).join(", ")}`}
      >
        {days.map((d, i) => {
          const v = d.value ?? 0;
          const h = d.value === null ? 0 : Math.max(2, (v / max) * H);
          const x = i * 20 + 2;
          const below = d.floor !== null && d.value !== null && v < d.floor;
          return (
            <g key={d.ymd}>
              <title>{`${d.ymd}: ${d.value ?? "no entry"}${d.floor !== null ? ` (floor ${d.floor})` : ""}`}</title>
              <rect x={x} y={0} width={barW} height={H} fill="transparent" />
              {d.value === null ? (
                <rect x={x} y={H - 1} width={barW} height={1} fill="var(--color-line-strong)" />
              ) : (
                <path
                  d={`M${x},${H} V${H - h + 3} q0,-3 3,-3 h${barW - 6} q3,0 3,3 V${H} Z`}
                  fill={below ? "var(--color-faint)" : "var(--color-accent)"}
                />
              )}
              {d.floor !== null ? (
                <line
                  x1={x - 1}
                  x2={x + barW + 1}
                  y1={H - (d.floor / max) * H}
                  y2={H - (d.floor / max) * H}
                  stroke="var(--color-ink)"
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  opacity={0.6}
                />
              ) : null}
              <text x={x + barW / 2} y={H + 10} textAnchor="middle" fontSize={8} fill="var(--color-faint)">
                {label(d.ymd)}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
