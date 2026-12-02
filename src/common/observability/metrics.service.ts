import { Injectable } from '@nestjs/common';

type LabelValue = string | number;
type Labels = Record<string, LabelValue>;

interface CounterSeries {
  labels: Labels;
  value: number;
}

interface CounterFamily {
  help: string;
  series: Map<string, CounterSeries>;
}

interface GaugeFamily {
  help: string;
  series: Map<string, CounterSeries>;
}

interface HistogramSeries {
  labels: Labels;
  counts: number[];
  sum: number;
  count: number;
}

interface HistogramFamily {
  help: string;
  buckets: number[];
  series: Map<string, HistogramSeries>;
}

const DEFAULT_HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

function labelKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((key) => `${key}=${String(labels[key])}`)
    .join(',');
}

function escapeHelp(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
}

function escapeLabel(value: LabelValue): string {
  return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels: Labels): string {
  const keys = Object.keys(labels).sort();
  if (!keys.length) return '';
  return `{${keys.map((key) => `${key}="${escapeLabel(labels[key])}"`).join(',')}}`;
}

/**
 * Minimal, dependency-free Prometheus registry.
 * Supports counters, gauges and cumulative histograms and renders the
 * text exposition format (version 0.0.4) scraped at GET /metrics.
 */
@Injectable()
export class MetricsService {
  private readonly counters = new Map<string, CounterFamily>();
  private readonly gauges = new Map<string, GaugeFamily>();
  private readonly histograms = new Map<string, HistogramFamily>();

  incCounter(name: string, help: string, labels: Labels = {}, value = 1): void {
    const family = this.counters.get(name) ?? { help, series: new Map() };
    const key = labelKey(labels);
    const series = family.series.get(key) ?? { labels, value: 0 };
    series.value += value;
    family.series.set(key, series);
    this.counters.set(name, family);
  }

  setGauge(name: string, help: string, value: number, labels: Labels = {}): void {
    const family = this.gauges.get(name) ?? { help, series: new Map() };
    family.series.set(labelKey(labels), { labels, value });
    this.gauges.set(name, family);
  }

  observeHistogram(
    name: string,
    help: string,
    value: number,
    labels: Labels = {},
    buckets: number[] = DEFAULT_HTTP_BUCKETS,
  ): void {
    const family = this.histograms.get(name) ?? { help, buckets, series: new Map() };
    const key = labelKey(labels);
    const series = family.series.get(key) ?? {
      labels,
      counts: new Array(family.buckets.length).fill(0),
      sum: 0,
      count: 0,
    };
    for (let i = 0; i < family.buckets.length; i += 1) {
      if (value <= family.buckets[i]) series.counts[i] += 1;
    }
    series.sum += value;
    series.count += 1;
    family.series.set(key, series);
    this.histograms.set(name, family);
  }

  /** Convenience wrapper for HTTP request timing produced by the request middleware. */
  recordHttpRequest(method: string, route: string, status: number, seconds: number): void {
    const labels = { method, route, status: String(status) };
    this.incCounter('http_requests_total', 'Total HTTP requests processed.', labels);
    this.observeHistogram(
      'http_request_duration_seconds',
      'HTTP request duration in seconds.',
      seconds,
      { method, route },
    );
  }

  /** Renders all registered families in the Prometheus text exposition format. */
  render(): string {
    const lines: string[] = [];
    lines.push(...this.renderCounters());
    lines.push(...this.renderGauges());
    lines.push(...this.renderProcessMetrics());
    lines.push(...this.renderHistograms());
    return `${lines.join('\n')}\n`;
  }

  private renderCounters(): string[] {
    const lines: string[] = [];
    for (const name of [...this.counters.keys()].sort()) {
      const family = this.counters.get(name)!;
      lines.push(`# HELP ${name} ${escapeHelp(family.help)}`);
      lines.push(`# TYPE ${name} counter`);
      for (const series of family.series.values()) {
        lines.push(`${name}${formatLabels(series.labels)} ${series.value}`);
      }
    }
    return lines;
  }

  private renderGauges(): string[] {
    const lines: string[] = [];
    for (const name of [...this.gauges.keys()].sort()) {
      const family = this.gauges.get(name)!;
      lines.push(`# HELP ${name} ${escapeHelp(family.help)}`);
      lines.push(`# TYPE ${name} gauge`);
      for (const series of family.series.values()) {
        lines.push(`${name}${formatLabels(series.labels)} ${series.value}`);
      }
    }
    return lines;
  }

  private renderProcessMetrics(): string[] {
    const uptime = process.uptime();
    const memory = process.memoryUsage().rss;
    return [
      '# HELP process_uptime_seconds Process uptime in seconds.',
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${uptime}`,
      '# HELP process_resident_memory_bytes Resident memory size in bytes.',
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes ${memory}`,
    ];
  }

  private renderHistograms(): string[] {
    const lines: string[] = [];
    for (const name of [...this.histograms.keys()].sort()) {
      const family = this.histograms.get(name)!;
      lines.push(`# HELP ${name} ${escapeHelp(family.help)}`);
      lines.push(`# TYPE ${name} histogram`);
      for (const series of family.series.values()) {
        for (let i = 0; i < family.buckets.length; i += 1) {
          const labels = { ...series.labels, le: String(family.buckets[i]) };
          lines.push(`${name}_bucket${formatLabels(labels)} ${series.counts[i]}`);
        }
        const infLabels = { ...series.labels, le: '+Inf' };
        lines.push(`${name}_bucket${formatLabels(infLabels)} ${series.count}`);
        lines.push(`${name}_sum${formatLabels(series.labels)} ${series.sum}`);
        lines.push(`${name}_count${formatLabels(series.labels)} ${series.count}`);
      }
    }
    return lines;
  }
}
