import '../../instrument';

import { captureStartupFailure } from '@/core/error-reporting/error-reporter';
import { createWorkerContext } from '@/core/worker/worker-bootstrap';

import { MailWorkerModule } from './mail-worker.module';

async function bootstrap(): Promise<void> {
  await createWorkerContext(MailWorkerModule);
}

void bootstrap().catch(async (error: unknown) => {
  await captureStartupFailure('mail-worker', error);
  process.stderr.write('Mail worker failed to start\n');
  process.exitCode = 1;
});
