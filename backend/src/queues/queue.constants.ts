// Queue names and job names shared by the API (producers) and the worker process (consumers).
export const PHOTO_PROCESSING_QUEUE = 'photo-processing';
export const CLUSTERING_QUEUE = 'cluster-people';
export const ZIP_QUEUE = 'zip-generation';

export const DETECT_PHOTO_JOB = 'detect-photo';
export const CLUSTER_EVENT_JOB = 'cluster-event';
export const BUILD_ZIP_JOB = 'build-zip';
export const CLEANUP_DOWNLOADS_JOB = 'cleanup-expired-downloads';
