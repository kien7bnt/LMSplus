import React, { useEffect, useMemo, useRef } from 'react';
import ApexCharts, { ApexOptions } from 'apexcharts';

export interface ChartPalette {
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  primary: string;
  primaryHover: string;
  brandTint: string;
  success: string;
  warning: string;
  warningBar: string;
  danger: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderSubtle: string;
  borderStrong: string;
  surface: string;
  surfaceSubtle: string;
  fontSans: string;
}

const TOKEN_FALLBACK = 'currentColor';

export function readCssToken(name: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') return TOKEN_FALLBACK;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || TOKEN_FALLBACK;
}

export function getChartPalette(): ChartPalette {
  return {
    chart1: readCssToken('--chart-1'),
    chart2: readCssToken('--chart-2'),
    chart3: readCssToken('--chart-3'),
    chart4: readCssToken('--chart-4'),
    primary: readCssToken('--brand-primary'),
    primaryHover: readCssToken('--brand-primary-hover'),
    brandTint: readCssToken('--brand-tint'),
    success: readCssToken('--status-success'),
    warning: readCssToken('--status-warning'),
    warningBar: readCssToken('--status-warning-bar'),
    danger: readCssToken('--status-danger'),
    textPrimary: readCssToken('--text-primary'),
    textSecondary: readCssToken('--text-secondary'),
    textMuted: readCssToken('--text-muted'),
    borderSubtle: readCssToken('--border-subtle'),
    borderStrong: readCssToken('--border-strong'),
    surface: readCssToken('--bg-surface'),
    surfaceSubtle: readCssToken('--bg-surface-subtle'),
    fontSans: readCssToken('--font-sans'),
  };
}

export interface ApexChartProps {
  type: NonNullable<ApexOptions['chart']>['type'];
  series: ApexOptions['series'];
  options?: ApexOptions;
  height?: number | string;
  width?: number | string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Wrapper nhẹ, an toàn cho ApexCharts (không phụ thuộc react-apexcharts peer deps).
 * Tự đọc token CSS từ theme/tokens.css để không bao giờ hardcode mã màu trong JSX.
 */
export const ApexChart: React.FC<ApexChartProps> = ({
  type,
  series,
  options,
  height = 260,
  width = '100%',
  className,
  ariaLabel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ApexCharts | null>(null);

  const mergedOptions = useMemo<ApexOptions>(() => {
    const palette = getChartPalette();
    return {
      ...options,
      chart: {
        fontFamily: palette.fontSans,
        toolbar: { show: false },
        animations: { enabled: true, speed: 320 },
        zoom: { enabled: false },
        background: 'transparent',
        ...(options?.chart || {}),
        type,
        height,
        width,
      },
      tooltip: {
        theme: 'light',
        style: {
          fontFamily: palette.fontSans,
          fontSize: '12px',
        },
        ...(options?.tooltip || {}),
      },
      grid: {
        borderColor: palette.borderSubtle,
        strokeDashArray: 3,
        ...(options?.grid || {}),
      },
      series,
    };
  }, [type, series, options, height, width]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = new ApexCharts(el, mergedOptions);
    instanceRef.current = chart;
    void chart.render();

    return () => {
      try {
        chart.destroy();
      } catch {
        // Ignore teardown race in React StrictMode double-mount
      }
      instanceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, height, width]);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    void chart.updateOptions(mergedOptions, false, true);
  }, [mergedOptions]);

  return (
    <div
      ref={containerRef}
      className={className}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      style={{ width: '100%', minWidth: 0 }}
    />
  );
};
