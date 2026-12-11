import '../../instrument';

import { createWorkerContext } from '@/core/worker/worker-bootstrap';

import { MaintenanceWorkerModule } from './maintenance-worker.module';

async function bootstrap(): Promise<void> {
  await createWorkerContext(MaintenanceWorkerModule);
}

void bootstrap().catch(() => {
  process.stderr.write('Maintenance worker failed to start\n');
  process.exitCode = 1;
});
