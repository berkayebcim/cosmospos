import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { DeliveryService } from './delivery.service.js';

/**
 * POS plugin endpoints called by the Delivery Hero middleware (Yemeksepeti). The plugin base
 * URL given to them is `…/webhooks/yemeksepeti/<channel id>`.
 */
@ApiTags('public')
@Controller('webhooks/yemeksepeti/:channelId')
export class YemeksepetiController {
  constructor(private readonly delivery: DeliveryService) {}

  @Public()
  @Post('order/:remoteId')
  @HttpCode(200)
  @RateLimit({ name: 'delivery-webhook', limit: 300, windowMs: 60_000, by: 'ip' })
  async order(
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Param('remoteId') remoteId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const remoteOrderId = await this.delivery.yemeksepetiOrder(
      channelId,
      remoteId,
      authorization,
      body,
    );
    return { remoteResponse: { remoteOrderId } };
  }

  @Public()
  @Put('remoteId/:remoteId/remoteOrder/:remoteOrderId/posOrderStatus')
  @HttpCode(200)
  @RateLimit({ name: 'delivery-webhook', limit: 300, windowMs: 60_000, by: 'ip' })
  async status(
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Param('remoteId') remoteId: string,
    @Param('remoteOrderId') remoteOrderId: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ) {
    await this.delivery.yemeksepetiStatus(channelId, remoteId, remoteOrderId, authorization, body);
    return {};
  }
}
