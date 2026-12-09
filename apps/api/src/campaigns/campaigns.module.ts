import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { CampaignsController } from './campaigns.controller.js';
import { CampaignsService } from './campaigns.service.js';
import { DisplaysService } from './displays.service.js';

@Module({
  imports: [TablesModule],
  controllers: [CampaignsController],
  providers: [CampaignsService, DisplaysService],
})
export class CampaignsModule {}
