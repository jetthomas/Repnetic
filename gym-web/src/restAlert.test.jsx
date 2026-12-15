import { expect, test, vi } from 'vitest';

const haptics = vi.hoisted(() => ({ impact: vi.fn(), notification: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/haptics', () => ({
  Haptics: haptics,
  ImpactStyle: { Light: 'LIGHT' },
  NotificationType: { Success: 'SUCCESS' },
}));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));

const { tickBuzz } = await import('./restAlert');

test('a ticked set taps lightly, and a PR buzzes as a success', () => {
  haptics.impact.mockResolvedValue();
  haptics.notification.mockResolvedValue();

  tickBuzz(false);
  expect(haptics.impact).toHaveBeenCalledWith({ style: 'LIGHT' });
  expect(haptics.notification).not.toHaveBeenCalled();

  tickBuzz(true);
  expect(haptics.notification).toHaveBeenCalledWith({ type: 'SUCCESS' });
  expect(haptics.impact).toHaveBeenCalledTimes(1);
});
