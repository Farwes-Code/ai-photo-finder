import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { DownloadJobDto, UserDto } from '@ai-photo-finder/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateZipDto } from './dto/create-zip.dto';
import { DownloadsService } from './downloads.service';

@ApiTags('Downloads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('downloads')
export class DownloadsController {
  constructor(private readonly downloadsService: DownloadsService) {}

  @Post('zip')
  @ApiOperation({ summary: 'Queue a ZIP archive of selected photos' })
  @ApiResponse({ status: 201, description: 'ZIP job queued' })
  createZip(@Body() dto: CreateZipDto, @CurrentUser() user: UserDto): Promise<DownloadJobDto> {
    return this.downloadsService.createZipJob(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'List your ZIP downloads (admins see all)' })
  @ApiQuery({ name: 'eventId', required: false })
  list(
    @CurrentUser() user: UserDto,
    @Query('eventId') eventId?: string,
  ): Promise<DownloadJobDto[]> {
    return this.downloadsService.listDownloads(user, eventId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get ZIP job status and progress' })
  get(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: UserDto): Promise<DownloadJobDto> {
    return this.downloadsService.getDownload(id, user);
  }

  @Post(':id/retry')
  @ApiOperation({ summary: 'Retry a failed ZIP job' })
  retry(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: UserDto): Promise<DownloadJobDto> {
    return this.downloadsService.retryDownload(id, user);
  }

  @Get(':id/file')
  @ApiOperation({ summary: 'Download the ZIP file (owner only, until expiry)' })
  @ApiResponse({ status: 200, description: 'application/zip stream' })
  @ApiResponse({ status: 410, description: 'The download has expired' })
  async file(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: UserDto,
    @Res() res: Response,
  ): Promise<void> {
    const { stream, fileName, size } = await this.downloadsService.openFile(id, user);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    if (size !== null) res.setHeader('Content-Length', String(size));
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a ZIP download and its archive' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: UserDto): Promise<{ message: string }> {
    return this.downloadsService.deleteDownload(id, user);
  }
}
