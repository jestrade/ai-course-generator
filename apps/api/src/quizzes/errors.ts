import { CourseError } from '../courses/errors';

export class QuizNotAvailableError extends CourseError {
  constructor() {
    super(404, 'QUIZ_NOT_AVAILABLE', 'This topic has no quiz');
  }
}

export class TopicNotCompletedError extends CourseError {
  constructor() {
    super(403, 'TOPIC_NOT_COMPLETED', 'Complete the topic before taking its quiz');
  }
}

export class InvalidAnswersError extends CourseError {
  constructor() {
    super(400, 'INVALID_REQUEST', 'Answers do not match the quiz');
  }
}
