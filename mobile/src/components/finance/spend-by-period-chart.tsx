import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { IconButton } from '@/components/button';
import { Card } from '@/components/card';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Text } from '@/components/text';
import { formatRange, formatSpan, fromIso, rangeLength, type DateRange } from '@/lib/dates';
import { isEmptySelection, type CategorySelection } from '@/lib/finance/categories';
import { daysWord, defaultBarDays, groupBuckets } from '@/lib/finance/overview';
import { loadError, usePeriodBreakdown } from '@/lib/finance/queries';
import type { BucketSpend } from '@/lib/finance/types';
import { formatMoney } from '@/lib/money';
import { RADIUS, SPACE } from '@/theme/scale';
import { useAppTheme } from '@/theme/theme-provider';

const HEIGHT = 160;
const AXIS = 56;
/** A bar's slot: narrow for a day's date, wide enough for "3 – 9 Nov" under a wider bar. */
const SLOT = { day: 28, span: 72 } as const;

/**
 * How spending moved over the range — the phone's twin of the web's "Spending amount": one bar
 * per however many days the stepper under it says, starting at a day for a month or less and a
 * week beyond, so a bar is never a sliver. Change over time is what bars are for. When the bars
 * don't fit, they scroll sideways while the axis stays put.
 *
 * The API is always asked for days; the bars are added up here (groupBuckets), so the stepper is
 * instant and never reloads. Its pick lasts while the screen is open and survives a new range,
 * shortened to fit one it no longer fits. The stepper sits under the bars rather than with the
 * shared range above both charts, because only this chart has bars.
 *
 * Drawn with plain views rather than a chart library: a bar is a rectangle, and views keep the
 * labels as real text that grows with the font size. The bar is the accent's soft tint capped in
 * the accent, the web's gradient made solid; the dashed grid marks zero, half and the top. Every
 * bar with spend is read out by TalkBack in words, since a picture of bars says nothing to it;
 * the stepper's buttons stay separate targets, outside that one spoken summary.
 */
export function SpendByPeriodChart({
  range,
  selection,
  ready = true,
}: {
  range: DateRange;
  selection: CategorySelection;
  /** False until the saved list is known, so the chart asks once, for the right categories. */
  ready?: boolean;
}) {
  const { colors } = useAppTheme();
  const [pick, setPick] = useState<number | null>(null);
  const nothing = isEmptySelection(selection);
  const longest = rangeLength(range);
  const days = Math.min(pick ?? defaultBarDays(range), longest);
  const breakdown = usePeriodBreakdown(range, 'day', selection, ready && !nothing);

  if (nothing) return <EmptyState icon="filter_list" message="No categories selected." />;
  if (breakdown.isPending) return <LoadingState rows={2} />;
  if (breakdown.error && !breakdown.data) {
    return (
      <ErrorState
        message={loadError(breakdown, 'Could not load this chart.') ?? ''}
        onRetry={() => breakdown.refetch()}
      />
    );
  }

  const buckets = groupBuckets(breakdown.data?.buckets ?? [], days);
  const currency = breakdown.data?.currency ?? 'USD';
  const most = Math.max(0, ...buckets.map((bucket) => Number(bucket.spent)));
  if (most <= 0) {
    return <EmptyState icon="bar_chart" message="Nothing spent in this period yet." />;
  }

  const top = niceCeiling(most);
  const slot = days === 1 ? SLOT.day : SLOT.span;
  const spoken = buckets
    .filter((bucket) => Number(bucket.spent) > 0)
    .map(
      (bucket) =>
        `${formatSpan(bucket.starts_on, bucket.ends_on)}: ${formatMoney(bucket.spent, currency)}`
    )
    .join('; ');
  const step = (by: number) => {
    const next = days + by;
    if (next >= 1 && next <= longest) setPick(next);
  };

  return (
    <Card style={{ padding: SPACE.lg, gap: SPACE.sm }}>
      {/* The bars are one spoken summary; the stepper below stays outside it, as real buttons. */}
      <View
        style={{ flexDirection: 'row' }}
        accessible
        accessibilityLabel={`Spending by ${days === 1 ? 'day' : daysWord(days)}, ${formatRange(range)}. ${spoken}.`}
      >
        <View style={{ width: AXIS, height: HEIGHT, justifyContent: 'space-between' }}>
          {[top, top / 2, 0].map((value) => (
            <Text
              key={value}
              variant="label"
              tone="fgMuted"
              numberOfLines={1}
              style={{ marginTop: -8 }}
            >
              {compact(value)} {value === top ? currency : ''}
            </Text>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
          <View>
            <View style={{ height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end' }}>
              {/* Zero, half and the top, dashed and behind the bars. */}
              {[0, 0.5, 1].map((share) => (
                <View
                  key={share}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: share * HEIGHT,
                    borderTopWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: colors.border,
                  }}
                />
              ))}
              {buckets.map((bucket) => (
                <Bar key={bucket.starts_on} bucket={bucket} top={top} slot={slot} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', paddingTop: SPACE.xs }}>
              {buckets.map((bucket) => (
                <Text
                  key={bucket.starts_on}
                  variant="label"
                  tone="fgMuted"
                  numberOfLines={1}
                  style={{ width: slot, textAlign: 'center' }}
                >
                  {days === 1
                    ? (fromIso(bucket.starts_on)?.getDate() ?? '')
                    : formatSpan(bucket.starts_on, bucket.ends_on)}
                </Text>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
      {/* Wraps under the largest font sizes: the stepper drops below the range, whole. */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          columnGap: SPACE.sm,
        }}
      >
        <Text variant="caption" tone="fgMuted" importantForAccessibility="no">
          {formatRange(range)}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text variant="caption" tone="fgMuted">
            Each bar
          </Text>
          <IconButton
            icon="remove"
            label="Fewer days per bar"
            tone="primary"
            disabled={days <= 1}
            onPress={() => step(-1)}
          />
          <Text
            variant="bodyStrong"
            accessibilityLiveRegion="polite"
            style={{ minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] }}
          >
            {daysWord(days)}
          </Text>
          <IconButton
            icon="add"
            label="More days per bar"
            tone="primary"
            disabled={days >= longest}
            onPress={() => step(1)}
          />
        </View>
      </View>
    </Card>
  );
}

function Bar({ bucket, top, slot }: { bucket: BucketSpend; top: number; slot: number }) {
  const { colors } = useAppTheme();
  const height = (Number(bucket.spent) / top) * HEIGHT;
  return (
    <View style={{ width: slot, alignItems: 'center' }}>
      {height > 0 && (
        <View
          style={{
            width: slot * 0.6,
            height: Math.max(height, 3),
            borderTopLeftRadius: RADIUS.control / 2,
            borderTopRightRadius: RADIUS.control / 2,
            borderTopWidth: 3,
            borderColor: colors.primary,
            backgroundColor: colors.primarySoft,
          }}
        />
      )}
    </View>
  );
}

/**
 * The axis' top: the next round number above the largest bar (1, 2 or 5 of its power of ten),
 * so the labels read as round figures and the tallest bar nearly fills the chart.
 */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (value <= step * power) return step * power;
  }
  return 10 * power;
}

let compactFormat: Intl.NumberFormat | null | undefined;

/** "1.2K" where the phone's engine can write it; the plain grouped number where it can't. */
function compact(value: number): string {
  if (compactFormat === undefined) {
    try {
      compactFormat = new Intl.NumberFormat(undefined, {
        notation: 'compact',
        maximumFractionDigits: 1,
      });
    } catch {
      compactFormat = null;
    }
  }
  return compactFormat ? compactFormat.format(value) : Math.round(value).toLocaleString();
}
