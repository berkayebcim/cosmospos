import { DynamicModule, Global, Module } from '@nestjs/common';
import { API_ENV, type ApiEnv } from './env.js';

@Global()
@Module({})
export class AppConfigModule {
  static forRoot(env: ApiEnv): DynamicModule {
    return {
      module: AppConfigModule,
      providers: [{ provide: API_ENV, useValue: Object.freeze({ ...env }) }],
      exports: [API_ENV],
    };
  }
}
