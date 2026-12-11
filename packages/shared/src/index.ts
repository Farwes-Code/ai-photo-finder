export type ServiceStatus = 'ok' | 'degraded' | 'down';

export interface DependencyHealth {
  status: ServiceStatus;
  latencyMs?: number;
  message?: string;
}

export interface SystemHealthResponse {
  status: ServiceStatus;
  service: string;
  timestamp: string;
  dependencies: {
    database: DependencyHealth;
    redis: DependencyHealth;
    aiService: DependencyHealth;
  };
}

export type UserRole = 'ADMIN' | 'USER';

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthResponse {
  user: UserDto;
  accessToken: string;
}

export type EventStatus = 'DRAFT' | 'ACTIVE' | 'PROCESSING' | 'ARCHIVED';

export interface EventDto {
  id: string;
  name: string;
  description: string | null;
  eventDate: string;
  createdBy: string;
  status: EventStatus;
  createdAt: string;
  _count?: {
    accessList?: number;
    photos?: number;
  };
}

export interface EventAccessDto {
  id: string;
  eventId: string;
  userId: string;
  accessRole: string;
  createdAt: string;
  user?: Pick<UserDto, 'id' | 'name' | 'email' | 'role'>;
}

export interface DashboardStatsDto {
  totalEvents: number;
  totalPhotos: number;
  totalDetectedFaces: number;
  totalPeopleGroups: number;
  processingJobs: number;
  completedJobs: number;
  failedJobs: number;
  recentEvents: EventDto[];
}

export type ProcessingStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface PhotoDto {
  id: string;
  eventId: string;
  fileName: string;
  fileSize: number;
  width: number;
  height: number;
  processingStatus: ProcessingStatus;
  createdAt: string;
  faceCount?: number;
}

export interface PaginatedPhotosResponse {
  items: PhotoDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface UploadPhotosResponse {
  uploaded: PhotoDto[];
  duplicates: string[];
  failed: { fileName: string; reason: string }[];
}

// ---------------------------------------------------------------------------
// Phase 4-7: processing, people, selection and ZIP downloads
// ---------------------------------------------------------------------------

export type ProcessingJobType = 'DETECT_FACES';

export type ProcessingJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';

export interface ProcessingJobDto {
  id: string;
  eventId: string;
  jobType: ProcessingJobType;
  status: ProcessingJobStatus;
  totalItems: number;
  completedItems: number;
  failedItems: number;
  remainingItems: number;
  progressPercent: number;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonDto {
  id: string;
  eventId: string;
  displayName: string;
  representativeFaceId: string | null;
  faceCount: number;
  photoCount: number;
  createdAt: string;
}

export interface PaginatedPeopleResponse {
  items: PersonDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PersonPhotosResponse extends PaginatedPhotosResponse {
  personId: string;
}

export interface PersonPhotoIdsResponse {
  personId: string;
  total: number;
  photoIds: string[];
}

export type DownloadJobStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'EXPIRED'
  | 'DELETED';

export interface DownloadJobDto {
  id: string;
  eventId: string;
  status: DownloadJobStatus;
  totalPhotos: number;
  processedPhotos: number;
  progressPercent: number;
  fileSize: number | null;
  errorMessage: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  createdAt: string;
  downloadPath: string | null;
}
