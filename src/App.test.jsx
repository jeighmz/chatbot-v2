// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each(['', 'https://api.example.test'])('loads the model catalog and sends chat with API base "%s"', async (base) => {
  vi.stubEnv('REACT_APP_API_URL', base);
  const post = vi.spyOn(axios, 'post').mockResolvedValue({
    data: [{ model: 'openai/gpt-oss-120b', response: '**Hello**' }],
  });

  vi.useFakeTimers();
  render(<App />);
  act(() => vi.advanceTimersByTime(2000));
  vi.useRealTimers();

  fireEvent.click(await screen.findByRole('checkbox', { name: /GPT OSS 120B/ }));
  fireEvent.change(screen.getByPlaceholderText(/Ask all chatbots/), {
    target: { value: 'Hi' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send to All' }));

  expect(await screen.findByText('Hello', { selector: 'strong' })).toBeTruthy();
  expect(post).toHaveBeenCalledExactlyOnceWith(
    `${base}/api/chat`,
    expect.objectContaining({ message: 'Hi', models: ['openai/gpt-oss-120b'] }),
  );
});
