import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicPlaylistView } from '../components/PublicPlaylistView';
import type { PublicPlaylistView as PublicPlaylistData } from '../types/playlist';

afterEach(cleanup);

const SAMPLE_PUBLIC_PLAYLIST: PublicPlaylistData = {
  shareId: 'abc12345678',
  name: 'Tokyo Midnight',
  description: 'Late night city pop essentials',
  coverImageUrl: null,
  ownerDisplayName: 'Alice',
  trackCount: 2,
  totalDurationMs: 540000,
  externalLinks: {
    spotifyUrl: 'https://open.spotify.com/playlist/sp123',
  },
  tracks: [
    {
      position: 0,
      title: 'Plastic Love',
      artists: ['Mariya Takeuchi'],
      album: 'Variety',
      durationMs: 293000,
      artworkUrl: null,
      explicit: false,
      isrc: 'JPWP08400001',
      addedAt: '2026-12-24T00:00:00.000Z',
      spotifyUrl: 'https://open.spotify.com/track/1',
      youtubeUrl: null,
      tidalUrl: null,
    },
    {
      position: 1,
      title: 'Stay With Me',
      artists: ['Miki Matsubara'],
      album: 'Pocket Park',
      durationMs: 247000,
      artworkUrl: null,
      explicit: false,
      isrc: null,
      addedAt: '2026-12-24T00:01:00.000Z',
      spotifyUrl: null,
      youtubeUrl: 'https://music.youtube.com/watch?v=abc',
      tidalUrl: null,
    },
  ],
  updatedAt: '2026-12-24T00:05:00.000Z',
  publishedAt: '2026-12-24T00:00:00.000Z',
};

describe('PublicPlaylistView', () => {
  it('renders public playlist details, filters tracks, and triggers clone when signed in', () => {
    const onCloneToLibrary = vi.fn().mockResolvedValue(undefined);

    render(
      <PublicPlaylistView
        shareId="abc12345678"
        playlist={SAMPLE_PUBLIC_PLAYLIST}
        isLoading={false}
        errorMessage={null}
        isSignedIn={true}
        authRequired={true}
        isCloning={false}
        isSigningIn={false}
        emailLinkSentTo={null}
        needsEmailConfirmation={false}
        authError={null}
        onSendEmailLink={vi.fn().mockResolvedValue(undefined)}
        onConfirmEmailLink={vi.fn().mockResolvedValue(undefined)}
        onResetEmailState={vi.fn()}
        onCloneToLibrary={onCloneToLibrary}
        onOpenStudio={vi.fn()}
      />,
    );

    expect(screen.getByText('Tokyo Midnight')).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Plastic Love')).toBeTruthy();
    expect(screen.getByText('Stay With Me')).toBeTruthy();

    fireEvent.change(
      screen.getByPlaceholderText(/filter tracks, artists, or albums/i),
      { target: { value: 'mariya' } },
    );
    expect(screen.getByText('Plastic Love')).toBeTruthy();
    expect(screen.queryByText('Stay With Me')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: /save copy to my library/i }),
    );
    expect(onCloneToLibrary).toHaveBeenCalledTimes(1);
  });

  it('prompts signed-out visitor to sign in with email when clicking Save Copy', () => {
    const onCloneToLibrary = vi.fn().mockResolvedValue(undefined);

    render(
      <PublicPlaylistView
        shareId="abc12345678"
        playlist={SAMPLE_PUBLIC_PLAYLIST}
        isLoading={false}
        errorMessage={null}
        isSignedIn={false}
        authRequired={true}
        isCloning={false}
        isSigningIn={false}
        emailLinkSentTo={null}
        needsEmailConfirmation={false}
        authError={null}
        onSendEmailLink={vi.fn().mockResolvedValue(undefined)}
        onConfirmEmailLink={vi.fn().mockResolvedValue(undefined)}
        onResetEmailState={vi.fn()}
        onCloneToLibrary={onCloneToLibrary}
        onOpenStudio={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /save copy to my library/i }),
    );
    expect(onCloneToLibrary).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });

  it('shows unavailable state when playlist is private or not found', () => {
    const onOpenStudio = vi.fn();

    render(
      <PublicPlaylistView
        shareId="missing"
        playlist={null}
        isLoading={false}
        errorMessage="Shared playlist not found or is private."
        isSignedIn={false}
        authRequired={true}
        isCloning={false}
        isSigningIn={false}
        emailLinkSentTo={null}
        needsEmailConfirmation={false}
        authError={null}
        onSendEmailLink={vi.fn().mockResolvedValue(undefined)}
        onConfirmEmailLink={vi.fn().mockResolvedValue(undefined)}
        onResetEmailState={vi.fn()}
        onCloneToLibrary={vi.fn().mockResolvedValue(undefined)}
        onOpenStudio={onOpenStudio}
      />,
    );

    expect(screen.getByText('Playlist unavailable')).toBeTruthy();
    expect(
      screen.getByText('Shared playlist not found or is private.'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /go to seiri studio/i }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });
});
