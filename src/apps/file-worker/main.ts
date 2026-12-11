import '../../instrument';

import { captureStartupFailure } from '@/core/error-reporting/error-reporter';
import { createWorkerContext } from '@/core/worker/worker-bootstrap';

import { FileWorkerModule } from './file-worker.module';

async function bootstrap(): Promise<void> {
  await createWorkerContext(FileWorkerModule);
}

void bootstrap().catch(async (error: unknown) => {
  await captureStartupFailure('file-worker', error);
  process.stderr.write('File worker failed to start\n');
  process.exitCode = 1;
});
