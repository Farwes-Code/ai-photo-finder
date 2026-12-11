import type {
  DownloadJobDto,
  PaginatedPeopleResponse,
  PersonDto,
  PersonPhotoIdsResponse,
  PersonPhotosResponse,
  ProcessingJobDto,
} from '@ai-photo-finder/shared';

import type {
  AuthResponse,
  DashboardStatsDto,
  EventAccessDto,
  EventDto,
  EventStatus,
  PaginatedPhotosResponse,
  SystemHealthResponse,
  UploadPhotosResponse,
  UserDto,
} from '@ai-photo-finder/shared';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const errBody = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(errBody.message)) {
        message = errBody.message.join(', ');
      } else if (errBody.message) {
        message = errBody.message;
      }
    } catch {
      // ignore JSON parse error
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export function fetchSystemHealth(): Promise<SystemHealthResponse> {
  return apiRequest<SystemHealthResponse>('/health', { cache: 'no-store' });
}

export function loginRequest(payload: { email: string; password: string }): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerRequest(payload: { name: string; email: string; password: string }): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutRequest(): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/auth/logout', { method: 'POST' });
}

export function getMeRequest(): Promise<UserDto> {
  return apiRequest<UserDto>('/auth/me', { cache: 'no-store' });
}

export function getDashboardStats(): Promise<DashboardStatsDto> {
  return apiRequest<DashboardStatsDto>('/events/dashboard/stats', { cache: 'no-store' });
}

export function getEvents(): Promise<EventDto[]> {
  return apiRequest<EventDto[]>('/events', { cache: 'no-store' });
}

export function getEvent(id: string): Promise<EventDto> {
  return apiRequest<EventDto>(`/events/${id}`, { cache: 'no-store' });
}

export function createEvent(payload: {
  name: string;
  description?: string;
  eventDate: string;
}): Promise<EventDto> {
  return apiRequest<EventDto>('/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateEvent(
  id: string,
  payload: {
    name?: string;
    description?: string;
    eventDate?: string;
    status?: EventStatus;
  },
): Promise<EventDto> {
  return apiRequest<EventDto>(`/events/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteEvent(id: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/events/${id}`, { method: 'DELETE' });
}

export function listEventAccess(eventId: string): Promise<EventAccessDto[]> {
  return apiRequest<EventAccessDto[]>(`/events/${eventId}/access`, { cache: 'no-store' });
}

export function grantEventAccess(
  eventId: string,
  payload: { email: string; accessRole?: string },
): Promise<EventAccessDto> {
  return apiRequest<EventAccessDto>(`/events/${eventId}/access`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokeEventAccess(eventId: string, userId: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/events/${eventId}/access/${userId}`, {
    method: 'DELETE',
  });
}

export function getEventPhotos(
  eventId: string,
  page = 1,
  limit = 24,
): Promise<PaginatedPhotosResponse> {
  return apiRequest<PaginatedPhotosResponse>(
    `/events/${eventId}/photos?page=${page}&limit=${limit}`,
    { cache: 'no-store' },
  );
}

export function deletePhoto(photoId: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/photos/${photoId}`, { method: 'DELETE' });
}

export function getPhotoThumbnailUrl(photoId: string): string {
  return `${API_BASE_URL}/photos/${photoId}/thumbnail`;
}

export function uploadEventPhotos(
  eventId: string,
  files: File[],
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<UploadPhotosResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/events/${eventId}/photos`);
    xhr.withCredentials = true;

    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        reject(new Error('Upload cancelled'));
        return;
      }
      signal.addEventListener('abort', () => {
        xhr.abort();
        reject(new Error('Upload cancelled'));
      });
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as UploadPhotosResponse);
        } catch {
          reject(new Error('Invalid server response'));
        }
      } else {
        reject(new Error(`Upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.send(formData);
  });
}

// ---------------------------------------------------------------------------
// Phase 4-7: processing, people, selection and ZIP downloads
// ---------------------------------------------------------------------------


export function startProcessing(eventId: string, force = false): Promise<ProcessingJobDto> {
  return apiRequest<ProcessingJobDto>(`/events/${eventId}/process`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export function getProcessingJob(jobId: string): Promise<ProcessingJobDto> {
  return apiRequest<ProcessingJobDto>(`/jobs/${jobId}`, { cache: 'no-store' });
}

export function retryProcessingJob(jobId: string): Promise<ProcessingJobDto> {
  return apiRequest<ProcessingJobDto>(`/jobs/${jobId}/retry`, { method: 'POST' });
}

export function listEventPeople(
  eventId: string,
  params: { page: number; limit: number; search?: string; sort?: string },
): Promise<PaginatedPeopleResponse> {
  const query = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
    ...(params.search ? { search: params.search } : {}),
    ...(params.sort ? { sort: params.sort } : {}),
  });
  return apiRequest<PaginatedPeopleResponse>(`/events/${eventId}/people?${query}`, {
    cache: 'no-store',
  });
}

export function getPerson(personId: string): Promise<PersonDto> {
  return apiRequest<PersonDto>(`/people/${personId}`, { cache: 'no-store' });
}

export function getPersonPhotos(
  personId: string,
  page: number,
  limit = 24,
  sort: 'createdAt' | 'fileName' = 'createdAt',
  order: 'asc' | 'desc' = 'desc',
): Promise<PersonPhotosResponse> {
  return apiRequest<PersonPhotosResponse>(
    `/people/${personId}/photos?page=${page}&limit=${limit}&sort=${sort}&order=${order}`,
    { cache: 'no-store' },
  );
}

export function getPersonPhotoIds(personId: string): Promise<PersonPhotoIdsResponse> {
  return apiRequest<PersonPhotoIdsResponse>(`/people/${personId}/photo-ids`, { cache: 'no-store' });
}

export function getFaceCropUrl(faceId: string): string {
  return `${API_BASE_URL}/faces/${faceId}/crop`;
}

export function createZip(eventId: string, photoIds: string[]): Promise<DownloadJobDto> {
  return apiRequest<DownloadJobDto>('/downloads/zip', {
    method: 'POST',
    body: JSON.stringify({ eventId, photoIds }),
  });
}

export function listDownloads(eventId?: string): Promise<DownloadJobDto[]> {
  return apiRequest<DownloadJobDto[]>(`/downloads${eventId ? `?eventId=${eventId}` : ''}`, {
    cache: 'no-store',
  });
}

export function getDownload(id: string): Promise<DownloadJobDto> {
  return apiRequest<DownloadJobDto>(`/downloads/${id}`, { cache: 'no-store' });
}

export function retryDownload(id: string): Promise<DownloadJobDto> {
  return apiRequest<DownloadJobDto>(`/downloads/${id}/retry`, { method: 'POST' });
}

export function deleteDownload(id: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/downloads/${id}`, { method: 'DELETE' });
}

export function getDownloadFileUrl(id: string): string {
  return `${API_BASE_URL}/downloads/${id}/file`;
}

export interface PersonFacesResponse {
  personId: string;
  faces: { faceId: string; photoId: string }[];
}

export function getPersonFaces(personId: string): Promise<PersonFacesResponse> {
  return apiRequest<PersonFacesResponse>(`/people/${personId}/faces`, { cache: 'no-store' });
}

/** Admin only. Marks the face as "not this person"; it stays out of automatic grouping. */
export function excludeFaceFromPerson(faceId: string): Promise<unknown> {
  return apiRequest<unknown>(`/faces/${faceId}/person`, {
    method: 'PATCH',
    body: JSON.stringify({ personId: null }),
  });
}

/** Admin only. Moves every face of the source group into the target group and deletes the source. */
export function mergePeople(
  sourcePersonId: string,
  targetPersonId: string,
): Promise<{ targetPersonId: string; movedFaces: number }> {
  return apiRequest<{ targetPersonId: string; movedFaces: number }>(`/people/merge`, {
    method: 'POST',
    body: JSON.stringify({ sourcePersonId, targetPersonId }),
  });
}
