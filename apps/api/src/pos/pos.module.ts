import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { PosController } from './pos.controller.js';
import { PosService } from './pos.service.js';

@Module({ imports: [PaymentsModule], controllers: [PosController], providers: [PosService] })
export class PosModule {}
