import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailSignInCard } from '../components/EmailSignInCard';

afterEach(cleanup);

describe('EmailSignInCard', () => {
  it('submits the user email to send a passwordless login link', () => {
    const onSendLink = vi.fn().mockResolvedValue(undefined);
    const onConfirmEmailLink = vi.fn().mockResolvedValue(undefined);

    render(
      <EmailSignInCard
        isSubmitting={false}
        sentToEmail={null}
        needsEmailConfirmation={false}
        errorMessage={null}
        onSendLink={onSendLink}
        onConfirmEmailLink={onConfirmEmailLink}
        onResetSentState={vi.fn()}
      />,
    );

    const input = screen.getByLabelText('Email address');
    fireEvent.change(input, { target: { value: 'listener@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /send login link/i }));

    expect(onSendLink).toHaveBeenCalledWith('listener@example.com');
    expect(onConfirmEmailLink).not.toHaveBeenCalled();
  });

  it('shows link-sent state with resend and reset controls', () => {
    const onSendLink = vi.fn().mockResolvedValue(undefined);
    const onResetSentState = vi.fn();

    render(
      <EmailSignInCard
        isSubmitting={false}
        sentToEmail="listener@example.com"
        needsEmailConfirmation={false}
        errorMessage={null}
        onSendLink={onSendLink}
        onConfirmEmailLink={vi.fn()}
        onResetSentState={onResetSentState}
      />,
    );

    expect(screen.getByText(/check your email for a login link/i)).toBeTruthy();
    expect(screen.getByText('listener@example.com')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /resend link/i }));
    expect(onSendLink).toHaveBeenCalledWith('listener@example.com');

    fireEvent.click(
      screen.getByRole('button', { name: /use a different email/i }),
    );
    expect(onResetSentState).toHaveBeenCalledTimes(1);
  });

  it('prompts for email confirmation when finishing sign-in on another device', () => {
    const onConfirmEmailLink = vi.fn().mockResolvedValue(undefined);

    render(
      <EmailSignInCard
        isSubmitting={false}
        sentToEmail={null}
        needsEmailConfirmation={true}
        errorMessage={null}
        onSendLink={vi.fn()}
        onConfirmEmailLink={onConfirmEmailLink}
        onResetSentState={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(
      'Confirm your email to complete sign-in',
    );
    fireEvent.change(input, { target: { value: 'listener@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /complete sign-in/i }));

    expect(onConfirmEmailLink).toHaveBeenCalledWith('listener@example.com');
  });
});
