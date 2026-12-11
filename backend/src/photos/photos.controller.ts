import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  DefaultValuePipe,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  PaginatedPhotosResponse,
  PhotoDto,
  UploadPhotosResponse,
  UserDto,
} from '@ai-photo-finder/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PhotosService } from './photos.service';

@ApiTags('Photos')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class PhotosController {
  constructor(private readonly photosService: PhotosService) {}

  @Post('events/:id/photos')
  @Roles('ADMIN')
  @UseInterceptors(FilesInterceptor('files', 50))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload multiple photos to an event (Admin only)' })
  @ApiResponse({ status: 201, description: 'Photos processed and uploaded' })
  uploadPhotos(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @UploadedFiles() files: Express.Multer.File[],
    @CurrentUser() user: UserDto,
  ): Promise<UploadPhotosResponse> {
    return this.photosService.uploadPhotos(eventId, files, user);
  }

  @Get('events/:id/photos')
  @ApiOperation({ summary: 'List paginated photos for an event' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 24 })
  listEventPhotos(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @CurrentUser() user: UserDto,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(24), ParseIntPipe) limit: number,
  ): Promise<PaginatedPhotosResponse> {
    return this.photosService.listEventPhotos(eventId, user, page, limit);
  }

  @Get('photos/:id')
  @ApiOperation({ summary: 'Get photo metadata by ID' })
  getPhoto(
    @Param('id', new ParseUUIDPipe()) photoId: string,
    @CurrentUser() user: UserDto,
  ): Promise<PhotoDto> {
    return this.photosService.getPhoto(photoId, user);
  }

  @Get('photos/:id/thumbnail')
  @ApiOperation({ summary: 'Stream photo thumbnail' })
  async getThumbnail(
    @Param('id', new ParseUUIDPipe()) photoId: string,
    @CurrentUser() user: UserDto,
    @Res() res: Response,
  ): Promise<void> {
    const { stream, contentType } = await this.photosService.getPhotoStream(
      photoId,
      'thumbnail',
      user,
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    stream.pipe(res);
  }

  @Get('photos/:id/file')
  @ApiOperation({ summary: 'Stream original photo file' })
  async getOriginalFile(
    @Param('id', new ParseUUIDPipe()) photoId: string,
    @CurrentUser() user: UserDto,
    @Res() res: Response,
  ): Promise<void> {
    const { stream, contentType, fileName } = await this.photosService.getPhotoStream(
      photoId,
      'original',
      user,
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(fileName)}"`);
    stream.pipe(res);
  }

  @Delete('photos/:id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Delete a photo (Admin only)' })
  deletePhoto(
    @Param('id', new ParseUUIDPipe()) photoId: string,
    @CurrentUser() user: UserDto,
  ): Promise<{ message: string }> {
    return this.photosService.deletePhoto(photoId, user);
  }
}
