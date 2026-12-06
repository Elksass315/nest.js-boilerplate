import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import { API_VERSION } from '@/common/http/api-version.constants';
import {
  ApiOffsetPaginatedResponse,
  OffsetPaginationQueryDto,
  type OffsetPage,
} from '@/common/pagination';
import { swaggerErrorContent } from '@/common/swagger/api-error-response';
import type { ErrorCode } from '@/core/errors/error-definitions';
import {
  CurrentPrincipal,
  RequirePermissions,
  type AuthenticatedPrincipal,
} from '@/modules/authorization';

import { CreateFeatureFlagDto } from './dto/create-feature-flag.dto';
import { FeatureFlagResponseDto } from './dto/feature-flag-response.dto';
import { FeatureFlagKeyParamsDto } from './dto/feature-flag-key-params.dto';
import { UpdateFeatureFlagDto } from './dto/update-feature-flag.dto';
import { FeatureFlagsService } from './feature-flags.service';

const path = '/api/v1/feature-flags';
const flagExample = {
  id: '00adcbf5-0ee7-493d-a46a-0b1b108e14fc',
  key: 'checkout.new-flow',
  description: 'Enables the replacement checkout flow.',
  enabled: false,
  version: 1,
  createdAt: '2026-08-19T12:00:00.000Z',
  updatedAt: '2026-08-19T12:00:00.000Z',
};
const error = (code: ErrorCode): Record<string, { example: Record<string, unknown> }> =>
  swaggerErrorContent(code, path);
const featureFlagPageExample = {
  items: [flagExample],
  meta: {
    page: 1,
    limit: 20,
    totalItems: 1,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  },
};

@ApiTags('feature flags')
@Controller({ path: 'feature-flags', version: API_VERSION })
export class FeatureFlagsController {
  public constructor(private readonly service: FeatureFlagsService) {}

  @Get()
  @RequirePermissions('feature-flags.read')
  @ApiOperation({
    summary: 'List feature flags',
    description: 'Returns a bounded offset page ordered by stable flag key.',
  })
  @ApiOffsetPaginatedResponse(
    FeatureFlagResponseDto,
    'The requested feature-flag page was returned.',
    featureFlagPageExample,
  )
  @ApiUnauthorizedResponse({
    description: 'Authentication is required.',
    content: error('UNAUTHORIZED'),
  })
  @ApiForbiddenResponse({
    description: 'Feature-flag read permission is required.',
    content: error('FORBIDDEN'),
  })
  @ApiUnprocessableEntityResponse({
    description: 'Page or limit failed validation.',
    content: error('VALIDATION_ERROR'),
  })
  public list(
    @Query() query: OffsetPaginationQueryDto,
  ): Promise<OffsetPage<FeatureFlagResponseDto>> {
    return this.service.list(query.page, query.limit);
  }

  @Get(':key')
  @RequirePermissions('feature-flags.read')
  @ApiOperation({
    summary: 'Get a feature flag',
    description: 'Returns one global feature-flag definition and its current version.',
  })
  @ApiOkResponse({
    description: 'The feature flag was returned.',
    content: { 'application/json': { example: flagExample } },
  })
  @ApiUnauthorizedResponse({
    description: 'Authentication is required.',
    content: error('UNAUTHORIZED'),
  })
  @ApiForbiddenResponse({
    description: 'Feature-flag read permission is required.',
    content: error('FORBIDDEN'),
  })
  @ApiNotFoundResponse({
    description: 'The key is not registered.',
    content: error('FEATURE_FLAG_NOT_FOUND'),
  })
  public get(@Param() params: FeatureFlagKeyParamsDto): Promise<FeatureFlagResponseDto> {
    return this.service.get(params.key);
  }

  @Post()
  @RequirePermissions('feature-flags.manage')
  @ApiOperation({
    summary: 'Create a feature flag',
    description:
      'Registers a unique global boolean flag and records a correlated append-only audit.',
  })
  @ApiCreatedResponse({
    description: 'The feature flag was created.',
    content: { 'application/json': { example: flagExample } },
  })
  @ApiUnauthorizedResponse({
    description: 'Authentication is required.',
    content: error('UNAUTHORIZED'),
  })
  @ApiForbiddenResponse({
    description: 'Feature-flag management permission is required.',
    content: error('FORBIDDEN'),
  })
  @ApiConflictResponse({
    description: 'The key is already registered.',
    content: error('FEATURE_FLAG_ALREADY_EXISTS'),
  })
  @ApiUnprocessableEntityResponse({
    description: 'The key, description, or enabled value failed validation.',
    content: error('VALIDATION_ERROR'),
  })
  public create(
    @Body() body: CreateFeatureFlagDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<FeatureFlagResponseDto> {
    return this.service.create(body, principal);
  }

  @Patch(':key')
  @RequirePermissions('feature-flags.manage')
  @ApiOperation({
    summary: 'Change a feature flag',
    description:
      'Atomically changes a flag using optimistic version validation and records correlated audit context.',
  })
  @ApiOkResponse({
    description: 'The feature flag was updated.',
    content: { 'application/json': { example: { ...flagExample, enabled: true, version: 2 } } },
  })
  @ApiUnauthorizedResponse({
    description: 'Authentication is required.',
    content: error('UNAUTHORIZED'),
  })
  @ApiForbiddenResponse({
    description: 'Feature-flag management permission is required.',
    content: error('FORBIDDEN'),
  })
  @ApiNotFoundResponse({
    description: 'The key is not registered.',
    content: error('FEATURE_FLAG_NOT_FOUND'),
  })
  @ApiConflictResponse({
    description: 'The supplied version is stale.',
    content: error('FEATURE_FLAG_VERSION_CONFLICT'),
  })
  @ApiUnprocessableEntityResponse({
    description: 'Enabled or expectedVersion failed validation.',
    content: error('VALIDATION_ERROR'),
  })
  public update(
    @Param() params: FeatureFlagKeyParamsDto,
    @Body() body: UpdateFeatureFlagDto,
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<FeatureFlagResponseDto> {
    return this.service.update(params.key, body.enabled, body.expectedVersion, principal);
  }
}
