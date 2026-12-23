import { memo } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { fmtTime } from '../format.js';
import {
  CHART_VIEW_H,
  CHART_VIEW_PAD,
  CHART_VIEW_W,
  chartPath,
  chartRangeLabel,
} from '../metricChart.js';

const Y_TICKS = [100, 75, 50, 25, 0];
const EMPTY_RANGE_LABEL = chartRangeLabel([]);

function shortTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  try {
    return d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return fmtTime(value);
  }
}

function xTickPoints(data) {
  if (!data.length) return [];
  const last = data.length - 1;
  return [0, 1 / 3, 2 / 3, 1].map((fraction) => data[Math.round(last * fraction)]);
}

// Grafik SVG ringan tanpa library chart: grid netral, dua seri maksimum,
// label sumbu monospace, tanpa gradient/glow. Label aksesibel via role="img".
export const MetricChart = memo(function MetricChart({
  points = [],
  valueKey = 'value',
  maxValue = 100,
  label,
  formatValue = (n) => String(n),
  formatAxis = shortTime,
  isCompact = false,
  isLoading = false,
  series = null,
}) {
  const baseData = Array.isArray(points) ? points.filter((p) => p && p.ts) : [];
  const chartSeries = series?.length
    ? series.map((item) => ({
        key: item.key || item.label || item.valueKey,
        valueKey: item.valueKey || 'value',
        tone: item.tone || 'accent',
        points: (Array.isArray(item.points) ? item.points : baseData).filter((p) => p && p.ts),
      }))
    : [{ key: 'primary', valueKey, tone: 'accent', points: baseData }];

  const data = chartSeries.find((item) => item.points.length)?.points || baseData;
  const hasLine = chartSeries.some((item) => chartPath(item.points, item.valueKey, maxValue));
  const unit = maxValue === 100 ? '%' : '';
  const rangeText = chartSeries
    .map((item) => chartRangeLabel(item.points, item.valueKey, formatValue, unit))
    .filter((text) => text && text !== EMPTY_RANGE_LABEL)
    .join(' ');
  const ariaLabel = `${label || 'Metric chart'} - ${rangeText || EMPTY_RANGE_LABEL}`;

  if (isLoading && !data.length) {
    return (
      <VStack gap={1} className="metric-chart">
        <Text type="supporting" className="metric-chart-empty">
          Loading trend…
        </Text>
      </VStack>
    );
  }
  if (data.length < 2 || !hasLine) {
    return (
      <VStack gap={1} className="metric-chart">
        <Text type="supporting" className="metric-chart-empty">
          Waiting for trend samples…
        </Text>
      </VStack>
    );
  }

  const plotHeight = CHART_VIEW_H - CHART_VIEW_PAD * 2;
  const gridLines = Y_TICKS.map((tick) => ({
    tick,
    y: CHART_VIEW_H - CHART_VIEW_PAD - (tick / 100) * plotHeight,
  }));
  const xTicks = xTickPoints(data);

  return (
    <VStack gap={1} className="metric-chart">
      <HStack className="metric-chart-body" gap={2}>
        <VStack className="metric-chart-yaxis" hAlign="end">
          {Y_TICKS.map((tick) => (
            <Text key={tick} as="span" type="supporting" className="metric-chart-axis-text">
              {maxValue === 100 ? `${tick}%` : String(tick)}
            </Text>
          ))}
        </VStack>
        <svg
          className={`metric-chart-svg${isCompact ? ' is-compact' : ''}`}
          viewBox={`0 0 ${CHART_VIEW_W} ${CHART_VIEW_H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={ariaLabel}
        >
          {gridLines.map((line, index) => (
            <line
              key={line.tick}
              className={`metric-chart-grid${index === gridLines.length - 1 ? ' is-base' : ''}`}
              x1={CHART_VIEW_PAD}
              y1={line.y}
              x2={CHART_VIEW_W - CHART_VIEW_PAD}
              y2={line.y}
            />
          ))}
          {chartSeries.map((item) => (
            <path
              key={item.key}
              className={`metric-chart-line metric-chart-line--${item.tone}`}
              d={chartPath(item.points, item.valueKey, maxValue)}
              fill="none"
            />
          ))}
        </svg>
        <HStack className="metric-chart-xaxis" hAlign="between" gap={2} aria-hidden="true">
          {xTicks.map((point, index) => (
            <Text key={`${point?.ts || index}-${index}`} as="span" type="supporting" className="metric-chart-axis-text">
              {formatAxis(point?.ts)}
            </Text>
          ))}
        </HStack>
      </HStack>
    </VStack>
  );
});

export default MetricChart;
