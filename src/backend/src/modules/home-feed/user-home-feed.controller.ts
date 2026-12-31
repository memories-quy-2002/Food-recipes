import { BadRequestException, Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ApiInternalServerErrorResponse } from '../../common/swagger/api-internal-server-error-response.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser } from '../auth/types/auth-user.type';
import { HomeFeedResponseDto } from './dto/home-feed-response.dto';
import { HomeFeedService, HomeFeedServicePort } from './home-feed.service';

@ApiTags('Home feed')
@ApiInternalServerErrorResponse()
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'users/me/home-feed', version: '1' })
export class UserHomeFeedController {
  constructor(@Inject(HomeFeedService) private readonly service: HomeFeedServicePort) {}

  @Get()
  @ApiOperation({ summary: 'Get personalized home feed recommendations' })
  @ApiQuery({ name: 'servings', required: false, type: Number, minimum: 1, maximum: 24 })
  @ApiOkResponse({ type: HomeFeedResponseDto })
  getPersonalizedFeed(@CurrentUser() user: AuthUser, @Query('servings') servings?: string) {
    const parsedServings = servings === undefined ? 4 : Number(servings);
    if (!/^\d+$/.test(servings ?? '4') || !Number.isInteger(parsedServings) || parsedServings < 1 || parsedServings > 24) {
      throw new BadRequestException('servings must be an integer from 1 to 24');
    }
    return this.service.getPersonalizedFeed(user.id, parsedServings);
  }
}
