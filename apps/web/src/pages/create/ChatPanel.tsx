import type { CourseDetailDto } from '@coursegen/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import { confirmCourse, sendMessage } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import './create.css';

const MAX_MESSAGE = 1000;

export function ChatPanel({ course }: { course: CourseDetailDto }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A ref closes the gap before React re-renders the disabled buttons (double clicks).
  const inFlight = useRef(false);

  function onSuccess(updated: CourseDetailDto) {
    queryClient.setQueryData(qk.creatorCourse(course.id), updated);
    void queryClient.invalidateQueries({ queryKey: qk.creatorCourses });
  }
  function onError(err: unknown) {
    if (err instanceof ApiError && err.code === 'UPDATE_IN_PROGRESS') {
      void queryClient.invalidateQueries({ queryKey: qk.creatorCourse(course.id) });
    }
    setError(messageFor(err));
  }

  const send = useMutation({
    mutationFn: (content: string) => sendMessage(course.id, content),
    onSuccess: (updated) => {
      onSuccess(updated);
      setText('');
    },
    onError,
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const confirm = useMutation({
    mutationFn: () => confirmCourse(course.id),
    onSuccess,
    // Stays locked after success: the page leaves the draft view.
    onError: (err) => {
      inFlight.current = false;
      onError(err);
    },
  });

  const updating = send.isPending || course.updating;
  const busy = updating || confirm.isPending;
  const trimmed = text.trim();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || busy || trimmed.length === 0) return;
    inFlight.current = true;
    setError(null);
    send.mutate(trimmed);
  }

  function confirmOutline() {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setError(null);
    confirm.mutate();
  }

  return (
    <div className="chat">
      <section className="card chat__outline" aria-labelledby="chat-outline-title">
        <h2 id="chat-outline-title">✨ Suggested outline</h2>
        <p className="chat__title">{course.title ?? course.idea}</p>
        <ol className="chat__topics">
          {course.draftTopics.map((topic, index) => (
            <li key={index}>
              <strong>{topic.title}</strong>
              <span className="chat__summary">{topic.summary}</span>
            </li>
          ))}
        </ol>
      </section>

      <ul className="chat__history" aria-label="Conversation">
        {course.messages.map((message) => (
          <li key={message.id} className={`chat__row chat__row--${message.role}`}>
            <p data-testid="chat-bubble" className={`chat__bubble chat__bubble--${message.role}`}>
              {message.content}
            </p>
          </li>
        ))}
      </ul>

      <div aria-live="polite" className="chat__status">
        {updating && '⏳ Updating the outline…'}
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      <form className="chat__form" onSubmit={submit}>
        <label className="chat__label" htmlFor="chat-input">
          Ask for changes…
        </label>
        <textarea
          id="chat-input"
          className="create-form__input"
          rows={2}
          maxLength={MAX_MESSAGE}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || trimmed.length === 0}>
          Send
        </button>
      </form>

      <button type="button" className="btn btn--confirm chat__confirm" disabled={busy} onClick={confirmOutline}>
        ✔ Confirm &amp; generate full course
      </button>
    </div>
  );
}
