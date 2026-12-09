import 'reflect-metadata';
import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { initErrorReporting } from './common/error-reporting.js';
import { loadApiEnv, type ApiEnv } from './config/env.js';

const LEVELS: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

function loggerLevels(level: ApiEnv['LOG_LEVEL']): LogLevel[] {
  return LEVELS.slice(0, LEVELS.indexOf(level) + 1);
}

async function main(): Promise<void> {
  const env = loadApiEnv();
  initErrorReporting(env);
  const app = await NestFactory.create(AppModule.forRoot(env), {
    logger: loggerLevels(env.LOG_LEVEL),
    rawBody: true,
  });
  configureApp(app, env);
  await app.listen(env.API_PORT);
  Logger.log(`CosmosPos API listening on :${env.API_PORT}/${env.API_GLOBAL_PREFIX}`, 'Bootstrap');
}

void main();
