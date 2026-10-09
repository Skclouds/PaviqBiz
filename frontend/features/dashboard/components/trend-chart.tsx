"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { bucketLabel, niceMax } from "@/features/dashboard/metrics";
import { cn } from "@/lib/utils";
import type { TrendPoint } from "@/types/dashboard";
import { formatINR, formatINRCompact } from "@/utils/format";
import { moneyToNumber } from "@/utils/money";

type SeriesKey = "sales" | "received" | "expenses";

// Fixed order = fixed colour per series, whoever is looking (staff simply have fewer lines).
const SERIES: { key: SeriesKey; label: string; color: string }[] = [
  { key: "sales", label: "Sales", color: "var(--series-sales)" },
  { key: "received", label: "Received", color: "var(--series-received)" },
  { key: "expenses", label: "Expenses", color: "var(--series-expenses)" },
];

const HEIGHT = 220;
const PAD = { top: 12, right: 12, bottom: 28, left: 52 };
const GRID_LINES = 4;

interface TrendChartProps {
  points: TrendPoint[];
  bucket: "day" | "month";
}

export function TrendChart({ points, bucket }: TrendChartProps) {
  const [showTable, setShowTable] = useState(false);
  const series = SERIES.filter((s) => points.some((p) => p[s.key] !== null));
  const empty = points.every((p) => series.every((s) => moneyToNumber(p[s.key]) === 0));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Legend: identity is never colour alone. */}
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span
                className="h-0.5 w-4 rounded-full"
                style={{ background: s.color }}
                aria-hidden
              />
              {s.label}
            </li>
          ))}
        </ul>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
        >
          {showTable ? <BarChart3 /> : <Table2 />}
          {showTable ? "Chart" : "Table"}
        </Button>
      </div>
      {showTable ? (
        <TrendTable points={points} bucket={bucket} series={series} />
      ) : (
        <div className="relative">
          <LineChart points={points} bucket={bucket} series={series} />
          {empty ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              No activity in this period yet
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function LineChart({ points, bucket, series }: TrendChartProps & { series: typeof SERIES }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const values = points.map((p) =>
    Object.fromEntries(series.map((s) => [s.key, moneyToNumber(p[s.key])])),
  );
  const max = niceMax(Math.max(0, ...values.flatMap((v) => Object.values(v))));
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;

  // ~6 x-axis labels however many points there are; always label the last one.
  const every = Math.max(1, Math.ceil(points.length / 6));
  const tickIndexes = points.map((_, i) => i).filter((i) => (points.length - 1 - i) % every === 0);

  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
  };

  const hovered = hover !== null ? points[hover] : null;
  const tooltipLeft = hover !== null ? x(hover) : 0;

  return (
    <div ref={wrapper} className="relative" style={{ height: HEIGHT }}>
      {width > 0 ? (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Trend of ${series.map((s) => s.label.toLowerCase()).join(", ")}`}
          className="overflow-visible"
        >
          {Array.from({ length: GRID_LINES + 1 }, (_, i) => {
            const value = (max / GRID_LINES) * i;
            return (
              <g key={i}>
                <line
                  x1={PAD.left}
                  x2={PAD.left + plotW}
                  y1={y(value)}
                  y2={y(value)}
                  className={i === 0 ? "stroke-border" : "stroke-border/60"}
                  strokeDasharray={i === 0 ? undefined : "2 4"}
                />
                <text
                  x={PAD.left - 8}
                  y={y(value)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {formatINRCompact(value)}
                </text>
              </g>
            );
          })}
          {tickIndexes.map((i) => (
            <text
              key={i}
              x={x(i)}
              y={HEIGHT - 8}
              textAnchor={i === points.length - 1 && points.length > 1 ? "end" : "middle"}
              className="fill-muted-foreground text-[11px]"
            >
              {bucketLabel(points[i].start, bucket)}
            </text>
          ))}

          {hover !== null ? (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              className="stroke-muted-foreground/50"
            />
          ) : null}

          {series.map((s) => (
            <path
              key={s.key}
              d={values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v[s.key])}`).join("")}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {hover !== null
            ? series.map((s) => (
                <circle
                  key={s.key}
                  cx={x(hover)}
                  cy={y(values[hover][s.key])}
                  r={4.5}
                  fill={s.color}
                  className="stroke-card"
                  strokeWidth={2}
                />
              ))
            : null}

          {/* Hit area larger than the marks: the whole plot. */}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      ) : null}

      {hovered ? (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md"
          style={{
            left: tooltipLeft,
            transform: `translateX(${tooltipLeft > width / 2 ? "calc(-100% - 12px)" : "12px"})`,
          }}
        >
          <p className="mb-1 font-medium">{bucketLabel(hovered.start, bucket)}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />
                {s.label}
              </span>
              <span className="font-medium tabular-nums">
                {formatINR(moneyToNumber(hovered[s.key]))}
              </span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function TrendTable({ points, bucket, series }: TrendChartProps & { series: typeof SERIES }) {
  return (
    <div className="max-h-72 overflow-y-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{bucket === "day" ? "Day" : "Month"}</TableHead>
            {series.map((s) => (
              <TableHead key={s.key} className="text-right">
                {s.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {[...points].reverse().map((p) => (
            <TableRow key={p.start}>
              <TableCell>{bucketLabel(p.start, bucket)}</TableCell>
              {series.map((s) => (
                <TableCell key={s.key} className={cn("text-right tabular-nums")}>
                  {formatINR(moneyToNumber(p[s.key]))}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
