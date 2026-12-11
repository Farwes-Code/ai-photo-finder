import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { PaginatedPhotosResponse, UploadPhotosResponse, UserDto } from '@ai-photo-finder/shared';
import { PhotosController } from './photos.controller';
import { PhotosService } from './photos.service';

describe('PhotosController', () => {
  let controller: PhotosController;
  let photosService: jest.Mocked<PhotosService>;

  const adminUser: UserDto = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Admin',
    email: 'admin@aiphotofinder.local',
    role: 'ADMIN',
    createdAt: new Date().toISOString(),
  };

  const eventId = '33333333-3333-3333-3333-333333333333';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PhotosController],
      providers: [
        {
          provide: PhotosService,
          useValue: {
            uploadPhotos: jest.fn(),
            listEventPhotos: jest.fn(),
            getPhoto: jest.fn(),
            getPhotoStream: jest.fn(),
            deletePhoto: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<PhotosController>(PhotosController);
    photosService = module.get(PhotosService);
  });

  it('should upload multiple photos and return summary', async () => {
    const mockResponse: UploadPhotosResponse = {
      uploaded: [
        {
          id: '44444444-4444-4444-4444-444444444444',
          eventId,
          fileName: 'img1.jpg',
          fileSize: 102400,
          width: 1920,
          height: 1080,
          processingStatus: 'QUEUED',
          createdAt: new Date().toISOString(),
        },
      ],
      duplicates: [],
      failed: [],
    };
    photosService.uploadPhotos.mockResolvedValue(mockResponse);

    const result = await controller.uploadPhotos(
      eventId,
      [{ originalname: 'img1.jpg' } as Express.Multer.File],
      adminUser,
    );

    expect(result.uploaded).toHaveLength(1);
    expect(result.uploaded[0].fileName).toBe('img1.jpg');
  });

  it('should reject empty upload', async () => {
    photosService.uploadPhotos.mockRejectedValue(
      new BadRequestException('No photo files were provided'),
    );

    await expect(controller.uploadPhotos(eventId, [], adminUser)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should return paginated event photos', async () => {
    const paginated: PaginatedPhotosResponse = {
      items: [],
      total: 0,
      page: 1,
      limit: 24,
      totalPages: 1,
    };
    photosService.listEventPhotos.mockResolvedValue(paginated);

    const result = await controller.listEventPhotos(eventId, adminUser, 1, 24);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(24);
  });

  it('should delete a photo', async () => {
    photosService.deletePhoto.mockResolvedValue({ message: 'Photo deleted successfully' });

    const result = await controller.deletePhoto('44444444-4444-4444-4444-444444444444', adminUser);
    expect(result.message).toBe('Photo deleted successfully');
  });
});
