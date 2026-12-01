import { levelSchema, type CatalogCourseDto, type CatalogQuery, type Level } from '@coursegen/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getCatalog, getCategories } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import { Chip } from '../../components/Chip';
import { LanguageBadge } from '../../components/LanguageBadge';
import { LEVELS } from '../../components/LevelBadge';
import { ProgressBar } from '../../components/ProgressBar';
import './learn.css';

const LEVEL_ORDER: Level[] = ['beginner', 'intermediate', 'advanced'];

function stateLine(course: CatalogCourseDto): string {
  switch (course.progress.state) {
    case 'completed':
      return '✅ Completed';
    case 'in_progress':
      return 'In progress';
    default:
      return `New · ${course.topicCount} ${course.topicCount === 1 ? 'topic' : 'topics'}`;
  }
}

function CourseCard({ course }: { course: CatalogCourseDto }) {
  return (
    <li>
      <Link to={`/learn/courses/${course.id}`} className="card catalog__card">
        <span className="catalog__icon" aria-hidden="true">
          {course.category.icon}
        </span>
        <span className="catalog__body">
          <span className="catalog__title">{course.title}</span>
          <ProgressBar percent={course.progress.percent} label={`Progress in ${course.title}`} />
          <span className="catalog__state">
            {stateLine(course)}
            {course.language && (
              <>
                {' '}
                <LanguageBadge language={course.language} />
              </>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const level = levelSchema.safeParse(params.get('level')).data;
  const categoryId = params.get('categoryId') || undefined;
  const filter: CatalogQuery = {};
  if (level) filter.level = level;
  if (categoryId) filter.categoryId = categoryId;

  const categories = useQuery({ queryKey: qk.categories, queryFn: getCategories });
  const catalog = useQuery({
    queryKey: qk.catalog(filter),
    queryFn: () => getCatalog(filter),
    placeholderData: keepPreviousData,
  });

  /** Set one filter (or clear it with `undefined`) and keep the other in the URL. */
  function setFilter(name: 'level' | 'categoryId', value: string | undefined) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next);
  }

  return (
    <div className="page catalog">
      <h1>Courses</h1>

      <div className="catalog__chips" role="group" aria-label="Level">
        <Chip selected={!level} onClick={() => setFilter('level', undefined)}>
          All
        </Chip>
        {LEVEL_ORDER.map((value) => (
          <Chip key={value} selected={level === value} onClick={() => setFilter('level', value)}>
            {LEVELS[value].icon} {LEVELS[value].label}
          </Chip>
        ))}
      </div>

      <div className="catalog__chips" role="group" aria-label="Category">
        <Chip selected={!categoryId} onClick={() => setFilter('categoryId', undefined)}>
          All
        </Chip>
        {categories.data?.map((category) => (
          <Chip
            key={category.id}
            selected={categoryId === category.id}
            onClick={() => setFilter('categoryId', category.id)}
          >
            {category.icon} {category.name}
          </Chip>
        ))}
      </div>

      {catalog.isError ? (
        <p className="alert" role="alert">
          {messageFor(catalog.error)}
        </p>
      ) : !catalog.data ? (
        <p>Loading…</p>
      ) : catalog.data.length === 0 ? (
        <p className="catalog__empty">No courses match these filters yet.</p>
      ) : (
        <ul className="catalog__grid">
          {catalog.data.map((course) => (
            <CourseCard key={course.id} course={course} />
          ))}
        </ul>
      )}
    </div>
  );
}
