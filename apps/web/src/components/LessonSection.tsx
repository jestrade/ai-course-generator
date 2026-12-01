import type { Section } from '@coursegen/shared';
import './LessonSection.css';

/** One lesson section. Everything is rendered as React text, never as HTML. */
export function LessonSection({ section, variant }: { section: Section; variant: 'reader' | 'preview' }) {
  const prefix = variant === 'reader' ? 'reader' : 'gen';
  switch (section.type) {
    case 'key_idea':
      return (
        <div className={`${prefix}__idea`}>
          <span aria-hidden="true">💡</span>
          <p>{section.text}</p>
        </div>
      );
    case 'heading':
      return <h2 className="lesson__heading">{section.text}</h2>;
    case 'code':
      return (
        <figure className="lesson__code">
          <figcaption>{section.language}</figcaption>
          <pre tabIndex={0} aria-label={`Code example in ${section.language}`}>
            <code>{section.code}</code>
          </pre>
        </figure>
      );
    default:
      return <p className={`${prefix}__text`}>{section.text}</p>;
  }
}
