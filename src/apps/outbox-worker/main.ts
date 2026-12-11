import '../../instrument';

import { createWorkerContext } from '@/core/worker/worker-bootstrap';

import { OutboxWorkerModule } from './outbox-worker.module';

async function bootstrap(): Promise<void> {
  await createWorkerContext(OutboxWorkerModule);
}

void bootstrap().catch(() => {
  process.stderr.write('Outbox worker failed to start\n');
  process.exitCode = 1;
});
