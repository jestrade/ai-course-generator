import {
  categoryDtoSchema,
  completionResultDtoSchema,
  configDtoSchema,
  courseDetailDtoSchema,
  courseSummaryDtoSchema,
  catalogCourseDtoSchema,
  learnerCourseDtoSchema,
  learnerQuizDtoSchema,
  learnerTopicDtoSchema,
  learnerTopicSummaryDtoSchema,
  quizResultDtoSchema,
  rewardsDtoSchema,
  type CatalogQuery,
  type CreateCourseRequest,
} from '@coursegen/shared';
import { z } from 'zod';
import { apiFetch } from './client';

const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const getConfig = () => apiFetch('/api/config', configDtoSchema);
export const getCategories = () => apiFetch('/api/categories', z.array(categoryDtoSchema));

export function getCatalog(filter: CatalogQuery = {}) {
  const params = new URLSearchParams();
  if (filter.level) params.set('level', filter.level);
  if (filter.categoryId) params.set('categoryId', filter.categoryId);
  const query = params.toString();
  return apiFetch(`/api/learn/courses${query ? `?${query}` : ''}`, z.array(catalogCourseDtoSchema));
}

export const getLearnerCourse = (id: string) =>
  apiFetch(`/api/learn/courses/${id}`, learnerCourseDtoSchema);
export const getLearnerTopic = (id: string) =>
  apiFetch(`/api/learn/topics/${id}`, learnerTopicDtoSchema);
export const saveProgress = (id: string, lastSectionIndex: number) =>
  apiFetch(`/api/learn/topics/${id}/progress`, learnerTopicSummaryDtoSchema, {
    method: 'PUT',
    body: JSON.stringify({ lastSectionIndex }),
  });
export const completeTopic = (id: string) =>
  apiFetch(`/api/learn/topics/${id}/complete`, completionResultDtoSchema, post());
export const getLearnerQuiz = (id: string) =>
  apiFetch(`/api/learn/topics/${id}/quiz`, learnerQuizDtoSchema);
export const submitQuizAttempt = (id: string, answers: number[]) =>
  apiFetch(`/api/learn/topics/${id}/quiz/attempts`, quizResultDtoSchema, post({ answers }));
export const getRewards = () => apiFetch('/api/me/rewards', rewardsDtoSchema);

export const getCreatorCourses = () =>
  apiFetch('/api/creator/courses', z.array(courseSummaryDtoSchema));
export const getCreatorCourse = (id: string) =>
  apiFetch(`/api/courses/${id}`, courseDetailDtoSchema);
export const startCourse = (input: CreateCourseRequest) =>
  apiFetch('/api/courses', courseDetailDtoSchema, post(input));
export const sendMessage = (id: string, content: string) =>
  apiFetch(`/api/courses/${id}/messages`, courseDetailDtoSchema, post({ content }));
export const confirmCourse = (id: string) =>
  apiFetch(`/api/courses/${id}/confirm`, courseDetailDtoSchema, post());
export const retryCourse = (id: string) =>
  apiFetch(`/api/courses/${id}/retry`, courseDetailDtoSchema, post());
export const publishCourse = (id: string) =>
  apiFetch(`/api/courses/${id}/publish`, courseDetailDtoSchema, post());
export const unpublishCourse = (id: string) =>
  apiFetch(`/api/courses/${id}/unpublish`, courseDetailDtoSchema, post());
