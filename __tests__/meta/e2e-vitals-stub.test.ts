import { describe, expect, it, vi } from 'vitest';
import {
  stubVitalsBeacon,
  VITALS_BEACON_ROUTE,
  VITALS_STUB_STATUS,
} from '../../tests/e2e/_helpers/vitals-stub';

describe('stubVitalsBeacon', () => {
  it('answers every /api/vitals request with 204 so e2e pages never spend the vitals rate limit', async () => {
    const route = vi.fn();
    await stubVitalsBeacon({ route } as never);

    const [[pattern, handler]] = route.mock.calls as [[string, (r: unknown) => unknown]];
    const fulfill = vi.fn();
    await handler({ fulfill });

    expect(pattern).toBe(VITALS_BEACON_ROUTE);
    expect(VITALS_BEACON_ROUTE).toBe('**/api/vitals');
    expect(fulfill).toHaveBeenCalledWith({ status: 204 });
    expect(VITALS_STUB_STATUS).toBe(204);
  });
});
