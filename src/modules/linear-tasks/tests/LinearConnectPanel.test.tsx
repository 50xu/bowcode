import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/modules/i18n';
import { LinearConnectPanel } from '@/modules/linear-tasks/LinearConnectPanel';

const { start, complete, refreshStatus } = vi.hoisted(() => ({
  start: vi.fn(),
  complete: vi.fn(),
  refreshStatus: vi.fn(async () => {}),
}));

vi.mock('@/shared/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  api: { linear: { start, complete } },
}));

vi.mock('@/modules/linear-tasks/context/TasksSettingsContext', () => ({
  useTasksSettings: () => ({
    status: { connected: false, needsReconnect: false },
    refreshStatus,
  }),
}));

const callbackUrl = 'http://localhost:3001/api/linear/oauth/callback?code=abc&state=xyz';

beforeEach(() => {
  vi.clearAllMocks();
  start.mockResolvedValue(Response.json({ authorizeUrl: 'https://linear.app/oauth/authorize' }));
  complete.mockResolvedValue(Response.json({ success: true }));
  vi.spyOn(window, 'open').mockReturnValue(null);
});

async function startConnection(variant: 'settings' | 'board' = 'settings') {
  render(<LinearConnectPanel connected={false} statusText="Not connected" variant={variant} />);
  fireEvent.click(screen.getByRole('button', { name: 'Connect Linear' }));
  return screen.findByRole('textbox', { name: 'URL from the browser address bar' });
}

describe('LinearConnectPanel', () => {
  it('immediately shows the paste form and requires both OAuth parameters before submitting', async () => {
    const input = await startConnection();
    const submit = screen.getByRole('button', { name: /^Connect$/ });
    expect(window.open).toHaveBeenCalledWith(
      'https://linear.app/oauth/authorize', 'linear-oauth', 'width=600,height=720',
    );
    expect(input).toHaveProperty('placeholder', 'http://localhost:3001/api/linear/oauth/callback?code=…&state=…');
    expect(submit).toHaveProperty('disabled', true);
    for (const value of ['http://localhost/?code=abc', 'http://localhost/?state=xyz']) {
      fireEvent.change(input, { target: { value } });
      expect(submit).toHaveProperty('disabled', true);
    }
    fireEvent.change(input, { target: { value: callbackUrl } });
    expect(submit).toHaveProperty('disabled', false);
    fireEvent.click(submit);
    await waitFor(() => expect(complete).toHaveBeenCalledWith(callbackUrl));
    await waitFor(() => expect(refreshStatus).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  });

  it('submits through the form, disables repeated submissions and shows server errors below the input', async () => {
    let resolveComplete!: (response: Response) => void;
    complete.mockImplementation(() => new Promise<Response>((resolve) => { resolveComplete = resolve; }));
    const input = await startConnection();
    fireEvent.change(input, { target: { value: callbackUrl } });
    const form = input.closest('form')!;
    fireEvent.submit(form);
    expect(screen.getByRole('button', { name: /^Connect$/ })).toHaveProperty('disabled', true);
    fireEvent.submit(form);
    expect(complete).toHaveBeenCalledTimes(1);
    resolveComplete(Response.json({ success: false, error: 'Invalid OAuth state' }, { status: 400 }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Invalid OAuth state');
    expect(form.contains(screen.getByRole('alert'))).toBe(true);
    expect(input).toHaveProperty('value', callbackUrl);
    expect(refreshStatus).not.toHaveBeenCalled();
  });

  it('cancels the pending connection', async () => {
    await startConnection();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Connect Linear' })).toHaveProperty('disabled', false);
    expect(complete).not.toHaveBeenCalled();
  });

  it('renders only the idle connect action on the board and offers the popup fallback while awaiting', async () => {
    await startConnection('board');
    expect(screen.queryByText('Connection', { exact: true })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Linear sign-in' })).toHaveProperty('href', 'https://linear.app/oauth/authorize');
    expect(screen.queryByRole('button', { name: 'Connect Linear' })).toBeNull();
  });

  it('shows only Disconnect for a healthy connection', () => {
    const onDisconnect = vi.fn();
    render(<LinearConnectPanel connected statusText="Connected to Acme as Alice" onDisconnect={onDisconnect} />);
    expect(screen.getByText('Connected to Acme as Alice')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  it('offers Reconnect beside Disconnect when the connection needs it', () => {
    render(<LinearConnectPanel connected reconnect statusText="Connected to Acme as Alice" onDisconnect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeDefined();
  });
});
