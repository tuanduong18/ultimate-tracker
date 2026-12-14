'use client';

import { BarChart3, Filter, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import {
  CategoryFilter,
  isEmptySelection,
  type CategorySelection,
  type ChartDefaults,
} from '@/components/finance/category-filter';
import { Panel, PanelEmpty, PanelNote } from '@/components/finance/panel';
import { RangeControls, RangeNav } from '@/components/finance/range-control';
import { formatSpan, rangeLength, type DateRange } from '@/lib/dates';
import { useThemeColours } from '@/lib/hooks/use-theme-colours';
import type { Resource } from '@/lib/hooks/use-collection';
import { sumAmounts } from '@/lib/money';
import {
  formatMoney,
  type BucketSpend,
  type Category,
  type PeriodBreakdown,
} from '@/lib/types/finance';

/** Unique per chart instance, since two charts on one page share a document. */
const GRADIENT_ID = 'spend-bar-gradient';

/**
 * The narrowest a bar may be drawn before the chart scrolls instead.
 *
 * A year of weekly buckets is 53 bars and a month of daily ones is 31; sharing
 * a half-page panel between them leaves each a few pixels wide, which is a
 * texture rather than a chart. Past this width the plot area grows and the
 * panel scrolls sideways, so a long range stays readable at the cost of not
 * being visible all at once.
 */
const MIN_BAR_SLOT = 28;

/** Room for the widest y-axis label, matching YAxis width below. */
const AXIS_WIDTH = 72;

/**
 * How many days a bar covers until the person picks: one for a month or less,
 * seven beyond. Ten weeks of daily bars is seventy of them, each a sliver, so a
 * long range starts at a width that answers something; the control beside the
 * chart takes it anywhere from there. Twin: mobile/src/lib/finance/overview.ts.
 */
export function defaultBarDays(range: DateRange): number {
  return rangeLength(range) <= 31 ? 1 : 7;
}

/**
 * Daily buckets added up `days` at a time, counted from the range's first day.
 *
 * The last bar keeps whatever days are left, so it can cover fewer than the
 * rest; its label names its days, which is what stops a two-day bar reading as
 * a quiet stretch. Amounts are added as strings (sumAmounts), never as floats:
 * the tooltip shows the sum, and it must be the cents the API sent.
 * Twin: mobile/src/lib/finance/overview.ts.
 */
export function groupBuckets(daily: readonly BucketSpend[], days: number): BucketSpend[] {
  const size = Math.max(1, Math.floor(days));
  const bars: BucketSpend[] = [];
  for (let first = 0; first < daily.length; first += size) {
    const group = daily.slice(first, first + size);
    bars.push({
      starts_on: group[0].starts_on,
      ends_on: group[group.length - 1].ends_on,
      spent: size === 1 ? group[0].spent : sumAmounts(group.map((bucket) => bucket.spent)),
    });
  }
  return bars;
}

/** "1 day", "3 days" — a bar's width in words, the same on the phone. */
function daysWord(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

const STEP =
  'flex items-center justify-center rounded-sm px-1.5 py-1 text-primary hover:bg-primary-soft ' +
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent ' +
  'pointer-coarse:min-h-11 pointer-coarse:min-w-11';

/**
 * "Each bar − 3 days +": how many days one bar adds up.
 *
 * A stepper rather than a menu of widths, because the useful width depends on
 * the range and on how lumpy the spending is — rent on the 1st makes daily
 * bars of a month one spike and thirty slivers — and any number from one day
 * to the whole range is a fair question to ask. The ends are marked
 * aria-disabled rather than disabled, so the button keeps focus when it
 * reaches the end instead of dropping it to the page; the number is an
 * <output> that screen readers announce as it changes. Styled like RangeNav's
 * arrows, its neighbours in the same panel.
 */
function BarDays({
  days,
  max,
  onChange,
}: {
  days: number;
  max: number;
  onChange: (days: number) => void;
}) {
  const step = (by: number) => {
    const next = days + by;
    if (next >= 1 && next <= max) onChange(next);
  };

  return (
    <div role="group" aria-label="Days per bar" className="flex items-center gap-0.5">
      <span className="mr-1 text-fg-muted">Each bar</span>
      <button
        type="button"
        aria-label="Fewer days per bar"
        title="Fewer days per bar"
        aria-disabled={days <= 1}
        className={STEP}
        onClick={() => step(-1)}
      >
        <Minus aria-hidden className="size-3.5" />
      </button>
      <output aria-live="polite" className="min-w-12 text-center font-medium tabular-nums">
        {daysWord(days)}
      </output>
      <button
        type="button"
        aria-label="More days per bar"
        title="More days per bar"
        aria-disabled={days >= max}
        className={STEP}
        onClick={() => step(1)}
      >
        <Plus aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

interface Bucket {
  /** "3–9 Aug", or just "4 Aug" for a day bucket. */
  label: string;
  /** What the x-axis shows. The same span — the chart scrolls rather than crams. */
  tick: string;
  value: number;
  spent: string;
}

interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  cap?: string;
}

/**
 * A bar that fades from solid at the top to nearly clear at the bottom, with a
 * solid cap along its top edge.
 *
 * The cap is the point: a gradient bar has no crisp top, so the eye cannot tell
 * two similar bars apart. The cap gives the value a hard line to sit on while
 * the gradient keeps the chart light.
 */
function GradientBar({ x = 0, y = 0, width = 0, height = 0, cap }: BarShapeProps) {
  if (height <= 0 || width <= 0) return null;
  const capHeight = Math.min(3, height);

  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={5} fill={`url(#${GRADIENT_ID})`} />
      <rect x={x} y={y} width={width} height={capHeight} rx={1.5} fill={cap} />
    </g>
  );
}

function BucketTooltip({
  active,
  payload,
  currency,
}: {
  active?: boolean;
  payload?: { payload: Bucket }[];
  currency: string;
}) {
  if (!active || !payload?.length) return null;
  const bucket = payload[0].payload;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-xs">
      <p className="font-medium">{bucket.label}</p>
      <p className="text-fg-muted">{formatMoney(bucket.spent, currency)}</p>
    </div>
  );
}

interface SpendByPeriodChartProps {
  breakdown: Resource<PeriodBreakdown>;
  range: DateRange;
  onRangeChange: (range: DateRange) => void;
  categories: Category[];
  selection: CategorySelection;
  onSelectionChange: (selection: CategorySelection) => void;
  /** The saved list the filter starts from, and saving a new one. */
  defaults?: ChartDefaults;
}

/**
 * Spending over time, one bar per however many days the person picks.
 *
 * `breakdown` is always by day; the bars are added up here, so changing their
 * width is instant and asks the API nothing. The pick lasts while the page is
 * open, like the range, and survives a new range — shortened to fit a range it
 * no longer fits, and back once one is long enough again. Until a pick, the
 * width follows the range (defaultBarDays).
 *
 * Bars are labelled with the days they actually cover rather than "Week 1",
 * because the last bar can be shorter than the rest and should look short for a
 * visible reason.
 */
export function SpendByPeriodChart({
  breakdown,
  range,
  onRangeChange,
  categories,
  selection,
  onSelectionChange,
  defaults,
}: SpendByPeriodChartProps) {
  const { data, loading, error } = breakdown;
  // recharts styles its SVG from props, so these cannot be Tailwind classes.
  const colour = useThemeColours();
  const currency = data?.currency ?? 'USD';
  const [pick, setPick] = useState<number | null>(null);
  const longest = rangeLength(range);
  const days = Math.min(pick ?? defaultBarDays(range), longest);

  const buckets: Bucket[] = groupBuckets(data?.buckets ?? [], days).map((bucket) => {
    const label = formatSpan(bucket.starts_on, bucket.ends_on);
    return {
      label,
      // The full span, at every width: the chart scrolls rather than cramming,
      // so there is room, and a bare "3" is ambiguous the moment a range covers
      // more than one month.
      tick: label,
      value: Number(bucket.spent),
      spent: bucket.spent,
    };
  });
  const anySpend = buckets.some((bucket) => bucket.value > 0);

  return (
    <Panel
      title="Spending amount"
      error={error}
      className="h-80 sm:h-104"
      action={<RangeNav range={range} onChange={onRangeChange} />}
      header={
        <RangeControls range={range} onChange={onRangeChange} idPrefix="period">
          {/* Beside the filter, after the dates: both shape what the bars add
              up, and the width only means something once the range is set. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <BarDays days={days} max={longest} onChange={setPick} />
            <CategoryFilter
              categories={categories}
              selection={selection}
              onChange={onSelectionChange}
              idPrefix="period-filter"
              defaults={defaults}
            />
          </div>
        </RangeControls>
      }
    >
      {loading ? (
        <PanelNote>Loading…</PanelNote>
      ) : isEmptySelection(selection) ? (
        <PanelEmpty icon={Filter}>No categories selected.</PanelEmpty>
      ) : !anySpend ? (
        <PanelEmpty icon={BarChart3}>Nothing spent in this period yet.</PanelEmpty>
      ) : (
        <div className="h-full overflow-x-auto p-4 pt-2">
          {/* min-width is a floor, not a width: a short range still spreads
              across the panel, and only a long one pushes past it and scrolls.
              The y-axis scrolls with the plot, being part of the same chart. */}
          <div
            className="h-full"
            style={{ minWidth: AXIS_WIDTH + buckets.length * MIN_BAR_SLOT }}
            data-testid="period-chart-plot"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={buckets} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={colour.primary} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={colour.primary} stopOpacity={0.12} />
                  </linearGradient>
                </defs>

                <CartesianGrid strokeDasharray="4 4" stroke={colour.border} vertical={false} />
                <XAxis
                  dataKey="tick"
                  tick={{ fontSize: 11, fill: colour['fg-muted'] }}
                  tickLine={false}
                  axisLine={false}
                  interval="preserveStartEnd"
                  minTickGap={4}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: colour['fg-muted'] }}
                  tickLine={false}
                  axisLine={false}
                  width={AXIS_WIDTH}
                  // The currency belongs on the axis: every figure in this app is
                  // converted into the display currency, and a bare number invites
                  // reading it as whatever the last expense was entered in.
                  tickFormatter={(value: number) =>
                    `${new Intl.NumberFormat(undefined, { notation: 'compact' }).format(value)} ${currency}`
                  }
                />
                <Tooltip
                  cursor={{ fill: colour['surface-muted'] }}
                  content={<BucketTooltip currency={currency} />}
                />
                <Bar
                  dataKey="value"
                  maxBarSize={44}
                  isAnimationActive={false}
                  shape={<GradientBar cap={colour.primary} />}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Panel>
  );
}
