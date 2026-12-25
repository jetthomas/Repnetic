import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { acceptPrivacy } from './api';
import PrivacyGate from './PrivacyGate';
import { POLICY_VERSION } from './policyVersion';

vi.mock('./api', () => ({ acceptPrivacy: vi.fn() }));

// Brings the policy's end on screen, as a scroll to the bottom would
let showEnd;
beforeEach(() => {
  onTestFinished(() => vi.unstubAllGlobals());
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen) {
        showEnd = () => act(() => seen([{ isIntersecting: true }]));
      }
      observe() {}
      disconnect() {}
    },
  );
});

const gate = (props) =>
  render(
    <PrivacyGate token="t" changed={false} onAccepted={() => {}} onLogOut={() => {}} {...props} />,
  );
const acceptButton = () => screen.getAllByRole('button')[0];

test("accepting waits for the policy's end, then saves this version", async () => {
  const onAccepted = vi.fn();
  acceptPrivacy.mockResolvedValue();
  gate({ onAccepted });
  expect(acceptButton().textContent).toBe('Scroll to the end to accept');
  expect(acceptButton().disabled).toBe(true);
  showEnd();
  expect(acceptButton().textContent).toBe('I accept');
  await act(async () => fireEvent.click(acceptButton()));
  expect(acceptPrivacy).toHaveBeenCalledWith('t', POLICY_VERSION);
  expect(onAccepted).toHaveBeenCalledWith(POLICY_VERSION);
});

test('accepting goes back to the top, as the policy was read to its end', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  acceptPrivacy.mockResolvedValue();
  gate();
  showEnd();
  await act(async () => fireEvent.click(acceptButton()));
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});

test('a failed save says why and can be tried again', async () => {
  acceptPrivacy.mockRejectedValue(new Error("Couldn't connect."));
  gate();
  showEnd();
  await act(async () => fireEvent.click(acceptButton()));
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
  expect(acceptButton().disabled).toBe(false);
});

test('a changed policy says so, and Log out is always there', () => {
  const onLogOut = vi.fn();
  gate({ changed: true, onLogOut });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Our privacy policy has changed',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
  expect(onLogOut).toHaveBeenCalled();
});
