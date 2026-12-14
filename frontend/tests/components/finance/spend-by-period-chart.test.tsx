/**
 * The spending-over-time bar panel.
 *
 * jsdom gives every element zero size, so recharts' ResponsiveContainer draws
 * no SVG here and there is nothing useful to assert about arcs or bars. What is
 * worth pinning down is everything around them: which state a panel picks, how
 * many bars it lays out room for, and that the figures a bar stands for are the
 * API's own strings added exactly rather than anything re-derived from floats.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ALL_CATEGORIES, type CategorySelection } from '@/components/finance/category-filter';
import {
  defaultBarDays,
  groupBuckets,
  SpendByPeriodChart,
} from '@/components/finance/spend-by-period-chart';
import { toIsoDate, type DateRange } from '@/lib/dates';
import type { Resource } from '@/lib/hooks/use-collection';
import type { BucketSpend, PeriodBreakdown } from '@/lib/types/finance';
import { FOOD, RANGE, RENT, noop, resource } from '@/tests/support/finance';

/** One bucket per day of `range`, the way the dashboard asks for them. */
function daily(range: DateRange, spent: (day: number) => string = () => '0.000'): PeriodBreakdown {
  const [year, month, date] = range.start.split('-').map(Number);
  const buckets: BucketSpend[] = [];
  for (let day = 0; ; day += 1) {
    const iso = toIsoDate(new Date(year, month - 1, date + day));
    if (iso > range.end) break;
    buckets.push({ starts_on: iso, ends_on: iso, spent: spent(day) });
  }
  return {
    currency: 'USD',
    starts_on: range.start,
    ends_on: range.end,
    granularity: 'day',
    buckets,
  };
}

const AUGUST = daily(RANGE, (day) => (day === 0 ? '20.000' : '0.000'));

function renderBars(
  breakdown: Resource<PeriodBreakdown>,
  {
    range = RANGE,
    selection = ALL_CATEGORIES,
  }: { range?: DateRange; selection?: CategorySelection } = {}
) {
  return render(
    <SpendByPeriodChart
      breakdown={breakdown}
      range={range}
      onRangeChange={noop}
      categories={[FOOD, RENT]}
      selection={selection}
      onSelectionChange={noop}
    />
  );
}

/** The room the plot reserves, which grows with the number of bars. */
function plotWidth(): number {
  return parseInt(screen.getByTestId('period-chart-plot').style.minWidth, 10);
}

describe('SpendByPeriodChart', () => {
  it('treats a range with no spending at all as empty', () => {
    renderBars(resource(daily(RANGE)));

    // Zero bars across the board is a chart with nothing to say, unlike a
    // single quiet week among busy ones — which does get a zero bar.
    expect(screen.getByText(/nothing spent/i)).toBeInTheDocument();
  });

  it('widens the plot past the panel so a long range scrolls instead of cramming', () => {
    const { rerender } = renderBars(resource(AUGUST));
    // jsdom lays nothing out, so the floor itself is what is assertable: it has
    // to grow with the bars, which is what pushes the panel into scrolling.
    const wide = plotWidth();

    const twoDays = { start: '2026-08-01', end: '2026-08-02' };
    rerender(
      <SpendByPeriodChart
        breakdown={resource(daily(twoDays, () => '5.000'))}
        range={twoDays}
        onRangeChange={noop}
        categories={[FOOD, RENT]}
        selection={ALL_CATEGORIES}
        onSelectionChange={noop}
      />
    );

    expect(wide).toBeGreaterThan(plotWidth());
    // Two bars must not reserve more room than the panel already has, or a
    // short range would scroll for no reason.
    expect(plotWidth()).toBeLessThan(200);
  });

  it('shows a spinner rather than an empty state while loading', () => {
    renderBars(resource<PeriodBreakdown>(null, { loading: true }));

    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText(/nothing spent/i)).toBeNull();
  });

  it('starts a month at a bar a day, and adds days into wider bars on request', () => {
    renderBars(resource(AUGUST));
    const days = screen.getByRole('group', { name: 'Days per bar' });
    expect(days).toHaveTextContent('1 day');
    const oneDayBars = plotWidth();

    fireEvent.click(screen.getByRole('button', { name: 'More days per bar' }));

    expect(days).toHaveTextContent('2 days');
    // 31 days in twos is 16 bars, the last of them one day.
    expect(plotWidth()).toBeLessThan(oneDayBars);
  });

  it('stops at one day and at the whole range, keeping focus on the button', () => {
    const threeDays = { start: '2026-08-01', end: '2026-08-03' };
    renderBars(resource(daily(threeDays, () => '1.000')), { range: threeDays });
    const fewer = screen.getByRole('button', { name: 'Fewer days per bar' });
    const more = screen.getByRole('button', { name: 'More days per bar' });

    expect(fewer).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(fewer);
    expect(screen.getByRole('group', { name: 'Days per bar' })).toHaveTextContent('1 day');

    more.focus();
    fireEvent.click(more);
    fireEvent.click(more);
    fireEvent.click(more);

    expect(screen.getByRole('group', { name: 'Days per bar' })).toHaveTextContent('3 days');
    expect(more).toHaveAttribute('aria-disabled', 'true');
    // Not the disabled attribute: a disabled button would drop focus to the page.
    expect(more).not.toBeDisabled();
    expect(more).toHaveFocus();
  });

  it('starts a long range at a week a bar', () => {
    const quarter = { start: '2026-07-01', end: '2026-09-30' };
    renderBars(resource(daily(quarter, () => '1.000')), { range: quarter });

    expect(screen.getByRole('group', { name: 'Days per bar' })).toHaveTextContent('7 days');
  });
});

describe('defaultBarDays', () => {
  it('uses a bar a day for a week and a month', () => {
    expect(defaultBarDays({ start: '2026-08-03', end: '2026-08-09' })).toBe(1);
    expect(defaultBarDays({ start: '2026-08-01', end: '2026-08-31' })).toBe(1);
  });

  it('starts at a week once daily bars would be slivers', () => {
    // A quarter of daily bars is ninety of them, each about a pixel wide.
    expect(defaultBarDays({ start: '2026-07-01', end: '2026-09-30' })).toBe(7);
  });
});

describe('groupBuckets', () => {
  const days = (spent: string[]): BucketSpend[] =>
    spent.map((amount, index) => {
      const iso = `2026-08-0${index + 1}`;
      return { starts_on: iso, ends_on: iso, spent: amount };
    });

  it('adds the days of each bar exactly, as money strings', () => {
    const bars = groupBuckets(days(['0.10', '0.20', '1.000', '2.5']), 2);

    expect(bars).toEqual([
      { starts_on: '2026-08-01', ends_on: '2026-08-02', spent: '0.30' },
      { starts_on: '2026-08-03', ends_on: '2026-08-04', spent: '3.500' },
    ]);
  });

  it('counts from the first day and leaves the last bar short', () => {
    const bars = groupBuckets(days(['1', '1', '1', '1', '1']), 3);

    expect(bars.map((bar) => [bar.starts_on, bar.ends_on, bar.spent])).toEqual([
      ['2026-08-01', '2026-08-03', '3'],
      ['2026-08-04', '2026-08-05', '2'],
    ]);
  });

  it('leaves daily buckets alone at one day a bar', () => {
    const input = days(['4.000', '0.000']);

    expect(groupBuckets(input, 1)).toEqual(input);
    expect(groupBuckets([], 5)).toEqual([]);
  });
});
