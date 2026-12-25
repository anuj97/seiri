import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LandingPage } from '../components/LandingPage';
import App from '../App';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('LandingPage & hosted auth gating', () => {
  it('renders the editorial landing page and submits email for passwordless login', () => {
    const onSendEmailLink = vi.fn().mockResolvedValue(undefined);
    const onFocusSignIn = vi.fn();

    render(
      <LandingPage
        isAuthLoading={false}
        isSubmitting={false}
        sentToEmail={null}
        needsEmailConfirmation={false}
        errorMessage={null}
        onSendEmailLink={onSendEmailLink}
        onConfirmEmailLink={vi.fn().mockResolvedValue(undefined)}
        onResetEmailState={vi.fn()}
        onFocusSignIn={onFocusSignIn}
      />,
    );

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /one quiet home for every playlist you keep/i,
      }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(onFocusSignIn).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'curator@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send login link/i }));
    expect(onSendEmailLink).toHaveBeenCalledWith('curator@example.com');
  });

  it('shows only the landing page on / when auth is required and hides the playlist studio', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/config')) {
        return new Response(
          JSON.stringify({ authRequired: true, storageMode: 'firestore' }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /one quiet home for every playlist you keep/i,
      }),
    ).toBeTruthy();

    // Playlist management UI must not be rendered without login
    expect(screen.queryByText('Local Library')).toBeNull();
    expect(screen.queryByText('Connect Spotify')).toBeNull();
    expect(screen.queryByText('Connect TIDAL')).toBeNull();
    expect(screen.queryByText('Connect YouTube')).toBeNull();
    expect(screen.queryByText('New Playlist')).toBeNull();
  });
});
