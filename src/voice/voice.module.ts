import { Module } from '@nestjs/common';
import { AgendaModule } from '../agenda/agenda.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { VoiceController } from './voice.controller.js';
import { VoiceService } from './voice.service.js';

@Module({
  imports: [AgendaModule, TasksModule],
  controllers: [VoiceController],
  providers: [VoiceService],
  exports: [VoiceService],
})
export class VoiceModule {}
