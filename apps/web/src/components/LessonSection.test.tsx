import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LessonSection } from './LessonSection';

describe('LessonSection', () => {
  it('renders a heading as a level 2 heading in both variants', () => {
    for (const variant of ['reader', 'preview'] as const) {
      const { unmount } = render(<LessonSection variant={variant} section={{ type: 'heading', text: 'Setting up' }} />);
      expect(screen.getByRole('heading', { level: 2, name: 'Setting up' })).toBeInTheDocument();
      unmount();
    }
  });

  it('renders code as literal text with the language as caption', () => {
    const { container } = render(
      <LessonSection variant="reader" section={{ type: 'code', language: 'bash', code: '<b>x</b>' }} />,
    );
    const figure = container.querySelector('figure')!;
    expect(within(figure).getByText('bash')).toBeInTheDocument();
    const code = figure.querySelector('pre code')!;
    expect(code.textContent).toBe('<b>x</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByLabelText('Code example in bash')).toBe(figure.querySelector('pre'));
  });

  it('keeps the text and key idea class names per variant', () => {
    const { container, rerender } = render(<LessonSection variant="reader" section={{ type: 'text', text: 'Hi' }} />);
    expect(container.querySelector('p.reader__text')).toHaveTextContent('Hi');
    rerender(<LessonSection variant="preview" section={{ type: 'key_idea', text: 'Idea' }} />);
    expect(container.querySelector('.gen__idea')).toHaveTextContent('💡');
  });
});
