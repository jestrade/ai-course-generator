import type { ContentLanguage } from '@coursegen/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCategories, getConfig, startCourse } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import { Chip } from '../../components/Chip';
import { LEVELS } from '../../components/LevelBadge';
import './create.css';

const MAX_IDEA = 500;
const LEVEL_IDS = Object.keys(LEVELS) as (keyof typeof LEVELS)[];

export function NewCoursePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [idea, setIdea] = useState('');
  const [level, setLevel] = useState<keyof typeof LEVELS>('beginner');
  const [language, setLanguage] = useState<ContentLanguage>('en');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const config = useQuery({ queryKey: qk.config, queryFn: getConfig });
  const categories = useQuery({ queryKey: qk.categories, queryFn: getCategories });
  const aiUnavailable = config.data?.aiAvailable === false;

  const start = useMutation({
    mutationFn: startCourse,
    onSuccess: (course) => {
      queryClient.setQueryData(qk.creatorCourse(course.id), course);
      void queryClient.invalidateQueries({ queryKey: qk.creatorCourses });
      navigate(`/create/courses/${course.id}`);
    },
    onError: (err) => setError(messageFor(err)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (start.isPending) return;
    const trimmed = idea.trim();
    if (trimmed.length < 3) {
      setError('Describe your course in at least 3 characters.');
      return;
    }
    if (!categoryId) {
      setError('Pick a category.');
      return;
    }
    setError(null);
    start.mutate({ idea: trimmed, level, categoryId, language });
  }

  return (
    <div className="page create">
      <h1>New course</h1>
      <form className="card create-form" onSubmit={submit} noValidate>
        <label className="create-form__label" htmlFor="new-idea">
          What do you want to teach?
        </label>
        <textarea
          id="new-idea"
          className="create-form__input"
          rows={4}
          maxLength={MAX_IDEA}
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
        />
        <span className="create-form__count">
          {idea.length}/{MAX_IDEA}
        </span>

        <label className="create-form__label" htmlFor="new-level">
          Level
        </label>
        <select
          id="new-level"
          className="create-form__input"
          value={level}
          onChange={(event) => setLevel(event.target.value as keyof typeof LEVELS)}
        >
          {LEVEL_IDS.map((id) => (
            <option key={id} value={id}>
              {LEVELS[id].icon} {LEVELS[id].label}
            </option>
          ))}
        </select>

        <fieldset className="create-form__fieldset">
          <legend className="create-form__label">Content language</legend>
          <label className="create-form__radio">
            <input type="radio" name="language" value="en" checked={language === 'en'} onChange={() => setLanguage('en')} />
            English
          </label>
          <label className="create-form__radio">
            <input type="radio" name="language" value="es" checked={language === 'es'} onChange={() => setLanguage('es')} />
            <span lang="es">Español</span>
          </label>
        </fieldset>

        <span className="create-form__label" id="new-category-label">
          Category
        </span>
        <div className="create-form__chips" role="group" aria-labelledby="new-category-label">
          {categories.data?.map((category) => (
            <Chip key={category.id} selected={categoryId === category.id} onClick={() => setCategoryId(category.id)}>
              {category.icon} {category.name}
            </Chip>
          ))}
        </div>
        {categories.isError && <p className="create__notice">{messageFor(categories.error)}</p>}

        {aiUnavailable && <p className="create__notice">AI isn't set up on this server yet.</p>}
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        {start.isPending && <p aria-live="polite">✨ Drafting your outline…</p>}

        <button type="submit" className="btn" disabled={start.isPending || aiUnavailable}>
          Suggest an outline
        </button>
      </form>
    </div>
  );
}
