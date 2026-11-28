import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getCreatorCourse } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import { ChatPanel } from './ChatPanel';
import { GenerationPanel } from './GenerationPanel';
import './create.css';

const POLL_MS = 2000;

export function CreatorCoursePage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: qk.creatorCourse(id),
    queryFn: () => getCreatorCourse(id),
    refetchInterval: (current) => {
      const course = current.state.data;
      return course && (course.status === 'generating' || course.updating) ? POLL_MS : false;
    },
  });

  if (query.isError && !query.data) {
    return (
      <div className="page create">
        <p className="alert" role="alert">
          {messageFor(query.error)}
        </p>
        <Link to="/create">Back to your workspace</Link>
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="page create">
        <p>Loading…</p>
      </div>
    );
  }
  const course = query.data;
  return (
    <div className="page create">
      <Link to="/create" className="course__back">
        ← My workspace
      </Link>
      {course.status === 'draft' ? <ChatPanel course={course} /> : <GenerationPanel course={course} />}
    </div>
  );
}
