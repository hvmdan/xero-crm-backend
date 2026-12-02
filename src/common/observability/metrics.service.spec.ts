import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  let metrics: MetricsService;

  beforeEach(() => {
    metrics = new MetricsService();
  });

  it('renders counters with sorted labels and HELP/TYPE lines', () => {
    metrics.incCounter('http_requests_total', 'Total HTTP requests.', {
      method: 'GET',
      route: '/customers',
      status: '200',
    });
    metrics.incCounter('http_requests_total', 'Total HTTP requests.', {
      method: 'GET',
      route: '/customers',
      status: '200',
    });

    const output = metrics.render();
    expect(output).toContain('# TYPE http_requests_total counter');
    expect(output).toContain(
      'http_requests_total{method="GET",route="/customers",status="200"} 2',
    );
  });

  it('tracks gauges with label sets independently', () => {
    metrics.setGauge('http_requests_in_flight', 'In flight.', 3, { method: 'POST' });
    metrics.setGauge('http_requests_in_flight', 'In flight.', 1, { method: 'GET' });

    const output = metrics.render();
    expect(output).toContain('http_requests_in_flight{method="POST"} 3');
    expect(output).toContain('http_requests_in_flight{method="GET"} 1');
  });

  it('accumulates histogram buckets, sum and count', () => {
    metrics.observeHistogram('http_request_duration_seconds', 'Duration.', 0.2, {
      method: 'GET',
      route: '/health',
    });
    metrics.observeHistogram('http_request_duration_seconds', 'Duration.', 0.6, {
      method: 'GET',
      route: '/health',
    });

    const output = metrics.render();
    // 0.2 falls in the <=0.25 bucket; both fall in <=1 and +Inf.
    expect(output).toContain('http_request_duration_seconds_bucket{le="0.25",method="GET",route="/health"} 1');
    expect(output).toContain('http_request_duration_seconds_bucket{le="1",method="GET",route="/health"} 2');
    expect(output).toContain('http_request_duration_seconds_count{method="GET",route="/health"} 2');
    expect(output).toContain('http_request_duration_seconds_sum{method="GET",route="/health"} 0.8');
  });

  it('records HTTP requests as a counter and a histogram in one call', () => {
    metrics.recordHttpRequest('POST', '/auth/login', 201, 0.03);

    const output = metrics.render();
    expect(output).toContain('http_requests_total{method="POST",route="/auth/login",status="201"} 1');
    expect(output).toContain('http_request_duration_seconds_count{method="POST",route="/auth/login"} 1');
  });

  it('always exposes process metrics', () => {
    const output = metrics.render();
    expect(output).toContain('process_uptime_seconds');
    expect(output).toContain('process_resident_memory_bytes');
  });

  it('escapes quotes and newlines in label values', () => {
    metrics.incCounter('odd_metric', 'Odd.', { value: 'a"b\nc' });
    const output = metrics.render();
    expect(output).toContain('odd_metric{value="a\\"b\\nc"} 1');
  });
});
