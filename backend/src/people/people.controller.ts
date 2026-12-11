import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type {
  PaginatedPeopleResponse,
  PersonDto,
  PersonPhotoIdsResponse,
  PersonPhotosResponse,
  UserDto,
} from '@ai-photo-finder/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AssignFaceDto } from './dto/assign-face.dto';
import { MergePeopleDto } from './dto/merge-people.dto';
import { SplitPersonDto } from './dto/split-person.dto';
import { PeopleService, PeopleSort } from './people.service';
import { MatchingService } from '../matching/matching.service';

@ApiTags('People')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class PeopleController {
  constructor(
    private readonly peopleService: PeopleService,
    private readonly matchingService: MatchingService,
  ) {}

  @Get('events/:id/people')
  @ApiOperation({ summary: 'List detected person groups for an event (paginated, searchable)' })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'sort', required: false, enum: ['faces', 'photos', 'name', 'newest'] })
  listEventPeople(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @CurrentUser() user: UserDto,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(24), ParseIntPipe) limit: number,
    @Query('search') search?: string,
    @Query('sort') sort?: PeopleSort,
  ): Promise<PaginatedPeopleResponse> {
    return this.peopleService.listEventPeople(eventId, user, { page, limit, search, sort });
  }

  @Get('people/:id')
  @ApiOperation({ summary: 'Get one person group with counts' })
  getPerson(
    @Param('id', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: UserDto,
  ): Promise<PersonDto> {
    return this.peopleService.getPerson(personId, user);
  }

  @Get('people/:id/photos')
  @ApiOperation({ summary: 'List every photo that contains this person (paginated, sortable)' })
  @ApiQuery({ name: 'sort', required: false, enum: ['createdAt', 'fileName'] })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  listPersonPhotos(
    @Param('id', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: UserDto,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(24), ParseIntPipe) limit: number,
    @Query('sort') sort?: string,
    @Query('order') order?: string,
  ): Promise<PersonPhotosResponse> {
    return this.peopleService.listPersonPhotos(personId, user, { page, limit, sort, order });
  }

  @Get('people/:id/faces')
  @ApiOperation({ summary: 'Face ids of this person with their photo ids' })
  listPersonFaces(
    @Param('id', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: UserDto,
  ) {
    return this.peopleService.listPersonFaces(personId, user);
  }

  @Get('people/:id/photo-ids')
  @ApiOperation({ summary: 'All photo ids for this person, used by Select All' })
  listPersonPhotoIds(
    @Param('id', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: UserDto,
  ): Promise<PersonPhotoIdsResponse> {
    return this.peopleService.listPersonPhotoIds(personId, user);
  }

  @Post('people/merge')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Merge one person group into another (Admin only)' })
  mergePeople(@Body() dto: MergePeopleDto, @CurrentUser() user: UserDto) {
    return this.matchingService.mergePeople(dto.sourcePersonId, dto.targetPersonId, user);
  }

  @Post('people/split')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Move selected faces out of a person into a new group (Admin only)' })
  splitPerson(@Body() dto: SplitPersonDto, @CurrentUser() user: UserDto) {
    return this.matchingService.splitPerson(dto.personId, dto.faceIds, dto.displayName, user);
  }

  @Patch('faces/:id/person')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Assign a face to a person, or exclude it (personId null) (Admin only)' })
  assignFace(
    @Param('id', new ParseUUIDPipe()) faceId: string,
    @Body() dto: AssignFaceDto,
    @CurrentUser() user: UserDto,
  ) {
    return this.matchingService.assignFace(faceId, dto.personId, user);
  }

  @Get('faces/:id/crop')
  @ApiOperation({ summary: 'Square face thumbnail cropped from the original photo' })
  @ApiResponse({ status: 200, description: 'WEBP image' })
  async getFaceCrop(
    @Param('id', new ParseUUIDPipe()) faceId: string,
    @CurrentUser() user: UserDto,
    @Res() res: Response,
  ): Promise<void> {
    const buffer = await this.peopleService.getFaceCrop(faceId, user);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(buffer);
  }
}
