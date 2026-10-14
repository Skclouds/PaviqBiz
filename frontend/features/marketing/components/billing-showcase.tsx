"use client";

import { Banknote, FileText, MessageCircle, Package, PieChart, Smartphone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { useT, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/*
 * A circular showcase of everyday money moments in PaviqBiz: six illustrated scenes on a ring,
 * the active one animated in the centre, cycling continuously. Sample amounts add up: ₹6,142.50
 * invoice, ₹4,000 paid by UPI, ₹2,142.50 still due. Picking a scene shows it and the cycle carries
 * on from there. Visitors whose device asks for reduced motion see the scenes finished and still
 * (an OS-level accessibility setting, not a page control).
 */

const SCENE_MS = 4200;
const NAVY = "#0d1f4f";
const BLUE = "#2563eb";
const GREEN = "#16a34a";
const AMBER = "#f59e0b";
const LINE = "#cbd5e1";
const TINT = "#eef4ff";

type SceneId = "upi" | "cash" | "invoice" | "partial" | "reminder" | "stock";

const SCENES: { id: SceneId; icon: LucideIcon }[] = [
  { id: "upi", icon: Smartphone },
  { id: "cash", icon: Banknote },
  { id: "invoice", icon: FileText },
  { id: "partial", icon: PieChart },
  { id: "reminder", icon: MessageCircle },
  { id: "stock", icon: Package },
];

function Badge({
  x,
  y,
  width,
  children,
  color = GREEN,
  className = "pb-anim pb-pop",
}: {
  x: number;
  y: number;
  width: number;
  children: ReactNode;
  color?: string;
  className?: string;
}) {
  return (
    <g className={className}>
      <rect x={x} y={y} width={width} height={26} rx={13} fill="#fff" stroke={color} />
      <circle cx={x + 13} cy={y + 13} r={7} fill={color} />
      <path
        d={`M${x + 9.5} ${y + 13} l2.5 2.5 l5 -5`}
        stroke="#fff"
        strokeWidth={1.8}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x={x + 25} y={y + 17} fontSize={9.5} fontWeight={600} fill={NAVY}>
        {children}
      </text>
    </g>
  );
}

function Coin({ cx, cy, className }: { cx: number; cy: number; className: string }) {
  return (
    <g className={cn("pb-anim", className)} opacity={0}>
      <circle cx={cx} cy={cy} r={11} fill={AMBER} stroke="#b45309" strokeWidth={1.5} />
      <text x={cx} y={cy + 4.5} textAnchor="middle" fontSize={12} fontWeight={700} fill="#78350f">
        ₹
      </text>
    </g>
  );
}

function SceneArt({ id, t }: { id: SceneId; t: (key: Key) => string }) {
  switch (id) {
    case "upi":
      return (
        <>
          {/* customer's phone with a QR code */}
          <rect x={24} y={36} width={56} height={96} rx={9} fill={NAVY} />
          <rect x={29} y={44} width={46} height={78} rx={4} fill="#fff" />
          {[0, 1, 2, 3, 4].flatMap((r) =>
            [0, 1, 2, 3, 4].map((c) =>
              (r * 3 + c * 7) % 3 !== 0 ? (
                <rect
                  key={`${r}-${c}`}
                  x={37 + c * 6}
                  y={52 + r * 6}
                  width={5}
                  height={5}
                  fill={NAVY}
                />
              ) : null,
            ),
          )}
          <text x={52} y={98} textAnchor="middle" fontSize={9} fontWeight={700} fill={BLUE}>
            {t("landing.showcase.upi.phone")}
          </text>
          <text x={52} y={112} textAnchor="middle" fontSize={9} fontWeight={600} fill={NAVY}>
            ₹1,250
          </text>
          <circle
            className="pb-anim pb-ripple"
            cx={52}
            cy={84}
            r={30}
            fill="none"
            stroke={BLUE}
            strokeWidth={1.5}
            opacity={0}
          />
          {/* shop counter with the PaviqBiz screen */}
          <rect x={136} y={52} width={56} height={24} rx={4} fill={NAVY} />
          <path
            d="M156 64 l4 4 l8 -8"
            stroke="#86efac"
            strokeWidth={2.2}
            fill="none"
            strokeLinecap="round"
          />
          <rect
            x={128}
            y={80}
            width={72}
            height={46}
            rx={6}
            fill={TINT}
            stroke={NAVY}
            strokeWidth={1.5}
          />
          <line x1={136} y1={102} x2={192} y2={102} stroke={NAVY} strokeWidth={1.2} />
          <Coin cx={60} cy={72} className="pb-coin" />
          <Badge x={92} y={8} width={120}>
            {t("landing.showcase.upi.received")}
          </Badge>
        </>
      );
    case "cash":
      return (
        <>
          {[0, 1].map((i) => (
            <g key={i} className={cn("pb-anim", i ? "pb-note-2" : "pb-note")} opacity={0}>
              <rect
                x={42 + i * 6}
                y={34 + i * 4}
                width={58}
                height={28}
                rx={4}
                fill="#bbf7d0"
                stroke={GREEN}
              />
              <circle cx={71 + i * 6} cy={48 + i * 4} r={8} fill="none" stroke={GREEN} />
              <text
                x={71 + i * 6}
                y={52 + i * 4}
                textAnchor="middle"
                fontSize={9}
                fontWeight={700}
                fill={GREEN}
              >
                ₹
              </text>
            </g>
          ))}
          <rect x={112} y={84} width={84} height={52} rx={7} fill={NAVY} />
          <rect x={120} y={92} width={68} height={8} rx={4} fill="#1e3a8a" />
          <text x={154} y={118} textAnchor="middle" fontSize={10} fill="#bfdbfe">
            {t("landing.showcase.cash.drawer")}
          </text>
          <text
            className="pb-fade-out"
            x={154}
            y={131}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill="#fff"
            opacity={0}
          >
            ₹1,250
          </text>
          <text
            className="pb-fade-in"
            x={154}
            y={131}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill="#fff"
          >
            ₹1,750
          </text>
          <Badge x={24} y={104} width={78}>
            + ₹500
          </Badge>
        </>
      );
    case "invoice":
      return (
        <>
          <g className="pb-anim pb-rise">
            <rect
              x={56}
              y={10}
              width={108}
              height={140}
              rx={7}
              fill="#fff"
              stroke={LINE}
              strokeWidth={1.5}
            />
            <text x={110} y={30} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={NAVY}>
              {t("landing.showcase.invoice.heading")}
            </text>
            <text x={110} y={42} textAnchor="middle" fontSize={7.5} fill="#64748b">
              S-0142 · GSTIN 27…
            </text>
            <rect
              className="pb-anim pb-draw-1"
              x={68}
              y={54}
              width={84}
              height={6}
              rx={3}
              fill={LINE}
            />
            <rect
              className="pb-anim pb-draw-2"
              x={68}
              y={68}
              width={64}
              height={6}
              rx={3}
              fill={LINE}
            />
            <rect
              className="pb-anim pb-draw-3"
              x={68}
              y={82}
              width={74}
              height={6}
              rx={3}
              fill="#bfdbfe"
            />
            <line x1={68} y1={98} x2={152} y2={98} stroke={LINE} />
            <text x={68} y={114} fontSize={9} fill="#64748b">
              {t("landing.showcase.invoice.total")}
            </text>
            <text x={152} y={114} textAnchor="end" fontSize={10} fontWeight={700} fill={NAVY}>
              ₹6,142.50
            </text>
          </g>
          <Badge x={112} y={122} width={92} color={BLUE}>
            {t("landing.showcase.invoice.pdf")}
          </Badge>
        </>
      );
    case "partial":
      return (
        <>
          <text x={110} y={44} textAnchor="middle" fontSize={18} fontWeight={700} fill={NAVY}>
            ₹6,142.50
          </text>
          <text x={110} y={58} textAnchor="middle" fontSize={8} fill="#64748b">
            S-0142
          </text>
          <rect x={24} y={72} width={172} height={18} rx={9} fill="#fde68a" />
          <rect
            className="pb-anim pb-fill"
            x={24}
            y={72}
            width={112}
            height={18}
            rx={9}
            fill={GREEN}
          />
          <text x={26} y={110} fontSize={9} fill={GREEN} fontWeight={700}>
            {t("landing.showcase.partial.paid")} ₹4,000
          </text>
          <g className="pb-anim pb-pop">
            <rect x={96} y={118} width={104} height={26} rx={13} fill="#fff7ed" stroke={AMBER} />
            <text
              x={148}
              y={135}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={700}
              fill="#b45309"
            >
              {t("landing.showcase.partial.due")} ₹2,142.50
            </text>
          </g>
        </>
      );
    case "reminder":
      return (
        <>
          <rect x={30} y={12} width={160} height={136} rx={14} fill="#f0fdf4" stroke="#bbf7d0" />
          <rect x={30} y={12} width={160} height={28} rx={14} fill="#25d366" />
          <rect x={30} y={28} width={160} height={12} fill="#25d366" />
          <circle cx={48} cy={26} r={8} fill="#fff" opacity={0.9} />
          <rect x={62} y={22} width={60} height={7} rx={3.5} fill="#fff" opacity={0.85} />
          <g className="pb-anim pb-pop-early">
            <rect x={42} y={50} width={136} height={62} rx={10} fill="#fff" stroke="#dcfce7" />
            <foreignObject x={48} y={54} width={124} height={44}>
              <p style={{ fontSize: 8.5, lineHeight: 1.35, color: NAVY, margin: 0 }}>
                {t("landing.showcase.reminder.message")}
              </p>
            </foreignObject>
            <text
              className="pb-tick"
              x={170}
              y={107}
              textAnchor="end"
              fontSize={9}
              fontWeight={700}
              fill={BLUE}
            >
              ✓✓
            </text>
          </g>
        </>
      );
    case "stock":
      return (
        <>
          <line x1={30} y1={138} x2={150} y2={138} stroke={NAVY} strokeWidth={2} />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect
                x={48}
                y={102 - i * 34}
                width={56}
                height={34}
                rx={3}
                fill="#fcd34d"
                stroke="#b45309"
              />
              <rect x={70} y={102 - i * 34} width={12} height={34} fill="#fbbf24" opacity={0.8} />
            </g>
          ))}
          <g className="pb-anim pb-box-out" opacity={0}>
            <rect x={48} y={0} width={56} height={34} rx={3} fill="#fcd34d" stroke="#b45309" />
            <rect x={70} y={0} width={12} height={34} fill="#fbbf24" opacity={0.8} />
          </g>
          <rect x={132} y={56} width={64} height={40} rx={8} fill="#fff" stroke={LINE} />
          <text
            className="pb-fade-out"
            x={164}
            y={82}
            textAnchor="middle"
            fontSize={14}
            fontWeight={700}
            fill={NAVY}
            opacity={0}
          >
            4
          </text>
          <text
            className="pb-fade-in"
            x={164}
            y={81}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill={NAVY}
          >
            {t("landing.showcase.stock.left")}
          </text>
          <g className="pb-anim pb-pulse">
            <rect x={126} y={108} width={76} height={24} rx={12} fill="#fff7ed" stroke={AMBER} />
            <text
              x={164}
              y={124}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={700}
              fill="#b45309"
            >
              {t("landing.showcase.stock.low")}
            </text>
          </g>
        </>
      );
  }
}

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeMotion(onChange: () => void): () => void {
  const query = window.matchMedia?.(MOTION_QUERY);
  query?.addEventListener?.("change", onChange);
  return () => query?.removeEventListener?.("change", onChange);
}

/** True when the visitor asked their device for less motion (false on the server). */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia?.(MOTION_QUERY).matches ?? false,
    () => false,
  );
}

export function BillingShowcase() {
  const { t } = useT();
  const reduced = usePrefersReducedMotion();
  const [active, setActive] = useState(0);
  const running = !reduced;

  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setActive((i) => (i + 1) % SCENES.length), SCENE_MS);
    return () => window.clearTimeout(timer);
  }, [running, active]);

  const scene = SCENES[active];
  const circumference = 2 * Math.PI * 46;

  return (
    <figure className="mx-auto w-full max-w-[460px]" aria-label={t("landing.showcase.label")}>
      <div className="relative aspect-square w-full">
        {/* the ring, a slow rotation and the progress towards the next scene */}
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
          <circle cx={50} cy={50} r={46} fill="none" stroke="#e2e8f0" strokeWidth={0.8} />
          <g className="pb-spin" style={{ transformOrigin: "50px 50px" }}>
            <circle
              cx={50}
              cy={50}
              r={40}
              fill="none"
              stroke="#bfdbfe"
              strokeWidth={0.5}
              strokeDasharray="1.5 2.5"
            />
          </g>
          {running ? (
            <circle
              key={active}
              className="pb-progress"
              cx={50}
              cy={50}
              r={46}
              fill="none"
              stroke={BLUE}
              strokeWidth={1}
              strokeLinecap="round"
              strokeDasharray={circumference}
              transform="rotate(-90 50 50)"
              style={
                {
                  "--pb-circumference": circumference,
                  "--pb-scene": `${SCENE_MS}ms`,
                  strokeDashoffset: circumference,
                } as CSSProperties
              }
            />
          ) : null}
        </svg>

        {/* scene buttons around the ring */}
        <div role="group" aria-label={t("landing.showcase.stepsLabel")}>
          {SCENES.map((s, i) => {
            const angle = ((-90 + i * 60) * Math.PI) / 180;
            const selected = i === active;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={selected}
                aria-label={t(`landing.showcase.${s.id}.title` as Key)}
                onClick={() => setActive(i)}
                style={{
                  left: `${50 + 46 * Math.cos(angle)}%`,
                  top: `${50 + 46 * Math.sin(angle)}%`,
                }}
                className={cn(
                  "absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-12",
                  selected
                    ? "scale-110 border-brand-navy bg-brand-navy text-white"
                    : "bg-card text-brand-blue hover:bg-brand-tint",
                )}
              >
                <s.icon className="size-5" aria-hidden />
              </button>
            );
          })}
        </div>

        {/* the active scene */}
        <div className="absolute inset-[15%] flex flex-col items-center justify-center rounded-full border bg-card shadow-[0_12px_40px_-16px_rgb(13_31_79/0.35)]">
          <svg key={`${scene.id}-${active}`} viewBox="0 0 220 160" className="w-[78%]" aria-hidden>
            <SceneArt id={scene.id} t={t} />
          </svg>
          <p className="mt-1 max-w-[80%] text-center text-sm font-semibold text-brand-navy sm:text-base">
            {t(`landing.showcase.${scene.id}.title` as Key)}
          </p>
        </div>
      </div>

      {/* No live region: the caption changes every few seconds by itself. */}
      <figcaption className="mt-4 text-center text-sm leading-relaxed text-muted-foreground">
        {t(`landing.showcase.${scene.id}.caption` as Key)}
      </figcaption>
    </figure>
  );
}
